// ════════════════════════════════════════════════════════════════════════════
// Autogestión del Directorio de Clubes — persistencia (v4.1438)
//
// Tres tablas propias, fuera de Prisma (protegidas por el guardián de
// `db:push` y enumeradas en CLAUDE.md):
//   • ClubRepresentation       — el vínculo autorizado cuenta ↔ club
//   • ClubRepresentationEvent  — bitácora (y llave de no-duplicar avisos)
//   • ClubSelfServiceConfig    — «Autogestión del Directorio de Clubes» por distrito
// y cinco columnas nuevas en `DistrictClubSubmission` (OWNED_COLUMNS).
//
// La cuenta es `EventAttendeeAccount` (la de «Mis eventos»): aquí NO hay
// contraseñas ni otra tabla de usuarios.
// ════════════════════════════════════════════════════════════════════════════

import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import db from './db.js';
import EmailService from '../services/EmailService.js';
import {
    REP_STATUS, REP_OPEN_STATUSES, REP_STATUS_LABELS, normalizeSelfServiceConfig, isPilotDistrict,
    defaultValidUntil, normalizePermissions, planRepAction, positionLabel, daysToExpiry, effectiveStatus,
} from './clubRepresentationSpec.js';

const JWT_SECRET = process.env.JWT_SECRET || 'rotary_secret_key_2026';
const SENDER = '"Directorio de Clubes" <noreply@clubplatform.org>';

// Todo `ADD COLUMN` futuro va enumerado AQUÍ: el atajo de abajo sólo salta el
// esquema si TODAS estas tablas y columnas ya existen (la trampa de v4.908).
export const OWNED_COLUMNS = {
    ClubRepresentation: ['inviteEmail', 'reminderSentAt', 'lastActivityAt'],
    ClubRepresentationEvent: ['notifyKey'],
    ClubSelfServiceConfig: ['settings'],
    DistrictClubSubmission: ['accountId', 'baseProfileUpdatedAt', 'claimedAt', 'claimedVia', 'approvedDiff'],
};

let _ready = false;
let _readyPromise = null;

export async function ensureClubSelfServiceSchema() {
    if (_ready) return;
    if (_readyPromise) return _readyPromise;
    _readyPromise = (async () => {
        const pairs = Object.entries(OWNED_COLUMNS).flatMap(([t, cols]) => cols.map(c => [t, c]));
        const { rows } = await db.query(
            `SELECT table_name, column_name FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
            [Object.keys(OWNED_COLUMNS)]);
        const have = new Set(rows.map(r => `${r.table_name}.${r.column_name}`));
        if (pairs.every(([t, c]) => have.has(`${t}.${c}`))) { _ready = true; return; }

        await db.query(`CREATE TABLE IF NOT EXISTS "ClubRepresentation" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "accountId" TEXT,
            "inviteEmail" TEXT,
            "profileId" TEXT NOT NULL,
            "districtNumber" INT,
            "clubSiteId" TEXT,
            position TEXT,
            "positionOther" TEXT,
            permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
            status TEXT NOT NULL DEFAULT 'pendiente_aprobacion',
            source TEXT NOT NULL DEFAULT 'formulario',
            "requestedAt" TIMESTAMPTZ DEFAULT NOW(),
            "approvedAt" TIMESTAMPTZ,
            "approvedBy" TEXT,
            "validFrom" TIMESTAMPTZ,
            "validUntil" TIMESTAMPTZ,
            "revokedAt" TIMESTAMPTZ,
            "revokedBy" TEXT,
            "decisionReason" TEXT,
            "lastActivityAt" TIMESTAMPTZ,
            "reminderSentAt" TIMESTAMPTZ,
            "createdAt" TIMESTAMPTZ DEFAULT NOW(),
            "updatedAt" TIMESTAMPTZ DEFAULT NOW()
        )`);
        await db.query(`ALTER TABLE "ClubRepresentation" ADD COLUMN IF NOT EXISTS "inviteEmail" TEXT`);
        await db.query(`ALTER TABLE "ClubRepresentation" ADD COLUMN IF NOT EXISTS "reminderSentAt" TIMESTAMPTZ`);
        await db.query(`ALTER TABLE "ClubRepresentation" ADD COLUMN IF NOT EXISTS "lastActivityAt" TIMESTAMPTZ`);
        // Una sola representación ABIERTA por cuenta y club (y por invitación y club).
        await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "ClubRepresentation_open_uniq"
            ON "ClubRepresentation" ("accountId", "profileId")
            WHERE "accountId" IS NOT NULL AND status IN ('pendiente_verificacion','pendiente_aprobacion','autorizado','suspendido')`);
        await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "ClubRepresentation_invite_uniq"
            ON "ClubRepresentation" (lower("inviteEmail"), "profileId")
            WHERE "accountId" IS NULL AND "inviteEmail" IS NOT NULL AND status IN ('pendiente_verificacion','pendiente_aprobacion','autorizado','suspendido')`);
        await db.query(`CREATE INDEX IF NOT EXISTS "ClubRepresentation_profile_idx" ON "ClubRepresentation" ("profileId", status)`);
        await db.query(`CREATE INDEX IF NOT EXISTS "ClubRepresentation_account_idx" ON "ClubRepresentation" ("accountId")`);
        await db.query(`CREATE INDEX IF NOT EXISTS "ClubRepresentation_district_idx" ON "ClubRepresentation" ("districtNumber", status)`);

        await db.query(`CREATE TABLE IF NOT EXISTS "ClubRepresentationEvent" (
            id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
            "representationId" TEXT,
            "profileId" TEXT,
            "accountId" TEXT,
            "submissionId" TEXT,
            type TEXT NOT NULL,
            actor TEXT,
            "actorKind" TEXT,
            detail JSONB DEFAULT '{}'::jsonb,
            "notifyKey" TEXT,
            "createdAt" TIMESTAMPTZ DEFAULT NOW()
        )`);
        await db.query(`ALTER TABLE "ClubRepresentationEvent" ADD COLUMN IF NOT EXISTS "notifyKey" TEXT`);
        await db.query(`CREATE INDEX IF NOT EXISTS "ClubRepresentationEvent_rep_idx" ON "ClubRepresentationEvent" ("representationId", "createdAt")`);
        await db.query(`CREATE INDEX IF NOT EXISTS "ClubRepresentationEvent_profile_idx" ON "ClubRepresentationEvent" ("profileId", "createdAt")`);
        await db.query(`CREATE INDEX IF NOT EXISTS "ClubRepresentationEvent_account_idx" ON "ClubRepresentationEvent" ("accountId", "createdAt")`);
        await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS "ClubRepresentationEvent_notify_uniq" ON "ClubRepresentationEvent" ("notifyKey") WHERE "notifyKey" IS NOT NULL`);

        await db.query(`CREATE TABLE IF NOT EXISTS "ClubSelfServiceConfig" (
            "districtNumber" INT PRIMARY KEY,
            settings JSONB NOT NULL DEFAULT '{}'::jsonb,
            "updatedBy" TEXT,
            "updatedAt" TIMESTAMPTZ DEFAULT NOW()
        )`);

        // Columnas nuevas de la solicitud (la tabla la crea el Directorio).
        const sub = await db.query(`SELECT to_regclass('public."DistrictClubSubmission"') IS NOT NULL AS t`);
        if (sub.rows[0]?.t) {
            await db.query(`ALTER TABLE "DistrictClubSubmission" ADD COLUMN IF NOT EXISTS "accountId" TEXT`);
            await db.query(`ALTER TABLE "DistrictClubSubmission" ADD COLUMN IF NOT EXISTS "baseProfileUpdatedAt" TIMESTAMPTZ`);
            await db.query(`ALTER TABLE "DistrictClubSubmission" ADD COLUMN IF NOT EXISTS "claimedAt" TIMESTAMPTZ`);
            await db.query(`ALTER TABLE "DistrictClubSubmission" ADD COLUMN IF NOT EXISTS "claimedVia" TEXT`);
            await db.query(`ALTER TABLE "DistrictClubSubmission" ADD COLUMN IF NOT EXISTS "approvedDiff" JSONB`);
            await db.query(`CREATE INDEX IF NOT EXISTS idx_dcs_account ON "DistrictClubSubmission"("accountId")`);
        }

        await migrateLegacyPortalAccountsOnce();
        _ready = true;
    })().finally(() => { _readyPromise = null; });
    return _readyPromise;
}

