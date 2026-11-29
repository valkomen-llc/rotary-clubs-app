/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-conveyor-motion.ts`, rama `claude/kind-mendel-nx4k7o`,
 * commit 2026-11-29). Sólo cambian las importaciones: la lógica, los tiempos y
 * los comentarios originales se conservan para que la animación sea la misma.
 * Si se corrige en Valkomerce, se copia a mano: los productos no comparten código.
 */

import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';

import { advance, rowFinish, rowHighlight, rowOffset, startRow } from './conveyor';

/** A highlight written to a row, rounded so the page is not repainted for nothing. */
export const hlValue = (value: number) => String(Math.round(value * 100) / 100);

/** Writes a custom property only when it changed, so the page is not restyled for nothing. */
const set = (el: HTMLElement, name: string, value: string) => {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
};

/**
 * The belt shared by steps 02 and 04 (ADR-0048 amendments 6 and 9): a list
 * drawn twice inside `belt`, carried up at one constant speed while the
 * drawing may move. Each frame it writes the position (`--p`, in rows) to the
 * belt and each row's share of the blue (`--hl`) to the row, straight to the
 * page, so a frame never renders React; `onPaint` lets a drawing derive
 * something more from the same frame. Without motion it stands at its start.
 */
export function useConveyor(
  belt: RefObject<HTMLElement | null>,
  {
    count,
    visible,
    ms,
    running,
    animates,
    onPaint,
    finish = false,
  }: {
    readonly count: number;
    readonly visible: number;
    /** How long one row takes. */
    readonly ms: number;
    readonly running: boolean;
    readonly animates: boolean;
    readonly onPaint?: ((p: number) => void) | undefined;
    /** Also write each row's finish (`--done`, `--trace`, `--trace-light`; amendment 10). */
    readonly finish?: boolean | undefined;
  },
) {
  const start = startRow(count, visible);
  const position = useRef(start);

  // The paint of this render, read by the frames: a new render never restarts the belt.
  const paint = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    paint.current = () => {
      const node = belt.current;
      if (!node) return;
      const p = position.current;
      node.style.setProperty('--p', String(Math.round(p * 10000) / 10000));
      const rows = node.children;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i] as HTMLElement;
        const value = hlValue(rowHighlight(i, p, visible, count));
        if (row.style.getPropertyValue('--hl') !== value) row.style.setProperty('--hl', value);
        if (finish) {
          const f = rowFinish(rowOffset(i, p, visible, count));
          set(row, '--done', hlValue(f.done));
          set(row, '--trace', hlValue(f.trace));
          set(row, '--trace-light', hlValue(f.traceLight));
        }
      }
      onPaint?.(p);
    };
    // After every render React may have rewritten the first frame's styles: paint the belt's own.
    paint.current();
  });

  // Without motion the belt stands at its start.
  useEffect(() => {
    if (animates) return;
    position.current = start;
    paint.current();
  }, [animates, start]);

  // The belt: one constant speed, only while it may move; a hold keeps its place.
  useEffect(() => {
    if (!running || count < 1) return;
    let last = performance.now();
    let id = 0;
    const tick = (now: number) => {
      // A long gap (a frame dropped, a tab woken) never jumps the belt forward.
      position.current = advance(position.current, Math.min(100, now - last), ms, count);
      last = now;
      paint.current();
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [running, ms, count]);

  return { start };
}
