// Pure canvas renderer for the state diagram.
//
// Kept free of React so it can be called from an effect, a ResizeObserver and a
// theme change without any of them needing to know about the others. Every colour
// arrives through `colors`, so the caller re-reads CSS custom properties on each
// draw and the diagram never keeps stale theme colours.

import type { PDADefinition } from '../types/pda';
import { formatTransitionLabel } from '../engine';
import type { Edge, Layout, Point } from './layout';

export interface DiagramColors {
  text: string;
  text2: string;
  accent: string;
  border: string;
  surface: string;
  green: string;
  red: string;
}

export interface DiagramState {
  /** States holding at least one live branch right now. */
  active: ReadonlySet<string>;
  /** States of accepting configurations at this step. */
  accepted: ReadonlySet<string>;
  /** States whose branch died here. */
  dead: ReadonlySet<string>;
  /** Transitions that fired on this step. */
  activeTransitions: ReadonlySet<string>;
}

export interface RenderOptions {
  ctx: CanvasRenderingContext2D;
  /** Resolved font family; canvas cannot read CSS variables. */
  fontFamily: string;
  width: number;
  height: number;
  layout: Layout;
  definition: PDADefinition;
  colors: DiagramColors;
  state: DiagramState;
  /** How far this step's dots are along their edges, 0 to 1. 1 draws no dots. */
  progress: number;
}

// Sizes are in layout units; the whole drawing is then scaled to fit the canvas.
const MARGIN = 14;
const RADIUS = 26;
const START_TAIL = 26;
const FONT_SIZE = 13;
const LINE_HEIGHT = 1.3;
const MIN_FONT_PX = 10;
const MAX_SCALE = 1.7;
const LOOP_CONTROL = RADIUS * 2.7;
/** Height of a self-loop's highest point above its state. */
const LOOP_TOP = RADIUS * (0.25 * 0.82 + 0.75 * 2.7);

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Top of a bowed edge: its midpoint pushed `offset` along the perpendicular. */
function apexOf(from: Point, to: Point, offset: number): Point {
  const dist = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return {
    x: (from.x + to.x) / 2 - ((to.y - from.y) / dist) * offset,
    y: (from.y + to.y) / 2 + ((to.x - from.x) / dist) * offset,
  };
}

/** Point at `t` on a Bezier curve of any degree (de Casteljau). */
function pointOnCurve(points: Point[], t: number): Point {
  if (points.length === 1) return points[0];
  return pointOnCurve(
    points.slice(1).map((p, i) => ({
      x: points[i].x + (p.x - points[i].x) * t,
      y: points[i].y + (p.y - points[i].y) * t,
    })),
    t
  );
}

/** Where an edge's labels go: above a self-loop, on a straight edge, outside a bowed one. */
function labelBox(
  ctx: CanvasRenderingContext2D,
  edge: Edge,
  positions: Layout['positions'],
  fontSize: number
): Box {
  const widths = edge.transitions.map(t => ctx.measureText(formatTransitionLabel(t)).width);
  const width = Math.max(...widths) + 10;
  const height = edge.transitions.length * fontSize * LINE_HEIGHT + 6;
  const from = positions[edge.from];
  if (edge.selfLoop) {
    return { left: from.x - width / 2, top: from.y - LOOP_TOP - 3 - height, width, height };
  }
  const centre = apexOf(from, positions[edge.to], edge.bow && edge.bow + 12);
  return { left: centre.x - width / 2, top: centre.y - height / 2, width, height };
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  color: string,
  size: number
): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(
    x - size * Math.cos(angle - Math.PI / 6),
    y - size * Math.sin(angle - Math.PI / 6)
  );
  ctx.lineTo(
    x - size * Math.cos(angle + Math.PI / 6),
    y - size * Math.sin(angle + Math.PI / 6)
  );
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

/** Draws stacked labels with a backing plate so they stay readable over edges. */
function drawLabels(
  ctx: CanvasRenderingContext2D,
  edge: Edge,
  box: Box,
  fired: ReadonlySet<string>,
  colors: DiagramColors,
  fontSize: number
): void {
  ctx.fillStyle = colors.surface;
  ctx.fillRect(box.left, box.top, box.width, box.height);

  edge.transitions.forEach((t, i) => {
    ctx.fillStyle = fired.has(t.id) ? colors.accent : colors.text;
    ctx.fillText(
      formatTransitionLabel(t),
      box.left + box.width / 2,
      box.top + 3 + fontSize * LINE_HEIGHT * (i + 0.5)
    );
  });
}

