// El compositor de CONOCIMIENTO de una línea de WhatsApp Inteligente (v4.1410).
//
// Lee las fuentes EN EL MOMENTO de responder, por niveles —ficha de la línea →
// entidad asociada → club → ecosistema—, y las compone con `composeKnowledge`.
// Nada se copia en la instrucción maestra: si el club cambia la fecha o el
// lugar de su evento en Club Platform, la próxima respuesta ya lo dice.
//
// ⚠️ SÓLO LO PUBLICADO. Un dato del club no es público por estar guardado:
// proyectos en borrador, campañas sin publicar, inscritos, pagos, socios,
// documentos privados y conversaciones NO se leen aquí. Cada fuente declara
// su filtro de publicación en su propia consulta.
//
// ⚠️ NUNCA LANZA. Una fuente que falla se omite y se anota: el asistente
// responde con lo demás en vez de quedarse mudo.
//
// Caché en memoria de 60 s por línea: dentro de una misma conversación no se
// relee la base en cada frase, y un cambio del evento se ve en un minuto.
import db from './db.js';
import {
  SOURCE_TYPES, ENTRY_SECTIONS, ROTARY_GENERAL_TEXT, composeKnowledge, entryIsLive,
} from './whatsappSmart.js';

const CACHE_MS = 60 * 1000;
const _cache = new Map();

const fmtDate = (d, tz = 'America/Bogota') => {
  if (!d) return null;
  try {
    return new Intl.DateTimeFormat('es-CO', { timeZone: tz, dateStyle: 'full', timeStyle: 'short' }).format(new Date(d));
  } catch { return new Date(d).toISOString(); }
};

