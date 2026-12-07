// ════════════════════════════════════════════════════════════════════
// La IDENTIDAD INSTITUCIONAL del sitio de origen — v4.1440.0 (logotipos: v4.1441.0)
//
// ¿En nombre de quién sale una comunicación de identidad (recuperar la
// contraseña)? Del sitio donde la persona la pidió: si la pidió en
// rotary4281.org, el correo es de «Rotary Distrito 4281», con su logotipo, su
// color y un enlace a SU dominio.
//
// ⚠️ EL ENCABEZADO NO DECIDE NADA. `Origin`/`Referer` (o el `Host`) los escribe
// el cliente: aquí sólo sirven de CLAVE para buscar un sitio REGISTRADO en la
// base. El dominio del enlace sale de la FILA encontrada, nunca del
// encabezado; un encabezado que no casa con ningún sitio cae en la identidad
// de la plataforma (app.clubplatform.org). Así nadie puede hacer que el
// enlace del correo apunte a un dominio ajeno escribiendo un `Origin`.
//
// Multitenant: nada está escrito para el 4281. Un Distrito se reconoce por
// `District.domain`; un club por `Club.domain` o por su subdominio de
// clubplatform.org. Los textos opcionales (correo de soporte, política de
// privacidad, nombre institucional) salen de `Setting` del sitio.
// ════════════════════════════════════════════════════════════════════
import db from './db.js';
import { canonicalDomain } from './domains.js';
import { normDomainSql } from './siteDomainGuard.js';

export const PLATFORM_IDENTITY = Object.freeze({
    kind: 'platform',
    id: null,
    siteName: 'Club Platform',
    domain: 'app.clubplatform.org',
    baseUrl: 'https://app.clubplatform.org',
    logoUrl: null,
    primaryColor: '#17458F',
    supportEmail: null,
    privacyUrl: null,
});

const PLATFORM_HOSTS = /^(app\.)?clubplatform\.org$|\.vercel\.app$|^localhost$|^127\.0\.0\.1$/;
const HEX = /^#[0-9a-f]{6}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** El host que el navegador dice estar visitando (sólo como clave de búsqueda). */
export const requestHost = (req) => {
    const h = req?.headers || {};
    const raw = h.origin || h.referer || h['x-forwarded-host'] || h.host || '';
    return canonicalDomain(raw);
};

/** «Distrito 4281» → «Rotary Distrito 4281»; un nombre que ya dice Rotary se deja. */
export const institutionalName = (name, { district = false, number = null } = {}) => {
    const base = String(name || '').trim() || (district && number ? `Distrito ${number}` : '');
    if (!base) return PLATFORM_IDENTITY.siteName;
    if (!district) return base;
    return /rotary|rotario/i.test(base) ? base : `Rotary ${base}`;
};

