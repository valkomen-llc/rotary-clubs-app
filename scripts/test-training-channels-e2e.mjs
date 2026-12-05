#!/usr/bin/env node
/**
 * Canales de capacitación (v4.1423) — el CAMINO completo contra una base real
 * ==========================================================================
 *
 * Necesita un PostgreSQL desechable (NUNCA producción: crea y llena tablas):
 *
 *   DATABASE_URL=postgres://… npm run test:training:e2e
 *
 * Comprueba, con los controladores de verdad y un Google Drive de mentira:
 *  1) LA CAUSA del «No se pudo crear el canal»: el alta de v4.954 chocaba con
 *     el índice único ("clubId", slug) en el SEGUNDO canal del sitio.
 *  2) Crear canales desde una carpeta y desde cero, sin duplicados.
 *  3) Vincular Drive, sincronizar sin duplicar ni borrar, detectar lo nuevo,
 *     lo modificado y lo inaccesible.
 *  4) Las diez carpetas «Curso N» como cursos; «Licencias» fuera del público.
 *  5) La asociación con el directorio, la publicación y la lectura pública.
 *  6) El aislamiento entre sitios y la analítica por eventos reales.
 *  7) (v4.1424) Cursos desde las SUBCARPETAS de la Biblioteca: detectar,
 *     importar sin duplicar, sincronizar sin pisar lo editado, publicar por
 *     selección con resumen y leer el curso con sus módulos.
 */
process.env.JWT_SECRET ||= 'prueba-local';
if (!process.env.DATABASE_URL || /neon\.tech|amazonaws|supabase/i.test(process.env.DATABASE_URL)) {
    console.error('Falta DATABASE_URL de una base DESECHABLE (no se corre contra un servicio administrado).');
    process.exit(2);
}
const { default: db } = await import('../server/lib/db.js');

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
    if (cond) { pass++; console.log(`  OK    ${name}`); }
    else { fail++; console.log(`  FALLA ${name}${extra ? ` — ${extra}` : ''}`); }
};
const call = async (handler, { user, body = {}, query = {}, params = {}, headers = {} } = {}) => {
    let status = 200, payload = null;
    const res = { status(c) { status = c; return res; }, json(p) { payload = p; return res; }, redirect(u) { payload = { redirect: u }; return res; } };
    await handler({ user, body, query, params, headers, socket: {} }, res);
    return { status, body: payload };
};

