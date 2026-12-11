// ════════════════════════════════════════════════════════════════════
// EMISOR DE CORREO POR SITIO (v4.1442.0)
//
// Único punto por el que el Marketing por Correo Electrónico entrega un
// mensaje. Recibe el `clubId` DUEÑO de la campaña (nunca «el sitio abierto
// en pantalla»: el cron no tiene pantalla) y devuelve un emisor atado a la
// configuración de ESE sitio:
//
//   central / delegated → `EmailService.sendEmail`, el camino de siempre.
//   own                 → Resend o SMTP con la credencial del sitio.
//   none                → no hay emisor: `ok: false` con el motivo.
//
// ⚠️ En modo «own» NO hay respaldo: si el proveedor del sitio falla, el
// mensaje falla. Caer al proveedor central le cargaría a la plataforma el
// consumo y la reputación de otra organización.
// ════════════════════════════════════════════════════════════════════
import EmailService from '../services/EmailService.js';
import prisma from './prisma.js';
import { getSendState, loadSecrets, setProviderStatus } from './emailProviderStore.js';
import { pickFromAddress, classifySendError, defaultRate, domainOf } from './emailProviderSpec.js';

const TIMEOUT_MS = Number(process.env.RESEND_TIMEOUT_MS) || 25000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function resendRequest(apiKey, path, { method = 'GET', body, idempotencyKey } = {}) {
    try {
        const resp = await fetch(`https://api.resend.com${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
                ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const data = await resp.json().catch(() => ({}));
        return { status: resp.status, ok: resp.ok, data };
    } catch (e) {
        const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
        return { status: 0, ok: false, data: {}, timedOut, networkError: e?.message || 'error de red' };
    }
}

async function smtpTransport(row, secret) {
    const { default: nodemailer } = await import('nodemailer');
    return nodemailer.createTransport({
        host: row.host,
        port: Number(row.port),
        secure: Number(row.port) === 465,
        auth: { user: row.username, pass: secret },
        connectionTimeout: 15000,
        greetingTimeout: 15000,
        socketTimeout: TIMEOUT_MS,
    });
}

/** Envío por Resend con la clave del sitio. Reintenta sólo lo temporal. */
async function sendViaOwnResend({ apiKey, from, replyTo, to, subject, html, text, idempotencyKey }) {
    const body = { from, to: [to], subject, html };
    if (text) body.text = text;
    if (replyTo) body.reply_to = replyTo;
    let last = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        const r = await resendRequest(apiKey, '/emails', { method: 'POST', body, idempotencyKey });
        if (r.ok) return { success: true, messageId: r.data?.id || null };
        const message = r.timedOut
            ? 'El proveedor no contestó a tiempo. El correo puede haber salido: no se reintenta.'
            : (r.data?.message || r.networkError || `El proveedor contestó ${r.status}`);
        const kind = classifySendError({ status: r.status, code: r.data?.name, message, timedOut: r.timedOut });
        last = { success: false, error: message, kind };
        if (kind !== 'temporary') return last;
        await sleep(700 * (attempt + 1));
    }
    return last;
}

async function sendViaOwnSmtp({ transport, from, replyTo, to, subject, html, text }) {
    let last = null;
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const info = await transport.sendMail({ from, to, subject, html, ...(text ? { text } : {}), ...(replyTo ? { replyTo } : {}) });
            return { success: true, messageId: info?.messageId || null };
        } catch (e) {
            const timedOut = e?.code === 'ETIMEDOUT' && e?.command === 'DATA';
            const kind = classifySendError({ status: Number(e?.responseCode) || 0, code: e?.code, message: e?.message, timedOut });
            last = { success: false, error: e?.message || 'Error SMTP', kind };
            if (kind !== 'temporary') return last;
            await sleep(900 * (attempt + 1));
        }
    }
    return last;
}

/**
 * Emisor del sitio. `ok: false` cuando el sitio no puede enviar.
 * `send(msg)` → `{ success, messageId?, error?, kind? }`.
 */
export async function getSiteSender(clubId) {
    const state = await getSendState(clubId);
    if (!state.canSend) {
        return { ok: false, mode: state.mode, code: state.code, reason: state.reason, state };
    }

    if (state.mode === 'central' || state.mode === 'delegated') {
        return {
            ok: true, mode: state.mode, provider: 'platform', state,
            ratePerSecond: 4, dailyLimit: null,
            async send({ to, subject, html, userId, fromEmail, fromName, replyTo }) {
                const r = await EmailService.sendEmail({ clubId, to, subject, html, userId: userId || null, fromEmail: fromEmail || undefined, fromName: fromName || undefined, replyTo: replyTo || undefined });
                if (r?.success) return { success: true, messageId: r.messageId || null };
                return { success: false, error: r?.error || 'No se pudo enviar', kind: r?.timedOut ? 'uncertain' : 'permanent' };
            },
            async close() {},
        };
    }

    // ── Proveedor propio ──
    const row = state.row;
    const { secret } = await loadSecrets(clubId);
    if (!secret) {
        return { ok: false, mode: 'none', code: 'PROVIDER_NOT_CONFIGURED', reason: 'Falta la credencial del proveedor de correo del sitio.', state };
    }
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { name: true } }).catch(() => null);
    const transport = row.provider === 'smtp' ? await smtpTransport(row, secret) : null;

    return {
        ok: true, mode: 'own', provider: row.provider, state,
        ratePerSecond: Number(row.ratePerSecond) || defaultRate(row.provider),
        dailyLimit: row.dailyLimit != null ? Number(row.dailyLimit) : null,
        async send({ to, subject, html, text, fromEmail, fromName, replyTo, idempotencyKey }) {
            const sender = pickFromAddress({ campaignFromEmail: fromEmail, campaignFromName: fromName, row, siteName: club?.name });
            const reply = replyTo || row.replyTo || undefined;
            const result = row.provider === 'smtp'
                ? await sendViaOwnSmtp({ transport, from: sender.from, replyTo: reply, to, subject, html, text })
                : await sendViaOwnResend({ apiKey: secret, from: sender.from, replyTo: reply, to, subject, html, text, idempotencyKey });
            // El registro de comunicaciones es del sitio: mismo historial que ya tenía.
            EmailService.logCommunication({
                clubId, type: 'email', recipient: to, subject, content: html,
                status: result.success ? 'sent' : 'failed', errorMsg: result.success ? null : result.error, sentById: null,
            }).catch(() => {});
            return result;
        },
        async close() { try { transport?.close?.(); } catch { /* noop */ } },
    };
}

/**
 * Comprueba la credencial del sitio contra su proveedor y deja el estado.
 * Resend: lista los dominios de la cuenta y busca el del remitente.
 * SMTP: abre sesión (`verify`).
 */
export async function verifySiteProvider(clubId, { actor = null } = {}) {
    const state = await getSendState(clubId);
    const row = state.row;
    if (!row?.provider || !row.hasSecret) {
        return { ok: false, status: 'unconfigured', message: 'Primero guarda el proveedor y su credencial.' };
    }
    const { secret } = await loadSecrets(clubId);
    const done = async (status, { error = null, domainStatus, message, extra = {} } = {}) => {
        await setProviderStatus(clubId, { status, error, domainStatus, actor, action: status === 'connected' ? 'provider_verified' : 'provider_verify_failed' });
        return { ok: status === 'connected', status, message: message || error, ...extra };
    };

    if (row.provider === 'smtp') {
        let transport;
        try {
            transport = await smtpTransport(row, secret);
            await transport.verify();
            return await done('connected', { message: 'Conexión SMTP verificada.' });
        } catch (e) {
            return await done('error', { error: `No se pudo iniciar sesión en el servidor SMTP: ${String(e?.message || 'error').slice(0, 200)}` });
        } finally {
            try { transport?.close?.(); } catch { /* noop */ }
        }
    }

    const r = await resendRequest(secret, '/domains');
    if (r.ok) {
        const domains = Array.isArray(r.data?.data) ? r.data.data : [];
        const wanted = domainOf(row.fromEmail);
        const match = domains.find((d) => String(d.name || '').toLowerCase() === wanted)
            || domains.find((d) => wanted.endsWith(`.${String(d.name || '').toLowerCase()}`));
        const domainList = domains.map((d) => ({ name: d.name, status: d.status }));
        if (!match) {
            return await done('error', { domainStatus: 'missing', error: `El dominio «${wanted}» no está agregado en la cuenta de Resend del sitio. Agrégalo y verifica sus registros DNS.`, extra: { domains: domainList } });
        }
        if (String(match.status).toLowerCase() !== 'verified') {
            await setProviderStatus(clubId, { status: 'pending', error: null, domainStatus: String(match.status || 'pending'), actor, action: 'provider_domain_pending' });
            return { ok: false, status: 'pending', message: `La credencial es válida, pero el dominio «${match.name}» está «${match.status}» en Resend. Completa los registros DNS (SPF/DKIM) y vuelve a verificar.`, domains: domainList };
        }
        return await done('connected', { domainStatus: 'verified', message: `Conexión verificada. Dominio «${match.name}» autenticado.`, extra: { domains: domainList } });
    }
    // Una clave «sólo envío» no puede listar dominios: es válida, pero el
    // dominio sólo se comprueba enviando. Queda pendiente del correo de prueba.
    if (r.status === 401 && /restricted/i.test(`${r.data?.name} ${r.data?.message}`)) {
        await setProviderStatus(clubId, { status: 'pending', error: null, domainStatus: 'unknown', actor, action: 'provider_restricted_key' });
        return { ok: false, status: 'pending', restrictedKey: true, message: 'La API key es de «sólo envío»: no permite consultar el dominio. Envía un correo de prueba para terminar la verificación.' };
    }
    const msg = r.timedOut ? 'Resend no contestó a tiempo.' : (r.data?.message || r.networkError || `Resend contestó ${r.status}`);
    return await done('error', { error: `No se pudo validar la API key: ${String(msg).slice(0, 200)}` });
}

/**
 * Correo de prueba con la credencial DEL SITIO, sin exigir «conectado»: es
 * justamente lo que termina de verificarla. Si sale, el proveedor queda
 * conectado; si la cuenta lo rechaza, queda con error.
 */
export async function sendProviderTest(clubId, to, { actor = null } = {}) {
    const state = await getSendState(clubId);
    const row = state.row;
    if (!row?.provider || !row.hasSecret) return { success: false, error: 'Primero guarda el proveedor y su credencial.' };
    const { secret } = await loadSecrets(clubId);
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { name: true } }).catch(() => null);
    const sender = pickFromAddress({ row, siteName: club?.name });
    const subject = `Prueba de envío — ${club?.name || 'tu organización'}`;
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#374151;max-width:520px;margin:0 auto;padding:24px">
        <h2 style="color:#0c3c7c;margin:0 0 12px">La conexión funciona</h2>
        <p>Este correo salió con el proveedor de correo configurado por <b>${String(club?.name || 'tu organización').replace(/[<>&]/g, '')}</b> en Club Platform.</p>
        <p style="font-size:12px;color:#9ca3af">Remitente: ${sender.email}</p></div>`;
    let result;
    if (row.provider === 'smtp') {
        const transport = await smtpTransport(row, secret);
        try { result = await sendViaOwnSmtp({ transport, from: sender.from, replyTo: row.replyTo || undefined, to, subject, html }); }
        finally { try { transport.close(); } catch { /* noop */ } }
    } else {
        result = await sendViaOwnResend({ apiKey: secret, from: sender.from, replyTo: row.replyTo || undefined, to, subject, html });
    }
    if (result.success) {
        await setProviderStatus(clubId, { status: 'connected', error: null, domainStatus: row.provider === 'resend' ? 'verified' : undefined, actor, action: 'provider_test_sent' });
    } else if (result.kind === 'auth') {
        await setProviderStatus(clubId, { status: 'error', error: result.error, actor, action: 'provider_test_failed' });
    }
    return result;
}

export default { getSiteSender, verifySiteProvider, sendProviderTest };
