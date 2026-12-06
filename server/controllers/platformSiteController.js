// ════════════════════════════════════════════════════════════════════
// Sitio web de Club Platform — el controlador (v4.1348.0)
//
// El sitio institucional de la PLATAFORMA: se crea, edita, revisa, publica y
// revierte desde el panel central. Cada operación se valida AQUÍ, no en el
// navegador: el rol sale de la sesión (administrador central) o de
// `PlatformSiteMember` (editor / revisor), leído de la base en cada petición
// para que quitar un acceso surta efecto en el acto.
//
// Lo público sólo responde con la versión PUBLICADA y sólo si el sitio está
// «en vivo»; el borrador se ve con un token firmado de una hora.
// ════════════════════════════════════════════════════════════════════
import crypto from 'crypto';
import dns from 'dns';
import { JWT_SECRET } from '../middleware/auth.js';
import S from '../lib/platformSiteStore.js';
import { resetLiveSiteCache } from '../lib/platformSiteServe.js';
import {
    shapeSite, validateSite, publishChecklist, resolvePage, contactContent, contactFaq, newBlock, newPage, pageStructuredData, sitemapXml, robotsTxt, can, canPublishNow, shapeBlock,
    BLOCK_TYPES, BACKGROUNDS, ICONS, SPACINGS, ANIMATIONS, BUTTON_ACTIONS, ACCENTS, ROLES, ASSIGNABLE_ROLES, REVIEW_STATES, RESERVED_SLUGS, PLATFORM_FACTS,
    PLATFORM_SITE_TYPE, PLATFORM_SITE_TYPE_LABEL, ADMIN_HOST, normalizeHost, isCentralAdmin,
} from '../lib/platformSiteSpec.js';

console.log('[platform-site] v4.1437.0 cargado — Sitio web de Club Platform (con la página «Soluciones → Distritos» y sus siete bloques): borrador, vista previa firmada, revisión, publicación y reversión');

const actorOf = (req) => ({ id: req.user?.id || null, name: req.user?.name || req.user?.email || 'Administración' });
const fail = (res, e) => { console.error('[platform-site]', e); res.status(500).json({ error: 'No se pudo completar la operación.' }); };
const hostOf = (req) => normalizeHost(String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].split(':')[0]);

/** El rol de quien pide: `admin` (central), `editor`, `reviewer` o `null`. */
export async function roleOf(req) {
    if (!req.user) return null;
    if (isCentralAdmin(req.user)) return 'admin';
    return S.memberRole({ userId: req.user.id, email: req.user.email });
}

/** Barrera de toda ruta del panel: sin rol, 403; sin la habilidad, 403. */
const guard = (ability) => async (req, res, next) => {
    try {
        const role = await roleOf(req);
        if (!role || !can(role, ability)) {
            console.warn(`[platform-site] "${req.user?.email || req.user?.id}" sin «${ability}» en ${req.method} ${req.originalUrl}`);
            return res.status(403).json({ error: 'No tienes acceso al sitio institucional de Club Platform.', code: 'NO_PLATFORM_SITE_ACCESS' });
        }
        req.platformRole = role;
        next();
    } catch (e) { fail(res, e); }
};
export const canView = guard('view');
export const canEdit = guard('edit');
export const canReview = guard('review');
export const canPublish = guard('publish');
export const canDomain = guard('domain');
export const canMembers = guard('members');
export const canLeads = guard('leads');

// ─── Vista previa firmada ──────────────────────────────────────────────

const PREVIEW_TTL_MS = 60 * 60 * 1000;
const sign = (exp) => crypto.createHmac('sha256', JWT_SECRET).update(`platform-site.preview.${exp}`).digest('hex');
export const signPreview = (now = Date.now()) => { const exp = now + PREVIEW_TTL_MS; return `${exp}.${sign(exp)}`; };
export const verifyPreview = (token, now = Date.now()) => {
    const [exp, sig] = String(token || '').split('.');
    if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now) return false;
    const esperado = sign(exp);
    return sig.length === esperado.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(esperado));
};

// ════════════════════════════════════════════════════════════════════
// PÚBLICO
// ════════════════════════════════════════════════════════════════════

const sourcesFor = async (config) => {
    const blocks = config.pages.flatMap(p => p.blocks.filter(b => b.enabled));
    // v4.1375: los sitios incluidos a mano en la franja aunque no cumplan el criterio.
    const forced = [...new Set(blocks.filter(b => b.type === 'logos').flatMap(b => b.content.includeIds || []))];
    const logoSites = forced.length ? await S.forcedLogoSites(forced) : [];
    // v4.1371: la franja automática necesita TODOS los sitios activos con dominio conectado.
    if (blocks.some(b => b.type === 'logos' && b.content.mode === 'auto')) return { sites: await S.ecosystemSites(), logoSites };
    const ids = [...new Set(blocks.filter(b => b.type === 'sites' || b.type === 'logos').flatMap(b => b.content.siteIds))];
    return { sites: await S.ecosystemSites(ids), logoSites };
};

