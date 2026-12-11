// ════════════════════════════════════════════════════════════════════
// A QUÉ SITIO PERTENECE UNA PETICIÓN del Marketing por Correo (v4.1442.0)
//
// El módulo compartía `resolveClubId` con el CRM, que para una sesión SIN
// sitio en el token termina en el sitio central: correcto para el
// administrador de la plataforma, y una fuga para cualquier otro rol (un
// administrador de sitio con un token incompleto habría visto y operado las
// campañas centrales).
//
//   · Administrador de la plataforma → como siempre (sitio central, o el que
//     pida con `clubId` / `x-club-id`: acceso transversal por su rol).
//   · Cualquier otro rol → SIEMPRE su propio sitio, leído del token o, si
//     falta, de su fila de usuario. Lo que mande el navegador no cuenta.
//     Sin sitio → null (el controlador contesta vacío o 400).
// ════════════════════════════════════════════════════════════════════
import db from './db.js';
import { resolveClubId as resolveCrmClubId } from '../controllers/crmController.js';
import { centralClubId } from './emailProviderStore.js';

export const isPlatformAdmin = (user) => user?.role === 'administrator' || user?.role === 'superadmin';

export async function resolveMarketingClubId(req, fromBody = false) {
    if (isPlatformAdmin(req?.user)) {
        const src = fromBody ? req.body : req.query;
        // Sin un sitio pedido ni propio, el administrador opera el sitio
        // CENTRAL: el mismo que decide el modo de envío (una sola definición).
        if (!src?.clubId && !req.headers?.['x-club-id'] && !req.user?.clubId) return (await centralClubId()) || resolveCrmClubId(req, fromBody);
        return resolveCrmClubId(req, fromBody);
    }
    if (req?.user?.clubId) return String(req.user.clubId);
    if (req?.user?.id) {
        const r = await db.query(`SELECT "clubId" FROM "User" WHERE id = $1 LIMIT 1`, [req.user.id]).catch(() => ({ rows: [] }));
        if (r.rows[0]?.clubId) return String(r.rows[0].clubId);
    }
    return null;
}

export default { resolveMarketingClubId, isPlatformAdmin };
