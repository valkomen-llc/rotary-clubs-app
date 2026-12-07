// ════════════════════════════════════════════════════════════════════
// Recuperación de acceso de la identidad única — endpoints (v4.1440.0)
//   POST /api/auth/recover           { email, returnTo?, requestId? }
//   POST /api/auth/recover/check     { token }   (no consume el enlace)
//   POST /api/auth/recover/complete  { token, password, passwordConfirm }
// El criterio vive en server/lib/identityRecovery.js.
// ════════════════════════════════════════════════════════════════════
import {
    handleRecoveryRequest, inspectToken, completeRecovery, reasonText, RECOVERY_TTL_MINUTES,
} from '../lib/identityRecovery.js';

console.log('[identity-recovery] v4.1440.0 — recuperación unificada: un correo por solicitud, identidad del sitio de origen, plantilla AUTH_PASSWORD_RESET');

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
