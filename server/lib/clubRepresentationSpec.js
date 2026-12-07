// ════════════════════════════════════════════════════════════════════════════
// Autogestión del Directorio de Clubes — criterio PURO (v4.1438)
//
// «La cuenta pertenece a la persona. La identidad digital pertenece al club.
//  La validación institucional corresponde al distrito.»
//
// Este módulo no toca la base ni la red: decide estados, permisos, vigencias,
// la configuración por distrito, el comparador de versiones y qué se muestra a
// quién. Lo usan el controlador (`clubSelfServiceController.js`), las pruebas
// (`npm run test:club-self-service`) y, en espejo, el navegador
// (`src/lib/clubRepresentationSpec.ts`).
//
// La IDENTIDAD es la cuenta de participante de Club Platform
// (`EventAttendeeAccount`, la de «Mis eventos»). NO hay otra tabla de
// credenciales: una REPRESENTACIÓN es sólo el vínculo autorizado entre esa
// cuenta y una ficha del Catálogo Maestro (`DistrictClubProfile`).
// ════════════════════════════════════════════════════════════════════════════

// ── Estados de una representación ──────────────────────────────────────────

export const REP_STATUS = Object.freeze({
    PENDING_VERIFICATION: 'pendiente_verificacion', // la cuenta aún no confirmó su correo (si el distrito lo exige)
    PENDING_APPROVAL: 'pendiente_aprobacion',       // espera la decisión del distrito
    AUTHORIZED: 'autorizado',
    REJECTED: 'rechazado',
    SUSPENDED: 'suspendido',
    REVOKED: 'revocado',
    EXPIRED: 'vencido',                             // DERIVADO de validUntil; también se puede guardar
});

export const REP_STATUS_LABELS = Object.freeze({
    pendiente_verificacion: 'Pendiente de verificación',
    pendiente_aprobacion: 'Pendiente de aprobación',
    autorizado: 'Autorizado',
    rechazado: 'Rechazado',
    suspendido: 'Suspendido',
    revocado: 'Revocado',
    vencido: 'Vencido',
});

/** Estados que «ocupan» el vínculo cuenta ↔ club: no puede haber dos a la vez. */
export const REP_OPEN_STATUSES = Object.freeze([
    'pendiente_verificacion', 'pendiente_aprobacion', 'autorizado', 'suspendido',
]);

export const REP_SOURCES = Object.freeze({
    formulario: 'Solicitud desde el formulario',
    panel: 'Solicitud desde Mi Club',
    invitacion: 'Invitación del distrito',
    portal_anterior: 'Cuenta del portal anterior',
    recuperacion: 'Recuperación de un registro anterior',
    admin: 'Asignada por el distrito',
});

// ── Permisos por club (nunca globales) ──────────────────────────────────────

export const REP_PERMISSIONS = Object.freeze({
    VIEW_PROFILE: 'view_profile',
    CREATE_UPDATES: 'create_updates',
    EDIT_DRAFTS: 'edit_drafts',
    MANAGE_MEDIA: 'manage_media',
    MANAGE_PROJECTS: 'manage_projects',
    MANAGE_LEADERSHIP: 'manage_leadership',
    SUBMIT_REQUESTS: 'submit_requests',
    VIEW_FEEDBACK: 'view_feedback',
    MANAGE_REPRESENTATIVES: 'manage_representatives',
});

export const REP_PERMISSION_LABELS = Object.freeze({
    view_profile: 'Consultar la información institucional',
    create_updates: 'Crear actualizaciones',
    edit_drafts: 'Editar borradores',
    manage_media: 'Gestionar fotografías',
    manage_projects: 'Gestionar proyectos',
    manage_leadership: 'Actualizar liderazgo',
    submit_requests: 'Enviar solicitudes',
    view_feedback: 'Consultar observaciones',
    manage_representatives: 'Administrar representantes',
});

