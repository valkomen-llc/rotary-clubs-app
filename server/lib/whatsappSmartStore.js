// La I/O del módulo «WhatsApp Inteligente» (v4.1410). El CRITERIO vive en
// `whatsappSmart.js` (puro); las conexiones, sus agentes y su emisor son los de
// Comunicaciones CRM (`whatsappConnectionStore.js`, `crmController.js`).
//
// ⚠️ EL SITIO SALE DEL TOKEN. Toda función que lee o escribe una línea recibe
// `clubId` y lo pone en el WHERE: para quien pregunta por una línea ajena, esa
// línea no existe (404, no 403).
import crypto from 'crypto';
import db from './db.js';
import { ensureWhatsAppSmartSchema } from './ensureWhatsAppSmartSchema.js';
import {
  PURPOSES, CONNECTION_TYPES, SESSION_STATES, shapePolicy, effectiveRole,
  mapEvolutionState, sessionTransitionAlert, normalizeEvolutionUpsert,
  normalizeEvolutionStatusUpdate, extractEvolutionText, addressFromKey,
  evolutionRecipient, safeEqual, clampGroupWindow, DEFAULT_GROUP_WINDOW_SECONDS,
  ENTRY_SECTIONS, suggestedSources, classifyIntent, INTENTS,
  QR_PLACEHOLDER_NAME, autoLineName, isReusablePendingQrLine,
} from './whatsappSmart.js';
import { publicConnection } from './whatsappConnections.js';
import {
  getConnection, insertConnection, updateConnection, setConnectionStatus,
  deleteConnection, getConnectionAgent, upsertConnectionAgent, markOutbound,
  markInbound, markError, sealToken, openToken,
} from './whatsappConnectionStore.js';

const uuid = () => crypto.randomUUID();
const jsonb = (v) => JSON.stringify(v ?? {});

// ── Bitácora ───────────────────────────────────────────────────────────────