// GET /public?path=/&t=
export const publicPage = async (req, res) => {
    try {
        const site = await S.getSite();
        const preview = Boolean(req.query.t) && verifyPreview(req.query.t);
        if (!site) return res.status(404).json({ live: false, exists: false });
        const config = preview ? site.draft : (site.publicLive ? site.published : null);
        if (!config) return res.status(404).json({ live: false, exists: true });
        const slug = String(req.query.path || '/').replace(/^\/+|\/+$/g, '').slice(0, 80);
        const base = preview ? '/vista-previa/sitio-institucional' : '';
        const page = resolvePage(config, slug, await sourcesFor(config), { preview, base });
        if (!page) return res.status(404).json({ live: site.publicLive, exists: true, notFound: true });
        // La vista previa nunca se guarda en caché ni se indexa.
        // v4.1367: SIN caché en el CDN. Con cinco minutos de caché más diez de «stale»
        // un cambio publicado tardaba hasta 15 minutos en verse en clubplatform.org.
        res.set('Cache-Control', preview ? 'no-store' : 'no-cache, max-age=0, must-revalidate');
        if (preview) res.set('X-Robots-Tag', 'noindex, nofollow');
        res.json({
            live: site.publicLive, preview, host: site.publicHost, page,
            // v4.1437: la organización en la portada y el FAQPage de la página que lo pida.
            jsonLd: preview ? null : pageStructuredData(config, config.pages.find(p => p.id === page.page.id), site.publicHost),
            version: preview ? null : site.publishedVersion,
        });
    } catch (e) { fail(res, e); }
};

// GET /public/contact → los textos de la página /contacto y las preguntas frecuentes publicadas (v4.1374)
export const publicContact = async (_req, res) => {
    try {
        const site = await S.getSite();
        if (!site?.publicLive || !site.published) return res.status(404).json({ live: false });
        res.set('Cache-Control', 'no-cache, max-age=0, must-revalidate');
        res.json({ contact: contactContent(site.published), faq: contactFaq(site.published) });
    } catch (e) { fail(res, e); }
};

// GET /public/sitemap.xml · /public/robots.txt
export const publicSitemap = async (_req, res) => {
    try {
        const site = await S.getSite();
        if (!site?.published || !site.publicLive) return res.status(404).type('text/plain').send('Not found');
        res.type('application/xml').set('Cache-Control', 'public, max-age=600').send(sitemapXml(site.published, site.publicHost, site.publishedAt ? new Date(site.publishedAt).toISOString() : null));
    } catch (e) { fail(res, e); }
};
export const publicRobots = async (_req, res) => {
    try {
        const site = await S.getSite();
        res.type('text/plain').set('Cache-Control', 'public, max-age=600').send(robotsTxt(site?.publicHost || 'clubplatform.org', { live: Boolean(site?.published && site.publicLive) }));
    } catch (e) { fail(res, e); }
};

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max);
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// POST /public/lead
export const publicLead = async (req, res) => {
    try {
        const b = req.body || {};
        // Trampa para robots: un campo que una persona no ve ni rellena.
        if (clean(b.website, 200)) return res.json({ ok: true });
        const site = await S.getSite();
        const preview = Boolean(b.t) && verifyPreview(b.t);
        if (!site || (!preview && !(site.publicLive && site.published))) return res.status(404).json({ error: 'El formulario no está disponible.' });
        const config = preview ? site.draft : site.published;
        // v4.1374: el formulario vive en /contacto; sus textos salen del contenedor de contacto, visible u oculto.
        const contact = { content: contactContent(config) };
        if (!contact.content.formEnabled) return res.status(404).json({ error: 'El formulario no está disponible.' });
        const lead = {
            name: clean(b.name, 120), email: clean(b.email, 160).toLowerCase(), organization: clean(b.organization, 160), roleTitle: clean(b.roleTitle, 120),
            country: clean(b.country, 80), phone: clean(b.phone, 40), message: String(b.message ?? '').trim().slice(0, 2000), pagePath: clean(b.pagePath, 200),
            consentText: contact.content.consentText,
        };
        const errors = [];
        if (lead.name.length < 2) errors.push({ field: 'name', message: 'Escribe tu nombre.' });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(lead.email)) errors.push({ field: 'email', message: 'Escribe un correo válido.' });
        if (b.consent !== true) errors.push({ field: 'consent', message: 'Necesitamos tu autorización para responderte.' });
        if (errors.length) return res.status(400).json({ error: errors[0].message, errors });
        // En vista previa el formulario se prueba, pero no escribe ni envía nada.
        if (preview) return res.json({ ok: true, preview: true, message: contact.content.successMessage });
        if (await S.recentLeadCount(lead.email) >= 3) return res.status(429).json({ error: 'Ya recibimos tus solicitudes. Te responderemos por correo.' });
        const row = await S.createLead(lead);
        const to = config.settings.contact.email;
        if (to) {
            // El aviso no decide el resultado: la solicitud ya quedó guardada.
            (async () => {
                try {
                    const { default: EmailService } = await import('../services/EmailService.js');
                    await EmailService.sendPlatformEmail({
                        to, replyTo: lead.email, subject: `Solicitud de información — ${lead.name}`,
                        html: `<p>Nueva solicitud desde el sitio de Club Platform.</p><ul><li><b>Nombre:</b> ${esc(lead.name)}</li><li><b>Correo:</b> ${esc(lead.email)}</li><li><b>Organización:</b> ${esc(lead.organization || '—')}</li><li><b>Cargo:</b> ${esc(lead.roleTitle || '—')}</li><li><b>País:</b> ${esc(lead.country || '—')}</li><li><b>Teléfono:</b> ${esc(lead.phone || '—')}</li></ul><p>${esc(lead.message || '').replace(/\n/g, '<br>')}</p><p>Gestiónala en https://${ADMIN_HOST}/admin/sitio-institucional</p>`,
                    });
                    await S.markLeadNotified(row.id);
                } catch (e) { console.error('[platform-site] no se pudo avisar de la solicitud:', e.message); }
            })();
        }
        res.json({ ok: true, message: contact.content.successMessage });
    } catch (e) { fail(res, e); }
};

