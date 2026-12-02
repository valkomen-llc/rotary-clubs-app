// ════════════════════════════════════════════════════════════════════════════
// Códigos QR y ficha pública de los proyectos de la Feria — el navegador (v4.1405)
//
// Tipos, rótulos, peticiones y los nombres de archivo del lote. El CRITERIO
// (qué se publica, estados, idioma, origen de la visita) es del servidor:
// `server/lib/projectPublicSpec.js`. Aquí sólo se pinta y se descarga.
// ════════════════════════════════════════════════════════════════════════════
import { dossierRequest } from './projectDossier';
import { leerJson, describirNoJson } from './leerJson';

const API = (import.meta as any).env?.VITE_API_URL || '/api';

export type PublicStateKey = 'published' | 'historic' | 'not_published' | 'retired';
export type LinkStatus = 'unpublished' | 'published' | 'retired';

export interface PublicLinkCompact {
    code: string; status: LinkStatus; state: PublicStateKey; stateLabel: string;
    version: number; publishedAt: string | null; scans: number; views: number;
}

export const PUBLIC_STATE_LABELS: Record<PublicStateKey, string> = {
    published: 'Publicado',
    historic: 'Archivo histórico',
    not_published: 'Sin publicar',
    retired: 'Retirado',
};

export const PUBLIC_STATE_HINT: Record<PublicStateKey, string> = {
    published: 'Quien escanee el código ve la ficha pública del proyecto.',
    historic: 'El proyecto está archivado; su última ficha publicada sigue disponible como archivo histórico.',
    not_published: 'El código ya se puede imprimir. La ficha se publica sola la primera vez que alguien lo escanee (o ahora, con «Publicar ficha pública»).',
    retired: 'Quien escanee el código ve un mensaje de proyecto no disponible.',
};

export interface PublicationState {
    submissionId: string;
    publicRef: string;
    link: {
        code: string; status: LinkStatus; url: string; qrUrl: string;
        publishedAt: string | null; publishedBy: string | null; firstPublishedAt: string | null; version: number;
        retiredAt: string | null; retiredBy: string | null; retiredReason: string | null;
        options: { keepWhenArchived: boolean; showContactForm: boolean; showBudget: boolean; contributeUrl: string; contributeLabel: string };
        counters: { views: number; scans: number; uniques: number; bots: number; conversions: number; lastViewAt: string | null };
        createdAt: string;
    };
    state: { key: PublicStateKey; label: string; visible: boolean; reason: string | null };
    pendingChanges: boolean;
    currentFingerprint: string | null;
    eligibility: { ok: boolean; code: string; reason: string | null };
    langs: { es: boolean; en: boolean; enVerifiedAt: string | null };
    project: { name: string; club: string; clubRegistered: string; district: string; workflowStatus: string; summary: string };
    edition: EditionInfo;
    caps: { publish: boolean; export: boolean };
}

export interface EditionInfo {
    name: string; short: string; ordinal: string; city: string; year: number | null; org: string;
    siteName: string | null; logoUrl: string | null;
}

export interface Analytics {
    period: string;
    totals: { views: number; scans: number; uniques: number; bots: number; contacts: number; contributes: number; shares: number; langswitches?: number; langSwitches?: number; conversions: number };
    bySource: { key: string; label: string; n: number }[];
    byLang: { key: string; n: number }[];
    byCountry: { key: string; n: number }[];
    byDay: { day: string; views: number; scans: number }[];
    byDevice: { key: string; n: number }[];
}

export interface EditionAnalytics extends Analytics {
    links: { codes: number; published: number; retired: number };
    projects: { id: string; code: string | null; publicRef: string | null; projectName: string; clubName: string; views: number; scans: number; uniques: number; viewsEn: number; conversions: number }[];
}

export interface BulkItem {
    id: string; publicRef: string; code: string; url: string; qrUrl: string;
    projectName: string; clubName: string; clubRegistered: string; district: string; summary: string;
    state: PublicStateKey; stateLabel: string; en: boolean;
}
export interface BulkCodes { edition: EditionInfo; baseUrl: string; logo: string | null; items: BulkItem[] }

export const PERIODS: [string, string][] = [['7d', '7 días'], ['30d', '30 días'], ['90d', '90 días'], ['all', 'Todo']];

export const COUNTRY_NAMES: Record<string, string> = {
    CO: 'Colombia', US: 'Estados Unidos', MX: 'México', EC: 'Ecuador', PE: 'Perú', VE: 'Venezuela', PA: 'Panamá',
    BR: 'Brasil', AR: 'Argentina', CL: 'Chile', ES: 'España', CA: 'Canadá', DE: 'Alemania', FR: 'Francia',
    GB: 'Reino Unido', IT: 'Italia', JP: 'Japón', KR: 'Corea del Sur', CR: 'Costa Rica', DO: 'República Dominicana',
    GT: 'Guatemala', BO: 'Bolivia', PY: 'Paraguay', UY: 'Uruguay', PR: 'Puerto Rico', '—': 'Sin dato',
};
export const countryName = (c: string) => COUNTRY_NAMES[c] || c;
export const LANG_NAMES: Record<string, string> = { es: 'Español', en: 'Inglés' };
export const DEVICE_NAMES: Record<string, string> = { movil: 'Móvil', tablet: 'Tableta', desktop: 'Computador', desconocido: 'Sin dato' };

