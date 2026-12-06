#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// Sitio web de Club Platform — de punta a punta (v4.1348.0)
//   DATABASE_URL='postgresql://postgres@localhost:5433/rot?sslmode=disable&host=/tmp' node scripts/test-platform-site-e2e.mjs [carpeta-de-capturas]
//
// Base LOCAL, las rutas REALES por HTTP con tokens reales y, si existe
// `dist/`, el navegador sobre el build real:
//   · la matriz de permisos por HTTP (sin sesión, club, editor, revisor, central);
//   · el borrador no se filtra: lo público responde 404 hasta publicar Y activar;
//   · vista previa firmada, formulario, visitas, sitemap y robots;
//   · en el navegador: crear el sitio desde el panel, editar, guardar, vista
//     previa en escritorio/tableta/móvil, publicar, activar y ver el sitio en
//     `clubplatform.org` sin desbordes horizontales ni errores de consola.
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const url = process.env.DATABASE_URL || '';
if (!url) { console.error('Falta DATABASE_URL'); process.exit(1); }
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) { console.error('DATABASE_URL parece de un entorno real. Abortando.'); process.exit(1); }

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const SHOTS = process.argv[2] || '';
const require = createRequire(import.meta.url);
const { default: express } = await import('express');
const { default: jwt } = await import('jsonwebtoken');
const { default: db } = await import(`${REPO}/server/lib/db.js`);
const { JWT_SECRET, PLATFORM_AUDIENCE } = await import(`${REPO}/server/middleware/auth.js`);
const { PLATFORM_SITE_TABLES } = await import(`${REPO}/server/lib/ensurePlatformSiteSchema.js`);
const { resetLiveSiteCache, platformDocument, platformRobots } = await import(`${REPO}/server/lib/platformSiteServe.js`);

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log(`  ✓ ${m}`); };

// ── Base mínima ──────────────────────────────────────────────────────
for (const t of PLATFORM_SITE_TABLES) await db.query(`DROP TABLE IF EXISTS "${t}" CASCADE`);
await db.query(`DROP TABLE IF EXISTS "User", "Club", "District", "Setting" CASCADE`);
await db.query(`CREATE TABLE "User" (id TEXT PRIMARY KEY, email TEXT UNIQUE, role TEXT, name TEXT, "clubId" TEXT, "districtId" TEXT)`);
await db.query(`CREATE TABLE "Club" (id TEXT PRIMARY KEY, name TEXT, logo TEXT, domain TEXT, type TEXT, status TEXT, "districtId" TEXT, district TEXT, subdomain TEXT, "updatedAt" TIMESTAMPTZ DEFAULT NOW())`);
// v4.1375: el dominio de un distrito vive en District y se resuelve con el criterio de by-domain.
await db.query(`CREATE TABLE "District" (id TEXT PRIMARY KEY, name TEXT, number INT, subdomain TEXT, domain TEXT)`);
await db.query(`CREATE TABLE "Setting" (id TEXT PRIMARY KEY, "clubId" TEXT)`);
await db.query(`INSERT INTO "District" (id, name, number, subdomain, domain) VALUES ('d-4281', 'Distrito 4281', 4281, 'distrito4281', 'rotary4281.org')`);
await db.query(`INSERT INTO "User" (id, email, role, name, "clubId") VALUES ('u-admin', 'central@ejemplo.org', 'administrator', 'Admin Central', NULL), ('u-ed', 'editora@ejemplo.org', 'editor', 'Editora', 'club-1'), ('u-rev', 'revisor@ejemplo.org', 'editor', 'Revisor', 'club-1'), ('u-club', 'club@ejemplo.org', 'club_admin', 'Admin de Club', 'club-1'), ('u-local', 'local@ejemplo.org', 'administrator', 'Administrador local', 'club-1')`);
await db.query(`INSERT INTO "Club" (id, name, logo, domain, type, status) VALUES ('club-1', 'Rotary Club Ejemplo', NULL, 'rotaryejemplo.org', 'club', 'active'), ('club-2', 'Distrito Ejemplo', NULL, 'distritoejemplo.org', 'district', 'active')`);
// v4.1371: sitios con logotipo para la franja (uno sin dominio y otro inactivo NO deben salir).
await db.query(`INSERT INTO "Club" (id, name, logo, domain, type, status) VALUES
    ('logo-1', 'Club Logo Uno', '/geo-darkblue.png', 'logouno.org', 'club', 'active'), ('logo-2', 'Club Logo Dos', '/geo-darkblue.png', 'logodos.org', 'club', 'active'),
    ('logo-3', 'Club Logo Tres', '/geo-darkblue.png', 'logotres.org', 'club', 'active'), ('logo-4', 'Club Logo Cuatro', '/geo-darkblue.png', 'logocuatro.org', 'club', 'active'),
    ('logo-5', 'Distrito Logo Cinco', '/geo-darkblue.png', 'logocinco.org', 'district', 'active'),
    ('dist-4281', 'Distrito 4281 de Rotary International', '/geo-darkblue.png', NULL, 'district', 'active'),
    ('rye-4281', 'RYE 4281', '/geo-darkblue.png', 'rye4281.org', 'association', 'draft'),
    ('logo-6', 'Club Publicado Seis', '/geo-darkblue.png', 'logoseis.org', 'club', 'published'),
    ('logo-x', 'Sin dominio', '/geo-darkblue.png', NULL, 'club', 'active'), ('logo-y', 'Inactivo', '/geo-darkblue.png', 'inactivo.org', 'club', 'suspended')`);
await db.query(`UPDATE "Club" SET "districtId" = 'd-4281', district = '4281' WHERE id = 'dist-4281'`);

const token = (u) => jwt.sign(u, JWT_SECRET, { audience: PLATFORM_AUDIENCE, expiresIn: '1h' });
const T = {
    admin: token({ id: 'u-admin', email: 'central@ejemplo.org', role: 'administrator', name: 'Admin Central' }),
    ed: token({ id: 'u-ed', email: 'editora@ejemplo.org', role: 'editor', name: 'Editora', clubId: 'club-1' }),
    rev: token({ id: 'u-rev', email: 'revisor@ejemplo.org', role: 'editor', name: 'Revisor', clubId: 'club-1' }),
    club: token({ id: 'u-club', email: 'club@ejemplo.org', role: 'club_admin', clubId: 'club-1' }),
    local: token({ id: 'u-local', email: 'local@ejemplo.org', role: 'administrator', clubId: 'club-1' }),
    portal: jwt.sign({ id: 'x', role: 'administrator' }, JWT_SECRET, { audience: 'project-fair-portal' }),
};

