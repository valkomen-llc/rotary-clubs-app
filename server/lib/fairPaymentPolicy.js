// LA FERIA DE PROYECTOS NO COBRA POR PAYPAL — v4.1483.
//
// Pedido del cliente: «quita PayPal de la Feria de Proyectos, solamente se
// puede con tarjeta de débito o crédito, con Stripe. Sí tenemos vinculado
// PayPal a través de COLROTARIOS, pero para la página del Distrito 4281».
//
// PayPal se activa para TODA la plataforma (Integraciones → Métodos de pago),
// así que el interruptor no puede apagarlo sólo en la Feria sin quitárselo al
// Distrito. La excepción vive acá y la consultan las dos puertas de PayPal:
// las inscripciones a eventos y los aportes. Los DOS lados —lo que se ofrece y
// lo que se acepta cobrar— preguntan aquí: esconder el botón no protege el
// endpoint.
//
// ⚠️ NO alcanza a CONFIRMAR: quien ya había aprobado un pago en PayPal cuando
// esto se desplegó tiene que quedar inscrito. La captura y el webhook siguen.

import db from './db.js';
import { isFairSiteRow } from './projectFairSiteAccess.js';
import { PROJECT_FAIR_CLUB_ID } from './siteModulesSpec.js';

export const FAIR_CARD_ONLY = 'feria_solo_tarjeta';

/**
 * ¿Es de la Feria este sitio o este evento?
 *
 * Por el sitio (el id fundacional, o su tipo, dominio o nombre) o porque el
 * evento es una edición de la Convocatoria: la Feria es la misma aunque su
 * evento se publicara desde otro sitio.
 *
 * NUNCA lanza. Lo que no se pudo leer cuenta como «no es la Feria»: el id
 * fundacional, que es la Feria de hoy, se decide sin tocar la base.
 */
export const isFairPayment = async ({ clubId = null, eventId = null } = {}, { query = (...a) => db.query(...a) } = {}) => {
    const club = String(clubId || '').trim();
    if (club === PROJECT_FAIR_CLUB_ID) return true;
    const leer = async (sql, params) => {
        try { return (await query(sql, params)).rows || []; } catch (err) {
            console.warn('[fair-payment] no pude comprobar si es de la Feria:', err?.message);
            return [];
        }
    };
    if (club) {
        const [row] = await leer('SELECT id, name, domain, subdomain, type, "organizationType", category FROM "Club" WHERE id = $1 LIMIT 1', [club]);
        if (isFairSiteRow(row)) return true;
    }
    if (eventId) {
        const rows = await leer('SELECT 1 FROM "ProjectFairConfig" WHERE "eventId" = $1 LIMIT 1', [String(eventId)]);
        if (rows.length) return true;
    }
    return false;
};
