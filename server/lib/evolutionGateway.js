// El adaptador de SALIDA y de sesión hacia Evolution API para las líneas QR
// del módulo «WhatsApp Inteligente» (v4.1410).
//
// Una INSTANCIA de Evolution por línea (`instanceNameFor(connectionId)`), en el
// MISMO servidor de Evolution que ya usa la Pasarela QR del superadministrador
// (EVOLUTION_API_URL / EVOLUTION_API_KEY). La instancia de la Pasarela
// (EVOLUTION_INSTANCE_NAME) NO se toca nunca desde aquí: esta capa sólo opera
// sobre nombres con el prefijo `cpwa-`.
//
// Por qué es posible en Vercel: Evolution mantiene la sesión de WhatsApp en SU
// proceso persistente; la función serverless sólo le habla por HTTP. La sesión
// no depende de que nadie tenga el panel abierto. Lo que NO podemos garantizar
// es la disponibilidad del servidor de Evolution ni que WhatsApp no cierre la
// sesión: por eso el estado se vigila y se avisa, no se promete.
//
// ⚠️ La llave global de Evolution NUNCA sale hacia el navegador ni hacia un
// registro. Los errores se devuelven con el mensaje del proveedor, sin URL.
import crypto from 'crypto';
import { instanceNameFor, webhookKeyFor } from './whatsappSmart.js';

const TIMEOUT_MS = 15000;

// v4.1414 — LA LLAVE GLOBAL. Crear una sesión por club (`/instance/create`) y
// listar instancias exige la llave GLOBAL del servidor Evolution
// (AUTHENTICATION_API_KEY). El token de UNA instancia —el de la Pasarela QR del
// Distrito— sólo opera sobre esa instancia y Evolution responde 401
// «Unauthorized» a todo lo demás. `EVOLUTION_GLOBAL_API_KEY` permite cargar la
// global sin tocar la que usa la Pasarela; sin ella se usa EVOLUTION_API_KEY.
const cfg = () => ({
  url: String(process.env.EVOLUTION_API_URL || '').replace(/\/$/, ''),
  key: process.env.EVOLUTION_GLOBAL_API_KEY || process.env.EVOLUTION_API_KEY || '',
  keySource: process.env.EVOLUTION_GLOBAL_API_KEY ? 'EVOLUTION_GLOBAL_API_KEY' : 'EVOLUTION_API_KEY',
  legacyInstance: process.env.EVOLUTION_INSTANCE_NAME || 'clubplatform-admin',
});

/** El 401/403 de Evolution, dicho con el paso y la salida. */
function keyRejected(step, status) {
  const c = cfg();
  const e = new EvolutionError(
    `El servidor de vinculación (Evolution) rechazó la llave de la plataforma al ${step} (HTTP ${status} «Unauthorized»). ` +
    `Para crear una sesión por club se necesita la llave GLOBAL del servidor Evolution (AUTHENTICATION_API_KEY), no el token de una instancia. ` +
    `La que se está usando sale de ${c.keySource}. Cárgala en Vercel como EVOLUTION_GLOBAL_API_KEY y vuelve a intentar.`,
    { httpStatus: status }
  );
  e.code = 'EVOLUTION_LLAVE_RECHAZADA';
  return e;
}

export function evolutionConfigured() {
  const c = cfg();
  return !!(c.url && c.key);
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
  // El panel central, no el dominio por el que entró la petición: un club puede
  // abrir el panel desde su propio dominio y ése no tiene por qué existir
  // mañana. WA_SMART_PUBLIC_BASE lo cambia (p. ej. para un entorno de prueba).
  const base = String(process.env.WA_SMART_PUBLIC_BASE || 'https://app.clubplatform.org').replace(/\/$/, '');
  const apiBase = base.endsWith('/api') ? base : `${base}/api`;
  const key = webhookKey(instanceName);
  return `${apiBase}/whatsapp-smart/evolution/webhook/${encodeURIComponent(instanceName)}/${key}`;
}

class EvolutionError extends Error {
  constructor(message, { httpStatus = null, network = false, timeout = false } = {}) {
    super(message);
    this.httpStatus = httpStatus;
    this.evoNetwork = network;
    this.evoTimeout = timeout;
  }
}

