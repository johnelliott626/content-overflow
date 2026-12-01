/**
 * Content model for the interactive Patchman Engine architecture diagram.
 *
 * Everything here is derived from the upstream documentation so the diagram
 * stays answerable to a source rather than to memory:
 *
 *   - components, Kafka topics and their wiring come from `docs/md/architecture.md`
 *     and the cooperation schema it embeds (`docs/md/graphics/schema.png`)
 *   - the tables, and which component writes which, come from `docs/md/database.md`
 *   - the template sequence follows "Template content update flow" in
 *     `docs/md/architecture.md`
 *
 * Those documents are synced into `src/content/docs/patchman-engine/`, which is
 * regenerated on every `npm run sync`. This file is not: when the upstream docs
 * change, the drift has to be carried across by hand.
 *
 * Layout is three bands on a 300px column pitch (C0-C10), one per place things
 * run: the other platform applications along the top, the shared Kafka broker
 * beneath them, and the patchman-engine application below that, with its
 * database nested inside as upstream's cooperation schema draws it. Kafka
 * topics are nodes rather than edge labels, because in this system the topics
 * *are* the data flow: every hop between two Patchman components goes through
 * one. Columns C2, C3, C7 and C9 are kept free of topics, so the edges that
 * cross the Kafka band (to RBAC, VMaaS, Remediations, the aggregator) pass
 * between topics rather than through them.
 *
 * Edges crossing the gap between the Kafka band and the application each have
 * their own lane (`centerY`), listed in LANE.
 *
 * The three evaluator deployments (upload, recalc, user-evaluation) share one
 * node. They run the same code against the same tables and differ only in the
 * topic they consume, which the three topic nodes feeding it already show.
 */

import type {
  Category,
  ComponentEdge,
  ComponentNode,
  DiagramSpec,
  GroupNode,
  Hop,
  Workflow,
} from './types';

/** The data paths a reader can trace through the system view. */
export type FlowId = 'upload' | 'advisories' | 'template' | 'api';

const C = [0, 300, 600, 900, 1200, 1500, 1800, 2100, 2400, 2700, 3000] as const;

/** Row y per band. */
const Y = {
  host: -170,
  platform: 0,
  kafka: 200,
  app1: 560,
  app2: 720,
  table: 920,
  admin: 1090,
} as const;

/** Horizontal runs, so edges crossing the same gap do not overlap. */
const LANE = {
  // between the Kafka band and the application
  templateIn: 320,
  rbac: 340,
  assign: 360,
  upload: 400,
  userEval: 420,
  evalIn: 440,
  // between the application's second row and its database
  writes: 810,
  results: 830,
} as const;

/** database-admin sits so its upward line meets the database's bottom anchor. */
const DB_ADMIN_X = 270 + 2950 / 2 - 76;

const ALL: FlowId[] = ['upload', 'advisories', 'template', 'api'];
/** Everything downstream of an evaluation, whatever triggered it. */
const EVAL: FlowId[] = ['upload', 'advisories', 'template'];

// ---------------------------------------------------------------------------
// System view
// ---------------------------------------------------------------------------

const GROUPS: GroupNode<FlowId>[] = [
  {
    id: 'platform',
    label: 'console.redhat.com platform',
    kind: 'other platform applications',
    category: 'external',
    detail:
      'The Insights applications Patchman exchanges data with. Each is a separate application with its own deployments and owners; Patchman reaches them over Kafka or HTTP and never shares their storage.',
    flows: ALL,
    position: { x: -30, y: -40 },
    size: { width: 3250, height: 120 },
  },
  {
    id: 'kafka',
    label: 'Platform Kafka',
    kind: 'shared broker',
    category: 'content',
    detail:
      'The platform\u2019s Kafka cluster, shared by all applications. Every hand-off between Patchman components, and every event to or from another application, is a message on one of these topics; the components never call each other directly.',
    flows: ALL,
    position: { x: -30, y: 160 },
    size: { width: 3250, height: 140 },
  },
  {
    id: 'app',
    label: 'patchman-engine',
    kind: 'ClowdApp \u00b7 a deployment per component',
    category: 'service',
    detail:
      'The application itself: a set of communicating containers, each deployed and scaled on its own, so a problem in one (errors, downtime) does not stop the others. Every component except the manager is driven by Kafka; the manager depends only on the database, so the API stays up when ingestion is down. Its PostgreSQL database sits inside, as in upstream\u2019s cooperation schema.',
    flows: ALL,
    position: { x: -30, y: 460 },
    size: { width: 3280, height: 720 },
  },
  {
    id: 'db',
    label: 'PostgreSQL',
    kind: 'patchman database',
    category: 'store',
    group: 'app',
    detail:
      'The only state Patchman keeps. Large tables (system_inventory, system_patch, account_advisory) are partitioned by account. Each component connects with its own database user, created by database-admin, so the manager can be kept read-mostly and migrations can lock the application users out. Selecting a table inside shows which component writes it.',
    flows: ALL,
    position: { x: 270, y: 860 },
    size: { width: 2950, height: 160 },
  },
];

