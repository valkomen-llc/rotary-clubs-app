// ════════════════════════════════════════════════════════════════════════════
// Códigos QR y ficha pública de los proyectos de la Feria — endpoints (v4.1405)
//
// PÚBLICOS (sin sesión):
//   GET  /public/p/:code            la ficha pública (lo PUBLICADO, nunca lo vigente)
//   POST /public/p/:code/evento     vista, cambio de idioma, compartir, contribuir
//   POST /public/p/:code/contacto   formulario de contacto → «Contactos & Leads»
//
// ADMINISTRATIVOS (por `withAccess`, el guardián del módulo):
//   GET  /admin/postulaciones/:id/publicacion             código, estado, idiomas, resumen
//   POST /admin/postulaciones/:id/publicacion/publicar    fotografía de lo autorizado
//   POST /admin/postulaciones/:id/publicacion/retirar     con motivo
//   PUT  /admin/postulaciones/:id/publicacion/opciones    contacto, presupuesto, contribuir, archivo
//   GET  /admin/postulaciones/:id/publicacion/analitica   indicadores del proyecto
//   GET  /admin/publicacion/vista-previa/:code            lo que se PUBLICARÍA hoy (no cuenta como visita)
//   POST /admin/publicacion/codigos                       códigos del lote (ZIP, fichas, CSV)
//   POST /admin/publicacion/descargas                     registra una descarga
//   GET  /admin/publicacion/analitica                     consolidado de la edición
//
// Reglas (ver docs/claude/codigos-qr-de-proyectos.md):
//   - El código NO cambia nunca; generar el QR no publica nada.
//   - Lo público es una FOTOGRAFÍA de lo autorizado (`content`): lo que el club
//     cambie después no sale hasta que el comité vuelva a publicar.
//   - El inglés es SÓLO la traducción VERIFICADA, campo por campo.
//   - Nada de esto escribe `status`, `workflowStatus`, pagos ni formularios.
// ════════════════════════════════════════════════════════════════════════════
import crypto from 'crypto';
import db from '../lib/db.js';
import { withAccess, actorFrom } from './projectFairAdminController.js';
import { logEvent, readConfigForSubmission, readEditionEvent } from './projectFairController.js';
import { loadDossier, loadGlossary, fairLogoOf } from './projectDossierController.js';
import { ensureProjectPublicSchema } from '../lib/ensureProjectPublicSchema.js';
import { ensureProjectDossierSchema } from '../lib/ensureProjectDossierSchema.js';
import { HEADER_SQL } from '../lib/translationTrackingStore.js';
import { visitorSeed, canIdentifyVisitor, parseUserAgent, dayKey } from '../lib/linkTracking.js';
import D from '../lib/projectDossier.js';
import P from '../lib/projectPublicSpec.js';

console.log('[projectFairPublicController] v4.1421.0 cargado — La ficha de un proyecto postulado se publica sola en el primer escaneo del QR (nunca la retirada por el comité).');
console.log('[projectFairPublicController] v4.1420.0 cargado — Fichas públicas publicables sin esperar la aprobación (postulado, en revisión, con ajustes) y «Publicar fichas públicas» en lote.');
console.log('[projectFairPublicController] v4.1405.0 cargado — Códigos QR de proyectos: código permanente por proyecto (/p/FP-XXXXXX), ficha pública con la versión PUBLICADA y el inglés VERIFICADO por Cadre, publicación explícita con versiones, descargas PNG/SVG, fichas imprimibles, ZIP del lote y analítica por QR (sin IP, sin previsualizaciones).');

const clean = (v, max = 250) => String(v ?? '').trim().slice(0, max);
const SALT = () => process.env.LINK_TRACKING_SALT || process.env.JWT_SECRET || '';
const hashVisitor = (seed) => crypto.createHash('sha256').update(`${SALT()}|${seed}`).digest('hex').slice(0, 32);

const ensureAll = async () => {
    await ensureProjectDossierSchema();
    await ensureProjectPublicSchema();
};

const withSchema = (handler, capability) => withAccess(async (req, res, ctx) => {
    await ensureAll();
    return handler(req, res, ctx);
}, capability);

const audit = (submissionId, eventId, action, detail, actor) => db.query(
    'INSERT INTO "ProjectFairPublicAudit" ("submissionId", "eventId", action, detail, "actorId", "actorName") VALUES ($1,$2,$3,$4::jsonb,$5,$6)',
    [submissionId || null, eventId || null, action, JSON.stringify(detail || {}), actor?.id || null, actor?.name || null],
).catch(err => console.warn('[project-public] auditoría:', err?.message));

// ── El sitio de la Feria y la edición ──────────────────────────────────────
const siteCache = new Map();
const siteOf = async (eventId) => {
    const key = eventId || '__none__';
    const hit = siteCache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return hit.site;
    let site = null;
    if (eventId) {
        const { rows } = await db.query(
            'SELECT c.id, c.name, c.domain, c.logo FROM "CalendarEvent" e JOIN "Club" c ON c.id = e."clubId" WHERE e.id = $1 LIMIT 1',
            [eventId],
        ).catch(() => ({ rows: [] }));
        site = rows[0] || null;
    }
    siteCache.set(key, { site, at: Date.now() });
    return site;
};

const requestOrigin = (req) => {
    const proto = clean(req.headers['x-forwarded-proto'], 10).split(',')[0] || (req.secure ? 'https' : 'http');
    const host = clean(req.headers['x-forwarded-host'] || req.headers.host, 200).split(',')[0];
    return host ? `${proto}://${host}` : '';
};

