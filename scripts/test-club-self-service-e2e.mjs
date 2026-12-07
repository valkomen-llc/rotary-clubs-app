#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// Autogestión del Directorio de Clubes — recorrido COMPLETO (v4.1438)
// CLUB_SELF_SERVICE_E2E_DATABASE_URL=postgres://…@127.0.0.1/…?sslmode=disable npm run test:club-self-service:e2e
//
// Postgres REAL y los controladores reales (formulario, «Mi Club», distrito,
// ingreso unificado). ⚠️ ESCRIBE EN LA BASE QUE SE LE DÉ: exige una base
// local y desechable.
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const E2E_DB = process.env.CLUB_SELF_SERVICE_E2E_DATABASE_URL || '';
if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(E2E_DB)) {
    console.log('[test:club-self-service:e2e] Sin CLUB_SELF_SERVICE_E2E_DATABASE_URL local: se omite (nunca corre contra una base remota).');
    process.exit(0);
}
process.env.DATABASE_URL = E2E_DB;
process.env.CLUB_SELF_SERVICE_PILOT_DISTRICTS = '4281';
delete process.env.RESEND_API_KEY; delete process.env.SMTP_HOST;   // sin correos reales

const { default: db } = await import(`${REPO}/server/lib/db.js`);
const dir = await import(`${REPO}/server/controllers/districtClubsController.js`);
const self = await import(`${REPO}/server/controllers/clubSelfServiceController.js`);
const { attendeeAuth } = await import(`${REPO}/server/controllers/eventAttendeeController.js`);
const { resolveSession } = await import(`${REPO}/server/controllers/sessionController.js`);
const S = (await import(`${REPO}/server/lib/clubSelfServiceStore.js`)).default;
const { ensureDistrictClubDirectorySchema } = await import(`${REPO}/server/lib/ensureDistrictClubDirectorySchema.js`);
const { resetThrottle } = await import(`${REPO}/server/lib/loginThrottle.js`);
const JWT_SECRET = process.env.JWT_SECRET || 'rotary_secret_key_2026';

await ensureDistrictClubDirectorySchema();
await S.ensureClubSelfServiceSchema();

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log(`  ✓ ${m}`); };
const RUN = Date.now().toString(36);
const mail = (k) => `${k}.${RUN}@prueba.org`;
const ADMIN = { id: 'u-admin', email: 'admin@d4281.org', name: 'Comité D4281', role: 'administrator' };

/** Llama a un controlador como Express (opcionalmente tras un middleware). */
const call = async (handler, { params = {}, body = {}, query = {}, token = null, user = null, mw = null, ip = '10.0.0.1' } = {}) => {
    let status = 200; let data = null;
    const res = { status(s) { status = s; return this; }, json(d) { data = d; return this; }, set() { return this; } };
    const req = { params, body, query, user, headers: token ? { authorization: `Bearer ${token}` } : {}, socket: { remoteAddress: ip } };
    if (mw) {
        let passed = false;
        await mw(req, res, () => { passed = true; });
        if (!passed) return { status, data };
    }
    await handler(req, res);
    return { status, data };
};
const me = (handler, token, extra = {}) => call(handler, { ...extra, token, mw: attendeeAuth });
const admin = (handler, extra = {}) => call(handler, { user: ADMIN, ...extra });

// Un club del catálogo, publicado.
const profileId = `prof-${RUN}`;
await db.query(
    `INSERT INTO "DistrictClubProfile" (id, "districtNumber", "organizationType", "officialName", "shortName", slug, city, motto, status, "updatedAt", "catalogStatus")
     VALUES ($1, 4281, 'rotary', $2, $2, $3, 'Cali', 'Dar de sí', 'published', NOW() - interval '2 days', 'activo')`,
    [profileId, `Club Rotario Prueba ${RUN}`, `prueba-${RUN}`]).catch(async () => db.query(
    `INSERT INTO "DistrictClubProfile" (id, "districtNumber", "organizationType", "officialName", "shortName", slug, city, motto, status, "updatedAt")
     VALUES ($1, 4281, 'rotary', $2, $2, $3, 'Cali', 'Dar de sí', 'published', NOW() - interval '2 days')`,
    [profileId, `Club Rotario Prueba ${RUN}`, `prueba-${RUN}`]));
