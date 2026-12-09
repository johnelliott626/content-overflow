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
export type FlowId = 'introspection' | 'snapshot' | 'template' | 'copr' | 'partner';

// ---------------------------------------------------------------------------
// System view
// ---------------------------------------------------------------------------

/*
 * Grouped by where things run: the shared console platform services along the
 * top, this application (its API, workers and stores) on the left, and Pulp
 * with its object storage beside it, since the Pulp team runs it separately.
 * Candlepin, the upstream repository and the actors belong to none of these.
 *
 * Columns are a 300px pitch; the API's calls up to the platform each run in
 * their own lane (`centerY`) between the two bands.
 */
const C = [0, 300, 600, 900, 1200] as const;

const GROUPS: GroupNode<FlowId>[] = [
  {
    id: 'platform',
    label: 'Hybrid Cloud Console platform',
    kind: 'shared platform services',
    category: 'external',
    detail:
      'Services every console application relies on, run by the platform rather than by Content Sources. The API calls them on the request path: RBAC for every permission check, the feature service for entitlements, Roadmap for package search, and Kafka for notifications.',
    flows: [],
    position: { x: 270, y: -40 },
    size: { width: 1150, height: 120 },
  },
  {
    id: 'backend',
    label: 'content-sources-backend',
    kind: 'this application',
    category: 'service',
    detail:
      'What this repository deploys: the API, an optional Copr consumer alongside it, and task workers in a separate deployment (at least 3 pods each, ~30 MB and ~35 MB), with the application\u2019s own PostgreSQL database and Redis cache. The database is also the task queue, so the API and workers share nothing else.',
    flows: ['introspection', 'snapshot', 'template', 'copr', 'partner'],
    position: { x: 270, y: 200 },
    size: { width: 850, height: 510 },
  },
  {
    id: 'pulp_svc',
    label: 'Pulp',
    kind: 'run by the Pulp team',
    category: 'content',
    detail:
      'A separate service maintained by the Pulp team: its own database, API server, content server and workers, with the artifacts it downloads kept in object storage. Content Sources drives it over its API; registered systems download from its content server directly. If its database is lost it must be restored from backup.',
    flows: ['snapshot', 'template', 'copr', 'partner'],
    position: { x: 1230, y: 400 },
    size: { width: 550, height: 140 },
  },
];