export async function audit({ clubId, connectionId = null, user = null, action, detail = {} }) {
  try {
    await ensureWhatsAppSmartSchema();
    await db.query(
      `INSERT INTO "WhatsAppSmartAudit" (id,"clubId","connectionId","actorId","actorName",action,detail)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [uuid(), clubId, connectionId, user?.id || null, user?.name || user?.email || null, String(action).slice(0, 80), jsonb(detail)]
    );
  } catch (err) {
    console.warn('[WA-Smart] No se pudo registrar en la bitácora:', err.message);
  }
}

export async function listAudit(clubId, { connectionId = null, limit = 100 } = {}) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(
    `SELECT id,"connectionId","actorName",action,detail,"createdAt" FROM "WhatsAppSmartAudit"
     WHERE "clubId"=$1 AND ($2::text IS NULL OR "connectionId"=$2) AND action <> 'diagnostic.evolution_error'
     ORDER BY "createdAt" DESC LIMIT $3`,
    [clubId, connectionId, Math.min(500, Math.max(1, limit))]
  );
  return r.rows;
}

/** Registra un fallo técnico en el sistema central de diagnóstico (sin secretos). */
export async function recordDiagnostic({ clubId, connectionId = null, user = null, operation = 'unknown', err = null, providerState = null, attempts = 1 }) {
  try {
    await audit({
      clubId,
      connectionId,
      user,
      action: 'diagnostic.evolution_error',
      detail: {
        correlationId: err?.correlationId || null,
        httpStatus: err?.httpStatus ?? err?.status ?? null,
        code: err?.code || null,
        operation: err?.step || operation,
        authScope: err?.authScope || null,
        serverId: err?.serverId || 'default',
        providerState: providerState || null,
        attempts,
        cause: String(err?.technicalMessage || err?.message || 'Error sin detalle').slice(0, 600),
      },
    });
  } catch { /* el diagnóstico nunca puede romper el flujo principal */ }
}

/** Diagnósticos técnicos recientes (exclusivo superadministrador). */
export async function listDiagnostics({ limit = 50 } = {}) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(
    `SELECT a.id, a."clubId", c.name AS "clubName", a."connectionId", w."displayName" AS "lineName",
            a."actorName", a.detail, a."createdAt"
     FROM "WhatsAppSmartAudit" a
     LEFT JOIN "Club" c ON c.id = a."clubId"
     LEFT JOIN "WhatsAppConnection" w ON w.id = a."connectionId"
     WHERE a.action = 'diagnostic.evolution_error'
     ORDER BY a."createdAt" DESC LIMIT $1`,
    [Math.min(200, Math.max(1, limit))]
  );
  return r.rows;
}

// ── Política (superadministrador) ──────────────────────────────────────────

export async function getPolicy(clubId) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(`SELECT policy,"updatedAt","updatedBy" FROM "WhatsAppSmartPolicy" WHERE "clubId"=$1`, [clubId]);
  const saved = r.rows[0]?.policy || null;
  const base = shapePolicy(saved || {});
  // v4.1413 — Caso piloto: el club piloto tiene la vinculación por QR
  // AUTORIZADA de fábrica (decisión expresa del administrador de la
  // plataforma, 2026-12-01). Una política GUARDADA manda siempre: si el
  // superadministrador la cambia en Administración central, queda la suya.
  if (!saved) {
    try {
      const { isWhatsappSmartPilotClub } = await import('./siteModulesSpec.js');
      const club = (await db.query(`SELECT name, subdomain, domain FROM "Club" WHERE id=$1`, [clubId])).rows[0];
      if (isWhatsappSmartPilotClub(club)) base.qrAuthorized = true;
    } catch { /* sin club: la política de fábrica */ }
  }
  return { ...base, _saved: !!r.rows[0], _updatedAt: r.rows[0]?.updatedAt || null };
}

export async function savePolicy(clubId, raw, user) {
  await ensureWhatsAppSmartSchema();
  const current = await getPolicy(clubId);
  const { _saved, _updatedAt, ...base } = current;
  const next = shapePolicy({ ...base, ...raw });
  await db.query(
    `INSERT INTO "WhatsAppSmartPolicy" ("clubId",policy,"updatedBy","updatedAt") VALUES ($1,$2::jsonb,$3,NOW())
     ON CONFLICT ("clubId") DO UPDATE SET policy=EXCLUDED.policy,"updatedBy"=EXCLUDED."updatedBy","updatedAt"=NOW()`,
    [clubId, jsonb(next), user?.id || null]
  );
  // Suspender la organización suspende sus líneas (dejan de responder; siguen
  // guardando lo que entra). Reactivarla NO las reactiva solas: cada línea
  // vuelve cuando su responsable lo decide.
  if (next.suspended && !base.suspended) {
    const lines = await db.query(`SELECT "connectionId" FROM "WhatsAppSmartLine" WHERE "clubId"=$1`, [clubId]);
    for (const l of lines.rows) await setConnectionStatus(l.connectionId, 'paused', { clubId }).catch(() => {});
  }
  await audit({ clubId, user, action: 'policy.update', detail: { before: base, after: next } });
  return next;
}

/** Para el superadministrador: las organizaciones con el módulo y su uso. */
export async function listOrganizations() {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(`
    SELECT c.id, c.name, c.type, p.policy, p."updatedAt" AS "policyUpdatedAt",
      (SELECT COUNT(*)::int FROM "WhatsAppSmartLine" l WHERE l."clubId"=c.id) AS lines,
      (SELECT COUNT(*)::int FROM "WhatsAppSmartSession" s WHERE s."clubId"=c.id AND s.state='connected') AS connected,
      (SELECT COUNT(*)::int FROM "WhatsAppSmartSession" s WHERE s."clubId"=c.id AND s.state IN ('pending_config','awaiting_link','connecting')) AS pending,
      (SELECT COUNT(*)::int FROM "WhatsAppSmartSession" s WHERE s."clubId"=c.id AND s.state IN ('disconnected','expired','auth_required','error')) AS "needsAttention",
      (SELECT COUNT(*)::int FROM "WhatsAppSmartLine" l JOIN "WhatsAppConnectionAgent" a ON a."connectionId"=l."connectionId" WHERE l."clubId"=c.id AND a.enabled = true) AS "assistantsActive",
      (SELECT COUNT(*)::int FROM "WhatsAppInboundTrace" t WHERE t."clubId"=c.id AND t.outcome='replied' AND t.action IN ('agent','agent_fallback') AND t."receivedAt" > NOW() - INTERVAL '30 days') AS "aiReplies30d",
      (SELECT MAX(COALESCE(s."lastSeenAt", s."updatedAt")) FROM "WhatsAppSmartSession" s WHERE s."clubId"=c.id) AS "lastActivityAt"
    FROM "Club" c
    LEFT JOIN "WhatsAppSmartPolicy" p ON p."clubId"=c.id
    WHERE p."clubId" IS NOT NULL OR EXISTS (SELECT 1 FROM "WhatsAppSmartLine" l WHERE l."clubId"=c.id)
    ORDER BY c.name ASC`);
  return r.rows.map((x) => ({ ...x, policy: shapePolicy(x.policy || {}) }));
}

/** Búsqueda de organizaciones para habilitar una nueva (superadministrador). */
export async function searchClubs(term) {
  const t = String(term || '').trim();
  if (t.length < 2) return [];
  const r = await db.query(
    `SELECT id, name, type, city FROM "Club" WHERE unaccent(lower(name)) LIKE unaccent(lower($1)) ORDER BY name LIMIT 15`,
    [`%${t}%`]
  ).catch(async () => db.query(
    `SELECT id, name, type, city FROM "Club" WHERE lower(name) LIKE lower($1) ORDER BY name LIMIT 15`,
    [`%${t}%`]
  ));
  return r.rows;
}

// ── Miembros y acceso ──────────────────────────────────────────────────────

export async function getMembership(clubId, userId) {
  if (!clubId || !userId) return null;
  await ensureWhatsAppSmartSchema();
  const r = await db.query(`SELECT * FROM "WhatsAppSmartMember" WHERE "clubId"=$1 AND "userId"=$2`, [clubId, userId]);
  return r.rows[0] || null;
}

/**
 * El acceso de quien llama. `clubId` sale del token; el operador de la
 * plataforma puede pedir otro sitio por `?clubId=` (supervisión).
 */
export async function resolveAccess(req) {
  const user = req.user || {};
  const isOperator = user.role === 'administrator' || user.role === 'superadmin';
  const clubId = isOperator ? (req.query?.clubId || req.headers['x-club-id'] || user.clubId || null) : (user.clubId || null);
  if (!clubId) return { clubId: null, role: isOperator ? 'platform' : null, connectionIds: [] };
  const member = isOperator ? null : await getMembership(clubId, user.id);
  const role = effectiveRole({ userRole: user.role, membershipRole: member?.role || null });
  const connectionIds = Array.isArray(member?.connectionIds) ? member.connectionIds : [];
  return { clubId, role, connectionIds, isOperator };
}

export async function listMembers(clubId) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(
    `SELECT m.id, m."userId", m.role, m."connectionIds", m."createdAt", u.name, u.email
     FROM "WhatsAppSmartMember" m LEFT JOIN "User" u ON u.id = m."userId"
     WHERE m."clubId"=$1 ORDER BY u.name NULLS LAST, u.email`,
    [clubId]
  );
  return r.rows;
}

/** Las personas del sitio que se pueden inscribir (usuarios del panel del club). */
export async function listSiteUsers(clubId) {
  const r = await db.query(
    `SELECT id, name, email, role FROM "User" WHERE "clubId"=$1 ORDER BY name NULLS LAST, email LIMIT 300`,
    [clubId]
  ).catch(() => ({ rows: [] }));
  return r.rows;
}

export async function upsertMember(clubId, { userId, role, connectionIds = [] }, actor) {
  await ensureWhatsAppSmartSchema();
  // La persona TIENE que ser del sitio: inscribir a alguien de otro club le
  // abriría conversaciones ajenas.
  const u = await db.query(`SELECT id FROM "User" WHERE id=$1 AND "clubId"=$2`, [userId, clubId]);
  if (!u.rows.length) { const e = new Error('Esa persona no pertenece a este sitio.'); e.status = 404; throw e; }
  const ids = Array.isArray(connectionIds) ? connectionIds.map(String).slice(0, 50) : [];
  const r = await db.query(
    `INSERT INTO "WhatsAppSmartMember" (id,"clubId","userId",role,"connectionIds","createdBy","createdAt","updatedAt")
     VALUES ($1,$2,$3,$4,$5::jsonb,$6,NOW(),NOW())
     ON CONFLICT ("clubId","userId") DO UPDATE SET role=EXCLUDED.role,"connectionIds"=EXCLUDED."connectionIds","updatedAt"=NOW()
     RETURNING *`,
    [uuid(), clubId, userId, role, JSON.stringify(ids), actor?.id || null]
  );
  await audit({ clubId, user: actor, action: 'member.upsert', detail: { userId, role, connectionIds: ids } });
  return r.rows[0];
}

export async function deleteMember(clubId, memberId, actor) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(`DELETE FROM "WhatsAppSmartMember" WHERE id=$1 AND "clubId"=$2 RETURNING "userId"`, [memberId, clubId]);
  if (r.rows.length) await audit({ clubId, user: actor, action: 'member.delete', detail: { userId: r.rows[0].userId } });
  return r.rows.length > 0;
}

// ── Las líneas ─────────────────────────────────────────────────────────────

const LINE_COLS = `l."connectionId", l."clubId", l.purpose, l."entityType", l."entityId", l."entityName",
  l.description, l."ownerUserId", l."ownerName", l."createdBy", l.assistant, l.sources, l."simulatedAt",
  l."realTestAt", l."activatedAt", l."createdAt" AS "lineCreatedAt"`;

/** Opciones internas para hablar con Evolution por una sesión (nunca salen al navegador). */
export function sessionCallOpts(session) {
  if (!session) return {};
  const opened = session.instanceTokenEnc ? openToken(session.instanceTokenEnc) : { token: null };
  return {
    serverUrl: session.serverUrl || null,
    instanceToken: opened.token || null,
  };
}

/** Guarda el servidor asignado, el token individual cifrado y la marca de webhook. */
export async function saveSessionProvisioning(connectionId, { serverId = null, serverUrl = null, instanceToken = null, webhookConfigured = false } = {}) {
  await ensureWhatsAppSmartSchema();
  const sealed = instanceToken ? sealToken(instanceToken) : null;
  await db.query(
    `UPDATE "WhatsAppSmartSession" SET
       "serverId"=COALESCE($2,"serverId"),
       "serverUrl"=COALESCE($3,"serverUrl"),
       "instanceTokenEnc"=COALESCE($4,"instanceTokenEnc"),
       "webhookConfiguredAt"=CASE WHEN $5 THEN NOW() ELSE "webhookConfiguredAt" END,
       "updatedAt"=NOW()
     WHERE "connectionId"=$1`,
    [connectionId, serverId || null, serverUrl || null, sealed?.value || null, !!webhookConfigured]
  ).catch(() => {});
}

function publicSession(s) {
  if (!s) return null;
  const st = SESSION_STATES[s.state] ? s.state : 'pending_config';
  return {
    provider: s.provider,
    state: st,
    stateLabel: SESSION_STATES[st].label,
    tone: SESSION_STATES[st].tone,
    phone: s.phone || null,
    profileName: s.profileName || null,
    profilePicUrl: s.profilePicUrl || null,
    sessionId: s.instanceName || null,
    serverId: s.serverId || 'default',
    webhookConfigured: !!s.webhookConfiguredAt,
    qrIssuedAt: s.qrIssuedAt || null,
    lastQrAt: s.lastQrAt || null,
    connectedAt: s.connectedAt || null,
    lastSeenAt: s.lastSeenAt || null,
    lastStateAt: s.lastStateAt || null,
    lastError: s.lastError || null,
  };
}

/** La forma pública de una línea: conexión (sin token), perfil, sesión y agente. */
export function publicLine({ connection, line, session, agent }) {
  const assistant = line?.assistant && typeof line.assistant === 'object' ? line.assistant : {};
  const { probe, ...assistantPublic } = assistant;
  return {
    ...publicConnection(connection),
    type: connection?.webhookProvider || 'meta_cloud',
    typeLabel: CONNECTION_TYPES[connection?.webhookProvider]?.short || 'Business Platform',
    purpose: line?.purpose || 'club',
    purposeLabel: PURPOSES[line?.purpose]?.label || PURPOSES.club.label,
    entityType: line?.entityType || null,
    entityId: line?.entityId || null,
    entityName: line?.entityName || null,
    description: line?.description || null,
    ownerUserId: line?.ownerUserId || null,
    ownerName: line?.ownerName || null,
    createdBy: line?.createdBy || null,
    assistant: assistantPublic,
    probePending: probe?.code ? { code: probe.code, issuedAt: probe.issuedAt } : null,
    sources: Array.isArray(line?.sources) ? line.sources : [],
    simulatedAt: line?.simulatedAt || null,
    realTestAt: line?.realTestAt || null,
    activatedAt: line?.activatedAt || null,
    session: publicSession(session),
    agentConfig: agent ? {
      enabled: !!agent.enabled, name: agent.name, modelSlug: agent.modelSlug,
      useKnowledge: agent.useKnowledge !== false, historyLimit: agent.historyLimit,
      humanPauseMinutes: agent.humanPauseMinutes, fallbackMessage: agent.fallbackMessage || '',
      systemPrompt: agent.systemPrompt || '', temperature: agent.temperature, maxTokens: agent.maxTokens,
      updatedAt: agent.updatedAt,
    } : null,
  };
}

export async function listLines(clubId, { connectionIds = null } = {}) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(
    `SELECT ${LINE_COLS} FROM "WhatsAppSmartLine" l WHERE l."clubId"=$1 ORDER BY l."createdAt" ASC`,
    [clubId]
  );
  const out = [];
  for (const line of r.rows) {
    if (Array.isArray(connectionIds) && connectionIds.length && !connectionIds.includes(line.connectionId)) continue;
    const full = await getLine(clubId, line.connectionId, { line });
    if (full) out.push(full);
  }
  return out;
}

export async function getLineRaw(clubId, connectionId) {
  await ensureWhatsAppSmartSchema();
  const connection = await getConnection(connectionId, { clubId });
  if (!connection) return null;
  const [lineR, sessionR, agent] = await Promise.all([
    db.query(`SELECT ${LINE_COLS} FROM "WhatsAppSmartLine" l WHERE l."connectionId"=$1 AND l."clubId"=$2`, [connectionId, clubId]),
    db.query(`SELECT * FROM "WhatsAppSmartSession" WHERE "connectionId"=$1`, [connectionId]),
    getConnectionAgent(connectionId),
  ]);
  const line = lineR.rows[0];
  if (!line) return null; // una conexión del CRM que no es del módulo
  return { connection, line, session: sessionR.rows[0] || null, agent };
}

export async function getLine(clubId, connectionId, { line = null } = {}) {
  const raw = await getLineRaw(clubId, connectionId);
  if (!raw) return null;
  return publicLine(raw);
}

/** El perfil de una línea por su conexión, para el motor (sin acotar por sitio). */
export async function lineForConnection(connectionId) {
  if (!connectionId) return null;
  try {
    await ensureWhatsAppSmartSchema();
    const r = await db.query(`SELECT ${LINE_COLS} FROM "WhatsAppSmartLine" l WHERE l."connectionId"=$1`, [connectionId]);
    return r.rows[0] || null;
  } catch { return null; }
}

export async function countLines(clubId) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(`SELECT COUNT(*)::int AS n FROM "WhatsAppSmartLine" WHERE "clubId"=$1`, [clubId]);
  return r.rows[0]?.n || 0;
}

export async function countActiveAssistants(clubId) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(
    `SELECT COUNT(*)::int AS n FROM "WhatsAppSmartLine" l
     JOIN "WhatsAppConnectionAgent" a ON a."connectionId"=l."connectionId"
     WHERE l."clubId"=$1 AND a.enabled = true`,
    [clubId]
  );
  return r.rows[0]?.n || 0;
}

/** Nombre legible de la entidad, leído del sitio (nunca del cuerpo). */
export async function entityNameFor(clubId, type, id) {
  if (!type || !id) return null;
  const sql = {
    event: `SELECT title AS name FROM "CalendarEvent" WHERE id=$1 AND "clubId"=$2`,
    project: `SELECT title AS name FROM "Project" WHERE id=$1 AND "clubId"=$2 AND "deletedAt" IS NULL`,
    campaign: `SELECT name FROM "ContributionCampaign" WHERE id=$1 AND ("recipientClubId"=$2 OR "recipientClubId" IS NULL)`,
    program: `SELECT name FROM "Program" WHERE id=$1 AND ("ownerClubId"=$2 OR "ownerClubId" IS NULL OR EXISTS (SELECT 1 FROM "ProgramClubActivation" a WHERE a."programId"="Program".id AND a."clubId"=$2))`,
  }[type];
  if (!sql) return null;
  const r = await db.query(sql, [id, clubId]).catch(() => ({ rows: [] }));
  return r.rows[0]?.name || null;
}

/** Las entidades del sitio que se pueden asociar a una línea. */
export async function listEntities(clubId, type) {
  const sql = {
    event: `SELECT id, title AS name, "startDate" AS date FROM "CalendarEvent" WHERE "clubId"=$1 ORDER BY "startDate" DESC LIMIT 100`,
    project: `SELECT id, title AS name, "createdAt" AS date FROM "Project" WHERE "clubId"=$1 AND "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 100`,
    campaign: `SELECT id, name, "startAt" AS date FROM "ContributionCampaign" WHERE ("recipientClubId"=$1 OR "recipientClubId" IS NULL) AND status <> 'archived' ORDER BY "createdAt" DESC LIMIT 100`,
    program: `SELECT id, name, "publishedAt" AS date FROM "Program" WHERE "archivedAt" IS NULL AND ("ownerClubId"=$1 OR EXISTS (SELECT 1 FROM "ProgramClubActivation" a WHERE a."programId"="Program".id AND a."clubId"=$1)) ORDER BY name LIMIT 100`,
  }[type];
  if (!sql) return [];
  const r = await db.query(sql, [clubId]).catch(() => ({ rows: [] }));
  return r.rows;
}

/**
 * Crea la línea (paso 1): una `WhatsAppConnection` en borrador + su perfil.
 *
 * La conexión necesita `phoneNumberId` y `wabaId` (NOT NULL, el primero único).
 * Una línea QR usa `qr:<instancia>` —nunca choca con un id de Meta, que son
 * dígitos— y una de Business Platform en borrador un marcador `pending:<id>`
 * que el paso 2 reemplaza por el real.
 */
export async function createLine(clubId, data, user) {
  await ensureWhatsAppSmartSchema();
  const id = uuid();
  const type = data.type === 'evolution_qr' ? 'evolution_qr' : 'meta_cloud';
  const { instanceNameFor } = await import('./whatsappSmart.js');
  const instanceName = type === 'evolution_qr' ? instanceNameFor(id) : null;
  const purpose = PURPOSES[data.purpose] ? data.purpose : 'club';
  const entityType = PURPOSES[purpose].entity;
  const entityId = entityType ? (data.entityId || null) : null;
  const entityName = entityId ? await entityNameFor(clubId, entityType, entityId) : null;
  if (entityId && !entityName) { const e = new Error('La entidad asociada no existe en este sitio.'); e.status = 404; throw e; }

  const conn = await insertConnection({
    id,
    clubId,
    displayName: String(data.displayName || '').trim().slice(0, 120) || QR_PLACEHOLDER_NAME,
    phoneNumberId: type === 'evolution_qr' ? `qr:${instanceName}` : `pending:${id}`,
    wabaId: type === 'evolution_qr' ? 'evolution_qr' : 'pending',
    webhookProvider: type,
    status: 'draft',
    eventId: entityType === 'event' ? entityId : null,
    projectId: entityType === 'project' ? entityId : null,
    campaignId: entityType === 'campaign' ? entityId : null,
    notes: 'Creada desde WhatsApp Inteligente.',
    origin: 'whatsapp_smart',
  });
  if (!conn) throw new Error('No se pudo crear la conexión.');
  // Una línea del módulo NUNCA es la principal del sitio: los caminos
  // heredados (campañas, recorridos) usan la principal y una línea QR no puede
  // enviarles nada.
  await db.query(`UPDATE "WhatsAppConnection" SET "isDefault"=false WHERE id=$1`, [id]).catch(() => {});

  await db.query(
    `INSERT INTO "WhatsAppSmartLine" ("connectionId","clubId",purpose,"entityType","entityId","entityName",description,"ownerUserId","ownerName",assistant,sources,"createdBy")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12)`,
    [id, clubId, purpose, entityType, entityId, entityName,
      data.description ? String(data.description).slice(0, 2000) : null,
      data.ownerUserId || null, data.ownerName ? String(data.ownerName).slice(0, 120) : null,
      jsonb({ language: 'es', autoDetectLanguage: true, groupWindowSeconds: DEFAULT_GROUP_WINDOW_SECONDS }),
      JSON.stringify(suggestedSources(purpose)), user?.id || null]
  );
  if (type === 'evolution_qr') {
    await db.query(
      `INSERT INTO "WhatsAppSmartSession" ("connectionId","clubId",provider,"instanceName",state,"lastStateAt")
       VALUES ($1,$2,'evolution_qr',$3,'pending_config',NOW())`,
      [id, clubId, instanceName]
    );
  }
  // v4.1413 — La línea nace con su asistente propio APAGADO. Sin esta fila la
  // conexión HEREDARÍA el agente del sitio (y el menú del chatbot), y una línea
  // recién vinculada respondería sola sin que nadie lo autorizara.
  await upsertConnectionAgent(id, clubId, { enabled: false, name: 'Asistente', systemPrompt: '' }).catch(() => {});
  await audit({ clubId, connectionId: id, user, action: 'line.create', detail: { type, purpose, entityType, entityId, displayName: conn.displayName } });
  return getLine(clubId, id);
}

const PROFILE_FIELDS = ['purpose', 'entityId', 'description', 'ownerUserId', 'ownerName'];

export async function updateLineProfile(clubId, connectionId, patch, user) {
  const raw = await getLineRaw(clubId, connectionId);
  if (!raw) return null;
  const next = {};
  for (const k of PROFILE_FIELDS) if (patch[k] !== undefined) next[k] = patch[k];
  if (next.purpose !== undefined && !PURPOSES[next.purpose]) delete next.purpose;
  const purpose = next.purpose || raw.line.purpose;
  const entityType = PURPOSES[purpose]?.entity || null;
  let entityId = next.entityId !== undefined ? (next.entityId || null) : raw.line.entityId;
  if (!entityType) entityId = null;
  let entityName = raw.line.entityName;
  if (entityId !== raw.line.entityId || entityType !== raw.line.entityType) {
    entityName = entityId ? await entityNameFor(clubId, entityType, entityId) : null;
    if (entityId && !entityName) { const e = new Error('La entidad asociada no existe en este sitio.'); e.status = 404; throw e; }
  }
  await db.query(
    `UPDATE "WhatsAppSmartLine" SET purpose=$3,"entityType"=$4,"entityId"=$5,"entityName"=$6,
       description=COALESCE($7,description),"ownerUserId"=COALESCE($8,"ownerUserId"),"ownerName"=COALESCE($9,"ownerName"),"updatedAt"=NOW()
     WHERE "connectionId"=$1 AND "clubId"=$2`,
    [connectionId, clubId, purpose, entityType, entityId, entityName,
      next.description !== undefined ? String(next.description || '').slice(0, 2000) : null,
      next.ownerUserId !== undefined ? next.ownerUserId : null,
      next.ownerName !== undefined ? String(next.ownerName || '').slice(0, 120) : null]
  );
  const connPatch = {};
  if (patch.displayName !== undefined && String(patch.displayName).trim()) connPatch.displayName = String(patch.displayName).trim().slice(0, 120);
  connPatch.eventId = entityType === 'event' ? entityId : null;
  connPatch.projectId = entityType === 'project' ? entityId : null;
  connPatch.campaignId = entityType === 'campaign' ? entityId : null;
  await updateConnection(connectionId, connPatch, { clubId }).catch(() => {});
  await audit({ clubId, connectionId, user, action: 'line.profile', detail: { ...next, displayName: connPatch.displayName } });
  return getLine(clubId, connectionId);
}

/** Guarda la parte EXTENDIDA del asistente (lo que no está en WhatsAppConnectionAgent). */
export async function saveAssistantProfile(clubId, connectionId, assistant) {
  const raw = await getLineRaw(clubId, connectionId);
  if (!raw) return null;
  const cur = raw.line.assistant && typeof raw.line.assistant === 'object' ? raw.line.assistant : {};
  const a = { ...cur };
  const s = (v, max) => (v === undefined ? undefined : String(v || '').slice(0, max));
  const set = (k, v) => { if (v !== undefined) a[k] = v; };
  set('purpose', s(assistant.purpose, 600));
  set('personality', s(assistant.personality, 600));
  set('tone', s(assistant.tone, 200));
  if (assistant.language !== undefined) a.language = ['es', 'en', 'pt'].includes(assistant.language) ? assistant.language : 'es';
  if (assistant.autoDetectLanguage !== undefined) a.autoDetectLanguage = !!assistant.autoDetectLanguage;
  if (assistant.groupWindowSeconds !== undefined) a.groupWindowSeconds = clampGroupWindow(assistant.groupWindowSeconds);
  if (assistant.businessHours !== undefined) {
    const h = assistant.businessHours;
    a.businessHours = h && h.start && h.end ? {
      tz: String(h.tz || 'America/Bogota').slice(0, 60),
      start: /^\d{2}:\d{2}$/.test(h.start) ? h.start : '08:00',
      end: /^\d{2}:\d{2}$/.test(h.end) ? h.end : '18:00',
      days: Array.isArray(h.days) ? h.days.map(Number).filter((d) => d >= 0 && d <= 6) : [1, 2, 3, 4, 5],
    } : null;
  }
  set('outsideHoursMessage', s(assistant.outsideHoursMessage, 600));
  if (assistant.escalationKeywords !== undefined) {
    a.escalationKeywords = (Array.isArray(assistant.escalationKeywords) ? assistant.escalationKeywords : String(assistant.escalationKeywords || '').split(','))
      .map((k) => String(k).trim()).filter(Boolean).slice(0, 30);
  }
  set('handoffMessage', s(assistant.handoffMessage, 600));
  if (assistant.dailyReplyLimit !== undefined) {
    const n = Math.round(Number(assistant.dailyReplyLimit));
    a.dailyReplyLimit = Number.isFinite(n) && n > 0 ? Math.min(100000, n) : null;
  }
  await db.query(`UPDATE "WhatsAppSmartLine" SET assistant=$3::jsonb,"updatedAt"=NOW() WHERE "connectionId"=$1 AND "clubId"=$2`, [connectionId, clubId, jsonb(a)]);
  return a;
}

export async function setLineSources(clubId, connectionId, sources, user) {
  const { SOURCE_TYPES } = await import('./whatsappSmart.js');
  const clean = [...new Set((Array.isArray(sources) ? sources : []).filter((s) => SOURCE_TYPES[s]))];
  if (!clean.includes('entries')) clean.unshift('entries');
  const r = await db.query(
    `UPDATE "WhatsAppSmartLine" SET sources=$3::jsonb,"updatedAt"=NOW() WHERE "connectionId"=$1 AND "clubId"=$2 RETURNING "connectionId"`,
    [connectionId, clubId, JSON.stringify(clean)]
  );
  if (!r.rows.length) return null;
  const { invalidateLineKnowledge } = await import('./whatsappSmartKnowledge.js');
  invalidateLineKnowledge(connectionId);
  await audit({ clubId, connectionId, user, action: 'knowledge.sources', detail: { sources: clean } });
  return clean;
}

export async function markLine(clubId, connectionId, field) {
  const col = { simulated: '"simulatedAt"', realTest: '"realTestAt"', activated: '"activatedAt"' }[field];
  if (!col) return;
  await db.query(`UPDATE "WhatsAppSmartLine" SET ${col}=NOW(),"updatedAt"=NOW() WHERE "connectionId"=$1 AND "clubId"=$2`, [connectionId, clubId]);
}

export async function deleteLine(clubId, connectionId, user) {
  const raw = await getLineRaw(clubId, connectionId);
  if (!raw) return false;
  if (raw.session?.instanceName) {
    try {
      const { deleteInstance } = await import('./evolutionGateway.js');
      await deleteInstance(raw.session.instanceName, { serverUrl: raw.session.serverUrl || null });
    } catch (err) {
      console.warn('[WA-Smart] No se pudo retirar la instancia de Evolution:', err.message);
    }
  }
  // El historial (mensajes, conversaciones, trazas) NO se borra: es el registro
  // de lo que ocurrió. Se retiran la conexión, su agente y el perfil.
  await deleteConnection(connectionId, { clubId }).catch(() => {});
  await db.query(`DELETE FROM "WhatsAppConnectionAgent" WHERE "connectionId"=$1`, [connectionId]).catch(() => {});
  await db.query(`DELETE FROM "WhatsAppSmartSession" WHERE "connectionId"=$1`, [connectionId]);
  await db.query(`DELETE FROM "WhatsAppSmartLine" WHERE "connectionId"=$1 AND "clubId"=$2`, [connectionId, clubId]);
  await audit({ clubId, connectionId, user, action: 'line.delete', detail: { displayName: raw.connection.displayName } });
  return true;
}

// ── La sesión QR ───────────────────────────────────────────────────────────

export async function getSessionByInstance(instanceName) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(`SELECT * FROM "WhatsAppSmartSession" WHERE "instanceName"=$1`, [instanceName]);
  return r.rows[0] || null;
}