// ── Tablas ajenas mínimas (las reales son de Prisma o de otros módulos) ──────
await db.query(`DROP TABLE IF EXISTS "MediaChannel","MediaChannelVideo","MediaChannelComment","MediaChannelProgress","MediaChannelMetric","MediaChannelCourse","MediaChannelItem","MediaChannelSource","MediaChannelDriveAuth","Media","MediaFolder","DistrictClubProfile" CASCADE`);
await db.query(`CREATE TABLE "Media" (id TEXT PRIMARY KEY, filename TEXT, url TEXT, type TEXT, size INT, "clubId" TEXT, "folderId" TEXT, "thumbUrl" TEXT, "createdAt" TIMESTAMPTZ DEFAULT NOW())`);
await db.query(`CREATE TABLE "MediaFolder" (id TEXT PRIMARY KEY, name TEXT, "clubId" TEXT, "parentId" TEXT, "createdAt" TIMESTAMPTZ DEFAULT NOW())`);
await db.query(`CREATE TABLE "DistrictClubProfile" (id TEXT PRIMARY KEY, "officialName" TEXT, "shortName" TEXT, slug TEXT, "organizationType" TEXT, "logoUrl" TEXT, "websiteUrl" TEXT, city TEXT, status TEXT)`);
await db.query(`INSERT INTO "MediaFolder" (id, name, "clubId") VALUES ('f-general','Capacitaciones','site-4281'), ('f-pance','Club Rotario Cali Pance y Fundación Zoológico de Cali','site-4281'), ('f-otro','Videos','site-otro')`);
await db.query(`INSERT INTO "Media" (id, filename, url, type, size, "clubId", "folderId") VALUES ('m1','Bienvenida.mp4','https://s3.example/bienvenida.mp4','video',10,'site-4281','f-general'), ('m2','Guia.pdf','https://s3.example/guia.pdf','document',10,'site-4281',NULL), ('m9','Ajeno.mp4','https://s3.example/ajeno.mp4','video',10,'site-otro','f-otro')`);
await db.query(`INSERT INTO "DistrictClubProfile" (id, "officialName", "shortName", slug, "organizationType", "websiteUrl", status) VALUES ('club-pance','Club Rotario Cali Pance','Cali Pance','cali-pance','rotary',NULL,'published'), ('club-x','Club Rotario Cali','Cali','cali','rotary',NULL,'published')`);

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ 1. La causa raíz, reproducida con el alta de v4.954');
// El esquema de v4.954, tal cual, y el INSERT que hacía `createChannel`.
await db.query(`CREATE TABLE "MediaChannel" (id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text, "clubId" TEXT NOT NULL, "folderId" TEXT NOT NULL, slug TEXT NOT NULL DEFAULT 'capacitaciones', name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', "bannerUrl" TEXT, active BOOLEAN NOT NULL DEFAULT false, "defaultPreviewSec" INTEGER NOT NULL DEFAULT 60, "completionPct" INTEGER NOT NULL DEFAULT 90, "commentsEnabled" BOOLEAN NOT NULL DEFAULT true, "seoTitle" TEXT, "seoDescription" TEXT, "createdBy" TEXT, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
await db.query(`CREATE UNIQUE INDEX "MediaChannel_folder_key" ON "MediaChannel" ("clubId", "folderId")`);
await db.query(`CREATE UNIQUE INDEX "MediaChannel_slug_key" ON "MediaChannel" ("clubId", slug)`);
const OLD = `INSERT INTO "MediaChannel" ("clubId", "folderId", slug, name, description, "createdBy") VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT ("clubId", "folderId") DO UPDATE SET "updatedAt" = NOW() RETURNING *`;
await db.query(OLD, ['site-4281', 'f-general', 'capacitaciones', 'Capacitaciones', '', 'u1']);
await db.query(`UPDATE "MediaChannel" SET active = true`);
let oldError = null;
try { await db.query(OLD, ['site-4281', 'f-pance', 'capacitaciones', 'Club Rotario Cali Pance y Fundación Zoológico de Cali', '', 'u1']); } catch (e) { oldError = e; }
check('el SEGUNDO canal del sitio chocaba: 23505 sobre MediaChannel_slug_key', oldError?.code === '23505' && oldError?.constraint === 'MediaChannel_slug_key', `${oldError?.code} ${oldError?.constraint}`);

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ 2. Migración y creación de canales');
const { ensureTrainingChannelSchema } = await import('../server/lib/ensureTrainingChannelSchema.js');
await ensureTrainingChannelSchema();
const ctl = await import('../server/controllers/trainingChannelController.js');
const adm = await import('../server/controllers/trainingCoursesController.js');
const { default: spec } = await import('../server/lib/trainingChannelSpec.js');
const admin = { id: 'u1', role: 'club_admin', clubId: 'site-4281' };
const other = { id: 'u2', role: 'club_admin', clubId: 'site-otro' };

const legacy = (await db.query(`SELECT * FROM "MediaChannel" WHERE "folderId" = 'f-general'`)).rows[0];
check('el canal existente se conserva y queda publicado', legacy?.status === 'publicado' && legacy.active === true && legacy.slug === 'capacitaciones');
const seeded = (await db.query(`SELECT * FROM "MediaChannel" WHERE "folderId" = 'f-pance'`)).rows[0];
check('el canal institucional nace en BORRADOR sobre la carpeta existente', seeded?.status === 'borrador' && seeded.active === false && seeded.slug === 'club-rotario-cali-pance-zoologico-de-cali');
check('su club responsable es la ficha REAL del directorio (coincidencia única)', seeded?.ownerClubProfileId === 'club-pance');
check('la organización aliada viaja sin web inventada', seeded?.partners?.[0]?.name === 'Fundación Zoológico de Cali' && seeded.partners[0].url === null);

let r = await call(ctl.createChannel, { user: admin, body: { folderId: 'f-pance', name: 'Club Rotario Cali Pance y Fundación Zoológico de Cali' } });
check('«Activar canal en esta carpeta» ya responde 200 (idempotente: devuelve el canal de la carpeta)', r.status === 200 && r.body.channel?.id === seeded.id && r.body.existed === true, JSON.stringify(r.body));

await db.query(`INSERT INTO "MediaFolder" (id, name, "clubId") VALUES ('f-nueva','Formación de líderes','site-4281')`);
r = await call(ctl.createChannel, { user: admin, body: { folderId: 'f-nueva', name: 'Formación de líderes' } });
check('una carpeta NUEVA en un sitio que ya tiene canal: se crea, con el slug de su nombre', r.status === 200 && r.body.channel?.slug === 'formacion-de-lideres' && r.body.channel.status === 'borrador', JSON.stringify(r.body));
r = await call(ctl.createChannel, { user: admin, body: { name: 'Canal sin carpeta' } });
const scratch = r.body.channel;
check('crear un canal desde cero, SIN carpeta de la Biblioteca', r.status === 200 && scratch?.folderId === null && scratch.slug === 'canal-sin-carpeta');
r = await call(ctl.createChannel, { user: admin, body: { name: 'canal sin carpeta' } });
check('un nombre repetido responde 409 con el motivo (no un 500)', r.status === 409 && r.body.code === 'CHANNEL_NAME_TAKEN');
r = await call(ctl.createChannel, { user: admin, body: { folderId: 'f-otro', name: 'x' } });
check('la carpeta de OTRO sitio no sirve para crear un canal', r.status === 404);
r = await call(ctl.createChannel, { user: other, body: { name: 'Primer canal del otro sitio' } });
check('el PRIMER canal de un sitio sigue naciendo en /capacitaciones', r.body.channel?.slug === 'capacitaciones');
r = await call(ctl.patchChannel, { user: admin, params: { id: scratch.id }, body: { slug: 'capacitaciones' } });
check('cambiar la dirección a una tomada: 409', r.status === 409);
r = await call(ctl.patchChannel, { user: other, params: { id: seeded.id }, body: { name: 'Robado' } });
check('otro sitio no puede editar el canal (404)', r.status === 404);

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ 3. Google Drive: vincular y sincronizar (Drive de mentira)');
const FOLDER = 'application/vnd.google-apps.folder';
const id = (n) => `drv_${String(n).padEnd(14, 'x')}`;
const tree = { [id('root')]: [] };
for (let i = 1; i <= 10; i++) {
    tree[id('root')].push({ id: id(`c${i}`), name: `Curso ${i}`, mimeType: FOLDER });
    tree[id(`c${i}`)] = [
        { id: id(`c${i}v`), name: `Video ${i}.mp4`, mimeType: 'video/mp4', modifiedTime: '2026-11-01T10:00:00Z' },
        { id: id(`c${i}p`), name: `Guía ${i}.pdf`, mimeType: 'application/pdf', modifiedTime: '2026-11-01T10:00:00Z' },
    ];
}
tree[id('root')].push({ id: id('lic'), name: 'Licencias', mimeType: FOLDER }, { id: id('por'), name: 'Portada Cursos', mimeType: FOLDER });
tree[id('lic')] = [{ id: id('licpdf'), name: 'Licencia de uso.pdf', mimeType: 'application/pdf', modifiedTime: '2026-10-01T10:00:00Z' }];
tree[id('por')] = [{ id: id('porimg'), name: 'Portada Curso 1.png', mimeType: 'image/png', modifiedTime: '2026-10-01T10:00:00Z' }];
let driveDown = false;
const fakeDrive = async (url) => {
    const u = new URL(url);
    if (driveDown) return new Response(JSON.stringify({ error: { message: 'File not found' } }), { status: 404 });
    const m = /'([^']+)' in parents/.exec(u.searchParams.get('q') || '');
    return new Response(JSON.stringify({ files: tree[m?.[1]] || [] }), { status: 200 });
};

r = await call(adm.addSource, { user: admin, params: { id: seeded.id }, body: { url: 'https://evil.example/?drive.google.com/drive/folders/abc', mode: 'api' } });
check('una URL que NO es de Google Drive se rechaza', r.status === 400);
r = await call(adm.addSource, { user: admin, params: { id: seeded.id }, body: { url: `https://drive.google.com/drive/folders/${id('root')}?usp=sharing`, mode: 'api' } });
const source = r.body.source;
check('la carpeta de Drive queda vinculada como fuente', r.status === 200 && source?.kind === 'folder' && source.externalId === id('root'));
r = await call(adm.addSource, { user: admin, params: { id: seeded.id }, body: { url: `https://drive.google.com/drive/folders/${id('root')}`, mode: 'api' } });
check('vincular la MISMA carpeta dos veces no duplica la fuente', r.body.source?.id === source.id);
r = await call(adm.syncSourceNow, { user: admin, params: { id: source.id } });
check('sin conexión autorizada ni clave de API: 409 «modo manual», y el fallo queda registrado', r.status === 409 && r.body.code === 'manual_only'
    && (await db.query('SELECT "lastSyncStatus" FROM "MediaChannelSource" WHERE id = $1', [source.id])).rows[0].lastSyncStatus === 'error');

const sync = () => adm.syncSource({ source, channel: seeded, clubId: 'site-4281', fetchImpl: fakeDrive });
let stats = await sync();
check('primera sincronización: 12 carpetas y 22 archivos, todo nuevo', stats.courses.nuevo === 12 && stats.items.nuevo === 22, JSON.stringify(stats));
stats = await sync();
check('segunda sincronización: NADA nuevo (sin duplicados)', stats.courses.nuevo === 0 && stats.items.nuevo === 0 && stats.items.sinCambios === 22, JSON.stringify(stats));
const courses = (await db.query(`SELECT * FROM "MediaChannelCourse" WHERE "channelId" = $1`, [seeded.id])).rows;
check('las diez carpetas «Curso N» son cursos, en borrador y con su nombre real', courses.filter(c => c.kind === 'curso').length === 10 && courses.every(c => c.status === 'borrador') && courses.some(c => c.title === 'Curso 10'));
check('«Licencias» es referencia administrativa y «Portada Cursos», portadas', courses.find(c => c.title === 'Licencias')?.kind === 'referencia' && courses.find(c => c.title === 'Portada Cursos')?.kind === 'portadas');
const items = (await db.query(`SELECT * FROM "MediaChannelItem" WHERE "channelId" = $1`, [seeded.id])).rows;
check('los materiales son REFERENCIAS a Drive: sin mediaId y con la URL del proveedor', items.every(i => i.provider === 'google_drive' && i.mediaId === null && /^https:\/\/drive\.google\.com\/file\/d\//.test(i.url)));
check('la Biblioteca no recibió ningún archivo', (await db.query('SELECT COUNT(*)::int n FROM "Media"')).rows[0].n === 3);

tree[id('c1')][0].modifiedTime = '2026-12-01T10:00:00Z';
tree[id('c2')].pop();
tree[id('c3')].push({ id: id('c3new'), name: 'Anexo.pdf', mimeType: 'application/pdf', modifiedTime: '2026-12-02T10:00:00Z' });
stats = await sync();
check('detecta 1 modificado, 1 inaccesible y 1 nuevo', stats.items.modificado === 1 && stats.items.inaccesible === 1 && stats.items.nuevo === 1, JSON.stringify(stats.items));
check('lo que ya no está en Drive NO se borra: queda marcado', (await db.query(`SELECT "syncState" FROM "MediaChannelItem" WHERE "externalId" = $1`, [id('c2p')])).rows[0]?.syncState === 'inaccesible');
driveDown = true;
let syncErr = null;
try { await sync(); } catch (e) { syncErr = e; }
check('carpeta privada o eliminada: error explicado (not_found), sin tocar lo importado', syncErr?.code === 'not_found' && (await db.query(`SELECT COUNT(*)::int n FROM "MediaChannelItem" WHERE "channelId" = $1`, [seeded.id])).rows[0].n === 23);
driveDown = false;

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ 4. Materiales a mano, publicación y lo que ve el público');
const curso1 = courses.find(c => c.title === 'Curso 1');
const licencias = courses.find(c => c.title === 'Licencias');
r = await call(adm.addItems, { user: admin, params: { id: seeded.id }, body: { courseId: curso1.id, entries: [
    { title: 'Video de apoyo', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    { title: '', url: 'https://vimeo.com/123456789' },
    { title: 'Sitio de referencia', url: 'https://www.rotary.org/es' },
    { title: 'Malo', url: 'javascript:alert(1)' },
    { title: 'Carpeta', url: `https://drive.google.com/drive/folders/${id('root')}` },
], mediaIds: ['m2', 'm9'] } });
check('enlaces manuales: YouTube, Vimeo, un enlace común y un PDF de la Biblioteca entran', r.body.created?.length === 4, JSON.stringify(r.body));
check('se rechazan `javascript:`, la carpeta pegada como archivo y el archivo de OTRO sitio', r.body.rejected?.length === 3);
r = await call(adm.addItems, { user: admin, params: { id: seeded.id }, body: { entries: [{ title: 'Repetido', url: 'https://youtu.be/dQw4w9WgXcQ' }] } });
check('el mismo video pegado otra vez no se duplica', r.body.created?.length === 0 && r.body.duplicates === 1);

const fresh = (await db.query(`SELECT * FROM "MediaChannelItem" WHERE "channelId" = $1`, [seeded.id])).rows;
const sinTitulo = fresh.find(i => i.provider === 'vimeo');
r = await call(adm.patchItem, { user: admin, params: { id: sinTitulo.id }, body: { status: 'publicado' } });
check('un material SIN título no se publica (no se inventa uno)', r.status === 400);
r = await call(adm.patchCourse, { user: admin, params: { id: licencias.id }, body: { status: 'publicado' } });
check('«Licencias» no se puede publicar', r.status === 400);
r = await call(adm.patchItem, { user: other, params: { id: sinTitulo.id }, body: { title: 'x' } });
check('otro sitio no puede editar un material (404)', r.status === 404);

// Publicar: canal, Curso 1 y sus materiales (y, a la fuerza en la base, uno de Licencias).
await call(ctl.patchChannel, { user: admin, params: { id: seeded.id }, body: { status: 'publicado', participantClubIds: ['club-x', 'no-existe'] } });
await call(adm.patchCourse, { user: admin, params: { id: curso1.id }, body: { status: 'publicado', description: 'Descripción revisada' } });
for (const i of fresh.filter(x => x.courseId === curso1.id && x.title)) await call(adm.patchItem, { user: admin, params: { id: i.id }, body: { status: 'publicado' } });
await db.query(`UPDATE "MediaChannelItem" SET status = 'publicado' WHERE "courseId" = $1`, [licencias.id]);
await db.query(`UPDATE "MediaChannelCourse" SET status = 'publicado' WHERE id = $1`, [licencias.id]);

r = await call(ctl.getPublicChannel, { query: { clubId: 'site-4281' } });
check('/capacitaciones sigue sirviendo el canal principal de siempre', r.body.channel?.slug === 'capacitaciones' && r.body.channel.primary === true);
check('…y lista los demás canales PUBLICADOS (no los borradores)', r.body.channels?.length === 1 && r.body.channels[0].url === '/capacitaciones/club-rotario-cali-pance-zoologico-de-cali');
r = await call(ctl.getPublicChannel, { query: { clubId: 'site-4281', channel: seeded.slug } });
check('el canal publica SÓLO el curso publicado; «Licencias» no aparece aunque esté «publicado» en la base', r.body.courses?.length === 1 && r.body.courses[0].title === 'Curso 1', JSON.stringify(r.body.courses));
check('identidad: club responsable con su ficha del directorio, participante real y aliado', r.body.institution?.owner?.directoryUrl === '/clubes/rotary/cali-pance' && r.body.institution.participants.length === 1 && r.body.institution.partners[0].name === 'Fundación Zoológico de Cali');
r = await call(ctl.getPublicCourse, { query: { clubId: 'site-4281', channel: seeded.slug, course: curso1.slug } });
const pub = r.body.items || [];
check('el curso entrega sus materiales con el visor del PROVEEDOR', pub.some(i => i.embedUrl === `https://drive.google.com/file/d/${id('c1v')}/preview`) && pub.some(i => i.embedUrl === 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'), JSON.stringify(pub.map(i => i.embedUrl)));
check('un enlace común no se embebe: se abre', pub.find(i => i.provider === 'link')?.embedUrl === null && pub.find(i => i.provider === 'link')?.openUrl === 'https://www.rotary.org/es');
check('el PDF de la Biblioteca se sirve desde su URL de siempre', pub.find(i => i.provider === 'library')?.mediaUrl === 'https://s3.example/guia.pdf');
r = await call(ctl.getPublicCourse, { query: { clubId: 'site-4281', channel: seeded.slug, course: licencias.slug } });
check('pedir «Licencias» por su dirección: 404', r.status === 404);
await db.query(`UPDATE "MediaChannelItem" SET external = '{"status":"needs_permission","provider":"google_drive"}' WHERE "externalId" = $1`, [id('c1p')]);
r = await call(ctl.getPublicCourse, { query: { clubId: 'site-4281', channel: seeded.slug, course: curso1.slug } });
const priv = r.body.items.find(i => i.title === 'Guía 1');
check('archivo privado: no se intenta el visor, se informa y se ofrece abrirlo en Drive', priv?.embedUrl === null && priv.status === 'needs_permission' && /^https:\/\/drive\.google\.com\/file\/d\//.test(priv.openUrl));
r = await call(ctl.resolvePublicPath, { query: { clubId: 'site-4281', slug: seeded.slug } });
check('/capacitaciones/:slug resuelve al canal', r.body.kind === 'channel');
r = await call(ctl.resolvePublicPath, { query: { clubId: 'site-4281', slug: 'un-video-de-siempre' } });
check('…y un slug que no es canal sigue siendo un video del canal principal', r.body.kind === 'video');
r = await call(ctl.getPublicChannelsByClub, { query: { clubId: 'site-4281', profileId: 'club-pance' } });
check('la ficha del club recibe sus canales publicados', r.body.channels?.length === 1 && r.body.channels[0].coursesCount === 1);
r = await call(ctl.getPublicChannelsByClub, { query: { clubId: 'site-otro', profileId: 'club-pance' } });
check('…y otro sitio no los recibe', r.body.channels?.length === 0);
const seo = await ctl.trainingSeoFor('site-4281', `/capacitaciones/${seeded.slug}/${curso1.slug}`);
check('el <head> del curso se resuelve en el servidor', /Curso 1/.test(seo?.title || ''));
check('una dirección muerta es un 404 de verdad', (await ctl.trainingSeoFor('site-4281', `/capacitaciones/${seeded.slug}/no-existe`))?.notFound === true);

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ 5. Analítica por eventos reales');
const track = (body, ip) => call(ctl.trackEvent, { body: { clubId: 'site-4281', channel: seeded.slug, ...body }, headers: { 'x-forwarded-for': ip } });
await track({ type: 'course_open', course: curso1.slug }, '10.0.0.1');
await track({ type: 'player_open', itemId: pub.find(i => i.provider === 'youtube').id }, '10.0.0.2');
await track({ type: 'doc_open', itemId: 'inventado' }, '10.0.0.3');
await track({ type: 'completion', itemId: pub[0].id }, '10.0.0.4');
r = await call(adm.channelAnalytics, { user: admin, params: { id: seeded.id }, query: {} });
check('se cuentan la apertura del curso y la del reproductor externo', r.body.totals?.course_open === 1 && r.body.totals.player_open === 1);
check('un id inventado no cuenta, y el navegador no puede declarar una finalización', !r.body.totals.doc_open && !r.body.totals.completion);
check('la apertura de un reproductor externo NO figura como reproducción verificada', !r.body.verifiedTypes.includes('player_open') && !r.body.totals.video_view);
r = await call(adm.channelAnalytics, { user: other, params: { id: seeded.id }, query: {} });
check('otro sitio no puede leer la analítica (404)', r.status === 404);

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ 6. Compatibilidad con el canal de carpeta');
r = await call(ctl.createVideoFicha, { user: admin, params: { id: legacy.id }, body: { mediaId: 'm1' } });
check('las fichas de video del canal de carpeta siguen creándose', r.status === 200 && r.body.ficha?.slug === 'bienvenida');
r = await call(adm.listChannels, { user: admin, query: {} });
check('el listado del administrador trae los cuatro canales de SU sitio', r.body.channels?.length === 4 && r.body.channels.every(c => c.clubId === 'site-4281'));
r = await call(adm.removeSource, { user: admin, params: { id: source.id } });
check('desvincular la fuente conserva lo importado', r.status === 200 && (await db.query(`SELECT COUNT(*)::int n FROM "MediaChannelItem" WHERE "channelId" = $1`, [seeded.id])).rows[0].n === 27);

// ════════════════════════════════════════════════════════════════════
console.log('\n▸ 7. Cursos desde las subcarpetas de la Biblioteca (v4.1424)');
// La carpeta real de Cali Pance: sin archivos sueltos, diez subcarpetas de 7 archivos.
const lib = (await db.query(`SELECT * FROM "MediaChannel" WHERE "folderId" = 'f-nueva'`)).rows[0];
const folderRows = [], mediaRows = [];
for (let i = 1; i <= 10; i++) {
    folderRows.push(`('lc${i}','Curso ${i}','site-4281','f-nueva')`);
    for (let j = 1; j <= 7; j++) {
        const type = j <= 5 ? 'video' : (j === 6 ? 'document' : 'image');
        const ext = type === 'video' ? 'mp4' : (type === 'document' ? 'pdf' : 'jpg');
        mediaRows.push(`('lm${i}_${j}','Lección ${j}.${ext}','https://s3.example/${i}_${j}.${ext}','${type}',1,'site-4281','lc${i}')`);
    }
}
folderRows.push(`('llic','Licencias','site-4281','f-nueva')`, `('lpor','Portada Cursos','site-4281','f-nueva')`, `('lmod','Módulo A','site-4281','lc3')`, `('ldeep','Anexos','site-4281','lmod')`, `('lajena','Curso 99','site-otro','f-nueva')`);
mediaRows.push(`('llic1','Licencia.pdf','https://s3.example/lic.pdf','document',1,'site-4281','llic')`, `('lpor1','Portada 1.jpg','https://s3.example/p1.jpg','image',1,'site-4281','lpor')`,
    `('lmod1','Guía del módulo.pdf','https://s3.example/mod.pdf','document',1,'site-4281','lmod')`, `('ldeep1','Anexo.pdf','https://s3.example/anexo.pdf','document',1,'site-4281','ldeep')`, `('lajena1','Ajeno.mp4','https://s3.example/x.mp4','video',1,'site-otro','lajena')`);
await db.query(`INSERT INTO "MediaFolder" (id, name, "clubId", "parentId") VALUES ${folderRows.join(',')}`);
await db.query(`INSERT INTO "Media" (id, filename, url, type, size, "clubId", "folderId") VALUES ${mediaRows.join(',')}`);

// La consulta de v4.954: sólo archivos DIRECTOS de la carpeta → vacío (la causa del canal vacío).
const directos = (await db.query(`SELECT COUNT(*)::int n FROM "Media" WHERE "folderId" = 'f-nueva' AND type = 'video'`)).rows[0].n;
check('CAUSA: la consulta del canal de carpeta (sólo archivos directos) no ve NADA en esta carpeta', directos === 0);

r = await call(adm.detectFolderCourses, { user: admin, params: { id: lib.id }, body: {} });
const plan = r.body.plan;
const nombres = plan?.courses.map(c => c.name) || [];
check('detectar recorre las subcarpetas: 12 carpetas de primer nivel del sitio (la ajena no)', r.status === 200 && nombres.length === 12 && !nombres.includes('Curso 99'), JSON.stringify(nombres));
check('orden NATURAL: Curso 1, Curso 2 … Curso 10 (no «Curso 10» tras «Curso 1»)', nombres.indexOf('Curso 2') === 1 && nombres.indexOf('Curso 10') === 9, JSON.stringify(nombres));
check('cada curso cuenta sus 7 archivos y los clasifica (5 videos, 1 documento, 1 imagen)', plan.courses.filter(c => /^Curso \d+$/.test(c.name) && c.name !== 'Curso 3').every(c => c.counts.total === 7 && c.counts.video === 5 && c.counts.documento === 1 && c.counts.imagen === 1));
check('«Licencias» es referencia administrativa y «Portada Cursos», portadas', plan.courses.find(c => c.name === 'Licencias')?.kind === 'referencia' && plan.courses.find(c => c.name === 'Portada Cursos')?.kind === 'portadas');
const c3 = plan.courses.find(c => c.name === 'Curso 3');
check('una sub-subcarpeta es MÓDULO y lo más hondo se suma a él', c3?.modules.length === 1 && c3.modules[0].counts.total === 2 && c3.counts.total === 9 && plan.deepFolders === 1);
check('el total coincide con los registros reales del sitio (70 + 4)', plan.totals.total === 74, String(plan.totals.total));
check('detectar NO escribe nada', (await db.query(`SELECT COUNT(*)::int n FROM "MediaChannelCourse" WHERE "channelId" = $1`, [lib.id])).rows[0].n === 0);
check('sugiere la modalidad de cursos sin imponerla', r.body.suggestedMode === 'cursos' && (await db.query(`SELECT mode FROM "MediaChannel" WHERE id = $1`, [lib.id])).rows[0].mode === 'videos');
r = await call(adm.detectFolderCourses, { user: other, params: { id: lib.id }, body: {} });
check('otro sitio no puede analizar la carpeta (404)', r.status === 404);
r = await call(adm.detectFolderCourses, { user: admin, params: { id: scratch.id }, body: { folderId: 'f-otro' } });
check('un canal sin carpeta no puede usar la carpeta de OTRO sitio', r.status === 404);

r = await call(adm.importFolderCourses, { user: admin, params: { id: lib.id }, body: { exclude: ['lm1_7'] } });
check('importar crea 12 cursos y 1 módulo, en BORRADOR', r.status === 200 && r.body.stats.coursesNew === 12 && r.body.stats.modulesNew === 1, JSON.stringify(r.body));
check('importar referencia 73 archivos (uno excluido), sin copiarlos', r.body.stats.itemsNew === 73);
const libCourses = (await db.query(`SELECT * FROM "MediaChannelCourse" WHERE "channelId" = $1`, [lib.id])).rows;
const byName = (n) => libCourses.find(c => c.title === n);
check('todo nace en borrador y el orden inicial es el natural', libCourses.every(c => c.status === 'borrador') && byName('Curso 2').sortOrder < byName('Curso 10').sortOrder);
check('el canal pasa a modalidad «cursos» al incorporar cursos', (await db.query(`SELECT mode FROM "MediaChannel" WHERE id = $1`, [lib.id])).rows[0].mode === 'cursos');
check('los archivos siguen en su carpeta (la Biblioteca no se toca)', (await db.query(`SELECT COUNT(*)::int n FROM "Media" WHERE "folderId" = 'lc1'`)).rows[0].n === 7);
const modItem = (await db.query(`SELECT * FROM "MediaChannelItem" WHERE "channelId" = $1 AND "mediaId" = 'ldeep1'`, [lib.id])).rows[0];
check('el archivo del módulo guarda su curso y su módulo', modItem?.courseId === byName('Curso 3').id && modItem.moduleId === byName('Módulo A').id);

r = await call(adm.importFolderCourses, { user: admin, params: { id: lib.id }, body: { exclude: ['lm1_7'] } });
check('importar OTRA vez no duplica nada', r.body.stats.coursesNew === 0 && r.body.stats.itemsNew === 0 && r.body.stats.modulesNew === 0, JSON.stringify(r.body.stats));

// La persona edita; luego la carpeta cambia en la Biblioteca.
await call(adm.patchCourse, { user: admin, params: { id: byName('Curso 1').id }, body: { title: 'Bienvenida al voluntariado', description: 'Escrita por el comité.' } });
await db.query(`UPDATE "MediaFolder" SET name = 'Curso 01' WHERE id = 'lc1'`);
await db.query(`INSERT INTO "Media" (id, filename, url, type, size, "clubId", "folderId") VALUES ('lm1_8','Lección 8.mp4','https://s3.example/1_8.mp4','video',1,'site-4281','lc1')`);
await db.query(`DELETE FROM "Media" WHERE id = 'lm2_1'`);
await db.query(`INSERT INTO "MediaFolder" (id, name, "clubId", "parentId") VALUES ('lc11','Curso 11','site-4281','f-nueva')`);
const libSource = (await db.query(`SELECT * FROM "MediaChannelSource" WHERE "channelId" = $1 AND provider = 'library'`, [lib.id])).rows[0];
r = await call(adm.syncSourceNow, { user: admin, params: { id: libSource.id } });
const st = r.body.stats || {};
check('sincronizar detecta el curso nuevo, el archivo nuevo, el eliminado y la carpeta renombrada', r.status === 200 && st.coursesNew === 1 && st.itemsNew === 2 && st.itemsMissing === 1 && st.renamed === 1, JSON.stringify(st));
const c1 = (await db.query(`SELECT * FROM "MediaChannelCourse" WHERE id = $1`, [byName('Curso 1').id])).rows[0];
check('sincronizar NO pisa el título ni la descripción editados (sólo avisa del cambio de nombre)', c1.title === 'Bienvenida al voluntariado' && c1.description === 'Escrita por el comité.' && c1.syncState === 'modificado' && c1.sourceName === 'Curso 01');
check('lo nuevo entra marcado «nuevo» y en borrador; lo eliminado queda «inaccesible», no se borra',
    (await db.query(`SELECT "syncState", status FROM "MediaChannelItem" WHERE "channelId" = $1 AND "mediaId" = 'lm1_8'`, [lib.id])).rows[0]?.syncState === 'nuevo'
    && (await db.query(`SELECT "syncState" FROM "MediaChannelItem" WHERE "channelId" = $1 AND "mediaId" = 'lm2_1'`, [lib.id])).rows[0]?.syncState === 'inaccesible');
check('la sincronización queda en el historial de la fuente', (await db.query(`SELECT jsonb_array_length("syncHistory") n, "lastSyncAt" FROM "MediaChannelSource" WHERE id = $1`, [libSource.id])).rows[0].n === 3);

// Publicar por selección: primero el RESUMEN.
const ids = [byName('Curso 2').id, byName('Curso 3').id, byName('Licencias').id];
r = await call(adm.publishCourses, { user: admin, params: { id: lib.id }, body: { courseIds: ids, dryRun: true } });
const s2 = r.body.summary?.find(x => x.title === 'Curso 2');
check('el resumen previo cuenta lo que quedará visible y lo que no (el eliminado), sin las imágenes', r.status === 200 && s2?.video === 4 && s2.documento === 1 && s2.blocked.length === 1 && r.body.summary.length === 2, JSON.stringify(r.body.summary));
check('el resumen avisa que el canal sigue sin publicar y que «Licencias» no se publica', r.body.warnings.length === 2);
check('el resumen NO publica nada', (await db.query(`SELECT COUNT(*)::int n FROM "MediaChannelCourse" WHERE "channelId" = $1 AND status = 'publicado'`, [lib.id])).rows[0].n === 0);
r = await call(adm.publishCourses, { user: admin, params: { id: lib.id }, body: { courseIds: ids } });
check('publicar: dos cursos y sus materiales publicables', r.status === 200 && r.body.published.courses === 2 && r.body.published.items === 5 + 8, JSON.stringify(r.body.published));
check('«Licencias» sigue sin publicar', (await db.query(`SELECT status FROM "MediaChannelCourse" WHERE id = $1`, [byName('Licencias').id])).rows[0].status === 'borrador');
r = await call(ctl.getPublicChannel, { query: { clubId: 'site-4281', channel: lib.slug } });
check('con el canal en borrador, el público no ve nada aunque haya cursos publicados', r.status === 404 || !r.body?.channel);
await call(ctl.patchChannel, { user: admin, params: { id: lib.id }, body: { status: 'publicado' } });
r = await call(ctl.getPublicChannel, { query: { clubId: 'site-4281', channel: lib.slug } });
check('publicado el canal, se ven SÓLO los dos cursos publicados, en orden natural', r.body?.courses?.map(c => c.title).join('|') === 'Curso 2|Curso 3', JSON.stringify(r.body?.courses?.map(c => c.title)));
r = await call(ctl.getPublicCourse, { query: { clubId: 'site-4281', channel: lib.slug, course: byName('Curso 3').slug } });
check('el curso trae SUS materiales (sin imágenes) y sus módulos', r.status === 200 && r.body.items.length === 8 && r.body.modules?.[0]?.title === 'Módulo A' && r.body.items.some(i => i.moduleId === r.body.modules[0].id), JSON.stringify({ n: r.body.items?.length, m: r.body.modules }));
check('un video de la Biblioteca se reproduce desde su archivo, sin copiarlo', r.body.items.some(i => i.kind === 'video' && i.mediaUrl?.startsWith('https://s3.example/')));
r = await call(ctl.getPublicCourse, { query: { clubId: 'site-4281', channel: lib.slug, course: byName('Curso 4').slug } });
check('un curso en borrador no se ve aunque el canal esté publicado', r.status === 404);
r = await call(ctl.getPublicCourse, { query: { clubId: 'site-4281', channel: lib.slug, course: byName('Licencias').slug } });
check('la referencia administrativa nunca se ve', r.status === 404);

// El mismo archivo en otro curso: sólo si el administrador lo decide, y sin duplicarlo.
r = await call(adm.addItems, { user: admin, params: { id: lib.id }, body: { courseId: byName('Curso 4').id, mediaIds: ['lm3_1'] } });
check('sin «compartir», el archivo que ya está en el canal no entra dos veces', r.body.duplicates === 1);
r = await call(adm.addItems, { user: admin, params: { id: lib.id }, body: { courseId: byName('Curso 4').id, mediaIds: ['lm3_1'], share: true } });
check('con «compartir», queda en los dos cursos apuntando al MISMO archivo', r.body.created?.length === 1 && r.body.created[0].mediaId === 'lm3_1');


// ▸ 8 — v4.1425: tipo de canal, eliminar un canal archivado y títulos sin «_» final.
console.log('\n▸ 8. Tipo de canal, eliminar y títulos');
r = await call(ctl.createChannel, { user: admin, body: { name: 'Canal de cursos nuevo', mode: 'cursos' } });
check('el canal nace con el tipo elegido', r.body?.channel?.mode === 'cursos');
const borrable = r.body.channel;
r = await call(ctl.createChannel, { user: admin, body: { name: 'Canal sin tipo' } });
check('sin tipo elegido es un canal de capacitaciones', r.body?.channel?.mode === 'videos');
r = await call(ctl.patchChannel, { user: admin, params: { id: borrable.id }, body: { mode: 'videos' } });
check('el tipo se cambia desde Configuración', r.status === 200 && r.body?.channel?.mode === 'videos', JSON.stringify(r.body));
await db.query(`INSERT INTO "MediaChannelCourse" ("channelId", slug, title, kind) VALUES ($1,'c-borrar','C','curso')`, [borrable.id]);
r = await call(ctl.deleteChannel, { user: admin, params: { id: borrable.id } });
check('un canal sin archivar no se elimina', r.status === 409 && r.body?.code === 'CHANNEL_NOT_ARCHIVED');
r = await call(ctl.deleteChannel, { user: other, params: { id: borrable.id } });
check('otro sitio no elimina el canal', r.status === 404);
await call(ctl.patchChannel, { user: admin, params: { id: borrable.id }, body: { status: 'archivado' } });
const mediaAntes = (await db.query('SELECT COUNT(*)::int AS n FROM "Media"')).rows[0].n;
r = await call(ctl.deleteChannel, { user: admin, params: { id: borrable.id } });
const quedan = await db.query('SELECT (SELECT COUNT(*) FROM "MediaChannel" WHERE id = $1)::int AS ch, (SELECT COUNT(*) FROM "MediaChannelCourse" WHERE "channelId" = $1)::int AS co', [borrable.id]);
check('archivado, se elimina con sus referencias', r.status === 200 && quedan.rows[0].ch === 0 && quedan.rows[0].co === 0);
check('eliminar un canal no borra ningún archivo de la Biblioteca', (await db.query('SELECT COUNT(*)::int AS n FROM "Media"')).rows[0].n === mediaAntes);
check('el título de un archivo pierde el «_» final', spec.fileTitle('Módulo 1_.mp4') === 'Módulo 1' && spec.fileTitle('Lección 8.mp4') === 'Lección 8');

// ▸ 9 — v4.1426: un canal de CURSOS vive en /cursos/<slug>.
console.log('\n▸ 9. La dirección /cursos de un canal de cursos');
await db.query(`DROP TABLE IF EXISTS "LearningCourse"`);
await db.query(`CREATE TABLE "LearningCourse" (id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text, slug TEXT UNIQUE NOT NULL, "siteId" TEXT NOT NULL)`);
await db.query(`INSERT INTO "LearningCourse" (slug, "siteId") VALUES ('curso-lms', 'site-4281'), ('curso-ajeno', 'site-otro')`);
r = await call(ctl.patchChannel, { user: admin, params: { id: seeded.id }, body: { mode: 'videos' } });
r = await call(ctl.getPublicChannelsByClub, { query: { clubId: 'site-4281', profileId: 'club-pance' } });
check('un canal de capacitaciones sigue en /capacitaciones/<slug>', r.body.channels?.[0]?.url === `/capacitaciones/${seeded.slug}` && r.body.channels[0].mode === 'videos', JSON.stringify(r.body.channels?.[0]?.url));
r = await call(ctl.patchChannel, { user: admin, params: { id: seeded.id }, body: { mode: 'cursos' } });
check('pasar el canal a «cursos» desde Configuración', r.status === 200 && r.body?.channel?.mode === 'cursos', JSON.stringify(r.body));
r = await call(ctl.getPublicChannelsByClub, { query: { clubId: 'site-4281', profileId: 'club-pance' } });
check('…y su dirección pública pasa a /cursos/<slug>', r.body.channels?.[0]?.url === `/cursos/${seeded.slug}` && r.body.channels[0].base === `/cursos/${seeded.slug}` && r.body.channels[0].mode === 'cursos', JSON.stringify(r.body.channels?.[0]));
r = await call(adm.listChannels, { user: admin });
check('la administración muestra la dirección /cursos', r.body.channels?.find(c => c.id === seeded.id)?.publicUrl === `/cursos/${seeded.slug}`);
r = await call(ctl.resolvePublicPath, { query: { clubId: 'site-4281', slug: seeded.slug } });
check('resolver dice el tipo y la dirección canónica (para redirigir /capacitaciones/…)', r.body.kind === 'channel' && r.body.mode === 'cursos' && r.body.base === `/cursos/${seeded.slug}`, JSON.stringify(r.body));
r = await call(ctl.resolvePublicPath, { query: { clubId: 'site-4281', slug: seeded.slug, sub: curso1.slug } });
check('…también para un curso del canal', r.body.kind === 'course' && r.body.base === `/cursos/${seeded.slug}`);
r = await call(ctl.resolvePublicPath, { query: { clubId: 'site-4281', slug: 'curso-lms' } });
check('un curso del LMS no es un canal (sigue su ficha de siempre)', r.body.kind !== 'channel');
let s9 = await ctl.trainingSeoFor('site-4281', `/cursos/${seeded.slug}/${curso1.slug}`);
check('el <head> de /cursos/<canal>/<curso> se resuelve en el servidor', /Curso 1/.test(s9?.title || ''), JSON.stringify(s9));
check('…y el del canal', (await ctl.trainingSeoFor('site-4281', `/cursos/${seeded.slug}`))?.title?.length > 0);
check('un curso inexistente del canal es un 404 de verdad', (await ctl.trainingSeoFor('site-4281', `/cursos/${seeded.slug}/no-existe`))?.notFound === true);
check('/cursos/<curso del LMS> no lo toca el SEO de canales (null, nunca 404)', (await ctl.trainingSeoFor('site-4281', '/cursos/curso-lms')) === null && (await ctl.trainingSeoFor('site-4281', '/cursos/colecciones/x')) === null && (await ctl.trainingSeoFor('site-4281', '/cursos/curso-lms/aprender')) === null);
r = await call(ctl.patchChannel, { user: admin, params: { id: seeded.id }, body: { slug: 'curso-lms' } });
check('un canal de cursos no puede tomar el slug de un curso del LMS del sitio: 409', r.status === 409 && r.body.code === 'CHANNEL_SLUG_COURSE_CLASH', JSON.stringify(r.body));
r = await call(ctl.patchChannel, { user: admin, params: { id: seeded.id }, body: { slug: 'colecciones' } });
check('…ni «colecciones»', r.status === 409 && r.body.code === 'CHANNEL_SLUG_COURSE_CLASH');
r = await call(ctl.patchChannel, { user: admin, params: { id: seeded.id }, body: { slug: 'curso-ajeno' } });
check('el slug de un curso del LMS de OTRO sitio no choca', r.status === 200 && r.body.channel.slug === 'curso-ajeno', JSON.stringify(r.body));
await call(ctl.patchChannel, { user: admin, params: { id: seeded.id }, body: { slug: seeded.slug } });
r = await call(ctl.createChannel, { user: admin, body: { name: 'Curso LMS', mode: 'cursos' } });
check('crear un canal de cursos con el nombre de un curso del LMS: recibe otra dirección', r.status === 200 && r.body.channel.slug !== 'curso-lms' && /^curso-lms-/.test(r.body.channel.slug), r.body.channel?.slug);
r = await call(ctl.createChannel, { user: { id: 'u3', role: 'club_admin', clubId: 'site-nuevo' }, body: { name: 'Primeros cursos', mode: 'cursos' } });
check('el primer canal de un sitio, si es de cursos, no queda en /cursos/capacitaciones', r.status === 200 && r.body.channel.slug === 'primeros-cursos', r.body.channel?.slug);
r = await call(ctl.patchChannel, { user: admin, params: { id: scratch.id }, body: { slug: 'curso-lms' } });
check('un canal de CAPACITACIONES sí puede usar ese slug (vive en /capacitaciones)', r.status === 200);


// ▸ 10 — v4.1427: portadas de cursos, módulos y lecciones.
console.log('\n▸ 10. Portadas de cursos, módulos y lecciones');
r = await call(ctl.getPublicCourse, { query: { clubId: 'site-4281', channel: seeded.slug, course: curso1.slug } });
const leccion = r.body.items.find(i => i.provider !== 'link') || r.body.items[0];
r = await call(adm.patchItem, { user: admin, params: { id: leccion.id }, body: { thumbUrl: 'https://s3.example/portada-leccion.jpg' } });
check('la portada de una lección se guarda', r.status === 200, JSON.stringify(r.body));
r = await call(ctl.getPublicCourse, { query: { clubId: 'site-4281', channel: seeded.slug, course: curso1.slug } });
check('…y el público la recibe en el contenido del curso', r.body.items.find(i => i.id === leccion.id)?.thumbUrl === 'https://s3.example/portada-leccion.jpg');
r = await call(adm.patchItem, { user: admin, params: { id: leccion.id }, body: { thumbUrl: 'javascript:alert(1)' } });
check('una dirección que no es http(s) no se guarda como portada', (await db.query('SELECT "thumbUrl" FROM "MediaChannelItem" WHERE id = $1', [leccion.id])).rows[0].thumbUrl === null);
r = await call(adm.patchItem, { user: other, params: { id: leccion.id }, body: { thumbUrl: 'https://s3.example/robada.jpg' } });
check('otro sitio no cambia la portada de una lección', r.status === 404 && (await db.query('SELECT "thumbUrl" FROM "MediaChannelItem" WHERE id = $1', [leccion.id])).rows[0].thumbUrl === null);
const mod = (await db.query(`INSERT INTO "MediaChannelCourse" ("channelId", "parentId", slug, title, kind, status) VALUES ($1,$2,'modulo-portada','Módulo con portada','modulo','borrador') RETURNING id`, [seeded.id, curso1.id])).rows[0];
await db.query('UPDATE "MediaChannelItem" SET "moduleId" = $1 WHERE id = $2', [mod.id, leccion.id]);
r = await call(adm.patchCourse, { user: admin, params: { id: mod.id }, body: { coverUrl: 'https://s3.example/portada-modulo.jpg' } });
check('la portada de un módulo se guarda', r.status === 200, JSON.stringify(r.body));
r = await call(ctl.getPublicCourse, { query: { clubId: 'site-4281', channel: seeded.slug, course: curso1.slug } });
check('…y viaja con el módulo en la lectura pública', r.body.modules?.find(m => m.id === mod.id)?.coverUrl === 'https://s3.example/portada-modulo.jpg', JSON.stringify(r.body.modules));
r = await call(adm.patchCourse, { user: admin, params: { id: curso1.id }, body: { coverUrl: 'https://s3.example/portada-curso.jpg' } });
r = await call(ctl.getPublicChannel, { query: { clubId: 'site-4281', channel: seeded.slug } });
check('la portada del curso se ve en la tarjeta del canal', r.body.courses?.find(c => c.slug === curso1.slug)?.coverUrl === 'https://s3.example/portada-curso.jpg');

console.log(`\n${pass} OK, ${fail} fallas`);
await db.pool.end();
process.exit(fail ? 1 : 0);