export const ALL_PERMISSIONS = Object.freeze(Object.values(REP_PERMISSIONS));

/** Lo que recibe un representante aprobado si el distrito no elige otra cosa. */
export const DEFAULT_GRANT = Object.freeze(ALL_PERMISSIONS.filter(p => p !== REP_PERMISSIONS.MANAGE_REPRESENTATIVES));

/** Deja sólo permisos conocidos, sin repetir. */
export const normalizePermissions = (list, { allowed = ALL_PERMISSIONS } = {}) => {
    const set = new Set();
    for (const p of Array.isArray(list) ? list : []) {
        const k = String(p || '').trim();
        if (ALL_PERMISSIONS.includes(k) && allowed.includes(k)) set.add(k);
    }
    return ALL_PERMISSIONS.filter(p => set.has(p));
};

// ── Cargos declarados (configurables; NO otorgan privilegios) ───────────────

export const DEFAULT_POSITIONS = Object.freeze([
    { key: 'presidente', label: 'Presidente', orgs: ['rotary', 'rotaract', 'interact'] },
    { key: 'secretario', label: 'Secretario', orgs: ['rotary', 'rotaract', 'interact'] },
    { key: 'tesorero', label: 'Tesorero', orgs: ['rotary', 'rotaract', 'interact'] },
    { key: 'imagen_publica', label: 'Director de Imagen Pública', orgs: ['rotary', 'rotaract', 'interact'] },
    { key: 'membresia', label: 'Director de Membresía', orgs: ['rotary', 'rotaract', 'interact'] },
    { key: 'proyectos', label: 'Director de Proyectos', orgs: ['rotary', 'rotaract', 'interact'] },
    // En Interact, quien responde por el club ante el distrito es un adulto del club patrocinador.
    { key: 'asesor_interact', label: 'Asesor rotario del club Interact', orgs: ['interact'] },
    { key: 'representante', label: 'Representante autorizado', orgs: ['rotary', 'rotaract', 'interact'] },
    { key: 'otro', label: 'Otro', orgs: ['rotary', 'rotaract', 'interact'] },
]);

export const positionsFor = (positions, orgType = 'rotary') =>
    (Array.isArray(positions) && positions.length ? positions : DEFAULT_POSITIONS)
        .filter(p => !Array.isArray(p.orgs) || p.orgs.includes(orgType));

export const positionLabel = (key, other = '', positions = DEFAULT_POSITIONS) => {
    if (key === 'otro' && other) return String(other).slice(0, 80);
    return (positions.find(p => p.key === key) || {}).label || (key ? String(key) : 'Representante');
};

// ── Vigencia y estado efectivo ──────────────────────────────────────────────

/** 30 de junio que cierra el período rotario de `date` (el período va del 1-jul al 30-jun). */
export const rotaryPeriodEnd = (date = new Date()) => {
    const d = new Date(date);
    const y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
    return new Date(Date.UTC(y, 5, 30, 23, 59, 59));
};

export const rotaryPeriodLabel = (date = new Date()) => {
    const end = rotaryPeriodEnd(date).getUTCFullYear();
    return `${end - 1}–${end}`;
};

/** Hasta cuándo vale una autorización nueva, según la política del distrito. */
export const defaultValidUntil = (config, now = new Date()) => {
    const v = config?.representationValidity || 'rotary_period';
    if (v === 'none') return null;
    if (v === 'rotary_period') return rotaryPeriodEnd(now);
    const months = Number(v);
    if (Number.isFinite(months) && months > 0) {
        const d = new Date(now);
        d.setUTCMonth(d.getUTCMonth() + Math.min(60, Math.round(months)));
        return d;
    }
    return rotaryPeriodEnd(now);
};