const baseUrlFor = async (req, eventId) => {
    const site = await siteOf(eventId);
    return P.baseUrlOf({ domain: site?.domain, fallbackOrigin: requestOrigin(req) });
};

const editionInfo = async (eventId) => {
    const [cfg, event, site] = await Promise.all([
        readConfigForSubmission(eventId || null).catch(() => null),
        readEditionEvent(eventId).catch(() => null),
        siteOf(eventId),
    ]);
    const ed = cfg?.edition || {};
    const startYear = event?.startDate ? new Date(event.startDate).getUTCFullYear() : null;
    const year = startYear || ed.year || null;
    const city = ed.city || clean(event?.location, 80) || '';
    const ordinal = clean(ed.ordinal, 12);
    return {
        name: ed.name || event?.title || 'Feria de Proyectos Rotary Colombia',
        short: ordinal ? `${ordinal} Feria de Proyectos` : (event?.title || 'Feria de Proyectos'),
        ordinal, city, year,
        org: 'Feria de Proyectos Rotary Colombia',
        siteName: site?.name || null,
        logoUrl: /^https:\/\//i.test(String(site?.logo || '')) ? site.logo : null,
    };
};

// ── Lectura ────────────────────────────────────────────────────────────────
const linkBySubmission = async (submissionId, q = db) => {
    const { rows } = await q.query('SELECT * FROM "ProjectFairPublicLink" WHERE "submissionId" = $1 LIMIT 1', [submissionId]);
    return rows[0] || null;
};

/**
 * El código de un proyecto: el que ya tiene o uno nuevo. Emitirlo NO publica
 * nada. De fábrica es la referencia del proyecto; si ya la usa otra fila, se
 * genera otro (el índice único lo decide, no una lectura previa).
 */
export const ensureLink = async (row, actor = null) => {
    const existing = await linkBySubmission(row.id);
    if (existing) return existing;
    const preferred = P.normalizeCode(row.publicRef);
    const candidates = [preferred, P.randomCode(), P.randomCode(), P.randomCode()].filter(Boolean);
    for (const code of candidates) {
        try {
            const { rows } = await db.query(
                `INSERT INTO "ProjectFairPublicLink" ("submissionId", "eventId", code, "createdBy")
                 VALUES ($1,$2,$3,$4)
                 ON CONFLICT ("submissionId") DO NOTHING
                 RETURNING *`,
                [row.id, row.eventId || null, code, actor?.name || null],
            );
            if (rows[0]) {
                await audit(row.id, row.eventId, 'code_issued', { code }, actor);
                return rows[0];
            }
            // Otro proceso lo emitió al mismo tiempo: ese es el código.
            const again = await linkBySubmission(row.id);
            if (again) return again;
        } catch (err) {
            if (err?.code !== '23505') throw err; // el código ya lo usa otro proyecto: siguiente candidato
        }
    }
    throw new Error('No se pudo emitir un código único para el proyecto.');
};

const translationHeaders = async (ids) => {
    if (!ids.length) return new Map();
    const { rows } = await db.query(HEADER_SQL, [ids, 'en']).catch(() => ({ rows: [] }));
    return new Map(rows.map(r => [r.submissionId, r]));
};

const verifiedVersionOf = async (header) => {
    if (!header?.approvedVersionId) return null;
    const { rows } = await db.query('SELECT * FROM "ProjectDossierTranslationVersion" WHERE id = $1', [header.approvedVersionId]);
    const v = rows[0] || null;
    return P.isVerifiedVersion(header, v) ? v : null;
};

/** ¿Tiene versión inglesa verificada? (lo que pintan las insignias y la ficha) */
const enAvailable = (header) => !!(header?.approvedVersionId && header?.approvalKind === P.VERIFICATION_KIND && !header?.revokedAt);

// Lo que viaja al navegador de un bloque: el texto y si quedó en el original.
const itemView = (it) => (it ? { text: it.text, ...(it.original ? { original: true } : {}) } : null);
const contentView = (c) => (c ? {
    projectName: itemView(c.projectName),
    club: itemView(c.club),
    district: c.district || '',
    location: itemView(c.location),
    focusAreas: c.focusAreas || [],
    blocks: (c.blocks || []).map(b => ({ key: b.key, ...itemView(b) })),
    money: c.money || {},
    ...(typeof c.pendingBlocks === 'number' ? { pendingBlocks: c.pendingBlocks } : {}),
} : null);

const buildContentFor = async (row) => {
    const { dossier } = await loadDossier(row);
    const content = P.withDossierHashes(P.buildPublicContent(dossier, { submission: row }), D.hashOf);
    return { content, fingerprint: P.contentFingerprint(content) };
};

/** El cuerpo de la ficha (pública o vista previa). */
const fichaPayload = async ({ req, row, link, content, preview = false }) => {
    const state = P.publicStateOf({ submission: row, link: preview ? { ...link, status: 'published', content } : link });
    const baseUrl = await baseUrlFor(req, row?.eventId || link?.eventId);
    const edition = await editionInfo(row?.eventId || link?.eventId);
    const out = {
        code: link.code,
        state: state.state, stateLabel: state.label, visible: state.visible, reason: state.reason,
        preview,
        canonicalUrl: P.publicUrlOf(baseUrl, link.code),
        edition,
        publishedAt: link.publishedAt || null,
        version: link.publishedVersion || 0,
    };
    if (!state.visible || !content) return { ...out, langs: { es: true, en: false }, project: null };

    const header = (await translationHeaders([row.id])).get(row.id) || null;
    const version = await verifiedVersionOf(header);
    let en = null;
    if (version) {
        const { merged } = await loadGlossary('en').catch(() => ({ merged: [] }));
        en = P.englishContent(content, { header, version, glossaryLookup: (v) => D.glossaryLookup(merged, v) });
    }
    const showBudget = link.showBudget !== false;
    const strip = (c) => {
        const v = contentView(c);
        if (v && !showBudget) v.money = {};
        return v;
    };
    return {
        ...out,
        langs: { es: true, en: !!en },
        enVerifiedAt: en ? (version.approvedAt || null) : null,
        enPendingBlocks: en ? en.pendingBlocks : 0,
        project: { es: strip(content), en: en ? strip(en) : null },
        contact: link.showContactForm !== false,
        contribute: link.contributeUrl ? { url: link.contributeUrl, label: link.contributeLabel || null } : null,
        historic: state.state === 'historic',
    };
};

