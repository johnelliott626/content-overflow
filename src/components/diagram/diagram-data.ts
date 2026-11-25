/**
 * Content model for the interactive Content Sources architecture diagram.
 *
 * Everything here is derived from the upstream documentation so the diagram
 * stays answerable to a source rather than to memory:
 *
 *   - the component inventory and its wiring come from `docs/architecture.md`
 *     and the Gaphor export it embeds (`architecture.svg`)
 *   - the introspection, snapshot and template step sequences come from
 *     `docs/workflows/*.md` and `docs/tasking_system/tasking_system.md`
 *
 * Those documents are synced into `src/content/docs/content-sources-backend/`,
 * which is regenerated on every `npm run sync`. This file is not: when the
 * upstream docs change, the drift has to be carried across by hand.
 */

/**
 * What a component *is*, which is what the node colour encodes.
 *
 * Three categories carry a hue and the rest fold into `external`. That cap is
 * not an aesthetic choice: a node-link diagram puts every pair of colours on
 * screen at once, and only three slots of the validated palette clear the
 * all-pairs colour-vision floors. See `diagram.css` for the palette itself.
 */
export type Category = 'service' | 'content' | 'store' | 'external' | 'actor';

/** The three data paths a reader can trace through the system view. */
export type FlowId = 'introspection' | 'snapshot' | 'template';

export interface ComponentNode {
  id: string;
  label: string;
  /** Short qualifier shown under the label, e.g. "Go · HTTP". */
  kind: string;
  category: Category;
  /** Prose shown in the detail panel when the node is selected. */
  detail: string;
  /** Flows this component takes part in. Empty means "always shown, never highlighted". */
  flows: FlowId[];
  position: { x: number; y: number };
}

export interface ComponentEdge {
  id: string;
  source: string;
  target: string;
  /**
   * What moves along this hop. Omitted where the target's own name already
   * says it — "Redis / Cache" needs no edge reading "cache" — which keeps four
   * labels off the one stretch of canvas the API's platform calls share.
   */
  label?: string;
  flows: FlowId[];
  /** Sides the edge leaves from and arrives at, so the routing stays legible. */
  from: Side;
  to: Side;
  /**
   * Distance from the source handle before the edge turns, i.e. which lane it
   * runs in. The API calls five platform services from one handle; without a
   * lane each, they stack into a single horizontal line that reads as one bus
   * and their labels land on top of each other.
   */
  offset?: number;
}

export type Side = 'top' | 'right' | 'bottom' | 'left';

// ---------------------------------------------------------------------------
// System view
// ---------------------------------------------------------------------------

