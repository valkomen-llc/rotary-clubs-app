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
await db.query(`CREATE TABLE "MediaFolder" (id TEXT PRIMARY KEY, name TEXT, "clubId" TEXT, "createdAt" TIMESTAMPTZ DEFAULT NOW())`);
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

console.log(`\n${pass} OK, ${fail} fallas`);
await db.pool.end();
process.exit(fail ? 1 : 0);