/** El estado que cuenta HOY: una autorización con la vigencia cumplida está vencida. */
export const effectiveStatus = (rep, now = new Date()) => {
    if (!rep) return null;
    const s = rep.status;
    if (s === REP_STATUS.AUTHORIZED && rep.validUntil) {
        const until = new Date(rep.validUntil).getTime();
        if (Number.isFinite(until) && until < new Date(now).getTime()) return REP_STATUS.EXPIRED;
    }
    return s;
};

/** ¿Puede esta representación hacer `perm` sobre SU club? Se decide en el servidor en cada petición. */
export const canRep = (rep, perm, now = new Date()) => {
    if (!rep || effectiveStatus(rep, now) !== REP_STATUS.AUTHORIZED) return false;
    const perms = Array.isArray(rep.permissions) ? rep.permissions : [];
    return perms.includes(perm);
};

/** Días que faltan para que venza (null sin vigencia). */
export const daysToExpiry = (rep, now = new Date()) => {
    if (!rep?.validUntil) return null;
    const ms = new Date(rep.validUntil).getTime() - new Date(now).getTime();
    return Number.isFinite(ms) ? Math.ceil(ms / 86400000) : null;
};

// ── Transiciones que decide el distrito ─────────────────────────────────────

export const REP_ACTIONS = Object.freeze({
    approve: { label: 'Aprobar representación', from: ['pendiente_verificacion', 'pendiente_aprobacion', 'rechazado', 'vencido'], to: 'autorizado' },
    reject: { label: 'Rechazar representación', from: ['pendiente_verificacion', 'pendiente_aprobacion'], to: 'rechazado', needsReason: true },
    suspend: { label: 'Suspender acceso', from: ['autorizado'], to: 'suspendido', needsReason: true },
    reactivate: { label: 'Reactivar acceso', from: ['suspendido'], to: 'autorizado' },
    revoke: { label: 'Revocar acceso', from: ['pendiente_verificacion', 'pendiente_aprobacion', 'autorizado', 'suspendido', 'vencido'], to: 'revocado', needsReason: true },
    renew: { label: 'Renovar vigencia', from: ['autorizado', 'vencido'], to: 'autorizado' },
    update_permissions: { label: 'Modificar permisos', from: ['autorizado', 'suspendido', 'pendiente_aprobacion', 'pendiente_verificacion'], to: null },
});

/**
 * Valida una decisión del distrito. Devuelve `{ ok, to, error }`. La vigencia
 * cuenta: «vencido» se calcula, no hace falta que alguien lo haya guardado.
 */
export const planRepAction = (rep, action, { reason = '', now = new Date() } = {}) => {
    const def = REP_ACTIONS[action];
    if (!def) return { ok: false, error: 'Acción desconocida.' };
    const current = effectiveStatus(rep, now);
    if (!def.from.includes(current)) {
        return { ok: false, error: `No se puede «${def.label.toLowerCase()}» una representación en estado «${REP_STATUS_LABELS[current] || current}».` };
    }
    if (def.needsReason && String(reason || '').trim().length < 3) {
        return { ok: false, error: 'Escribe el motivo: lo verá la persona afectada.' };
    }
    return { ok: true, from: current, to: def.to || rep.status };
};

// ── Configuración por distrito: «Autogestión del Directorio de Clubes» ───────

export const DEFAULT_SELF_SERVICE_CONFIG = Object.freeze({
    enabled: false,                       // se habilita POR DISTRITO (piloto por entorno, ver isPilotDistrict)
    allowAccountCreation: true,
    integratedLogin: true,
    authMode: 'optional',                 // 'optional' | 'required' (antes del envío) | 'off'
    requireEmailVerification: false,
    requireRepresentativeApproval: true,  // nunca se otorgan permisos sin decisión del distrito
    allowMultipleRepresentatives: true,
    maxRepresentativesPerClub: 8,
    historicalRecovery: true,
    autosave: true,
    notifications: true,
    representationValidity: 'rotary_period', // 'rotary_period' | 'none' | número de meses
    renewalReminderDays: 30,
    availablePermissions: ALL_PERMISSIONS,
    defaultPermissions: DEFAULT_GRANT,
    positions: DEFAULT_POSITIONS,
});

