// ════════════════════════════════════════════════════════════════════════════
// Compositor Integral de Redes Sociales — Rutas Express (v4.1419.0)
//
// ⚠️ TODA RUTA LITERAL VA ANTES DE SU PARAMÉTRICA (`check:routes`).
// Montado en `/api/social-composer` tanto en `server/server.js` como en
// `api/index.js` con import() literal.
// ════════════════════════════════════════════════════════════════════════════

import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import {
    getCapabilities,
    getComposerAccounts,
    getAssociableEntities,
    getMediaSources,
    aiGenerateCopy,
    aiTransformCopy,
    listPosts,
    getCalendarFeed,
    getPostDetail,
    createPost,
    updatePost,
    validatePost,
    publishNow,
    schedulePost,
    reschedulePost,
    cancelPost,
    duplicatePost,
    retrySingleTarget,
    deletePost,
    syncPostMetrics,
    getComposerAnalytics,
    listNotifications,
    markNotificationRead,
} from '../controllers/socialComposerController.js';

const router = express.Router();

// ── Literales primero ───────────────────────────────────────────────────────
router.get('/capabilities', authMiddleware, getCapabilities);
router.get('/accounts', authMiddleware, getComposerAccounts);
router.get('/entities', authMiddleware, getAssociableEntities);
router.get('/media-sources', authMiddleware, getMediaSources);
router.get('/calendar', authMiddleware, getCalendarFeed);
router.get('/analytics', authMiddleware, getComposerAnalytics);

// Asistente IA de copies
router.post('/ai/generate-copy', authMiddleware, aiGenerateCopy);
router.post('/ai/transform-copy', authMiddleware, aiTransformCopy);

// Notificaciones internas del Estudio
router.get('/notifications', authMiddleware, listNotifications);
router.post('/notifications/:id/read', authMiddleware, markNotificationRead);

// Publicaciones (colección + acciones sobre :id)
router.get('/posts', authMiddleware, listPosts);
router.post('/posts', authMiddleware, createPost);
router.get('/posts/:id', authMiddleware, getPostDetail);
router.put('/posts/:id', authMiddleware, updatePost);
router.delete('/posts/:id', authMiddleware, deletePost);
router.post('/posts/:id/validate', authMiddleware, validatePost);
router.post('/posts/:id/publish', authMiddleware, publishNow);
router.post('/posts/:id/schedule', authMiddleware, schedulePost);
router.patch('/posts/:id/reschedule', authMiddleware, reschedulePost);
router.post('/posts/:id/cancel', authMiddleware, cancelPost);
router.post('/posts/:id/duplicate', authMiddleware, duplicatePost);
router.post('/posts/:id/sync-metrics', authMiddleware, syncPostMetrics);
router.post('/posts/:id/targets/:targetId/retry', authMiddleware, retrySingleTarget);

export default router;