// ════════════════════════════════════════════════════════════════════════════
// PÚBLICO
// ════════════════════════════════════════════════════════════════════════════
const loadByCode = async (rawCode) => {
    const code = P.normalizeCode(rawCode);
    if (!code) return { link: null, row: null };
    const { rows } = await db.query('SELECT * FROM "ProjectFairPublicLink" WHERE code = $1 LIMIT 1', [code]);
    const link = rows[0] || null;
    if (!link) return { link: null, row: null };
    const s = await db.query('SELECT * FROM "ProjectFairSubmission" WHERE id = $1 LIMIT 1', [link.submissionId]);
    return { link, row: s.rows[0] || null };
};

const noStore = (res) => res.set('Cache-Control', 'no-store, max-age=0');

export const getPublicProject = async (req, res) => {
    noStore(res);
    try {
        await ensureAll();
        const { link, row } = await loadByCode(req.params.code);
        if (!link) return res.status(404).json({ state: 'unknown', error: 'No encontramos este proyecto.' });
        if (!row) {
            // El proyecto se eliminó: el código impreso responde con un mensaje, no con un error.
            const edition = await editionInfo(link.eventId);
            return res.json({ code: link.code, state: 'retired', reason: 'deleted', visible: false, edition, langs: { es: true, en: false }, project: null });
        }
        // v4.1421 — PUBLICACIÓN AUTOMÁTICA AL PRIMER ESCANEO. El comité
        // imprimió los códigos y la gente escaneaba «Este proyecto aún no está
        // disponible» porque nadie había pulsado «Publicar». Un proyecto
        // POSTULADO que nunca se publicó (status 'unpublished') se publica en
        // este momento, con la misma fotografía y versión que el botón. NO se
        // toca uno RETIRADO por el comité (decisión con motivo) ni uno que no
        // sea publicable (borrador, retirado, rechazado, archivado).
        let current = link;
        if (link.status === 'unpublished' && P.publishEligibility(row).ok) {
            try {
                const r = await publishRow(row, { id: null, name: 'Publicación automática (primer escaneo)', role: 'system' }, { auto: true });
                if (r.ok) current = (await linkBySubmission(row.id)) || link;
            } catch (err) {
                console.warn('[project-public] publicación automática:', err?.message);
            }
        }
        const payload = await fichaPayload({ req, row, link: current, content: current.content || null });
        res.json(payload);
    } catch (error) {
        console.error('[project-public] getPublicProject:', error);
        res.status(500).json({ error: 'No pudimos cargar el proyecto. Intenta de nuevo en un momento.' });
    }
};

const visitorKeyOf = (req, eventId) => {
    const ip = clean(req.headers['x-forwarded-for'] || req.ip, 200);
    const ua = clean(req.headers['user-agent'], 400);
    if (!canIdentifyVisitor({ ip, userAgent: ua })) return null;
    return hashVisitor(visitorSeed({ clubId: `project-fair:${eventId || ''}`, ip, userAgent: ua }));
};

/** Registra una vista o una conversión. Nunca lanza: medir no rompe la ficha. */
const recordEvent = async (req, { link, row, kind, source, lang }) => {
    const agent = P.agentOf(req.headers['user-agent'], req.headers);
    const country = P.countryOf(req.headers);
    const device = parseUserAgent(req.headers['user-agent']).device;
    if (agent.isBot) {
        await db.query('UPDATE "ProjectFairPublicLink" SET "botHits" = "botHits" + 1 WHERE id = $1', [link.id]);
        await db.query(
            'INSERT INTO "ProjectFairPublicEvent" ("linkId", "submissionId", "eventId", kind, source, lang, country, "isBot", "botKind", device) VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8,$9)',
            [link.id, row.id, row.eventId || null, kind, source, lang, country, agent.botKind || null, device],
        );
        return { counted: false, bot: true };
    }
    const visitorKey = visitorKeyOf(req, row.eventId);
    let newVisitor = false;
    if (kind === 'view' && visitorKey) {
        const v = await db.query(
            `INSERT INTO "ProjectFairPublicVisitor" ("submissionId", "visitorKey") VALUES ($1,$2)
             ON CONFLICT ("submissionId", "visitorKey") DO UPDATE SET "lastAt" = NOW(), views = "ProjectFairPublicVisitor".views + 1
             RETURNING (xmax = 0) AS inserted`,
            [row.id, visitorKey],
        );
        newVisitor = !!v.rows[0]?.inserted;
    }
    await db.query(
        'INSERT INTO "ProjectFairPublicEvent" ("linkId", "submissionId", "eventId", kind, source, lang, country, "visitorKey", "newVisitor", device) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [link.id, row.id, row.eventId || null, kind, source, lang, country, visitorKey, newVisitor, device],
    );
    if (kind === 'view') {
        await db.query(
            `UPDATE "ProjectFairPublicLink" SET "totalViews" = "totalViews" + 1,
                    "qrScans" = "qrScans" + $2::int, "uniqueVisitors" = "uniqueVisitors" + $3::int, "lastViewAt" = NOW()
              WHERE id = $1`,
            [link.id, source === 'qr' ? 1 : 0, newVisitor ? 1 : 0],
        );
    } else if (P.CONVERSION_KINDS.has(kind)) {
        await db.query('UPDATE "ProjectFairPublicLink" SET conversions = conversions + 1 WHERE id = $1', [link.id]);
    }
    return { counted: true, bot: false };
};

