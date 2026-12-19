// ════════════════════════════════════════════════════════════════════
// «Programación» en la ficha pública del evento — v4.1457.0
//
// El mismo carrusel de la galería de fotos (`MediaGallery`: mosaico de tres,
// paginación y visor a pantalla completa que muestra la imagen ENTERA), con
// su propio título y sus propias imágenes. Va justo antes del contenido HTML
// de la ficha. Sin imágenes o apagada, no pinta nada.
// ════════════════════════════════════════════════════════════════════
import { CalendarDays } from 'lucide-react';
import MediaGallery from './MediaGallery';
import ScheduleSlider from './ScheduleSlider';
import { publicScheduleView } from '../lib/eventSchedule';
import { useLang } from '../contexts/LanguageContext';

interface Props {
    schedule: unknown;
    eventTitle?: string;
    className?: string;
}

const EventScheduleSection = ({ schedule, eventTitle = '', className = '' }: Props) => {
    // v4.1461.0 — Español de Colombia ve la versión en español; cualquier
    // otro idioma, la internacional (lo que falte se toma del español).
    const { lang } = useLang();
    const view = publicScheduleView(schedule, lang);
    if (!view) return null;
    return (
        <section aria-labelledby="programacion-del-evento" className={className} data-version={view.version}>
            <h2 id="programacion-del-evento" className="flex items-center gap-2 text-xl sm:text-2xl font-bold leading-tight text-rotary-blue">
                <CalendarDays className="h-6 w-6 shrink-0" aria-hidden="true" /> {view.heading}
            </h2>
            {view.description && <p className="mt-2 text-base leading-relaxed text-gray-600">{view.description}</p>}
            {/* v4.1459.0 — Imagen de introducción, independiente del carrusel:
                a todo el ancho y completa (sin recortar). */}
            {view.introImage && (
                <img
                    src={view.introImage}
                    alt={view.introAlt || `${view.heading}${eventTitle ? ` — ${eventTitle}` : ''}`}
                    loading="lazy"
                    className="mt-5 block h-auto w-full rounded-2xl ring-1 ring-gray-200 shadow-sm"
                />
            )}
            {/* v4.1458.0 — De fábrica, UNA diapositiva a la vez en un marco 16:9 a
                todo el ancho, con «1 de N»; el mosaico de tres queda como opción. */}
            {!view.images.length ? null : view.layout === 'single' ? (
                <ScheduleSlider
                    images={view.images}
                    className="mt-5"
                    altPrefix={`${view.heading}${eventTitle ? ` — ${eventTitle}` : ''}`}
                />
            ) : (
                <MediaGallery
                    images={view.images}
                    ratio={view.ratio}
                    className="mt-5"
                    altPrefix={`${view.heading}${eventTitle ? ` — ${eventTitle}` : ''}`}
                />
            )}
        </section>
    );
};

export default EventScheduleSection;