const SYSTEM_NODES: ComponentNode<FlowId>[] = [
  {
    id: 'copr', label: 'Copr', kind: 'RPM build system', category: 'external',
    detail: 'Each project builds for one or more targets called chroots. Copr maintains a cumulative Pulp repository for each project and chroot.',
    flows: ['copr'], position: { x: 1560, y: 280 },
  },
  {
    id: 'build-events', label: 'Copr build events', kind: 'Kafka topic', category: 'external',
    detail: 'Copr emits a build-end event for each finished chroot. The configured consumer topic defaults to copr.build.events.',
    flows: ['copr'], position: { x: 1200, y: 280 },
  },
  {
    id: 'ingest', label: 'copr-ingest', kind: 'Kafka consumer', category: 'service', group: 'backend',
    detail: 'An optional process in the service deployment validates build events and writes snapshot tasks to PostgreSQL.',
    flows: ['copr'], position: { x: 900, y: 280 },
  },
  {
    id: 'user',
    label: 'User',
    kind: 'Console / UI',
    category: 'actor',
    detail:
      'A system administrator working in the Hybrid Cloud Console, or another service such as Image Builder calling the API directly. Defines repositories and templates and searches package data.',
    flows: ['introspection', 'snapshot', 'template', 'partner'],
    position: { x: C[0], y: 280 },
  },
  {
    id: 'system',
    label: 'Managed RHEL System',
    kind: 'Registered host',
    category: 'actor',
    detail:
      'A RHEL host registered against a content template. It resolves its repository configuration through Candlepin and then pulls RPMs directly from the Pulp content server.',
    flows: ['template'],
    position: { x: 1260, y: 800 },
  },

  {
    id: 'api',
    label: 'Repositories API',
    kind: 'Go · HTTP',
    group: 'backend',
    category: 'service',
    detail:
      'The content-sources-backend API server, served under /api/content-sources/v1/. It validates input, enforces access through RBAC, reads and writes the database, and enqueues asynchronous work instead of doing it inline. It also reaches the upstream repository directly to validate a URL at the point a repository is added. Recommended minimum of 3 pods, ~30 MB each.',
    flows: ['introspection', 'snapshot', 'template', 'partner'],
    position: { x: C[1], y: 280 },
  },
  {
    id: 'workers',
    label: 'Task Workers',
    kind: 'Go · worker pool',
    group: 'backend',
    category: 'service',
    detail:
      'A separate process running a pool of worker goroutines plus a heartbeat listener. Each worker dequeues a task, runs its registered handler (introspect, snapshot, update-template-content, …) and marks it finished. Tasks are written to be idempotent so a timed-out task can be requeued. Recommended minimum of 3 pods, ~35 MB each.',
    flows: ['introspection', 'snapshot', 'template', 'copr', 'partner'],
    position: { x: C[2], y: 460 },
  },

  {
    id: 'psql',
    label: 'PostgreSQL',
    kind: 'Database + task queue',
    group: 'backend',
    category: 'store',
    detail:
      'Holds every piece of user data — repository configurations, introspected package and advisory metadata, snapshots and templates — and doubles as the task queue. The API enqueues into it, workers block on a dequeue against it, and task cancellation rides a Postgres NOTIFY channel. Losing it means losing all user data; it must be restored from backup.',
    flows: ['introspection', 'snapshot', 'template', 'copr', 'partner'],
    position: { x: C[2], y: 280 },
  },
  {
    id: 'redis',
    label: 'Redis',
    kind: 'Cache',
    group: 'backend',
    category: 'store',
    detail:
      'Caches RBAC responses to keep permission checks off the critical path. If it is unavailable the API still works, just with higher latency while the cache refills.',
    flows: [],
    position: { x: C[1], y: 620 },
  },
  {
    id: 's3',
    label: 'Central S3 Bucket',
    kind: 'Object storage',
    group: 'pulp_svc',
    category: 'store',
    detail:
      'Where Pulp puts the artifacts it downloads — the RPMs themselves and the generated repository metadata. This is the bulk of what a snapshot actually costs to keep.',
    flows: ['snapshot', 'template'],
    position: { x: 1560, y: 460 },
  },

  {
    id: 'pulp',
    label: 'Pulp',
    kind: 'Content service',
    group: 'pulp_svc',
    category: 'content',
    detail:
      'The versioning engine behind snapshots, maintained by the Pulp team and driven through the Zest OpenAPI client. Content Sources creates Domains, Remotes, Repositories, Publications and Distributions in it. Pulp itself is a database, an API server, a content server and its own workers.',
    flows: ['snapshot', 'template', 'copr', 'partner'],
    position: { x: 1260, y: 460 },
  },
  {
    id: 'candlepin',
    label: 'Candlepin',
    kind: 'Subscription service',
    category: 'content',
    detail:
      'Represents a content template to registered systems. A template becomes a Candlepin Environment holding Content objects, attached to a Product and Pool. Assigning a system to that environment is what makes the system pull from the snapshot.',
    flows: ['template'],
    position: { x: C[2], y: 800 },
  },

  {
    id: 'yum',
    label: 'Remote Yum Repository',
    kind: 'Upstream source',
    category: 'external',
    detail:
      'The upstream repository being tracked — a Red Hat CDN repository or a third-party URL. This supplies content for URL-based repositories. Introspection reads only its metadata; snapshotting copies its RPMs.',
    flows: ['introspection', 'snapshot'],
    position: { x: C[0], y: 460 },
  },
  {
    id: 'rbac',
    label: 'RBAC Service',
    kind: 'Platform',
    group: 'platform',
    category: 'external',
    detail:
      'insights-rbac. Answers whether the requesting principal may perform the action. If it is unavailable, user actions cannot be performed at all.',
    flows: [],
    position: { x: C[2], y: 0 },
  },
  {
    id: 'notifications',
    label: 'Notifications',
    kind: 'Platform · Kafka',
    group: 'platform',
    category: 'external',
    detail:
      'Kafka carries events for repository and template changes to the platform notifications service, which is what ultimately emails the user. Copr build events use a separate Kafka topic. Workers claim tasks from PostgreSQL.',
    flows: [],
    position: { x: C[1], y: 0 },
  },
  {
    id: 'roadmap',
    label: 'Roadmap API',
    kind: 'Platform',
    group: 'platform',
    category: 'external',
    detail:
      'Consumes package search results together with their originating package sources.',
    flows: [],
    position: { x: C[3], y: 0 },
  },
  {
    id: 'feature',
    label: 'Feature Service API',
    kind: 'Platform',
    group: 'platform',
    category: 'external',
    detail:
      'Checks whether the requesting account is entitled to RHEL content.',
    flows: [],
    position: { x: C[4], y: 0 },
  },
];