// POST /public/p/:code/evento  { kind, src, lang, referrer, utmSource, utmMedium }
export const postPublicEvent = async (req, res) => {
    noStore(res);
    try {
        await ensureAll();
        const kind = clean(req.body?.kind, 20);
        if (!P.EVENT_KINDS.includes(kind) || kind === 'contact') return res.status(400).json({ error: 'Evento no válido.' });
        const { link, row } = await loadByCode(req.params.code);
        if (!link || !row) return res.status(404).json({ error: 'No encontramos este proyecto.' });
        const state = P.publicStateOf({ submission: row, link });
        // Sólo se mide lo que el público PUEDE ver; un código sin publicar no suma.
        if (!state.visible) return res.json({ ok: true, counted: false, state: state.state });
        const site = await siteOf(row.eventId);
        const source = P.sourceOf({
            src: req.body?.src, utmSource: req.body?.utmSource, utmMedium: req.body?.utmMedium,
            referrer: clean(req.body?.referrer, 500), ownHost: site?.domain || '',
        });
        const lang = P.PUBLIC_LANGS.includes(clean(req.body?.lang, 4)) ? clean(req.body.lang, 4) : 'es';
        const r = await recordEvent(req, { link, row, kind, source, lang });
        res.json({ ok: true, ...r, source });
    } catch (error) {
        console.warn('[project-public] postPublicEvent:', error?.message);
        res.json({ ok: false });
    }
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// POST /public/p/:code/contacto  { name, email, phone, message, lang, src, website }
export const postPublicContact = async (req, res) => {
    noStore(res);
    try {
        await ensureAll();
        // Trampa para robots: un campo oculto que una persona nunca llena.
        if (clean(req.body?.website, 200)) return res.json({ ok: true });
        const { link, row } = await loadByCode(req.params.code);
        if (!link || !row) return res.status(404).json({ error: 'No encontramos este proyecto.' });
        const state = P.publicStateOf({ submission: row, link });
        if (!state.visible || link.showContactForm === false) return res.status(409).json({ error: 'El contacto de este proyecto no está disponible.' });
        const name = clean(req.body?.name, 160);
        const email = clean(req.body?.email, 200).toLowerCase();
        const phone = clean(req.body?.phone, 60);
        const message = clean(req.body?.message, 2000);
        const lang = clean(req.body?.lang, 4) === 'en' ? 'en' : 'es';
        if (name.length < 2) return res.status(400).json({ error: lang === 'en' ? 'Please enter your name.' : 'Escribe tu nombre.' });
        if (!EMAIL_RE.test(email)) return res.status(400).json({ error: lang === 'en' ? 'Please enter a valid email.' : 'Escribe un correo válido.' });
        if (message.length < 5) return res.status(400).json({ error: lang === 'en' ? 'Please write a short message.' : 'Escribe un mensaje breve.' });

        const site = await siteOf(row.eventId);
        const projectName = link.content?.projectName?.text || row.projectName || '';
        const source = P.sourceOf({ src: req.body?.src, referrer: clean(req.body?.referrer, 500), ownHost: site?.domain || '' });
        // A «Contactos & Leads» del sitio de la Feria: el comité lo recibe y lo
        // conecta con el club. El correo del club NUNCA se publica.
        await db.query(
            'INSERT INTO "Lead" (name, email, phone, subject, message, "clubId", source, metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
            [name, email, phone || null, `Interés en el proyecto ${link.code} — ${projectName}`.slice(0, 250), message, site?.id || null, 'project_fair_project',
                JSON.stringify({ submissionId: row.id, publicRef: row.publicRef, code: link.code, projectName, clubName: row.clubName, district: row.district, lang, via: source })],
        );
        await recordEvent(req, { link, row, kind: 'contact', source, lang });
        await logEvent(row.id, {
            type: 'public_contact', title: 'Contacto desde la ficha pública',
            detail: `${name} escribió desde la ficha pública (${P.SOURCE_LABELS[source] || source}). Está en Contactos & Leads.`,
            actor: { id: null, name: 'Visitante', role: 'public' }, metadata: { code: link.code, lang, source },
        });
        res.json({ ok: true });
    } catch (error) {
        console.error('[project-public] postPublicContact:', error);
        res.status(500).json({ error: 'No pudimos enviar tu mensaje. Intenta de nuevo.' });
    }
};

// ════════════════════════════════════════════════════════════════════════════
// ADMINISTRACIÓN
// ════════════════════════════════════════════════════════════════════════════
const loadScoped = async (req, res) => {
    const id = clean(req.params.id, 80);
    const { rows } = await db.query('SELECT * FROM "ProjectFairSubmission" WHERE id = $1 LIMIT 1', [id]);
    const row = rows[0];
    const evento = clean(req.query?.evento, 60);
    if (!row || (evento && row.eventId && row.eventId !== evento)) {
        res.status(404).json({ error: 'Ese proyecto no existe en esta edición.' });
        return null;
    }
    return row;
};

const statsTotalsSql = `
    SELECT
        COUNT(*) FILTER (WHERE kind = 'view' AND NOT "isBot")::int AS views,
        COUNT(*) FILTER (WHERE kind = 'view' AND NOT "isBot" AND source = 'qr')::int AS scans,
        COUNT(DISTINCT "visitorKey") FILTER (WHERE kind = 'view' AND NOT "isBot")::int AS uniques,
        COUNT(*) FILTER (WHERE "isBot")::int AS bots,
        COUNT(*) FILTER (WHERE kind = 'contact' AND NOT "isBot")::int AS contacts,
        COUNT(*) FILTER (WHERE kind = 'contribute' AND NOT "isBot")::int AS contributes,
        COUNT(*) FILTER (WHERE kind = 'share' AND NOT "isBot")::int AS shares,
        COUNT(*) FILTER (WHERE kind = 'lang' AND NOT "isBot")::int AS langSwitches
    FROM "ProjectFairPublicEvent"`;

const sinceOf = (period) => {
    const days = P.periodDays(period);
    return days ? new Date(Date.now() - days * 86400_000) : null;
};

/** Indicadores para un conjunto (un proyecto o la edición). `where` usa $1 y $2 (desde). */
const analyticsFor = async (whereSql, param, since) => {
    const args = [param, since];
    const base = `WHERE ${whereSql} AND ($2::timestamptz IS NULL OR "createdAt" >= $2)`;
    const [totals, bySource, byLang, byCountry, byDay, byDevice] = await Promise.all([
        db.query(`${statsTotalsSql} ${base}`, args),
        db.query(`SELECT source AS key, COUNT(*)::int AS n FROM "ProjectFairPublicEvent" ${base} AND kind = 'view' AND NOT "isBot" GROUP BY 1 ORDER BY 2 DESC`, args),
        db.query(`SELECT COALESCE(lang, 'es') AS key, COUNT(*)::int AS n FROM "ProjectFairPublicEvent" ${base} AND kind = 'view' AND NOT "isBot" GROUP BY 1 ORDER BY 2 DESC`, args),
        db.query(`SELECT COALESCE(country, '—') AS key, COUNT(*)::int AS n FROM "ProjectFairPublicEvent" ${base} AND kind = 'view' AND NOT "isBot" GROUP BY 1 ORDER BY 2 DESC LIMIT 20`, args),
        db.query(`SELECT to_char(("createdAt" AT TIME ZONE 'America/Bogota')::date, 'YYYY-MM-DD') AS day,
                         COUNT(*) FILTER (WHERE kind = 'view')::int AS views,
                         COUNT(*) FILTER (WHERE kind = 'view' AND source = 'qr')::int AS scans
                    FROM "ProjectFairPublicEvent" ${base} AND NOT "isBot" GROUP BY 1 ORDER BY 1`, args),
        db.query(`SELECT COALESCE(device, 'desconocido') AS key, COUNT(*)::int AS n FROM "ProjectFairPublicEvent" ${base} AND kind = 'view' AND NOT "isBot" GROUP BY 1 ORDER BY 2 DESC`, args),
    ]);
    const t = totals.rows[0] || {};
    return {
        totals: { ...t, conversions: (t.contacts || 0) + (t.contributes || 0) + (t.shares || 0) },
        bySource: bySource.rows.map(r => ({ ...r, label: P.SOURCE_LABELS[r.key] || r.key })),
        byLang: byLang.rows, byCountry: byCountry.rows, byDay: byDay.rows, byDevice: byDevice.rows,
    };
};

const linkView = (link, baseUrl) => ({
    code: link.code,
    status: link.status,
    url: P.publicUrlOf(baseUrl, link.code),
    qrUrl: P.qrUrlOf(baseUrl, link.code),
    publishedAt: link.publishedAt, publishedBy: link.publishedBy, firstPublishedAt: link.firstPublishedAt,
    version: link.publishedVersion || 0,
    retiredAt: link.retiredAt, retiredBy: link.retiredBy, retiredReason: link.retiredReason,
    options: {
        keepWhenArchived: link.keepWhenArchived !== false,
        showContactForm: link.showContactForm !== false,
        showBudget: link.showBudget !== false,
        contributeUrl: link.contributeUrl || '',
        contributeLabel: link.contributeLabel || '',
    },
    counters: {
        views: link.totalViews || 0, scans: link.qrScans || 0, uniques: link.uniqueVisitors || 0,
        bots: link.botHits || 0, conversions: link.conversions || 0, lastViewAt: link.lastViewAt || null,
    },
    createdAt: link.createdAt,
});

/** El estado completo de un proyecto para el modal del QR. */
const adminState = async (req, row, access) => {
    const link = await ensureLink(row, actorFrom(req, access));
    const baseUrl = await baseUrlFor(req, row.eventId);
    const [edition, header, current] = await Promise.all([
        editionInfo(row.eventId),
        translationHeaders([row.id]).then(m => m.get(row.id) || null),
        buildContentFor(row).catch(() => null),
    ]);
    const state = P.publicStateOf({ submission: row, link });
    const eligibility = P.publishEligibility(row);
    const published = link.status === 'published';
    return {
        submissionId: row.id,
        publicRef: row.publicRef,
        link: linkView(link, baseUrl),
        state: { key: state.state, label: state.label, visible: state.visible, reason: state.reason },
        pendingChanges: !!(published && current && link.contentFingerprint && current.fingerprint !== link.contentFingerprint),
        currentFingerprint: current?.fingerprint || null,
        eligibility,
        langs: { es: true, en: enAvailable(header), enVerifiedAt: enAvailable(header) ? header.approvedAt : null },
        project: {
            name: current?.content?.projectName?.text || row.projectName,
            club: current?.content?.club?.text || row.clubName,
            clubRegistered: row.clubName, district: P.districtLabel(row.district),
            workflowStatus: row.workflowStatus || 'received',
            summary: (current?.content?.blocks || []).find(b => b.key === 'summary')?.text || row.projectDescription || '',
        },
        edition,
        caps: { publish: !!access.edit, export: !!access.export },
    };
};

// GET /admin/postulaciones/:id/publicacion
export const getPublication = withSchema(async (req, res, { access }) => {
    const row = await loadScoped(req, res); if (!row) return;
    res.json(await adminState(req, row, access));
}, 'view');

/**
 * Publica (o vuelve a publicar) UN proyecto: fotografía de lo autorizado +
 * versión inmutable, bajo candado. Devuelve { ok, unchanged, version } o
 * { ok:false, status, error, code }. Lo usan el botón del modal y el lote.
 */
const publishRow = async (row, actor, { expectedFingerprint = '', note = null, auto = false } = {}) => {
    const elig = P.publishEligibility(row);
    if (!elig.ok) return { ok: false, status: 409, error: elig.reason, code: elig.code };
    const link = await ensureLink(row, actor);
    const { content, fingerprint } = await buildContentFor(row);
    if (expectedFingerprint && expectedFingerprint !== fingerprint) {
        return { ok: false, status: 409, error: 'El contenido del proyecto cambió mientras revisabas. Vuelve a abrir la vista previa antes de publicar.', code: 'changed' };
    }
    if (link.status === 'published' && link.contentFingerprint === fingerprint) return { ok: true, unchanged: true, code: link.code };
    const client = await db.pool.connect();
    let versionNumber;
    try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`project-public:${row.id}`]);
        const fresh = await client.query('SELECT * FROM "ProjectFairPublicLink" WHERE id = $1 FOR UPDATE', [link.id]);
        const cur = fresh.rows[0];
        if (cur.status === 'published' && cur.contentFingerprint === fingerprint) {
            await client.query('ROLLBACK');
            return { ok: true, unchanged: true, code: link.code };
        }
        versionNumber = (cur.publishedVersion || 0) + 1;
        await client.query(
            `INSERT INTO "ProjectFairPublicVersion" ("linkId", "submissionId", "versionNumber", content, fingerprint, note, "publishedBy", "publishedById")
             VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8)`,
            [cur.id, row.id, versionNumber, JSON.stringify(content), fingerprint, note, actor.name, actor.id],
        );
        await client.query(
            `UPDATE "ProjectFairPublicLink"
                SET status = 'published', content = $2::jsonb, "contentFingerprint" = $3, "publishedVersion" = $4,
                    "publishedAt" = NOW(), "publishedBy" = $5, "firstPublishedAt" = COALESCE("firstPublishedAt", NOW()),
                    "retiredAt" = NULL, "retiredBy" = NULL, "retiredReason" = NULL, "updatedAt" = NOW()
              WHERE id = $1`,
            [cur.id, JSON.stringify(content), fingerprint, versionNumber, actor.name],
        );
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
    await audit(row.id, row.eventId, auto ? 'auto_published' : (versionNumber > 1 ? 'republished' : 'published'), { version: versionNumber, fingerprint, note }, actor);
    await logEvent(row.id, {
        type: 'public_published', title: auto ? 'Ficha pública publicada automáticamente (primer escaneo del QR)' : (versionNumber > 1 ? 'Ficha pública actualizada' : 'Ficha pública publicada'),
        detail: `Versión pública ${versionNumber} del proyecto (código ${link.code}).${note ? ` Nota: ${note}` : ''}`,
        actor, metadata: { code: link.code, version: versionNumber },
    });
    return { ok: true, version: versionNumber, code: link.code };
};

