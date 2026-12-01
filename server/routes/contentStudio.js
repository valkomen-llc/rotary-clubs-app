import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import videoEditorRoutes from './videoEditor.js';
import {
    createVideoProject,
    getVideoProjects,
    connectSocialAccount,
    getSocialAccounts,
    schedulePost,
    getScheduledPosts,
    handleKieWebhook,
    syncProjectStatus,
    deleteVideoProject,
    getOAuthUrl,
    generatePost,
    downloadProxy
} from '../controllers/contentStudioController.js';
import {
    listReportCampaigns,
    getCampaignFacts,
    getCampaignUnifiedMediaHandler,
    createReportProject,
    getReportProject,
    updateReportScene,
    reorderReportScenes,
    synthesizeSceneVoice,
    previewVoiceSample,
    estimateCosts,
    startReportRender,
    syncReportRender,
    saveReportToLibrary,
    listReportProjects,
    deleteReportProject
} from '../controllers/videoReportController.js';
import {
    getOutroOptions,
    preflightOutro,
    summarizeOutroSpeech,
    createOutro,
    listOutros,
    getOutro,
    syncOutro,
    retryOutro,
    duplicateOutro,
    saveOutroToLibrary,
    renameOutro,
    getDefaultOutro,
    setDefaultOutro,
    clearDefaultOutro,
    deleteOutro,
    preflightImport,
    importOutro,
    remixOutro,
    listOutroMusic
} from '../controllers/outroController.js';
import {
    getReelOptions,
    preflightReel,
    createReel,
    listReels,
    getReel,
    syncReel,
    regenerateScene,
    updateScene,
    changeMusic,
    renderReel,
    saveReelToLibrary,
    deleteReel,
    handleRenderWebhook,
    getReelCopies,
    regenerateReelCopy,
    updateReelCopy,
    restoreReelCopy,
    toggleCopyFavorite,
    exportReel,
    getReelNarration,
    regenerateNarration,
    applyNarration,
    getNarrationProviders,
    previewNarrationVoice,
    generateNarrationScript,
    listReelLibrary,
    updateReelInfo,
    setReelOutro, removeReelOutro,
    duplicateReel,
    getReelUsage,
    cancelReel,
    retryReel,
    resumeReel,
    fallbackScene,
    approveSceneClip,
    approveSceneImage,
    regenerateSceneImage,
    replaceSceneImage,
    useOriginalSceneImage,
    continueAfterImageReview,
    restoreSceneImage,
    excludeScene,
    getActiveReels
} from '../controllers/reelController.js';
import { generateContainer, listContainers, generatePaymentBlock } from '../controllers/containerStudioController.js';
import {
    getCampaignPostOptions, composeCampaignPost, composeCampaignCarousel,
    startCampaignBackdrop, syncCampaignBackdrop,
} from '../controllers/campaignPostController.js';
import {
    listWaysCampaigns,
    recommendWaysAssets
} from '../controllers/waysToContributeController.js';
import {
    listCreativeProfiles, getCreativeProfile, saveCreativeProfile,
    activateCreativeProfile, deactivateCreativeProfiles,
} from '../controllers/creativeProfileController.js';
import {
    normalizeVideoReady,
    analyzeVideoReady,
    composeVideoReady,
    generateVideoReadyCopy,
    publishVideoReady
} from '../controllers/videoReadyController.js';
import { COPY_PROVIDERS, DEFAULT_COPY_PROVIDER, isProviderAvailable } from '../services/copywritingService.js';
import {
    getStudioFeatures,
    updateStudioFeatures,
    getAllClubsStudioFeatures,
    requireStudioTool,
    OUTRO_READ_TOOLS,
    REEL_REMOUNT_TOOLS
} from '../lib/contentStudioFeatures.js';

const router = express.Router();

// ── Control Central de Capacidades del Estudio de Contenido (v4.1134.0) ──
router.get('/features', authMiddleware, getStudioFeatures);
router.get('/features/all', authMiddleware, getAllClubsStudioFeatures);
router.put('/features', authMiddleware, updateStudioFeatures);