// POST /public/visit  { path, first }
// GET /public/logo/:id  (v4.1372)
// El logotipo de un sitio de la franja, RECORTADO de su margen y a una altura
// fija: así la rueda de Rotary de cada logo sale del mismo tamaño. Sólo sirve
// el logotipo guardado de un sitio activo del ecosistema (nunca una URL que
// llegue en la petición) y sólo por https.
const LOGO_MAX_BYTES = 8 * 1024 * 1024;
const LOGO_HEIGHT = 160;
const logoCache = new Map();
export const logoHostAllowed = (url) => {
    try {
        const u = new URL(String(url));
        if (u.protocol !== 'https:') return false;
        const h = u.hostname.toLowerCase();
        if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
        if (/^[\d.]+$/.test(h) || h.includes(':')) return false; // sin IP literales
        return true;
    } catch { return false; }
};
export const publicLogo = async (req, res) => {
    try {
        const id = String(req.params.id || '').slice(0, 80);
        const [site] = id ? await S.forcedLogoSites([id]) : [];
        if (!site?.logo || !logoHostAllowed(site.logo)) return res.status(404).set('Cache-Control', 'no-store').end();
        let out = logoCache.get(site.logo);
        if (!out) {
            const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 8000);
            let buf;
            try {
                const r = await fetch(site.logo, { signal: ctrl.signal, redirect: 'follow' });
                if (!r.ok) return res.status(404).set('Cache-Control', 'no-store').end();
                if (Number(r.headers.get('content-length') || 0) > LOGO_MAX_BYTES) return res.status(413).end();
                buf = Buffer.from(await r.arrayBuffer());
            } finally { clearTimeout(timer); }
            if (buf.length > LOGO_MAX_BYTES) return res.status(413).end();
            const sharp = (await import('sharp')).default;
            try { out = await sharp(buf).trim({ threshold: 18 }).resize({ height: LOGO_HEIGHT }).png().toBuffer(); }
            catch { out = await sharp(buf).resize({ height: LOGO_HEIGHT }).png().toBuffer(); }
            if (logoCache.size > 300) logoCache.clear();
            logoCache.set(site.logo, out);
        }
        res.set('Content-Type', 'image/png').set('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400').send(out);
    } catch { res.status(404).set('Cache-Control', 'no-store').end(); }
};

export const publicVisit = async (req, res) => {
    try {
        const site = await S.getSite();
        // Sólo cuenta el sitio en vivo, y nunca una petición con sesión del panel:
        // el tráfico administrativo no es una visita.
        if (site?.publicLive && site.published && !req.headers.authorization) {
            const path = `/${String(req.body?.path || '/').replace(/^\/+|\/+$/g, '').slice(0, 80)}`;
            const known = site.published.pages.some(p => `/${p.slug}` === path && p.enabled);
            if (known) await S.recordVisit(path, { firstToday: req.body?.first === true });
        }
        res.status(204).end();
    } catch { res.status(204).end(); }
};

// ════════════════════════════════════════════════════════════════════
// PANEL
// ════════════════════════════════════════════════════════════════════