const SYSTEM_EDGES: ComponentEdge<FlowId>[] = [
  { id: 'copr-pulp', source: 'copr', target: 'pulp', label: 'publish version', flows: ['copr'], from: 'bottom', to: 'top' },
  { id: 'copr-events', source: 'copr', target: 'build-events', label: 'build end', flows: ['copr'], from: 'left', to: 'right' },
  { id: 'events-ingest', source: 'build-events', target: 'ingest', flows: ['copr'], from: 'left', to: 'right' },
  { id: 'ingest-psql', source: 'ingest', target: 'psql', label: 'enqueue', flows: ['copr'], from: 'left', to: 'right' },
  { id: 'user-api', source: 'user', target: 'api', label: 'HTTPS', flows: ['introspection', 'snapshot', 'template', 'partner'], from: 'right', to: 'left' },

  // The API's calls up to the platform. Each gets its own lane.
  { id: 'api-notifications', source: 'api', target: 'notifications', label: 'events', flows: [], from: 'top', to: 'bottom' },
  { id: 'notifications-user', source: 'notifications', target: 'user', label: 'email', flows: [], from: 'left', to: 'top' },
  { id: 'api-rbac', source: 'api', target: 'rbac', flows: [], from: 'top', to: 'bottom', centerY: 120 },
  { id: 'api-roadmap', source: 'api', target: 'roadmap', flows: [], from: 'top', to: 'bottom', centerY: 145 },
  { id: 'api-feature', source: 'api', target: 'feature', flows: [], from: 'top', to: 'bottom', centerY: 170 },
  { id: 'api-redis', source: 'api', target: 'redis', flows: [], from: 'bottom', to: 'top' },

  // The spine: request in, task queued, worker picks it up, content moves.
  { id: 'api-psql', source: 'api', target: 'psql', label: 'enqueue \u00b7 r/w', flows: ['introspection', 'snapshot', 'template', 'partner'], from: 'right', to: 'left' },
  { id: 'psql-workers', source: 'psql', target: 'workers', label: 'dequeue', flows: ['introspection', 'snapshot', 'template', 'copr', 'partner'], from: 'bottom', to: 'top', labelShift: { y: 22 } },
  { id: 'workers-psql', source: 'workers', target: 'psql', label: 'results', flows: ['introspection', 'snapshot', 'template', 'copr', 'partner'], from: 'top', to: 'bottom', labelShift: { y: -22 } },
  { id: 'workers-yum', source: 'workers', target: 'yum', label: 'repodata', flows: ['introspection'], from: 'left', to: 'right' },
  { id: 'workers-pulp', source: 'workers', target: 'pulp', label: 'snapshot (Zest)', flows: ['snapshot', 'template', 'copr', 'partner'], from: 'right', to: 'left' },
  { id: 'workers-candlepin', source: 'workers', target: 'candlepin', label: 'template entities', flows: ['template'], from: 'bottom', to: 'top' },
  // Under the backend, so it does not cut through it. Both ends point down, so
  // the run is set by `offset` from the lower end rather than by a lane.
  { id: 'pulp-yum', source: 'pulp', target: 'yum', label: 'sync RPMs', flows: ['snapshot'], from: 'bottom', to: 'bottom', offset: 225 },
  { id: 'pulp-s3', source: 'pulp', target: 's3', label: 'artifacts', flows: ['snapshot', 'template'], from: 'right', to: 'left' },

  // A registered host resolves its config through Candlepin, then pulls content.
  { id: 'system-candlepin', source: 'system', target: 'candlepin', label: 'rhc connect', flows: ['template'], from: 'left', to: 'right' },
  { id: 'system-pulp', source: 'system', target: 'pulp', label: 'dnf install', flows: ['template'], from: 'top', to: 'bottom' },
];

// ---------------------------------------------------------------------------
// Workflow view
// ---------------------------------------------------------------------------


type TracedStep = Omit<Hop, 'caption'> & Workflow<FlowId>['steps'][number];

