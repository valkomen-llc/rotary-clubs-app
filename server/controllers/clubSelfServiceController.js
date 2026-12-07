// ════════════════════════════════════════════════════════════════════════════
// Autogestión del Directorio de Clubes — controlador (v4.1438)
//
// Tres puertas:
//   1. Formulario público (/clubes/registro): sección C «Cuenta de acceso y
//      autogestión» — crear cuenta o entrar SIN salir del formulario.
//   2. «Mi Club» en el panel personal (/mi-inscripcion?seccion=mi-club):
//      representaciones, borradores, solicitudes, recuperación, invitaciones.
//   3. El distrito (Rotary en Acción y Directorio de Clubes): representantes,
//      comparador, vinculación manual, configuración e indicadores.
//
// La identidad es la cuenta de participante (`EventAttendeeAccount`); el ingreso
// reutiliza `resolveParticipantAccess` / `authenticateAttendee` y el freno de
// intentos del ingreso unificado. Cada operación sobre un club se autoriza EN
// EL SERVIDOR con la representación vigente de ESA cuenta sobre ESE club.
// ════════════════════════════════════════════════════════════════════════════

import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import db from '../lib/db.js';
import { ensureDistrictClubDirectorySchema } from '../lib/ensureDistrictClubDirectorySchema.js';
import {
    resolveParticipantAccess, issueAttendeeSession, authenticateAttendee, linkAttendeeAccountTo,
    auditLogin, ATTENDEE_AUDIENCE, ensurePendingAccountFor,
} from './eventAttendeeController.js';
import { authenticatePlatform } from './authController.js';
import { authenticatePortal } from './projectFairPortalController.js';
import { checkLogin, recordFailure, recordSuccess } from '../lib/loginThrottle.js';
import { catalogScopeFor } from './clubCatalogController.js';
import { catalogForForms } from '../lib/clubCatalog.js';
import { publicClubShape } from '../lib/clubCatalogSpec.js';
import S from '../lib/clubSelfServiceStore.js';
import {
    REP_PERMISSIONS, canRep, effectiveStatus, ownerSubmissionView, positionLabel, diffClubVersions,
    staleBase, selfServiceIndicators, maskEmail, safeReturnPath, REP_ACTIONS, positionsFor,
} from '../lib/clubRepresentationSpec.js';

console.log('[clubSelfServiceController] v4.1439.0 cargado — «Activar acceso de los responsables»: el distrito crea la cuenta y autoriza en un paso a quien ya diligenció el formulario; la persona entra con «Olvidé mi contraseña».');
console.log('[clubSelfServiceController] v4.1438.0 — autogestión del Directorio de Clubes: cuenta de Club Platform en el formulario, representantes autorizados por el distrito, «Mi Club» en el panel personal, comparador de versiones y recuperación segura de registros anteriores.');

const JWT_SECRET = process.env.JWT_SECRET || 'rotary_secret_key_2026';