function drawNodes(
  ctx: CanvasRenderingContext2D,
  definition: PDADefinition,
  positions: Layout['positions'],
  colors: DiagramColors,
  state: DiagramState,
  fontSize: number,
  fontFamily: string
): void {
  ctx.font = `700 ${fontSize + 2}px ${fontFamily}`;

  for (const stateName of definition.states) {
    const centre = positions[stateName];
    if (!centre) continue;

    const isAccept = definition.acceptStates.includes(stateName);
    const isDead = state.dead.has(stateName);

    // Only accepting and live branches fill the state. A dead one gets a red
    // outline, so it never outshines the branches still running.
    const fill = state.accepted.has(stateName)
      ? colors.green
      : state.active.has(stateName)
      ? colors.accent
      : null;
    const outline = fill ?? (isDead ? colors.red : isAccept ? colors.green : colors.text2);

    // Opaque body so edges passing behind do not show through the label.
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = fill ?? colors.surface;
    ctx.fill();
    ctx.lineWidth = fill !== null || isDead ? 2.5 : 1.6;
    ctx.strokeStyle = outline;
    ctx.stroke();

    if (isAccept) {
      // Inner ring of the double circle. On a filled node it has to contrast
      // against the fill, not repeat it.
      ctx.beginPath();
      ctx.arc(centre.x, centre.y, RADIUS - 5, 0, Math.PI * 2);
      ctx.strokeStyle = fill !== null ? colors.surface : outline;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    if (stateName === definition.startState) {
      const tip = centre.x - RADIUS - 2;
      ctx.beginPath();
      ctx.moveTo(centre.x - RADIUS - START_TAIL, centre.y);
      ctx.lineTo(tip - 6, centre.y);
      ctx.strokeStyle = colors.text2;
      ctx.lineWidth = 2;
      ctx.stroke();
      drawArrowHead(ctx, tip, centre.y, 0, colors.text2, 9);
    }

    ctx.fillStyle = fill !== null ? colors.surface : colors.text;
    ctx.fillText(stateName, centre.x, centre.y);
  }
}

export function renderDiagram({
  ctx,
  fontFamily,
  width,
  height,
  layout,
  definition,
  colors,
  state,
  progress,
}: RenderOptions): void {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = colors.surface;
  ctx.fillRect(0, 0, width, height);

  if (definition.states.length === 0) return;

  const { positions } = layout;
  const edges = layout.edges.filter(e => positions[e.from] && positions[e.to]);

  // Fit everything drawn, labels included. When that makes the text too small to
  // read, the second pass fits again with larger text.
  let fontSize = FONT_SIZE;
  let scale = 1;
  let boxes: Box[] = [];
  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  for (let pass = 0; pass < 2; pass += 1) {
    fontSize = Math.max(FONT_SIZE, MIN_FONT_PX / scale);
    ctx.font = `600 ${fontSize}px ${fontFamily}`;
    boxes = edges.map(edge => labelBox(ctx, edge, positions, fontSize));
    const { bounds } = layout;
    minX = Math.min(bounds.minX - RADIUS - START_TAIL, ...boxes.map(b => b.left));
    maxX = Math.max(bounds.maxX + RADIUS, ...boxes.map(b => b.left + b.width));
    minY = Math.min(bounds.minY - RADIUS, ...boxes.map(b => b.top));
    maxY = Math.max(bounds.maxY + RADIUS, ...boxes.map(b => b.top + b.height));
    scale = Math.min(
      (width - MARGIN * 2) / (maxX - minX),
      (height - MARGIN * 2) / (maxY - minY),
      MAX_SCALE
    );
  }

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(scale, scale);
  ctx.translate(-(minX + maxX) / 2, -(minY + maxY) / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const dots: Point[] = [];

  // Edges first so nodes sit on top of them.
  edges.forEach((edge, i) => {
    const from = positions[edge.from];
    const to = positions[edge.to];
    const isActive = edge.transitions.some(t => state.activeTransitions.has(t.id));
    const stroke = isActive ? colors.accent : colors.text2;

    ctx.lineWidth = isActive ? 2.4 : 1.4;
    ctx.strokeStyle = stroke;
    ctx.beginPath();
    let dot: Point;

    if (edge.selfLoop) {
      const endX = from.x + RADIUS * 0.62;
      const endY = from.y - RADIUS * 0.82;
      const controlX = endX + RADIUS;
      const controlY = from.y - LOOP_CONTROL;
      const startX = from.x - RADIUS * 0.62;
      ctx.moveTo(startX, endY);
      ctx.bezierCurveTo(startX - RADIUS, controlY, controlX, controlY, endX, endY);
      dot = pointOnCurve(
        [
          { x: startX, y: endY },
          { x: startX - RADIUS, y: controlY },
          { x: controlX, y: controlY },
          { x: endX, y: endY },
        ],
        progress
      );
      ctx.stroke();
      drawArrowHead(ctx, endX, endY, Math.atan2(endY - controlY, endX - controlX), stroke, 10);
    } else {
      // Control point chosen so the quadratic passes through the apex at t=0.5.
      const control = apexOf(from, to, edge.bow * 2);
      const startAngle = Math.atan2(control.y - from.y, control.x - from.x);
      const endAngle = Math.atan2(to.y - control.y, to.x - control.x);
      const endX = to.x - Math.cos(endAngle) * (RADIUS + 3);
      const endY = to.y - Math.sin(endAngle) * (RADIUS + 3);
      const start = {
        x: from.x + Math.cos(startAngle) * RADIUS,
        y: from.y + Math.sin(startAngle) * RADIUS,
      };
      ctx.moveTo(start.x, start.y);
      dot = pointOnCurve([start, control, { x: endX, y: endY }], progress);
      ctx.quadraticCurveTo(control.x, control.y, endX, endY);
      ctx.stroke();
      drawArrowHead(ctx, endX, endY, endAngle, stroke, 11);
    }

    if (isActive && progress < 1) dots.push(dot);
    drawLabels(ctx, edge, boxes[i], state.activeTransitions, colors, fontSize);
  });

  drawNodes(ctx, definition, positions, colors, state, fontSize, fontFamily);

  // Dots last, so they pass over labels.
  for (const { x, y } of dots) {
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = colors.accent;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = colors.text;
    ctx.stroke();
  }
  ctx.restore();
}
