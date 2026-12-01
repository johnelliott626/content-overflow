/**
 * Interactive architecture diagram, rendered from a `DiagramSpec`.
 *
 * Two views over the same system:
 *
 *   System    — the component graph, with the option to trace one data path
 *               through it.
 *   Workflows — the same paths as ordered step sequences.
 *
 * A traced path can also be *played*: a labelled packet carries the data
 * across the graph one edge at a time, painting the path behind it, while a
 * narration line says what the data is and what happens when it lands. See
 * `useJourney.ts`.
 *
 * Selecting a node explains it in the panel underneath. A table of the same
 * content sits below the canvas so nothing is reachable only by pointing at a
 * coloured box.
 *
 * Content lives in one data module per system (see `types.ts`); pages mount a
 * wrapper such as `PatchmanDiagram.tsx` rather than this component, because an
 * Astro island would otherwise serialise the whole spec into the page as props.
 * Colour decisions are documented in `diagram.css`.
 */

import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Background,
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  BackgroundVariant,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';

import type { Category, DiagramSpec, Side } from './types';
import { useJourney } from './useJourney';

import '@xyflow/react/dist/style.css';
import './diagram.css';

type View = 'system' | 'workflows';

/** What the detail panel is currently describing. */
interface Selection {
  name: string;
  kind: string;
  body: string;
  flows?: string[];
}

/** Legend swatch silhouette per colour slot; mirrors the node styles. */
const SWATCH: Record<Category, 'box' | 'dashed' | 'pill'> = {
  service: 'box',
  content: 'box',
  store: 'box',
  external: 'dashed',
  actor: 'pill',
};

// ---------------------------------------------------------------------------
// Node renderers
// ---------------------------------------------------------------------------

const SIDES: ReadonlyArray<readonly [Side, Position]> = [
  ['top', Position.Top],
  ['right', Position.Right],
  ['bottom', Position.Bottom],
  ['left', Position.Left],
];

/**
 * Where on its side each handle sits, so that data going in and data coming
 * out of the same side never share a line.
 *
 * The split is mirrored so that edges between aligned nodes stay straight:
 * downward edges run on the right-hand line (bottom source, top target at
 * 60%), upward ones on the left (40%); rightward edges on the upper line,
 * leftward ones on the lower. A Kafka topic whose producer and consumer both
 * sit below it then shows two parallel lines rather than one ambiguous one.
 *
 * Sideways offsets are fixed pixels from the top rather than percentages, so
 * nodes in one row line up even when a wrapped label makes one taller.
 */
const ANCHOR_OFFSET: Record<Side, { source: CSSProperties; target: CSSProperties }> = {
  top: { source: { left: '40%' }, target: { left: '60%' } },
  bottom: { source: { left: '60%' }, target: { left: '40%' } },
  right: { source: { top: 22 }, target: { top: 34 } },
  left: { source: { top: 34 }, target: { top: 22 } },
};

/**
 * A source and a target handle on each side.
 *
 * Every edge names the side it leaves from and the side it arrives at, which
 * is what keeps a hand-placed graph from routing its edges through unrelated
 * boxes. They are invisible and non-interactive: this diagram is read, not
 * rewired. A group keeps both at the middle of each side: on a box that large
 * a split would put them hundreds of pixels apart.
 */
function Anchors({ centered = false }: { centered?: boolean }) {
  return (
    <>
      {SIDES.map(([name, position]) => (
        <Fragment key={name}>
          <Handle
            type="source"
            id={`s-${name}`}
            position={position}
            style={centered ? undefined : ANCHOR_OFFSET[name].source}
          />
          <Handle
            type="target"
            id={`t-${name}`}
            position={position}
            style={centered ? undefined : ANCHOR_OFFSET[name].target}
          />
        </Fragment>
      ))}
    </>
  );
}

interface ComponentNodeData extends Record<string, unknown> {
  label: string;
  kind: string;
  category: Category;
  mono: boolean;
  dimmed: boolean;
  selected: boolean;
  /** Where a playing journey stands relative to this node. */
  phase?: 'current' | 'visited';
  onSelect: () => void;
}

