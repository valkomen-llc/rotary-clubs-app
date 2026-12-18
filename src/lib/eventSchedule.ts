// ════════════════════════════════════════════════════════════════════
// Programación del evento — v4.1457.0
//
// Un segundo carrusel en la ficha pública del evento, con las MISMAS piezas
// que la galería de fotos (`MediaGallery`), para publicar la programación
// (agenda, horarios, afiches por día). Vive en `CalendarEvent.metadata.schedule`
// —sin tablas nuevas— y lo edita quien tiene la capacidad Multimedia.
//
//   metadata.schedule = { enabled, title, description, images: string[], ratio }
//
// Apagado, sin imágenes o sin `schedule`, la ficha no pinta nada: un evento
// que no lo usa no cambia.
// ════════════════════════════════════════════════════════════════════
import type { GalleryRatio } from '../components/MediaGallery';

export interface EventSchedule {
    enabled: boolean;
    title: string;
    description: string;
    images: string[];
    ratio: GalleryRatio;
    /**
     * v4.1458.0 — Cómo se presenta: `single` = UNA diapositiva a la vez, a todo
     * el ancho del contenido, en un marco fijo 16:9 con «1 de N» (de fábrica);
     * `mosaic` = el mosaico de tres de la galería.
     */
    layout: ScheduleLayout;
    /**
     * v4.1459.0 — Imagen de introducción a la programación, INDEPENDIENTE de
     * las diapositivas: va arriba del carrusel, a todo el ancho y completa
     * (sin recortar ni forzar una proporción). Vacía = no se muestra.
     */
    introImage: string;
    introAlt: string;
}

export type ScheduleLayout = 'single' | 'mosaic';
const LAYOUTS: ScheduleLayout[] = ['single', 'mosaic'];

export const SCHEDULE_DEFAULT_TITLE = 'Programación del evento';
export const SCHEDULE_MAX_IMAGES = 40;
const RATIOS: GalleryRatio[] = ['horizontal', 'cuadrada', 'vertical'];

const isUrl = (v: unknown): v is string => typeof v === 'string' && /^(https?:\/\/|\/)/i.test(v.trim());

/** Lo guardado (o nada) → una programación válida, nunca lanza. */
export const normalizeSchedule = (raw: any): EventSchedule => {
    const r = raw && typeof raw === 'object' ? raw : {};
    const images = Array.isArray(r.images) ? r.images.filter(isUrl).map((u: string) => u.trim()).slice(0, SCHEDULE_MAX_IMAGES) : [];
    return {
        enabled: r.enabled !== false,
        title: typeof r.title === 'string' ? r.title.slice(0, 140) : '',
        description: typeof r.description === 'string' ? r.description.slice(0, 600) : '',
        images,
        ratio: RATIOS.includes(r.ratio) ? r.ratio : 'horizontal',
        layout: LAYOUTS.includes(r.layout) ? r.layout : 'single',
        introImage: isUrl(r.introImage) ? r.introImage.trim() : '',
        introAlt: typeof r.introAlt === 'string' ? r.introAlt.slice(0, 200) : '',
    };
};

/** Lo que se publica: `null` si no hay nada que mostrar. */
export const publicScheduleView = (raw: any): (EventSchedule & { heading: string }) | null => {
    if (!raw) return null;
    const s = normalizeSchedule(raw);
    if (!s.enabled || (!s.images.length && !s.introImage)) return null;
    return { ...s, heading: s.title.trim() || SCHEDULE_DEFAULT_TITLE };
};
