/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-team.tsx`, rama
 * `claude/kind-mendel-nx4k7o`). Se conservan el dibujo, el movimiento y los
 * comentarios originales; los cambios para Club Platform van marcados con
 * «Club Platform:».
 */

import { type ProcessMotion } from './motion';
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { CalendarIcon, CreditCardIcon, FolderIcon, GlobeIcon, HeartIcon, MegaphoneIcon, UsersIcon } from './icons';
import { useStepClock } from './motion-clock';
import { FLOW, dashFor, flowTiming, layerSpan, pulsesAt } from './team-flow';
import styles from './how-we-work.module.css';
import {
  ACTIVITIES,
  TEAM_GENTLE_TEMPO,
  TEAM_NODES,
  TEAM_TIMING,
  type TeamFrame,
  teamAt,
  teamLength,
  teamNextChangeIn,
  teamTiming,
} from './team-timeline';

/** Club Platform: Gestión (socios), Comunicación, Proyectos y Eventos, por lugar. */
const ICONS = [UsersIcon, MegaphoneIcon, FolderIcon, CalendarIcon] as const;
/**
 * Club Platform (v4.1383), la variante «support»: el MISMO dibujo, pero en el
 * centro un proyecto del club en vez del procesador, y alrededor su red de
 * apoyo —Donantes, Aliados, Voluntarios y Aportes—. Los pulsos que salen son la
 * difusión del proyecto (azul) y los que vuelven, el apoyo recibido (dorado).
 */
const SUPPORT_ICONS = [HeartIcon, GlobeIcon, CalendarIcon, CreditCardIcon] as const;

/** A pulse is drawn in three layers over its line: a faint tail, a brighter body, a bright head. */
const LAYERS = [
  { className: 'flowTail', length: FLOW.tail },
  { className: 'flowBody', length: FLOW.tail * 0.45 },
  { className: 'flowHead', length: FLOW.head },
] as const;

const HIDDEN = '0 1000';

/** Where each node meets the processor, in the chip's own box (0–1): its side and its height. */
export const TERMINALS = [
  { x: 0.03, y: 0.34 },
  { x: 0.97, y: 0.34 },
  { x: 0.03, y: 0.66 },
  { x: 0.97, y: 0.66 },
] as const;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * The line from a node to its terminal: down (or up) from the middle of the
 * node's inner edge, then across into the chip, with a small rounded corner.
 * Pure, so a test can check that every line ends on its terminal.
 */
export function wirePath(node: Box, chip: Box, place: number): string {
  const terminal = TERMINALS[place] ?? TERMINALS[0];
  const top = place < 2;
  const x0 = node.x + node.w / 2;
  const y0 = top ? node.y + node.h : node.y;
  const tx = chip.x + chip.w * terminal.x;
  const ty = chip.y + chip.h * terminal.y;
  const dx = Math.sign(tx - x0) || 1;
  const dy = Math.sign(ty - y0) || 1;
  const r = Math.max(0, Math.min(6, Math.abs(tx - x0) / 2, Math.abs(ty - y0) / 2));
  const n = (v: number) => Math.round(v * 10) / 10;
  return `M${n(x0)} ${n(y0)} V${n(ty - dy * r)} Q${n(x0)} ${n(ty)} ${n(x0 + dx * r)} ${n(ty)} H${n(tx)}`;
}

/** The processor (amendment 7): a chip with a brain etched in its circuits. No text. */
function Chip() {
  const across = [34, 50, 66];
  const grid = [22, 30, 38, 46, 54, 62, 70, 78];
  return (
    <svg className={styles['chip']} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <g className={styles['chipPins']}>
        {across.map((v, i) => (
          <g key={v} data-pin={i === 1 ? undefined : i === 0 ? 'upper' : 'lower'}>
            <rect x="2.5" y={v - 2} width="8" height="4" rx="1" />
            <rect x="89.5" y={v - 2} width="8" height="4" rx="1" />
          </g>
        ))}
        {across.map((v) => (
          <g key={`v${v}`}>
            <rect x={v - 2} y="2.5" width="4" height="8" rx="1" />
            <rect x={v - 2} y="89.5" width="4" height="8" rx="1" />
          </g>
        ))}
      </g>
      <rect className={styles['chipBody']} x="10" y="10" width="80" height="80" rx="11" />
      <rect className={styles['chipBevel']} x="14.5" y="14.5" width="71" height="71" rx="8" />
      <g className={styles['chipGrid']}>
        {grid.map((v) => (
          <path key={v} d={`M${v} 15V85M15 ${v}H85`} />
        ))}
      </g>
      <g className={styles['chipTraces']}>
        <path d="M10 34H19L24 39M10 66H19L24 61M90 34H81L76 39M90 66H81L76 61" />
        <path d="M10 50H25M90 50H75M50 10V24M50 90V72M34 10V17M66 10V17M34 90V83M66 90V83" />
        <circle cx="24" cy="39" r="1.6" />
        <circle cx="24" cy="61" r="1.6" />
        <circle cx="76" cy="39" r="1.6" />
        <circle cx="76" cy="61" r="1.6" />
        <circle cx="50" cy="24" r="1.6" />
        <circle cx="50" cy="72" r="1.6" />
      </g>
      <g className={styles['brain']}>
        <path d="M50 30C47 26 40 26 37 30C32 29 28 33 29 38C25 40 24 46 27 49C24 53 26 59 31 60C32 65 37 68 42 66C45 69 49 69 50 65" />
        <path d="M50 30C53 26 60 26 63 30C68 29 72 33 71 38C75 40 76 46 73 49C76 53 74 59 69 60C68 65 63 68 58 66C55 69 51 69 50 65" />
        <path d="M50 30V65" />
        <path d="M38 31C39 35 43 37 46 36M30 41C34 41 38 44 37 48M32 59C35 56 40 56 43 59" />
        <path d="M62 31C61 35 57 37 54 36M70 41C66 41 62 44 63 48M68 59C65 56 60 56 57 59" />
      </g>
    </svg>
  );
}

/**
 * Step 03's drawing (ADR-0048 amendment 7): four specialities around a
 * processor that coordinates them. The core emits, a light travels out to a
 * speciality, the speciality works — its node takes the blue, its icon works,
 * its line names what it is doing — and a light travels back; the core hands
 * the next task out. Contenido's piece goes on to Campañas, Atención's need to
 * Desarrollo, always through the core. Two specialities work at once at times,
 * never all four; nothing restarts, darkens, turns, bounces or moves.
 *
 * The lines are measured from the nodes and the chip as laid out, so each ends
 * on its terminal at every width; until measured (no script) the drawing keeps
 * its old elbows. It is an illustration of how the service works, with no
 * connection to any agent; it stays out of the accessibility tree. When it
 * moves is the shared clock's (`useStepClock`).
 */
export function TeamCore({
  words,
  motion,
  variant = 'team',
}: {
  /** The four specialities, then three activities each (and, for «support», the centre's label). */
  readonly words: readonly string[];
  readonly motion?: ProcessMotion | undefined;
  /** Club Platform (v4.1383): `support` puts a project card in the centre instead of the chip. */
  readonly variant?: 'team' | 'support';
}) {
  const icons = variant === 'support' ? SUPPORT_ICONS : ICONS;
  const root = useRef<HTMLDivElement>(null);
  const nodes = useRef<(HTMLSpanElement | null)[]>([]);
  const core = useRef<HTMLSpanElement>(null);
  const [wires, setWires] = useState<{ w: number; h: number; d: string[] } | null>(null);

  const timeline = useCallback(
    (_t: unknown, { motion: m, gentle }: { motion: ProcessMotion; gentle: boolean }) => {
      const t = teamTiming(m, gentle);
      return {
        length: teamLength(t),
        at: (ms: number) => teamAt(ms, t),
        next: (ms: number) => teamNextChangeIn(ms, t),
      };
    },
    [],
  );
  // The cycle has no still moment: its first frame is the moment it starts from, the work of
  // the round before included, so the first change never lights a node out of nowhere.
  const start = useMemo(() => teamAt(0, TEAM_TIMING), []);
  const { state, running, settings, frame } = useStepClock<TeamFrame>(
    root,
    motion,
    timeline,
    start,
  );
  const animated = state === 'full' || state === 'gentle';
  const t = teamTiming(settings, state === 'gentle');
  const glow = `vk-team-glow-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;

  // The flow along the lines (amendment 8): its own clock, advanced only while the drawing may
  // move, written straight to the layers so a frame never renders React.
  const layers = useRef<(SVGPathElement | null)[]>([]);
  const groups = useRef<(SVGGElement | null)[]>([]);
  const flowMs = useRef(0);
  const tempo = (settings.speed / 100) * (state === 'gentle' ? TEAM_GENTLE_TEMPO : 1);
  const paintFlow = useCallback(
    (show: boolean) => {
      const timing = flowTiming(tempo);
      for (let line = 0; line < TEAM_NODES; line++) {
        const pulses = show ? pulsesAt(line, flowMs.current, timing) : [];
        // A line carries one way at a time: blue out with an instruction, green back with the
        // work done (amendment 10). It changes only between trains, while nothing shows.
        const group = groups.current[line];
        const dir = pulses[0]?.dir;
        if (group && dir && group.getAttribute('data-dir') !== dir)
          group.setAttribute('data-dir', dir);
        for (let slot = 0; slot < FLOW.perTrain; slot++) {
          const pulse = pulses[slot];
          LAYERS.forEach((layer, l) => {
            const el = layers.current[(line * FLOW.perTrain + slot) * LAYERS.length + l];
            if (!el) return;
            if (!pulse) {
              el.setAttribute('stroke-dasharray', HIDDEN);
              return;
            }
            const dash = dashFor(layerSpan(pulse, layer.length));
            el.setAttribute('stroke-dasharray', dash.dasharray);
            el.setAttribute('stroke-dashoffset', dash.dashoffset);
          });
        }
      }
    },
    [tempo],
  );

  // The lines, measured from the layout; again whenever it changes size.
  useLayoutEffect(() => {
    const host = root.current;
    const chip = core.current;
    if (!host || !chip) return;
    const measure = () => {
      const base = host.getBoundingClientRect();
      const box = (el: Element): Box => {
        const r = el.getBoundingClientRect();
        return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
      };
      const chipBox = box(chip);
      const d = nodes.current.map((el, i) => (el ? wirePath(box(el), chipBox, i) : ''));
      setWires({ w: base.width, h: base.height, d });
    };
    // The observer measures once on its own as it starts, then on every change of size.
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  // Draw the flow where it stands after every render (the lines may just have been measured).
  useLayoutEffect(() => {
    paintFlow(animated);
  });

  useEffect(() => {
    if (!running || !animated || !wires) return;
    let last = performance.now();
    let id = 0;
    const tick = (now: number) => {
      // A long gap (a frame dropped, a tab woken) never jumps the flow forward.
      flowMs.current += Math.min(100, now - last);
      last = now;
      paintFlow(true);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [running, animated, wires, paintFlow]);

  const pace = {
    '--work': `${t.work}ms`,
    '--halo': Math.min(2, settings.depth / 100),
  } as CSSProperties;
  return (
    <div
      ref={root}
      className={`${styles['team']} ${styles['teamCore']}`}
      data-variant={variant}
      style={pace}
      data-motion={state}
      data-running={running ? '' : undefined}
      data-wired={wires ? '' : undefined}
      data-emit={animated && frame.emit ? '' : undefined}
    >
      {icons.map((Icon, i) => (
        <span
          key={i}
          ref={(el) => {
            nodes.current[i] = el;
          }}
          className={styles['member']}
          data-state={animated ? frame.nodes[i] : undefined}
        >
          <Icon size={15} />
          <span className={styles['memberText']}>
            <span className={styles['clip']}>{words[i] ?? ''}</span>
            <span className={styles['activities']}>
              {Array.from({ length: ACTIVITIES }, (_, a) => (
                <span key={a} data-on={(animated ? frame.activity[i] : 0) === a ? '' : undefined}>
                  {words[TEAM_NODES + i * ACTIVITIES + a] ?? ''}
                </span>
              ))}
            </span>
          </span>
        </span>
      ))}
      {wires ? (
        <svg
          className={styles['wires']}
          viewBox={`0 0 ${wires.w} ${wires.h}`}
          width={wires.w}
          height={wires.h}
          aria-hidden="true"
          focusable="false"
        >
          {wires.d.map((d, i) => (
            <path key={`w${i}`} className={styles['wire']} d={d} />
          ))}
          <defs>
            {/* The glow's region is the whole drawing and more, so no light is ever cut off. */}
            <filter
              id={glow}
              filterUnits="userSpaceOnUse"
              x={-24}
              y={-24}
              width={wires.w + 48}
              height={wires.h + 48}
            >
              <feGaussianBlur in="SourceGraphic" stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {wires.d.map((d, line) => (
            <g
              key={`f${line}`}
              ref={(el) => {
                groups.current[line] = el;
              }}
              className={styles['flow']}
              filter={`url(#${glow})`}
              // The line of a speciality at work glows a little brighter; the others keep flowing.
              data-hot={animated && frame.nodes[line] !== 'idle' ? '' : undefined}
            >
              {Array.from({ length: FLOW.perTrain }, (_, slot) =>
                LAYERS.map((layer, l) => (
                  <path
                    key={`${slot}-${l}`}
                    ref={(el) => {
                      layers.current[(line * FLOW.perTrain + slot) * LAYERS.length + l] = el;
                    }}
                    className={styles[layer.className]}
                    d={d}
                    pathLength={100}
                    strokeDasharray={HIDDEN}
                  />
                )),
              )}
            </g>
          ))}
        </svg>
      ) : null}
      <span ref={core} className={variant === 'support' ? `${styles['core']} ${styles['projectCore']}` : styles['core']}>
        <span className={styles['halo']} />
        {variant === 'support' ? (
          <span className={styles['projectCard']}>
            <FolderIcon size={18} />
            <span className={styles['projectLabel']}>{words[TEAM_NODES + TEAM_NODES * ACTIVITIES] ?? ''}</span>
          </span>
        ) : (
          <Chip />
        )}
      </span>
    </div>
  );
}
