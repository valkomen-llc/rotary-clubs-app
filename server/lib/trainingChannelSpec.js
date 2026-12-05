// ════════════════════════════════════════════════════════════════════════════
// Canal de Capacitaciones — EL CRITERIO (v4.954)
// ════════════════════════════════════════════════════════════════════════════
//
// Un canal público de videos —estilo YouTube/Learning Hub— montado SOBRE la
// Biblioteca Multimedia: una carpeta del sitio se convierte en canal, y cada
// video de esa carpeta puede publicarse con su propia ficha (título público,
// slug, acceso, vista previa, comentarios). Nada se mueve, nada se duplica:
// la ficha vive en una tabla RELACIONADA (`MediaChannelVideo` → `Media`), el
// archivo sigue donde está y su URL de S3 no se toca — cero enlaces rotos.
//
// Este archivo es PURO: sin base, sin red, sin IA, sin DOM. Igual que
// `seoRules.js` frente a `seoAudit.js` — un criterio de acceso que sólo se
// ejercita contra una base real termina sin pruebas, y entonces nadie se
// entera de que una regla cambió de signo. La I/O vive en el controlador.
//
// ⚠️ LO QUE ESTE MÓDULO GARANTIZA Y LO QUE NO — dicho para no descubrirlo
// después: los archivos de la Biblioteca son objetos PÚBLICOS de S3 y tienen
// que seguir siéndolo (cero enlaces rotos es requisito expreso). El control de
// acceso es DE LA PLATAFORMA —la página, el reproductor, el veredicto del
// servidor y las métricas—, no del objeto: quien tenga la URL cruda de S3
// sigue pudiendo descargar el archivo. Esto NO es DRM y no se afirma como tal.
// ════════════════════════════════════════════════════════════════════════════

import { slugify } from './seoSpec.js';

// ── Catálogos CERRADOS ───────────────────────────────────────────────────────

/**
 * Modos de acceso de un video. Catálogo cerrado: un modo que no está acá no se
 * puede guardar ni evaluar — sin esa puerta, un valor inventado en la base
 * dejaría el veredicto en una rama que nadie escribió.
 */
export const ACCESS_MODES = ['publico', 'preview', 'autenticados', 'roles', 'privado'];

export const ACCESS_MODE_LABELS = {
    publico: 'Público completo',
    preview: 'Vista previa pública + completo autenticado',
    autenticados: 'Solo autenticados',
    roles: 'Solo roles específicos',
    privado: 'Privado (no visible)',
};

/**
 * Estados de la ficha de un video. Sólo `publicado` sale al canal público; los
 * otros tres existen para que el administrador prepare, esconda o retire sin
 * borrar nada.
 */
export const VIDEO_STATES = ['borrador', 'publicado', 'oculto', 'archivado'];

export const VIDEO_STATE_LABELS = {
    borrador: 'Borrador',
    publicado: 'Publicado',
    oculto: 'Oculto',
    archivado: 'Archivado',
};

/**
 * Roles del ESPECTADOR, derivados de las tres identidades que ya existen
 * (v4.655/v4.711). NO es un segundo sistema de roles: es la traducción de las
 * identidades reales a etiquetas que un video puede exigir. Los roles se
 * ACUMULAN — quien tiene sesión de plataforma y de asistente lleva los de las
 * dos—. Las reglas futuras (inscrito a un evento, pagó, distrito/club) entran
 * como etiquetas nuevas de este catálogo sin tocar el veredicto.
 */
export const VIEWER_ROLES = ['registrado', 'asistente_evento', 'postulante', 'admin_sitio'];

export const VIEWER_ROLE_LABELS = {
    registrado: 'Usuario registrado',
    asistente_evento: 'Participante de evento',
    postulante: 'Club postulante',
    admin_sitio: 'Administrador del sitio',
};

/** Qué roles aporta cada identidad (realm de `siteSession.ts`). */
export const REALM_ROLES = {
    platform: ['registrado', 'admin_sitio'],
    portal: ['registrado', 'postulante'],
    attendee: ['registrado', 'asistente_evento'],
};

/** Opciones sugeridas de vista previa (segundos). Un valor libre también vale. */
export const PREVIEW_CHOICES = [30, 60, 90, 120];
export const DEFAULT_PREVIEW_SEC = 60;
export const DEFAULT_COMPLETION_PCT = 90;

/**
 * Eventos del contador diario. Catálogo CERRADO, como `METRIC_TYPES` de
 * campañas (v4.807): sin la puerta, el endpoint público sería un contador
 * arbitrario. Los que valen para conversión los escribe el SERVIDOR
 * (`signup_from_lock` en el alta, `completion` en el progreso, `comment` al
 * comentar); el navegador sólo puede reportar los de vista y el candado.
 */
export const METRIC_TYPES = [
    'channel_view', 'video_view', 'preview_lock', 'login_from_lock',
    'signup_from_lock', 'completion', 'comment', 'watch_seconds', 'share',
    // v4.1423 — canales con fuentes externas. `player_open` es la APERTURA de
    // un reproductor ajeno (Drive, YouTube, Vimeo): NO es una reproducción
    // verificada —el proveedor no nos dice si alguien le dio «play»— y por eso
    // no se suma jamás a `video_view`, que sólo cuenta el reproductor propio.
    'course_open', 'doc_open', 'external_click', 'player_open',
];
export const CLIENT_METRIC_TYPES = [
    'channel_view', 'video_view', 'preview_lock', 'login_from_lock', 'share',
    'course_open', 'doc_open', 'external_click', 'player_open',
];
/** Lo que el proveedor SÍ nos deja medir frente a lo que es sólo una apertura. */
export const VERIFIED_METRIC_TYPES = ['video_view', 'completion', 'watch_seconds'];

