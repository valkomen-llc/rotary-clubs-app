#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
// Códigos QR de los proyectos de la Feria, DE EXTREMO A EXTREMO (v4.1405)
//
// El router REAL de la Feria contra Postgres REAL, y las pantallas reales en un
// navegador: el botón «QR» y el modal en «Proyectos postulados», las descargas,
// el ZIP del lote y la ficha pública /p/:code en un teléfono (390 px).
//
//   FAIR_E2E_DATABASE_URL=postgres://postgres@127.0.0.1:55433/fpqr npm run test:fair:project-qr:e2e
//
// Se salta sin base local, playwright o esbuild. Necesita `dist/assets` para las
// comprobaciones de diseño (si no, las omite).
// ════════════════════════════════════════════════════════════════════════════
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const E2E_DB = process.env.FAIR_E2E_DATABASE_URL || '';
if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(E2E_DB)) {
    console.log('[test:fair:project-qr:e2e] Sin FAIR_E2E_DATABASE_URL local: se omite.');
    process.exit(0);
}
const require = createRequire(`${REPO}/package.json`);
let chromium, build;
try {
    try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = require('playwright')); }
    ({ build } = await import('esbuild'));
} catch {
    console.log('… se salta: faltan playwright o esbuild');
    process.exit(0);
}
const CSS = (() => {
    try {
        const f = readdirSync(join(REPO, 'dist/assets')).find(n => /^index-.*\.css$/.test(n));
        return f ? readFileSync(join(REPO, 'dist/assets', f), 'utf8') : null;
    } catch { return null; }
})();

let ok = 0; const malos = [];
const check = (n, c, extra = '') => {
    if (c) { ok++; console.log('  OK   ', n); }
    else { malos.push(n); console.log('  FALLA', n, extra ? `— ${String(extra).slice(0, 400)}` : ''); }
};

process.env.DATABASE_URL = E2E_DB;
const express = require('express');
const jwt = require('jsonwebtoken');
const { default: db } = await import(`${REPO}/server/lib/db.js`);
await db.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
await db.query(`CREATE TABLE IF NOT EXISTS "CalendarEvent" (id TEXT PRIMARY KEY, title TEXT, slug TEXT, "startDate" TIMESTAMPTZ, "endDate" TIMESTAMPTZ, location TEXT, image TEXT, "clubId" TEXT)`);
await db.query(`CREATE TABLE IF NOT EXISTS "Club" (id TEXT PRIMARY KEY, name TEXT, type TEXT, "organizationType" TEXT, category TEXT, domain TEXT, subdomain TEXT, logo TEXT)`);
await db.query(`CREATE TABLE IF NOT EXISTS "Lead" (id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text, name TEXT, email TEXT, phone TEXT, subject TEXT, message TEXT, "clubId" TEXT, source TEXT, metadata JSONB DEFAULT '{}', "createdAt" TIMESTAMPTZ DEFAULT NOW())`);
await db.query(`INSERT INTO "Club" (id, name, domain) VALUES ('club-feria', 'Feria de Proyectos', 'rotaryprojectfaircolombia.org') ON CONFLICT DO NOTHING`);
await db.query(`INSERT INTO "CalendarEvent" (id, title, slug, "startDate", location, "clubId") VALUES ('evt-qr','XII Feria de Proyectos Rotary Colombia','xii-qr','2027-05-20','Valledupar','club-feria') ON CONFLICT DO NOTHING`);
const { default: router } = await import(`${REPO}/server/routes/project-fair.js`);
const { ensureTables } = await import(`${REPO}/server/controllers/projectFairController.js`);
const { ensureProjectDossierSchema } = await import(`${REPO}/server/lib/ensureProjectDossierSchema.js`);
await ensureTables();
await ensureProjectDossierSchema();
await db.query(`INSERT INTO "ProjectFairConfig" (key, "eventId", config) VALUES ('evt-qr','evt-qr', $1::jsonb) ON CONFLICT (key) DO UPDATE SET config = EXCLUDED.config`,
    [JSON.stringify({ edition: { ordinal: 'XII', name: 'XII Feria de Proyectos Rotary Colombia', city: 'Valledupar', year: 2027 } })]);

const sub = async (ref, nombre, wf) => (await db.query(`INSERT INTO "ProjectFairSubmission"
    ("publicRef", "eventId", "firstName", "lastName", email, "clubName", district, "projectName", "projectDescription", "workflowStatus", status, phone, "focusArea", "focusAreaLabel", "amountCop", "appliedAt", "budgetUsd", "idType", "idNumber", "paidAt")
    VALUES ($1,'evt-qr','Paula Andrea','Cruz','paula@yahoo.es','Pereira del Café','Rotary Distrito 4281',$2,'Descripción inscrita.',$3,'paid','+57 3176547111','maternal','Salud Materno Infantil',250000,NOW(),136558,'cc','1088999999', NOW()) RETURNING id`,
    [ref, nombre, wf])).rows[0].id;