const bool = (v, d) => (typeof v === 'boolean' ? v : d);

/** Valida y completa una configuración guardada o enviada por el panel. */
export const normalizeSelfServiceConfig = (raw = {}, { enabledDefault = false } = {}) => {
    const r = raw && typeof raw === 'object' ? raw : {};
    const d = DEFAULT_SELF_SERVICE_CONFIG;
    const authMode = ['optional', 'required', 'off'].includes(r.authMode) ? r.authMode : d.authMode;
    const validity = r.representationValidity === 'none' || r.representationValidity === 'rotary_period'
        ? r.representationValidity
        : (Number.isFinite(Number(r.representationValidity)) && Number(r.representationValidity) > 0
            ? Math.min(60, Math.round(Number(r.representationValidity)))
            : d.representationValidity);
    const availablePermissions = normalizePermissions(r.availablePermissions ?? d.availablePermissions);
    const positions = Array.isArray(r.positions) && r.positions.length
        ? r.positions
            .map(p => ({
                key: String(p?.key || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40),
                label: String(p?.label || '').trim().slice(0, 80),
                orgs: Array.isArray(p?.orgs) ? p.orgs.filter(o => ['rotary', 'rotaract', 'interact'].includes(o)) : ['rotary', 'rotaract', 'interact'],
            }))
            .filter(p => p.key && p.label)
            .slice(0, 30)
        : d.positions;
    // «Otro» siempre existe: nadie queda sin poder declarar su cargo.
    if (!positions.some(p => p.key === 'otro')) positions.push({ key: 'otro', label: 'Otro', orgs: ['rotary', 'rotaract', 'interact'] });
    return {
        enabled: bool(r.enabled, enabledDefault),
        allowAccountCreation: bool(r.allowAccountCreation, d.allowAccountCreation),
        integratedLogin: bool(r.integratedLogin, d.integratedLogin),
        authMode,
        requireEmailVerification: bool(r.requireEmailVerification, d.requireEmailVerification),
        // La aprobación del distrito NO se puede apagar: es la regla central
        // («seleccionar un club no otorga permisos»). Se guarda el valor para
        // que el panel lo muestre fijo.
        requireRepresentativeApproval: true,
        allowMultipleRepresentatives: bool(r.allowMultipleRepresentatives, d.allowMultipleRepresentatives),
        maxRepresentativesPerClub: Math.max(1, Math.min(50, Math.round(Number(r.maxRepresentativesPerClub) || d.maxRepresentativesPerClub))),
        historicalRecovery: bool(r.historicalRecovery, d.historicalRecovery),
        autosave: bool(r.autosave, d.autosave),
        notifications: bool(r.notifications, d.notifications),
        representationValidity: validity,
        renewalReminderDays: Math.max(0, Math.min(120, Math.round(Number(r.renewalReminderDays ?? d.renewalReminderDays) || 0))),
        availablePermissions,
        defaultPermissions: normalizePermissions(r.defaultPermissions ?? d.defaultPermissions, { allowed: availablePermissions }),
        positions,
    };
};

/**
 * Piloto por ENTORNO, no por código: `CLUB_SELF_SERVICE_PILOT_DISTRICTS`
 * («4281» si no se define). Un distrito con configuración guardada manda sobre
 * esto; otro distrito se habilita guardando su configuración, sin desplegar.
 */
export const pilotDistricts = (env = process.env) =>
    String(env.CLUB_SELF_SERVICE_PILOT_DISTRICTS ?? '4281')
        .split(',').map(s => Number(String(s).trim())).filter(n => Number.isInteger(n) && n > 0);

export const isPilotDistrict = (districtNumber, env = process.env) =>
    pilotDistricts(env).includes(Number(districtNumber));

// ── Direcciones de retorno (contra redirecciones abiertas) ───────────────────

