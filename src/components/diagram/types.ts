/**
 * Shape of the content behind an interactive architecture diagram.
 *
 * `ArchitectureDiagram.tsx` renders any `DiagramSpec`; each system it draws
 * has its own data module (`content-sources-data.ts`, `patchman-data.ts`) and
 * a thin wrapper component that the MDX page mounts.
 */

/**
 * What a component *is*, which is what the node colour encodes.
 *
 * Three categories carry a hue and the rest fold into `external`. That cap is
 * not an aesthetic choice: a node-link diagram puts every pair of colours on
 * screen at once, and only three slots of the validated palette clear the
 * all-pairs colour-vision floors. See `diagram.css` for the palette itself.
 *
 * The slots are fixed; what each one *means* is per diagram, through
 * `DiagramSpec.categoryLabel`.
 */
export type Category = 'service' | 'content' | 'store' | 'external' | 'actor';

export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface ComponentNode<F extends string = string> {
  id: string;
  label: string;
  /** Short qualifier shown under the label, e.g. "Go · HTTP". */
  kind: string;
  category: Category;
  /** Prose shown in the detail panel when the node is selected. */
  detail: string;
  /** Flows this component takes part in. Empty means "always shown, never highlighted". */
  flows: F[];
  /** Absolute canvas position, even for a node inside a group. */
  position: { x: number; y: number };
  /** Set the label in monospace, for identifiers such as Kafka topic names. */
  mono?: boolean;
  /** Id of the group this node sits inside. */
  group?: string;
}

/**
 * A labelled region that contains other nodes: what runs together, e.g. one
 * application's deployments, or a database holding several tables. It is
 * selectable like a node, edges may attach to it, and groups may nest.
 */
export interface GroupNode<F extends string = string> {
  id: string;
  label: string;
  kind: string;
  category: Category;
  detail: string;
  flows: F[];
  /** Absolute canvas position, even for a group inside another group. */
  position: { x: number; y: number };
  size: { width: number; height: number };
  /** Id of the group this group sits inside. */
  group?: string;
}

export interface ComponentEdge<F extends string = string> {
  id: string;
  source: string;
  target: string;
  /**
   * What moves along this hop. Omitted where the target's own name already
   * says it, which keeps labels off the busiest stretches of canvas.
   */
  label?: string;
  flows: F[];
  /** Sides the edge leaves from and arrives at, so the routing stays legible. */
  from: Side;
  to: Side;
  /**
   * Distance from the source handle before the edge turns, i.e. which lane it
   * runs in. Edges leaving one handle need a lane each, or they stack into a
   * single line and their labels land on top of each other.
   */
  offset?: number;
  /**
   * Absolute y of the horizontal run, for an edge that leaves and arrives
   * vertically (and `centerX` for one that runs sideways). Defaults to halfway.
   * Edges crossing the same gap need a lane each, or their runs overlap and
   * read as one line.
   */
  centerY?: number;
  centerX?: number;
  /**
   * Nudge the label off the middle of the path, in pixels. For two parallel
   * edges between the same nodes, whose labels would otherwise collide.
   */
  labelShift?: { x?: number; y?: number };
  /** Arrowheads at both ends: a request whose response is the point. */
  both?: boolean;
}

export interface WorkflowStep {
  /** Which kind of component performs this step; drives the step's colour. */
  owner: Category;
  /** Component name shown as the step's eyebrow. */
  ownerLabel: string;
  label: string;
  detail: string;
}

export interface Workflow<F extends string = string> {
  id: F;
  label: string;
  tagline: string;
  /** Where the sequence starts, in the upstream docs' own words. */
  trigger: string;
  steps: WorkflowStep[];
}

/**
 * One hop of a journey: a piece of data crossing one edge.
 *
 * A journey replays a flow as data actually moving: a labelled packet travels
 * edge by edge, and the narration says what it is and what happens when it
 * lands. Highlighting a path shows *where* data goes; a journey shows *what*
 * goes, in what order, and how it changes shape along the way.
 */
export interface Hop {
  /** Id of the edge the data crosses. */
  edge: string;
  /**
   * Travel target-to-source. Used for the response half of a two-way edge,
   * e.g. VMaaS answering the evaluator's request.
   */
  reverse?: boolean;
  /** What is moving, shown on the packet: a few words at most. */
  payload: string;
  /** What this hop is, and what happens when the data arrives. */
  caption: string;
}

export interface DiagramSpec<F extends string = string> {
  nodes: ComponentNode<F>[];
  groups?: GroupNode<F>[];
  edges: ComponentEdge<F>[];
  workflows: Workflow<F>[];
  /** Trace options, in the order they appear in the toolbar. */
  flowLabel: Record<F, string>;
  /**
   * Step-by-step data journeys, keyed by flow. A flow without one can still be
   * traced, just not played.
   */
  journeys?: Partial<Record<F, Hop[]>>;
  /** What each colour slot means in this diagram, in legend order. */
  categoryLabel: Record<Category, string>;
}