// ── Editor de Video Profesional (v4.1141.0) ──
router.use('/video-editor', videoEditorRoutes);

// ── Video Listo para Publicar ──
router.post('/video-ready/normalize', authMiddleware, normalizeVideoReady);
router.post('/video-ready/analyze', authMiddleware, analyzeVideoReady);
router.post('/video-ready/compose', authMiddleware, composeVideoReady);
router.post('/video-ready/copy', authMiddleware, generateVideoReadyCopy);
router.post('/video-ready/publish', authMiddleware, requireStudioTool('video'), publishVideoReady);

// Download Proxy
router.get('/download', downloadProxy);

// OAuth Redirection (Public for redirect, identity handled via state)
router.get('/oauth/:platform/authorize', getOAuthUrl);


// Webhook (Public for KIE.ai)
router.post('/webhook', handleKieWebhook);

// Webhook del proveedor de montaje del Creador de Reels (v4.663). Ruta propia
// porque el cuerpo lo manda un servicio distinto de KIE y no comparte la forma
// del payload: mezclarlos obligaría a adivinar de quién es cada aviso.
router.post('/reel-webhook', handleRenderWebhook);

// Content Generation
router.post('/generate-post', authMiddleware, requireStudioTool('post'), generatePost);

// ── Infografías de Campaña (v4.833) ──
// El preset «Maneras de Contribuir» del Generador de Publicaciones. Compone
// una pieza con el motor de Plantillas IA a partir de una campaña de
// contribución; el alcance lo decide el servidor con el clubId del token.
router.get('/campaign-post/options', authMiddleware, requireStudioTool('post'), getCampaignPostOptions);
router.post('/campaign-post/compose', authMiddleware, requireStudioTool('post'), composeCampaignPost);
// v4.836 — varias piezas de una vez. El copy se genera UNA sola vez y se
// reparte: cinco llamadas darían cinco voces para la misma campaña.
router.post('/campaign-post/carousel', authMiddleware, requireStudioTool('post'), composeCampaignCarousel);
// v4.840 — el LIENZO generado con KIE. Es el mismo motor y el mismo cliente que
// «Desde una foto» (`google/nano-banana-edit` vía `createKieImageTask`); lo que
// genera es el fondo, no el texto ni las cifras, que los sigue componiendo la
// plataforma. Asíncrono: se crea la tarea y el navegador sondea.
router.post('/campaign-post/backdrop', authMiddleware, requireStudioTool('post'), startCampaignBackdrop);
router.get('/campaign-post/backdrop/:taskId', authMiddleware, requireStudioTool('post'), syncCampaignBackdrop);

// ── «Maneras de Contribuir» en el Generador de Publicaciones (v4.967) ──
// El DÉCIMO tipo de publicación, no un módulo aparte: la generación sigue
// corriendo por `POST /generate-post`, con la campaña y el contexto adicional
// dentro de `config`. Estos dos endpoints sólo alimentan la pantalla.
// El alcance lo decide el servidor con el clubId del token (`campaignScope.js`).
router.get('/ways/campaigns', authMiddleware, listWaysCampaigns);
router.post('/ways/recommend', authMiddleware, recommendWaysAssets);

// ── Director Creativo IA (v4.838) ──
// Las piezas de referencia y el Design DNA que sale de ellas. El alcance lo
// decide el servidor con el clubId del token: un sitio ve los suyos y los de la
// plataforma, y sólo puede editar los suyos.
router.get('/creative-profiles', authMiddleware, listCreativeProfiles);
router.get('/creative-profiles/:id', authMiddleware, getCreativeProfile);
router.post('/creative-profiles', authMiddleware, saveCreativeProfile);
router.post('/creative-profiles/:id/activate', authMiddleware, activateCreativeProfile);
router.post('/creative-profiles/deactivate', authMiddleware, deactivateCreativeProfiles);

