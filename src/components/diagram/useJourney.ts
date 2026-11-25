/**
 * Playback state for a data journey: which hop is in flight, whether it has
 * landed, and the camera that follows it.
 *
 * A hop is "in flight" from the moment it starts until the packet's CSS
 * animation ends and the edge calls `onArrive`. While playing, the next hop
 * starts after a dwell long enough to read the caption. Stepping by hand plays
 * a single hop and stops.
 */

import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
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

/** Pause on arrival, scaled to how long the caption takes to read. */
function dwellMs(caption: string) {
  return clamp(600 + caption.length * 18, 1500, 4500);
}

export function useJourney(
  hops: Hop[] | undefined,
  edges: ComponentEdge[],
  canvas: RefObject<HTMLDivElement | null>,
) {
  const { getInternalNode, setCenter, fitView } = useReactFlow();

  // Neither getNodesBounds nor the internal nodes carry a measured size here:
  // the graph is controlled and its nodes are rebuilt every render, so
  // measurements are not kept on them. Framing by position alone crops
  // whichever end of a hop sits right or below, so sizes come from the DOM.
  // offsetWidth ignores the viewport's scale, so it is already in flow units.
  const boundsOf = useCallback(
    (ids: string[]): Rect => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const id of ids) {
        const node = getInternalNode(id);
        if (!node) continue;
        const el = canvas.current?.querySelector<HTMLElement>(
          `.react-flow__node[data-id="${CSS.escape(id)}"]`,
        );
        const { x, y } = node.internals.positionAbsolute;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x + (el?.offsetWidth ?? 0));
        y1 = Math.max(y1, y + (el?.offsetHeight ?? 0));
      }
      return Number.isFinite(x0)
        ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
        : { x: 0, y: 0, width: 0, height: 0 };
    },
    [getInternalNode, canvas],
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
  }, []);

  useEffect(() => {
    if (!playing || !arrived || !current) return;
    if (index >= last) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => go(index + 1), dwellMs(current.caption) / speed);
    return () => clearTimeout(timer);
  }, [playing, arrived, index, last, current, go, speed]);

  // Frame the hop in flight. Fit-to-view leaves a wide graph too small to read
  // the packet, so following zooms in on the two ends of the current edge.
  useEffect(() => {
    if (!follow || !current || !canvas.current) return;
    const bounds = boundsOf([current.from, current.to]);
    const { width, height } = canvas.current.getBoundingClientRect();
    const zoom = clamp(
      Math.min(width / (bounds.width + 220), height / (bounds.height + 220)),
      0.35,
      1,
    );
    setCenter(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, {
      zoom,
      duration: 600,
    });
    // Re-frame per hop start, not on every render of the same hop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, follow]);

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

  const currentNode = current ? (arrived ? current.to : current.from) : null;
  const durationMs = current
    ? travelMs(boundsOf([current.from, current.to])) / speed
    : 0;

  return {
    hops: resolved,
    index,
    current,
    arrived,
    finished,
    playing,
    frozen,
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