/**
 * Cambia el estado de la sesión y sincroniza la conexión:
 *   · conectada      → la conexión pasa a `active` (puede responder);
 *   · caída/expirada → `error` con el motivo (sigue guardando lo que entre);
 *   · suspendida     → `paused`.
 * Un cambio que lo merece avisa al sitio (alertas del CRM, la campana).
 */
export async function setSessionState(connectionId, next, extra = {}) {
  await ensureWhatsAppSmartSchema();
  const cur = (await db.query(`SELECT * FROM "WhatsAppSmartSession" WHERE "connectionId"=$1`, [connectionId])).rows[0];
  if (!cur) return null;
  if (cur.state === 'suspended' && next !== 'suspended' && !extra.force) return cur; // sólo el operador la levanta
  const changed = cur.state !== next;
  const r = await db.query(
    `UPDATE "WhatsAppSmartSession" SET
       state=$2, "previousState"=CASE WHEN $3 THEN state ELSE "previousState" END,
       "lastStateAt"=CASE WHEN $3 THEN NOW() ELSE "lastStateAt" END,
       phone=COALESCE($4,phone), "profileName"=COALESCE($5,"profileName"),
       "profilePicUrl"=COALESCE($9,"profilePicUrl"),
       "connectedAt"=CASE WHEN $2='connected' AND $3 THEN NOW() ELSE "connectedAt" END,
       "qrIssuedAt"=CASE WHEN $6 THEN NOW() ELSE "qrIssuedAt" END,
       "statusReason"=COALESCE($7,"statusReason"), "lastError"=$8,
       "lastSeenAt"=NOW(), "updatedAt"=NOW()
     WHERE "connectionId"=$1 RETURNING *`,
    [connectionId, next, changed, extra.phone || null, extra.profileName || null, !!extra.qrIssued,
      extra.statusReason != null ? String(extra.statusReason) : null, extra.error || null,
      extra.profilePicUrl || null]
  );
  const row = r.rows[0];

  const connStatus = next === 'connected' ? 'active' : next === 'suspended' ? 'paused' : SESSION_STATES[next]?.alert ? 'error' : null;
  if (connStatus) {
    // Una línea de una organización suspendida no vuelve a `active` sola.
    const pol = await getPolicy(cur.clubId).catch(() => null);
    const finalStatus = connStatus === 'active' && pol?.suspended ? 'paused' : connStatus;
    await setConnectionStatus(connectionId, finalStatus, { clubId: cur.clubId }).catch(() => {});
    if (finalStatus === 'error') await markError(connectionId, `Sesión: ${SESSION_STATES[next].label}${extra.error ? ` — ${extra.error}` : ''}`, { degrade: false }).catch(() => {});
  }
  if (next === 'connected' && extra.phone) {
    await updateConnection(connectionId, { phoneNumber: extra.phone }, { clubId: cur.clubId }).catch(() => {});
  }
  // v4.1413 — Nombre automático: la conexión rápida nace sin nombre; al
  // vincularse toma el del perfil o el número. Uno puesto a mano no se toca.
  if (next === 'connected') {
    const auto = autoLineName({ profileName: extra.profileName || row?.profileName, phone: extra.phone || row?.phone });
    if (auto) {
      await db.query(
        `UPDATE "WhatsAppConnection" SET "displayName"=$2,"updatedAt"=NOW() WHERE id=$1 AND "displayName"=$3`,
        [connectionId, auto, QR_PLACEHOLDER_NAME]
      ).catch(() => {});
    }
  }

  if (changed) {
    const alert = extra.silent ? null : sessionTransitionAlert(cur.state, next);
    if (alert) await raiseSmartAlert({ clubId: cur.clubId, connectionId, ...alert, detail: `Estado anterior: ${SESSION_STATES[cur.state]?.label || cur.state}. Estado actual: ${SESSION_STATES[next]?.label || next}.${extra.error ? ` Motivo: ${extra.error}` : ''} Abre WhatsApp Inteligente → Conexiones para volver a vincularla.` });
    await audit({ clubId: cur.clubId, connectionId, action: 'session.state', detail: { from: cur.state, to: next, reason: extra.statusReason || null } });
  }
  return row;
}

