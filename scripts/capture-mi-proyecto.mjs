#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// Capturas de «Mi proyecto» para motion graphics (v4.1477)
//
//   npx vite build
//   FAIR_E2E_DATABASE_URL=postgres://…@localhost:…/<base vacía> \
//     node scripts/capture-mi-proyecto.mjs [carpeta de salida]
//
// Fotografía la INTERFAZ REAL: la aplicación compilada (`dist/`), el router
// real del módulo y Postgres. S3 y Stripe son simulados en esta máquina: no hay
// pagos, correos ni datos de clubes; el proyecto es inventado. Las medidas del
// módulo (alturas, desbordes) se comprueban de paso y la salida es distinta de
// cero si la página desborda en horizontal o hay errores de React.
//
// ⚠️ ESCRIBE EN LA BASE QUE SE LE DÉ: exige una local, vacía y desechable.
// ════════════════════════════════════════════════════════════════════
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const E2E_DB = process.env.FAIR_E2E_DATABASE_URL || '';
if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(E2E_DB)) { console.log('Falta FAIR_E2E_DATABASE_URL local: se omite.'); process.exit(0); }
if (!fs.existsSync(`${REPO}/dist/index.html`)) { console.error('Falta dist/: corre antes `npx vite build`.'); process.exit(1); }
const OUT = path.resolve(process.argv[2] || `${REPO}/docs/motion-graphics/valledupar-2027/capturas`);
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(`${REPO}/package.json`);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': '*' };
const listen = (srv) => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));

// ── S3 y Stripe simulados ────────────────────────────────────────────
const objects = new Map();
const s3Port = await listen(http.createServer((req, res) => {
    const key = decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/^\/test_bucket\//, ''));
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
        if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
        if (req.method === 'PUT') { objects.set(key, { body: Buffer.concat(chunks), type: req.headers['content-type'] }); res.writeHead(200, { ...CORS, ETag: '"x"' }); return res.end(); }
        const o = objects.get(key);
        if (req.method === 'DELETE') { objects.delete(key); res.writeHead(204, CORS); return res.end(); }
        if (!o) { res.writeHead(404, CORS); return res.end(); }
        const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
        const body = !m ? o.body : m[1] === '' ? o.body.subarray(-Number(m[2])) : o.body.subarray(Number(m[1]), m[2] ? Number(m[2]) + 1 : undefined);
        res.writeHead(m ? 206 : 200, { ...CORS, 'Content-Length': body.length, 'Content-Type': o.type || 'application/octet-stream' });
        res.end(req.method === 'HEAD' ? undefined : body);
    });
}));
const sessions = new Map();
const stripePort = await listen(http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
        const u = new URL(req.url, 'http://x'); const b = new URLSearchParams(Buffer.concat(chunks).toString());
        const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
        if (req.method === 'POST' && u.pathname === '/v1/checkout/sessions') {
            const s = { id: `cs_demo_${sessions.size + 1}`, object: 'checkout.session', status: 'open', payment_status: 'unpaid', url: 'https://checkout.invalid/demo', amount_total: Number(b.get('line_items[0][price_data][unit_amount]')), currency: 'usd', expires_at: Math.floor(Date.now() / 1000) + 86400, metadata: {} };
            sessions.set(s.id, s); return send(200, s);
        }
        const s = sessions.get(u.pathname.split('/')[4]);
        return s ? send(200, s) : send(404, { error: { message: 'no existe' } });
    });
}));
Object.assign(process.env, {
    DATABASE_URL: E2E_DB, AWS_ENDPOINT_URL_S3: `http://127.0.0.1:${s3Port}`, AWS_BUCKET_NAME: 'test_bucket', AWS_ACCESS_KEY_ID: 'test', AWS_SECRET_ACCESS_KEY: 'test', AWS_REGION: 'us-east-1',
    STRIPE_API_BASE: `http://127.0.0.1:${stripePort}`, STRIPE_SECRET_KEY: 'sk_test_fake',
});
for (const k of ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'KIE_API_KEY', 'ANTHROPIC_API_KEY', 'RESEND_API_KEY']) delete process.env[k];