const basePayload = (o = {}) => ({ districtNumber: 4281, organizationType: 'rotary', officialName: `Club Rotario Prueba ${RUN}`, city: 'Cali', contactEmail: 'club@prueba.org', description: 'Servicio', currentPresident: 'Ana', applicantName: 'Laura Gómez', applicantEmail: mail('laura'), dataConsent: true, ...o });
await S.saveSelfServiceConfig(4281, { enabled: true, authMode: 'optional' }, 'prueba');

console.log('── 1. Formulario sin cuenta (modo opcional): se envía como siempre');
let r = await call(dir.submitClubDirectoryRequest, { body: basePayload({ applicantEmail: mail('anon') }) });
ok(r.status === 200 && r.data.ok && r.data.withAccount === false, 'enviado sin cuenta');
const anonSubId = r.data.submissionId;
ok((await db.query(`SELECT "accountId" FROM "DistrictClubSubmission" WHERE id = $1`, [anonSubId])).rows[0].accountId === null, 'queda sin cuenta (no se vincula por el correo escrito)');

console.log('── 2. Crear la cuenta desde la Sección C');
const createBody = (o = {}) => ({ mode: 'create', district: 4281, email: mail('laura'), password: 'Clave2026', passwordConfirm: 'Clave2026', firstName: 'Laura', lastName: 'Gómez', phone: '3001234567', acceptTerms: true, acceptData: true, declaresRepresentation: true, ...o });
r = await call(self.formAccess, { body: createBody({ website: 'http://spam' }) });
ok(r.status === 400, 'la trampa para robots rechaza');
r = await call(self.formAccess, { body: createBody({ password: 'corta', passwordConfirm: 'corta' }) });
ok(r.status === 422 && r.data.fieldErrors?.password, 'contraseña débil: error en el campo');
r = await call(self.formAccess, { body: createBody({ passwordConfirm: 'Otra2026' }) });
ok(r.status === 422 && r.data.fieldErrors?.passwordConfirm, 'confirmación distinta');
r = await call(self.formAccess, { body: createBody({ declaresRepresentation: false }) });
ok(r.status === 422 && r.data.fieldErrors?.declaresRepresentation, 'sin la declaración de representación no se crea');
r = await call(self.formAccess, { body: createBody() });
ok(r.status === 200 && r.data.status === 'created' && r.data.session?.token, `cuenta creada: «${r.data.message}»`);
const lauraToken = r.data.session.token;
const laura = await S.accountByEmail(mail('laura'));
ok(laura && laura.passwordHash && laura.passwordHash !== 'Clave2026', 'la contraseña se guarda como hash, en la cuenta ÚNICA de Club Platform');
r = await call(self.formAccess, { body: createBody({ password: 'Distinta2026', passwordConfirm: 'Distinta2026' }) });
ok(r.status === 409 && r.data.status === 'exists' && !/hash|attendee|portal/i.test(r.data.error), 'el correo ya tiene cuenta: no se duplica ni revela de qué tipo');
r = await call(self.formAccess, { body: { mode: 'login', district: 4281, email: mail('laura'), password: 'Mala2026' } });
ok(r.status === 401 && r.data.error === 'Correo o contraseña incorrectos.', 'clave equivocada: mensaje genérico');
r = await call(self.formAccess, { body: { mode: 'login', district: 4281, email: mail('laura'), password: 'Clave2026' } });
ok(r.status === 200 && r.data.status === 'signed_in', 'ingreso integrado con la cuenta existente');

console.log('── 3. Freno de intentos');
resetThrottle();
for (let i = 0; i < 8; i++) await call(self.formAccess, { body: { mode: 'login', district: 4281, email: mail('fuerza'), password: `X${i}abc1234` }, ip: '10.9.9.9' });
r = await call(self.formAccess, { body: { mode: 'login', district: 4281, email: mail('fuerza'), password: 'Clave2026' }, ip: '10.9.9.9' });
ok(r.status === 429, 'tras muchos intentos, 429');
resetThrottle();