const fail = (res, e) => {
    const status = e?.status || 500;
    if (status >= 500) console.error('[club-self-service]', e);
    res.status(status).json({ error: e?.message || 'No pudimos completar la operación.', code: e?.code || undefined });
};
const err = (message, status = 400, code) => Object.assign(new Error(message), { status, code });
const clean = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || ''));
const clientIp = (req) => String((req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '').slice(0, 60);
const originOf = (req) => req.headers?.origin || null;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── Identidad opcional (formulario público) ─────────────────────────────────

/**
 * La cuenta de participante que trae la petición, o null. Nunca lanza: un
 * token vencido no puede romper el formulario público, sólo lo deja anónimo.
 * La cuenta se LEE de la base (una suspendida no cuenta).
 */
export async function optionalAccount(req) {
    const raw = String(req.headers?.authorization || '').split(' ')[1];
    if (!raw) return null;
    try {
        const p = jwt.verify(raw, JWT_SECRET, { audience: ATTENDEE_AUDIENCE });
        const a = await S.accountById(p.sub);
        if (!a || a.status === 'suspended') return null;
        return a;
    } catch { return null; }
}

// ── Freno por IP de las altas desde el formulario (además del del ingreso) ──
const accessHits = new Map();
const accessAllowed = (ip, now = Date.now()) => {
    for (const [k, v] of accessHits) if (now - v.first > 15 * 60 * 1000) accessHits.delete(k);
    if (accessHits.size > 5000) accessHits.clear();
    const e = accessHits.get(ip);
    if (!e) { accessHits.set(ip, { first: now, count: 1 }); return true; }
    e.count += 1;
    return e.count <= 20;
};

const districtOf = (req) => {
    const n = Number(req.query?.district || req.body?.districtNumber || req.body?.district);
    return Number.isInteger(n) && n > 0 ? n : null;
};

// ════════════════════════════════════════════════════════════════════════════
// 1. FORMULARIO PÚBLICO
// ════════════════════════════════════════════════════════════════════════════

// GET /api/district-clubs/self-service/config?district=N
export const publicSelfServiceConfig = async (req, res) => {
    try {
        const { config, districtNumber } = await S.getSelfServiceConfig(districtOf(req));
        res.json({ ok: true, districtNumber, config: S.publicConfigShape(config) });
    } catch (e) { fail(res, e); }
};

/**
 * POST /api/district-clubs/self-service/access
 * { mode: 'create'|'login', email, password, passwordConfirm, firstName, lastName,
 *   phone, acceptTerms, acceptData, declaresRepresentation, district, website (trampa) }
 *
 * Crea la cuenta o abre la sesión SIN salir del formulario (el navegador
 * guarda el token y sigue en el mismo paso: no hay redirección que perder).
 */
export const formAccess = async (req, res) => {
    try {
        const { config } = await S.getSelfServiceConfig(districtOf(req));
        if (!config.enabled || config.authMode === 'off') throw err('La autogestión no está habilitada en este distrito.', 403, 'DISABLED');
        const mode = req.body?.mode === 'create' ? 'create' : 'login';
        const email = clean(req.body?.email, 200).toLowerCase();
        const password = String(req.body?.password || '');
        const ip = clientIp(req);

        // Trampa para robots: un campo oculto que una persona nunca llena.
        if (clean(req.body?.website)) return res.status(400).json({ error: 'No pudimos procesar el registro.' });
        if (!isEmail(email) || !password) throw err('Escribe tu correo y tu contraseña.');

        const freno = checkLogin(email, ip);
        if (!freno.allowed || !accessAllowed(ip)) throw err(`Demasiados intentos. Inténtalo de nuevo en ${freno.retryInMinutes || 15} minutos.`, 429);

        if (mode === 'create') {
            if (!config.allowAccountCreation) throw err('En este distrito las cuentas se crean por invitación. Inicia sesión o escríbele al equipo distrital.', 403);
            const fieldErrors = {};
            if (!clean(req.body?.firstName)) fieldErrors.firstName = 'Escribe tus nombres.';
            if (!clean(req.body?.lastName)) fieldErrors.lastName = 'Escribe tus apellidos.';
            if (password.length < 8) fieldErrors.password = 'Mínimo 8 caracteres.';
            else if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(password) || !/\d/.test(password)) fieldErrors.password = 'Usa letras y números.';
            if (password !== String(req.body?.passwordConfirm || '')) fieldErrors.passwordConfirm = 'Las contraseñas no coinciden.';
            if (req.body?.acceptTerms !== true) fieldErrors.acceptTerms = 'Acepta los términos de uso.';
            if (req.body?.acceptData !== true) fieldErrors.acceptData = 'Autoriza el tratamiento de tus datos personales.';
            if (req.body?.declaresRepresentation !== true) fieldErrors.declaresRepresentation = 'Declara que estás autorizado por tu club.';
            if (Object.keys(fieldErrors).length) return res.status(422).json({ error: 'Revisa los datos de tu cuenta.', fieldErrors });

            const r = await resolveParticipantAccess({
                email, password, create: true,
                profile: { firstName: clean(req.body?.firstName, 120), lastName: clean(req.body?.lastName, 120), phone: clean(req.body?.phone, 60) },
            });
            if (r.outcome === 'created' || r.outcome === 'password') {
                recordSuccess(email, ip);
                await auditLogin(req, { accountId: r.account.id, email, outcome: r.outcome === 'created' ? 'created' : 'success', detail: 'directorio de clubes' });
                await S.recordEvent({ accountId: r.account.id, type: r.outcome === 'created' ? 'account_created' : 'signed_in', actor: email, actorKind: 'account', detail: { via: 'formulario', consent: { terms: true, data: true, representation: true, at: new Date().toISOString() } } });
                return res.json({ ok: true, status: r.outcome, session: await issueAttendeeSession(r.account), message: r.outcome === 'created' ? 'Tu cuenta ha sido creada. Ya puedes guardar tu formulario y continuar posteriormente.' : 'Ingresaste con tu cuenta.' });
            }
            if (r.outcome === 'exists') {
                recordFailure(email, ip);
                // No se revela de qué tipo es la cuenta ni si la clave era casi correcta.
                return res.status(409).json({ status: 'exists', recover: r.recover === true, error: 'Este correo ya tiene una cuenta de Club Platform. Inicia sesión con ella o recupera tu contraseña.' });
            }
            if (r.outcome === 'weak') return res.status(422).json({ error: 'Revisa la contraseña.', fieldErrors: { password: 'Mínimo 8 caracteres.' } });
            throw err('No pudimos crear tu cuenta.', 400);
        }

        // ── Ingreso con una cuenta existente (cualquier identidad del sitio) ──
        if (!config.integratedLogin) throw err('Inicia sesión desde «Iniciar sesión» en el encabezado del sitio.', 403);
        let account = null; let via = 'attendee';
        const attendee = await authenticateAttendee(email, password, req);
        if (attendee.suspended) throw err('Tu cuenta está suspendida. Escríbele al equipo distrital.', 403);
        if (attendee.ok) account = attendee.account;
        if (!account && !attendee.needsPassword) {
            // La misma persona puede venir de otra identidad del sitio: su cuenta
            // de la plataforma o de la Feria. Se VINCULA (sin otra contraseña).
            const platform = await authenticatePlatform(email, password).catch(() => ({ ok: false }));
            if (platform.ok) {
                via = 'platform';
                const [first, ...rest] = String(platform.user?.name || '').split(/\s+/);
                account = await linkAttendeeAccountTo({ realm: 'platform', id: platform.user.id, email: platform.user.email, firstName: first, lastName: rest.join(' '), phone: platform.user.phone });
            } else {
                const fair = await authenticatePortal(email, password).catch(() => ({ ok: false }));
                if (fair.ok) { via = 'portal'; account = await linkAttendeeAccountTo({ realm: 'portal', id: fair.account.id, email: fair.account.email }); }
            }
        }
        if (!account && !attendee.needsPassword) {
            // Cuenta del portal de clubes anterior: entra con su clave de siempre.
            account = await S.migrateLegacyClubLogin(email, password);
            if (account) via = 'portal_anterior';
        }
        if (!account) {
            recordFailure(email, ip);
            if (attendee.needsPassword) return res.status(409).json({ status: 'needs_password', error: 'Tu cuenta todavía no tiene contraseña. Usa «Olvidé mi contraseña» para crearla.' });
            return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
        }
        recordSuccess(email, ip);
        if (via !== 'attendee') await auditLogin(req, { accountId: account.id, email, outcome: 'success', detail: `directorio de clubes (${via})` });
        // Lo heredado del portal anterior se ata sólo con el correo DEMOSTRADO
        // (o si entró con la clave del portal anterior: ya lo ató la migración).
        if (account.emailVerifiedAt) await S.attachLegacyRepresentations(account, { via: 'login' }).catch(() => {});
        return res.json({ ok: true, status: 'signed_in', via, session: await issueAttendeeSession(account) });
    } catch (e) { fail(res, e); }
};

/**
 * POST /api/district-clubs/self-service/session — puente: quien ya tiene
 * abierta la sesión de la plataforma o de la Feria no vuelve a escribir su
 * contraseña. La identidad la da el token (firma + audiencia) en el SERVIDOR.
 */
export const bridgeSession = async (req, res) => {
    try {
        const own = await optionalAccount(req);
        if (own) return res.json({ ok: true, session: await issueAttendeeSession(own) });
        const { identityFromRequest } = await import('./eventAttendeeController.js');
        const identity = await identityFromRequest(req).catch(() => null);
        if (!identity?.email || identity.realm === 'attendee') return res.json({ ok: false });
        const [first, ...rest] = String(identity.name || '').split(/\s+/);
        const account = await linkAttendeeAccountTo({ ...identity, firstName: first, lastName: rest.join(' ') });
        if (!account || account.status === 'suspended') return res.json({ ok: false });
        return res.json({ ok: true, session: await issueAttendeeSession(account) });
    } catch (e) { fail(res, e); }
};

// ════════════════════════════════════════════════════════════════════════════
// 2. «MI CLUB» — PANEL PERSONAL (exige la sesión del participante)
// ════════════════════════════════════════════════════════════════════════════

const repCanDo = (rep) => Object.fromEntries(Object.values(REP_PERMISSIONS).map(p => [p, canRep(rep, p)]));

/** Carga la representación de la cuenta sobre el club y exige un permiso. */
async function requireRep(req, profileId, perm) {
    if (req.attendee?.account?.status === 'suspended') throw err('Tu cuenta está suspendida. Escríbele al equipo distrital.', 403, 'ACCOUNT_SUSPENDED');
    const rep = await S.openRepresentation(req.attendee.account.id, profileId);
    if (!rep) throw err('No tienes una representación sobre este club.', 403, 'NO_REPRESENTATION');
    const st = effectiveStatus(rep);
    if (st !== 'autorizado') {
        const why = { pendiente_aprobacion: 'Tu solicitud de acceso está siendo revisada por el administrador distrital.', pendiente_verificacion: 'Confirma tu correo electrónico para continuar.', suspendido: 'Tu acceso a este club está suspendido.', vencido: 'Tu autorización venció. Pide al distrito que la renueve.' };
        throw err(why[st] || 'Tu acceso a este club no está vigente.', 403, 'REP_NOT_ACTIVE');
    }
    if (perm && !canRep(rep, perm)) throw err('Tu representación no incluye este permiso. Escríbele al equipo distrital.', 403, 'NO_PERMISSION');
    const { config } = await S.getSelfServiceConfig(rep.profileDistrict);
    if (!config.enabled) throw err('La autogestión del directorio no está habilitada en este distrito.', 403, 'DISABLED');
    await S.touchRepresentation(rep.id);
    return { rep, config };
}

