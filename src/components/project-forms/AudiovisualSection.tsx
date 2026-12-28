// ════════════════════════════════════════════════════════════════════
// «Mi proyecto» — Video y presentación del proyecto (v4.1477)
//
// Las dos alternativas de video lado a lado (`ProjectVideoCard` y
// `VideoPitchCard`, que conservan cada una su propio flujo) y debajo la entrega
// de la presentación. Acá no hay lógica: los estados los resuelve el servidor.
//
// v4.1478 — Sin cabecera azul ni franja de cierre (pedido del cliente: eran
// redundantes). Queda un título como el de las demás secciones.
// ════════════════════════════════════════════════════════════════════
import type { ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';
import InfoTip from './InfoTip';

/** Las anclas a las que lleva el avance documental. */
export const VIDEO_ANCHOR = 'seccion-video-proyecto';
export const PRESENTATION_ANCHOR = 'seccion-presentacion-proyecto';
export const FORMS_ANCHOR = 'seccion-formularios-proyecto';
export const PROGRESS_ANCHOR = 'seccion-avance-documental';
export const REGISTRATION_ANCHOR = 'seccion-inscripcion-feria';

/** Lleva a una sección y le pasa el foco, para que el teclado y el lector de pantalla sigan desde ahí. */
export const goToSection = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
};

const AudiovisualSection = ({ videoDelivered = false, videoValidated = false, evenHeight = true, children, footer }: {
    videoDelivered?: boolean; videoValidated?: boolean;
    /** Las dos minimizadas (o las dos abiertas) miden lo mismo; con una sola abierta, la otra no se estira. */
    evenHeight?: boolean;
    /** Las dos tarjetas de video. */
    children: ReactNode;
    /** La entrega de la presentación. */
    footer?: ReactNode;
}) => (
    <section id={VIDEO_ANCHOR} tabIndex={-1} aria-labelledby="audiovisual-titulo" data-testid="audiovisual-section" className="mb-8 scroll-mt-28 outline-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-0.5">
                <h2 id="audiovisual-titulo" className="text-lg font-bold text-slate-900">Video y presentación del proyecto</h2>
                <InfoTip title="Video y presentación del proyecto">Una plataforma, dos alternativas: sube el video de tu club o solicita un Video Pitch Profesional.</InfoTip>
            </div>
            {videoDelivered && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[12px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                    <CheckCircle2 size={13} aria-hidden /> {videoValidated ? 'Video validado por el comité' : 'Video entregado'}
                </span>
            )}
        </div>
        <div className={`mt-4 grid gap-5 lg:grid-cols-2 ${evenHeight ? 'items-stretch' : 'items-start'}`}>{children}</div>
        {footer && <div className="mt-5">{footer}</div>}
    </section>
);

export default AudiovisualSection;
