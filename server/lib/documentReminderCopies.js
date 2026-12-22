// ════════════════════════════════════════════════════════════════════
// COPIAS de verificación de las notificaciones de documentación — v4.1471.0
//
// Personas del comité que reciben copia del correo para comprobar que el envío
// salió. UNA copia por persona y por lote, al terminar: el primer correo que de
// verdad salió, con una franja que dice que es una copia y cuántos se enviaron.
//
//   · canal `email_copy` en `ProjectDocumentReminder`, sin proyectos: no suma al
//     tope ni al intervalo de ningún club, ni a la campaña del lote;
//   · sin píxel ni enlaces medidos: que el comité la abra no es una apertura
//     del club;
//   · si no salió ningún correo, no hay copia (no habría nada que comprobar).
// ════════════════════════════════════════════════════════════════════
export const COPY_CHANNEL = 'email_copy';
export const MAX_COPIES = 10;
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** `{ list, error }`: correos únicos en minúscula, o por qué no se aceptan. */
export const normalizeCopies = (raw) => {
    const all = (Array.isArray(raw) ? raw : []).map(x => String(x ?? '').trim().toLowerCase()).filter(Boolean);
    const list = [...new Set(all)];
    const bad = list.find(x => x.length > 200 || !EMAIL_RE.test(x));
    if (bad) return { list: [], error: `«${bad.slice(0, 80)}» no es un correo válido.` };
    if (list.length > MAX_COPIES) return { list: [], error: `Máximo ${MAX_COPIES} destinatarios adicionales por envío.` };
    return { list, error: null };
};

export const copyDedupeKey = (batchId, email) => `${COPY_CHANNEL}|${batchId}|${email}`;

/** El correo que salió, con la franja de copia arriba. */
export const buildCopyEmail = ({ subject, html, originalTo, sent = 0, failed = 0 }) => {
    const total = `Este envío: ${sent} correo${sent === 1 ? '' : 's'} enviado${sent === 1 ? '' : 's'}${failed ? ` y ${failed} fallido${failed === 1 ? '' : 's'}` : ''}.`;
    const band = `<div style="background:#FEF3C7;color:#78350F;padding:14px 20px;font-family:'Open Sans',Arial,sans-serif;font-size:14px;line-height:1.5;text-align:center"><strong>Copia para el comité.</strong> Así lo recibió ${esc(originalTo)}. ${total} No tiene que hacer nada.</div>`;
    const s = String(html || '');
    return {
        subject: `[Copia] ${subject}`.slice(0, 250),
        html: /<body[^>]*>/i.test(s) ? s.replace(/<body[^>]*>/i, (m) => `${m}${band}`) : `${band}${s}`,
    };
};