/** Estados de un comentario. `borrado` conserva la fila: sus respuestas cuelgan de ella. */
export const COMMENT_STATES = ['visible', 'oculto', 'spam', 'borrado'];

export const COMMENT_MAX_LEN = 2000;

// ── Utilidades ───────────────────────────────────────────────────────────────

const clean = (v, max = 300) => String(v ?? '').trim().slice(0, max);
// `Number(null)` es 0 — la trampa que convierte «hereda» en «cero» y un
// `sortOrder` ausente en «primero». Ausente ES null acá, nunca 0.
const toInt = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n) : null;
};

/** El slug de un video/canal. NO se escribe un segundo slugify (regla v4.873). */
export const trainingSlug = (text) => slugify(text, 75);

/**
 * Identificador anónimo del navegador. Es un UUID que el cliente genera y
 * conserva en localStorage: sirve para que la vista previa no se reinicie con
 * un refresh y para deduplicar vistas, sin fingerprinting — quien borre su
 * almacenamiento empieza de cero, y eso es lo respetuoso.
 */
export const isAnonId = (v) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));

/**
 * La clave del espectador para progreso y deduplicación: `realm:id` para una
 * sesión real, `anon:<uuid>` para el visitante. UNA clave por persona-contexto;
 * con sesión gana la sesión (el progreso tiene que seguir a la persona, no al
 * navegador).
 */
export const viewerKeyOf = (viewer) => {
    if (viewer?.realm && viewer?.id) return `${viewer.realm}:${viewer.id}`;
    if (viewer?.anonId && isAnonId(viewer.anonId)) return `anon:${viewer.anonId.toLowerCase()}`;
    return null;
};

/** Roles efectivos de un espectador a partir de sus identidades abiertas. */
export const rolesOf = (realms = []) => {
    const out = new Set();
    for (const r of realms) for (const role of (REALM_ROLES[r] || [])) out.add(role);
    return [...out];
};

// ── Herencia de la vista previa ──────────────────────────────────────────────

/**
 * Cuántos segundos de vista previa le tocan a ESTE video: los suyos si los
 * declara, los del canal si no. `0` explícito en el video es una decisión
 * («sin vista previa») y se respeta — la regla de `undefined` vs valor
 * (v4.877): ausente hereda, presente manda.
 */
export const resolvePreviewSec = (video, channel) => {
    const own = toInt(video?.previewSec);
    if (own !== null && own >= 0) return own;
    const def = toInt(channel?.defaultPreviewSec);
    return def !== null && def >= 0 ? def : DEFAULT_PREVIEW_SEC;
};

/** Igual con los comentarios: NULL hereda del canal. */
export const resolveCommentsEnabled = (video, channel) => {
    if (video?.commentsEnabled === true || video?.commentsEnabled === false) return video.commentsEnabled;
    return channel?.commentsEnabled !== false;
};

// ── El veredicto de acceso ───────────────────────────────────────────────────

/**
 * Decide qué puede ver un espectador de un video. ÚNICO punto de decisión:
 * lo consumen el endpoint /watch, la página del video y el candado — con dos
 * criterios, el candado diría una cosa y el servidor entregaría otra.
 *
 * @returns {{ allowed: 'full'|'preview'|'none', reason: string|null, allowedSec: number|null }}
 *   `allowedSec` es el TOPE DE POSICIÓN de la vista previa (los primeros N
 *   segundos), no un presupuesto que se gasta: refrescar repite el mismo
 *   fragmento, nunca regala segundos nuevos.
 */
export const accessVerdict = ({ video, channel, viewer }) => {
    const mode = ACCESS_MODES.includes(video?.accessMode) ? video.accessMode : 'publico';
    const authed = Boolean(viewer?.authenticated);
    const roles = Array.isArray(viewer?.roles) ? viewer.roles : [];

    if (mode === 'privado') return { allowed: 'none', reason: 'privado', allowedSec: null };
    if (mode === 'publico') return { allowed: 'full', reason: null, allowedSec: null };

    if (mode === 'preview') {
        if (authed) return { allowed: 'full', reason: null, allowedSec: null };
        const sec = resolvePreviewSec(video, channel);
        if (sec <= 0) return { allowed: 'none', reason: 'auth', allowedSec: null };
        return { allowed: 'preview', reason: 'preview', allowedSec: sec };
    }

    if (mode === 'autenticados') {
        return authed
            ? { allowed: 'full', reason: null, allowedSec: null }
            : { allowed: 'none', reason: 'auth', allowedSec: null };
    }

    // roles: primero hay que estar dentro; después, tener el rol.
    if (!authed) return { allowed: 'none', reason: 'auth', allowedSec: null };
    const wanted = Array.isArray(video?.allowedRoles) ? video.allowedRoles : [];
    // Un video de modo `roles` SIN roles declarados equivale a `autenticados`:
    // exigir un rol de una lista vacía dejaría el video inalcanzable para
    // todos sin que nadie lo haya decidido.
    if (!wanted.length || wanted.some(r => roles.includes(r))) {
        return { allowed: 'full', reason: null, allowedSec: null };
    }
    return { allowed: 'none', reason: 'sin_rol', allowedSec: null };
};

// ── Visibilidad pública ──────────────────────────────────────────────────────

/** Sólo lo publicado existe para el canal público; `privado` tampoco se lista. */
export const isPubliclyListed = (video) =>
    video?.status === 'publicado' && video?.accessMode !== 'privado';

/**
 * Orden de las tarjetas: el MANUAL del administrador manda (`sortOrder`
 * ascendente); a igualdad, lo más nuevo primero, y de último el id — estable a
 * propósito, como `pickDistrictSite`: el mismo canal no puede verse en otro
 * orden en cada visita.
 */