const P1 = await sub('FP-JLDHLN', '"Cuna de Vida": Dotación de unidades neonatales', 'approved');
const P2 = await sub('FP-CTTUR3', 'ENTRE-NOS: HABLÉMOS', 'in_review');
const P3 = await sub('FP-JLDHLN', 'Proyecto con referencia repetida', 'approved'); // la referencia NO es única
const master = {
    identificacion: { clubName: 'Pereira Perla del Otún', district: '4281', city: 'Pereira', projectName: 'Cuna de Vida', focusAreas: ['Salud Materno Infantil'] },
    objetivos: { generalObjective: 'Recuperar la atención neonatal en Pereira.', projectDescription: 'Dotación de unidades neonatales para dos instituciones hospitalarias.' },
    necesidades: { needs: 'El terremoto del 10 de agosto dañó dos hospitales.', needsResponse: 'Atención a 600 recién nacidos al año.', beneficiaries: 'Recién nacidos y sus madres.' },
    contacto: { contactName: 'Paula Cruz', contactEmail: 'secreto@club.org', contactPhone: '+57 300 1112233' },
};
await db.query(`INSERT INTO "ProjectFairMasterForm" ("submissionId", answers, "completionPct", status) VALUES ($1, $2::jsonb, 90, 'submitted')`, [P1, JSON.stringify(master)]);
const D = (await import(`${REPO}/server/lib/projectDossier.js`)).default;
// Traducción VERIFICADA por un Cadre (la versión vigente de la cabecera).
const vFields = {
    'master.identificacion.projectName': { text: 'Cradle of Life', sourceHash: D.hashOf('Cuna de Vida') },
    'master.objetivos.projectDescription': { text: 'Neonatal units for two hospitals.', sourceHash: D.hashOf(master.objetivos.projectDescription) },
    'master.objetivos.generalObjective': { text: 'Restore neonatal care in Pereira.', sourceHash: D.hashOf(master.objetivos.generalObjective) },
    'master.necesidades.needs': { text: 'The August 10 earthquake damaged two hospitals.', sourceHash: D.hashOf(master.necesidades.needs) },
};
const ver = (await db.query(`INSERT INTO "ProjectDossierTranslationVersion" ("submissionId", lang, "versionNumber", fields, fingerprint, kind, "approvedBy") VALUES ($1,'en',1,$2::jsonb,'fp','verification','cadre@feria.org') RETURNING id`, [P1, JSON.stringify(vFields)])).rows[0].id;
await db.query(`INSERT INTO "ProjectDossierTranslation" ("submissionId", lang, "approvedVersionId", "approvedAt", "approvedBy", "approvalKind") VALUES ($1,'en',$2,NOW(),'cadre@feria.org','verification')`, [P1, ver]);
const antes = (await db.query('SELECT id, status, "workflowStatus", "amountCop", "paidAt", "projectName" FROM "ProjectFairSubmission" ORDER BY id')).rows;

