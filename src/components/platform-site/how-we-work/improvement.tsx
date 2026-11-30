/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-improvement.tsx`, rama
 * `claude/kind-mendel-nx4k7o`). Se conservan el dibujo, el movimiento y los
 * comentarios originales; los cambios para Club Platform van marcados con
 * «Club Platform:».
 */

import { type ProcessMotion } from './motion';
import { type CSSProperties, type ReactNode, useCallback, useRef } from 'react';

import {
  ActivityIcon,
  ChartBarsIcon,
  DocumentIcon,
  FolderIcon,
  GaugeIcon,
  ListIcon,
  MergeIcon,
  SparkleIcon,
  TargetIcon,
  TrendIcon,
  UsersIcon,
} from './icons';
import { edgeOpacity, msPerRow, rowHighlight } from './conveyor';
import { hlValue as hl, useConveyor } from './conveyor-motion';
import { useStepRunning } from './motion-clock';
import styles from './how-we-work.module.css';

/**
 * One icon per category, by place (amendment 9).
 * Club Platform: el lugar 4 («Proyectos y actividades») lleva una carpeta en
 * vez del embudo de ventas; los demás conservan el ícono original.
 */
const ICONS = [
  MergeIcon,
  GaugeIcon,
  ActivityIcon,
  ChartBarsIcon,
  FolderIcon,
  UsersIcon,
  TrendIcon,
  DocumentIcon,
  // Club Platform (v4.1383): el lugar 8 es la recomendación de la IA.
  SparkleIcon,
  ListIcon,
] as const;

/** The categories whose passing brightens the review below: deciding, and what comes next. */
export const REVIEW_ROWS = [8, 9] as const;

/** How long one of the small drawings takes to play, against the belt's row. */
const MINI_PER_ROW = 1.2;

const css = (vars: Record<string, string | number>) => vars as CSSProperties;

/*
 * The small drawing at the end of each row: a sketch of what the category
 * looks at, never a measure. No axis, no figure, no percentage, nothing that
 * says it is live. Each one is its own pattern, so the list does not read as
 * ten rising lines. It plays only while the drawing moves (CSS, under
 * `data-motion`); standing still it shows its resolved state. Marks of class
 * `minor` give way on a narrow column, so a phone gets a simpler drawing.
 */
const MINIS: readonly (() => ReactNode)[] = [
  // Datos multicanal: three points from different places converge on one.
  () => (
    <>
      <path className={styles['miniFaint']} d="M4 3 32 8M4 8h28M4 13l28-5" />
      <circle
        className={styles['miniMove']}
        style={css({ '--dx': '28px', '--dy': '5px' })}
        cx="4"
        cy="3"
        r="1.6"
      />
      <circle
        className={styles['miniMove']}
        style={css({ '--dx': '28px', '--dy': '0px', '--d': 0.15 })}
        cx="4"
        cy="8"
        r="1.6"
      />
      <circle
        className={`${styles['miniMove']} ${styles['minor']}`}
        style={css({ '--dx': '28px', '--dy': '-5px', '--d': 0.3 })}
        cx="4"
        cy="13"
        r="1.6"
      />
      <circle className={styles['miniMark']} cx="34" cy="8" r="2.4" />
    </>
  ),
  // Indicadores: three bars adjust their length.
  () => (
    <>
      <rect
        className={styles['miniGrow']}
        style={css({ '--from': 0.45, '--d': 0 })}
        x="3"
        y="2"
        width="30"
        height="2.6"
        rx="1.3"
      />
      <rect
        className={styles['miniGrow']}
        style={css({ '--from': 0.8, '--to': 0.55, '--d': 0.2 })}
        x="3"
        y="6.7"
        width="34"
        height="2.6"
        rx="1.3"
      />
      <rect
        className={`${styles['miniGrow']} ${styles['minor']}`}
        style={css({ '--from': 0.5, '--to': 0.75, '--d': 0.4 })}
        x="3"
        y="11.4"
        width="30"
        height="2.6"
        rx="1.3"
      />
    </>
  ),
  // Seguimiento de resultados: a point travels a line, past its checkpoints.
  () => (
    <>
      <path className={styles['miniFaint']} d="M4 8h32" />
      <circle className={`${styles['miniStop']} ${styles['minor']}`} cx="4" cy="8" r="1.3" />
      <circle className={`${styles['miniStop']} ${styles['minor']}`} cx="20" cy="8" r="1.3" />
      <circle className={styles['miniStop']} cx="36" cy="8" r="1.3" />
      <circle
        className={styles['miniTravel']}
        style={css({ '--dx': '32px' })}
        cx="4"
        cy="8"
        r="2.3"
      />
    </>
  ),
  // Rendimiento de campañas: two pairs of bars appear side by side, to compare.
  () => (
    <>
      <path className={styles['miniFaint']} d="M3 15h34" />
      <rect
        className={styles['miniRise']}
        style={css({ '--d': 0 })}
        x="7"
        y="5"
        width="4"
        height="10"
        rx="1"
      />
      <rect
        className={`${styles['miniRise']} ${styles['miniAlt']}`}
        style={css({ '--d': 0.1 })}
        x="12"
        y="9"
        width="4"
        height="6"
        rx="1"
      />
      <rect
        className={`${styles['miniRise']} ${styles['minor']}`}
        style={css({ '--d': 0.25 })}
        x="24"
        y="8"
        width="4"
        height="7"
        rx="1"
      />
      <rect
        className={`${styles['miniRise']} ${styles['miniAlt']} ${styles['minor']}`}
        style={css({ '--d': 0.35 })}
        x="29"
        y="3"
        width="4"
        height="12"
        rx="1"
      />
    </>
  ),
  // Conversiones y ventas: three stages light in turn.
  () => (
    <>
      <path className={styles['miniFaint']} d="M9.9 8h6.7M23.4 8h8.2" />
      <circle className={styles['miniStage']} style={css({ '--d': 0 })} cx="6" cy="8" r="3.4" />
      <circle
        className={`${styles['miniStage']} ${styles['minor']}`}
        style={css({ '--d': 0.25 })}
        cx="20"
        cy="8"
        r="2.9"
      />
      <circle className={styles['miniStage']} style={css({ '--d': 0.5 })} cx="34" cy="8" r="2.4" />
    </>
  ),
  // Audiencias y segmentos: groups of points, each at its own intensity.
  () => (
    <>
      {[
        [5, 5],
        [9, 9],
        [5, 12],
      ].map(([x, y]) => (
        <circle
          key={`a${x}${y}`}
          className={styles['miniGroup']}
          style={css({ '--d': 0, '--o': 1 })}
          cx={x}
          cy={y}
          r="1.7"
        />
      ))}
      {[
        [18, 4],
        [22, 8],
        [17, 11],
        [21, 13],
      ].map(([x, y]) => (
        <circle
          key={`b${x}${y}`}
          className={styles['miniGroup']}
          style={css({ '--d': 0.33, '--o': 0.6 })}
          cx={x}
          cy={y}
          r="1.7"
        />
      ))}
      {[
        [31, 6],
        [35, 10],
      ].map(([x, y]) => (
        <circle
          key={`c${x}${y}`}
          className={`${styles['miniGroup']} ${styles['minor']}`}
          style={css({ '--d': 0.66, '--o': 0.35 })}
          cx={x}
          cy={y}
          r="1.7"
        />
      ))}
    </>
  ),
  // Tendencias y hallazgos: a line draws itself and a point of interest is marked on it.
  () => (
    <>
      <path className={styles['miniDraw']} pathLength={1} d="M3 12 10 9l6 3 7-7 6 3 8-4" />
      {/* The finding: a green ring marks the point (amendment 10). */}
      <circle className={`${styles['miniFind']} ${styles['miniOk']}`} cx="23" cy="5" r="3.2" />
      <circle className={styles['miniMark']} cx="23" cy="5" r="1.3" />
    </>
  ),
  // Reportes: lines appear inside a small document.
  () => (
    <>
      <rect className={styles['miniPage']} x="11" y="1.2" width="18" height="13.6" rx="1.6" />
      <rect
        className={styles['miniWrite']}
        style={css({ '--d': 0 })}
        x="14"
        y="4.2"
        width="12"
        height="1.6"
        rx="0.8"
      />
      <rect
        className={styles['miniWrite']}
        style={css({ '--d': 0.15 })}
        x="14"
        y="7.2"
        width="9"
        height="1.6"
        rx="0.8"
      />
      <rect
        className={`${styles['miniWrite']} ${styles['minor']}`}
        style={css({ '--d': 0.3 })}
        x="14"
        y="10.2"
        width="11"
        height="1.6"
        rx="0.8"
      />
      {/* The report complete: a green check once its lines are written (amendment 10). */}
      <path
        className={`${styles['miniConfirm']} ${styles['miniOk']}`}
        pathLength={1}
        d="m31.5 9.2 2.1 2.1 3.9-4.4"
      />
    </>
  ),
  // Toma de decisiones: of two alternatives, one is taken.
  () => (
    <>
      <path className={styles['miniFaint']} d="M3 8h9M12 8l8 5h9" />
      <path className={styles['miniPick']} pathLength={1} d="M3 8h9l8-5h9" />
      <circle className={`${styles['miniStop']} ${styles['minor']}`} cx="31" cy="13" r="1.8" />
      <circle className={styles['miniChosen']} cx="31" cy="3" r="2.2" />
    </>
  ),
  // Próximas acciones: two or three items, highlighted one after the other.
  () => (
    <>
      {[2.4, 6.9, 11.4].map((y, i) => (
        <g key={y} className={i === 2 ? styles['minor'] : undefined}>
          {/* An action confirmed: its box fills green, one after another (amendment 10). */}
          <rect
            className={`${styles['miniTick']} ${styles['miniOk']}`}
            style={css({ '--d': i * 0.22, '--rest': i === 0 ? 1 : 0 })}
            x="4"
            y={y}
            width="2.6"
            height="2.6"
            rx="0.6"
          />
          <rect
            className={styles['miniItem']}
            style={css({ '--d': i * 0.22 })}
            x="10"
            y={y + 0.5}
            width={i === 1 ? 18 : 24}
            height="1.6"
            rx="0.8"
          />
        </g>
      ))}
    </>
  ),
];

/**
 * Step 04's drawing (ADR-0048 amendment 9): the information the business
 * produces, carried up on step 02's continuous belt — ten categories, about
 * three in view, one constant speed, the one in the middle in the blue and
 * handing it over to the next while the belt keeps moving. After «Próximas
 * acciones» comes «Datos multicanal» again at the same distance and speed: the
 * list is drawn twice, the second copy hidden from screen readers.
 *
 * Each row ends in a small drawing of what that category looks at. Under the
 * list «Revisar decisiones» stays where it is, a label and never a control; its
 * outline and icon brighten slightly while «Toma de decisiones» and «Próximas
 * acciones» pass the middle, read from the same frame as the belt.
 *
 * It moves only when the shared rules allow (`useStepRunning`); without motion
 * it stands with «Datos multicanal» in the middle and every drawing resolved.
 */
export function ImprovementBelt({
  words,
  motion,
}: {
  /** The ten categories, then the review under them. */
  readonly words: readonly string[];
  readonly motion?: ProcessMotion | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const belt = useRef<HTMLSpanElement>(null);
  const count = Math.min(ICONS.length, Math.max(0, words.length - 1));
  const { state, gentle, settings, animates, running } = useStepRunning(root, motion);
  const visible = settings.rows;
  const ms = msPerRow(settings, gentle);

  const onPaint = useCallback(
    (p: number) => {
      const node = root.current;
      if (!node) return;
      const value = hl(reviewGlow(p, visible, count));
      if (node.style.getPropertyValue('--review') !== value)
        node.style.setProperty('--review', value);
    },
    [visible, count],
  );
  const { start } = useConveyor(belt, { count, visible, ms, running, animates, onPaint });

  const categories = words.slice(0, count);
  const review = words[count] ?? '';
  const pace = css({
    '--rows': visible,
    '--edge': edgeOpacity(settings.depth),
    '--mini': `${Math.round(ms * MINI_PER_ROW)}ms`,
    '--review': hl(reviewGlow(start, visible, count)),
  });
  return (
    <div
      ref={root}
      className={`${styles['sheet']} ${styles['improve']}`}
      style={pace}
      data-motion={state}
      data-running={running ? '' : undefined}
    >
      <span className={styles['ledger']}>
        <span ref={belt} className={styles['ledgerRows']} style={css({ '--p': start })}>
          {[0, 1].map((copy) =>
            categories.map((word, i) => {
              const Icon = ICONS[i] ?? ListIcon;
              const Mini = MINIS[i];
              const row = copy * count + i;
              return (
                <span
                  key={row}
                  className={styles['entry']}
                  // The second copy only closes the loop: screen readers never meet it.
                  aria-hidden={copy === 1 ? true : undefined}
                  style={css({ '--hl': hl(rowHighlight(row, start, visible, count)) })}
                >
                  <Icon size={17} />
                  <span className={styles['grow']}>{word}</span>
                  {Mini ? (
                    <svg className={styles['mini']} viewBox="0 0 40 16" aria-hidden="true">
                      <Mini />
                    </svg>
                  ) : null}
                </span>
              );
            }),
          )}
        </span>
      </span>
      <span className={`${styles['tag']} ${styles['tagWide']} ${styles['review']}`}>
        <TargetIcon size={15} />
        <span className={styles['clip']}>{review}</span>
      </span>
    </div>
  );
}

/** How much the review brightens at position `p`: the highest share of the blue its rows take. */
export function reviewGlow(p: number, visible: number, count: number): number {
  let glow = 0;
  for (const row of REVIEW_ROWS) {
    if (row >= count) continue;
    for (const copy of [0, count])
      glow = Math.max(glow, rowHighlight(row + copy, p, visible, count));
  }
  return glow;
}
