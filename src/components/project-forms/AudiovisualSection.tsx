// ════════════════════════════════════════════════════════════════════
// «Mi proyecto» — Presentación audiovisual del proyecto (v4.1477)
//
// El marco de la sección: cabecera, las dos alternativas de video lado a lado
// (`ProjectVideoCard` y `VideoPitchCard`, que conservan cada una su propio
// flujo), la entrega de la presentación debajo y el cierre. Acá no hay lógica:
// los estados los resuelve el servidor y los lee cada tarjeta.
// ════════════════════════════════════════════════════════════════════
import type { ReactNode } from 'react';
import { CheckCircle2, Globe2 } from 'lucide-react';
import { PAGE_HEADER_BACKGROUND } from '../../lib/pageHeader';

/** Las anclas a las que lleva el avance documental. */
export const VIDEO_ANCHOR = 'seccion-video-proyecto';
export const PRESENTATION_ANCHOR = 'seccion-presentacion-proyecto';

/** Lleva a una sección y le pasa el foco, para que el teclado y el lector de pantalla sigan desde ahí. */
export const goToSection = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
};

/** «ROTARY PROJECT FAIR · VALLEDUPAR 2027», armado con la edición real: otra sede u otro año no exigen tocar código. */
export const editionBadgeOf = (
    event: { title?: string; location?: string; startDate?: string | null } | null | undefined,
    edition: { name?: string; city?: string } | null | undefined,
): string => {
    const parts = String(event?.location || '').split(',').map(p => p.trim()).filter(Boolean);
    const city = edition?.city?.trim() || (parts.length >= 3 ? parts[parts.length - 3] : parts[0]) || '';
    const year = /^(\d{4})/.exec(String(event?.startDate || ''))?.[1] || /(20\d{2})/.exec(`${event?.title || ''} ${edition?.name || ''}`)?.[1] || '';
    const place = [city, year].filter(Boolean).join(' ');
    return place ? `Rotary Project Fair · ${place}` : 'Rotary Project Fair';
};

const AudiovisualSection = ({ badge, videoDelivered = false, videoValidated = false, children, footer }: {
    badge: string; videoDelivered?: boolean; videoValidated?: boolean;
    /** Las dos tarjetas de video. */
    children: ReactNode;
    /** La entrega de la presentación. */
    footer?: ReactNode;
}) => (
    <section id={VIDEO_ANCHOR} tabIndex={-1} aria-labelledby="audiovisual-titulo" data-testid="audiovisual-section"
        className="mb-6 scroll-mt-28 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-sm outline-none">
        <div className="px-5 py-7 text-white sm:px-8 sm:py-9" style={PAGE_HEADER_BACKGROUND}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] font-bold uppercase tracking-[0.16em]" style={{ color: '#F7A81B' }}>{badge}</p>
                {videoDelivered && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[12px] font-bold text-emerald-700">
                        <CheckCircle2 size={13} aria-hidden /> {videoValidated ? 'Video validado por el comité' : 'Video entregado'}
                    </span>
                )}
            </div>
            <h2 id="audiovisual-titulo" className="mt-3 text-2xl font-extrabold leading-tight sm:text-[32px]">Tu proyecto. Tu historia. Tu impacto.</h2>
            <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-white/90">Conecta con potenciales aliados internacionales a través de una presentación audiovisual de alto impacto.</p>
        </div>

        <div className="px-4 py-6 sm:px-6">
            <p className="text-center text-[17px] font-bold" style={{ color: '#17458F' }}>Una plataforma. Dos alternativas.</p>
            <div className="mt-5 grid items-stretch gap-5 lg:grid-cols-2">{children}</div>
            {footer && <div className="mt-5">{footer}</div>}
        </div>

        <p className="flex items-center justify-center gap-2 px-5 py-4 text-center text-[15px] font-semibold italic text-white" style={{ backgroundColor: '#0c3c7c' }}>
            <Globe2 size={17} aria-hidden className="shrink-0" style={{ color: '#F7A81B' }} /> <span>Donde comienzan las alianzas globales.</span>
        </p>
    </section>
);

export default AudiovisualSection;