const catalogs = () => ({ blockTypes: BLOCK_TYPES, backgrounds: BACKGROUNDS, icons: ICONS, spacings: SPACINGS, animations: ANIMATIONS, buttonActions: BUTTON_ACTIONS, accents: ACCENTS, roles: ROLES, assignableRoles: ASSIGNABLE_ROLES, reviewStates: REVIEW_STATES, reservedSlugs: RESERVED_SLUGS });

const payload = async (role) => {
    const site = await S.getSite();
    const abilities = ROLES[role]?.abilities || [];
    if (!site) return { exists: false, role, roleLabel: ROLES[role]?.label, abilities, siteType: PLATFORM_SITE_TYPE, siteTypeLabel: PLATFORM_SITE_TYPE_LABEL, adminHost: ADMIN_HOST, catalogs: catalogs() };
    const sources = await sourcesFor(site.draft);
    const notes = {};
    for (const p of site.draft.pages) {
        const r = resolvePage(site.draft, p.slug, sources, { preview: true });
        for (const b of r?.blocks || []) notes[b.id] = { ready: b.ready, notes: b.notes };
    }
    const checklist = publishChecklist(site.draft);
    const gate = canPublishNow({ role, requireReview: site.requireReview, reviewStatus: site.reviewStatus, reviewedVersion: site.reviewedVersion, draftVersion: site.draftVersion });
    return {
        exists: true, role, roleLabel: ROLES[role]?.label, abilities,
        siteType: PLATFORM_SITE_TYPE, siteTypeLabel: PLATFORM_SITE_TYPE_LABEL, adminHost: ADMIN_HOST,
        name: site.name, draft: site.draft, hasPublished: Boolean(site.published),
        draftVersion: site.draftVersion, publishedVersion: site.publishedVersion,
        unpublishedChanges: !site.published || Number(site.publishedDraftVersion) !== Number(site.draftVersion),
        status: !site.published ? 'draft' : (site.publicLive ? 'live' : 'published_private'),
        review: { required: site.requireReview, status: site.reviewStatus, note: site.reviewNote, reviewedVersion: site.reviewedVersion, reviewedByName: site.reviewedByName, reviewedAt: site.reviewedAt, current: Number(site.reviewedVersion) === Number(site.draftVersion) },
        publish: { allowed: gate.ok && checklist.ok, reason: gate.ok ? (checklist.ok ? '' : checklist.blocking[0]) : gate.reason, checklist },
        domain: { publicHost: site.publicHost, publicLive: site.publicLive, liveAt: site.liveAt, liveByName: site.liveByName },
        seo: { title: Boolean(site.draft.settings.seo.title || site.draft.pages[0].seo.title), description: Boolean(site.draft.settings.seo.description || site.draft.pages[0].seo.description), image: Boolean(site.draft.settings.seo.image || site.draft.pages[0].seo.image) },
        createdByName: site.createdByName, createdAt: site.createdAt, updatedByName: site.updatedByName, updatedAt: site.updatedAt, publishedByName: site.publishedByName, publishedAt: site.publishedAt,
        notes, catalogs: catalogs(),
    };
};

// GET /admin
export const adminGet = async (req, res) => { try { res.json(await payload(req.platformRole)); } catch (e) { fail(res, e); } };

// GET /admin/access → para el menú: ¿esta sesión ve el módulo? (nunca 403)
export const adminAccess = async (req, res) => {
    try { const role = await roleOf(req); res.json({ role, abilities: ROLES[role]?.abilities || [] }); }
    catch { res.json({ role: null, abilities: [] }); }
};

// POST /admin/create
export const adminCreate = async (req, res) => {
    try {
        const r = await S.createSite({ actor: actorOf(req) });
        res.status(r.created ? 201 : 200).json({ ...(await payload(req.platformRole)), created: r.created });
    } catch (e) { fail(res, e); }
};

const conflict = (res, current) => res.status(409).json({ error: 'Otra persona guardó el sitio mientras lo editabas. Recarga para ver sus cambios y vuelve a aplicar los tuyos.', code: 'SITE_CONFLICT', current: current ? { draftVersion: current.draftVersion, updatedByName: current.updatedByName, updatedAt: current.updatedAt } : null });

// PUT /admin/draft  { site, baseVersion }
export const adminSaveDraft = async (req, res) => {
    try {
        const site = shapeSite(req.body?.site);
        const juicio = validateSite(site);
        if (!juicio.ok) return res.status(400).json({ error: juicio.errors[0].message, errors: juicio.errors });
        const r = await S.saveDraft(site, { actor: actorOf(req), baseVersion: req.body?.baseVersion });
        if (!r.ok) return conflict(res, r.current);
        res.json(await payload(req.platformRole));
    } catch (e) { fail(res, e); }
};