export const compareVideos = (a, b) => {
    const sa = toInt(a?.sortOrder), sb = toInt(b?.sortOrder);
    if (sa !== null && sb !== null && sa !== sb) return sa - sb;
    if (sa !== null && sb === null) return -1;
    if (sa === null && sb !== null) return 1;
    const da = Date.parse(a?.publishedAt || a?.createdAt || 0) || 0;
    const db = Date.parse(b?.publishedAt || b?.createdAt || 0) || 0;
    if (da !== db) return db - da;
    return String(a?.id || '').localeCompare(String(b?.id || ''));
};

/**
 * Búsqueda tradicional sobre lo que la ficha declara: título, descripción,
 * instructor, categoría y etiquetas. Sin IA a propósito — es una lista corta
 * y una búsqueda que no se puede explicar no sirve para encontrar.
 */
export const matchesSearch = (video, term) => {
    const q = clean(term, 120).toLowerCase();
    if (!q) return true;
    const hay = [
        video?.title, video?.description, video?.instructor, video?.category,
        ...(Array.isArray(video?.tags) ? video.tags : []),
    ].filter(Boolean).join(' ').toLowerCase();
    return q.split(/\s+/).every(w => hay.includes(w));
};

// ── Progreso y completitud ───────────────────────────────────────────────────

/**
 * Aplica un latido de progreso sobre la fila guardada. El navegador reporta
 * POSICIÓN y DELTA vistos; el criterio decide qué se escribe:
 *  - `secondsWatched` sólo CRECE, y cada delta se acota al intervalo real —
 *    un delta inflado no puede regalar una completitud.
 *  - `maxPositionSec` sólo avanza.
 *  - `completedAt` se sella UNA vez, cuando el porcentaje visto llega al
 *    umbral del canal. No se des-completa jamás.
 */
export const applyProgress = ({ row, positionSec, deltaSec, durationSec, completionPct, now = new Date() }) => {
    const dur = Math.max(0, Number(durationSec) || 0);
    const pos = Math.min(Math.max(0, Number(positionSec) || 0), dur || Number(positionSec) || 0);
    const delta = Math.min(Math.max(0, Number(deltaSec) || 0), 60); // un latido cada ~10 s: más de 60 es un reporte roto
    const prevWatched = Math.max(0, Number(row?.secondsWatched) || 0);
    const prevMax = Math.max(0, Number(row?.maxPositionSec) || 0);

    const secondsWatched = prevWatched + delta;
    const maxPositionSec = Math.max(prevMax, pos);
    const pct = dur > 0 ? Math.min(100, Math.round((maxPositionSec / dur) * 100)) : 0;
    const threshold = toInt(completionPct) ?? DEFAULT_COMPLETION_PCT;
    const wasCompleted = Boolean(row?.completedAt);
    const completedNow = !wasCompleted && dur > 0 && pct >= threshold;

    return {
        secondsWatched,
        maxPositionSec,
        pctWatched: pct,
        completedAt: wasCompleted ? row.completedAt : (completedNow ? now : null),
        completedNow,
    };
};

/**
 * Desde dónde reanudar. Un video casi terminado (o completado) arranca del
 * principio: reanudar en el segundo final es ofrecer tres segundos de video.
 */
export const resumePosition = (row, durationSec) => {
    const pos = Math.max(0, Number(row?.maxPositionSec) || 0);
    const dur = Math.max(0, Number(durationSec) || 0);
    if (!pos || !dur) return 0;
    if (pos >= dur * 0.95) return 0;
    // Se retrocede un pelo para que la reanudación tenga contexto.
    return Math.max(0, Math.floor(pos) - 3);
};

// ── Comentarios ──────────────────────────────────────────────────────────────

/**
 * Valida un comentario que llega del navegador. El cuerpo se guarda como
 * TEXTO y se pinta como texto (nunca HTML): la validación acota, no sanea
 * marcado que no se va a interpretar.
 */
export const validateComment = ({ body, parent }) => {
    const text = clean(body, COMMENT_MAX_LEN + 1);
    if (!text) return { ok: false, reason: 'Escribe el comentario antes de enviarlo.' };
    if (text.length > COMMENT_MAX_LEN) return { ok: false, reason: `El comentario supera los ${COMMENT_MAX_LEN} caracteres.` };
    // Un nivel de respuesta: responder a una respuesta cuelga del comentario
    // raíz, así el hilo no crece en profundidad infinita.
    const parentId = parent ? (parent.parentId || parent.id) : null;
    return { ok: true, body: text, parentId };
};

/**
 * Arma el árbol plano→anidado para la pantalla: raíces ordenadas (fijados
 * primero, luego los más nuevos) con sus respuestas en orden cronológico.
 * Un comentario `borrado` con respuestas vivas se conserva como hueco
 * («Comentario eliminado»); sin respuestas, desaparece.
 */
export const buildCommentTree = (rows = []) => {
    const visible = rows.filter(r => r.status === 'visible' || r.status === 'borrado');
    const roots = visible.filter(r => !r.parentId);
    const byParent = new Map();
    for (const r of visible) {
        if (!r.parentId) continue;
        if (!byParent.has(r.parentId)) byParent.set(r.parentId, []);
        byParent.get(r.parentId).push(r);
    }
    const ts = (r) => Date.parse(r.createdAt || 0) || 0;
    return roots
        .map(root => ({ ...root, replies: (byParent.get(root.id) || []).filter(r => r.status === 'visible').sort((a, b) => ts(a) - ts(b)) }))
        .filter(root => root.status === 'visible' || root.replies.length)
        // Boolean() antes de Number(): un `pinned` ausente daría NaN y el
        // NaN se traga la prioridad del fijado sin que nada avise.
        .sort((a, b) => (Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) || (ts(b) - ts(a)));
};