const coprSteps: TracedStep[] = [
  {
    edge: 'copr-pulp', payload: 'repository version', owner: 'external', ownerLabel: 'Copr',
    label: 'Publish the build target',
    detail: 'Copr adds the RPMs to the Pulp repository for this project and chroot, then publishes the cumulative version.',
  },
  {
    edge: 'copr-events', payload: 'publication href', owner: 'external', ownerLabel: 'Copr',
    label: 'Send one event per chroot',
    detail: 'A build for RHEL 9 on x86_64 and aarch64 emits two build-end events. They share a build ID, but each successful target references its own Pulp publication.',
  },
  {
    edge: 'events-ingest', payload: 'build end', owner: 'service', ownerLabel: 'copr-ingest',
    label: 'Validate the event',
    detail: 'The consumer accepts raw Kafka records and structured CloudEvents. It queues successful builds with a valid publication href, build ID, owner, project and supported RHEL target.',
  },
  {
    edge: 'ingest-psql', payload: 'snapshot task', owner: 'service', ownerLabel: 'copr-ingest',
    label: 'Enqueue create-partner-snapshot',
    detail: 'The task carries the publication href, project, build ID and target details. Configuration supplies the owning Copr org and Pulp domain.',
  },
  {
    edge: 'psql-workers', payload: 'snapshot task', owner: 'service', ownerLabel: 'Task Worker',
    label: 'Claim the queued build',
    detail: 'The worker resolves the configured domain, creating it in Pulp if missing.',
  },
  {
    edge: 'workers-pulp', payload: 'publication href', owner: 'content', ownerLabel: 'Pulp',
    label: 'Resolve the publication',
    detail: 'The publication identifies the stable Copr repository and the specific version built for this target.',
  },
  {
    edge: 'workers-psql', payload: 'repository href', owner: 'service', ownerLabel: 'Task Worker',
    label: 'Match the repository and version',
    detail: 'The worker finds the configuration by Copr repository href or creates an upload repository for this project and chroot. An existing snapshot for the same version ends the task here.',
  },
  {
    edge: 'workers-pulp', payload: 'distribution', owner: 'content', ownerLabel: 'Pulp',
    label: 'Serve the existing publication',
    detail: 'The worker creates a distribution at <repoUUID>/<snapshotIdent> pointing to the publication Copr already built.',
  },
  {
    edge: 'workers-psql', payload: 'snapshot + build ID', owner: 'store', ownerLabel: 'PostgreSQL',
    label: 'Record the snapshot',
    detail: 'The snapshot records the Copr build ID. Ingestion leaves new repositories unmarked and snapshots unpublished. Partner designation and publishing are separate API operations.',
  },
];

const partnerSteps: TracedStep[] = [
  {
    edge: 'user-api', payload: 'partner designation', owner: 'service', ownerLabel: 'Admin API',
    label: 'Designate an upload repository',
    detail: 'An authorized administrator sets the partner flag on an upload repository. This can be a repository created by Copr ingestion.',
  },
  {
    edge: 'api-psql', payload: 'partner flag', owner: 'store', ownerLabel: 'PostgreSQL',
    label: 'Save the repository designation',
    detail: 'The flag belongs to the repository configuration. Each snapshot has its own published flag.',
  },
  {
    edge: 'user-api', payload: 'snapshot selection', owner: 'service', ownerLabel: 'Repositories API',
    label: 'Choose a snapshot to publish',
    detail: 'An authorized caller in the owning org patches the snapshot’s published status. A pending or running publish task on that snapshot blocks a second request.',
  },
  {
    edge: 'api-psql', payload: 'status + task', owner: 'store', ownerLabel: 'PostgreSQL',
    label: 'Save status and enqueue work',
    detail: 'The API updates the published flag, queues update-snapshot-published and records its task ID. Updates for the latest snapshot and affected templates depend on that task.',
  },
  {
    edge: 'psql-workers', payload: 'publish task', owner: 'service', ownerLabel: 'Task Worker',
    label: 'Claim the publish task',
    detail: 'The worker looks up the snapshot and its Pulp distribution path.',
  },
  {
    edge: 'workers-pulp', payload: 'content guard', owner: 'content', ownerLabel: 'Pulp',
    label: 'Update access and the latest URL',
    detail: 'Publishing removes the distribution’s content guard. Unpublishing restores the configured org guard. The worker updates the public latest path, removing it when the last published snapshot is withdrawn.',
  },
  {
    edge: 'api-psql', reverse: true, payload: 'visible snapshots', owner: 'service', ownerLabel: 'Repositories API',
    label: 'Filter another org’s view',
    detail: 'With partner viewing enabled, another org can discover a partner repository with a published snapshot. Its view includes only published snapshots and reports the latest published one.',
  },
  {
    edge: 'user-api', reverse: true, payload: 'repository listing', owner: 'actor', ownerLabel: 'Viewing organisation',
    label: 'See community content',
    detail: 'The API presents the foreign partner repository with community origin. The owner retains its upload repository and can publish later snapshots independently.',
  },
];

