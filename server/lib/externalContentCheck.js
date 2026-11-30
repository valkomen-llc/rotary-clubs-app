// ════════════════════════════════════════════════════════════════════
// Contenido externo del LMS — la VERIFICACIÓN de disponibilidad — v4.1382.0
//
// Le pregunta al proveedor, sin sesión y sin credenciales, si el archivo se
// puede ver. NO descarga el archivo: pide la página del visor, lee el código
// de respuesta y suelta el cuerpo. Nada pasa por nuestro almacenamiento.
//
// · La URL que se consulta la CONSTRUYE `parseExternal` con el identificador
//   saneado y el host fijo del proveedor: no hay forma de apuntar esta
//   petición a otra máquina (sin SSRF).
// · Las redirecciones NO se siguen: adónde redirige es justamente el dato
//   (a `accounts.google.com` = el archivo pide iniciar sesión).
// · Tope de tiempo por consulta y tope de tiempo del lote: un proveedor lento
//   deja el recurso «pendiente de verificación», nunca cuelga la petición.
// ════════════════════════════════════════════════════════════════════
import { parseExternal, isProbeable, classifyProbe } from './externalContentSpec.js';

export const PROBE_TIMEOUT_MS = 7000;
export const BATCH_BUDGET_MS = 40000;
export const BATCH_MAX = 150;
const CONCURRENCY = 4;

/** Verifica UN enlace. Devuelve `{ status, detail, checkedAt }` o `null` si ese enlace no se verifica. */
export const probeExternal = async (url, { fetchImpl = globalThis.fetch, timeoutMs = PROBE_TIMEOUT_MS } = {}) => {
    const p = parseExternal(url);
    if (!p) return null;
    const checkedAt = new Date().toISOString();
    if (!p.valid) return { status: 'invalid', detail: '', checkedAt };
    if (!isProbeable(p)) return null;
    let outcome;
    try {
        const r = await fetchImpl(p.embedUrl, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'Accept': 'text/html', 'Accept-Language': 'es' } });
        outcome = { httpStatus: r.status, location: r.headers?.get?.('location') || '' };
        try { await r.body?.cancel?.(); } catch { /* el cuerpo no interesa */ }
    } catch (e) {
        outcome = { error: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'sin respuesta a tiempo' : (e?.cause?.code || e?.code || e?.message || 'fallo de red') };
    }
    return { ...classifyProbe(outcome), checkedAt };
};

/**
 * Verifica una lista `[{ key, url }]` con concurrencia acotada y presupuesto
 * total. Lo que no alcanzó a consultarse NO aparece en el resultado (conserva
 * su estado anterior).
 */
export const probeMany = async (items, opts = {}) => {
    const queue = items.slice(0, BATCH_MAX);
    const deadline = Date.now() + (opts.budgetMs || BATCH_BUDGET_MS);
    const out = new Map();
    const worker = async () => {
        while (queue.length && Date.now() < deadline) {
            const it = queue.shift();
            const r = await probeExternal(it.url, opts);
            if (r) out.set(it.key, r);
        }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    return { results: out, skipped: queue.length + Math.max(0, items.length - BATCH_MAX) };
};

export default { probeExternal, probeMany, PROBE_TIMEOUT_MS, BATCH_BUDGET_MS, BATCH_MAX };
