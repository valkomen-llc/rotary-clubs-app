// ════════════════════════════════════════════════════════════════════
// Contacto directo con el encargado de un proyecto de la Feria (v4.1484)
//
// Los datos con los que el comité le escribe A MANO, desde su propia sesión de
// WhatsApp Web o su correo. Aquí no se envía nada ni se registra un envío.
//
// El teléfono se valida con el MISMO criterio de las notificaciones masivas
// (`validateForMeta`): a un número sin país reconocible no se le inventa un
// indicativo, porque abriría la conversación de otra persona.
// ════════════════════════════════════════════════════════════════════
import { validateForMeta } from './phone.js';

const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

export const projectContactOf = ({ email, phone } = {}) => {
    const mail = String(email || '').trim();
    const raw = String(phone || '').trim();
    const v = raw ? validateForMeta(raw) : null;
    return {
        email: EMAIL_RE.test(mail) ? mail : null,
        whatsapp: v?.ok && v.e164 ? String(v.e164).replace(/\D/g, '') : null,
        phoneRaw: raw || null,
    };
};
