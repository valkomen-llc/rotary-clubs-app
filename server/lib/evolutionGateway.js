// El adaptador de SALIDA y de sesión hacia Evolution API para las líneas QR
// del módulo «WhatsApp Inteligente» (v4.1410 → v4.1420).
//
// Actúa como la capa de infraestructura del WhatsApp Connection Manager:
//   · una INSTANCIA independiente de Evolution por línea (`cpwa-...`);
//   · soporta servidor dedicado (`WA_SMART_EVOLUTION_URL`, recomendado) o el
//     compartido (`EVOLUTION_API_URL`), más enrutamiento multi-servidor futuro;
//   · separa operaciones administrativas (llave GLOBAL obligatoria) de
//     operaciones por instancia (token individual cifrado si el proveedor lo
//     emitió);
//   · NUNCA toca instancias fuera del prefijo `cpwa-` (ni la Pasarela QR del
//     superadministrador ni instancias de otros clientes);
//   · NUNCA expone URLs, credenciales ni nombres de variables de entorno a los
//     clubes: cada error lleva `userMessage` amigable y `correlationId`.
import crypto from 'crypto';
import { instanceNameFor, webhookKeyFor, friendlyEvolutionError } from './whatsappSmart.js';

const TIMEOUT_MS = 15000;
const MODULE_INSTANCE_RE = /^cpwa-[a-z0-9]{8,20}$/;

const WEBHOOK_EVENTS = [
  'MESSAGES_UPSERT',
  'MESSAGES_UPDATE',
  'CONNECTION_UPDATE',
  'QRCODE_UPDATED',
  'LOGOUT_INSTANCE',
  'REMOVE_INSTANCE',
];

// v4.1414 / v4.1420 — LA LLAVE GLOBAL. Crear sesiones por club (`/instance/create`),
// listar instancias y configurar webhooks exige la llave GLOBAL del servidor
// Evolution (`AUTHENTICATION_API_KEY`). `EVOLUTION_GLOBAL_API_KEY` tiene prioridad
// sobre `EVOLUTION_API_KEY`; y `WA_SMART_EVOLUTION_URL` permite apuntar a un
// servidor Evolution dedicado para Club Platform sin afectar la Pasarela QR.
const cfg = (serverUrlOverride = null) => {
  const dedicatedUrl = String(process.env.WA_SMART_EVOLUTION_URL || '').replace(/\/$/, '');
  const sharedUrl = String(process.env.EVOLUTION_API_URL || '').replace(/\/$/, '');
  const url = String(serverUrlOverride || dedicatedUrl || sharedUrl || '').replace(/\/$/, '');
  const globalKey = process.env.EVOLUTION_GLOBAL_API_KEY || process.env.EVOLUTION_API_KEY || '';
  const keySource = process.env.EVOLUTION_GLOBAL_API_KEY ? 'EVOLUTION_GLOBAL_API_KEY' : 'EVOLUTION_API_KEY';
  const serverId = process.env.WA_SMART_EVOLUTION_SERVER_ID || (dedicatedUrl ? 'dedicated' : 'default');
  let protocol = 'unknown';
  try { protocol = url ? new URL(url).protocol.replace(':', '') : 'unknown'; } catch { protocol = 'unknown'; }
  return {
    url,
    key: globalKey,
    keySource,
    dedicatedServer: !!dedicatedUrl,
    serverId,
    protocol,
    legacyInstance: process.env.EVOLUTION_INSTANCE_NAME || 'clubplatform-admin',
  };
};

const makeCorrelationId = () => `wa-${crypto.randomBytes(4).toString('hex')}`;

class EvolutionError extends Error {
  constructor(message, {
    httpStatus = null, network = false, timeout = false, code = null,
    step = null, authScope = 'global', serverId = 'default', correlationId = null,
    userMessage = null,
  } = {}) {
    super(message);
    this.name = 'EvolutionError';
    this.httpStatus = httpStatus;
    this.evoNetwork = network;
    this.evoTimeout = timeout;
    this.code = code || undefined;
    this.step = step;
    this.authScope = authScope;
    this.serverId = serverId;
    this.correlationId = correlationId || makeCorrelationId();
    this.technicalMessage = message;
    this.userMessage = userMessage || friendlyEvolutionError({
      code: this.code, httpStatus, network, timeout, correlationId: this.correlationId,
    });
  }
}