// POST /admin/review/submit  { baseVersion, note }   (editor → revisión)
export const adminSubmitReview = async (req, res) => {
    try {
        const site = await S.getSite();
        if (!site) return res.status(404).json({ error: 'El sitio institucional todavía no existe.' });
        const check = publishChecklist(site.draft);
        if (!check.ok) return res.status(400).json({ error: check.blocking[0], errors: check.blocking });
        const r = await S.setReview('in_review', { actor: actorOf(req), baseVersion: req.body?.baseVersion, note: req.body?.note });
        if (!r.ok) return conflict(res, null);
        res.json(await payload(req.platformRole));
    } catch (e) { fail(res, e); }
};

// POST /admin/review/decide  { decision: 'approved' | 'changes_requested', baseVersion, note }
export const adminDecideReview = async (req, res) => {
    try {
        const decision = req.body?.decision;
        if (!['approved', 'changes_requested'].includes(decision)) return res.status(400).json({ error: 'Decisión no válida.' });
        if (decision === 'changes_requested' && !String(req.body?.note || '').trim()) return res.status(400).json({ error: 'Explica qué cambios hacen falta.' });
        const r = await S.setReview(decision, { actor: actorOf(req), baseVersion: req.body?.baseVersion, note: req.body?.note });
        if (!r.ok) return conflict(res, null);
        res.json(await payload(req.platformRole));
    } catch (e) { fail(res, e); }
};

// POST /admin/publish  { baseVersion, note }
export const adminPublish = async (req, res) => {
    try {
        const site = await S.getSite();
        if (!site) return res.status(404).json({ error: 'El sitio institucional todavía no existe.' });
        const gate = canPublishNow({ role: req.platformRole, requireReview: site.requireReview, reviewStatus: site.reviewStatus, reviewedVersion: site.reviewedVersion, draftVersion: site.draftVersion });
        if (!gate.ok) return res.status(403).json({ error: gate.reason, code: 'REVIEW_REQUIRED' });
        const check = publishChecklist(site.draft);
        if (!check.ok) return res.status(400).json({ error: check.blocking[0], errors: check.blocking });
        const r = await S.publish({ actor: actorOf(req), baseVersion: req.body?.baseVersion, note: String(req.body?.note || '').slice(0, 300) });
        if (!r.ok) return r.conflict ? conflict(res, null) : res.status(400).json({ error: r.error });
        resetLiveSiteCache();
        res.json(await payload(req.platformRole));
    } catch (e) { fail(res, e); }
};

// PUT /admin/save-publish  { site, baseVersion, note? }  (administrador central)
// Guardar y publicar en UN paso: el ajuste queda en vivo sin borrador intermedio,
// sin revisión y sin nota obligatoria. Sigue dejando versión inmutable y bitácora.
export const adminSaveAndPublish = async (req, res) => {
    try {
        const cur = await S.getSite();
        if (!cur) return res.status(404).json({ error: 'El sitio institucional todavía no existe.' });
        let base = req.body?.baseVersion;
        if (req.body?.site) {
            const site = shapeSite(req.body.site);
            const juicio = validateSite(site);
            if (!juicio.ok) return res.status(400).json({ error: juicio.errors[0].message, errors: juicio.errors });
            const check = publishChecklist(site);
            if (!check.ok) return res.status(400).json({ error: check.blocking[0], errors: check.blocking });
            const r = await S.saveDraft(site, { actor: actorOf(req), baseVersion: base });
            if (!r.ok) return conflict(res, r.current);
            base = r.site.draftVersion;
        } else {
            const check = publishChecklist(cur.draft);
            if (!check.ok) return res.status(400).json({ error: check.blocking[0], errors: check.blocking });
        }
        const after = await S.getSite();
        if (after.published && Number(after.publishedDraftVersion) === Number(after.draftVersion)) return res.json(await payload(req.platformRole));
        const p = await S.publish({ actor: actorOf(req), baseVersion: base, note: String(req.body?.note || 'Publicación directa desde el panel').slice(0, 300) });
        if (!p.ok) return p.conflict ? conflict(res, null) : res.status(400).json({ error: p.error });
        resetLiveSiteCache();
        res.json(await payload(req.platformRole));
    } catch (e) { fail(res, e); }
};

// GET /admin/versions
export const adminVersions = async (_req, res) => { try { res.json({ versions: await S.versions() }); } catch (e) { fail(res, e); } };

// POST /admin/versions/restore  { version } → al BORRADOR
export const adminRestore = async (req, res) => {
    try {
        const r = await S.restoreToDraft(req.body?.version, { actor: actorOf(req) });
        if (!r.ok) return r.conflict ? conflict(res, r.current) : res.status(400).json({ error: r.error });
        res.json(await payload(req.platformRole));
    } catch (e) { fail(res, e); }
};