// POST /admin/postulaciones/:id/publicacion/publicar  { note, expectedFingerprint }
export const publishProject = withSchema(async (req, res, { access }) => {
    const row = await loadScoped(req, res); if (!row) return;
    const r = await publishRow(row, actorFrom(req, access), {
        expectedFingerprint: clean(req.body?.expectedFingerprint, 64), note: clean(req.body?.note, 500) || null,
    });
    if (!r.ok) return res.status(r.status).json({ error: r.error, code: r.code });
    res.json({ ok: true, ...(r.unchanged ? { unchanged: true } : { version: r.version }), state: await adminState(req, row, access) });
}, 'edit');

// POST /admin/publicacion/publicar-lote   { ids?: [], scope: 'selected'|'all' }
// v4.1420 — Publicar las fichas de varios proyectos de una vez. Uno por uno,
// cada uno con su candado y su versión; lo no publicable (borrador, retirado,
// rechazado, archivado) se omite y se informa. Lo ya publicado sin cambios no
// crea otra versión. Los retirados por el comité NO se vuelven a publicar en
// lote: eso fue una decisión con motivo y se deshace de a uno.
export const publishBulk = withSchema(async (req, res, { access }) => {
    const scope = clean(req.body?.scope, 12) === 'all' ? 'all' : 'selected';
    const evento = clean(req.query?.evento, 60);
    let rows;
    if (scope === 'all') {
        if (!evento) return res.status(400).json({ error: 'Abre una edición para publicar sus proyectos.' });
        ({ rows } = await db.query('SELECT * FROM "ProjectFairSubmission" WHERE "eventId" = $1 AND "archivedAt" IS NULL ORDER BY "clubName", "createdAt" LIMIT 500', [evento]));
    } else {
        const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(x => clean(x, 80)).filter(Boolean))].slice(0, 500);
        if (!ids.length) return res.status(400).json({ error: 'Selecciona al menos un proyecto.' });
        ({ rows } = await db.query('SELECT * FROM "ProjectFairSubmission" WHERE id = ANY($1::text[])', [ids]));
        rows = rows.filter(r => !evento || !r.eventId || r.eventId === evento);
    }
    const actor = actorFrom(req, access);
    const summary = { published: 0, unchanged: 0, skipped: [] };
    for (const row of rows) {
        const existing = await linkBySubmission(row.id);
        if (existing?.status === 'retired') { summary.skipped.push({ id: row.id, publicRef: row.publicRef, reason: 'Retirada por el comité: se vuelve a publicar desde su código QR.' }); continue; }
        const r = await publishRow(row, actor);
        if (!r.ok) summary.skipped.push({ id: row.id, publicRef: row.publicRef, reason: r.error });
        else if (r.unchanged) summary.unchanged += 1;
        else summary.published += 1;
    }
    res.json({ ok: true, total: rows.length, ...summary });
}, 'edit');

