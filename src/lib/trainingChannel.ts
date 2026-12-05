// Canal de Capacitaciones — el espejo MÍNIMO del navegador (v4.954).
//
// Acá vive sólo lo que las pantallas necesitan para PINTAR y PEDIR: rótulos,
// formato de duración, el identificador anónimo y las cabeceras con las que
// viaja el espectador. El CRITERIO —veredicto de acceso, herencia de la vista
// previa, completitud— vive entero en el servidor
// (`server/lib/trainingChannelSpec.js`): con dos resoluciones, el candado
// diría una cosa y el servidor entregaría otra (regla del calendario de la
// distribución, v4.864).

import { readSessions, TOKEN_KEY } from './siteSession';

export const ACCESS_MODE_LABELS: Record<string, string> = {
    publico: 'Público',
    preview: 'Vista previa pública',
    autenticados: 'Solo autenticados',
    roles: 'Solo roles específicos',
    privado: 'Privado',
};

export const VIDEO_STATE_LABELS: Record<string, string> = {
    borrador: 'Borrador',
    publicado: 'Publicado',
    oculto: 'Oculto',
    archivado: 'Archivado',
};

export const VIEWER_ROLE_LABELS: Record<string, string> = {
    registrado: 'Usuario registrado',
    asistente_evento: 'Participante de evento',
    postulante: 'Club postulante',
    admin_sitio: 'Administrador del sitio',
};

export const PREVIEW_CHOICES = [30, 60, 90, 120];

/** m:ss / h:mm:ss, como lo rotula cualquier reproductor. */
export const fmtDuration = (sec?: number | null): string => {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const mm = String(m).padStart(h ? 2 : 1, '0'), rr = String(r).padStart(2, '0');
    return h ? `${h}:${mm}:${rr}` : `${mm}:${rr}`;
};

const ANON_KEY = 'cap_anon_id';

/**
 * El identificador anónimo del navegador: un UUID en localStorage, sin
 * fingerprinting. Es lo que hace que la vista previa no se reinicie con un
 * refresh y que una vista no se cuente dos veces. Envuelto en try: en modo
 * privado no se puede escribir y eso no puede tumbar la página (v4.826).
 */
export const anonId = (): string | null => {
    try {
        let id = localStorage.getItem(ANON_KEY);
        if (!id) {
            id = (crypto?.randomUUID?.() || '');
            if (!id) return null;
            localStorage.setItem(ANON_KEY, id);
        }
        return id;
    } catch {
        return null;
    }
};

/**
 * Las cabeceras con las que viaja el espectador: sus tokens de sesión (los
 * tres reinos que ya guarda `siteSession.ts`) y su identificador anónimo.
 * El SERVIDOR verifica cada token con su firma; acá sólo se acompañan.
 */
export const viewerHeaders = (): Record<string, string> => {
    const out: Record<string, string> = {};
    try {
        // `readSessions` ya filtra lo vencido y lo ajeno; el token en sí vive
        // en su llave de siempre. El servidor verifica la FIRMA de cada uno.
        const tokens = readSessions()
            .map(s => { try { return localStorage.getItem(TOKEN_KEY[s.realm]); } catch { return null; } })
            .filter((t): t is string => Boolean(t));
        if (tokens.length) out['x-viewer-tokens'] = tokens.join(',');
    } catch { /* sin sesión legible: anónimo */ }
    const anon = anonId();
    if (anon) out['x-anon-id'] = anon;
    return out;
};

const API = () => (import.meta.env.VITE_API_URL || '/api');

/** GET del canal con el espectador a bordo. */
export const fetchTraining = async (path: string, params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`${API()}/trainings/${path}?${qs}`, { headers: viewerHeaders() });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* HTML de error */ }
    if (!res.ok) throw new Error(data?.error || `Error ${res.status}`);
    return data;
};

