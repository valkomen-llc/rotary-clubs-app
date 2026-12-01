// ════════════════════════════════════════════════════════════════════
// Sesión del panel vencida — se detecta, se dice y se renueva sin perder nada
// v4.1406.0
//
// EL DEFECTO. El token del panel vence (12 h, o un día con «Mantener la sesión
// iniciada») y el panel NO se enteraba: `useAuth` escuchaba `auth:401` pero
// nadie lo emitía. La pestaña seguía mostrando el panel y cada acción fallaba
// con un mensaje críptico — el reportado fue «No se pudo subir …: no se pudo
// preparar la subida (401)» al subir fotos al Creador de Reels. Peor: si OTRA
// pestaña detectaba el vencimiento, borraba `rotary_token` y esta seguía
// mandando `Bearer null` («jwt malformed» en el registro del servidor).
//
// LO QUE HACE ESTE MÓDULO.
//  1. `installSessionExpiryWatcher` envuelve `fetch` UNA vez y mira las
//     respuestas 401 de la API de la plataforma cuyo cuerpo es el del
//     `authMiddleware` («Invalid token» / «No token provided»). Sólo esas: un
//     401 de otra causa (una contraseña equivocada al ingresar) no es una
//     sesión vencida. Y sólo con el token de la PLATAFORMA (o sin token): los
//     del portal de la Feria y del asistente al evento son otras identidades
//     con sus propias pantallas de ingreso.
//  2. Emite `rotary:session-expired` una sola vez por vencimiento.
//  3. NO cierra la sesión ni redirige: eso se llevaría lo que la persona
//     tiene en pantalla (fotos elegidas, un texto a medio escribir). Se le
//     ofrece entrar en OTRA pestaña; al hacerlo, `rotary_token` cambia y
//     `useAuth` lo toma por el evento `storage` — esta pestaña sigue donde
//     estaba, ya con sesión.
// ════════════════════════════════════════════════════════════════════

export const SESSION_EXPIRED_EVENT = 'rotary:session-expired';
const PLATFORM_TOKEN_KEY = 'rotary_token';
const OTHER_REALM_KEYS = ['feria_portal_token', 'evento_asistente_token'];

// Los cuerpos exactos con los que `authMiddleware` contesta un token ausente o
// inválido (vencido, mal formado, firma ajena). Cualquier otro 401 no cuenta.
const AUTH_FAILURE_BODIES = ['Invalid token', 'No token provided'];

let installed = false;
let notified = false;

const readToken = (key: string): string | null => {
    try { return localStorage.getItem(key); } catch { return null; }
};

/** ¿Este `Authorization` es el de la plataforma (o ninguno)? */
export const isPlatformBearer = (header: string | null | undefined, tokens: {
    platform: string | null;
    others: (string | null)[];
}): boolean => {
    const value = String(header || '').trim();
    if (!/^Bearer\b/i.test(value)) return false;
    const token = value.replace(/^Bearer\s*/i, '').trim();
    // `Bearer null` / `Bearer undefined` / vacío: el token de la plataforma se
    // borró (lo hace otra pestaña al detectar el vencimiento).
    if (!token || token === 'null' || token === 'undefined') return true;
    if (tokens.others.some(t => t && t === token)) return false;
    return Boolean(tokens.platform) ? token === tokens.platform : true;
};

/** ¿La petición va a la API de este sitio? */
export const isApiRequest = (url: string, origin: string, apiBase: string): boolean => {
    if (!url) return false;
    if (url.startsWith('/api/') || url === '/api') return true;
    if (apiBase && apiBase !== '/api' && url.startsWith(apiBase)) return true;
    try {
        const u = new URL(url, origin);
        return u.origin === origin && u.pathname.startsWith('/api/');
    } catch { return false; }
};

/** ¿El cuerpo de un 401 es el del `authMiddleware`? */
export const isAuthFailureBody = (body: unknown): boolean =>
    Boolean(body && typeof body === 'object'
        && AUTH_FAILURE_BODIES.includes(String((body as { error?: unknown }).error || '')));

const headerOf = (input: RequestInfo | URL, init?: RequestInit): string | null => {
    const fromInit = init?.headers;
    if (fromInit) {
        if (fromInit instanceof Headers) return fromInit.get('Authorization');
        if (Array.isArray(fromInit)) {
            const pair = fromInit.find(([k]) => k.toLowerCase() === 'authorization');
            return pair ? pair[1] : null;
        }
        const rec = fromInit as Record<string, string>;
        const k = Object.keys(rec).find(key => key.toLowerCase() === 'authorization');
        if (k) return rec[k];
    }
    if (typeof Request !== 'undefined' && input instanceof Request) return input.headers.get('Authorization');
    return null;
};

const urlOf = (input: RequestInfo | URL): string =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;

/** Avisa del vencimiento. Una sola vez hasta que la sesión se renueve. */
export const notifySessionExpired = () => {
    if (notified) return;
    notified = true;
    window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
};

/** Se llama al renovarse la sesión: el próximo vencimiento vuelve a avisar. */
export const resetSessionExpiryNotice = () => { notified = false; };

export const onSessionExpired = (handler: () => void) => {
    window.addEventListener(SESSION_EXPIRED_EVENT, handler);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handler);
};

/** Envuelve `fetch` una sola vez. Nunca cambia la respuesta: sólo la mira. */
export const installSessionExpiryWatcher = () => {
    if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
    installed = true;
    const original = window.fetch.bind(window);
    const apiBase = (import.meta.env.VITE_API_URL as string | undefined) || '/api';
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await original(input, init);
        try {
            if (response.status === 401
                && isApiRequest(urlOf(input), window.location.origin, apiBase)
                && isPlatformBearer(headerOf(input, init), {
                    platform: readToken(PLATFORM_TOKEN_KEY),
                    others: OTHER_REALM_KEYS.map(readToken)
                })) {
                response.clone().json()
                    .then(body => { if (isAuthFailureBody(body)) notifySessionExpired(); })
                    .catch(() => { /* sin cuerpo legible no se acusa */ });
            }
        } catch { /* mirar nunca rompe la petición */ }
        return response;
    };
};
