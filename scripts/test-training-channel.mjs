#!/usr/bin/env node
/**
 * Canal de Capacitaciones (v4.954) — el criterio y el camino
 * ==========================================================
 *
 * Dos mitades, como manda el sitio:
 *
 *  1) EL CRITERIO (trainingChannelSpec.js, puro): el veredicto de acceso, la
 *     herencia de la vista previa, el progreso y la completitud, los
 *     comentarios, el orden y los saneados. Sin base, sin red, sin IA.
 *
 *  2) EL CAMINO, leyendo los archivos: que las rutas existan y estén
 *     protegidas, que el alta de cuenta REUTILICE la identidad del Asistente
 *     al Evento (no un segundo sistema de usuarios), que la URL sólo viaje
 *     con veredicto favorable, que el ensure enumere sus tablas, que las
 *     tablas NO estén en schema.prisma, y que la pantalla tenga cableado el
 *     candado con reanudación sin recargar. El criterio puede estar bien y el
 *     defecto vivir en el camino (v4.744).
 *
 *   npm run test:training
 */

import { readFileSync } from 'node:fs';
import spec, {
    ACCESS_MODES, VIDEO_STATES, METRIC_TYPES, CLIENT_METRIC_TYPES,
    accessVerdict, resolvePreviewSec, resolveCommentsEnabled, rolesOf,
    viewerKeyOf, isAnonId, applyProgress, resumePosition, validateComment,
    buildCommentTree, compareVideos, matchesSearch, sanitizeVideoPatch,
    sanitizeChannelPatch, trainingSlug, videoCard, fmtDuration,
    slugForNewChannel, freeChannelSlug, classifyFolderName, planSync, publishBlocker, safeHttpUrl,
    isCoursePublic, VERIFIED_METRIC_TYPES,
} from '../server/lib/trainingChannelSpec.js';

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
    if (cond) { pass++; console.log(`  OK    ${name}`); }
    else { fail++; console.log(`  FALLA ${name}${extra ? ` — ${extra}` : ''}`); }
};
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ El veredicto de acceso');

const canal = { defaultPreviewSec: 60, completionPct: 90 };
const anon = { authenticated: false, roles: [], anonId: '11111111-2222-3333-4444-555555555555' };
const conCuenta = { authenticated: true, roles: ['registrado', 'asistente_evento'] };

check('publico + anónimo → completo',
    accessVerdict({ video: { accessMode: 'publico' }, channel: canal, viewer: anon }).allowed === 'full');
check('preview + anónimo → vista previa con los segundos del CANAL',
    (() => { const v = accessVerdict({ video: { accessMode: 'preview' }, channel: canal, viewer: anon }); return v.allowed === 'preview' && v.allowedSec === 60; })());
check('preview + anónimo con previewSec propio (30) → 30',
    accessVerdict({ video: { accessMode: 'preview', previewSec: 30 }, channel: canal, viewer: anon }).allowedSec === 30);
check('previewSec 0 EXPLÍCITO es «sin vista previa», no «hereda»',
    accessVerdict({ video: { accessMode: 'preview', previewSec: 0 }, channel: canal, viewer: anon }).allowed === 'none');
check('preview + con cuenta → completo',
    accessVerdict({ video: { accessMode: 'preview' }, channel: canal, viewer: conCuenta }).allowed === 'full');
check('autenticados + anónimo → candado con motivo auth',
    (() => { const v = accessVerdict({ video: { accessMode: 'autenticados' }, channel: canal, viewer: anon }); return v.allowed === 'none' && v.reason === 'auth'; })());
check('autenticados + con cuenta → completo',
    accessVerdict({ video: { accessMode: 'autenticados' }, channel: canal, viewer: conCuenta }).allowed === 'full');
check('roles + anónimo → primero la cuenta (auth)',
    accessVerdict({ video: { accessMode: 'roles', allowedRoles: ['admin_sitio'] }, channel: canal, viewer: anon }).reason === 'auth');
