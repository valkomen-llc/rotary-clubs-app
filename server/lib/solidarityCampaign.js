// ════════════════════════════════════════════════════════════════════════════
// «Rotario ayuda a Rotario» — lo que el SERVIDOR necesita saber (v4.1387)
//
// Espejo mínimo de `src/lib/solidarityCampaign.ts`. La página se pinta en el
// navegador; acá sólo vive lo que tiene que resolverse ANTES de mandar el HTML:
//
//   - si la dirección existe en este sitio (sólo en el del Distrito 4281),
//   - si está publicada (en borrador responde 404 y no se indexa),
//   - y su tarjeta social, porque los rastreadores de WhatsApp, Facebook y
//     LinkedIn no ejecutan JavaScript (regla de `seoServe.js`).
//
// El contenido es del CMS de siempre: `ContentSection`, página
// `rotario-ayuda-a-rotario`. Esto corre delante de cada visita a esa dirección
// y en el sitemap: una consulta, con caché corta, y ante cualquier fallo se
// degrada a «no publicada» — nunca rompe la página.
// ════════════════════════════════════════════════════════════════════════════

import db from './db.js';

console.log('[solidarity] v4.1394.0 — «Rotario ayuda a Rotario»: la página sólo existe en el sitio del Distrito 4281, publicada; tarjeta social y sitemap en el servidor.');

export const SOLIDARITY_PAGE = 'rotario-ayuda-a-rotario';
export const SOLIDARITY_PATH = '/rotario-ayuda-a-rotario';
export const SOLIDARITY_DISTRICT = '4281';
export const SOLIDARITY_OG_IMAGE = '/images/rotario-ayuda-a-rotario-og.jpg';

// Los metadatos de fábrica. Tienen que decir LO MISMO que `SOLIDARITY_DEFAULTS.seo`
// del navegador: si se cambia uno, se cambia el otro.
export const SOLIDARITY_SEO_DEFAULTS = {
    titulo: 'Rotario ayuda a Rotario | Rotary Distrito 4281',
    descripcion: 'Súmate a Rotario ayuda a Rotario, una campaña solidaria del Distrito 4281 para apoyar a nuestros compañeros rotarios afectados por el terremoto del 10 de agosto.',
    ogTitulo: 'Rotario ayuda a Rotario — Hoy, quienes siempre ayudan, necesitan de nosotros.',
    ogDescripcion: 'Con tu aporte solidario puedes contribuir a la recuperación de nuestros compañeros. Únete a esta iniciativa de Rotary Distrito 4281.',
};

const norm = (s) => String(s ?? '').trim().toLowerCase();

/** ¿Este sitio es el del Distrito 4281? Mismo criterio que el navegador. */
export function isSolidarityCampaignSite(club, hostname = '') {
    if (!club && !hostname) return false;
    const host = norm(hostname);
    const sub = norm(club?.subdomain);
    const domain = norm(club?.domain);
    if (host.includes('rotary4281') || sub.includes('rotary4281') || domain.includes('rotary4281')) return true;
    if (sub === 'd4281' || sub === 'distrito-4281') return true;
    const type = norm(club?.type);
    const esDistrito = type === 'district' || type === 'distrito rotario' || type === 'distrito';
    if (!esDistrito) return false;
    const numeros = norm(club?.district).split(/[^0-9]+/).filter(Boolean);
    return numeros.includes(SOLIDARITY_DISTRICT) || /\b4281\b/.test(norm(club?.name));
}

const parse = (content) => {
    if (content && typeof content === 'object') return content;
    try { return JSON.parse(content); } catch { return {}; }
};
const text = (v) => (typeof v === 'string' ? v.trim() : '');

const TTL_MS = 60 * 1000;
const cache = new Map();

/** Vacía la caché. No hace falta llamarlo: el TTL es de un minuto. */
export function invalidateSolidarityCache() { cache.clear(); }

/**
 * La ficha de la página para un sitio: `null` si la dirección no existe ahí.
 *
 * `{ published, title, socialTitle, description, socialDescription, image }`.
 * Nunca lanza.
 */
export async function solidarityPageFor(club, hostname = '') {
    try {
        if (!club?.id || !isSolidarityCampaignSite(club, hostname)) return null;
        const hit = cache.get(club.id);
        if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

        const { rows } = await db.query(
            `SELECT section, content FROM "ContentSection"
              WHERE "clubId" = $1 AND page = $2 AND section IN ('estado', 'seo', 'hero')`,
            [club.id, SOLIDARITY_PAGE],
        );
        const by = {};
        for (const r of rows) by[r.section] = parse(r.content);
        const seo = by.seo || {};
        const value = {
            published: text(by.estado?.publicacion) === 'publicada',
            title: text(seo.titulo) || SOLIDARITY_SEO_DEFAULTS.titulo,
            socialTitle: text(seo.ogTitulo) || SOLIDARITY_SEO_DEFAULTS.ogTitulo,
            description: text(seo.descripcion) || SOLIDARITY_SEO_DEFAULTS.descripcion,
            socialDescription: text(seo.ogDescripcion) || SOLIDARITY_SEO_DEFAULTS.ogDescripcion,
            image: text(seo.imagen) || text(by.hero?.imagen) || SOLIDARITY_OG_IMAGE,
        };
        cache.set(club.id, { at: Date.now(), value });
        return value;
    } catch (e) {
        console.error('[solidarity] solidarityPageFor:', e.message);
        // Sin base no se sabe si está publicada: se responde como borrador.
        return { published: false };
    }
}

export default { isSolidarityCampaignSite, solidarityPageFor, invalidateSolidarityCache };