// GET /api/district-clubs/me/clubs
export const myClubs = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        await S.ensureClubSelfServiceSchema();
        const account = req.attendee.account;
        if (account.emailVerifiedAt) await S.attachLegacyRepresentations(account, { via: 'email_proven' }).catch(() => {});
        const reps = await S.representationsForAccount(account.id);
        const { rows: subs } = await db.query(
            `SELECT s.*, p."officialName" AS "profileName" FROM "DistrictClubSubmission" s
               LEFT JOIN "DistrictClubProfile" p ON p.id = s."profileId"
              WHERE s."accountId" = $1 AND s.status <> 'descartado' ORDER BY s."updatedAt" DESC LIMIT 100`, [account.id]);
        const clubs = [];
        for (const r of reps) {
            const view = S.ownRepresentationView(r);
            const canDo = repCanDo(r);
            let pending = { drafts: 0, inReview: 0, corrections: 0 };
            let lastSubmission = null;
            if (view.status === 'autorizado' && canDo.view_profile) {
                // Con permiso de consulta ve TODO lo del club: también lo de otros representantes (sin sus datos).
                const { rows } = await db.query(
                    `SELECT status, "updatedAt", "accountId" FROM "DistrictClubSubmission" WHERE "profileId" = $1 ORDER BY "updatedAt" DESC`, [r.profileId]);
                for (const s of rows) {
                    if (s.status === 'borrador' && s.accountId === account.id) pending.drafts += 1;
                    if (['recibida', 'en_revision'].includes(s.status)) pending.inReview += 1;
                    if (s.status === 'correcciones_solicitadas') pending.corrections += 1;
                }
                lastSubmission = rows.find(s => s.status !== 'borrador')?.updatedAt || null;
            }
            clubs.push({ ...view, canDo, pending, lastSubmission });
        }
        const { rows: activity } = await db.query(
            `SELECT e.type, e."createdAt", e.detail, p."officialName" FROM "ClubRepresentationEvent" e
               LEFT JOIN "DistrictClubProfile" p ON p.id = e."profileId"
              WHERE e."accountId" = $1 AND e.type IN ('requested','approve','reject','suspend','reactivate','revoke','renew','invite_accepted','submission_claimed','legacy_attached','update_permissions')
              ORDER BY e."createdAt" DESC LIMIT 30`, [account.id]);
        const districts = [...new Set(reps.map(r => r.profileDistrict).filter(Boolean))];
        const configs = {};
        for (const d of districts) configs[d] = S.publicConfigShape((await S.getSelfServiceConfig(d)).config);
        res.json({
            ok: true,
            account: { email: account.email, name: S.accountName(account), emailVerified: Boolean(account.emailVerifiedAt) },
            clubs,
            submissions: subs.map(s => ({ ...ownerSubmissionView(s), clubName: s.profileName || s.clubName })),
            activity: activity.map(a => ({ type: a.type, at: a.createdAt, club: a.officialName, reason: a.detail?.reason || null })),
            configs,
        });
    } catch (e) { fail(res, e); }
};

// GET /api/district-clubs/me/catalog?district=N — clubes del catálogo para pedir acceso.
export const myCatalog = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        const n = districtOf(req);
        // El catálogo OFICIAL del distrito (activos, sin fusionados): el mismo de todos los formularios.
        const all = [];
        for (const t of ['rotary', 'rotaract', 'interact']) all.push(...(await catalogForForms({ districts: n ? [n] : [], organizationType: t })));
        const rows = all.map(publicClubShape).sort((a, b) => a.name.localeCompare(b.name, 'es'));
        const { config } = await S.getSelfServiceConfig(n);
        res.json({ ok: true, clubs: rows, positions: config.positions, enabled: config.enabled });
    } catch (e) { fail(res, e); }
};

// POST /api/district-clubs/me/representations { profileId, position, positionOther }
export const requestMyRepresentation = async (req, res) => {
    try {
        const profile = await S.profileById(clean(req.body?.profileId, 80));
        if (!profile) throw err('Selecciona tu club del catálogo oficial.', 404);
        const { config } = await S.getSelfServiceConfig(profile.districtNumber);
        if (!config.enabled) throw err('La autogestión del directorio no está habilitada en este distrito.', 403, 'DISABLED');
        const position = clean(req.body?.position, 40) || 'representante';
        if (!positionsFor(config.positions, profile.organizationType).some(p => p.key === position)) throw err('Selecciona tu cargo dentro del club.');
        const out = await S.requestRepresentation({ account: req.attendee.account, profile, position, positionOther: clean(req.body?.positionOther, 80), source: 'panel', config });
        res.json({ ok: true, created: out.created, representation: S.ownRepresentationView(out.representation), message: 'Tu solicitud de acceso está siendo revisada por el administrador distrital.' });
    } catch (e) { fail(res, e); }
};

/** Lo publicado de un perfil, con los NOMBRES de campo del formulario de 6 pasos. */
export const profileToFormPayload = (p, { account, rep, positions } = {}) => ({
    districtNumber: p.districtNumber, organizationType: p.organizationType || 'rotary', submissionType: 'update', profileId: p.id,
    officialName: p.officialName || '', shortName: p.shortName || '', city: p.city || '', state: p.state || '',
    sponsorClubId: p.sponsorClubId || '', sponsorClubName: p.sponsorClubName || '', sponsorClubOther: '',
    meetingAddress: p.meetingAddress || '', meetingSchedule: p.meetingSchedule || '',
    contactEmail: p.contactEmail || '', contactPhone: p.contactPhone || '', contactCountryCode: 'CO',
    websiteUrl: p.websiteUrl || '', socialMedia: p.socialMedia || {},
    foundationYear: p.foundationYear ? String(p.foundationYear) : '', motto: p.motto || '', description: p.description || '',
    history: p.history || '', mission: p.mission || '', vision: p.vision || '',
    serviceAreas: Array.isArray(p.serviceAreas) ? p.serviceAreas : [],
    logoUrl: p.logoUrl || '', coverImageUrl: p.coverImageUrl || '',
    currentPresident: p.currentPresident || '', rotaryPeriod: p.rotaryPeriod || '', boardMembers: Array.isArray(p.boardMembers) ? p.boardMembers : [],
    memberCount: p.memberCount ? String(p.memberCount) : '', youthPrograms: '', joinInfo: p.joinInfo || '',
    featuredProjects: Array.isArray(p.featuredProjects) ? p.featuredProjects : [],
    gallery: Array.isArray(p.gallery) ? p.gallery : [], videoLinks: [],
    applicantName: account ? S.accountName(account) : '', applicantEmail: account?.email || '', applicantPhone: account?.phone || '',
    applicantRole: rep ? positionLabel(rep.position, rep.positionOther, positions) : '',
    dataConsent: true,
});

/**
 * POST /api/district-clubs/me/clubs/:profileId/update-draft
 * Abre (o retoma) el borrador de actualización de un club a partir de la
 * versión PUBLICADA. No crea un segundo borrador del mismo club para la misma
 * persona. Anota sobre qué versión publicada se preparó (conflictos).
 */
