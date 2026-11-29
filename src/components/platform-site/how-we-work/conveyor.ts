/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-conveyor.ts`, rama `claude/kind-mendel-nx4k7o`,
 * commit 2026-11-29). Sólo cambian las importaciones: la lógica, los tiempos y
 * los comentarios originales se conservan para que la animación sea la misma.
 * Si se corrige en Valkomerce, se copia a mano: los productos no comparten código.
 */
import { DEFAULT_PROCESS_MOTION, type ProcessMotion } from './motion';

/*
 * Step 02's list as a continuous belt (ADR-0048 amendment 6). Pure, measured
 * in rows: a row and the gap after it are one unit, the same between any two
 * rows and between the last and the first, so the belt's cycle is exactly as
 * many units as it has rows.
 *
 * The list is drawn twice, one copy after the other. The position `p` is the
 * row at the top of the window; it grows at a constant speed and returns to
 * `p - count` once past `count`, where the second copy stands exactly where the
 * first did: the same picture, so there is no visible return, no pause and no
 * change of speed. Nothing fades or darkens to start again.
 */

/** How long the belt takes to move one row at 100 %, in ms (the brief: about 3 s). */
export const ROW_MS = 3000;

/** The pace for a device that asks for reduced motion, when staff keep it moving. */
export const CONVEYOR_GENTLE_TEMPO = 0.75;

/** How long one row takes at a step's settings; `gentle` for reduced motion. */
export const msPerRow = (motion: ProcessMotion = DEFAULT_PROCESS_MOTION, gentle = false): number =>
  Math.round(ROW_MS / (motion.speed / 100) / (gentle ? CONVEYOR_GENTLE_TEMPO : 1));

/**
 * Where the belt starts, and where it stands still: the first service in the
 * middle of the window, with the last one above it.
 */
export const startRow = (count: number, visible: number): number =>
  count > 0 ? (count - Math.floor((visible - 1) / 2)) % count : 0;

/** The position after `dt` ms, kept within one cycle: `[0, count)`. */
export function advance(p: number, dt: number, ms: number, count: number): number {
  if (count < 1 || ms <= 0) return p;
  const next = p + Math.max(0, dt) / ms;
  return next >= count ? next - count * Math.floor(next / count) : next;
}

/**
 * How much of the blue a row takes at position `p`, from 0 to 1: all of it
 * when its centre is on the window's centre, none a whole row away. Two rows
 * share it while the belt carries one out of the middle and the next in, so
 * the selection passes over without a flicker and without stopping.
 */
export function rowHighlight(row: number, p: number, visible: number, count: number): number {
  const centre = p + (visible - 1) / 2;
  // The nearest of the row's places on the belt, so the copies agree.
  const cycle = Math.max(1, count);
  const raw = Math.abs(row - centre);
  const d = Math.min(raw, Math.abs(raw - cycle));
  return Math.max(0, 1 - d);
}

/**
 * The opacity at the window's top and bottom edges, at a depth in %: a slight
 * fade where rows come in and go out, never transparent. 0 keeps the edges whole.
 */
export const edgeOpacity = (depth: number): number =>
  Math.round((1 - Math.min(0.75, (depth / 100) * 0.4)) * 1000) / 1000;

/**
 * Where a row stands against the window's centre at position `p`, in rows:
 * negative above it (already past), positive below (still to come). The
 * nearest of the row's places on the belt, so both copies agree, as for the
 * blue.
 */
export function rowOffset(row: number, p: number, visible: number, count: number): number {
  const cycle = Math.max(1, count);
  const raw = row - (p + (visible - 1) / 2);
  return raw - cycle * Math.round(raw / cycle);
}

/** Where a row's work is done (amendment 10): half a row past the centre, as it hands the blue on. */
export const DONE_AT = 0.5;
/** How long the green takes to come in, in rows (0.15 of 3 s is 450 ms at 100 %). */
export const DONE_RAMP = 0.15;
/** How long the green runs along the row's connection, in rows (about 1 s at 100 %). */
export const TRACE_SPAN = 0.35;

/**
 * A row's finish (ADR-0048 amendment 10), from its offset: `done` (0–1), the
 * green check that comes in once it has handed the blue on and stays while it
 * is in view; and `trace`, how far a short run of green has gone along its
 * connection (0–1), with `traceLight` its light, which rises and falls so the
 * run starts and ends unseen. Rows still to come have none of it. Pure, a
 * function of the belt's position, so it keeps the belt's pace and adds no pause.
 */
export function rowFinish(offset: number): {
  readonly done: number;
  readonly trace: number;
  readonly traceLight: number;
} {
  const past = -offset - DONE_AT;
  const done = Math.max(0, Math.min(1, past / DONE_RAMP));
  const trace = Math.max(0, Math.min(1, past / TRACE_SPAN));
  const traceLight = past > 0 && past < TRACE_SPAN ? Math.sin(Math.PI * trace) : 0;
  return { done, trace, traceLight };
}