// POST /admin/rollback  { version, note } → vuelve a PUBLICAR esa versión
export const adminRollback = async (req, res) => {
    try {
        const note = String(req.body?.note || '').trim().slice(0, 300);
        if (!note) return res.status(400).json({ error: 'Indica el motivo de la reversión.' });
        const r = await S.rollback(req.body?.version, { actor: actorOf(req), note });
        if (!r.ok) return res.status(400).json({ error: r.error });
        res.json(await payload(req.platformRole));
    } catch (e) { fail(res, e); }
};

// POST /admin/preview-token
export const adminPreviewToken = async (_req, res) => res.json({ token: signPreview(), path: '/vista-previa/sitio-institucional' });

// PUT /admin/config  { publicHost?, requireReview?, publicLive? }
export const adminConfig = async (req, res) => {
    try {
        const b = req.body || {};
        // Activar el sitio en el dominio público es la decisión más visible del
        // módulo: exige escribir el dominio, como confirmación deliberada.
        if (b.publicLive === true) {
            const site = await S.getSite();
            if (normalizeHost(b.confirmHost) !== site?.publicHost) return res.status(400).json({ error: 'Para activar el sitio público escribe el dominio exactamente como está configurado.' });
        }
        const r = await S.updateConfig({ publicHost: b.publicHost, requireReview: b.requireReview, publicLive: b.publicLive }, { actor: actorOf(req) });
        if (!r.ok) return res.status(400).json({ error: r.error });
        res.json(await payload(req.platformRole));
    } catch (e) { fail(res, e); }
};

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

/** Un host: su DNS, si responde por HTTPS y si lo que responde es ESTA aplicación. */
async function probeHost(host) {
    const out = { host, dns: { ok: false, records: [], cname: null, ipv6: [] }, https: false, status: null, redirectsTo: null, reachesThisApp: false };
    try { out.dns.cname = (await withTimeout(dns.promises.resolveCname(host), 4000))[0] || null; } catch { /* sin CNAME: normal en el dominio raíz */ }
    // IPv6: Vercel no sirve dominios propios por IPv6. Un registro AAAA que dejó el
    // aparcamiento del registrador manda allí a quien prefiere IPv6 —entre ellos
    // Let's Encrypt— y Vercel no puede emitir el certificado (v4.1365).
    try { out.dns.ipv6 = (await withTimeout(dns.promises.resolve6(host), 4000)).slice(0, 4); } catch { /* sin AAAA: lo correcto */ }
    try {
        const a = await withTimeout(dns.promises.resolve4(host), 4000);
        out.dns.ok = a.length > 0; out.dns.records = a.slice(0, 4);
    } catch (e) { out.dns.error = e.code || e.message; }
    try {
        // El mismo `ping` público de la plataforma: si responde con su forma, el host sirve ESTA aplicación.
        const r = await fetch(`https://${host}/api/platform-config/ping`, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'user-agent': 'clubplatform-domain-check' } });
        out.https = true; out.status = r.status;
        if (r.status >= 300 && r.status < 400) out.redirectsTo = r.headers.get('location');
        else if (r.ok) { const j = await r.json().catch(() => null); out.reachesThisApp = j?.status === 'ok'; }
    } catch (e) { out.httpsError = e.name === 'TimeoutError' ? 'timeout' : (e.cause?.code || e.message); }
    out.hint = domainHint(out);
    return out;
}

/** Qué hacer, en palabras, según lo que se vio. `null` = nada pendiente. */
export const domainHint = (v) => {
    if (v.dns?.ipv6?.length) return `Hay un registro AAAA (IPv6: ${v.dns.ipv6[0]}). Bórralo en el proveedor del dominio: Vercel no usa IPv6 y, mientras exista, no puede emitir el certificado.`;
    if (!v.dns?.ok) return 'El DNS no resuelve todavía. Revisa el registro A (raíz) o CNAME (www) en el proveedor del dominio.';
    if (['CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'].includes(v.httpsError))
        return 'El DNS ya apunta, pero Vercel todavía no emitió el certificado de este dominio y entrega uno genérico. Se emite solo cuando todo el DNS apunta a Vercel (sin registros A viejos ni AAAA); puede tardar hasta unas horas por la propagación.';
    if (v.httpsError) return 'El dominio no responde por HTTPS todavía.';
    return null;
};

/**
 * ¿Una redirección se queda dentro del mismo dominio (raíz ↔ www)? Es lo que
 * hace Vercel cuando uno de los dos es el principal: el visitante sí llega al
 * sitio, sólo que por la otra variante.
 */
export const sameSiteRedirect = (location, host) => {
    try {
        const to = normalizeHost(new URL(location).hostname);
        return Boolean(to) && to === normalizeHost(host);
    } catch { return false; }
};