export async function raiseSmartAlert({ clubId, connectionId = null, type, title, detail, dedupe = null }) {
  try {
    const { raiseAlert } = await import('./crmAlerts.js');
    const conn = connectionId ? await getConnection(connectionId).catch(() => null) : null;
    await raiseAlert({
      clubId, type, title: conn ? `${title}: «${conn.displayName}»` : title, detail,
      entityId: connectionId,
      dedupeKey: `${type}:${connectionId || clubId}:${dedupe || new Date().toISOString().slice(0, 13)}`,
    });
  } catch (err) {
    console.warn('[WA-Smart] No se pudo levantar la alerta:', err.message);
  }
}

/** Respuesta por una línea QR. La llama `sendWhatsAppTextMessage`. */
export async function sendSmartQrReply({ clubId, contact, text, connection }) {
  const session = (await db.query(`SELECT * FROM "WhatsAppSmartSession" WHERE "connectionId"=$1`, [connection.id])).rows[0];
  if (!session || session.state !== 'connected') {
    const e = new Error(`«${connection.displayName}» no tiene la sesión de WhatsApp conectada (${SESSION_STATES[session?.state]?.label || 'sin sesión'}). Vuelve a vincularla desde WhatsApp Inteligente.`);
    e.sendGuard = 'sesion_no_conectada';
    throw e;
  }
  const { sendText, EvolutionError } = await import('./evolutionGateway.js');
  let out;
  try {
    out = await sendText(session.instanceName, evolutionRecipient(contact.phone), text, sessionCallOpts(session));
  } catch (err) {
    // Traducido a las banderas que ya entiende el clasificador del agente: red
    // antes de conectar → reintentable; tiempo agotado → resultado desconocido
    // (no se reintenta para no duplicar); HTTP → por su código.
    if (err instanceof EvolutionError) {
      err.metaNetwork = !!err.evoNetwork;
      err.metaTimeout = !!err.evoTimeout;
      await recordDiagnostic({ clubId, connectionId: connection.id, operation: 'sendText', err, providerState: session.state });
      // 401/403 es la LLAVE de la plataforma, no la sesión de WhatsApp: no
      // se toca el estado de la línea. 404 = la instancia ya no existe.
      if (err.httpStatus === 404) {
        await setSessionState(connection.id, 'disconnected', { error: err.userMessage || err.message }).catch(() => {});
      }
    }
    await markError(connection.id, err.userMessage || err.message, { degrade: false }).catch(() => {});
    throw err;
  }
  await db.query(
    `INSERT INTO "WhatsAppMessageLog" (id,"clubId","contactId",phone,"messageId","bodyText",status,direction,"connectionId","sentAt","createdAt","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,'sent','outgoing',$7,NOW(),NOW(),NOW())`,
    [uuid(), clubId, contact.id, contact.phone, out.messageId, text, connection.id]
  );
  await db.query(`UPDATE "WhatsAppContact" SET "totalSent"="totalSent"+1,"updatedAt"=NOW() WHERE id=$1`, [contact.id]).catch(() => {});
  await markOutbound(connection.id).catch(() => {});
  return { messageId: out.messageId, connectionId: connection.id };
}

