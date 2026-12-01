// La API del módulo «WhatsApp Inteligente» (v4.1410).
//
// DOS REGLAS QUE NO SE NEGOCIAN:
//   1. El sitio sale del TOKEN (o, para el operador de la plataforma, de
//      `?clubId=`). Nunca del cuerpo. Lo ajeno responde 404.
//   2. Cada acción comprueba el PERMISO de la persona en el servidor
//      (`can(role, permiso)`). La pantalla sólo esconde lo que de todos modos
//      se rechazaría aquí.
import db from '../lib/db.js';
import {
  PURPOSES, CONNECTION_TYPES, SESSION_STATES, ROLES, PERMISSIONS, ENTRY_SECTIONS,
  SOURCE_TYPES, KNOWLEDGE_TIERS, QR_TTL_SECONDS, can, canReachConnection,
  canCreateConnection, wizardBlockers, nextWizardStep, buildBaseInstruction,
  suggestedSections, suggestedSources, securityRules, mapEvolutionState, ROLE_IDS,
  DEFAULT_POLICY, MAX_GROUP_WINDOW_SECONDS,
} from '../lib/whatsappSmart.js';
import * as store from '../lib/whatsappSmartStore.js';
import {
  upsertConnectionAgent, getConnectionAgent, sealToken, openToken, markVerified,
  updateConnection, getConnection, setConnectionStatus,
} from '../lib/whatsappConnectionStore.js';
import { looksLikeMetaId } from '../lib/whatsappConnections.js';

console.log('[whatsapp-smart] v4.1414.0 — el 401 de Evolution se explica (llave global, EVOLUTION_GLOBAL_API_KEY) y se diagnostica desde Administración central; Conectar → Escanear → Listo (QR sin formularios, nombre y foto de WhatsApp, sin respuestas hasta activar el asistente); sin candado durante la configuración del sitio; habilitado de fábrica para el club piloto; WhatsApp Inteligente: líneas de los clubes (Business Platform o QR autorizado), asistentes con conocimiento por niveles, sesiones vigiladas y permisos por persona.');

const WA_API = `https://graph.facebook.com/${process.env.WA_API_VERSION || 'v21.0'}`;

const isOperatorReq = (req) => req?.user?.role === 'administrator' || req?.user?.role === 'superadmin';

const fail = (res, err, status = 400, req = null) => {
  const code = err?.status || status;
  if (code >= 500 || err?.name === 'EvolutionError') {
    console.error('[WA-Smart]', err?.correlationId || '-', err?.technicalMessage || err?.message || err);
  }
  if (err?.name === 'EvolutionError') {
    const body = {
      error: err.userMessage || 'No pudimos completar la operación con el servicio de WhatsApp.',
      code: err.code || undefined,
      correlationId: err.correlationId || undefined,
    };
    if (isOperatorReq(req) && err.technicalMessage) {
      body.technicalDetail = err.technicalMessage;
    }
    return res.status(code).json(body);
  }
  res.status(code).json({ error: err?.message || 'Error inesperado', code: err?.code || undefined });
};

const httpError = (status, message, code = undefined) => Object.assign(new Error(message), { status, code });

/** El acceso de quien llama + una comprobación de permiso. */
async function ctx(req, permission = 'view') {
  const a = await store.resolveAccess(req);
  if (!a.clubId) throw httpError(400, 'No se pudo determinar el sitio. Si eres operador de la plataforma, indica ?clubId=.');
  if (!a.role) throw httpError(403, 'No tienes acceso a WhatsApp Inteligente en este sitio. Pídele al administrador del club que te asigne un rol.', 'SIN_ROL');
  if (!can(a.role, permission)) throw httpError(403, 'Tu rol no permite esta acción.', 'SIN_PERMISO');
  return a;
}

/** La línea, acotada por sitio y por las líneas que la persona alcanza. */
async function lineFor(req, a) {
  const id = String(req.params.id || '');
  if (!canReachConnection(a, id)) throw httpError(404, 'Línea no encontrada.');
  const raw = await store.getLineRaw(a.clubId, id);
  if (!raw) throw httpError(404, 'Línea no encontrada.');
  return raw;
}

const userOf = (req) => ({ id: req.user?.id || null, name: req.user?.name || null, email: req.user?.email || null });

// ── Catálogo y resumen ─────────────────────────────────────────────────────

export async function catalog(req, res) {
  try {
    const a = await ctx(req, 'view');
    const { evolutionConfigured } = await import('../lib/evolutionGateway.js');
    const policy = await store.getPolicy(a.clubId);
    const perms = Object.fromEntries(Object.keys(PERMISSIONS).map((p) => [p, can(a.role, p)]));
    res.json({
      clubId: a.clubId,
      role: a.role,
      roleLabel: a.role === 'platform' ? 'Superadministrador de Club Platform' : ROLES[a.role]?.label || a.role,
      permissions: perms,
      purposes: PURPOSES,
      connectionTypes: CONNECTION_TYPES,
      sessionStates: SESSION_STATES,
      roles: ROLES,
      entrySections: ENTRY_SECTIONS,
      sourceTypes: SOURCE_TYPES,
      knowledgeTiers: KNOWLEDGE_TIERS,
      qrTtlSeconds: QR_TTL_SECONDS,
      maxGroupWindowSeconds: MAX_GROUP_WINDOW_SECONDS,
      evolutionConfigured: evolutionConfigured(),
      policy: { ...policy, _saved: undefined, _updatedAt: undefined },
      securityRulesPreview: securityRules({}),
    });
  } catch (err) { fail(res, err); }
}

export async function overview(req, res) {
  try {
    const a = await ctx(req, 'view');
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    const lines = await store.listLines(a.clubId, { connectionIds: a.role === 'platform' || a.role === 'club_admin' ? null : a.connectionIds });
    const metrics = await store.lineMetrics(a.clubId, lines.map((l) => l.id), { days });
    const policy = await store.getPolicy(a.clubId);
    res.json({
      days,
      counts: {
        lines: lines.length,
        connected: lines.filter((l) => (l.type === 'evolution_qr' ? l.session?.state === 'connected' : l.status === 'active' && !!l.lastVerifiedAt)).length,
        assistantsActive: lines.filter((l) => l.agentConfig?.enabled).length,
        needsAttention: lines.filter((l) => l.session && SESSION_STATES[l.session.state]?.alert).length,
      },
      limits: { maxConnections: policy.maxConnections, maxAssistants: policy.maxAssistants, dailyAiReplies: policy.dailyAiReplies },
      aiRepliesToday: await store.aiRepliesToday(a.clubId, null),
      totals: metrics.totals,
      perLine: metrics.perLine,
      intents: metrics.intents,
      lines,
    });
  } catch (err) { fail(res, err); }
}

export async function entities(req, res) {
  try {
    const a = await ctx(req, 'view');
    const type = String(req.query.type || '');
    if (!['event', 'project', 'program', 'campaign'].includes(type)) return res.json([]);
    res.json(await store.listEntities(a.clubId, type));
  } catch (err) { fail(res, err); }
}

// ── Las líneas ─────────────────────────────────────────────────────────────

export async function listLines(req, res) {
  try {
    const a = await ctx(req, 'view');
    res.json(await store.listLines(a.clubId, { connectionIds: a.role === 'platform' || a.role === 'club_admin' ? null : a.connectionIds }));
  } catch (err) { fail(res, err); }
}