check('roles + con cuenta SIN el rol → sin_rol',
    accessVerdict({ video: { accessMode: 'roles', allowedRoles: ['admin_sitio'] }, channel: canal, viewer: conCuenta }).reason === 'sin_rol');
check('roles + con cuenta CON el rol → completo',
    accessVerdict({ video: { accessMode: 'roles', allowedRoles: ['asistente_evento'] }, channel: canal, viewer: conCuenta }).allowed === 'full');
check('roles con lista VACÍA equivale a autenticados (no deja el video inalcanzable)',
    accessVerdict({ video: { accessMode: 'roles', allowedRoles: [] }, channel: canal, viewer: conCuenta }).allowed === 'full');
check('privado → nadie, ni con cuenta',
    accessVerdict({ video: { accessMode: 'privado' }, channel: canal, viewer: conCuenta }).allowed === 'none');
check('un modo desconocido cae a publico (catálogo cerrado con respaldo declarado)',
    accessVerdict({ video: { accessMode: 'inventado' }, channel: canal, viewer: anon }).allowed === 'full');

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ Herencia: vista previa y comentarios');

check('sin valor propio hereda del canal', resolvePreviewSec({}, canal) === 60);
check('null hereda; 0 manda (undefined vs valor, v4.877)',
    resolvePreviewSec({ previewSec: null }, canal) === 60 && resolvePreviewSec({ previewSec: 0 }, canal) === 0);
check('sin canal, el default del módulo (60)', resolvePreviewSec({}, null) === 60);
check('comentarios: null hereda del canal', resolveCommentsEnabled({ commentsEnabled: null }, { commentsEnabled: false }) === false);
check('comentarios: el video puede ENCENDER sobre un canal apagado', resolveCommentsEnabled({ commentsEnabled: true }, { commentsEnabled: false }) === true);

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ El espectador: roles acumulados y su clave');

const acumulados = rolesOf(['platform', 'attendee']);
check('los roles se ACUMULAN entre identidades (v4.711)',
    acumulados.includes('admin_sitio') && acumulados.includes('asistente_evento') && acumulados.filter(r => r === 'registrado').length === 1);
check('con sesión, la clave es de la persona; sin ella, del navegador',
    viewerKeyOf({ realm: 'attendee', id: 'abc', anonId: anon.anonId }) === 'attendee:abc'
    && viewerKeyOf({ anonId: anon.anonId }) === `anon:${anon.anonId}`);
check('un anonId que no es UUID no genera clave', viewerKeyOf({ anonId: 'x"; DROP TABLE' }) === null);
check('isAnonId acepta el UUID y rechaza el resto', isAnonId(anon.anonId) && !isAnonId('123') && !isAnonId(''));

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ Progreso y completitud');

const p1 = applyProgress({ row: null, positionSec: 55, deltaSec: 10, durationSec: 100, completionPct: 90 });
check('el primer latido escribe posición y segundos', p1.maxPositionSec === 55 && p1.secondsWatched === 10 && !p1.completedNow);
const p2 = applyProgress({ row: { secondsWatched: 10, maxPositionSec: 55 }, positionSec: 92, deltaSec: 500, durationSec: 100, completionPct: 90 });
check('un delta inflado se ACOTA (nunca regala completitud por reporte roto)', p2.secondsWatched === 70);
check('al cruzar el umbral se completa UNA vez', p2.completedNow && p2.pctWatched === 92);
const p3 = applyProgress({ row: { secondsWatched: 70, maxPositionSec: 92, completedAt: 'AYER' }, positionSec: 10, deltaSec: 5, durationSec: 100, completionPct: 90 });
check('lo completado no se des-completa ni retrocede', p3.completedAt === 'AYER' && !p3.completedNow && p3.maxPositionSec === 92);
check('un umbral imposible (anónimo) nunca completa',
    !applyProgress({ row: null, positionSec: 100, deltaSec: 30, durationSec: 100, completionPct: 1000 }).completedNow);