const RETURN_PREFIXES = ['/clubes/registro', '/clubes/actualizar', '/mi-inscripcion'];

/** Sólo rutas internas conocidas; cualquier otra cosa vuelve al panel. */
export const safeReturnPath = (path, fallback = '/mi-inscripcion?seccion=mi-club') => {
    const p = String(path || '').trim();
    if (!p || p.length > 500) return fallback;
    if (!p.startsWith('/') || p.startsWith('//') || p.includes('\\') || /[\u0000-\u001f]/.test(p)) return fallback;
    if (/^\/[^/]*:/.test(p)) return fallback;
    const pathname = p.split(/[?#]/)[0];
    return RETURN_PREFIXES.some(pre => pathname === pre || pathname.startsWith(`${pre}/`)) ? p : fallback;
};

// ── Borradores y solicitudes vistos por su autor ─────────────────────────────

export const SUBMISSION_STATUS_LABELS = Object.freeze({
    borrador: 'Borrador',
    recibida: 'Recibida',
    en_revision: 'En revisión',
    correcciones_solicitadas: 'Correcciones solicitadas',
    aprobada: 'Aprobada y publicada',
    rechazada: 'Rechazada',
});

/** Avance del formulario de 6 pasos (el paso alcanzado). */
export const draftProgress = (stepReached, totalSteps = 6) => {
    const s = Math.max(0, Math.min(totalSteps, Number(stepReached) || 0));
    return Math.round((s / totalSteps) * 100);
};

/** ¿Puede su autor volver a editar esta solicitud? */
export const ownerCanEdit = (status) => status === 'borrador' || status === 'correcciones_solicitadas';

/** Lista CERRADA de lo que el representante ve de una solicitud: nada interno. */
export const ownerSubmissionView = (s) => ({
    id: s.id,
    trackingNumber: String(s.trackingNumber || '').startsWith('BORR-') ? null : s.trackingNumber,
    clubName: s.clubName,
    profileId: s.profileId || null,
    submissionType: s.submissionType,
    status: s.status,
    statusLabel: SUBMISSION_STATUS_LABELS[s.status] || s.status,
    stepReached: Number(s.stepReached) || 1,
    progress: draftProgress(s.stepReached),
    // Las observaciones al club SÍ son para el club; el historial interno no.
    feedback: ['correcciones_solicitadas', 'rechazada', 'aprobada'].includes(s.status) ? (s.adminFeedback || null) : null,
    canEdit: ownerCanEdit(s.status),
    draftToken: ownerCanEdit(s.status) ? (s.draftToken || null) : null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    reviewedAt: s.reviewedAt || null,
    claimedVia: s.claimedVia || null,
});

/** Correo enmascarado para avisar a dónde se mandó un enlace sin revelarlo. */
export const maskEmail = (email) => {
    const [user, host] = String(email || '').split('@');
    if (!user || !host) return '';
    const u = user.length <= 2 ? `${user[0] || ''}*` : `${user.slice(0, 2)}${'*'.repeat(Math.min(6, user.length - 2))}`;
    const [dom, ...tld] = host.split('.');
    return `${u}@${(dom || '').slice(0, 1)}${'*'.repeat(Math.max(1, Math.min(6, (dom || '').length - 1)))}.${tld.join('.')}`;
};

// ── Comparador de versiones (publicada ↔ solicitada) ─────────────────────────

export const DIFF_SECTIONS = Object.freeze({
    contacto: 'Información de contacto',
    identidad: 'Identidad institucional',
    liderazgo: 'Liderazgo y membresía',
    proyectos: 'Proyectos y actividades',
    multimedia: 'Galería multimedia',
});

export const DIFF_FIELDS = Object.freeze([
    ['officialName', 'Nombre oficial', 'identidad'],
    ['shortName', 'Nombre corto', 'identidad'],
    ['city', 'Ciudad', 'contacto'],
    ['state', 'Departamento', 'contacto'],
    ['sponsorClubName', 'Club patrocinador', 'identidad'],
    ['contactEmail', 'Correo institucional', 'contacto'],
    ['contactPhone', 'Teléfono / WhatsApp', 'contacto'],
    ['meetingAddress', 'Lugar de reunión', 'contacto'],
    ['meetingSchedule', 'Día y hora de sesión', 'contacto'],
    ['websiteUrl', 'Sitio web', 'contacto'],
    ['foundationYear', 'Año de fundación', 'identidad'],
    ['motto', 'Lema', 'identidad'],
    ['description', 'Descripción', 'identidad'],
    ['history', 'Historia', 'identidad'],
    ['mission', 'Misión', 'identidad'],
    ['vision', 'Visión', 'identidad'],
    ['currentPresident', 'Presidente', 'liderazgo'],
    ['rotaryPeriod', 'Período rotario', 'liderazgo'],
    ['memberCount', 'Número de socios', 'liderazgo'],
    ['joinInfo', 'Cómo unirse', 'liderazgo'],
    ['logoUrl', 'Logotipo', 'multimedia'],
    ['coverImageUrl', 'Imagen de portada', 'multimedia'],
]);

const SOCIAL_LABELS = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube / TikTok', tiktok: 'TikTok', linkedin: 'LinkedIn', x: 'X', twitter: 'X' };

const asText = (v) => (v === null || v === undefined ? '' : String(v).trim());
const asArray = (v) => {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') { try { const j = JSON.parse(v); return Array.isArray(j) ? j : []; } catch { return []; } }
    return [];
};
const asObject = (v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    if (typeof v === 'string') { try { const j = JSON.parse(v); return j && typeof j === 'object' ? j : {}; } catch { return {}; } }
    return {};
};
const short = (v, n = 160) => { const s = asText(v); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

/**
 * Qué cambia entre la versión PUBLICADA del perfil y la SOLICITADA.
 *
 * Igual que la aprobación (que hace `COALESCE`), un campo vacío en la
 * solicitud NO borra el publicado: se informa como «sin cambio». Así el
 * comparador dice exactamente lo que va a pasar al aprobar.
 *
 * @returns {{ changes: Array, summary: Object, counts: Object }}
 */
export const diffClubVersions = (published = {}, proposed = {}) => {
    const pub = published || {};
    const prop = proposed || {};
    const changes = [];
    const push = (c) => changes.push(c);

    for (const [field, label, section] of DIFF_FIELDS) {
        const before = asText(pub[field]);
        const after = asText(prop[field]);
        if (!after) continue;                         // vacío en la solicitud = se conserva lo publicado
        if (before === after) continue;
        // Años y números escritos distinto («1927» vs 1927) no son un cambio.
        if (/^\d+$/.test(before) && /^\d+$/.test(after) && Number(before) === Number(after)) continue;
        const kind = before ? 'modified' : 'added';
        const isMedia = field === 'logoUrl' || field === 'coverImageUrl';
        push({ field, label, section, kind: isMedia && before ? 'replaced' : kind, before: isMedia ? before : short(before, 400), after: isMedia ? after : short(after, 400), media: isMedia });
    }

    // Áreas de servicio (lista de textos)
    const aBefore = asArray(pub.serviceAreas).map(asText).filter(Boolean);
    const aAfter = asArray(prop.serviceAreas).map(asText).filter(Boolean);
    if (Array.isArray(prop.serviceAreas) && aAfter.length) {
        for (const a of aAfter.filter(x => !aBefore.includes(x))) push({ field: 'serviceAreas', label: 'Área de servicio', section: 'identidad', kind: 'added', before: '', after: a });
        for (const a of aBefore.filter(x => !aAfter.includes(x))) push({ field: 'serviceAreas', label: 'Área de servicio', section: 'identidad', kind: 'removed', before: a, after: '' });
    }

    // Redes sociales (por red)
    const sBefore = asObject(pub.socialMedia);
    const sAfter = asObject(prop.socialMedia);
    for (const key of new Set([...Object.keys(sBefore), ...Object.keys(sAfter)])) {
        const b = asText(sBefore[key]); const a = asText(sAfter[key]);
        if (!a || a === b) continue;
        push({ field: `socialMedia.${key}`, label: SOCIAL_LABELS[key] || key, section: 'contacto', kind: b ? 'modified' : 'added', before: b, after: a });
    }

    // Junta directiva (por nombre + cargo)
    const boardKey = (m) => `${asText(m?.name).toLowerCase()}|${asText(m?.role || m?.position).toLowerCase()}`;
    const bBefore = asArray(pub.boardMembers); const bAfter = asArray(prop.boardMembers);
    if (Array.isArray(prop.boardMembers) && bAfter.length) {
        const kb = new Set(bBefore.map(boardKey)); const ka = new Set(bAfter.map(boardKey));
        for (const m of bAfter.filter(x => !kb.has(boardKey(x)))) push({ field: 'boardMembers', label: 'Junta directiva', section: 'liderazgo', kind: 'added', before: '', after: [m?.name, m?.role || m?.position].filter(Boolean).join(' — ') });
        for (const m of bBefore.filter(x => !ka.has(boardKey(x)))) push({ field: 'boardMembers', label: 'Junta directiva', section: 'liderazgo', kind: 'removed', before: [m?.name, m?.role || m?.position].filter(Boolean).join(' — '), after: '' });
    }

    // Proyectos (por título)
    const projKey = (p) => asText(p?.title || p?.name).toLowerCase();
    const pBefore = asArray(pub.featuredProjects); const pAfter = asArray(prop.featuredProjects);
    if (Array.isArray(prop.featuredProjects) && pAfter.length) {
        const byTitle = new Map(pBefore.map(p => [projKey(p), p]));
        const kAfter = new Set(pAfter.map(projKey));
        for (const p of pAfter) {
            const prev = byTitle.get(projKey(p));
            if (!prev) push({ field: 'featuredProjects', label: 'Proyecto', section: 'proyectos', kind: 'added', before: '', after: asText(p?.title || p?.name) });
            else if (JSON.stringify(prev) !== JSON.stringify(p)) push({ field: 'featuredProjects', label: 'Proyecto', section: 'proyectos', kind: 'modified', before: asText(prev?.title || prev?.name), after: asText(p?.title || p?.name) });
        }
        for (const p of pBefore.filter(x => !kAfter.has(projKey(x)))) push({ field: 'featuredProjects', label: 'Proyecto', section: 'proyectos', kind: 'removed', before: asText(p?.title || p?.name), after: '' });
    }

    // Galería (por URL)
    const url = (g) => asText(typeof g === 'string' ? g : g?.url);
    const gBefore = asArray(pub.gallery).map(url).filter(Boolean);
    const gAfter = asArray(prop.gallery).map(url).filter(Boolean);
    if (Array.isArray(prop.gallery) && gAfter.length) {
        for (const g of gAfter.filter(x => !gBefore.includes(x))) push({ field: 'gallery', label: 'Fotografía de la galería', section: 'multimedia', kind: 'added', before: '', after: g, media: true });
        for (const g of gBefore.filter(x => !gAfter.includes(x))) push({ field: 'gallery', label: 'Fotografía de la galería', section: 'multimedia', kind: 'removed', before: g, after: '', media: true });
    }

    const counts = { added: 0, modified: 0, removed: 0, replaced: 0 };
    const summary = {};
    for (const c of changes) {
        counts[c.kind] = (counts[c.kind] || 0) + 1;
        summary[c.section] = (summary[c.section] || 0) + 1;
    }
    return { changes, counts, summary, total: changes.length };
};

/**
 * ¿La solicitud se preparó sobre una versión publicada que ya cambió?
 * `baseAt` = cuándo se tomó la versión publicada al abrir el borrador.
 */
export const staleBase = (baseAt, profileUpdatedAt) => {
    if (!baseAt || !profileUpdatedAt) return false;
    const b = new Date(baseAt).getTime(); const p = new Date(profileUpdatedAt).getTime();
    return Number.isFinite(b) && Number.isFinite(p) && p > b + 1000;
};

// ── Indicadores (sin inventar) ──────────────────────────────────────────────

/**
 * Indicadores del embudo de activación. Cuenta CLUBES distintos, no filas:
 * tres representantes de un club son UN club con representantes.
 */
export const selfServiceIndicators = ({ profiles = [], representations = [], submissions = [], now = new Date() } = {}) => {
    const ids = new Set(profiles.map(p => p.id));
    const clubsWithAuthorized = new Set();
    const clubsWithAccount = new Set();
    const usersLinked = new Set();
    let pending = 0; let active = 0;
    for (const r of representations) {
        if (!ids.has(r.profileId)) continue;
        const st = effectiveStatus(r, now);
        if (r.accountId && REP_OPEN_STATUSES.includes(st)) { clubsWithAccount.add(r.profileId); usersLinked.add(r.accountId); }
        if (st === 'autorizado') { clubsWithAuthorized.add(r.profileId); active += 1; }
        if (st === 'pendiente_aprobacion' || st === 'pendiente_verificacion') pending += 1;
    }
    const clubsWithDrafts = new Set(); const clubsWithPending = new Set(); let recovered = 0;
    for (const s of submissions) {
        if (s.profileId && ids.has(s.profileId)) {
            if (s.status === 'borrador') clubsWithDrafts.add(s.profileId);
            if (['recibida', 'en_revision', 'correcciones_solicitadas'].includes(s.status)) clubsWithPending.add(s.profileId);
        }
        if (s.claimedVia) recovered += 1;
    }
    const yearAgo = new Date(now).getTime() - 365 * 86400000;
    const approved = profiles.filter(p => p.publishedBy || p.profileCompleted).length;
    const outdated = profiles.filter(p => {
        const t = new Date(p.updatedAt || 0).getTime();
        return !Number.isFinite(t) || t < yearAgo;
    }).length;
    const totalClubs = profiles.length;
    return {
        totalClubs,
        clubsWithAuthorized: clubsWithAuthorized.size,
        clubsWithoutAuthorized: totalClubs - clubsWithAuthorized.size,
        clubsWithAccount: clubsWithAccount.size,
        usersLinked: usersLinked.size,
        pendingRepresentations: pending,
        activeRepresentations: active,
        recoveredSubmissions: recovered,
        clubsWithDrafts: clubsWithDrafts.size,
        clubsWithPendingUpdates: clubsWithPending.size,
        clubsWithApprovedInfo: approved,
        clubsOutdated: outdated,
    };
};

export default {
    REP_STATUS, REP_STATUS_LABELS, REP_OPEN_STATUSES, REP_SOURCES, REP_PERMISSIONS, REP_PERMISSION_LABELS,
    ALL_PERMISSIONS, DEFAULT_GRANT, normalizePermissions, DEFAULT_POSITIONS, positionsFor, positionLabel,
    rotaryPeriodEnd, rotaryPeriodLabel, defaultValidUntil, effectiveStatus, canRep, daysToExpiry,
    REP_ACTIONS, planRepAction, DEFAULT_SELF_SERVICE_CONFIG, normalizeSelfServiceConfig, pilotDistricts,
    isPilotDistrict, safeReturnPath, SUBMISSION_STATUS_LABELS, draftProgress, ownerCanEdit, ownerSubmissionView,
    maskEmail, DIFF_SECTIONS, DIFF_FIELDS, diffClubVersions, staleBase, selfServiceIndicators,
};