export async function createLine(req, res) {
  try {
    const a = await ctx(req, 'manage_connections');
    const b = req.body || {};
    const type = b.type === 'evolution_qr' ? 'evolution_qr' : 'meta_cloud';
    if (!String(b.displayName || '').trim()) throw httpError(400, 'La conexión necesita un nombre.');
    const policy = await store.getPolicy(a.clubId);
    const gate = canCreateConnection(policy, { currentCount: await store.countLines(a.clubId), type });
    if (!gate.ok) throw httpError(409, gate.message, gate.code);
    if (type === 'evolution_qr') {
      const { evolutionConfigured } = await import('../lib/evolutionGateway.js');
      if (!evolutionConfigured()) throw httpError(409, 'El servidor de vinculación por QR no está configurado en la plataforma.', 'EVOLUTION_SIN_CONFIGURAR');
    }
    const line = await store.createLine(a.clubId, b, userOf(req));
    res.status(201).json(line);
  } catch (err) { fail(res, err); }
}

export async function getLine(req, res) {
  try {
    const a = await ctx(req, 'view');
    const raw = await lineFor(req, a);
    res.json(store.publicLine(raw));
  } catch (err) { fail(res, err); }
}

export async function updateLine(req, res) {
  try {
    const a = await ctx(req, 'manage_connections');
    await lineFor(req, a);
    const line = await store.updateLineProfile(a.clubId, req.params.id, req.body || {}, userOf(req));
    if (!line) throw httpError(404, 'Línea no encontrada.');
    const { forgetSmartLine } = await import('../services/whatsappSmartRuntime.js');
    forgetSmartLine(req.params.id);
    res.json(line);
  } catch (err) { fail(res, err); }
}

export async function deleteLine(req, res) {
  try {
    const a = await ctx(req, 'delete_connections');
    await lineFor(req, a);
    const ok = await store.deleteLine(a.clubId, req.params.id, userOf(req));
    const { forgetSmartLine } = await import('../services/whatsappSmartRuntime.js');
    forgetSmartLine(req.params.id);
    res.json({ ok });
  } catch (err) { fail(res, err, 400, req); }
}

/** Lo que falta en cada paso del asistente guiado. */
export async function readiness(req, res) {
  try {
    const a = await ctx(req, 'view');
    const raw = await lineFor(req, a);
    const entries = await store.listEntries(a.clubId, req.params.id);
    const sources = Array.isArray(raw.line.sources) ? raw.line.sources : [];
    const hasApprovedEntry = entries.some((e) => e.status === 'approved' && String(e.content || '').trim());
    const hasAnySource = hasApprovedEntry || sources.some((s) => s !== 'entries' && s !== 'rotary_general');
    const blockers = wizardBlockers({
      profile: { ...raw.line, simulatedAt: raw.line.simulatedAt, realTestAt: raw.line.realTestAt },
      connection: raw.connection,
      session: raw.session || {},
      agent: raw.agent || {},
      knowledge: { hasAnySource },
    });
    res.json({ blockers, nextStep: nextWizardStep(blockers), ready: nextWizardStep(blockers) === 6 });
  } catch (err) { fail(res, err); }
}

// ── Paso 2: vincular ───────────────────────────────────────────────────────

/** Business Platform: los identificadores de Meta y el token, verificados contra Meta. */
export async function linkMeta(req, res) {
  try {
    const a = await ctx(req, 'manage_connections');
    const raw = await lineFor(req, a);
    if (raw.connection.webhookProvider !== 'meta_cloud') throw httpError(409, 'Esta línea es de vinculación por QR.');
    const { phoneNumberId, wabaId, accessToken } = req.body || {};
    if (!looksLikeMetaId(String(phoneNumberId || ''))) throw httpError(400, 'El ID del número de teléfono debe ser sólo dígitos (lo copias de Meta → WhatsApp → Configuración de la API).');
    if (!looksLikeMetaId(String(wabaId || ''))) throw httpError(400, 'El ID de la cuenta de WhatsApp Business (WABA) debe ser sólo dígitos.');
    const hasStored = !!raw.connection.accessTokenEnc;
    if (!accessToken && !hasStored) throw httpError(400, 'Falta el token de acceso.');
    const token = accessToken ? String(accessToken).trim() : openToken(raw.connection.accessTokenEnc).token;
    // Verificación REAL contra Meta: el número existe y el token lo alcanza.
    let check;
    try {
      const r = await fetch(`${WA_API}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating`, {
        headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12000),
      });
      const data = await r.json().catch(() => ({}));
      check = { ok: r.ok && !data?.error, data };
    } catch (e) {
      check = { ok: false, data: { error: { message: e.message } } };
    }
    if (!check.ok) throw httpError(409, `Meta no aceptó estos datos: ${check.data?.error?.message || 'sin detalle'}. Revisa el ID del número y que el token tenga permiso sobre esa cuenta.`, 'META_RECHAZO');
    const patch = { phoneNumberId: String(phoneNumberId).trim(), wabaId: String(wabaId).trim() };
    if (accessToken) {
      const sealed = sealToken(String(accessToken).trim());
      patch.accessTokenEnc = sealed.value;
    }
    try {
      await updateConnection(raw.connection.id, patch, { clubId: a.clubId });
    } catch (e) {
      if (/WhatsAppConnection_pnid_key/.test(e.message || '')) throw httpError(409, 'Ese número ya está conectado en otra línea de la plataforma.', 'NUMERO_EN_USO');
      throw e;
    }
    const phone = check.data?.display_phone_number ? `+${String(check.data.display_phone_number).replace(/\D/g, '')}` : null;
    await markVerified(raw.connection.id, { phoneNumber: phone });
    await setConnectionStatus(raw.connection.id, 'active', { clubId: a.clubId });
    await store.audit({ clubId: a.clubId, connectionId: raw.connection.id, user: userOf(req), action: 'line.link_meta', detail: { phoneNumberId: patch.phoneNumberId, wabaId: patch.wabaId, verifiedName: check.data?.verified_name || null } });
    res.json({ ok: true, phone, verifiedName: check.data?.verified_name || null, line: await store.getLine(a.clubId, raw.connection.id) });
  } catch (err) { fail(res, err); }
}

/** QR: crea la instancia (si falta) y devuelve un código QR vigente. */
/**
 * Crea (si falta) la instancia y devuelve un QR vigente de UNA línea QR.
 * Compartido por «Generar código» (reconectar) y la conexión rápida.
 */
