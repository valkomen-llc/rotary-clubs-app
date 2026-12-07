// ════════════════════════════════════════════════════════════════════════════
// Rutas de la API del Directorio Distrital de Clubes
// Rotary, Rotaract e Interact — Distrito 4281 & Multidistrito
// ════════════════════════════════════════════════════════════════════════════

import express from 'express';
import { authMiddleware, SITE_ADMIN_ROLES } from '../middleware/auth.js';
import { requireRoleOrPermission } from '../middleware/institutionalGuard.js';
import { lightPublicLimit } from '../middleware/rotaryPublicLimit.js';
import * as ctrl from '../controllers/districtClubsController.js';
// v4.1306 — archivos del formulario y del portal (logo, portada, galería).
import * as mediaCtrl from '../controllers/clubMediaController.js';
// v4.1269 — los clubes salen del Catálogo Maestro (vivo), no de la lista estática.
import { clubCatalogFresh } from '../lib/clubCatalog.js';
// v4.1438 — autogestión: cuenta de Club Platform, representantes y «Mi Club».
import * as selfCtrl from '../controllers/clubSelfServiceController.js';
import { attendeeAuth } from '../controllers/eventAttendeeController.js';

const router = express.Router();
router.use(clubCatalogFresh);

// ── Rutas Públicas Literales ───────────────────────────────────────────────
router.get('/config', lightPublicLimit, ctrl.getDirectoryConfig);
router.get('/public', lightPublicLimit, ctrl.getPublicDirectory);
router.post('/submit', lightPublicLimit, ctrl.submitClubDirectoryRequest);
router.post('/draft', lightPublicLimit, ctrl.saveFormDraft);

// ── Archivos (v4.1306): literales antes que la paramétrica /media/:id ───────
router.get('/media/limits', mediaCtrl.mediaLimit, mediaCtrl.clubMediaLimits);
router.post('/media/presign', mediaCtrl.mediaLimit, mediaCtrl.presignClubMedia);
router.post('/media/confirm', mediaCtrl.mediaLimit, mediaCtrl.confirmClubMedia);
router.post('/media/status', mediaCtrl.mediaLimit, mediaCtrl.statusClubMedia);

// ── Autogestión (v4.1438): la cuenta de Club Platform en el formulario ──────
router.get('/self-service/config', lightPublicLimit, selfCtrl.publicSelfServiceConfig);
router.post('/self-service/access', lightPublicLimit, selfCtrl.formAccess);
router.post('/self-service/session', lightPublicLimit, selfCtrl.bridgeSession);

// ── «Mi Club» en el panel personal (sesión del participante) ────────────────
router.get('/me/clubs', attendeeAuth, selfCtrl.myClubs);
router.get('/me/catalog', attendeeAuth, selfCtrl.myCatalog);
router.post('/me/representations', attendeeAuth, selfCtrl.requestMyRepresentation);
router.post('/me/drafts/attach', attendeeAuth, selfCtrl.attachMyDraft);
router.post('/me/recover', attendeeAuth, selfCtrl.requestRecovery);
router.post('/me/recover/confirm', attendeeAuth, selfCtrl.confirmRecovery);
router.post('/me/invitations/accept', attendeeAuth, selfCtrl.acceptMyInvitation);
router.get('/me/submissions/:id', attendeeAuth, selfCtrl.mySubmission);
router.post('/me/submissions/:id/reopen', attendeeAuth, selfCtrl.reopenMySubmission);
router.post('/me/submissions/:id/discard', attendeeAuth, selfCtrl.discardMyDraft);
router.post('/me/clubs/:profileId/update-draft', attendeeAuth, selfCtrl.startUpdateDraft);

// ── Portal de clubes ANTERIOR (retirado en v4.1438: responde con la guía) ───
router.post('/portal/register', lightPublicLimit, ctrl.portalRegister);
router.post('/portal/login', lightPublicLimit, ctrl.portalLogin);
router.get('/portal/link', authMiddleware, ctrl.linkPlatformUser);
router.get('/portal/me', ctrl.portalAuth, ctrl.getPortalMe);
router.put('/portal/profile', ctrl.portalAuth, ctrl.updatePortalProfile);
router.post('/portal/forgot-password', lightPublicLimit, ctrl.portalForgotPassword);
router.post('/portal/reset-password', lightPublicLimit, ctrl.portalResetPassword);

// ── Rutas Administrativas (con auth) ────────────────────────────────────────
// Orden estricto: literales antes que paramétricas para pasar check-routes
router.get('/admin/list', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.view'), ctrl.getAdminClubList);
router.get('/admin/submissions', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.view'), ctrl.getAdminSubmissions);
// v4.1438 — representantes, configuración e indicadores de la autogestión.
router.get('/admin/representations', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.view'), selfCtrl.adminListRepresentations);
router.post('/admin/representations/invite', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), selfCtrl.adminInvite);
router.post('/admin/representations/activate-applicants', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), selfCtrl.adminActivateApplicants);
router.get('/admin/self-service/config', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.view'), selfCtrl.adminGetConfig);
router.put('/admin/self-service/config', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), selfCtrl.adminSaveConfig);
router.get('/admin/self-service/indicators', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.view'), selfCtrl.adminIndicators);
router.get('/admin/representations/:id/history', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.view'), selfCtrl.adminRepresentationHistory);
router.post('/admin/representations/:id/decide', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), selfCtrl.adminDecideRepresentation);
router.post('/admin/representations/:id/resend-invite', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), selfCtrl.adminResendInvite);
router.get('/admin/submissions/:id/account', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.view'), selfCtrl.adminSubmissionAccount);
router.get('/admin/submissions/:id/diff', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.view'), selfCtrl.adminSubmissionDiff);
router.post('/admin/submissions/:id/link-account', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), selfCtrl.adminLinkSubmissionAccount);
router.get('/admin/submissions/:id/media', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.view'), mediaCtrl.adminSubmissionMedia);
router.get('/admin/club/:id', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.view'), ctrl.getAdminClubDetail);
router.post('/admin/submissions/:id/review', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), ctrl.reviewSubmission);
router.post('/admin/profile/:id/toggle-status', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), ctrl.toggleProfileStatus);
router.post('/admin/profile/:id/approve-protected', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), ctrl.approveProtectedChanges);
router.post('/admin/profile/:id/reject-protected', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), ctrl.rejectProtectedChanges);
router.put('/admin/profile/:id', authMiddleware, requireRoleOrPermission(SITE_ADMIN_ROLES, 'clubs.manage'), ctrl.updateClubProfileDirect);

// ── Rutas Públicas Paramétricas Finales ──────────────────────────────────────
router.get('/draft/:token', lightPublicLimit, ctrl.getFormDraft);
router.get('/media/:id', mediaCtrl.viewClubMedia);
router.delete('/media/:id', mediaCtrl.mediaLimit, mediaCtrl.deleteClubMedia);
router.get('/profile/:type/:slug', lightPublicLimit, ctrl.getPublicClubProfile);

export default router;
