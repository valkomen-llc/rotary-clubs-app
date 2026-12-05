// ════════════════════════════════════════════════════════════════════════════
// Canal de Capacitaciones — LAS RUTAS (v4.954)
//
// /api/trainings/public/*  → sin sesión obligatoria: el espectador viaja en
//                            cabeceras (`x-viewer-tokens`, `x-anon-id`) y el
//                            veredicto de acceso lo decide el controlador.
// /api/trainings/admin/*   → sesión de plataforma + rol administrativo del
//                            sitio, como el resto de la Biblioteca Multimedia.
//
// Las literales van ANTES que sus paramétricas del mismo largo (regla de
// `check:routes`, v4.859) — acá no hay ninguna pareja en conflicto, pero el
// orden se conserva agrupado igual para que la siguiente ruta nazca bien.
// ════════════════════════════════════════════════════════════════════════════
import express from 'express';
import { authMiddleware, requireSiteAdmin } from '../middleware/auth.js';
import {
    getPublicChannel, getPublicVideo, watchVideo, reportProgress, trackEvent,
    toggleLike, listComments, postComment, signupFromLock,
    getAdminChannel, createChannel, deleteChannel, patchChannel, createVideoFicha,
    patchVideoFicha, reorderVideos, adminComments, moderateComment, adminMetrics,
    extractVideoFrame, resolvePublicPath, getPublicCourse, getPublicChannelsByClub,
} from '../controllers/trainingChannelController.js';
import {
    listChannels, detectFolderCourses, importFolderCourses, listLibraryFolders, publishCourses, getChannelFull, searchClubs, createCourse, patchCourse, reorderContents,
    addItems, patchItem, removeItem, verifyChannelItems, addSource, patchSource, removeSource,
    syncSourceNow, driveStatus, driveOAuthStart, driveOAuthCallback, driveDisconnect, channelAnalytics,
} from '../controllers/trainingCoursesController.js';

const router = express.Router();

// ── Público ──────────────────────────────────────────────────────────────────
router.get('/public/channel', getPublicChannel);
router.get('/public/video', getPublicVideo);
router.post('/public/watch', watchVideo);
router.post('/public/progress', reportProgress);
router.post('/public/track', trackEvent);
router.post('/public/like', toggleLike);
router.get('/public/comments', listComments);
router.post('/public/comments', postComment);
router.post('/public/signup', signupFromLock);
// v4.1423 — varios canales por sitio, cursos y la ficha del club.
router.get('/public/resolve', resolvePublicPath);
router.get('/public/course', getPublicCourse);
router.get('/public/by-club', getPublicChannelsByClub);

// Retorno de Google (OAuth de Drive). Sin sesión: es una redirección del
// navegador; lo que autoriza es el `state` firmado que emitió el panel.
router.get('/drive/oauth/callback', driveOAuthCallback);

// ── Administración (Biblioteca Multimedia) ───────────────────────────────────
router.get('/admin/channel', authMiddleware, requireSiteAdmin, getAdminChannel);
router.post('/admin/channel', authMiddleware, requireSiteAdmin, createChannel);
router.delete('/admin/channel/:id', authMiddleware, requireSiteAdmin, deleteChannel);
router.patch('/admin/channel/:id', authMiddleware, requireSiteAdmin, patchChannel);
router.post('/admin/channel/:id/videos', authMiddleware, requireSiteAdmin, createVideoFicha);
router.post('/admin/channel/:id/reorder', authMiddleware, requireSiteAdmin, reorderVideos);
router.get('/admin/channel/:id/metrics', authMiddleware, requireSiteAdmin, adminMetrics);
router.patch('/admin/videos/:id', authMiddleware, requireSiteAdmin, patchVideoFicha);
router.post('/admin/videos/:id/frame', authMiddleware, requireSiteAdmin, extractVideoFrame);
router.get('/admin/videos/:id/comments', authMiddleware, requireSiteAdmin, adminComments);
router.patch('/admin/comments/:id', authMiddleware, requireSiteAdmin, moderateComment);

// ── Administración de canales, cursos y fuentes (v4.1423) ────────────────────
// Mismo candado: sesión + rol administrativo del sitio; el alcance (el sitio)
// lo decide el servidor en cada controlador, nunca un id que mande el panel.
router.get('/admin/channels', authMiddleware, requireSiteAdmin, listChannels);
router.get('/admin/clubs', authMiddleware, requireSiteAdmin, searchClubs);
router.get('/admin/drive/status', authMiddleware, requireSiteAdmin, driveStatus);
router.post('/admin/drive/oauth/start', authMiddleware, requireSiteAdmin, driveOAuthStart);
router.delete('/admin/drive/connection', authMiddleware, requireSiteAdmin, driveDisconnect);
router.get('/admin/channel/:id/full', authMiddleware, requireSiteAdmin, getChannelFull);
router.get('/admin/channel/:id/analytics', authMiddleware, requireSiteAdmin, channelAnalytics);
router.post('/admin/channel/:id/courses', authMiddleware, requireSiteAdmin, createCourse);
router.post('/admin/channel/:id/items', authMiddleware, requireSiteAdmin, addItems);
router.post('/admin/channel/:id/sources', authMiddleware, requireSiteAdmin, addSource);
router.post('/admin/channel/:id/order', authMiddleware, requireSiteAdmin, reorderContents);
router.post('/admin/channel/:id/verify', authMiddleware, requireSiteAdmin, verifyChannelItems);
// v4.1424 — cursos desde las subcarpetas de la Biblioteca y publicación por selección.
router.get('/admin/library-folders', authMiddleware, requireSiteAdmin, listLibraryFolders);
router.post('/admin/channel/:id/folder/detect', authMiddleware, requireSiteAdmin, detectFolderCourses);
router.post('/admin/channel/:id/folder/import', authMiddleware, requireSiteAdmin, importFolderCourses);
router.post('/admin/channel/:id/publish-courses', authMiddleware, requireSiteAdmin, publishCourses);
router.patch('/admin/courses/:id', authMiddleware, requireSiteAdmin, patchCourse);
router.patch('/admin/items/:id', authMiddleware, requireSiteAdmin, patchItem);
router.delete('/admin/items/:id', authMiddleware, requireSiteAdmin, removeItem);
router.patch('/admin/sources/:id', authMiddleware, requireSiteAdmin, patchSource);
router.delete('/admin/sources/:id', authMiddleware, requireSiteAdmin, removeSource);
router.post('/admin/sources/:id/sync', authMiddleware, requireSiteAdmin, syncSourceNow);

export default router;
