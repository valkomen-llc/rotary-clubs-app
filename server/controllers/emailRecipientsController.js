// Destinatarios de una campaña: quién la recibió, la abrió y dónde hizo clic.
import prisma from '../lib/prisma.js';
import { resolveMarketingClubId } from '../lib/emailMarketingTenant.js';
import { listRecipients, recipientDetail } from '../lib/emailRecipientActivity.js';

console.log('[emailRecipientsController] v4.1474.0 — actividad por destinatario de cada campaña');

const handler = (name, fn) => async (req, res) => {
    try {
        const clubId = await resolveMarketingClubId(req);
        const campaign = clubId ? await prisma.emailCampaign.findUnique({ where: { id: String(req.params.id) }, select: { id: true, clubId: true } }) : null;
        if (!campaign || campaign.clubId !== clubId) return res.status(404).json({ error: 'Campaña no encontrada' });
        const out = await fn(campaign, req);
        if (!out) return res.status(404).json({ error: 'Destinatario no encontrado' });
        return res.json(out);
    } catch (error) {
        console.error(`[emailRecipients] ${name}:`, error?.message);
        return res.status(500).json({ error: 'No se pudo cargar la actividad de los destinatarios' });
    }
};

const text = (v) => (typeof v === 'string' ? v : '');
const query = (q) => ({ filter: text(q.filter), q: text(q.q), link: text(q.link), page: q.page, pageSize: q.pageSize });

export const getRecipients = handler('getRecipients', (c, req) => listRecipients(c.id, query(req.query)));
export const exportRecipients = handler('exportRecipients', (c, req) => listRecipients(c.id, { ...query(req.query), all: true }));
export const getRecipient = handler('getRecipient', (c, req) => recipientDetail(c.id, String(req.params.rid)));
