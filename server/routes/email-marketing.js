import express from 'express';
import { authMiddleware, roleMiddleware } from '../middleware/auth.js';
import {
    listCampaigns,
    previewAudience,
    getCampaign,
    createCampaign,
    updateCampaign,
    deleteCampaign,
    sendCampaign,
    sendTest,
    scheduleCampaign,
    unscheduleCampaign,
    duplicateCampaign,
    archiveCampaign,
    restoreCampaign,
    previewCampaign,
    getReport, verifyDelivery,
    getAnalytics,
    getStats,
    getDashboard,
    getTags,
    cancelCampaign,
} from '../controllers/emailMarketingController.js';
import {
    getProvider, putProvider, verifyProvider, testProvider, deleteProvider, getProviderAudit,
    listSitesStatus, setSiteDelegation, getSiteAudit,
} from '../controllers/emailProviderController.js';
import {
    getLists, createList, updateList, deleteList,
    getContacts, exportContacts, createContact, updateContact, deleteContact, setSubscription, bulkContacts, importContacts,
} from '../controllers/emailContactsController.js';
import { requireSiteModule } from '../lib/siteModulesFeatures.js';
import { assist, campaignSummary } from '../controllers/emailAiController.js';

import { getRecipients, exportRecipients, getRecipient, getLinkRepair, checkLinkRepair, createLinkRepair } from '../controllers/emailRecipientsController.js';

const router = express.Router();

// Marketing por Correo Electrónico: administrador de la plataforma y
// administradores de sitio. Desde v4.1442 el módulo se habilita por sitio en
// «Gestión de Módulos» (`email_marketing`) y aquí se comprueba en el servidor;
// cada petición se limita al sitio de la sesión (`emailMarketingTenant.js`).
router.use(authMiddleware);
router.use(roleMiddleware(['administrator', 'superadmin', 'club_admin', 'district_admin']));
router.use(requireSiteModule('email_marketing'));

// Proveedor de correo del sitio (literales antes que `/:id`).
router.get('/provider', getProvider);
router.put('/provider', putProvider);
router.delete('/provider', deleteProvider);
router.post('/provider/verify', verifyProvider);
router.post('/provider/test', testProvider);
router.get('/provider/audit', getProviderAudit);
router.get('/provider/sites', listSitesStatus);
router.post('/provider/sites/:clubId/delegation', setSiteDelegation);
router.get('/provider/sites/:clubId/audit', getSiteAudit);

// Contactos y listados del sitio (v4.1472) — literales antes que `/:id`.
router.get('/lists', getLists);
router.post('/lists', createList);
router.put('/lists/:id', updateList);
router.delete('/lists/:id', deleteList);
router.get('/contacts', getContacts);
router.get('/contacts/export', exportContacts);
router.post('/contacts', createContact);
router.post('/contacts/import', importContacts);
router.post('/contacts/bulk', bulkContacts);
router.put('/contacts/:contactId', updateContact);
router.delete('/contacts/:contactId', deleteContact);
router.post('/contacts/:contactId/subscription', setSubscription);

router.get('/', listCampaigns);
router.get('/stats', getStats);
router.get('/dashboard', getDashboard);
router.get('/tags', getTags);
router.get('/audience', previewAudience);
router.get('/:id/report', getReport);
router.get('/:id/recipients', getRecipients);
router.get('/:id/recipients/export', exportRecipients);
router.get('/:id/recipients/:rid', getRecipient);
router.get('/:id/link-repair', getLinkRepair);
router.post('/:id/link-repair/check', checkLinkRepair);
router.post('/:id/link-repair', createLinkRepair);
router.post('/:id/verify-delivery', verifyDelivery);
router.get('/:id/analytics', getAnalytics);
router.get('/:id/preview', previewCampaign);
router.post('/:id/ai-summary', campaignSummary);
router.get('/:id', getCampaign);
router.post('/', createCampaign);
router.post('/test-send', sendTest);
router.post('/ai/assist', assist);
router.put('/:id', updateCampaign);
router.delete('/:id', deleteCampaign);
router.post('/:id/duplicate', duplicateCampaign);
router.post('/:id/archive', archiveCampaign);
router.post('/:id/restore', restoreCampaign);
router.post('/:id/send', sendCampaign);
router.post('/:id/schedule', scheduleCampaign);
router.post('/:id/unschedule', unscheduleCampaign);
router.post('/:id/cancel', cancelCampaign);

export default router;
