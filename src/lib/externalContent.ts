/**
 * Contenido externo del LMS — espejo del navegador (v4.1382.0).
 *
 * ESPEJO de `server/lib/externalContentSpec.js`: reconoce un enlace de Google
 * Drive, YouTube o Vimeo por su HOST real, saca el identificador y arma la
 * referencia de visualización. Sirve para decirle al administrador, mientras
 * escribe, qué reconoció el sistema. Quien decide es el servidor;
 * `npm run test:learning` compara los dos con los mismos enlaces.
 */
export type ExternalProvider = 'google_drive' | 'youtube' | 'vimeo';
export type ExternalStatus = 'available' | 'pending' | 'needs_permission' | 'not_found' | 'unavailable' | 'invalid';
export interface ParsedExternal { provider: ExternalProvider; kind: string; externalId: string; resourceKey: string; embedUrl: string | null; openUrl: string | null; embeddable: boolean; valid: boolean }
export interface ExternalRecord { provider: ExternalProvider; kind: string; externalId: string; status: ExternalStatus; checkedAt: string | null; detail: string }

export const EXTERNAL_PROVIDERS: Record<ExternalProvider, { label: string; embedHosts: string[] }> = {
    google_drive: { label: 'Google Drive', embedHosts: ['drive.google.com', 'docs.google.com'] },
    youtube: { label: 'YouTube', embedHosts: ['www.youtube-nocookie.com'] },
    vimeo: { label: 'Vimeo', embedHosts: ['player.vimeo.com'] },
};
export const EMBED_HOSTS = Object.values(EXTERNAL_PROVIDERS).flatMap(p => p.embedHosts);

export const EXTERNAL_STATUSES: Record<ExternalStatus, { label: string; tone: string; help: string }> = {
    available: { label: 'Disponible', tone: 'emerald', help: 'El proveedor entrega el archivo a cualquier persona con el enlace.' },
    pending: { label: 'Pendiente de verificación', tone: 'gray', help: 'Todavía no se ha comprobado, o el proveedor no respondió a tiempo. Vuelve a verificar.' },
    needs_permission: { label: 'Requiere permisos', tone: 'amber', help: 'El archivo existe pero pide iniciar sesión. El propietario debe abrirlo en Google Drive → Compartir → Acceso general → «Cualquier persona con el enlace» (Lector).' },
    not_found: { label: 'Archivo no encontrado', tone: 'rose', help: 'El proveedor no encuentra ese archivo: fue eliminado, movido a la papelera o el enlace está incompleto. Pide al propietario el enlace actual.' },
    unavailable: { label: 'Reproducción no disponible', tone: 'amber', help: 'El archivo existe pero el proveedor no lo está entregando ahora (límite de reproducciones o de descargas, o el video sigue procesándose). Inténtalo más tarde.' },
    invalid: { label: 'Enlace inválido', tone: 'rose', help: 'El enlace no corresponde a un archivo. Copia el enlace con «Compartir → Copiar enlace» desde el archivo, no desde la carpeta.' },
};

const ID = /^[A-Za-z0-9_-]{10,200}$/;
const KEY = /^[A-Za-z0-9_-]{1,120}$/;
const DOC_KINDS: Record<string, string> = { document: 'document', presentation: 'presentation', spreadsheets: 'spreadsheet' };
const bad = (provider: ExternalProvider): ParsedExternal => ({ provider, kind: 'unknown', externalId: '', resourceKey: '', embedUrl: null, openUrl: null, embeddable: false, valid: false });

const driveOf = (u: URL): ParsedExternal => {
    const host = u.hostname.toLowerCase();
    const seg = u.pathname.split('/').filter(Boolean);
    const rk = u.searchParams.get('resourcekey') || '';
    const resourceKey = KEY.test(rk) ? rk : '';
    const suffix = resourceKey ? `?resourcekey=${resourceKey}` : '';
    const file = (id: string): ParsedExternal => ({ provider: 'google_drive', kind: 'file', externalId: id, resourceKey, embedUrl: `https://drive.google.com/file/d/${id}/preview${suffix}`, openUrl: `https://drive.google.com/file/d/${id}/view${suffix}`, embeddable: true, valid: true });
    const folder = (id: string): ParsedExternal => ({ provider: 'google_drive', kind: 'folder', externalId: id, resourceKey, embedUrl: null, openUrl: `https://drive.google.com/drive/folders/${id}${suffix}`, embeddable: false, valid: true });
    if (host === 'drive.google.com') {
        const iFile = seg.indexOf('file');
        if (iFile >= 0 && seg[iFile + 1] === 'd') { const id = seg[iFile + 2] || ''; return ID.test(id) ? file(id) : bad('google_drive'); }
        const iFolder = seg.indexOf('folders');
        if (iFolder >= 0) { const id = seg[iFolder + 1] || ''; return ID.test(id) ? folder(id) : bad('google_drive'); }
        if (['open', 'uc', 'folderview'].includes(seg[0]) && seg.length === 1) {
            const id = u.searchParams.get('id') || '';
            if (!ID.test(id)) return bad('google_drive');
            return seg[0] === 'folderview' ? folder(id) : file(id);
        }
        return bad('google_drive');
    }
    const type = seg[0];
    if (DOC_KINDS[type] && seg[1] === 'd') {
        const id = seg[2] || '';
        if (!ID.test(id)) return bad('google_drive');
        return { provider: 'google_drive', kind: DOC_KINDS[type], externalId: id, resourceKey, embedUrl: `https://docs.google.com/${type}/d/${id}/preview${suffix}`, openUrl: `https://docs.google.com/${type}/d/${id}/edit${suffix}`, embeddable: true, valid: true };
    }
    return bad('google_drive');
};

export const parseExternal = (value: string | null | undefined): ParsedExternal | null => {
    let u: URL;
    try { u = new URL(String(value || '').trim()); } catch { return null; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    if (host === 'drive.google.com' || host === 'docs.google.com') return driveOf(u);
    if (['www.youtube.com', 'youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'].includes(host)) {
        const seg = u.pathname.split('/').filter(Boolean);
        let id = '';
        if (host === 'youtu.be') id = seg[0] || '';
        else if (seg[0] === 'watch') id = u.searchParams.get('v') || '';
        else if (['embed', 'shorts', 'live'].includes(seg[0])) id = seg[1] || '';
        if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return bad('youtube');
        return { provider: 'youtube', kind: 'video', externalId: id, resourceKey: '', embedUrl: `https://www.youtube-nocookie.com/embed/${id}`, openUrl: `https://www.youtube.com/watch?v=${id}`, embeddable: true, valid: true };
    }
    if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(host)) {
        const m = /^\/(?:video\/)?(\d{4,14})(?:\/|$)/.exec(u.pathname);
        if (!m) return bad('vimeo');
        return { provider: 'vimeo', kind: 'video', externalId: m[1], resourceKey: '', embedUrl: `https://player.vimeo.com/video/${m[1]}`, openUrl: `https://vimeo.com/${m[1]}`, embeddable: true, valid: true };
    }
    return null;
};

/** ¿Esta URL puede ir en el `src` de un iframe del LMS? Sólo https y sólo los hosts de la lista. */
export const isAllowedEmbedUrl = (value: string | null | undefined): boolean => {
    try { const u = new URL(String(value || '')); return u.protocol === 'https:' && !u.username && !u.password && EMBED_HOSTS.includes(u.hostname.toLowerCase()); } catch { return false; }
};

/** Los documentos se leen en un visor alto; los videos, en 16:9. */
export const isDocumentKind = (kind?: string | null) => ['document', 'presentation', 'spreadsheet'].includes(String(kind || ''));