// ── Saneado de lo que escribe el administrador ───────────────────────────────

/**
 * Catálogo CERRADO de lo editable en la ficha de un video (patrón
 * `stripProtected` / `MAILBOX_EDITABLE`): lo que no está acá no se puede ni
 * expresar en la petición. `mediaId`, `channelId` y los contadores quedan
 * fuera a propósito.
 */
export const sanitizeVideoPatch = (input = {}) => {
    const out = {};
    const errors = [];
    const has = (k) => Object.prototype.hasOwnProperty.call(input, k);

    if (has('title')) out.title = clean(input.title, 160);
    if (has('description')) out.description = clean(input.description, 4000);
    if (has('slug')) {
        const s = trainingSlug(input.slug || out.title || '');
        if (!s) errors.push('El slug no puede quedar vacío.');
        else out.slug = s;
    }
    if (has('thumbUrl')) out.thumbUrl = clean(input.thumbUrl, 800) || null;
    if (has('category')) out.category = clean(input.category, 80) || null;
    if (has('instructor')) out.instructor = clean(input.instructor, 160) || null;
    if (has('tags')) {
        out.tags = Array.isArray(input.tags)
            ? input.tags.map(t => clean(t, 50)).filter(Boolean).slice(0, 15)
            : [];
    }
    if (has('durationSec')) {
        const d = toInt(input.durationSec);
        out.durationSec = d !== null && d > 0 ? d : null;
    }
    if (has('publishedAt')) {
        const d = input.publishedAt ? new Date(input.publishedAt) : null;
        out.publishedAt = d && !Number.isNaN(d.getTime()) ? d : null;
    }
    if (has('previewSec')) {
        // NULL = hereda del canal; un número (incluido 0) es decisión propia.
        if (input.previewSec === null || input.previewSec === '') out.previewSec = null;
        else {
            const p = toInt(input.previewSec);
            if (p === null || p < 0 || p > 3600) errors.push('La vista previa va de 0 a 3600 segundos.');
            else out.previewSec = p;
        }
    }
    if (has('accessMode')) {
        if (!ACCESS_MODES.includes(input.accessMode)) errors.push('Modo de acceso desconocido.');
        else out.accessMode = input.accessMode;
    }
    if (has('allowedRoles')) {
        out.allowedRoles = Array.isArray(input.allowedRoles)
            ? input.allowedRoles.filter(r => VIEWER_ROLES.includes(r))
            : [];
    }
    if (has('commentsEnabled')) {
        out.commentsEnabled = input.commentsEnabled === null ? null : Boolean(input.commentsEnabled);
    }
    if (has('status')) {
        if (!VIDEO_STATES.includes(input.status)) errors.push('Estado desconocido.');
        else out.status = input.status;
    }
    if (has('sortOrder')) {
        const s = toInt(input.sortOrder);
        out.sortOrder = s === null ? null : s;
    }
    return { fields: out, errors };
};

/** Lo editable del CANAL, con el mismo cierre. */
export const sanitizeChannelPatch = (input = {}) => {
    const out = {};
    const errors = [];
    const has = (k) => Object.prototype.hasOwnProperty.call(input, k);

    if (has('name')) {
        out.name = clean(input.name, 160);
        if (!out.name) errors.push('El canal necesita un nombre.');
    }
    if (has('description')) out.description = clean(input.description, 4000);
    if (has('bannerUrl')) out.bannerUrl = clean(input.bannerUrl, 800) || null;
    if (has('slug')) {
        const s = trainingSlug(input.slug || out.name || '');
        if (!s) errors.push('El slug no puede quedar vacío.');
        else out.slug = s;
    }
    if (has('defaultPreviewSec')) {
        const p = toInt(input.defaultPreviewSec);
        if (p === null || p < 0 || p > 3600) errors.push('La vista previa por defecto va de 0 a 3600 segundos.');
        else out.defaultPreviewSec = p;
    }
    if (has('completionPct')) {
        const p = toInt(input.completionPct);
        if (p === null || p < 50 || p > 100) errors.push('El umbral de completitud va de 50 a 100 %.');
        else out.completionPct = p;
    }
    if (has('commentsEnabled')) out.commentsEnabled = Boolean(input.commentsEnabled);
    // `status` y `active` son la MISMA decisión: sólo `publicado` sale al
    // público. Los paneles de antes mandan `active`; los nuevos, `status`.
    if (has('status')) {
        if (!CHANNEL_STATES.includes(input.status)) errors.push('Estado del canal desconocido.');
        else { out.status = input.status; out.active = input.status === 'publicado'; }
    } else if (has('active')) {
        out.active = Boolean(input.active);
        out.status = out.active ? 'publicado' : 'oculto';
    }
    if (has('logoUrl')) out.logoUrl = safeHttpUrl(input.logoUrl);
    if (has('credits')) out.credits = clean(input.credits, 2000);
    if (has('ownerClubProfileId')) out.ownerClubProfileId = clean(input.ownerClubProfileId, 60) || null;
    if (has('participantClubIds')) out.participantClubIds = listOf(input.participantClubIds, 60, 40);
    if (has('partners')) out.partners = JSON.stringify(sanitizePartners(input.partners));
    if (has('categories')) out.categories = listOf(input.categories, 60, 20);
    if (has('tags')) out.tags = listOf(input.tags, 50, 30);
    if (has('sortOrder')) out.sortOrder = toInt(input.sortOrder);
    if (has('mode')) { if (!CHANNEL_MODES.includes(input.mode)) errors.push('Modalidad del canal desconocida.'); else out.mode = input.mode; }
    if (has('seoTitle')) out.seoTitle = clean(input.seoTitle, 160) || null;
    if (has('seoDescription')) out.seoDescription = clean(input.seoDescription, 300) || null;
    return { fields: out, errors };
};