export const SYSTEM_NODES: ComponentNode[] = [
  {
    id: 'user',
    label: 'User',
    kind: 'Console / UI',
    category: 'actor',
    detail:
      'A system administrator working in the Hybrid Cloud Console, or another service such as Image Builder calling the API directly. Defines repositories and templates and searches package data.',
    flows: ['introspection', 'snapshot', 'template'],
    position: { x: 0, y: 260 },
  },
  {
    id: 'system',
    label: 'Managed RHEL System',
    kind: 'Registered host',
    category: 'actor',
    detail:
      'A RHEL host registered against a content template. It resolves its repository configuration through Candlepin and then pulls RPMs directly from the Pulp content server.',
    flows: ['template'],
    position: { x: 900, y: 830 },
  },

  {
    id: 'api',
    label: 'Repositories API',
    kind: 'Go · HTTP',
    category: 'service',
    detail:
      'The content-sources-backend API server, served under /api/content-sources/v1/. It validates input, enforces access through RBAC, reads and writes the database, and enqueues asynchronous work instead of doing it inline. It also reaches the upstream repository directly to validate a URL at the point a repository is added. Recommended minimum of 3 pods, ~30 MB each.',
    flows: ['introspection', 'snapshot', 'template'],
    position: { x: 300, y: 260 },
  },
  {
    id: 'workers',
    label: 'Task Workers',
    kind: 'Go · worker pool',
    category: 'service',
    detail:
      'A separate process running a pool of worker goroutines plus a heartbeat listener. Each worker dequeues a task, runs its registered handler (introspect, snapshot, update-template-content, …) and marks it finished. Tasks are written to be idempotent so a timed-out task can be requeued. Recommended minimum of 3 pods, ~35 MB each.',
    flows: ['introspection', 'snapshot', 'template'],
    position: { x: 600, y: 450 },
  },

  {
    id: 'psql',
    label: 'PostgreSQL',
    kind: 'Database + task queue',
    category: 'store',
    detail:
      'Holds every piece of user data — repository configurations, introspected package and advisory metadata, snapshots and templates — and doubles as the task queue. The API enqueues into it, workers block on a dequeue against it, and task cancellation rides a Postgres NOTIFY channel. Losing it means losing all user data; it must be restored from backup.',
    flows: ['introspection', 'snapshot', 'template'],
    position: { x: 600, y: 260 },
  },
  {
    id: 'redis',
    label: 'Redis',
    kind: 'Cache',
    category: 'store',
    detail:
      'Caches RBAC responses to keep permission checks off the critical path. If it is unavailable the API still works, just with higher latency while the cache refills.',
    flows: [],
    position: { x: 600, y: 0 },
  },
  {
    id: 's3',
    label: 'Central S3 Bucket',
    kind: 'Object storage',
    category: 'store',
    detail:
      'Where Pulp puts the artifacts it downloads — the RPMs themselves and the generated repository metadata. This is the bulk of what a snapshot actually costs to keep.',
    flows: ['snapshot', 'template'],
    position: { x: 1200, y: 450 },
  },

  {
    id: 'pulp',
    label: 'Pulp',
    kind: 'Content service',
    category: 'content',
    detail:
      'The versioning engine behind snapshots, maintained by the Pulp team and driven through the Zest OpenAPI client. Content Sources creates Domains, Remotes, Repositories, Publications and Distributions in it. Pulp itself is a database, an API server, a content server and its own workers.',
    flows: ['snapshot', 'template'],
    position: { x: 900, y: 450 },
  },
  {
    id: 'candlepin',
    label: 'Candlepin',
    kind: 'Subscription service',
    category: 'content',
    detail:
      'Represents a content template to registered systems. A template becomes a Candlepin Environment holding Content objects, attached to a Product and Pool. Assigning a system to that environment is what makes the system pull from the snapshot.',
    flows: ['template'],
    position: { x: 900, y: 640 },
  },

  {
    id: 'yum',
    label: 'Remote Yum Repository',
    kind: 'Upstream source',
    category: 'external',
    detail:
      'The upstream repository being tracked — a Red Hat CDN repository or a third-party URL. This is where all content originates. Introspection reads only its metadata; snapshotting copies its RPMs.',
    flows: ['introspection', 'snapshot'],
    position: { x: 0, y: 640 },
  },
  {
    id: 'rbac',
    label: 'RBAC Service',
    kind: 'Platform',
    category: 'external',
    detail:
      'insights-rbac. Answers whether the requesting principal may perform the action. If it is unavailable, user actions cannot be performed at all.',
    flows: [],
    position: { x: 900, y: 40 },
  },
  {
    id: 'notifications',
    label: 'Notifications',
    kind: 'Platform · Kafka',
    category: 'external',
    detail:
      'Kafka carries events for repository and template changes to the platform notifications service, which is what ultimately emails the user. Kafka is used only for notifications — it is no longer part of the tasking path.',
    flows: [],
    position: { x: 300, y: 0 },
  },
  {
    id: 'roadmap',
    label: 'Roadmap API',
    kind: 'Platform',
    category: 'external',
    detail:
      'Consumes package search results together with their originating package sources.',
    flows: [],
    position: { x: 1200, y: 80 },
  },
  {
    id: 'feature',
    label: 'Feature Service API',
    kind: 'Platform',
    category: 'external',
    detail:
      'Checks whether the requesting account is entitled to RHEL content.',
    flows: [],
    position: { x: 1200, y: 190 },
  },
];

export const SYSTEM_EDGES: ComponentEdge[] = [
  { id: 'user-api', source: 'user', target: 'api', label: 'HTTPS', flows: ['introspection', 'snapshot', 'template'], from: 'right', to: 'left' },

  // The API's calls out to the platform. Each gets its own lane.
  { id: 'api-notifications', source: 'api', target: 'notifications', label: 'events', flows: [], from: 'top', to: 'bottom' },
  { id: 'notifications-user', source: 'notifications', target: 'user', label: 'email', flows: [], from: 'left', to: 'top' },
  { id: 'api-redis', source: 'api', target: 'redis', flows: [], from: 'top', to: 'bottom', offset: 40 },
  { id: 'api-rbac', source: 'api', target: 'rbac', flows: [], from: 'top', to: 'bottom', offset: 78 },
  { id: 'api-roadmap', source: 'api', target: 'roadmap', flows: [], from: 'top', to: 'bottom', offset: 116 },
  { id: 'api-feature', source: 'api', target: 'feature', flows: [], from: 'top', to: 'left', offset: 154 },

  // The spine: request in, task queued, worker picks it up, content moves.
  { id: 'api-psql', source: 'api', target: 'psql', label: 'enqueue \u00b7 r/w', flows: ['introspection', 'snapshot', 'template'], from: 'right', to: 'left' },
  { id: 'psql-workers', source: 'psql', target: 'workers', label: 'dequeue', flows: ['introspection', 'snapshot', 'template'], from: 'bottom', to: 'top' },
  { id: 'workers-psql', source: 'workers', target: 'psql', label: 'results', flows: ['introspection', 'snapshot', 'template'], from: 'right', to: 'right' },
  { id: 'workers-yum', source: 'workers', target: 'yum', label: 'repodata', flows: ['introspection'], from: 'left', to: 'right' },
  { id: 'workers-pulp', source: 'workers', target: 'pulp', label: 'snapshot (Zest)', flows: ['snapshot', 'template'], from: 'right', to: 'left' },
  { id: 'workers-candlepin', source: 'workers', target: 'candlepin', label: 'template entities', flows: ['template'], from: 'bottom', to: 'left' },
  { id: 'pulp-yum', source: 'pulp', target: 'yum', label: 'sync RPMs', flows: ['snapshot'], from: 'bottom', to: 'bottom', offset: 60 },
  { id: 'pulp-s3', source: 'pulp', target: 's3', label: 'artifacts', flows: ['snapshot', 'template'], from: 'right', to: 'left' },

  // A registered host resolves its config through Candlepin, then pulls content.
  { id: 'system-candlepin', source: 'system', target: 'candlepin', label: 'rhc connect', flows: ['template'], from: 'top', to: 'bottom' },
  { id: 'system-pulp', source: 'system', target: 'pulp', label: 'dnf install', flows: ['template'], from: 'right', to: 'right' },
];

