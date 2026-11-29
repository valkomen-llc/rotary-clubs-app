/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-infrastructure.tsx`, rama
 * `claude/kind-mendel-nx4k7o`). Se conservan el dibujo, el movimiento y los
 * comentarios originales; los cambios para Club Platform van marcados con
 * «Club Platform:».
 */

import { type ProcessMotion } from './motion';
import { type CSSProperties, useRef } from 'react';

import {
  ArchiveIcon,
  CheckIcon,
  CloudUploadIcon,
  CreditCardIcon,
  GlobeIcon,
  LockIcon,
  MailIcon,
  PanelIcon,
  ServerIcon,
  UsersIcon,
  WindowIcon,
} from './icons';
import { edgeOpacity, msPerRow, rowFinish, rowHighlight, rowOffset } from './conveyor';
import { hlValue as hl, useConveyor } from './conveyor-motion';
import { useStepRunning } from './motion-clock';
import styles from './how-we-work.module.css';

/**
 * One icon per service, by place (amendment 6).
 * Club Platform: los servicios del ecosistema (sitio web, portal administrativo,
 * gestión de socios, seguridad, correo, almacenamiento, infraestructura, pagos e
 * inscripciones, copias de seguridad). «Correo» sigue en el lugar 4, con su bandeja.
 */
const ICONS = [
  WindowIcon,
  PanelIcon,
  UsersIcon,
  LockIcon,
  MailIcon,
  CloudUploadIcon,
  ServerIcon,
  CreditCardIcon,
  ArchiveIcon,
] as const;

/** The place of «Correos corporativos», whose icon carries its inbox. */
const MAIL = 4;

/**
 * Step 02's drawing (ADR-0048 amendment 6): a domain of its own and the
 * services that hang from it, carried up on a continuous belt — slowly, at
 * one constant speed, about three rows in view. The service crossing the
 * middle of the window takes the blue, and hands it over to the next one
 * progressively while the belt keeps moving. After «Copias de seguridad»
 * comes «Sitio web» again, at the same distance and speed as any other pair:
 * the list is drawn twice and the position returns by one whole list where
 * both copies coincide, so there is no start, no end, no fade and no pause.
 *
 * Once a service hands the blue on, a small green check comes in beside it and
 * a short run of green goes along its connection (amendment 10): what is
 * configured, beside what is being configured.
 *
 * The domain, the step's number, title and text stay where they are. The
 * drawing is an illustration out of the accessibility tree, with nothing to
 * focus, press or scroll; the second copy is hidden from screen readers too.
 * It moves only when the shared rules allow (`useStepRunning`); without
 * motion it stands with «Sitio web» in the middle. The belt moves through
 * `requestAnimationFrame` and writes its position and each row's blue straight
 * to the page, so a frame never renders React.
 */
export function InfrastructureBuild({
  words,
  motion,
}: {
  /** The domain, then the services, in order. */
  readonly words: readonly string[];
  readonly motion?: ProcessMotion | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const belt = useRef<HTMLSpanElement>(null);
  const count = Math.min(ICONS.length, Math.max(0, words.length - 1));
  const { state, gentle, settings, animates, running } = useStepRunning(root, motion);
  const visible = settings.rows;
  const ms = msPerRow(settings, gentle);
  const { start } = useConveyor(belt, { count, visible, ms, running, animates, finish: true });

  const services = words.slice(1, 1 + count);
  const pace = {
    '--rows': visible,
    '--edge': edgeOpacity(settings.depth),
  } as CSSProperties;
  return (
    <div
      ref={root}
      className={`${styles['tree']} ${styles['conveyor']}`}
      style={pace}
      data-motion={state}
      data-running={running ? '' : undefined}
    >
      <span className={styles['domain']}>
        <GlobeIcon size={15} />
        <span className={styles['clip']}>{words[0] ?? ''}</span>
      </span>
      <span className={styles['belt']}>
        <span ref={belt} className={styles['beltRows']} style={{ '--p': start } as CSSProperties}>
          {[0, 1].map((copy) =>
            services.map((word, i) => {
              const Icon = ICONS[i] ?? WindowIcon;
              const row = copy * count + i;
              return (
                <span
                  key={row}
                  className={styles['branch']}
                  // The second copy only closes the loop: screen readers never meet it.
                  aria-hidden={copy === 1 ? true : undefined}
                  style={finishStyle(row, start, visible, count)}
                >
                  <span className={i === MAIL ? styles['inbox'] : styles['icon']}>
                    <Icon size={16} />
                  </span>
                  <span className={styles['grow']}>{word}</span>
                  {/* Configured (amendment 10): a small green check once it hands the blue on. */}
                  <span className={styles['ok']}>
                    <CheckIcon size={12} />
                  </span>
                  <span className={styles['bar']} />
                </span>
              );
            }),
          )}
        </span>
      </span>
    </div>
  );
}

/** A row's first frame, as the belt would paint it: its blue and its finish. */
export function finishStyle(row: number, p: number, visible: number, count: number): CSSProperties {
  const f = rowFinish(rowOffset(row, p, visible, count));
  return {
    '--hl': hl(rowHighlight(row, p, visible, count)),
    '--done': hl(f.done),
    '--trace': hl(f.trace),
    '--trace-light': hl(f.traceLight),
  } as CSSProperties;
}