/** Quita etiquetas HTML y comprime espacios: el modelo no necesita el marcado. */
export function plain(html, max = 3000) {
  const s = String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

async function q(sql, params) {
  try { return (await db.query(sql, params)).rows; } catch { return []; }
}

async function siteUrlOf(clubId) {
  const rows = await q(`SELECT domain, subdomain FROM "Club" WHERE id=$1 LIMIT 1`, [clubId]);
  const c = rows[0];
  if (!c) return null;
  const dom = String(c.domain || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (dom) return `https://${dom}`;
  return null;
}

// ── Las fuentes ────────────────────────────────────────────────────────────

const READERS = {
  async entries({ connectionId }) {
    const rows = await q(
      `SELECT id, section, title, content, status, "validFrom", "validUntil", "updatedAt"
       FROM "WhatsAppKnowledgeEntry" WHERE "connectionId"=$1 AND status='approved'
       ORDER BY section, title`,
      [connectionId]
    );
    return rows.filter((r) => entryIsLive(r)).map((r) => ({
      tier: 1,
      title: `${ENTRY_SECTIONS[r.section]?.label || 'Información'} — ${r.title}`,
      text: r.content,
      source: 'entries',
      updatedAt: r.updatedAt,
    }));
  },

  async event({ clubId, line }) {
    if (line.entityType !== 'event' || !line.entityId) return [];
    const rows = await q(
      `SELECT id, title, description, "htmlContent", "startDate", "endDate", location, slug, metadata
       FROM "CalendarEvent" WHERE id=$1 AND "clubId"=$2 LIMIT 1`,
      [line.entityId, clubId]
    );
    const e = rows[0];
    if (!e) return [];
    const meta = e.metadata && typeof e.metadata === 'object' ? e.metadata : {};
    if (meta.hidden === true) return [];
    const base = await siteUrlOf(clubId);
    const lines = [
      `Nombre: ${e.title}`,
      meta.dateTbd ? 'Fecha: por confirmar' : `Inicio: ${fmtDate(e.startDate)}`,
      !meta.dateTbd && e.endDate ? `Fin: ${fmtDate(e.endDate)}` : null,
      e.location ? `Lugar: ${e.location}` : null,
      base && e.slug ? `Página oficial: ${base}/eventos/${e.slug}` : null,
      meta.registrationUrl ? `Enlace de inscripción: ${meta.registrationUrl}` : null,
      e.description ? `Descripción: ${plain(e.description, 1500)}` : null,
      e.htmlContent ? `Detalles: ${plain(e.htmlContent, 4000)}` : null,
    ].filter(Boolean);
    return [{ tier: 2, title: `Evento: ${e.title}`, text: lines.join('\n'), source: 'event' }];
  },

  async event_categories({ line }) {
    if (line.entityType !== 'event' || !line.entityId) return [];
    const rows = await q(
      `SELECT name, description, currency, price, capacity, "opensAt", "closesAt", active
       FROM "EventRegistrationCategory" WHERE "eventId"=$1 AND active = true
       ORDER BY "sortOrder", name`,
      [line.entityId]
    );
    if (!rows.length) return [];
    const today = new Date().toISOString().slice(0, 10);
    const text = rows.map((r) => {
      const open = r.opensAt ? String(r.opensAt instanceof Date ? r.opensAt.toISOString().slice(0, 10) : r.opensAt).slice(0, 10) : null;
      const close = r.closesAt ? String(r.closesAt instanceof Date ? r.closesAt.toISOString().slice(0, 10) : r.closesAt).slice(0, 10) : null;
      const vigente = (!open || open <= today) && (!close || close >= today);
      return [
        `- ${r.name}: ${Number(r.price) > 0 ? `${Number(r.price).toLocaleString('es-CO')} ${r.currency}` : 'sin costo'}`,
        open || close ? ` (inscripciones ${open ? `desde ${open}` : ''}${open && close ? ' ' : ''}${close ? `hasta ${close}` : ''}; ${vigente ? 'VIGENTE hoy' : 'no vigente hoy'})` : '',
        r.description ? ` — ${plain(r.description, 300)}` : '',
      ].join('');
    }).join('\n');
    return [{ tier: 2, title: 'Categorías y tarifas de inscripción registradas en la plataforma', text, source: 'event_categories' }];
  },

  async project({ clubId, line }) {
    if (line.entityType !== 'project' || !line.entityId) return [];
    const rows = await q(
      `SELECT title, description, status, category, ubicacion, impacto, meta, recaudado, slug
       FROM "Project" WHERE id=$1 AND "clubId"=$2 AND "deletedAt" IS NULL AND COALESCE(status,'') <> 'draft' LIMIT 1`,
      [line.entityId, clubId]
    );
    const p = rows[0];
    if (!p) return [];
    const base = await siteUrlOf(clubId);
    const text = [
      `Proyecto: ${p.title}`,
      p.category ? `Área: ${p.category}` : null,
      p.ubicacion ? `Ubicación: ${p.ubicacion}` : null,
      p.description ? `Descripción: ${plain(p.description, 2500)}` : null,
      p.impacto ? `Impacto: ${plain(p.impacto, 1200)}` : null,
      base && p.slug ? `Página: ${base}/proyectos/${p.slug}` : null,
    ].filter(Boolean).join('\n');
    return [{ tier: 2, title: `Proyecto: ${p.title}`, text, source: 'project' }];
  },

  async program({ line }) {
    if (line.entityType !== 'program' || !line.entityId) return [];
    const rows = await q(
      `SELECT name, summary, description, website, slug FROM "Program"
       WHERE id=$1 AND "publishedAt" IS NOT NULL AND "archivedAt" IS NULL LIMIT 1`,
      [line.entityId]
    );
    const p = rows[0];
    if (!p) return [];
    const text = [
      `Programa: ${p.name}`,
      p.summary ? `Resumen: ${plain(p.summary, 800)}` : null,
      p.description ? `Descripción: ${plain(p.description, 2500)}` : null,
      p.website ? `Sitio: ${p.website}` : null,
    ].filter(Boolean).join('\n');
    return [{ tier: 2, title: `Programa: ${p.name}`, text, source: 'program' }];
  },

  async campaign({ line }) {
    if (line.entityType !== 'campaign' || !line.entityId) return [];
    const rows = await q(
      `SELECT name, "campaignType", status, "startAt", "endAt", content FROM "ContributionCampaign"
       WHERE id=$1 AND status <> 'draft' AND "publishedAt" IS NOT NULL LIMIT 1`,
      [line.entityId]
    );
    const c = rows[0];
    if (!c) return [];
    const content = c.content && typeof c.content === 'object' ? c.content : {};
    const text = [
      `Campaña: ${c.name}`,
      c.startAt ? `Desde: ${fmtDate(c.startAt)}` : null,
      c.endAt ? `Hasta: ${fmtDate(c.endAt)}` : null,
      content.summary ? `Resumen: ${plain(content.summary, 800)}` : null,
      content.description ? `Descripción: ${plain(content.description, 2500)}` : null,
    ].filter(Boolean).join('\n');
    return [{ tier: 2, title: `Campaña: ${c.name}`, text, source: 'campaign' }];
  },

  async club_profile({ clubId }) {
    const rows = await q(`SELECT name, city, country, district, description FROM "Club" WHERE id=$1 LIMIT 1`, [clubId]);
    const c = rows[0];
    if (!c) return [];
    const base = await siteUrlOf(clubId);
    // Contacto PÚBLICO: el que el club publica en su sitio («Setting» de
    // contacto). El correo de facturación NO es público y no se lee.
    const contact = await q(
      `SELECT key, value FROM "Setting" WHERE "clubId"=$1 AND key = ANY($2)`,
      [clubId, ['contact_email', 'contact_phone', 'contact_address', 'whatsapp_number', 'contact_whatsapp']]
    );
    const kv = Object.fromEntries(contact.map((r) => [r.key, r.value]));
    const text = [
      `Nombre: ${c.name}`,
      c.city ? `Ciudad: ${c.city}${c.country ? `, ${c.country}` : ''}` : null,
      c.district ? `Distrito rotario: ${c.district}` : null,
      c.description ? `Descripción: ${plain(c.description, 1200)}` : null,
      base ? `Sitio web oficial: ${base}` : null,
      kv.contact_email ? `Correo de contacto: ${kv.contact_email}` : null,
      kv.contact_phone ? `Teléfono de contacto: ${kv.contact_phone}` : null,
      kv.contact_address ? `Dirección: ${kv.contact_address}` : null,
    ].filter(Boolean).join('\n');
    return [{ tier: 3, title: `Información institucional: ${c.name}`, text, source: 'club_profile' }];
  },

  async club_faq({ clubId }) {
    const rows = await q(
      `SELECT question, answer FROM "FAQ" WHERE "clubId"::text=$1 AND active = true ORDER BY "order" LIMIT 30`,
      [clubId]
    );
    if (!rows.length) return [];
    const text = rows.map((r) => `P: ${plain(r.question, 300)}\nR: ${plain(r.answer, 700)}`).join('\n');
    return [{ tier: 3, title: 'Preguntas frecuentes publicadas', text, source: 'club_faq' }];
  },

  async club_events({ clubId }) {
    const rows = await q(
      `SELECT title, "startDate", location, slug, metadata FROM "CalendarEvent"
       WHERE "clubId"=$1 AND ("endDate" IS NULL OR "endDate" >= NOW() - INTERVAL '1 day') AND "startDate" >= NOW() - INTERVAL '1 day'
       ORDER BY "startDate" ASC LIMIT 8`,
      [clubId]
    );
    const visible = rows.filter((r) => !(r.metadata && r.metadata.hidden === true));
    if (!visible.length) return [];
    const base = await siteUrlOf(clubId);
    const text = visible.map((e) => `- ${e.title}: ${e.metadata?.dateTbd ? 'fecha por confirmar' : fmtDate(e.startDate)}${e.location ? `, ${e.location}` : ''}${base && e.slug ? ` (${base}/eventos/${e.slug})` : ''}`).join('\n');
    return [{ tier: 3, title: 'Próximos eventos publicados del club', text, source: 'club_events' }];
  },

  async club_news({ clubId }) {
    const rows = await q(
      `SELECT title, content, slug, "createdAt" FROM "Post" WHERE "clubId"=$1 AND published = true
       ORDER BY "createdAt" DESC LIMIT 5`,
      [clubId]
    );
    if (!rows.length) return [];
    const text = rows.map((p) => `- ${p.title} (${String(new Date(p.createdAt).toISOString()).slice(0, 10)}): ${plain(p.content, 300)}`).join('\n');
    return [{ tier: 3, title: 'Noticias publicadas recientes', text, source: 'club_news' }];
  },

  async club_brain({ clubId, query }) {
    if (!query) return [];
    try {
      const { getOrCreateBrainForClub, searchMemories } = await import('../services/brainService.js');
      const brain = await getOrCreateBrainForClub(clubId);
      if (!brain?.id) return [];
      const results = await Promise.race([
        searchMemories({ brainId: brain.id, query, k: 4 }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000)),
      ]);
      const text = (results || []).map((r) => `- ${r.memory?.title || 'Nota'}: ${String(r.memory?.content || '').slice(0, 450)}`).join('\n');
      return text ? [{ tier: 3, title: 'Cerebro Inteligente del club', text, source: 'club_brain' }] : [];
    } catch { return []; }
  },

  async rotary_general() {
    return [{ tier: 4, title: 'Qué es Rotary', text: ROTARY_GENERAL_TEXT, source: 'rotary_general' }];
  },
};

/**
 * Compone el conocimiento de una línea. `query` sólo lo usa la búsqueda del
 * Cerebro (las demás fuentes son estructuradas y caben enteras).
 *
 * Devuelve { text, included, omitted, failed, chars }.
 */
export async function buildLineKnowledge({ clubId, connectionId, line, query = '', bypassCache = false }) {
  const sources = Array.isArray(line?.sources) && line.sources.length ? line.sources : ['entries'];
  const enabled = sources.filter((s) => SOURCE_TYPES[s]);
  // Las fichas de la línea entran SIEMPRE: son lo que el club escribió y aprobó
  // para este asistente.
  if (!enabled.includes('entries')) enabled.unshift('entries');

  const cacheKey = `${connectionId}:${enabled.join(',')}:${line?.entityId || ''}`;
  const hit = _cache.get(cacheKey);
  const needsQuery = enabled.includes('club_brain');
  if (!bypassCache && hit && Date.now() - hit.at < CACHE_MS && !needsQuery) return hit.value;

  const failed = [];
  const groups = await Promise.all(enabled.map(async (s) => {
    try {
      return await READERS[s]({ clubId, connectionId, line: line || {}, query });
    } catch (err) {
      failed.push({ source: s, error: err.message });
      return [];
    }
  }));
  const composed = composeKnowledge(groups.flat());
  const value = { ...composed, failed, sources: enabled };
  if (!needsQuery) _cache.set(cacheKey, { at: Date.now(), value });
  return value;
}

export function invalidateLineKnowledge(connectionId) {
  for (const k of _cache.keys()) if (k.startsWith(`${connectionId}:`)) _cache.delete(k);
}

export default { buildLineKnowledge, invalidateLineKnowledge, plain };
