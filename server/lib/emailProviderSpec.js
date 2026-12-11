// ════════════════════════════════════════════════════════════════════
// PROVEEDOR DE CORREO POR SITIO — criterio puro (v4.1442.0)
//
// El Marketing por Correo Electrónico es UN módulo para todos los sitios,
// pero cada organización envía con SU proveedor, SUS credenciales y SU
// reputación. Aquí vive lo que se puede decidir sin tocar la base: el
// catálogo de proveedores, qué se guarda, qué sale al navegador, cuándo un
// sitio puede enviar, cómo se comprueba la firma de un webhook y cómo se
// clasifica un error del proveedor.
//
// REGLA QUE NO SE NEGOCIA: un sitio sin proveedor propio en estado
// «conectado» NO envía. No existe respaldo automático al proveedor central.
// La única excepción es EXPLÍCITA y la concede el administrador central
// («envío delegado», con su registro).
// ════════════════════════════════════════════════════════════════════
import crypto from 'node:crypto';

/** Proveedores que la plataforma YA integra. Los demás (Brevo, SendGrid,
 *  Mailgun, Amazon SES, Postmark) entran por SMTP con su preajuste: no hace
 *  falta una integración nueva para usarlos. */
export const PROVIDER_TYPES = ['resend', 'smtp'];

export const SMTP_PRESETS = {
    brevo: { label: 'Brevo', host: 'smtp-relay.brevo.com', port: 587, hint: 'Usuario: tu login SMTP de Brevo · contraseña: la clave SMTP (no la API key).' },
    sendgrid: { label: 'SendGrid', host: 'smtp.sendgrid.net', port: 587, hint: 'Usuario: «apikey» · contraseña: tu API key.' },
    mailgun: { label: 'Mailgun', host: 'smtp.mailgun.org', port: 587, hint: 'Usuario y contraseña SMTP del dominio en Mailgun.' },
    ses: { label: 'Amazon SES', host: 'email-smtp.us-east-1.amazonaws.com', port: 587, hint: 'Credenciales SMTP de SES (no las claves de IAM). Ajusta la región del host.' },
    postmark: { label: 'Postmark', host: 'smtp-broadcast.postmarkapp.com', port: 587, hint: 'Usa un Message Stream de tipo Broadcast: el transaccional no admite campañas.' },
    resend_smtp: { label: 'Resend (SMTP)', host: 'smtp.resend.com', port: 465, hint: 'Usuario: «resend» · contraseña: tu API key.' },
    custom: { label: 'Otro servidor SMTP', host: '', port: 587, hint: 'Sólo servidores que permitan envíos masivos.' },
};

/** Estados del proveedor de un sitio. */
export const PROVIDER_STATUS = {
    unconfigured: 'Sin configurar',
    pending: 'Pendiente de verificación',
    connected: 'Conectado',
    error: 'Con errores',
};

/** De dónde sale el correo de un sitio. */
export const SEND_MODES = {
    central: 'Sistema central (su propia configuración)',
    own: 'Proveedor propio del sitio',
    delegated: 'Envío delegado por el administrador central',
    none: 'Sin proveedor',
};

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export const isEmail = (e) => typeof e === 'string' && EMAIL_RE.test(e.trim());
export const domainOf = (e) => String(e || '').trim().toLowerCase().split('@')[1]?.replace(/^www\./, '') || '';
const clean = (v, max = 200) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

/** Hosts a los que NUNCA se conecta un SMTP configurado por un sitio: evita
 *  que el formulario sirva para alcanzar la red interna del servidor. */
export function isForbiddenSmtpHost(host) {
    const h = String(host || '').trim().toLowerCase();
    if (!h) return true;
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localhost')) return true;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':')) return true; // IP literal (v4 o v6)
    return !HOST_RE.test(h);
}

const ALLOWED_SMTP_PORTS = [25, 465, 587, 2525];

/**
 * Valida y normaliza lo que el panel manda al guardar. Devuelve
 * `{ ok, errors, value, secret, webhookSecret }`. `secret` y `webhookSecret`
 * vienen APARTE (en claro) para que quien guarda los cifre: nunca forman
 * parte de `value`.
 *
 * `secret` indefinido = «no cambiar la credencial guardada».
 */