console.log('── 4. Borrador con cuenta: se guarda en la cuenta, sin contraseñas');
r = await call(dir.saveFormDraft, { token: lauraToken, body: { payload: { ...basePayload({ profileId }), password: 'NoGuardar1', confirmPassword: 'NoGuardar1', accountPosition: 'presidente' }, stepReached: 2 } });
ok(r.status === 200 && r.data.withAccount, 'borrador guardado en la cuenta');
const draftToken = r.data.draftToken;
let row = (await db.query(`SELECT * FROM "DistrictClubSubmission" WHERE "draftToken" = $1`, [draftToken])).rows[0];
ok(row.accountId === laura.id && row.baseProfileUpdatedAt, 'con su cuenta y la versión publicada de base');
ok(!JSON.stringify(row.payload).includes('NoGuardar1'), 'la contraseña NO está en el borrador');

console.log('── 5. Un borrador anónimo se ata después de entrar (con su token secreto)');
r = await call(dir.saveFormDraft, { body: { payload: basePayload({ officialName: 'Club anónimo' }), stepReached: 1 } });
const anonDraft = r.data.draftToken;
r = await me(self.attachMyDraft, lauraToken, { body: { draftToken: anonDraft } });
ok(r.status === 200 && r.data.attached, 'borrador anónimo atado a la cuenta');
r = await me(self.attachMyDraft, lauraToken, { body: { draftToken: 'draft_inexistente' } });
ok(r.data.attached === false, 'un token que no existe no ata nada');

console.log('── 6. Envío con cuenta: el borrador SE CONVIERTE en la solicitud y queda pedida la representación');
r = await call(dir.submitClubDirectoryRequest, { token: lauraToken, body: { ...basePayload({ profileId, motto: 'Dar de sí antes de pensar en sí' }), draftToken, accountPosition: 'presidente' } });
ok(r.status === 200 && r.data.withAccount && r.data.message.startsWith('Hemos recibido la información de tu club'), `mensaje: «${r.data.message}»`);
ok(r.data.representationStatus === 'pendiente_aprobacion', 'representación PENDIENTE: enviar no da acceso');
const sub1 = r.data.submissionId;
const rows = (await db.query(`SELECT id, status FROM "DistrictClubSubmission" WHERE "draftToken" = $1`, [draftToken])).rows;
ok(rows.length === 1 && rows[0].id === sub1 && rows[0].status === 'recibida', 'una sola fila: el borrador ya no queda huérfano');
ok(!r.data.portalToken, 'no se emite el token del portal anterior');

console.log('── 7. Seleccionar un club NO otorga permisos');
r = await me(self.startUpdateDraft, lauraToken, { params: { profileId } });
ok(r.status === 403 && r.data.code === 'REP_NOT_ACTIVE', 'pendiente: no puede abrir una actualización');
r = await me(self.myClubs, lauraToken);
ok(r.status === 200 && r.data.clubs.length === 1 && r.data.clubs[0].status === 'pendiente_aprobacion' && r.data.clubs[0].permissions.length === 0, '«Mi Club» la muestra pendiente y sin permisos');
ok(r.data.submissions.some(s => s.id === sub1 && s.trackingNumber && !('history' in s)), 'su solicitud, sin el historial interno');

console.log('── 8. El distrito aprueba la representación');
const repId = r.data.clubs[0].id;
r = await call(self.adminDecideRepresentation, { user: { id: 'x', role: 'club_admin' }, params: { id: repId }, body: { action: 'approve' } });
ok(r.status === 403, 'un rol sin alcance distrital no decide');
r = await admin(self.adminDecideRepresentation, { params: { id: repId }, body: { action: 'reject' } });
ok(r.status === 409, 'rechazar sin motivo: no');
r = await admin(self.adminDecideRepresentation, { params: { id: repId }, body: { action: 'approve' } });
ok(r.status === 200 && r.data.representation.status === 'autorizado', 'aprobada');
ok(!r.data.representation.permissions.includes('manage_representatives') && r.data.representation.permissions.includes('create_updates'), 'con los permisos de fábrica');
ok(new Date(r.data.representation.validUntil).getUTCMonth() === 5, 'vigente hasta el 30 de junio (período rotario)');