check('reanudar retrocede un pelo y al final vuelve al principio',
    resumePosition({ maxPositionSec: 50 }, 100) === 47 && resumePosition({ maxPositionSec: 97 }, 100) === 0);

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ Comentarios');

check('vacío o pasado de largo se rechaza con motivo',
    !validateComment({ body: '  ' }).ok && !validateComment({ body: 'x'.repeat(2001) }).ok);
check('responder a una RESPUESTA cuelga del comentario raíz (un solo nivel)',
    validateComment({ body: 'hola', parent: { id: 'r1', parentId: 'root' } }).parentId === 'root');
const arbol = buildCommentTree([
    { id: 'a', parentId: null, status: 'visible', pinned: false, createdAt: '2026-01-01' },
    { id: 'b', parentId: null, status: 'visible', pinned: true, createdAt: '2025-01-01' },
    { id: 'c', parentId: 'a', status: 'visible', createdAt: '2026-01-02' },
    { id: 'd', parentId: null, status: 'borrado', createdAt: '2026-02-01' },
    { id: 'e', parentId: 'd', status: 'visible', createdAt: '2026-02-02' },
    { id: 'f', parentId: null, status: 'oculto', createdAt: '2026-03-01' },
    { id: 'g', parentId: null, status: 'borrado', createdAt: '2026-03-02' },
]);
check('fijado primero; oculto/spam fuera; borrado con respuestas queda como hueco; borrado solo desaparece',
    arbol[0].id === 'b' && arbol.some(r => r.id === 'd' && r.replies.length === 1)
    && !arbol.some(r => r.id === 'f') && !arbol.some(r => r.id === 'g'));

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ Orden, búsqueda y tarjeta');

const ordenados = [
    { id: 'z', sortOrder: null, publishedAt: '2026-05-01' },
    { id: 'a', sortOrder: 2 },
    { id: 'b', sortOrder: 1 },
    { id: 'y', sortOrder: null, publishedAt: '2026-01-01' },
].sort(compareVideos);
check('el orden MANUAL manda; sin orden, lo más nuevo primero',
    ordenados.map(v => v.id).join(',') === 'b,a,z,y');
check('la búsqueda es Y de palabras sobre título/instructor/etiquetas',
    matchesSearch({ title: 'Subvenciones globales', instructor: 'Ana Pérez', tags: ['fondos'] }, 'ana fondos')
    && !matchesSearch({ title: 'Subvenciones' }, 'ana fondos'));
const card = videoCard({ slug: 's', title: 'T', accessMode: 'preview', mediaUrl: 'https://s3/x.mp4', mediaId: 'M1' }, canal, { views: 3 });
check('la tarjeta pública NO filtra el archivo ni el id interno',
    !('mediaUrl' in card) && !('mediaId' in card) && card.previewSec === 60 && card.views === 3);
check('fmtDuration: 65 → 1:05 y 3665 → 1:01:05', fmtDuration(65) === '1:05' && fmtDuration(3665) === '1:01:05');

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ Los saneados (catálogo CERRADO de lo editable)');

const patch = sanitizeVideoPatch({
    title: 'Nuevo', mediaId: 'HACK', channelId: 'HACK', accessMode: 'roles',
    allowedRoles: ['asistente_evento', 'inventado'], previewSec: '', slug: 'Mi Título Ñoño',
});
check('mediaId y channelId no se pueden ni expresar (patrón stripProtected)',
    !('mediaId' in patch.fields) && !('channelId' in patch.fields) && patch.errors.length === 0);
check('los roles se filtran al catálogo', patch.fields.allowedRoles.join(',') === 'asistente_evento');
check('previewSec vacío es «hereda» (null)', patch.fields.previewSec === null);
check('el slug se normaliza con el slugify del sitio', patch.fields.slug === 'mi-titulo-nono');
check('un modo o estado desconocido es ERROR, no silencio',
    sanitizeVideoPatch({ accessMode: 'x' }).errors.length === 1 && sanitizeVideoPatch({ status: 'x' }).errors.length === 1);
