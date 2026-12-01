/**
 * Playback state for a data journey: which hop is in flight, whether it has
 * landed, and the camera that follows it.
 *
 * A hop is "in flight" from the moment it starts until the packet's CSS
 * animation ends and the edge calls `onArrive`. While playing, the next hop
 * starts after a dwell long enough to read the caption. Stepping by hand plays
 * a single hop and stops.
 *
 * Follow tracks the packet itself, frame by frame, rather than framing a hop
 * once when it starts. A route is not the box around its two nodes: lanes,
 * detours under a group and edges that run down the outside of the graph all
 * leave it, and a camera aimed at the box loses the packet exactly there.
 *
 * Positions come from geometry, never from where things are drawn. React
 * Flow's store is no help (the graph is controlled and its nodes are rebuilt
 * on every render, so measured sizes and nested absolute positions are not
 * kept), and the screen is no better: while a hop changes, React Flow
 * re-renders nodes and re-layers edges, and for a frame an element's on-screen
 * box can be nowhere near where it belongs. A camera that chases that frame
 * jumps across the graph. So the packet's position is computed from the path
 * it rides and its current distance along it, and a node's from the diagram's
 * own coordinates.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useReactFlow, type Rect } from '@xyflow/react';

import type { ComponentEdge, Hop } from './types';

export interface ResolvedHop extends Hop {
  /** Node the data leaves. */
  from: string;
  /** Node the data arrives at. */
  to: string;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Travel time grows with the distance covered, so long edges do not blur past. */
function travelMs(bounds: Rect) {
  return clamp((bounds.width + bounds.height) * 1.5, 1000, 3200);
}

/** Furthest the camera pulls back while following, so the packet stays legible. */
const FOLLOW_ZOOM_MIN = 0.5;

/**
 * Time constant of the camera's easing. Small enough that a packet crossing the
 * longest edge at 2× trails the centre by well under a tenth of the canvas;
 * large enough that a jump between hops glides rather than cuts.
 */
const FOLLOW_TAU_MS = 90;

/** How close to the frame's edge the subject may get, as a fraction of it. */
const FRAME_MARGIN = 0.12;

/** Easing while the camera travels to a packet that is waiting for it. */
const CATCH_UP_TAU_MS = 55;

/** Longest a packet waits for the camera before setting off regardless. */
const CAMERA_WAIT_MAX_MS = 1000;

/** Pause on arrival, scaled to how long the caption takes to read. */
function dwellMs(caption: string) {
  return clamp(600 + caption.length * 18, 1500, 4500);
}

/**
 * Point at a percentage along an SVG path string, in the path's own (flow)
 * coordinates. Measured on a hidden path element shared by all diagrams.
 */
let probe: SVGPathElement | null = null;
const lengths = new Map<string, number>();
function pointOnPath(d: string, percent: number): { x: number; y: number } | null {
  if (!probe) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden';
    probe = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.appendChild(probe);
    document.body.appendChild(svg);
  }
  if (probe.getAttribute('d') !== d) probe.setAttribute('d', d);
  let length = lengths.get(d);
  if (length === undefined) {
    length = probe.getTotalLength();
    lengths.set(d, length);
  }
  if (!Number.isFinite(length) || length === 0) return null;
  const p = probe.getPointAtLength((length * clamp(percent, 0, 100)) / 100);
  return { x: p.x, y: p.y };
}