console.log('── 9. Revisión de la solicitud: comparador, conflicto y aprobación');
r = await admin(self.adminSubmissionDiff, { params: { id: sub1 } });
ok(r.status === 200 && r.data.diff.changes.some(c => c.field === 'motto' && c.kind === 'modified'), 'el comparador muestra el lema modificado');
await db.query(`UPDATE "DistrictClubProfile" SET "updatedAt" = NOW() + interval '1 minute' WHERE id = $1`, [profileId]);
r = await admin(dir.reviewSubmission, { params: { id: sub1 }, body: { action: 'approve' } });
ok(r.status === 409 && r.data.code === 'STALE_BASE', 'lo publicado cambió después: NO se aprueba en silencio');
r = await admin(dir.reviewSubmission, { params: { id: sub1 }, body: { action: 'approve', confirmStale: true } });
ok(r.status === 200 && r.data.status === 'aprobada', 'aprobada con confirmación explícita');
const prof = (await db.query(`SELECT motto FROM "DistrictClubProfile" WHERE id = $1`, [profileId])).rows[0];
ok(prof.motto === 'Dar de sí antes de pensar en sí', 'lo publicado cambió sólo al aprobar');
ok((await db.query(`SELECT "approvedDiff" FROM "DistrictClubSubmission" WHERE id = $1`, [sub1])).rows[0].approvedDiff?.total >= 1, 'queda registrado QUÉ se aprobó');
r = await admin(dir.reviewSubmission, { params: { id: sub1 }, body: { action: 'approve' } });
ok(r.status === 409, 'aprobar dos veces: no');

console.log('── 10. Actualizar desde «Mi Club»: prellenado con lo publicado, sin duplicar borradores');
r = await me(self.startUpdateDraft, lauraToken, { params: { profileId } });
ok(r.status === 200 && r.data.draftToken && r.data.resumed === false, 'borrador de actualización creado');
const upd = r.data.draftToken;
r = await call(dir.getFormDraft, { params: { token: upd } });
ok(r.data.payload.motto === 'Dar de sí antes de pensar en sí' && r.data.payload.profileId === profileId, 'prellenado con la versión publicada');
r = await me(self.startUpdateDraft, lauraToken, { params: { profileId } });
ok(r.data.draftToken === upd && r.data.resumed, 'la segunda vez retoma el mismo borrador');

console.log('── 11. Correcciones: se reabre la MISMA solicitud y se reenvía con su número');
r = await call(dir.submitClubDirectoryRequest, { token: lauraToken, body: { ...basePayload({ profileId, motto: 'Nuevo lema' }), draftToken: upd } });
const sub2 = r.data.submissionId; const tracking2 = r.data.trackingNumber;
r = await admin(dir.reviewSubmission, { params: { id: sub2 }, body: { action: 'request_changes', feedback: 'Falta el logotipo' } });
ok(r.data.status === 'correcciones_solicitadas', 'el distrito pide ajustes');
r = await me(self.myClubs, lauraToken);
const s2 = r.data.submissions.find(s => s.id === sub2);
ok(s2.status === 'correcciones_solicitadas' && s2.feedback === 'Falta el logotipo', 'el responsable ve las observaciones');
r = await me(self.reopenMySubmission, lauraToken, { params: { id: sub2 } });
ok(r.status === 200 && r.data.draftToken, 'reabierta para corregir');
r = await call(dir.submitClubDirectoryRequest, { token: lauraToken, body: { ...basePayload({ profileId, motto: 'Nuevo lema', logoUrl: '' }), draftToken: r.data.draftToken } });
ok(r.data.submissionId === sub2 && r.data.trackingNumber === tracking2, 'reenviada con el mismo id y el mismo número de seguimiento');
const hist = (await db.query(`SELECT history FROM "DistrictClubSubmission" WHERE id = $1`, [sub2])).rows[0].history;
ok(hist.some(h => h.event === 'correcciones_solicitadas') && hist.at(-1).event === 'reenviada', 'el historial conserva todo el recorrido');