export const startUpdateDraft = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        const { rep, config } = await requireRep(req, req.params.profileId, REP_PERMISSIONS.CREATE_UPDATES);
        const account = req.attendee.account;
        const { rows: existing } = await db.query(
            `SELECT "draftToken", "stepReached" FROM "DistrictClubSubmission"
              WHERE "accountId" = $1 AND "profileId" = $2 AND status IN ('borrador','correcciones_solicitadas')
              ORDER BY "updatedAt" DESC LIMIT 1`, [account.id, rep.profileId]);
        if (existing[0]?.draftToken) return res.json({ ok: true, draftToken: existing[0].draftToken, resumed: true, step: existing[0].stepReached || 1 });

        const profile = await S.profileById(rep.profileId);
        const payload = profileToFormPayload(profile, { account, rep, positions: config.positions });
        const token = `draft_${randomUUID()}`;
        await db.query(
            `INSERT INTO "DistrictClubSubmission" (id, "trackingNumber", "profileId", "districtNumber", "organizationType", "clubName",
                "submissionType", "applicantName", "applicantEmail", "applicantPhone", "applicantRole", payload, status, "draftToken",
                "stepReached", "formStartedAt", "lastActiveAt", "accountId", "baseProfileUpdatedAt", history)
             VALUES ($1,$2,$3,$4,$5,$6,'update',$7,$8,$9,$10,$11,'borrador',$12,1,NOW(),NOW(),$13,$14,$15)`,
            [randomUUID(), `BORR-${Date.now().toString(36).toUpperCase()}`, profile.id, profile.districtNumber, profile.organizationType || 'rotary',
                profile.officialName, payload.applicantName || account.email, account.email, payload.applicantPhone || null, payload.applicantRole || null,
                JSON.stringify(payload), token, account.id, profile.updatedAt || new Date(),
                JSON.stringify([{ event: 'borrador_desde_mi_club', date: new Date().toISOString(), by: account.email, note: 'Actualización iniciada desde Mi Club sobre la versión publicada.' }])]);
        await S.recordEvent({ representationId: rep.id, profileId: rep.profileId, accountId: account.id, type: 'update_started', actor: account.email, actorKind: 'account' });
        res.json({ ok: true, draftToken: token, resumed: false, step: 1 });
    } catch (e) { fail(res, e); }
};

// POST /api/district-clubs/me/submissions/:id/reopen — corregir lo que el distrito pidió.
export const reopenMySubmission = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        await S.ensureClubSelfServiceSchema();
        const account = req.attendee.account;
        const { rows } = await db.query(`SELECT * FROM "DistrictClubSubmission" WHERE id = $1 AND "accountId" = $2 LIMIT 1`, [clean(req.params.id, 80), account.id]);
        const sub = rows[0];
        if (!sub) throw err('No encontramos esa solicitud en tu cuenta.', 404);
        if (sub.status === 'borrador') return res.json({ ok: true, draftToken: sub.draftToken, step: sub.stepReached || 1 });
        if (sub.status !== 'correcciones_solicitadas') throw err('Sólo se puede corregir una solicitud a la que el distrito le pidió ajustes.', 409);
        // Si es la actualización de un club, hay que seguir siendo su representante vigente.
        if (sub.profileId) {
            const rep = await S.openRepresentation(account.id, sub.profileId);
            if (rep && ['suspendido', 'revocado'].includes(effectiveStatus(rep))) throw err('Tu acceso a este club no está vigente.', 403);
        }
        const token = sub.draftToken || `draft_${randomUUID()}`;
        const history = Array.isArray(sub.history) ? sub.history : [];
        history.push({ event: 'reabierta_para_correcciones', date: new Date().toISOString(), by: account.email, note: 'El responsable abrió la solicitud para corregirla.' });
        const upd = await db.query(
            `UPDATE "DistrictClubSubmission" SET status = 'borrador', "draftToken" = $2, history = $3, "lastActiveAt" = NOW(), "updatedAt" = NOW()
              WHERE id = $1 AND status = 'correcciones_solicitadas' RETURNING id`, [sub.id, token, JSON.stringify(history)]);
        if (!upd.rows.length) throw err('La solicitud cambió mientras tanto. Recarga la página.', 409);
        res.json({ ok: true, draftToken: token, step: 1 });
    } catch (e) { fail(res, e); }
};

// POST /api/district-clubs/me/drafts/attach { draftToken } — el borrador que empezó sin sesión.
export const attachMyDraft = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        await S.ensureClubSelfServiceSchema();
        const token = clean(req.body?.draftToken, 120);
        if (!token) throw err('Falta el borrador.');
        // El token del borrador lo genera el servidor (v4.1306) y es secreto: tenerlo prueba que es suyo.
        const { rows } = await db.query(
            `UPDATE "DistrictClubSubmission" SET "accountId" = $1, "updatedAt" = NOW()
              WHERE "draftToken" = $2 AND status = 'borrador' AND ("accountId" IS NULL OR "accountId" = $1)
              RETURNING id, "profileId"`, [req.attendee.account.id, token]);
        res.json({ ok: true, attached: rows.length > 0 });
    } catch (e) { fail(res, e); }
};

// POST /api/district-clubs/me/submissions/:id/discard — descartar un borrador propio.
export const discardMyDraft = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        const { rows } = await db.query(
            `UPDATE "DistrictClubSubmission" SET status = 'descartado', "updatedAt" = NOW()
              WHERE id = $1 AND "accountId" = $2 AND status = 'borrador' RETURNING id`, [clean(req.params.id, 80), req.attendee.account.id]);
        if (!rows.length) throw err('No encontramos ese borrador en tu cuenta.', 404);
        res.json({ ok: true });
    } catch (e) { fail(res, e); }
};

// GET /api/district-clubs/me/submissions/:id — una solicitud propia, con su historial visible.
export const mySubmission = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        const { rows } = await db.query(`SELECT * FROM "DistrictClubSubmission" WHERE id = $1 AND "accountId" = $2 LIMIT 1`, [clean(req.params.id, 80), req.attendee.account.id]);
        const s = rows[0];
        if (!s) throw err('No encontramos esa solicitud en tu cuenta.', 404);
        const VISIBLE = new Set(['solicitud_recibida', 'recibida', 'en_revision', 'correcciones_solicitadas', 'aprobada', 'rechazada', 'reabierta_para_correcciones', 'reenviada', 'vinculada_a_cuenta']);
        const history = (Array.isArray(s.history) ? s.history : []).filter(h => VISIBLE.has(h.event)).map(h => ({ event: h.event, date: h.date, feedback: ['correcciones_solicitadas', 'rechazada', 'aprobada'].includes(h.event) ? (h.feedback || null) : null }));
        const diff = s.approvedDiff || null;
        res.json({ ok: true, submission: { ...ownerSubmissionView(s), history, approvedChanges: diff ? { counts: diff.counts, summary: diff.summary, changes: (diff.changes || []).map(c => ({ label: c.label, section: c.section, kind: c.kind })) } : null } });
    } catch (e) { fail(res, e); }
};