function messageOf(data, fallback) {
  if (!data) return fallback;
  const m = data?.response?.message ?? data?.message ?? data?.error;
  if (Array.isArray(m)) return m.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(', ');
  if (typeof m === 'string') return m;
  return fallback;
}

async function call(method, path, body, step = 'consultar el servidor') {
  const c = cfg();
  if (!c.url || !c.key) throw new EvolutionError('El servidor de vinculación por QR no está configurado (faltan EVOLUTION_API_URL / EVOLUTION_API_KEY).');
  let res;
  try {
    res = await fetch(`${c.url}${path}`, {
      method,
      headers: { apikey: c.key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new EvolutionError(timeout ? 'El servidor de vinculación por QR no respondió a tiempo.' : 'No se pudo contactar al servidor de vinculación por QR.', { network: !timeout, timeout });
  }
  const text = await res.text().catch(() => '');
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (res.status === 401 || res.status === 403) throw keyRejected(step, res.status);
  return { ok: res.ok, status: res.status, data };
}

/**
 * Diagnóstico del servidor de vinculación para el superadministrador: si
 * responde, qué versión dice ser y si la llave es GLOBAL (puede listar
 * instancias y, por lo tanto, crearlas). Nunca devuelve la URL ni la llave.
 */
export async function diagnose() {
  const c = cfg();
  const out = { configured: !!(c.url && c.key), keySource: c.keySource, reachable: false, version: null, keyAccepted: null, globalKey: null, instances: null, moduleInstances: null, error: null };
  if (!out.configured) { out.error = 'Faltan EVOLUTION_API_URL y/o la llave.'; return out; }
  try {
    const root = await fetch(`${c.url}/`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    out.reachable = true;
    const t = await root.text().catch(() => '');
    try { const j = JSON.parse(t); out.version = j?.version || j?.response?.version || null; } catch { /* no es JSON */ }
  } catch (err) {
    out.error = 'No se pudo contactar al servidor de vinculación.';
    return out;
  }
  try {
    const r = await call('GET', '/instance/fetchInstances', null, 'listar las instancias');
    out.keyAccepted = r.ok;
    if (r.ok && Array.isArray(r.data)) {
      out.instances = r.data.length;
      out.moduleInstances = r.data.filter((i) => /^cpwa-/.test(i?.instance?.instanceName || i?.name || '')).length;
      // Con el token de UNA instancia, Evolution devuelve sólo esa: no alcanza
      // para crear otras. Con la global, todas. Si la única que se ve es la de
      // la Pasarela, no se puede distinguir sin crear algo: «indeterminado».
      const onlyLegacy = r.data.length === 1 && (r.data[0]?.instance?.instanceName || r.data[0]?.name) === c.legacyInstance;
      out.globalKey = onlyLegacy ? null : true;
    }
  } catch (err) {
    out.keyAccepted = false;
    out.globalKey = false;
    out.error = err.message;
  }
  return out;
}

const guardName = (name) => {
  if (!/^cpwa-[a-z0-9]{8,20}$/.test(String(name || ''))) {
    throw new EvolutionError('Instancia fuera del módulo: esta capa sólo opera sobre las instancias de WhatsApp Inteligente.');
  }
  return encodeURIComponent(name);
};

export function instanceFor(connectionId) {
  return instanceNameFor(connectionId);
}

/** Crea la instancia (si no existe) con su webhook firmado. Idempotente. */
export async function ensureInstance(instanceName) {
  const path = guardName(instanceName);
  const webhook = {
    enabled: true,
    url: webhookUrlFor(instanceName),
    byEvents: false,
    base64: false,
    events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE', 'QRCODE_UPDATED', 'LOGOUT_INSTANCE', 'REMOVE_INSTANCE'],
  };
  const found = await call('GET', `/instance/fetchInstances?instanceName=${path}`, null, 'buscar la sesión de la línea');
  const exists = found.ok && Array.isArray(found.data)
    && found.data.some((i) => (i?.instance?.instanceName || i?.name) === instanceName);
  if (!exists) {
    const created = await call('POST', '/instance/create', {
      instanceName,
      qrcode: true,
      integration: 'WHATSAPP-BAILEYS',
      // No leer el historial: el módulo atiende conversaciones nuevas, y la
      // sincronización es justo lo que NO se debe responder.
      syncFullHistory: false,
      groupsIgnore: true,
      readMessages: false,
      alwaysOnline: false,
      rejectCall: false,
      webhook,
    }, 'crear la sesión de la línea');
    if (!created.ok && created.status !== 403 && created.status !== 409) {
      throw new EvolutionError(messageOf(created.data, `No se pudo crear la sesión (HTTP ${created.status}).`), { httpStatus: created.status });
    }
  }
  // El webhook se (re)registra siempre: una instancia creada por una versión
  // de Evolution que ignoró el bloque `webhook` del create queda muda si no.
  const set = await call('POST', `/webhook/set/${path}`, { webhook }, 'registrar el webhook de la línea');
  if (!set.ok) {
    // Formato de Evolution v1 como respaldo.
    await call('POST', `/webhook/set/${path}`, { url: webhook.url, enabled: true, webhook_by_events: false, events: webhook.events }).catch(() => null);
  }
  return { created: !exists };
}

/** Pide el QR. Devuelve { qr: dataURL|null, pairingCode, state }. */
export async function connectInstance(instanceName) {
  const path = guardName(instanceName);
  const r = await call('GET', `/instance/connect/${path}`, null, 'generar el código QR');
  if (!r.ok) throw new EvolutionError(messageOf(r.data, `No se pudo generar el código QR (HTTP ${r.status}).`), { httpStatus: r.status });
  let qr = r.data?.base64 || r.data?.qrcode?.base64 || null;
  if (qr && !String(qr).startsWith('data:image')) qr = `data:image/png;base64,${qr}`;
  const state = r.data?.instance?.state || null;
  return { qr, pairingCode: r.data?.pairingCode || null, state };
}

export async function connectionState(instanceName) {
  const path = guardName(instanceName);
  const r = await call('GET', `/instance/connectionState/${path}`, null, 'leer el estado de la sesión');
  if (r.status === 404) return { exists: false, state: 'close' };
  if (!r.ok) throw new EvolutionError(messageOf(r.data, `No se pudo leer el estado (HTTP ${r.status}).`), { httpStatus: r.status });
  const inst = r.data?.instance || r.data || {};
  return { exists: true, state: inst.state || inst.status || 'close' };
}

/** El número y el nombre del WhatsApp vinculado, si Evolution los conoce. */
export async function instanceInfo(instanceName) {
  const path = guardName(instanceName);
  const r = await call('GET', `/instance/fetchInstances?instanceName=${path}`);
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

export async function logoutInstance(instanceName) {
  const path = guardName(instanceName);
  const r = await call('DELETE', `/instance/logout/${path}`);
  return { ok: r.ok || r.status === 404 };
}

export async function deleteInstance(instanceName) {
  const path = guardName(instanceName);
  await call('DELETE', `/instance/logout/${path}`).catch(() => null);
  const r = await call('DELETE', `/instance/delete/${path}`);
  return { ok: r.ok || r.status === 404 };
}

/**
 * Envía UN texto como respuesta. Devuelve { messageId }.
 * Lanza `EvolutionError` con `httpStatus` para que el agente clasifique si es
 * reintentable (red antes de conectar, 5xx) o definitivo.
 */
export async function sendText(instanceName, recipient, text) {
  const path = guardName(instanceName);
  if (!recipient) throw new EvolutionError('El contacto no tiene una dirección de WhatsApp utilizable.');
  const r = await call('POST', `/message/sendText/${path}`, { number: recipient, text: String(text || '').slice(0, 4000) }, 'enviar la respuesta');
  if (!r.ok) throw new EvolutionError(messageOf(r.data, `El servidor de vinculación rechazó el envío (HTTP ${r.status}).`), { httpStatus: r.status });
  const id = r.data?.key?.id || null;
  return { messageId: id ? `evo:${id}` : null };
}

export { EvolutionError };

export default {
  diagnose, evolutionConfigured, webhookKey, webhookUrlFor, instanceFor, ensureInstance,
  connectInstance, connectionState, instanceInfo, logoutInstance, deleteInstance, sendText,
};