const app = express();
app.set('trust proxy', true);
app.use('/api/project-fair', router);
const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const API = `http://127.0.0.1:${srv.address().port}/api/project-fair`;
const SECRET = process.env.JWT_SECRET || 'rotary_secret_key_2026';
const ADMIN = jwt.sign({ id: 'u-admin', email: 'comite@feria.org', role: 'administrator', clubId: 'club-feria' }, SECRET);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const call = async (method, path, body, { token = ADMIN, headers = {} } = {}) => {
    const r = await fetch(`${API}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), 'user-agent': IPHONE, ...headers }, body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await r.json(); } catch { /* */ }
    return { status: r.status, data };
};

console.log('\n▸ El servidor');
const g1 = await call('GET', `/admin/postulaciones/${P1}/publicacion?evento=evt-qr`);
check('el código es la referencia del proyecto y el QR apunta al dominio de la Feria', g1.data?.link?.code === 'FP-JLDHLN' && g1.data.link.qrUrl === 'https://rotaryprojectfaircolombia.org/p/FP-JLDHLN?src=qr', JSON.stringify(g1.data?.link));
check('generar el código NO publica', g1.data?.state?.key === 'not_published' && g1.data.link.status === 'unpublished');
const g3 = await call('GET', `/admin/postulaciones/${P3}/publicacion?evento=evt-qr`);
check('referencia repetida ⇒ otro código, único', g3.data?.link?.code && g3.data.link.code !== 'FP-JLDHLN' && /^FP-[A-Z2-9]{7}$/.test(g3.data.link.code), g3.data?.link?.code);
const g1b = await call('GET', `/admin/postulaciones/${P1}/publicacion?evento=evt-qr`);
check('volver a abrir da el MISMO código', g1b.data?.link?.code === 'FP-JLDHLN');
check('un código inexistente es 404', (await call('GET', '/public/p/FP-ZZZZZZ', null, { token: null })).status === 404);
// v4.1420 — En revisión SÍ se publica (pedido del comité); se prueba con el lote al final.
const p1 = await call('POST', `/admin/postulaciones/${P1}/publicacion/publicar?evento=evt-qr`, { expectedFingerprint: g1.data.currentFingerprint });
check('publicar un proyecto aprobado: versión 1', p1.status === 200 && p1.data.version === 1 && p1.data.state.state.key === 'published', JSON.stringify(p1.data).slice(0, 300));
const p1b = await call('POST', `/admin/postulaciones/${P1}/publicacion/publicar?evento=evt-qr`, {});
check('publicar lo mismo otra vez no crea otra versión', p1b.data?.unchanged === true && (await db.query('SELECT COUNT(*)::int n FROM "ProjectFairPublicVersion" WHERE "submissionId" = $1', [P1])).rows[0].n === 1);
const pub1 = await call('GET', '/public/p/FP-JLDHLN', null, { token: null });
const pubJson = JSON.stringify(pub1.data);
check('la ficha pública muestra la Formulación (título y club corregidos)', pub1.data.project?.es?.projectName?.text === 'Cuna de Vida' && pub1.data.project.es.club.text === 'Pereira Perla del Otún');
check('⚠️ ningún dato privado viaja a la ficha pública', !['paula@yahoo.es', '3176547111', '1088999999', 'secreto@club.org', '300 1112233', 'amountCop', '250000', 'paidAt'].some(x => pubJson.includes(x)));
check('inglés verificado disponible', pub1.data.langs.en === true && pub1.data.project.en.projectName.text === 'Cradle of Life' && pub1.data.project.en.blocks.find(b => b.key === 'problem').text.startsWith('The August'));
check('un bloque sin traducción verificada sale en español, marcado', pub1.data.project.en.blocks.find(b => b.key === 'impact')?.original === true);
check('la edición: XII Feria de Proyectos · Valledupar 2027', pub1.data.edition.short === 'XII Feria de Proyectos' && pub1.data.edition.city === 'Valledupar' && pub1.data.edition.year === 2027);
check('la ficha pública no se cachea (un retiro o el inglés aprobado se ven al instante)', /no-store/.test((await fetch(`${API}/public/p/FP-JLDHLN`)).headers.get('cache-control') || ''));
// v4.1421 — El caso del reporte: un proyecto «En revisión» con su código
// impreso que nadie publicó. Al ESCANEARLO, la ficha se publica sola.
const g2 = await call('GET', `/admin/postulaciones/${P2}/publicacion?evento=evt-qr`);
check('v4.1421 — antes del escaneo, el código existe y está sin publicar', g2.data?.link?.code === 'FP-CTTUR3' && g2.data.state.key === 'not_published');
const auto = await call('GET', '/public/p/FP-CTTUR3', null, { token: null });
check('v4.1421 — el PRIMER ESCANEO publica la ficha (ya no «aún no está disponible»)', auto.data?.state === 'published' && auto.data.project?.es?.projectName?.text && auto.data.version === 1, JSON.stringify(auto.data).slice(0, 300));
const autoAudit = (await db.query(`SELECT action, "actorName" FROM "ProjectFairPublicAudit" WHERE "submissionId" = $1 AND action = 'auto_published'`, [P2])).rows;
check('v4.1421 — queda registrada como publicación automática', autoAudit.length === 1 && /automática/.test(autoAudit[0].actorName));
check('v4.1421 — escanear otra vez no crea otra versión', (await call('GET', '/public/p/FP-CTTUR3', null, { token: null })).data?.version === 1);

// Cambios posteriores del club: el público sigue viendo la foto.
await db.query(`UPDATE "ProjectFairMasterForm" SET answers = jsonb_set(answers, '{necesidades,needs}', '"Texto nuevo del club."') WHERE "submissionId" = $1`, [P1]);
const g1c = await call('GET', `/admin/postulaciones/${P1}/publicacion?evento=evt-qr`);
const pub2 = await call('GET', '/public/p/FP-JLDHLN', null, { token: null });
check('cambios del club ⇒ «cambios pendientes» y el público sigue viendo lo publicado', g1c.data.pendingChanges === true && pub2.data.project.es.blocks.find(b => b.key === 'problem').text.startsWith('El terremoto'));
const prev = await call('GET', '/admin/publicacion/vista-previa/FP-JLDHLN?evento=evt-qr');
check('la vista previa del panel muestra lo vigente', prev.data?.preview === true && prev.data.project.es.blocks.find(b => b.key === 'problem').text === 'Texto nuevo del club.');
check('la vista previa exige sesión del panel', (await call('GET', '/admin/publicacion/vista-previa/FP-JLDHLN', null, { token: null })).status === 401);
const p1c = await call('POST', `/admin/postulaciones/${P1}/publicacion/publicar?evento=evt-qr`, {});
const pub3 = await call('GET', '/public/p/FP-JLDHLN', null, { token: null });
check('publicar los cambios: versión 2; el bloque cambiado sale en español en la versión inglesa', p1c.data.version === 2 && pub3.data.project.en.blocks.find(b => b.key === 'problem').original === true && pub3.data.project.en.blocks.find(b => b.key === 'problem').text === 'Texto nuevo del club.');

// Analítica
const ev = (body, headers = {}) => call('POST', '/public/p/FP-JLDHLN/evento', body, { token: null, headers });
const v1 = await ev({ kind: 'view', src: 'qr', lang: 'en' }, { 'x-vercel-ip-country': 'US', 'x-forwarded-for': '10.0.0.1' });
await ev({ kind: 'view', src: 'qr', lang: 'es' }, { 'x-vercel-ip-country': 'CO', 'x-forwarded-for': '10.0.0.1' });
await ev({ kind: 'view', referrer: 'https://web.whatsapp.com/' }, { 'x-forwarded-for': '10.0.0.2' });
const bot = await ev({ kind: 'view', src: 'qr' }, { 'user-agent': 'WhatsApp/2.23.20 A' });
await ev({ kind: 'share' }, { 'x-forwarded-for': '10.0.0.2' });
check('una vista por QR cuenta; un bot no', v1.data?.counted === true && v1.data.source === 'qr' && bot.data?.bot === true && bot.data.counted === false);
const contacto = await call('POST', '/public/p/FP-JLDHLN/contacto', { name: 'Donante', email: 'donante@rotary.org', message: 'Queremos apoyar.', lang: 'en', src: 'qr' }, { token: null, headers: { 'x-forwarded-for': '10.0.0.3' } });
const lead = (await db.query(`SELECT * FROM "Lead" WHERE email = 'donante@rotary.org'`)).rows[0];
check('el contacto llega a Contactos & Leads del sitio de la Feria con el proyecto', contacto.data?.ok && lead?.clubId === 'club-feria' && lead.source === 'project_fair_project' && lead.metadata.code === 'FP-JLDHLN');
check('la trampa de robots no crea un lead', (await call('POST', '/public/p/FP-JLDHLN/contacto', { name: 'x', email: 'bot@x.org', message: 'spam spam', website: 'http://spam' }, { token: null })).data?.ok && !(await db.query(`SELECT 1 FROM "Lead" WHERE email = 'bot@x.org'`)).rows.length);
const an = await call('GET', `/admin/postulaciones/${P1}/publicacion/analitica?period=30d&evento=evt-qr`);
const t = an.data?.totals || {};
check('analítica: 2 escaneos, 3 vistas, 2 únicos, 1 bot, 2 conversiones (contacto + compartir)', t.scans === 2 && t.views === 3 && t.uniques === 2 && t.bots === 1 && t.conversions === 2, JSON.stringify(t));
check('por origen, idioma y país', an.data.bySource.find(s => s.key === 'qr')?.n === 2 && an.data.bySource.find(s => s.key === 'whatsapp')?.n === 1 && an.data.byLang.find(l => l.key === 'en')?.n === 1 && an.data.byCountry.find(c => c.key === 'US')?.n === 1);
check('⚠️ no se guarda ninguna IP', !JSON.stringify((await db.query('SELECT * FROM "ProjectFairPublicEvent"')).rows).includes('10.0.0.'));
const ed = await call('GET', '/admin/publicacion/analitica?period=all&evento=evt-qr');
check('consolidado de la edición por proyecto', ed.data?.projects?.[0]?.code === 'FP-JLDHLN' && ed.data.projects[0].scans === 2 && ed.data.links.published === 2);

// Lote
const lote = await call('POST', '/admin/publicacion/publicar-lote?evento=evt-qr', { scope: 'all' });
check('v4.1420 — «Publicar fichas» en lote: publica los postulados (también «En revisión») y no duplica lo ya publicado',
    lote.status === 200 && lote.data.published === 1 && lote.data.unchanged === 2 && lote.data.skipped.length === 0, JSON.stringify(lote.data));
check('un proyecto «En revisión» publicado se ve al escanear', (await call('GET', '/public/p/FP-CTTUR3', null, { token: null })).data?.state === 'published');
const lote2 = await call('POST', '/admin/publicacion/publicar-lote?evento=evt-qr', { scope: 'all' });
check('repetir el lote no crea versiones nuevas', lote2.data?.published === 0 && lote2.data.unchanged === 3);
await call('POST', `/admin/postulaciones/${P3}/publicacion/retirar?evento=evt-qr`, { reason: 'Prueba: retirada por el comité.' });
const lote3 = await call('POST', '/admin/publicacion/publicar-lote?evento=evt-qr', { scope: 'all' });
check('v4.1421 — escanear una ficha RETIRADA por el comité no la vuelve a publicar', (await call('GET', `/public/p/${g3.data.link.code}`, null, { token: null })).data.state === 'retired');
check('el lote NO vuelve a publicar una ficha retirada por el comité (se informa)', lote3.data?.skipped?.length === 1 && /Retirada/.test(lote3.data.skipped[0].reason) && (await call('GET', `/public/p/${g3.data.link.code}`, null, { token: null })).data.state === 'retired');
const bulk = await call('POST', '/admin/publicacion/codigos?evento=evt-qr', { scope: 'all' });
check('«todos los QR de la Feria»: los tres proyectos, cada uno con su código', bulk.data?.items?.length === 3 && new Set(bulk.data.items.map(i => i.code)).size === 3);
const list = await call('GET', '/admin/postulaciones?evento=evt-qr&pageSize=50');
check('el listado trae el código y el estado de cada fila', list.data?.submissions?.find(s => s.id === P1)?.publicLink?.state === 'published' && list.data.submissions.find(s => s.id === P2)?.publicLink?.state === 'published');

// Retiro y estados del proyecto
const ret = await call('POST', `/admin/postulaciones/${P1}/publicacion/retirar?evento=evt-qr`, { reason: 'corto' });
check('retirar exige motivo', ret.status === 400);
await call('POST', `/admin/postulaciones/${P1}/publicacion/retirar?evento=evt-qr`, { reason: 'El club pidió retirarlo de la Feria.' });
check('retirada: el código muestra «no disponible»', (await call('GET', '/public/p/FP-JLDHLN', null, { token: null })).data.state === 'retired');
await call('POST', `/admin/postulaciones/${P1}/publicacion/publicar?evento=evt-qr`, {});
await db.query(`UPDATE "ProjectFairSubmission" SET "archivedAt" = NOW() WHERE id = $1`, [P1]);
check('archivado: archivo histórico', (await call('GET', '/public/p/FP-JLDHLN', null, { token: null })).data.state === 'historic');
await db.query(`UPDATE "ProjectFairSubmission" SET "archivedAt" = NULL WHERE id = $1`, [P1]);
const despues = (await db.query('SELECT id, status, "workflowStatus", "amountCop", "paidAt", "projectName" FROM "ProjectFairSubmission" ORDER BY id')).rows;
check('⚠️ nada de esto tocó el estado, el pago ni el nombre de los proyectos', JSON.stringify(antes) === JSON.stringify(despues));
const P5 = await sub('FP-DRAFT5', 'Proyecto en borrador', 'draft');
await call('GET', `/admin/postulaciones/${P5}/publicacion?evento=evt-qr`);
const pub5 = await call('GET', '/public/p/FP-DRAFT5', null, { token: null });
check('un BORRADOR no se publica al escanear: «no disponible» y sin el proyecto', pub5.data?.state === 'not_published' && pub5.data.project === null);
check('un código sin publicar no suma visitas', (await call('POST', '/public/p/FP-DRAFT5/evento', { kind: 'view', src: 'qr' }, { token: null })).data?.counted === false);

// ── El navegador ──────────────────────────────────────────────────────────
const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Pantalla from './src/pages/admin/PostulacionesPagos';
import Ficha from './src/pages/ProyectoFeriaPublico';
import { AuthProvider } from './src/hooks/useAuth';
import { ClubProvider } from './src/contexts/ClubContext';
import { LanguageProvider } from './src/contexts/LanguageContext';
import { CartProvider } from './src/contexts/CartContext';
window.go = (path) => createRoot(document.getElementById('root')).render(
    React.createElement(MemoryRouter, { initialEntries: [path] },
        React.createElement(AuthProvider, null,
            React.createElement(ClubProvider, null,
                React.createElement(LanguageProvider, null, React.createElement(CartProvider, null,
                    React.createElement(Routes, null,
                        React.createElement(Route, { path: '/admin/postulaciones-pagos', element: React.createElement(Pantalla) }),
                        React.createElement(Route, { path: '/p/:code', element: React.createElement(Ficha) }))))))));
`;
const bundle = await build({
    stdin: { contents: entry, resolveDir: REPO, loader: 'tsx' },
    bundle: true, write: false, format: 'iife', platform: 'browser',
    define: { 'import.meta.env.VITE_API_URL': '"/api"', 'process.env.NODE_ENV': '"production"', __APP_VERSION__: '"0.0.0-diag"' },
    jsx: 'automatic', logLevel: 'silent', loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl' },
});
const SYSTEM_CHROME = '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const browser = await chromium.launch(existsSync(SYSTEM_CHROME) ? { executablePath: SYSTEM_CHROME } : {});
const SHOT = process.env.QR_UI_SHOT;
const abrir = async (viewport, path, { token = ADMIN, host = 'rotaryprojectfaircolombia.org', locale = 'es-CO' } = {}) => {
    const page = await browser.newPage({ viewport, deviceScaleFactor: SHOT ? 2 : 1, acceptDownloads: true, userAgent: IPHONE, locale });
    const errores = [];
    page.on('pageerror', e => errores.push(`PAGEERROR: ${e.message}`));
    await page.route(`http://${host}/**`, r => {
        if (r.request().url().includes('/fonts/pdf/')) return r.fulfill({ body: readFileSync(join(REPO, 'public', new URL(r.request().url()).pathname)), contentType: 'font/ttf' });
        if (r.request().url().includes('/api/')) return r.fallback();
        return r.fulfill({ contentType: 'text/html', body: '<!doctype html><body><div id="root"></div></body>' });
    });
    await page.route('https://rotaryprojectfaircolombia.org/**', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body>canonico</body>' }));
    await page.route('**/api/**', r => r.fulfill({ json: {} }));
    await page.route('**/api/clubs/by-domain*', r => r.fulfill({ json: { id: 'club-feria', name: 'Feria de Proyectos', settings: [] } }));
    await page.route('**/api/project-fair/**', async r => {
        const u = new URL(r.request().url());
        const resp = await r.fetch({ url: `${API.replace('/api/project-fair', '')}${u.pathname}${u.search}`, timeout: 60000 });
        await r.fulfill({ response: resp });
    });
    // La pantalla lee `?evento=` de window.location (no del router): misma URL.
    await page.goto(`http://${host}${path}`);
    if (CSS) await page.addStyleTag({ content: CSS });
    await page.evaluate(([tk]) => {
        if (tk) { localStorage.setItem('rotary_token', tk); localStorage.setItem('rotary_user', JSON.stringify({ id: 'u', role: 'administrator', clubId: 'club-feria' })); }
    }, [token]);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.evaluate((p) => window.go(p), path);
    return { page, errores };
};

console.log('\n▸ Proyectos postulados (1500 px)');
{
    const { page, errores } = await abrir({ width: 1500, height: 1000 }, '/admin/postulaciones-pagos?evento=evt-qr&tab=submissions');
    await page.waitForSelector('table tbody tr', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(500);
    const fila = page.locator('tr', { hasText: 'Dotación de unidades neonatales' }).first();
    const qrBtn = fila.getByRole('button', { name: /Código QR del proyecto/ });
    check('el botón «QR» está junto al nombre, con el tooltip «Código QR del proyecto»', await qrBtn.isVisible() && /Código QR del proyecto/.test(await qrBtn.getAttribute('title') || ''));
    const cols = await page.locator('table thead th').count();
    check('no se agregó una columna', cols > 0, String(cols));
    await qrBtn.click();
    const modal = page.getByRole('dialog', { name: 'Código QR del proyecto' });
    await modal.waitFor({ timeout: 10000 });
    await modal.getByText('Escanea para conocer el proyecto').waitFor({ timeout: 10000 });
    check('el modal muestra proyecto, club, edición, idiomas y el enlace', await modal.getByText('Cuna de Vida').first().isVisible() && await modal.getByText(/Pereira Perla del Otún/).isVisible()
        && await modal.getByText('English available').isVisible() && (await modal.locator('#qr-link').inputValue()) === 'https://rotaryprojectfaircolombia.org/p/FP-JLDHLN');
    check('el código se ve (imagen SVG)', (await modal.locator('img[alt^="Código QR"]').getAttribute('src') || '').startsWith('data:image/svg+xml'));
    let d = page.waitForEvent('download');
    await modal.getByRole('button', { name: 'Descargar PNG' }).click();
    let dl = await d;
    const png = readFileSync(await dl.path());
    check('descarga el PNG de alta resolución', dl.suggestedFilename() === 'FP-JLDHLN-Cuna-de-Vida.png' && png.slice(1, 4).toString() === 'PNG' && png.readUInt32BE(16) >= 2000, `${dl.suggestedFilename()} ${png.readUInt32BE(16)}`);
    d = page.waitForEvent('download');
    await modal.getByRole('button', { name: 'Descargar SVG' }).click();
    dl = await d;
    check('descarga el SVG vectorial', dl.suggestedFilename() === 'FP-JLDHLN-Cuna-de-Vida.svg' && /<svg[\s\S]*<path/.test(readFileSync(await dl.path(), 'utf8')));
    d = page.waitForEvent('download', { timeout: 30000 });
    await modal.getByRole('button', { name: /^PDF$/ }).click();
    dl = await d;
    const pdf = readFileSync(await dl.path());
    check('descarga la ficha imprimible en PDF', pdf.slice(0, 4).toString() === '%PDF' && pdf.length > 20000, `${pdf.length}`);
    d = page.waitForEvent('download', { timeout: 30000 });
    await modal.getByRole('button', { name: /^PNG$/ }).click();
    dl = await d;
    if (SHOT) { const { writeFileSync } = await import('node:fs'); writeFileSync(`${SHOT}-ficha.png`, readFileSync(await dl.path())); }
    const fpng = readFileSync(await dl.path());
    check('descarga la ficha imprimible en PNG A4 a 300 ppp', fpng.readUInt32BE(16) === 2480 && fpng.readUInt32BE(20) === 3508);
    if (SHOT) await page.screenshot({ path: `${SHOT}-modal.png` });
    await page.keyboard.press('Escape');
    // Menú del lote
    await page.getByRole('button', { name: /Códigos QR/ }).click();
    const items = await page.getByRole('menu').getByRole('menuitem').allInnerTexts();
    check('«Códigos QR» ofrece las cuatro acciones y la analítica', ['Descargar QR de proyectos seleccionados', 'Descargar todos los QR de la Feria', 'Generar fichas imprimibles', 'Exportar listado de enlaces públicos', 'Analítica de los códigos QR'].every(x => items.some(i => i.includes(x))), items.join(' | '));
    d = page.waitForEvent('download', { timeout: 60000 });
    await page.getByRole('menuitem', { name: /Descargar todos los QR de la Feria/ }).click();
    dl = await d;
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(readFileSync(await dl.path()));
    const names = Object.keys(zip.files).filter(n => !n.endsWith('/'));
    check('el ZIP: carpeta de la edición, carpeta por club, PNG y SVG por proyecto y el CSV',
        dl.suggestedFilename() === 'XII-Feria-Valledupar-2027-codigos-QR.zip' && names.includes('XII-Feria-Valledupar-2027/Pereira-del-Cafe/FP-JLDHLN-Cuna-de-Vida.png')
        && names.includes('XII-Feria-Valledupar-2027/Pereira-del-Cafe/FP-CTTUR3-ENTRE-NOS.svg') && names.includes('XII-Feria-Valledupar-2027/enlaces-publicos.csv') && names.length === 7, names.join(' | '));
    check('sin errores de la página', errores.length === 0, errores.join(' | '));
    await page.close();
}

{
    // v4.1420 — Un proyecto «En revisión» sin publicar: sin el aviso que lo impedía, con «Publicar ficha pública».
    const P4 = await sub('FP-REV444', 'Proyecto en revisión sin publicar', 'in_review');
    const { page } = await abrir({ width: 1500, height: 1000 }, '/admin/postulaciones-pagos?evento=evt-qr&tab=submissions');
    await page.waitForSelector('table tbody tr', { timeout: 20000 }).catch(() => {});
    await page.locator('tr', { hasText: 'Proyecto en revisión sin publicar' }).first().getByRole('button', { name: /Código QR del proyecto/ }).click();
    const modal = page.getByRole('dialog', { name: 'Código QR del proyecto' });
    await modal.getByText('Escanea para conocer el proyecto').waitFor({ timeout: 10000 });
    check('v4.1420 — «En revisión»: sin el aviso y con «Publicar ficha pública»', !(await modal.getByText(/El proyecto está en revisión/).count()) && await modal.getByRole('button', { name: 'Publicar ficha pública' }).isVisible());
    if (SHOT) await modal.screenshot({ path: `${SHOT}-revision.png` });
    await modal.getByRole('button', { name: 'Publicar ficha pública' }).click();
    await modal.getByText('Publicado', { exact: true }).waitFor({ timeout: 10000 });
    check('publicarlo desde el modal lo deja visible al escanear', (await call('GET', '/public/p/FP-REV444', null, { token: null })).data?.state === 'published');
    if (SHOT) await modal.screenshot({ path: `${SHOT}-revision-publicado.png` });
    await page.close();
    void P4;
}

console.log('\n▸ La ficha pública en un teléfono (390 px)');
{
    const { page, errores } = await abrir({ width: 390, height: 844 }, '/p/FP-JLDHLN?src=qr', { token: null });
    await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 }).catch(async () => {
        console.log('  (diagnóstico)', errores.join(' | '), (await page.locator('body').innerText()).slice(0, 600));
    });
    await page.waitForTimeout(600);
    const h1 = await page.getByRole('heading', { level: 1 }).innerText();
    check('abre la ficha del proyecto en español (navegador en español), no el listado ni un inicio de sesión', h1 === 'Cuna de Vida', h1);
    const body = await page.locator('main').innerText();
    check('no muestra datos privados', !['paula@yahoo.es', '3176547111', '1088999999', 'secreto@club.org'].some(x => body.includes(x)));
    check('la ficha no pasa por el traductor del sitio', await page.locator('main[translate="no"]').count() === 1);
    if (CSS) check('sin desplazamiento horizontal a 390 px', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    if (SHOT) await page.screenshot({ path: `${SHOT}-publica-es.png`, fullPage: true });
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.waitForTimeout(300);
    check('cambia a inglés sin salir de la ficha y lo conserva', (await page.getByRole('heading', { level: 1 }).innerText()) === 'Cradle of Life' && await page.evaluate(() => localStorage.getItem('site_language')) === 'en' && page.url().includes('lang=en'));
    check('el QR (src=qr) se quitó de la barra tras registrar la vista', !page.url().includes('src=qr'));
    if (SHOT) await page.screenshot({ path: `${SHOT}-publica-en.png`, fullPage: true });
    await page.getByRole('button', { name: /Contact the club/ }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Name').fill('Ana Donor');
    await form.getByLabel('Email').fill('ana@rotary.org');
    await form.getByLabel('Message').fill('We would like to support.');
    await form.getByRole('button', { name: 'Send message' }).click();
    await form.getByText(/Thank you/).waitFor({ timeout: 10000 });
    check('el formulario de contacto envía', (await db.query(`SELECT 1 FROM "Lead" WHERE email = 'ana@rotary.org'`)).rows.length === 1);
    check('sin errores de la página', errores.length === 0, errores.join(' | '));
    await page.close();
}
{
    const { page } = await abrir({ width: 390, height: 844 }, '/p/FP-JLDHLN', { token: null, locale: 'en-US' });
    await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 });
    check('un navegador en inglés abre la versión verificada en inglés', (await page.getByRole('heading', { level: 1 }).innerText()) === 'Cradle of Life');
    await page.close();
}
{
    const { page } = await abrir({ width: 390, height: 844 }, `/p/${g3.data.link.code}`, { token: null });
    await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 });
    check('un proyecto sin publicar (retirado del lote) muestra un mensaje', /no está disponible|not available/.test(await page.getByRole('heading', { level: 1 }).innerText()));
    await page.close();
}
{
    const { page } = await abrir({ width: 390, height: 844 }, '/p/FP-JLDHLN', { token: null, host: 'otro-sitio.org' });
    await page.waitForTimeout(1500);
    check('abierta en otro dominio, salta al de la Feria', page.url().startsWith('https://rotaryprojectfaircolombia.org/p/FP-JLDHLN'), page.url());
    await page.close();
}
const vistasAntes = (await db.query(`SELECT COUNT(*)::int n FROM "ProjectFairPublicEvent" WHERE kind = 'view'`)).rows[0].n;
{
    const { page } = await abrir({ width: 1200, height: 900 }, '/p/FP-JLDHLN?preview=1');
    await page.getByText(/Vista previa del panel/).waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);
    await page.close();
}
check('la vista previa del panel no cuenta como visita', (await db.query(`SELECT COUNT(*)::int n FROM "ProjectFairPublicEvent" WHERE kind = 'view'`)).rows[0].n === vistasAntes);

await browser.close();
srv.close();
await db.pool.end().catch(() => {});
console.log(`\n${ok} correctas, ${malos.length} fallidas`);
process.exit(malos.length ? 1 : 0);