/**
 * POST /api/district-clubs/me/recover { trackingNumber? }
 * «¿Ya registraste la información de tu club?». Busca solicitudes ENVIADAS
 * sin cuenta con el correo de la cuenta (o con el número de seguimiento) y
 * manda un enlace AL CORREO CON QUE SE ENVIARON. Abrirlo con la sesión es lo
 * que prueba la titularidad. La coincidencia de nombre o teléfono no ata nada.
 */
export const requestRecovery = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        await S.ensureClubSelfServiceSchema();
        const account = req.attendee.account;
        const tracking = clean(req.body?.trackingNumber, 60).toUpperCase();
        const generic = { ok: true, sent: false, message: 'Si encontramos solicitudes enviadas con esos datos, te enviamos un enlace al correo con que se enviaron. Vence en 2 horas.' };
        const { rows } = await db.query(
            `SELECT id, "applicantEmail", "districtNumber" FROM "DistrictClubSubmission"
              WHERE "accountId" IS NULL AND status NOT IN ('borrador','descartado')
                AND (lower("applicantEmail") = lower($1) OR ($2 <> '' AND upper("trackingNumber") = $2))
              ORDER BY "createdAt" DESC LIMIT 20`, [account.email, tracking]);
        if (!rows.length) return res.json(generic);
        const { config } = await S.getSelfServiceConfig(rows[0].districtNumber);
        if (!config.historicalRecovery) throw err('La recuperación de registros anteriores no está habilitada en este distrito. Escríbele al equipo distrital.', 403);
        const byEmail = new Map();
        for (const r of rows) {
            const k = String(r.applicantEmail || '').toLowerCase();
            if (!isEmail(k)) continue;
            byEmail.set(k, [...(byEmail.get(k) || []), r.id]);
        }
        const sentTo = [];
        for (const [to, ids] of byEmail) {
            await S.sendRecoveryLink({ to, account, submissionIds: ids, origin: originOf(req) }).catch(e => console.error('[club-self-service] recuperación:', e?.message));
            sentTo.push(maskEmail(to));
            await S.recordEvent({ accountId: account.id, type: 'recovery_requested', actor: account.email, actorKind: 'account', detail: { count: ids.length, via: tracking ? 'tracking' : 'email' } });
        }
        res.json({ ...generic, sent: sentTo.length > 0, sentTo });
    } catch (e) { fail(res, e); }
};

// POST /api/district-clubs/me/recover/confirm { token }
export const confirmRecovery = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        await S.ensureClubSelfServiceSchema();
        const account = req.attendee.account;
        const p = S.verifyRecoveryToken(req.body?.token);
        if (!p) throw err('El enlace venció o no es válido. Vuelve a pedirlo desde Mi Club.', 400);
        if (p.sub !== account.id) throw err('Abre el enlace con la sesión de la cuenta que lo pidió.', 403);
        const { rows } = await db.query(
            `UPDATE "DistrictClubSubmission" SET "accountId" = $1, "claimedAt" = NOW(), "claimedVia" = 'enlace_correo',
                    history = COALESCE(history, '[]'::jsonb) || $4::jsonb, "updatedAt" = NOW()
              WHERE id = ANY($2::text[]) AND "accountId" IS NULL AND lower("applicantEmail") = $3
              RETURNING id, "profileId", "clubName", "applicantRole"`,
            [account.id, p.sids, p.email, JSON.stringify([{ event: 'vinculada_a_cuenta', date: new Date().toISOString(), by: account.email, note: 'Vinculada por enlace enviado al correo del solicitante.' }])]);
        // Abrió un enlace que llegó a ese correo: si es el de su cuenta, queda demostrado.
        if (p.email === String(account.email).toLowerCase()) {
            await db.query(`UPDATE "EventAttendeeAccount" SET "emailVerifiedAt" = COALESCE("emailVerifiedAt", NOW()) WHERE id = $1`, [account.id]).catch(() => {});
        }
        const requested = [];
        for (const r of rows) {
            await S.recordEvent({ profileId: r.profileId, accountId: account.id, submissionId: r.id, type: 'submission_claimed', actor: account.email, actorKind: 'account', detail: { via: 'enlace_correo' } });
            // Recuperar NO otorga permisos: a lo sumo deja pedida la representación (pendiente).
            if (r.profileId && !requested.includes(r.profileId)) {
                const profile = await S.profileById(r.profileId);
                const { config } = await S.getSelfServiceConfig(profile?.districtNumber);
                if (profile && config.enabled) {
                    await S.requestRepresentation({ account, profile, position: 'representante', source: 'recuperacion', config }).catch(() => {});
                    requested.push(r.profileId);
                }
            }
        }
        res.json({ ok: true, linked: rows.length, representationRequested: requested.length });
    } catch (e) { fail(res, e); }
};

// POST /api/district-clubs/me/invitations/accept { token }
export const acceptMyInvitation = async (req, res) => {
    try {
        const out = await S.acceptInvitation(req.body?.token, req.attendee.account);
        res.json({ ok: true, already: out.already, representation: S.ownRepresentationView(out.representation) });
    } catch (e) { fail(res, e); }
};

// ════════════════════════════════════════════════════════════════════════════
// 3. EL DISTRITO
// ════════════════════════════════════════════════════════════════════════════

/** Distritos que la sesión administra (null = todos). Lanza 403 si sólo consulta. */
async function writeScope(req) {
    const scope = await catalogScopeFor(req.user);
    if (!scope) throw err('Tu cuenta puede consultar el directorio, pero no administrar representantes. Lo hace el equipo distrital.', 403);
    return scope.all ? null : (scope.districts || []).map(Number);
}
async function readScope(req) {
    const scope = await catalogScopeFor(req.user).catch(() => null);
    if (scope?.all) return null;
    if (scope?.districts?.length) return scope.districts.map(Number);
    const n = districtOf(req);
    return n ? [n] : [];
}
const inScope = (districts, n) => districts === null || districts.includes(Number(n));
const actorOf = (req) => req.user?.name || req.user?.email || 'Administrador distrital';

// GET /admin/representations?district=&status=&profileId=
export const adminListRepresentations = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        const districts = await readScope(req);
        const asked = districtOf(req);
        const filter = asked ? (districts === null || districts.includes(asked) ? [asked] : []) : districts;
        S.sweepRenewalReminders().catch(() => {});
        const rows = await S.listRepresentations({ districts: filter, status: clean(req.query.status, 40) || null, profileId: clean(req.query.profileId, 80) || null });
        let canWrite = true;
        try { const w = await writeScope(req); canWrite = asked ? inScope(w, asked) : true; } catch { canWrite = false; }
        res.json({ ok: true, representations: rows.map(r => S.adminRepresentationView(r)), canWrite, actions: Object.fromEntries(Object.entries(REP_ACTIONS).map(([k, v]) => [k, { label: v.label, from: v.from, needsReason: Boolean(v.needsReason) }])) });
    } catch (e) { fail(res, e); }
};

// GET /admin/representations/:id/history
export const adminRepresentationHistory = async (req, res) => {
    try {
        const rep = await S.representationById(clean(req.params.id, 80));
        if (!rep) throw err('Representación no encontrada.', 404);
        if (!inScope(await readScope(req), rep.profileDistrict)) throw err('Esa representación es de otro distrito.', 403);
        res.json({ ok: true, representation: S.adminRepresentationView(rep), history: await S.repHistory(rep.id) });
    } catch (e) { fail(res, e); }
};