// Generación de textos de contenedores de la portada desde el Cerebro (RAG).
router.post('/generate-container', authMiddleware, generateContainer);
router.get('/containers', authMiddleware, listContainers);

// Generación de un bloque de pago (Aportes) desde una instrucción + Cerebro (Fase 3).
router.post('/generate-payment-block', authMiddleware, generatePaymentBlock);

// GET /api/content-studio/copy-providers — lista de motores de copy disponibles
// para el selector del frontend. Devuelve solo los configurados con API key.
router.get('/copy-providers', authMiddleware, (req, res) => {
    const providers = Object.values(COPY_PROVIDERS).map(p => ({
        id: p.id,
        label: p.label,
        defaultModel: p.defaultModel,
        vision: p.vision,
        available: isProviderAvailable(p.id),
        isDefault: p.id === DEFAULT_COPY_PROVIDER
    }));
    res.json({ providers, default: DEFAULT_COPY_PROVIDER });
});

// Projects (Creador de Video anterior — se conserva por los proyectos ya
// guardados y por ScheduledPost, que apunta a VideoProject. El módulo nuevo es
// /reels; ver la sección "Creador de Reels IA" en CLAUDE.md).
router.post('/projects', authMiddleware, requireStudioTool('video'), createVideoProject);
router.get('/projects', authMiddleware, requireStudioTool('library'), getVideoProjects);
router.get('/projects/:id/sync', authMiddleware, syncProjectStatus);
router.delete('/projects/:id', authMiddleware, deleteVideoProject);

// ── Creador de Reels IA (v4.663) ──
// Tres fotos → tres escenas image-to-video → montaje con música.
// El orden importa: las rutas fijas van antes que /reels/:id para que
// "options" no se lea como un id.
router.get('/reels/options', authMiddleware, getReelOptions);
// Voz en off (v4.1236): estado de los motores de voz (credencial, conexión,
// cuota, voces) y una muestra corta de la voz elegida. Literales: van antes
// de las paramétricas `/reels/:id/...`.
router.get('/reels/narration/providers', authMiddleware, getNarrationProviders);
router.post('/reels/narration/preview', authMiddleware, previewNarrationVoice);
router.get('/reels/library', authMiddleware, requireStudioTool('library'), listReelLibrary);
// Reels en curso: lo consume el aviso de recuperación del creador.
router.get('/reels/active', authMiddleware, getActiveReels);
router.post('/reels/preflight', authMiddleware, requireStudioTool('video'), preflightReel);
router.post('/reels', authMiddleware, requireStudioTool('video'), createReel);
router.get('/reels', authMiddleware, listReels);
router.get('/reels/:id', authMiddleware, getReel);
router.get('/reels/:id/sync', authMiddleware, syncReel);
// Volver a montar NO crea ni gasta créditos: basta cualquier herramienta de
// video (v4.1246). Crear un Reel (`POST /reels`) sigue exigiendo el Creador.
router.post('/reels/:id/render', authMiddleware, requireStudioTool(REEL_REMOUNT_TOOLS), renderReel);
router.post('/reels/:id/music', authMiddleware, changeMusic);
router.post('/reels/:id/library', authMiddleware, saveReelToLibrary);
router.patch('/reels/:id', authMiddleware, updateReelInfo);
// El outro del Reel (v4.1032): poner/ajustar y quitar. Sólo toca `config`; el
// montaje se relanza con POST /reels/:id/render, que no regenera escenas.
router.put('/reels/:id/outro', authMiddleware, setReelOutro);
router.delete('/reels/:id/outro', authMiddleware, removeReelOutro);
router.post('/reels/:id/duplicate', authMiddleware, duplicateReel);
// Auditoría del consumo por proveedor (v4.669).
router.get('/reels/:id/usage', authMiddleware, getReelUsage);
router.post('/reels/:id/cancel', authMiddleware, cancelReel);
router.post('/reels/:id/retry', authMiddleware, retryReel);
// «Continuar N escenas pendientes» (v4.1028): sólo lo que no tiene clip.
router.post('/reels/:id/resume', authMiddleware, resumeReel);