function asHop({ edge, reverse, payload, detail }: TracedStep): Hop {
  return { edge, reverse, payload, caption: detail };
}

const WORKFLOWS: Workflow<FlowId>[] = [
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
  {
    id: 'copr', label: 'Copr ingestion',
    tagline: 'Turn a successful build target into a snapshot',
    trigger: 'Copr finishes a build for a chroot and the enabled consumer receives its event.',
    steps: coprSteps,
  },
  {
    id: 'partner', label: 'Partner publishing',
    tagline: 'Share selected snapshots with other organisations',
    trigger: 'An administrator designates an upload repository and its owner chooses a snapshot to share.',
    steps: partnerSteps,
  },
];

// ---------------------------------------------------------------------------
// Journeys — the flows replayed as data moving edge by edge
// ---------------------------------------------------------------------------

/** Request to the API, then a task through the Postgres queue to a worker. */
function queued(request: Hop, task: string, taskCaption: string, claimCaption: string): Hop[] {
  return [
    request,
    { edge: 'api-psql', payload: task, caption: taskCaption },
    { edge: 'psql-workers', payload: task, caption: claimCaption },
  ];
}

const JOURNEYS: Partial<Record<FlowId, Hop[]>> = {
  copr: coprSteps.map(asHop),
  partner: partnerSteps.map(asHop),
  introspection: [
    ...queued(
      { edge: 'user-api', payload: 'repository URL', caption: 'A user, or a service such as Image Builder, adds a repository by URL. The API validates it and checks access through RBAC. The same journey also starts from the hourly job, for anything not introspected in the last 24 hours.' },
      'introspect task',
      'The API stores the repository configuration and writes an "introspect" task into the queue, a table in the same database. It returns at once: nothing is downloaded on the request path.',
      'A worker blocked on a dequeue for this task type claims the task and starts a heartbeat, so the pool can requeue it if the worker dies.',
    ),
    { edge: 'workers-yum', payload: 'GET repomd.xml', caption: 'yummy asks the upstream repository for its index.' },
    { edge: 'workers-yum', reverse: true, payload: 'repomd.xml', caption: 'The index lists the other metadata files the repository offers.' },
    { edge: 'workers-yum', payload: 'GET primary · updateinfo · comps', caption: 'The worker requests only the metadata it needs.' },
    { edge: 'workers-yum', reverse: true, payload: 'metadata', caption: 'primary carries the packages, updateinfo the advisories, and group / comps the package groups and environments. Not a single RPM is downloaded.' },
    { edge: 'workers-psql', payload: 'packages · advisories · groups', caption: 'yummy parses the files, and the records are written to the database. The task is marked complete.' },
    { edge: 'api-psql', reverse: true, payload: 'package rows', caption: 'When someone searches, the API reads the stored metadata.' },
    { edge: 'user-api', reverse: true, payload: 'search results', caption: 'The UI and Image Builder can now search packages in the repository. Content itself is still served from the upstream URL: introspection hosts no RPMs.' },
  ],
  snapshot: [
    ...queued(
      { edge: 'user-api', payload: 'snapshot request', caption: 'A user asks for a snapshot. More often the journey starts from a cron job: every 15 minutes it covers about 1/96 of repositories, so each is snapshotted roughly daily.' },
      'snapshot task',
      'A "snapshot" task is queued, carrying the repository UUID and organisation.',
      'SnapshotHandler picks it up and resolves the Pulp domain for the organisation: one shared domain for Red Hat content, one per organisation for custom content.',
    ),
    { edge: 'workers-pulp', payload: 'Remote · Repository', caption: 'Through the Zest client, the worker creates a Remote (where to pull from, with any client credentials) and a Repository (the container for every version of this content).' },
    { edge: 'workers-pulp', payload: 'sync', caption: 'The worker starts a sync and polls the resulting Pulp task.' },
    { edge: 'pulp-yum', payload: 'GET packages', caption: 'Pulp requests the full content of the upstream repository.' },
    { edge: 'pulp-yum', reverse: true, payload: 'RPMs + metadata', caption: 'Every RPM comes down. This is the slow step, and the one introspection never does.' },
    { edge: 'pulp-s3', payload: 'artifacts', caption: 'The RPMs are stored as artifacts in the central S3 bucket, and Pulp records an immutable repository version. Storage here is the bulk of what a snapshot costs.' },
    { edge: 'workers-pulp', payload: 'Publication · Distribution', caption: 'The worker has Pulp generate fresh yum metadata for that version (a Publication) and serve it at /pulp/content/<domain>/<path> (a Distribution), with a content guard if configured.' },
    { edge: 'workers-pulp', reverse: true, payload: 'version · URL', caption: 'Pulp reports the repository version and where it is served.' },
    { edge: 'workers-psql', payload: 'snapshot row', caption: 'The snapshot is recorded, joining the version history for the repository, and the task completes.' },
    { edge: 'api-psql', reverse: true, payload: 'snapshots', caption: 'The API can now list the repository\u2019s snapshots.' },
    { edge: 'user-api', reverse: true, payload: 'config.repo URL', caption: 'The snapshot is consumable directly through a config.repo file, by Image Builder for a given date, or as part of a content template.' },
  ],
  template: [
    ...queued(
      { edge: 'user-api', payload: 'template', caption: 'A user creates or updates a content template, choosing snapshots from Red Hat and custom repositories.' },
      'template + task',
      'The template and its repository associations are stored, and an update-template-content task is queued to bring Pulp and Candlepin in line with it.',
      'A worker picks up update-template-content.',
    ),
    { edge: 'workers-pulp', payload: 'template distributions', caption: 'Pulp distributions are created or updated per template: /pulp/content/<red_hat_domain>/templates/<uuid>/ for Red Hat content and /pulp/content/<custom_domain>/templates/<uuid>/<repo_uuid>/ for custom content.' },
    { edge: 'workers-candlepin', payload: 'Product · Pool', caption: 'If absent, a Product holding the custom repositories is created, with a Pool acting as its subscription: one of each per organisation.' },
    { edge: 'workers-candlepin', payload: 'Content · Environment', caption: 'Content objects are created for custom content (Red Hat ones already exist), and the template becomes a Candlepin Environment. Promoting content into it makes it visible to systems assigned there.' },
    { edge: 'workers-psql', payload: 'task complete', caption: 'The task completes. The template now exists in all three systems.' },
    { edge: 'system-candlepin', payload: 'rhc connect --content-template', caption: 'A RHEL host registers against the template, which assigns it to the Candlepin environment.' },
    { edge: 'system-candlepin', reverse: true, payload: 'repo config', caption: 'Candlepin returns the environment\u2019s content, and the repository configuration is written on the host, pointing at the template\u2019s Pulp paths.' },
    { edge: 'system-pulp', payload: 'dnf install', caption: 'dnf resolves packages against those paths, not the upstream repositories.' },
    { edge: 'pulp-s3', reverse: true, payload: 'RPM artifacts', caption: 'Pulp\u2019s content server reads the frozen artifacts from S3.' },
    { edge: 'system-pulp', reverse: true, payload: 'RPMs', caption: 'The host installs exactly what was in the snapshot, however much upstream has moved since.' },
  ],
};

const FLOW_LABEL: Record<FlowId, string> = {
  introspection: 'Introspection',
  snapshot: 'Snapshotting',
  template: 'Content Templates',
  copr: 'Copr ingestion',
  partner: 'Partner publishing',
};

const CATEGORY_LABEL: Record<Category, string> = {
  service: 'Content Sources',
  content: 'Content plane',
  store: 'Data store',
  external: 'Platform / upstream',
  actor: 'Actor',
};

export const contentSourcesDiagram: DiagramSpec<FlowId> = {
  nodes: SYSTEM_NODES,
  groups: GROUPS,
  edges: SYSTEM_EDGES,
  workflows: WORKFLOWS,
  journeys: JOURNEYS,
  flowLabel: FLOW_LABEL,
  categoryLabel: CATEGORY_LABEL,
};