// POST /admin/representations/:id/decide { action, permissions, validUntil, reason }
export const adminDecideRepresentation = async (req, res) => {
    try {
        const rep = await S.representationById(clean(req.params.id, 80));
        if (!rep) throw err('Representación no encontrada.', 404);
        const districts = await writeScope(req);
        if (!inScope(districts, rep.profileDistrict)) throw err('Esa representación es de otro distrito.', 403);
        const { config } = await S.getSelfServiceConfig(rep.profileDistrict);
        const action = clean(req.body?.action, 40);
        const updated = await S.decideRepresentation(rep.id, action, {
            permissions: Array.isArray(req.body?.permissions) ? req.body.permissions : null,
            validUntil: req.body?.validUntil === undefined ? undefined : (req.body.validUntil || null),
            reason: clean(req.body?.reason, 600), actor: actorOf(req), config,
        });
        // Aprobar a alguien sin cuenta (heredado del portal anterior) = invitarlo.
        if ((action === 'approve' || action === 'renew') && !updated.accountId && updated.inviteEmail) {
            await S.sendInvitation(updated.id, { origin: originOf(req) }).catch(e => console.error('[club-self-service] invitación al aprobar:', e?.message));
        }
        res.json({ ok: true, representation: S.adminRepresentationView(updated) });
    } catch (e) { fail(res, e); }
};

// POST /admin/representations/invite { profileId, email, position, permissions, validUntil }
export const adminInvite = async (req, res) => {
    try {
        const profile = await S.profileById(clean(req.body?.profileId, 80));
        if (!profile) throw err('Club no encontrado.', 404);
        const districts = await writeScope(req);
        if (!inScope(districts, profile.districtNumber)) throw err('Ese club es de otro distrito.', 403);
        const { config } = await S.getSelfServiceConfig(profile.districtNumber);
        const rep = await S.inviteRepresentative({
            profile, email: req.body?.email, position: clean(req.body?.position, 40) || 'representante',
            permissions: Array.isArray(req.body?.permissions) ? req.body.permissions : null,
            validUntil: req.body?.validUntil === undefined ? undefined : (req.body.validUntil || null),
            actor: actorOf(req), config, origin: originOf(req),
        });
        res.json({ ok: true, representation: S.adminRepresentationView(rep), message: 'Invitación enviada. La persona la acepta entrando con su cuenta de Club Platform.' });
    } catch (e) { fail(res, e); }
};

// POST /admin/representations/:id/resend-invite
export const adminResendInvite = async (req, res) => {
    try {
        const rep = await S.representationById(clean(req.params.id, 80));
        if (!rep) throw err('Representación no encontrada.', 404);
        if (!inScope(await writeScope(req), rep.profileDistrict)) throw err('Esa representación es de otro distrito.', 403);
        if (effectiveStatus(rep) !== 'autorizado') throw err('Sólo se reenvía la invitación de una representación autorizada.', 409);
        await S.sendInvitation(rep.id, { origin: originOf(req) });
        res.json({ ok: true });
    } catch (e) { fail(res, e); }
};

/** La solicitud + su perfil, verificando el alcance. */
async function loadSubmissionForAdmin(req, { write = false } = {}) {
    await ensureDistrictClubDirectorySchema();
    await S.ensureClubSelfServiceSchema();
    const { rows } = await db.query(`SELECT * FROM "DistrictClubSubmission" WHERE id = $1 LIMIT 1`, [clean(req.params.id, 80)]);
    const sub = rows[0];
    if (!sub) throw err('Solicitud no encontrada.', 404);
    const districts = write ? await writeScope(req) : await readScope(req);
    if (!inScope(districts, sub.districtNumber)) throw err('Esa solicitud es de otro distrito.', 403);
    return sub;
}

// GET /admin/submissions/:id/account — la cuenta y la representación de quien la envió.
export const adminSubmissionAccount = async (req, res) => {
    try {
        const sub = await loadSubmissionForAdmin(req);
        const account = await S.accountById(sub.accountId);
        const rep = account && sub.profileId ? await S.openRepresentation(account.id, sub.profileId) : null;
        let lastRep = rep;
        if (!rep && account && sub.profileId) {
            const all = (await S.representationsForProfile(sub.profileId)).filter(r => r.accountId === account.id);
            lastRep = all[0] || null;
        }
        const others = account ? (await db.query(
            `SELECT id, "trackingNumber", status, "createdAt", "clubName" FROM "DistrictClubSubmission"
              WHERE "accountId" = $1 AND id <> $2 AND status <> 'descartado' ORDER BY "createdAt" DESC LIMIT 20`, [account.id, sub.id])).rows : [];
        res.json({
            ok: true,
            account: account ? {
                id: account.id, name: S.accountName(account), email: account.email, phone: account.phone || null,
                emailVerified: Boolean(account.emailVerifiedAt), lastLoginAt: account.lastLoginAt || null,
                suspended: account.status === 'suspended', createdAt: account.createdAt,
            } : null,
            claimedVia: sub.claimedVia || null, claimedAt: sub.claimedAt || null,
            declaredRole: sub.applicantRole || null,
            representation: lastRep ? S.adminRepresentationView(lastRep) : null,
            otherSubmissions: others,
        });
    } catch (e) { fail(res, e); }
};

// GET /admin/submissions/:id/diff — versión publicada ↔ versión solicitada.
export const adminSubmissionDiff = async (req, res) => {
    try {
        const sub = await loadSubmissionForAdmin(req);
        const payload = typeof sub.payload === 'string' ? JSON.parse(sub.payload || '{}') : (sub.payload || {});
        const profile = sub.profileId ? await S.profileById(sub.profileId) : null;
        const diff = diffClubVersions(profile || {}, payload);
        res.json({
            ok: true, isNew: !profile, diff,
            stale: Boolean(profile && staleBase(sub.baseProfileUpdatedAt, profile.updatedAt)),
            baseProfileUpdatedAt: sub.baseProfileUpdatedAt || null, profileUpdatedAt: profile?.updatedAt || null,
            approvedDiff: sub.approvedDiff || null,
        });
    } catch (e) { fail(res, e); }
};

// POST /admin/submissions/:id/link-account { email } — vinculación MANUAL de un registro histórico.
export const adminLinkSubmissionAccount = async (req, res) => {
    try {
        const sub = await loadSubmissionForAdmin(req, { write: true });
        if (sub.accountId) throw err('Esta solicitud ya está vinculada a una cuenta.', 409);
        const account = await S.accountByEmail(req.body?.email);
        if (!account) throw err('No hay una cuenta de Club Platform con ese correo. La persona debe crearla primero.', 404);
        if (!account.emailVerifiedAt) throw err('Esa cuenta aún no ha verificado su correo. Pídele que use «Recuperar mi registro anterior» desde Mi Club (le llegará un enlace) o que verifique su correo.', 409);
        await db.query(
            `UPDATE "DistrictClubSubmission" SET "accountId" = $1, "claimedAt" = NOW(), "claimedVia" = 'admin',
                    history = COALESCE(history, '[]'::jsonb) || $3::jsonb, "updatedAt" = NOW()
              WHERE id = $2 AND "accountId" IS NULL`,
            [account.id, sub.id, JSON.stringify([{ event: 'vinculada_a_cuenta', date: new Date().toISOString(), by: actorOf(req), note: `Vinculada manualmente a ${account.email}.` }])]);
        await S.recordEvent({ profileId: sub.profileId, accountId: account.id, submissionId: sub.id, type: 'submission_claimed', actor: actorOf(req), actorKind: 'admin', detail: { via: 'admin' } });
        res.json({ ok: true, message: 'Solicitud vinculada. Vincularla no otorga permisos sobre el club.' });
    } catch (e) { fail(res, e); }
};