async function issueQr(a, raw, req) {
  if (raw.connection.webhookProvider !== 'evolution_qr' || !raw.session) throw httpError(409, 'Esta línea no es de vinculación por QR.');
  const policy = await store.getPolicy(a.clubId);
  if (!policy.qrAuthorized) throw httpError(409, 'La vinculación por QR no está autorizada para esta organización.', 'QR_NO_AUTORIZADO');
  if (policy.suspended || raw.session.state === 'suspended') throw httpError(409, 'La línea está suspendida por el superadministrador.', 'SUSPENDIDA');
  const evo = await import('../lib/evolutionGateway.js');
  try {
    const ensured = await evo.ensureInstance(raw.session.instanceName, { serverUrl: raw.session.serverUrl || null });
    await store.saveSessionProvisioning(raw.connection.id, {
      serverId: ensured.serverId,
      serverUrl: ensured.serverUrl,
      instanceToken: ensured.instanceToken,
      webhookConfigured: ensured.webhookConfigured,
    });
    const callOpts = {
      serverUrl: ensured.serverUrl || raw.session.serverUrl || null,
      instanceToken: ensured.instanceToken || store.sessionCallOpts(raw.session).instanceToken || null,
    };

    if (ensured.qr) {
      await store.setSessionState(raw.connection.id, 'awaiting_link', { qrIssued: true, silent: true });
      await store.audit({ clubId: a.clubId, connectionId: raw.connection.id, user: userOf(req), action: 'session.qr_issued', detail: { created: ensured.created } });
      return { state: 'awaiting_link', qr: ensured.qr, pairingCode: ensured.pairingCode || null, expiresInSeconds: QR_TTL_SECONDS, lineId: raw.connection.id };
    }

    const st = await evo.connectionState(raw.session.instanceName, callOpts).catch(() => ({ state: 'close' }));
    if (st.state === 'open') {
      const info = await evo.instanceInfo(raw.session.instanceName, { serverUrl: callOpts.serverUrl }).catch(() => ({}));
      await store.setSessionState(raw.connection.id, 'connected', { phone: info.phone, profileName: info.profileName, profilePicUrl: info.profilePicUrl });
      return { state: 'connected', qr: null, lineId: raw.connection.id, line: await store.getLine(a.clubId, raw.connection.id) };
    }

    const out = await evo.connectInstance(raw.session.instanceName, callOpts);
    if (out.state === 'open') {
      const info = await evo.instanceInfo(raw.session.instanceName, { serverUrl: callOpts.serverUrl }).catch(() => ({}));
      await store.setSessionState(raw.connection.id, 'connected', { phone: info.phone, profileName: info.profileName, profilePicUrl: info.profilePicUrl });
      return { state: 'connected', qr: null, lineId: raw.connection.id, line: await store.getLine(a.clubId, raw.connection.id) };
    }
    if (!out.qr) {
      throw new evo.EvolutionError('Evolution no devolvió base64 de QR en /instance/connect.', {
        httpStatus: 502, code: 'SIN_QR', step: 'generar el código QR',
      });
    }
    await store.setSessionState(raw.connection.id, 'awaiting_link', { qrIssued: true, silent: true });
    await store.audit({ clubId: a.clubId, connectionId: raw.connection.id, user: userOf(req), action: 'session.qr_issued', detail: { created: ensured.created } });
    return { state: 'awaiting_link', qr: out.qr, pairingCode: out.pairingCode || null, expiresInSeconds: QR_TTL_SECONDS, lineId: raw.connection.id };
  } catch (err) {
    if (err?.name === 'EvolutionError') {
      await store.recordDiagnostic({ clubId: a.clubId, connectionId: raw.connection.id, user: userOf(req), operation: 'issueQr', err, providerState: raw.session.state });
    }
    throw err;
  }
}

/** QR: crea la instancia (si falta) y devuelve un código QR vigente. También «Reconectar». */
export async function qrStart(req, res) {
  try {
    const a = await ctx(req, 'manage_connections');
    const raw = await lineFor(req, a);
    res.json(await issueQr(a, raw, req));
  } catch (err) { fail(res, err, 502, req); }
}

/**
 * v4.1413 — CONECTAR → ESCANEAR → LISTO. Sin ningún formulario: la línea se
 * crea (o se reutiliza la que quedó a medias) y se devuelve el QR de una
 * sesión REAL. Nombre, número y foto salen de WhatsApp al vincularse.
 */
export async function quickQr(req, res) {
  try {
    const a = await ctx(req, 'manage_connections');
    const policy = await store.getPolicy(a.clubId);
    const gate = canCreateConnection(policy, { currentCount: await store.countLines(a.clubId), type: 'evolution_qr' });
    if (!policy.qrAuthorized) throw httpError(409, gate.message || 'La vinculación por QR no está autorizada para esta organización.', 'QR_NO_AUTORIZADO');
    if (policy.suspended) throw httpError(409, gate.message, gate.code);
    const { evolutionConfigured } = await import('../lib/evolutionGateway.js');
    if (!evolutionConfigured()) throw httpError(409, 'El servicio de vinculación por QR no está disponible en este momento. Contacta al administrador de Club Platform.', 'EVOLUTION_SIN_CONFIGURAR');
    const { line, reused } = await store.quickQrLine(a.clubId, userOf(req), { allowCreate: gate.ok });
    if (!line) throw httpError(409, gate.message, gate.code);
    const raw = await store.getLineRaw(a.clubId, line.id);
    const out = await issueQr(a, raw, req);
    res.json({ ...out, reused });
  } catch (err) { fail(res, err, 502, req); }
}

/** QR: el estado REAL de la sesión (y un QR nuevo si sigue esperando). */
export async function qrStatus(req, res) {
  try {
    const a = await ctx(req, 'view');
    const raw = await lineFor(req, a);
    if (!raw.session) throw httpError(409, 'Esta línea no es de vinculación por QR.');
    const evo = await import('../lib/evolutionGateway.js');
    if (!evo.evolutionConfigured()) return res.json({ state: raw.session.state, qr: null, configured: false });
    const opts = store.sessionCallOpts(raw.session);
    const st = await evo.connectionState(raw.session.instanceName, opts).catch((e) => ({ error: e.userMessage || e.message, code: e.code, correlationId: e.correlationId }));
    if (st.error) return res.json({ state: raw.session.state, qr: null, error: st.error, code: st.code, correlationId: st.correlationId });
    let next = st.exists
      ? mapEvolutionState(st.state, { hasQr: raw.session.state === 'awaiting_link', previous: raw.session.state })
      : raw.session.state;
    let qr = null;
    let info = {};
    if (next === 'connected') {
      info = await evo.instanceInfo(raw.session.instanceName, { serverUrl: opts.serverUrl }).catch(() => ({}));
    } else if (raw.session.state === 'awaiting_link' && can(a.role, 'manage_connections') && req.query.refresh === '1') {
      const out = await evo.connectInstance(raw.session.instanceName, opts).catch(() => ({}));
      qr = out.qr || null;
      if (qr) next = 'awaiting_link';
    }
    if (next !== raw.session.state || next === 'connected') {
      await store.setSessionState(raw.connection.id, next, { phone: info.phone, profileName: info.profileName, profilePicUrl: info.profilePicUrl, qrIssued: !!qr });
    }
    res.json({
      state: next,
      stateLabel: SESSION_STATES[next]?.label,
      qr,
      phone: info.phone || raw.session.phone || null,
      profileName: info.profileName || raw.session.profileName || null,
    });
  } catch (err) { fail(res, err, 502, req); }
}

export async function qrRestart(req, res) {
  try {
    const a = await ctx(req, 'manage_connections');
    const raw = await lineFor(req, a);
    if (!raw.session) throw httpError(409, 'Esta línea no es de vinculación por QR.');
    const evo = await import('../lib/evolutionGateway.js');
    await evo.restartInstance(raw.session.instanceName, store.sessionCallOpts(raw.session));
    await store.setSessionState(raw.connection.id, 'reconnecting', { silent: true });
    await store.audit({ clubId: a.clubId, connectionId: raw.connection.id, user: userOf(req), action: 'session.restart' });
    res.json({ ok: true, line: await store.getLine(a.clubId, raw.connection.id) });
  } catch (err) { fail(res, err, 502, req); }
}

