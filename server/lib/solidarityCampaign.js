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

console.log('[solidarity] v4.1454.0 — «Rotario ayuda a Rotario»: plazo hasta el 23 de diciembre de 2026, selección el 26; {fecha_limite} resuelto en la tarjeta social; sólo en el sitio del Distrito 4281, publicada.');

export const SOLIDARITY_PAGE = 'rotario-ayuda-a-rotario';
export const SOLIDARITY_PATH = '/rotario-ayuda-a-rotario';
export const SOLIDARITY_DISTRICT = '4281';
export const SOLIDARITY_OG_IMAGE = '/images/rotario-ayuda-a-rotario-og.jpg';

// v4.1453 — La fecha límite de fábrica y la revisión del contenido: espejo de
// `SOLIDARITY_DEADLINE` y `CONTENT_REVISION` del navegador.
export const SOLIDARITY_DEADLINE = '2026-12-23';
export const DEADLINE_TOKEN = '{fecha_limite}';
export const CONTENT_REVISION = 3;

// Los metadatos de fábrica. Tienen que decir LO MISMO que `SOLIDARITY_DEFAULTS.seo`
// del navegador: si se cambia uno, se cambia el otro.
export const SOLIDARITY_SEO_DEFAULTS = {
    titulo: 'Rotario ayuda a Rotario | Rotary Distrito 4281',
    descripcion: `Ampliamos el plazo hasta el ${DEADLINE_TOKEN}. Súmate a Rotario ayuda a Rotario y apoya a nuestros compañeros afectados por el terremoto del 10 de agosto.`,
    ogTitulo: 'Rotario ayuda a Rotario — ¡Ampliamos el plazo!',
    ogDescripcion: `Tenemos más tiempo para ayudar. Súmate a nuestra campaña solidaria hasta el ${DEADLINE_TOKEN} y contribuye a la recuperación de nuestros compañeros rotarios.`,
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «2026-12-23» → «23 de diciembre de 2026». Igual que `formatFechaLarga` del navegador. */
export function formatFechaLarga(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    if (!m || !MESES[Number(m[2]) - 1]) return String(iso || '');
    return `${Number(m[3])} de ${MESES[Number(m[2]) - 1]} de ${m[1]}`;
}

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
              WHERE "clubId" = $1 AND page = $2 AND section IN ('estado', 'seo', 'hero', 'fechas')`,
            [club.id, SOLIDARITY_PAGE],
        );
        const by = {};
        for (const r of rows) by[r.section] = parse(r.content);
        // v4.1453 — Lo guardado antes de la ampliación tenía las fechas anteriores:
        // mismo criterio que `applyDeadlineExtension` del navegador (textos de
        // fábrica nuevos y fecha límite nueva hasta que se guarde desde el editor).
        const vieja = rows.length > 0 && !(Number(by.estado?.revision || 0) >= CONTENT_REVISION);
        const seo = vieja ? {} : (by.seo || {});
        const limite = (!vieja && /^\d{4}-\d{2}-\d{2}$/.test(text(by.fechas?.limite))) ? text(by.fechas.limite) : SOLIDARITY_DEADLINE;
        const fecha = (v) => v.split(DEADLINE_TOKEN).join(formatFechaLarga(limite));
        const value = {
            published: text(by.estado?.publicacion) === 'publicada',
            title: fecha(text(seo.titulo) || SOLIDARITY_SEO_DEFAULTS.titulo),
            socialTitle: fecha(text(seo.ogTitulo) || SOLIDARITY_SEO_DEFAULTS.ogTitulo),
            description: fecha(text(seo.descripcion) || SOLIDARITY_SEO_DEFAULTS.descripcion),
            socialDescription: fecha(text(seo.ogDescripcion) || SOLIDARITY_SEO_DEFAULTS.ogDescripcion),
            image: text(by.seo?.imagen) || text(by.hero?.imagen) || SOLIDARITY_OG_IMAGE,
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