// ── Datos de demostración ────────────────────────────────────────────
const express = require('express'); const jwt = require('jsonwebtoken'); const JSZip = require('jszip'); const sharp = require('sharp');
const { default: db } = await import(`${REPO}/server/lib/db.js`);
await db.query(`CREATE TABLE IF NOT EXISTS "CalendarEvent" (id TEXT PRIMARY KEY, title TEXT, slug TEXT, "startDate" TIMESTAMPTZ, "endDate" TIMESTAMPTZ, location TEXT, image TEXT, "clubId" TEXT)`);
await db.query(`CREATE TABLE IF NOT EXISTS "Club" (id TEXT PRIMARY KEY, name TEXT, type TEXT, "organizationType" TEXT, category TEXT, domain TEXT, subdomain TEXT)`);
await db.query(`INSERT INTO "CalendarEvent" (id, title, slug, "startDate", location) VALUES ('evt-demo','XII Feria de Proyectos Rotary Colombia – Valledupar 2027','feria-demo','2027-02-01T12:00:00Z','Valledupar, Cesar, Colombia') ON CONFLICT DO NOTHING`);
const { default: router } = await import(`${REPO}/server/routes/project-fair.js`);
const { ensureTables } = await import(`${REPO}/server/controllers/projectFairController.js`);
await ensureTables();
await db.query(`INSERT INTO "ProjectFairConfig" (key, "eventId", config) VALUES ('edition:evt-demo','evt-demo','{}') ON CONFLICT DO NOTHING`);
const person = async (ref, project) => {
    const { rows } = await db.query(`INSERT INTO "ProjectFairSubmission" ("publicRef", "eventId", "firstName", "lastName", email, "clubName", district, "projectName", "projectDescription", "workflowStatus", status, phone, "focusArea", "budgetUsd", "amountCop", "projectIndex", "appliedAt")
        VALUES ($1,'evt-demo','Persona','de Demostración',$2,'Club Rotario de Demostración','4281',$3,'Sistema de agua potable para tres veredas, con filtros comunitarios y formación para su mantenimiento.','received','pending_payment','+57 300 000 0000','agua',25000,250000,1,NOW()) RETURNING id`, [ref, `${ref.toLowerCase()}@ejemplo.org`, project]);
    const acc = await db.query(`INSERT INTO "ProjectFairAccount" ("submissionId", email, "passwordHash", "clubName") VALUES ($1,$2,'!','Club Rotario de Demostración') RETURNING id`, [rows[0].id, `${ref.toLowerCase()}@ejemplo.org`]);
    return { id: rows[0].id, token: jwt.sign({ sub: acc.rows[0].id, submissionId: rows[0].id, email: `${ref.toLowerCase()}@ejemplo.org`, aud: 'project-fair-portal' }, process.env.JWT_SECRET || 'rotary_secret_key_2026') };
};
const demo = await person('FP-DEMO01', 'Agua segura para la vereda La Esperanza');
const withVideo = await person('FP-DEMO02', 'Huertas escolares para la paz');
await db.query(`INSERT INTO "ProjectFairMasterForm" ("submissionId", answers, "completionPct") VALUES ($1, $2::jsonb, 50)`, [demo.id, JSON.stringify({
    necesidades: { needs: 'Tres veredas dependen de una quebrada sin tratamiento y las familias caminan hasta dos horas por agua.', beneficiariesCount: '450 personas', needsResponse: 'Construir un sistema de captación y filtrado administrado por la comunidad.' },
    objetivos: { generalObjective: 'Garantizar agua segura y continua para las familias de la vereda.' }, identificacion: { city: 'Municipio de Demostración' },
})]);