check('el canal acota la completitud a 50-100 y la vista previa a 0-3600',
    sanitizeChannelPatch({ completionPct: 30 }).errors.length === 1
    && sanitizeChannelPatch({ defaultPreviewSec: 9999 }).errors.length === 1
    && sanitizeChannelPatch({ completionPct: 90, defaultPreviewSec: 120 }).errors.length === 0);
check('trainingSlug corta a 75 sin partir palabra', trainingSlug('Capacitación de Prueba') === 'capacitacion-de-prueba');
check('los catálogos son los declarados',
    ACCESS_MODES.length === 5 && VIDEO_STATES.length === 4
    && CLIENT_METRIC_TYPES.every(t => METRIC_TYPES.includes(t))
    && !CLIENT_METRIC_TYPES.includes('signup_from_lock') && !CLIENT_METRIC_TYPES.includes('completion'));

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ El camino (leyendo los archivos)');

const rutas = src('server/routes/trainings.js');
check('TODA ruta /admin lleva authMiddleware + requireSiteAdmin',
    rutas.split('\n').filter(l => l.includes("'/admin/")).every(l => l.includes('authMiddleware') && l.includes('requireSiteAdmin'))
    && rutas.split('\n').filter(l => l.includes("'/admin/")).length >= 9);
check('las nueve rutas públicas existen',
    ['public/channel', 'public/video', 'public/watch', 'public/progress', 'public/track', 'public/like', 'public/comments', 'public/signup']
        .every(p => rutas.includes(`'/${p}'`)));

const api = src('api/index.js');
check('el router está montado en /api/trainings', api.includes("app.use('/api/trainings'") && api.includes('routes/trainings.js'));

const ctrl = src('server/controllers/trainingChannelController.js');
check('«Crear cuenta» REUTILIZA la identidad del Asistente al Evento (no hay segundo sistema de usuarios)',
    ctrl.includes('ensureAttendeeAccount({') && ctrl.includes('issueAttendeeSession(result.account)')
    && !ctrl.includes("from 'bcrypt"));
check('la URL del archivo sólo viaja con veredicto favorable',
    /allowed === 'none'\)\s*\{\s*return res\.json\(\{ allowed: 'none', reason: verdict\.reason \}\);/.test(ctrl));
check('el progreso del anónimo no puede completar (umbral imposible)',
    ctrl.includes('viewer.authenticated ? (channel.completionPct || 90) : 1000'));
check('el track del navegador pasa por el catálogo CERRADO y trae freno',
    ctrl.includes('CLIENT_METRIC_TYPES.includes(type)') && ctrl.includes('brakeOk('));
check('el aislamiento de la ficha va en el WHERE (join por clubId)',
    ctrl.includes('JOIN "MediaChannel" c ON c.id = v."channelId"') && ctrl.includes('c."clubId" = $2'));
check('el veredicto acota también la POSICIÓN reportada en vista previa',
    ctrl.includes('positionSec = Math.min(positionSec, verdict.allowedSec)'));
check('las conversiones del candado las escribe el SERVIDOR',
    ctrl.includes("type: 'signup_from_lock'") && ctrl.includes("type: 'completion'"));
check('la lectura pública del canal DEGRADA (nunca 500 al visitante)',
    ctrl.includes('return res.json({ channel: null });'));
check('un slug ocupado se libera con sufijo y se AVISA (regla v4.873)',
    ctrl.includes('freeVideoSlug') && ctrl.includes('slugChanged'));

// v4.956 — reacciones y miniatura por fotograma.
check('«share» está en los DOS catálogos de métricas',
    METRIC_TYPES.includes('share') && CLIENT_METRIC_TYPES.includes('share'));