// POST /admin/postulaciones/:id/publicacion/retirar  { reason }
export const retireProject = withSchema(async (req, res, { access }) => {
    const row = await loadScoped(req, res); if (!row) return;
    const actor = actorFrom(req, access);
    const reason = clean(req.body?.reason, 500);
    if (reason.length < 10) return res.status(400).json({ error: 'Escribe el motivo (mínimo 10 caracteres): queda en el historial.' });
    const link = await ensureLink(row, actor);
    if (link.status === 'retired') return res.json({ ok: true, unchanged: true, state: await adminState(req, row, access) });
    await db.query(
        `UPDATE "ProjectFairPublicLink" SET status = 'retired', "retiredAt" = NOW(), "retiredBy" = $2, "retiredReason" = $3, "updatedAt" = NOW() WHERE id = $1`,
        [link.id, actor.name, reason],
    );
    await audit(row.id, row.eventId, 'retired', { reason }, actor);
    await logEvent(row.id, {
        type: 'public_retired', title: 'Ficha pública retirada',
        detail: `El código ${link.code} muestra ahora «proyecto no disponible». Motivo: ${reason}`, actor, metadata: { code: link.code },
    });
    res.json({ ok: true, state: await adminState(req, row, access) });
}, 'edit');

// PUT /admin/postulaciones/:id/publicacion/opciones
export const savePublicationOptions = withSchema(async (req, res, { access }) => {
    const row = await loadScoped(req, res); if (!row) return;
    const actor = actorFrom(req, access);
    const link = await ensureLink(row, actor);
    const b = req.body || {};
    const contributeUrl = P.cleanContributeUrl(b.contributeUrl);
    if (contributeUrl === null) return res.status(400).json({ error: 'El enlace para contribuir debe ser una dirección https:// completa.' });
    const next = {
        keepWhenArchived: b.keepWhenArchived !== false,
        showContactForm: b.showContactForm !== false,
        showBudget: b.showBudget !== false,
        contributeUrl: contributeUrl || null,
        contributeLabel: clean(b.contributeLabel, 80) || null,
    };
    await db.query(
        `UPDATE "ProjectFairPublicLink" SET "keepWhenArchived" = $2, "showContactForm" = $3, "showBudget" = $4,
                "contributeUrl" = $5, "contributeLabel" = $6, "updatedAt" = NOW() WHERE id = $1`,
        [link.id, next.keepWhenArchived, next.showContactForm, next.showBudget, next.contributeUrl, next.contributeLabel],
    );
    await audit(row.id, row.eventId, 'options', next, actor);
    res.json({ ok: true, state: await adminState(req, row, access) });
}, 'edit');