const SYSTEM_NODES: ComponentNode<FlowId>[] = [
  // --- actors and platform services -------------------------------------
  {
    id: 'host',
    label: 'RHEL host',
    kind: 'insights-client',
    category: 'actor',
    detail:
      'A registered system. insights-client uploads an archive describing it — installed packages, enabled repositories and modules — to the Insights platform. Patchman never talks to the host directly; everything it knows arrives through Inventory.',
    flows: ['upload'],
    position: { x: C[1], y: Y.host },
  },
  {
    id: 'inventory',
    label: 'Ingress & Inventory',
    kind: 'Platform',
    group: 'platform',
    category: 'external',
    detail:
      'The platform upload pipeline. Ingress accepts the archive and Host Inventory stores the host profile, then announces created, updated and deleted hosts on Kafka for applications such as Patchman to consume.',
    flows: ['upload'],
    position: { x: C[1], y: Y.platform },
  },
  {
    id: 'contentsrc',
    label: 'Content Sources',
    kind: 'Platform',
    group: 'platform',
    category: 'external',
    detail:
      'Owns content templates: frozen sets of repository snapshots that systems can be assigned to. It publishes template lifecycle events, and serves GET /templates/{uuid}/advisories/ids, which the listener calls to learn which advisories a template contains.',
    flows: ['template'],
    position: { x: C[0], y: Y.platform },
  },
  {
    id: 'user',
    label: 'User / Patch UI',
    kind: 'console.redhat.com',
    category: 'actor',
    detail:
      'The patchman-ui frontend, or any HTTP client. The manager is the only Patchman component it talks to. Besides reading systems and advisories, a user can assign systems to a template, which triggers re-evaluation.',
    flows: ['api', 'template'],
    position: { x: -330, y: Y.app2 },
  },
  {
    id: 'rbac',
    label: 'RBAC',
    kind: 'Platform · insights-rbac',
    group: 'platform',
    category: 'external',
    detail:
      'Decides whether the requesting principal may see or change patch data. The manager checks it on each request; it can be disabled with ENABLE_RBAC=no.',
    flows: ['api'],
    position: { x: C[2], y: Y.platform },
  },
  {
    id: 'vmaas',
    label: 'VMaaS',
    kind: 'Platform · Python',
    group: 'platform',
    category: 'external',
    detail:
      'Vulnerability Management as a Service. Patchman uses it for two things: as the source of advisory metadata, which vmaas-sync copies into the database, and as the engine that resolves which updates apply to a given package list, which the evaluator asks on every evaluation. It notifies vmaas-sync over a websocket when its data changes.',
    flows: ['upload', 'advisories', 'template'],
    position: { x: C[3], y: Y.platform },
  },
  {
    id: 'remediations',
    label: 'Remediations',
    kind: 'Platform',
    group: 'platform',
    category: 'external',
    detail:
      'Builds Ansible playbooks to fix systems. The evaluators send it the evaluated advisories for each system over Kafka so it can offer patch remediations.',
    flows: EVAL,
    position: { x: C[7], y: Y.platform },
  },
  {
    id: 'notifications',
    label: 'Notifications',
    kind: 'Platform',
    group: 'platform',
    category: 'external',
    detail:
      'The platform notification service, which turns events into emails and integrations. Patchman tells it about newly installable advisories.',
    flows: EVAL,
    position: { x: C[10], y: Y.platform },
  },

  // --- Patchman components ---------------------------------------------
  {
    id: 'listener',
    label: 'listener',
    kind: 'Go · Kafka consumer',
    group: 'app',
    category: 'service',
    detail:
      'The entry point for data from the platform. For host events it upserts system_inventory (including vmaas_json: installed packages, repos and modules) and the matching system_patch row, pairs the system with its repositories in system_repo, and requests an evaluation. Upload locks and checksums on system_inventory skip uploads that changed nothing. It also handles host deletion, and consumes Content Sources template events into template and template_advisory.',
    flows: ['upload', 'template'],
    position: { x: C[1], y: Y.app1 },
  },
  {
    id: 'evaluator',
    label: 'evaluator',
    kind: 'Go · upload · recalc · user-evaluation',
    group: 'app',
    category: 'service',
    detail:
      'Works out which advisories apply to a system. Runs as three deployments of the same code — evaluator-upload, evaluator-recalc and evaluator-user-evaluation — each consuming its own topic, so a flood of uploads cannot delay a user-requested recalculation. For each message it loads the system (system_inventory joined with system_patch), asks VMaaS for applicable updates, and writes system_advisories, the caches on system_patch, and advisory_account_data. For template-assigned systems with template_advisory_eval enabled, it skips yum updates and marks advisories in template_advisory as installable. It scales by replicas and by CONSUMER_COUNT goroutines per pod.',
    flows: EVAL,
    position: { x: C[5], y: Y.app1 },
  },
  {
    id: 'aggregator',
    label: 'aggregator',
    kind: 'Go · Kafka consumer',
    group: 'app',
    category: 'service',
    detail:
      'Maintains per-account, per-workspace advisory counts. It batches AdvisoryUpdateEvents, recounts how many systems have each changed advisory applicable or installable, and writes account_advisory — the workspace-aware replacement for advisory_account_data. With enable_notifications set it also publishes newly installable advisories and marks them notified.',
    flows: EVAL,
    position: { x: C[9], y: Y.app1 },
  },
  {
    id: 'vmaas_sync',
    label: 'vmaas-sync',
    kind: 'Go · sync + jobs',
    group: 'app',
    category: 'service',
    detail:
      'When VMaaS reports new data it syncs advisories into advisory_metadata, then requests re-evaluation of the systems that could be affected: all active systems, or with ENABLE_REPO_BASED_RE_EVALUATION=true only those paired with updated repositories through system_repo. It also culls stale systems, and exposes a private API for triggering sync (sync.sh) and recalculation (re-calc.sh) by hand.',
    flows: ['advisories'],
    position: { x: C[3], y: Y.app2 },
  },
  {
    id: 'manager',
    label: 'manager',
    kind: 'Go · REST API',
    group: 'app',
    category: 'service',
    detail:
      'Serves /api/patch: systems with advisory stats, advisories per system, and all advisories with counts of affected systems. It depends only on the database (plus RBAC), which keeps the user-facing API available even when ingestion is down. When a user assigns or removes systems from a template, and template_change_eval is enabled, it asks for those systems to be re-evaluated.',
    flows: ['api', 'template'],
    position: { x: C[0], y: Y.app2 },
  },
  {
    id: 'db_admin',
    label: 'database-admin',
    kind: 'Go · migration job',
    group: 'app',
    category: 'service',
    detail:
      'Initialises the schema, runs migrations and manages the per-component database users. In production a single db-migration job runs once per deploy while other pods wait in a check-for-db init container. Before DDL it sets the application users to NOLOGIN, waits for their sessions to drain (optionally terminating them), migrates, then restores LOGIN.',
    flows: [],
    position: { x: DB_ADMIN_X, y: Y.admin },
  },

  // --- Kafka topics -----------------------------------------------------
  {
    id: 't_inv',
    label: 'platform.inventory.events',
    kind: 'Kafka topic',
    group: 'kafka',
    category: 'content',
    mono: true,
    detail:
      'Host created, updated and deleted events from Inventory. The listener consumes it to learn about uploads and to delete systems.',
    flows: ['upload'],
    position: { x: C[1], y: Y.kafka },
  },
  {
    id: 't_template',
    label: 'platform.content-sources.template',
    kind: 'Kafka topic',
    group: 'kafka',
    category: 'content',
    mono: true,
    detail:
      'template-created, template-updated and template-deleted events from Content Sources. With templates_with_advisories=true each event carries advisory_ids, and the listener stops calling the Content Sources API.',
    flows: ['template'],
    position: { x: C[0], y: Y.kafka },
  },
  {
    id: 't_upload',
    label: 'patchman.evaluator.upload',
    kind: 'Kafka topic',
    group: 'kafka',
    category: 'content',
    mono: true,
    detail:
      'One message per system the listener has just stored. Consumed by evaluator-upload.',
    flows: ['upload'],
    position: { x: C[4], y: Y.kafka },
  },
  {
    id: 't_user',
    label: 'patchman.evaluator.user-evaluation',
    kind: 'Kafka topic',
    group: 'kafka',
    category: 'content',
    mono: true,
    detail:
      'Re-evaluation requests carrying explicit system_ids: from the manager when a user changes template assignments, and from the listener when a template\u2019s advisories change. Kept apart from the upload topic so these requests are not stuck behind heavy inventory load. Consumed by evaluator-user-evaluation.',
    flows: ['template'],
    position: { x: C[5], y: Y.kafka },
  },
  {
    id: 't_recalc',
    label: 'patchman.evaluator.recalc',
    kind: 'Kafka topic',
    group: 'kafka',
    category: 'content',
    mono: true,
    detail:
      'Systems to re-evaluate after vmaas-sync has stored new advisories, since the inputs to their evaluation have changed. Consumed by evaluator-recalc.',
    flows: ['advisories'],
    position: { x: C[6], y: Y.kafka },
  },
  {
    id: 't_adv',
    label: 'patchman.advisory.update',
    kind: 'Kafka topic',
    group: 'kafka',
    category: 'content',
    mono: true,
    detail:
      'AdvisoryUpdateEvent: which advisory IDs changed for an account after an evaluation updated system_advisories. Consumed by the aggregator.',
    flows: EVAL,
    position: { x: C[8], y: Y.kafka },
  },
  {
    id: 't_notif',
    label: 'platform.notifications.ingress',
    kind: 'Kafka topic',
    group: 'kafka',
    category: 'content',
    mono: true,
    detail:
      'Newly installable advisories, published by the aggregator when enable_notifications is set in its POD_CONFIG.',
    flows: EVAL,
    position: { x: C[10], y: Y.kafka },
  },

  // --- tables, inside the PostgreSQL group ------------------------------
  {
    id: 'tbl_advisories',
    label: 'advisory_metadata',
    kind: 'written by vmaas-sync',
    category: 'store',
    mono: true,
    group: 'db',
    detail:
      'Advisory details — description, summary, solution and so on — synced from VMaaS by vmaas-sync. The catalogue every other advisory table refers to.',
    flows: ['advisories', 'api'],
    position: { x: C[3], y: Y.table },
  },
  {
    id: 'tbl_templates',
    label: 'template · template_advisory',
    kind: 'written by listener',
    category: 'store',
    mono: true,
    group: 'db',
    detail:
      'Content Sources template metadata per account, and the advisories each template contains. Written by the listener from template events; advisory names not yet in advisory_metadata are skipped. Read by the evaluator, when template_advisory_eval is on, for systems assigned through system_patch.template_id.',
    flows: ['template', 'api'],
    position: { x: C[2], y: Y.table },
  },
  {
    id: 'tbl_systems',
    label: 'system_inventory · system_patch',
    kind: 'listener writes · evaluator r/w',
    category: 'store',
    mono: true,
    group: 'db',
    detail:
      'system_inventory is the host profile: inventory_id, vmaas_json (packages, repos, modules), checksums, staleness and workspace fields. system_patch holds the evaluation output per system: advisory and package count caches, last_evaluation and template_id. Both are partitioned and keyed by the internal system id that system_repo and system_advisories reference. The listener writes both; the evaluator reads the pair and writes system_patch.',
    flows: [...EVAL, 'api'],
    position: { x: C[5], y: Y.table },
  },
  {
    id: 'tbl_sysadv',
    label: 'system_advisories',
    kind: 'written by evaluator',
    category: 'store',
    mono: true,
    group: 'db',
    detail:
      'The system-to-advisory mapping that evaluation produces, with when each advisory was first reported for a system and when it was patched. What lists advisories for a system.',
    flows: [...EVAL, 'api'],
    position: { x: C[8], y: Y.table },
  },
  {
    id: 'tbl_accadv',
    label: 'account_advisory',
    kind: 'written by aggregator',
    category: 'store',
    mono: true,
    group: 'db',
    detail:
      'Per-workspace counts of systems for which each advisory is applicable or installable, plus notification state. Keyed by (rh_account_id, workspace_id, advisory_id). Replaces advisory_account_data, which the evaluator still maintains, as the source of advisory statistics.',
    flows: [...EVAL, 'api'],
    position: { x: C[10], y: Y.table },
  },
];