export async function qrLogout(req, res) {
  try {
    const a = await ctx(req, 'disconnect_connections');
    const raw = await lineFor(req, a);
    if (!raw.session) throw httpError(409, 'Esta línea no es de vinculación por QR.');
    const evo = await import('../lib/evolutionGateway.js');
    await evo.logoutInstance(raw.session.instanceName, store.sessionCallOpts(raw.session)).catch(() => null);
    await store.setSessionState(raw.connection.id, 'disconnected', { error: 'Desconectada desde el panel.', silent: true });
    await store.audit({ clubId: a.clubId, connectionId: raw.connection.id, user: userOf(req), action: 'session.logout' });
    res.json({ ok: true, line: await store.getLine(a.clubId, raw.connection.id) });
  } catch (err) { fail(res, err, 502, req); }
}

// ── Paso 3: el asistente ───────────────────────────────────────────────────

const AGENT_FIELDS = ['name', 'systemPrompt', 'modelSlug', 'useKnowledge', 'historyLimit', 'humanPauseMinutes', 'fallbackMessage', 'temperature', 'maxTokens'];

function snapshotOf(agent, assistant) {
  const s = {};
  for (const k of AGENT_FIELDS) s[k] = agent?.[k] ?? null;
  s.enabled = !!agent?.enabled;
  s.assistant = assistant || {};
  return s;
}

export async function getAssistant(req, res) {
  try {
    const a = await ctx(req, 'view');
    const raw = await lineFor(req, a);
    const clubName = (await db.query(`SELECT name FROM "Club" WHERE id=$1`, [a.clubId])).rows[0]?.name || '';
    const policy = await store.getPolicy(a.clubId);
    res.json({
      agent: raw.agent ? store.publicLine(raw).agentConfig : null,
      assistant: store.publicLine(raw).assistant,
      allowedModels: policy.allowedModels,
      baseInstruction: buildBaseInstruction({ purpose: raw.line.purpose, entityName: raw.line.entityName, clubName, assistantName: raw.agent?.name }),
    });
  } catch (err) { fail(res, err); }
}

/**
 * Guarda el asistente. NO lo enciende: encender es `activate`, que exige las
 * pruebas del paso 5. Cada guardado con cambios es una VERSIÓN recuperable.
 */
export async function saveAssistant(req, res) {
  try {
    const a = await ctx(req, 'configure_assistant');
    const raw = await lineFor(req, a);
    const b = req.body || {};
    const policy = await store.getPolicy(a.clubId);
    const patch = {};
    if (b.name !== undefined) patch.name = String(b.name || '').trim().slice(0, 80) || 'Asistente';
    if (b.systemPrompt !== undefined) patch.systemPrompt = String(b.systemPrompt || '').slice(0, 20000);
    if (b.modelSlug !== undefined) {
      if (!policy.allowedModels.includes(String(b.modelSlug))) throw httpError(400, `El modelo «${b.modelSlug}» no está habilitado para esta organización.`);
      patch.modelSlug = String(b.modelSlug);
    }
    if (b.historyLimit !== undefined) patch.historyLimit = Math.min(40, Math.max(2, Math.round(Number(b.historyLimit) || 12)));
    if (b.humanPauseMinutes !== undefined) patch.humanPauseMinutes = Math.min(10080, Math.max(0, Math.round(Number(b.humanPauseMinutes) || 0)));
    if (b.fallbackMessage !== undefined) patch.fallbackMessage = String(b.fallbackMessage || '').slice(0, 600) || null;
    if (b.temperature !== undefined) patch.temperature = Math.min(1.2, Math.max(0, Number(b.temperature) || 0.6));
    if (b.maxTokens !== undefined) patch.maxTokens = Math.min(2000, Math.max(100, Math.round(Number(b.maxTokens) || 600)));
    patch.useKnowledge = true;
    // La línea del módulo nunca hereda el agente del sitio: si no existía, se
    // crea APAGADO (`enabled` sólo cambia por `activate`).
    if (!raw.agent) patch.enabled = false;
    const agent = await upsertConnectionAgent(raw.connection.id, a.clubId, patch);
    const assistant = b.assistant ? await store.saveAssistantProfile(a.clubId, raw.connection.id, b.assistant) : raw.line.assistant;
    const { probe, ...assistantClean } = assistant || {};
    const version = await store.saveAgentVersion(a.clubId, raw.connection.id, snapshotOf(agent, assistantClean), userOf(req), b.note || null);
    const { forgetSmartLine } = await import('../services/whatsappSmartRuntime.js');
    forgetSmartLine(raw.connection.id);
    await store.audit({ clubId: a.clubId, connectionId: raw.connection.id, user: userOf(req), action: 'assistant.save', detail: { version: version?.version || null, fields: Object.keys(patch) } });
    res.json({ ok: true, version, line: await store.getLine(a.clubId, raw.connection.id) });
  } catch (err) { fail(res, err); }
}

export async function listVersions(req, res) {
  try {
    const a = await ctx(req, 'view');
    await lineFor(req, a);
    res.json(await store.listAgentVersions(a.clubId, req.params.id));
  } catch (err) { fail(res, err); }
}

export async function restoreVersion(req, res) {
  try {
    const a = await ctx(req, 'configure_assistant');
    const raw = await lineFor(req, a);
    const v = await store.getAgentVersion(a.clubId, raw.connection.id, req.params.versionId);
    if (!v) throw httpError(404, 'Versión no encontrada.');
    const snap = v.snapshot || {};
    const patch = {};
    for (const k of AGENT_FIELDS) if (snap[k] !== undefined && snap[k] !== null) patch[k] = snap[k];
    // Restaurar no enciende ni apaga: es la configuración, no la activación.
    const agent = await upsertConnectionAgent(raw.connection.id, a.clubId, patch);
    const assistant = snap.assistant ? await store.saveAssistantProfile(a.clubId, raw.connection.id, snap.assistant) : raw.line.assistant;
    const { probe, ...assistantClean } = assistant || {};
    const version = await store.saveAgentVersion(a.clubId, raw.connection.id, snapshotOf(agent, assistantClean), userOf(req), `Restaurada desde la versión ${v.version}`);
    const { forgetSmartLine } = await import('../services/whatsappSmartRuntime.js');
    forgetSmartLine(raw.connection.id);
    await store.audit({ clubId: a.clubId, connectionId: raw.connection.id, user: userOf(req), action: 'assistant.restore', detail: { from: v.version, to: version?.version || null } });
    res.json({ ok: true, version, line: await store.getLine(a.clubId, raw.connection.id) });
  } catch (err) { fail(res, err); }
}