// GET /admin/postulaciones/:id/publicacion/analitica?period=30d
export const getProjectAnalytics = withSchema(async (req, res) => {
    const row = await loadScoped(req, res); if (!row) return;
    const period = clean(req.query?.period, 6) || '30d';
    const data = await analyticsFor('"submissionId" = $1', row.id, sinceOf(period));
    res.json({ period, ...data });
}, 'view');

// GET /admin/publicacion/vista-previa/:code — lo que se publicaría HOY.
// No registra visitas: es la previsualización administrativa.
export const getAdminPreview = withSchema(async (req, res) => {
    noStore(res);
    const { link, row } = await loadByCode(req.params.code);
    const evento = clean(req.query?.evento, 60);
    if (!link || !row || (evento && row.eventId && row.eventId !== evento)) return res.status(404).json({ error: 'No encontramos este proyecto.' });
    const { content } = await buildContentFor(row);
    const payload = await fichaPayload({ req, row, link, content, preview: true });
    const real = P.publicStateOf({ submission: row, link });
    res.json({ ...payload, preview: true, publicState: real.state, publicStateLabel: real.label });
}, 'view');

// POST /admin/publicacion/codigos   { ids?: [], scope: 'selected'|'all', includeLogo?: bool }
export const getBulkCodes = withSchema(async (req, res, { access }) => {
    const scope = clean(req.body?.scope, 12) === 'all' ? 'all' : 'selected';
    const evento = clean(req.query?.evento, 60);
    let rows;
    if (scope === 'all') {
        if (!evento) return res.status(400).json({ error: 'Abre una edición para descargar todos sus códigos.' });
        ({ rows } = await db.query(
            `SELECT * FROM "ProjectFairSubmission"
              WHERE "eventId" = $1 AND "archivedAt" IS NULL
                AND COALESCE("workflowStatus", 'received') NOT IN ('draft', 'withdrawn', 'rejected')
              ORDER BY "clubName", "projectIndex" NULLS FIRST, "createdAt" LIMIT 500`,
            [evento],
        ));
    } else {
        const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(x => clean(x, 80)).filter(Boolean))].slice(0, 500);
        if (!ids.length) return res.status(400).json({ error: 'Selecciona al menos un proyecto.' });
        ({ rows } = await db.query('SELECT * FROM "ProjectFairSubmission" WHERE id = ANY($1::text[])', [ids]));
        rows = rows.filter(r => !evento || !r.eventId || r.eventId === evento);
    }
    const actor = actorFrom(req, access);
    const eventId = evento || rows[0]?.eventId || null;
    const [baseUrl, edition, headers] = await Promise.all([
        baseUrlFor(req, eventId), editionInfo(eventId), translationHeaders(rows.map(r => r.id)),
    ]);
    const items = [];
    for (const row of rows) {
        const link = await ensureLink(row, actor);
        const state = P.publicStateOf({ submission: row, link });
        const c = link.content || null;
        items.push({
            id: row.id, publicRef: row.publicRef, code: link.code,
            url: P.publicUrlOf(baseUrl, link.code), qrUrl: P.qrUrlOf(baseUrl, link.code),
            // Lo PUBLICADO si lo hay (es lo que verá quien escanee); si no, lo inscrito.
            projectName: c?.projectName?.text || row.projectName || '',
            clubName: c?.club?.text || row.clubName || '',
            clubRegistered: row.clubName || '',
            district: P.districtLabel(row.district),
            summary: (c?.blocks || []).find(b => b.key === 'summary')?.text || row.projectDescription || '',
            state: state.state, stateLabel: state.label,
            en: enAvailable(headers.get(row.id)),
        });
    }
    const logo = req.body?.includeLogo === true ? await fairLogoOf(eventId) : null;
    res.json({ edition, baseUrl, logo, items });
}, 'export');

