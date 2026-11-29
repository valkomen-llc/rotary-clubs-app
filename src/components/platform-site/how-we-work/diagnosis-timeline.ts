/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-diagnosis-timeline.ts`, rama `claude/kind-mendel-nx4k7o`,
 * commit 2026-11-29). Sólo cambian las importaciones: la lógica, los tiempos y
 * los comentarios originales se conservan para que la animación sea la misma.
 * Si se corrige en Valkomerce, se copia a mano: los productos no comparten código.
 */
import { DEFAULT_PROCESS_MOTION, type ProcessMotion } from './motion';

/*
 * The timeline of step 01's list (ADR-0048 amendments 3 and 4): someone
 * reading a list, one category at a time, in order. Pure and seedless, so the
 * same time always shows the same frame, on the server and in a test.
 *
 * One cycle: each category is selected for `hold`; the list moves up one row
 * only when the next category is not fully in the window, and never past the
 * last row, so no empty space shows under it. The last category stays
 * selected for `final`, and the header reads its final words `settle` after
 * it is reached. The rows then fade out, come back at the top while the
 * window shows nothing, and fade in: no visible jump back.
 */

/** The times of one cycle, in ms. */
export interface DiagnosisTiming {
  /** How long each category stays selected. */
  readonly hold: number;
  /** The last category's pause before the list starts again. */
  readonly final: number;
  /** From reaching the last category to the header's final words. */
  readonly settle: number;
  /** The rows fading out at the end of a cycle, and in at the start of the next. */
  readonly fadeOut: number;
  readonly fadeIn: number;
  /** The window moving one row, and the selection passing to the next row. */
  readonly scroll: number;
  readonly select: number;
}

/**
 * The recommended pace, at 100 % (amendment 4: brisker than amendment 3's
 * 2.1 s, which Valkomen found slow).
 */
export const DIAGNOSIS_TIMING: DiagnosisTiming = {
  hold: 1500,
  final: 2500,
  settle: 700,
  fadeOut: 400,
  fadeIn: 400,
  scroll: 650,
  select: 240,
};

/** The pace for a device that asks for reduced motion, when staff keep it moving: three quarters. */
export const GENTLE_TEMPO = 0.75;

/** The times for a step's settings; `gentle` for a device that asks for reduced motion. */
export function diagnosisTiming(
  motion: ProcessMotion = DEFAULT_PROCESS_MOTION,
  gentle = false,
): DiagnosisTiming {
  const t = DIAGNOSIS_TIMING;
  const tempo = (motion.speed / 100) * (gentle ? GENTLE_TEMPO : 1);
  const at = (ms: number) => Math.round(ms / tempo);
  const hold = at(t.hold * (motion.pause / 100));
  const moves = {
    settle: at(t.settle),
    fadeOut: at(t.fadeOut),
    fadeIn: at(t.fadeIn),
    scroll: at(t.scroll),
    select: at(t.select),
  };
  // A move never outlasts the pause it happens in, so the rows are still when read.
  const scroll = Math.min(moves.scroll, Math.round(hold * 0.6));
  const select = Math.min(moves.select, Math.round(hold * 0.4));
  // The header changes once the last row has arrived, and before the fade.
  const final = Math.max(at(t.final * (motion.finalPause / 100)), scroll);
  return {
    hold,
    final,
    settle: Math.min(Math.max(moves.settle, scroll), final),
    fadeOut: moves.fadeOut,
    fadeIn: moves.fadeIn,
    scroll,
    select,
  };
}

/** The rows the window shows at once, by default. */
export const VISIBLE_ROWS = DEFAULT_PROCESS_MOTION.rows;

export type DiagnosisPhase = 'run' | 'out' | 'in';

export interface DiagnosisFrame {
  /** The category selected, by place. */
  readonly selected: number;
  /** The first row in the window. */
  readonly top: number;
  /** Whether the header reads its final words. */
  readonly done: boolean;
  /** Running, fading out at the end, or fading in at the top again. */
  readonly phase: DiagnosisPhase;
}

export const FIRST_FRAME: DiagnosisFrame = { selected: 0, top: 0, done: false, phase: 'run' };

/**
 * The first row in the window for a selected category: the window moves only
 * when the category is below it, and stops with the last row at its bottom.
 */
export const topFor = (selected: number, count: number, visible = VISIBLE_ROWS): number =>
  Math.max(0, Math.min(selected - visible + 1, count - visible));

/** One cycle's length, in ms. A list of one category, or none, does not move. */
export const cycleLength = (count: number, t: DiagnosisTiming = DIAGNOSIS_TIMING): number =>
  count < 2 ? 0 : (count - 1) * t.hold + t.final + t.fadeOut + t.fadeIn;

/** The moments in a cycle where the frame changes, in order; the cycle's end is last. */
const boundaries = (count: number, t: DiagnosisTiming): readonly number[] => {
  const last = (count - 1) * t.hold;
  const steps = Array.from({ length: count - 1 }, (_, i) => (i + 1) * t.hold);
  return [
    ...steps,
    last + t.settle,
    last + t.final,
    last + t.final + t.fadeOut,
    cycleLength(count, t),
  ];
};

const wrap = (ms: number, count: number, t: DiagnosisTiming) => {
  const length = cycleLength(count, t);
  return length ? ((ms % length) + length) % length : 0;
};

/** What the list shows `ms` after it started. */
export function diagnosisAt(
  ms: number,
  count: number,
  t: DiagnosisTiming = DIAGNOSIS_TIMING,
  visible = VISIBLE_ROWS,
): DiagnosisFrame {
  if (count < 2) return FIRST_FRAME;
  const at = wrap(ms, count, t);
  const last = (count - 1) * t.hold;
  if (at >= last + t.final + t.fadeOut) return { ...FIRST_FRAME, phase: 'in' };
  if (at >= last + t.final)
    return {
      selected: count - 1,
      top: topFor(count - 1, count, visible),
      done: true,
      phase: 'out',
    };
  const selected = Math.min(count - 1, Math.floor(at / t.hold));
  return {
    selected,
    top: topFor(selected, count, visible),
    done: at >= last + t.settle,
    phase: 'run',
  };
}

/** The ms from `ms` until the frame next changes; 0 for a list that does not move. */
export function nextChangeIn(
  ms: number,
  count: number,
  t: DiagnosisTiming = DIAGNOSIS_TIMING,
): number {
  if (count < 2) return 0;
  const at = wrap(ms, count, t);
  const next = boundaries(count, t).find((b) => b > at) ?? cycleLength(count, t);
  return next - at;
}
