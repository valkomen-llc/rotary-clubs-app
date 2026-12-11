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
//
// v4.1443 — EL AVISO SALÍA AL ENTRAR A CUALQUIER SITIO. Tres falsos positivos:
//  a) Un visitante SIN sesión en un sitio público: componentes públicos mandan
//     `Bearer null`, y eso se tomaba por «otra pestaña borró el token».
//     Ahora `Bearer null` sólo cuenta si ESTA pestaña tuvo sesión.
//  b) Un token viejo guardado: la comprobación de arranque de `useAuth`
//     recibe 401 y cierra la sesión en silencio — y el vigilante avisaba
//     además. Esa comprobación va marcada (`SESSION_PROBE_HEADER`) y se ignora.
//  c) Fuera del panel no hay trabajo que conservar: sólo se avisa en `/admin`.
// ════════════════════════════════════════════════════════════════════

export const SESSION_EXPIRED_EVENT = 'rotary:session-expired';
const PLATFORM_TOKEN_KEY = 'rotary_token';
const OTHER_REALM_KEYS = ['feria_portal_token', 'evento_asistente_token'];

// Los cuerpos exactos con los que `authMiddleware` contesta un token ausente o
// inválido (vencido, mal formado, firma ajena). Cualquier otro 401 no cuenta.
const AUTH_FAILURE_BODIES = ['Invalid token', 'No token provided'];

/** Cabecera de la comprobación de arranque de `useAuth`: su 401 no se avisa. */
export const SESSION_PROBE_HEADER = 'X-Session-Probe';

let installed = false;
let notified = false;
// ¿Esta pestaña tuvo sesión de la plataforma? Sin eso, `Bearer null` es un
// visitante, no una sesión que venció.
let hadSession = false;

const readToken = (key: string): string | null => {
    try { return localStorage.getItem(key); } catch { return null; }
};

/** ¿Este `Authorization` es el de la plataforma (o ninguno)? */
export const isPlatformBearer = (header: string | null | undefined, tokens: {
    platform: string | null;
    others: (string | null)[];
    hadSession?: boolean;
}): boolean => {
    const value = String(header || '').trim();
    if (!/^Bearer\b/i.test(value)) return false;
    const token = value.replace(/^Bearer\s*/i, '').trim();
    // `Bearer null` / `Bearer undefined` / vacío: el token de la plataforma se
    // borró (lo hace otra pestaña al detectar el vencimiento). Sólo cuenta si
    // esta pestaña TUVO sesión: si no, es un visitante (v4.1443).
    if (!token || token === 'null' || token === 'undefined') return tokens.hadSession === true;
    if (tokens.others.some(t => t && t === token)) return false;
    return Boolean(tokens.platform) ? token === tokens.platform : tokens.hadSession === true;
};

/** ¿La pantalla es del panel? Fuera de él no hay trabajo que conservar. */
export const isPanelPath = (pathname: string | null | undefined): boolean =>
    /^\/admin(\/|$)/.test(String(pathname || ''));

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

const headerOf = (input: RequestInfo | URL, init?: RequestInit, name = 'Authorization'): string | null => {
    const lower = name.toLowerCase();
    const fromInit = init?.headers;
    if (fromInit) {
        if (typeof Headers !== 'undefined' && fromInit instanceof Headers) return fromInit.get(name);
        if (Array.isArray(fromInit)) {
            const pair = fromInit.find(([k]) => k.toLowerCase() === lower);
            return pair ? pair[1] : null;
        }
        const rec = fromInit as Record<string, string>;
        const k = Object.keys(rec).find(key => key.toLowerCase() === lower);
        if (k) return rec[k];
    }
    if (typeof Request !== 'undefined' && input instanceof Request) return input.headers.get(name);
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
export const resetSessionExpiryNotice = () => { notified = false; hadSession = true; };

/** La sesión se cerró a propósito (o la comprobación de arranque la descartó):
 *  desde aquí `Bearer null` vuelve a ser un visitante. */
export const clearSessionExpiryState = () => { hadSession = false; };

export const onSessionExpired = (handler: () => void) => {
    window.addEventListener(SESSION_EXPIRED_EVENT, handler);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handler);
};

/** Envuelve `fetch` una sola vez. Nunca cambia la respuesta: sólo la mira. */
export const installSessionExpiryWatcher = () => {
    if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
    installed = true;
    hadSession = Boolean(readToken(PLATFORM_TOKEN_KEY));
    const original = window.fetch.bind(window);
    const apiBase = (import.meta.env.VITE_API_URL as string | undefined) || '/api';
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await original(input, init);
        try {
            if (response.status === 401
                && isPanelPath(window.location.pathname)
                && !headerOf(input, init, SESSION_PROBE_HEADER)
                && isApiRequest(urlOf(input), window.location.origin, apiBase)
                && isPlatformBearer(headerOf(input, init), {
                    platform: readToken(PLATFORM_TOKEN_KEY),
                    others: OTHER_REALM_KEYS.map(readToken),
                    hadSession
                })) {
                response.clone().json()
                    .then(body => { if (isAuthFailureBody(body)) notifySessionExpired(); })
                    .catch(() => { /* sin cuerpo legible no se acusa */ });
            }
        } catch { /* mirar nunca rompe la petición */ }
        return response;
    };
};