// ---------------------------------------------------------------------------
// Workflow view
// ---------------------------------------------------------------------------

export interface WorkflowStep {
  /** Which component performs this step; drives the step's colour. */
  owner: Category;
  /** Component name shown as the step's eyebrow. */
  ownerLabel: string;
  label: string;
  detail: string;
}

export interface Workflow {
  id: FlowId;
  label: string;
  tagline: string;
  /** Where the sequence starts, in the upstream docs' own words. */
  trigger: string;
  steps: WorkflowStep[];
}

export const WORKFLOWS: Workflow[] = [
  {
    id: 'introspection',
    label: 'Introspection',
    tagline: 'Learn what is in a repository without copying it',
    trigger:
      'Hourly job picking up anything not introspected in the last 24h, or an explicit API / UI / CLI request.',
    steps: [
      {
        owner: 'service',
        ownerLabel: 'Repositories API',
        label: 'Enqueue introspect task',
        detail:
          'The API writes an "introspect" task into the Postgres-backed queue and returns immediately. Nothing is downloaded on the request path.',
      },
      {
        owner: 'store',
        ownerLabel: 'PostgreSQL',
        label: 'Task waits in the queue',
        detail:
          'The queue is a table in the same database as the application data, so enqueueing a task and writing the row it refers to are part of one system.',
      },
      {
        owner: 'service',
        ownerLabel: 'Task Worker',
        label: 'Dequeue and claim',
        detail:
          'A worker goroutine blocks on a dequeue for the task types it handles, claims this one, and starts refreshing a heartbeat so the pool can requeue it if the worker dies.',
      },
      {
        owner: 'external',
        ownerLabel: 'Remote Yum Repository',
        label: 'Fetch repodata/repomd.xml',
        detail:
          'yummy downloads the repository index, which lists the other metadata files available.',
      },
      {
        owner: 'external',
        ownerLabel: 'Remote Yum Repository',
        label: 'Download primary, updateinfo, group',
        detail:
          'primary carries package information, updateinfo carries advisories and errata, and group / group_gz carries package groups and environments. No RPMs are downloaded.',
      },
      {
        owner: 'service',
        ownerLabel: 'Task Worker',
        label: 'Parse metadata',
        detail:
          'yummy parses the downloaded files into packages, advisories and package groups.',
      },
      {
        owner: 'store',
        ownerLabel: 'PostgreSQL',
        label: 'Store metadata',
        detail:
          'The parsed records are written to the database and the task is marked complete.',
      },
      {
        owner: 'service',
        ownerLabel: 'Repositories API',
        label: 'Searchable through the API',
        detail:
          'Image Builder and the UI can now list repositories in the organisation and search packages within them. Content is still served from the external URL — this service hosts no RPMs for an introspected repository.',
      },
    ],
  },
  {
    id: 'snapshot',
    label: 'Snapshotting',
    tagline: 'Freeze a full copy of a repository at a point in time',
    trigger:
      'A cron job every 15 minutes covering ~1/96 of repositories per run (so each is snapshotted about daily), or an explicit API request.',
    steps: [
      {
        owner: 'service',
        ownerLabel: 'Repositories API',
        label: 'Enqueue snapshot task',
        detail:
          'A "snapshot" task is queued with the repository UUID and org in its payload.',
      },
      {
        owner: 'service',
        ownerLabel: 'Task Worker',
        label: 'Dequeue and resolve domain',
        detail:
          'SnapshotHandler unmarshals the payload and calls FetchOrCreateDomain for the org. Red Hat content lives in one shared domain; each organisation gets its own.',
      },
      {
        owner: 'content',
        ownerLabel: 'Pulp',
        label: 'Create Remote',
        detail:
          'A Remote records where to pull the content from — the upstream repository URL and any client credentials.',
      },
      {
        owner: 'content',
        ownerLabel: 'Pulp',
        label: 'Create Repository',
        detail:
          'The Pulp Repository is the container that will hold every generated version of this content over time.',
      },
      {
        owner: 'content',
        ownerLabel: 'Pulp',
        label: 'Sync → repository version',
        detail:
          'Pulp pulls the RPMs and metadata from the Remote and produces an immutable repository version. This is the slow step: every RPM is downloaded.',
      },
      {
        owner: 'store',
        ownerLabel: 'Central S3 Bucket',
        label: 'Artifacts land in object storage',
        detail:
          'The downloaded RPMs and generated metadata are stored as Pulp artifacts.',
      },
      {
        owner: 'content',
        ownerLabel: 'Pulp',
        label: 'Create Publication',
        detail:
          'A Publication generates fresh yum metadata for that repository version.',
      },
      {
        owner: 'content',
        ownerLabel: 'Pulp',
        label: 'Create Distribution',
        detail:
          'A Distribution exposes the publication on the content server at /pulp/content/<domain>/<distribution_path>.',
      },
      {
        owner: 'content',
        ownerLabel: 'Pulp',
        label: 'Create Content Guard (optional)',
        detail:
          'Depending on configuration, a content guard restricts who may read the distribution.',
      },
      {
        owner: 'store',
        ownerLabel: 'PostgreSQL',
        label: 'Record the snapshot',
        detail:
          'The snapshot row is written, joining the version history for that repository. It can now be consumed directly through a config.repo file, by Image Builder for a given date, or inside a template.',
      },
    ],
  },
  {
    id: 'template',
    label: 'Content Templates',
    tagline: 'Combine snapshots into a baseline a system can subscribe to',
    trigger:
      'A user creates or updates a content template through the API, selecting snapshots from Red Hat and custom repositories.',
    steps: [
      {
        owner: 'store',
        ownerLabel: 'PostgreSQL',
        label: 'Store template + associations',
        detail:
          'The template is written with its associations to the repositories it includes.',
      },
      {
        owner: 'service',
        ownerLabel: 'Repositories API',
        label: 'Enqueue update-template-content',
        detail:
          'A task is started to reconcile the external systems with the template that was just stored.',
      },
      {
        owner: 'content',
        ownerLabel: 'Pulp',
        label: 'Create / update distributions',
        detail:
          'Red Hat content is served at /pulp/content/<red_hat_domain>/templates/<template_uuid>/ and custom content at /pulp/content/<custom_domain>/templates/<template_uuid>/<repository_uuid>/ — different domains, so different paths.',
      },
      {
        owner: 'content',
        ownerLabel: 'Candlepin',
        label: 'Product and Pool',
        detail:
          'A Product holding the custom repositories is created if absent, along with a Pool acting as its subscription. Currently one custom product and one custom pool per organisation.',
      },
      {
        owner: 'content',
        ownerLabel: 'Candlepin',
        label: 'Create Content objects',
        detail:
          'Content objects are created for custom content and added to the product. Red Hat content objects already exist and are reused.',
      },
      {
        owner: 'content',
        ownerLabel: 'Candlepin',
        label: 'Create Environment',
        detail:
          'The Environment is the template as Candlepin sees it. On update, new content is promoted to or demoted from this environment; on delete, the environment is removed.',
      },
      {
        owner: 'content',
        ownerLabel: 'Candlepin',
        label: 'Promote content to the environment',
        detail:
          'Promotion is what makes the content visible to systems assigned to the environment.',
      },
      {
        owner: 'actor',
        ownerLabel: 'Managed RHEL System',
        label: 'Register against the template',
        detail:
          'rhc connect --content-template <name> associates the host with the Candlepin environment, which writes the repository configuration on the host.',
      },
      {
        owner: 'actor',
        ownerLabel: 'Managed RHEL System',
        label: 'dnf install pulls from the snapshot',
        detail:
          'The host now resolves packages against the frozen snapshot paths in Pulp rather than the upstream repositories.',
      },
    ],
  },
];

export const FLOW_LABEL: Record<FlowId, string> = {
  introspection: 'Introspection',
  snapshot: 'Snapshotting',
  template: 'Content Templates',
};

export const CATEGORY_LABEL: Record<Category, string> = {
  service: 'Content Sources',
  content: 'Content plane',
  store: 'Data store',
  external: 'Platform / upstream',
  actor: 'Actor',
};
