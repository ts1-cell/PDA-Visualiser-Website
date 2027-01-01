// Graph layout for the state diagram.
//
// The previous layout placed states evenly on a circle, which put q0 and the
// accept state adjacent for any 3-state machine and crossed most edges. PDAs are
// nearly always a chain of phases (push, match, accept), so states are ranked by
// BFS distance from the start state and drawn left to right in columns, which is
// how these machines are normally drawn by hand.

import type { PDADefinition, Transition } from '../types/pda';

export interface Point {
  x: number;
  y: number;
}

/** One drawn edge, carrying every transition that shares its endpoints. */
export interface Edge {
  from: string;
  to: string;
  transitions: Transition[];
  selfLoop: boolean;
  /**
   * Bow along the edge's own perpendicular, in layout units. Opposite-direction
   * pairs share one value and so curve to opposite sides.
   */
  bow: number;
}

export interface Layout {
  positions: Record<string, Point>;
  edges: Edge[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const COLUMN_GAP = 190;
const ROW_GAP = 155;

/** Groups states into columns by BFS distance from the start state. */
function rankStates(definition: PDADefinition): string[][] {
  const adjacency = new Map<string, string[]>();
  for (const t of definition.transitions) {
    if (t.from === t.to) continue;
    const list = adjacency.get(t.from);
    if (list) list.push(t.to);
    else adjacency.set(t.from, [t.to]);
  }

  const rankOf = new Map<string, number>();
  if (definition.states.includes(definition.startState)) {
    rankOf.set(definition.startState, 0);
    const queue = [definition.startState];
    while (queue.length > 0) {
      const state = queue.shift() as string;
      const rank = rankOf.get(state) as number;
      for (const next of adjacency.get(state) ?? []) {
        if (!rankOf.has(next)) {
          rankOf.set(next, rank + 1);
          queue.push(next);
        }
      }
    }
  }

  // Unreachable states are still drawn, in a trailing column.
  const unreachable = definition.states.filter(s => !rankOf.has(s));
  const maxRank = Math.max(-1, ...rankOf.values());
  for (const state of unreachable) rankOf.set(state, maxRank + 1);

  const columns: string[][] = [];
  for (const state of definition.states) {
    const rank = rankOf.get(state) ?? 0;
    while (columns.length <= rank) columns.push([]);
    columns[rank].push(state);
  }
  return columns;
}

/** Collapses parallel transitions into one edge each and assigns bows. */
function buildEdges(transitions: readonly Transition[]): Edge[] {
  const grouped = new Map<string, Edge>();

  for (const t of transitions) {
    const key = `${t.from}\0${t.to}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.transitions.push(t);
    } else {
      grouped.set(key, {
        from: t.from,
        to: t.to,
        transitions: [t],
        selfLoop: t.from === t.to,
        bow: 0,
      });
    }
  }

  const edges = [...grouped.values()];
  for (const edge of edges) {
    if (edge.selfLoop) continue;
    const hasReverse = grouped.has(`${edge.to}\0${edge.from}`);
    if (hasReverse) {
      // Same sign for both: the renderer bows along each edge's own perpendicular,
      // which already flips with direction, so the pair bows apart.
      edge.bow = 46;
    }
  }
  return edges;
}

export function computeLayout(definition: PDADefinition): Layout {
  const columns = rankStates(definition);
  const positions: Record<string, Point> = {};
  const tallest = Math.max(1, ...columns.map(c => c.length));

  columns.forEach((column, columnIndex) => {
    column.forEach((state, rowIndex) => {
      // Centre each column vertically against the tallest one.
      const offset = (tallest - column.length) / 2;
      positions[state] = {
        x: columnIndex * COLUMN_GAP,
        y: (rowIndex + offset) * ROW_GAP,
      };
    });
  });

  const points = Object.values(positions);
  const bounds = points.length
    ? {
        minX: Math.min(...points.map(p => p.x)),
        minY: Math.min(...points.map(p => p.y)),
        maxX: Math.max(...points.map(p => p.x)),
        maxY: Math.max(...points.map(p => p.y)),
      }
    : { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  return { positions, edges: buildEdges(definition.transitions), bounds };
}