// ── Peticiones administrativas (pasan por `dossierRequest`: ?evento= y token) ─
export const publicationRequest = <T = any>(path: string, eventId: string | null | undefined, init: { method?: string; body?: unknown } = {}) =>
    dossierRequest<T>(path, eventId, init);

export const getPublication = (id: string, eventId: string | null) => publicationRequest<PublicationState>(`/postulaciones/${encodeURIComponent(id)}/publicacion`, eventId);
export const logQrAction = (action: string, ids: string[], eventId: string | null, format?: string) =>
    publicationRequest('/publicacion/descargas', eventId, { method: 'POST', body: { action, ids, format } }).catch(() => null);

// ── Petición PÚBLICA (sin sesión) ──────────────────────────────────────────
export const publicRequest = async <T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> => {
    const headers: Record<string, string> = {};
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${API}/project-fair/public${path}`, {
        method: init.method || 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined,
    });
    const { data, crudo, esJson } = await leerJson<any>(res);
    if (!esJson) throw Object.assign(new Error(describirNoJson(res, crudo)), { status: res.status });
    if (!res.ok) throw Object.assign(new Error(data?.error || `Error ${res.status}`), { status: res.status, data });
    return data as T;
};

/** La vista previa administrativa (con el token del panel). No cuenta como visita. */
export const adminPreviewRequest = async <T = any>(code: string): Promise<T> => {
    const token = (() => { try { return localStorage.getItem('rotary_token'); } catch { return null; } })();
    if (!token) throw Object.assign(new Error('Inicia sesión en el panel para ver la vista previa.'), { status: 401 });
    const res = await fetch(`${API}/project-fair/admin/publicacion/vista-previa/${encodeURIComponent(code)}`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    const { data, crudo, esJson } = await leerJson<any>(res);
    if (!esJson) throw Object.assign(new Error(describirNoJson(res, crudo)), { status: res.status });
    if (!res.ok) throw Object.assign(new Error(data?.error || `Error ${res.status}`), { status: res.status });
    return data as T;
};

// ── Nombres de archivo del lote ────────────────────────────────────────────
const ascii = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** «Pereira del Café» → «Pereira-del-Cafe». Conserva mayúsculas, sin tildes ni símbolos. */
export const pathSlug = (s: string, max = 60): string => {
    const words = ascii(s).replace(/[“”"'«»]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean);
    let out = '';
    for (const w of words) {
        const next = out ? `${out}-${w}` : w;
        if (next.length > max) break;
        out = next;
    }
    return out || 'Proyecto';
};

/** El título corto del proyecto para el nombre del archivo: lo que va antes de «:». */
export const shortTitle = (name: string): string => {
    const clean = String(name || '').replace(/[“”"«»]/g, '').trim();
    const head = clean.split(/\s*[:—–]\s*|\s+-\s+/)[0]?.trim() || clean;
    return head.length >= 3 ? head : clean;
};

/** Sin «Club Rotario», «Rotary Club» ni «C.R.» delante: la carpeta es el nombre del club. */
export const clubFolder = (club: string): string =>
    pathSlug(String(club || '').replace(/^\s*(club\s+rotario|rotary\s+club|rotaract|c\.?\s?r\.?)\s+(de\s+)?/i, ''), 50);

/** «XII-Feria-Valledupar-2027» */
export const editionFolder = (e: Pick<EditionInfo, 'ordinal' | 'city' | 'year' | 'short'>): string => {
    const parts = [e.ordinal, 'Feria', e.city, e.year ? String(e.year) : ''].filter(Boolean);
    return pathSlug(parts.length > 2 ? parts.join(' ') : (e.short || 'Feria-de-Proyectos'), 80);
};

export const fileBase = (item: Pick<BulkItem, 'code' | 'projectName'>): string => `${item.code}-${pathSlug(shortTitle(item.projectName), 48)}`;

// ── CSV de enlaces públicos ────────────────────────────────────────────────
const csvCell = (v: unknown) => {
    const s = String(v ?? '');
    // Fórmulas: una celda que empieza por = + - @ se abre como fórmula en Excel.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const linksCsv = (items: BulkItem[]): string => {
    const head = ['Código', 'Referencia', 'Proyecto', 'Club', 'Distrito', 'Estado público', 'Inglés verificado', 'Enlace público', 'Enlace del código QR'];
    const lines = items.map(i => [i.code, i.publicRef, i.projectName, i.clubName, i.district, i.stateLabel, i.en ? 'Sí' : 'No', i.url, i.qrUrl].map(csvCell).join(','));
    return '﻿' + [head.join(','), ...lines].join('\r\n');
};

export const fmtWhen = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
};

export const hostOf = (url: string) => { try { return new URL(url).host.replace(/^www\./, 'www.'); } catch { return url; } };
