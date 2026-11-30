// ════════════════════════════════════════════════════════════════════
// Contenido externo del LMS — el CRITERIO, puro — v4.1382.0
//
// Un video o un documento que vive en un repositorio AJENO (Google Drive,
// YouTube, Vimeo) se presenta dentro de un curso sin copiarse: la plataforma
// guarda la referencia, nunca el archivo.
//
// Sin base, sin red, sin Express. Aquí vive lo que decide:
//   · qué enlace pertenece a qué proveedor (por su HOST real, no por un
//     trozo de texto: `https://malo.example/?drive.google.com/file/d/…` no
//     es Google Drive);
//   · qué identificador lleva y qué referencia de visualización le
//     corresponde. La URL del visor se CONSTRUYE aquí con el identificador
//     saneado: nunca se embebe una URL que haya escrito alguien;
//   · qué significa la respuesta del proveedor cuando se le pregunta si el
//     archivo se puede ver (`classifyProbe`).
//
// El espejo del navegador es `src/lib/externalContent.ts`;
// `npm run test:learning` compara los dos con los mismos enlaces.
// ════════════════════════════════════════════════════════════════════

export const EXTERNAL_PROVIDERS = {
    google_drive: { label: 'Google Drive', embedHosts: ['drive.google.com', 'docs.google.com'] },
    youtube: { label: 'YouTube', embedHosts: ['www.youtube-nocookie.com'] },
    vimeo: { label: 'Vimeo', embedHosts: ['player.vimeo.com'] },
};
/** Los ÚNICOS hosts que un iframe del LMS puede cargar. */
export const EMBED_HOSTS = Object.values(EXTERNAL_PROVIDERS).flatMap(p => p.embedHosts);

export const EXTERNAL_STATUSES = {
    available: { label: 'Disponible', tone: 'emerald', help: 'El proveedor entrega el archivo a cualquier persona con el enlace.' },
    pending: { label: 'Pendiente de verificación', tone: 'gray', help: 'Todavía no se ha comprobado, o el proveedor no respondió a tiempo. Vuelve a verificar.' },
    needs_permission: { label: 'Requiere permisos', tone: 'amber', help: 'El archivo existe pero pide iniciar sesión. El propietario debe abrirlo en Google Drive → Compartir → Acceso general → «Cualquier persona con el enlace» (Lector).' },
    not_found: { label: 'Archivo no encontrado', tone: 'rose', help: 'El proveedor no encuentra ese archivo: fue eliminado, movido a la papelera o el enlace está incompleto. Pide al propietario el enlace actual.' },
    unavailable: { label: 'Reproducción no disponible', tone: 'amber', help: 'El archivo existe pero el proveedor no lo está entregando ahora (límite de reproducciones o de descargas, o el video sigue procesándose). Inténtalo más tarde.' },
    invalid: { label: 'Enlace inválido', tone: 'rose', help: 'El enlace no corresponde a un archivo. Copia el enlace con «Compartir → Copiar enlace» desde el archivo, no desde la carpeta.' },
};
export const EXTERNAL_STATUS_IDS = Object.keys(EXTERNAL_STATUSES);

const ID = /^[A-Za-z0-9_-]{10,200}$/;
const KEY = /^[A-Za-z0-9_-]{1,120}$/;
const DOC_KINDS = { document: 'document', presentation: 'presentation', spreadsheets: 'spreadsheet' };

const driveOf = (u) => {
    const host = u.hostname.toLowerCase();
    const seg = u.pathname.split('/').filter(Boolean);
    const rk = u.searchParams.get('resourcekey') || '';
    const resourceKey = KEY.test(rk) ? rk : '';
    const suffix = resourceKey ? `?resourcekey=${resourceKey}` : '';
    const invalid = { provider: 'google_drive', kind: 'unknown', externalId: '', resourceKey: '', embedUrl: null, openUrl: null, embeddable: false, valid: false };
    if (host === 'drive.google.com') {
        const iFile = seg.indexOf('file');
        if (iFile >= 0 && seg[iFile + 1] === 'd') {
            const id = seg[iFile + 2] || '';
            if (!ID.test(id)) return invalid;
            return { provider: 'google_drive', kind: 'file', externalId: id, resourceKey, embedUrl: `https://drive.google.com/file/d/${id}/preview${suffix}`, openUrl: `https://drive.google.com/file/d/${id}/view${suffix}`, embeddable: true, valid: true };
        }
        const iFolder = seg.indexOf('folders');
        if (iFolder >= 0) {
            const id = seg[iFolder + 1] || '';
            if (!ID.test(id)) return invalid;
            return { provider: 'google_drive', kind: 'folder', externalId: id, resourceKey, embedUrl: null, openUrl: `https://drive.google.com/drive/folders/${id}${suffix}`, embeddable: false, valid: true };
        }
        if (['open', 'uc', 'folderview'].includes(seg[0]) && seg.length === 1) {
            const id = u.searchParams.get('id') || '';
            if (!ID.test(id)) return invalid;
            if (seg[0] === 'folderview') return { provider: 'google_drive', kind: 'folder', externalId: id, resourceKey, embedUrl: null, openUrl: `https://drive.google.com/drive/folders/${id}${suffix}`, embeddable: false, valid: true };
            return { provider: 'google_drive', kind: 'file', externalId: id, resourceKey, embedUrl: `https://drive.google.com/file/d/${id}/preview${suffix}`, openUrl: `https://drive.google.com/file/d/${id}/view${suffix}`, embeddable: true, valid: true };
        }
        return invalid;
    }
    // docs.google.com/{document|presentation|spreadsheets}/d/ID/…
    const type = seg[0];
    if (DOC_KINDS[type] && seg[1] === 'd') {
        const id = seg[2] || '';
        if (!ID.test(id)) return invalid;
        return { provider: 'google_drive', kind: DOC_KINDS[type], externalId: id, resourceKey, embedUrl: `https://docs.google.com/${type}/d/${id}/preview${suffix}`, openUrl: `https://docs.google.com/${type}/d/${id}/edit${suffix}`, embeddable: true, valid: true };
    }
    return invalid;
};