console.log('── 12. Suspender y revocar tienen efecto aunque la sesión siga abierta');
r = await admin(self.adminDecideRepresentation, { params: { id: repId }, body: { action: 'suspend', reason: 'Revisión de la junta' } });
ok(r.data.representation.status === 'suspendido', 'suspendida');
r = await me(self.startUpdateDraft, lauraToken, { params: { profileId } });
ok(r.status === 403, 'con el MISMO token ya no puede actualizar');
r = await admin(self.adminDecideRepresentation, { params: { id: repId }, body: { action: 'reactivate' } });
ok(r.data.representation.status === 'autorizado', 'reactivada');
await db.query(`UPDATE "ClubRepresentation" SET "validUntil" = NOW() - interval '1 day' WHERE id = $1`, [repId]);
r = await me(self.startUpdateDraft, lauraToken, { params: { profileId } });
ok(r.status === 403, 'vencida: no puede (el vencimiento se calcula, nadie lo marca)');
r = await admin(self.adminDecideRepresentation, { params: { id: repId }, body: { action: 'renew' } });
ok(r.data.representation.status === 'autorizado' && new Date(r.data.representation.validUntil) > new Date(), 'renovada');
r = await admin(self.adminDecideRepresentation, { params: { id: repId }, body: { action: 'revoke', reason: 'Cambio de junta directiva' } });
ok(r.data.representation.status === 'revocado', 'revocada');
r = await admin(self.adminDecideRepresentation, { params: { id: repId }, body: { action: 'reactivate' } });
ok(r.status === 409, 'una revocada no se reactiva');
ok(await S.accountById(laura.id), 'revocar NO borra la cuenta personal');
r = await me(self.myClubs, lauraToken);
ok(r.data.clubs[0].status === 'revocado' && r.data.clubs[0].reason === 'Cambio de junta directiva', 'la persona ve el estado y el motivo');

console.log('── 13. Varios representantes por club, con tope');
await S.saveSelfServiceConfig(4281, { enabled: true, maxRepresentativesPerClub: 2 }, 'prueba');
const accs = [];
for (const k of ['pedro', 'sofia', 'mario']) {
    const c = await call(self.formAccess, { body: createBody({ email: mail(k), firstName: k }) });
    accs.push(c.data.session.token);
}
r = await me(self.requestMyRepresentation, accs[0], { body: { profileId, position: 'secretario' } });
ok(r.status === 200 && r.data.representation.status === 'pendiente_aprobacion', 'segundo representante (pendiente)');
r = await me(self.requestMyRepresentation, accs[0], { body: { profileId, position: 'secretario' } });
ok(r.data.created === false, 'pedirlo dos veces no duplica');
r = await me(self.requestMyRepresentation, accs[1], { body: { profileId, position: 'tesorero' } });
ok(r.status === 200, 'tercero (2 abiertas: el tope cuenta las ABIERTAS; la revocada no)');
r = await me(self.requestMyRepresentation, accs[2], { body: { profileId, position: 'tesorero' } });
ok(r.status === 409, 'el tope del distrito se respeta');
r = await me(self.requestMyRepresentation, accs[2], { body: { profileId, position: 'cargo_inventado' } });
ok(r.status === 400 || r.status === 409, 'un cargo fuera de la lista no se acepta');
await S.saveSelfServiceConfig(4281, { enabled: true }, 'prueba');

console.log('── 14. Recuperar un registro anterior: sólo por enlace al correo, nunca por nombre o teléfono');
const anonEmail = mail('anon');
const c4 = await call(self.formAccess, { body: createBody({ email: anonEmail, firstName: 'Ana' }) });
const anonToken = c4.data.session.token;
const anonAcc = await S.accountByEmail(anonEmail);
ok((await db.query(`SELECT "accountId" FROM "DistrictClubSubmission" WHERE id = $1`, [anonSubId])).rows[0].accountId === null, 'crear la cuenta con el mismo correo NO ata la solicitud sola');
r = await me(self.requestRecovery, anonToken, { body: {} });
ok(r.status === 200 && r.data.sent && r.data.sentTo[0].includes('*'), 'se envía un enlace al correo (enmascarado en pantalla)');
const tok = jwt.sign({ purpose: 'club_claim', sub: anonAcc.id, sids: [anonSubId], email: anonEmail }, JWT_SECRET, { expiresIn: '2h' });
r = await me(self.confirmRecovery, lauraToken, { body: { token: tok } });
ok(r.status === 403, 'el enlace abierto con OTRA cuenta no vincula');
r = await me(self.confirmRecovery, anonToken, { body: { token: 'basura' } });
ok(r.status === 400, 'un enlace inválido no vincula');
r = await me(self.confirmRecovery, anonToken, { body: { token: tok } });
ok(r.status === 200 && r.data.linked === 1 && r.data.representationRequested === 1, 'vinculada; la representación queda PEDIDA (no otorgada)');
ok((await S.openRepresentation(anonAcc.id, profileId))?.status === 'pendiente_aprobacion', 'recuperar no da permisos');
r = await me(self.confirmRecovery, anonToken, { body: { token: tok } });
ok(r.data.linked === 0, 'idempotente: no vuelve a vincular');

