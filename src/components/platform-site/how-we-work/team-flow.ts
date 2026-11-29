/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-team-flow.ts`, rama `claude/kind-mendel-nx4k7o`,
 * commit 2026-11-29). Sólo cambian las importaciones: la lógica, los tiempos y
 * los comentarios originales se conservan para que la animación sea la misma.
 * Si se corrige en Valkomerce, se copia a mano: los productos no comparten código.
 */
/*
 * The flow along step 03's four lines (ADR-0048 amendment 8): energy carried
 * along a cable. Pure, so a test can follow every pulse frame by frame.
 *
 * Positions are in the path's own length, 0 at the node and 100 at the chip's
 * terminal (the lines are drawn with `pathLength="100"`). Each line carries
 * trains of pulses: three going out from the processor to the node, then —
 * once the last of them has left the line — three coming back. A train never
 * meets another going the other way, so two opposite pulses never cross on a
 * line. Every pulse enters at one end and leaves at the other whole, tail
 * included, so a pulse begins and ends where nothing of it shows. The lines
 * are staggered, and each always has light on it but for a short beat between
 * two trains. Amendment 10: a train going out is an instruction (blue), one
 * coming back is work done (green), and the lines are a quarter of a cycle
 * apart, so they alternate rather than all carrying the same way at once.
 */

export const FLOW = {
  /** One pulse's trip along its whole line, at 100 %. */
  travel: 2000,
  /** Between two pulses of a train. */
  spacing: 700,
  /** Between a train's last pulse leaving and the next train entering. */
  gap: 150,
  /** Pulses in a train. */
  perTrain: 3,
  /**
   * The stagger between one line and the next, as a share of a line's cycle
   * (amendment 10): a quarter, so the lines alternate — at any moment about
   * two carry instructions out and two carry work back, never all four alike.
   */
  stagger: 0.25,
  /** The pulse's length behind its head, in the path's units (0–100). */
  tail: 14,
  /** The bright head's length. */
  head: 2.5,
} as const;

export type FlowDirection = 'out' | 'in';

export interface Pulse {
  readonly dir: FlowDirection;
  /** The head's position on the line, 0 (node) to 100 (chip); outside while entering or leaving. */
  readonly head: number;
}

/** The flow's own pace at a tempo (1 is 100 %). */
export const flowTiming = (tempo = 1) => ({
  travel: Math.round(FLOW.travel / tempo),
  spacing: Math.round(FLOW.spacing / tempo),
  gap: Math.round(FLOW.gap / tempo),
});

export type FlowTiming = ReturnType<typeof flowTiming>;

/** One train: from its first pulse entering to the next train's first. */
export const trainLength = (t: FlowTiming) => (FLOW.perTrain - 1) * t.spacing + t.travel + t.gap;

/** One cycle of a line: a train out and a train back. */
export const flowCycle = (t: FlowTiming) => 2 * trainLength(t);

/** The pulses on a line `ms` into the flow. */
export function pulsesAt(line: number, ms: number, t: FlowTiming): readonly Pulse[] {
  const cycle = flowCycle(t);
  if (cycle <= 0 || t.travel <= 0) return [];
  const at = (((ms - line * cycle * FLOW.stagger) % cycle) + cycle) % cycle;
  const train = trainLength(t);
  const dir: FlowDirection = at < train ? 'out' : 'in';
  const into = at < train ? at : at - train;
  const reach = 100 + FLOW.tail;
  const out: Pulse[] = [];
  for (let k = 0; k < FLOW.perTrain; k++) {
    const u = (into - k * t.spacing) / t.travel;
    if (u < 0 || u >= 1) continue;
    // Out: from the chip (100, tail hidden past it) to past the node. In: the other way.
    out.push({ dir, head: dir === 'out' ? 100 - u * reach : u * reach });
  }
  return out;
}

/** The stretch of the line a layer of a pulse covers: `length` from its head, behind it. */
export function layerSpan(pulse: Pulse, length: number): readonly [number, number] {
  return pulse.dir === 'out'
    ? [pulse.head, pulse.head + length]
    : [pulse.head - length, pulse.head];
}

/** The dash that draws a stretch `[a, b]` of a line of length 100. */
export const dashFor = ([a, b]: readonly [number, number]) => ({
  dasharray: `${Math.max(0, b - a).toFixed(2)} 1000`,
  dashoffset: (-a).toFixed(2),
});