// GET /admin/domain-status → ¿el dominio llega a ESTE despliegue? Sólo lectura: no toca DNS ni Vercel.
// Revisa la raíz y la variante www (Vercel suele redirigir una a la otra).
export const adminDomainStatus = async (req, res) => {
    try {
        const site = await S.getSite();
        const host = site?.publicHost || 'clubplatform.org';
        const [root, www] = await Promise.all([probeHost(host), probeHost(`www.${host}`)]);
        const serves = (v, other) => v.reachesThisApp || (Boolean(v.redirectsTo) && sameSiteRedirect(v.redirectsTo, host) && other.reachesThisApp);
        const variants = [
            { ...root, servesSite: serves(root, www) },
            { ...www, servesSite: serves(www, root) },
        ];
        res.json({
            host, variants,
            // Resumen, para quien lee sólo estos campos (la raíz es la dirección pública del sitio).
            dns: root.dns, https: root.https, httpsError: root.httpsError, redirectsTo: root.redirectsTo,
            reachesThisApp: variants.every(v => v.servesSite),
            checkedAt: new Date().toISOString(), currentHost: hostOf(req),
        });
    } catch (e) { fail(res, e); }
};

// GET /admin/events
export const adminEvents = async (_req, res) => { try { res.json({ events: await S.events(80) }); } catch (e) { fail(res, e); } };

// GET /admin/stats?days=
export const adminStats = async (req, res) => { try { res.json(await S.visitStats(req.query.days)); } catch (e) { fail(res, e); } };

// GET /admin/sources/sites → catálogo de sitios publicados (datos públicos)
export const adminSourceSites = async (_req, res) => { try { res.json({ sites: await S.ecosystemSites() }); } catch (e) { fail(res, e); } };
// GET /admin/sources/logo-candidates → todos los sitios con el motivo por el que salen o no en la franja (v4.1373)
export const adminLogoCandidates = async (_req, res) => { try { res.json({ sites: await S.logoCandidates() }); } catch (e) { fail(res, e); } };

// GET /admin/new-block?type=   ·   GET /admin/new-page?title=
export const adminNewBlock = (req, res) => { const b = newBlock(String(req.query.type || '')); return b ? res.json({ block: b }) : res.status(400).json({ error: 'Tipo de contenedor no válido.' }); };
export const adminNewPage = (req, res) => res.json({ page: newPage(String(req.query.title || '')) });

// ─── Accesos ───────────────────────────────────────────────────────────
export const adminMembers = async (_req, res) => { try { res.json({ members: await S.members() }); } catch (e) { fail(res, e); } };
export const adminAddMember = async (req, res) => {
    try {
        const r = await S.upsertMember({ email: req.body?.email, role: req.body?.role }, { actor: actorOf(req) });
        if (!r.ok) return res.status(400).json({ error: r.error });
        res.json({ members: await S.members() });
    } catch (e) { fail(res, e); }
};
export const adminRemoveMember = async (req, res) => { try { await S.removeMember(req.params.id, { actor: actorOf(req) }); res.json({ members: await S.members() }); } catch (e) { fail(res, e); } };

// ─── Solicitudes ───────────────────────────────────────────────────────
export const adminLeads = async (req, res) => { try { res.json(await S.listLeads({ status: String(req.query.status || ''), page: req.query.page })); } catch (e) { fail(res, e); } };
export const adminUpdateLead = async (req, res) => {
    try {
        const r = await S.updateLead(req.params.id, { status: req.body?.status, note: req.body?.note }, { actor: actorOf(req) });
        if (!r.ok) return res.status(r.error ? 400 : 404).json({ error: r.error || 'Solicitud no encontrada.' });
        res.json({ ok: true });
    } catch (e) { fail(res, e); }
};

// ─── Asistente de redacción ────────────────────────────────────────────

const TEXT_KEYS = ['eyebrow', 'title', 'description', 'label', 'caption', 'question', 'answer', 'body', 'highlight', 'closing',
    // v4.1437: los textos de las páginas de soluciones (nunca estados, verificaciones, organizaciones ni enlaces).
    'subtitle', 'audiences', 'contents', 'purpose', 'summary', 'message', 'intro', 'text', 'closingTitle', 'closingText', 'channelsTitle', 'channelsIntro', 'ctaTitle', 'teamText', 'coreText'];