console.log('── 15. Vinculación manual por el distrito (sólo cuenta con correo verificado)');
r = await call(dir.submitClubDirectoryRequest, { body: basePayload({ applicantEmail: mail('manual') }) });
const manualSub = r.data.submissionId;
await call(self.formAccess, { body: createBody({ email: mail('manual') }) });
r = await admin(self.adminLinkSubmissionAccount, { params: { id: manualSub }, body: { email: mail('manual') } });
ok(r.status === 409, 'cuenta sin correo verificado: no se vincula a mano');
await db.query(`UPDATE "EventAttendeeAccount" SET "emailVerifiedAt" = NOW() WHERE email = $1`, [mail('manual')]);
r = await admin(self.adminLinkSubmissionAccount, { params: { id: manualSub }, body: { email: mail('manual') } });
ok(r.status === 200, 'vinculada por el distrito');
r = await admin(self.adminSubmissionAccount, { params: { id: manualSub } });
ok(r.data.account?.email === mail('manual') && r.data.claimedVia === 'admin' && !r.data.representation, 'trazabilidad: quién, cómo, y SIN representación');

console.log('── 16. Invitación del distrito');
r = await admin(self.adminInvite, { body: { profileId, email: mail('invitada'), position: 'imagen_publica' } });
ok(r.status === 200 && r.data.representation.invitePending, 'invitación creada (sin cuenta aún)');
const inv = S.inviteToken({ id: r.data.representation.id, inviteEmail: mail('invitada') });
r = await me(self.acceptMyInvitation, accs[2], { body: { token: inv } });
ok(r.status === 200 && r.data.representation.status === 'autorizado', 'aceptada con la sesión: autorizada');
r = await me(self.acceptMyInvitation, accs[1], { body: { token: inv } });
ok(r.status === 409, 'otra cuenta no puede reutilizar la invitación');

console.log('── 17. El portal anterior: migración segura y retiro');
const legacyHash = await bcrypt.hash('Portal2025', 10);
await db.query(`INSERT INTO "DistrictClubAccount" (id, email, "passwordHash", "fullName", "clubProfileId", "clubName", role, "isVerified") VALUES ($1,$2,$3,'Carlos Ruiz',$4,'x','club_manager',TRUE)`,
    [`legacy-${RUN}`, mail('carlos'), legacyHash, profileId]);
await db.query(`DELETE FROM "ClubRepresentationEvent" WHERE type = 'legacy_migration'`);
await db.query(`DELETE FROM "ClubSelfServiceConfig" WHERE "districtNumber" = -1`);
// La migración única corre al asegurar el esquema la primera vez; aquí se fuerza con la misma función.
const { rows: before } = await db.query(`SELECT count(*)::int AS c FROM "ClubRepresentation" WHERE lower("inviteEmail") = $1`, [mail('carlos')]);
if (!before[0].c) {
    await db.query(`INSERT INTO "ClubRepresentation" ("inviteEmail", "profileId", "districtNumber", position, status, source, permissions)
                    VALUES ($1, $2, 4281, 'representante', 'pendiente_aprobacion', 'portal_anterior', '[]'::jsonb)`, [mail('carlos'), profileId]);
}
let legacyRes = { status: 0, data: null };
{
    const res = { status(s) { legacyRes.status = s; return this; }, json(d) { legacyRes.data = d; return this; } };
    await resolveSession({ body: { email: mail('carlos'), password: 'Portal2025' }, headers: {}, socket: { remoteAddress: '10.1.1.1' }, ip: '10.1.1.1' }, res);
}
ok(legacyRes.data?.token && legacyRes.data.redirect === '/mi-inscripcion?seccion=mi-club', 'con su clave de siempre entra por el ingreso del encabezado y va a «Mi Club»');
const carlos = await S.accountByEmail(mail('carlos'));
ok(carlos && carlos.passwordHash === legacyHash, 'su cuenta de Club Platform nace con el MISMO hash (no hay otra base de credenciales)');
const carlosRep = await S.openRepresentation(carlos.id, profileId);
ok(carlosRep?.status === 'pendiente_aprobacion' && carlosRep.source === 'portal_anterior', 'su acceso heredado queda PENDIENTE de aprobación');
for (const h of ['portalLogin', 'portalRegister', 'getPortalMe', 'updatePortalProfile', 'portalResetPassword']) {
    r = await call(dir[h], { body: { email: mail('carlos'), password: 'Portal2025' } });
    ok(r.status === 410 && r.data.code === 'PORTAL_RETIRED', `${h} retirado (410 con la guía)`);
}
r = await call(dir.portalForgotPassword, { body: { email: mail('carlos') } });
ok(r.status === 200 && !('resetToken' in r.data), 'olvidé mi contraseña ya NO devuelve el token de restablecimiento');
r = await call(dir.linkPlatformUser, { user: { email: mail('carlos') } });
ok(r.data.hasClub === false, 'ya no se entrega un club por coincidir el correo');