/** «Generar instrucciones con IA»: mejora la instrucción base con el conocimiento real. */
export async function generateInstruction(req, res) {
  try {
    const a = await ctx(req, 'configure_assistant');
    const raw = await lineFor(req, a);
    const clubName = (await db.query(`SELECT name FROM "Club" WHERE id=$1`, [a.clubId])).rows[0]?.name || '';
    const base = buildBaseInstruction({ purpose: raw.line.purpose, entityName: raw.line.entityName, clubName, assistantName: req.body?.name || raw.agent?.name });
    const { buildLineKnowledge } = await import('../lib/whatsappSmartKnowledge.js');
    const kn = await buildLineKnowledge({ clubId: a.clubId, connectionId: raw.connection.id, line: raw.line, bypassCache: true });
    const { routeToModel } = await import('../lib/ai-router.js');
    const system = [
      'Redactas la INSTRUCCIÓN MAESTRA de un asistente virtual de WhatsApp de un club rotario.',
      'Parte de la instrucción base y personalízala con el propósito, la personalidad y el tono indicados.',
      'NO copies datos concretos (fechas, tarifas, direcciones, enlaces) dentro de la instrucción: esos datos los lee el asistente en vivo de su base de conocimiento. Puedes mencionar QUÉ temas cubre.',
      'Escribe en español, en segunda persona («Eres…»), con viñetas cortas. Máximo 450 palabras. Devuelve SOLO la instrucción.',
    ].join('\n');
    const user = [
      `INSTRUCCIÓN BASE:\n${base}`,
      `PROPÓSITO: ${req.body?.purpose || raw.line.assistant?.purpose || '(no indicado)'}`,
      `PERSONALIDAD: ${req.body?.personality || raw.line.assistant?.personality || '(no indicada)'}`,
      `TONO: ${req.body?.tone || raw.line.assistant?.tone || '(no indicado)'}`,
      `TEMAS DISPONIBLES EN LA BASE DE CONOCIMIENTO: ${kn.included.map((i) => i.title).join('; ') || '(todavía vacía)'}`,
    ].join('\n\n');
    const text = await routeToModel('gemini-2.5-flash', system, user, [], { feature: `whatsapp.line:${raw.connection.id}`, siteId: a.clubId });
    res.json({ instruction: String(text || '').trim() || base, base });
  } catch (err) { fail(res, err, 502); }
}

/**
 * El simulador INTERNO: usa lo que está EN PANTALLA (guardado o no) y el
 * conocimiento real de la línea. No pasa por WhatsApp, el proveedor, el
 * webhook ni el emisor: demuestra el modelo, la instrucción y el conocimiento,
 * nada más. La prueba real es `probe`.
 */
export async function simulate(req, res) {
  try {
    const a = await ctx(req, 'configure_assistant');
    const raw = await lineFor(req, a);
    const b = req.body || {};
    const message = String(b.message || '').trim().slice(0, 2000);
    if (!message) throw httpError(400, 'Escribe un mensaje de prueba.');
    const policy = await store.getPolicy(a.clubId);
    const draft = b.draft || {};
    const agent = {
      systemPrompt: draft.systemPrompt ?? raw.agent?.systemPrompt ?? '',
      modelSlug: policy.allowedModels.includes(draft.modelSlug) ? draft.modelSlug : (raw.agent?.modelSlug || policy.allowedModels[0]),
      fallbackMessage: draft.fallbackMessage ?? raw.agent?.fallbackMessage ?? null,
    };
    if (!String(agent.systemPrompt).trim()) throw httpError(400, 'Falta la instrucción maestra.');
    const line = { ...raw.line, assistant: { ...(raw.line.assistant || {}), ...(draft.assistant || {}) } };
    const { buildSmartSystemPrompt } = await import('../services/whatsappSmartRuntime.js');
    const built = await buildSmartSystemPrompt({ clubId: a.clubId, connection: raw.connection, line, agent, messageText: message });
    const history = (Array.isArray(b.history) ? b.history : []).slice(-12)
      .map((h) => ({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content || '').slice(0, 2000) }))
      .filter((h) => h.content);
    while (history.length && history[0].role === 'assistant') history.shift();
    const { routeToModel } = await import('../lib/ai-router.js');
    const t0 = Date.now();
    let reply = '';
    let error = null;
    try {
      reply = String(await routeToModel(agent.modelSlug, built.systemPrompt, message, history, { feature: `whatsapp.line:${raw.connection.id}`, siteId: a.clubId }) || '').trim();
    } catch (e) { error = e.message; }
    if (!reply && agent.fallbackMessage) reply = agent.fallbackMessage;
    await store.markLine(a.clubId, raw.connection.id, 'simulated');
    res.json({
      reply, error, ms: Date.now() - t0, model: agent.modelSlug,
      knowledge: { included: built.knowledge.included, omitted: built.knowledge.omitted, failed: built.knowledge.failed, chars: built.knowledge.chars },
    });
  } catch (err) { fail(res, err, 502); }
}

// ── Paso 4: conocimiento ───────────────────────────────────────────────────

export async function getKnowledge(req, res) {
  try {
    const a = await ctx(req, 'view');
    const raw = await lineFor(req, a);
    res.json({
      sources: Array.isArray(raw.line.sources) ? raw.line.sources : [],
      suggestedSources: suggestedSources(raw.line.purpose),
      suggestedSections: suggestedSections(raw.line.purpose),
      entries: await store.listEntries(a.clubId, raw.connection.id),
      entity: raw.line.entityId ? { type: raw.line.entityType, id: raw.line.entityId, name: raw.line.entityName } : null,
    });
  } catch (err) { fail(res, err); }
}

export async function setSources(req, res) {
  try {
    const a = await ctx(req, 'manage_knowledge');
    const raw = await lineFor(req, a);
    const sources = await store.setLineSources(a.clubId, raw.connection.id, req.body?.sources, userOf(req));
    const { forgetSmartLine } = await import('../services/whatsappSmartRuntime.js');
    forgetSmartLine(raw.connection.id);
    res.json({ sources });
  } catch (err) { fail(res, err); }
}

export async function createEntry(req, res) {
  try {
    const a = await ctx(req, 'manage_knowledge');
    const raw = await lineFor(req, a);
    res.status(201).json(await store.saveEntry(a.clubId, raw.connection.id, req.body || {}, userOf(req)));
  } catch (err) { fail(res, err); }
}

export async function updateEntry(req, res) {
  try {
    const a = await ctx(req, 'manage_knowledge');
    const raw = await lineFor(req, a);
    const row = await store.saveEntry(a.clubId, raw.connection.id, req.body || {}, userOf(req), { id: req.params.entryId });
    if (!row) throw httpError(404, 'Ficha no encontrada.');
    res.json(row);
  } catch (err) { fail(res, err); }
}

export async function deleteEntry(req, res) {
  try {
    const a = await ctx(req, 'manage_knowledge');
    const raw = await lineFor(req, a);
    const ok = await store.archiveEntry(a.clubId, raw.connection.id, req.params.entryId, userOf(req));
    if (!ok) throw httpError(404, 'Ficha no encontrada.');
    res.json({ ok });
  } catch (err) { fail(res, err); }
}

export async function scaffold(req, res) {
  try {
    const a = await ctx(req, 'manage_knowledge');
    const raw = await lineFor(req, a);
    const sections = Array.isArray(req.body?.sections) && req.body.sections.length ? req.body.sections : suggestedSections(raw.line.purpose);
    res.json({ created: await store.scaffoldEntries(a.clubId, raw.connection.id, sections, userOf(req)) });
  } catch (err) { fail(res, err); }
}

/** Lo que el asistente leería AHORA: el conocimiento compuesto, por niveles. */
export async function previewKnowledge(req, res) {
  try {
    const a = await ctx(req, 'view');
    const raw = await lineFor(req, a);
    const { buildLineKnowledge } = await import('../lib/whatsappSmartKnowledge.js');
    const kn = await buildLineKnowledge({ clubId: a.clubId, connectionId: raw.connection.id, line: raw.line, query: String(req.query.q || ''), bypassCache: true });
    res.json(kn);
  } catch (err) { fail(res, err); }
}

// ── Paso 5: prueba y activación ────────────────────────────────────────────