const DOWNLOAD_ACTIONS = new Set(['download_png', 'download_svg', 'download_print_pdf', 'download_print_png', 'bulk_zip', 'bulk_print', 'links_csv', 'copy_link', 'share']);

// POST /admin/publicacion/descargas  { action, ids, detail }
export const logDownload = withSchema(async (req, res, { access }) => {
    const action = clean(req.body?.action, 30);
    if (!DOWNLOAD_ACTIONS.has(action)) return res.status(400).json({ error: 'Acción no válida.' });
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(x => clean(x, 80)).filter(Boolean).slice(0, 500);
    const actor = actorFrom(req, access);
    const evento = clean(req.query?.evento, 60) || null;
    if (ids.length === 1) await audit(ids[0], evento, action, { format: clean(req.body?.format, 20) || null }, actor);
    else await audit(null, evento, action, { count: ids.length, ids: ids.slice(0, 100), format: clean(req.body?.format, 20) || null }, actor);
    res.json({ ok: true });
}, 'view');

// GET /admin/publicacion/analitica?period=30d  — consolidado de la edición
export const getEditionAnalytics = withSchema(async (req, res) => {
    const evento = clean(req.query?.evento, 60);
    if (!evento) return res.status(400).json({ error: 'Abre una edición para ver su analítica.' });
    const period = clean(req.query?.period, 6) || '30d';
    const since = sinceOf(period);
    const data = await analyticsFor('"eventId" = $1', evento, since);
    const [projects, links] = await Promise.all([
        db.query(
            `SELECT e."submissionId" AS id,
                    COUNT(*) FILTER (WHERE kind = 'view')::int AS views,
                    COUNT(*) FILTER (WHERE kind = 'view' AND source = 'qr')::int AS scans,
                    COUNT(DISTINCT "visitorKey") FILTER (WHERE kind = 'view')::int AS uniques,
                    COUNT(*) FILTER (WHERE kind = 'view' AND lang = 'en')::int AS "viewsEn",
                    COUNT(*) FILTER (WHERE kind IN ('contact', 'contribute', 'share'))::int AS conversions
               FROM "ProjectFairPublicEvent" e
              WHERE e."eventId" = $1 AND NOT e."isBot" AND ($2::timestamptz IS NULL OR e."createdAt" >= $2)
              GROUP BY 1 ORDER BY 2 DESC LIMIT 200`,
            [evento, since],
        ),
        db.query(
            `SELECT COUNT(*)::int AS codes,
                    COUNT(*) FILTER (WHERE l.status = 'published')::int AS published,
                    COUNT(*) FILTER (WHERE l.status = 'retired')::int AS retired
               FROM "ProjectFairPublicLink" l WHERE l."eventId" = $1`,
            [evento],
        ),
    ]);
    const ids = projects.rows.map(r => r.id);
    const names = ids.length
        ? (await db.query('SELECT s.id, s."publicRef", s."projectName", s."clubName", l.code, l.content FROM "ProjectFairSubmission" s LEFT JOIN "ProjectFairPublicLink" l ON l."submissionId" = s.id WHERE s.id = ANY($1::text[])', [ids])).rows
        : [];
    const byId = new Map(names.map(n => [n.id, n]));
    res.json({
        period, ...data,
        links: links.rows[0] || { codes: 0, published: 0, retired: 0 },
        projects: projects.rows.map(r => {
            const n = byId.get(r.id) || {};
            return { ...r, code: n.code || null, publicRef: n.publicRef || null, projectName: n.content?.projectName?.text || n.projectName || '', clubName: n.content?.club?.text || n.clubName || '' };
        }),
    });
}, 'view');

// El código y el estado de cada fila del listado viven en
// `server/lib/projectPublicStore.js` (sin importar este controlador: el
// controlador del listado lo usa y este importa a aquél).
export { loadPublicLinksCompact } from '../lib/projectPublicStore.js';

// Para pruebas: los días se agrupan con la misma función que los enlaces.
export const _dayKey = dayKey;