function ComponentNodeView({ data }: NodeProps) {
  const d = data as ComponentNodeData;
  return (
    <>
      <Anchors />
      <button
        type="button"
        className="csd-node"
        data-category={d.category}
        data-mono={d.mono || undefined}
        data-phase={d.phase}
        data-dimmed={d.dimmed || undefined}
        data-selected={d.selected || undefined}
        aria-pressed={d.selected}
        onClick={d.onSelect}
      >
        <span className="csd-node-label">{d.mono ? breakable(d.label) : d.label}</span>
        <span className="csd-node-kind">{d.kind}</span>
      </button>
    </>
  );
}

/**
 * Offer line breaks after the separators in an identifier, so that
 * `patchman.evaluator.upload` wraps at a dot rather than mid-word. <wbr> rather
 * than a zero-width space keeps the name intact when copied.
 */
function breakable(identifier: string) {
  return identifier.split(/(?<=[.-])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

interface StepNodeData extends Record<string, unknown> {
  index: number;
  ownerLabel: string;
  label: string;
  category: Category;
  selected: boolean;
  onSelect: () => void;
}

function StepNodeView({ data }: NodeProps) {
  const d = data as StepNodeData;
  return (
    <>
      <Anchors />
      <button
        type="button"
        className="csd-step"
        data-category={d.category}
        data-selected={d.selected || undefined}
        aria-pressed={d.selected}
        onClick={d.onSelect}
      >
        <span className="csd-step-head">
          <span className="csd-step-index">{d.index}</span>
          <span>{d.ownerLabel}</span>
        </span>
        <span className="csd-step-label">{d.label}</span>
      </button>
    </>
  );
}

/**
 * A region holding other nodes. Only its caption is clickable, so a click on
 * empty space inside it still pans the canvas and the nodes inside stay
 * reachable.
 */
function GroupNodeView({ data }: NodeProps) {
  const d = data as ComponentNodeData;
  return (
    <div
      className="csd-group-node"
      data-category={d.category}
      data-phase={d.phase}
      data-dimmed={d.dimmed || undefined}
      data-selected={d.selected || undefined}
    >
      <Anchors centered />
      <button
        type="button"
        className="csd-group-caption"
        aria-pressed={d.selected}
        onClick={d.onSelect}
      >
        <span className="csd-node-label">{d.label}</span>
        <span className="csd-node-kind">{d.kind}</span>
      </button>
    </div>
  );
}

const NODE_TYPES = {
  component: ComponentNodeView,
  group: GroupNodeView,
  step: StepNodeView,
};

// ---------------------------------------------------------------------------
// Edge renderer
// ---------------------------------------------------------------------------

interface Packet {
  label: string;
  reverse: boolean;
  durationMs: number;
  /** Changes on every hop start, which restarts the animation. */
  run: number;
  paused: boolean;
  /** Held at its start for the camera: kept out of sight until it sets off. */
  waiting: boolean;
  /** Travel time already covered this hop, for a packet that remounts. */
  elapsed: () => number;
  onArrive: () => void;
}

interface DataEdgeData extends Record<string, unknown> {
  offset: number;
  centerX?: number;
  centerY?: number;
  labelShift?: { x?: number; y?: number };
  packet?: Packet;
}

/**
 * React Flow's smoothstep edge, plus the data in flight on it.
 *
 * The packet is an HTML pill riding the edge's own path through CSS
 * `offset-path`, so it follows every bend exactly and its arrival is a plain
 * `animationend`. A second copy of the path is stroked in step with it, so the
 * data visibly paints the route behind it.
 */
function DataEdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  markerStart,
  label,
  data,
}: EdgeProps) {
  const d = data as DataEdgeData;
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 8,
    offset: d.offset,
    centerX: d.centerX,
    centerY: d.centerY,
  });
  const packet = d.packet;
  const timing: CSSProperties | undefined = packet && {
    animationDuration: `${packet.durationMs}ms`,
    animationPlayState: packet.paused ? 'paused' : 'running',
  };

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        markerStart={markerStart}
        label={label}
        labelX={labelX + (d.labelShift?.x ?? 0)}
        labelY={labelY + (d.labelShift?.y ?? 0)}
      />
      {packet && (
        <TrailView key={`trail-${packet.run}`} packet={packet} path={path} timing={timing} />
      )}
      {packet && (
        <EdgeLabelRenderer>
          <PacketView key={`packet-${packet.run}`} packet={packet} path={path} timing={timing} />
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/**
 * The moving pill. Its start offset is fixed when it mounts: zero for a fresh
 * hop, or the hop clock's elapsed time if React Flow remounted it mid-flight,
 * so it carries on from where it was rather than running the edge again.
 */
function PacketView({
  packet,
  path,
  timing,
}: {
  packet: Packet;
  path: string;
  timing: CSSProperties | undefined;
}) {
  const [delay] = useState(() => -Math.min(packet.elapsed(), packet.durationMs));
  return (
    <div
      className="csd-packet"
      data-reverse={packet.reverse || undefined}
      data-waiting={packet.waiting || undefined}
      style={{ offsetPath: `path('${path}')`, ...timing, animationDelay: `${delay}ms` }}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) packet.onArrive();
      }}
    >
      {packet.label}
    </div>
  );
}