/**
 * Reconoce un enlace externo. `null` = no es de un proveedor conocido (se
 * tratará como un enlace común, que se abre en otra pestaña). Para un
 * proveedor conocido devuelve SIEMPRE un objeto; `valid:false` = es de ese
 * proveedor pero no apunta a un archivo.
 */
export const parseExternal = (value) => {
    let u;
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
        if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return { provider: 'youtube', kind: 'unknown', externalId: '', resourceKey: '', embedUrl: null, openUrl: null, embeddable: false, valid: false };
        return { provider: 'youtube', kind: 'video', externalId: id, resourceKey: '', embedUrl: `https://www.youtube-nocookie.com/embed/${id}`, openUrl: `https://www.youtube.com/watch?v=${id}`, embeddable: true, valid: true };
    }
    if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(host)) {
        const m = /^\/(?:video\/)?(\d{4,14})(?:\/|$)/.exec(u.pathname);
        if (!m) return { provider: 'vimeo', kind: 'unknown', externalId: '', resourceKey: '', embedUrl: null, openUrl: null, embeddable: false, valid: false };
        return { provider: 'vimeo', kind: 'video', externalId: m[1], resourceKey: '', embedUrl: `https://player.vimeo.com/video/${m[1]}`, openUrl: `https://vimeo.com/${m[1]}`, embeddable: true, valid: true };
    }
    return null;
};

/** ¿Esta URL puede ir en el `src` de un iframe del LMS? Sólo https y sólo los hosts de la lista. */
export const isAllowedEmbedUrl = (value) => {
    try { const u = new URL(String(value || '')); return u.protocol === 'https:' && !u.username && !u.password && EMBED_HOSTS.includes(u.hostname.toLowerCase()); } catch { return false; }
};

/**
 * Lo que se GUARDA junto a un enlace externo (`videoExternal` de la lección,
 * `external` del recurso). `prev` conserva el resultado de la última
 * verificación si el enlace sigue apuntando al mismo archivo.
 */
export const externalRecordFor = (url, prev = null) => {
    const p = parseExternal(url);
    if (!p) return null;
    if (!p.valid) return { provider: p.provider, kind: p.kind, externalId: '', status: 'invalid', checkedAt: null, detail: '' };
    const same = prev && prev.provider === p.provider && prev.externalId === p.externalId && prev.status && prev.status !== 'invalid';
    return { provider: p.provider, kind: p.kind, externalId: p.externalId, status: same ? prev.status : 'pending', checkedAt: same ? (prev.checkedAt || null) : null, detail: same ? (prev.detail || '') : '' };
};

/** ¿A este enlace se le puede preguntar al proveedor si está disponible? Hoy, sólo archivos de Google Drive. */
export const isProbeable = (p) => Boolean(p && p.valid && p.provider === 'google_drive' && p.embeddable);

/**
 * Lee la respuesta del proveedor al pedir el visor SIN sesión.
 * `outcome`: { httpStatus, location, error }. No se adivina: lo que no se
 * pudo comprobar queda `pending`, nunca «disponible».
 */
export const classifyProbe = ({ httpStatus = 0, location = '', error = '' } = {}) => {
    if (error) return { status: 'pending', detail: `No se pudo consultar al proveedor (${String(error).slice(0, 80)}).` };
    if (httpStatus >= 200 && httpStatus < 300) return { status: 'available', detail: '' };
    if (httpStatus >= 300 && httpStatus < 400) {
        let host = '';
        try { host = new URL(location).hostname.toLowerCase(); } catch { /* sin destino legible */ }
        if (host === 'accounts.google.com') return { status: 'needs_permission', detail: 'El proveedor pide iniciar sesión para ver el archivo.' };
        return { status: 'pending', detail: 'El proveedor redirigió a otra dirección; no se pudo confirmar.' };
    }
    if (httpStatus === 401 || httpStatus === 403) return { status: 'needs_permission', detail: `El proveedor negó el acceso (${httpStatus}).` };
    if (httpStatus === 404 || httpStatus === 410) return { status: 'not_found', detail: `El proveedor no encuentra el archivo (${httpStatus}).` };
    if (httpStatus === 429) return { status: 'pending', detail: 'El proveedor limitó las consultas; vuelve a verificar en unos minutos.' };
    if (httpStatus >= 500) return { status: 'pending', detail: `El proveedor respondió con un error temporal (${httpStatus}).` };
    return { status: 'pending', detail: `Respuesta no reconocida del proveedor (${httpStatus || 'sin respuesta'}).` };
};

/** Para el estudiante: ¿se intenta el visor integrado? Sólo se descarta cuando se SABE que no va a cargar. */
export const shouldEmbed = (record) => !record || !['needs_permission', 'not_found', 'invalid'].includes(record.status);

export default {
    EXTERNAL_PROVIDERS, EMBED_HOSTS, EXTERNAL_STATUSES, EXTERNAL_STATUS_IDS, parseExternal, isAllowedEmbedUrl,
    externalRecordFor, isProbeable, classifyProbe, shouldEmbed,
};
