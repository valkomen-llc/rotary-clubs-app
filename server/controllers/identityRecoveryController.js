// ════════════════════════════════════════════════════════════════════
// Recuperación de acceso de la identidad única — endpoints (v4.1440.0)
//   POST /api/auth/recover           { email, returnTo?, requestId? }
//   POST /api/auth/recover/check     { token }   (no consume el enlace)
//   POST /api/auth/recover/complete  { token, password, passwordConfirm }
//   GET  /api/auth/email-logo/:kind/:id(.png)  logotipo del sitio en PNG (v4.1441)
// El criterio vive en server/lib/identityRecovery.js.
// ════════════════════════════════════════════════════════════════════
import {
    handleRecoveryRequest, inspectToken, completeRecovery, reasonText, RECOVERY_TTL_MINUTES,
} from '../lib/identityRecovery.js';
import { storedLogos, absoluteLogoUrl } from '../lib/siteIdentity.js';

console.log('[identity-recovery] v4.1441.0 — recuperación unificada: un correo por solicitud, identidad del sitio de origen, plantilla AUTH_PASSWORD_RESET con el logotipo del sitio y el de Club Platform');

export const requestRecoveryHandler = (req, res) => handleRecoveryRequest(req, res, { via: 'identity' });

export const checkRecoveryHandler = async (req, res) => {
    try {
        const s = await inspectToken(req.body?.token);
        res.set('Cache-Control', 'no-store');
        if (!s.valid) return res.json({ valid: false, reason: s.reason, message: reasonText(s.reason), siteName: s.siteName || null, returnPath: s.returnPath || null });
        res.json({ valid: true, email: s.email, siteName: s.siteName, returnPath: s.returnPath, expiresAt: s.expiresAt, ttlMinutes: RECOVERY_TTL_MINUTES });
    } catch (e) {
        console.error('[identity-recovery] check:', e?.message);
        res.status(500).json({ valid: false, reason: 'error', message: 'No pudimos comprobar el enlace. Inténtalo de nuevo.' });
    }
};

export const completeRecoveryHandler = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store');
        const out = await completeRecovery({
            token: req.body?.token,
            password: req.body?.password,
            confirm: req.body?.passwordConfirm ?? req.body?.confirmPassword ?? null,
            req,
        });
        if (!out.ok) return res.status(400).json({ error: out.error, reason: out.reason, problems: out.problems || [] });
        res.json({
            success: true,
            message: 'Tu contraseña se ha actualizado correctamente. Ya puedes utilizar tu nueva contraseña para acceder a tu cuenta y a los servicios habilitados para ti.',
            email: out.email, returnPath: out.returnPath, siteName: out.siteName,
        });
    } catch (e) {
        console.error('[identity-recovery] complete:', e?.message);
        res.status(500).json({ error: 'No pudimos guardar tu contraseña. Inténtalo de nuevo.' });
    }
};

export default { requestRecoveryHandler, checkRecoveryHandler, completeRecoveryHandler };

// ── GET /api/auth/email-logo/:kind/:id(.png) — v4.1441.0 ──
// Los clientes de correo no dibujan SVG: el logotipo GUARDADO del sitio
// (nunca una URL que llegue en la petición) se entrega en PNG, recortado de su
// margen y a 2× la altura del correo. Público y con caché larga: el correo lo
// pide al abrirse.
const LOGO_MAX_BYTES = 8 * 1024 * 1024;
const LOGO_HEIGHT = 128;
const pngCache = new Map();
export const emailLogoHandler = async (req, res) => {
    const none = () => res.status(404).set('Cache-Control', 'public, max-age=300').end();
    try {
        const kind = String(req.params.kind || '');
        const id = String(req.params.id || '').replace(/\.png$/i, '').slice(0, 80);
        if (!['district', 'club'].includes(kind) || !id) return none();
        const urls = (await storedLogos(kind, id)).map(absoluteLogoUrl).filter(Boolean);
        if (!urls.length) return none();
        const key = urls.join('|');
        let out = pngCache.get(key);
        if (!out) {
            const sharp = (await import('sharp')).default;
            for (const url of urls) {
                const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 8000);
                try {
                    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow' });
                    if (!r.ok || Number(r.headers.get('content-length') || 0) > LOGO_MAX_BYTES) continue;
                    const buf = Buffer.from(await r.arrayBuffer());
                    if (buf.length > LOGO_MAX_BYTES) continue;
                    // density: un SVG se rasteriza nítido antes de reducirlo.
                    const img = () => sharp(buf, { density: 300, limitInputPixels: 64e6 });
                    try { out = await img().trim({ threshold: 10 }).resize({ height: LOGO_HEIGHT }).png().toBuffer(); }
                    catch { out = await img().resize({ height: LOGO_HEIGHT }).png().toBuffer(); }
                    break;
                } catch { /* el siguiente logotipo guardado */ }
                finally { clearTimeout(timer); }
            }
            if (!out) return none();
            if (pngCache.size > 200) pngCache.clear();
            pngCache.set(key, out);
        }
        res.set('Content-Type', 'image/png').set('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400').send(out);
    } catch { none(); }
};
