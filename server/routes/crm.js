/**
 * whatsapp-crm.js — Rutas del CRM WhatsApp
 * Todas las rutas requieren autenticación excepto el webhook
 */

import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { getContacts, getContactById, createContact, updateContact, deleteContact } from '../controllers/crm/contacts.controller.js';
import { getLists, getListById, createList, bulkCreateLists, updateList, deleteList, bulkUpdateLists, bulkDeleteLists, getLinkableSites, getSmartListOptions, previewSmartList, refreshSmartList } from '../controllers/crm/lists.controller.js';
import { getTags, getTagById, createTag, updateTag, deleteTag } from '../controllers/crm/tags.controller.js';
import { getCustomFields, createCustomField, updateCustomField, deleteCustomField } from '../controllers/crm/custom-fields.controller.js';
import { getGroups, createGroup, updateGroup, deleteGroup } from '../controllers/crm/custom-field-groups.controller.js';
import {
    getAutoReplies, createAutoReply, updateAutoReply, toggleAutoReply, deleteAutoReply,
    getAgentConfig, upsertAgentConfig, testAgentConfig, generateAgentInstruction,
    getAutomationDiagnostics, resumeAutomation,
} from '../controllers/crm/automation.controller.js';
import { importContacts } from '../controllers/crm/import.controller.js';
import { initBulkAction, processChunk, getActiveJobs } from '../controllers/crm/bulk.controller.js';
import {
    getConfig, upsertConfig, verifyConfig,
    archiveContact, deleteConversation, markMessagesRead, getContactMessages, sendMessageToContact, importFromLeads, fixPhoneNumbers,
    auditContactPhones, batchNormalizePhones,
    addListMembers, removeListMembers,
    getTemplates, createTemplate, updateTemplate, deleteTemplate, syncTemplatesFromMeta,
    getCampaigns, createCampaign, updateCampaign, deleteCampaign, sendCampaign, getCampaignLogs, getCampaignReport, getCampaignPreflight,
    getAnalytics, verifyWebhook, handleWebhook
} from '../controllers/crmController.js';
import {
    platformAdminOnly, getRotaryClubs, getRotaryClub, readRotaryLink, readRotaryCapture, saveRotaryClub,
    checkRotaryClub, applyRotaryClub, editRotaryClub, removeRotaryClub,
} from '../controllers/crm/rotary-clubs.controller.js';
import {
    suggestMyRotaryLocations, prepareMyRotarySearch, fetchMyRotaryPage, matchMyRotaryResults, linkExistingMyRotaryClub,
    createSearchHistory, listSearchHistory, getSearchHistoryDetail, updateSearchHistory, removeSearchHistory,
} from '../controllers/crm/rotary-search.controller.js';
import * as connections from '../controllers/crm/connections.controller.js';
import * as institutional from '../controllers/crm/institutional.controller.js';

// v4.1269 — los clubes salen del Catálogo Maestro (vivo), no de la lista estática.
import { clubCatalogWarm } from '../lib/clubCatalog.js';
const router = express.Router();
router.use(clubCatalogWarm);

// ── Webhook (PÚBLICO — sin auth, Meta necesita acceso directo) ────────────
router.get('/webhook', verifyWebhook);
router.post('/webhook', handleWebhook);

