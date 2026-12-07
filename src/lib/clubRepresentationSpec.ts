// ════════════════════════════════════════════════════════════════════════════
// Autogestión del Directorio de Clubes — espejo del criterio en el navegador
// (v4.1438). La fuente de verdad es `server/lib/clubRepresentationSpec.js`:
// aquí sólo están los rótulos y lo que la pantalla necesita para PINTAR. Toda
// decisión de permisos se vuelve a tomar en el servidor en cada petición.
// ════════════════════════════════════════════════════════════════════════════

export type RepStatus =
    | 'pendiente_verificacion' | 'pendiente_aprobacion' | 'autorizado'
    | 'rechazado' | 'suspendido' | 'revocado' | 'vencido';

export const REP_STATUS_LABELS: Record<RepStatus, string> = {
    pendiente_verificacion: 'Pendiente de verificación',
    pendiente_aprobacion: 'Pendiente de aprobación',
    autorizado: 'Autorizado',
    rechazado: 'Rechazado',
    suspendido: 'Suspendido',
    revocado: 'Revocado',
    vencido: 'Vencido',
};

/** Clases de la insignia de cada estado (Tailwind). */
export const REP_STATUS_TONE: Record<RepStatus, string> = {
    pendiente_verificacion: 'bg-amber-50 text-amber-800 border-amber-200',
    pendiente_aprobacion: 'bg-amber-50 text-amber-800 border-amber-200',
    autorizado: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    rechazado: 'bg-red-50 text-red-700 border-red-200',
    suspendido: 'bg-orange-50 text-orange-800 border-orange-200',
    revocado: 'bg-gray-100 text-gray-600 border-gray-200',
    vencido: 'bg-gray-100 text-gray-700 border-gray-300',
};

export const REP_PERMISSION_LABELS: Record<string, string> = {
    view_profile: 'Consultar la información institucional',
    create_updates: 'Crear actualizaciones',
    edit_drafts: 'Editar borradores',
    manage_media: 'Gestionar fotografías',
    manage_projects: 'Gestionar proyectos',
    manage_leadership: 'Actualizar liderazgo',
    submit_requests: 'Enviar solicitudes',
    view_feedback: 'Consultar observaciones',
    manage_representatives: 'Administrar representantes',
};

export const ALL_PERMISSIONS = Object.keys(REP_PERMISSION_LABELS);

export const REP_SOURCE_LABELS: Record<string, string> = {
    formulario: 'Solicitud desde el formulario',
    panel: 'Solicitud desde Mi Club',
    invitacion: 'Invitación del distrito',
    portal_anterior: 'Cuenta del portal anterior',
    recuperacion: 'Recuperación de un registro anterior',
    admin: 'Asignada por el distrito',
};

export const SUBMISSION_STATUS_LABELS: Record<string, string> = {
    borrador: 'Borrador',
    recibida: 'Recibida',
    en_revision: 'En revisión',
    correcciones_solicitadas: 'Correcciones solicitadas',
    aprobada: 'Aprobada y publicada',
    rechazada: 'Rechazada',
};

export interface PositionOption { key: string; label: string; orgs?: string[] }

export const DEFAULT_POSITIONS: PositionOption[] = [
    { key: 'presidente', label: 'Presidente' },
    { key: 'secretario', label: 'Secretario' },
    { key: 'tesorero', label: 'Tesorero' },
    { key: 'imagen_publica', label: 'Director de Imagen Pública' },
    { key: 'membresia', label: 'Director de Membresía' },
    { key: 'proyectos', label: 'Director de Proyectos' },
    { key: 'asesor_interact', label: 'Asesor rotario del club Interact', orgs: ['interact'] },
    { key: 'representante', label: 'Representante autorizado' },
    { key: 'otro', label: 'Otro' },
];

export const positionsFor = (positions: PositionOption[] | undefined, orgType = 'rotary'): PositionOption[] =>
    (positions && positions.length ? positions : DEFAULT_POSITIONS)
        .filter(p => !Array.isArray(p.orgs) || p.orgs.includes(orgType));

export const positionLabel = (key: string, other = '', positions: PositionOption[] = DEFAULT_POSITIONS): string => {
    if (key === 'otro' && other) return other.slice(0, 80);
    return positions.find(p => p.key === key)?.label || key || 'Representante';
};

/** Configuración pública de la autogestión de un distrito. */
export interface SelfServicePublicConfig {
    enabled: boolean;
    authMode: 'optional' | 'required' | 'off';
    allowAccountCreation: boolean;
    integratedLogin: boolean;
    requireEmailVerification: boolean;
    historicalRecovery: boolean;
    autosave: boolean;
    positions: PositionOption[];
}

export const MI_CLUB_PATH = '/mi-inscripcion?seccion=mi-club';

/** Sólo rutas internas conocidas (contra redirecciones abiertas). */
export const safeReturnPath = (path?: string | null, fallback = MI_CLUB_PATH): string => {
    const p = String(path || '').trim();
    if (!p || p.length > 500) return fallback;
    if (!p.startsWith('/') || p.startsWith('//') || p.includes('\\') || /[\u0000-\u001f]/.test(p)) return fallback;
    if (/^\/[^/]*:/.test(p)) return fallback;
    const pathname = p.split(/[?#]/)[0];
    return ['/clubes/registro', '/clubes/actualizar', '/mi-inscripcion']
        .some(pre => pathname === pre || pathname.startsWith(`${pre}/`)) ? p : fallback;
};

/** Validación de la contraseña de una cuenta nueva (la misma del servidor). */
export const passwordProblem = (password: string): string | null => {
    if (password.length < 8) return 'Mínimo 8 caracteres.';
    if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(password) || !/\d/.test(password)) return 'Usa letras y números.';
    return null;
};
