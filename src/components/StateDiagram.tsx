'use client';

// Canvas host for the state diagram.
//
// The component owns only the things React is good at here: refs, sizing and
// invalidation. All drawing lives in renderDiagram. Redraws are driven by a
// ResizeObserver and by the `theme` prop, so the diagram no longer keeps stale
// colours after a theme toggle or stale geometry after a window resize.

import React, { useCallback, useEffect, useMemo, useRef } from 'react';

import type { PDADefinition } from '../types/pda';
import { computeLayout } from '../lib/layout';
import {
  renderDiagram,
  type DiagramColors,
  type DiagramState,
} from '../lib/renderDiagram';

interface StateDiagramProps {
  definition: PDADefinition;
  state: DiagramState;
  /** Only used to force a redraw when the palette changes. */
  theme: string;
  stepIndex: number;
  /** Playback time per step; the movement always finishes inside it. */
  stepMs: number;
}

const COLOR_KEYS: Array<keyof DiagramColors> = [
  'text',
  'text2',
  'accent',
  'border',
  'surface',
  'green',
  'red',
];

/** Reads the live palette so the canvas matches the active theme. */
function readColors(): DiagramColors {
  const styles = getComputedStyle(document.documentElement);
  const colors = {} as DiagramColors;
  for (const key of COLOR_KEYS) {
    colors[key] = styles.getPropertyValue(`--${key}`).trim() || '#888888';
  }
  return colors;
}

export const StateDiagram: React.FC<StateDiagramProps> = ({
  definition,
  state,
  theme,
  stepIndex,
  stepMs,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const retryRef = useRef(0);
  /** Lets the zero-size retry below call the latest draw without a cyclic dep. */
  const drawRef = useRef<() => void>(() => {});
  /** The step being drawn, the one before it, and when the move between them began. */
  const moveRef = useRef({ stepIndex, state, from: state, startedAt: -Infinity });
  const layout = useMemo(() => computeLayout(definition), [definition]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    cancelAnimationFrame(retryRef.current);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    // Layout may not have happened yet on the first effect pass. Retry next frame
    // instead of returning, so the paint never depends on a later resize to arrive.
    if (rect.width === 0 || rect.height === 0) {
      retryRef.current = requestAnimationFrame(() => drawRef.current());
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(rect.width * dpr);
    const pixelHeight = Math.round(rect.height * dpr);
    // Reassigning width/height clears the canvas, so only do it on real change.
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }

    // While a dot travels, states keep their old highlight; it changes on arrival.
    const { from, startedAt } = moveRef.current;
    const duration = stepMs * 0.7;
    const progress = Math.min((performance.now() - startedAt) / duration, 1);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderDiagram({
      ctx,
      fontFamily: getComputedStyle(canvas).fontFamily,
      width: rect.width,
      height: rect.height,
      layout,
      definition,
      colors: readColors(),
      state: progress < 1 ? { ...from, activeTransitions: state.activeTransitions } : state,
      progress,
    });
    if (progress < 1) retryRef.current = requestAnimationFrame(() => drawRef.current());
  }, [definition, layout, state, stepMs]);

  useEffect(() => {
    drawRef.current = draw;
  }, [draw]);

  // The first paint can land before the web font does.
  useEffect(() => {
    document.fonts.ready.then(() => drawRef.current());
  }, []);

  // `theme` is not read by draw itself; it is a dependency so a toggle repaints.
  useEffect(() => {
    const move = moveRef.current;
    if (stepIndex !== move.stepIndex) {
      // Only a single step forward moves; jumps and steps back show at once.
      const animate =
        stepIndex === move.stepIndex + 1 &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      move.from = move.state;
      move.startedAt = animate ? performance.now() : -Infinity;
      move.stepIndex = stepIndex;
    }
    move.state = state;
    draw();
    return () => cancelAnimationFrame(retryRef.current);
  }, [draw, theme, state, stepIndex]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;

    let frame = 0;
    const observer = new ResizeObserver(() => {
      // Coalesce bursts of resize callbacks into one paint per frame.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    });
    observer.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [draw]);

  return (
    <canvas
      ref={canvasRef}
      className="state-canvas"
      role="img"
      aria-label={`State diagram for ${definition.name || 'the current PDA'}`}
    />
  );
};
