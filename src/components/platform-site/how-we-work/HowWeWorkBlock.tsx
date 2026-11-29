/**
 * Sitio web de Club Platform — «Cómo trabajamos» (v4.1378.0)
 *
 * El bloque animado de Valkomerce (`process-scene.tsx` + `statement-head.tsx`,
 * rama `claude/kind-mendel-nx4k7o`), CLONADO: la misma cabecera (antetítulo a
 * la izquierda, enunciado grande a la derecha, o título con descripción al
 * lado), los mismos cuatro pasos numerados 01–04 con su dibujo animado, título
 * y texto, y el mismo cierre con un enlace bajo una línea.
 *
 * Lo que es de Club Platform: las palabras (salen del contenedor que se edita en
 * «Páginas y contenido»), el tono y el acento (de una lista cerrada), el botón
 * (los botones del sitio institucional, que se resuelven en el servidor) y la
 * disposición en tableta. El movimiento de los cuatro dibujos es UNO para el
 * contenedor (en Valkomerce es por paso); ver `docs/claude/sitio-web-de-club-platform.md`.
 *
 * Todos los componentes van FUERA del principal (regla del repositorio).
 */
import type { CSSProperties, ReactNode } from 'react';

import { ArrowUpRightIcon } from './icons';
import { type ProcessMotion, type ProcessVisual } from './motion';
import { PROCESS_IDENTITY_TONES } from '../../../lib/platformSiteSpec';
import { ProcessVisualPanel } from './visuals';
import styles from './how-we-work.module.css';

export interface HowWeWorkStep { id: string; title: string; text: string; visual: ProcessVisual; labels: string[] }
export interface HowWeWorkData {
    head: 'statement' | 'title';
    eyebrow: string;
    title: string;
    description: string;
    tone: 'light' | 'concrete' | 'geo' | 'night' | 'black';
    /** El color del acento ya resuelto para el tono (`#rrggbb`). */
    accentHex: string;
    tablet: 'two' | 'one';
    motion: ProcessMotion;
    items: HowWeWorkStep[];
    /** El botón de cierre, ya resuelto; sin él no hay cierre. */
    hasCta: boolean;
}

/** A step's number is its place in the list: 01, 02… never data. */
const numberOf = (index: number) => String(index + 1).padStart(2, '0');

/**
 * Las palabras de un título; el fragmento entre `[[` y `]]` va en el acento
 * (como `parseHeadline` de Valkomerce). Sólo texto: un título no inyecta nada.
 */
export const headlineSegments = (headline: string): { text: string; highlight: boolean }[] => {
    const out: { text: string; highlight: boolean }[] = [];
    const re = /\[\[([^\]]*)\]\]/g; let last = 0; let m: RegExpExecArray | null;
    while ((m = re.exec(headline))) {
        if (m.index > last) out.push({ text: headline.slice(last, m.index), highlight: false });
        if (m[1]) out.push({ text: m[1], highlight: true });
        last = m.index + m[0].length;
    }
    if (last < headline.length) out.push({ text: headline.slice(last), highlight: false });
    return out;
};

const HeadlineWords = ({ headline, accentClass }: { headline: string; accentClass: string | undefined }) => (
    <>{headlineSegments(headline).map((seg, i) => <span key={i} className={seg.highlight ? accentClass : undefined}>{seg.text}</span>)}</>
);

/** La cabecera como enunciado (Valkomerce, ADR-0048 enmienda 1): antetítulo a la izquierda, un párrafo grande a la derecha. */
const StatementHead = ({ eyebrow, headline, lede, titleId }: { eyebrow: string; headline: string; lede: string; titleId: string }) => (
    <div className={styles['shHead']} data-head="statement">
        {eyebrow ? <p className={styles['shEyebrow']}>{eyebrow}</p> : <span />}
        <div className={styles['shBody']}>
            <div className={styles['shStatement']}>
                <h2 className={styles['shLead']} id={titleId}><HeadlineWords headline={headline} accentClass={styles['shAccent']} /></h2>
                {lede ? <>{' '}<p className={styles['shRest']}>{lede}</p></> : null}
            </div>
        </div>
    </div>
);

export const HowWeWorkBlock = ({ id, data, spacing, animation, renderCta }: {
    id: string;
    data: HowWeWorkData;
    spacing: string;
    animation: string;
    /** El enlace de cierre lo pinta el sitio (anclas, rutas internas y externas como los demás botones). */
    renderCta: (className: string, content: ReactNode) => ReactNode;
}) => {
    const { head, eyebrow, title, description, items } = data;
    const titleId = `${id}-titulo`;
    const style = { '--process-accent': data.accentHex } as CSSProperties;
    return (
        <section className={styles['section']} id={id} data-block="process" aria-labelledby={titleId} style={style}
            data-tone={data.tone} data-identity={PROCESS_IDENTITY_TONES.includes(data.tone) ? '' : undefined} data-spacing={spacing} data-enter={animation === 'none' ? 'none' : undefined}>
            <div className={styles['container']}>
                {head === 'statement' ? (
                    <StatementHead eyebrow={eyebrow} headline={title} lede={description} titleId={titleId} />
                ) : (
                    <div className={styles['top']} data-head="title">
                        <div>
                            {eyebrow ? <p className={styles['eyebrow']}>{eyebrow}</p> : null}
                            <h2 className={styles['headline']} id={titleId}><HeadlineWords headline={title} accentClass={styles['accent']} /></h2>
                        </div>
                        {description ? <p className={styles['lede']}>{description}</p> : null}
                    </div>
                )}

                {items.length > 0 ? (
                    <ol className={`${styles['steps']} ${data.tablet === 'one' ? '' : styles['stepsTwo']}`}>
                        {items.map((item, i) => (
                            <li key={item.id} className={styles['step']}>
                                <span className={styles['number']}>{numberOf(i)}</span>
                                <ProcessVisualPanel visual={item.visual} labels={item.labels} motion={data.motion} />
                                <h3 className={styles['stepTitle']}>{item.title}</h3>
                                {item.text ? <p className={styles['stepText']}>{item.text}</p> : null}
                            </li>
                        ))}
                    </ol>
                ) : null}

                {data.hasCta ? <p className={styles['close']}>{renderCta(styles['cta'], <ArrowUpRightIcon size={18} />)}</p> : null}
            </div>
        </section>
    );
};

export default HowWeWorkBlock;