/** The route painted behind the packet; resumes like `PacketView` does. */
function TrailView({
  packet,
  path,
  timing,
}: {
  packet: Packet;
  path: string;
  timing: CSSProperties | undefined;
}) {
  const [delay] = useState(() => -Math.min(packet.elapsed(), packet.durationMs));
  return (
    <path
      className="csd-edge-trail"
      data-reverse={packet.reverse || undefined}
      d={path}
      pathLength={1}
      style={{ ...timing, animationDelay: `${delay}ms` }}
    />
  );
}

const EDGE_TYPES = { data: DataEdgeView };

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

/**
 * Follows Starlight's theme toggle, falling back to the OS setting when the
 * site has not stamped `data-theme` yet.
 */
function useColorMode(): 'light' | 'dark' {
  const [mode, setMode] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const read = () => {
      const stamped = root.dataset.theme;
      if (stamped === 'dark' || stamped === 'light') setMode(stamped);
      else setMode(media.matches ? 'dark' : 'light');
    };

    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    media.addEventListener('change', read);

    return () => {
      observer.disconnect();
      media.removeEventListener('change', read);
    };
  }, []);

  return mode;
}

// ---------------------------------------------------------------------------
// Workflow layout
// ---------------------------------------------------------------------------

const STEP_COLUMNS = 3;
const STEP_X = 300;
const STEP_Y = 165;

/**
 * Serpentine placement: rows alternate direction, so consecutive steps are
 * always adjacent and the sequence reads without a long return edge.
 */
function stepPosition(index: number) {
  const row = Math.floor(index / STEP_COLUMNS);
  const slot = index % STEP_COLUMNS;
  const column = row % 2 === 0 ? slot : STEP_COLUMNS - 1 - slot;
  return { x: column * STEP_X, y: row * STEP_Y, row };
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

/**
 * Zoom controls, in the toolbar rather than floating over the canvas.
 *
 * React Flow's own <Controls> pins itself to a canvas corner, and there is no
 * corner that is reliably empty: the workflow view lays steps out in a
 * serpentine, so which corner holds a node changes with the number of steps.
 */
function ZoomControls() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  return (
    <div className="csd-group" role="group" aria-label="Zoom">
      <button type="button" className="csd-chip" data-nodot onClick={() => zoomOut()} aria-label="Zoom out">
        &minus;
      </button>
      <button type="button" className="csd-chip" data-nodot onClick={() => zoomIn()} aria-label="Zoom in">
        +
      </button>
      <button
        type="button"
        className="csd-chip"
        data-nodot
        onClick={() => fitView({ padding: 0.12 })}
      >
        Fit
      </button>
    </div>
  );
}

export default function ArchitectureDiagram<F extends string>({
  spec,
}: {
  spec: DiagramSpec<F>;
}) {
  return (
    <ReactFlowProvider>
      <Diagram spec={spec as DiagramSpec} />
    </ReactFlowProvider>
  );
}

