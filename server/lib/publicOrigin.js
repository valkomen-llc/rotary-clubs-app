// ════════════════════════════════════════════════════════════════════
// EL ORIGEN PÚBLICO de un enlace que sale de la plataforma — v4.1475.0
//
// Caso real (2026-12-23): la primera campaña de un club salió con todos sus
// enlaces hacia `rotary-clubs-website-….vercel.app` y quien los pulsaba veía
// «Log in to Vercel». La cola la mueve un cron, Vercel llama al cron por la
// dirección INTERNA del despliegue, y el enlace se armaba con el encabezado
// `Host` de esa petición. Esa dirección está protegida: nadie de fuera entra,
// ni el píxel de apertura ni los clics.
//
// Regla: un enlace que recibe otra persona (correo, webhook, formulario) se
// arma con `publicOriginOf(req)`, NUNCA con `req.get('host')` a secas.
// Lo hace cumplir `scripts/test-public-origin.mjs` (en `prebuild`).
// ════════════════════════════════════════════════════════════════════
export const PLATFORM_ORIGIN = 'https://app.clubplatform.org';

const hostOf = (v) => String(v || '').split(',')[0].trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');

/** ¿Es una dirección interna de un despliegue, que un visitante no puede abrir? */
export const isInternalHost = (v) => /(^|\.)(vercel\.app|vercel\.sh|now\.sh)$/.test(hostOf(v).replace(/:\d+$/, ''));
const isLocal = (h) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h);
const isPublic = (h) => /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/.test(h) && !isInternalHost(h);

export const platformOrigin = () => {
    const h = hostOf(process.env.PUBLIC_BASE_URL);
    return isPublic(h) ? `https://${h}` : PLATFORM_ORIGIN;
};

/** Un origen ya armado, corregido si es interno, está vacío o mal escrito. */
export const safeOrigin = (origin) => {
    const h = hostOf(origin);
    if (isLocal(h)) return `${/^https:/i.test(String(origin)) ? 'https' : 'http'}://${h}`;
    return isPublic(h) ? `https://${h}` : platformOrigin();
};

/** El origen público para los enlaces que nacen de esta petición. */
export const publicOriginOf = (req) => safeOrigin(req?.headers?.['x-forwarded-host'] || req?.headers?.host || req?.get?.('host') || '');
