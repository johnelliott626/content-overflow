/**
 * Interactive architecture diagram for content-sources-backend.
 *
 * Two views over the same system:
 *
 *   System    — the component graph, with the option to trace one data path
 *               (introspection, snapshotting, templates) through it.
 *   Workflows — the same three paths as ordered step sequences.
 *
 * Selecting a node explains it in the panel underneath. A table of the same
 * content sits below the canvas so nothing is reachable only by pointing at a
 * coloured box.
 *
 * Content lives in `diagram-data.ts`; colour decisions are documented in
 * `diagram.css`.
 */

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';

import {
  CATEGORY_LABEL,
  FLOW_LABEL,
  SYSTEM_EDGES,
  SYSTEM_NODES,
  WORKFLOWS,
  type Category,
  type FlowId,
  type Side,
} from './diagram-data';

import '@xyflow/react/dist/style.css';
import './diagram.css';

type View = 'system' | 'workflows';

/** What the detail panel is currently describing. */
interface Selection {
  name: string;
  kind: string;
  body: string;
  flows?: FlowId[];
}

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
 * A source and a target handle on each side.
 *
 * Every edge names the side it leaves from and the side it arrives at, which
 * is what keeps a hand-placed graph from routing its edges through unrelated
 * boxes. They are invisible and non-interactive: this diagram is read, not
 * rewired.
 */
function Anchors() {
  return (
    <>
      {SIDES.map(([name, position]) => (
        <Fragment key={name}>
          <Handle type="source" id={`s-${name}`} position={position} />
          <Handle type="target" id={`t-${name}`} position={position} />
        </Fragment>
      ))}
    </>
  );
}

interface ComponentNodeData extends Record<string, unknown> {
  label: string;
  kind: string;
  category: Category;
  dimmed: boolean;
  selected: boolean;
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
        data-dimmed={d.dimmed || undefined}
        data-selected={d.selected || undefined}
        aria-pressed={d.selected}
        onClick={d.onSelect}
      >
        <span className="csd-node-label">{d.label}</span>
        <span className="csd-node-kind">{d.kind}</span>
      </button>
    </>
  );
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

const NODE_TYPES = { component: ComponentNodeView, step: StepNodeView };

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

export default function ArchitectureDiagram() {
  return (
    <ReactFlowProvider>
      <Diagram />
    </ReactFlowProvider>
  );
}

function Diagram() {
  const colorMode = useColorMode();

  const [view, setView] = useState<View>('system');
  const [flow, setFlow] = useState<FlowId | null>(null);
  const [workflowId, setWorkflowId] = useState<FlowId>('introspection');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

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
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  // --- system view graph -------------------------------------------------

  const systemNodes = useMemo<Node[]>(
    () =>
      SYSTEM_NODES.map((node) => ({
        id: node.id,
        type: 'component',
        position: node.position,
        draggable: false,
        connectable: false,
        data: {
          label: node.label,
          kind: node.kind,
          category: node.category,
          dimmed: flow !== null && !node.flows.includes(flow),
          selected: selectedId === node.id,
          onSelect: () => select(node.id),
        } satisfies ComponentNodeData,
      })),
    [flow, selectedId, select],
  );

  const systemEdges = useMemo<Edge[]>(
    () =>
      SYSTEM_EDGES.map((edge) => {
        const active = flow !== null && edge.flows.includes(flow);
        const dimmed = flow !== null && !active;
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          sourceHandle: `s-${edge.from}`,
          targetHandle: `t-${edge.to}`,
          label: edge.label,
          type: 'smoothstep',
          pathOptions: { offset: edge.offset ?? 20, borderRadius: 8 },
          animated: active,
          className: active ? 'csd-edge-active' : dimmed ? 'csd-edge-dimmed' : undefined,
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
        };
      }),
    [flow],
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
      const node = SYSTEM_NODES.find((n) => n.id === selectedId);
      if (!node) return null;
      return {
        name: node.label,
        kind: `${CATEGORY_LABEL[node.category]} · ${node.kind}`,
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
  }, [selectedId, view, workflow]);

  const nodes = view === 'system' ? systemNodes : workflowNodes;
  const edges = view === 'system' ? systemEdges : workflowEdges;

  return (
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
            <span className="csd-group-label" id="csd-trace-label">
              Trace
            </span>
            <div className="csd-group" role="group" aria-labelledby="csd-trace-label">
              <button
                type="button"
                className="csd-chip"
                data-nodot
                aria-pressed={flow === null}
                onClick={() => setFlow(null)}
              >
                Everything
              </button>
              {(Object.keys(FLOW_LABEL) as FlowId[]).map((id) => (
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
            <span className="csd-group-label" id="csd-flow-label">
              Workflow
            </span>
            <div className="csd-group" role="group" aria-labelledby="csd-flow-label">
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

      <div className="csd-canvas">
        <ReactFlow
          // Remounting on a view change refits the viewport to the new graph.
          // The trace filter deliberately does not remount: it dims in place
          // rather than throwing away the reader's pan and zoom.
          key={view === 'system' ? 'system' : `workflow-${workflow.id}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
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
            {(
              [
                ['service', 'var(--cat-service)', 'box'],
                ['content', 'var(--cat-content)', 'box'],
                ['store', 'var(--cat-store)', 'box'],
                ['external', 'var(--cat-external)', 'dashed'],
                ['actor', 'var(--cat-actor)', 'pill'],
              ] as const
            ).map(([category, swatch, shape]) => (
              <li className="csd-legend-item" key={category}>
                <span
                  className="csd-swatch"
                  data-shape={shape}
                  style={{ ['--swatch' as string]: swatch }}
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
                ? 'Select a component to see what it does. Use Trace to follow one data path through the system.'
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
                {SYSTEM_NODES.map((node) => (
                  <tr key={node.id}>
                    <td>{node.label}</td>
                    <td>{CATEGORY_LABEL[node.category]}</td>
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
}