export async function startProbe(req, res) {
  try {
    const a = await ctx(req, 'configure_assistant');
    const raw = await lineFor(req, a);
    const connected = raw.connection.webhookProvider === 'evolution_qr' ? raw.session?.state === 'connected' : raw.connection.status === 'active';
    if (!connected) throw httpError(409, 'La línea tiene que estar conectada para la prueba real.');
    const probe = await store.startLineProbe(a.clubId, raw.connection.id);
    const { forgetSmartLine } = await import('../services/whatsappSmartRuntime.js');
    forgetSmartLine(raw.connection.id);
    res.json({ ...probe, instructions: `Desde OTRO teléfono, envía por WhatsApp al número de la línea un mensaje que contenga «${probe.code}». La plataforma responderá con una confirmación.` });
  } catch (err) { fail(res, err); }
}

/** Enciende o apaga la atención automatizada. Encender exige el paso 5 completo. */
export async function activate(req, res) {
  try {
    const a = await ctx(req, 'configure_assistant');
    const raw = await lineFor(req, a);
    const enabled = !!req.body?.enabled;
    if (enabled) {
      if (!raw.agent || !String(raw.agent.systemPrompt || '').trim()) throw httpError(409, 'Guarda primero la configuración del asistente (paso 3).');
      if (!raw.line.simulatedAt) throw httpError(409, 'Falta la prueba interna en el simulador (paso 5).', 'FALTA_SIMULACION');
      if (!raw.line.realTestAt && a.role !== 'platform') throw httpError(409, 'Falta la prueba real por WhatsApp (paso 5): un mensaje recibido y respondido por la línea.', 'FALTA_PRUEBA_REAL');
      const policy = await store.getPolicy(a.clubId);
      if (policy.suspended) throw httpError(409, 'El módulo está suspendido para esta organización.', 'SUSPENDIDA');
      if (!raw.agent.enabled && (await store.countActiveAssistants(a.clubId)) >= policy.maxAssistants) {
        throw httpError(409, `La organización ya tiene ${policy.maxAssistants} asistentes activos, el máximo de su plan.`, 'LIMITE_ASISTENTES');
      }
    }
    await upsertConnectionAgent(raw.connection.id, a.clubId, { enabled });
    if (enabled) await store.markLine(a.clubId, raw.connection.id, 'activated');
    const { forgetSmartLine } = await import('../services/whatsappSmartRuntime.js');
    forgetSmartLine(raw.connection.id);
    await store.audit({ clubId: a.clubId, connectionId: raw.connection.id, user: userOf(req), action: enabled ? 'assistant.activate' : 'assistant.deactivate' });
    res.json({ ok: true, line: await store.getLine(a.clubId, raw.connection.id) });
  } catch (err) { fail(res, err); }
}

// ── Conversaciones ─────────────────────────────────────────────────────────

/** Las conversaciones abiertas que piden a una persona, en las líneas del módulo. */
export async function needsHuman(req, res) {
  try {
    const a = await ctx(req, 'converse');
    const lines = await store.listLines(a.clubId, { connectionIds: a.role === 'platform' || a.role === 'club_admin' ? null : a.connectionIds });
    const ids = lines.map((l) => l.id);
    if (!ids.length) return res.json([]);
    const r = await db.query(
      `SELECT c.id, c."connectionId", c.state, c."escalatedAt", c."lastInboundAt", c."assignedTo",
              w.id AS "contactId", w.name AS "contactName", w.phone, w."autoReplyPausedUntil"
       FROM "CrmConversation" c JOIN "WhatsAppContact" w ON w.id = c."contactId"
       WHERE c."clubId"=$1 AND c."connectionId" = ANY($2) AND c."closedAt" IS NULL AND c."escalatedAt" IS NOT NULL
         AND c.state NOT IN ('resuelto','cerrado')
       ORDER BY c."escalatedAt" DESC LIMIT 100`,
      [a.clubId, ids]
    ).catch(() => ({ rows: [] }));
    res.json(r.rows.map((x) => ({ ...x, lineName: lines.find((l) => l.id === x.connectionId)?.displayName || null })));
  } catch (err) { fail(res, err); }
}

export async function contactAssistant(req, res) {
  try {
    const a = await ctx(req, 'converse');
    const action = req.body?.action;
    const minutes = action === 'pause' ? Math.min(10080, Math.max(5, Number(req.body?.minutes) || 120)) : 0;
    const out = await store.setContactAssistantPause(a.clubId, req.params.contactId, minutes, userOf(req));
    if (!out) throw httpError(404, 'Contacto no encontrado.');
    res.json(out);
  } catch (err) { fail(res, err); }
}

// ── Analíticas ─────────────────────────────────────────────────────────────

export async function analytics(req, res) {
  try {
    const a = await ctx(req, 'view');
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    const lines = await store.listLines(a.clubId, { connectionIds: a.role === 'platform' || a.role === 'club_admin' ? null : a.connectionIds });
    const wanted = req.query.connectionId ? lines.filter((l) => l.id === req.query.connectionId) : lines;
    const metrics = await store.lineMetrics(a.clubId, wanted.map((l) => l.id), { days });
    res.json({ ...metrics, lines: wanted.map((l) => ({ id: l.id, displayName: l.displayName, type: l.type, session: l.session, status: l.status })) });
  } catch (err) { fail(res, err); }
}

// ── Configuración: miembros, bitácora, política (lectura) ──────────────────

export async function listMembers(req, res) {
  try {
    const a = await ctx(req, 'view');
    res.json({
      members: await store.listMembers(a.clubId),
      users: can(a.role, 'manage_members') ? await store.listSiteUsers(a.clubId) : [],
      roles: ROLES,
      policy: await store.getPolicy(a.clubId),
    });
  } catch (err) { fail(res, err); }
}

export async function upsertMember(req, res) {
  try {
    const a = await ctx(req, 'manage_members');
    const { userId, role, connectionIds } = req.body || {};
    if (!ROLE_IDS.includes(role)) throw httpError(400, 'Rol desconocido.');
    res.json(await store.upsertMember(a.clubId, { userId, role, connectionIds }, userOf(req)));
  } catch (err) { fail(res, err); }
}

export async function deleteMember(req, res) {
  try {
    const a = await ctx(req, 'manage_members');
    res.json({ ok: await store.deleteMember(a.clubId, req.params.memberId, userOf(req)) });
  } catch (err) { fail(res, err); }
}

export async function auditLog(req, res) {
  try {
    const a = await ctx(req, 'manage_settings');
    res.json(await store.listAudit(a.clubId, { connectionId: req.query.connectionId || null, limit: Number(req.query.limit) || 100 }));
  } catch (err) { fail(res, err); }
}

// ── Administración central (sólo el operador de la plataforma) ─────────────

function requireOperator(req) {
  const r = req.user?.role;
  if (r !== 'administrator' && r !== 'superadmin') throw httpError(403, 'Sólo el superadministrador de Club Platform.');
}

export async function adminOrgs(req, res) {
  try {
    requireOperator(req);
    const { evolutionConfigured, currentServerMeta } = await import('../lib/evolutionGateway.js');
    const [sessions, assistantsR, diagCountR] = await Promise.all([
      db.query(`SELECT state, COUNT(*)::int AS n FROM "WhatsAppSmartSession" GROUP BY state`).catch(() => ({ rows: [] })),
      db.query(`SELECT COUNT(*)::int AS n FROM "WhatsAppSmartLine" l JOIN "WhatsAppConnectionAgent" a ON a."connectionId"=l."connectionId" WHERE a.enabled=true`).catch(() => ({ rows: [{ n: 0 }] })),
      db.query(`SELECT COUNT(*)::int AS n FROM "WhatsAppSmartAudit" WHERE action='diagnostic.evolution_error' AND "createdAt" > NOW() - INTERVAL '24 hours'`).catch(() => ({ rows: [{ n: 0 }] })),
    ]);
    res.json({
      orgs: await store.listOrganizations(),
      sessionsByState: sessions.rows,
      assistantsActive: assistantsR.rows[0]?.n || 0,
      diagnosticErrors24h: diagCountR.rows[0]?.n || 0,
      evolutionConfigured: evolutionConfigured(),
      serverMeta: currentServerMeta(),
      defaults: DEFAULT_POLICY,
    });
  } catch (err) { fail(res, err, 400, req); }
}