/** Sólo los TEXTOS de un contenedor: lo único que el asistente lee y propone. */
export const textView = (v) => {
    if (Array.isArray(v)) return v.map(textView);
    if (v && typeof v === 'object') {
        const out = {};
        for (const [k, x] of Object.entries(v)) {
            if (['image', 'imagePrimary', 'imageSecondary', 'link', 'button', 'buttons', 'siteIds', 'replaced'].includes(k)) continue;
            if (typeof x === 'string') { if (TEXT_KEYS.includes(k)) out[k] = x; }
            else if (x && typeof x === 'object') out[k] = textView(x);
        }
        return out;
    }
    return v;
};
/** Vuelca los textos propuestos sobre el contenido real, sin tocar estructura, imágenes ni enlaces. */
export const mergeText = (base, proposal) => {
    if (Array.isArray(base)) return base.map((x, i) => (Array.isArray(proposal) && proposal[i] !== undefined ? mergeText(x, proposal[i]) : x));
    if (base && typeof base === 'object') {
        const out = { ...base };
        for (const k of Object.keys(base)) {
            const p = proposal && typeof proposal === 'object' ? proposal[k] : undefined;
            if (p === undefined) continue;
            if (typeof base[k] === 'string') { if (TEXT_KEYS.includes(k) && typeof p === 'string') out[k] = p; }
            else if (base[k] && typeof base[k] === 'object' && !['image', 'imagePrimary', 'imageSecondary', 'link', 'button', 'buttons', 'replaced'].includes(k)) out[k] = mergeText(base[k], p);
        }
        return out;
    }
    return base;
};

const GOALS = {
    improve: 'Mejora la claridad y la fuerza de los textos conservando su sentido.',
    shorten: 'Acorta los textos sin perder la idea principal.',
    seo: 'Reescribe titulares y descripciones para que sean claros para buscadores, con lenguaje natural.',
    consistency: 'Unifica el tono editorial: institucional, cercano y sobrio, en segunda persona.',
    accessibility: 'Usa lenguaje sencillo y frases cortas, comprensibles para cualquier lector.',
};

// POST /admin/ai/suggest  { block, goal }  → propuesta; NO guarda nada.
export const adminAiSuggest = async (req, res) => {
    try {
        const block = shapeBlock(req.body?.block);
        if (!block) return res.status(400).json({ error: 'Contenedor no válido.' });
        const goal = GOALS[req.body?.goal] ? req.body.goal : 'improve';
        const { routeToModel, getDefaultModel } = await import('../lib/ai-router.js');
        const system = [
            'Eres el redactor institucional de Club Platform for Rotary. Escribes en español.',
            'Trabajas SÓLO con estos hechos validados de la plataforma:',
            ...PLATFORM_FACTS.map(f => `- ${f}`),
            'Si un dato no está en esa lista, no lo escribas. Club Platform es la plataforma central: no es un club ni un distrito.',
            'Devuelve ÚNICAMENTE un objeto JSON con la misma estructura y las mismas claves que recibes, con los textos reescritos. Sin comentarios ni texto adicional.',
        ].join('\n');
        const user = `Contenedor: ${BLOCK_TYPES[block.type].label}.\nObjetivo: ${GOALS[goal]}\nTextos actuales:\n${JSON.stringify(textView(block.content))}`;
        const notes = [];
        let raw;
        try { raw = await withTimeout(routeToModel(await getDefaultModel(), system, user, [], { maxTokens: 1800, notes, feature: 'platform-site' }), 60000); }
        catch (e) { return res.status(502).json({ error: `El asistente no respondió (${e.message}). El borrador no cambió.` }); }
        let parsed = null;
        try { const m = String(raw).match(/\{[\s\S]*\}/); parsed = m ? JSON.parse(m[0]) : null; } catch { parsed = null; }
        if (!parsed) return res.status(502).json({ error: 'El asistente devolvió algo que no se pudo leer. El borrador no cambió.' });
        const proposal = shapeBlock({ ...block, content: mergeText(block.content, parsed) });
        await S.audit('ai_suggested', actorOf(req), { blockId: block.id, type: block.type, goal });
        // La propuesta vuelve al navegador: sólo entra al borrador si alguien la aplica y guarda.
        res.json({ proposal, goal, notes, facts: PLATFORM_FACTS });
    } catch (e) { fail(res, e); }
};

export default {
    roleOf, canView, canEdit, canReview, canPublish, canDomain, canMembers, canLeads, signPreview, verifyPreview, textView, mergeText,
    publicPage, publicContact, publicSitemap, publicRobots, publicLead, publicVisit, publicLogo, logoHostAllowed,
    adminGet, adminAccess, adminCreate, adminSaveDraft, adminSubmitReview, adminDecideReview, adminPublish, adminSaveAndPublish, adminLogoCandidates, adminVersions, adminRestore, adminRollback,
    adminPreviewToken, adminConfig, adminDomainStatus, sameSiteRedirect, domainHint, adminEvents, adminStats, adminSourceSites, adminNewBlock, adminNewPage,
    adminMembers, adminAddMember, adminRemoveMember, adminLeads, adminUpdateLead, adminAiSuggest,
};