/**
 * El webhook de Evolution para una instancia del módulo.
 *
 * La llave de la URL es el HMAC del nombre de la instancia: un evento con otra
 * llave, o de una instancia que no es del módulo, se descarta sin tocar nada.
 * Devuelve un resumen para la respuesta HTTP (sin datos personales).
 */
export async function handleEvolutionEvent(instanceName, key, payload) {
  const { webhookKey } = await import('./evolutionGateway.js');
  const expected = webhookKey(instanceName);
  if (!expected || !safeEqual(key, expected)) return { status: 401, body: { ok: false, error: 'Llave inválida.' } };
  const session = await getSessionByInstance(instanceName);
  if (!session) return { status: 200, body: { ok: true, ignored: 'instancia_desconocida' } };
  const connection = await getConnection(session.connectionId).catch(() => null);
  if (!connection) return { status: 200, body: { ok: true, ignored: 'linea_retirada' } };

  const event = String(payload?.event || '').toLowerCase().replace(/_/g, '.');
  const data = payload?.data || {};

  if (event === 'connection.update') {
    const next = mapEvolutionState(data.state, { hasQr: session.state === 'awaiting_link', statusReason: data.statusReason, previous: session.state });
    let info = {};
    if (next === 'connected') {
      try { const { instanceInfo } = await import('./evolutionGateway.js'); info = await instanceInfo(instanceName, { serverUrl: session.serverUrl || null }); } catch { info = {}; }
      const wuid = data.wuid ? String(data.wuid).split('@')[0].split(':')[0].replace(/\D/g, '') : '';
      if (!info.phone && wuid) info.phone = `+${wuid}`;
    }
    await setSessionState(connection.id, next, { statusReason: data.statusReason, phone: info.phone, profileName: info.profileName || data.profileName, profilePicUrl: info.profilePicUrl || data.profilePictureUrl || null });
    return { status: 200, body: { ok: true, state: next } };
  }
  if (event === 'qrcode.updated') {
    await db.query(`UPDATE "WhatsAppSmartSession" SET "lastQrAt"=NOW(),"lastSeenAt"=NOW() WHERE "connectionId"=$1`, [connection.id]).catch(() => {});
    if (session.state !== 'connected') await setSessionState(connection.id, 'awaiting_link', { qrIssued: true });
    return { status: 200, body: { ok: true } };
  }
  if (event === 'logout.instance') {
    await setSessionState(connection.id, 'auth_required', { error: 'La sesión se cerró desde el teléfono o desde WhatsApp.' });
    return { status: 200, body: { ok: true } };
  }
  if (event === 'remove.instance') {
    await setSessionState(connection.id, 'disconnected', { error: 'La instancia se retiró del servidor de vinculación.' });
    return { status: 200, body: { ok: true } };
  }
  if (event === 'messages.update') {
    const updates = normalizeEvolutionStatusUpdate(payload);
    let updated = 0;
    for (const u of updates) {
      const r = await db.query(
        `UPDATE "WhatsAppMessageLog" SET status=$1,"updatedAt"=NOW()
         WHERE "messageId"=$2 AND "connectionId"=$3 AND "clubId"=$4`,
        [u.status, u.messageId, connection.id, connection.clubId]
      ).catch(() => ({ rowCount: 0 }));
      updated += r.rowCount || 0;
    }
    return { status: 200, body: { ok: true, statusUpdates: updated } };
  }
  if (event !== 'messages.upsert') return { status: 200, body: { ok: true, ignored: event || 'sin_evento' } };

  // Si una persona responde manualmente desde el teléfono vinculado (`fromMe: true`),
  // respetamos la pausa humana para ese contacto SÓLO si es un mensaje real
  // reciente (texto/media, nunca protocolo/sync) y NO es un eco de nuestra propia
  // respuesta automática.
  const rawItems = Array.isArray(payload?.data) ? payload.data : payload?.data ? [payload.data] : [];
  const HUMAN_OUTBOUND_TYPES = new Set(['text', 'image', 'video', 'audio', 'document']);
  for (const item of rawItems) {
    const k = item?.key || {};
    if (!k.fromMe || !k.id) continue;
    const remote = String(k.remoteJid || '');
    if (!remote || remote.endsWith('@g.us') || remote.endsWith('@broadcast')) continue;
    const { type } = extractEvolutionText(item?.message);
    if (!HUMAN_OUTBOUND_TYPES.has(type)) continue;
    const tsRaw = Number(item?.messageTimestamp || 0);
    const tsMs = tsRaw > 1e12 ? tsRaw : tsRaw * 1000;
    if (tsMs && Date.now() - tsMs > 2 * 60 * 1000) continue; // ignorar sincronización vieja
    const evoId = `evo:${k.id}`;
    const alreadyBot = await db.query(
      `SELECT 1 FROM "WhatsAppMessageLog" WHERE "messageId"=$1 AND "connectionId"=$2 LIMIT 1`,
      [evoId, connection.id]
    ).catch(() => ({ rows: [] }));
    if (alreadyBot.rows.length) continue; // es nuestra propia respuesta
    const addr = addressFromKey(k, item);
    if (!addr.phone) continue;
    const agent = await getConnectionAgent(connection.id).catch(() => null);
    const pauseMin = Number(agent?.humanPauseMinutes ?? 120);
    if (pauseMin > 0) {
      await db.query(
        `UPDATE "WhatsAppContact" SET "autoReplyPausedUntil"=$3,"updatedAt"=NOW()
         WHERE "clubId"=$1 AND phone=$2`,
        [connection.clubId, addr.phone, new Date(Date.now() + pauseMin * 60000)]
      ).catch(() => {});
    }
  }

  const norm = normalizeEvolutionUpsert(payload);
  await db.query(`UPDATE "WhatsAppSmartSession" SET "lastSeenAt"=NOW() WHERE "connectionId"=$1`, [connection.id]).catch(() => {});
  if (!norm.messages.length) return { status: 200, body: { ok: true, processed: 0, skipped: norm.skipped.map((s) => s.reason) } };
  // Una conexión en borrador no recibe (STATUSES.draft.canReceive = false):
  // la sesión todavía no se verificó y nadie configuró qué hacer con lo que
  // entre. Una vez conectada pasa a `active` sola.
  if (connection.status === 'draft') return { status: 200, body: { ok: true, ignored: 'linea_en_borrador' } };

  const { handleInboundMessages } = await import('../controllers/crmController.js');
  await handleInboundMessages({
    changes: { messages: norm.messages, contacts: norm.contacts },
    connection,
    clubId: connection.clubId,
    clubToken: null, // sin token de Meta: los adjuntos quedan como texto descriptivo
    phoneNumberId: connection.phoneNumberId,
    wabaId: connection.wabaId,
    signature: 'valida',
    auditId: null,
  });
  await markInbound(connection.id).catch(() => {});
  return { status: 200, body: { ok: true, processed: norm.messages.length } };
}

