// ════════════════════════════════════════════════════════════════════════════
// Códigos QR de los proyectos — lo que necesita el LISTADO (v4.1405)
//
// Vive aparte del controlador a propósito: `projectFairAdminController.js` lo
// importa para pintar el botón «QR» de cada fila, y el controlador de la ficha
// pública importa a su vez `withAccess` de aquél. Con el cargador dentro del
// controlador, los dos módulos se importarían entre sí y `withAccess` estaría
// sin inicializar al evaluar el segundo.
// ════════════════════════════════════════════════════════════════════════════
import db from './db.js';
import { ensureProjectPublicSchema } from './ensureProjectPublicSchema.js';
import P from './projectPublicSpec.js';

/**
 * Para el listado: el código y el estado público de cada fila de la página,
 * en una consulta. Nunca lanza (sin el dato, la fila se pinta igual).
 */
export const loadPublicLinksCompact = async (rows) => {
    const out = new Map();
    if (!rows?.length) return out;
    try {
        await ensureProjectPublicSchema();
        const { rows: links } = await db.query(
            'SELECT "submissionId", code, status, "publishedVersion", "publishedAt", "keepWhenArchived", (content IS NOT NULL) AS "hasContent", "qrScans", "totalViews" FROM "ProjectFairPublicLink" WHERE "submissionId" = ANY($1::text[])',
            [rows.map(r => r.id)],
        );
        const byId = new Map(links.map(l => [l.submissionId, l]));
        for (const r of rows) {
            const l = byId.get(r.id);
            if (!l) { out.set(r.id, null); continue; }
            const st = P.publicStateOf({ submission: r, link: { ...l, content: l.hasContent ? {} : null } });
            out.set(r.id, { code: l.code, status: l.status, state: st.state, stateLabel: st.label, version: l.publishedVersion || 0, publishedAt: l.publishedAt, scans: l.qrScans || 0, views: l.totalViews || 0 });
        }
    } catch (err) {
        console.warn('[project-public] listado:', err?.message);
    }
    return out;
};


export default { loadPublicLinksCompact };