/** El 401/403 de Evolution: detalle técnico para diagnóstico central + mensaje limpio para clubes. */
function keyRejected(step, status, { authScope = 'global', serverId = 'default' } = {}) {
  const c = cfg();
  const correlationId = makeCorrelationId();
  const technical =
    `El servidor de vinculación (Evolution) rechazó la credencial (${authScope}) al ${step} (HTTP ${status} «Unauthorized»). ` +
    `Para crear y administrar sesiones por club se necesita la llave GLOBAL del servidor Evolution (AUTHENTICATION_API_KEY), no el token de una instancia. ` +
    `La llave activa sale de ${c.keySource}. Cárgala en Vercel como EVOLUTION_GLOBAL_API_KEY y verifica la URL del servidor.`;
  return new EvolutionError(technical, {
    httpStatus: status,
    code: 'EVOLUTION_LLAVE_RECHAZADA',
    step,
    authScope,
    serverId,
    correlationId,
  });
}

export function evolutionConfigured() {
  const c = cfg();
  return !!(c.url && c.key);
}

export function currentServerMeta() {
  const c = cfg();
  return {
    serverId: c.serverId,
    dedicatedServer: c.dedicatedServer,
    protocol: c.protocol,
    httpsWarning: c.protocol === 'http',
    keySource: c.keySource,
  };
}

/** El secreto con el que se firman las llaves de webhook de las instancias. */
function webhookSecret() {
  return process.env.WA_SMART_WEBHOOK_SECRET || process.env.TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET || '';
}

export function webhookKey(instanceName) {
  return webhookKeyFor(instanceName, webhookSecret(), crypto.createHmac);
}

/** La URL pública a la que Evolution entrega los eventos de una instancia. */
export function webhookUrlFor(instanceName) {
  const base = String(process.env.WA_SMART_PUBLIC_BASE || 'https://app.clubplatform.org').replace(/\/$/, '');
  const apiBase = base.endsWith('/api') ? base : `${base}/api`;
  const key = webhookKey(instanceName);
  return `${apiBase}/whatsapp-smart/evolution/webhook/${encodeURIComponent(instanceName)}/${key}`;
}

function messageOf(data, fallback) {
  if (!data) return fallback;
  const m = data?.response?.message ?? data?.message ?? data?.error;
  if (Array.isArray(m)) return m.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(', ');
  if (typeof m === 'string') return m;
  return fallback;
}

/**
 * Ejecuta una llamada HTTP al servidor Evolution.
 *
 * Política explícita de credenciales:
 *   · `authScope: 'global'` (operaciones administrativas) usa SIEMPRE la llave
 *     global configurada; nunca cae en un token individual de instancia.
 *   · `authScope: 'instance'` usa el token individual de la instancia si fue
 *     provisto, y en su ausencia la llave del servidor.
 */