/**
 * La vigilancia de las sesiones (la llama el cron). Pregunta a Evolution el
 * estado real de cada línea QR que no esté suspendida ni sin configurar: el
 * webhook avisa los cambios, pero un webhook perdido no puede dejar una línea
 * pintada como «Conectada» mientras está caída.
 */
export async function monitorSessions({ limit = 40 } = {}) {
  await ensureWhatsAppSmartSchema();
  const { evolutionConfigured, connectionState, instanceInfo } = await import('./evolutionGateway.js');
  if (!evolutionConfigured()) return { checked: 0, skipped: 'evolution_sin_configurar' };
  const rows = (await db.query(
    `SELECT * FROM "WhatsAppSmartSession"
     WHERE state NOT IN ('suspended','pending_config')
     ORDER BY "lastSeenAt" ASC NULLS FIRST LIMIT $1`,
    [limit]
  )).rows;
  const out = { checked: 0, changed: 0, errors: 0 };
  for (const s of rows) {
    out.checked++;
    try {
      const opts = sessionCallOpts(s);
      const st = await connectionState(s.instanceName, opts);
      let next = st.exists ? mapEvolutionState(st.state, { previous: s.state }) : (s.state === 'connected' ? 'disconnected' : s.state);
      // «Esperando vinculación» con el QR vencido hace rato: expirado.
      if (next === 'awaiting_link' || next === 'connecting') {
        const issued = s.qrIssuedAt ? new Date(s.qrIssuedAt).getTime() : 0;
        if (issued && Date.now() - issued > 10 * 60 * 1000) next = 'expired';
      }
      let info = {};
      if (next === 'connected' && (!s.phone || !s.profilePicUrl || s.state !== 'connected')) info = await instanceInfo(s.instanceName, { serverUrl: s.serverUrl || null }).catch(() => ({}));
      if (next !== s.state) out.changed++;
      await setSessionState(s.connectionId, next, { phone: info.phone, profileName: info.profileName, profilePicUrl: info.profilePicUrl });
    } catch (err) {
      out.errors++;
      await recordDiagnostic({ clubId: s.clubId, connectionId: s.connectionId, operation: 'monitorSessions', err, providerState: s.state });
      await db.query(`UPDATE "WhatsAppSmartSession" SET "lastError"=$2,"updatedAt"=NOW() WHERE "connectionId"=$1`, [s.connectionId, err.userMessage || err.message]).catch(() => {});
    }
  }
  return out;
}

/**
 * Reconciliación bidireccional entre Club Platform y Evolution API.
 *
 * Opera EXCLUSIVAMENTE sobre instancias con prefijo `cpwa-*` (nunca toca
 * instancias de otros clientes ni la Pasarela QR heredada). No elimina
 * instancias huérfanas automáticamente: las reporta al superadministrador.
 */
export async function reconcileSessions({ limit = 100, repairWebhooks = false } = {}) {
  await ensureWhatsAppSmartSchema();
  const evo = await import('./evolutionGateway.js');
  if (!evo.evolutionConfigured()) return { ok: false, skipped: 'evolution_sin_configurar' };

  const [localR, remoteList] = await Promise.all([
    db.query(
      `SELECT s.*, c."displayName", c.status AS "connStatus", cl.name AS "clubName"
       FROM "WhatsAppSmartSession" s
       LEFT JOIN "WhatsAppConnection" c ON c.id = s."connectionId"
       LEFT JOIN "Club" cl ON cl.id = s."clubId"
       ORDER BY s."updatedAt" DESC LIMIT $1`,
      [Math.min(500, Math.max(1, limit))]
    ),
    evo.listModuleInstances(),
  ]);

  const localRows = localR.rows;
  const localByInstance = new Map(localRows.map((r) => [r.instanceName, r]));
  const remoteByInstance = new Map(remoteList.map((r) => [r.instanceName, r]));

  const report = {
    ok: true,
    checkedLocal: localRows.length,
    checkedRemoteModule: remoteList.length,
    missingRemote: [],
    orphanRemote: [],
    staleStatesSynced: [],
    webhookIssues: [],
    webhooksRepaired: 0,
    stalePending: [],
    duplicatePhones: [],
  };

  // 1. Instancias remotas `cpwa-*` sin sesión local válida (sólo reporte, nunca borrado automático).
  for (const rem of remoteList) {
    if (!localByInstance.has(rem.instanceName)) {
      report.orphanRemote.push({ instanceName: rem.instanceName, state: rem.state, phone: rem.phone });
    }
  }

  // 2. Detectar números duplicados dentro de la misma organización.
  const phonesByClub = new Map();
  for (const s of localRows) {
    if (!s.phone) continue;
    const k = `${s.clubId}:${s.phone}`;
    const arr = phonesByClub.get(k) || [];
    arr.push({ connectionId: s.connectionId, displayName: s.displayName, state: s.state });
    phonesByClub.set(k, arr);
  }
  for (const [k, arr] of phonesByClub.entries()) {
    if (arr.length > 1) {
      const [clubId, phone] = k.split(':');
      report.duplicatePhones.push({ clubId, phone, lines: arr });
    }
  }

  // 3. Comparar cada sesión local contra la instancia remota.
  const now = Date.now();
  for (const s of localRows) {
    const rem = remoteByInstance.get(s.instanceName);
    if (!rem) {
      if (s.state === 'pending_config') {
        const ageHours = (now - new Date(s.createdAt).getTime()) / 3600000;
        if (ageHours >= 24) {
          report.stalePending.push({ connectionId: s.connectionId, clubId: s.clubId, clubName: s.clubName, displayName: s.displayName, ageHours: Math.round(ageHours) });
        }
      } else if (s.state !== 'suspended') {
        report.missingRemote.push({ connectionId: s.connectionId, clubId: s.clubId, clubName: s.clubName, displayName: s.displayName, instanceName: s.instanceName, localState: s.state });
        if (s.state === 'connected') {
          await setSessionState(s.connectionId, 'disconnected', { error: 'La instancia ya no figura en el servidor de vinculación.' });
          report.staleStatesSynced.push({ connectionId: s.connectionId, from: s.state, to: 'disconnected' });
        }
      }
      continue;
    }

    const mapped = mapEvolutionState(rem.state, { previous: s.state });
    if (mapped !== s.state && s.state !== 'suspended') {
      await setSessionState(s.connectionId, mapped, { phone: rem.phone, profileName: rem.profileName, profilePicUrl: rem.profilePicUrl });
      report.staleStatesSynced.push({ connectionId: s.connectionId, clubName: s.clubName, from: s.state, to: mapped });
    }

    if (mapped === 'connected' || mapped === 'awaiting_link') {
      const wh = await evo.findWebhook(s.instanceName, { serverUrl: s.serverUrl || null }).catch(() => ({ configured: false }));
      if (!wh.configured) {
        if (repairWebhooks) {
          const fixed = await evo.configureWebhook(s.instanceName, { serverUrl: s.serverUrl || null }).catch(() => ({ ok: false }));
          if (fixed.ok) {
            await saveSessionProvisioning(s.connectionId, { webhookConfigured: true });
            report.webhooksRepaired++;
          } else {
            report.webhookIssues.push({ connectionId: s.connectionId, clubName: s.clubName, instanceName: s.instanceName, repaired: false });
          }
        } else {
          report.webhookIssues.push({ connectionId: s.connectionId, clubName: s.clubName, instanceName: s.instanceName, repaired: false });
        }
      }
    }
  }

  return report;
}

// ── Conexión rápida por QR (v4.1413 → v4.1420 idempotente con lock) ────────

/**
 * CONECTAR → ESCANEAR → LISTO. Devuelve la línea sobre la que se genera el QR:
 * reutiliza una conexión rápida que quedó a medias (QR no escaneado, sin
 * renombrar, sin asistente) para que cerrar la ventana, volver a abrirla o
 * hacer doble clic simultáneo no cree líneas ni instancias duplicadas.
 * Serializado por organización con un advisory lock de PostgreSQL.
 */