// ── v4.1439 — «Activar acceso de los responsables» ─────────────────────────
//
// El distrito toma las solicitudes y borradores del Directorio que YA tienen
// el correo del responsable y, en un paso que él mismo decide y confirma:
//   1. crea la cuenta de Club Platform si no existe (SIN contraseña utilizable:
//      nadie entra hasta que el dueño del correo la cree con «Olvidé mi
//      contraseña», que es lo que demuestra que el correo es suyo),
//   2. vincula la solicitud a esa cuenta (claimedVia = 'admin'),
//   3. autoriza la representación de esa cuenta sobre el club.
// No es una vinculación automática por coincidencia: es una decisión expresa
// del distrito, fila por fila, con vista previa. Nunca envía contraseñas.

const PLACEHOLDER_EMAIL = /(^borrador@|@clubplatform\.org$)/i;

const splitName = (full) => {
    const parts = clean(full, 160).replace(/\s+/g, ' ').split(' ').filter(Boolean);
    if (parts.length <= 1) return { firstName: parts[0] || '', lastName: '' };
    if (parts.length === 2) return { firstName: parts[0], lastName: parts[1] };
    return { firstName: parts.slice(0, parts.length - 2).join(' '), lastName: parts.slice(-2).join(' ') };
};

/** El club del catálogo de una solicitud: su id, o un nombre que coincide con UNA sola ficha del distrito. */
async function profileForSubmission(sub) {
    const id = sub.profileId || sub.payload?.profileId;
    if (id) {
        const p = await S.profileById(id);
        if (p) return p;
    }
    const name = clean(sub.clubName || sub.payload?.officialName, 200).toLowerCase();
    if (!name) return null;
    const { rows } = await db.query(
        `SELECT * FROM "DistrictClubProfile"
          WHERE ("districtNumber" = $2 OR $2::int IS NULL)
            AND (lower("officialName") = $1 OR lower(COALESCE("shortName", '')) = $1)
          LIMIT 2`, [name, Number(sub.districtNumber) || null]);
    return rows.length === 1 ? rows[0] : null;
}

/** Qué pasaría con una solicitud, sin tocar nada. */
async function planActivation(sub) {
    const email = clean(sub.applicantEmail || sub.payload?.applicantEmail, 200).toLowerCase();
    const base = { submissionId: sub.id, trackingNumber: sub.trackingNumber, clubName: sub.clubName, applicantName: sub.applicantName || null, email: email || null, status: sub.status };
    if (!isEmail(email) || PLACEHOLDER_EMAIL.test(email)) return { ...base, action: 'skip', reason: 'Sin correo del responsable (el borrador todavía no lo tiene).' };
    const profile = await profileForSubmission(sub);
    if (!profile) return { ...base, action: 'skip', reason: 'El club no se pudo identificar en el catálogo: actívalo desde «Representantes» → Invitar.' };
    const account = await S.accountByEmail(email);
    if (sub.accountId && account && sub.accountId !== account.id) return { ...base, action: 'skip', reason: 'La solicitud ya está vinculada a otra cuenta.', profileId: profile.id, officialName: profile.officialName };
    const rep = account ? await S.openRepresentation(account.id, profile.id) : null;
    const repStatus = rep ? effectiveStatus(rep) : null;
    if (repStatus === 'suspendido') return { ...base, action: 'skip', reason: 'Su acceso a este club está suspendido: reactívalo desde «Representantes».', profileId: profile.id, officialName: profile.officialName };
    return {
        ...base, profileId: profile.id, officialName: profile.officialName,
        accountExists: Boolean(account), hasPassword: Boolean(account?.passwordHash && !String(account.passwordHash).startsWith('!')),
        representation: repStatus,
        action: repStatus === 'autorizado' && sub.accountId ? 'already' : 'activate',
    };
}

// POST /admin/representations/activate-applicants  { submissionIds: [...], dryRun, notify }
export const adminActivateApplicants = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        await S.ensureClubSelfServiceSchema();
        const ids = [...new Set((Array.isArray(req.body?.submissionIds) ? req.body.submissionIds : []).map(v => clean(v, 80)).filter(Boolean))].slice(0, 300);
        if (!ids.length) throw err('Selecciona al menos una solicitud o borrador.');
        const dryRun = req.body?.dryRun !== false;
        const notify = req.body?.notify !== false;
        const districts = await writeScope(req);
        const { rows: subs } = await db.query(`SELECT * FROM "DistrictClubSubmission" WHERE id = ANY($1::text[])`, [ids]);
        const actor = actorOf(req);
        const results = [];
        for (const sub of subs) {
            if (!inScope(districts, sub.districtNumber)) { results.push({ submissionId: sub.id, clubName: sub.clubName, action: 'skip', reason: 'Es de otro distrito.' }); continue; }
            const plan = await planActivation(sub);
            if (dryRun || plan.action !== 'activate') { results.push(plan); continue; }
            try {
                const { firstName, lastName } = splitName(sub.applicantName || sub.payload?.applicantName);
                const account = await ensurePendingAccountFor({ email: plan.email, firstName, lastName, phone: sub.applicantPhone || sub.payload?.applicantPhone || '' });
                if (!account) throw err('No se pudo crear la cuenta.', 500);
                await db.query(
                    `UPDATE "DistrictClubSubmission" SET "accountId" = $1, "claimedAt" = COALESCE("claimedAt", NOW()), "claimedVia" = COALESCE("claimedVia", 'admin'),
                            history = COALESCE(history, '[]'::jsonb) || $3::jsonb, "updatedAt" = NOW()
                      WHERE id = $2 AND ("accountId" IS NULL OR "accountId" = $1)`,
                    [account.id, sub.id, JSON.stringify([{ event: 'acceso_activado', date: new Date().toISOString(), by: actor, note: `Acceso activado por el distrito para ${account.email}.` }])]);
                const profile = await S.profileById(plan.profileId);
                const { config } = await S.getSelfServiceConfig(profile.districtNumber);
                let rep = await S.openRepresentation(account.id, profile.id);
                if (!rep) {
                    ({ representation: rep } = await S.requestRepresentation({
                        account, profile, position: clean(sub.payload?.accountPosition, 40) || 'representante',
                        positionOther: clean(sub.payload?.accountPositionOther, 80), source: 'admin', config, notifyDistrict: false,
                    }));
                }
                if (effectiveStatus(rep) !== 'autorizado') {
                    const action = effectiveStatus(rep) === 'vencido' ? 'renew' : 'approve';
                    rep = await S.decideRepresentation(rep.id, action, { actor, config: { ...config, notifications: false }, reason: 'Activado por el distrito desde el formulario del Directorio.' });
                }
                await S.recordEvent({ representationId: rep.id, profileId: profile.id, accountId: account.id, submissionId: sub.id, type: 'applicant_activated', actor, actorKind: 'admin', detail: { email: account.email, accountCreated: !plan.accountExists } });
                let notified = false;
                if (notify && config?.notifications !== false) {
                    notified = await S.notifyAccount(account.email, {
                        key: `activate:${rep.id}`, origin: originOf(req),
                        subject: `Tu acceso para administrar ${profile.officialName} está activo`,
                        title: 'Ya puedes administrar la información de tu club',
                        body: `<p>Hola${firstName ? `, ${esc(firstName)}` : ''}:</p>
                               <p>El Distrito activó tu acceso como representante de <strong>${esc(profile.officialName)}</strong> en Club Platform, con el correo <strong>${esc(account.email)}</strong> con el que diligenciaste el formulario del Directorio de Clubes.</p>
                               ${plan.hasPassword ? '<p>Entra con tu correo y tu contraseña de siempre.</p>' : '<p><strong>Para entrar por primera vez:</strong> abre el enlace, elige «Olvidé mi contraseña», escribe este mismo correo y sigue el enlace que te llegará para crear tu contraseña.</p>'}
                               <p>Desde «Mi Club», en tu panel personal, podrás revisar y actualizar la información, las fotografías y los contenidos de tu club. Los cambios se publican cuando el Distrito los aprueba.</p>`,
                        ctaLabel: 'Ir a Mi Club',
                        meta: { representationId: rep.id, profileId: profile.id, accountId: account.id },
                    });
                }
                results.push({ ...plan, action: 'activated', accountCreated: !plan.accountExists, representation: 'autorizado', notified });
            } catch (e) {
                console.error('[club-self-service] activar responsable:', e?.message);
                results.push({ ...plan, action: 'error', reason: e?.status && e.status < 500 ? e.message : 'No se pudo activar. Vuelve a intentarlo.' });
            }
        }
        const missing = ids.filter(id => !subs.some(s => s.id === id));
        for (const id of missing) results.push({ submissionId: id, action: 'skip', reason: 'No encontrada.' });
        const count = (a) => results.filter(r => r.action === a).length;
        res.json({ ok: true, dryRun, results, summary: { activate: count('activate'), activated: count('activated'), already: count('already'), skipped: count('skip'), errors: count('error') } });
    } catch (e) { fail(res, e); }
};