// ════════════════════════════════════════════════════════════════════════════
// v4.1423 — VARIOS canales por sitio, cursos y fuentes externas
// ════════════════════════════════════════════════════════════════════════════

/** Estados de un canal y de un curso. Sólo `publicado` existe para el público. */
export const CHANNEL_STATES = ['borrador', 'publicado', 'oculto', 'archivado'];
export const CHANNEL_STATE_LABELS = { borrador: 'Borrador', publicado: 'Publicado', oculto: 'Oculto', archivado: 'Archivado' };

/**
 * Qué ES una carpeta sincronizada: un `curso` (se puede publicar), material de
 * `referencia` administrativa (licencias: NUNCA sale al público, ni por
 * accidente) o la carpeta de `portadas` (imágenes que se ofrecen como portada).
 */
export const COURSE_KINDS = ['curso', 'referencia', 'portadas', 'modulo'];
export const COURSE_KIND_LABELS = { curso: 'Curso', referencia: 'Referencia administrativa', portadas: 'Portadas', modulo: 'Módulo' };

/** Modalidad de un canal (v4.1424): `videos` (archivos directos, como v4.954) o `cursos` (subcarpetas → cursos). */
export const CHANNEL_MODES = ['videos', 'cursos'];

export const ITEM_KINDS = ['video', 'documento', 'enlace', 'imagen', 'audio'];
export const ITEM_PROVIDERS = ['google_drive', 'youtube', 'vimeo', 'library', 'link'];

/** El slug reservado del canal principal del sitio: su dirección es /capacitaciones. */
export const PRIMARY_CHANNEL_SLUG = 'capacitaciones';

const listOf = (v, max, cap) => Array.isArray(v)
    ? [...new Set(v.map(x => clean(x, max)).filter(Boolean))].slice(0, cap)
    : [];

/** Sólo http(s), sin credenciales. Lo demás (javascript:, data:, …) es `null`. */
export const safeHttpUrl = (value) => {
    const raw = clean(value, 800);
    if (!raw) return null;
    try {
        const u = new URL(raw);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
        if (u.username || u.password) return null;
        return u.toString();
    } catch { return null; }
};

/** Organizaciones aliadas: nombre obligatorio; web y logotipo sólo si son URLs válidas. Nada se inventa. */
export const sanitizePartners = (input) => (Array.isArray(input) ? input : [])
    .map(p => ({ name: clean(p?.name, 160), url: safeHttpUrl(p?.url), logoUrl: safeHttpUrl(p?.logoUrl) }))
    .filter(p => p.name)
    .slice(0, 12);

/**
 * El slug libre de un canal nuevo. LA CAUSA del «No se pudo crear el canal»
 * (v4.954 → v4.1423): todo canal nacía con el slug fijo `capacitaciones` y el
 * índice único ("clubId", slug) rechazaba el SEGUNDO canal del sitio. Ahora
 * sólo el primero recibe el slug reservado; los demás, el de su nombre, con
 * sufijo si ya está tomado.
 */
export const freeChannelSlug = (wanted, taken = []) => {
    const used = new Set(taken.map(t => String(t || '').toLowerCase()));
    const base = trainingSlug(wanted) || 'canal';
    if (!used.has(base)) return base;
    for (let i = 2; i <= 200; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
    return `${base}-${Date.now()}`;
};

/** Con qué slug nace un canal: el pedido; si no, el reservado para el PRIMERO del sitio y el del nombre para los demás. */
export const slugForNewChannel = ({ requested, name, taken = [] }) => {
    if (clean(requested, 120)) return freeChannelSlug(requested, taken);
    if (!taken.length) return PRIMARY_CHANNEL_SLUG;
    const s = freeChannelSlug(name, taken);
    return s === PRIMARY_CHANNEL_SLUG ? freeChannelSlug(`${name} canal`, taken) : s;
};

/** El canal PRINCIPAL del sitio: el del slug reservado y, si no hay, el más antiguo. */
export const pickPrimaryChannel = (channels = []) => {
    const list = channels.filter(Boolean);
    return list.find(c => c.slug === PRIMARY_CHANNEL_SLUG)
        || [...list].sort((a, b) => (Date.parse(a.createdAt || 0) || 0) - (Date.parse(b.createdAt || 0) || 0))[0]
        || null;
};

export const isChannelPublic = (c) => Boolean(c) && c.active === true && (c.status || 'publicado') === 'publicado';

/** Sólo un CURSO publicado se lista; la referencia administrativa y las portadas, nunca. */
export const isCoursePublic = (c) => Boolean(c) && c.kind === 'curso' && c.status === 'publicado';

const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Clasifica una carpeta por su NOMBRE real: «Licencias» → referencia; «Portada(s) …» → portadas; el resto, curso. */
export const classifyFolderName = (name) => {
    const n = norm(name);
    if (/^licencias?\b/.test(n)) return 'referencia';
    if (/^portadas?\b/.test(n)) return 'portadas';
    return 'curso';
};

const GOOGLE_DOC_MIMES = {
    'application/vnd.google-apps.document': 'document',
    'application/vnd.google-apps.presentation': 'presentation',
    'application/vnd.google-apps.spreadsheet': 'spreadsheets',
};
export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

/** Qué tipo de material es un archivo de Drive según su MIME. */
export const itemKindFromMime = (mime) => {
    const m = String(mime || '').toLowerCase();
    if (m.startsWith('video/')) return 'video';
    if (m.startsWith('image/')) return 'imagen';
    return 'documento';
};

/** La URL CANÓNICA de un archivo de Drive, construida con su id (nunca una que escribió alguien). */
export const driveUrlFor = ({ id, mimeType, resourceKey }) => {
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(String(id || ''))) return null;
    const rk = /^[A-Za-z0-9_-]{1,120}$/.test(String(resourceKey || '')) ? `?resourcekey=${resourceKey}` : '';
    if (mimeType === DRIVE_FOLDER_MIME) return `https://drive.google.com/drive/folders/${id}${rk}`;
    const doc = GOOGLE_DOC_MIMES[mimeType];
    if (doc) return `https://docs.google.com/${doc}/d/${id}/edit${rk}`;
    return `https://drive.google.com/file/d/${id}/view${rk}`;
};