const SYSTEM_EDGES: ComponentEdge<FlowId>[] = [
  // --- upload: host → Inventory → listener → evaluator ------------------
  { id: 'host-inventory', source: 'host', target: 'inventory', label: 'archive', flows: ['upload'], from: 'bottom', to: 'top' },
  { id: 'inventory-tinv', source: 'inventory', target: 't_inv', label: 'host event', flows: ['upload'], from: 'bottom', to: 'top' },
  { id: 'tinv-listener', source: 't_inv', target: 'listener', flows: ['upload'], from: 'bottom', to: 'top' },
  { id: 'listener-tupload', source: 'listener', target: 't_upload', flows: ['upload'], from: 'top', to: 'bottom', centerY: LANE.upload },
  { id: 'tupload-evaluator', source: 't_upload', target: 'evaluator', flows: ['upload'], from: 'bottom', to: 'top', centerY: LANE.evalIn },
  { id: 'listener-systems', source: 'listener', target: 'tbl_systems', flows: ['upload'], from: 'bottom', to: 'top', centerY: LANE.writes },

  // --- templates: Content Sources → listener → user-evaluation -----------
  { id: 'contentsrc-ttemplate', source: 'contentsrc', target: 't_template', label: 'template events', flows: ['template'], from: 'bottom', to: 'top' },
  { id: 'ttemplate-listener', source: 't_template', target: 'listener', flows: ['template'], from: 'bottom', to: 'top', centerY: LANE.templateIn },
  // Down the outside of all three bands, clear of every box.
  { id: 'contentsrc-listener', source: 'contentsrc', target: 'listener', label: 'advisory IDs \u00b7 HTTP', flows: ['template'], from: 'left', to: 'left', offset: 50, both: true },
  { id: 'listener-templates', source: 'listener', target: 'tbl_templates', label: 'sync', flows: ['template'], from: 'bottom', to: 'top', centerY: LANE.writes },
  { id: 'listener-tuser', source: 'listener', target: 't_user', label: 'changed', flows: ['template'], from: 'top', to: 'bottom', centerY: LANE.userEval },
  { id: 'manager-tuser', source: 'manager', target: 't_user', label: 'template assignment', flows: ['template'], from: 'top', to: 'bottom', centerY: LANE.assign },
  { id: 'tuser-evaluator', source: 't_user', target: 'evaluator', flows: ['template'], from: 'bottom', to: 'top' },

  // --- advisory sync: VMaaS → vmaas-sync → recalc ----------------------
  { id: 'vmaas-vmaassync', source: 'vmaas', target: 'vmaas_sync', label: 'advisories', flows: ['advisories'], from: 'bottom', to: 'top' },
  { id: 'vmaassync-advisories', source: 'vmaas_sync', target: 'tbl_advisories', label: 'upsert', flows: ['advisories'], from: 'bottom', to: 'top' },
  { id: 'vmaassync-trecalc', source: 'vmaas_sync', target: 't_recalc', label: 'affected systems', flows: ['advisories'], from: 'right', to: 'bottom' },
  { id: 'trecalc-evaluator', source: 't_recalc', target: 'evaluator', flows: ['advisories'], from: 'bottom', to: 'top', centerY: LANE.evalIn },

  // --- evaluation, whatever triggered it -------------------------------
  { id: 'evaluator-systems', source: 'evaluator', target: 'tbl_systems', label: 'load \u00b7 caches', flows: EVAL, from: 'bottom', to: 'top', both: true },
  // Up through the free column in the Kafka band.
  { id: 'evaluator-vmaas', source: 'evaluator', target: 'vmaas', label: 'applicable updates \u00b7 HTTP', flows: EVAL, from: 'left', to: 'bottom', both: true },
  { id: 'evaluator-sysadv', source: 'evaluator', target: 'tbl_sysadv', label: 'results', flows: EVAL, from: 'bottom', to: 'top', centerY: LANE.results },
  { id: 'evaluator-tadv', source: 'evaluator', target: 't_adv', flows: EVAL, from: 'right', to: 'bottom' },
  { id: 'evaluator-remediations', source: 'evaluator', target: 'remediations', label: 'Kafka', flows: EVAL, from: 'right', to: 'bottom' },

  // --- aggregation and notification ------------------------------------
  { id: 'tadv-aggregator', source: 't_adv', target: 'aggregator', flows: EVAL, from: 'right', to: 'top' },
  { id: 'sysadv-aggregator', source: 'tbl_sysadv', target: 'aggregator', label: 'recount', flows: EVAL, from: 'right', to: 'bottom' },
  { id: 'aggregator-accadv', source: 'aggregator', target: 'tbl_accadv', label: 'counts', flows: EVAL, from: 'bottom', to: 'top', centerY: LANE.results },
  { id: 'aggregator-tnotif', source: 'aggregator', target: 't_notif', flows: EVAL, from: 'right', to: 'bottom' },
  { id: 'tnotif-notifications', source: 't_notif', target: 'notifications', flows: EVAL, from: 'top', to: 'bottom' },

  // --- reading it back -------------------------------------------------
  { id: 'db-manager', source: 'db', target: 'manager', label: 'SQL reads', flows: ['api'], from: 'left', to: 'bottom' },
  { id: 'user-manager', source: 'user', target: 'manager', label: 'REST', flows: ['api', 'template'], from: 'right', to: 'left', both: true },
  { id: 'manager-rbac', source: 'manager', target: 'rbac', label: 'access', flows: ['api'], from: 'top', to: 'bottom', centerY: LANE.rbac, both: true },

  { id: 'dbadmin-db', source: 'db_admin', target: 'db', label: 'migrations', flows: [], from: 'top', to: 'bottom' },
];