/**
 * Las cuentas del portal anterior (`DistrictClubAccount`, v4.1212) quedaron
 * atadas a un club SIN aprobación de nadie (el alta pública lo permitía). Cada
 * vínculo pasa UNA vez a una representación «pendiente de aprobación» por
 * correo (`inviteEmail`, sin cuenta todavía): el distrito decide. Se ata a la
 * cuenta de participante cuando esa persona demuestra el correo o entra con la
 * contraseña del portal anterior (`attachLegacyRepresentations`).
 */
async function migrateLegacyPortalAccountsOnce() {
    const done = await db.query(`SELECT 1 FROM "ClubRepresentationEvent" WHERE type = 'legacy_migration' LIMIT 1`);
    if (done.rows.length) return;
    const legacy = await db.query(`SELECT to_regclass('public."DistrictClubAccount"') IS NOT NULL AS t`);
    let migrated = 0;
    if (legacy.rows[0]?.t) {
        const { rows } = await db.query(
            `SELECT a.email, a."fullName", a."clubProfileId", p."districtNumber"
               FROM "DistrictClubAccount" a JOIN "DistrictClubProfile" p ON p.id = a."clubProfileId"
              WHERE a."clubProfileId" IS NOT NULL AND a.email IS NOT NULL`).catch(() => ({ rows: [] }));
        for (const r of rows) {
            const ins = await db.query(
                `INSERT INTO "ClubRepresentation" ("inviteEmail", "profileId", "districtNumber", position, status, source, "decisionReason")
                 VALUES (lower($1), $2, $3, 'representante', 'pendiente_aprobacion', 'portal_anterior',
                         'Cuenta del portal de autogestión anterior: el vínculo se creó sin aprobación del distrito.')
                 ON CONFLICT DO NOTHING RETURNING id`,
                [r.email, r.clubProfileId, r.districtNumber]).catch(() => ({ rows: [] }));
            if (ins.rows[0]) migrated += 1;
        }
    }
    await db.query(
        `INSERT INTO "ClubRepresentationEvent" (type, actor, "actorKind", detail) VALUES ('legacy_migration', 'sistema', 'system', $1)`,
        [JSON.stringify({ migrated })]);
}

// ── Configuración por distrito ──────────────────────────────────────────────

export async function getSelfServiceConfig(districtNumber) {
    await ensureClubSelfServiceSchema();
    const n = Number(districtNumber) || null;
    const { rows } = n
        ? await db.query(`SELECT settings, "updatedBy", "updatedAt" FROM "ClubSelfServiceConfig" WHERE "districtNumber" = $1`, [n])
        : { rows: [] };
    const config = normalizeSelfServiceConfig(rows[0]?.settings || {}, { enabledDefault: isPilotDistrict(n) });
    return { districtNumber: n, config, saved: Boolean(rows[0]), updatedBy: rows[0]?.updatedBy || null, updatedAt: rows[0]?.updatedAt || null };
}