/** Miniatura pública de una imagen de Drive (sólo carga si el archivo es visible con el enlace). */
export const driveThumbFor = (id, width = 1200) =>
    /^[A-Za-z0-9_-]{10,200}$/.test(String(id || '')) ? `https://drive.google.com/thumbnail?id=${id}&sz=w${Math.round(width)}` : null;

/**
 * El plan de una sincronización, PURO: compara lo que ya está guardado con lo
 * que el proveedor lista hoy. No borra jamás: lo que ya no aparece queda
 * marcado `inaccesible` (el administrador decide), lo nuevo entra en BORRADOR
 * y lo que cambió de fecha queda `modificado`. La clave es el id del
 * proveedor: sincronizar dos veces no duplica nada.
 *
 * @param existing  [{ id, externalId, externalModifiedAt, syncState }]
 * @param listing   [{ id, name, mimeType, modifiedTime, … }]
 */
export const planSync = (existing = [], listing = []) => {
    const byExt = new Map(existing.filter(e => e.externalId).map(e => [e.externalId, e]));
    const seen = new Set();
    const create = [], update = [], unchanged = [];
    for (const f of listing) {
        if (!f?.id || seen.has(f.id)) continue;
        seen.add(f.id);
        const prev = byExt.get(f.id);
        if (!prev) { create.push(f); continue; }
        const a = Date.parse(prev.externalModifiedAt || 0) || 0;
        const b = Date.parse(f.modifiedTime || 0) || 0;
        if (b && a && b !== a) update.push({ row: prev, file: f });
        else unchanged.push({ row: prev, file: f });
    }
    const missing = existing.filter(e => e.externalId && !seen.has(e.externalId));
    return { create, update, unchanged, missing };
};

/** Lo editable de un CURSO. */
export const sanitizeCoursePatch = (input = {}) => {
    const out = {};
    const errors = [];
    const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
    if (has('title')) { out.title = clean(input.title, 160); if (!out.title) errors.push('El curso necesita un título.'); }
    if (has('description')) out.description = clean(input.description, 4000);
    if (has('slug')) { const s = trainingSlug(input.slug || ''); if (!s) errors.push('El slug no puede quedar vacío.'); else out.slug = s; }
    if (has('coverUrl')) out.coverUrl = safeHttpUrl(input.coverUrl);
    if (has('kind')) { if (!COURSE_KINDS.includes(input.kind)) errors.push('Tipo de curso desconocido.'); else out.kind = input.kind; }
    if (has('status')) { if (!CHANNEL_STATES.includes(input.status)) errors.push('Estado desconocido.'); else out.status = input.status; }
    if (has('category')) out.category = clean(input.category, 80) || null;
    if (has('tags')) out.tags = listOf(input.tags, 50, 15);
    if (has('sortOrder')) out.sortOrder = toInt(input.sortOrder);
    return { fields: out, errors };
};

/** Lo editable de un MATERIAL. La referencia (url, proveedor, archivo) no se edita: se quita y se vuelve a agregar. */
export const sanitizeItemPatch = (input = {}) => {
    const out = {};
    const errors = [];
    const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
    if (has('title')) out.title = clean(input.title, 200);
    if (has('description')) out.description = clean(input.description, 4000);
    if (has('thumbUrl')) out.thumbUrl = safeHttpUrl(input.thumbUrl);
    if (has('kind')) { if (!ITEM_KINDS.includes(input.kind)) errors.push('Tipo de material desconocido.'); else out.kind = input.kind; }
    if (has('status')) { if (!CHANNEL_STATES.includes(input.status)) errors.push('Estado desconocido.'); else out.status = input.status; }
    if (has('courseId')) out.courseId = clean(input.courseId, 60) || null;
    if (has('complementary')) out.complementary = Boolean(input.complementary);
    if (has('sortOrder')) out.sortOrder = toInt(input.sortOrder);
    return { fields: out, errors };
};

/**
 * ¿Se puede PUBLICAR? Un material sin título no sale (no se inventa uno), y
 * uno que se SABE inaccesible tampoco. Devuelve el motivo o `null`.
 */
export const publishBlocker = (item) => {
    if (!clean(item?.title, 200)) return 'Escribe el título antes de publicar: no se inventa uno.';
    const st = item?.external?.status;
    if (st === 'not_found') return 'El proveedor ya no encuentra este archivo.';
    if (st === 'invalid') return 'El enlace no apunta a un archivo.';
    return null;
};

const orderOf = (a, b) => {
    const sa = toInt(a?.sortOrder), sb = toInt(b?.sortOrder);
    if (sa !== null && sb !== null && sa !== sb) return sa - sb;
    if (sa !== null && sb === null) return -1;
    if (sa === null && sb !== null) return 1;
    const t = String(a?.title || '').localeCompare(String(b?.title || ''), 'es', { numeric: true, sensitivity: 'base' });
    return t || String(a?.id || '').localeCompare(String(b?.id || ''));
};