// v4.1410 — Era PÚBLICA (estaba antes del authMiddleware) y MODIFICA teléfonos
// de contactos. Ahora exige sesión de superadministrador.
router.get('/fix-colombia-phones', authMiddleware, async (req, res, next) => {
    if (!['administrator', 'superadmin'].includes(req.user?.role)) return res.status(403).json({ error: 'Sólo el superadministrador.' });
    next();
}, async (req, res) => {
    try {
        const db = (await import('../lib/prisma.js')).default;
        const allContacts = await db.crmContact.findMany();
        const contacts = allContacts.filter(c => c.tags && c.tags.includes("Presidentes, Rotary 4281 (2026-27)"));
        const exclusions = ['85127173', '7547791907'];
        let updatedCount = 0;
        let logs = [];
        for (const contact of contacts) {
            let currentPhone = contact.phone.replace(/[\\+\\s\\-]/g, '');
            if (exclusions.includes(currentPhone) || currentPhone.startsWith('57')) continue;
            const newPhone = '57' + currentPhone;
            await db.crmContact.update({ where: { id: contact.id }, data: { phone: newPhone } });
            updatedCount++;
            logs.push(`Updated ${contact.name}: ${currentPhone} -> ${newPhone}`);
        }
        res.json({ success: true, found: contacts.length, updatedCount, logs });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ── Auth middleware para todo lo demás ───────────────────────────────────
router.use(authMiddleware);

// ── Configuración ────────────────────────────────────────────────────────
router.get('/config', getConfig);
router.post('/config', upsertConfig);
router.post('/config/verify', verifyConfig);

// ── Cuentas de WhatsApp conectadas (v4.992, multi-WABA) ──────────────────
//
// Los tres endpoints de arriba se CONSERVAN y siguen operando sobre la línea
// principal del sitio: un navegador con el bundle anterior en caché tiene que
// seguir funcionando (regla aditiva). Lo de acá se SUMA.
//
// ⚠️ ORDEN: las literales van ANTES de cualquier paramétrica. Express casa por
// orden de declaración, así que `/connections/:id` declarada arriba se comería
// `/connections` — con un fallo MUDO: la petición cae en el manejador
// equivocado con el nombre de la ruta como parámetro (v4.859). Lo comprueba
// `npm run check:routes`.
router.get('/connections', connections.list);
router.post('/connections', connections.create);
router.get('/connections/:id/agent', connections.getAgent);
router.put('/connections/:id/agent', connections.putAgent);
router.delete('/connections/:id/agent', connections.deleteAgent);
router.post('/connections/:id/agent/test', connections.testAgent);
router.post('/connections/:id/verify', connections.verify);
router.get('/connections/:id/diagnose', connections.diagnose);
router.post('/connections/:id/subscribe', connections.subscribe);
// La línea en funcionamiento REAL (v4.1285): salud medida, recorrido por
// mensaje, prueba de punta a punta y conversaciones sin respuesta.
router.get('/connections/:id/health', connections.health);
router.get('/connections/:id/traces', connections.traces);
router.post('/connections/:id/probe', connections.startProbe);
router.get('/connections/:id/probe/:code', connections.probeStatus);
router.get('/connections/:id/unanswered', connections.unanswered);
router.post('/connections/:id/unanswered/:traceId/review', connections.reviewUnanswered);
router.post('/connections/:id/default', connections.makeDefault);
router.post('/connections/:id/status', connections.setStatus);
router.put('/connections/:id', connections.update);
router.delete('/connections/:id', connections.remove);

router.get('/kill-locks', async (req, res) => {
    try {
        const db = (await import('../db.js')).default;
        const r = await db.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE state != 'idle' AND pid <> pg_backend_pid();");
        res.json({ killed: r.rowCount });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


// ── CRM institucional (v4.1234) ──────────────────────────────────────────
// Las rutas literales van ANTES de `/contacts/:id`: si no, Express interpreta
// «institutional» como un id de contacto y el endpoint responde 404 mudo.
router.get('/institutional/catalog', institutional.getCatalog);
router.get('/institutional/overview', institutional.getOverview);
router.get('/institutional/runs', institutional.getRuns);
router.post('/institutional/reconcile/preview', institutional.previewReconciliation);
router.post('/institutional/reconcile/apply', institutional.applyReconciliation);
router.post('/institutional/runs/:runId/rollback', institutional.rollbackRun);
router.get('/institutional/contacts/:contactId', institutional.getContactDetail);
router.post('/institutional/contacts/:contactId/links', institutional.createLink);
router.put('/institutional/links/:linkId', institutional.patchLink);
router.get('/institutional/clubs/:profileId', institutional.getClubDetail);

// ── Contactos (NUEVO) ────────────────────────────────────────────────────
router.get('/contacts', getContacts);
router.get('/contacts/audit-phones', auditContactPhones);
router.post('/contacts/normalize-phones', batchNormalizePhones);
router.get('/contacts/:id', getContactById);
router.post('/contacts', createContact);
router.put('/contacts/:id', updateContact);
router.delete('/contacts/:id', deleteContact);

// Rutas Legacy WhatsApp
router.post('/contacts/:id/archive', archiveContact);
router.delete('/contacts/:id/conversation', deleteConversation);
router.post('/contacts/:id/read', markMessagesRead);
router.get('/contacts/:id/messages', getContactMessages);
router.post('/contacts/:id/send', sendMessageToContact);
router.post('/contacts/import', importContacts);           
router.post('/contacts/import/leads', importFromLeads);
router.post('/contacts/bulk-action/init', initBulkAction);
router.post('/contacts/bulk-action/process-chunk', processChunk);
router.get('/contacts/bulk-action/active', getActiveJobs);
router.post('/fix-phones', fixPhoneNumbers);               

// ── Listas (NUEVO) ───────────────────────────────────────────────────────
router.get('/lists', getLists);
// Listas inteligentes (v4.1485): literales antes de /lists/:id
router.get('/lists/smart/options', getSmartListOptions);
router.post('/lists/smart/preview', previewSmartList);
router.post('/lists/:id/refresh', refreshSmartList);
router.get('/lists/:id', getListById);
router.post('/lists', createList);
router.post('/lists/bulk', bulkCreateLists); // Creación masiva por nombres (importar listados)
router.post('/lists/bulk-update', bulkUpdateLists); // Etiquetas/sitios en lote
router.post('/lists/bulk-delete', bulkDeleteLists); // Eliminación en lote
router.get('/sites', getLinkableSites); // Sitios vinculables (clubs + distritos)
router.put('/lists/:id', updateList);
router.delete('/lists/:id', deleteList);
router.post('/lists/:id/members', addListMembers); // Legacy para WhatsApp (opcional)
router.delete('/lists/:id/members', removeListMembers); // Legacy

// ── Clubes de My Rotary (v4.1486) + Extractor de búsquedas ───────────────
router.use('/rotary-clubs', platformAdminOnly);
router.get('/rotary-clubs', getRotaryClubs);
router.post('/rotary-clubs/read', readRotaryLink);
router.post('/rotary-clubs/read-capture', readRotaryCapture);
router.get('/rotary-clubs/search/locations', suggestMyRotaryLocations);
router.post('/rotary-clubs/search/prepare', prepareMyRotarySearch);
router.post('/rotary-clubs/search/page', fetchMyRotaryPage);
router.post('/rotary-clubs/search/match', matchMyRotaryResults);
router.post('/rotary-clubs/search/link-existing', linkExistingMyRotaryClub);
router.get('/rotary-clubs/search/history', listSearchHistory);
router.post('/rotary-clubs/search/history', createSearchHistory);
router.get('/rotary-clubs/search/history/:runId', getSearchHistoryDetail);
router.patch('/rotary-clubs/search/history/:runId', updateSearchHistory);
router.delete('/rotary-clubs/search/history/:runId', removeSearchHistory);
router.post('/rotary-clubs', saveRotaryClub);
router.get('/rotary-clubs/:id', getRotaryClub);
router.post('/rotary-clubs/:id/check', checkRotaryClub);
router.post('/rotary-clubs/:id/apply', applyRotaryClub);
router.put('/rotary-clubs/:id', editRotaryClub);
router.delete('/rotary-clubs/:id', removeRotaryClub);

// ── Etiquetas (NUEVO) ────────────────────────────────────────────────────
router.get('/tags', getTags);
router.get('/tags/:id', getTagById);
router.post('/tags', createTag);
router.put('/tags/:id', updateTag);
router.delete('/tags/:id', deleteTag);

// ── Campos Personalizados (NUEVO) ────────────────────────────────────────
router.get('/custom-fields', getCustomFields);
router.post('/custom-fields', createCustomField);
router.put('/custom-fields/:id', updateCustomField);
router.delete('/custom-fields/:id', deleteCustomField);

router.get('/custom-field-groups', getGroups);
router.post('/custom-field-groups', createGroup);
router.put('/custom-field-groups/:id', updateGroup);
router.delete('/custom-field-groups/:id', deleteGroup);

// ── Automatización: Respuestas automáticas + Agente IA ───────────────────
router.get('/auto-replies', getAutoReplies);
router.post('/auto-replies', createAutoReply);
router.put('/auto-replies/:id', updateAutoReply);
router.patch('/auto-replies/:id/toggle', toggleAutoReply);
router.delete('/auto-replies/:id', deleteAutoReply);

router.get('/agent-config', getAgentConfig);
router.put('/agent-config', upsertAgentConfig);
router.post('/agent-config/test', testAgentConfig);
router.post('/agent-config/generate-instruction', generateAgentInstruction);
router.get('/agent-config/diagnostics', getAutomationDiagnostics);
router.post('/agent-config/resume', resumeAutomation);

// ── Templates ────────────────────────────────────────────────────────────
router.get('/templates', getTemplates);
router.post('/templates', createTemplate);
router.put('/templates/:id', updateTemplate);
router.delete('/templates/:id', deleteTemplate);
router.post('/templates/sync', syncTemplatesFromMeta);

// ── Campañas ─────────────────────────────────────────────────────────────
router.get('/campaigns', getCampaigns);
router.post('/campaigns', createCampaign);
router.put('/campaigns/:id', updateCampaign);
router.delete('/campaigns/:id', deleteCampaign);
router.post('/campaigns/:id/send', sendCampaign);
router.get('/campaigns/:id/preflight', getCampaignPreflight);
router.get('/campaigns/:id/logs', getCampaignLogs);
router.get('/campaigns/:id/report', getCampaignReport);

// ── Analytics ────────────────────────────────────────────────────────────
router.get('/analytics', getAnalytics);

// ── Motor de automatización (v4.695) ─────────────────────────────────────
// El control de permisos NO está acá sino dentro del controlador
// (`denyIfNotOperator` / `scopeSiteFilter`), a propósito: varios de estos
// endpoints responden cosas distintas según quién pregunta —el operador de la
// plataforma ve todos los sitios, el administrador de uno ve el suyo— y eso no
// se puede expresar con un middleware de "pasa o no pasa".
import * as engine from '../controllers/crm/automation.engine.controller.js';

router.get('/automation/catalog', engine.getCatalog);
router.get('/automation/overview', engine.getAutomationOverview);
router.get('/automation/settings', engine.getSettings);
router.put('/automation/settings', engine.updateSettings);
router.post('/automation/tick', engine.runTickNow);

router.get('/journeys', engine.getJourneys);
router.post('/journeys', engine.createJourney);
router.get('/journeys/:id', engine.getJourneyDetail);
router.put('/journeys/:id', engine.updateJourney);
router.delete('/journeys/:id', engine.deleteJourney);
router.patch('/journeys/:id/status', engine.setJourneyStatus);
router.get('/journeys/:id/runs', engine.getJourneyRuns);
router.post('/journeys/:id/enroll', engine.enrollInJourney);
router.get('/journey-runs/:runId', engine.getRunTrace);

router.get('/lifecycle', engine.getLifecycleBoard);
router.post('/lifecycle/sync', engine.syncLifecycle);
router.put('/lifecycle/:siteId', engine.setLifecycleManual);

router.post('/segments/preview', engine.previewSegment);

router.get('/alerts', engine.getAlerts);
router.patch('/alerts/:id/resolve', engine.resolveAlert);

router.get('/suppressions', engine.getSuppressions);
router.post('/suppressions', engine.addSuppression);
router.delete('/suppressions/:phone', engine.removeSuppression);

// ── Bandeja de conversaciones, enrutamiento y agentes (v4.696) ───────────
// Igual que arriba: los permisos van DENTRO del controlador, porque estos
// endpoints responden cosas distintas al operador de la plataforma, al agente
// y al administrador de un sitio.
import * as inbox from '../controllers/crm/inbox.controller.js';

router.get('/inbox/catalog', inbox.getInboxCatalog);
router.get('/inbox', inbox.getInbox);
router.get('/inbox/booking-link', inbox.getBookingLink);
router.get('/conversations/:id', inbox.getConversation);
router.patch('/conversations/:id', inbox.patchConversation);
router.post('/conversations/:id/claim', inbox.claimConversation);
router.post('/conversations/:id/notes', inbox.createNote);
router.post('/conversations/:id/reply', inbox.replyConversation);
router.post('/conversations/:id/escalate', inbox.escalate);
router.post('/conversations/:id/training', inbox.linkTraining);

router.get('/routing-rules', inbox.getRoutingRules);
router.post('/routing-rules', inbox.upsertRoutingRule);
router.put('/routing-rules/:id', inbox.upsertRoutingRule);
router.delete('/routing-rules/:id', inbox.deleteRoutingRule);

router.get('/agents', inbox.getAgents);
router.get('/agents/assignable', inbox.getAssignableUsers);
router.put('/agents', inbox.putAgent);
router.delete('/agents/:userId', inbox.deleteAgent);

router.put('/chatbot', inbox.updateChatbotSettings);

// ── Analítica, centro de campañas y calendario (Fase 4, v4.697) ─────────
import * as analytics from '../controllers/crm/analytics.controller.js';

router.get('/analytics/dashboard', analytics.getAnalyticsDashboard);
router.get('/analytics/journeys/:id/funnel', analytics.getJourneyFunnel);
router.get('/analytics/campaigns', analytics.getCampaignCenter);
router.get('/analytics/calendar', analytics.getCommunicationCalendar);
router.get('/analytics/recommendations', analytics.getRecommendations);
router.post('/alerts/sweep', analytics.runAlertSweep);
router.put('/automation/budget', analytics.updateBudget);

// ── Biblioteca de plantillas con IA (v4.701) ─────────────────────────────
// Van bajo /template-library y NO reemplazan las rutas /templates de siempre:
// aquéllas las usa la pestaña Templates original y `sendCampaign`. Cambiarlas
// tocaría el camino por el que hoy salen las campañas de producción.
import * as library from '../controllers/crm/templates.controller.js';

router.get('/template-library/catalog', library.getTemplateCatalog);
router.get('/template-library', library.getLibrary);
router.post('/template-library/compose', library.composeWithAi);
router.post('/template-library/preview', library.previewTemplate);
router.post('/template-library', library.saveTemplate);
router.put('/template-library/:id', library.saveTemplate);
router.patch('/template-library/:id/folder', library.moveToFolder);
router.post('/template-library/:id/duplicate', library.duplicateTemplate);
router.post('/template-library/:id/submit', library.submitToMeta);
router.delete('/template-library/:id', library.removeTemplate);
router.post('/journeys/:id/compose-templates', library.composeForJourneyStep);

// ── Diagnóstico técnico (v4.702) ─────────────────────────────────────────
// Sólo lectura, salvo /diagnostics/test-send, que manda un mensaje real y lo
// dice. Todas exigen rol de operador de la plataforma (lo comprueba el
// controlador, no sólo la pantalla).
import * as diagnostics from '../controllers/crm/diagnostics.controller.js';

router.get('/diagnostics', diagnostics.getDiagnostics);
router.get('/diagnostics/webhooks', diagnostics.getWebhookLog);
router.get('/diagnostics/webhooks/:id', diagnostics.getWebhookDetail);
router.get('/diagnostics/outbound', diagnostics.getOutboundLog);
router.get('/diagnostics/templates', diagnostics.getTemplateAudit);
router.post('/diagnostics/test-send', diagnostics.runSendTest);

// ── Media Upload for Chat ────────────────────────────────────────────────
import { uploadWAMedia } from '../lib/storage.js';
router.post('/upload-media', uploadWAMedia.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No se subió ningún archivo' });
    res.json({ url: req.file.location, originalName: req.file.originalname, mimeType: req.file.contentType });
});

export default router;