export async function saveSelfServiceConfig(districtNumber, raw, by) {
    await ensureClubSelfServiceSchema();
    const n = Number(districtNumber);
    if (!Number.isInteger(n) || n <= 0) throw Object.assign(new Error('Distrito no válido.'), { status: 400 });
    const config = normalizeSelfServiceConfig(raw, { enabledDefault: isPilotDistrict(n) });
    await db.query(
        `INSERT INTO "ClubSelfServiceConfig" ("districtNumber", settings, "updatedBy", "updatedAt") VALUES ($1, $2, $3, NOW())
         ON CONFLICT ("districtNumber") DO UPDATE SET settings = EXCLUDED.settings, "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = NOW()`,
        [n, JSON.stringify(config), by || null]);
    await recordEvent({ type: 'config_updated', actor: by, actorKind: 'admin', detail: { districtNumber: n, config } });
    return config;
}

/** Configuración pública (lo que necesita el formulario; nada interno). */
export const publicConfigShape = (config) => ({
    enabled: config.enabled,
    authMode: config.enabled ? config.authMode : 'off',
    allowAccountCreation: config.allowAccountCreation,
    integratedLogin: config.integratedLogin,
    requireEmailVerification: config.requireEmailVerification,
    historicalRecovery: config.historicalRecovery,
    autosave: config.autosave,
    positions: config.positions,
});

// ── Bitácora ────────────────────────────────────────────────────────────────

