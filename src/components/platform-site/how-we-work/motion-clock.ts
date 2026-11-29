/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-motion-clock.ts`, rama
 * `claude/kind-mendel-nx4k7o`). El reloj y las reglas de cuándo se mueve un
 * dibujo son los originales. Lo único que cambia son tres dependencias de la
 * aplicación de Valkomerce, que aquí no existen:
 *
 * - `useReducedMotion` (de `hero-backdrop`): la misma suscripción a
 *   `prefers-reduced-motion`, escrita aquí con `useSyncExternalStore`.
 * - `usePreviewMotion` (el interruptor de la vista previa de su editor): la vista
 *   previa de Club Platform es la página real en un iframe, así que se ve como la
 *   ve el visitante. Siempre `false`.
 * - `useMovingBackground` (la línea de pausa del pie de Valkomerce): el pie de
 *   Club Platform no tiene esa línea. Siempre `false`; las demás pausas
 *   (fuera de pantalla, pestaña oculta, puntero encima, foco) siguen iguales.
 */
import { type RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { DEFAULT_PROCESS_MOTION, type ProcessMotion } from './motion';
import { type DiagnosisTiming, diagnosisTiming } from './diagnosis-timeline';

const REDUCED = '(prefers-reduced-motion: reduce)';
const subscribeToReducedMotion = (onChange: () => void) => {
    if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
    const media = window.matchMedia(REDUCED);
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
};
const readReducedMotion = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(REDUCED).matches : false);
const readReducedMotionOnServer = () => null;

/** `null` hasta que el navegador responde (como en Valkomerce: el primer cuadro no se mueve). */
export function useReducedMotion(): boolean | null {
    return useSyncExternalStore<boolean | null>(subscribeToReducedMotion, readReducedMotion, readReducedMotionOnServer);
}

/** Valkomerce: el interruptor de su vista previa. Aquí la vista previa es la página real. */
const usePreviewMotion = () => false;

/** Valkomerce: la pausa del pie. Aquí no existe; la función se queda para no tocar el reloj. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const useMovingBackground = (_moving: boolean) => false;

/** What a step's drawing is doing, for the editor and the tests: `pending` until the browser answers. */
export type StepMotionState = 'pending' | 'off' | 'still' | 'gentle' | 'full';

/** A drawing's cycle, pure: its length, its frame at a time, and when that frame next changes. */
export interface StepTimeline<F> {
  readonly length: number;
  readonly at: (ms: number) => F;
  readonly next: (ms: number) => number;
}

/**
 * When a drawing of «Cómo trabajamos» may move (ADR-0048 amendments 3–6): only
 * on screen with the tab shown; never while the pointer is over the drawing or
 * focus is in its step, nor on the footer's pause line when staff show it. A
 * device that asks for reduced motion moves it at a gentler pace, or not at all
 * when staff chose «still»; the editor's preview can show the full motion
 * anyway. Every moving drawing reads this, whether it steps or flows.
 */
export function useStepRunning(
  root: RefObject<HTMLElement | null>,
  motion: ProcessMotion | undefined,
) {
  const reduced = useReducedMotion();
  const forced = usePreviewMotion();
  const settings = motion ?? DEFAULT_PROCESS_MOTION;
  // The preview's switch shows the full motion, as a visitor without the setting sees it.
  const gentle = reduced === true && !forced;
  const state: StepMotionState = !settings.enabled
    ? 'off'
    : reduced === null
      ? 'pending'
      : gentle
        ? settings.reducedMotion === 'still'
          ? 'still'
          : 'gentle'
        : 'full';
  const animates = state === 'gentle' || state === 'full';
  const footerPaused = useMovingBackground(animates);
  // Without an observer to ask, the drawing counts as on screen.
  const [onScreen, setOnScreen] = useState(() => typeof IntersectionObserver === 'undefined');
  const [shown, setShown] = useState(true);
  const [held, setHeld] = useState(false);

  // On screen, and the tab shown.
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const onVisibility = () => setShown(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) setOnScreen(entry.isIntersecting);
      });
      observer.observe(node);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      observer?.disconnect();
    };
  }, [root]);

  // Held while the pointer is over the drawing or focus is in its step.
  useEffect(() => {
    const node = root.current;
    const step: HTMLElement | null = node?.closest('li') ?? node;
    if (!node || !step) return;
    let pointer = false;
    let focus = false;
    const update = () => setHeld(pointer || focus);
    const enter = () => {
      pointer = true;
      update();
    };
    const leave = () => {
      pointer = false;
      update();
    };
    const focusIn = () => {
      focus = true;
      update();
    };
    const focusOut = (event: FocusEvent) => {
      focus = event.relatedTarget instanceof Node && step.contains(event.relatedTarget);
      update();
    };
    node.addEventListener('pointerenter', enter);
    node.addEventListener('pointerleave', leave);
    step.addEventListener('focusin', focusIn);
    step.addEventListener('focusout', focusOut);
    return () => {
      node.removeEventListener('pointerenter', enter);
      node.removeEventListener('pointerleave', leave);
      step.removeEventListener('focusin', focusIn);
      step.removeEventListener('focusout', focusOut);
    };
  }, [root]);

  return {
    state,
    gentle,
    settings,
    animates,
    running: animates && onScreen && shown && !held && !footerPaused,
  } as const;
}

/**
 * The clock of a drawing that steps from frame to frame (step 01's list): it
 * advances only while the drawing may move, and keeps its place across a hold.
 */
export function useStepClock<F>(
  root: RefObject<HTMLElement | null>,
  motion: ProcessMotion | undefined,
  /** The drawing's cycle at these times; the step's settings and pace come with them for drawings with times of their own. */
  timeline: (
    timing: DiagnosisTiming,
    context: { readonly motion: ProcessMotion; readonly gentle: boolean },
  ) => StepTimeline<F>,
  first: F,
) {
  const { state, gentle, settings, animates, running: allowed } = useStepRunning(root, motion);
  const { speed, pause, finalPause } = settings;
  const timing = useMemo(
    () => diagnosisTiming({ ...DEFAULT_PROCESS_MOTION, speed, pause, finalPause }, gentle),
    [speed, pause, finalPause, gentle],
  );
  const cycle = useMemo(
    () => timeline(timing, { motion: settings, gentle }),
    [timeline, timing, settings, gentle],
  );
  const [frame, setFrame] = useState<F>(first);
  const elapsed = useRef(0);
  const running = allowed && cycle.length > 0;

  // The clock: it advances only while running, and keeps its place on a hold.
  useEffect(() => {
    if (!running) return;
    let stamp = performance.now();
    let id = 0;
    const advance = () => {
      const now = performance.now();
      elapsed.current = (elapsed.current + (now - stamp)) % cycle.length;
      stamp = now;
    };
    const schedule = () => {
      id = window.setTimeout(
        () => {
          advance();
          setFrame(cycle.at(elapsed.current));
          schedule();
        },
        cycle.next(elapsed.current) + 1,
      );
    };
    schedule();
    return () => {
      window.clearTimeout(id);
      advance();
    };
  }, [running, cycle]);

  // Motion no longer allowed (the preview's override turned off): the first frame.
  useEffect(() => {
    if (animates) return;
    elapsed.current = 0;
    const id = window.setTimeout(() => setFrame(first), 0);
    return () => window.clearTimeout(id);
  }, [animates, first]);

  return {
    state,
    running,
    timing,
    settings,
    frame: animates ? frame : first,
  } as const;
}