export async function quickQrLine(clubId, user, { allowCreate = true } = {}) {
  await ensureWhatsAppSmartSchema();
  const lockKey = `wa-smart-quick-qr-v2:${clubId}`;
  const findReusable = async (q) => {
    const r = await q(
      `SELECT c.id, c."displayName", c."webhookProvider", s.state AS "sessionState", COALESCE(a.enabled,false) AS "agentEnabled"
       FROM "WhatsAppConnection" c
       JOIN "WhatsAppSmartLine" l ON l."connectionId"=c.id
       LEFT JOIN "WhatsAppSmartSession" s ON s."connectionId"=c.id
       LEFT JOIN "WhatsAppConnectionAgent" a ON a."connectionId"=c.id
       WHERE c."clubId"=$1 AND c."webhookProvider"='evolution_qr' AND c."displayName"=$2
       ORDER BY c."createdAt" DESC LIMIT 5`,
      [clubId, QR_PLACEHOLDER_NAME]
    );
    return r.rows.find((x) => isReusablePendingQrLine(x)) || null;
  };

  // Lock transaccional (pg_advisory_xact_lock) sobre un cliente dedicado:
  // compatible con Neon/PgBouncer, se libera SIEMPRE al hacer COMMIT/ROLLBACK
  // y jamás queda retenido en una conexión ociosa del pool.
  const client = db.pool?.connect ? await db.pool.connect().catch(() => null) : null;
  if (!client) {
    const reusable = await findReusable((sql, params) => db.query(sql, params));
    if (reusable) return { line: await getLine(clubId, reusable.id), reused: true };
    if (!allowCreate) return { line: null, reused: false };
    const line = await createLine(clubId, { type: 'evolution_qr', purpose: 'club' }, user);
    return { line, reused: false };
  }

  let reusableId = null;
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL lock_timeout = '4000'`);
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [lockKey]);
    const reusable = await findReusable((sql, params) => client.query(sql, params));
    if (reusable) {
      reusableId = reusable.id;
      await client.query('COMMIT');
    } else if (!allowCreate) {
      await client.query('COMMIT');
      return { line: null, reused: false };
    } else {
      const line = await createLine(clubId, { type: 'evolution_qr', purpose: 'club' }, user);
      await client.query('COMMIT');
      return { line, reused: false };
    }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return { line: await getLine(clubId, reusableId), reused: true };
}

// ── La prueba real (paso 5) ────────────────────────────────────────────────

/** Genera el código de prueba de la línea. Viaja en el mensaje, no se adivina. */
export async function startLineProbe(clubId, connectionId) {
  const raw = await getLineRaw(clubId, connectionId);
  if (!raw) return null;
  const code = `PRUEBA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const a = { ...(raw.line.assistant || {}), probe: { code, issuedAt: new Date().toISOString() } };
  await db.query(`UPDATE "WhatsAppSmartLine" SET assistant=$3::jsonb,"updatedAt"=NOW() WHERE "connectionId"=$1 AND "clubId"=$2`, [connectionId, clubId, jsonb(a)]);
  return { code, phone: raw.session?.phone || raw.connection.phoneNumber || null };
}

/**
 * Si el entrante trae el código de prueba PENDIENTE de esta línea, se contesta
 * con una confirmación fija (sin IA) y se marca la prueba real como superada:
 * demostró recepción Y envío por WhatsApp, que es lo que el simulador no puede.
 * La llama `processInbound` antes del agente. Nunca lanza.
 */
export async function handleSmartProbe({ connection, code, clubId, contactId }) {
  try {
    const line = await lineForConnection(connection?.id);
    const probe = line?.assistant?.probe;
    if (!probe?.code || probe.code !== code) return { handled: false };
    if (Date.now() - new Date(probe.issuedAt).getTime() > 60 * 60 * 1000) return { handled: false };
    const contact = (await db.query(`SELECT id, phone FROM "WhatsAppContact" WHERE id=$1`, [contactId])).rows[0];
    if (!contact) return { handled: false };
    const { sendWhatsAppTextMessage } = await import('../controllers/crmController.js');
    const text = `✅ Club Platform recibió tu mensaje de prueba (${code}). La línea «${connection.displayName}» puede recibir y responder mensajes.`;
    const r = await sendWhatsAppTextMessage({ clubId, contact, text, connection });
    const a = { ...(line.assistant || {}) };
    delete a.probe;
    await db.query(
      `UPDATE "WhatsAppSmartLine" SET assistant=$2::jsonb,"realTestAt"=NOW(),"updatedAt"=NOW() WHERE "connectionId"=$1`,
      [connection.id, jsonb(a)]
    );
    await audit({ clubId, connectionId: connection.id, action: 'line.real_test', detail: { code, ok: true } });
    return { handled: true, ok: true, messageId: r?.messageId || null, detail: 'Prueba real de WhatsApp Inteligente: recepción y envío confirmados.' };
  } catch (err) {
    return { handled: true, ok: false, detail: `La prueba llegó pero la confirmación no pudo salir: ${err.message}` };
  }
}

// ── Versiones de la instrucción ────────────────────────────────────────────

export async function saveAgentVersion(clubId, connectionId, snapshot, user, note = null) {
  await ensureWhatsAppSmartSchema();
  const last = await db.query(`SELECT COALESCE(MAX(version),0)::int AS v FROM "WhatsAppAgentVersion" WHERE "connectionId"=$1`, [connectionId]);
  const lastSnap = await db.query(`SELECT snapshot FROM "WhatsAppAgentVersion" WHERE "connectionId"=$1 ORDER BY version DESC LIMIT 1`, [connectionId]);
  // Guardar dos veces lo mismo no crea una versión: el historial dice lo que
  // CAMBIÓ, no cuántas veces se pulsó «Guardar».
  if (lastSnap.rows[0] && JSON.stringify(lastSnap.rows[0].snapshot) === JSON.stringify(snapshot)) return null;
  const v = (last.rows[0]?.v || 0) + 1;
  const r = await db.query(
    `INSERT INTO "WhatsAppAgentVersion" (id,"connectionId","clubId",version,snapshot,note,"createdBy","createdByName")
     VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8) RETURNING id, version, "createdAt"`,
    [uuid(), connectionId, clubId, v, jsonb(snapshot), note ? String(note).slice(0, 300) : null, user?.id || null, user?.name || user?.email || null]
  );
  return r.rows[0];
}

export async function listAgentVersions(clubId, connectionId) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(
    `SELECT id, version, note, "createdByName", "createdAt", snapshot FROM "WhatsAppAgentVersion"
     WHERE "connectionId"=$1 AND "clubId"=$2 ORDER BY version DESC LIMIT 50`,
    [connectionId, clubId]
  );
  return r.rows;
}

export async function getAgentVersion(clubId, connectionId, versionId) {
  const r = await db.query(
    `SELECT * FROM "WhatsAppAgentVersion" WHERE id=$1 AND "connectionId"=$2 AND "clubId"=$3`,
    [versionId, connectionId, clubId]
  );
  return r.rows[0] || null;
}

// ── Fichas de conocimiento ─────────────────────────────────────────────────

export async function listEntries(clubId, connectionId) {
  await ensureWhatsAppSmartSchema();
  const r = await db.query(
    `SELECT * FROM "WhatsAppKnowledgeEntry" WHERE "connectionId"=$1 AND "clubId"=$2 AND status <> 'archived'
     ORDER BY section, title`,
    [connectionId, clubId]
  );
  return r.rows;
}

export async function saveEntry(clubId, connectionId, data, user, { id = null } = {}) {
  await ensureWhatsAppSmartSchema();
  const section = ENTRY_SECTIONS[data.section] ? data.section : 'other';
  const title = String(data.title || '').trim().slice(0, 160);
  if (!title) { const e = new Error('La ficha necesita un título.'); e.status = 400; throw e; }
  const content = String(data.content || '').slice(0, 8000);
  const status = ['draft', 'approved'].includes(data.status) ? data.status : 'draft';
  const date = (v) => (v ? new Date(v) : null);
  let row;
  if (id) {
    const r = await db.query(
      `UPDATE "WhatsAppKnowledgeEntry" SET section=$4,title=$5,content=$6,status=$7,"sourceNote"=$8,
         "validFrom"=$9,"validUntil"=$10,"updatedBy"=$11,
         "approvedBy"=CASE WHEN $7='approved' AND status<>'approved' THEN $11 WHEN $7<>'approved' THEN NULL ELSE "approvedBy" END,
         "approvedAt"=CASE WHEN $7='approved' AND status<>'approved' THEN NOW() WHEN $7<>'approved' THEN NULL ELSE "approvedAt" END,
         "updatedAt"=NOW()
       WHERE id=$1 AND "connectionId"=$2 AND "clubId"=$3 RETURNING *`,
      [id, connectionId, clubId, section, title, content, status, data.sourceNote ? String(data.sourceNote).slice(0, 300) : null,
        date(data.validFrom), date(data.validUntil), user?.id || null]
    );
    row = r.rows[0];
  } else {
    const r = await db.query(
      `INSERT INTO "WhatsAppKnowledgeEntry" (id,"connectionId","clubId",section,title,content,status,"sourceNote","validFrom","validUntil","approvedBy","approvedAt","createdBy","updatedBy")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13) RETURNING *`,
      [uuid(), connectionId, clubId, section, title, content, status, data.sourceNote ? String(data.sourceNote).slice(0, 300) : null,
        date(data.validFrom), date(data.validUntil), status === 'approved' ? user?.id || null : null,
        status === 'approved' ? new Date() : null, user?.id || null]
    );
    row = r.rows[0];
  }
  if (!row) return null;
  const { invalidateLineKnowledge } = await import('./whatsappSmartKnowledge.js');
  invalidateLineKnowledge(connectionId);
  await audit({ clubId, connectionId, user, action: id ? 'knowledge.update' : 'knowledge.create', detail: { entryId: row.id, section, title, status } });
  return row;
}

export async function archiveEntry(clubId, connectionId, id, user) {
  const r = await db.query(
    `UPDATE "WhatsAppKnowledgeEntry" SET status='archived',"updatedBy"=$4,"updatedAt"=NOW() WHERE id=$1 AND "connectionId"=$2 AND "clubId"=$3 RETURNING title`,
    [id, connectionId, clubId, user?.id || null]
  );
  if (!r.rows.length) return false;
  const { invalidateLineKnowledge } = await import('./whatsappSmartKnowledge.js');
  invalidateLineKnowledge(connectionId);
  await audit({ clubId, connectionId, user, action: 'knowledge.archive', detail: { entryId: id, title: r.rows[0].title } });
  return true;
}