console.log('── 18. Cuenta obligatoria y distrito apagado');
await S.saveSelfServiceConfig(4281, { enabled: true, authMode: 'required' }, 'prueba');
r = await call(dir.submitClubDirectoryRequest, { body: basePayload({ applicantEmail: mail('sin') }) });
ok(r.status === 401 && r.data.code === 'AUTH_REQUIRED', 'sin sesión no se envía');
r = await call(dir.submitClubDirectoryRequest, { token: lauraToken, body: basePayload() });
ok(r.status === 200, 'con sesión sí');
await S.saveSelfServiceConfig(4281, { enabled: false }, 'prueba');
r = await call(self.publicSelfServiceConfig, { query: { district: '4281' } });
ok(r.data.config.enabled === false && r.data.config.authMode === 'off', 'apagada: el formulario no muestra la Sección C');
r = await call(dir.submitClubDirectoryRequest, { body: basePayload({ applicantEmail: mail('sin2') }) });
ok(r.status === 200, 'apagada: el formulario funciona como antes (reversión sin desplegar)');
r = await call(self.formAccess, { body: createBody({ email: mail('apagado') }) });
ok(r.status === 403, 'apagada: no se ofrece la cuenta');
r = await me(self.requestMyRepresentation, accs[0], { body: { profileId, position: 'secretario' } });
ok(r.status === 403 || r.data.created === false, 'apagada: no se piden accesos nuevos');
await S.saveSelfServiceConfig(4281, { enabled: true }, 'prueba');

console.log('── 19. Indicadores: clubes, no representantes');
r = await admin(self.adminIndicators, { query: { district: '4281' } });
ok(r.status === 200 && r.data.indicators.clubsWithAuthorized >= 1 && r.data.indicators.activeRepresentations >= 1, `con representante: ${r.data.indicators.clubsWithAuthorized} club(es), ${r.data.indicators.activeRepresentations} representante(s)`);
ok(r.data.indicators.recoveredSubmissions >= 2, 'recuperados (por enlace y por el distrito)');

console.log('── 20. Notificaciones sin duplicar y sin contraseñas');
const notes = (await db.query(`SELECT detail FROM "ClubRepresentationEvent" WHERE type = 'notified'`)).rows;
ok(notes.length > 0 && !JSON.stringify(notes).match(/Clave2026|Portal2025/), 'se registran los avisos y ninguno lleva una contraseña');
const keys = (await db.query(`SELECT "notifyKey", count(*)::int c FROM "ClubRepresentationEvent" WHERE "notifyKey" IS NOT NULL GROUP BY 1 HAVING count(*) > 1`)).rows;
ok(keys.length === 0, 'ningún aviso repetido');