function Diagram({ spec }: { spec: DiagramSpec }) {
  const colorMode = useColorMode();
  const ids = useId();
  const { nodes: SYSTEM_NODES, edges: SYSTEM_EDGES, workflows: WORKFLOWS } = spec;
  const FLOW_LABEL = spec.flowLabel;
  const CATEGORY_LABEL = spec.categoryLabel;
  const groups = spec.groups ?? [];

  const [view, setView] = useState<View>('system');
  const [flow, setFlow] = useState<string | null>(null);
  const [workflowId, setWorkflowId] = useState<string>(WORKFLOWS[0].id);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);

  // Where a node is, from the diagram's own absolute coordinates. Size comes
  // from the element's offset box, which no viewport transform affects.
  const nodeRect = useCallback(
    (id: string) => {
      const group = groups.find((g) => g.id === id);
      if (group) return { ...group.position, ...group.size };
      const node = SYSTEM_NODES.find((n) => n.id === id);
      if (!node) return null;
      const el = canvasRef.current?.querySelector<HTMLElement>(
        `.react-flow__node[data-id="${CSS.escape(id)}"]`,
      );
      return {
        ...node.position,
        width: el?.offsetWidth || 190,
        height: el?.offsetHeight || 52,
      };
    },
    [SYSTEM_NODES, groups],
  );

  const journey = useJourney(
    flow ? spec.journeys?.[flow] : undefined,
    SYSTEM_EDGES,
    canvasRef,
    nodeRect,
  );
  // A journey takes over the graph's emphasis from the static trace.
  const journeyOn = view === 'system' && journey.index >= 0;

  const labelOf = useCallback(
    (id: string) =>
      SYSTEM_NODES.find((n) => n.id === id)?.label ??
      groups.find((g) => g.id === id)?.label ??
      id,
    [SYSTEM_NODES, groups],
  );

  const workflow = WORKFLOWS.find((w) => w.id === workflowId) ?? WORKFLOWS[0];

  // Selecting a node in one view says nothing about the other.
  const switchView = useCallback((next: View) => {
    setView(next);
    setSelectedId(null);
  }, []);

  const select = useCallback((id: string) => {
    setSelectedId((current) => (current === id ? null : id));
  }, []);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    // The page behind would otherwise still scroll under the wheel.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [fullscreen]);

  // --- system view graph -------------------------------------------------

  const { currentNode, visitedNodes } = journey;
  const phaseOf = useCallback(
    (id: string): ComponentNodeData['phase'] => {
      if (!journeyOn) return undefined;
      if (id === currentNode) return 'current';
      return visitedNodes.has(id) ? 'visited' : undefined;
    },
    [journeyOn, currentNode, visitedNodes],
  );

  const systemNodes = useMemo<Node[]>(() => {
    // React Flow wants a parent ahead of its children, and child positions
    // relative to the parent. The data module uses absolute positions
    // throughout so the grid stays readable there.
    // Groups may nest, so each is placed after its parent.
    const depth = (id: string | undefined): number => {
      const group = groups.find((g) => g.id === id);
      return group ? 1 + depth(group.group) : 0;
    };
    const groupNodes: Node[] = [...groups]
      .sort((a, b) => depth(a.id) - depth(b.id))
      .map((group) => {
        const parent = group.group ? groups.find((g) => g.id === group.group) : undefined;
        return {
          id: group.id,
          type: 'group',
          position: parent
            ? { x: group.position.x - parent.position.x, y: group.position.y - parent.position.y }
            : group.position,
          ...(parent ? { parentId: parent.id, extent: 'parent' as const } : {}),
          style: { width: group.size.width, height: group.size.height },
          draggable: false,
          connectable: false,
          selectable: false,
          data: {
            label: group.label,
            kind: group.kind,
            category: group.category,
            mono: false,
            dimmed: flow !== null && !group.flows.includes(flow),
            selected: selectedId === group.id,
            phase: phaseOf(group.id),
            onSelect: () => select(group.id),
          } satisfies ComponentNodeData,
        };
      });

    const componentNodes: Node[] = SYSTEM_NODES.map((node) => {
      const parent = node.group ? groups.find((g) => g.id === node.group) : undefined;
      return {
        id: node.id,
        type: 'component',
        position: parent
          ? { x: node.position.x - parent.position.x, y: node.position.y - parent.position.y }
          : node.position,
        ...(parent ? { parentId: parent.id, extent: 'parent' as const } : {}),
        draggable: false,
        connectable: false,
        data: {
          label: node.label,
          kind: node.kind,
          category: node.category,
          mono: node.mono ?? false,
          dimmed: flow !== null && !node.flows.includes(flow),
          selected: selectedId === node.id,
          phase: phaseOf(node.id),
          onSelect: () => select(node.id),
        } satisfies ComponentNodeData,
      };
    });

    return [...groupNodes, ...componentNodes];
  }, [SYSTEM_NODES, groups, flow, selectedId, select, phaseOf]);

  const { current: hop, doneEdges, durationMs, run, frozen, cameraReady, elapsed, onArrive } = journey;
  const systemEdges = useMemo<Edge[]>(
    () =>
      SYSTEM_EDGES.map((edge) => {
        const active = flow !== null && edge.flows.includes(flow);
        const dimmed = flow !== null && !active;
        const inFlight = journeyOn && hop?.edge === edge.id;

        // With a journey under way the marching dashes would compete with the
        // packet, so the path is instead drawn solid as the data covers it.
        // Journey state outranks the trace's dimming, in case a hop crosses an
        // edge the static trace does not include.
        let className: string | undefined;
        if (inFlight) className = 'csd-edge-current';
        else if (journeyOn && doneEdges.has(edge.id)) className = 'csd-edge-done';
        else if (dimmed) className = 'csd-edge-dimmed';
        else if (active && !journeyOn) className = 'csd-edge-active';

        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          sourceHandle: `s-${edge.from}`,
          targetHandle: `t-${edge.to}`,
          label: edge.label,
          type: 'data',
          animated: active && !journeyOn,
          className,
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
          ...(edge.both
            ? { markerStart: { type: MarkerType.ArrowClosed, width: 16, height: 16, orient: 'auto-start-reverse' } }
            : {}),
          data: {
            offset: edge.offset ?? 20,
            centerX: edge.centerX,
            centerY: edge.centerY,
            labelShift: edge.labelShift,
            packet:
              inFlight && hop
                ? {
                    label: hop.payload,
                    reverse: hop.reverse ?? false,
                    durationMs,
                    run,
                    // Held at its start while the camera catches up.
                    paused: frozen || !cameraReady,
                    waiting: !cameraReady,
                    elapsed,
                    onArrive,
                  }
                : undefined,
          } satisfies DataEdgeData,
        };
      }),
    [SYSTEM_EDGES, flow, journeyOn, hop, doneEdges, durationMs, run, frozen, cameraReady, elapsed, onArrive],
  );

  // --- workflow view graph ----------------------------------------------

  const workflowNodes = useMemo<Node[]>(
    () =>
      workflow.steps.map((step, index) => {
        const { x, y } = stepPosition(index);
        const id = `${workflow.id}-${index}`;
        return {
          id,
          type: 'step',
          position: { x, y },
          draggable: false,
          connectable: false,
          data: {
            index: index + 1,
            ownerLabel: step.ownerLabel,
            label: step.label,
            category: step.owner,
            selected: selectedId === id,
            onSelect: () => select(id),
          } satisfies StepNodeData,
        };
      }),
    [workflow, selectedId, select],
  );

  const workflowEdges = useMemo<Edge[]>(() => {
    const edges: Edge[] = [];
    for (let i = 0; i < workflow.steps.length - 1; i += 1) {
      const here = stepPosition(i);
      const next = stepPosition(i + 1);
      const sameRow = here.row === next.row;
      // Within a row the sequence runs along the row's direction; between rows
      // it drops straight down.
      const from: Side = sameRow ? (here.row % 2 === 0 ? 'right' : 'left') : 'bottom';
      const to: Side = sameRow ? (here.row % 2 === 0 ? 'left' : 'right') : 'top';

      edges.push({
        id: `${workflow.id}-e${i}`,
        source: `${workflow.id}-${i}`,
        target: `${workflow.id}-${i + 1}`,
        sourceHandle: `s-${from}`,
        targetHandle: `t-${to}`,
        type: 'smoothstep',
        animated: true,
        className: 'csd-edge-active',
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
      });
    }
    return edges;
  }, [workflow]);

  // --- detail panel ------------------------------------------------------

  const selection = useMemo<Selection | null>(() => {
    if (!selectedId) return null;

    if (view === 'system') {
      const node =
        SYSTEM_NODES.find((n) => n.id === selectedId) ??
        groups.find((g) => g.id === selectedId);
      if (!node) return null;
      return {
        name: node.label,
        // A group's colour slot says what it holds, not what it is.
        kind: `${'size' in node ? 'Group' : CATEGORY_LABEL[node.category]} · ${node.kind}`,
        body: node.detail,
        flows: node.flows,
      };
    }

    const index = Number(selectedId.slice(selectedId.lastIndexOf('-') + 1));
    const step = workflow.steps[index];
    if (!step) return null;
    return {
      name: `${index + 1}. ${step.label}`,
      kind: step.ownerLabel,
      body: step.detail,
    };
  }, [SYSTEM_NODES, CATEGORY_LABEL, groups, selectedId, view, workflow]);

  const hasJourneys = Object.keys(spec.journeys ?? {}).length > 0;
  const nodes = view === 'system' ? systemNodes : workflowNodes;
  const edges = view === 'system' ? systemEdges : workflowEdges;

  const root = (
    // `not-content` is Starlight's opt-out from its markdown styling. It is
    // load-bearing: Starlight styles every svg inside page content with
    // `max-width: 100%`, which collapses React Flow's per-edge svg elements to
    // zero width against their zero-width parent, and no edge ever paints.
    <div
      className="csd-root not-content"
      data-fullscreen={fullscreen || undefined}
    >
      <div className="csd-controls">
        <div className="csd-group" role="tablist" aria-label="Diagram view">
          <div className="csd-tabs">
            <button
              type="button"
              role="tab"
              className="csd-tab"
              aria-selected={view === 'system'}
              onClick={() => switchView('system')}
            >
              System
            </button>
            <button
              type="button"
              role="tab"
              className="csd-tab"
              aria-selected={view === 'workflows'}
              onClick={() => switchView('workflows')}
            >
              Workflows
            </button>
          </div>
        </div>

        {view === 'system' ? (
          <div className="csd-group">
            <span className="csd-group-label" id={`${ids}-trace`}>
              Trace
            </span>
            <div className="csd-group" role="group" aria-labelledby={`${ids}-trace`}>
              <button
                type="button"
                className="csd-chip"
                data-nodot
                aria-pressed={flow === null}
                onClick={() => setFlow(null)}
              >
                Everything
              </button>
              {Object.keys(FLOW_LABEL).map((id) => (
                <button
                  key={id}
                  type="button"
                  className="csd-chip"
                  data-nodot
                  aria-pressed={flow === id}
                  onClick={() => setFlow(flow === id ? null : id)}
                >
                  {FLOW_LABEL[id]}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="csd-group">
            <span className="csd-group-label" id={`${ids}-flow`}>
              Workflow
            </span>
            <div className="csd-group" role="group" aria-labelledby={`${ids}-flow`}>
              {WORKFLOWS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className="csd-chip"
                  data-nodot
                  aria-pressed={workflowId === w.id}
                  onClick={() => {
                    setWorkflowId(w.id);
                    setSelectedId(null);
                  }}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <span className="csd-spacer" />

        <ZoomControls />

        <button
          type="button"
          className="csd-chip"
          data-nodot
          aria-pressed={fullscreen}
          onClick={() => setFullscreen((v) => !v)}
        >
          {fullscreen ? 'Exit full screen' : 'Full screen'}
        </button>
      </div>

      {view === 'workflows' && (
        <p className="csd-trigger">
          <strong>Trigger:</strong> {workflow.trigger}
        </p>
      )}

      {view === 'system' && hasJourneys && (
        <JourneyPlayer
          journey={journey}
          flowLabel={flow ? FLOW_LABEL[flow] : null}
          labelOf={labelOf}
        />
      )}

      <div className="csd-canvas" ref={canvasRef}>
        <ReactFlow
          // Remounting on a view change refits the viewport to the new graph.
          // The trace filter deliberately does not remount: it dims in place
          // rather than throwing away the reader's pan and zoom.
          key={view === 'system' ? 'system' : `workflow-${workflow.id}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          // Panning or zooming by hand means the reader wants the camera, so
          // Follow lets go rather than dragging it back. Moves made by the
          // follow loop itself carry no event.
          onMoveStart={(event) => {
            if (event && journey.follow && journeyOn) journey.setFollow(false);
          }}
          // React Flow re-declares `color-scheme` on its own container, so it
          // would otherwise follow the OS rather than Starlight's toggle.
          forceColorMode={colorMode}
          fitView
          fitViewOptions={{ padding: 0.12 }}
          minZoom={0.2}
          maxZoom={1.75}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          proOptions={{ hideAttribution: false }}
        >
          <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
        </ReactFlow>
      </div>

      <div className="csd-below">
        <section className="csd-panel" aria-label="Legend">
          <h3 className="csd-panel-title">Legend</h3>
          <ul className="csd-legend-list">
            {(Object.keys(CATEGORY_LABEL) as Category[]).map((category) => (
              <li className="csd-legend-item" key={category}>
                <span
                  className="csd-swatch"
                  data-shape={SWATCH[category]}
                  style={{ ['--swatch' as string]: `var(--cat-${category})` }}
                />
                {CATEGORY_LABEL[category]}
              </li>
            ))}
          </ul>
        </section>

        <section className="csd-panel" aria-label="Details" aria-live="polite">
          <h3 className="csd-panel-title">Details</h3>
          {selection ? (
            <>
              <p className="csd-detail-name">{selection.name}</p>
              <p className="csd-detail-kind">{selection.kind}</p>
              <p className="csd-detail-body">{selection.body}</p>
              {selection.flows && selection.flows.length > 0 && (
                <div className="csd-detail-flows">
                  {selection.flows.map((id) => (
                    <span className="csd-flow-tag" key={id}>
                      {FLOW_LABEL[id]}
                    </span>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="csd-detail-empty">
              {view === 'system'
                ? hasJourneys
                  ? 'Select a component to see what it does. Use Trace to follow one data path through the system, then Play to watch the data travel along it.'
                  : 'Select a component to see what it does. Use Trace to follow one data path through the system.'
                : 'Select a step to see what happens in it.'}
            </p>
          )}
        </section>
      </div>

      <section className="csd-panel" aria-label="Diagram contents as a table">
        <h3 className="csd-panel-title">
          {view === 'system' ? 'Components' : `${workflow.label} steps`}
        </h3>
        <div className="csd-table-wrap">
          {view === 'system' ? (
            <table className="csd-table">
              <thead>
                <tr>
                  <th scope="col">Component</th>
                  <th scope="col">Category</th>
                  <th scope="col">Role</th>
                </tr>
              </thead>
              <tbody>
                {[...groups, ...SYSTEM_NODES].map((node) => (
                  <tr key={node.id}>
                    <td>{node.label}</td>
                    <td>{'size' in node ? 'Group' : CATEGORY_LABEL[node.category]}</td>
                    <td>{node.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="csd-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Performed by</th>
                  <th scope="col">Step</th>
                  <th scope="col">What happens</th>
                </tr>
              </thead>
              <tbody>
                {workflow.steps.map((step, index) => (
                  <tr key={`${workflow.id}-row-${index}`}>
                    <td>{index + 1}</td>
                    <td>{step.ownerLabel}</td>
                    <td>{step.label}</td>
                    <td>{step.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );

  // Starlight's main pane sets `isolation: isolate`, which traps any z-index
  // inside it below the fixed site header. Full screen has to leave that
  // stacking context, so it renders into <body> instead. The canvas remounts on
  // the way in and out, which refits it to the new size.
  return fullscreen ? createPortal(root, document.body) : root;
}

// ---------------------------------------------------------------------------
// Journey player
// ---------------------------------------------------------------------------

/**
 * Transport controls, a scrubber with one segment per hop, and the narration
 * for the hop in flight. Narration is a live region, so the journey can be
 * followed without seeing the canvas at all.
 */
function JourneyPlayer({
  journey,
  flowLabel,
  labelOf,
}: {
  journey: ReturnType<typeof useJourney>;
  flowLabel: string | null;
  labelOf: (id: string) => string;
}) {
  const { hops, index, current, arrived, finished, playing, speed, follow } = journey;
  const ready = hops.length > 0;
  const started = index >= 0;

  let playText = 'Play';
  if (playing) playText = 'Pause';
  else if (finished) playText = 'Replay';
  else if (started) playText = 'Resume';

  return (
    <section className="csd-player" aria-label="Data journey">
      <div className="csd-player-bar">
        <button
          type="button"
          className="csd-chip csd-play"
          data-nodot
          disabled={!ready}
          onClick={playing ? journey.pause : journey.play}
        >
          <span aria-hidden="true">{playing ? '\u275a\u275a' : '\u25b6'}</span> {playText}
        </button>
        <button
          type="button"
          className="csd-chip"
          data-nodot
          disabled={!ready || index <= 0}
          onClick={() => journey.step(index - 1)}
          aria-label="Previous hop"
        >
          &lsaquo; Back
        </button>
        <button
          type="button"
          className="csd-chip"
          data-nodot
          disabled={!ready || finished}
          onClick={() => journey.step(arrived || !started ? index + 1 : index)}
          aria-label="Next hop"
        >
          Next &rsaquo;
        </button>
        <button
          type="button"
          className="csd-chip"
          data-nodot
          disabled={!started}
          onClick={journey.reset}
        >
          Reset
        </button>

        {ready && (
          <ol className="csd-scrubber" aria-label="Hops">
            {hops.map((hop, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="csd-scrub"
                  data-state={
                    i < index || (i === index && arrived)
                      ? 'done'
                      : i === index
                        ? 'current'
                        : undefined
                  }
                  aria-current={i === index ? 'step' : undefined}
                  aria-label={`Hop ${i + 1}: ${hop.payload}, ${labelOf(hop.from)} to ${labelOf(hop.to)}`}
                  title={`${i + 1}. ${hop.payload}`}
                  onClick={() => journey.step(i)}
                />
              </li>
            ))}
          </ol>
        )}

        <button
          type="button"
          className="csd-chip"
          data-nodot
          aria-pressed={speed === 2}
          onClick={() => journey.setSpeed(speed === 2 ? 1 : 2)}
        >
          2&times; speed
        </button>
        <button
          type="button"
          className="csd-chip"
          data-nodot
          aria-pressed={follow}
          onClick={() => journey.setFollow(!follow)}
          title="Move the camera with the data"
        >
          Follow
        </button>
      </div>

      <p className="csd-narration" aria-live="polite">
        {!flowLabel ? (
          <>Choose a path under <strong>Trace</strong>, then press <strong>Play</strong> to watch the data move through it, one hop at a time.</>
        ) : !ready ? (
          <>{flowLabel} can be traced but has no journey to play yet.</>
        ) : !current ? (
          <>
            Press <strong>Play</strong> to send one piece of data through{' '}
            <strong>{flowLabel}</strong>: {hops.length} hops, starting with{' '}
            <span className="csd-payload">{hops[0].payload}</span> leaving{' '}
            {labelOf(hops[0].from)}.
          </>
        ) : (
          <>
            <span className="csd-narration-step">
              {index + 1}/{hops.length}
            </span>
            <span className="csd-narration-route">
              {labelOf(current.from)} &rarr; {labelOf(current.to)}
            </span>
            <span className="csd-payload">{current.payload}</span>
            <span className="csd-narration-text">{current.caption}</span>
          </>
        )}
      </p>
    </section>
  );
}