/** Crea las fichas VACÍAS (borrador) de las secciones sugeridas. No inventa datos. */
export async function scaffoldEntries(clubId, connectionId, sections, user) {
  const existing = await listEntries(clubId, connectionId);
  const have = new Set(existing.map((e) => e.section));
  const created = [];
  for (const s of sections) {
    if (have.has(s) || !ENTRY_SECTIONS[s]) continue;
    const row = await saveEntry(clubId, connectionId, {
      section: s, title: ENTRY_SECTIONS[s].label, content: '', status: 'draft',
      sourceNote: 'Pendiente de información oficial del club.',
    }, user);
    if (row) created.push(row);
  }
  return created;
}

// ── Métricas ───────────────────────────────────────────────────────────────

/**
 * Los indicadores de una o varias líneas en los últimos `days` días. Todo sale
 * de lo que el motor YA registra (mensajes, trazas, conversaciones, consumo de
 * IA): nada se estima ni se inventa. Un indicador sin datos es null, no cero.
 */
export async function lineMetrics(clubId, connectionIds, { days = 30 } = {}) {
  const ids = (connectionIds || []).filter(Boolean);
  if (!ids.length) return { days, perLine: {}, totals: null, intents: [] };
  const since = `NOW() - ($3::int * INTERVAL '1 day')`;
  const q = (sql) => db.query(sql, [clubId, ids, days]).then((r) => r.rows).catch(() => []);
  const [msgs, traces, convs, ai, texts] = await Promise.all([
    q(`SELECT "connectionId",
         COUNT(*) FILTER (WHERE direction='incoming')::int AS received,
         COUNT(*) FILTER (WHERE direction='outgoing')::int AS sent,
         COUNT(DISTINCT "contactId") FILTER (WHERE direction='incoming')::int AS contacts
       FROM "WhatsAppMessageLog" WHERE "clubId"=$1 AND "connectionId" = ANY($2) AND "createdAt" > ${since}
       GROUP BY "connectionId"`),
    q(`SELECT "connectionId",
         COUNT(*) FILTER (WHERE outcome='replied' AND action IN ('agent','agent_fallback'))::int AS "aiReplies",
         COUNT(*) FILTER (WHERE outcome='replied' AND action NOT IN ('agent','agent_fallback'))::int AS "otherReplies",
         COUNT(*) FILTER (WHERE reason='pausa_humana')::int AS "humanPaused",
         COUNT(*) FILTER (WHERE outcome='failed')::int AS failed,
         ROUND(AVG("totalMs") FILTER (WHERE outcome='replied'))::int AS "avgReplyMs"
       FROM "WhatsAppInboundTrace" WHERE "clubId"=$1 AND "connectionId" = ANY($2) AND "receivedAt" > ${since}
       GROUP BY "connectionId"`),
    q(`SELECT "connectionId",
         COUNT(*)::int AS conversations,
         COUNT(*) FILTER (WHERE "closedAt" IS NULL AND state IN ('nuevo','en_atencion','seguimiento') AND ("escalatedAt" IS NOT NULL OR "botHandled" = false))::int AS "pendingHuman",
         COUNT(*) FILTER (WHERE state IN ('resuelto','cerrado'))::int AS resolved,
         COUNT(*) FILTER (WHERE "escalatedAt" IS NOT NULL)::int AS escalated
       FROM "CrmConversation" WHERE "clubId"=$1 AND "connectionId" = ANY($2) AND "createdAt" > ${since}
       GROUP BY "connectionId"`),
    q(`SELECT substring(feature from 15) AS "connectionId", SUM(calls)::int AS calls,
         SUM("inputTokens" + "outputTokens")::bigint AS tokens, ROUND(SUM("costUsd")::numeric, 4)::float AS "costUsd"
       FROM "AiUsageDaily" WHERE "siteId"=$1 AND feature = ANY(SELECT 'whatsapp.line:' || x FROM unnest($2::text[]) x)
         AND day > (NOW() - ($3::int * INTERVAL '1 day'))::date
       GROUP BY feature`),
    q(`SELECT "bodyText" FROM "WhatsAppMessageLog" WHERE "clubId"=$1 AND "connectionId" = ANY($2)
         AND direction='incoming' AND "createdAt" > ${since} ORDER BY "createdAt" DESC LIMIT 2000`),
  ]);
  const by = (rows) => Object.fromEntries(rows.map((r) => [r.connectionId, r]));
  const M = by(msgs); const T = by(traces); const C = by(convs); const A = by(ai);
  const perLine = {};
  for (const id of ids) {
    perLine[id] = {
      received: M[id]?.received ?? 0,
      sent: M[id]?.sent ?? 0,
      contacts: M[id]?.contacts ?? 0,
      aiReplies: T[id]?.aiReplies ?? 0,
      otherReplies: T[id]?.otherReplies ?? 0,
      humanPaused: T[id]?.humanPaused ?? 0,
      failed: T[id]?.failed ?? 0,
      avgReplyMs: T[id]?.avgReplyMs ?? null,
      conversations: C[id]?.conversations ?? 0,
      pendingHuman: C[id]?.pendingHuman ?? 0,
      resolved: C[id]?.resolved ?? 0,
      escalated: C[id]?.escalated ?? 0,
      aiCalls: A[id]?.calls ?? 0,
      aiTokens: A[id] ? Number(A[id].tokens) : 0,
      aiCostUsd: A[id]?.costUsd ?? null,
    };
  }
  const sum = (k) => Object.values(perLine).reduce((acc, x) => acc + (Number(x[k]) || 0), 0);
  const avgs = Object.values(perLine).map((x) => x.avgReplyMs).filter((x) => x != null);
  const totals = {
    received: sum('received'), sent: sum('sent'), contacts: sum('contacts'),
    aiReplies: sum('aiReplies'), otherReplies: sum('otherReplies'), failed: sum('failed'),
    conversations: sum('conversations'), pendingHuman: sum('pendingHuman'), resolved: sum('resolved'),
    escalated: sum('escalated'), aiCalls: sum('aiCalls'), aiTokens: sum('aiTokens'),
    aiCostUsd: Object.values(perLine).some((x) => x.aiCostUsd != null) ? Math.round(sum('aiCostUsd') * 10000) / 10000 : null,
    avgReplyMs: avgs.length ? Math.round(avgs.reduce((a, b) => a + b, 0) / avgs.length) : null,
  };
  // Intenciones: clasificación determinista sobre lo ya guardado (sin IA).
  const counts = {};
  for (const r of texts) {
    const t = String(r.bodyText || '');
    if (!t || t.startsWith('[')) continue;
    const k = classifyIntent(t);
    counts[k] = (counts[k] || 0) + 1;
  }
  const intents = Object.entries(counts)
    .map(([k, n]) => ({ key: k, label: INTENTS[k]?.label || 'Otros temas', n }))
    .sort((a, b) => b.n - a.n);
  return { days, perLine, totals, intents };
}

/** Respuestas de IA de hoy (hora de Bogotá) de las líneas del módulo de un sitio. */
export async function aiRepliesToday(clubId, connectionId = null) {
  const r = await db.query(
    `SELECT COUNT(*)::int AS n FROM "WhatsAppInboundTrace" t
     WHERE t."clubId"=$1 AND t.outcome='replied' AND t.action IN ('agent','agent_fallback')
       AND ($2::text IS NULL OR t."connectionId"=$2)
       AND t."connectionId" IN (SELECT "connectionId" FROM "WhatsAppSmartLine" WHERE "clubId"=$1)
       AND t."receivedAt" >= date_trunc('day', NOW() AT TIME ZONE 'America/Bogota') AT TIME ZONE 'America/Bogota'`,
    [clubId, connectionId]
  ).catch(() => ({ rows: [{ n: 0 }] }));
  return r.rows[0]?.n || 0;
}

/** Pausar / reanudar el asistente para un contacto (intervención humana). */
export async function setContactAssistantPause(clubId, contactId, minutes, user) {
  const until = minutes > 0 ? new Date(Date.now() + minutes * 60 * 1000) : null;
  const r = await db.query(
    `UPDATE "WhatsAppContact" SET "autoReplyPausedUntil"=$3,"updatedAt"=NOW() WHERE id=$1 AND "clubId"=$2 RETURNING id`,
    [contactId, clubId, until]
  );
  if (!r.rows.length) return null;
  await audit({ clubId, user, action: until ? 'assistant.pause_contact' : 'assistant.resume_contact', detail: { contactId, minutes } });
  return { pausedUntil: until };
}

export default {
  audit, listAudit, recordDiagnostic, listDiagnostics,
  getPolicy, savePolicy, listOrganizations, searchClubs,
  resolveAccess, listMembers, listSiteUsers, upsertMember, deleteMember,
  listLines, getLine, getLineRaw, lineForConnection, countLines, countActiveAssistants,
  listEntities, createLine, updateLineProfile, saveAssistantProfile, setLineSources, markLine, deleteLine,
  sessionCallOpts, saveSessionProvisioning, getSessionByInstance, setSessionState,
  raiseSmartAlert, sendSmartQrReply, handleEvolutionEvent, monitorSessions, reconcileSessions,
  startLineProbe, handleSmartProbe, saveAgentVersion, listAgentVersions, getAgentVersion,
  listEntries, saveEntry, archiveEntry, scaffoldEntries, lineMetrics, aiRepliesToday, setContactAssistantPause,
  quickQrLine,
};