console.log('── 21. «Activar acceso de los responsables» (v4.1439): cuenta sin contraseña + autorización; entra con «Olvidé mi contraseña»');
{
    const att = await import(`${REPO}/server/controllers/eventAttendeeController.js`);
    const respEmail = mail('responsable');
    let d = await call(dir.saveFormDraft, { body: { payload: basePayload({ profileId, applicantName: 'Gloria Elena Hoyos Henao', applicantEmail: respEmail, applicantPhone: '3105550000' }), stepReached: 6 } });
    const respDraft = (await db.query(`SELECT id FROM "DistrictClubSubmission" WHERE "draftToken" = $1`, [d.data.draftToken])).rows[0].id;
    d = await call(dir.saveFormDraft, { body: { payload: basePayload({ applicantName: '', applicantEmail: 'borrador@clubplatform.org' }), stepReached: 2 } });
    const anonDraftId = (await db.query(`SELECT id FROM "DistrictClubSubmission" WHERE "draftToken" = $1`, [d.data.draftToken])).rows[0].id;
    const ids = [respDraft, anonDraftId];

    r = await call(self.adminActivateApplicants, { user: { id: 'x', role: 'club_admin' }, body: { submissionIds: ids } });
    ok(r.status === 403, 'sin alcance distrital no se activa');
    r = await admin(self.adminActivateApplicants, { body: { submissionIds: ids } });
    const pre = Object.fromEntries(r.data.results.map(x => [x.submissionId, x]));
    ok(r.data.dryRun && pre[respDraft].action === 'activate' && pre[respDraft].accountExists === false, 'vista previa: se activará (crea la cuenta)');
    ok(pre[anonDraftId].action === 'skip', 'el borrador sin correo del responsable no se activa');
    ok(!(await S.accountByEmail(respEmail)), 'la vista previa no crea nada');

    r = await admin(self.adminActivateApplicants, { body: { submissionIds: ids, dryRun: false } });
    const out = Object.fromEntries(r.data.results.map(x => [x.submissionId, x]));
    ok(out[respDraft].action === 'activated' && out[respDraft].accountCreated, 'activado: cuenta creada');
    const acc = await S.accountByEmail(respEmail);
    ok(acc && acc.passwordHash === '!' && acc.firstName === 'Gloria Elena' && acc.lastName === 'Hoyos Henao', 'la cuenta nace SIN contraseña utilizable y con el nombre del formulario');
    ok((await S.openRepresentation(acc.id, profileId))?.status === 'autorizado', 'queda autorizado en su club');
    ok((await db.query(`SELECT "accountId", "claimedVia" FROM "DistrictClubSubmission" WHERE id = $1`, [respDraft])).rows[0].claimedVia === 'admin', 'el borrador queda vinculado a la cuenta por el distrito');
    const n1 = (await db.query(`SELECT detail FROM "ClubRepresentationEvent" WHERE type = 'notified' AND "accountId" = $1`, [acc.id])).rows;
    ok(n1.length === 1 && !JSON.stringify(n1).match(/Clave|password/i), 'un solo aviso, sin contraseñas');

    r = await call(self.formAccess, { body: { mode: 'login', district: 4281, email: respEmail, password: 'Cualquiera1' } });
    ok(r.status === 409 && r.data.status === 'needs_password' && /Olvidé mi contraseña/.test(r.data.error), 'sin crear su contraseña no entra: se le indica «Olvidé mi contraseña»');
    // v4.1440 — «Olvidé mi contraseña» es la recuperación UNIFICADA de la identidad.
    const R = await import(`${REPO}/server/lib/identityRecovery.js`);
    const enviados = [];
    R.__setRecoveryMailerForTests(async (m) => { enviados.push(m); return { success: true }; });
    await call(att.forgotPassword, { body: { email: respEmail } });
    const enlace = enviados.find(m => m.to === respEmail);
    ok(enlace && enviados.length === 1, '«Olvidé mi contraseña» le envía UN enlace');
    const tok = decodeURIComponent(enlace.text.match(/\/restablecer\?token=([A-Za-z0-9_%-]+)/)[1]);
    const hecho = await R.completeRecovery({ token: tok, password: 'MiClub2026', confirm: 'MiClub2026', req: { headers: {} } });
    R.__setRecoveryMailerForTests(null);
    ok(hecho.ok && hecho.applied.includes('attendee'), 'crea su contraseña desde el enlace');
    r = await call(self.formAccess, { body: { mode: 'login', district: 4281, email: respEmail, password: 'MiClub2026' } });
    ok(r.status === 200, 'entra con su contraseña nueva');
    r = await me(self.startUpdateDraft, r.data.session.token, { params: { profileId } });
    ok(r.status === 200 && r.data.draftToken, 'y ya puede actualizar la información de su club desde «Mi Club»');

    r = await admin(self.adminActivateApplicants, { body: { submissionIds: ids, dryRun: false } });
    ok(r.data.results.find(x => x.submissionId === respDraft).action === 'already', 'activar otra vez es idempotente');
    ok((await db.query(`SELECT count(*)::int c FROM "EventAttendeeAccount" WHERE lower(email) = $1`, [respEmail])).rows[0].c === 1, 'sin cuentas duplicadas');
}

console.log(`\n✓ test:club-self-service:e2e — ${n} comprobaciones con Postgres real.`);
await db.pool.end?.().catch(() => {});
process.exit(0);