async function call(method, path, body, step = 'consultar el servidor', {
  serverUrl = null,
  authScope = 'global',
  instanceToken = null,
  timeoutMs = TIMEOUT_MS,
} = {}) {
  const c = cfg(serverUrl);
  const apiKey = authScope === 'instance' && instanceToken ? instanceToken : c.key;
  if (!c.url || !apiKey) {
    throw new EvolutionError(
      'El servidor de vinculación por QR no está configurado (faltan WA_SMART_EVOLUTION_URL/EVOLUTION_API_URL y la llave).',
      { code: 'EVOLUTION_SIN_CONFIGURAR', step, authScope, serverId: c.serverId }
    );
  }
  let res;
  try {
    res = await fetch(`${c.url}${path}`, {
      method,
      headers: { apikey: apiKey, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new EvolutionError(
      timeout ? `El servidor de vinculación no respondió a tiempo al ${step}.` : `No se pudo contactar al servidor de vinculación al ${step}.`,
      { network: !timeout, timeout, step, authScope, serverId: c.serverId }
    );
  }
  const text = await res.text().catch(() => '');
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (res.status === 401 || res.status === 403) throw keyRejected(step, res.status, { authScope, serverId: c.serverId });
  return { ok: res.ok, status: res.status, data };
}

/**
 * Diagnóstico del servidor de vinculación para el superadministrador: si
 * responde, qué versión dice ser, si usa HTTPS, y si la llave es GLOBAL (puede
 * listar y crear instancias). Nunca devuelve la URL ni la llave.
 */
export async function diagnose({ serverUrl = null } = {}) {
  const c = cfg(serverUrl);
  const out = {
    configured: !!(c.url && c.key),
    serverId: c.serverId,
    dedicatedServer: c.dedicatedServer,
    protocol: c.protocol,
    httpsWarning: c.protocol === 'http',
    keySource: c.keySource,
    webhookSecretDedicated: !!process.env.WA_SMART_WEBHOOK_SECRET,
    reachable: false,
    version: null,
    keyAccepted: null,
    globalKey: null,
    instances: null,
    moduleInstances: null,
    error: null,
    correlationId: null,
  };
  if (!out.configured) { out.error = 'Faltan la URL del servidor Evolution y/o la llave.'; return out; }
  try {
    const root = await fetch(`${c.url}/`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    out.reachable = true;
    const t = await root.text().catch(() => '');
    try { const j = JSON.parse(t); out.version = j?.version || j?.response?.version || null; } catch { /* no es JSON */ }
  } catch {
    out.error = 'No se pudo contactar al servidor de vinculación.';
    return out;
  }
  try {
    const r = await call('GET', '/instance/fetchInstances', null, 'listar las instancias', { serverUrl, authScope: 'global' });
    out.keyAccepted = r.ok;
    if (r.ok && Array.isArray(r.data)) {
      out.instances = r.data.length;
      out.moduleInstances = r.data.filter((i) => MODULE_INSTANCE_RE.test(i?.instance?.instanceName || i?.name || '')).length;
      const onlyLegacy = r.data.length === 1 && (r.data[0]?.instance?.instanceName || r.data[0]?.name) === c.legacyInstance;
      out.globalKey = onlyLegacy ? null : true;
    }
  } catch (err) {
    out.keyAccepted = false;
    out.globalKey = false;
    out.error = err.technicalMessage || err.message;
    out.correlationId = err.correlationId || null;
  }
  return out;
}

const guardName = (name) => {
  if (!MODULE_INSTANCE_RE.test(String(name || ''))) {
    throw new EvolutionError('Instancia fuera del módulo: esta capa sólo opera sobre las instancias de WhatsApp Inteligente.');
  }
  return encodeURIComponent(name);
};

export function instanceFor(connectionId) {
  return instanceNameFor(connectionId);
}

function normalizeQrDataUrl(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  return s.startsWith('data:image') ? s : `data:image/png;base64,${s}`;
}

function extractQrFromPayload(data) {
  if (!data || typeof data !== 'object') return { qr: null, pairingCode: null };
  const rawQr = data?.base64 || data?.qrcode?.base64 || null;
  const pairingCode = data?.pairingCode || data?.qrcode?.pairingCode || null;
  return { qr: normalizeQrDataUrl(rawQr), pairingCode };
}

function extractInstanceToken(data) {
  if (!data || typeof data !== 'object') return null;
  const candidate = data?.hash?.apikey || (typeof data?.hash === 'string' ? data.hash : null) || data?.instance?.token || data?.token || null;
  return typeof candidate === 'string' && candidate.trim().length >= 8 ? candidate.trim() : null;
}

function buildWebhookPayload(instanceName) {
  return {
    enabled: true,
    url: webhookUrlFor(instanceName),
    webhookByEvents: false,
    webhookBase64: false,
    byEvents: false,
    base64: false,
    events: WEBHOOK_EVENTS,
  };
}

/** Configura (o repara) el webhook HMAC de una instancia del módulo. */
export async function configureWebhook(instanceName, { serverUrl = null } = {}) {
  const path = guardName(instanceName);
  const webhook = buildWebhookPayload(instanceName);
  const set = await call('POST', `/webhook/set/${path}`, { webhook }, 'registrar el webhook de la línea', { serverUrl, authScope: 'global' });
  if (set.ok) return { ok: true, url: webhook.url };
  // Formato alterno compatible con versiones previas de Evolution.
  const fb = await call(
    'POST',
    `/webhook/set/${path}`,
    { url: webhook.url, enabled: true, webhook_by_events: false, webhook_base64: false, events: webhook.events },
    'registrar el webhook de la línea',
    { serverUrl, authScope: 'global' }
  ).catch(() => ({ ok: false }));
  return { ok: !!fb?.ok, url: webhook.url };
}

/** Consulta la configuración actual del webhook de una instancia del módulo. */
export async function findWebhook(instanceName, { serverUrl = null } = {}) {
  const path = guardName(instanceName);
  const r = await call('GET', `/webhook/find/${path}`, null, 'consultar el webhook de la línea', { serverUrl, authScope: 'global' });
  if (!r.ok || !r.data) return { configured: false, url: null, enabled: false };
  const w = r.data?.webhook || r.data;
  const expectedUrl = webhookUrlFor(instanceName);
  const actualUrl = w?.url || null;
  return {
    configured: !!(w?.enabled && actualUrl === expectedUrl),
    enabled: !!w?.enabled,
    matchesExpected: actualUrl === expectedUrl,
    events: Array.isArray(w?.events) ? w.events : [],
  };
}

/**
 * Lista EXCLUSIVAMENTE las instancias pertenecientes a WhatsApp Inteligente
 * (`cpwa-*`). Jamás devuelve ni modifica instancias de otros clientes ni de la
 * Pasarela QR heredada.
 */
export async function listModuleInstances({ serverUrl = null } = {}) {
  const r = await call('GET', '/instance/fetchInstances', null, 'reconciliar las instancias', { serverUrl, authScope: 'global' });
  if (!r.ok || !Array.isArray(r.data)) return [];
  const out = [];
  for (const row of r.data) {
    const name = row?.instance?.instanceName || row?.name || '';
    if (!MODULE_INSTANCE_RE.test(name)) continue;
    const owner = row.ownerJid || row.instance?.owner || row.owner || null;
    const digits = owner ? String(owner).split('@')[0].split(':')[0].replace(/\D/g, '') : '';
    out.push({
      instanceName: name,
      state: row.connectionStatus || row.instance?.status || row.instance?.state || row.status || 'close',
      phone: digits ? `+${digits}` : null,
      profileName: row.profileName || row.instance?.profileName || null,
      profilePicUrl: row.profilePicUrl || row.profilePictureUrl || row.instance?.profilePictureUrl || null,
    });
  }
  return out;
}

/** Crea la instancia (si no existe) con su webhook firmado. Idempotente. */
export async function ensureInstance(instanceName, { serverUrl = null } = {}) {
  const path = guardName(instanceName);
  const c = cfg(serverUrl);
  const webhook = buildWebhookPayload(instanceName);
  const found = await call('GET', `/instance/fetchInstances?instanceName=${path}`, null, 'buscar la sesión de la línea', { serverUrl, authScope: 'global' });
  const existingRow = found.ok && Array.isArray(found.data)
    ? found.data.find((i) => (i?.instance?.instanceName || i?.name) === instanceName)
    : null;
  const exists = !!existingRow;

  let initialQr = null;
  let initialPairingCode = null;
  let instanceToken = existingRow ? extractInstanceToken(existingRow) : null;

  if (!exists) {
    const created = await call('POST', '/instance/create', {
      instanceName,
      qrcode: true,
      integration: 'WHATSAPP-BAILEYS',
      syncFullHistory: false,
      groupsIgnore: true,
      readMessages: false,
      alwaysOnline: false,
      rejectCall: false,
      webhook,
    }, 'crear la sesión de la línea', { serverUrl, authScope: 'global' });
    if (!created.ok && created.status !== 403 && created.status !== 409) {
      throw new EvolutionError(
        messageOf(created.data, `No se pudo crear la sesión (HTTP ${created.status}).`),
        { httpStatus: created.status, step: 'crear la sesión de la línea', serverId: c.serverId }
      );
    }
    if (created.ok) {
      const q = extractQrFromPayload(created.data);
      initialQr = q.qr;
      initialPairingCode = q.pairingCode;
      instanceToken = extractInstanceToken(created.data) || instanceToken;
    }
  }

  // El webhook se (re)registra siempre: garantiza que cualquier versión de
  // Evolution (incluyendo v2.3.7) reciba eventos firmados por instancia.
  const wh = await configureWebhook(instanceName, { serverUrl }).catch(() => ({ ok: false }));
  return {
    created: !exists,
    qr: initialQr,
    pairingCode: initialPairingCode,
    instanceToken,
    webhookConfigured: !!wh.ok,
    serverId: c.serverId,
    serverUrl: c.dedicatedServer ? c.url : null,
  };
}

/** Pide el QR. Devuelve { qr: dataURL|null, pairingCode, state }. */
export async function connectInstance(instanceName, { serverUrl = null, instanceToken = null, retryIfEmpty = true } = {}) {
  const path = guardName(instanceName);
  const c = cfg(serverUrl);
  const run = async () => {
    const r = await call('GET', `/instance/connect/${path}`, null, 'generar el código QR', { serverUrl, authScope: 'instance', instanceToken });
    if (!r.ok) {
      throw new EvolutionError(
        messageOf(r.data, `No se pudo generar el código QR (HTTP ${r.status}).`),
        { httpStatus: r.status, step: 'generar el código QR', authScope: 'instance', serverId: c.serverId }
      );
    }
    const { qr, pairingCode } = extractQrFromPayload(r.data);
    const state = r.data?.instance?.state || r.data?.state || null;
    return { qr, pairingCode, state };
  };
  let out = await run();
  // En Evolution v2.3.7, justo después de `/instance/create` Baileys puede
  // tardar ~1 s en emitir el primer QR (`count: 0`). Un reintento breve evita
  // falsos errores en el primer intento.
  if (!out.qr && out.state !== 'open' && retryIfEmpty) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    out = await run();
  }
  return out;
}

export async function connectionState(instanceName, { serverUrl = null, instanceToken = null } = {}) {
  const path = guardName(instanceName);
  const c = cfg(serverUrl);
  const r = await call('GET', `/instance/connectionState/${path}`, null, 'leer el estado de la sesión', { serverUrl, authScope: 'instance', instanceToken });
  if (r.status === 404) return { exists: false, state: 'close' };
  if (!r.ok) {
    throw new EvolutionError(
      messageOf(r.data, `No se pudo leer el estado (HTTP ${r.status}).`),
      { httpStatus: r.status, step: 'leer el estado de la sesión', authScope: 'instance', serverId: c.serverId }
    );
  }
  const inst = r.data?.instance || r.data || {};
  return { exists: true, state: inst.state || inst.status || 'close' };
}

/** El número y el nombre del WhatsApp vinculado, si Evolution los conoce. */
export async function instanceInfo(instanceName, { serverUrl = null } = {}) {
  const path = guardName(instanceName);
  const r = await call('GET', `/instance/fetchInstances?instanceName=${path}`, null, 'consultar los datos del WhatsApp', { serverUrl, authScope: 'global' });
  if (!r.ok || !Array.isArray(r.data)) return { phone: null, profileName: null, profilePicUrl: null };
  const row = r.data.find((i) => (i?.instance?.instanceName || i?.name) === instanceName) || {};
  const owner = row.ownerJid || row.instance?.owner || row.owner || null;
  const digits = owner ? String(owner).split('@')[0].split(':')[0].replace(/\D/g, '') : '';
  return {
    phone: digits ? `+${digits}` : null,
    profileName: row.profileName || row.instance?.profileName || null,
    profilePicUrl: row.profilePicUrl || row.profilePictureUrl || row.instance?.profilePictureUrl || null,
  };
}

export async function restartInstance(instanceName, { serverUrl = null, instanceToken = null } = {}) {
  const path = guardName(instanceName);
  const r = await call('PUT', `/instance/restart/${path}`, null, 'reiniciar la sesión', { serverUrl, authScope: 'instance', instanceToken });
  return { ok: r.ok };
}

export async function logoutInstance(instanceName, { serverUrl = null, instanceToken = null } = {}) {
  const path = guardName(instanceName);
  const r = await call('DELETE', `/instance/logout/${path}`, null, 'desconectar la sesión', { serverUrl, authScope: 'instance', instanceToken });
  return { ok: r.ok || r.status === 404 };
}

export async function deleteInstance(instanceName, { serverUrl = null } = {}) {
  const path = guardName(instanceName);
  await call('DELETE', `/instance/logout/${path}`, null, 'desconectar la sesión', { serverUrl, authScope: 'global' }).catch(() => null);
  const r = await call('DELETE', `/instance/delete/${path}`, null, 'eliminar la sesión', { serverUrl, authScope: 'global' });
  return { ok: r.ok || r.status === 404 };
}

/**
 * Envía UN texto como respuesta. Devuelve { messageId }.
 * Lanza `EvolutionError` con `httpStatus` para que el agente clasifique si es
 * reintentable (red antes de conectar, 5xx) o definitivo.
 */
export async function sendText(instanceName, recipient, text, { serverUrl = null, instanceToken = null } = {}) {
  const path = guardName(instanceName);
  const c = cfg(serverUrl);
  if (!recipient) throw new EvolutionError('El contacto no tiene una dirección de WhatsApp utilizable.', { step: 'enviar la respuesta', authScope: 'instance', serverId: c.serverId });
  const r = await call('POST', `/message/sendText/${path}`, { number: recipient, text: String(text || '').slice(0, 4000) }, 'enviar la respuesta', { serverUrl, authScope: 'instance', instanceToken });
  if (!r.ok) {
    throw new EvolutionError(
      messageOf(r.data, `El servidor de vinculación rechazó el envío (HTTP ${r.status}).`),
      { httpStatus: r.status, step: 'enviar la respuesta', authScope: 'instance', serverId: c.serverId }
    );
  }
  const id = r.data?.key?.id || null;
  return { messageId: id ? `evo:${id}` : null };
}

export { EvolutionError, MODULE_INSTANCE_RE };

export default {
  diagnose, evolutionConfigured, currentServerMeta, webhookKey, webhookUrlFor, instanceFor,
  configureWebhook, findWebhook, listModuleInstances, ensureInstance,
  connectInstance, connectionState, instanceInfo, restartInstance, logoutInstance, deleteInstance, sendText,
};
