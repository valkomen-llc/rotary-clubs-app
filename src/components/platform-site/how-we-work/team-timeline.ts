/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-team-timeline.ts`, rama `claude/kind-mendel-nx4k7o`,
 * commit 2026-11-29). Sólo cambian las importaciones: la lógica, los tiempos y
 * los comentarios originales se conservan para que la animación sea la misma.
 * Si se corrige en Valkomerce, se copia a mano: los productos no comparten código.
 */
import { DEFAULT_PROCESS_MOTION, type ProcessMotion } from './motion';

/*
 * The timeline of step 03's drawing (ADR-0048 amendment 7): a core that hands
 * tasks to four specialities and takes the work back. Pure, like the others.
 *
 * A task to one speciality: the core emits (`emit`), a light travels out to
 * the node (`travel`), the node works (`work`), and a light travels back
 * (`travel`). A new task starts every `stagger`, in the order Contenido,
 * Atención, Campañas, Desarrollo; each task is a little longer than two
 * staggers, so two specialities work at once at times and never all four.
 * What one speciality returns, the core hands on: Contenido's piece goes to
 * Campañas, Atención's need goes to Desarrollo, each a beat after it arrives.
 *
 * The timeline runs three rounds, one per activity a node shows, and then
 * repeats; it is periodic in every round, so nothing restarts, darkens or
 * jumps where it wraps.
 */

/** The nodes by place: Contenido, Campañas, Desarrollo, Atención. */
export const TEAM_NODES = 4;

/** The order the core hands tasks out: Contenido, Atención, Campañas, Desarrollo. */
export const TASK_ORDER = [0, 3, 1, 2] as const;

/** The activities each node alternates, one per round. */
export const ACTIVITIES = 3;

export interface TeamTiming {
  readonly emit: number;
  readonly travel: number;
  readonly work: number;
  /** From one task's return to the core's next hand-over. */
  readonly beat: number;
}

/** The recommended times, at 100 % (the brief: 1–1.5 s a trip, 1.5–2 s of work). */
export const TEAM_TIMING: TeamTiming = { emit: 300, travel: 1250, work: 1750, beat: 250 };

/** The pace for a device that asks for reduced motion, when staff keep it moving. */
export const TEAM_GENTLE_TEMPO = 0.75;

/** The times at a step's settings: `speed` sets the tempo, `pause` the work. */
export function teamTiming(
  motion: ProcessMotion = DEFAULT_PROCESS_MOTION,
  gentle = false,
): TeamTiming {
  const tempo = (motion.speed / 100) * (gentle ? TEAM_GENTLE_TEMPO : 1);
  const at = (ms: number) => Math.round(ms / tempo);
  return {
    emit: at(TEAM_TIMING.emit),
    travel: at(TEAM_TIMING.travel),
    work: at(TEAM_TIMING.work * (motion.pause / 100)),
    beat: at(TEAM_TIMING.beat),
  };
}

/** One task, from the core's emission to the light's return. */
export const taskLength = (t: TeamTiming) => t.emit + 2 * t.travel + t.work;

/** The time between two tasks: a pair of tasks, and the beat between them, spans two. */
export const stagger = (t: TeamTiming) => (taskLength(t) + t.beat) / 2;

/** One round: four tasks. */
export const roundLength = (t: TeamTiming) => TASK_ORDER.length * stagger(t);

/** The whole timeline: a round per activity. */
export const teamLength = (t: TeamTiming) => ACTIVITIES * roundLength(t);

export type NodeState = 'idle' | 'out' | 'work' | 'back';

export interface TeamFrame {
  /** Each node's state, by place. */
  readonly nodes: readonly NodeState[];
  /** Each node's activity, by place: 0, 1 or 2. */
  readonly activity: readonly number[];
  /** Whether the core is handing a task out. */
  readonly emit: boolean;
}

export const FIRST_TEAM: TeamFrame = {
  nodes: ['idle', 'idle', 'idle', 'idle'],
  activity: [0, 0, 0, 0],
  emit: false,
};

/** Every task of the timeline: its node, its start and which of the node's activities it brings. */
const tasks = (t: TeamTiming) => {
  const s = stagger(t);
  const count = ACTIVITIES * TASK_ORDER.length;
  return Array.from({ length: count }, (_, k) => ({
    node: TASK_ORDER[k % TASK_ORDER.length] ?? 0,
    start: k * s,
    activity: Math.floor(k / TASK_ORDER.length),
  }));
};

const wrap = (ms: number, length: number) => (length ? ((ms % length) + length) % length : 0);

/** What the drawing shows `ms` after it started. */
export function teamAt(ms: number, t: TeamTiming): TeamFrame {
  const length = teamLength(t);
  if (length <= 0) return FIRST_TEAM;
  const at = wrap(ms, length);
  const nodes: NodeState[] = ['idle', 'idle', 'idle', 'idle'];
  // A node shows the activity of its latest task whose work has begun.
  const activity = [ACTIVITIES - 1, ACTIVITIES - 1, ACTIVITIES - 1, ACTIVITIES - 1];
  const seen = [-Infinity, -Infinity, -Infinity, -Infinity];
  let emit = false;
  for (const task of tasks(t)) {
    // The task as it stands now, or as it still stands from the round before the wrap.
    for (const start of [task.start, task.start - length]) {
      const into = at - start;
      if (into < 0) continue;
      const workFrom = t.emit + t.travel;
      if (into >= workFrom && start + workFrom > (seen[task.node] ?? -Infinity)) {
        seen[task.node] = start + workFrom;
        activity[task.node] = task.activity;
      }
      if (into >= taskLength(t)) continue;
      if (into < t.emit) emit = true;
      else if (into < workFrom) nodes[task.node] = 'out';
      else if (into < workFrom + t.work) nodes[task.node] = 'work';
      else nodes[task.node] = 'back';
    }
  }
  return { nodes, activity, emit };
}

/** The ms from `ms` until the frame next changes. */
export function teamNextChangeIn(ms: number, t: TeamTiming): number {
  const length = teamLength(t);
  if (length <= 0) return 0;
  const at = wrap(ms, length);
  const marks: number[] = [];
  for (const task of tasks(t))
    for (const offset of [0, t.emit, t.emit + t.travel, t.emit + t.travel + t.work, taskLength(t)])
      marks.push(wrap(task.start + offset, length));
  const later = marks.filter((m) => m > at);
  const next = later.length ? Math.min(...later) : Math.min(...marks) + length;
  return next - at;
}
