/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-diagnosis.tsx`, rama
 * `claude/kind-mendel-nx4k7o`). Se conservan el dibujo, el movimiento y los
 * comentarios originales; los cambios para Club Platform van marcados con
 * «Club Platform:».
 */

import { type ProcessMotion } from './motion';
import { type CSSProperties, useCallback, useRef } from 'react';

import { CheckSquareIcon, DocumentIcon, SparkleIcon } from './icons';
import {
  type DiagnosisTiming,
  FIRST_FRAME,
  cycleLength,
  diagnosisAt,
  nextChangeIn,
} from './diagnosis-timeline';
import { type StepMotionState, useStepClock } from './motion-clock';
import styles from './how-we-work.module.css';

/**
 * Step 01's drawing (ADR-0048 amendments 3–5): a sheet of the business whose
 * list is read one category at a time, as someone going through it — a
 * selection that moves down, a window that follows it only when it must, a
 * pause on the last, and the list again from the top.
 *
 * The selection is one marker (amendment 5): it slides between rows inside the
 * window and stays put while the rows move under it, so there is never more
 * than one selected row on screen — not two crossing as the list scrolls.
 *
 * It is an illustration, not a form: nothing in it takes focus, a pointer or
 * the wheel (the window clips with `overflow: hidden` and moves its rows with
 * a transform, so the page scrolls as ever), and the whole drawing stays out
 * of the accessibility tree. The server draws the first frame. When it runs,
 * and its pace, is the shared clock's (`useStepClock`).
 */

/** What the list is doing, for the editor and the tests. */
export type DiagnosisMotionState = StepMotionState;

/** How far a row away from the selection steps back, at a depth in %. */
export const rowOpacity = (distance: number, depth: number): number =>
  Math.round((1 - Math.min(0.7, (depth / 100) * 0.2 * distance)) * 1000) / 1000;

export function DiagnosisList({
  doneHead,
  runningHead,
  categories,
  motion,
}: {
  /** The header once the list has been read («Plan definido»). */
  readonly doneHead: string;
  /** The header while it is read («Conociendo tu negocio»). */
  readonly runningHead: string;
  readonly categories: readonly string[];
  /** The step's own motion; absent reads the recommended one. */
  readonly motion?: ProcessMotion | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const count = categories.length;
  const visible = motion?.rows ?? 3;
  const timeline = useCallback(
    (t: DiagnosisTiming) => ({
      length: cycleLength(count, t),
      at: (ms: number) => diagnosisAt(ms, count, t, visible),
      next: (ms: number) => nextChangeIn(ms, count, t),
    }),
    [count, visible],
  );
  const { state, running, timing, settings, frame } = useStepClock(
    root,
    motion,
    timeline,
    FIRST_FRAME,
  );
  // A frame from other settings (fewer rows) never leaves the window past the list's end.
  const top = Math.min(frame.top, Math.max(0, count - visible));
  const selected = Math.min(frame.selected, count - 1);
  const pace = {
    '--rows': visible,
    '--top': top,
    // The marker's place in the window: it moves only when the window does not.
    '--mark': selected - top,
    '--scroll-time': `${timing.scroll}ms`,
    '--select-time': `${timing.select}ms`,
    '--fade-time': `${timing.fadeOut}ms`,
  } as CSSProperties;
  return (
    <div
      ref={root}
      className={`${styles['sheet']} ${styles['diagnosis']}`}
      style={pace}
      data-motion={state}
      data-phase={frame.phase}
      data-selected={selected}
      data-running={running ? '' : undefined}
    >
      <span className={styles['sheetHead']}>
        <DocumentIcon size={18} />
        {/* Club Platform (v4.1383): la ficha alimenta una memoria que la IA CONSULTA; el destello lo dice, discreto. */}
        <span className={styles['headRight']}>
          <SparkleIcon size={13} className={styles['aiMark']} />
          <span className={`${styles['tag']} ${styles['clip']}`}>
            <span className={styles['heads']}>
              <span data-on={frame.done ? undefined : ''}>{runningHead}</span>
              <span data-on={frame.done ? '' : undefined}>{doneHead}</span>
            </span>
          </span>
        </span>
      </span>
      <span className={styles['window']}>
        <span className={styles['marker']} />
        <span className={styles['rows']}>
          {categories.map((category, i) => (
            <span
              key={i}
              className={
                i === selected ? `${styles['check']} ${styles['checkOn']}` : styles['check']
              }
              // Read and recorded (ADR-0048 amendment 10): its check turns green, its box fills.
              data-done={i < selected && frame.phase !== 'in' ? '' : undefined}
              style={
                {
                  '--row-opacity': rowOpacity(Math.abs(i - selected), settings.depth),
                } as CSSProperties
              }
            >
              <CheckSquareIcon size={17} />
              <span className={styles['grow']}>{category}</span>
              {/* Two short lines where a note would be: a sketch of text, never a measure. */}
              <span className={styles['note']}>
                <span />
                <span />
              </span>
            </span>
          ))}
        </span>
      </span>
    </div>
  );
}