export function validateProviderInput(body = {}, { hasStoredSecret = false } = {}) {
    const errors = [];
    const provider = PROVIDER_TYPES.includes(body.provider) ? body.provider : null;
    if (!provider) errors.push('Elige un proveedor: Resend o SMTP.');

    const fromEmail = clean(body.fromEmail).toLowerCase();
    const fromName = clean(body.fromName, 120);
    const replyTo = clean(body.replyTo).toLowerCase();
    if (!isEmail(fromEmail)) errors.push('El correo del remitente no es válido.');
    if (!fromName) errors.push('Escribe el nombre del remitente.');
    if (replyTo && !isEmail(replyTo)) errors.push('El correo de respuesta no es válido.');

    const secretRaw = typeof body.secret === 'string' ? body.secret.trim() : '';
    const secret = secretRaw && !/^[•*]+$/.test(secretRaw) ? secretRaw : undefined;
    if (!secret && !hasStoredSecret) {
        errors.push(provider === 'smtp' ? 'Escribe la contraseña SMTP.' : 'Escribe la API key del proveedor.');
    }
    if (secret && secret.length > 4000) errors.push('La credencial es demasiado larga.');

    const value = { provider, fromEmail, fromName, replyTo: replyTo || null, sendingDomain: domainOf(fromEmail) || null };

    if (provider === 'smtp') {
        const preset = Object.prototype.hasOwnProperty.call(SMTP_PRESETS, body.smtpPreset) ? body.smtpPreset : 'custom';
        const host = clean(body.host, 253).toLowerCase();
        const port = Number(body.port) || 0;
        const username = clean(body.username, 320);
        if (isForbiddenSmtpHost(host)) errors.push('El servidor SMTP no es válido (usa el nombre de host público del proveedor).');
        if (!ALLOWED_SMTP_PORTS.includes(port)) errors.push(`El puerto SMTP debe ser uno de: ${ALLOWED_SMTP_PORTS.join(', ')}.`);
        if (!username) errors.push('Escribe el usuario SMTP.');
        Object.assign(value, { smtpPreset: preset, host, port, username });
    } else {
        Object.assign(value, { smtpPreset: null, host: null, port: null, username: null });
    }

    // Límites del sitio (opcionales): protegen SU cuota, no la de otros.
    const rate = Number(body.ratePerSecond);
    value.ratePerSecond = Number.isFinite(rate) && rate > 0 ? Math.min(Math.max(rate, 0.2), 14) : null;
    const daily = Number(body.dailyLimit);
    value.dailyLimit = Number.isFinite(daily) && daily > 0 ? Math.min(Math.floor(daily), 1_000_000) : null;

    const whRaw = typeof body.webhookSecret === 'string' ? body.webhookSecret.trim() : '';
    const webhookSecret = whRaw && !/^[•*]+$/.test(whRaw) ? whRaw : undefined;
    if (webhookSecret && !/^whsec_[A-Za-z0-9+/=_-]{16,}$/.test(webhookSecret)) {
        errors.push('El secreto de firma del webhook debe empezar por «whsec_».');
    }

    return { ok: errors.length === 0, errors, value, secret, webhookSecret };
}

/** Ritmo de envío por defecto (mensajes por segundo) cuando el sitio no fija el suyo. */
export const defaultRate = (provider) => (provider === 'resend' ? 2 : 4);

/**
 * Lo ÚNICO que sale al navegador de la configuración de un sitio. Ninguna
 * credencial, ni recortada: sólo «hay / no hay».
 */
export function publicProviderView(row, { baseUrl = '' } = {}) {
    if (!row) {
        return { configured: false, provider: null, status: 'unconfigured', statusLabel: PROVIDER_STATUS.unconfigured, hasSecret: false, hasWebhookSecret: false };
    }
    return {
        configured: !!row.provider && !!row.hasSecret,
        provider: row.provider || null,
        smtpPreset: row.smtpPreset || null,
        host: row.host || null,
        port: row.port || null,
        username: row.username || null,
        fromName: row.fromName || '',
        fromEmail: row.fromEmail || '',
        replyTo: row.replyTo || '',
        sendingDomain: row.sendingDomain || null,
        domainStatus: row.domainStatus || null,
        ratePerSecond: row.ratePerSecond != null ? Number(row.ratePerSecond) : null,
        dailyLimit: row.dailyLimit != null ? Number(row.dailyLimit) : null,
        status: row.status || 'unconfigured',
        statusLabel: PROVIDER_STATUS[row.status] || PROVIDER_STATUS.unconfigured,
        lastVerifiedAt: row.lastVerifiedAt || null,
        lastError: row.lastError || null,
        lastErrorAt: row.lastErrorAt || null,
        hasSecret: !!row.hasSecret,
        hasWebhookSecret: !!row.hasWebhookSecret,
        webhookUrl: row.provider === 'resend' && row.webhookToken && baseUrl
            ? `${baseUrl}/api/public/em/webhook/${row.webhookToken}` : null,
        delegated: !!row.delegated,
        updatedAt: row.updatedAt || null,
    };
}

/**
 * ¿Desde dónde envía este sitio, y puede hacerlo AHORA?
 *
 *   central   → el sitio del sistema central: su configuración de siempre.
 *   own       → proveedor propio «conectado».
 *   delegated → el administrador central autorizó usar su infraestructura.
 *   none      → no puede enviar (se dice por qué).
 */
export function resolveSendMode({ isCentral = false, row = null } = {}) {
    if (isCentral) return { mode: 'central', canSend: true, reason: null };
    const hasOwn = !!row?.provider && !!row?.hasSecret;
    if (hasOwn && row.status === 'connected') return { mode: 'own', canSend: true, reason: null };
    if (row?.delegated && !hasOwn) return { mode: 'delegated', canSend: true, reason: null };
    if (!hasOwn) {
        return { mode: 'none', canSend: false, code: 'PROVIDER_NOT_CONFIGURED', reason: 'Este sitio todavía no tiene un proveedor de correo configurado. Configúralo en la pestaña «Proveedor» para poder enviar.' };
    }
    if (row.status === 'error') {
        return { mode: 'none', canSend: false, code: 'PROVIDER_ERROR', reason: `El proveedor de correo del sitio presenta errores${row.lastError ? `: ${row.lastError}` : ''}. Corrige la configuración y verifícala para volver a enviar.` };
    }
    return { mode: 'none', canSend: false, code: 'PROVIDER_NOT_VERIFIED', reason: 'El proveedor de correo está guardado pero falta verificarlo. Usa «Verificar conexión» o envía un correo de prueba.' };
}