export async function adminSearchClubs(req, res) {
  try {
    requireOperator(req);
    res.json(await store.searchClubs(req.query.q));
  } catch (err) { fail(res, err); }
}

export async function adminGetPolicy(req, res) {
  try {
    requireOperator(req);
    res.json(await store.getPolicy(req.params.clubId));
  } catch (err) { fail(res, err); }
}

export async function adminSavePolicy(req, res) {
  try {
    requireOperator(req);
    const club = await db.query(`SELECT id FROM "Club" WHERE id=$1`, [req.params.clubId]);
    if (!club.rows.length) throw httpError(404, 'Organización no encontrada.');
    res.json(await store.savePolicy(req.params.clubId, req.body || {}, userOf(req)));
  } catch (err) { fail(res, err); }
}

/** Suspende o reactiva UNA línea (incidencias, abuso, solicitud del club). */
export async function adminSuspendLine(req, res) {
  try {
    requireOperator(req);
    const conn = await getConnection(req.params.id);
    if (!conn) throw httpError(404, 'Línea no encontrada.');
    const suspend = !!req.body?.suspended;
    const hasSession = (await db.query(`SELECT 1 FROM "WhatsAppSmartSession" WHERE "connectionId"=$1`, [conn.id])).rows.length > 0;
    if (hasSession) {
      await store.setSessionState(conn.id, suspend ? 'suspended' : 'disconnected', { force: true, silent: true, error: suspend ? `Suspendida por el superadministrador${req.body?.reason ? `: ${String(req.body.reason).slice(0, 200)}` : ''}.` : null });
    }
    await setConnectionStatus(conn.id, suspend ? 'paused' : 'draft', {});
    await store.audit({ clubId: conn.clubId, connectionId: conn.id, user: userOf(req), action: suspend ? 'admin.suspend_line' : 'admin.unsuspend_line', detail: { reason: req.body?.reason || null } });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
}

/** v4.1414 — ¿El servidor de vinculación responde y la llave es la GLOBAL? */
export async function adminEvolutionCheck(req, res) {
  try {
    requireOperator(req);
    const { diagnose } = await import('../lib/evolutionGateway.js');
    res.json(await diagnose());
  } catch (err) { fail(res, err); }
}

export async function adminMonitor(req, res) {
  try {
    requireOperator(req);
    res.json(await store.monitorSessions({ limit: 100 }));
  } catch (err) { fail(res, err, 400, req); }
}

export async function adminReconcile(req, res) {
  try {
    requireOperator(req);
    const repairWebhooks = !!req.body?.repairWebhooks;
    res.json(await store.reconcileSessions({ limit: 200, repairWebhooks }));
  } catch (err) { fail(res, err, 502, req); }
}

export async function adminDiagnostics(req, res) {
  try {
    requireOperator(req);
    res.json(await store.listDiagnostics({ limit: Number(req.query.limit) || 50 }));
  } catch (err) { fail(res, err, 400, req); }
}

// ── El webhook PÚBLICO de Evolution ────────────────────────────────────────

export async function evolutionWebhook(req, res) {
  try {
    const out = await store.handleEvolutionEvent(String(req.params.instance || ''), String(req.params.key || ''), req.body || {});
    res.status(out.status).json(out.body);
  } catch (err) {
    // Un 200 con el error: si Evolution recibe 5xx reintenta, y un reintento
    // de un mensaje ya procesado lo frena la idempotencia, pero un fallo
    // permanente se repetiría sin fin.
    console.error('[WA-Smart] Webhook de Evolution:', err.message);
    res.status(200).json({ ok: false });
  }
}

// ── La bandeja del CLUB ────────────────────────────────────────────────────
//
// La bandeja de Comunicaciones CRM es la de la PLATAFORMA (un solo inquilino y
// rol de agente): no sirve para un club. Ésta reutiliza sus funciones
// (`crmInbox.js`) pero ACOTADA: sólo conversaciones del sitio del token y de
// las líneas del módulo que la persona alcanza. Lo ajeno es 404.

async function smartLineIds(a) {
  const lines = await store.listLines(a.clubId, { connectionIds: a.role === 'platform' || a.role === 'club_admin' ? null : a.connectionIds });
  return lines;
}

async function conversationFor(req, a) {
  const lines = await smartLineIds(a);
  const ids = lines.map((l) => l.id);
  if (!ids.length) throw httpError(404, 'Conversación no encontrada.');
  const r = await db.query(
    `SELECT c.*, w.name AS "contactName", w.phone, w."autoReplyPausedUntil", w."autoReplyDisabled"
     FROM "CrmConversation" c JOIN "WhatsAppContact" w ON w.id = c."contactId"
     WHERE c.id=$1 AND c."clubId"=$2 AND c."connectionId" = ANY($3)`,
    [req.params.convId, a.clubId, ids]
  );
  if (!r.rows.length) throw httpError(404, 'Conversación no encontrada.');
  return { conv: r.rows[0], lines };
}

export async function listConversations(req, res) {
  try {
    const a = await ctx(req, 'converse');
    const lines = await smartLineIds(a);
    let ids = lines.map((l) => l.id);
    if (req.query.connectionId) ids = ids.filter((x) => x === req.query.connectionId);
    if (!ids.length) return res.json({ conversations: [], lines: lines.map((l) => ({ id: l.id, displayName: l.displayName })) });
    const params = [a.clubId, ids];
    const where = [`c."clubId"=$1`, `c."connectionId" = ANY($2)`];
    if (req.query.state === 'open') where.push(`c."closedAt" IS NULL AND c.state NOT IN ('resuelto','cerrado')`);
    else if (req.query.state) { params.push(String(req.query.state)); where.push(`c.state=$${params.length}`); }
    if (req.query.mine === '1') { params.push(req.user?.id || ''); where.push(`c."assignedTo"=$${params.length}`); }
    if (req.query.human === '1') where.push(`c."escalatedAt" IS NOT NULL`);
    if (req.query.q) { params.push(`%${String(req.query.q).slice(0, 80)}%`); where.push(`(w.name ILIKE $${params.length} OR w.phone ILIKE $${params.length})`); }
    if (req.query.entity) {
      const byEntity = lines.filter((l) => l.entityId === req.query.entity).map((l) => l.id);
      params.push(byEntity); where.push(`c."connectionId" = ANY($${params.length})`);
    }
    const r = await db.query(
      `SELECT c.id, c."connectionId", c.state, c.tags, c."assignedTo", c."escalatedAt", c."lastInboundAt", c."lastOutboundAt",
              c."createdAt", w.id AS "contactId", w.name AS "contactName", w.phone, w."autoReplyPausedUntil",
              (SELECT l."bodyText" FROM "WhatsAppMessageLog" l WHERE l."contactId"=c."contactId" AND l."connectionId"=c."connectionId"
                ORDER BY l."createdAt" DESC LIMIT 1) AS "lastMessage",
              (SELECT l."createdAt" FROM "WhatsAppMessageLog" l WHERE l."contactId"=c."contactId" AND l."connectionId"=c."connectionId"
                ORDER BY l."createdAt" DESC LIMIT 1) AS "lastMessageAt",
              u.name AS "assigneeName"
       FROM "CrmConversation" c
       JOIN "WhatsAppContact" w ON w.id = c."contactId"
       LEFT JOIN "User" u ON u.id = c."assignedTo"
       WHERE ${where.join(' AND ')}
       ORDER BY COALESCE(c."lastInboundAt", c."createdAt") DESC LIMIT 200`,
      params
    );
    const byId = Object.fromEntries(lines.map((l) => [l.id, l]));
    res.json({
      conversations: r.rows.map((x) => ({ ...x, lineName: byId[x.connectionId]?.displayName || null, entityName: byId[x.connectionId]?.entityName || null })),
      lines: lines.map((l) => ({ id: l.id, displayName: l.displayName, entityId: l.entityId, entityName: l.entityName })),
    });
  } catch (err) { fail(res, err); }
}

export async function getConversation(req, res) {
  try {
    const a = await ctx(req, 'converse');
    const { conv, lines } = await conversationFor(req, a);
    const [messages, notes, events] = await Promise.all([
      // Los mensajes de ESTA línea, y quién envió cada saliente: si su id es
      // la respuesta registrada en la traza, lo escribió el asistente.
      db.query(
        `SELECT l.id, l.direction, l."bodyText", l.status, l."createdAt",
                (t.id IS NOT NULL) AS "byAssistant", t.action AS "assistantAction"
         FROM "WhatsAppMessageLog" l
         LEFT JOIN "WhatsAppInboundTrace" t ON t."replyMessageId" = l."messageId" AND t."connectionId" = l."connectionId"
         WHERE l."contactId"=$1 AND l."connectionId"=$2
         ORDER BY l."createdAt" DESC LIMIT 150`,
        [conv.contactId, conv.connectionId]
      ).catch(() => ({ rows: [] })),
      db.query(`SELECT * FROM "CrmConversationNote" WHERE "conversationId"=$1 ORDER BY "createdAt" ASC`, [conv.id]).catch(() => ({ rows: [] })),
      db.query(`SELECT * FROM "CrmConversationEvent" WHERE "conversationId"=$1 ORDER BY "createdAt" ASC LIMIT 100`, [conv.id]).catch(() => ({ rows: [] })),
    ]);
    const line = lines.find((l) => l.id === conv.connectionId);
    res.json({ ...conv, lineName: line?.displayName || null, lineType: line?.type || null, messages: messages.rows.reverse(), notes: notes.rows, events: events.rows, assignable: can(a.role, 'manage_members') ? await store.listSiteUsers(a.clubId) : [] });
  } catch (err) { fail(res, err); }
}

/** Respuesta de una PERSONA: sale por la línea del hilo y pausa al asistente. */
export async function replyConversation(req, res) {
  try {
    const a = await ctx(req, 'converse');
    const { conv } = await conversationFor(req, a);
    const text = String(req.body?.text || '').trim().slice(0, 3500);
    if (!text) throw httpError(400, 'Escribe la respuesta.');
    const connection = await getConnection(conv.connectionId, { clubId: a.clubId });
    if (!connection) throw httpError(409, 'La línea de esta conversación ya no está conectada.');
    const contact = (await db.query(`SELECT id, phone FROM "WhatsAppContact" WHERE id=$1`, [conv.contactId])).rows[0];
    const { sendWhatsAppTextMessage } = await import('./crmController.js');
    let sent;
    try {
      sent = await sendWhatsAppTextMessage({ clubId: a.clubId, contact, text, connection });
    } catch (e) {
      const hint = /131047|24/.test(String(e.metaCode || e.message)) ? ' (Fuera de la ventana de 24 h de WhatsApp: en Business Platform sólo se puede escribir con una plantilla aprobada.)' : '';
      throw httpError(409, `No se pudo enviar: ${e.message}${hint}`);
    }
    const agent = await getConnectionAgent(connection.id);
    const minutes = Number(agent?.humanPauseMinutes ?? 120);
    if (minutes > 0) {
      await db.query(`UPDATE "WhatsAppContact" SET "autoReplyPausedUntil"=$2,"updatedAt"=NOW() WHERE id=$1`, [conv.contactId, new Date(Date.now() + minutes * 60000)]);
    }
    await db.query(
      `UPDATE "CrmConversation" SET "lastOutboundAt"=NOW(), "botHandled"=false,
         "assignedTo"=COALESCE("assignedTo",$2), state=CASE WHEN state IN ('nuevo','en_atencion') THEN 'pendiente_respuesta' ELSE state END, "updatedAt"=NOW()
       WHERE id=$1`,
      [conv.id, req.user?.id || null]
    );
    await store.audit({ clubId: a.clubId, connectionId: connection.id, user: userOf(req), action: 'conversation.reply', detail: { conversationId: conv.id } });
    res.json({ ok: true, messageId: sent?.messageId || null, pausedMinutes: minutes });
  } catch (err) { fail(res, err); }
}

export async function conversationAction(req, res) {
  try {
    const a = await ctx(req, 'converse');
    const { conv } = await conversationFor(req, a);
    const inbox = await import('../lib/crmInbox.js');
    const actor = { actorId: req.user?.id || null, actorName: req.user?.name || req.user?.email || null };
    const b = req.body || {};
    let out = null;
    switch (req.params.action) {
      case 'take':
        out = await inbox.assignConversation(conv.id, { userId: req.user?.id, ...actor });
        break;
      case 'assign': {
        if (!can(a.role, 'manage_members')) throw httpError(403, 'Sólo el administrador del club asigna conversaciones a otras personas.');
        if (b.userId) {
          const u = await db.query(`SELECT 1 FROM "User" WHERE id=$1 AND "clubId"=$2`, [b.userId, a.clubId]);
          if (!u.rows.length) throw httpError(404, 'Esa persona no pertenece a este sitio.');
        }
        out = await inbox.assignConversation(conv.id, { userId: b.userId || null, ...actor });
        break;
      }
      case 'state':
        out = await inbox.setConversationState(conv.id, String(b.state || ''), actor);
        break;
      case 'notes':
        out = await inbox.addNote(conv.id, { body: String(b.body || '').slice(0, 4000), authorId: actor.actorId, authorName: actor.actorName });
        break;
      case 'tags':
        out = await inbox.tagConversation(conv.id, { add: (b.add || []).map(String).slice(0, 10), remove: (b.remove || []).map(String).slice(0, 10), ...actor });
        break;
      case 'request-human':
        await db.query(`UPDATE "CrmConversation" SET "escalatedAt"=COALESCE("escalatedAt",NOW()),"botHandled"=false,"updatedAt"=NOW() WHERE id=$1`, [conv.id]);
        out = { ok: true };
        break;
      case 'pause-assistant':
      case 'resume-assistant': {
        const minutes = req.params.action === 'pause-assistant' ? Math.min(10080, Math.max(5, Number(b.minutes) || 120)) : 0;
        out = await store.setContactAssistantPause(a.clubId, conv.contactId, minutes, userOf(req));
        break;
      }
      default:
        throw httpError(404, 'Acción desconocida.');
    }
    res.json({ ok: true, result: out });
  } catch (err) { fail(res, err); }
}