// ── Cursos desde una carpeta de la Biblioteca (v4.1424) ──────────────────────
//
// LA CAUSA del canal vacío de Cali Pance: el canal de carpeta (v4.954) sólo
// leía los archivos DIRECTOS de la carpeta (`"folderId" = carpeta`). Esa
// carpeta no tiene archivos sueltos: todo está en diez subcarpetas. Aquí se
// recorre el árbol: carpeta → canal, subcarpeta → curso, sub-subcarpeta →
// módulo. Nada se mueve ni se copia: el resultado son REFERENCIAS.

/** Qué es un archivo de la Biblioteca para el canal. `Media.type` es image | video | audio | document. */
export const itemKindFromMedia = (type, filename = '') => {
    const t = String(type || '').toLowerCase();
    if (t === 'video') return 'video';
    if (t === 'image') return 'imagen';
    if (t === 'audio') return 'audio';
    if (/\.(mp4|mov|m4v|webm)$/i.test(filename)) return 'video';
    return 'documento';
};

/** Orden natural: «Curso 2» antes que «Curso 10». */
/**
 * El título de un archivo de la Biblioteca: su nombre sin la extensión y sin
 * el «_» o los espacios que quedan al final («Módulo 1_.mp4» → «Módulo 1»).
 * No se inventa nada: es el mismo nombre, limpio (v4.1425).
 */
export const fileTitle = (filename) => String(filename || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\s_]+$/, '').trim();

export const naturalCompare = (a, b) => String(a || '').localeCompare(String(b || ''), 'es', { numeric: true, sensitivity: 'base' });

const countKinds = (files) => {
    const c = { video: 0, documento: 0, imagen: 0, audio: 0, total: files.length };
    for (const f of files) c[f.kind] = (c[f.kind] || 0) + 1;
    return c;
};

/**
 * El ÁRBOL de una carpeta, como propuesta de cursos. Puro: recibe las carpetas
 * y archivos del sitio y no toca la base.
 *
 *  • Nivel 1 → curso (o referencia/portadas por su nombre: `classifyFolderName`).
 *  • Nivel 2 → módulo del curso.
 *  • Más hondo → sus archivos se suman al módulo de nivel 2 (`deepFolders` los cuenta).
 *  • Una carpeta ya visitada no se vuelve a recorrer (protección contra ciclos
 *    `parentId` mal formados) y hay un tope de carpetas.
 *
 * @returns {{ loose, courses:[{folderId,name,kind,files,modules:[{folderId,name,files,counts}],counts}], deepFolders, cycles, truncated }}
 */
export const planFolderCourses = ({ rootId, folders = [], media = [], maxFolders = 400 } = {}) => {
    const byParent = new Map();
    for (const f of folders) {
        if (!f?.id) continue;
        const k = f.parentId || '';
        if (!byParent.has(k)) byParent.set(k, []);
        byParent.get(k).push(f);
    }
    const filesOf = new Map();
    for (const m of media) {
        if (!m?.id || !m.folderId) continue;
        if (!filesOf.has(m.folderId)) filesOf.set(m.folderId, []);
        filesOf.get(m.folderId).push({ mediaId: m.id, filename: m.filename || '', title: fileTitle(m.filename), kind: itemKindFromMedia(m.type, m.filename), thumbUrl: m.thumbUrl || null });
    }
    const sortFiles = (list) => [...list].sort((a, b) => naturalCompare(a.filename, b.filename));
    const visited = new Set([rootId]);
    let cycles = 0, deepFolders = 0, seen = 0, truncated = false;
    const kids = (id) => (byParent.get(id) || []).filter(f => {
        if (visited.has(f.id)) { cycles++; return false; }
        if (++seen > maxFolders) { truncated = true; return false; }
        visited.add(f.id);
        return true;
    }).sort((a, b) => naturalCompare(a.name, b.name));
    // Todo lo que cuelga de una carpeta de nivel 2, aplanado.
    const deepFiles = (id) => {
        const out = [];
        for (const f of kids(id)) { deepFolders++; out.push(...(filesOf.get(f.id) || []), ...deepFiles(f.id)); }
        return out;
    };
    const courses = kids(rootId).map(c => {
        const modules = kids(c.id).map(m => {
            const files = sortFiles([...(filesOf.get(m.id) || []), ...deepFiles(m.id)]);
            return { folderId: m.id, name: m.name, files, counts: countKinds(files) };
        });
        const files = sortFiles(filesOf.get(c.id) || []);
        const all = [...files, ...modules.flatMap(m => m.files)];
        return { folderId: c.id, name: c.name, kind: classifyFolderName(c.name), files, modules, counts: countKinds(all) };
    });
    const loose = sortFiles(filesOf.get(rootId) || []);
    return { loose, courses, deepFolders, cycles, truncated, totals: countKinds([...loose, ...courses.flatMap(c => [...c.files, ...c.modules.flatMap(m => m.files)])]) };
};

export const folderCourseKey = (folderId) => `mediafolder:${folderId}`;
export const libraryItemKey = (mediaId) => `media:${mediaId}`;

/**
 * Qué cambia al aplicar la propuesta sobre lo que ya existe. Puro e
 * IDEMPOTENTE: la clave de un curso es el id de su carpeta y la de un material
 * el id del archivo, nunca el nombre. Lo que ya existe NO se toca (título,
 * descripción, portada, orden y estado son de la persona); sólo se informa si
 * la carpeta cambió de nombre. Lo que ya no está, se marca: no se borra.
 *
 * @param plan            planFolderCourses(...)
 * @param existingCourses filas de MediaChannelCourse del canal
 * @param existingItems   filas de MediaChannelItem del canal
 * @param include         ids de carpetas de nivel 1 elegidas (null = todas)
 * @param exclude         ids de archivos excluidos
 */
