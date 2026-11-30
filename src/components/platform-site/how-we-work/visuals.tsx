/*
 * «Cómo trabajamos» de Club Platform (v4.1378.0). COPIA de Valkomerce
 * (`apps/dashboard/app/_components/sections/process-visuals.tsx`, rama
 * `claude/kind-mendel-nx4k7o`): el mismo reparto de palabras por lugar y los
 * mismos cuatro dibujos. Cambia sólo de dónde salen las palabras de fábrica:
 * `PROCESS_VISUAL_LABELS` de Club Platform (organización, ecosistema, equipos
 * del club, indicadores institucionales), en `src/lib/platformSiteSpec.ts`.
 */
import type { ReactNode } from 'react';

import { DiagnosisList } from './diagnosis';
import { ImprovementBelt } from './improvement';
import { InfrastructureBuild } from './infrastructure';
import { PROCESS_VISUAL_LABELS, type ProcessMotion, type ProcessVisual, visualLabels } from './motion';
import { TeamCore } from './team';
import styles from './how-we-work.module.css';

/*
 * The drawings of «Cómo trabajamos» (ADR-0048): one small, schematic piece of
 * interface per step. They stand for the process and do nothing: every part is
 * a `span`, none takes focus or a pointer, and none shows a figure, a customer
 * or a result. The words in them are real text — selectable, never an image —
 * and the whole drawing stays out of the accessibility tree: the step's title
 * and text say what it means.
 */

/** The words a drawing is given, in the order it draws them. */
type Words = readonly string[];

interface VisualProps {
    readonly t: Words;
    readonly motion?: ProcessMotion | undefined;
}
const at = (t: Words, i: number) => t[i] ?? '';

/** A sheet of the organisation, read one category at a time. */
function Diagnosis({ t, motion }: VisualProps) {
    return <DiagnosisList doneHead={at(t, 0)} categories={t.slice(1, -1)} runningHead={at(t, t.length - 1)} motion={motion} />;
}

/** A domain of its own and what hangs from it, built one at a time. */
function Infrastructure({ t, motion }: VisualProps) {
    return <InfrastructureBuild words={t} motion={motion} />;
}

/** Four areas around a processor that coordinates them. */
function Team({ t, motion }: VisualProps) {
    return <TeamCore words={t} motion={motion} />;
}

/** Club Platform (v4.1383): a project of the club and the network that supports it. */
function Support({ t, motion }: VisualProps) {
    return <TeamCore words={t} motion={motion} variant="support" />;
}

/** What the organisation produces, read on a continuous belt, and the review it leads to. */
function Improvement({ t, motion }: VisualProps) {
    return <ImprovementBelt words={t} motion={motion} />;
}

const VISUALS: Readonly<Record<ProcessVisual, (props: VisualProps) => ReactNode>> = {
    diagnosis: Diagnosis,
    infrastructure: Infrastructure,
    team: Team,
    support: Support,
    improvement: Improvement,
};

export function ProcessVisualPanel({ visual, labels, motion }: { readonly visual: ProcessVisual; readonly labels?: readonly string[] | undefined; readonly motion?: ProcessMotion | undefined }) {
    const Visual = VISUALS[visual] ?? Diagnosis;
    return (
        <div className={styles['visual']} aria-hidden="true" data-visual={visual}>
            <Visual t={visualLabels(PROCESS_VISUAL_LABELS[visual] ?? [], labels)} motion={motion} />
        </div>
    );
}
