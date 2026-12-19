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
import { isNationalLang } from './audienceAssets';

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
    /**
     * v4.1461.0 — La versión INTERNACIONAL (en inglés): la que ve quien lee el
     * sitio en cualquier idioma que no sea el español de Colombia (inglés,
     * francés, portugués…), con el criterio binario de `audienceAssets.ts`.
     * Lo de arriba (título, descripción, introducción e imágenes) es la versión
     * en ESPAÑOL. Lo que falte en la internacional se toma del español: nunca
     * queda un hueco.
     */
    intl: ScheduleContent;
}

/** El contenido de UNA versión de idioma. */
export interface ScheduleContent {
    title: string;
    description: string;
    introImage: string;
    introAlt: string;
    images: string[];
}

export type ScheduleLayout = 'single' | 'mosaic';
const LAYOUTS: ScheduleLayout[] = ['single', 'mosaic'];

export const SCHEDULE_DEFAULT_TITLE = 'Programación del evento';
export const SCHEDULE_MAX_IMAGES = 40;
const RATIOS: GalleryRatio[] = ['horizontal', 'cuadrada', 'vertical'];

const isUrl = (v: unknown): v is string => typeof v === 'string' && /^(https?:\/\/|\/)/i.test(v.trim());

export const SCHEDULE_DEFAULT_TITLE_INTL = 'Event program';

const normalizeContent = (r: any): ScheduleContent => ({
    title: typeof r?.title === 'string' ? r.title.slice(0, 140) : '',
    description: typeof r?.description === 'string' ? r.description.slice(0, 600) : '',
    introImage: isUrl(r?.introImage) ? r.introImage.trim() : '',
    introAlt: typeof r?.introAlt === 'string' ? r.introAlt.slice(0, 200) : '',
    images: Array.isArray(r?.images) ? r.images.filter(isUrl).map((u: string) => u.trim()).slice(0, SCHEDULE_MAX_IMAGES) : [],
});

/** Lo guardado (o nada) → una programación válida, nunca lanza. */
export const normalizeSchedule = (raw: any): EventSchedule => {
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
        enabled: r.enabled !== false,
        ...normalizeContent(r),
        ratio: RATIOS.includes(r.ratio) ? r.ratio : 'horizontal',
        layout: LAYOUTS.includes(r.layout) ? r.layout : 'single',
        intl: normalizeContent(r.intl && typeof r.intl === 'object' ? r.intl : {}),
    };
};

/** ¿La versión internacional tiene algo propio? */
export const hasIntlSchedule = (s: EventSchedule) =>
    !!(s.intl.images.length || s.intl.introImage || s.intl.title.trim() || s.intl.description.trim());

/**
 * Lo que se publica para el IDIOMA ACTIVO: `null` si no hay nada que mostrar.
 * Español de Colombia → la versión en español. Cualquier otro idioma → la
 * internacional, pieza por pieza: lo que falte (imágenes, introducción,
 * título) se toma del español, igual que `pickLocalizedAsset`.
 */
export const publicScheduleView = (raw: any, lang?: string | null): (EventSchedule & { heading: string; version: 'es' | 'intl' }) | null => {
    if (!raw) return null;
    const s = normalizeSchedule(raw);
    if (!s.enabled) return null;
    const national = isNationalLang(lang) || !lang;
    let view: EventSchedule = s;
    let heading = s.title.trim() || SCHEDULE_DEFAULT_TITLE;
    if (national && !s.images.length && !s.introImage && hasIntlSchedule(s)) {
        // Sólo existe la internacional: mejor la pieza en otro idioma que un
        // hueco (la regla de `pickLocalizedAsset`).
        view = { ...s, images: s.intl.images, introImage: s.intl.introImage, introAlt: s.intl.introAlt };
    }
    if (!national) {
        const i = s.intl;
        view = {
            ...s,
            images: i.images.length ? i.images : s.images,
            introImage: i.introImage || s.introImage,
            introAlt: i.introImage ? i.introAlt : s.introAlt,
            description: i.description.trim() ? i.description : (hasIntlSchedule(s) ? '' : s.description),
        };
        heading = i.title.trim() || (hasIntlSchedule(s) ? SCHEDULE_DEFAULT_TITLE_INTL : heading);
    }
    if (!view.images.length && !view.introImage) return null;
    return { ...view, heading, version: national ? 'es' : 'intl' };
};