check('el «Me gusta» es un conmutador por espectador con freno, no un contador inflable',
    ctrl.includes('DO UPDATE SET "likedAt" = $3') && /toggleLike[\s\S]{0,400}brakeOk\(/.test(ctrl));
check('el fotograma se extrae con el runner de ffmpeg del sitio, leyendo de la URL',
    ctrl.includes("import('../lib/reelFfmpeg.js')") && ctrl.includes("'-frames:v', '1'")
    && !ctrl.includes('spawn('));
check('el fotograma sube con el MISMO cliente de S3 de la Biblioteca (sin segundo camino)',
    ctrl.includes("import('../routes/media.js')") && ctrl.includes('getUploadDeps')
    && !ctrl.includes('new aws.S3Client') && !ctrl.includes('S3Client('));
check('el fotograma resuelve el archivo por la FICHA del sitio, nunca por una URL del navegador',
    /extractVideoFrame[\s\S]{0,900}JOIN "MediaChannel" c ON c\.id = v\."channelId"[\s\S]{0,200}c\."clubId" = \$2/.test(ctrl));

const ensure = src('server/lib/ensureTrainingChannelSchema.js');
const creadas = [...ensure.matchAll(/CREATE TABLE IF NOT EXISTS "(\w+)"/g)].map(m => m[1]);
check('el atajo del ensure enumera TODAS las tablas que crea (la trampa de v4.908)',
    creadas.length === 9 && creadas.every(t => new RegExp(`OWNED_TABLES = \\[[^\\]]*'${t}'`, 's').test(ensure)),
    creadas.join(','));
// La misma trampa con las COLUMNAS: un ADD COLUMN que no esté enumerado en el
// atajo no corre nunca sobre una base que ya tiene las tablas.
const alteradas = [...ensure.matchAll(/ALTER TABLE "(\w+)" ADD COLUMN IF NOT EXISTS "(\w+)"/g)].map(m => [m[1], m[2]]);
check('el atajo del ensure enumera TODAS las columnas agregadas después del estreno',
    alteradas.length >= 1 && alteradas.every(([t, c]) => (ensure.match(/OWNED_COLUMNS = \[([\s\S]*?)\n    \];/)?.[1] || '').includes(`['${t}', '${c}']`)),
    alteradas.map(a => a.join('.')).join(','));
check('el ensure jamás destruye', !/DROP TABLE|TRUNCATE/.test(ensure));
check('el índice de métricas NO es parcial: videoId es NOT NULL con \'\' (v4.648)',
    ensure.includes(`"videoId" TEXT NOT NULL DEFAULT ''`) && !ensure.includes('WHERE "videoId"'));

const prisma = src('server/prisma/schema.prisma');
check('las cinco tablas viven FUERA de Prisma (regla de logo_intl, v4.699)',
    creadas.every(t => !new RegExp(`model\\s+${t}\\b`).test(prisma)));

const seoServe = src('server/lib/seoServe.js');
check('el <head> del canal se resuelve en el SERVIDOR y un slug muerto es 404 real',
    seoServe.includes('trainingSeoFor') && seoServe.includes('trainingSeo?.notFound') && seoServe.includes('page.found = false'));

const appTsx = src('src/App.tsx');
check('las dos rutas públicas están registradas con lazyWithRetry',
    appTsx.includes(`path="/capacitaciones"`) && appTsx.includes(`path="/capacitaciones/:slug"`)
    && appTsx.includes("lazyWithRetry(() => import('./pages/Capacitaciones')")
    && appTsx.includes("lazyWithRetry(() => import('./pages/CapacitacionCanal')")
    && appTsx.includes(`path="/capacitaciones/:slug/:sub"`));

// v4.957 — la cabecera y el fondo salen de las FUENTES COMPARTIDAS del sitio
// (PAGE_HEADER_BACKGROUND de pageHeader.ts y bg-rotary-concrete), las mismas
// de las páginas de eventos y de la postulación: un azul o un gris propios se
// separan del sitio en silencio — es exactamente para lo que pageHeader.ts
// existe (v4.613).
check('el canal usa la cabecera compartida del sitio y el fondo de concreto',
    src('src/pages/Capacitaciones.tsx').includes('PAGE_HEADER_BACKGROUND')
    && src('src/pages/Capacitaciones.tsx').includes('bg-rotary-concrete'));
check('la página del video usa el fondo de concreto del sitio',
    src('src/pages/CapacitacionDetalle.tsx').includes('bg-rotary-concrete'));

// v4.955 — el cromo del sitio se monta POR PÁGINA en esta aplicación (el
// Navbar vive dentro de cada página): sin estas dos comprobaciones, el canal
// volvió a salir «plano» — sin barra superior, sin menú y sin pie— y nada
// avisó. TODOS los returns pasan por el Shell que lo monta.
for (const [nombre, ruta] of [['el canal', 'src/pages/Capacitaciones.tsx'], ['la página del video', 'src/pages/CapacitacionDetalle.tsx']]) {
    const pagina = src(ruta);
    check(`${nombre} monta la barra del sitio y el pie (Navbar + Footer) en TODOS los returns`,
        pagina.includes("from '../sections/Navbar'") && pagina.includes("from '../sections/Footer'")
        && /<Navbar \/>/.test(pagina) && /<Footer \/>/.test(pagina)
        && !/return\s*\(\s*<div/.test(pagina) && !/return\s*<div/.test(pagina));
}

const detalle = src('src/pages/CapacitacionDetalle.tsx');
check('el candado ofrece las tres salidas: iniciar sesión, crear cuenta y volver',
    detalle.includes('openLoginModal') && detalle.includes('Crear cuenta') && detalle.includes('Volver a capacitaciones'));
check('tras el ingreso se reanuda SIN recargar (onLoginSuccess → re-veredicto → seek)',
    detalle.includes('onLoginSuccess(') && detalle.includes('lockedAtRef.current') && !detalle.includes('window.location.reload'));
check('el alta guarda el token en la llave de siempre y avisa al encabezado',
    detalle.includes('TOKEN_KEY.attendee') && detalle.includes('emitSessionChange()'));
check('el tope de la vista previa PAUSA en el cliente y reporta el candado',
    detalle.includes('v.currentTime >= playback.allowedSec') && detalle.includes("type: 'preview_lock'"));
check('la página del video lleva Me gusta, Compartir y la fila del canal (v4.956)',
    detalle.includes("postTraining('public/like'") && detalle.includes('Compartir')
    && detalle.includes('navigator.share') && detalle.includes('videosCount'));

const panelAdmin = src('src/components/admin/media/ChannelAdminPanel.tsx');
check('la miniatura se puede elegir de un FOTOGRAMA del propio video (v4.956)',
    panelAdmin.includes('Elegir fotograma del video') && panelAdmin.includes('/frame'));

const biblioteca = src('src/pages/admin/MediaLibrary.tsx');
check('«Administrar canal» vive DENTRO de la carpeta de la Biblioteca (sin CMS aparte)',
    biblioteca.includes('Administrar canal') && biblioteca.includes('ChannelAdminPanel'));
// El botón de copiar la dirección del ARCHIVO no se toca. Desde v4.1016 la
// compone `shareLinkFor` —un documento va por la vía pública estable y una
// imagen o un video conservan su URL directa—, así que lo que se comprueba es
// que siga existiendo ese botón, no la forma exacta de la llamada: fijada a
// `copyToClipboard(item.url)`, esta comprobación llevaba en rojo desde v4.1016
// con el criterio intacto (la lección de v4.984).
check('«Copiar enlace de capacitación» convive con el de la URL directa, que no se toca',
    biblioteca.includes('Copiar enlace de capacitación') && /copyToClipboard\(shareLinkFor\(item\)\)|copyToClipboard\(item\.url\)/.test(biblioteca));

const specSrc = src('server/lib/trainingChannelSpec.js');
check('no hay un segundo slugify: se importa el de seoSpec (regla v4.873)',
    specSrc.includes("import { slugify } from './seoSpec.js'") && !/const slugify\s*=/.test(specSrc));

// ── v4.1423 — varios canales por sitio, cursos, fuentes externas ─────────────
check('CAUSA RAÍZ: el segundo canal del sitio NO nace con el slug reservado',
    slugForNewChannel({ name: 'Cali Pance y Zoológico', taken: [] }) === 'capacitaciones'
    && slugForNewChannel({ name: 'Cali Pance y Zoológico', taken: ['capacitaciones'] }) === 'cali-pance-y-zoologico'
    && slugForNewChannel({ name: 'Capacitaciones', taken: ['capacitaciones'] }) !== 'capacitaciones');
check('un slug tomado recibe sufijo, no un error',
    freeChannelSlug('canal', ['canal', 'canal-2']) === 'canal-3');
check('«Licencias» es referencia administrativa y «Portada Cursos» son portadas; «Curso 10» es un curso',
    classifyFolderName('Licencias') === 'referencia' && classifyFolderName('Portada Cursos') === 'portadas'
    && classifyFolderName('Curso 10') === 'curso');
check('la referencia administrativa nunca es pública, aunque diga «publicado»',
    !isCoursePublic({ kind: 'referencia', status: 'publicado' }) && isCoursePublic({ kind: 'curso', status: 'publicado' })
    && !isCoursePublic({ kind: 'curso', status: 'borrador' }));
{
    const plan = planSync(
        [{ id: 'a', externalId: 'f1', externalModifiedAt: '2026-01-01T00:00:00Z' }, { id: 'b', externalId: 'f2', externalModifiedAt: '2026-01-01T00:00:00Z' }, { id: 'c', externalId: 'f3' }],
        [{ id: 'f1', modifiedTime: '2026-01-01T00:00:00Z' }, { id: 'f2', modifiedTime: '2026-02-01T00:00:00Z' }, { id: 'f4' }, { id: 'f4' }]);
    check('la sincronización detecta nuevos, modificados e inaccesibles y no duplica',
        plan.create.length === 1 && plan.create[0].id === 'f4' && plan.update.length === 1 && plan.update[0].row.id === 'b'
        && plan.unchanged.length === 1 && plan.missing.length === 1 && plan.missing[0].id === 'c');
}
check('un material sin título no se publica (no se inventa uno), ni uno que el proveedor ya no encuentra',
    Boolean(publishBlocker({ title: '' })) && Boolean(publishBlocker({ title: 'X', external: { status: 'not_found' } }))
    && publishBlocker({ title: 'X', external: { status: 'available' } }) === null);
check('sólo se aceptan URLs http(s)',
    !safeHttpUrl('javascript:alert(1)') && !safeHttpUrl('data:text/html,x') && safeHttpUrl('https://example.org/a') === 'https://example.org/a');
check('una apertura de reproductor externo NO es una reproducción verificada',
    METRIC_TYPES.includes('player_open') && !VERIFIED_METRIC_TYPES.includes('player_open') && VERIFIED_METRIC_TYPES.includes('video_view'));
const cursosCtrl = src('server/controllers/trainingCoursesController.js');
const drive = src('server/lib/driveSource.js');
check('Drive es de SÓLO lectura y nunca cambia permisos',
    drive.includes('drive.readonly') && !/permissions\b[^\n]*method:\s*'(POST|PATCH|DELETE)'/.test(drive) && !cursosCtrl.includes('/permissions'));
check('el token de Drive se guarda cifrado',
    drive.includes('tokenCrypto'));
check('la sincronización jamás borra materiales',
    !/DELETE FROM "MediaChannelItem"[\s\S]{0,200}sourceId/.test(cursosCtrl.slice(cursosCtrl.indexOf('export const syncSource'), cursosCtrl.indexOf('const recordSync'))));

check('toda ruta de administración nueva pasa por authMiddleware + requireSiteAdmin',
    rutas.split('\n').filter(l => /router\.(get|post|patch|delete)\('\/admin\//.test(l)).every(l => l.includes('authMiddleware, requireSiteAdmin')));
check('el módulo del panel está registrado', appTsx.includes(`path="/admin/canales-capacitacion"`));

// ── v4.1424: cursos desde una carpeta de la Biblioteca ──────────────
{
    const { planFolderCourses, diffFolderImport, naturalCompare, itemKindFromMedia } = spec;
    check('orden natural: «Curso 2» antes que «Curso 10»', naturalCompare('Curso 2', 'Curso 10') < 0);
    check('cada archivo con su tipo real (no todo es video)',
        itemKindFromMedia('video', 'a.mp4') === 'video' && itemKindFromMedia('document', 'a.pdf') === 'documento'
        && itemKindFromMedia('audio', 'a.mp3') === 'audio' && itemKindFromMedia('image', 'a.jpg') === 'imagen');
    const folders = [
        { id: 'c10', name: 'Curso 10', parentId: 'R' }, { id: 'c2', name: 'Curso 2', parentId: 'R' },
        { id: 'm', name: 'Módulo A', parentId: 'c2' }, { id: 'deep', name: 'Anexos', parentId: 'm' },
        { id: 'lic', name: 'Licencias', parentId: 'R' }, { id: 'x', name: 'Ciclo', parentId: 'y' }, { id: 'y', name: 'Ciclo2', parentId: 'x' },
    ];
    const media = [
        { id: 'v1', folderId: 'c2', type: 'video', filename: '1.mp4', title: '1' }, { id: 'v2', folderId: 'm', type: 'video', filename: '2.mp4', title: '2' },
        { id: 'p', folderId: 'deep', type: 'document', filename: 'p.pdf', title: 'p' }, { id: 'l', folderId: 'lic', type: 'document', filename: 'l.pdf', title: 'l' },
        { id: 's', folderId: 'R', type: 'video', filename: 's.mp4', title: 's' },
    ];
    const plan = planFolderCourses({ rootId: 'R', folders, media });
    check('subcarpeta = curso, en orden natural; Licencias es referencia', plan.courses.map(c => c.name).join('|') === 'Curso 2|Curso 10|Licencias' && plan.courses[2].kind === 'referencia');
    check('subcarpeta de 2.º nivel = módulo; lo más profundo se agrupa en el módulo', plan.courses[0].modules.length === 1 && plan.courses[0].modules[0].files.length === 2 && plan.deepFolders === 1);
    check('los ciclos de carpetas ajenos al árbol no se recorren', plan.totals.total === 5 && plan.loose.length === 1);
    const d1 = diffFolderImport({ plan, existingCourses: [], existingItems: [] });
    const d2 = diffFolderImport({ plan, existingCourses: d1.courses.create.map((c, i) => ({ id: `k${i}`, externalId: `mediafolder:${c.folderId}`, title: c.name, sourceName: c.name })), existingItems: d1.items.create.map((f, i) => ({ id: `i${i}`, externalKey: `media:${f.mediaId}`, mediaId: f.mediaId })) });
    check('repetir la detección no duplica nada', d1.courses.create.length === 4 && d2.courses.create.length === 0 && d2.items.create.length === 0);
    const d3 = diffFolderImport({ plan, existingCourses: [], existingItems: [], include: ['c2'], exclude: ['v1'] });
    check('se incorpora sólo lo elegido y se excluye el archivo marcado', d3.courses.create.every(c => c.folderId === 'c2' || c.parentFolderId === 'c2') && !d3.items.create.some(f => f.mediaId === 'v1'));
}

// ════════════════════════════════════════════════════════════════════
console.log(`\n${pass} OK, ${fail} FALLA(s)\n`);
process.exit(fail ? 1 : 0);