// GET /admin/self-service/config?district=N   ·   PUT { district, settings }
export const adminGetConfig = async (req, res) => {
    try {
        const n = districtOf(req);
        if (!n) throw err('Indica el distrito.');
        if (!inScope(await readScope(req), n)) throw err('Ese distrito no es tuyo.', 403);
        const out = await S.getSelfServiceConfig(n);
        let canWrite = true;
        try { canWrite = inScope(await writeScope(req), n); } catch { canWrite = false; }
        res.json({ ok: true, ...out, canWrite });
    } catch (e) { fail(res, e); }
};
export const adminSaveConfig = async (req, res) => {
    try {
        const n = districtOf(req);
        if (!n) throw err('Indica el distrito.');
        if (!inScope(await writeScope(req), n)) throw err('Ese distrito no es tuyo.', 403);
        const config = await S.saveSelfServiceConfig(n, req.body?.settings || {}, actorOf(req));
        res.json({ ok: true, config });
    } catch (e) { fail(res, e); }
};

// GET /admin/self-service/indicators?district=N
export const adminIndicators = async (req, res) => {
    try {
        await ensureDistrictClubDirectorySchema();
        await S.ensureClubSelfServiceSchema();
        const n = districtOf(req);
        if (!n) throw err('Indica el distrito.');
        if (!inScope(await readScope(req), n)) throw err('Ese distrito no es tuyo.', 403);
        const profiles = (await db.query(
            `SELECT p.id, p."publishedBy", p."updatedAt",
                    EXISTS (SELECT 1 FROM "DistrictClubSubmission" s WHERE s."profileId" = p.id AND s.status = 'aprobada') AS "profileCompleted"
               FROM "DistrictClubProfile" p
              WHERE p."districtNumber" = $1 AND COALESCE(p."catalogStatus", 'activo') = 'activo' AND p."mergedIntoId" IS NULL`, [n])
            .catch(() => db.query(`SELECT id, "publishedBy", "updatedAt" FROM "DistrictClubProfile" WHERE "districtNumber" = $1`, [n]))).rows;
        const representations = await S.listRepresentations({ districts: [n], limit: 2000 });
        const submissions = (await db.query(`SELECT "profileId", status, "claimedVia" FROM "DistrictClubSubmission" WHERE "districtNumber" = $1`, [n])).rows;
        const { config } = await S.getSelfServiceConfig(n);
        res.json({ ok: true, enabled: config.enabled, indicators: selfServiceIndicators({ profiles, representations, submissions }) });
    } catch (e) { fail(res, e); }
};

// ════════════════════════════════════════════════════════════════════════════
// Ganchos del formulario existente (los llama districtClubsController)
// ════════════════════════════════════════════════════════════════════════════

/**
 * Antes de aceptar un envío: ¿la política del distrito exige sesión? ¿quién
 * envía? Devuelve `{ account, config }` o lanza 401 con `AUTH_REQUIRED`.
 */
export async function submissionGate(req, districtNumber) {
    const { config } = await S.getSelfServiceConfig(districtNumber);
    const account = config.enabled ? await optionalAccount(req) : null;
    if (config.enabled && config.authMode === 'required' && !account) {
        throw err('Para enviar la solicitud, crea tu cuenta o inicia sesión en la sección «Cuenta de acceso y autogestión» del paso 1.', 401, 'AUTH_REQUIRED');
    }
    if (account && config.requireEmailVerification && !account.emailVerifiedAt && config.authMode === 'required') {
        throw err('Confirma tu correo electrónico antes de enviar la solicitud (revisa tu bandeja de entrada).', 403, 'EMAIL_NOT_VERIFIED');
    }
    return { account, config };
}

/** Después de un envío con cuenta: deja pedida la representación (si no la hay). */
export async function afterSubmission({ account, config, profileId, payload }) {
    if (!account || !profileId || !config?.enabled) return null;
    const profile = await S.profileById(profileId);
    if (!profile) return null;
    const position = clean(payload?.accountPosition, 40) || 'representante';
    const out = await S.requestRepresentation({ account, profile, position, positionOther: clean(payload?.accountPositionOther, 80), source: 'formulario', config }).catch(() => null);
    return out?.representation || null;
}

export { safeReturnPath };

export default {
    publicSelfServiceConfig, formAccess, bridgeSession, myClubs, myCatalog, requestMyRepresentation, startUpdateDraft,
    reopenMySubmission, attachMyDraft, discardMyDraft, mySubmission, requestRecovery, confirmRecovery, acceptMyInvitation,
    adminListRepresentations, adminRepresentationHistory, adminDecideRepresentation, adminInvite, adminResendInvite,
    adminSubmissionAccount, adminSubmissionDiff, adminLinkSubmissionAccount, adminGetConfig, adminSaveConfig, adminIndicators,
    optionalAccount, submissionGate, afterSubmission, profileToFormPayload,
};