/** POST del canal con el espectador a bordo. */
export const postTraining = async (path: string, body: Record<string, unknown>) => {
    const res = await fetch(`${API()}/trainings/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...viewerHeaders() },
        body: JSON.stringify(body),
    });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* HTML de error */ }
    if (!res.ok) {
        const err: any = new Error(data?.error || `Error ${res.status}`);
        err.status = res.status;
        err.data = data;
        throw err;
    }
    return data;
};

export interface TrainingCard {
    slug: string;
    title: string;
    description: string;
    thumbUrl: string | null;
    durationSec: number | null;
    category: string | null;
    tags: string[];
    instructor: string | null;
    publishedAt: string | null;
    accessMode: string;
    previewSec: number | null;
    views: number | null;
    resumeAt?: number;
    pctWatched?: number;
}

// ── v4.1423 — varios canales por sitio, cursos y fuentes externas ────────────

export interface ChannelCardData {
    slug: string; name: string; description: string; bannerUrl: string | null; logoUrl: string | null;
    categories: string[]; tags: string[]; commentsEnabled: boolean; url: string; primary: boolean;
    /** v4.1426 — el tipo y la dirección base: /cursos/<slug> o /capacitaciones/<slug>. */
    mode?: 'videos' | 'cursos'; base?: string;
    coursesCount?: number; partners?: string[];
}
export interface CourseCardData {
    slug: string; title: string; description: string; coverUrl: string | null;
    category: string | null; tags: string[]; itemsCount: number | null; videosCount?: number | null;
}
export interface MaterialData {
    id: string; kind: 'video' | 'documento' | 'enlace' | 'imagen' | 'audio'; provider: string; title: string; description: string;
    thumbUrl: string | null; complementary: boolean; courseId: string | null; moduleId?: string | null;
    embedUrl: string | null; openUrl: string | null; mediaUrl?: string | null; status: string | null; statusDetail?: string;
}
export interface ClubRef { id: string; name: string; city: string | null; logoUrl: string | null; websiteUrl: string | null; directoryUrl: string | null }
export interface InstitutionData {
    owner: ClubRef | null; participants: ClubRef[];
    partners: { name: string; url: string | null; logoUrl: string | null }[];
    logoUrl: string | null; credits: string;
}

export const CHANNEL_STATE_LABELS: Record<string, string> = { borrador: 'Borrador', publicado: 'Publicado', oculto: 'Oculto', archivado: 'Archivado' };
export const COURSE_KIND_LABELS: Record<string, string> = { curso: 'Curso', referencia: 'Referencia administrativa', portadas: 'Portadas', modulo: 'Módulo' };
export const ITEM_KIND_LABELS: Record<string, string> = { video: 'Video', documento: 'Documento', enlace: 'Enlace', imagen: 'Imagen', audio: 'Audio' };
export const PROVIDER_LABELS: Record<string, string> = { google_drive: 'Google Drive', youtube: 'YouTube', vimeo: 'Vimeo', library: 'Biblioteca de Medios', link: 'Enlace externo' };

/**
 * Los eventos del canal. Qué significa cada uno, sin adornos:
 *  · `video_view`  → alguien le dio «play» en el reproductor PROPIO (verificado).
 *  · `player_open` → se abrió el visor de un proveedor ajeno (Drive, YouTube,
 *    Vimeo). El proveedor no nos dice si se reprodujo: es una APERTURA.
 *  · `doc_open`, `course_open`, `external_click` → consultas y clics.
 * Se cuentan en el servidor (contador diario) y, si el sitio tiene Google
 * Analytics, se envían también ahí con el mismo nombre.
 */
export type TrainingEvent = 'channel_view' | 'video_view' | 'course_open' | 'doc_open' | 'external_click' | 'player_open' | 'share';
export const trackTraining = (clubId: string | undefined, type: TrainingEvent, extra: { channel?: string; course?: string; itemId?: string; slug?: string } = {}) => {
    if (!clubId) return;
    postTraining('public/track', { clubId, type, ...extra }).catch(() => {});
    try { (window as any).gtag?.('event', `capacitacion_${type}`, { canal: extra.channel || 'capacitaciones', curso: extra.course, material: extra.itemId || extra.slug }); } catch { /* sin analítica del sitio */ }
};

/** Llamada autenticada del panel al módulo de canales (sesión de la plataforma). */
export const adminTraining = async (method: string, path: string, body?: unknown, clubId?: string | null) => {
    const token = (() => { try { return localStorage.getItem(TOKEN_KEY.platform); } catch { return null; } })();
    const sep = path.includes('?') ? '&' : '?';
    const url = `${API()}/trainings/${path}${clubId ? `${sep}clubId=${encodeURIComponent(clubId)}` : ''}`;
    const res = await fetch(url, {
        method,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* HTML de error */ }
    if (!res.ok) {
        const err: any = new Error(data?.error || `Error ${res.status}`);
        err.status = res.status; err.code = data?.code;
        throw err;
    }
    return data;
};

/** v4.1426 — la dirección base de un canal: un canal de cursos vive en /cursos/<slug>. */
export const channelBase = (channel: { slug: string; mode?: string; base?: string }) =>
    channel.base || (channel.mode === 'cursos' ? `/cursos/${channel.slug}` : `/capacitaciones/${channel.slug}`);