// ---------------------------------------------------------------------------
// Workflow view
// ---------------------------------------------------------------------------

const WORKFLOWS: Workflow<FlowId>[] = [
  {
    id: 'upload',
    label: 'System upload',
    tagline: 'From an insights-client upload to advisory counts',
    trigger:
      'A registered host uploads an archive with insights-client, or Inventory reports that a host was updated or deleted.',
    steps: [
      {
        owner: 'actor',
        ownerLabel: 'RHEL host',
        label: 'Upload archive',
        detail:
          'insights-client sends an archive describing the system — installed packages, repositories and modules — to the platform.',
      },
      {
        owner: 'external',
        ownerLabel: 'Ingress & Inventory',
        label: 'Publish host event',
        detail:
          'Inventory stores the host profile and announces it on platform.inventory.events.',
      },
      {
        owner: 'service',
        ownerLabel: 'listener',
        label: 'Upsert system_inventory + system_patch',
        detail:
          'The listener writes the host profile, including vmaas_json, and the matching system_patch row. An upload lock and checksum on system_inventory let it skip uploads that changed nothing. Delete events remove the system instead.',
      },
      {
        owner: 'service',
        ownerLabel: 'listener',
        label: 'Pair repositories',
        detail:
          'Each repository the system reports is linked to the internal system id in system_repo. This is what lets advisory sync re-evaluate only systems on updated repositories.',
      },
      {
        owner: 'content',
        ownerLabel: 'patchman.evaluator.upload',
        label: 'Request evaluation',
        detail:
          'The listener sends one message per system to evaluator-upload.',
      },
      {
        owner: 'service',
        ownerLabel: 'evaluator-upload',
        label: 'Load the system',
        detail:
          'The evaluator reads system_inventory joined with system_patch. Each pod runs CONSUMER_COUNT goroutines, and replicas scale it further.',
      },
      {
        owner: 'external',
        ownerLabel: 'VMaaS',
        label: 'Resolve applicable updates',
        detail:
          'The package, repository and module list goes to VMaaS, which answers with the advisories that apply. For template-assigned systems the evaluator instead marks advisories found in template_advisory as installable.',
      },
      {
        owner: 'store',
        ownerLabel: 'PostgreSQL',
        label: 'Write evaluation results',
        detail:
          'system_advisories gets the system-to-advisory rows, system_patch its count caches and last_evaluation, and advisory_account_data its legacy account totals.',
      },
      {
        owner: 'content',
        ownerLabel: 'patchman.advisory.update',
        label: 'Announce changed advisories',
        detail:
          'An AdvisoryUpdateEvent lists which advisory IDs changed for the account. Evaluated advisories also go to Remediations over Kafka.',
      },
      {
        owner: 'service',
        ownerLabel: 'aggregator',
        label: 'Recount per workspace',
        detail:
          'Events are batched, then the aggregator recounts how many systems have each changed advisory applicable or installable and writes account_advisory.',
      },
      {
        owner: 'content',
        ownerLabel: 'platform.notifications.ingress',
        label: 'Notify new installable advisories',
        detail:
          'With enable_notifications set, newly installable advisories are published to the notification service and marked notified in account_advisory.',
      },
      {
        owner: 'service',
        ownerLabel: 'manager',
        label: 'Visible in the API',
        detail:
          'The system and its advisories now appear in /api/patch and the Patch UI.',
      },
    ],
  },
  {
    id: 'advisories',
    label: 'Advisory sync',
    tagline: 'New errata from VMaaS ripple out to every affected system',
    trigger:
      'VMaaS notifies vmaas-sync over a websocket that its data was updated, or an operator runs sync.sh through the private API.',
    steps: [
      {
        owner: 'external',
        ownerLabel: 'VMaaS',
        label: 'Data updated',
        detail:
          'VMaaS has refreshed its advisory and repository data and tells vmaas-sync over its websocket.',
      },
      {
        owner: 'service',
        ownerLabel: 'vmaas-sync',
        label: 'Fetch and store advisories',
        detail:
          'New and changed advisories are fetched from VMaaS over HTTP and upserted into advisory_metadata.',
      },
      {
        owner: 'service',
        ownerLabel: 'vmaas-sync',
        label: 'Select affected systems',
        detail:
          'By default every active system is selected. With ENABLE_REPO_BASED_RE_EVALUATION=true, only systems paired with updated repositories in system_repo are.',
      },
      {
        owner: 'content',
        ownerLabel: 'patchman.evaluator.recalc',
        label: 'Request re-evaluation',
        detail:
          'The selected systems are sent to evaluator-recalc, separate from the upload topic so a full recalculation does not hold up fresh uploads.',
      },
      {
        owner: 'service',
        ownerLabel: 'evaluator-recalc',
        label: 'Re-evaluate against VMaaS',
        detail:
          'Each system is evaluated exactly as an upload would be: load, ask VMaaS, write system_advisories and system_patch.',
      },
      {
        owner: 'service',
        ownerLabel: 'aggregator',
        label: 'Recount and notify',
        detail:
          'The resulting AdvisoryUpdateEvents update account_advisory, and any newly installable advisories are sent to Notifications.',
      },
    ],
  },
  {
    id: 'template',
    label: 'Template content',
    tagline: 'Content Sources templates decide what is installable',
    trigger:
      'Content Sources publishes template-created, template-updated or template-deleted, or a user assigns systems to a template through the manager.',
    steps: [
      {
        owner: 'external',
        ownerLabel: 'Content Sources',
        label: 'Publish template event',
        detail:
          'The event lands on platform.content-sources.template.',
      },
      {
        owner: 'service',
        ownerLabel: 'listener',
        label: 'Upsert template',
        detail:
          'Create and update always upsert the template row. Delete unassigns systems, removes template_advisory rows, then deletes the template.',
      },
      {
        owner: 'external',
        ownerLabel: 'Content Sources',
        label: 'Get the advisory snapshot',
        detail:
          'With templates_with_advisories=false (the default) only template-updated syncs, by calling GET /templates/{uuid}/advisories/ids. With it true, created and updated events use the advisory_ids in the message and the API is not called.',
      },
      {
        owner: 'store',
        ownerLabel: 'PostgreSQL',
        label: 'Diff into template_advisory',
        detail:
          'The listener inserts and deletes rows to match the snapshot. Advisory names not yet in advisory_metadata are skipped.',
      },
      {
        owner: 'content',
        ownerLabel: 'patchman.evaluator.user-evaluation',
        label: 'Request re-evaluation',
        detail:
          'If advisories changed and template_advisory_eval is on, the listener looks up the systems assigned to the template and sends their system_ids. The manager sends the same kind of message when a user changes template assignments (template_change_eval).',
      },
      {
        owner: 'service',
        ownerLabel: 'evaluator-user-evaluation',
        label: 'Re-evaluate assigned systems',
        detail:
          'For template-assigned systems the evaluator skips yum updates, calls VMaaS, and marks advisories present in template_advisory as installable. Other applicable advisories remain applicable only.',
      },
      {
        owner: 'service',
        ownerLabel: 'aggregator',
        label: 'Counts follow',
        detail:
          'The changed advisories flow through patchman.advisory.update into account_advisory, as for any evaluation.',
      },
    ],
  },
  {
    id: 'api',
    label: 'API reads',
    tagline: 'How the Patch UI gets its data',
    trigger: 'The Patch UI or another HTTP client calls /api/patch.',
    steps: [
      {
        owner: 'actor',
        ownerLabel: 'User / Patch UI',
        label: 'Request',
        detail:
          'For example: list systems with advisory counts, list advisories for a system, or list advisories with the number of affected systems.',
      },
      {
        owner: 'external',
        ownerLabel: 'RBAC',
        label: 'Check permissions',
        detail:
          'The manager asks insights-rbac what the principal may access, unless ENABLE_RBAC=no.',
      },
      {
        owner: 'store',
        ownerLabel: 'PostgreSQL',
        label: 'Query precomputed tables',
        detail:
          'Everything the manager returns has already been computed by the evaluator and aggregator, so a request is a database read — system_patch caches, system_advisories, account_advisory and advisory_metadata.',
      },
      {
        owner: 'service',
        ownerLabel: 'manager',
        label: 'Respond',
        detail:
          'Because the manager depends only on the database, the API stays up even when Kafka, VMaaS or the evaluators are not.',
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// Journeys — the flows replayed as data moving edge by edge
// ---------------------------------------------------------------------------

/** One evaluation, whatever asked for it: load, resolve, write, announce. */
function evaluation(trigger: string): Hop[] {
  return [
    { edge: 'evaluator-systems', reverse: true, payload: 'vmaas_json', caption: `${trigger} loads the system: system_inventory joined with system_patch. vmaas_json is the package, repository and module list the listener stored.` },
    { edge: 'evaluator-vmaas', payload: 'package list', caption: 'The evaluator sends that list to VMaaS and asks which updates apply.' },
    { edge: 'evaluator-vmaas', reverse: true, payload: 'applicable updates', caption: 'VMaaS answers with the applicable advisories. For a template-assigned system, advisories present in template_advisory are marked installable; the rest stay applicable only.' },
    { edge: 'evaluator-sysadv', payload: 'system ↔ advisory rows', caption: 'The result is written to system_advisories, recording when each advisory was first seen on the system and whether it has been patched.' },
    { edge: 'evaluator-systems', payload: 'count caches', caption: 'Advisory and package counts and last_evaluation are cached on system_patch, so listing systems never has to recount.' },
    { edge: 'evaluator-remediations', payload: 'evaluated advisories', caption: 'Remediations receives the evaluated advisories over Kafka, so it can offer a patch playbook for the system.' },
    { edge: 'evaluator-tadv', payload: 'AdvisoryUpdateEvent', caption: 'The evaluator announces which advisory IDs changed for the account.' },
    { edge: 'tadv-aggregator', payload: 'changed advisory IDs', caption: 'The aggregator consumes the event and batches it with others before doing any work.' },
    { edge: 'sysadv-aggregator', payload: 'system_advisories rows', caption: 'For each changed advisory, it recounts the systems where the advisory is applicable or installable, per workspace.' },
    { edge: 'aggregator-accadv', payload: 'per-workspace counts', caption: 'The counts are written to account_advisory, which is what the advisory list in the UI reads.' },
    { edge: 'aggregator-tnotif', payload: 'new installable', caption: 'With enable_notifications set, newly installable advisories are published, and marked notified in account_advisory so they are sent once.' },
    { edge: 'tnotif-notifications', payload: 'notification', caption: 'The platform notification service turns them into emails and integrations.' },
  ];
}

const JOURNEYS: Partial<Record<FlowId, Hop[]>> = {
  upload: [
    { edge: 'host-inventory', payload: 'archive', caption: 'insights-client on the host uploads an archive describing the system: installed packages, enabled repositories and modules.' },
    { edge: 'inventory-tinv', payload: 'host event', caption: 'Inventory stores the host profile and publishes a created or updated host event.' },
    { edge: 'tinv-listener', payload: 'host event', caption: 'The listener consumes the event. Deletes take a different branch and remove the system.' },
    { edge: 'listener-systems', payload: 'vmaas_json', caption: 'The listener upserts system_inventory, including vmaas_json, and the matching system_patch row, and pairs the system with its repositories in system_repo. If the checksum shows nothing changed, the journey stops here.' },
    { edge: 'listener-tupload', payload: 'system id', caption: 'The listener asks for an evaluation. Only the id travels; the evaluator will read the rest from the database.' },
    { edge: 'tupload-evaluator', payload: 'system id', caption: 'evaluator-upload picks up the message, on one of CONSUMER_COUNT goroutines in one of its replicas.' },
    ...evaluation('evaluator-upload'),
    { edge: 'db-manager', payload: 'systems · advisories', caption: 'From now on the manager can serve the result straight from the database, with no further computation.' },
    { edge: 'user-manager', reverse: true, payload: 'JSON', caption: 'The Patch UI shows the system with its applicable and installable advisories.' },
  ],
  advisories: [
    { edge: 'vmaas-vmaassync', payload: 'ws: data updated', caption: 'VMaaS has refreshed its errata and tells vmaas-sync over a websocket.' },
    { edge: 'vmaas-vmaassync', payload: 'advisories', caption: 'vmaas-sync fetches the new and changed advisories over HTTP.' },
    { edge: 'vmaassync-advisories', payload: 'advisory_metadata', caption: 'They are upserted into advisory_metadata: description, summary, solution and so on.' },
    { edge: 'vmaassync-trecalc', payload: 'system ids', caption: 'Every active system now has stale inputs, so vmaas-sync requests re-evaluation. With ENABLE_REPO_BASED_RE_EVALUATION=true it sends only systems paired with updated repositories in system_repo.' },
    { edge: 'trecalc-evaluator', payload: 'system ids', caption: 'evaluator-recalc consumes them, on its own topic so a full recalculation does not hold up fresh uploads.' },
    ...evaluation('evaluator-recalc'),
  ],
  template: [
    { edge: 'contentsrc-ttemplate', payload: 'template-updated', caption: 'A template changes in Content Sources, which publishes a template event.' },
    { edge: 'ttemplate-listener', payload: 'template event', caption: 'The listener upserts the template row. A template-deleted event would instead unassign systems and delete it.' },
    { edge: 'contentsrc-listener', reverse: true, payload: 'GET advisories/ids', caption: 'By default the event carries no advisories, so the listener asks Content Sources for the template\u2019s advisory IDs. With templates_with_advisories=true this round trip is skipped: they arrive on the event.' },
    { edge: 'contentsrc-listener', payload: 'advisory IDs', caption: 'Content Sources returns the advisory names in the template, e.g. RHBA-2024:1234.' },
    { edge: 'listener-templates', payload: 'template_advisory diff', caption: 'The listener inserts and deletes template_advisory rows to match. Names not yet in advisory_metadata are skipped.' },
    { edge: 'listener-tuser', payload: 'system_ids', caption: 'If advisories changed and template_advisory_eval is on, the listener looks up the systems assigned to the template and requests their re-evaluation.' },
    { edge: 'tuser-evaluator', payload: 'system_ids', caption: 'evaluator-user-evaluation consumes the request, apart from the upload topic so it is not stuck behind heavy inventory load.' },
    ...evaluation('evaluator-user-evaluation').slice(0, 4),
    { edge: 'evaluator-tadv', payload: 'AdvisoryUpdateEvent', caption: 'From here the counts follow as for any evaluation: the aggregator recounts into account_advisory.' },
    { edge: 'user-manager', payload: 'assign systems', caption: 'The other trigger: a user assigns systems to a template, or removes them, through the manager.' },
    { edge: 'manager-tuser', payload: 'system_ids', caption: 'With template_change_eval on, the manager requests re-evaluation of exactly those systems.' },
    { edge: 'tuser-evaluator', payload: 'system_ids', caption: 'They are evaluated the same way, against the template they now belong to.' },
  ],
  api: [
    { edge: 'user-manager', payload: 'GET /api/patch/…', caption: 'The Patch UI asks the manager for, say, the systems in the account with their advisory counts.' },
    { edge: 'manager-rbac', payload: 'principal', caption: 'The manager asks RBAC what this principal may access (skipped with ENABLE_RBAC=no).' },
    { edge: 'manager-rbac', reverse: true, payload: 'permissions', caption: 'RBAC answers with the permissions, and any workspace restrictions to apply.' },
    { edge: 'db-manager', payload: 'precomputed rows', caption: 'The manager queries system_patch caches, system_advisories, account_advisory and advisory_metadata. Everything was computed in advance by the evaluator and aggregator, so this is a plain read.' },
    { edge: 'user-manager', reverse: true, payload: 'JSON', caption: 'The response goes back to the UI. Because the manager needs only the database, this works even while Kafka, VMaaS or the evaluators are down.' },
  ],
};

const FLOW_LABEL: Record<FlowId, string> = {
  upload: 'System upload',
  advisories: 'Advisory sync',
  template: 'Template content',
  api: 'API reads',
};

const CATEGORY_LABEL: Record<Category, string> = {
  service: 'Patchman component',
  content: 'Kafka topic',
  store: 'Database',
  external: 'Platform service',
  actor: 'Actor',
};

export const patchmanDiagram: DiagramSpec<FlowId> = {
  nodes: SYSTEM_NODES,
  groups: GROUPS,
  edges: SYSTEM_EDGES,
  workflows: WORKFLOWS,
  journeys: JOURNEYS,
  flowLabel: FLOW_LABEL,
  categoryLabel: CATEGORY_LABEL,
};