const app = express();
app.use('/api/project-fair', router);
app.get('/api/clubs/by-domain', (_q, r) => r.json({ id: 'club-demo', name: 'Rotary Project Fair Colombia', type: 'fair', status: 'active', settings: {}, siteImages: {} }));
app.use('/api', (_q, r) => r.status(404).json({}));
app.use(express.static(`${REPO}/dist`));
app.use((_q, r) => r.sendFile(`${REPO}/dist/index.html`));
const ORIGIN = `http://localhost:${await new Promise(r => { const s = app.listen(0, () => r(s.address().port)); })}`;
const api = async (method, p, token, body) => (await fetch(`${ORIGIN}/api/project-fair${p}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();

// La plantilla oficial publicada, para que «Descargar plantilla» esté disponible.
const admin = jwt.sign({ id: 'u-admin', email: 'admin@ejemplo.org', role: 'administrator', clubId: 'c1' }, process.env.JWT_SECRET || 'rotary_secret_key_2026');
const z = new JSZip(); z.file('[Content_Types].xml', '<Types/>'); z.file('ppt/presentation.xml', '<p/>'); z.file('ppt/media/a.bin', Buffer.alloc(900000, 7));
const pptx = await z.generateAsync({ type: 'nodebuffer' });
const pre = await api('POST', '/admin/recursos/presentation_template/presign?evento=evt-demo', admin, { filename: 'Plantilla oficial Valledupar 2027.pptx', size: pptx.length });
await fetch(pre.uploadUrl, { method: 'PUT', headers: { 'Content-Type': pre.contentType }, body: pptx });
await api('POST', '/admin/recursos/presentation_template/versions?evento=evt-demo', admin, { storageKey: pre.storageKey, filename: 'Plantilla oficial Valledupar 2027.pptx' });
await api('PUT', '/admin/recursos/presentation_template?evento=evt-demo', admin, { active: true });

// Materiales de demostración: degradados, sin personas ni lugares reales.
const tmp = fs.mkdtempSync(`${require('os').tmpdir()}/mp-`);
const files = [];
for (const [name, a, b] of [['captacion-de-agua.jpg', '#17458F', '#7FC6F5'], ['reunion-comunitaria.jpg', '#F7A81B', '#FCE8C0'], ['vereda-la-esperanza.jpg', '#2E7D5B', '#CDE9DA']]) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toFile(`${tmp}/${name}`); files.push(`${tmp}/${name}`);
}

// ── Navegador ────────────────────────────────────────────────────────
const { chromium } = await import('playwright').catch(() => ({ chromium: createRequire('/opt/node22/lib/node_modules/')('playwright').chromium }));
const browser = await chromium.launch();
const fallos = [];
const session = async (who, viewport, scale = 2) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, locale: 'es-CO', timezoneId: 'America/Bogota', reducedMotion: 'reduce' });
    await ctx.addInitScript(t => { localStorage.setItem('feria_portal_token', t); }, who.token);
    // Nada sale de esta máquina salvo Open Sans (Google Fonts).
    await ctx.route(u => !['localhost', '127.0.0.1', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(u.hostname), r => r.abort());
    const page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) fallos.push(`consola: ${m.text().slice(0, 200)}`); });
    page.on('pageerror', e => fallos.push(`página: ${e.message}`));
    await page.goto(`${ORIGIN}/mi-proyecto`);
    await page.getByTestId('video-pitch-card').getByRole('button', { name: /Ver detalle/ }).waitFor({ timeout: 20000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 0) fallos.push(`desborde horizontal de ${over} px a ${viewport.width} px`);
    return { ctx, page };
};
// Lo flotante o fijo (accesibilidad, aviso de idioma, cabecera pegada) taparía los recortes.
const clean = (page) => page.addStyleTag({ content: '[class*="fixed"]:not([role="dialog"]):not([role="dialog"] *){visibility:hidden!important} header,.sticky{position:relative!important}' });
const shot = async (target, name, opts = {}) => { await target.screenshot({ path: `${OUT}/${name}.png`, animations: 'disabled', ...opts }); console.log(`  ✓ ${name}.png`); };

console.log('── Escritorio');
{
    const { ctx, page } = await session(demo, { width: 1440, height: 1000 });
    await clean(page);
    // Sin el pie: sus logotipos se sirven desde el almacenamiento del sitio.
    const h = await page.locator('footer').first().evaluate(e => Math.floor(e.getBoundingClientRect().top + window.scrollY)).catch(() => 0);
    await shot(page, '01-mi-proyecto-completo', h ? { fullPage: true, clip: { x: 0, y: 0, width: 1440, height: h } } : { fullPage: true });
    await ctx.close();
}
{
    const { ctx, page } = await session(demo, { width: 1280, height: 1000 }, 3);
    await clean(page);
    await shot(page.getByTestId('audiovisual-section'), '02-presentacion-audiovisual');
    // v4.1478 — La cabecera con el avance y las tarjetas minimizables.
    const pctHeader = (await page.getByTestId('header-progress').innerText()).match(/(\d+)%/)?.[1];
    const pctPanel = await page.getByRole('progressbar', { name: /Avance documental/ }).getAttribute('aria-valuenow');
    if (!pctHeader || pctHeader !== pctPanel) fallos.push(`la cabecera dice ${pctHeader} % y el panel ${pctPanel} %`);
    const forms = page.locator('#seccion-formularios-proyecto');
    // v4.1482 — Las explicaciones: escondidas, y visibles con cursor, clic y teclado.
    const infos = page.getByRole('button', { name: /^Información sobre/ });
    if (await infos.count() !== 4 || await page.getByRole('tooltip').count()) fallos.push(`íconos de información: ${await infos.count()} (se esperaban 4, cerrados)`);
    for (let i = 0; i < await infos.count(); i++) {
        await infos.nth(i).hover(); await page.getByRole('tooltip').waitFor({ timeout: 2000 }).catch(() => fallos.push(`el ícono ${i + 1} no responde al cursor`));
        await page.mouse.move(2, 2); await page.getByRole('tooltip').waitFor({ state: 'detached', timeout: 2000 }).catch(() => fallos.push(`el ícono ${i + 1} no se cierra al salir`));
        await infos.nth(i).click(); await page.mouse.move(2, 2); await page.waitForTimeout(250);
        if (!await page.getByRole('tooltip').isVisible()) fallos.push(`el ícono ${i + 1} no queda abierto al pulsarlo`);
        await page.keyboard.press('Escape'); await page.getByRole('tooltip').waitFor({ state: 'detached', timeout: 2000 }).catch(() => fallos.push(`Esc no cierra el ícono ${i + 1}`));
    }
    if (await forms.locator('[data-tarjeta="abierta"]').count()) fallos.push('las tarjetas no arrancan minimizadas');
    await shot(forms, '15-formularios-minimizados');
    await forms.getByRole('button', { name: 'Ver todo el detalle' }).click();
    await shot(forms, '16-formularios-con-detalle');
    await forms.getByRole('button', { name: /Minimizar «Formulación del proyecto»/ }).click();
    await page.reload();
    await page.getByTestId('video-pitch-card').getByRole('button', { name: /Ver detalle/ }).waitFor();
    await forms.locator('[data-tarjeta]').nth(2).waitFor().catch(() => {});
    if (await forms.locator('[data-tarjeta="minimizada"]').count() !== 1) fallos.push('no recordó qué tarjetas quedaron abiertas');
    await forms.getByRole('button', { name: 'Minimizar todo' }).click();
    await clean(page);
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    // v4.1479 — Minimizadas miden lo mismo y el valor no está de entrada.
    const own = page.getByTestId('project-video-card'); const pitch = page.getByTestId('video-pitch-card');
    const [ho, hp] = [await own.boundingBox(), await pitch.boundingBox()];
    if (Math.abs(ho.height - hp.height) > 1) fallos.push(`las dos tarjetas de video miden distinto (${ho.height} / ${hp.height})`);
    if (await page.getByTestId('video-pitch-price').isVisible() || /USD/.test(await pitch.innerText())) fallos.push('el valor del Video Pitch aparece sin desplegar el detalle');
    await shot(own, '03-carga-tu-propio-video');
    await shot(pitch, '04-video-pitch-profesional');
    await pitch.getByRole('button', { name: /Ver detalle/ }).click();
    if (Math.abs((await own.boundingBox()).height - ho.height) > 40) fallos.push('al abrir el Video Pitch se estira la otra tarjeta');
    await shot(page.getByTestId('audiovisual-section'), '19-video-pitch-con-detalle');
    await shot(page.getByTestId('video-pitch-price'), '05-valor-especial-usd-65');
    await pitch.getByRole('button', { name: /Minimizar/ }).click();
    await shot(page.getByTestId('presentation-delivery-card'), '11-presentacion-del-proyecto');

    // El recorrido real: configurar, elegir idioma y voz, cargar materiales y ver el resumen.
    await page.getByRole('button', { name: 'Generar mi Video Pitch' }).click();
    await page.locator('#vp-obj').waitFor();
    await clean(page);
    await page.locator('#vp-lang').selectOption('es_sub_en');
    await page.locator('#vp-obj').selectOption('international_allies');
    await page.getByText('Voz femenina').click();
    await page.locator('#vp-description').fill('Queremos mostrar cómo la comunidad se organizó para cuidar el agua y el apoyo técnico que buscamos de aliados internacionales.');
    await page.locator('input[type=file]').setInputFiles(files);
    await page.waitForFunction(() => document.querySelectorAll('button[title="Quitar"]').length === 3 && !document.body.innerText.includes('100%'), null, { timeout: 20000 });
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await page.getByText('Cambios guardados.').waitFor();
    await page.getByRole('button', { name: 'Cerrar' }).first().click();
    const main = page.locator('main');
    if (await page.getByText(/^Faltan? \d+ dato/).count()) fallos.push('con todo diligenciado el formulario dice que falta algo');
    if (!await page.evaluate(() => document.fonts.check('16px "Open Sans"') && [...document.fonts].some(f => /Open Sans/.test(f.family) && f.status === 'loaded'))) fallos.push('Open Sans no cargó: las capturas saldrían en otra letra');
    await shot(main, '06-configuracion-del-video-pitch');
    await shot(main.locator('section').filter({ hasText: 'Preferencias del video' }), '07-idioma-voz-y-formato');
    await shot(main.locator('section').filter({ hasText: 'Material multimedia' }), '08-carga-de-materiales');
    await page.getByRole('button', { name: 'Revisar resumen y continuar' }).click();
    const dialog = page.getByRole('dialog').filter({ hasText: 'Resumen de tu Video Pitch' });
    await dialog.waitFor();
    await page.setViewportSize({ width: 1280, height: 2000 });
    await shot(dialog.locator('> div'), '09-resumen-y-aporte');
    await page.getByRole('button', { name: 'Guardar y aportar después' }).click();
    await page.getByText('quedaron guardados').waitFor();
    await page.getByRole('button', { name: 'Volver a mi proyecto' }).click();
    await page.getByRole('button', { name: 'Solicitar Video Pitch' }).waitFor();
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    await clean(page);
    if (/USD/.test(await pitch.innerText())) fallos.push('con el pago pendiente, el valor aparece sin desplegar el detalle');
    if (/\bpag(o|ar)\b|sin costo/i.test(await page.getByTestId('audiovisual-section').innerText())) fallos.push('la sección de video todavía habla de pago');
    await shot(page.getByTestId('audiovisual-section'), '12-video-pitch-solicitud-guardada');
    await pitch.getByRole('button', { name: 'Solicitar Video Pitch' }).click();
    await page.getByRole('dialog').getByTestId('video-pitch-price').waitFor();
    await page.getByRole('dialog').getByRole('button', { name: 'Realizar aporte' }).waitFor();
    await ctx.close();
}
console.log('── Móvil y tableta');
{
    await db.query('DELETE FROM "VideoPitchOrder"'); await db.query('DELETE FROM "VideoPitchFile"'); await db.query('DELETE FROM "VideoPitchRequest"');
    const { ctx, page } = await session(demo, { width: 390, height: 844 }, 3);
    await clean(page);
    await shot(page.getByTestId('audiovisual-section'), '10-movil-presentacion-audiovisual');
    const hm = await page.locator('footer').first().evaluate(e => Math.floor(e.getBoundingClientRect().top + window.scrollY));
    await shot(page, '17-movil-mi-proyecto-completo', { fullPage: true, clip: { x: 0, y: 0, width: 390, height: hm } });
    await page.addStyleTag({ content: '[id^="seccion-"]{scroll-margin-top:0!important}' });
    await page.getByRole('button', { name: 'Video del proyecto', exact: true }).click();
    const top = await page.getByTestId('audiovisual-section').evaluate(e => ({ y: Math.round(e.getBoundingClientRect().top), focus: document.activeElement === e }));
    if (Math.abs(top.y) > 4 || !top.focus) fallos.push(`el avance documental no llevó a la sección (${JSON.stringify(top)})`);
    await shot(page, '10b-movil-pantalla');
    await page.getByRole('button', { name: 'Información sobre «Presentación del proyecto»' }).click();
    const tip = await page.getByRole('tooltip').boundingBox();
    if (!tip || tip.x < 0 || tip.x + tip.width > 390) fallos.push(`la información se sale de la pantalla del teléfono (${JSON.stringify(tip)})`);
    await page.waitForTimeout(250); await shot(page, '20-movil-informacion');
    await ctx.close();
    const t = await session(demo, { width: 820, height: 1180 }, 2);
    await clean(t.page);
    await shot(t.page.getByTestId('audiovisual-section'), '13-tableta-presentacion-audiovisual');
    await t.ctx.close();
}
console.log('── Con el video ya entregado');
{
    const v = await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'ProjectVideo'`).then(r => r.rows.map(x => x.column_name));
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(400000, 1)]);
    const created = await api('POST', '/portal/project-video', withVideo.token, { title: 'Huertas que alimentan', description: 'Presentación del proyecto.', language: 'es' });
    const id = created.video?.id || created.id || created.main?.id;
    const p = await api('POST', `/portal/project-video/${id}/presign`, withVideo.token, { filename: 'huertas.mp4', size: mp4.length });
    if (p.uploadUrl) {
        await fetch(p.uploadUrl, { method: 'PUT', headers: { 'Content-Type': p.contentType }, body: mp4 });
        await api('POST', `/portal/project-video/${id}/versions`, withVideo.token, { storageKey: p.storageKey, filename: 'huertas.mp4', durationSec: 132, width: 1920, height: 1080 });
        await api('POST', `/portal/project-video/${id}/submit`, withVideo.token, { consentAccepted: true });
    } else fallos.push(`no pude cargar el video de demostración: ${JSON.stringify(p).slice(0, 160)} (${v.length} columnas)`);
    await db.query(`UPDATE "ProjectFairSubmission" SET status = 'paid', "paidAt" = NOW() WHERE id = $1`, [withVideo.id]);
    const { ctx, page } = await session(withVideo, { width: 1280, height: 1000 }, 2);
    await clean(page);
    const y = async sel => page.locator(sel).evaluate(e => e.getBoundingClientRect().top).catch(() => null);
    const [yIns, yForms] = [await y('#seccion-inscripcion-feria'), await y('#seccion-formularios-proyecto')];
    if (!(yIns > yForms)) fallos.push(`pagada, la inscripción debería ir al final (${yIns} / ${yForms})`);
    const h = await page.locator('footer').first().evaluate(e => Math.floor(e.getBoundingClientRect().top + window.scrollY));
    await shot(page, '18-mi-proyecto-con-inscripcion-pagada', { fullPage: true, clip: { x: 0, y: 0, width: 1280, height: h } });
    await shot(page.getByTestId('audiovisual-section'), '14-video-entregado');
    await ctx.close();
}
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
for (const f of [...new Set(fallos)]) console.log(`  ✗ ${f}`);
console.log(fallos.length ? `\n❌ ${fallos.length} problema(s).` : '\n✅ Capturas listas, sin errores ni desbordes.');
process.exit(fallos.length ? 1 : 0);
