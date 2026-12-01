// Rutas del módulo «WhatsApp Inteligente» (v4.1410), montadas en
// `/api/whatsapp-smart` en server/server.js Y en api/index.js (producción
// arranca por api/index.js: sin el montaje allá, responde «Ruta de API no
// encontrada»).
//
// ⚠️ ORDEN: las literales van ANTES de cualquier paramétrica (check:routes).
import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { requireSiteModule } from '../lib/siteModulesFeatures.js';
import * as c from '../controllers/whatsappSmartController.js';

const router = express.Router();

// ── Público: el webhook de Evolution (llave HMAC por instancia en la URL) ──
router.post('/evolution/webhook/:instance/:key', c.evolutionWebhook);

// ── Todo lo demás exige sesión y el módulo habilitado para el sitio ────────
router.use(authMiddleware);

// Administración central (el operador pasa `requireSiteModule` siempre).
router.get('/admin/orgs', c.adminOrgs);
router.get('/admin/clubs', c.adminSearchClubs);
router.post('/admin/monitor', c.adminMonitor);
router.post('/admin/reconcile', c.adminReconcile);
router.get('/admin/diagnostics', c.adminDiagnostics);
router.get('/admin/evolution-check', c.adminEvolutionCheck);
router.get('/admin/orgs/:clubId/policy', c.adminGetPolicy);
router.put('/admin/orgs/:clubId/policy', c.adminSavePolicy);
router.post('/admin/lines/:id/suspend', c.adminSuspendLine);

router.use(requireSiteModule('whatsapp_smart'));

router.get('/catalog', c.catalog);
router.get('/overview', c.overview);
router.get('/entities', c.entities);
router.get('/analytics', c.analytics);
router.get('/audit', c.auditLog);
router.get('/conversations', c.listConversations);
router.get('/conversations/needs-human', c.needsHuman);
router.get('/conversations/:convId', c.getConversation);
router.post('/conversations/:convId/reply', c.replyConversation);
router.post('/conversations/:convId/:action', c.conversationAction);
router.post('/contacts/:contactId/assistant', c.contactAssistant);

router.get('/members', c.listMembers);
router.put('/members', c.upsertMember);
router.delete('/members/:memberId', c.deleteMember);

router.get('/lines', c.listLines);
router.post('/lines', c.createLine);
// v4.1413 — Conectar → Escanear → Listo. Literal ANTES de '/lines/:id'.
router.post('/lines/quick-qr', c.quickQr);
router.get('/lines/:id', c.getLine);
router.put('/lines/:id', c.updateLine);
router.delete('/lines/:id', c.deleteLine);
router.get('/lines/:id/readiness', c.readiness);

router.post('/lines/:id/meta', c.linkMeta);
router.post('/lines/:id/qr/start', c.qrStart);
router.get('/lines/:id/qr/status', c.qrStatus);
router.post('/lines/:id/qr/restart', c.qrRestart);
router.post('/lines/:id/qr/logout', c.qrLogout);

router.get('/lines/:id/assistant', c.getAssistant);
router.put('/lines/:id/assistant', c.saveAssistant);
router.post('/lines/:id/assistant/generate', c.generateInstruction);
router.get('/lines/:id/assistant/versions', c.listVersions);
router.post('/lines/:id/assistant/versions/:versionId/restore', c.restoreVersion);
router.post('/lines/:id/simulate', c.simulate);

router.get('/lines/:id/knowledge', c.getKnowledge);
router.get('/lines/:id/knowledge/preview', c.previewKnowledge);
router.put('/lines/:id/knowledge/sources', c.setSources);
router.post('/lines/:id/knowledge/scaffold', c.scaffold);
router.post('/lines/:id/knowledge/entries', c.createEntry);
router.put('/lines/:id/knowledge/entries/:entryId', c.updateEntry);
router.delete('/lines/:id/knowledge/entries/:entryId', c.deleteEntry);

router.post('/lines/:id/probe', c.startProbe);
router.post('/lines/:id/activate', c.activate);

export default router;