// Copies de publicación (v4.666). El orden importa: las rutas fijas van antes
// que las paramétricas de escena para que no se confundan.
router.get('/reels/:id/copies', authMiddleware, getReelCopies);
router.post('/reels/:id/copies/regenerate', authMiddleware, regenerateReelCopy);
router.patch('/reels/:id/copies', authMiddleware, updateReelCopy);
router.post('/reels/:id/copies/restore', authMiddleware, restoreReelCopy);
router.post('/reels/:id/copies/favorite', authMiddleware, toggleCopyFavorite);
router.get('/reels/:id/export', authMiddleware, exportReel);

// Narración IA (v4.667). Regenerar la voz NO vuelve a renderizar el video:
// sólo rehace la mezcla, que es lo que permite probar voces sin gastar
// créditos de video. Generar sólo el guion con IA (v4.1087) no gasta audio ni video.
router.get('/reels/:id/narration', authMiddleware, getReelNarration);
router.post('/reels/:id/narration/script', authMiddleware, generateNarrationScript);
router.post('/reels/:id/narration', authMiddleware, regenerateNarration);
// Aplicar una versión ya generada (borrador o historial): rehace la mezcla, no sintetiza.
router.post('/reels/:id/narration/:narrationId/apply', authMiddleware, applyNarration);
router.post('/reels/:id/scenes/:sceneId/regenerate', authMiddleware, regenerateScene);
// «Usar imagen con movimiento cinematográfico» para una escena: sin IA, sin créditos.
router.post('/reels/:id/scenes/:sceneId/fallback', authMiddleware, fallbackScene);
router.post('/reels/:id/scenes/:sceneId/approve', authMiddleware, requireStudioTool('video'), approveSceneClip);
// Revisión de las fotografías procesadas, ANTES de los créditos de video (v4.1404).
router.post('/reels/:id/images/continue', authMiddleware, requireStudioTool('video'), continueAfterImageReview);
router.post('/reels/:id/scenes/:sceneId/image/approve', authMiddleware, requireStudioTool('video'), approveSceneImage);
router.post('/reels/:id/scenes/:sceneId/image/regenerate', authMiddleware, requireStudioTool('video'), regenerateSceneImage);
router.post('/reels/:id/scenes/:sceneId/image/replace', authMiddleware, requireStudioTool('video'), replaceSceneImage);
router.post('/reels/:id/scenes/:sceneId/image/original', authMiddleware, requireStudioTool('video'), useOriginalSceneImage);
// v4.1407: recuperar una versión que pasó el control y excluir una escena del video.
router.post('/reels/:id/scenes/:sceneId/image/restore', authMiddleware, requireStudioTool('video'), restoreSceneImage);
router.post('/reels/:id/scenes/:sceneId/exclude', authMiddleware, requireStudioTool('video'), excludeScene);
router.patch('/reels/:id/scenes/:sceneId', authMiddleware, updateScene);
router.delete('/reels/:id', authMiddleware, deleteReel);