/** ¿La dirección pedida por la campaña puede salir por el proveedor del sitio?
 *  Sólo si es del MISMO dominio que el remitente verificado. */
export function pickFromAddress({ campaignFromEmail, campaignFromName, row, siteName }) {
    const cfgEmail = String(row?.fromEmail || '').toLowerCase();
    const wanted = String(campaignFromEmail || '').trim().toLowerCase();
    const email = wanted && isEmail(wanted) && domainOf(wanted) === domainOf(cfgEmail) ? wanted : cfgEmail;
    const name = clean(campaignFromName || row?.fromName || siteName || '', 120).replace(/["<>]/g, '');
    return { email, name, from: name ? `"${name}" <${email}>` : email };
}

/**
 * Clasifica el fallo de un envío:
 *   auth      → la credencial o la cuenta no sirven: se DETIENE la campaña
 *               (seguir sería fallar a todos los destinatarios).
 *   temporary → se puede reintentar (límite de ritmo, 5xx).
 *   uncertain → no hubo respuesta: pudo salir. NO se reintenta.
 *   permanent → ese destinatario falla; el resto sigue.
 */
export function classifySendError({ status = 0, code = '', message = '', timedOut = false } = {}) {
    const m = `${code} ${message}`.toLowerCase();
    if (timedOut) return 'uncertain';
    if (status === 401 || status === 403 || /invalid.?api.?key|api key is invalid|restricted_api_key|eauth|authentication failed|invalid login|535|not authorized|domain is not verified|not verified/.test(m)) return 'auth';
    if (status === 429 || status >= 500 || /rate.?limit|too many|etimedout|econnreset|econnrefused|esocket|temporar|421|450|451|452/.test(m)) return 'temporary';
    return 'permanent';
}

// ── Webhooks ──────────────────────────────────────────────────────────

/**
 * Comprueba la firma Svix de un webhook de Resend.
 * `secret` = «whsec_<base64>». Tolerancia de 5 minutos contra repeticiones.
 */
export function verifySvixSignature({ secret, id, timestamp, signature, rawBody, now = Date.now(), toleranceSec = 300 }) {
    if (!secret || !id || !timestamp || !signature || rawBody == null) return false;
    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > toleranceSec) return false;
    let key;
    try { key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64'); } catch { return false; }
    if (!key.length) return false;
    const body = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
    const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest();
    return String(signature).split(' ').some((part) => {
        const [version, sig] = part.split(',');
        if (version !== 'v1' || !sig) return false;
        let got;
        try { got = Buffer.from(sig, 'base64'); } catch { return false; }
        return got.length === expected.length && crypto.timingSafeEqual(got, expected);
    });
}

/**
 * Traduce un evento de Resend a lo que se guarda por destinatario.
 * Aperturas y clics NO se toman de aquí: la plataforma ya los mide con su
 * píxel y sus enlaces, y contarlos dos veces inflaría las tasas.
 */
export function mapProviderEvent(event = {}) {
    const type = String(event.type || '');
    const data = event.data || {};
    const messageId = data.email_id || data.id || null;
    const at = event.created_at || data.created_at || null;
    const to = (Array.isArray(data.to) ? data.to : [data.to || data.email]).filter(Boolean).map((e) => String(e).trim().toLowerCase());
    const base = { type, messageId, at, to };
    switch (type) {
        case 'email.sent': return { ...base, field: 'acceptedAt' };
        case 'email.delivered': return { ...base, field: 'deliveredAt' };
        case 'email.delivery_delayed': return { ...base, field: null };
        case 'email.bounced': {
            const kind = String(data.bounce?.type || '').toLowerCase();
            const permanent = kind ? kind.includes('permanent') : true;
            return { ...base, field: 'bouncedAt', bounceType: permanent ? 'permanent' : 'temporary', optOut: permanent, error: clean(data.bounce?.message || 'Rebote', 300) };
        }
        case 'email.complained': return { ...base, field: 'complainedAt', optOut: true };
        case 'email.failed': return { ...base, field: 'failedAt', error: clean(data.failed?.reason || 'El proveedor no pudo enviar', 300) };
        default: return { ...base, field: null, ignored: true };
    }
}

export const newWebhookToken = () => crypto.randomBytes(24).toString('base64url');

export default {
    PROVIDER_TYPES, SMTP_PRESETS, PROVIDER_STATUS, SEND_MODES,
    validateProviderInput, publicProviderView, resolveSendMode, pickFromAddress,
    classifySendError, verifySvixSignature, mapProviderEvent, isForbiddenSmtpHost, defaultRate, newWebhookToken,
};