/** Flow-space position of a packet, from the path it rides and how far along it is. */
function packetPoint(packet: HTMLElement) {
  const d = /path\(["'](.*)["']\)/.exec(packet.style.offsetPath)?.[1];
  const distance = parseFloat(getComputedStyle(packet).offsetDistance);
  return d && Number.isFinite(distance) ? pointOnPath(d, distance) : null;
}

export function useJourney(
  hops: Hop[] | undefined,
  edges: ComponentEdge[],
  canvas: RefObject<HTMLDivElement | null>,
  /** Flow-space box of a node or group, from the diagram's own coordinates. */
  nodeRect: (id: string) => Rect | null,
) {
  const { getViewport, setViewport, fitView } = useReactFlow();

  /** Flow-space box around these nodes. */
  const boundsOf = useCallback(
    (ids: string[]): Rect => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const id of ids) {
        const r = nodeRect(id);
        if (!r) continue;
        x0 = Math.min(x0, r.x);
        y0 = Math.min(y0, r.y);
        x1 = Math.max(x1, r.x + r.width);
        y1 = Math.max(y1, r.y + r.height);
      }
      return Number.isFinite(x0)
        ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
        : { x: 0, y: 0, width: 0, height: 0 };
    },
    [nodeRect],
  );

  const resolved = useMemo<ResolvedHop[]>(
    () =>
      (hops ?? []).flatMap((hop) => {
        const edge = edges.find((e) => e.id === hop.edge);
        if (!edge) {
          console.error(`Journey hop references unknown edge "${hop.edge}".`);
          return [];
        }
        return [
          {
            ...hop,
            from: hop.reverse ? edge.target : edge.source,
            to: hop.reverse ? edge.source : edge.target,
          },
        ];
      }),
    [hops, edges],
  );

  const [index, setIndex] = useState(-1);
  const [arrived, setArrived] = useState(false);
  const [playing, setPlaying] = useState(false);
  // Pause freezes a packet mid-edge; it is not the same as "not playing",
  // which is also the state while stepping one hop by hand.
  const [frozen, setFrozen] = useState(false);
  // Bumped on every hop start, so replaying the same hop restarts its animation.
  const [run, setRun] = useState(0);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [follow, setFollow] = useState(true);
  // While following, a packet waits at its start until the camera has reached
  // it. Hops do not always chain end to start, so without this a packet could
  // set off from somewhere the camera is still gliding towards.
  const [cameraReady, setCameraReady] = useState(true);
  const followRef = useRef(follow);
  followRef.current = follow;

  const last = resolved.length - 1;
  const current = index >= 0 ? resolved[index] : undefined;
  const finished = index === last && arrived;

  // A different flow is a different journey.
  useEffect(() => {
    setIndex(-1);
    setArrived(false);
    setPlaying(false);
    setFrozen(false);
  }, [resolved]);

  const go = useCallback((next: number) => {
    setIndex(next);
    setArrived(false);
    setRun((r) => r + 1);
    setCameraReady(!followRef.current);
  }, []);

  // Turning Follow off (or on mid-hop) must never leave a packet waiting.
  useEffect(() => {
    if (!follow) setCameraReady(true);
  }, [follow]);

  useEffect(() => {
    if (!playing || !arrived || !current) return;
    if (index >= last) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => go(index + 1), dwellMs(current.caption) / speed);
    return () => clearTimeout(timer);
  }, [playing, arrived, index, last, current, go, speed]);

  // --- camera -----------------------------------------------------------

  const currentNode = current ? (arrived ? current.to : current.from) : null;
  const active = index >= 0;

  // Read by the animation loop, which must not restart on every render.
  const currentNodeRef = useRef<string | null>(null);
  currentNodeRef.current = currentNode;
  const zoomRef = useRef(1);

  // Pick a zoom per hop from the route the packet will actually take: the
  // in-flight trail path, whose bounding box is already in flow units. Short
  // hops stay at a readable 1; long ones pull back, but never so far that the
  // packet is too small to read.
  useEffect(() => {
    const el = canvas.current;
    if (!follow || !current || !el) return;
    const trail = el.querySelector<SVGPathElement>('.csd-edge-trail');
    const box = trail?.getBBox();
    const ends = boundsOf([current.from, current.to]);
    const width = Math.max(box?.width ?? 0, ends.width);
    const height = Math.max(box?.height ?? 0, ends.height);
    const frame = el.getBoundingClientRect();
    zoomRef.current = clamp(
      Math.min(frame.width / (width + 240), frame.height / (height + 240)),
      FOLLOW_ZOOM_MIN,
      1,
    );
    // Re-evaluate once per hop start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, follow]);

  // --- hop clock --------------------------------------------------------
  //
  // How far the packet has travelled, in ms of its own animation, excluding
  // time held by Pause or waiting for the camera. A packet that is remounted
  // mid-hop (React Flow re-layers an edge when its z-index changes, which
  // replaces everything inside it) resumes from here rather than starting the
  // edge again.
  const clock = useRef({ accumulated: 0, since: null as number | null });
  const moving = active && !arrived && cameraReady && !frozen;

  useEffect(() => {
    clock.current = { accumulated: 0, since: null };
  }, [run]);

  useEffect(() => {
    const c = clock.current;
    if (moving && c.since === null) c.since = performance.now();
    if (!moving && c.since !== null) {
      c.accumulated += performance.now() - c.since;
      c.since = null;
    }
  }, [moving, run]);

  const elapsed = useCallback(() => {
    const c = clock.current;
    return c.accumulated + (c.since === null ? 0 : performance.now() - c.since);
  }, []);

  const readyRef = useRef(cameraReady);
  readyRef.current = cameraReady;

  // Never hold a packet for long, whatever the camera is doing.
  useEffect(() => {
    if (cameraReady) return;
    const timer = setTimeout(() => setCameraReady(true), CAMERA_WAIT_MAX_MS);
    return () => clearTimeout(timer);
  }, [cameraReady, run]);

  // Keep whatever is moving at the centre. Each frame eases the viewport
  // towards the packet (or, between hops, the node the data is at). Easing is
  // by elapsed time, not per frame, so the lag is the same at any frame rate;
  // with reduced motion the camera cuts instead.
  useEffect(() => {
    const el = canvas.current;
    if (!follow || !active || !el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let last = performance.now();

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(now - last, 100);
      last = now;
      // Catching up to a packet held at its start is the only time the
      // camera is far from its subject, so it closes that gap faster.
      const tau = readyRef.current ? FOLLOW_TAU_MS : CATCH_UP_TAU_MS;
      const ease = reduced ? 1 : 1 - Math.exp(-dt / tau);

      const box = el.getBoundingClientRect();
      const view = getViewport();
      const packet = el.querySelector<HTMLElement>('.csd-packet');
      const at = packet ? packetPoint(packet) : null;
      let fx: number;
      let fy: number;
      if (at) {
        fx = at.x;
        fy = at.y;
      } else if (currentNodeRef.current) {
        const b = boundsOf([currentNodeRef.current]);
        if (b.width === 0) return;
        fx = b.x + b.width / 2;
        fy = b.y + b.height / 2;
      } else {
        return;
      }

      // Release a waiting packet once it is near the centre at about the
      // right zoom: from here on the easing keeps it there.
      if (!readyRef.current && at) {
        const offX = Math.abs(fx * view.zoom + view.x - box.width / 2) / box.width;
        const offY = Math.abs(fy * view.zoom + view.y - box.height / 2) / box.height;
        const zoomOff = Math.abs(view.zoom - zoomRef.current) / zoomRef.current;
        if (offX < 0.06 && offY < 0.06 && zoomOff < 0.08) {
          readyRef.current = true;
          setCameraReady(true);
        }
      }

      // Zoom about the subject, not the canvas origin: ease where the subject
      // sits on screen towards the centre, then derive the pan from the new
      // zoom. Easing pan and zoom separately would fling a subject far from
      // the origin across the screen whenever a hop changes the zoom.
      const zoom = view.zoom + (zoomRef.current - view.zoom) * ease;
      // Never let the subject be out of frame, even for the length of a glide:
      // if it is, snap just far enough to bring it inside the edge, then glide
      // the rest of the way. The direction of travel still reads.
      const mx = box.width * FRAME_MARGIN;
      const my = box.height * FRAME_MARGIN;
      const sx = clamp(fx * view.zoom + view.x, mx, box.width - mx);
      const sy = clamp(fy * view.zoom + view.y, my, box.height - my);
      const tx = sx + (box.width / 2 - sx) * ease;
      const ty = sy + (box.height / 2 - sy) * ease;
      const next = { x: tx - fx * zoom, y: ty - fy * zoom, zoom };
      // Settled: stop writing, or React Flow re-renders 60 times a second.
      if (
        Math.abs(next.x - view.x) < 0.25 &&
        Math.abs(next.y - view.y) < 0.25 &&
        Math.abs(next.zoom - view.zoom) < 0.0005
      ) {
        return;
      }
      setViewport(next);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [follow, active, canvas, getViewport, setViewport, boundsOf]);

  const play = useCallback(() => {
    if (resolved.length === 0) return;
    if (index === -1 || finished) go(0);
    setFrozen(false);
    setPlaying(true);
  }, [resolved.length, index, finished, go]);

  const pause = useCallback(() => {
    setPlaying(false);
    setFrozen(true);
  }, []);

  const step = useCallback(
    (to: number) => {
      setPlaying(false);
      setFrozen(false);
      go(clamp(to, 0, last));
    },
    [go, last],
  );

  const reset = useCallback(() => {
    setPlaying(false);
    setFrozen(false);
    setIndex(-1);
    setArrived(false);
    fitView({ padding: 0.12, duration: 500 });
  }, [fitView]);

  const onArrive = useCallback(() => setArrived(true), []);

  // What has happened so far, for the graph to show the trail it left.
  const { visitedNodes, doneEdges } = useMemo(() => {
    const nodes = new Set<string>();
    const done = new Set<string>();
    if (index >= 0) {
      nodes.add(resolved[0].from);
      for (let i = 0; i < index; i += 1) {
        nodes.add(resolved[i].to);
        done.add(resolved[i].edge);
      }
      if (arrived) {
        nodes.add(resolved[index].to);
        done.add(resolved[index].edge);
      }
    }
    return { visitedNodes: nodes, doneEdges: done };
  }, [resolved, index, arrived]);

  // Fixed per hop: the bounds are read from the DOM, and re-reading them on
  // every render (the camera re-renders each frame) would nudge the running
  // animation's duration, and with it the packet, back and forth.
  const durationMs = useMemo(
    () => (current ? travelMs(boundsOf([current.from, current.to])) / speed : 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, speed],
  );

  return {
    hops: resolved,
    index,
    current,
    arrived,
    finished,
    playing,
    frozen,
    cameraReady,
    elapsed,
    run,
    speed,
    follow,
    durationMs,
    currentNode,
    visitedNodes,
    doneEdges,
    play,
    pause,
    step,
    reset,
    onArrive,
    setSpeed,
    setFollow,
  };
}