export const diffFolderImport = ({ plan, existingCourses = [], existingItems = [], include = null, exclude = [] } = {}) => {
    const courseByKey = new Map(existingCourses.filter(c => c.externalId).map(c => [c.externalId, c]));
    const itemByKey = new Map(existingItems.map(i => [i.externalKey, i]));
    const skip = new Set(exclude);
    const want = include ? new Set(include) : null;
    const courses = { create: [], renamed: [], keep: [], missing: [] };
    const items = { create: [], keep: 0, missing: [] };
    const presentFolders = new Set();
    const presentMedia = new Set();
    const handleFolder = (folder, kind, parentFolderId) => {
        presentFolders.add(folder.folderId);
        const prev = courseByKey.get(folderCourseKey(folder.folderId));
        if (!prev) courses.create.push({ folderId: folder.folderId, name: folder.name, kind, parentFolderId });
        else if ((prev.sourceName || prev.title) !== folder.name) courses.renamed.push({ row: prev, name: folder.name });
        else courses.keep.push(prev);
    };
    const handleFiles = (files, courseFolderId, moduleFolderId) => {
        for (const f of files) {
            presentMedia.add(f.mediaId);
            if (skip.has(f.mediaId)) continue;
            if (itemByKey.has(libraryItemKey(f.mediaId))) { items.keep++; continue; }
            items.create.push({ ...f, courseFolderId, moduleFolderId });
        }
    };
    for (const c of plan.courses) {
        if (want && !want.has(c.folderId)) continue;
        handleFolder(c, c.kind, null);
        handleFiles(c.files, c.folderId, null);
        for (const m of c.modules) {
            handleFolder(m, 'modulo', c.folderId);
            handleFiles(m.files, c.folderId, m.folderId);
        }
    }
    // Sólo se marca como faltante lo que vino de la Biblioteca y ya no está en el árbol.
    if (!want) {
        for (const c of existingCourses) {
            if (String(c.externalId || '').startsWith('mediafolder:') && !presentFolders.has(c.externalId.slice(12)) && c.syncState !== 'inaccesible') courses.missing.push(c);
        }
    }
    for (const i of existingItems) {
        if (i.provider !== 'library' || !i.sourceId || !String(i.externalKey).startsWith('media:') || i.syncState === 'inaccesible') continue;
        if (!presentMedia.has(i.mediaId)) items.missing.push(i);
    }
    return { courses, items };
};

/** Orden manual primero; a igualdad, por título con números naturales («Curso 2» antes que «Curso 10»). */
export const compareByOrder = orderOf;

// ── La vista pública ─────────────────────────────────────────────────────────

/** La tarjeta que ve el visitante: nada interno viaja (ni mediaId, ni contadores crudos). */
export const videoCard = (video, channel, { views = null } = {}) => ({
    slug: video.slug,
    title: video.title,
    description: clean(video.description, 240),
    thumbUrl: video.thumbUrl || null,
    durationSec: toInt(video.durationSec),
    category: video.category || null,
    tags: Array.isArray(video.tags) ? video.tags : [],
    instructor: video.instructor || null,
    publishedAt: video.publishedAt || video.createdAt || null,
    accessMode: ACCESS_MODES.includes(video.accessMode) ? video.accessMode : 'publico',
    previewSec: video.accessMode === 'preview' ? resolvePreviewSec(video, channel) : null,
    views: views === null ? null : toInt(views),
});

export const fmtDuration = (sec) => {
    const s = Math.max(0, toInt(sec) ?? 0);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const mm = String(m).padStart(h ? 2 : 1, '0'), rr = String(r).padStart(2, '0');
    return h ? `${h}:${mm}:${rr}` : `${mm}:${rr}`;
};

export default {
    fileTitle,
    ACCESS_MODES, ACCESS_MODE_LABELS, VIDEO_STATES, VIDEO_STATE_LABELS,
    VIEWER_ROLES, VIEWER_ROLE_LABELS, REALM_ROLES, PREVIEW_CHOICES,
    DEFAULT_PREVIEW_SEC, DEFAULT_COMPLETION_PCT, METRIC_TYPES,
    CLIENT_METRIC_TYPES, COMMENT_STATES, COMMENT_MAX_LEN,
    trainingSlug, isAnonId, viewerKeyOf, rolesOf, resolvePreviewSec,
    resolveCommentsEnabled, accessVerdict, isPubliclyListed, compareVideos,
    matchesSearch, applyProgress, resumePosition, validateComment,
    buildCommentTree, sanitizeVideoPatch, sanitizeChannelPatch, videoCard,
    fmtDuration,
    CHANNEL_STATES, CHANNEL_STATE_LABELS, COURSE_KINDS, COURSE_KIND_LABELS,
    ITEM_KINDS, ITEM_PROVIDERS, PRIMARY_CHANNEL_SLUG, VERIFIED_METRIC_TYPES,
    safeHttpUrl, sanitizePartners, freeChannelSlug, slugForNewChannel,
    pickPrimaryChannel, isChannelPublic, isCoursePublic, classifyFolderName,
    itemKindFromMime, driveUrlFor, driveThumbFor, planSync,
    sanitizeCoursePatch, sanitizeItemPatch, publishBlocker, compareByOrder,
    DRIVE_FOLDER_MIME, CHANNEL_MODES, itemKindFromMedia, naturalCompare, planFolderCourses,
    folderCourseKey, libraryItemKey, diffFolderImport,
};