// ── Servidor: las rutas reales + el `dist` con el head resuelto ──────
const { default: router } = await import(`${REPO}/server/routes/platform-site.js`);
const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '5mb' }));
app.use('/api/platform-site', router);
app.get('/api/platform-config/ping', (_q, r) => r.json({ status: 'ok' }));
app.get('/api/clubs/by-domain', (_q, r) => r.json({ id: 'origen', name: 'Club Platform', subdomain: 'origen', status: 'active', type: 'club', colors: {}, social: [] }));
app.get('/api/admin/stats', (_q, r) => r.json({}));
app.all('/api/*', (_q, r) => r.json({}));
const DIST = `${REPO}/dist`;
const hasDist = existsSync(`${DIST}/index.html`);
if (hasDist) {
    app.get('/robots.txt', async (q, r) => { const own = await platformRobots(q.hostname); r.type('text/plain').send(own || 'User-agent: *\nAllow: /\n'); });
    app.use(express.static(DIST, { index: false }));
    app.get('*', async (q, r) => {
        const html = readFileSync(`${DIST}/index.html`, 'utf8');
        const own = await platformDocument({ html, host: q.hostname, path: q.path });
        r.type('html').send(own ? own.html : html);
    });
}
const server = await new Promise(res => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
const PORT = server.address().port;
const B = `http://127.0.0.1:${PORT}/api/platform-site`;
const call = async (path, { method = 'GET', t, body } = {}) => {
    const r = await fetch(`${B}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* xml / txt */ }
    return { status: r.status, json, text, headers: r.headers };
};

let failed = false;
try {
    console.log('\n— Permisos por HTTP —');
    ok((await call('/admin')).status === 401, 'sin sesión: 401');
    ok((await call('/admin', { t: T.portal })).status === 403, 'un token de otro portal (otra audiencia): 403');
    ok((await call('/admin', { t: T.club })).status === 403, 'el administrador de un club: 403');
    ok((await call('/admin', { t: T.local })).status === 403, 'el «administrator» LOCAL de un club: 403');
    ok((await call('/admin/create', { method: 'POST', t: T.club })).status === 403, 'y no puede crear el sitio');
    const empty = await call('/admin', { t: T.admin });
    ok(empty.status === 200 && empty.json.exists === false && empty.json.role === 'admin', 'el administrador central ve «todavía no existe»');
    ok((await call('/public?path=/')).status === 404, 'sin sitio, lo público responde 404');
    const created = await call('/admin/create', { method: 'POST', t: T.admin });
    ok(created.status === 201 && created.json.status === 'draft' && created.json.draftVersion === 1, 'crear: 201, en borrador');
    ok((await call('/admin/create', { method: 'POST', t: T.admin })).status === 200, 'crear de nuevo no duplica (200)');
    ok((await call('/public?path=/')).status === 404, 'el BORRADOR no se filtra a lo público');
    ok((await call('/public/sitemap.xml')).status === 404 && (await call('/public/robots.txt')).text === 'User-agent: *\nDisallow: /\n', 'sin sitio en vivo: sin sitemap y robots cerrado');

    ok((await call('/admin/members', { method: 'POST', t: T.admin, body: { email: 'editora@ejemplo.org', role: 'editor' } })).status === 200, 'el central concede «editor»');
    ok((await call('/admin/members', { method: 'POST', t: T.admin, body: { email: 'revisor@ejemplo.org', role: 'reviewer' } })).status === 200, 'y «revisor»');
    ok((await call('/admin/members', { method: 'POST', t: T.ed, body: { email: 'club@ejemplo.org', role: 'editor' } })).status === 403, 'un editor NO concede accesos');
    const asEd = await call('/admin', { t: T.ed });
    ok(asEd.status === 200 && asEd.json.role === 'editor' && !asEd.json.abilities.includes('publish'), 'la editora entra con su rol');
    const draft = asEd.json.draft; draft.pages[0].blocks[0].content.title = 'Título de la editora';
    draft.pages[0].blocks.find(b => b.type === 'solutions').content.items[0].verified = true;
    draft.pages[0].blocks.find(b => b.type === 'sites').content.siteIds = ['club-1'];
    ok((await call('/admin/draft', { method: 'PUT', t: T.rev, body: { site: draft, baseVersion: 1 } })).status === 403, 'el revisor NO edita');
    const saved = await call('/admin/draft', { method: 'PUT', t: T.ed, body: { site: draft, baseVersion: 1 } });
    ok(saved.status === 200 && saved.json.draftVersion === 2 && saved.json.unpublishedChanges, 'la editora guarda el borrador');
    ok((await call('/admin/draft', { method: 'PUT', t: T.ed, body: { site: draft, baseVersion: 1 } })).json.code === 'SITE_CONFLICT', 'guardar sobre versión vieja: 409 SITE_CONFLICT');
    const bad = structuredClone(draft); bad.pages.push({ title: 'Admin', slug: 'admin', blocks: [{ type: 'text', content: { title: 'x' } }] });
    ok((await call('/admin/draft', { method: 'PUT', t: T.ed, body: { site: bad, baseVersion: 2 } })).status === 400, 'una página en «/admin» se rechaza');
    const xss = structuredClone(draft); xss.pages[0].blocks[0].content.title = '<img src=x onerror=alert(1)>'; xss.settings.footer.links = [{ label: 'x', action: { type: 'external', target: 'javascript:alert(1)' } }];
    const sx = await call('/admin/draft', { method: 'PUT', t: T.ed, body: { site: xss, baseVersion: 2 } });
    ok(sx.status === 200 && sx.json.draft.settings.footer.links.length === 0, 'un enlace javascript: se descarta al guardar');
    await call('/admin/draft', { method: 'PUT', t: T.ed, body: { site: draft, baseVersion: 3 } });

    ok((await call('/admin/publish', { method: 'POST', t: T.ed, body: { baseVersion: 4 } })).status === 403, 'la editora NO publica');
    ok((await call('/admin/save-publish', { method: 'PUT', t: T.ed, body: { site: draft, baseVersion: 4 } })).status === 403, 'la editora tampoco usa «Guardar y publicar»');
    ok((await call('/admin/review/decide', { method: 'POST', t: T.ed, body: { decision: 'approved', baseVersion: 4 } })).status === 403, 'la editora no se aprueba a sí misma');
    ok((await call('/admin/review/submit', { method: 'POST', t: T.ed, body: { baseVersion: 4 } })).json.review.status === 'in_review', 'envía a revisión');
    ok((await call('/admin/review/decide', { method: 'POST', t: T.rev, body: { decision: 'changes_requested', baseVersion: 4 } })).status === 400, 'pedir cambios exige decir cuáles');
    ok((await call('/admin/review/decide', { method: 'POST', t: T.rev, body: { decision: 'approved', baseVersion: 4, note: 'ok' } })).json.review.status === 'approved', 'el revisor aprueba');
    ok((await call('/admin/rollback', { method: 'POST', t: T.rev, body: { version: 1, note: 'x' } })).status === 403 && (await call('/admin/config', { method: 'PUT', t: T.ed, body: { publicLive: true } })).status === 403, 'revertir y el dominio: sólo el central');
    const pub = await call('/admin/publish', { method: 'POST', t: T.admin, body: { baseVersion: 4, note: 'Primera versión' } });
    ok(pub.status === 200 && pub.json.publishedVersion === 1 && pub.json.status === 'published_private', 'el central publica: versión 1, dominio aún sin activar');
    ok((await call('/public?path=/')).status === 404, 'PUBLICADO pero sin activar: lo público sigue en 404');

    console.log('\n— Vista previa, activación y lo público —');
    const pt = (await call('/admin/preview-token', { method: 'POST', t: T.rev })).json.token;
    const pv = await call(`/public?path=/&t=${encodeURIComponent(pt)}`);
    ok(pv.status === 200 && pv.json.preview === true && pv.headers.get('x-robots-tag') === 'noindex, nofollow' && pv.headers.get('cache-control') === 'no-store', 'vista previa con token: borrador, sin caché y sin indexar');
    ok((await call('/public?path=/&t=1.abc')).status === 404, 'un token inventado no abre nada');
    ok((await call('/public/lead', { method: 'POST', body: { name: 'Ana', email: 'ana@ejemplo.org', consent: true, t: pt } })).json.preview === true && (await db.query(`SELECT COUNT(*)::int n FROM "PlatformSiteLead"`)).rows[0].n === 0, 'el formulario se prueba en vista previa SIN guardar nada');
    ok((await call('/admin/config', { method: 'PUT', t: T.admin, body: { publicLive: true } })).status === 400, 'activar el dominio exige confirmarlo por escrito');
    const liveR = await call('/admin/config', { method: 'PUT', t: T.admin, body: { publicLive: true, confirmHost: 'clubplatform.org' } });
    ok(liveR.status === 200 && liveR.json.status === 'live', 'con la confirmación, el sitio queda en vivo');
    resetLiveSiteCache();
    const home = await call('/public?path=/');
    ok(home.status === 200 && home.json.preview === false && home.json.page.blocks[0].data.title === 'Título de la editora', 'lo público sirve la versión PUBLICADA');
    ok(home.json.page.blocks.find(b => b.type === 'solutions').data.items.length === 1, 'sólo la capacidad verificada');
    const sitesBlock = home.json.page.blocks.find(b => b.type === 'sites');
    ok(sitesBlock.data.sites.length === 1 && JSON.stringify(Object.keys(sitesBlock.data.sites[0]).sort()) === '["id","kind","logo","name","url"]', 'del club mostrado sólo salen datos públicos');
    ok(!JSON.stringify(home.json).match(/draftVersion|updatedBy|reviewNote|editora@|central@/), 'la respuesta pública no lleva datos del panel');
    {
        // v4.1367: el administrador central guarda y publica en UN paso, sin revisión, y lo público se ve al instante.
        const cur = (await call('/admin', { t: T.admin })).json;
        const d = structuredClone(cur.draft); d.settings.logoSize = 150; d.settings.nav.buttonsOrder = 'login-first'; d.settings.nav.loginLabel = 'Entrar';
        const sp = await call('/admin/save-publish', { method: 'PUT', t: T.admin, body: { site: d, baseVersion: cur.draftVersion } });
        ok(sp.status === 200 && sp.json.publishedVersion === cur.publishedVersion + 1 && !sp.json.unpublishedChanges, '«Guardar y publicar»: el central publica en un paso, sin revisión');
        const h2 = await call('/public?path=/');
        ok(h2.json.page.chrome.logoSize === 150 && h2.json.page.chrome.buttonsOrder === 'login-first' && h2.json.page.chrome.loginLabel === 'Entrar', 'y lo público ya muestra el cambio');
        ok(/no-cache/.test(h2.headers.get('cache-control') || '') && !/s-maxage/.test(h2.headers.get('cache-control') || ''), 'lo público no queda en la caché del CDN');
        ok((await call('/admin/save-publish', { method: 'PUT', t: T.admin, body: { site: null, baseVersion: sp.json.draftVersion } })).json.publishedVersion === sp.json.publishedVersion, 'sin cambios no crea una versión vacía');
    }
    {
        // v4.1378: «Cómo trabajamos» llega OCULTO; mostrarlo, ajustarlo y publicarlo persiste.
        const cur = (await call('/admin', { t: T.admin })).json;
        const pb = cur.draft.pages[0].blocks.find(b => b.type === 'process');
        ok(pb && pb.enabled === false && !(await call('/public?path=/')).json.page.blocks.some(b => b.type === 'process'), 'cómo trabajamos: el borrador lo trae oculto y lo público no lo muestra');
        const d = structuredClone(cur.draft); const x = d.pages[0].blocks.find(b => b.type === 'process');
        x.enabled = true; x.content.eyebrow = 'Así trabajamos'; x.content.motion.speed = 150; x.content.accent = 'gold'; x.content.items[2].labels = ['Socios y juntas'];
        const sp = await call('/admin/save-publish', { method: 'PUT', t: T.admin, body: { site: d, baseVersion: cur.draftVersion } });
        const pub = (await call('/public?path=/')).json.page.blocks.find(b => b.type === 'process');
        ok(sp.status === 200 && pub && pub.data.eyebrow === 'Así trabajamos' && pub.data.motion.speed === 150 && pub.data.accent === 'gold' && pub.data.items.length === 4 && pub.data.items[2].labels[0] === 'Socios y juntas', 'cómo trabajamos: mostrado y publicado, con su velocidad, acento y palabras (persisten)');
    }
    {
        // v4.1373: el editor de la franja sabe qué sitios salen y por qué faltan los demás.
        const cand = (await call('/admin/sources/logo-candidates', { t: T.admin })).json.sites;
        const por = Object.fromEntries(cand.map(x => [x.id, x]));
        ok(por['logo-6']?.eligible && por['logo-1']?.eligible, 'franja: un sitio «published» también cuenta como activo');
        ok(por['dist-4281']?.eligible && por['dist-4281']?.domain === 'rotary4281.org', 'franja (v4.1375): el sitio del Distrito toma el dominio de su registro de Distrito');
        ok(por['rye-4281']?.reason === 'en_construccion', 'franja (v4.1375): un sitio en construcción figura en «Faltan» con su motivo');
        // Incluir a mano y ordenar: llega al público; luego se deja como estaba.
        const cur = (await call('/admin', { t: T.admin })).json;
        const d = structuredClone(cur.draft); const lb = d.pages[0].blocks.find(b => b.type === 'logos');
        lb.content.includeIds = ['rye-4281']; lb.content.order = ['rye-4281', 'dist-4281'];
        const sp = await call('/admin/save-publish', { method: 'PUT', t: T.admin, body: { site: d, baseVersion: cur.draftVersion } });
        resetLiveSiteCache();
        const ids = (await call('/public?path=/')).json?.page?.blocks?.find(b => b.type === 'logos')?.data?.sites?.map(x => x.id) || [];
        ok(sp.status === 200 && ids[0] === 'rye-4281' && ids[1] === 'dist-4281' && ids.length === 8, `franja (v4.1375): el incluido a mano sale y el orden manual manda (${ids.slice(0, 3).join(', ')}…)`);
        const cur2 = (await call('/admin', { t: T.admin })).json; const d2 = structuredClone(cur2.draft); const lb2 = d2.pages[0].blocks.find(b => b.type === 'logos'); lb2.content.includeIds = []; lb2.content.order = [];
        await call('/admin/save-publish', { method: 'PUT', t: T.admin, body: { site: d2, baseVersion: cur2.draftVersion } }); resetLiveSiteCache();
        ok(por['logo-x']?.reason === 'sin_dominio' && por['logo-y']?.reason === 'inactivo' && por['club-1']?.reason === 'sin_logo', 'franja: el editor dice por qué falta cada sitio (sin dominio, inactivo, sin logotipo)');
        ok((await call('/admin/sources/logo-candidates', { t: T.rev })).status === 403, 'franja: el listado es sólo para quien edita');
    }
    ok((await call('/public?path=/no-existe')).json.notFound === true, 'una página que no existe: 404 con su motivo');
    ok(/<loc>https:\/\/clubplatform\.org\/<\/loc>/.test((await call('/public/sitemap.xml')).text) && /Sitemap:/.test((await call('/public/robots.txt')).text), 'en vivo: sitemap y robots abiertos');

    ok((await call('/public/lead', { method: 'POST', body: { name: 'Ana', email: 'mal', consent: true } })).status === 400 && (await call('/public/lead', { method: 'POST', body: { name: 'Ana', email: 'ana@ejemplo.org' } })).status === 400, 'el formulario valida correo y autorización');
    ok((await call('/public/lead', { method: 'POST', body: { name: 'Robot', email: 'r@ejemplo.org', consent: true, website: 'http://spam' } })).json.ok && (await db.query(`SELECT COUNT(*)::int n FROM "PlatformSiteLead"`)).rows[0].n === 0, 'la trampa para robots no guarda');
    for (let i = 0; i < 3; i++) await call('/public/lead', { method: 'POST', body: { name: 'Ana', email: 'ana@ejemplo.org', organization: 'Rotary X', message: `Hola ${i}`, consent: true } });
    ok((await call('/public/lead', { method: 'POST', body: { name: 'Ana', email: 'ana@ejemplo.org', consent: true } })).status === 429, 'freno: más de tres solicitudes por hora desde un correo');
    ok((await call('/admin/leads', { t: T.rev })).status === 403 && (await call('/admin/leads', { t: T.ed })).json.leads.length === 3, 'las solicitudes las ve quien las gestiona, no el revisor');
    await call('/public/visit', { method: 'POST', body: { path: '/', first: true } });
    await call('/public/visit', { method: 'POST', t: T.admin, body: { path: '/', first: true } });
    await call('/public/visit', { method: 'POST', body: { path: '/inventada', first: true } });
    const stats = (await call('/admin/stats', { t: T.admin })).json;
    ok(stats.totals.views === 1 && stats.totals.visitors === 1, 'visitas: cuenta la pública; no la del panel ni una ruta inventada');

    const d2 = (await call('/admin', { t: T.admin })).json;
    d2.draft.pages[0].blocks[0].content.title = 'Publicación con error';
    await call('/admin/draft', { method: 'PUT', t: T.admin, body: { site: d2.draft, baseVersion: d2.draftVersion } });
    await call('/admin/review/decide', { method: 'POST', t: T.admin, body: { decision: 'approved', baseVersion: d2.draftVersion + 1 } });
    await call('/admin/publish', { method: 'POST', t: T.admin, body: { baseVersion: d2.draftVersion + 1 } });
    ok((await call('/public?path=/')).json.page.blocks[0].data.title === 'Publicación con error', 'una segunda publicación llega al público');
    ok((await call('/admin/rollback', { method: 'POST', t: T.admin, body: { version: 1 } })).status === 400, 'revertir exige motivo');
    const rb = await call('/admin/rollback', { method: 'POST', t: T.admin, body: { version: 1, note: 'Error en el título' } });
    ok(rb.json.publishedVersion === 7 && (await call('/public?path=/')).json.page.blocks[0].data.title === 'Título de la editora', 'REVERSIÓN: el público vuelve a la versión 1');
    const vers = (await call('/admin/versions', { t: T.rev })).json.versions;
    ok(vers.length === 7 && vers[0].restoredFrom === 1, 'el historial conserva las siete versiones (cuatro de «Guardar y publicar», una de «Cómo trabajamos», v4.1378)');
    const ms = (await call('/admin/members', { t: T.admin })).json.members;
    await call(`/admin/members/${ms.find(x => x.role === 'editor').id}`, { method: 'DELETE', t: T.admin });
    ok((await call('/admin', { t: T.ed })).status === 403, 'retirar el acceso surte efecto en el acto, con el mismo token');
    ok((await db.query(`SELECT COUNT(*)::int n FROM "Club"`)).rows[0].n === 12, 'la tabla de clubes quedó intacta');

    // ── Navegador ────────────────────────────────────────────────────
    if (!hasDist) { console.log('\n(Sin dist/: se omite el navegador. Corre `npm run build`.)'); }
    else {
        console.log('\n— Navegador sobre el build real —');
        const { chromium } = require('playwright');
        const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP clubplatform.org 127.0.0.1, MAP www.clubplatform.org 127.0.0.1, MAP app.clubplatform.org 127.0.0.1, MAP rotaryejemplo.org 127.0.0.1`] });
        if (SHOTS) mkdirSync(SHOTS, { recursive: true });
        const errors = [];
        const open = async (viewport, scale = 1) => {
            const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale });
            const page = await ctx.newPage();
            page.on('pageerror', e => errors.push(`${page.url()} → ${e.message}`));
            await page.route(/googletagmanager|google-analytics|fonts\.g/, r => r.abort());
            // v4.1384: YouTube no es alcanzable aquí; su reproductor y su miniatura se simulan.
            await page.route(/youtube-nocookie\.com|img\.youtube\.com/, r => r.request().resourceType() === 'image' ? r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') }) : r.fulfill({ status: 200, contentType: 'text/html', body: '<title>reproductor</title>' }));
            return { ctx, page };
        };
        const noOverflow = async (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
        const PUB = `http://clubplatform.org:${PORT}`; const APP = `http://app.clubplatform.org:${PORT}`;

        // v4.1437: «Soluciones → Distritos». Primero tal como nace (sin categorías verificadas
        // ni casos autorizados) y luego, SÓLO en esta base de pruebas, con todo marcado para ver los siete bloques.
        for (const full of [false, true]) {
            if (full) { const cur = (await call('/admin', { t: T.admin })).json; const d = structuredClone(cur.draft); const dp = d.pages.find(p => p.slug === 'soluciones/distritos');
                dp.blocks.find(b => b.type === 'capabilities').content.items.forEach(i => { i.verified = true; });
                dp.blocks.find(b => b.type === 'cases').content.items.forEach(i => { i.authorized = true; });
                ok((await call('/admin/save-publish', { method: 'PUT', t: T.admin, body: { site: d, baseVersion: cur.draftVersion } })).status === 200, 'distritos: (prueba) categorías y casos marcados y publicados'); resetLiveSiteCache(); }
            for (const [name, vp] of [['escritorio', { width: 1440, height: 900 }], ['tableta', { width: 820, height: 1100 }], ['movil', { width: 390, height: 844 }]]) {
                const { ctx, page } = await open(vp, SHOTS ? 2 : 1);
                const res = await page.goto(`${PUB}/soluciones/distritos`, { waitUntil: 'networkidle' });
                if (!full && name === 'escritorio') {
                    const html = await res.text();
                    ok(/<title>Club Platform para distritos rotarios \| Gestión y comunicación distrital<\/title>/.test(html) && html.includes('rel="canonical"') && html.includes('/soluciones/distritos') && html.includes('"FAQPage"'), 'distritos: título, canónica y FAQPage resueltos en el servidor');
                    ok((await call('/public/sitemap.xml')).text.includes('<loc>https://clubplatform.org/soluciones/distritos</loc>'), 'distritos: está en el sitemap');
                    ok(await page.locator('nav >> text=Soluciones').count() >= 1, 'distritos: el menú tiene «Soluciones»');
                }
                ok(await page.locator('h1', { hasText: 'Conecta a tus clubes' }).count() === 1, `distritos ${name}${full ? ' (completa)' : ''}: portada con su H1`);
                const types = await page.locator('main section[data-block]').evaluateAll(els => els.map(e => e.getAttribute('data-block')));
                ok(full ? types.join() === 'hero,purpose,capabilities,ecosystem,cases,support,faq' : types.join() === 'hero,purpose,ecosystem,support,faq', `distritos ${name}: bloques ${types.join(', ')}`);
                ok(await noOverflow(page), `distritos ${name}: sin desborde horizontal`);
                ok(await page.locator('text=Vista previa:').count() === 0, `distritos ${name}: sin avisos de edición`);
                const svgVisible = await page.locator('section[data-block="ecosystem"] svg[role="img"]').isVisible();
                ok(name === 'movil' ? !svgVisible : svgVisible, `distritos ${name}: ${name === 'movil' ? 'versión vertical' : 'diagrama vectorial'} de Rotary en Acción`);
                if (full && name === 'escritorio') {
                    const btn = page.locator('section[data-block="capabilities"] button[aria-expanded]').first();
                    await btn.click(); ok(await btn.getAttribute('aria-expanded') === 'true', 'distritos: el detalle de una categoría se despliega');
                }
                await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } window.scrollTo(0, 0); });
                await page.waitForTimeout(900);
                if (SHOTS) {
                    await page.screenshot({ path: `${SHOTS}/distritos-${full ? 'completa' : 'publica'}-${name}.png`, fullPage: true });
                    if (full) { const eco = page.locator('section[data-block="ecosystem"]'); await eco.scrollIntoViewIfNeeded(); await page.waitForTimeout(5200); await eco.screenshot({ path: `${SHOTS}/distritos-rotary-en-accion-${name}.png` }); }
                }
                await ctx.close();
            }
        }
        // Con «Reducir movimiento», el diagrama queda quieto.
        { const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }); const page = await ctx.newPage();
            await page.route(/googletagmanager|google-analytics|fonts\.g/, r => r.abort());
            await page.goto(`${PUB}/soluciones/distritos`, { waitUntil: 'networkidle' });
            await page.locator('section[data-block="ecosystem"]').scrollIntoViewIfNeeded(); await page.waitForTimeout(3000);
            ok(await page.locator('[data-eco-step]').getAttribute('data-eco-step') === 'still', 'distritos: con «Reducir movimiento» la animación no corre');
            await ctx.close(); }

        // Sitio público, en vivo.
        // v4.1378: tras la reversión, «Cómo trabajamos» se vuelve a mostrar para verlo en los tres anchos.
        { const cur = (await call('/admin', { t: T.admin })).json; const d = structuredClone(cur.draft); const x = d.pages[0].blocks.find(b => b.type === 'process'); x.enabled = true; x.content.items[2].labels = ['Socios y juntas'];
            const ab = d.pages[0].blocks.find(b => b.type === 'about'); ab.content.visualType = 'video'; ab.content.video = { ...ab.content.video, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Qué es Club Platform' };
            d.settings.footer.links = (await import(`${REPO}/server/lib/platformSiteSpec.js`)).DEFAULT_FOOTER_LINKS;
            d.settings.footer.social = [{ id: 'linkedin', url: 'https://www.linkedin.com/company/clubplatform', enabled: true }, { id: 'youtube', url: 'https://www.youtube.com/@clubplatform', enabled: true }];
            ok((await call('/admin/save-publish', { method: 'PUT', t: T.admin, body: { site: d, baseVersion: cur.draftVersion } })).status === 200, 'cómo trabajamos: se publica de nuevo tras la reversión (y «Qué es» con video, v4.1384)'); resetLiveSiteCache(); }
        for (const [name, vp] of [['escritorio', { width: 1440, height: 900 }], ['tableta', { width: 820, height: 1100 }], ['movil', { width: 390, height: 844 }]]) {
            const { ctx, page } = await open(vp, SHOTS ? 2 : 1);
            await page.goto(`${PUB}/`, { waitUntil: 'networkidle' });
            await page.waitForSelector('[data-block="hero"] h1');
            ok((await page.textContent('h1')).includes('Título de la editora') && await noOverflow(page), `sitio público en ${name} (${vp.width}px): portada y sin desborde horizontal`);
            if (name !== 'escritorio') ok(await page.locator('[data-block="about"] h2').evaluate(h => h.getBoundingClientRect().top) < await page.locator('[data-block="about"] [data-about-visual]').evaluate(v => v.getBoundingClientRect().top), `qué es en ${name}: primero el título y el texto, después el video`);
            if (name === 'escritorio') {
                ok(await page.locator('.bg-rotary-topbar a[href="https://www.endpolio.org"]').count() === 1 && await page.locator('.bg-rotary-topbar a[href="https://my.rotary.org"]').count() === 1 && await page.locator('.bg-rotary-topbar button[aria-label="Idioma"]').count() === 1, 'barra superior institucional: Endpolio.org · My Rotary · idioma');
                ok((await page.locator('header').evaluate(el => getComputedStyle(el).backgroundColor)) === 'rgb(255, 255, 255)' && (await page.locator('.bg-rotary-topbar').first().evaluate(el => getComputedStyle(el).backgroundColor)) === 'rgb(40, 53, 75)', 'cabecera blanca bajo la barra azul #28354b');
                ok(await page.locator('header a:has-text("Iniciar sesión")').isVisible() && await page.locator('header nav[aria-label="Principal"] a').first().isVisible(), 'menú, botón y «Iniciar sesión» visibles en la cabecera');
                if (SHOTS) await page.screenshot({ path: `${SHOTS}/publico-cabecera.png`, clip: { x: 0, y: 0, width: vp.width, height: 160 } });
                ok(await page.evaluate(() => document.querySelector('[data-block="hero"]')?.nextElementSibling?.getAttribute('data-block') === 'logos'), 'franja de logos: justo debajo de la portada');
                const nombres = await page.locator('[data-block="logos"] li:not([aria-hidden]) img').evaluateAll(xs => xs.map(x => x.getAttribute('alt')).sort());
                ok(JSON.stringify(nombres) === JSON.stringify(['Club Logo Cuatro', 'Club Logo Dos', 'Club Logo Tres', 'Club Logo Uno', 'Club Publicado Seis', 'Distrito 4281 de Rotary International', 'Distrito Logo Cinco']), `franja de logos: sólo los sitios activos con dominio conectado y logotipo (${nombres.join(', ')})`);
                ok(await page.locator('[data-block="logos"] .cp-logos-pista').evaluate(el => getComputedStyle(el).animationName === 'cp-logos-mover' && getComputedStyle(el).animationIterationCount === 'infinite') && await page.locator('[data-block="logos"] li[aria-hidden="true"]').count() === 21 && await page.locator('[data-block="logos"] ul').evaluate(el => getComputedStyle(el).flexWrap === 'nowrap'), 'franja de logos: UNA línea que se desplaza sin fin; con pocos sitios se repiten (copias ocultas)');
                ok(new Set(await page.locator('[data-block="logos"] li:not([aria-hidden]) img').evaluateAll(xs => xs.map(x => Math.round(x.getBoundingClientRect().height)))).size === 1, 'franja de logos: todos los logotipos a la MISMA altura');
                ok(await page.locator('[data-block="logos"] a[href="https://logouno.org"]').count() >= 1, 'franja de logos: cada logotipo abre su sitio');
                if (SHOTS) await page.screenshot({ path: `${SHOTS}/publico-franja.png`, clip: { x: 0, y: 0, width: vp.width, height: 1100 } });
                ok(page.url() === `${PUB}/`, 'clubplatform.org YA NO redirige al panel: muestra el sitio');
                ok(await page.locator('h1').count() === 1 && await page.locator('main#contenido').count() === 1 && await page.locator('a[href="#contenido"]').count() === 1, 'un solo h1, <main> y «Saltar al contenido»');
                ok((await page.title()).includes('Club Platform') && (await page.locator('link[rel="canonical"]').getAttribute('href')) === 'https://clubplatform.org/', 'título y canónica del sitio');
                ok(await page.locator('[data-block="solutions"] li').count() === 1 && await page.locator('[data-block="sites"] a[href="https://rotaryejemplo.org"]').count() === 1, 'una capacidad verificada y el sitio elegido');
                ok(await page.locator('img:not([alt])').count() === 0, 'ninguna imagen sin alt');
                // v4.1378: las cuatro animaciones de «Cómo trabajamos» corren en el sitio real.
                await page.locator('[data-block="process"] ol').scrollIntoViewIfNeeded(); await page.waitForTimeout(1500);
                const est = () => page.locator('[data-block="process"] [data-visual]').evaluateAll(vs => vs.map(v => [v.getAttribute('data-visual'), v.firstElementChild.getAttribute('data-motion'), v.firstElementChild.hasAttribute('data-running'), v.firstElementChild.getAttribute('data-selected')]));
                const e1 = await est();
                ok(e1.length === 4 && e1.every(([, m, r]) => m === 'full' && r) && e1.map(x => x[0]).join() === 'diagnosis,infrastructure,support,improvement', `cómo trabajamos: las cuatro animaciones corren (${e1.map(x => x[0] + ':' + x[1]).join(', ')})`);
                await page.waitForTimeout(2500);
                ok((await est())[0][3] !== e1[0][3], 'cómo trabajamos: la lista de 01 avanza sola');
                ok((await page.locator('[data-block="process"] [data-visual="support"]').textContent()).includes('Socios y juntas') && (await page.locator('[data-block="process"] [data-visual="support"]').textContent()).includes('Proyecto del club'), 'cómo trabajamos: las palabras propias llegan al dibujo');
                await page.locator('[data-block="process"] [data-visual="diagnosis"]').hover(); const h1s = (await est())[0][2];
                ok(h1s === false, 'cómo trabajamos: con el puntero encima, el dibujo se detiene');
                // v4.1381: TODO texto del sitio en Open Sans (regla del proyecto, `check:fonts`).
                const familias = await page.evaluate(() => [...document.querySelectorAll('header, main, footer')].flatMap(r => [...r.querySelectorAll('*')]).filter(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(el => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim()));
                const ajenas = [...new Set(familias.filter(f => f !== 'Open Sans'))];
                ok(familias.length > 50 && ajenas.length === 0, `Open Sans en todos los textos del sitio (${familias.length} elementos${ajenas.length ? `; otras: ${ajenas.join(', ')}` : ''})`);
                if (SHOTS) await page.screenshot({ path: `${SHOTS}/publico-como-trabajamos.png`, fullPage: false });
                // v4.1384: «Qué es» con el video institucional en el marco del Hero.
                const about = page.locator('[data-block="about"]'); await about.scrollIntoViewIfNeeded(); await page.waitForTimeout(900);
                ok(await about.locator('[data-about-visual="video"]').count() === 1 && await about.locator('ol[aria-label="Cómo se organiza el ecosistema"]').count() === 0, 'qué es: el video reemplaza a las tres tarjetas');
                const marco = async (sel) => page.locator(sel).first().evaluate(el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { w: Math.round(r.width), radius: cs.borderTopLeftRadius, shadow: cs.boxShadow !== 'none' }; });
                const mHero = await marco('[data-block="hero"] .rounded-2xl.shadow-2xl'); const mVideo = await marco('[data-block="about"] .rounded-2xl.shadow-2xl');
                ok(Math.abs(mHero.w - mVideo.w) <= 4 && mHero.radius === mVideo.radius && mVideo.shadow, `qué es: el marco del video es el del Hero (ancho ${mVideo.w} frente a ${mHero.w} px, radio ${mVideo.radius})`);
                // v4.1385: modo AMBIENTE de fábrica — siempre andando, en bucle, sin sonido, sin línea de tiempo.
                const media = about.locator('[data-video-state]');
                ok(Math.abs(await media.evaluate(el => el.getBoundingClientRect().width / el.getBoundingClientRect().height) - 16 / 9) < 0.02 && await media.getAttribute('data-video-mode') === 'ambient', 'qué es: 16:9 y en modo ambiente');
                const src = await about.locator('iframe').getAttribute('src');
                ok(await media.getAttribute('data-video-state') === 'playing' && /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/.test(src || '') && ['autoplay=1', 'mute=1', 'loop=1', 'playlist=dQw4w9WgXcQ', 'controls=0', 'fs=0'].every(x => src.includes(x)), 'qué es: el video ya está en reproducción, en bucle y sin sonido, sin controles ni duración');
                ok(await about.getByRole('button', { name: /Reproducir/ }).count() === 0 && await about.locator('iframe').evaluate(f => getComputedStyle(f).pointerEvents) === 'none', 'qué es: sin botón «Reproducir» y el reproductor no muestra su barra al pasar el cursor');
                const sonido = about.getByRole('button', { name: 'Activar el sonido del video' });
                ok(await sonido.evaluate(b => getComputedStyle(b).opacity) === '0', 'qué es: el botón de sonido está oculto hasta pasar el cursor');
                await media.hover(); await page.waitForTimeout(400);
                ok(await sonido.evaluate(b => getComputedStyle(b).opacity) === '1', 'qué es: al pasar el cursor aparece SÓLO el botón de sonido');
                if (SHOTS) await about.screenshot({ path: `${SHOTS}/publico-que-es-video.png` });
                await sonido.click();
                ok(await about.getByRole('button', { name: 'Silenciar el video' }).getAttribute('aria-pressed') === 'true', 'qué es: el sonido se activa y se vuelve a silenciar con el mismo botón');
                const raw = await (await fetch(`http://127.0.0.1:${PORT}/`, { headers: { 'X-Forwarded-Host': 'clubplatform.org' } })).text();
                ok(raw.includes('<link rel="canonical" href="https://clubplatform.org/">') && raw.includes('application/ld+json') && raw.includes('og:title'), 'SIN JavaScript: el head ya viene resuelto del servidor');
                // v4.1374: el formulario ya no está en la portada: vive en /contacto.
                ok(await page.locator('form input[autocomplete="name"]').count() === 0 && await page.locator('[data-block="contact"]').count() === 0, 'contacto: la portada ya no tiene el formulario');
                await page.click('header a:has-text("Solicitar información")');
                await page.waitForSelector('h1:has-text("Contáctanos")');
                ok(page.url() === `${PUB}/contacto` && await page.locator('.bg-rotary-topbar a[href="https://www.endpolio.org"]').count() === 1 && await page.locator('footer').count() >= 1 && await noOverflow(page), 'contacto: «Solicitar información» abre /contacto con la plantilla del sitio');
                ok(await page.locator('section.bg-rotary-concrete a').count() === 3 && await page.locator('h2:has-text("Envíanos un mensaje")').count() === 1, 'contacto: la estructura de la página Contacto de los sitios (tarjetas, formulario, columna lateral)');
                if (SHOTS) await page.screenshot({ path: `${SHOTS}/publico-contacto.png`, fullPage: true });
                await page.fill('form input[autocomplete="name"]', 'Visitante'); await page.fill('form input[type="email"]', 'visitante@ejemplo.org'); await page.check('form input[type="checkbox"]');
                await page.click('form button[type="submit"]'); await page.waitForSelector('[role="status"]:has-text("Recibimos")');
                ok((await db.query(`SELECT COUNT(*)::int n FROM "PlatformSiteLead" WHERE email = 'visitante@ejemplo.org' AND "pagePath" = '/contacto'`)).rows[0].n === 1, 'el formulario real de /contacto guarda la solicitud');
                const rawC = await (await fetch(`http://127.0.0.1:${PORT}/contacto`, { headers: { 'X-Forwarded-Host': 'clubplatform.org' } })).text();
                ok(rawC.includes('<link rel="canonical" href="https://clubplatform.org/contacto">'), 'contacto: SIN JavaScript, head y canónica propios');
                await page.goto(`${PUB}/`, { waitUntil: 'networkidle' });
            }
            // v4.1386: el pie institucional con el patrón de My Rotary.
            { const pie = page.locator('footer[data-footer="myrotary"]'); await pie.scrollIntoViewIfNeeded();
                const g = await pie.evaluate(el => { const cs = getComputedStyle(el); const strip = el.lastElementChild; const ul = el.querySelector('nav[aria-label="Pie de página"] ul'); const as = [...el.querySelectorAll('nav[aria-label="Pie de página"] a')]; const box = el.firstElementChild.getBoundingClientRect(); return { bg: cs.backgroundColor, strip: getComputedStyle(strip).backgroundColor, color: cs.color, dir: getComputedStyle(ul).flexDirection, links: as.map(a => a.firstChild.textContent.trim()), size: getComputedStyle(as[0]).fontSize, weight: getComputedStyle(as[0]).fontWeight, ext: as.filter(a => a.target === '_blank').map(a => a.href), icons: el.querySelectorAll('ul[aria-label="Redes sociales"] a').length, copy: strip.textContent, w: Math.round(box.width - parseFloat(getComputedStyle(el.firstElementChild).paddingLeft) - parseFloat(getComputedStyle(el.firstElementChild).paddingRight)), font: cs.fontFamily.split(',')[0].replace(/["']/g, '') }; });
                ok(g.bg === 'rgb(12, 60, 124)' && g.strip === 'rgb(50, 60, 68)' && g.color === 'rgb(255, 255, 255)', `pie en ${name}: banda #0C3C7C, franja #323C44 y texto blanco (${g.bg} / ${g.strip})`);
                ok(g.dir === (vp.width >= 992 ? 'row' : 'column'), `pie en ${name}: el menú va en ${vp.width >= 992 ? 'fila a la derecha' : 'columna'} (${g.dir})`);
                ok(JSON.stringify(g.links) === JSON.stringify(['Comunícate con nosotros', 'Club Platform', 'Rotary.org']) && g.size === '14px' && Number(g.weight) >= 700, `pie en ${name}: los tres enlaces, 14 px en negrita (${g.links.join(' · ')}, ${g.size}, ${g.weight})`);
                ok(g.ext.length === 1 && g.ext[0].startsWith('https://www.rotary.org/es'), `pie en ${name}: sólo Rotary.org abre pestaña nueva`);
                ok(g.icons === 2 && g.copy.includes(`©${new Date().getFullYear()} Club Platform`) && !/Rotary International\. Todos/.test(g.copy) && g.font === 'Open Sans', `pie en ${name}: redes configuradas, copyright de Club Platform con el año en curso, Open Sans`);
                ok(await pie.locator('text=Política de Privacidad').count() === 0 && await noOverflow(page), `pie en ${name}: sin enlaces legales sin destino y sin desborde`);
                if (name === 'escritorio') ok(g.w === 1200, `pie en escritorio: contenido de 1200 px como My Rotary (${g.w})`);
                if (SHOTS) await pie.screenshot({ path: `${SHOTS}/publico-pie-${name}.png` });
            }
            if (name === 'movil') { await page.click('button[aria-controls="menu-movil"]'); ok(await page.locator('#menu-movil a').count() >= 3, 'menú móvil accesible'); await page.keyboard.press('Escape'); }
            if (name === 'escritorio') ok(await page.locator('text=Vista previa:').count() === 0, 'el público no ve avisos de edición');
            // Las secciones aparecen al entrar en pantalla: se recorre la página antes de capturarla.
            await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } window.scrollTo(0, 0); });
            await page.waitForTimeout(900);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/publico-${name}.png`, fullPage: true });
            await ctx.close();
        }

        // v4.1369: el botón de la cabecera lleva a la agenda SIN desmontar la plantilla.
        { const cur = (await call('/admin', { t: T.admin })).json;
            const d = structuredClone(cur.draft); d.settings.nav.showCta = true; d.settings.nav.cta = { label: 'Agendar capacitación', icon: '', variant: 'primary', action: { type: 'training', target: '' } };
            // v4.1376: «Soluciones» con submenú y sin destino propio.
            const solL = d.settings.nav.links.find(l => l.id === 'nav-soluciones');
            if (solL) { solL.action = { type: 'none', target: '' }; solL.children = [{ id: 'sub-que', label: 'Para distritos', icon: 'district', action: { type: 'section', target: 'que-es' } }, { id: 'sub-cto', label: 'Para clubes rotarios', action: { type: 'contact', target: '' } }]; }
            ok((await call('/admin/save-publish', { method: 'PUT', t: T.admin, body: { site: d, baseVersion: cur.draftVersion } })).status === 200, 'plantilla persistente: botón «Agendar capacitación» publicado');
            resetLiveSiteCache();
            const { ctx, page } = await open({ width: 1440, height: 900 });
            await page.goto(`${PUB}/`, { waitUntil: 'networkidle' });
            await page.waitForSelector('[data-block="hero"] h1');
            await page.evaluate(() => { window.__hdr = document.querySelector('header'); window.__top = document.querySelector('.bg-rotary-topbar'); window.__foot = document.querySelector('footer'); window.__blank = 0; new MutationObserver(() => { if (!document.querySelector('header')) window.__blank++; }).observe(document.body, { childList: true, subtree: true }); });
            await page.click('header a:has-text("Agendar capacitación")');
            await page.waitForSelector('h1:has-text("Agenda de Capacitaciones y Soporte")');
            ok(page.url() === `${PUB}/agendar-capacitacion`, 'plantilla persistente: el botón navega dentro del sitio, sin recargar');
            ok(await page.evaluate(() => window.__hdr === document.querySelector('header') && window.__top === document.querySelector('.bg-rotary-topbar') && window.__foot === document.querySelector('footer') && window.__blank === 0), 'plantilla persistente: barra, cabecera y pie son los MISMOS nodos y nunca desaparecieron');
            // v4.1376: el submenú se abre con el puntero y navega sin desmontar la cabecera.
            await page.hover('header nav[aria-label="Principal"] button:has-text("Soluciones")');
            await page.waitForSelector('header [role="menu"]');
            ok(await page.locator('header [role="menu"] a').count() === 2 && await page.locator('header [role="menu"] a:has-text("Para clubes rotarios")').isVisible(), 'submenú: «Soluciones» despliega sus opciones al pasar el puntero, sin repetirse a sí mismo');
            ok(await page.locator('header [role="menu"] a:has-text("Para distritos") svg').count() === 1 && await page.locator('header [role="menu"] a:has-text("Soluciones")').count() === 0, 'submenú (v4.1377): la opción lleva su ícono y «Soluciones» no aparece dentro de su propio menú');
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/publico-submenu.png`, clip: { x: 0, y: 0, width: 1440, height: 420 } });
            await page.click('header [role="menu"] a:has-text("Para clubes rotarios")');
            await page.waitForSelector('h1:has-text("Contáctanos")');
            ok(page.url() === `${PUB}/contacto` && await page.evaluate(() => window.__hdr === document.querySelector('header')), 'submenú: una opción navega sin desmontar la cabecera');
            await page.keyboard.press('Escape');
            await page.click('header nav[aria-label="Principal"] a >> nth=0');
            await page.waitForSelector('[data-block="hero"] h1');
            ok(page.url() === `${PUB}/#que-es` && await page.evaluate(() => window.__hdr === document.querySelector('header') && window.__blank === 0), 'plantilla persistente: el menú vuelve a la portada sin desmontar la cabecera');
            ok(errors.length === 0, 'plantilla persistente: sin errores de JavaScript');
            await ctx.close(); }

        // v4.1368: la agenda de capacitación, dentro de la plantilla del sitio institucional.
        { const { ctx, page } = await open({ width: 1440, height: 900 }, SHOTS ? 2 : 1);
            await page.goto(`${PUB}/agendar-capacitacion`, { waitUntil: 'networkidle' });
            await page.waitForSelector('h1:has-text("Agenda de Capacitaciones y Soporte")');
            ok(await page.locator('.bg-rotary-topbar a[href="https://www.endpolio.org"]').count() === 1 && await page.locator('header nav[aria-label="Principal"] a').first().isVisible() && await page.locator('footer').count() >= 1, 'agenda: con la barra superior, la cabecera y el pie del sitio institucional');
            ok(await page.locator('h1').count() === 1 && await page.locator('header img[alt="Club Platform"]').count() === 0 && await noOverflow(page), 'agenda: sin la cabecera propia de antes y sin desborde');
            ok((await page.title()).startsWith('Agendar capacitación |'), 'agenda: título del sitio');
            const raw = await (await fetch(`http://127.0.0.1:${PORT}/agendar-capacitacion`, { headers: { 'X-Forwarded-Host': 'clubplatform.org' } })).text();
            ok(raw.includes('<link rel="canonical" href="https://clubplatform.org/agendar-capacitacion">'), 'agenda: SIN JavaScript, head y canónica del dominio principal');
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/publico-agenda.png` });
            // El menú del sitio vuelve a la portada sin salir del dominio.
            await page.goto(`${PUB}/`, { waitUntil: 'networkidle' });
            ok(page.url() === `${PUB}/`, 'agenda: el dominio principal sigue sirviendo la portada');
            await ctx.close(); }
        { const { ctx, page } = await open({ width: 1280, height: 800 });
            await page.route(/^https:\/\/clubplatform\.org\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>principal</title>' }));
            await page.goto(`${APP}/agendar-capacitacion?activated=1&site=abc`);
            await page.waitForURL('https://clubplatform.org/agendar-capacitacion?activated=1&site=abc', { timeout: 15000 });
            ok(true, 'agenda: app.clubplatform.org/agendar-capacitacion lleva al dominio principal con sus parámetros');
            await ctx.close(); }

        // Aislamiento: el sitio de un club no cambia, y el panel sigue en su host.
        { const { ctx, page } = await open({ width: 1280, height: 800 });
            await page.goto(`http://rotaryejemplo.org:${PORT}/`, { waitUntil: 'networkidle' });
            ok(await page.locator('[data-block="hero"]').count() === 0, 'el sitio de un club NO muestra el sitio institucional');
            await page.goto(`${APP}/`, { waitUntil: 'networkidle' });
            ok(page.url().startsWith(APP) && await page.locator('input[type="password"]').count() === 1 && await page.locator('[data-block="hero"]').count() === 0, 'app.clubplatform.org sigue mostrando el acceso al panel');
            await ctx.close(); }

        // Desactivado: el dominio vuelve a llevar al panel.
        await call('/admin/config', { method: 'PUT', t: T.admin, body: { publicLive: false } }); resetLiveSiteCache();
        { const { ctx, page } = await open({ width: 1280, height: 800 });
            await page.route(/app\.clubplatform\.org/, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>panel</title>' }));
            await page.goto(`${PUB}/`); await page.waitForURL(/app\.clubplatform\.org/, { timeout: 15000 });
            ok(true, 'con el sitio DESACTIVADO, clubplatform.org lleva al panel como antes');
            await ctx.close(); }

        // El módulo del panel.
        { const { ctx, page } = await open({ width: 1440, height: 950 }, SHOTS ? 2 : 1);
            await page.addInitScript(([t]) => { localStorage.setItem('rotary_token', t); localStorage.setItem('rotary_user', JSON.stringify({ id: 'u-admin', email: 'central@ejemplo.org', role: 'administrator', name: 'Admin Central' })); localStorage.setItem('rotary_club', JSON.stringify({ onboardingCompleted: true })); }, [T.admin]);
            page.on('dialog', d => d.accept('Cambio desde la prueba'));
            await page.goto(`${APP}/admin/sitio-institucional`, { waitUntil: 'networkidle' });
            await page.waitForSelector('text=Vista general');
            ok(await page.locator('text=Institucional / Plataforma').count() === 1 && await page.locator('text=Estado de conexión del dominio').count() === 1 && await page.locator('text=Versión publicada').count() >= 1, 'Resumen: tipo, estado, dominio, versiones, responsable, SEO');
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel-resumen.png`, fullPage: true });
            await page.click('[role="tab"]:has-text("Páginas y contenido")');
            await page.waitForSelector('text=Contenedores');
            const titleInput = page.locator('label:text-is("Título") + input').first();
            await titleInput.fill('Editado desde el panel');
            ok(await page.locator('text=cambios sin guardar').count() === 1, 'editar marca «cambios sin guardar»');
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel-editor.png`, fullPage: true });
            await page.click('button:has-text("Guardar borrador")'); await page.waitForSelector('text=borrador con cambios sin publicar');
            ok((await call('/admin', { t: T.admin })).json.draft.pages[0].blocks[0].content.title === 'Editado desde el panel', 'guardar desde el panel escribe el borrador');
            // v4.1378: el editor de «Cómo trabajamos» con sus controles.
            await page.click('ol button:has-text("Qué es Club Platform")'); await page.waitForSelector('text=Tipo de contenido visual');
            ok(await page.locator('[role="radio"][aria-checked="true"]:has-text("Video institucional")').count() === 1 && await page.locator('button:has-text("Subir video")').count() === 1 && await page.locator('button:has-text("Biblioteca de medios")').count() === 1 && await page.locator('text=Reconocido: YouTube').count() === 1 && await page.locator('text=Vista previa del video').count() === 1, 'qué es: el editor tiene el tipo de contenido visual, subir, Biblioteca, enlace reconocido y vista previa');
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel-que-es-video.png`, fullPage: true });
            await page.click('[role="radio"]:has-text("Tarjetas informativas")'); await page.waitForSelector('text=Recorrido (plataforma → sitios → herramientas)');
            ok(await page.locator('input[placeholder="Nombre"]').count() === 3, 'qué es: «Tarjetas informativas» recupera las tres tarjetas guardadas');
            await page.click('[role="radio"]:has-text("Video institucional")');
            await page.click('ol button:has-text("Cómo trabajamos")'); await page.waitForSelector('text=Animaciones activas');
            ok(await page.locator('input[placeholder="Título de la etapa"]').count() === 4 && await page.locator('text=/Velocidad: [0-9]+%/').count() === 1 && await page.locator('text=Tono del fondo').count() === 1, 'cómo trabajamos: el editor muestra etapas, movimiento y tono, con lo guardado');
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel-como-trabajamos.png`, fullPage: true });
            ok((await call('/admin', { t: T.admin })).json.hasPublished && (await db.query(`SELECT published->'pages'->0->'blocks'->0->'content'->>'title' t FROM "PlatformSite"`)).rows[0].t === 'Título de la editora', 'y lo publicado no cambió');
            await page.click('[role="tab"]:has-text("Vista previa")');
            const frame = page.frameLocator('iframe[title^="Vista previa"]');
            await frame.locator('h1').waitFor({ timeout: 20000 });
            ok((await frame.locator('h1').textContent()).includes('Editado desde el panel') && await frame.locator('text=Vista previa del BORRADOR').count() === 1, 'la vista previa muestra el BORRADOR, con su aviso');
            for (const dev of ['Tableta', 'Móvil']) { await page.click(`button[aria-pressed]:has-text("${dev}")`); await page.frameLocator('iframe[title^="Vista previa"]').locator('h1').waitFor(); }
            ok((await page.locator('iframe[title^="Vista previa"]').evaluate(el => el.getBoundingClientRect().width)) === 390, 'vista previa en ancho de móvil (390 px)');
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel-vista-previa-movil.png`, fullPage: true });
            for (const [tab, text, shot] of [['Diseño', 'Diseño del pie', 'panel-diseno'], ['SEO', 'SEO por página', 'panel-seo'], ['Dominio', 'Activación del sitio público', 'panel-dominio'], ['Versiones', 'Versiones publicadas', 'panel-versiones'], ['Solicitudes', 'Solicitudes de información', 'panel-solicitudes'], ['Accesos', 'Accesos al sitio institucional', 'panel-accesos']]) {
                await page.click(`[role="tablist"][aria-label="Secciones del módulo"] [role="tab"]:has-text("${tab}")`); await page.waitForSelector(`text=${text}`);
                await page.waitForLoadState('networkidle');
                if (SHOTS) await page.screenshot({ path: `${SHOTS}/${shot}.png`, fullPage: true });
            }
            // v4.1386: el pie se administra desde Diseño, con vista previa en vivo.
            await page.click('[role="tablist"][aria-label="Secciones del módulo"] [role="tab"]:has-text("Diseño")'); await page.waitForSelector('text=Diseño del pie');
            const prev = page.locator('footer[data-footer="myrotary"]').first();
            ok(await prev.evaluate(el => getComputedStyle(el).backgroundColor) === 'rgb(12, 60, 124)' && await page.locator('text=Redes sociales').count() >= 1 && await page.locator('text=Copyright y enlaces legales').count() === 1 && await page.locator('text=Medidas').count() >= 1, 'pie: Diseño muestra la vista previa, redes, copyright y medidas');
            await page.fill('input[aria-label="Banda principal: hexadecimal"]', '#112233');
            ok(await prev.evaluate(el => getComputedStyle(el).backgroundColor) === 'rgb(17, 34, 51)', 'pie: cambiar el color se ve al instante en la vista previa');
            await page.fill('input[aria-label="Facebook: dirección"]', 'https://www.facebook.com/clubplatform');
            ok(await prev.locator('ul[aria-label="Redes sociales"] a').count() === 3, 'pie: una red con dirección aparece en la vista previa');
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel-pie.png`, fullPage: true });
            ok(true, 'las pestañas Diseño, SEO, Dominio, Versiones, Solicitudes y Accesos cargan');
            await ctx.close(); }

        // Sin acceso: el panel lo dice.
        { const { ctx, page } = await open({ width: 1280, height: 800 });
            await page.addInitScript(([t]) => { localStorage.setItem('rotary_token', t); localStorage.setItem('rotary_user', JSON.stringify({ id: 'u-club', email: 'club@ejemplo.org', role: 'club_admin', clubId: 'club-1' })); localStorage.setItem('rotary_club', JSON.stringify({ onboardingCompleted: true })); }, [T.club]);
            await page.goto(`${APP}/admin/sitio-institucional`, { waitUntil: 'networkidle' });
            await page.waitForSelector('text=No tienes acceso al sitio institucional');
            ok(await page.locator('text=Vista general').count() === 0, 'el administrador de un club ve «No tienes acceso», no el módulo');
            await ctx.close(); }

        ok(errors.length === 0, `sin errores de JavaScript en el navegador${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
        await browser.close();
    }
    console.log(`\n✓ [test-platform-site-e2e] ${n} comprobaciones.`);
} catch (e) {
    failed = true; console.error('\n✗', e.message); console.error(e.stack?.split('\n').slice(1, 4).join('\n'));
} finally {
    server.close(); await db.pool.end().catch(() => {});
    process.exit(failed ? 1 : 0);
}