const safeUrl = (u) => {
    const s = String(u || '').trim();
    return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : null;
};
// Los clientes de correo no dibujan SVG ni rutas relativas. v4.1441: hasta
// aquí un logotipo así dejaba el correo SIN logotipo (y en el Distrito se
// miraba sólo `District.logo`, que puede ser SVG, aunque el sitio tuviera uno
// bueno). Ahora se prueban los logotipos guardados del sitio en orden; si
// ninguno sirve tal cual, el servidor lo entrega convertido a PNG en
// `/api/auth/email-logo/:kind/:id` (sharp lee SVG). Nunca un logo escrito
// a mano para un sitio.
const isSvg = (u) => /\.svg(\?|#|$)/i.test(String(u || '')) || /^data:image\/svg/i.test(String(u || ''));
const directEmailLogo = (u) => {
    const s = safeUrl(u);
    return s && !isSvg(s) ? s : null;
};
export const PUBLIC_API_BASE = (process.env.EMAIL_ASSETS_BASE_URL || 'https://app.clubplatform.org').replace(/\/+$/, '');
export const emailLogoEndpoint = (kind, id) => `${PUBLIC_API_BASE}/api/auth/email-logo/${kind}/${encodeURIComponent(id)}.png`;
/** El logotipo que el correo puede dibujar: el primero que sirve tal cual o,
 *  si sólo hay SVG / http / rutas relativas, el PNG que produce el servidor. */
export const pickEmailLogo = (candidates, { kind, id } = {}) => {
    const list = (candidates || []).map(x => String(x || '').trim()).filter(Boolean);
    for (const c of list) { const ok = directEmailLogo(c); if (ok) return ok; }
    return list.length && kind && id ? emailLogoEndpoint(kind, id) : null;
};
const colorOf = (colors) => {
    const c = colors && typeof colors === 'object' ? colors.primary : null;
    return HEX.test(String(c || '')) ? c : PLATFORM_IDENTITY.primaryColor;
};

const settingsOf = async (clubId) => {
    if (!clubId) return {};
    const { rows } = await db.query(
        `SELECT key, value FROM "Setting" WHERE "clubId" = $1
            AND key IN ('contact_email','support_email','privacy_policy_url','institutional_name')`,
        [clubId]).catch(() => ({ rows: [] }));
    return Object.fromEntries(rows.map(r => [r.key, r.value]));
};

const cache = new Map();
const TTL_MS = 5 * 60 * 1000;

/**
 * La identidad del sitio de origen, resuelta contra la base.
 * @returns {Promise<typeof PLATFORM_IDENTITY>}
 */
export async function resolveSiteIdentity(req, { now = Date.now() } = {}) {
    const host = requestHost(req);
    if (!host || PLATFORM_HOSTS.test(host)) {
        // En desarrollo local el enlace vuelve al servidor de desarrollo.
        if (process.env.NODE_ENV !== 'production' && /^(localhost|127\.0\.0\.1)$/.test(host)) {
            const origin = String(req?.headers?.origin || '').replace(/\/+$/, '');
            if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return { ...PLATFORM_IDENTITY, baseUrl: origin };
        }
        return PLATFORM_IDENTITY;
    }
    const hit = cache.get(host);
    if (hit && now - hit.at < TTL_MS) return hit.value;
    const value = await lookup(host).catch((e) => {
        console.error('[site-identity] no pude resolver', host, e?.message);
        return PLATFORM_IDENTITY;
    });
    cache.set(host, { at: now, value });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return value;
}

export const clearSiteIdentityCache = () => { cache.clear(); platformLogoCache = null; };

async function lookup(host) {
    // 1) Un Distrito con ese dominio: su sitio es el del Distrito.
    const d = (await db.query(
        `SELECT id, number, name, domain, logo, colors FROM "District" WHERE ${normDomainSql('domain')} = $1 LIMIT 1`,
        [host])).rows[0];
    if (d) {
        // `to_jsonb`: no todas las instalaciones tienen las mismas columnas en
        // "Club" (p. ej. `colors`); se lee lo que haya.
        const site = (await db.query(
            `SELECT to_jsonb(c) AS j FROM "Club" c
              WHERE c."districtId" = $1 AND (c.type = 'district' OR c.category = 'district')
              ORDER BY c."createdAt" ASC LIMIT 1`, [d.id]).catch(() => ({ rows: [] }))).rows[0]?.j;
        const s = await settingsOf(site?.id);
        return build({
            kind: 'district', id: d.id, domain: canonicalDomain(d.domain),
            siteName: s.institutional_name || institutionalName(d.name, { district: true, number: d.number }),
            // El logotipo del SITIO (el de su cabecera) primero; el de la fila
            // del Distrito, después.
            logos: [site?.logo, d.logo], logoKind: 'district', colors: d.colors || site?.colors, settings: s,
        });
    }
    // 2) Un club con ese dominio propio o, en clubplatform.org, con ese subdominio.
    const label = /\.clubplatform\.org$/.test(host) ? host.split('.')[0] : null;
    const c = (await db.query(
        `SELECT to_jsonb(c) AS j FROM "Club" c
          WHERE ${normDomainSql('c.domain')} = $1 OR ($2::text IS NOT NULL AND lower(c.subdomain) = $2)
          LIMIT 1`, [host, label])).rows[0]?.j;
    if (c) {
        const s = await settingsOf(c.id);
        const domain = canonicalDomain(c.domain) === host ? host : (label ? `${label}.clubplatform.org` : PLATFORM_IDENTITY.domain);
        return build({
            kind: 'club', id: c.id, domain,
            siteName: s.institutional_name || institutionalName(c.name),
            logos: [c.logo], logoKind: 'club', colors: c.colors, settings: s,
        });
    }
    return PLATFORM_IDENTITY;
}

function build({ kind, id, domain, siteName, logos, logoKind, colors, settings }) {
    const support = [settings.support_email, settings.contact_email].map(x => String(x || '').trim()).find(x => EMAIL.test(x)) || null;
    return {
        kind, id, siteName: String(siteName).slice(0, 120), domain,
        baseUrl: `https://${domain}`,
        logoUrl: pickEmailLogo(logos, { kind: logoKind, id }),
        primaryColor: colorOf(colors),
        supportEmail: support,
        privacyUrl: safeUrl(settings.privacy_policy_url),
    };
}

/** Los logotipos guardados de un sitio, en el orden en que se prueban. */
export async function storedLogos(kind, id) {
    if (!id) return [];
    if (kind === 'district') {
        const d = (await db.query(`SELECT logo FROM "District" WHERE id = $1 LIMIT 1`, [id])).rows[0];
        if (!d) return [];
        const site = (await db.query(
            `SELECT c.logo FROM "Club" c WHERE c."districtId" = $1 AND (c.type = 'district' OR c.category = 'district')
              ORDER BY c."createdAt" ASC LIMIT 1`, [id]).catch(() => ({ rows: [] }))).rows[0];
        return [site?.logo, d.logo].map(x => String(x || '').trim()).filter(Boolean);
    }
    if (kind === 'club') {
        const c = (await db.query(`SELECT logo FROM "Club" WHERE id = $1 LIMIT 1`, [id])).rows[0];
        return [c?.logo].map(x => String(x || '').trim()).filter(Boolean);
    }
    return [];
}

/** La dirección absoluta https de un logotipo guardado (relativo → del panel;
 *  http → https). Nunca una dirección interna. */
export const absoluteLogoUrl = (raw) => {
    let s = String(raw || '').trim();
    if (!s || /^data:/i.test(s)) return null;
    if (s.startsWith('//')) s = `https:${s}`;
    else if (s.startsWith('/')) s = `${PUBLIC_API_BASE}${s}`;
    s = s.replace(/^http:\/\//i, 'https://');
    try {
        const u = new URL(s);
        if (u.protocol !== 'https:') return null;
        const h = u.hostname.toLowerCase();
        if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^[\d.]+$/.test(h) || h.includes(':')) return null;
        return u.toString();
    } catch { return null; }
};

/** El logotipo de CLUB PLATFORM para el pie (pequeño) y para los correos de la
 *  propia plataforma: el configurado en `PlatformConfig.platform_logo` (el
 *  mismo del correo de verificación), `PLATFORM_LOGO_URL`, o el PNG oficial. */
export const PLATFORM_LOGO_FALLBACK = 'https://rotary-platform-assets.s3.us-east-1.amazonaws.com/platform/logo/1776225800089-Club_Platform_for_Rotary.png';
let platformLogoCache = null;
export async function platformEmailLogo({ now = Date.now() } = {}) {
    if (platformLogoCache && now - platformLogoCache.at < TTL_MS) return platformLogoCache.value;
    let value = PLATFORM_LOGO_FALLBACK;
    try {
        const { rows } = await db.query(`SELECT value FROM "PlatformConfig" WHERE key = 'platform_logo' LIMIT 1`);
        value = directEmailLogo(rows[0]?.value) || directEmailLogo(process.env.PLATFORM_LOGO_URL) || PLATFORM_LOGO_FALLBACK;
    } catch { /* sin la tabla, el PNG oficial */ }
    platformLogoCache = { at: now, value };
    return value;
}

/**
 * Remitente: el NOMBRE es el de la institución; la DIRECCIÓN es siempre la
 * verificada de la plataforma (no se suplanta el dominio del sitio, que no
 * tiene SPF/DKIM para nuestro proveedor).
 */
export const PLATFORM_FROM_ADDRESS = process.env.AUTH_EMAIL_FROM_ADDRESS || 'noreply@clubplatform.org';
export const senderFor = (identity) => {
    const name = String(identity?.siteName || PLATFORM_IDENTITY.siteName).replace(/["\r\n<>]/g, '').slice(0, 80);
    return `"${name}" <${PLATFORM_FROM_ADDRESS}>`;
};

export default { resolveSiteIdentity, requestHost, institutionalName, senderFor, PLATFORM_IDENTITY, clearSiteIdentityCache };
