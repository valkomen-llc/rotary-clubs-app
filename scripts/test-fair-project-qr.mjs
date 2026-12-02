#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
// Códigos QR y ficha pública de los proyectos de la Feria (v4.1405)
//
// Sin base, sin credenciales, sin red. Prueba el CRITERIO real
// (`server/lib/projectPublicSpec.js`), los nombres de archivo del lote
// (`src/lib/projectPublic.ts`, empaquetado con esbuild), que el QR sea válido
// con dos codificadores independientes, e invariantes leídas de los archivos.
//
//   npm run test:fair:project-qr
// ════════════════════════════════════════════════════════════════════════════
import { readFileSync, mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import crypto from 'crypto';
import P from '../server/lib/projectPublicSpec.js';

let fails = 0, passes = 0;
const ok = (name, cond) => { if (cond) { passes++; console.log(`  ✔ ${name}`); } else { fails++; console.log(`  ✘ ${name}`); } };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const hashOf = (t) => crypto.createHash('sha256').update(String(t ?? ''), 'utf8').digest('hex').slice(0, 24);

// ── 1. El código permanente ──────────────────────────────────────────────
console.log('\n1. El código permanente');
ok('la referencia del proyecto es un código válido', P.normalizeCode(' fp-jldhln ') === 'FP-JLDHLN');
ok('se rechaza lo que no es un código (inyección, vacío, otro prefijo)', [null, '', 'FP-', 'XX-ABCDEF', "FP-ABC'; DROP", 'FP-ABCDEFGHIJKLMN'].every(c => P.normalizeCode(c) === null));
const r = P.randomCode();
ok('el código generado tiene la misma forma y alfabeto sin 0/O/1/I', P.CODE_RE.test(r) && !/[01OI]/.test(r.slice(3)));
const qr = P.qrUrlOf('https://www.rotaryprojectfaircolombia.org/', 'FP-JLDHLN');
ok('el QR codifica la dirección permanente con src=qr', qr === 'https://www.rotaryprojectfaircolombia.org/p/FP-JLDHLN?src=qr');
ok('el QR no lleva identificadores privados ni de sesión', !/token|session|submission|email|id=/i.test(qr));
ok('el enlace para copiar no lleva src', P.publicUrlOf('https://x.org', 'FP-AAAA') === 'https://x.org/p/FP-AAAA');
ok('el dominio del sitio manda; sin dominio, el origen de la petición', P.baseUrlOf({ domain: 'https://RotaryProjectFairColombia.org/admin' }) === 'https://rotaryprojectfaircolombia.org'
    && P.baseUrlOf({ domain: '', fallbackOrigin: 'https://app.clubplatform.org/' }) === 'https://app.clubplatform.org'
    && P.baseUrlOf({ domain: 'localhost', fallbackOrigin: 'javascript:alert(1)' }) === '');

// ── 2. Estado público frente a estado administrativo ─────────────────────
console.log('\n2. Control de publicación (la tabla del pedido)');
const sub = (wf, extra = {}) => ({ id: 's1', workflowStatus: wf, ...extra });
const pub = { status: 'published', content: { v: 1 }, keepWhenArchived: true };
const st = (s, l) => P.publicStateOf({ submission: s, link: l }).state;
ok('Borrador: no disponible públicamente', st(sub('draft'), { status: 'unpublished', content: null }) === 'not_published' && !P.publishEligibility(sub('draft')).ok);
ok('v4.1420 — En revisión, postulado o con ajustes: SÍ se puede publicar (pedido del comité)', ['received', 'in_review', 'needs_changes'].every(w => P.publishEligibility(sub(w)).ok) && st(sub('in_review'), { status: 'unpublished' }) === 'not_published');
ok('borrador, en formulación, retirado o rechazado: no se publica', ['draft', 'formulating', 'withdrawn', 'rejected'].every(w => !P.publishEligibility(sub(w)).ok));
ok('Aprobado: se puede publicar, y publicado es público', P.publishEligibility(sub('approved')).ok && st(sub('approved'), pub) === 'published');
ok('Publicado con cambios pendientes sigue mostrando lo publicado (la foto, no lo vigente)', st(sub('in_review'), pub) === 'published');
ok('Archivado con acceso histórico: archivo histórico', st(sub('approved', { archivedAt: new Date() }), pub) === 'historic');
ok('Archivado sin acceso histórico: retirado', st(sub('approved', { archivedAt: new Date() }), { ...pub, keepWhenArchived: false }) === 'retired');
ok('Retirado por el comité: mensaje de no disponible', st(sub('approved'), { ...pub, status: 'retired' }) === 'retired');
ok('Proyecto retirado o rechazado: no disponible aunque estuviera publicado', st(sub('withdrawn'), pub) === 'retired' && st(sub('rejected'), pub) === 'retired');
ok('Proyecto eliminado: el código impreso responde «no disponible»', st(null, pub) === 'retired');
ok('Archivado no se publica (hay que restaurarlo)', !P.publishEligibility(sub('approved', { archivedAt: new Date() })).ok);

// ── 3. Qué se publica: lista blanca ──────────────────────────────────────
console.log('\n3. Qué se publica (lista blanca)');
const f = (path, value) => ({ path, value });
const dossier = { groups: [{ sections: [{ fields: [
    f('submission.projectName', 'Nombre inscrito'), f('submission.clubName', 'Pereira del Café'), f('submission.email', 'paula@yahoo.es'),
    f('submission.phone', '+57 3176547111'), f('submission.document', 'CC 123456'), f('submission.notes', 'nota interna'),
    f('submission.projectDescription', 'Descripción inscrita'), f('submission.budgetUsd', 15000), f('submission.focusArea', 'Salud materno infantil'),
    f('master.identificacion.projectName', 'Cuna de Vida'), f('master.identificacion.clubName', 'Pereira Perla del Otún'),
    f('master.identificacion.focusAreas', ['Salud materno infantil']), f('master.identificacion.city', 'Pereira'),
    f('master.objetivos.projectDescription', 'Dotación de unidades neonatales.'), f('master.objetivos.generalObjective', 'Recuperar la atención neonatal.'),
    f('master.necesidades.needs', 'El terremoto dañó dos hospitales.'), f('master.necesidades.beneficiaries', 'Recién nacidos de Pereira.'),
    f('master.necesidades.needsResponse', 'Atención a 600 bebés al año.'), f('master.contacto.contactEmail', 'secreto@club.org'),
    f('master.contacto.contactPhone', '+57 300 0000000'), f('master.presupuesto.budgetTable', { projectCost: { usd: '136.558' } }),
    f('fdd_2026_2027.presidente.presidentEmail', 'presi@club.org'), f('fdd_2026_2027.declaraciones.presidentSignature', 'Firma'),
    f('fdd_2026_2027.aprobacion.notes', 'Observación del Distrito'), f('fdd_2026_2027.objetivo.beneficiariesCount', 600),
    f('fdd_2026_2027.fdd.requestedUsd', '958'), f('fdd_2026_2027.aportes.foreignClubsUsd', '3.500'),
] }] }] };
const content = P.withDossierHashes(P.buildPublicContent(dossier, { submission: { projectName: 'Nombre inscrito', clubName: 'Pereira del Café', district: 'Rotary Distrito 4281' } }), hashOf);
const json = JSON.stringify(content);
ok('nunca: correo, teléfono, documento, notas, contacto, firmas ni aprobación del Distrito',
    !['paula@yahoo.es', '3176547111', 'CC 123456', 'nota interna', 'secreto@club.org', '300 0000000', 'presi@club.org', 'Firma', 'Observación del Distrito'].some(x => json.includes(x)));
ok('el título y el club salen de la Formulación (lo que el club corrigió), no del registro', content.projectName.text === 'Cuna de Vida' && content.club.text === 'Pereira Perla del Otún');
ok('la descripción de la Formulación manda sobre la del registro', content.blocks.find(b => b.key === 'summary')?.text === 'Dotación de unidades neonatales.');
ok('problema, objetivo, beneficiarios e impacto', ['problem', 'objective', 'beneficiaries', 'impact'].every(k => content.blocks.some(b => b.key === k)));
ok('el número de beneficiarios escrito como cifra es un DATO (no espera traducción)', content.blocks.find(b => b.key === 'beneficiariesCount')?.data === true);
ok('el presupuesto vigente se lee con miles («136.558» es 136558) y las necesidades de financiación',
    content.money.budgetUsd === 136558 && content.money.requestedFddUsd === 958 && content.money.foreignClubsUsd === 3500);
ok('el distrito se muestra corto', content.district === 'Distrito 4281');
ok('NEVER_PUBLIC cubre las rutas privadas aunque una plantilla futura las ponga como fuente',
    ['submission.email', 'master.contacto.contactName', 'fdd_2026_2027.lfri.lfriEmail', 'fdd_2026_2027.aprobacion.notes', 'x.y.presidentSignature'].every(P.isNeverPublic));
ok('moneyNumber: «30.000», «30,000», «US$ 30.000,50», 958', P.moneyNumber('30.000') === 30000 && P.moneyNumber('30,000') === 30000 && P.moneyNumber('US$ 30.000,50') === 30000.5 && P.moneyNumber(958) === 958 && P.moneyNumber('') === null);
const fp1 = P.contentFingerprint(content);
const dossier2 = JSON.parse(JSON.stringify(dossier));
dossier2.groups[0].sections[0].fields.find(x => x.path === 'master.necesidades.needs').value = 'Cambió el texto.';
ok('la huella cambia si cambia lo que se publicaría (⇒ «cambios pendientes»)', P.contentFingerprint(P.withDossierHashes(P.buildPublicContent(dossier2, { submission: {} }), hashOf)) !== fp1);
const dossier3 = JSON.parse(JSON.stringify(dossier));
dossier3.groups[0].sections[0].fields.find(x => x.path === 'submission.email').value = 'otro@correo.com';
ok('cambiar un dato que no se publica NO cambia la huella', P.contentFingerprint(P.withDossierHashes(P.buildPublicContent(dossier3, { submission: { clubName: 'Pereira del Café', district: 'Rotary Distrito 4281', projectName: 'Nombre inscrito' } }), hashOf)) === fp1);

// ── 4. El inglés: sólo la traducción VERIFICADA ──────────────────────────
console.log('\n4. La versión inglesa');
const fieldsOf = (pairs) => Object.fromEntries(pairs.map(([p, text, src]) => [p, { text, sourceHash: hashOf(src) }]));
const version = { id: 'v1', kind: 'verification', approvedAt: '2026-11-20T10:00:00Z', fields: fieldsOf([
    ['master.identificacion.projectName', 'Cradle of Life', 'Cuna de Vida'],
    ['master.objetivos.projectDescription', 'Neonatal units.', 'Dotación de unidades neonatales.'],
    ['master.necesidades.needs', 'Old translation.', 'Un texto anterior distinto.'],
]) };
const header = { approvedVersionId: 'v1', approvalKind: 'verification' };
const gl = (v) => (v === 'Salud materno infantil' ? 'Maternal and Child Health' : null);
const en = P.englishContent(content, { header, version, glossaryLookup: gl });
ok('sin verificación no hay inglés', P.englishContent(content, { header: null, version: null }) === null);
ok('una aprobación HEREDADA (sin verificar) no se publica', P.englishContent(content, { header: { approvedVersionId: 'v1', approvalKind: null }, version: { ...version, kind: null } }) === null);
ok('una verificación revocada no se publica', P.englishContent(content, { header: { ...header, revokedAt: new Date() }, version }) === null);
ok('una versión que no es la vigente de la cabecera no se publica', P.englishContent(content, { header: { ...header, approvedVersionId: 'v2' }, version }) === null);
ok('título y descripción en inglés verificado', en.projectName.text === 'Cradle of Life' && en.blocks.find(b => b.key === 'summary').text === 'Neonatal units.');
ok('⚠️ un texto cuya traducción verificada es de OTRO original sale en español, marcado', en.blocks.find(b => b.key === 'problem').original === true && en.blocks.find(b => b.key === 'problem').text === 'El terremoto dañó dos hospitales.');
ok('las áreas de enfoque por el glosario, y «District»', en.focusAreas[0] === 'Maternal and Child Health' && en.district === 'District 4281');
ok('los datos (club, ubicación, cifras) no cuentan como pendientes', en.club.original === false && en.blocks.find(b => b.key === 'beneficiariesCount').original === false);
ok('cuenta los bloques que quedaron en español', en.pendingBlocks === en.blocks.filter(b => b.original).length + (en.projectName.original ? 1 : 0));

// ── 5. El idioma del visitante ───────────────────────────────────────────
console.log('\n5. Prioridad del idioma');
const L = (o) => P.resolveLang(o);
ok('1) el pedido explícitamente', L({ explicit: 'en', chosen: 'es', browser: 'es', available: ['es', 'en'] }).lang === 'en');
ok('2) el ya elegido en la plataforma', L({ chosen: 'en', browser: 'es-CO', available: ['es', 'en'] }).lang === 'en');
ok('3) el del navegador', L({ browser: 'en-US', available: ['es', 'en'] }).lang === 'en');
ok('4) español por defecto', L({ browser: 'fr-FR', available: ['es', 'en'] }).lang === 'es');
ok('inglés pedido sin traducción verificada: español, avisando', (() => { const x = L({ explicit: 'en', available: ['es'] }); return x.lang === 'es' && x.unavailable === 'en'; })());

// ── 6. De dónde llegó la visita ──────────────────────────────────────────
console.log('\n6. Atribución');
const S = (o) => P.sourceOf(o);
ok('el QR se distingue por el parámetro, no por el Referer (la cámara no lo manda)', S({ src: 'qr' }) === 'qr' && S({ src: 'qr', referrer: 'https://facebook.com/' }) === 'qr');
ok('compartir desde la ficha', S({ src: 'share' }) === 'share');
ok('mailing por UTM', S({ utmMedium: 'email' }) === 'mailing' && S({ utmSource: 'newsletter' }) === 'mailing');
ok('WhatsApp y redes por Referer', S({ referrer: 'https://web.whatsapp.com/' }) === 'whatsapp' && S({ referrer: 'https://l.facebook.com/x' }) === 'social' && S({ referrer: 'https://www.instagram.com/' }) === 'social');
ok('buscadores, otro sitio, navegación propia y directo', S({ referrer: 'https://www.google.com/' }) === 'search' && S({ referrer: 'https://rotary.org/a' }) === 'referral'
    && S({ referrer: 'https://www.rotaryprojectfaircolombia.org/proyectos', ownHost: 'rotaryprojectfaircolombia.org' }) === 'internal' && S({}) === 'direct');
ok('bots y vistas previas no son personas', P.agentOf('WhatsApp/2.23').isBot && P.agentOf('Mozilla/5.0 (compatible; Googlebot/2.1)').isBot && P.agentOf('', {}).isBot
    && !P.agentOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1').isBot);
ok('país sólo por la cabecera del borde (dos letras), nunca la IP', P.countryOf({ 'x-vercel-ip-country': 'co' }) === 'CO' && P.countryOf({ 'x-forwarded-for': '1.2.3.4' }) === null && P.countryOf({ 'x-vercel-ip-country': 'XX' }) === null);
ok('el enlace para contribuir: sólo https sin credenciales', P.cleanContributeUrl('https://rotary.org/donar') === 'https://rotary.org/donar' && P.cleanContributeUrl('http://x.org') === null && P.cleanContributeUrl('javascript:alert(1)') === null && P.cleanContributeUrl('https://u:p@x.org') === null && P.cleanContributeUrl('') === '');

// ── 7. Invariantes del código ────────────────────────────────────────────
console.log('\n7. Invariantes');
const ctrl = read('server/controllers/projectFairPublicController.js');
const routes = read('server/routes/project-fair.js');
const schema = read('server/lib/ensureProjectPublicSchema.js');
ok('⚠️ el controlador NUNCA escribe la postulación (estado, pago, formularios)', !/UPDATE\s+"ProjectFairSubmission"/.test(ctrl) && !/INSERT\s+INTO\s+"ProjectFair(Submission|MasterForm|ProjectForm)"/.test(ctrl));
ok('la ficha pública sale de la FOTOGRAFÍA publicada (link.content), no del expediente vigente', /fichaPayload\(\{ req, row, link: current, content: current\.content \|\| null \}\)/.test(ctrl));
ok('la vista previa del panel no registra visitas', !/recordEvent/.test(ctrl.slice(ctrl.indexOf('export const getAdminPreview'), ctrl.indexOf('export const getBulkCodes'))));
ok('un código sin publicar no suma visitas', /if \(!state\.visible\) return res\.json\(\{ ok: true, counted: false/.test(ctrl));
ok('v4.1421 — el primer escaneo publica la ficha de un proyecto postulado, nunca una retirada por el comité', /if \(link\.status === 'unpublished' && P\.publishEligibility\(row\)\.ok\)/.test(ctrl) && /auto \? 'auto_published'/.test(ctrl));
ok('nunca se guarda la IP: sólo el hash del visitante', !/"ip"|\bip TEXT|ip VARCHAR/i.test(schema) && /hashVisitor\(visitorSeed/.test(ctrl));
ok('⚠️ la ficha y el registro de visitas NO tienen el límite por IP (Wi-Fi del recinto); el contacto sí',
    /router\.get\('\/public\/p\/:code', projectPublic\.getPublicProject\)/.test(routes) && /router\.post\('\/public\/p\/:code\/evento', express\.json/.test(routes) && /\/contacto', lightPublicLimit/.test(routes));
ok('publicar (uno o en lote) y retirar exigen el perfil que edita; leer, el que ve', /publicar', authMiddleware, fairEdit/.test(routes) && /publicar-lote', authMiddleware, fairEdit/.test(routes) && /publishBulk = withSchema\([\s\S]*?\}, 'edit'\);/.test(ctrl) && /publishProject = withSchema\([\s\S]*?\}, 'edit'\);/.test(ctrl) && /retireProject = withSchema\([\s\S]*?\}, 'edit'\);/.test(ctrl));
ok('las cinco tablas se crean y el código tiene índice único NO parcial', ['ProjectFairPublicLink', 'ProjectFairPublicVersion', 'ProjectFairPublicEvent', 'ProjectFairPublicVisitor', 'ProjectFairPublicAudit'].every(t => schema.includes(`CREATE TABLE IF NOT EXISTS "${t}"`))
    && /CREATE UNIQUE INDEX IF NOT EXISTS "ProjectFairPublicLink_code_key" ON "ProjectFairPublicLink" \(code\)`/.test(schema));
ok('ningún ADD COLUMN sin enumerar en OWNED_COLUMNS', !/ADD COLUMN/.test(schema.replace(/\/\/.*$/gm, '')));
ok('las tablas están en CLAUDE.md y en el guardián de db:push', ['ProjectFairPublicLink', 'ProjectFairPublicAudit'].every(t => read('CLAUDE.md').includes(t) && read('scripts/db-push-guard.mjs').includes(t)));
const page = read('src/pages/ProyectoFeriaPublico.tsx');
ok('⚠️ la ficha pública no pasa por el traductor automático del sitio', /translate="no"/.test(page) && /notranslate/.test(page));
ok('la ruta /p/:code está en App.tsx', /<Route path="\/p\/:code" element=\{<ProyectoFeriaPublico \/>\} \/>/.test(read('src/App.tsx')));
ok('el QR del proyecto: azul Rotary, corrección Q, sin logotipo encima', /ecLevel: 'Q'/.test(read('src/lib/projectQrAssets.ts')) && /logoUrl: ''/.test(read('src/lib/projectQrAssets.ts')));
ok('la ficha imprimible es una plantilla, no IA', !/routeToModel|openai|gemini|kie/i.test(read('src/lib/projectQrAssets.ts')));
const pp = read('src/pages/admin/PostulacionesPagos.tsx');
ok('el botón «QR» va junto a la insignia EN (sin columna nueva) en las dos vistas', (pp.match(/<ProjectQrButton link=\{s\.publicLink\}/g) || []).length === 2);
ok('«Código QR del proyecto» en el menú «⋯» y en la cabecera del expediente', /onQr=\{\(\) => setQrId\(s\.id\)\}/.test(pp) && /Código QR del proyecto<\/button>/.test(pp) && /Código QR del proyecto<\/button>/.test(read('src/components/admin/feria/expediente/ExpedienteAccionesMenu.tsx')));
ok('el listado trae el código y el estado en UNA consulta por página', /loadPublicLinksCompact\(pageRows\)/.test(read('server/controllers/projectFairAdminController.js')));

// ── 8. El navegador: nombres del lote y un QR válido ─────────────────────
console.log('\n8. El lote y la validez del código');
const tmp = mkdtempSync(join(process.cwd(), 'node_modules', '.fpqr-'));
try {
    const { build } = await import('esbuild');
    const bundle = async (src, out) => {
        await build({ entryPoints: [src], bundle: true, format: 'esm', platform: 'node', external: ['qrcode'], outfile: join(tmp, out), logLevel: 'silent' });
        return import(pathToFileURL(join(tmp, out)).href);
    };
    const pub2 = await bundle('src/lib/projectPublic.ts', 'projectPublic.mjs');
    const render = await bundle('src/lib/qrRender.ts', 'qrRender.mjs');
    const own = await bundle('src/lib/qrcode.ts', 'qrcode.mjs');
    const ed = { ordinal: 'XII', city: 'Valledupar', year: 2027, short: 'XII Feria de Proyectos' };
    ok('carpeta de la edición «XII-Feria-Valledupar-2027»', pub2.editionFolder(ed) === 'XII-Feria-Valledupar-2027');
    ok('carpeta del club sin «Club Rotario» ni tildes: «Pereira-del-Cafe»', pub2.clubFolder('Club Rotario Pereira del Café') === 'Pereira-del-Cafe' && pub2.clubFolder('Fusagasugá') === 'Fusagasuga');
    ok('archivo «FP-JLDHLN-Cuna-de-Vida» (el título antes de «:»)', pub2.fileBase({ code: 'FP-JLDHLN', projectName: '“Cuna de Vida”: Dotación de unidades neonatales para dos instituciones' }) === 'FP-JLDHLN-Cuna-de-Vida');
    ok('un título largo sin «:» se acota por palabras', pub2.fileBase({ code: 'FP-CTTUR3', projectName: 'ENTRE-NOS: HABLÉMOS, ESCUCHÉMOSNOS' }) === 'FP-CTTUR3-ENTRE-NOS' && pub2.fileBase({ code: 'FP-X', projectName: 'Una frase muy larga sin dos puntos que no cabe entera en el nombre del archivo del lote' }).length <= 4 + 49);
    const csv = pub2.linksCsv([{ code: 'FP-A', publicRef: 'FP-A', projectName: '=HYPERLINK("x")', clubName: 'Pereira, del Café', district: 'Distrito 4281', stateLabel: 'Publicado', en: true, url: 'https://x/p/FP-A', qrUrl: 'https://x/p/FP-A?src=qr' }]);
    ok('el CSV neutraliza fórmulas y escapa comas', csv.includes(`"'=HYPERLINK(""x"")"`) && csv.includes('"Pereira, del Café"') && csv.startsWith('﻿'));
    const url = P.qrUrlOf('https://www.rotaryprojectfaircolombia.org', 'FP-JLDHLN');
    // Dos codificadores que no comparten código: la librería `qrcode` y el
    // propio de v4.648 (nivel M). Pueden elegir MÁSCARAS distintas (las ocho
    // son válidas: cambia sólo qué penalización gana); con la misma máscara,
    // los módulos tienen que ser idénticos.
    const { default: QRCode } = await import('qrcode');
    const b = own.encodeQr(url);
    const sameAs = (mask) => {
        // En modo byte: la librería sabe partir el texto en segmentos (alfanumérico
        // para «FP-JLDHLN»), el propio no; las dos cadenas de bits son válidas.
        const m = QRCode.create([{ data: url, mode: 'byte' }], { errorCorrectionLevel: 'M', maskPattern: mask }).modules;
        if (m.size !== b.length) return false;
        for (let i = 0; i < m.size; i++) for (let j = 0; j < m.size; j++) if (Boolean(m.data[i * m.size + j]) !== Boolean(b[i][j])) return false;
        return true;
    };
    ok('⚠️ el QR del proyecto es válido: dos codificadores independientes dan la MISMA matriz (con la misma máscara)', [0, 1, 2, 3, 4, 5, 6, 7].some(sameAs));
    ok('con corrección Q también cabe (versión ≤ 5: fácil de leer en el teléfono)', render.qrMatrix(url, 'Q').size <= 37);
} catch (e) {
    fails++; console.log('  ✘ no se pudo empaquetar el código del navegador:', e.message.split('\n')[0]);
} finally {
    rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${passes} correctas, ${fails} fallidas`);
process.exit(fails ? 1 : 0);
