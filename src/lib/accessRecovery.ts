// ════════════════════════════════════════════════════════════════════
// Recuperación de acceso — cliente (v4.1440.0)
//
// UNA sola llamada por solicitud a /api/auth/recover. Hasta v4.1439 el
// encabezado llamaba a tres recuperaciones a la vez (Feria, Eventos y
// plataforma) y cada una enviaba su propio correo. El servidor decide ahora
// qué credenciales tiene el correo y envía UN mensaje con la identidad del
// sitio de origen. Ver docs/claude/identidad-y-recuperacion-de-acceso.md.
// ════════════════════════════════════════════════════════════════════
import { leerJson } from './leerJson';

const API = (import.meta as any).env?.VITE_API_URL || '/api';
const TIMEOUT_MS = 20000;

export const RECOVERY_CONFIRMATION =
    'Si existe una cuenta asociada a este correo electrónico, recibirás un mensaje con las instrucciones para recuperar tu acceso. Revisa también tu carpeta de correo no deseado.';

/** Segundos de espera antes de ofrecer «Reenviar enlace». */
export const RESEND_COOLDOWN_SECONDS = 60;

const newRequestId = (): string => {
    const c: any = (globalThis as any).crypto;
    if (c?.randomUUID) return c.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

/** La ruta actual (sin parámetros de enlaces de correo) como destino de vuelta. */
export const currentReturnPath = (): string => {
    try {
        const u = new URL(window.location.href);
        ['reset', 'token', 'verificar'].forEach(k => u.searchParams.delete(k));
        const qs = u.searchParams.toString();
        return `${u.pathname}${qs ? `?${qs}` : ''}`;
    } catch { return '/'; }
};

export interface RecoveryAccepted { ok: true; message: string; cooldownSeconds: number }
export interface RecoveryFailed { ok: false; error: string }

/**
 * Pide el enlace. `ok: true` SÓLO cuando el servidor aceptó la solicitud: la
 * confirmación no se muestra si la petición no llegó.
 */
export async function requestAccessRecovery(email: string, returnTo?: string | null): Promise<RecoveryAccepted | RecoveryFailed> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(`${API}/auth/recover`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email.trim(), returnTo: returnTo || currentReturnPath(), requestId: newRequestId() }),
            signal: ctrl.signal,
        });
        const { data } = await leerJson<{ success?: boolean; message?: string; cooldownSeconds?: number; error?: string }>(res);
        if (!res.ok || !data?.success) return { ok: false, error: data?.error || 'No pudimos enviar la solicitud. Inténtalo de nuevo en unos minutos.' };
        return { ok: true, message: data.message || RECOVERY_CONFIRMATION, cooldownSeconds: data.cooldownSeconds || RESEND_COOLDOWN_SECONDS };
    } catch {
        return { ok: false, error: 'No hubo respuesta del servidor. Revisa tu conexión e inténtalo de nuevo.' };
    } finally {
        clearTimeout(timer);
    }
}

// ── Volver a iniciar sesión tras restablecer ─────────────────────────
// La página de restablecimiento no tiene el formulario de ingreso (vive en el
// encabezado del sitio). Deja aquí la intención —correo y destino— en la
// pestaña, y el encabezado la recoge al cargar la página de destino y abre el
// ingreso con el correo puesto. Nunca la contraseña ni el token.
const PENDING_KEY = 'rotary:pending-login';
const PENDING_TTL_MS = 10 * 60 * 1000;

export const PASSWORD_UPDATED_NOTICE = 'Tu contraseña se actualizó. Ingresa con tu nueva contraseña para continuar.';

export const rememberPendingLogin = (email: string, next: string, notice: string = PASSWORD_UPDATED_NOTICE) => {
    try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ email, next, notice, at: Date.now() })); } catch { /* modo privado */ }
};

export const takePendingLogin = (): { email: string; next: string; notice: string } | null => {
    try {
        const raw = sessionStorage.getItem(PENDING_KEY);
        if (!raw) return null;
        sessionStorage.removeItem(PENDING_KEY);
        const v = JSON.parse(raw);
        if (!v || Date.now() - Number(v.at || 0) > PENDING_TTL_MS) return null;
        return { email: String(v.email || ''), next: String(v.next || ''), notice: String(v.notice ?? '') };
    } catch { return null; }
};