export async function recordEvent({ representationId = null, profileId = null, accountId = null, submissionId = null, type, actor = null, actorKind = 'system', detail = {}, notifyKey = null }, client = db) {
    try {
        const { rows } = await client.query(
            `INSERT INTO "ClubRepresentationEvent" ("representationId", "profileId", "accountId", "submissionId", type, actor, "actorKind", detail, "notifyKey")
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
            [representationId, profileId, accountId, submissionId, type, actor ? String(actor).slice(0, 200) : null, actorKind, JSON.stringify(detail || {}), notifyKey]);
        return rows[0]?.id || null;
    } catch (e) {
        console.error('[club-self-service] bitácora:', e?.message);
        return null;
    }
}

// ── Cuentas (sólo lectura: la cuenta es la de «Mis eventos») ────────────────

export async function accountById(id) {
    if (!id) return null;
    const { rows } = await db.query(`SELECT * FROM "EventAttendeeAccount" WHERE id = $1 LIMIT 1`, [id]);
    return rows[0] || null;
}

export async function accountByEmail(email) {
    const mail = String(email || '').trim().toLowerCase();
    if (!mail) return null;
    const { rows } = await db.query(`SELECT * FROM "EventAttendeeAccount" WHERE lower(email) = $1 LIMIT 1`, [mail]);
    return rows[0] || null;
}

export const accountName = (a) => [a?.firstName, a?.lastName].filter(Boolean).join(' ').trim() || a?.email || '';

/**
 * Credenciales del portal anterior: si el correo NO tiene cuenta de
 * participante pero sí cuenta del portal de clubes y la contraseña coincide,
 * se crea la cuenta de participante con ESE MISMO hash (la persona sigue
 * entrando con su clave de siempre) y se le atan sus representaciones
 * heredadas, que siguen PENDIENTES de aprobación. Devuelve la cuenta o null.
 */
export async function migrateLegacyClubLogin(email, password) {
    const mail = String(email || '').trim().toLowerCase();
    if (!mail || !password) return null;
    const legacy = await db.query(`SELECT to_regclass('public."DistrictClubAccount"') IS NOT NULL AS t`).catch(() => ({ rows: [] }));
    if (!legacy.rows[0]?.t) return null;
    const { rows } = await db.query(`SELECT * FROM "DistrictClubAccount" WHERE lower(email) = $1 LIMIT 1`, [mail]);
    const old = rows[0];
    if (!old?.passwordHash) return null;
    const ok = await bcrypt.compare(String(password), old.passwordHash).catch(() => false);
    if (!ok) return null;
    const [first, ...rest] = String(old.fullName || '').trim().split(/\s+/);
    let account;
    try {
        const ins = await db.query(
            `INSERT INTO "EventAttendeeAccount" (email, "passwordHash", "firstName", "lastName", phone, role)
             VALUES ($1,$2,$3,$4,$5,'event_attendee') RETURNING *`,
            [mail, old.passwordHash, first || null, rest.join(' ') || null, old.phone || null]);
        account = ins.rows[0];
    } catch (e) {
        if (e?.code !== '23505') throw e;
        return null; // ya existe una cuenta de participante: manda la suya
    }
    await ensureClubSelfServiceSchema();
    await attachLegacyRepresentations(account, { via: 'portal_login' });
    await recordEvent({ accountId: account.id, type: 'legacy_account_migrated', actor: mail, actorKind: 'account', detail: { legacyAccountId: old.id } });
    return account;
}

/** Ata a la cuenta las representaciones por correo (heredadas o invitaciones) que aún no tienen cuenta. */
export async function attachLegacyRepresentations(account, { via = 'email_proven' } = {}) {
    if (!account?.id || !account?.email) return 0;
    try {
        await ensureClubSelfServiceSchema();
        const { rows } = await db.query(
            `UPDATE "ClubRepresentation" r SET "accountId" = $1, "updatedAt" = NOW()
              WHERE r."accountId" IS NULL AND lower(r."inviteEmail") = lower($2)
                AND r.source = 'portal_anterior'
                AND NOT EXISTS (SELECT 1 FROM "ClubRepresentation" x
                                 WHERE x."accountId" = $1 AND x."profileId" = r."profileId"
                                   AND x.status IN ('pendiente_verificacion','pendiente_aprobacion','autorizado','suspendido'))
              RETURNING id, "profileId"`,
            [account.id, account.email]);
        for (const r of rows) {
            await recordEvent({ representationId: r.id, profileId: r.profileId, accountId: account.id, type: 'legacy_attached', actor: account.email, actorKind: 'account', detail: { via } });
        }
        return rows.length;
    } catch (e) {
        console.error('[club-self-service] attachLegacyRepresentations:', e?.message);
        return 0;
    }
}

// ── Representaciones ────────────────────────────────────────────────────────

const REP_SELECT = `SELECT r.*, p."officialName", p."shortName", p."organizationType", p.slug, p."logoUrl", p.status AS "profileStatus",
        p."completionPercentage", p."updatedAt" AS "profileUpdatedAt", p."districtNumber" AS "profileDistrict",
        a.email AS "accountEmail", a."firstName" AS "accountFirstName", a."lastName" AS "accountLastName",
        a.phone AS "accountPhone", a."emailVerifiedAt" AS "accountEmailVerifiedAt", a."lastLoginAt" AS "accountLastLoginAt",
        a.status AS "accountStatus"
   FROM "ClubRepresentation" r
   JOIN "DistrictClubProfile" p ON p.id = r."profileId"
   LEFT JOIN "EventAttendeeAccount" a ON a.id = r."accountId"`;

export async function representationById(id) {
    await ensureClubSelfServiceSchema();
    const { rows } = await db.query(`${REP_SELECT} WHERE r.id = $1 LIMIT 1`, [id]);
    return rows[0] || null;
}

export async function representationsForAccount(accountId) {
    await ensureClubSelfServiceSchema();
    const { rows } = await db.query(`${REP_SELECT} WHERE r."accountId" = $1 ORDER BY r."createdAt" DESC`, [accountId]);
    return rows;
}

export async function representationsForProfile(profileId) {
    await ensureClubSelfServiceSchema();
    const { rows } = await db.query(`${REP_SELECT} WHERE r."profileId" = $1 ORDER BY r."createdAt" DESC`, [profileId]);
    return rows;
}

export async function listRepresentations({ districts = null, status = null, profileId = null, limit = 500 } = {}) {
    await ensureClubSelfServiceSchema();
    const where = []; const params = [];
    if (Array.isArray(districts)) { params.push(districts); where.push(`p."districtNumber" = ANY($${params.length}::int[])`); }
    if (profileId) { params.push(profileId); where.push(`r."profileId" = $${params.length}`); }
    if (status === 'pendientes') where.push(`r.status IN ('pendiente_verificacion','pendiente_aprobacion')`);
    else if (status === 'activos') where.push(`r.status = 'autorizado'`);
    else if (status && status !== 'all') { params.push(status); where.push(`r.status = $${params.length}`); }
    params.push(Math.min(2000, limit));
    const { rows } = await db.query(
        `${REP_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY (r.status IN ('pendiente_verificacion','pendiente_aprobacion')) DESC, r."updatedAt" DESC LIMIT $${params.length}`,
        params);
    return rows;
}

/** La representación ABIERTA de una cuenta sobre un club (la que manda para los permisos). */
export async function openRepresentation(accountId, profileId) {
    if (!accountId || !profileId) return null;
    await ensureClubSelfServiceSchema();
    const { rows } = await db.query(
        `${REP_SELECT} WHERE r."accountId" = $1 AND r."profileId" = $2
           AND r.status IN ('pendiente_verificacion','pendiente_aprobacion','autorizado','suspendido')
         ORDER BY r."createdAt" DESC LIMIT 1`, [accountId, profileId]);
    return rows[0] || null;
}

export async function profileById(id) {
    if (!id) return null;
    const { rows } = await db.query(`SELECT * FROM "DistrictClubProfile" WHERE id = $1 LIMIT 1`, [id]);
    return rows[0] || null;
}

/**
 * Pide la representación de una cuenta sobre un club. NUNCA otorga permisos:
 * queda pendiente hasta que el distrito decida. Si ya hay una abierta, la
 * devuelve (idempotente).
 */
export async function requestRepresentation({ account, profile, position = 'representante', positionOther = '', source = 'formulario', config, notifyDistrict = true }) {
    await ensureClubSelfServiceSchema();
    if (!account?.id) throw Object.assign(new Error('Inicia sesión para solicitar el acceso a tu club.'), { status: 401 });
    if (!profile?.id) throw Object.assign(new Error('Selecciona tu club del catálogo oficial.'), { status: 400 });
    const existing = await openRepresentation(account.id, profile.id);
    if (existing) return { representation: existing, created: false };

    const open = await db.query(
        `SELECT status, "accountId" FROM "ClubRepresentation"
          WHERE "profileId" = $1 AND status IN ('pendiente_verificacion','pendiente_aprobacion','autorizado','suspendido')`, [profile.id]);
    if (open.rows.length >= (config?.maxRepresentativesPerClub || 8)) {
        throw Object.assign(new Error('Este club ya tiene el máximo de representantes permitido. Escríbele al equipo distrital.'), { status: 409 });
    }
    if (config && !config.allowMultipleRepresentatives && open.rows.some(r => r.status === 'autorizado')) {
        throw Object.assign(new Error('Este club ya tiene un representante autorizado. Pídele que te invite o escríbele al equipo distrital.'), { status: 409 });
    }

    const status = config?.requireEmailVerification && !account.emailVerifiedAt
        ? REP_STATUS.PENDING_VERIFICATION : REP_STATUS.PENDING_APPROVAL;
    const pos = String(position || 'representante').slice(0, 40);
    try {
        const { rows } = await db.query(
            `INSERT INTO "ClubRepresentation" ("accountId", "profileId", "districtNumber", "clubSiteId", position, "positionOther", status, source, permissions)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'[]'::jsonb) RETURNING id`,
            [account.id, profile.id, profile.districtNumber || null, profile.clubId || null, pos, pos === 'otro' ? String(positionOther || '').slice(0, 80) : null, status, source]);
        await recordEvent({ representationId: rows[0].id, profileId: profile.id, accountId: account.id, type: 'requested', actor: account.email, actorKind: 'account', detail: { position: pos, source, status } });
        if (notifyDistrict) await notifyDistrictTeamOfRequest({ profile, account, position: positionLabel(pos, positionOther, config?.positions) }).catch(() => {});
        return { representation: await representationById(rows[0].id), created: true };
    } catch (e) {
        if (e?.code === '23505') return { representation: await openRepresentation(account.id, profile.id), created: false };
        throw e;
    }
}

/**
 * Una decisión del distrito sobre una representación, en una transacción con
 * la fila bloqueada: dos administradores no se pisan.
 */
export async function decideRepresentation(id, action, { permissions = null, validUntil, reason = '', actor = 'Administrador distrital', config = null } = {}) {
    await ensureClubSelfServiceSchema();
    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        const { rows } = await client.query(`SELECT * FROM "ClubRepresentation" WHERE id = $1 FOR UPDATE`, [id]);
        const rep = rows[0];
        if (!rep) { await client.query('ROLLBACK'); throw Object.assign(new Error('Representación no encontrada.'), { status: 404 }); }
        const plan = planRepAction(rep, action, { reason });
        if (!plan.ok) { await client.query('ROLLBACK'); throw Object.assign(new Error(plan.error), { status: 409 }); }

        const sets = ['status = $2', '"updatedAt" = NOW()'];
        const vals = [id, plan.to];
        const put = (sql, v) => { vals.push(v); sets.push(sql.replace('?', `$${vals.length}`)); };
        const allowed = config?.availablePermissions;
        if (action === 'approve' || action === 'renew') {
            const perms = normalizePermissions(permissions ?? (rep.permissions?.length ? rep.permissions : config?.defaultPermissions), allowed ? { allowed } : {});
            put('permissions = ?::jsonb', JSON.stringify(perms));
            put('"approvedAt" = ?', new Date());
            put('"approvedBy" = ?', actor);
            put('"validFrom" = COALESCE("validFrom", ?)', new Date());
            put('"validUntil" = ?', validUntil === undefined ? defaultValidUntil(config) : (validUntil ? new Date(validUntil) : null));
            put('"reminderSentAt" = ?', null);
            put('"decisionReason" = ?', reason || null);
        } else if (action === 'update_permissions') {
            put('permissions = ?::jsonb', JSON.stringify(normalizePermissions(permissions, allowed ? { allowed } : {})));
            if (validUntil !== undefined) put('"validUntil" = ?', validUntil ? new Date(validUntil) : null);
        } else if (action === 'revoke') {
            put('"revokedAt" = ?', new Date());
            put('"revokedBy" = ?', actor);
            put('"decisionReason" = ?', reason);
        } else if (action === 'reject' || action === 'suspend') {
            put('"decisionReason" = ?', reason);
        } else if (action === 'reactivate') {
            put('"decisionReason" = ?', reason || null);
        }
        await client.query(`UPDATE "ClubRepresentation" SET ${sets.join(', ')} WHERE id = $1`, vals);
        await recordEvent({
            representationId: id, profileId: rep.profileId, accountId: rep.accountId, type: action, actor, actorKind: 'admin',
            detail: { from: plan.from, to: plan.to, reason: reason || null, permissions: permissions || null, validUntil: validUntil ?? null },
        }, client);
        await client.query('COMMIT');
    } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    const updated = await representationById(id);
    if (config?.notifications !== false) await notifyRepresentationDecision(updated, action, { reason }).catch(() => {});
    return updated;
}

/**
 * El distrito INVITA a alguien a representar un club. Es una autorización
 * dada por el distrito (no la pide nadie), así que nace «autorizado»; mientras
 * la persona no acepte el enlace que le llega al correo, `accountId` sigue
 * vacío y la representación no sirve para nada (los permisos se buscan por la
 * cuenta).
 */
export async function inviteRepresentative({ profile, email, position = 'representante', permissions = null, validUntil, actor, config, origin }) {
    await ensureClubSelfServiceSchema();
    const mail = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw Object.assign(new Error('Escribe un correo válido.'), { status: 400 });
    const perms = normalizePermissions(permissions ?? config?.defaultPermissions, config?.availablePermissions ? { allowed: config.availablePermissions } : {});
    const until = validUntil === undefined ? defaultValidUntil(config) : (validUntil ? new Date(validUntil) : null);
    let repId;
    try {
        const { rows } = await db.query(
            `INSERT INTO "ClubRepresentation" ("inviteEmail", "profileId", "districtNumber", "clubSiteId", position, status, source, permissions,
                "approvedAt", "approvedBy", "validFrom", "validUntil")
             VALUES ($1,$2,$3,$4,$5,'autorizado','invitacion',$6::jsonb,NOW(),$7,NOW(),$8) RETURNING id`,
            [mail, profile.id, profile.districtNumber || null, profile.clubId || null, String(position || 'representante').slice(0, 40), JSON.stringify(perms), actor, until]);
        repId = rows[0].id;
    } catch (e) {
        if (e?.code === '23505') throw Object.assign(new Error('Ya hay una invitación abierta para ese correo en este club. Puedes reenviarla.'), { status: 409 });
        throw e;
    }
    await recordEvent({ representationId: repId, profileId: profile.id, type: 'invited', actor, actorKind: 'admin', detail: { email: mail, permissions: perms } });
    await sendInvitation(repId, { origin }).catch(e => console.error('[club-self-service] invitación:', e?.message));
    return representationById(repId);
}

export const inviteToken = (rep) => jwt.sign(
    { purpose: 'club_invite', rid: rep.id, email: String(rep.inviteEmail || '').toLowerCase() },
    JWT_SECRET, { expiresIn: '14d' });

export async function sendInvitation(repId, { origin } = {}) {
    const rep = await representationById(repId);
    if (!rep || rep.accountId || !rep.inviteEmail) throw Object.assign(new Error('Esa invitación ya fue aceptada o no existe.'), { status: 409 });
    const link = `${baseUrl(origin)}/mi-inscripcion?seccion=mi-club&invitacion=${encodeURIComponent(inviteToken(rep))}`;
    await sendMail({
        to: rep.inviteEmail,
        subject: `Te invitaron a administrar ${rep.officialName}`,
        title: 'Te invitaron a administrar la información de tu club',
        body: `<p>El equipo del Distrito ${rep.profileDistrict || ''} te autorizó como representante de <strong>${esc(rep.officialName)}</strong> en el Directorio Distrital de Clubes.</p>
               <p>Entra con tu cuenta de Club Platform (o créala con este mismo correo) y acepta la invitación para actualizar la información institucional, fotografías y proyectos del club.</p>`,
        cta: { href: link, label: 'Aceptar la invitación' },
        foot: 'El enlace vence en 14 días. Si no esperabas esta invitación, puedes ignorar este correo.',
    });
    await recordEvent({ representationId: rep.id, profileId: rep.profileId, type: 'invite_sent', actorKind: 'system', detail: { to: rep.inviteEmail } });
}

/** La persona abrió el enlace de invitación con su sesión: la representación pasa a su cuenta. */
export async function acceptInvitation(token, account) {
    let payload;
    try { payload = jwt.verify(String(token || ''), JWT_SECRET); }
    catch { throw Object.assign(new Error('La invitación venció o no es válida. Pide al distrito que la reenvíe.'), { status: 400 }); }
    if (payload?.purpose !== 'club_invite' || !payload.rid) throw Object.assign(new Error('Enlace no válido.'), { status: 400 });
    await ensureClubSelfServiceSchema();
    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        const { rows } = await client.query(`SELECT * FROM "ClubRepresentation" WHERE id = $1 FOR UPDATE`, [payload.rid]);
        const rep = rows[0];
        if (!rep || String(rep.inviteEmail || '').toLowerCase() !== payload.email) { await client.query('ROLLBACK'); throw Object.assign(new Error('La invitación ya no está disponible.'), { status: 409 }); }
        if (rep.accountId) {
            await client.query('ROLLBACK');
            if (rep.accountId === account.id) return { representation: await representationById(rep.id), already: true };
            throw Object.assign(new Error('Esta invitación ya fue aceptada con otra cuenta.'), { status: 409 });
        }
        if (!REP_OPEN_STATUSES.includes(rep.status)) { await client.query('ROLLBACK'); throw Object.assign(new Error('La invitación fue revocada.'), { status: 409 }); }
        // Si la cuenta ya pidió acceso a ese club, la invitación la reemplaza.
        await client.query(
            `UPDATE "ClubRepresentation" SET status = 'revocado', "revokedAt" = NOW(), "revokedBy" = 'sistema',
                    "decisionReason" = 'Reemplazada por la invitación del distrito.', "updatedAt" = NOW()
              WHERE "accountId" = $1 AND "profileId" = $2 AND id <> $3
                AND status IN ('pendiente_verificacion','pendiente_aprobacion')`,
            [account.id, rep.profileId, rep.id]);
        await client.query(`UPDATE "ClubRepresentation" SET "accountId" = $1, "updatedAt" = NOW() WHERE id = $2`, [account.id, rep.id]);
        await recordEvent({ representationId: rep.id, profileId: rep.profileId, accountId: account.id, type: 'invite_accepted', actor: account.email, actorKind: 'account', detail: { inviteEmail: rep.inviteEmail } }, client);
        await client.query('COMMIT');
        // Abrió el enlace que llegó a ese correo: si es el de su cuenta, el correo es suyo.
        if (String(account.email).toLowerCase() === payload.email) {
            await db.query(`UPDATE "EventAttendeeAccount" SET "emailVerifiedAt" = COALESCE("emailVerifiedAt", NOW()) WHERE id = $1`, [account.id]).catch(() => {});
        }
        return { representation: await representationById(rep.id), already: false };
    } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
    } finally {
        client.release();
    }
}

/** Marca actividad (para «última actividad» del panel). */
export async function touchRepresentation(repId) {
    if (!repId) return;
    await db.query(`UPDATE "ClubRepresentation" SET "lastActivityAt" = NOW() WHERE id = $1`, [repId]).catch(() => {});
}

// ── Recordatorios de vigencia (oportunistas) ────────────────────────────────

let _lastSweep = 0;
export async function sweepRenewalReminders({ force = false } = {}) {
    if (!force && Date.now() - _lastSweep < 6 * 3600 * 1000) return 0;
    _lastSweep = Date.now();
    await ensureClubSelfServiceSchema();
    const { rows } = await db.query(
        `${REP_SELECT} WHERE r.status = 'autorizado' AND r."accountId" IS NOT NULL AND r."validUntil" IS NOT NULL
            AND r."reminderSentAt" IS NULL AND r."validUntil" > NOW() AND r."validUntil" < NOW() + interval '120 days'`);
    let sent = 0;
    for (const rep of rows) {
        const { config } = await getSelfServiceConfig(rep.profileDistrict);
        if (!config.notifications || !config.renewalReminderDays) continue;
        const days = daysToExpiry(rep);
        if (days === null || days > config.renewalReminderDays) continue;
        await notifyAccount(rep.accountEmail, {
            key: `renewal:${rep.id}:${new Date(rep.validUntil).toISOString().slice(0, 10)}`,
            subject: `Tu acceso a ${rep.officialName} vence en ${days} días`,
            title: 'Tu representación está próxima a vencer',
            body: `<p>Tu autorización para administrar <strong>${esc(rep.officialName)}</strong> vence el ${new Date(rep.validUntil).toLocaleDateString('es-CO')}. Si continúas en el cargo, pide al equipo distrital que la renueve.</p>`,
            ctaPath: '/mi-inscripcion?seccion=mi-club',
            meta: { representationId: rep.id, profileId: rep.profileId, accountId: rep.accountId },
        });
        await db.query(`UPDATE "ClubRepresentation" SET "reminderSentAt" = NOW() WHERE id = $1`, [rep.id]);
        sent += 1;
    }
    return sent;
}

// ── Avisos por correo (sin duplicados; nunca con contraseñas) ───────────────

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const baseUrl = (origin) => {
    const o = String(origin || '').trim();
    return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o)
        ? o.replace(/\/$/, '') : 'https://app.clubplatform.org';
};

async function sendMail({ to, subject, title, body, cta = null, foot = '' }) {
    const html = `<div style="font-family:'Open Sans',Arial,sans-serif;max-width:560px;margin:0 auto;color:#1f2937">
        <h2 style="color:#17458F">${esc(title)}</h2>${body}
        ${cta ? `<p><a href="${esc(cta.href)}" style="display:inline-block;background:#17458F;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(cta.label)}</a></p>` : ''}
        ${foot ? `<p style="font-size:13px;color:#6b7280">${esc(foot)}</p>` : ''}
        <p style="font-size:12px;color:#9ca3af">Directorio Distrital de Clubes · Club Platform</p></div>`;
    return EmailService.sendPlatformEmail({ to, from: SENDER, subject, html });
}

/**
 * Un aviso a la persona, una sola vez por `key` (la llave única de la
 * bitácora lo garantiza aun con dos instancias a la vez).
 */
export async function notifyAccount(email, { key, subject, title, body, ctaPath = '/mi-inscripcion?seccion=mi-club', ctaLabel = 'Ir a Mi Club', origin, meta = {} }) {
    if (!email) return false;
    const eventId = await recordEvent({ ...meta, type: 'notified', actorKind: 'system', detail: { subject, to: email }, notifyKey: key });
    if (!eventId) return false;   // ya se había enviado
    await sendMail({ to: email, subject, title, body, cta: { href: `${baseUrl(origin)}${ctaPath}`, label: ctaLabel } })
        .catch(e => console.error('[club-self-service] aviso:', e?.message));
    return true;
}

async function notifyRepresentationDecision(rep, action, { reason }) {
    if (!rep?.accountEmail) return;
    const club = esc(rep.officialName);
    const map = {
        approve: ['Ya puedes administrar la información de tu club', `<p>Hola, ${esc(rep.accountFirstName || '')}:</p><p>Tu vinculación como representante autorizado de <strong>${club}</strong> ha sido aprobada.</p><p>Desde tu panel personal de Club Platform podrás actualizar la información institucional, fotografías, proyectos y contenidos de tu club, así como consultar el estado de tus solicitudes.</p><p>Rotary Distrito ${esc(rep.profileDistrict || '')}.</p>`],
        renew: ['Tu representación fue renovada', `<p>El distrito renovó tu autorización para administrar <strong>${club}</strong>.</p>`],
        reject: ['Tu solicitud de representación no fue aprobada', `<p>El distrito revisó tu solicitud para administrar <strong>${club}</strong> y no la aprobó.</p><p><strong>Motivo:</strong> ${esc(reason)}</p>`],
        suspend: ['Tu acceso al club fue suspendido', `<p>Tu acceso para administrar <strong>${club}</strong> fue suspendido temporalmente.</p><p><strong>Motivo:</strong> ${esc(reason)}</p><p>Tu cuenta y tus inscripciones a eventos no cambian.</p>`],
        revoke: ['Tu acceso al club fue revocado', `<p>Tu acceso para administrar <strong>${club}</strong> fue revocado.</p><p><strong>Motivo:</strong> ${esc(reason)}</p><p>Tu cuenta personal y tus inscripciones a eventos no cambian.</p>`],
        reactivate: ['Tu acceso al club fue reactivado', `<p>Tu acceso para administrar <strong>${club}</strong> fue reactivado.</p>`],
    };
    const m = map[action];
    if (!m) return;
    await notifyAccount(rep.accountEmail, {
        key: `rep:${rep.id}:${action}:${new Date(rep.updatedAt).getTime()}`,
        subject: m[0], title: m[0], body: m[1],
        meta: { representationId: rep.id, profileId: rep.profileId, accountId: rep.accountId },
    });
}

/** Aviso al equipo distrital: hay una solicitud de representación por revisar. */
async function notifyDistrictTeamOfRequest({ profile, account, position }) {
    const to = String(process.env.CLUB_SELF_SERVICE_ADMIN_EMAILS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!to.length) return;
    await sendMail({
        to: to.join(','),
        subject: `Solicitud de representación: ${profile.officialName}`,
        title: 'Nueva solicitud de representación',
        body: `<p><strong>${esc(accountName(account))}</strong> (${esc(account.email)}) solicita administrar <strong>${esc(profile.officialName)}</strong> como ${esc(position)}.</p><p>Revísala en Rotary en Acción → Directorio de Clubes → Representantes.</p>`,
    });
}

/** Aviso al dueño de una solicitud cuando cambia su estado. */
export async function notifySubmissionStatus(sub, status, { feedback = '', origin } = {}) {
    if (!sub?.accountId) return false;
    const account = await accountById(sub.accountId);
    if (!account?.email) return false;
    const club = esc(sub.clubName);
    const map = {
        recibida: ['Recibimos la información de tu club', `<p>Hemos recibido la información de <strong>${club}</strong>. Podrás consultar su estado desde tu panel personal.</p>`],
        en_revision: ['Tu solicitud está en revisión', `<p>El equipo distrital está revisando la información de <strong>${club}</strong>.</p>`],
        correcciones_solicitadas: ['El distrito solicitó algunos ajustes', `<p>El administrador ha solicitado algunos ajustes a la información de <strong>${club}</strong>. Ingresa a tu panel para revisar las observaciones.</p>${feedback ? `<p><strong>Observaciones:</strong> ${esc(feedback)}</p>` : ''}`],
        aprobada: ['La información de tu club fue publicada', `<p>La información de <strong>${club}</strong> ha sido actualizada en el Directorio Distrital.</p>`],
        rechazada: ['Tu solicitud no fue aprobada', `<p>El distrito no aprobó la solicitud de <strong>${club}</strong>.</p>${feedback ? `<p><strong>Motivo:</strong> ${esc(feedback)}</p>` : ''}`],
    };
    const m = map[status];
    if (!m) return false;
    return notifyAccount(account.email, {
        key: `sub:${sub.id}:${status}:${Date.now() - (Date.now() % 60000)}`,
        subject: m[0], title: m[0], body: m[1], origin,
        meta: { submissionId: sub.id, profileId: sub.profileId, accountId: sub.accountId },
    });
}

/** Correo de «Recuperar mi registro anterior»: llega al correo con que se envió. */
export async function sendRecoveryLink({ to, account, submissionIds, origin }) {
    const token = jwt.sign({ purpose: 'club_claim', sub: account.id, sids: submissionIds, email: String(to).toLowerCase() }, JWT_SECRET, { expiresIn: '2h' });
    const link = `${baseUrl(origin)}/mi-inscripcion?seccion=mi-club&recuperar=${encodeURIComponent(token)}`;
    await sendMail({
        to,
        subject: 'Recupera la información que enviaste de tu club',
        title: 'Vincula tu registro anterior a tu cuenta',
        body: `<p>Recibimos una solicitud para vincular a la cuenta <strong>${esc(account.email)}</strong> ${submissionIds.length === 1 ? 'una solicitud' : `${submissionIds.length} solicitudes`} del Directorio Distrital de Clubes enviada${submissionIds.length === 1 ? '' : 's'} con este correo.</p><p>Si fuiste tú, ábrelo con la sesión iniciada:</p>`,
        cta: { href: link, label: 'Vincular a mi cuenta' },
        foot: 'El enlace vence en 2 horas. Vincular tu registro no te da permisos sobre el club: esos los aprueba el distrito.',
    });
}

export const verifyRecoveryToken = (token) => {
    try {
        const p = jwt.verify(String(token || ''), JWT_SECRET);
        return p?.purpose === 'club_claim' && Array.isArray(p.sids) ? p : null;
    } catch { return null; }
};

/** Vista de una representación para la PERSONA (sin notas de otros, sin ids de cuentas ajenas). */
export const ownRepresentationView = (r, now = new Date()) => {
    const st = effectiveStatus(r, now);
    return {
        id: r.id,
        profileId: r.profileId,
        club: {
            id: r.profileId, officialName: r.officialName, shortName: r.shortName, organizationType: r.organizationType,
            slug: r.slug, logoUrl: r.logoUrl, status: r.profileStatus, completionPercentage: r.completionPercentage,
            districtNumber: r.profileDistrict, updatedAt: r.profileUpdatedAt,
            publicPath: r.slug && r.profileStatus === 'published' ? `/clubes/${r.organizationType || 'rotary'}/${r.slug}` : null,
        },
        position: r.position, positionOther: r.positionOther,
        status: st, statusLabel: REP_STATUS_LABELS[st] || st,
        permissions: st === 'autorizado' ? (r.permissions || []) : [],
        source: r.source,
        requestedAt: r.requestedAt, approvedAt: r.approvedAt, validUntil: r.validUntil,
        daysToExpiry: daysToExpiry(r, now),
        reason: ['rechazado', 'suspendido', 'revocado'].includes(st) ? r.decisionReason : null,
    };
};

/** Vista ADMINISTRATIVA (para el distrito). */
export const adminRepresentationView = (r, now = new Date()) => {
    const st = effectiveStatus(r, now);
    return {
        id: r.id, profileId: r.profileId, officialName: r.officialName, organizationType: r.organizationType,
        districtNumber: r.profileDistrict,
        accountId: r.accountId || null,
        name: r.accountId ? accountName({ firstName: r.accountFirstName, lastName: r.accountLastName, email: r.accountEmail }) : null,
        email: r.accountEmail || r.inviteEmail || null,
        phone: r.accountPhone || null,
        emailVerified: Boolean(r.accountEmailVerifiedAt),
        accountSuspended: r.accountStatus === 'suspended',
        invitePending: !r.accountId && Boolean(r.inviteEmail),
        position: r.position, positionOther: r.positionOther,
        status: st, statusLabel: REP_STATUS_LABELS[st] || st,
        permissions: r.permissions || [],
        source: r.source,
        requestedAt: r.requestedAt, approvedAt: r.approvedAt, approvedBy: r.approvedBy,
        validFrom: r.validFrom, validUntil: r.validUntil, daysToExpiry: daysToExpiry(r, now),
        revokedAt: r.revokedAt, revokedBy: r.revokedBy, reason: r.decisionReason,
        lastActivityAt: r.lastActivityAt || r.accountLastLoginAt || null,
        createdAt: r.createdAt, updatedAt: r.updatedAt,
    };
};

export async function repHistory(repId) {
    const { rows } = await db.query(
        `SELECT type, actor, "actorKind", detail, "createdAt" FROM "ClubRepresentationEvent"
          WHERE "representationId" = $1 ORDER BY "createdAt" ASC`, [repId]);
    return rows;
}

export default {
    ensureClubSelfServiceSchema, getSelfServiceConfig, saveSelfServiceConfig, publicConfigShape, recordEvent,
    accountById, accountByEmail, migrateLegacyClubLogin, attachLegacyRepresentations, representationById,
    representationsForAccount, representationsForProfile, listRepresentations, openRepresentation, profileById,
    requestRepresentation, decideRepresentation, inviteRepresentative, sendInvitation, acceptInvitation,
    touchRepresentation, sweepRenewalReminders, notifyAccount, notifySubmissionStatus, sendRecoveryLink,
    verifyRecoveryToken, ownRepresentationView, adminRepresentationView, repHistory, OWNED_COLUMNS, accountName, inviteToken,
};