// ── Generador de Outro IA (v4.645; Motion Graphics y predeterminado: v4.1035) ──
// Cierres de ~5s desde una imagen fija. El orden importa: las rutas fijas van
// antes que /outros/:id para que "options" y "default" no se lean como un id
// (`check:routes`).
router.get('/outros/options', authMiddleware, requireStudioTool('outro'), getOutroOptions);
router.post('/outros/preflight', authMiddleware, requireStudioTool('outro'), preflightOutro);
router.post('/outros/speech/summary', authMiddleware, requireStudioTool('outro'), summarizeOutroSpeech);
// El outro predeterminado del SITIO: lo lee el Creador de Reels al abrirse.
// Modo MP4 importado (v4.1036): literales antes que /outros/:id
router.post('/outros/import/preflight', authMiddleware, requireStudioTool('outro'), preflightImport);
router.post('/outros/import', authMiddleware, requireStudioTool('outro'), importOutro);
router.get('/outros/music/library', authMiddleware, requireStudioTool('outro'), listOutroMusic);
// Las dos LECTURAS que usa el selector «Elegir outro» de los Reels y de la
// Biblioteca aceptan cualquier herramienta de video (v4.1241): usar un outro
// guardado no es generarlo. Todo lo que crea, edita o borra sigue en 'outro'.
router.get('/outros/default', authMiddleware, requireStudioTool(OUTRO_READ_TOOLS), getDefaultOutro);
router.put('/outros/default', authMiddleware, requireStudioTool('outro'), setDefaultOutro);
router.delete('/outros/default', authMiddleware, requireStudioTool('outro'), clearDefaultOutro);
router.post('/outros', authMiddleware, requireStudioTool('outro'), createOutro);
router.get('/outros', authMiddleware, requireStudioTool(OUTRO_READ_TOOLS), listOutros);
router.get('/outros/:id', authMiddleware, requireStudioTool('outro'), getOutro);
router.patch('/outros/:id', authMiddleware, requireStudioTool('outro'), renameOutro);
router.get('/outros/:id/sync', authMiddleware, requireStudioTool('outro'), syncOutro);
router.post('/outros/:id/retry', authMiddleware, requireStudioTool('outro'), retryOutro);
router.post('/outros/:id/duplicate', authMiddleware, requireStudioTool('outro'), duplicateOutro);
router.post('/outros/:id/remix', authMiddleware, requireStudioTool('outro'), remixOutro);
router.post('/outros/:id/library', authMiddleware, requireStudioTool('outro'), saveOutroToLibrary);
router.put('/outros/:id/default', authMiddleware, requireStudioTool('outro'), setDefaultOutro);
router.delete('/outros/:id', authMiddleware, requireStudioTool('outro'), deleteOutro);

// ── Video Informe IA (v4.1100) ──
router.get('/video-reports/campaigns', authMiddleware, listReportCampaigns);
router.get('/video-reports/campaigns/:campaignId/facts', authMiddleware, getCampaignFacts);
router.get('/video-reports/campaigns/:campaignId/media', authMiddleware, getCampaignUnifiedMediaHandler);
router.post('/video-reports/campaigns/:campaignId/media', authMiddleware, getCampaignUnifiedMediaHandler);
router.get('/video-reports/projects', authMiddleware, requireStudioTool('library'), listReportProjects);
router.post('/video-reports/projects', authMiddleware, requireStudioTool('video'), createReportProject);
router.get('/video-reports/projects/:id', authMiddleware, getReportProject);
router.delete('/video-reports/projects/:id', authMiddleware, deleteReportProject);
router.patch('/video-reports/projects/:id/scenes/:sceneId', authMiddleware, updateReportScene);
router.post('/video-reports/projects/:id/scenes/reorder', authMiddleware, reorderReportScenes);
router.post('/video-reports/projects/:id/scenes/:sceneId/voice', authMiddleware, synthesizeSceneVoice);
router.post('/video-reports/voice-preview', authMiddleware, previewVoiceSample);
router.get('/video-reports/projects/:id/estimate', authMiddleware, estimateCosts);
router.post('/video-reports/projects/:id/render', authMiddleware, requireStudioTool('video'), startReportRender);
router.get('/video-reports/projects/:id/sync', authMiddleware, syncReportRender);
router.post('/video-reports/projects/:id/library', authMiddleware, requireStudioTool('library'), saveReportToLibrary);

// Social Accounts
router.post('/accounts', authMiddleware, requireStudioTool('accounts'), connectSocialAccount);
router.get('/accounts', authMiddleware, requireStudioTool('accounts'), getSocialAccounts);

// Scheduling
router.post('/posts', authMiddleware, requireStudioTool('queue'), schedulePost);
router.get('/posts', authMiddleware, requireStudioTool('queue'), getScheduledPosts);

export default router;
