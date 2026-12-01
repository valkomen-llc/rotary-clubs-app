// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — controlador
// v4.663.0
//
// Convierte TRES fotografías de la Biblioteca en un Reel vertical de ~15 s con
// movimiento cinematográfico, transiciones y banda sonora.
//
// FLUJO (asíncrono a propósito):
//
//   1. POST /reels           → inspecciona las fotos, las analiza, arma la
//                              narrativa, crea UNA tarea de video POR ESCENA y
//                              lanza la música. Responde de inmediato.
//   2. GET  /reels/:id/sync  → el navegador pregunta cada pocos segundos. Este
//                              paso hace avanzar la máquina de estados:
//                              escenas → música → montaje → validación.
//   3. POST /reels/:id/library → el usuario aprueba y recién ahí aparece en la
//                              Biblioteca multimedia.
//
// Por qué asíncrono: cada clip tarda 1-3 minutos en KIE, el montaje otro tanto,
// y la función de la API corta a los 120 s (vercel.json). Esperar dentro del
// request garantizaría un timeout. El webhook es la segunda vía.
//
// UNA TAREA POR ESCENA es la corrección de fondo respecto del módulo anterior:
// `triggerVideoGeneration` mandaba las tres imágenes juntas a UNA llamada de
// `kling-2.6/image-to-video`, que recibe UNA imagen. Nunca hubo tres clips.
//
// REGLA DURABLE HEREDADA: el archivo que devuelve un modelo NO se postprocesa.
// El buffer de cada clip se sube a S3 tal cual llega. Las mediciones de calidad
// son LECTURA. Lo único que se declara aparte es el MONTAJE —qué clip va
// cuándo, cómo se encadenan, qué suena debajo—, que es edición, no retoque.
// ════════════════════════════════════════════════════════════════════

import { randomUUID } from 'crypto';
import db from '../lib/db.js';
import { ensureReelSchema } from '../lib/ensureReelSchema.js';
import { loadOutroProject, outroAssetFrom } from '../lib/outroAssets.js';
import {
    REEL_FORMATS, DEFAULT_FORMAT, DEFAULT_QUALITY_TIER, resolveTier,
    VIDEO_ENGINES, DEFAULT_ENGINE, isEngineAvailable,
    MOTION_STYLES, DEFAULT_MOTION_STYLE, AUTO_MOTION_STYLE,
    TRANSITIONS, DEFAULT_TRANSITION, AUTO_TRANSITION,
    MUSIC_STYLES, DEFAULT_MUSIC_STYLE, AUTO_MUSIC_STYLE,
    REEL_STATUSES, SCENE_STATUSES, SCENE_COUNT, TARGET_TOTAL_SEC, estimateRemainingSec, isEngineless,
    MOTION_INTENSITY, DEFAULT_MOTION_INTENSITY, resolveSceneIntensity,
    MIN_SCENE_SEC, MAX_SCENE_SEC, MAX_AUTO_RETRIES,
    distributeDurations, resolveEngine, buildScenePrompt, buildSceneNegativePrompt,
    resolveFallbackEngine, engineRequestDuration, summarizeGenerationLedger,
    buildReelTitle, computeProgress,
    SCENE_STRATEGIES, DEFAULT_SCENE_STRATEGY, isSceneStrategy, STRATEGY_LADDER,
    MAX_PAID_GENERATIONS, ABSOLUTE_PAID_CAP, MAX_TRANSIENT_RETRIES, transientBackoffSec,
    SCENE_FAILURE_CODES, failureCodeOf, classifyProviderFailure,
    assessSceneMotionRisk, planSceneRecovery, sceneIdempotencyKey,
    isUsableSceneStatus, isResumableReelStatus,
    ANIMATION_INTENSITIES, DEFAULT_ANIMATION_INTENSITY, resolveAnimationIntensity, resolveSceneAnimation,
    shiftIntensity, diagnoseScene, alternativeEngineId, cameraMoveFor, isCameraStrategy, autoStillFallbackEnabled, MOTION_INTENSITY as MOTION_LEVELS
} from '../lib/reelSpec.js';
import { ensureReelScenesFolder } from '../lib/submissionFolders.js';
import { directReel, analyzeImages } from '../lib/reelDirector.js';
import {
    REEL_PRESETS, DEFAULT_PRESET, MIN_SCENE_COUNT, MAX_SCENE_COUNT,
    resolvePreset, resolveSceneCount, targetTotalSecFor, narrativeRolesFor,
    presetCatalog, applyPresetDefaults
} from '../lib/reelPresets.js';
import {
    normalizeEmergencyContext, buildEmergencyBrief, defaultCampaignTitle,
    disasterCatalog, needCatalog, ctaCatalog,
    DEFAULT_DISASTER, DEFAULT_CTA, CTA_TYPES
} from '../lib/emergencySpec.js';
import { renderTextOverlay, renderClosingCard, defaultClosingCopy } from '../lib/reelTextOverlay.js';
import { generateSceneTexts, sceneTextWindows } from '../lib/reelSceneText.js';
import {
    probeMp4, inspectSourceImages, validateSceneFile, validateReelFile,
    checkSceneFidelity, summarizeFidelity, REEL_THRESHOLDS, FROZEN_LIFE_SCORE,
    judgeExpansionPeople
} from '../lib/reelQuality.js';
import {
    RENDER_PROVIDERS, activeRenderProvider, availableRenderProviders,
    renderChain, refreshFfmpegAvailability,
    buildEditSpec, submitRender, pollRender, fetchRenderBuffer
} from '../lib/reelRenderProviders.js';
import { normalizeOutroConfig, outroClipFor, outroView, outroSyncState, remountOutcome, OUTRO_TRANSITIONS, OUTRO_TRANSITION_SEC } from '../lib/reelOutro.js';
import { pickMontagePath, appendOutroToBase, baseRecord, baseMontageKey, fetchBufferWithTimeout, specWithoutOutro } from '../lib/reelOutroAppend.js';
import { extractFrames, extractDenseFrames, isFfmpegAvailable, checkFfmpegEnvironment, renderStillMotion, renderCardClip } from '../lib/reelFfmpeg.js';
import { QA_EVEN_FRAMES, QA_DENSE_SAMPLES, measureTemporalStability, evenStamps, pickPeakStamps, qaHeadline } from '../lib/reelVideoQa.js';
import {
    EXPANSION_PROVIDERS, DEFAULT_EXPANSION_PROVIDER, isExpansionProviderAvailable,
    EXPANSION_SETTINGS, PHOTO_TYPES,
    planExpansion, analyzeForExpansion, buildExpansionPrompt,
    startExpansion, pollExpansion, fetchExpandedImage,
    verifyExpansion, judgeExpansion
} from '../lib/canvasExpansion.js';
import { normalizePhoto } from '../lib/photoNormalize.js';
import {
    MUSIC_PROVIDERS, DEFAULT_MUSIC_PROVIDER, isMusicProviderAvailable, musicChain,
    startSoundtrack, pollSoundtrack, fetchAudioBuffer
} from '../lib/reelMusic.js';
import { createKieVideoTask, getKieVideoTask, fetchKieVideoBuffer } from '../services/kieService.js';
import {
    publicationTypes, interestAreas, resolveContext,
    DEFAULT_TYPE, DEFAULT_AREA
} from '../lib/publicationContext.js';
import {
    NARRATION_LANGUAGES, NARRATION_STYLES, NARRATION_GENDERS,
    TTS_PROVIDERS, DEFAULT_LANGUAGE as NARRATION_DEFAULT_LANGUAGE,
    DEFAULT_STYLE as NARRATION_DEFAULT_STYLE,
    isTtsAvailable, activeTtsProvider, availableTtsProviders,
    computeWordBudget, fitNarrationToDuration, describeTiming,
    NARRATION_TOLERANCE_SEC, generateScript,
    TtsError, TTS_ERRORS, asTtsError, FALLBACK_CODES, fallbackProviderFor,
    ttsModelFor, ttsProvidersStatus, previewVoice, autoFallbackEnabled,
    probeTtsProvider
} from '../lib/reelNarration.js';
import { measureAudioDuration } from '../lib/reelFfmpeg.js';
import {
    COPY_PLATFORMS, DEFAULT_PLATFORMS, CAMPAIGN_CATEGORIES, MARKETING_GOALS,
    generateReelCopy, regeneratePlatformCopy,
    copyToText, copyToCsv, copyToJson
} from '../lib/reelCopy.js';

import {
    recordUsage, usageReport, tokensOf,
    USAGE_PROVIDERS, USAGE_OPERATIONS, CREDIT_ESTIMATES, RATES
} from '../lib/reelUsage.js';
import {
    editRulesCatalog, normalizeEditRules, sanitizeEditInstructions, combineInstructions,
    overlaysToRemove, authorshipKept, buildCleanupOnlyPrompt, buildExpansionExtras,
    videoEditorNote, imageEditCacheKey, estimateImageProcessing, LEGACY_EDIT_RULES,
    MAX_EDIT_INSTRUCTIONS
} from '../lib/reelEditRules.js';
import {
    buildPipelineStages, isImageReviewPending, reviewSummary, sceneNeedsReview,
    imageStateOf, processedActionOf, sceneGatePassed
} from '../lib/reelPipeline.js';
import {
    PROTECT_SETTINGS, findPlacement, compositeProtected, compositeCleanup, changeInRects,
    consolidateOverlayBoxes, boxesToPixels, measurePreservation, enhancePhoto
} from '../lib/reelImageProtect.js';
import {
    IMAGE_PIPELINE_VERSION, IMAGE_STAGES, evaluateImageGate, planImageRetry, resolveRegenOperations,
    regenOperationsCatalog, originalCompliance, sceneImageBlocksAnimation
} from '../lib/reelImageGate.js';
import { detectOverlays, verifyOverlaysRemoved } from '../lib/reelOverlayVision.js';

export const REEL_MODULE_VERSION = '4.1418.0';

console.log(`[reelController] v${REEL_MODULE_VERSION} cargado — Creador de Reels IA: presets de pieza [${Object.keys(REEL_PRESETS).join(', ')}], ${MIN_SCENE_COUNT}-${MAX_SCENE_COUNT} fotos → una escena por foto, formato 9:16 o 16:9, reglas de edición con IA (adaptar, limpiar logotipos superpuestos, optimizar, instrucciones propias), pipeline de imagen por etapas (detección dedicada de superpuestos → limpieza LOCAL verificada → ampliación con la foto PROTEGIDA donde el modelo la puso → control de calidad independiente; reintentos por causa con tope de créditos; nada sin control se anima y nunca la original en silencio), revisión y aprobación de las fotos procesadas ANTES de los créditos de video, reutilización de fotos ya procesadas, ocho etapas con estado propio (motor ${DEFAULT_ENGINE}), dirección con visión y estructura narrativa, preservación estricta de personas con recuento corroborado, visión con respaldo por KIE y sin gastar créditos si no hay visión, «Living Moment Animation» (intensidades ${Object.keys(ANIMATION_INTENSITIES).join('/')}, «${DEFAULT_ANIMATION_INTENSITY}» de fábrica; plan de movimiento por foto; prompt maestro y negativo del cliente, integrado en Kling 2.6 y en su campo en Kling 2.1/2.5; movimiento interno OBLIGATORIO con la cámara compensada —traslación y escala—; control de calidad por criterio), regeneración por diagnóstico (${STRATEGY_LADDER.join(' → ')}; tope ${ABSOLUTE_PAID_CAP}; modelo alternativo ${alternativeEngineId() || 'no autorizado'}; SIN sustitución estática automática${autoStillFallbackEnabled() ? ' — ENCENDIDA por REEL_AUTO_STILL_FALLBACK' : ''}: «Animación pendiente de resolución»), fotografía normalizada (EXIF) antes de gastar, control de composición (una foto, derecha, sin collage ni franjas), escenas guardadas en la Biblioteca al nacer, control de datos en campañas de emergencia, texto en pantalla y cierre institucional, música generativa, voz en off con diagnóstico por proveedor [${availableTtsProviders().join(', ') || 'ninguno'}] y montaje con la cadena [${renderChain().join(' → ') || 'ninguno'}]; el outro se pega sobre el Reel ya montado (base) y, sin base, se remonta en dos pasos`);

// La disponibilidad real de FFmpeg se comprueba una vez al arrancar, sin
// bloquear la carga del módulo: hasta que responda, el registro lo da por
// disponible (es un binario que viaja con la aplicación).
refreshFfmpegAvailability()
    .then(ok => console.log(`[reelController] FFmpeg ${ok ? 'disponible' : 'NO disponible — el montaje usará un proveedor alojado'}`))
    .catch(() => { });

import { resolveTenantScope } from '../lib/contentStudioFeatures.js';

// ─── Utilidades ────────────────────────────────────────────────────────────

const scopeOf = (user) => {
    // Solo un administrador global de Club Platform (sin clubId ni districtId asignado) tiene alcance total
    if (user?.role === 'administrator' && !user?.clubId && !user?.districtId) return { all: true, clubId: null };
    return { all: false, clubId: user?.clubId || null, districtId: user?.districtId || null };
};

const scopeClause = async (user, startIndex = 1, req = null) => {
    if (req) {
        const tenantScope = await resolveTenantScope(req);
        if (tenantScope.isGlobal) return { sql: '', params: [], next: startIndex };
        return {
            sql: `"clubId" = ANY($${startIndex})`,
            params: [tenantScope.clubIds],
            next: startIndex + 1
        };
    }
    const scope = scopeOf(user);
    if (scope.all) return { sql: '', params: [], next: startIndex };
    if (scope.clubId && scope.districtId && scope.clubId !== scope.districtId) {
        return {
            sql: `("clubId" = $${startIndex} OR "clubId" = $${startIndex + 1})`,
            params: [scope.clubId, scope.districtId],
            next: startIndex + 2
        };
    }
    const effectiveId = scope.clubId || scope.districtId;
    if (effectiveId) return { sql: `"clubId" = $${startIndex}`, params: [effectiveId], next: startIndex + 1 };
    return { sql: `"clubId" = '__UNAUTHORIZED_TENANT__'`, params: [], next: startIndex };
};

const fetchProject = async (id, user, req = null) => {
    const { sql, params } = await scopeClause(user, 2, req);
    const where = sql ? `id = $1 AND ${sql}` : 'id = $1';
    const { rows } = await db.query(`SELECT * FROM "ReelProject" WHERE ${where}`, [id, ...params]);
    return rows[0] || null;
};

const fetchScenes = async (projectId) => {
    const { rows } = await db.query(
        'SELECT * FROM "ReelScene" WHERE "projectId" = $1 ORDER BY position ASC', [projectId]
    );
    return rows;
};

// Cliente S3 propio y perezoso, igual que en el Generador de Outros: el de
// lib/storage.js fija socketTimeout en 5 s, suficiente para una imagen pero
// corto para subir un MP4 de varios megas.
let _s3deps = null;
const getS3 = async () => {
    if (!_s3deps) {
        const aws = await import('@aws-sdk/client-s3');
        _s3deps = {
            s3: new aws.S3Client({
                region: process.env.AWS_REGION || 'us-east-1',
                credentials: {
                    accessKeyId: process.env.ROTARY_AWS_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID,
                    secretAccessKey: process.env.ROTARY_AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY
                },
                maxAttempts: 3
            }),
            PutObjectCommand: aws.PutObjectCommand
        };
    }
    return _s3deps;
};

const slugify = (text, fallback = 'reel') => {
    const s = String(text || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return s.slice(0, 60) || fallback;
};

const bucketName = () => process.env.AWS_BUCKET_NAME || 'rotary-platform-assets';

const publicUrlFor = (bucket, key) => {
    const encoded = key.split('/').map(encodeURIComponent).join('/');
    return `https://${bucket}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${encoded}`;
};

const uploadBuffer = async (buffer, key, contentType) => {
    const { s3, PutObjectCommand } = await getS3();
    const bucket = bucketName();
    await s3.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: buffer,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000'
    }));
    return { url: publicUrlFor(bucket, key), key, bucket };
};

const appendNote = async (projectId, note) => {
    if (!note) return;
    await db.query(
        `UPDATE "ReelProject" SET notes = notes || $2::jsonb, "updatedAt" = NOW() WHERE id = $1`,
        [projectId, JSON.stringify([note])]
    );
};

// ─── El ciclo de vida de una escena (v4.1028) ──────────────────────────────
//
// `lifecycle` es el REGISTRO de lo que le pasó a una escena: cada despacho con
// su estrategia, su versión de prompt, su tarea y sus créditos estimados; cada
// fallo técnico con su espera; cada respaldo; cada archivo que entró a la
// Biblioteca. Es lo único que contesta «¿por qué esta escena costó tres
// generaciones?» dentro de seis meses, y es de SÓLO AGREGAR: corregir es
// anotar otro evento. Nunca lanza — es auditoría y no puede costar el clip.
const LIFECYCLE_MAX_EVENTS = 40;
const touchLifecycle = async (sceneId, { event = null, strategyTried = null, transientRetries = null, asset = null, extra = null } = {}) => {
    try {
        const { rows } = await db.query('SELECT lifecycle FROM "ReelScene" WHERE id = $1', [sceneId]);
        const life = rows[0]?.lifecycle && typeof rows[0].lifecycle === 'object' ? rows[0].lifecycle : {};
        const next = { ...life };
        if (event) next.events = [...(Array.isArray(life.events) ? life.events : []), { at: new Date().toISOString(), ...event }].slice(-LIFECYCLE_MAX_EVENTS);
        if (strategyTried) next.strategiesTried = [...new Set([...(Array.isArray(life.strategiesTried) ? life.strategiesTried : []), strategyTried])];
        if (transientRetries != null) next.transientRetries = transientRetries;
        if (asset) next.assets = [...(Array.isArray(life.assets) ? life.assets : []), asset].slice(-20);
        if (extra && typeof extra === 'object') Object.assign(next, extra);
        await db.query('UPDATE "ReelScene" SET lifecycle = $2::jsonb WHERE id = $1', [sceneId, JSON.stringify(next)]);
        return next;
    } catch (e) {
        console.warn(`[REEL] escena ${sceneId}: no se pudo anotar el ciclo de vida: ${e.message}`);
        return null;
    }
};

// EL PROMPT DE ESCENA SE ARMA EN UN SOLO SITIO. Lo consumen la creación, la
// regeneración a mano y el relanzamiento con otra estrategia: con tres
// llamadas sueltas, el día que entre un parámetro nuevo una se queda sin él y
// el fallo es mudo (el clip sale igual, con otro prompt).
// `editorNote` (v4.1404): las instrucciones del usuario, recortadas para el
// modelo de video. Viaja en `analysis.editorNote` para que TODA llamada —el
// alta, la escalera de recuperación, la regeneración— la incluya sin tener
// que pasarla a mano por cada camino.
// Desde v4.1415 TODO prompt de escena se arma sobre el prompt MAESTRO del
// cliente (`mode`): también el de un Reel creado antes, al relanzarse. El
// movimiento de cámara del peldaño `camara` se alterna por posición.
// v4.1418: todo prompt de escena se arma con «Living Moment» (`mode`), con el
// plan de movimiento de la foto, las correcciones del diagnóstico y las
// instrucciones que la persona escribió al regenerar ESA escena.
const composeScenePrompt = ({ style, durationSec, analysis, musicStyle, intensity, strictPeople, strategy = DEFAULT_SCENE_STRATEGY, editorNote = null, mode = null, position = 0, corrections = null }) =>
    buildScenePrompt({
        style, durationSec, analysis, withAudio: false, musicStyle, intensity, strictPeople,
        strategy: isSceneStrategy(strategy) ? strategy : DEFAULT_SCENE_STRATEGY,
        editorNote: editorNote || analysis?.editorNote || null,
        mode: mode || 'living',
        cameraMove: cameraMoveFor(position),
        corrections: corrections || analysis?.lastCorrections || null,
        sceneNote: analysis?.sceneNote || null
    });

// ¿Esta escena tiene un clip que el montaje puede usar? Es el ÚNICO criterio
// de «no se vuelve a generar ni a cobrar»: lo comparten el avance, el botón
// «Continuar», el montaje y la ficha.
const hasUsableClip = (scene) => Boolean(scene?.videoUrl) && isUsableSceneStatus(scene?.status);

// ─── La escena entra a la Biblioteca al NACER (v4.1028) ────────────────────
//
// Cada clip válido se guarda como fila de `Media` en cuanto existe — no cuando
// el Reel termina, no cuando alguien lo aprueba— en la carpeta
// «Solicitudes de contenido › [solicitud] › Reels › [Reel vN] › Escenas»
// (o «Reels › [Reel] › Escenas» para el Estudio de Contenido). Es lo que
// hace que un fallo del montaje, o del proveedor en la escena siguiente, no
// pueda perder un clip que ya se pagó: el archivo ya es un recurso de la
// Biblioteca, con su relación a la solicitud, al Reel, a la foto original, a
// la escena, al modelo y a la versión del prompt.
//
// NUNCA se borra un asset porque el padre haya fallado, y NUNCA lanza: es la
// mitad de auditoría de una operación cuya otra mitad —el clip en S3— ya
// ocurrió. Idempotente por `s3Key`: dos vueltas que ingieran la misma escena
// no crean dos filas.
const saveSceneToLibrary = async (scene, project = null) => {
    try {
        if (!scene?.videoUrl || !scene?.s3Key) return null;
        const { rows: dup } = await db.query('SELECT id FROM "Media" WHERE "s3Key" = $1 LIMIT 1', [scene.s3Key]);
        if (dup[0]) {
            if (scene.mediaId !== dup[0].id) {
                await db.query('UPDATE "ReelScene" SET "mediaId" = $2 WHERE id = $1', [scene.id, dup[0].id]);
            }
            return dup[0];
        }

        let proj = project;
        if (!proj) {
            const { rows } = await db.query('SELECT id, title, "clubId", "organizationName", config, version FROM "ReelProject" WHERE id = $1', [scene.projectId]);
            proj = rows[0] || {};
        }
        const origin = proj.config?.origin || {};
        const folder = await ensureReelScenesFolder({
            clubId: proj.clubId || null,
            reelProjectId: proj.id || scene.projectId,
            reelTitle: proj.title || '',
            versionNumber: origin.versionNumber || proj.version || null,
            submissionId: origin.submissionId || null,
            campaignId: origin.campaignId || null,
            createdBy: null
        });

        let sourceLabel = proj.organizationName || null;
        if (proj.clubId) {
            try {
                const { rows } = await db.query('SELECT name FROM "Club" WHERE id = $1', [proj.clubId]);
                if (rows[0]?.name) sourceLabel = rows[0].name;
            } catch { /* se queda con el nombre escrito */ }
        }

        const strategy = isSceneStrategy(scene.strategy) ? scene.strategy : DEFAULT_SCENE_STRATEGY;
        const promptVersion = Number(scene.promptVersion) || 1;
        const filename = `${slugify(proj.title || 'reel')}-escena-${scene.position + 1}-v${promptVersion}${scene.status === 'fallback_ready' ? '-foto-en-movimiento' : ''}.mp4`;
        const { rows: media } = await db.query(
            `INSERT INTO "Media" (id, filename, url, type, size, bucket, region, "clubId", "s3Key",
                                  "sourceType", "sourceId", "sourceLabel", "thumbUrl", "folderId", "createdAt")
             VALUES (gen_random_uuid(), $1, $2, 'video', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
             RETURNING *`,
            [
                filename, scene.videoUrl, Number(scene.sizeBytes || 0),
                bucketName(), process.env.AWS_REGION || 'us-east-1',
                proj.clubId || null, scene.s3Key,
                proj.clubId ? 'club' : 'platform', proj.clubId || null, sourceLabel,
                scene.posterUrl || null,
                folder.ok ? folder.folder.id : null
            ]
        );
        await db.query('UPDATE "ReelScene" SET "mediaId" = $2 WHERE id = $1', [scene.id, media[0].id]);
        await touchLifecycle(scene.id, {
            asset: {
                mediaId: media[0].id, url: scene.videoUrl, s3Key: scene.s3Key,
                promptVersion, strategy, engine: scene.engine || null, model: scene.engineModel || null,
                folderId: folder.ok ? folder.folder.id : null, folderPath: folder.ok ? folder.path : null,
                sourceImageUrl: scene.sourceImageUrl || null, sourceMediaId: scene.sourceMediaId || null,
                submissionId: origin.submissionId || null, reelProjectId: proj.id || scene.projectId,
                versionNumber: origin.versionNumber || proj.version || null,
                at: new Date().toISOString()
            },
            event: { type: 'library', mediaId: media[0].id, folder: folder.ok ? folder.path : `sin carpeta (${folder.reason || 'motivo desconocido'})` }
        });
        if (!folder.ok) {
            console.warn(`[REEL] escena ${scene.id}: guardada en la raíz de la Biblioteca — ${folder.detalle || folder.reason}`);
        }
        return media[0];
    } catch (e) {
        console.warn(`[REEL] escena ${scene?.id}: no se pudo guardar en la Biblioteca: ${e.message}`);
        return null;
    }
};

// ─── DTOs ──────────────────────────────────────────────────────────────────

const sceneToDto = (row) => ({
    id: row.id,
    projectId: row.projectId,
    position: row.position,
    sourceIndex: row.sourceIndex,
    sourceImageUrl: row.sourceImageUrl,
    sourceMediaId: row.sourceMediaId,
    sourceReport: row.sourceReport,
    // La imagen que realmente se anima. Se expone junto a la original para que
    // la pantalla pueda mostrar las dos y el usuario vea qué se generó.
    expandedImageUrl: row.expandedImageUrl,
    animationSourceUrl: row.expandedImageUrl || row.sourceImageUrl,
    // ── La foto en la revisión (v4.1404) ──
    //
    // Resuelto acá y no en la pantalla: qué le pasó a la imagen (intacta,
    // procesada, reutilizada, fallida, original elegida), si alguien tiene que
    // mirarla y si ya se aprobó. `editInstructions` son las propias de esta
    // foto, si las hubo.
    normalizedImageUrl: row.normalizedImageUrl || null,
    imageState: imageStateOf(row),
    imageAction: processedActionOf(row.expansionReport),
    imageNeedsReview: sceneNeedsReview(row),
    imageApproved: row.expansionReport?.review?.approved === true,
    editInstructions: row.sourceReport?.edit?.instructions || null,
    // ── Las etapas y el control de calidad de la foto (v4.1407) ──
    imageStage: row.status === 'expanding'
        ? (row.expansionReport?.stage || 'analyzing')
        : (row.expansionReport?.review?.approved === true && sceneGatePassed(row) ? 'approved' : (row.expansionReport?.stage || (sceneNeedsReview(row) ? 'ready' : 'untouched'))),
    imageStageLabel: IMAGE_STAGES[row.status === 'expanding' ? (row.expansionReport?.stage || 'analyzing')
        : (row.expansionReport?.review?.approved === true && sceneGatePassed(row) ? 'approved' : (row.expansionReport?.stage || (sceneNeedsReview(row) ? 'ready' : 'untouched')))]?.label || null,
    imageGatePassed: sceneGatePassed(row),
    candidateImageUrl: row.expansionReport?.candidateUrl || null,
    expansionProvider: row.expansionProvider,
    expansionReport: row.expansionReport,
    expansionAttempts: row.expansionAttempts,
    style: row.style,
    styleLabel: MOTION_STYLES[row.style]?.label || row.style,
    transitionOut: row.transitionOut,
    transitionLabel: TRANSITIONS[row.transitionOut]?.label || row.transitionOut,
    prompt: row.prompt,
    analysis: row.analysis,
    note: row.note,
    durationSec: row.durationSec != null ? Number(row.durationSec) : null,
    generatedDurationSec: row.generatedDurationSec != null ? Number(row.generatedDurationSec) : null,
    engine: row.engine,
    engineLabel: VIDEO_ENGINES[row.engine]?.label || row.engine,
    status: row.status,
    statusLabel: SCENE_STATUSES[row.status]?.label || row.status,
    statusDetail: row.statusDetail,
    attempts: row.attempts,
    videoUrl: row.videoUrl,
    posterUrl: row.posterUrl,
    width: row.width,
    height: row.height,
    bitrateKbps: row.bitrateKbps,
    sizeBytes: row.sizeBytes != null ? Number(row.sizeBytes) : null,
    quality: row.quality,
    fidelity: row.fidelity,
    frames: row.frames || [],
    creditsEstimated: row.creditsEstimated,
    // ── El ciclo de vida (v4.1028) ──
    //
    // Estrategia, versión del prompt, código de fallo y qué se haría con la
    // escena si se continuara. `recovery` sólo se calcula cuando NO hay clip
    // utilizable: para una escena lista la única respuesta es «no se toca».
    strategy: isSceneStrategy(row.strategy) ? row.strategy : (row.status === 'fallback_ready' ? 'fotografico' : DEFAULT_SCENE_STRATEGY),
    strategyLabel: SCENE_STRATEGIES[isSceneStrategy(row.strategy) ? row.strategy : (row.status === 'fallback_ready' ? 'fotografico' : DEFAULT_SCENE_STRATEGY)]?.label || null,
    promptVersion: Number(row.promptVersion) || 1,
    errorCode: row.errorCode || null,
    errorLabel: row.errorCode ? (SCENE_FAILURE_CODES[row.errorCode]?.label || row.errorCode) : null,
    errorKind: row.errorCode ? (SCENE_FAILURE_CODES[row.errorCode]?.kind || null) : null,
    nextAttemptAt: row.nextAttemptAt || null,
    mediaId: row.mediaId || null,
    lifecycle: row.lifecycle && typeof row.lifecycle === 'object' ? row.lifecycle : {},
    usable: hasUsableClip(row),
    fallback: row.status === 'fallback_ready',
    paidGenerations: Number(row.attempts) || 0,
    recovery: hasUsableClip(row) ? null : planSceneRecovery(row, { now: new Date() }),
    // ── Fidelidad visual y animación (v4.1415) ──
    //
    // El control de calidad por criterio, por qué la escena entró por su
    // peldaño y qué recomendó el análisis. Sin control no se inventa uno:
    // `qa` queda `null` y la ficha dice «sin comprobar».
    qa: row.fidelity?.qa || null,
    qaHeadline: qaHeadline(row.fidelity?.qa),
    startStrategy: row.analysis?.startStrategy || null,
    // «Living Moment» (v4.1418): qué se planificó y con qué intensidad, para
    // la ficha de revisión. Nada se inventa: sin plan, `null`.
    animation: {
        intensity: row.analysis?.resolvedIntensity || null,
        intensityLabel: MOTION_LEVELS[row.analysis?.resolvedIntensity]?.label || null,
        complexity: row.analysis?.animation?.complexity || null,
        reason: row.analysis?.animation?.reason || row.analysis?.intensityReason || null,
        plannedMotion: row.analysis?.motionPlan || null,
        activity: row.analysis?.activity || null,
        sceneNote: row.analysis?.sceneNote || null,
        lastDiagnosis: row.lifecycle?.lastDiagnosis || null,
        model: row.engineModel || null,
        // El último clip rechazado de una escena pendiente: se ve para la
        // revisión humana, nunca entra al montaje.
        rejectedClipUrl: !row.videoUrl ? (row.lifecycle?.rejectedClipUrl || null) : null
    },
    preflight: row.analysis?.preflight
        ? { level: row.analysis.preflight.level, recommendedMode: row.analysis.preflight.recommendedMode || null, reasons: row.analysis.preflight.reasons || [] }
        : null,
    cameraOnlyByDesign: isCameraStrategy(row.strategy) || row.status === 'fallback_ready',
    approvedAt: row.lifecycle?.clipApprovedAt || null
});

const projectToDto = (row, scenes = [], copies = [], narration = null) => {
    const sceneDtos = scenes.map(sceneToDto);
    const scenesReady = sceneDtos.filter(s => SCENE_STATUSES[s.status]?.terminal).length;
    const scenesUsable = sceneDtos.filter(s => s.usable).length;
    const scenesFallback = sceneDtos.filter(s => s.fallback).length;
    return {
        id: row.id,
        title: row.title,
        description: row.description || null,
        tags: row.tags || [],
        clubId: row.clubId,
        organizationName: row.organizationName,
        // Quién lo creó: la Biblioteca lo muestra en la ficha y es lo que
        // permite saber a quién preguntarle por una pieza publicada.
        userId: row.userId,
        userEmail: row.userEmail,
        format: row.format,
        formatLabel: REEL_FORMATS[row.format]?.label || row.format,
        qualityTier: row.qualityTier,
        qualityLabel: resolveTier(row.format, row.qualityTier).label,
        publicationType: row.publicationType,
        interestArea: row.interestArea,
        context: resolveContext({ type: row.publicationType, interestArea: row.interestArea }),
        motionStyle: row.motionStyle,
        transition: row.transition,
        musicStyle: row.musicStyle,
        musicStyleLabel: MUSIC_STYLES[row.direction?.musicStyle || row.musicStyle]?.label || null,
        config: row.config,
        engine: row.engine,
        engineLabel: VIDEO_ENGINES[row.engine]?.label || row.engine,
        engineModel: row.engineModel,
        analysis: row.analysis,
        direction: row.direction,
        musicProvider: row.musicProvider,
        musicUrl: row.musicUrl,
        musicPrompt: row.musicPrompt,
        // El outro, RESUELTO (v4.1032): duración, medidas, relación de aspecto,
        // audio y transición. La pantalla pinta; no decide.
        outro: outroView(row.config?.outro),
        // Con qué outro se montó el video que hay AHORA (del spec guardado), o
        // `null` si se montó sin él. Es lo que permite decir «el video final
        // todavía no refleja este cambio» sin adivinarlo en la pantalla.
        outroRendered: row.renderSpec?.outro?.src ? { src: row.renderSpec.outro.src } : null,
        // ⚠️ SI EL ARCHIVO PUBLICABLE REFLEJA EL OUTRO CONFIGURADO (v4.1047).
        // Viaja RESUELTO: la pantalla pinta el aviso y bloquea Publicar con lo
        // que diga esto, no con un criterio propio. Con la comparación escrita
        // también en el navegador, la ficha diría «al día» y a Meta saldría el
        // montaje anterior — que es el defecto que se reportó.
        outroSync: outroSyncState({
            outro: row.config?.outro,
            renderSpec: row.renderSpec,
            hasMaster: Boolean(row.videoUrl),
            // ⚠️ Qué lleva el ARCHIVO, no qué se pidió montar (v4.1049): el
            // sello que la ingesta escribió junto al `videoUrl` y la duración
            // MEDIDA de ese archivo. Sin ellos, un montaje fallido dejaba la
            // ficha diciendo «el video montado lleva este outro» sobre el
            // máster anterior.
            master: row.config?.master,
            masterDurationSec: row.durationSec
        }),
        outroOptions: {
            transitions: Object.values(OUTRO_TRANSITIONS).map(t => ({ id: t.id, label: t.label, description: t.description, isDefault: Boolean(t.isDefault) })),
            transitionSec: OUTRO_TRANSITION_SEC
        },
        renderProvider: row.renderProvider,
        renderProviderLabel: RENDER_PROVIDERS[row.renderProvider]?.label || row.renderProvider,
        status: row.status,
        statusLabel: REEL_STATUSES[row.status]?.label || row.status,
        statusDetail: row.statusDetail,
        // El progreso se calcula con la misma función en los dos lados, para
        // que la barra no diga una cosa y la ficha otra.
        progress: computeProgress(row.status, { scenesReady, scenesTotal: sceneDtos.length || SCENE_COUNT }),
        // Segundos que faltan, aproximadamente. `null` en los estados
        // terminales. Es una estimación por etapas y así se nombra en la
        // interfaz: la cola del proveedor no la controlamos.
        etaSec: estimateRemainingSec(row.status, { scenesReady, scenesTotal: sceneDtos.length || SCENE_COUNT }),
        cancellable: !REEL_STATUSES[row.status]?.terminal,
        // «Reintentar»/«Continuar» se ofrece sobre todo estado terminal que no
        // sea un Reel entregado: error, cancelado e INCOMPLETO (v4.1028).
        retryable: isResumableReelStatus(row.status),
        resumable: isResumableReelStatus(row.status),
        // Cuántas escenas tienen clip utilizable y cuántas faltan. Es el
        // «REEL EN PROCESO 3/5 escenas listas» del pedido, resuelto acá y no
        // deducido en la pantalla.
        scenesUsable,
        scenesPending: sceneDtos.length - scenesUsable,
        scenesFallback,
        // ── Telemetría de consumo (v4.1028) ──
        //
        // Medidor PROPIO: generaciones pagadas lanzadas (una por reclamo de
        // despacho), escenas resueltas sin IA y los créditos estimados. NO es
        // el saldo del proveedor ni un precio: KIE no devuelve el costo de una
        // tarea y acá no se inventa.
        costSummary: {
            paidGenerations: sceneDtos.reduce((n, s) => n + (Number(s.paidGenerations) || 0), 0),
            fallbackScenes: scenesFallback,
            creditsEstimated: Number(row.creditsEstimated) || 0,
            perScene: sceneDtos.map(s => ({
                sceneId: s.id, position: s.position, paidGenerations: s.paidGenerations,
                strategy: s.strategy, strategiesTried: s.lifecycle?.strategiesTried || [],
                creditsEstimated: Number(s.creditsEstimated) || 0, fallback: s.fallback
            })),
            // ── Estimado / lanzado / real, SEPARADOS (v4.1030) ──
            //
            // `estimatedInitial` es lo que se dijo antes de generar (una
            // generación por escena); `launched` es lo que de verdad se
            // lanzó, con cada reintento y regeneración NOMBRADOS por clase;
            // `actualCredits` es null porque el proveedor no devuelve el
            // costo de una tarea y acá no se inventa.
            ledger: summarizeGenerationLedger(scenes),
            note: 'Medidor propio por escena: créditos estimados por generación lanzada. No es el saldo real del proveedor ni un precio.'
        },
        attempts: row.attempts,
        notes: row.notes || [],
        videoUrl: row.videoUrl,
        posterUrl: row.posterUrl,
        durationSec: row.durationSec != null ? Number(row.durationSec) : null,
        width: row.width,
        height: row.height,
        bitrateKbps: row.bitrateKbps,
        sizeBytes: row.sizeBytes != null ? Number(row.sizeBytes) : null,
        hasAudio: row.hasAudio,
        quality: row.quality,
        fidelitySummary: summarizeFidelity(sceneDtos),
        creditsEstimated: row.creditsEstimated,
        processingMs: row.processingMs,
        mediaId: row.mediaId,
        savedToLibraryAt: row.savedToLibraryAt || null,
        parentId: row.parentId,
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        scenes: sceneDtos,
        // ── Las ocho etapas y la revisión de fotos (v4.1404) ──
        pipeline: buildPipelineStages(row, scenes),
        imageReview: {
            enabled: Boolean(row.config?.imageReview?.enabled),
            pending: isImageReviewPending(row.config),
            approvedAt: row.config?.imageReview?.approvedAt || null,
            approvedBy: row.config?.imageReview?.approvedBy || null,
            skipped: row.config?.imageReview?.skipped || null,
            summary: reviewSummary(scenes)
        },
        editRules: row.config?.editRules || null,
        editInstructions: row.config?.editInstructions || null,
        // Fidelidad visual y animación (v4.1415). Un Reel anterior no la
        // guardó: se dice `null`, no se inventa el modo que tenía.
        fidelity: {
            animationIntensity: row.config?.animationIntensity || null,
            animationIntensityLabel: ANIMATION_INTENSITIES[resolveAnimationIntensity(row.config?.animationIntensity, row.config?.animationMode)]?.label || null,
            autoControl: row.config?.autoControl !== false,
            smartRegeneration: row.config?.smartRegeneration !== false
        },
        copies: copies.map(copyRowToDto),
        narration: narration ? narrationToDto(narration) : null
    };
};

const respondProject = async (res, row, status = 200, extra = null) => {
    const [scenes, copies, narration] = await Promise.all([
        fetchScenes(row.id), fetchCopies(row.id), fetchNarration(row.id)
    ]);
    // `extra` son campos de la OPERACIÓN, no de la ficha —hoy el desenlace de
    // un remontaje—. Van al lado del DTO y no dentro: el DTO describe el Reel
    // y tiene que seguir significando lo mismo venga de donde venga.
    res.status(status).json({ ...projectToDto(row, scenes, copies, narration), ...(extra || {}) });
};

// ─── Consumo de créditos ───────────────────────────────────────────────────
//
// Medidor PROPIO, no el saldo real de KIE: la pasarela no expone el balance de
// forma estable. Sirve para ver el gasto del mes y frenar antes de dispararlo
// (REEL_MONTHLY_CREDIT_LIMIT). No presentarlo como el saldo del proveedor.
const monthlyLimit = () => {
    const raw = Number(process.env.REEL_MONTHLY_CREDIT_LIMIT);
    return Number.isFinite(raw) && raw > 0 ? raw : null;
};

const creditUsage = async (user, req = null) => {
    const { sql, params } = await scopeClause(user, 1, req);
    const where = [`"createdAt" >= date_trunc('month', CURRENT_DATE)`];
    if (sql) where.push(sql);
    const { rows } = await db.query(
        `SELECT COALESCE(SUM("creditsEstimated"), 0)::int AS spent, COUNT(*)::int AS generations
         FROM "ReelProject" WHERE ${where.join(' AND ')}`,
        params
    );
    const limit = monthlyLimit();
    const spent = rows[0]?.spent || 0;
    return {
        spent,
        generations: rows[0]?.generations || 0,
        limit,
        remaining: limit ? Math.max(0, limit - spent) : null,
        exceeded: Boolean(limit && spent >= limit)
    };
};

// ─── Catálogo para la UI ───────────────────────────────────────────────────

export const getReelOptions = async (req, res) => {
    try {
        await ensureReelSchema();
        const usage = await creditUsage(req.user);
        const renderProvider = activeRenderProvider();

        res.json({
            formats: Object.values(REEL_FORMATS).map(f => ({
                id: f.id, label: f.label, master: f.master,
                isDefault: Boolean(f.isDefault),
                tiers: Object.values(f.tiers)
            })),
            defaultFormat: DEFAULT_FORMAT,
            defaultQualityTier: DEFAULT_QUALITY_TIER,

            engines: Object.values(VIDEO_ENGINES).map(e => ({
                id: e.id, label: e.label, provider: e.provider,
                durations: e.durations, nativeAudio: e.nativeAudio,
                fidelity: e.fidelity, creditEstimate: e.creditEstimate,
                available: isEngineAvailable(e.id),
                isDefault: e.id === DEFAULT_ENGINE,
                note: e.note
            })),
            defaultEngine: DEFAULT_ENGINE,

            motionStyles: Object.entries(MOTION_STYLES).map(([id, s]) => ({
                id, label: s.label, description: s.description, intensity: s.intensity
            })),
            defaultMotionStyle: AUTO_MOTION_STYLE,
            // Intensidad del movimiento: cuánta actividad se le pide al motor.
            // ── Fidelidad visual y animación (v4.1415) ──
            // v4.1418: intensidades de «Living Moment» (el nombre del campo se
            // conserva para la pantalla).
            animationIntensities: Object.values(ANIMATION_INTENSITIES)
                .sort((a, b) => a.order - b.order)
                .map(m => ({ id: m.id, label: m.label, badge: m.badge || null, description: m.description, recommended: Boolean(m.recommended) })),
            defaultAnimationIntensity: DEFAULT_ANIMATION_INTENSITY,
            fidelityPolicy: {
                // Lo que el motor de video PUEDE y NO PUEDE hacer, auditado
                // contra la documentación del proveedor: la UI lo dice tal cual.
                autoStillFallback: autoStillFallbackEnabled(),
                ladder: STRATEGY_LADDER.map(id => ({ id, label: SCENE_STRATEGIES[id].label, paid: SCENE_STRATEGIES[id].paid })),
                maxPaidGenerations: ABSOLUTE_PAID_CAP,
                // El modelo alternativo del último intento, si está autorizado.
                alternativeEngine: (() => { const id = alternativeEngineId(); return id && isEngineAvailable(id) ? { id, label: VIDEO_ENGINES[id]?.label || id } : null; })()
            },
            motionIntensities: Object.values(MOTION_INTENSITY).map(i => ({
                id: i.id, label: i.label, description: i.description,
                isDefault: i.id === DEFAULT_MOTION_INTENSITY
            })),
            defaultMotionIntensity: DEFAULT_MOTION_INTENSITY,

            transitions: Object.entries(TRANSITIONS).map(([id, t]) => ({
                id, label: t.label, description: t.description, overlap: t.overlap
            })),
            defaultTransition: AUTO_TRANSITION,

            musicStyles: Object.entries(MUSIC_STYLES).map(([id, m]) => ({
                id, label: m.label, mood: m.mood, bpm: m.bpm
            })),
            defaultMusicStyle: AUTO_MUSIC_STYLE,
            musicProviders: Object.values(MUSIC_PROVIDERS).map(p => ({
                id: p.id, label: p.label, note: p.note,
                // La licencia se expone: quien cambie el proveedor desde el
                // panel tiene que saber qué está aceptando para una pieza que
                // se publica en YouTube.
                licensing: p.licensing,
                licensingNote: p.licensingNote,
                mode: p.mode,
                available: isMusicProviderAvailable(p.id),
                isDefault: p.id === DEFAULT_MUSIC_PROVIDER
            })),
            musicChain: musicChain(),

            // El montaje es lo único que puede faltar por completo. La UI lo
            // dice de frente en vez de dejar al usuario descubrirlo al final.
            render: {
                provider: renderProvider,
                providerLabel: RENDER_PROVIDERS[renderProvider]?.label || null,
                available: Boolean(renderProvider),
                candidates: Object.values(RENDER_PROVIDERS).map(p => ({
                    id: p.id, label: p.label, note: p.note,
                    available: availableRenderProviders().includes(p.id),
                    envKey: p.envKey
                })),
                unavailableReason: renderProvider ? null
                    : 'Sin proveedor de montaje configurado, las escenas se generan y quedan descargables por separado, pero no se unen en un solo Reel.'
            },

            // Expansión Inteligente: qué proveedor hay y con qué ajustes. Se
            // expone entero para que el panel pueda mostrarlo sin adivinar.
            expansion: (() => {
                const settings = EXPANSION_SETTINGS();
                return {
                    available: isExpansionProviderAvailable(settings.provider),
                    provider: settings.provider,
                    providerLabel: EXPANSION_PROVIDERS[settings.provider]?.label || null,
                    providers: Object.values(EXPANSION_PROVIDERS).map(p => ({
                        id: p.id, label: p.label, note: p.note,
                        preservation: p.preservation,
                        available: isExpansionProviderAvailable(p.id),
                        isDefault: p.id === DEFAULT_EXPANSION_PROVIDER
                    })),
                    photoTypes: Object.entries(PHOTO_TYPES).map(([id, t]) => ({ id, label: t.label })),
                    settings,
                    // Se nombra lo que hace y lo que NO: sin composite del
                    // original no hay 100% garantizado, hay un porcentaje
                    // medido. Prometer lo primero sería mentir.
                    note: 'Las fotos que no están en el formato del Reel se adaptan generando el lienzo que falta, sin recortar. La conservación del original se mide sobre su propia región y se rehace la adaptación si no llega al umbral.'
                };
            })(),

            // Contexto estratégico, compartido con el Generador de Publicaciones.
            context: {
                types: publicationTypes(),
                areas: interestAreas(),
                defaultType: DEFAULT_TYPE,
                defaultArea: DEFAULT_AREA
            },

            // Narración IA.
            narration: {
                available: Boolean(activeTtsProvider()),
                provider: activeTtsProvider(),
                providers: Object.values(TTS_PROVIDERS).map(p => ({
                    id: p.id, label: p.label, note: p.note,
                    accentControl: p.accentControl,
                    available: isTtsAvailable(p.id),
                    isDefault: p.id === activeTtsProvider()
                })),
                languages: Object.entries(NARRATION_LANGUAGES).map(([id, l]) => ({
                    id, label: l.label, wordsPerSecond: l.wordsPerSecond,
                    isDefault: id === NARRATION_DEFAULT_LANGUAGE
                })),
                styles: Object.entries(NARRATION_STYLES).map(([id, st]) => ({
                    id, label: st.label, pace: st.pace, isDefault: id === NARRATION_DEFAULT_STYLE
                })),
                genders: Object.entries(NARRATION_GENDERS).map(([id, g]) => ({ id, label: g.label })),
                defaultLanguage: NARRATION_DEFAULT_LANGUAGE,
                defaultStyle: NARRATION_DEFAULT_STYLE,
                toleranceSec: NARRATION_TOLERANCE_SEC,
                // Se dice si el motor activo puede hacer el acento pedido. Es el
                // dato honesto: OpenAI tiene voces buenas pero no elige acento.
                accentControlled: TTS_PROVIDERS[activeTtsProvider()]?.accentControl ?? null,
                unavailableReason: activeTtsProvider() ? null
                    : 'Sin proveedor de voz configurado. El Reel se monta con música sola.'
            },

            // Copies: qué plataformas se generan y con qué límites.
            copy: {
                platforms: Object.values(COPY_PLATFORMS).map(p => ({
                    id: p.id, label: p.label, maxChars: p.maxChars,
                    sweetSpot: p.sweetSpot, maxHashtags: p.maxHashtags, priority: p.priority
                })),
                categories: CAMPAIGN_CATEGORIES,
                goals: MARKETING_GOALS,
                exportFormats: ['txt', 'csv', 'json', 'zip']
            },

            // ── Presets de pieza (v4.783) ──
            //
            // El catálogo lo sirve el servidor, no el bundle, por la misma razón
            // que los motores y los estilos: una copia en el navegador se
            // desfasa en silencio y la pantalla acaba ofreciendo un preset que
            // el servidor no conoce. `src/lib/reelPresets.ts` sólo guarda lo que
            // hace falta ANTES de esta respuesta.
            presets: presetCatalog(),
            defaultPreset: DEFAULT_PRESET,

            // ── Reglas de edición con IA (v4.1404) ──
            editRules: editRulesCatalog(),
            // Qué se puede pedir corregir de una foto en la revisión (v4.1407).
            regenOperations: regenOperationsCatalog(),
            editInstructionsMaxChars: MAX_EDIT_INSTRUCTIONS,
            // Los dos formatos que ofrece la tarjeta «Formato del video». El
            // servidor admite también 1:1 y 4:5, que siguen disponibles para
            // quien los pida, pero el creador ofrece estos dos.
            videoFormats: ['9:16', '16:9'].map(id => ({
                id, label: id === '9:16' ? 'Vertical (9:16)' : 'Horizontal (16:9)',
                width: REEL_FORMATS[id].master.width, height: REEL_FORMATS[id].master.height,
                uses: id === '9:16'
                    ? 'Reels, Stories, TikTok y YouTube Shorts.'
                    : 'YouTube, sitios web, presentaciones y videos institucionales.'
            })),

            // Los catálogos del formulario de emergencia. Van dentro de la
            // misma respuesta porque son parte de un preset: pedirlos aparte
            // sería un segundo viaje para pintar una pantalla que ya se está
            // pintando.
            emergency: {
                disasters: disasterCatalog(),
                needs: needCatalog(),
                ctas: ctaCatalog(),
                defaultDisaster: DEFAULT_DISASTER,
                defaultCta: DEFAULT_CTA
            },

            timing: {
                sceneCount: SCENE_COUNT,
                minSceneCount: MIN_SCENE_COUNT,
                maxSceneCount: MAX_SCENE_COUNT,
                targetTotalSec: TARGET_TOTAL_SEC,
                minSceneSec: MIN_SCENE_SEC,
                maxSceneSec: MAX_SCENE_SEC
            },
            statuses: REEL_STATUSES,
            sceneStatuses: SCENE_STATUSES,
            thresholds: REEL_THRESHOLDS,
            usage
        });
    } catch (e) {
        console.error('[REEL] options:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Comprobación previa ───────────────────────────────────────────────────
//
// Mira las tres fotos ANTES de gastar créditos. Devuelve avisos, no bloqueos:
// quien sube una foto un poco blanda puede querer generar igual.
export const preflightReel = async (req, res) => {
    try {
        const { images, format = DEFAULT_FORMAT, preset: presetId = DEFAULT_PRESET } = req.body || {};
        const preset = resolvePreset(presetId);
        if (!Array.isArray(images) || !preset.sceneCounts.includes(images.length)) {
            return res.status(400).json({
                error: `«${preset.label}» se arma con ${preset.sceneCounts.join(', ')} ${preset.sceneCounts.length === 1 ? 'fotografía' : 'fotografías'}.`
            });
        }

        const buffers = await Promise.all(images.map(async (img) => {
            const resp = await fetch(img.url);
            if (!resp.ok) throw new Error(`No se pudo leer la imagen ${img.url} (${resp.status})`);
            return Buffer.from(await resp.arrayBuffer());
        }));

        const inspection = await inspectSourceImages(buffers, { format });

        let engine;
        try {
            engine = resolveEngine({ engine: req.body?.engine, format, qualityTier: req.body?.qualityTier });
        } catch (err) {
            // Sin motor no hay Reel posible, pero la inspección de las fotos ya
            // se hizo y vale: se devuelve junto al motivo, que es accionable
            // (falta una credencial), en vez de un 500 genérico.
            return res.status(503).json({ ...inspection, error: err.message });
        }

        const usage = await creditUsage(req.user);

        // El MODO decide el costo real: `fotografico` no despacha ninguna tarea
        // de video, así que estimar por el motor diría 60 créditos de un Reel
        // que va a costar 0. Manda el que eligió el usuario en la pantalla y,
        // sin elección, el del preset — el mismo orden que aplica `createReel`.
        const engineless = (req.body?.motionStyle || preset.motionStyle) === 'fotografico';

        // ── El desglose ANTES de gastar (v4.1404) ──
        //
        // Cuántas fotos necesitan adaptación (se sabe por su tamaño, sin
        // gastar nada), cuántas podrían necesitar limpieza (no se sabe sin un
        // modelo de visión: se da como máximo), cuántas escenas se animan, la
        // duración que va a salir y lo que cuesta. El precio sólo si la tarifa
        // está configurada (`REEL_RATE_KIE_CREDIT_USD`): no se inventa.
        const safeFormat = REEL_FORMATS[format] ? format : DEFAULT_FORMAT;
        const tier = resolveTier(safeFormat, engine.qualityTier);
        const { rules } = normalizeEditRules(req.body?.editRules || null, { requireExpansion: Boolean(preset.requireExpansion) });
        const sharp = (await import('sharp')).default;
        const plans = await Promise.all(buffers.map(async (b) => {
            try {
                const m = await sharp(b, { failOn: 'none' }).metadata();
                // Orientación EXIF 5-8 = girada 90°: el ancho real es el alto.
                const swap = Number(m.orientation) >= 5;
                return planExpansion({
                    width: swap ? m.height : m.width, height: swap ? m.width : m.height,
                    targetWidth: tier.width, targetHeight: tier.height, settings: EXPANSION_SETTINGS()
                });
            } catch { return { action: 'skip', ok: false }; }
        }));
        const images_ = estimateImageProcessing({ plans, rules, expansionCredits: CREDIT_ESTIMATES.expansion });
        const n = images.length;
        const timing = distributeDurations({
            totalSec: targetTotalSecFor(preset.id, n), count: n,
            transitions: Array.from({ length: Math.max(0, n - 1) }, () => DEFAULT_TRANSITION),
            engineDurations: engineless ? null : engine.durations
        });
        const videoCredits = engineless ? 0 : engine.creditEstimatePerScene * n;
        // El TECHO de la regeneración progresiva (v4.1415): cuántas
        // generaciones pagas puede llegar a usar una escena según el peldaño
        // por el que entra su estilo de animación. El último peldaño —la foto
        // en movimiento sin IA— no cuesta créditos.
        // v4.1418: cada escena puede usar hasta el tope de generaciones si el
        // control rechaza los intentos; no hay respaldo sin IA automático.
        const animMode = ANIMATION_INTENSITIES[resolveAnimationIntensity(req.body?.animationIntensity, req.body?.animationMode)];
        const paidRungs = ABSOLUTE_PAID_CAP;
        const kieRate = RATES().kieCredit;
        const breakdown = {
            photos: n,
            needAdaptation: images_.needAdaptation,
            refused: images_.refused,
            declined: images_.declined,
            cleanupCandidates: images_.cleanupCandidates,
            alreadyCompliant: images_.alreadyCompliant,
            scenesToAnimate: n,
            durationSec: timing.finalDurationSec,
            format: safeFormat,
            resolution: { width: tier.width, height: tier.height, label: tier.label },
            credits: {
                video: videoCredits,
                imageMin: images_.imageCredits.min,
                imageMax: images_.imageCredits.max,
                totalMin: videoCredits + images_.imageCredits.min,
                totalMax: videoCredits + images_.imageCredits.max
            },
            costUsd: kieRate != null
                ? { min: Number(((videoCredits + images_.imageCredits.min) * kieRate).toFixed(2)), max: Number(((videoCredits + images_.imageCredits.max) * kieRate).toFixed(2)) }
                : null,
            costNote: kieRate != null ? null : 'El costo en dólares aparece cuando está configurada la tarifa por crédito del proveedor.',
            reuseNote: 'Las fotos ya procesadas antes con la misma configuración se reutilizan sin volver a gastar créditos.',
            regeneration: engineless ? null : {
                mode: animMode.id,
                modeLabel: animMode.label,
                paidGenerationsMaxPerScene: paidRungs,
                videoCreditsWorstCase: engine.creditEstimatePerScene * n * paidRungs,
                note: `Si el control de calidad rechaza una escena, se regenera según el motivo del rechazo: hasta ${paidRungs} generaciones por escena en el peor caso. Si ninguna supera el control, la escena queda «Animación pendiente de resolución» (no se sustituye por una foto estática ni se cobra más).`
            }
        };

        res.json({
            ...inspection,
            preset: { id: preset.id, label: preset.label, sceneCount: images.length },
            engine: { id: engine.engineId, label: engine.engine.label, notes: engine.notes },
            creditEstimate: breakdown.credits.totalMin,
            breakdown,
            engineless,
            usage,
            render: { provider: activeRenderProvider(), available: Boolean(activeRenderProvider()) }
        });
    } catch (e) {
        console.error('[REEL] preflight:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Creación ──────────────────────────────────────────────────────────────

// ─── Adaptación del lienzo (AI Canvas Expansion) ───────────────────────────
//
// Corre ANTES de animar. Los motores image-to-video heredan la proporción de la
// imagen: una foto apaisada da un clip apaisado que el montaje tenía que
// recortar. Expandir el lienzo es lo único que evita esa pérdida.
//
// La foto ORIGINAL nunca se pisa. `sourceImageUrl` sigue apuntando a ella y la
// adaptada vive en `expandedImageUrl`: así se pueden comparar las dos, rehacer
// la adaptación y volver atrás.

// Qué imagen se le manda al motor de video: la adaptada si existe, la original
// si no. Una sola función para que no se decida distinto en dos sitios.
// ── Qué imagen se anima, se adapta y se mide (v4.1029) ──
//
// Tres URLs y un solo orden: la ADAPTADA al formato si existe; si no, la
// NORMALIZADA —la foto con su orientación EXIF aplicada físicamente—; y sólo
// si no hay ninguna, la ORIGINAL tal como llegó. `sourceImageUrl` nunca se
// pisa: es lo que permite volver atrás y lo que la Biblioteca sigue mostrando.
// `preparedSourceOf` es la que se manda a ADAPTAR y contra la que se compara la
// adaptación: la normalizada, nunca la cruda — sobre la cruda `planExpansion`
// decidía «horizontal» de una foto vertical (la causa del clip girado).
const preparedSourceOf = (scene) => scene.normalizedImageUrl || scene.sourceImageUrl;
const animationSourceOf = (scene) => scene.expandedImageUrl || preparedSourceOf(scene);

// La orientación se resuelve UNA vez y ANTES de gastar nada. Devuelve la fila
// (con `normalizedImageUrl` si hizo falta) y el buffer ya derecho, para que el
// llamador no vuelva a descargar. Marca `sourceReport.normalized` aunque no
// haya cambiado nada, así la vuelta siguiente no repite la lectura. Nunca
// lanza por la normalización en sí: si sharp no pudo, se sigue con la
// original y se DICE.
const ensureNormalizedSource = async (scene) => {
    const already = scene.normalizedImageUrl || scene.sourceReport?.normalized?.checked;
    const url = preparedSourceOf(scene);
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const buffer = Buffer.from(await resp.arrayBuffer());
    if (already) {
        const sharp = (await import('sharp')).default;
        const meta = await sharp(buffer, { failOn: 'none' }).metadata();
        return { scene, buffer, width: meta.width, height: meta.height };
    }
    const norm = await normalizePhoto(buffer);
    let normalizedUrl = null, normalizedKey = null;
    if (norm.ok && norm.changed) {
        const up = await uploadBuffer(
            norm.buffer,
            `clubs/${scene.clubId || 'global'}/reels/normalized/${scene.id}-${Date.now()}.${norm.extension}`,
            norm.contentType
        );
        normalizedUrl = up.url; normalizedKey = up.key;
        console.log(`[REEL] escena ${scene.id}: fotografía normalizada — ${norm.reason}`);
    } else if (!norm.ok) {
        console.warn(`[REEL] escena ${scene.id}: no se pudo normalizar la fotografía (${norm.reason}); se sigue con la original.`);
    }
    const report = {
        ...(scene.sourceReport || {}),
        normalized: {
            checked: true, ok: norm.ok, changed: Boolean(normalizedUrl),
            orientation: norm.orientation, width: norm.width, height: norm.height,
            format: norm.format, reason: norm.reason
        }
    };
    const { rows } = await db.query(
        `UPDATE "ReelScene"
            SET "normalizedImageUrl" = COALESCE($2, "normalizedImageUrl"),
                "normalizedS3Key" = COALESCE($3, "normalizedS3Key"),
                "sourceReport" = $4, "updatedAt" = NOW()
          WHERE id = $1 RETURNING *`,
        [scene.id, normalizedUrl, normalizedKey, JSON.stringify(report)]
    );
    const fresh = rows[0] || { ...scene, normalizedImageUrl: normalizedUrl || scene.normalizedImageUrl };
    return {
        scene: fresh,
        buffer: norm.ok ? norm.buffer : buffer,
        width: norm.width, height: norm.height
    };
};

// ── Lo que el usuario decidió sobre las fotos de ESTA pieza (v4.1404) ──
//
// Las reglas viven en la `config` del proyecto; las instrucciones propias de
// una foto, en `sourceReport.edit` de su escena (las escribe «Regenerar» en la
// revisión). Se leen acá, en el único sitio que decide qué se hace con una
// foto, para que el alta, el reintento automático y la regeneración manual no
// puedan decidir distinto. Un Reel anterior a las reglas cae en
// `LEGACY_EDIT_RULES`: adaptar sí, limpiar no — exactamente lo de antes.
const loadEditContext = async (scene) => {
    let config = {};
    try {
        const { rows } = await db.query('SELECT config FROM "ReelProject" WHERE id = $1', [scene.projectId]);
        config = rows[0]?.config || {};
    } catch { /* sin config, las reglas de siempre */ }
    const rules = config.editRules && typeof config.editRules === 'object'
        ? { ...LEGACY_EDIT_RULES, ...config.editRules, preserveIdentity: true }
        : { ...LEGACY_EDIT_RULES };
    const instructions = combineInstructions(config.editInstructions, scene.sourceReport?.edit?.instructions);
    return { rules, instructions, config };
};

// ¿Hay una versión YA procesada de esta misma foto, con el mismo destino, las
// mismas reglas y las mismas instrucciones? Se busca en las escenas del mismo
// sitio de los últimos 90 días y sólo entre las que pasaron la verificación.
// El archivo se COMPARTE (no se copia): el borrado de un Reel no toca S3, y
// por eso la escena que reutiliza deja `expandedS3Key` en null — no es dueña.
const findReusableImage = async (scene, cacheKey) => {
    if (!cacheKey) return null;
    try {
        const { rows } = await db.query(
            `SELECT id, "expandedImageUrl", "expansionReport" FROM "ReelScene"
              WHERE "expansionReport"->>'cacheKey' = $1
                AND "expansionReport"->>'state' = 'done'
                AND "expansionReport"->'gate'->>'passed' = 'true'
                AND "expandedImageUrl" IS NOT NULL
                AND id <> $2
                AND "clubId" IS NOT DISTINCT FROM $3
                AND "updatedAt" > NOW() - INTERVAL '90 days'
              ORDER BY "updatedAt" DESC LIMIT 1`,
            [cacheKey, scene.id, scene.clubId || null]
        );
        return rows[0] || null;
    } catch (e) {
        console.warn(`[REEL] escena ${scene.id}: no se pudo buscar una versión reutilizable (${e.message}).`);
        return null;
    }
};

// ════════════════════════════════════════════════════════════════════════
// EL PIPELINE DE IMAGEN POR ETAPAS (v4.1407)
// ════════════════════════════════════════════════════════════════════════
//
// Cada foto pasa por: análisis → detección de superpuestos → limpieza LOCAL →
// optimización (píxeles) → ampliación con la foto PROTEGIDA → validación
// independiente → aprobación. Cada etapa deja su estado en `expansionReport`
// (`stage`, `stageLog`), su resultado, y si falla se rehace SOLA esa etapa con
// la corrección que corresponde a la causa (`planImageRetry`). Agotados los
// intentos o el tope de créditos, la foto queda «Requiere corrección» y NO se
// anima la original: decide una persona (`sceneImageBlocksAnimation`).
//
// Hasta v4.1406 todo esto era UNA regeneración completa de la foto, medida
// contra el centro supuesto e incluyendo lo que se cambió a propósito: las
// capturas del reporte (escenas 3, 4 y 5 por debajo del 82 %, escena 2 con la
// franja de patrocinadores intacta) eran el método, no las fotos.

const IMAGE_FAIL_CONSEQUENCE = 'La fotografía requiere ajustes adicionales antes de ser animada.';

const fetchImageBuffer = async (url) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`HTTP ${r.status} al leer ${String(url).slice(0, 80)}`);
    return Buffer.from(await r.arrayBuffer());
};

const imageKey = (scene, tag, ext = 'png') =>
    `clubs/${scene.clubId || 'global'}/reels/expanded/${scene.id}-${tag}-${Date.now()}.${ext}`;

/** Registra el paso de una etapa. Se acota: la fila se lee en cada sondeo. */
const logStage = (report, stage, state, detail = null) => {
    const log = Array.isArray(report.stageLog) ? report.stageLog : [];
    log.push({ stage, state, at: new Date().toISOString(), ...(detail ? { detail: String(detail).slice(0, 240) } : {}) });
    report.stageLog = log.slice(-30);
    if (state === 'running' || state === 'failed') report.stage = stage;
    return report;
};

const writeImageReport = async (sceneId, report, { status = null, expanded, task } = {}) => {
    const sets = ['"expansionReport" = $2', '"updatedAt" = NOW()'];
    const params = [sceneId, JSON.stringify(report)];
    if (status) { params.push(status); sets.push(`status = $${params.length}`); }
    if (expanded !== undefined) {
        params.push(expanded?.url || null); sets.push(`"expandedImageUrl" = $${params.length}`);
        params.push(expanded?.key || null); sets.push(`"expandedS3Key" = $${params.length}`);
    }
    if (task) {
        params.push(task.taskId); sets.push(`"expansionTaskId" = $${params.length}`);
        params.push(task.provider); sets.push(`"expansionProvider" = $${params.length}`);
        params.push(task.prompt); sets.push(`"expansionPrompt" = $${params.length}`);
        sets.push('"expansionAttempts" = "expansionAttempts" + 1');
    }
    const { rows } = await db.query(`UPDATE "ReelScene" SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params);
    return rows[0];
};

/**
 * La foto «Requiere corrección». NO se anima la original: la escena queda
 * detenida (`sceneImageBlocksAnimation`) y la revisión muestra el candidato
 * que no pasó, con su motivo, para que se vea el problema.
 */
const markNeedsCorrection = async (scene, report, { reason, code = null, candidate = null }) => {
    let candidateUrl = report.candidateUrl || null;
    if (candidate) {
        try { candidateUrl = (await uploadBuffer(candidate, imageKey(scene, 'candidate'), 'image/png')).url; } catch { /* sin candidato se dice igual */ }
    }
    report.candidateUrl = candidateUrl;
    report.failureCode = code;
    report.reason = reason;
    report.failed = true;
    report.consequence = IMAGE_FAIL_CONSEQUENCE;
    report.review = null;
    if (candidateUrl) {
        report.history = [...(report.history || []), { url: candidateUrl, at: new Date().toISOString(), gatePassed: false, reason }].slice(-8);
    }
    logStage(report, 'needs_correction', 'failed', reason);
    const row = await writeImageReport(scene.id, report, { status: 'pending', expanded: null });
    await appendNote(scene.projectId, `Foto ${scene.position + 1}: ${reason} ${IMAGE_FAIL_CONSEQUENCE}`);
    return row;
};

// ── Lanzar cada etapa ──

const launchCleanup = async (scene, report, settings) => {
    const protect = PROTECT_SETTINGS();
    const c = report.cleanup;
    const scale = c.boxScale || 1;
    const rects = boxesToPixels(c.boxes, report.base.width, report.base.height,
        { pad: protect.boxPad, minPadPx: protect.boxMinPadPx, scale });
    c.rects = rects;
    const prompt = buildCleanupOnlyPrompt({
        overlays: c.boxes.map(b => ({ label: b.label })), corrections: c.corrections || [], instructions: report.instructions
    });
    const startedAt = Date.now();
    const { provider, taskId } = await startExpansion({
        imageUrl: report.base.url, prompt,
        targetWidth: report.base.width, targetHeight: report.base.height, provider: settings.provider
    });
    c.attempts = (c.attempts || 0) + 1;
    report.credits = (report.credits || 0) + CREDIT_ESTIMATES.expansion;
    report.phase = 'cleanup';
    logStage(report, 'cleaning', 'running', `Intento ${c.attempts}: ${c.boxes.length} zona(s) con logotipos superpuestos.`);
    await recordUsage({
        projectId: scene.projectId, clubId: scene.clubId, sceneId: scene.id,
        operation: 'scene.edit', provider: 'kie', model: provider,
        units: CREDIT_ESTIMATES.expansion, unit: 'credits', credits: CREDIT_ESTIMATES.expansion,
        ms: Date.now() - startedAt, target: `Escena ${scene.position + 1}`,
        detail: `Limpieza de superpuestos, intento ${c.attempts}`
    });
    return writeImageReport(scene.id, report, { status: 'expanding', task: { taskId, provider, prompt } });
};

const launchExpansion = async (scene, report, settings) => {
    const e = report.expansion;
    if (!e.analysis) {
        const analysedAt = Date.now();
        const analysis = await analyzeForExpansion(report.base.url);
        await recordUsage({
            projectId: scene.projectId, clubId: scene.clubId, sceneId: scene.id,
            operation: 'expansion.judge', provider: 'llm', model: analysis?.usage?.model || null,
            units: tokensOf(analysis?.usage?.raw), unit: 'tokens', ms: Date.now() - analysedAt,
            target: `Escena ${scene.position + 1}`, status: analysis?.failed ? 'error' : 'ok'
        });
        const { usage: _u, ...keep } = analysis || {};
        e.analysis = keep;
    }
    const prompt = buildExpansionPrompt({
        analysis: e.analysis, plan: { grows: report.grows },
        targetLabel: `${report.targetWidth}x${report.targetHeight}`,
        extras: buildExpansionExtras({ instructions: report.instructions, corrections: e.corrections || [] })
    });
    const startedAt = Date.now();
    const { provider, taskId } = await startExpansion({
        imageUrl: report.base.url, prompt,
        targetWidth: report.targetWidth, targetHeight: report.targetHeight, provider: settings.provider
    });
    e.attempts = (e.attempts || 0) + 1;
    report.credits = (report.credits || 0) + CREDIT_ESTIMATES.expansion;
    report.phase = 'expand';
    logStage(report, 'expanding', 'running', `Intento ${e.attempts}: ${report.base.width}×${report.base.height} → ${report.targetWidth}×${report.targetHeight}.`);
    await recordUsage({
        projectId: scene.projectId, clubId: scene.clubId, sceneId: scene.id,
        operation: 'scene.expand', provider: 'kie', model: provider,
        units: CREDIT_ESTIMATES.expansion, unit: 'credits', credits: CREDIT_ESTIMATES.expansion,
        ms: Date.now() - startedAt, target: `Escena ${scene.position + 1}`,
        detail: `${report.base.width}x${report.base.height} → ${report.targetWidth}x${report.targetHeight}, intento ${e.attempts}`
    });
    return writeImageReport(scene.id, report, { status: 'expanding', task: { taskId, provider, prompt } });
};

/**
 * Cierra la foto: control de calidad y, si pasa, queda lista para aprobar.
 * `final` es el PNG que se animaría; `measures` lo que midió la etapa previa.
 */
const finalizeImage = async (scene, report, final, measures = {}) => {
    const sharp = (await import('sharp')).default;
    const meta = await sharp(final, { failOn: 'none' }).metadata();
    logStage(report, 'validating', 'running');
    const gate = evaluateImageGate({
        target: { width: report.targetWidth, height: report.targetHeight },
        final: { width: meta.width, height: meta.height },
        rules: report.rules || {},
        cleanup: report.cleanup?.enabled ? {
            required: report.cleanup.required, verified: report.cleanup.verified,
            remaining: report.cleanup.remaining, removed: report.cleanup.removed,
            detectionFailed: report.detection?.failed && !report.detection?.overlays?.length && report.detection?.source !== 'vision'
        } : null,
        expansion: report.expansion?.required ? {
            required: true, verification: report.expansion.verification, placement: report.expansion.placement
        } : null,
        preservation: measures.preservation || null,
        people: measures.people || null,
        minPreservation: EXPANSION_SETTINGS().minPreservation,
        minAlign: PROTECT_SETTINGS().minAlignScore,
        tolerance: EXPANSION_SETTINGS().tolerance
    });
    report.gate = gate;
    report.preservation = measures.preservation || report.preservation || null;
    // Compatibilidad con la ficha y las etapas: los campos de siempre.
    report.verification = { ...(report.expansion?.verification || {}), preservation: report.preservation?.score ?? null };
    report.judgement = gate.passed
        ? { verdict: 'ok', reason: 'Control de calidad superado.' }
        : { verdict: 'failed', reason: gate.checks.filter(c => c.required && !c.ok).map(c => `${c.label}: ${c.detail}`).join(' · ') };
    report.overlaysRemoved = report.cleanup?.verified ? (report.cleanup.removed || []) : [];
    report.finalWidth = meta.width; report.finalHeight = meta.height;

    if (!gate.passed) {
        return markNeedsCorrection(scene, report, { reason: `No superó el control de calidad — ${report.judgement.reason}`, code: 'gate', candidate: final });
    }
    const up = await uploadBuffer(final, imageKey(scene, 'final'), 'image/png');
    report.state = 'done';
    report.failed = false; report.reason = null; report.consequence = null;
    report.candidateUrl = null; report.failureCode = null;
    report.history = [...(report.history || []), { url: up.url, at: new Date().toISOString(), gatePassed: true, gate, preservation: report.preservation, region: report.finalRegion || null }].slice(-8);
    logStage(report, 'validating', 'done', 'Control de calidad superado.');
    report.stage = 'ready';
    return writeImageReport(scene.id, report, { status: 'pending', expanded: { url: up.url, key: up.key } });
};

/** Reintenta la etapa que falló con su corrección, o deja la foto en corrección. */
const retryOrCorrect = async (scene, report, settings, { code, reason, candidate = null, detail = null }) => {
    const plan = planImageRetry({
        code, detail,
        attempts: { cleanup: report.cleanup?.attempts || 0, expand: report.expansion?.attempts || 0 },
        credits: report.credits || 0, settings: PROTECT_SETTINGS(), creditPerTask: CREDIT_ESTIMATES.expansion
    });
    logStage(report, report.phase === 'cleanup' ? 'cleaning' : 'expanding', 'failed', reason);
    if (!plan || settings.autoRegenerate === false) {
        const why = !plan ? ' Se agotaron los reintentos o el tope de créditos de imagen de esta escena.' : '';
        return markNeedsCorrection(scene, report, { reason: `${reason}${why}`, code, candidate });
    }
    if (candidate) {
        try {
            const url = (await uploadBuffer(candidate, imageKey(scene, 'rejected'), 'image/png')).url;
            report.history = [...(report.history || []), { url, at: new Date().toISOString(), gatePassed: false, reason }].slice(-8);
        } catch { /* el historial es accesorio */ }
    }
    if (plan.stage === 'cleanup') {
        report.cleanup.corrections = [...new Set([...(report.cleanup.corrections || []), plan.correction].filter(Boolean))];
        report.cleanup.boxScale = plan.boxScale;
        return launchCleanup(scene, report, settings);
    }
    report.expansion.corrections = [...new Set([...(report.expansion.corrections || []), plan.correction].filter(Boolean))];
    return launchExpansion(scene, report, settings);
};

/**
 * Decide y lanza el procesamiento de UNA foto. Devuelve la fila actualizada.
 *
 * `force`: el usuario pidió rehacerla (no se reutiliza nada). `operations`: lo
 * que pidió corregir en la revisión (`REGEN_OPERATIONS`); sin ellas, todo.
 */
const startSceneExpansion = async (scene, { targetWidth, targetHeight, settings, force = false, operations = null }) => {
    // 0. La foto se NORMALIZA antes de decidir nada (v4.1029).
    let prepared;
    try {
        prepared = await ensureNormalizedSource(scene);
        scene = prepared.scene;
        if (!prepared.width || !prepared.height) throw new Error('la imagen no declara tamaño');
    } catch (e) {
        return markNeedsCorrection(scene, { pipeline: IMAGE_PIPELINE_VERSION, stageLog: [] },
            { reason: `No se pudo leer la fotografía: ${e.message}`, code: 'read' });
    }
    const meta = { width: prepared.width, height: prepared.height };
    const { rules, instructions } = await loadEditContext(scene);
    const previous = scene.expansionReport || {};
    const regen = operations ? resolveRegenOperations(operations) : null;

    // ── Corrección PARCIAL desde la revisión: rehacer sólo una etapa ──
    //
    // «Eliminar logotipos restantes» sobre una foto ya ampliada: se limpia la
    // VERSIÓN AMPLIADA (escena 2 del reporte: la adaptación vertical estaba
    // bien, sólo faltaba la limpieza) sin volver a ampliar.
    // «Eliminar logotipos restantes» también vale sobre una foto procesada con
    // el pipeline anterior (v4.1408): se limpia esa versión ampliada.
    const legacyOnto = previous.pipeline !== IMAGE_PIPELINE_VERSION && regen && !regen.full && regen.cleanup && !regen.expand
        && (scene.expandedImageUrl || previous.candidateUrl);
    if (regen && !regen.full && ((previous.pipeline === IMAGE_PIPELINE_VERSION && previous.base?.url) || legacyOnto)) {
        const report = legacyOnto
            ? {
                pipeline: IMAGE_PIPELINE_VERSION, grows: previous.grows || (targetWidth >= targetHeight ? 'horizontal' : 'vertical'),
                targetWidth, targetHeight, sourceWidth: previous.sourceWidth || meta.width, sourceHeight: previous.sourceHeight || meta.height,
                rules: { adaptFormat: rules.adaptFormat, removeOverlays: true, removeAuthorship: rules.removeAuthorship, enhanceQuality: rules.enhanceQuality },
                instructions, force: true, credits: 0, history: [], stageLog: [], stage: 'analyzing', editAction: 'expand',
                base: { url: scene.expandedImageUrl || previous.candidateUrl },
                // La ampliación anterior no trae su medición nueva: el control
                // vuelve a mirar dimensiones, logotipos y conservación.
                expansion: { required: false, legacy: true }
            }
            : { ...previous, instructions, force: true, review: null, userChoice: null, candidateUrl: previous.candidateUrl || null };
        report.cleanup = { ...(report.cleanup || {}), corrections: [] };
        report.expansion = { ...(report.expansion || {}), corrections: regen.corrections };
        if (regen.cleanup && !regen.expand) {
            const onto = scene.expandedImageUrl || previous.candidateUrl || null;
            const baseUrl = onto || previous.base.url;
            const buf = await fetchImageBuffer(baseUrl);
            const sharp = (await import('sharp')).default;
            const bm = await sharp(buf, { failOn: 'none' }).metadata();
            logStage(report, 'analyzing', 'running', 'Buscando los logotipos que quedan.');
            const det = await detectOverlays(baseUrl, { fallback: [] });
            const removable = overlaysToRemove({ overlayGraphics: det.overlays }, { ...rules, removeOverlays: true });
            report.detection = { ...det, usage: undefined, onFinal: Boolean(onto) };
            if (!removable.length) {
                return markNeedsCorrection(scene, report, { reason: 'No se detectaron logotipos superpuestos restantes en la versión actual. Si se ven, describe cuáles en las instrucciones y vuelve a intentar.', code: 'cleanup_nochange' });
            }
            report.base = { ...previous.base, url: baseUrl, width: bm.width, height: bm.height };
            report.mode = onto ? 'cleanup_on_final' : null;
            // Pedir «eliminar logotipos» es activar la regla para ESTA foto: el
            // control de calidad la verifica aunque estuviera apagada.
            report.rules = { ...(report.rules || {}), removeOverlays: true };
            report.cleanup = {
                enabled: true, required: true, attempts: 0, boxScale: 1,
                boxes: consolidateOverlayBoxes(removable), removed: [], remaining: [], verified: false,
                corrections: regen.corrections
            };
            return launchCleanup(scene, report, settings);
        }
        if (regen.expand && !regen.cleanup && report.expansion?.required) {
            report.expansion = { ...report.expansion, attempts: 0, corrections: regen.corrections, placement: null, verification: null };
            report.mode = null;
            return launchExpansion(scene, report, settings);
        }
        // Las dos a la vez, o una que no aplica: se rehace todo.
    }

    const plan = planExpansion({ width: meta.width, height: meta.height, targetWidth, targetHeight, settings });
    const report = {
        pipeline: IMAGE_PIPELINE_VERSION,
        action: plan.action, ok: plan.ok, grows: plan.grows || (targetWidth >= targetHeight ? 'horizontal' : 'vertical'),
        growth: plan.growth, generatedFraction: plan.generatedFraction, orientation: plan.orientation,
        sourceWidth: meta.width, sourceHeight: meta.height, targetWidth, targetHeight,
        rules: { adaptFormat: rules.adaptFormat, removeOverlays: rules.removeOverlays, removeAuthorship: rules.removeAuthorship, enhanceQuality: rules.enhanceQuality },
        instructions: instructions || null, force: Boolean(force),
        credits: 0, history: previous.pipeline === IMAGE_PIPELINE_VERSION ? (previous.history || []) : [],
        stageLog: [], stage: 'analyzing'
    };
    logStage(report, 'analyzing', 'running', `${meta.width}×${meta.height} → ${targetWidth}×${targetHeight}`);

    const needsExpand = plan.action === 'expand' && rules.adaptFormat;
    // Demasiado panorámica: no se puede adaptar sin inventar la mayor parte del
    // cuadro. Antes se animaba recortada en silencio; ahora decide una persona.
    if (plan.action === 'skip' && plan.ok === false && rules.adaptFormat) {
        report.editAction = null;
        return markNeedsCorrection(scene, report, { reason: plan.reason || 'La fotografía no se puede adaptar al formato.', code: 'too_wide' });
    }

    // 1. Detección DEDICADA de superpuestos (sólo si la regla está encendida).
    let removable = [];
    report.cleanup = { enabled: Boolean(rules.removeOverlays), required: false, attempts: 0, boxes: [], removed: [], remaining: [], verified: false };
    if (rules.removeOverlays) {
        logStage(report, 'analyzing', 'running', 'Buscando logotipos y elementos superpuestos.');
        const det = await detectOverlays(preparedSourceOf(scene), { fallback: scene.analysis?.overlayGraphics || [] });
        await recordUsage({
            projectId: scene.projectId, clubId: scene.clubId, sceneId: scene.id,
            operation: 'expansion.judge', provider: 'llm', model: det.usage?.model || null,
            units: tokensOf(det.usage?.raw), unit: 'tokens', ms: det.usage?.ms || null,
            target: `Escena ${scene.position + 1}`, status: det.failed ? 'error' : 'ok',
            detail: 'Detección de superpuestos'
        });
        const { usage: _du, ...detKeep } = det;
        report.detection = detKeep;
        removable = overlaysToRemove({ overlayGraphics: det.overlays }, rules);
        report.authorshipKept = authorshipKept({ overlayGraphics: det.overlays }, rules).map(o => o.label);
        if (removable.length) {
            report.cleanup.required = true;
            report.cleanup.boxes = consolidateOverlayBoxes(removable);
        } else if (!det.failed) {
            report.cleanup.verified = true; // nada que quitar, y se miró
        }
    }

    // ── Sin detección, NO se amplía (v4.1416) ──
    //
    // Si la regla de limpiar logotipos está encendida y la visión no pudo
    // mirar la foto, ampliarla igual gastaba créditos de KIE en una imagen que
    // el control de calidad después no puede aprobar (los logotipos siguen
    // ahí, nadie los buscó). Se detiene ANTES de gastar, con el motivo; desde
    // la revisión, «Corregir» vuelve a buscar cuando la visión responda.
    if (report.cleanup.enabled && report.detection?.failed && !removable.length) {
        logStage(report, 'analyzing', 'failed', 'No se pudo inspeccionar la fotografía: el servicio de visión no respondió.');
        return markNeedsCorrection(scene, report, {
            reason: `No se pudo buscar logotipos superpuestos porque el servicio de visión no respondió (${String(report.detection.reason || 'sin respuesta').slice(0, 200)}). No se gastaron créditos de imagen en esta foto.`,
            code: 'detection'
        });
    }

    // 2. ¿Hace falta algo?
    const needsCleanup = report.cleanup.required;
    const enhance = Boolean(rules.enhanceQuality);
    report.expansion = { required: needsExpand, attempts: 0, corrections: [] };
    if (plan.action === 'expand' && !rules.adaptFormat) {
        report.declined = true;
        report.consequence = 'La adaptación al formato está desactivada: el montaje encuadra la foto al centro y se pierden sus bordes.';
    }
    if (!needsExpand && !needsCleanup && !enhance && !(regen && regen.full)) {
        report.editAction = null;
        logStage(report, 'analyzing', 'done', 'Cumple las reglas: no necesita procesamiento.');
        report.stage = report.cleanup.enabled && report.detection?.failed ? 'needs_correction' : 'untouched';
        if (report.stage === 'needs_correction') {
            return markNeedsCorrection(scene, report, { reason: 'No se pudo inspeccionar la fotografía en busca de logotipos superpuestos.', code: 'detection' });
        }
        return writeImageReport(scene.id, report, { status: 'pending', expanded: null });
    }
    report.editAction = needsExpand ? 'expand' : 'edit';
    report.editReasons = [needsExpand && 'format', needsCleanup && 'overlays', enhance && 'enhance'].filter(Boolean);

    // 3. Reutilización: misma foto, mismo destino, mismas reglas → sin créditos.
    const cacheKey = imageEditCacheKey({
        sourceUrl: scene.sourceImageUrl, targetWidth, targetHeight,
        action: report.editAction, rules, instructions, provider: settings.provider
    });
    report.cacheKey = cacheKey;
    if (!force) {
        const reusable = await findReusableImage(scene, cacheKey);
        if (reusable) {
            const kept = reusable.expansionReport || {};
            return writeImageReport(scene.id, {
                ...kept, cacheKey, reusedFrom: reusable.id, review: null, userChoice: null,
                stage: 'ready', state: 'done',
                stageLog: [...(report.stageLog || []), { stage: 'validating', state: 'done', at: new Date().toISOString(), detail: `Reutilizada de la escena ${reusable.id}: mismo resultado aprobado por el control, sin créditos.` }]
            }, { status: 'pending', expanded: { url: reusable.expandedImageUrl, key: null } });
        }
    }

    // 4. La BASE: la foto derecha, optimizada en píxeles si la regla lo pide.
    let baseBuffer = prepared.buffer;
    report.base = { url: preparedSourceOf(scene), width: meta.width, height: meta.height, enhanced: false };
    if (enhance) {
        try {
            baseBuffer = await enhancePhoto(prepared.buffer);
            const up = await uploadBuffer(baseBuffer, imageKey(scene, 'base'), 'image/png');
            report.base = { url: up.url, width: meta.width, height: meta.height, enhanced: true };
        } catch (e) {
            logStage(report, 'analyzing', 'failed', `No se pudo optimizar la calidad: ${e.message}`);
        }
    }

    try {
        if (needsCleanup) return await launchCleanup(scene, report, settings);
        if (needsExpand) return await launchExpansion(scene, report, settings);
        // Sólo optimización: la foto ya está en el formato.
        return await finalizeImage(scene, report, baseBuffer, {
            preservation: { score: 1, structure: 1, colour: null, note: 'Sin intervención generativa: la foto sólo se optimizó en sus píxeles.' }
        });
    } catch (e) {
        console.error(`[IMAGE] escena ${scene.id} no se pudo lanzar:`, e.message);
        return markNeedsCorrection(scene, report, { reason: `No se pudo procesar la fotografía: ${e.message}`, code: 'provider' });
    }
};

// ── Resultados de cada etapa ──

const handleCleanupResult = async (scene, report, settings, editedBuffer) => {
    const protect = PROTECT_SETTINGS();
    const base = await fetchImageBuffer(report.base.url);
    const rects = report.cleanup.rects || [];
    // ¿El modelo reencuadró la foto? Fuera de los recuadros tiene que ser la misma.
    const sharp = (await import('sharp')).default;
    const bm = await sharp(base, { failOn: 'none' }).metadata();
    const resized = await sharp(editedBuffer, { failOn: 'none' }).removeAlpha().resize(bm.width, bm.height, { fit: 'fill' }).png().toBuffer();
    const same = await measurePreservation({
        baseBuffer: base, candidateBuffer: resized,
        region: { left: 0, top: 0, width: bm.width, height: bm.height }, excludeRects: rects
    });
    if (same.structure != null && same.structure < 0.5) {
        return retryOrCorrect(scene, report, settings, { code: 'cleanup_reframed', reason: `La limpieza movió o redibujó la fotografía (estructura ${Math.round(same.structure * 100)} % fuera de los logotipos).` });
    }
    const cleaned = await compositeCleanup({ baseBuffer: base, editedBuffer, rects, featherPx: protect.cleanFeatherPx });
    const change = await changeInRects(base, cleaned.buffer, rects);
    report.cleanup.change = change;
    if (change < protect.minCleanupChange) {
        return retryOrCorrect(scene, report, settings, { code: 'cleanup_nochange', reason: `La limpieza no cambió la zona de los logotipos (diferencia ${change}/255).`, candidate: cleaned.buffer });
    }
    // Segunda inspección INDEPENDIENTE, sobre el recorte de la zona limpiada.
    const x0 = Math.min(...rects.map(r => r.left)), y0 = Math.min(...rects.map(r => r.top));
    const x1 = Math.max(...rects.map(r => r.left + r.width)), y1 = Math.max(...rects.map(r => r.top + r.height));
    const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.08);
    const crop = { left: Math.max(0, x0 - pad), top: Math.max(0, y0 - pad) };
    crop.width = Math.min(bm.width - crop.left, x1 - x0 + 2 * pad);
    crop.height = Math.min(bm.height - crop.top, y1 - y0 + 2 * pad);
    const inspect = await sharp(cleaned.buffer).extract(crop).resize({ width: Math.max(768, Math.min(1600, crop.width * 2)), withoutEnlargement: false }).jpeg({ quality: 90 }).toBuffer();
    let check = { verified: false, remaining: [] };
    try {
        const url = (await uploadBuffer(inspect, imageKey(scene, 'cleanup-check', 'jpg'), 'image/jpeg')).url;
        check = await verifyOverlaysRemoved(url, report.cleanup.boxes.map(b => b.label).filter(Boolean));
    } catch (e) { check = { verified: false, remaining: [], reason: e.message }; }
    report.cleanup.remaining = check.remaining || [];
    report.cleanup.artifacts = check.artifacts || '';
    if (!check.verified) {
        return markNeedsCorrection(scene, report, { reason: `No se pudo verificar que los logotipos desaparecieron (${check.reason || 'sin respuesta del control de visión'}).`, code: 'cleanup_unverified', candidate: cleaned.buffer });
    }
    if (report.cleanup.remaining.length) {
        return retryOrCorrect(scene, report, settings, { code: 'cleanup_remaining', reason: `Siguen visibles: ${report.cleanup.remaining.join('; ')}.`, candidate: cleaned.buffer });
    }
    report.cleanup.verified = true;
    report.cleanup.removed = report.cleanup.boxes.map(b => b.label).filter(Boolean);
    const up = await uploadBuffer(cleaned.buffer, imageKey(scene, 'clean'), 'image/png');
    report.cleanup.imageUrl = up.url;
    logStage(report, 'cleaning', 'done', `Verificado: ${report.cleanup.removed.length} elemento(s) eliminados.`);
    report.base = { ...report.base, url: up.url, cleaned: true };

    if (report.mode === 'cleanup_on_final') {
        // Se limpió la versión YA ampliada: se conserva su adaptación y se
        // vuelve a medir la conservación sin contar lo limpiado.
        const pres = await measurePreservation({
            baseBuffer: base, candidateBuffer: cleaned.buffer,
            region: { left: 0, top: 0, width: bm.width, height: bm.height }, excludeRects: rects
        });
        report.mode = null;
        return finalizeImage(scene, report, cleaned.buffer, { preservation: pres });
    }
    if (report.expansion?.required) return launchExpansion(scene, report, settings);
    const pres = await measurePreservation({
        baseBuffer: base, candidateBuffer: cleaned.buffer,
        region: { left: 0, top: 0, width: bm.width, height: bm.height }, excludeRects: rects
    });
    return finalizeImage(scene, report, cleaned.buffer, { preservation: pres });
};

const handleExpansionResult = async (scene, report, settings, outBuffer) => {
    const protect = PROTECT_SETTINGS();
    const sharp = (await import('sharp')).default;
    const base = await fetchImageBuffer(report.base.url);
    const grows = report.grows || 'vertical';
    const placement = await findPlacement(base, outBuffer, { grows });
    report.expansion.placement = placement.ok ? { score: placement.score, scale: placement.scale, offset: placement.offset } : { score: null };
    if (!placement.ok || placement.score < protect.minAlignScore) {
        return retryOrCorrect(scene, report, settings, {
            code: 'align',
            reason: placement.ok
                ? `El modelo movió o redibujó la fotografía dentro del lienzo (correlación ${Math.round(placement.score * 100)} %, mínimo ${Math.round(protect.minAlignScore * 100)} %).`
                : (placement.reason || 'No se encontró la fotografía dentro del lienzo.'),
            candidate: outBuffer
        });
    }

    let final, region, feather = 0;
    if (protect.enabled) {
        const comp = await compositeProtected({
            outBuffer, baseBuffer: base, placement,
            targetWidth: report.targetWidth, targetHeight: report.targetHeight,
            grows, featherRatio: protect.featherRatio
        });
        final = comp.buffer; region = comp.region; feather = comp.feather;
        report.expansion.protected = true;
        report.expansion.clippedFraction = comp.clippedFraction;
    } else {
        final = await sharp(outBuffer, { failOn: 'none' }).removeAlpha().resize(report.targetWidth, report.targetHeight, { fit: 'fill' }).png().toBuffer();
        const sx = report.targetWidth / placement.canvas.width, sy = report.targetHeight / placement.canvas.height;
        region = { left: Math.round(placement.region.left * sx), top: Math.round(placement.region.top * sy), width: Math.round(placement.region.width * sx), height: Math.round(placement.region.height * sy) };
        report.expansion.protected = false;
    }
    report.finalRegion = region;

    // Validación independiente del modelo.
    logStage(report, 'validating', 'running', 'Midiendo bordes, costuras, personas y conservación.');
    const verification = await verifyExpansion(base, final, { grows }, { region });
    report.expansion.verification = {
        tiling: verification.tiling, seam: verification.seam, region: verification.region,
        width: verification.width, height: verification.height
    };
    const people = await judgeExpansionPeople({
        originalBuffer: base, expandedBuffer: final,
        publish: async (composite) => (await uploadBuffer(composite, imageKey(scene, 'people', 'jpg'), 'image/jpeg')).url
    });
    const preservation = await measurePreservation({ baseBuffer: base, candidateBuffer: final, region, featherPx: feather, grows });
    // Lo que conservó el MODELO por sí solo: informativo (con la protección,
    // la final conserva los píxeles de la foto por construcción).
    report.expansion.modelPreservation = await measurePreservation({ baseBuffer: base, candidateBuffer: outBuffer, region: placement.region, grows });

    const t = verification.tiling || {};
    const fail =
        t.empty ? { code: 'band_empty', reason: 'El área ampliada quedó vacía.' }
            : t.emptyEdge ? { code: 'edge_flat', reason: `El borde ${(t.bands || []).filter(b => b.edgeFlat).map(b => b.name).join(' y ')} del lienzo quedó sin completar.`, detail: { bands: (t.bands || []).filter(b => b.edgeFlat) } }
                : t.detected ? { code: 'tiling', reason: 'El área ampliada repite la fotografía.' }
                    : verification.seam?.detected ? { code: 'seam', reason: 'Se ve una costura entre la fotografía y el área ampliada.' }
                        : (people.checked && (people.addedPeople || people.duplicatedPerson)) ? { code: 'people', reason: people.duplicatedPerson ? 'El área ampliada repite a una persona.' : 'El área ampliada agrega personas que no están en la foto.' }
                            : (preservation.score != null && preservation.score < EXPANSION_SETTINGS().minPreservation) ? { code: 'preservation', reason: `La conservación del original quedó en ${Math.round(preservation.score * 100)} % (mínimo ${Math.round(EXPANSION_SETTINGS().minPreservation * 100)} %).` }
                                : null;
    if (fail) return retryOrCorrect(scene, report, settings, { ...fail, candidate: final });
    logStage(report, 'expanding', 'done', `Foto ubicada (correlación ${Math.round(placement.score * 100)} %)${protect.enabled ? ' y protegida' : ''}.`);
    return finalizeImage(scene, report, final, { preservation, people });
};

// Hace avanzar el procesamiento de UNA escena: consulta la tarea, aplica el
// resultado de la etapa en curso y decide la siguiente.
const advanceSceneExpansion = async (scene, settings) => {
    if (scene.status !== 'expanding') return scene;

    // Una escena `expanding` SIN tarea es un reclamo que murió a mitad (v4.800).
    // Pasada la ventana, queda «Requiere corrección» — nunca se anima sola.
    if (!scene.expansionTaskId) {
        const ageMs = Date.now() - new Date(scene.updatedAt).getTime();
        if (ageMs < 5 * 60 * 1000) return scene;
        const report = { ...(scene.expansionReport || {}) };
        return markNeedsCorrection(scene, report, { reason: 'El procesamiento de la fotografía se interrumpió.', code: 'provider' });
    }

    const task = await pollExpansion(scene.expansionTaskId);
    if (task.state === 'queued' || task.state === 'running') return scene;

    // Reclamo de la finalización (v4.800): una sola cabeza procesa el resultado.
    const { rows: claimed } = await db.query(
        `UPDATE "ReelScene" SET "expansionTaskId" = NULL, "updatedAt" = NOW()
          WHERE id = $1 AND "expansionTaskId" = $2 RETURNING *`,
        [scene.id, scene.expansionTaskId]
    );
    if (!claimed.length) {
        const { rows } = await db.query('SELECT * FROM "ReelScene" WHERE id = $1', [scene.id]);
        return rows[0] || scene;
    }
    scene = claimed[0];
    const report = { ...(scene.expansionReport || {}) };

    // Un reporte anterior al pipeline por etapas que estaba en vuelo: se lo
    // trata como una ampliación de una sola etapa.
    if (report.pipeline !== IMAGE_PIPELINE_VERSION) {
        report.pipeline = IMAGE_PIPELINE_VERSION;
        report.phase = 'expand';
        report.grows = report.grows || 'vertical';
        report.targetWidth = report.targetWidth || 1080; report.targetHeight = report.targetHeight || 1920;
        report.base = report.base || { url: preparedSourceOf(scene) };
        report.expansion = { required: true, attempts: Number(scene.expansionAttempts) || 1, corrections: [] };
        report.cleanup = report.cleanup || { enabled: false };
        report.rules = report.rules || {};
    }

    if (task.state === 'failed') {
        return retryOrCorrect(scene, report, settings, {
            code: 'provider', reason: `El proveedor no completó la tarea: ${task.failMsg || 'sin detalle'}.`,
            detail: { stage: report.phase === 'cleanup' ? 'cleanup' : 'expand' }
        });
    }

    try {
        const output = await fetchExpandedImage(task.imageUrl);
        return report.phase === 'cleanup'
            ? await handleCleanupResult(scene, report, settings, output)
            : await handleExpansionResult(scene, report, settings, output);
    } catch (e) {
        console.error(`[IMAGE] escena ${scene.id}: no se pudo procesar el resultado:`, e.message);
        return markNeedsCorrection(scene, report, { reason: `No se pudo procesar el resultado de la IA: ${e.message}`, code: 'provider' });
    }
};

/**
 * Resuelve una escena SIN motor generativo: anima la fotografía con un
 * desplazamiento lento de la ventana de encuadre.
 *
 * Es síncrona y termina en segundos, así que la escena queda `ready` en la
 * misma llamada — no hay tarea que sondear ni webhook que esperar.
 *
 * Se usa en dos situaciones y por el mismo motivo:
 *
 *  · El usuario eligió el estilo «Fotográfico», normalmente porque la foto es
 *    de grupo y no quiere que un modelo le rehaga las caras.
 *  · La medición de fidelidad dijo que el motor NO conservó a las personas.
 *    Regenerar con el mismo motor vuelve a redibujarlas —es repetir el problema
 *    pagándolo otra vez—, así que se cae a esta vía, que no reinterpreta nada.
 *
 * La fidelidad no se mide acá: no hay nada que medir. Los píxeles son los de la
 * fotografía, y decirlo es más honesto que inventar una nota del 100 %.
 */
// `markForReview` distingue las dos entradas (v4.786). La elección expresa de
// «Fotográfico» queda `ready`: es exactamente lo que el usuario pidió. El
// RESCATE tras agotar reintentos queda `needs_review` con su motivo visible:
// hasta v4.785 se marcaba `ready` y una campaña que pidió escenas VIVAS recibía
// una foto con paneo leyéndose como éxito — el único rastro era la etiqueta del
// método, que nadie tiene por qué ir a mirar. Una sustitución que no se ve no
// es una degradación honesta, es un engaño amable.
// ── Y desde v4.1028 hay una TERCERA vía, declarada: el RESPALDO ──
//
// `fallback: true` es la escalera agotada (o el botón «Usar imagen con
// movimiento cinematográfico»): la escena queda en su PROPIO estado,
// `fallback_ready`, que el montaje acepta y que la ficha pinta como lo que es
// —foto en movimiento, sin IA, cero créditos— con su motivo y su botón para
// volver a intentar la escena viva. Supersede en ese punto la regla de v4.801:
// aquélla vetó el paneo presentado COMO escena animada con «Fidelidad 10/10»;
// esto no se presenta como animado en ninguna parte. Es decisión expresa del
// cliente con el argumento en contra delante («el objetivo es 5/5: por
// ejemplo 3 con IA + 2 cinematográficas»).
const resolveSceneWithStillMotion = async (scene, { reason = null, markForReview = false, fallback = false } = {}) => {
    const startedAt = Date.now();
    const tier = resolveTier(scene.format || DEFAULT_FORMAT, DEFAULT_QUALITY_TIER);
    if (!scene.expandedImageUrl && !scene.normalizedImageUrl && !scene.sourceReport?.normalized?.checked) {
        try { scene = (await ensureNormalizedSource(scene)).scene; }
        catch (e) { console.warn(`[REEL] escena ${scene.id}: no se pudo normalizar antes del 2.5D (${e.message}).`); }
    }
    const sourceUrl = animationSourceOf(scene);

    const resp = await fetch(sourceUrl);
    if (!resp.ok) throw new Error(`No se pudo descargar la imagen de la escena (${resp.status}).`);
    const imageBuffer = Buffer.from(await resp.arrayBuffer());

    // La dirección del desplazamiento se alterna por posición para que las tres
    // escenas no se muevan igual: un Reel con tres paneos idénticos se lee como
    // un error de montaje.
    const drift = ['up', 'left', 'down'][scene.position % 3] || 'up';

    const buffer = await renderStillMotion(imageBuffer, {
        width: tier.width, height: tier.height, fps: 30,
        durationSec: scene.durationSec || 5, drift
    });

    const probe = probeMp4(buffer);
    const upload = await uploadBuffer(
        buffer,
        `clubs/${scene.clubId || 'global'}/reels/scenes/${scene.id}-still-${Date.now()}.mp4`,
        'video/mp4'
    );

    await recordUsage({
        projectId: scene.projectId, clubId: scene.clubId, sceneId: scene.id,
        operation: 'scene.animate', provider: 'ffmpeg', model: 'still-motion-2.5d',
        units: (Date.now() - startedAt) / 1000, unit: 'seconds',
        credits: 0, ms: Date.now() - startedAt,
        target: `Escena ${scene.position + 1}`,
        detail: `Movimiento 2.5D sobre la fotografía (${drift}). Sin motor generativo, sin créditos.`
    });

    const { rows } = await db.query(
        `UPDATE "ReelScene"
            SET status = $6, "statusDetail" = $7, "videoUrl" = $2, "s3Key" = $3,
                "durationSec" = $4, engine = 'still_motion', "engineModel" = 'ffmpeg-2.5d',
                fidelity = $5, "kieJobId" = NULL, "errorCode" = NULL, "nextAttemptAt" = NULL,
                strategy = CASE WHEN $8 THEN 'fotografico' ELSE strategy END,
                "posterUrl" = NULL, "updatedAt" = NOW()
          WHERE id = $1 RETURNING *`,
        [
            scene.id, upload.url, upload.key, probe.durationSec || scene.durationSec,
            JSON.stringify({
                // La escala de fidelidad es 0-10, no 0-1: `score: 1` mostraba
                // «1/10» —la peor nota posible— en una escena que es la
                // fotografía misma. Error de v4.672.
                state: 'ok', score: 10, framesChecked: 0, issues: [], frames: [],
                method: 'still-motion',
                // La fidelidad es 10 porque los píxeles SON los del original.
                // La vida es 0 por la misma razón: dentro del cuadro no pasa
                // nada, lo que se mueve es el encuadre. Son dos preguntas
                // opuestas (v4.675) y declararlas juntas es lo que evita que
                // una ficha con «Fidelidad 10/10» se lea como una escena
                // lograda — que es exactamente cómo se leyó el defecto
                // reportado en v4.786.
                lifeScore: 0,
                lifeSource: 'still-motion',
                cameraOnly: true,
                // El control de calidad de una foto en movimiento (v4.1415):
                // no hubo modelo que pudiera alterar a nadie. Se dice CÓMO se
                // sabe —por construcción—, no un «✓» de una medida que no se
                // tomó.
                qa: {
                    verdict: 'passed', method: 'still-motion', identityFailed: false, failed: [], warnings: [],
                    failureCode: null, reason: null, measuredCount: 0, checkedAt: new Date().toISOString(),
                    criteria: [
                        { id: 'face', label: 'Fidelidad facial', identity: true, state: 'by_construction', detail: 'Los rostros son los píxeles de la fotografía: no pasaron por un modelo.' },
                        { id: 'anatomy', label: 'Proporciones anatómicas', identity: true, state: 'by_construction', detail: 'Sin modelo generativo: la anatomía es la de la fotografía.' },
                        { id: 'temporal', label: 'Estabilidad temporal', identity: true, state: 'by_construction', detail: 'Un desplazamiento continuo del encuadre: no hay fotogramas inventados.' },
                        { id: 'format', label: 'Formato y encuadre', identity: false, state: 'by_construction', detail: `Renderizado a ${tier.width}×${tier.height} desde la imagen validada.` }
                    ]
                },
                // La marca que la ficha usa para pintar el aviso ámbar. No se
                // deduce del `engine`: una elección expresa de «Fotográfico»
                // también es still_motion y NO es una sustitución.
                substituted: markForReview || fallback,
                fallback,
                // Se dice CÓMO se conservó, no una nota inventada: no hubo
                // modelo que pudiera alterar nada.
                reason: fallback
                    ? `Movimiento de cámara sin IA sobre la fotografía validada (último recurso), sin gastar más créditos: ${reason || 'ninguna animación conservó la identidad de las personas'}. Podés volver a intentar la escena animada desde su ficha.`
                    : markForReview
                        ? `Sustituida por la fotografía en movimiento: ${reason || 'el motor no conservó la escena tras los reintentos'}. Regenerala desde la línea de tiempo para volver a intentar la escena viva.`
                        : 'La escena es la fotografía en movimiento, sin pasar por un modelo generativo: rostros, manos, insignias y textos son los originales.'
            }),
            fallback ? 'fallback_ready' : (markForReview ? 'needs_review' : 'ready'),
            fallback
                ? `Movimiento de cámara sin IA (último recurso) — ${reason || 'ninguna animación conservó la identidad'}`
                : markForReview
                    ? `Escena sustituida por foto en movimiento — ${reason || 'el motor no conservó la escena'}`
                    : null,
            fallback
        ]
    );

    await touchLifecycle(scene.id, {
        strategyTried: fallback ? 'fotografico' : null,
        event: { type: fallback ? 'fallback' : 'still_motion', reason: reason || null, credits: 0, drift }
    });
    // El clip existe: entra a la Biblioteca ya. Sin esperar al montaje.
    await saveSceneToLibrary(rows[0]);

    console.log(`[REEL] escena ${scene.id} resuelta con movimiento 2.5D (${drift}) en ${Date.now() - startedAt}ms${fallback ? ' [respaldo]' : ''}${reason ? ` — ${reason}` : ''}`);
    return rows[0];
};

// El respaldo que NUNCA lanza: un fallo componiendo la foto en movimiento
// deja la escena en `error` con su código y su cuenta de intentos, no una
// excepción a mitad del avance de un Reel con otras cuatro escenas buenas.
const MAX_FALLBACK_ATTEMPTS = 2;
// Cuántas veces el avance AUTOMÁTICO insiste sobre la misma escena sin clip
// antes de dejarla en el desglose de «incompleto». La escalera y el tope de
// generaciones ya acotan el gasto; esto acota las VUELTAS, para que un Reel no
// gire para siempre entre `generating` y un fallo técnico que no cede.
const MAX_AUTO_RECOVERIES = 3;

// ── Escalera agotada: la escena ESPERA a una persona (v4.1029) ──
//
// Sin clip, sin cobrar más y con el motivo escrito. Supersede el respaldo
// automático de v4.1028: un paneo sobre la foto quieta no es una animación y
// no entra al Reel por sí solo. El proyecto queda `incomplete` con las escenas
// buenas guardadas; desde la ficha se vuelve a intentar la escena viva, se
// cambia la foto, o se pide EXPRESAMENTE la foto en movimiento.
const markSceneExhausted = async (scene, reason) => {
    const { rows } = await db.query(
        `UPDATE "ReelScene"
            SET status = 'error', "errorCode" = 'exhausted', "videoUrl" = NULL, "s3Key" = NULL,
                "kieJobId" = NULL, "nextAttemptAt" = NULL,
                "statusDetail" = $2, "updatedAt" = NOW()
          WHERE id = $1 RETURNING *`,
        [scene.id, `Animación pendiente de resolución. No fue posible animar esta escena conservando la fotografía: ${reason || 'ningún intento superó el control de calidad'}. ` +
            `Consumió ${Number(scene.attempts) || 0} generación(es) de video. No se sustituye por una fotografía estática ni entra al montaje: ` +
            `podés regenerarla con instrucciones o con menos movimiento, reemplazar la foto o, como recurso editorial, usar la fotografía estática.`]
    );
    // El último clip rechazado se conserva a la vista (v4.1418): la revisión
    // humana necesita VER qué falló; nunca entra al montaje.
    await touchLifecycle(scene.id, {
        extra: scene.videoUrl ? { rejectedClipUrl: scene.videoUrl, rejectedAt: new Date().toISOString() } : null,
        event: { type: 'exhausted', reason: reason || null, attempts: Number(scene.attempts) || 0, credits: 0 }
    });
    return rows[0] || scene;
};

const fallbackSceneSafely = async (scene, reason) => {
    const life = scene.lifecycle || {};
    const fallbackAttempts = Number(life.fallbackAttempts) || 0;
    if (fallbackAttempts >= MAX_FALLBACK_ATTEMPTS) {
        const { rows } = await db.query(
            `UPDATE "ReelScene" SET status = 'error', "errorCode" = 'fallback_failed', "videoUrl" = NULL,
                    "statusDetail" = $2, "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
            [scene.id, `El respaldo sin IA falló ${fallbackAttempts} veces: revisá la fotografía o cambiala.`]
        );
        return rows[0] || scene;
    }
    await touchLifecycle(scene.id, { extra: { fallbackAttempts: fallbackAttempts + 1 } });
    try {
        return await resolveSceneWithStillMotion(scene, { fallback: true, reason });
    } catch (e) {
        console.error(`[REEL] escena ${scene.id}: el respaldo sin IA falló:`, e.message);
        const { rows } = await db.query(
            `UPDATE "ReelScene" SET status = 'error', "errorCode" = 'fallback_failed', "videoUrl" = NULL,
                    "statusDetail" = $2, "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
            [scene.id, `No se pudo componer la foto en movimiento: ${e.message}`]
        );
        return rows[0] || scene;
    }
};

// Recalcula el total de créditos del proyecto a partir de sus escenas.
//
// Existe porque el total se calculaba UNA sola vez, dentro de `createReel`, y en
// ese momento las escenas que necesitan adaptación de lienzo todavía no se han
// despachado —se despachan más tarde, en `advance`, cuando su imagen está
// lista—. Con las tres fotos apaisadas el total quedaba en 0 para siempre, y la
// ficha decía «0 créditos» de un Reel que sí los había gastado.
//
// Es lectura, no cobro: no cambia lo que se consume, sólo lo que se informa.
const refreshProjectCredits = async (projectId) => {
    try {
        await db.query(
            `UPDATE "ReelProject"
                SET "creditsEstimated" = (
                        SELECT COALESCE(SUM("creditsEstimated"), 0)::int
                          FROM "ReelScene" WHERE "projectId" = $1)
              WHERE id = $1`,
            [projectId]
        );
    } catch (e) {
        console.warn(`[REEL] ${projectId} no se pudo recalcular el consumo: ${e.message}`);
    }
};

// Lanza la tarea de video de UNA escena. Se usa al crear y al regenerar.
const dispatchScene = async (scene, { engineId, model }) => {
    // Estilo sin motor: se resuelve acá mismo, sin crear tarea en el proveedor.
    if (isEngineless(scene.style)) {
        return resolveSceneWithStillMotion(scene, { reason: 'estilo Fotográfico elegido por el usuario' });
    }
    const engine = VIDEO_ENGINES[engineId];
    const dispatchedAt = Date.now();

    // ── La orientación se resuelve ANTES de gastar (v4.1029) ──
    //
    // Toda escena pasa por `startSceneExpansion`, que ya normaliza; esta
    // guardia cubre las que llegan por otra vía —una regeneración sobre una
    // fila anterior a esta versión— para que NINGÚN despacho mande una foto
    // con el EXIF sin aplicar.
    if (!scene.expandedImageUrl && !scene.normalizedImageUrl && !scene.sourceReport?.normalized?.checked) {
        try { scene = (await ensureNormalizedSource(scene)).scene; }
        catch (e) { console.warn(`[REEL] escena ${scene.id}: no se pudo normalizar antes de despachar (${e.message}); se sigue con la original.`); }
    }

    // ── Idempotencia (v4.1028) ──
    //
    // La MISMA foto con el MISMO prompt para la MISMA escena es la misma tarea,
    // venga del doble clic, del refresco, del webhook o de dos vueltas del cron.
    // El reclamo sobre `attempts` ya impide la carrera; esto impide además
    // volver a crear una tarea que YA existe para esta llave —por ejemplo, un
    // relanzamiento a mano sobre una escena cuya tarea todavía corre—.
    const strategy = isSceneStrategy(scene.strategy) ? scene.strategy : DEFAULT_SCENE_STRATEGY;
    const promptVersion = Number(scene.promptVersion) || 1;
    const idempotencyKey = sceneIdempotencyKey({
        projectId: scene.projectId, sceneId: scene.id, promptVersion,
        sourceUrl: animationSourceOf(scene), strategy
    });
    const { rows: current } = await db.query('SELECT * FROM "ReelScene" WHERE id = $1', [scene.id]);
    if (current[0]?.kieJobId && current[0]?.idempotencyKey === idempotencyKey) {
        console.warn(`[REEL] escena ${scene.id}: ya hay una tarea (${current[0].kieJobId}) para esta llave; no se crea otra.`);
        return current[0];
    }
    const requestedDuration = engineRequestDuration(engine || model, scene.durationSec);
    const generationKind = dispatchKindOf(scene, engineId);

    const taskId = await createKieVideoTask({
        model,
        prompt: scene.prompt,
        // El prompt negativo se recalcula acá, del análisis de la escena, en vez
        // de guardarse: es una función pura de lo que se vio en la foto y de la
        // preservación estricta, así que guardarlo daría una segunda copia que
        // se separaría en silencio el día que cambie la lista.
        negativePrompt: buildSceneNegativePrompt({
            analysis: scene.analysis,
            strictPeople: scene.analysis?.strictPeople ?? null
        }),
        // La adaptada si existe; la original si la adaptación no hizo falta o
        // no salió. `animationSourceOf` es el único sitio donde se decide.
        imageUrl: animationSourceOf(scene),
        // La relación de aspecto la hereda de la imagen en los modelos
        // image-to-video: se manda por compatibilidad con los que sí la leen,
        // pero lo que vale es la proporción de la foto. Por eso se contrasta
        // antes (preflight) y después (validación), y nunca se recorta.
        aspectRatio: scene.format || DEFAULT_FORMAT,
        // La duración PEDIDA sale de la de montaje ajustada a lo que el motor
        // entrega (v4.1030). NUNCA `generatedDurationSec`: después de la
        // ingesta ahí vive la duración MEDIDA del clip (5.04 s), y mandarla
        // en un relanzamiento es lo que Kling rechazó con «la duración no
        // está dentro del rango de opciones permitidas».
        duration: requestedDuration,
        resolution: '1080p',
        // Los clips van MUDOS a propósito cuando hay banda sonora del montaje:
        // dos pistas compitiendo suena peor que una sola bien puesta.
        enableAudio: false,
        callBackUrl: `${process.env.APP_URL || 'https://app.clubplatform.org'}/api/content-studio/webhook`,
        metadata: { reelSceneId: scene.id, reelProjectId: scene.projectId }
    });

    const { rows } = await db.query(
        `UPDATE "ReelScene"
         SET "kieJobId" = $2, status = 'generating', "statusDetail" = NULL,
             engine = $3, "engineModel" = $4,
             "creditsEstimated" = "creditsEstimated" + $5,
             strategy = $6, "promptVersion" = $7, "idempotencyKey" = $8,
             "errorCode" = NULL, "nextAttemptAt" = NULL, "updatedAt" = NOW()
         WHERE id = $1 RETURNING *`,
        [scene.id, taskId, engineId, model, engine?.creditEstimate || 0, strategy, promptVersion, idempotencyKey]
    );
    await touchLifecycle(scene.id, {
        strategyTried: strategy,
        event: {
            type: 'dispatch', n: Number(rows[0]?.attempts) || null, strategy, promptVersion, taskId,
            engine: engineId, model, credits: engine?.creditEstimate || 0, paid: true
        }
    });

    // El `ms` de acá es el de CREAR la tarea, no el de generar el clip: KIE es
    // asíncrono. El tiempo de generación se anota al ingerirla, que es cuando
    // se conoce de verdad.
    await recordUsage({
        projectId: scene.projectId, clubId: scene.clubId, sceneId: scene.id,
        operation: 'scene.animate', provider: 'kie', model,
        units: engine?.creditEstimate || 0, unit: 'credits',
        credits: engine?.creditEstimate || 0,
        ms: Date.now() - dispatchedAt,
        target: `Escena ${scene.position + 1}`,
        detail: `${engine?.label || engineId} · ${requestedDuration}s · mudo`,
        // El LEDGER por generación (v4.1030): qué generación es, de qué clase,
        // qué tarea la respalda y qué se estimó. `actualCredits` queda en
        // null a propósito: KIE no devuelve el costo de una tarea y no se
        // inventa.
        meta: {
            taskId, kind: generationKind, generation: Number(rows[0]?.attempts) || null,
            strategy, promptVersion, engine: engineId, durationSec: requestedDuration,
            estimatedCredits: engine?.creditEstimate || 0, actualCredits: null
        }
    });
    return rows[0];
};

// De qué CLASE es la generación que se está lanzando (v4.1030): la primera de
// la escena, un reintento automático de la escalera, una reanudación técnica,
// una regeneración pedida a mano o un cambio al motor de respaldo. Sale del
// último evento del ciclo de vida, que es lo único que sabe por qué se llegó
// acá. Es lo que permite que el desglose de créditos NOMBRE los reintentos en
// vez de sumarlos en silencio.
const dispatchKindOf = (scene, engineId) => {
    const events = Array.isArray(scene.lifecycle?.events) ? scene.lifecycle.events : [];
    const lastDispatch = [...events].reverse().find(e => e.type === 'dispatch');
    if (lastDispatch && lastDispatch.engine && engineId && lastDispatch.engine !== engineId) return 'fallback_engine';
    const last = events[events.length - 1];
    if (!lastDispatch) return 'initial';
    if (last?.type === 'relaunch') return last.auto ? 'auto_retry' : 'manual_retry';
    if (last?.type === 'manual_regenerate') return 'manual_regenerate';
    if (last?.type === 'resume' || last?.type === 'resume_technical') return 'resume';
    return 'retry';
};

// ════════════════════════════════════════════════════════════════════════════
// EL MOTOR DE REELS ES UNO SOLO (v4.1006)
//
// `startReelProject` es todo lo que hace falta para poner un Reel en marcha:
// valida, aplica el preset, dirige, reparte la duración, inserta el proyecto y
// sus escenas, adapta lienzos y despacha las tareas de video. NO conoce Express:
// recibe la petición ya deserializada y el usuario, y devuelve qué pasó.
//
// POR QUÉ SE EXTRAJO. El Reel que nace de una Solicitud de Contenido tiene que
// pasar por AQUÍ y no por una copia: con dos caminos hacia el proveedor, el día
// que se corrija el reparto de duraciones —o el prompt de escena, o el candado
// de la expansión— una de las dos mitades se queda atrás y el fallo es MUDO,
// porque los dos siguen produciendo un Reel. Es exactamente lo que costó
// extraer `articleGenerate.js` de `/api/ai/generate-article` en v4.1001, y lo
// que `sendCampaign` sigue arrastrando en el CRM por no haberlo hecho.
//
// Una prueba cuenta los `INSERT INTO "ReelProject"` del repositorio: tiene que
// haber UNO. La ruta HTTP de abajo es una envoltura y nada más.
// ════════════════════════════════════════════════════════════════════════════

// El fallo con su motivo. La forma es siempre la misma —`ok`, `status`,
// `error`— porque quien llama puede ser una ruta que responde JSON o un motor
// que escribe el motivo en la fila de su workflow.
const fallo = (status, error) => ({ ok: false, status, error });

export const startReelProject = async (input = {}, user = null) => {
    const startedAt = Date.now();
    try {
        await ensureReelSchema();

        const {
            images,
            format = DEFAULT_FORMAT,
            qualityTier = DEFAULT_QUALITY_TIER,
            motionStyle = AUTO_MOTION_STYLE,
            transition = AUTO_TRANSITION,
            musicStyle = AUTO_MUSIC_STYLE,
            engine: requestedEngine = null,
            title = null,
            organizationName = null,
            withMusic = true,
            // Contexto estratégico, el mismo del Generador de Publicaciones.
            publicationType = DEFAULT_TYPE,
            interestArea = DEFAULT_AREA,
            narration = null,
            // ── Preset de pieza (v4.783) ──
            //
            // Sin este campo se cae en `estandar`, que reproduce exactamente el
            // comportamiento anterior. Es aditivo a propósito: un navegador con
            // el bundle viejo sigue creando Reels de tres fotos y quince
            // segundos sin enterarse de que existen los presets.
            preset: requestedPreset = DEFAULT_PRESET,
            // ── El plan confirmado en «Preparar Reel» (v4.1012) ──
            //
            // Los tres son ADITIVOS: sin ellos el motor se comporta exactamente
            // como antes —la duración sale de la tabla del preset y el reparto,
            // de los pesos del director—, así que el Estudio de Contenido y un
            // cliente con el bundle anterior no notan nada.
            //
            // Cuando vienen, es porque una persona los eligió mirando el
            // resumen y confirmando el gasto: por eso MANDAN sobre el preset,
            // igual que una elección explícita manda sobre el director.
            targetTotalSec: requestedTotalSec = null,
            sceneDurations = null,
            emergency: emergencyInput = null,
            // ── Guardia de datos de una pieza no-emergencia (v4.1006) ──
            //
            // `{ clause, brief, universe }` ya resuelto por el módulo que
            // conoce la fuente de los hechos — hoy, el Reel que nace de una
            // Solicitud de Contenido. Se guarda en la `config` y de ahí lo leen
            // el guion y el copy, para que regenerar cualquiera de los dos
            // afirme lo mismo que el día que se creó la pieza.
            //
            // NO llega del navegador: la ruta HTTP no lo ofrece y quien lo
            // manda es el motor del workflow. Si un cliente lo mandara, lo
            // único que puede hacer es ACOTAR lo que la pieza puede afirmar.
            facts = null,
            // ── Reglas de edición con IA (v4.1404) ──
            //
            // Las tres son ADITIVAS: sin ellas el motor se comporta como
            // antes —adaptar sí, limpiar no, sin revisión—, que es lo que
            // sigue haciendo el Reel que nace de una Solicitud.
            editRules: requestedEditRules = null,
            editInstructions: requestedEditInstructions = null,
            reviewImages = false
        } = input || {};

        const preset = resolvePreset(requestedPreset);
        const presetNotes = [];
        const { rules: editRules, notes: editRuleNotes, provided: editRulesProvided } =
            normalizeEditRules(requestedEditRules, { requireExpansion: Boolean(preset.requireExpansion) });
        presetNotes.push(...editRuleNotes);
        const editInstructions = sanitizeEditInstructions(requestedEditInstructions);
        // El orden de la IA se puede pedir por la casilla de siempre
        // (`autoOrder`) o por la regla nueva: cualquiera de las dos autoriza.
        const autoOrder = input?.autoOrder === true || (editRulesProvided && editRules.autoOrder === true);

        if (!Array.isArray(images) || images.length < MIN_SCENE_COUNT || images.length > MAX_SCENE_COUNT) {
            return fallo(400, `El Reel se arma con entre ${MIN_SCENE_COUNT} y ${MAX_SCENE_COUNT} imágenes.`);
        }
        if (!preset.sceneCounts.includes(images.length)) {
            return fallo(400, `«${preset.label}» se arma con ${preset.sceneCounts.join(', ')} ${preset.sceneCounts.length === 1 ? 'fotografía' : 'fotografías'}, y llegaron ${images.length}.`);
        }
        if (images.some(i => !i?.url)) {
            return fallo(400, 'Cada imagen debe traer su URL.');
        }

        // La cantidad de escenas ES la cantidad de fotos: cada foto es una
        // escena y no hay relleno. El reparto de la duración y los roles
        // narrativos salen de acá.
        const sceneCount = images.length;
        // La duración pedida a mano se acota al rango del módulo antes de nada:
        // el cuerpo de la petición no elige el objetivo, lo propone.
        const askedTotal = Number(requestedTotalSec);
        const targetTotalSec = Number.isFinite(askedTotal) && askedTotal > 0
            ? Math.min(60, Math.max(sceneCount * MIN_SCENE_SEC, askedTotal))
            : targetTotalSecFor(preset.id, sceneCount);
        const narrativeRoles = narrativeRolesFor(preset.id, sceneCount);

        // El contexto de la emergencia, normalizado contra los catálogos. Sólo
        // se conserva si el preset lo declara: mandar `emergency` con el preset
        // estándar no debe contaminar la configuración de un Reel corriente.
        const emergencyContext = preset.contextSchema === 'emergency'
            ? normalizeEmergencyContext(emergencyInput || {})
            : null;

        const usage = await creditUsage(user);
        if (usage.exceeded) {
            return { ok: false, status: 429, error: `Se alcanzó el límite mensual de créditos (${usage.limit}). Ajustar REEL_MONTHLY_CREDIT_LIMIT o esperar al mes próximo.`, usage };
        }

        // ── El preset rellena lo que el usuario NO eligió ──
        //
        // Y sólo eso: una elección explícita manda sobre el preset, igual que
        // manda sobre el director. Un `auto` explícito cuenta como «decidí vos»
        // y por eso lo llena el preset; un id concreto no se toca.
        const withDefaults = applyPresetDefaults(preset.id, {
            motionStyle, transition, musicStyle,
            motionIntensity: input?.motionIntensity,
            narrationStyle: narration?.style
        });
        presetNotes.push(...withDefaults.notes);

        // Normalización contra los catálogos. Nada de confiar en el navegador.
        const safeFormat = REEL_FORMATS[format] ? format : DEFAULT_FORMAT;
        const presetMotion = withDefaults.config.motionStyle;
        const presetTransition = withDefaults.config.transition;
        const presetMusic = withDefaults.config.musicStyle;
        const safeMotion = (presetMotion === AUTO_MOTION_STYLE || MOTION_STYLES[presetMotion]) ? presetMotion : AUTO_MOTION_STYLE;
        const safeTransition = (presetTransition === AUTO_TRANSITION || TRANSITIONS[presetTransition]) ? presetTransition : AUTO_TRANSITION;
        const safeMusic = (presetMusic === AUTO_MUSIC_STYLE || MUSIC_STYLES[presetMusic]) ? presetMusic : AUTO_MUSIC_STYLE;
        // Intensidad del movimiento: cuántas acciones se le piden al motor. Es
        // el mando de la cadencia — pedir de más da un clip acelerado.
        const safeIntensity = MOTION_INTENSITY[withDefaults.config.motionIntensity]
            ? withDefaults.config.motionIntensity : DEFAULT_MOTION_INTENSITY;
        // Preservación estricta de personas (v4.705). Encendida por defecto: lo
        // que apaga es una decisión explícita del usuario, no la ausencia del
        // campo — un cliente viejo que no lo mande sigue protegido. Sólo actúa
        // en escenas donde el análisis vio personas.
        const safeStrictPeople = input?.strictPeople === false ? false : true;
        // ── Fidelidad visual y animación (v4.1415) ──
        //
        // El estilo de animación es el peldaño por el que ENTRA cada escena;
        // el «Cinematográfico seguro» es el de fábrica (pedido expreso del
        // cliente). El control automático baja el peldaño de las fotos de
        // riesgo, y la regeneración inteligente recorre la escalera hasta el
        // respaldo sin IA. Ninguno apaga las reglas de identidad.
        // v4.1418: la INTENSIDAD de «Living Moment» (automática de fábrica);
        // un cliente de v4.1415 que mande `animationMode` se lee como intensidad.
        const safeAnimationIntensity = resolveAnimationIntensity(input?.animationIntensity, input?.animationMode);
        const safeAutoControl = input?.autoControl === false ? false : true;
        const safeSmartRegeneration = input?.smartRegeneration === false ? false : true;

        let engineChoice;
        try {
            engineChoice = resolveEngine({ engine: requestedEngine, format: safeFormat, qualityTier });
        } catch (e) {
            return fallo(503, e.message);
        }

        const context = resolveContext({ type: publicationType, interestArea });
        const projectId = randomUUID();

        // ── El Reel existe ANTES de llamar a ningún proveedor (v4.670) ──
        //
        // La fila se inserta acá, en `queued`, y no después de dirigir. Dirigir
        // cuesta ~20 s de visión y narrativa, y durante esos 20 s el Reel no
        // existía en ninguna parte: quien abría la Biblioteca no veía nada y
        // quien cerraba la pestaña perdía el rastro de lo que acababa de pedir.
        //
        // Con la fila creada primero, la tarjeta aparece en el instante en que
        // se pulsa «Renderizar», el barrido del cron puede recogerlo aunque
        // esta petición muera a mitad, y un fallo al dirigir deja un Reel con
        // su motivo escrito en vez de no dejar nada.
        // El outro se mide antes de guardarlo: lo declarado por el creador es una
        // pista, lo medido en el archivo es un hecho. Degrada: sin medición se
        // conserva lo declarado y el montaje lo mide entonces.
        const outroConfigAtCreation = await resolveOutroConfig(
            input?.outro && typeof input.outro === 'object' && input.outro.url
                ? { ...input.outro, source: input.outro.source || 'outro_generator', assetId: input.outro.mediaId || input.outro.assetId || null }
                : null,
            null
        );

        await db.query(
            `INSERT INTO "ReelProject" (
                id, title, "clubId", "userId", "userEmail", "organizationName",
                "publicationType", "interestArea",
                format, "qualityTier", "motionStyle", transition, "musicStyle", config,
                engine, "engineModel", status, notes, "creditsEstimated", version,
                "createdAt", "updatedAt"
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'queued','[]'::jsonb,0,$17,NOW(),NOW())`,
            [
                projectId,
                title || buildReelTitle({ organizationName, motionStyle: safeMotion, format: safeFormat }),
                user?.clubId || null, user?.id || null, user?.email || null, organizationName,
                context.type, context.interestArea,
                safeFormat, engineChoice.qualityTier, safeMotion, safeTransition, safeMusic,
                JSON.stringify({
                    withMusic: Boolean(withMusic),
                    motionIntensity: safeIntensity,
                    strictPeople: safeStrictPeople,
                    animationIntensity: safeAnimationIntensity,
                    autoControl: safeAutoControl,
                    smartRegeneration: safeSmartRegeneration,
                    requestedEngine: requestedEngine || null,
                    sourceImages: images.map(i => ({ id: i.id || null, url: i.url })),
                    copyLocale: input?.copyLocale || 'es',
                    // ── Lo que define la CLASE de pieza (v4.783) ──
                    //
                    // Va en `config` y no en columnas nuevas porque la columna
                    // ya existe y es `JSONB`: agregar campos a Prisma para esto
                    // sería el riesgo de despliegue que documenta la regla de
                    // `logo_intl` (v4.699) a cambio de nada. Lo que sí necesita
                    // columna es lo que se filtra en un listado, y eso todavía
                    // no hace falta.
                    preset: preset.id,
                    sceneCount,
                    targetTotalSec,
                    narrativeRoles: narrativeRoles.map(r => ({ index: r.index, id: r.id, label: r.label })),
                    onScreenText: Boolean(preset.onScreenText),
                    closingCard: Boolean(preset.closingCard),
                    requireExpansion: Boolean(preset.requireExpansion),
                    // ── Reglas de edición, instrucciones y revisión (v4.1404) ──
                    //
                    // `editRules` sólo se guarda si llegó: su AUSENCIA es lo
                    // que hace que un Reel sin reglas siga comportándose como
                    // antes (`LEGACY_EDIT_RULES`).
                    editRules: editRulesProvided ? { ...editRules, autoOrder } : null,
                    editInstructions,
                    imageReview: { enabled: reviewImages === true, approvedAt: null, approvedBy: null },
                    // ── El outro adjunto (v4.1032) ──
                    //
                    // Hasta v4.1031 `outro` llegaba en la petición y NO se
                    // guardaba: el creador prometía «se engancha al final» y
                    // la configuración no lo conservaba. Se normaliza y se
                    // mide (duración, medidas, si trae audio) ANTES de
                    // escribirlo; si no se puede medir, se guarda con lo
                    // declarado y se mide al montar.
                    outro: outroConfigAtCreation,
                    emergency: emergencyContext,
                    facts: facts && facts.universe ? facts : null,
                    narration: {
                        enabled: Boolean(narration?.enabled),
                        language: NARRATION_LANGUAGES[narration?.language] ? narration.language : NARRATION_DEFAULT_LANGUAGE,
                        style: NARRATION_STYLES[narration?.style] ? narration.style : NARRATION_DEFAULT_STYLE,
                        gender: NARRATION_GENDERS[narration?.gender] ? narration.gender : 'female',
                        speed: Number.isFinite(Number(narration?.speed)) ? Math.min(1.15, Math.max(0.85, Number(narration.speed))) : 1,
                        provider: narration?.provider || null,
                        // ⚠️ EL GUION APROBADO A MANO, si lo hay. Viaja en la
                        // `config` y no en la petición del día en que se
                        // sintetiza, para que regenerar la voz meses después
                        // diga lo MISMO que se aprobó — la misma razón por la
                        // que la guardia de datos vive acá (v4.1006).
                        script: typeof narration?.script === 'string' && narration.script.trim()
                            ? narration.script.trim().slice(0, 1200) : null
                    }
                }),
                engineChoice.engineId, engineChoice.model, REEL_MODULE_VERSION
            ]
        );

        // 1. Dirección: análisis de las tres fotos + narrativa. El contexto se
        //    resuelve ANTES de dirigir: el tipo de publicación y el área de
        //    enfoque cambian qué historia cuenta la pieza, no sólo cómo se
        //    escribe el copy.
        await db.query(`UPDATE "ReelProject" SET status = 'analyzing', "updatedAt" = NOW() WHERE id = $1`, [projectId]);

        let analyses, directionRaw, warnings, directorUsage;
        try {
            ({ analyses, direction: directionRaw, warnings, usage: directorUsage } = await directReel(images, {
                motionStyle: safeMotion, transition: safeTransition, musicStyle: safeMusic,
                context,
                narrativeRoles,
                // El orden del USUARIO es la fuente de verdad (v4.797): la foto
                // que eligió primera abre y la última cierra, y los roles
                // narrativos se asignan a ESE orden. Reordenar es una elección
                // explícita (`autoOrder: true`), nunca el default.
                lockedOrder: !autoOrder,
                totalSec: targetTotalSec,
                // El director sabe el formato (v4.1404): decía «pieza
                // vertical» también cuando la pieza era 16:9.
                format: safeFormat,
                instructions: editInstructions
            }));
        } catch (e) {
            // El Reel ya existe: se marca con el motivo en vez de desaparecer.
            console.error('[REEL] dirección falló:', e.message);
            await db.query(
                `UPDATE "ReelProject" SET status = 'error', "statusDetail" = $2, "updatedAt" = NOW() WHERE id = $1`,
                [projectId, `No se pudo analizar las fotografías: ${e.message}`]
            );
            const { rows } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [projectId]);
            return { ok: false, status: 502, project: rows[0], error: rows[0]?.statusDetail || null };
        }

        // `rawResponse` es la respuesta entera del proveedor: sirve para contar
        // tokens y no tiene por qué acabar guardada en la columna `direction`,
        // que se lee en cada listado.
        const { rawResponse: _directionRaw, ...direction } = directionRaw;

        // 2. Reparto de la duración según los pesos que propuso el director,
        //    ajustado a lo que el motor sabe entregar.
        const transitionsUsed = direction.scenes.slice(0, -1).map(s => s.transitionOut);
        const timing = distributeDurations({
            weights: direction.scenes.map(s => s.weight),
            totalSec: targetTotalSec,
            count: sceneCount,
            transitions: transitionsUsed,
            // El reparto que confirmó una persona manda sobre los pesos del
            // director. Se acota al techo del motor dentro de la propia
            // `distributeDurations`: no hay un segundo acotado acá.
            fixed: Array.isArray(sceneDurations) && sceneDurations.length === sceneCount ? sceneDurations : null,
            // Un estilo sin motor no tiene duraciones que respetar: los clips
            // los produce FFmpeg sobre la fotografía, así que puede entregar
            // 5,33 s exactos. Pasarle las de Kling ahí acotaría a 5 s por
            // escena y la pieza saldría más corta que su objetivo sin ningún
            // motivo — el motor al que se está acotando no participa.
            engineDurations: isEngineless(safeMotion) ? null : engineChoice.durations
        });

        // El título de una campaña de emergencia se arma con SUS datos —el tipo
        // de emergencia y el lugar—, que es lo que sirve para encontrarla en la
        // Biblioteca dentro de seis meses. «Reel Documental 9:16» no distingue
        // una campaña por el terremoto de otra por la inundación.
        const resolvedTitle = title || (emergencyContext
            ? defaultCampaignTitle(emergencyContext, organizationName)
            : buildReelTitle({
                organizationName,
                motionStyle: safeMotion === AUTO_MOTION_STYLE ? direction.scenes[0]?.style : safeMotion,
                format: safeFormat
            }));

        const notes = [...engineChoice.notes, ...warnings, ...presetNotes];

        // Que fallen LAS TRES no es mala suerte con una foto: es el módulo de
        // visión caído o mal configurado. El fallback deja el Reel en pie —y
        // está bien que lo haga—, pero degradado sin decirlo se confunde con
        // funcionar. En v4.663.0 eso escondió un fallo propio durante todo un
        // despliegue. Se dice arriba del todo, no sólo foto por foto.
        if (analyses.every(a => a.failed)) {
            // ── Sin visión NO se gasta un crédito de KIE (v4.1416) ──
            //
            // Desde v4.1407 el pipeline NO puede terminar sin visión: la
            // detección de logotipos, su segunda inspección, el control de
            // calidad de la foto y el del video son de un modelo de visión. Con
            // los proveedores caídos (el 2026-12-01: OpenAI y Gemini sin saldo)
            // el Reel seguía, ampliaba las fotos en KIE con los logotipos
            // puestos, y se quedaba en «Revisión de fotografías» sin poder
            // aprobarse: créditos gastados para nada. Ahora se detiene ACÁ,
            // antes de procesar nada, y dice por qué. `REEL_REQUIRE_VISION=off`
            // vuelve al comportamiento anterior (seguir con el criterio por
            // defecto) — sólo tiene sentido sin reglas de edición.
            const motivo = analyses.flatMap(a => a.riskNotes || []).find(n => /No se pudo analizar/.test(n)) || '';
            if (String(process.env.REEL_REQUIRE_VISION || '').toLowerCase() !== 'off' && !isEngineless(safeMotion)) {
                const detail = `El servicio de visión de la plataforma no respondió para ninguna de las ${sceneCount} fotos, así que no se puede detectar logotipos ni controlar la calidad. ` +
                    `El Reel se detuvo ANTES de procesar las fotos: no se gastaron créditos de imagen ni de video. ${motivo ? `Detalle: ${motivo.replace(/^No se pudo analizar esta imagen: /, '').slice(0, 300)}` : ''}`.trim();
                console.error(`[REEL] ${projectId}: visión no disponible, se detiene antes de gastar. ${motivo}`);
                await db.query(
                    `UPDATE "ReelProject" SET status = 'error', "statusDetail" = $2, "updatedAt" = NOW() WHERE id = $1`,
                    [projectId, detail]
                );
                const { rows } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [projectId]);
                return { ok: false, status: 503, project: rows[0], error: detail };
            }
            notes.push(
                `No se pudo analizar ninguna de las ${sceneCount} fotos: el Reel se armó con el criterio por defecto (abre la toma más abierta, cierra la que lleva la marca) y los prompts van sin refuerzo de marca ni de personas. Revisar las credenciales del proveedor de copy.`
            );
        }
        // La duración real se dice de frente. Con un motor que entrega clips de
        // 5 s exactos, tres escenas y dos fundidos dan 14 s, no 15: alargarlo
        // costaría generar clips de 10 s para tirar la mitad. Es la "duración
        // aproximada" del pedido, pero el número tiene que estar a la vista.
        //
        // Se compara contra el objetivo DEL PRESET, no contra los 15 s fijos:
        // con cinco fotos el objetivo son 26 y comparar contra 15 avisaría de
        // una desviación de once segundos que no existe.
        if (Math.abs(timing.finalDurationSec - targetTotalSec) > 0.6) {
            notes.push(
                isEngineless(safeMotion)
                    ? `El Reel dura ${timing.finalDurationSec}s frente a los ${targetTotalSec}s previstos: las transiciones solapan ${timing.overlapTotal}s.`
                    : `El Reel dura ${timing.finalDurationSec}s frente a los ${targetTotalSec}s previstos: ${engineChoice.engine.label} entrega clips de ${engineChoice.durations.join(' o ')}s y las transiciones solapan ${timing.overlapTotal}s.`
            );
        }
        if (!activeRenderProvider()) {
            notes.push('Sin proveedor de montaje configurado: las escenas se generan por separado y el Reel no se une automáticamente.');
        }

        // La fila ya existe desde `queued`: acá se COMPLETA con lo que sólo se
        // sabe después de dirigir. `config` se fusiona en vez de reemplazarse
        // para no perder lo que se guardó al crearla.
        await db.query(
            `UPDATE "ReelProject"
                SET title = $2, analysis = $3, direction = $4, notes = $5,
                    config = config || $6::jsonb,
                    status = 'directing', "updatedAt" = NOW()
              WHERE id = $1`,
            [
                projectId, resolvedTitle,
                JSON.stringify(analyses), JSON.stringify(direction), JSON.stringify(notes),
                JSON.stringify({ timing })
            ]
        );

        // El consumo del director se registra ACÁ y no dentro de `directReel`
        // porque hasta esta línea el proyecto no tenía fila a la que colgarlo.
        for (const u of directorUsage || []) {
            await recordUsage({
                projectId, clubId: user?.clubId || null,
                operation: u.operation, provider: 'llm', model: u.model,
                units: tokensOf(u.raw), unit: 'tokens',
                ms: u.ms, status: u.status, detail: u.detail, target: u.target
            });
        }

        // 3. Una fila y una tarea POR ESCENA.
        const sceneRows = [];
        for (let position = 0; position < direction.scenes.length; position++) {
            const plan = direction.scenes[position];
            const source = images[plan.sourceIndex];
            // La intensidad efectiva se decide POR ESCENA, no por proyecto
            // (v4.705): un grupo apretado o con caras tapadas se anima menos que
            // un retrato, porque cuanto más movimiento se pide más ocasiones
            // tiene el motor de redibujar lo que la foto no muestra. Nunca sube
            // por encima de lo que pidió el usuario, sólo baja — y el motivo se
            // guarda porque se le enseña: una escena que se mueve menos que las
            // otras sin explicación se lee como un fallo.
            // ── «Living Moment» (v4.1418): la intensidad de ESTA foto ──
            // Automática de fábrica: «Natural» de base, «Sutil» con complejidad
            // alta, «Deportiva» en actividades deportivas. Nunca «sin
            // movimiento»: la complejidad baja la amplitud, no la quita.
            const anim = resolveSceneAnimation({
                requested: safeAnimationIntensity === 'auto' ? 'auto' : safeAnimationIntensity,
                analysis: analyses[plan.sourceIndex],
                autoControl: safeAutoControl
            });
            const level = resolveSceneIntensity({
                analysis: analyses[plan.sourceIndex],
                requested: anim.intensity,
                strictPeople: safeStrictPeople
            });
            // ── PREFLIGHT (v4.1028): el prompt se adapta a la fotografía ──
            //
            // Se decide ANTES de gastar el primer crédito, con el análisis que
            // el director ya pagó: una foto donde un objeto pasa entre personas
            // —el caso exacto del reporte, «quien entregaba aparece
            // recibiendo»— arranca con la estrategia CONSERVADORA (la pose se
            // sostiene, vive el ambiente) en vez de pedir la acción y medir
            // después que se invirtió. La fotografía no se fuerza al
            // storyboard: es el storyboard el que se acomoda a lo que la foto
            // puede sostener. `config.preflight === false` lo apaga.
            const preflight = input?.preflight === false ? null : assessSceneMotionRisk(analyses[plan.sourceIndex]);
            // v4.1418: TODA escena entra animada (narrativa). El riesgo de la
            // foto ya bajó la intensidad; sustituye el peldaño «sólo cámara»
            // de v4.1415.
            const strategy = anim.strategy;
            const start = { strategy, downgraded: Boolean(anim.reason), reason: anim.reason, mode: anim.requested };
            const analysis = {
                ...analyses[plan.sourceIndex],
                strictPeople: level.strictPeople,
                resolvedIntensity: level.intensity,
                intensityReason: level.reason,
                preflight,
                // Por qué esta escena entra con esta intensidad (v4.1418).
                startStrategy: start,
                animation: { intensity: level.intensity, requested: anim.requested, complexity: anim.complexity, sports: anim.sports, reason: anim.reason || level.reason },
                // Las instrucciones del usuario para el modelo de VIDEO
                // (v4.1404), ya recortadas. Viajan con el análisis para que
                // toda regeneración las conserve.
                editorNote: videoEditorNote(editInstructions)
            };
            const prompt = composeScenePrompt({
                style: plan.style,
                durationSec: timing.generated[position],
                analysis,
                musicStyle: direction.musicStyle,
                intensity: level.intensity,
                strictPeople: safeStrictPeople,
                strategy,
                mode: 'living',
                position
            });

            const sceneId = randomUUID();
            const { rows } = await db.query(
                `INSERT INTO "ReelScene" (
                    id, "projectId", "clubId", format, position, "sourceIndex", "sourceImageUrl", "sourceMediaId",
                    style, "transitionOut", prompt, analysis, note,
                    "durationSec", "generatedDurationSec", engine, "engineModel", status,
                    strategy, "promptVersion", lifecycle, "createdAt", "updatedAt"
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'pending',$18,1,$19,NOW(),NOW())
                 RETURNING *`,
                [
                    sceneId, projectId, user?.clubId || null, safeFormat,
                    position, plan.sourceIndex, source.url, source.id || null,
                    plan.style, plan.transitionOut, prompt, JSON.stringify(analysis), plan.note,
                    timing.requested[position], timing.generated[position],
                    engineChoice.engineId, engineChoice.model,
                    strategy,
                    JSON.stringify({
                        createdAt: new Date().toISOString(),
                        preflight: preflight ? { level: preflight.level, strategy, recommendedMode: preflight.recommendedMode, reasons: preflight.reasons } : null,
                        animationIntensity: safeAnimationIntensity,
                        strategiesTried: [],
                        events: []
                    })
                ]
            );
            if (start.downgraded) {
                presetNotes.push(`Escena ${position + 1}: ${start.reason}`);
            }
            sceneRows.push(rows[0]);
        }

        // ── Adaptación del lienzo antes de animar ──
        //
        // Se lanza acá, no en el sondeo, porque decidir si hace falta es barato
        // (leer el tamaño de la foto) y así el usuario ve la etapa desde el
        // primer momento. Las que ya están en formato pasan directo a `pending`
        // sin gastar un crédito.
        const settings = EXPANSION_SETTINGS();
        const tier = resolveTier(safeFormat, engineChoice.qualityTier);
        const expanded = await Promise.allSettled(
            sceneRows.map(scene => startSceneExpansion(scene, {
                targetWidth: tier.width, targetHeight: tier.height, settings
            }))
        );
        const afterExpansion = expanded.map((r, i) => r.status === 'fulfilled' ? r.value : sceneRows[i]);
        const needExpansion = afterExpansion.filter(sc => sc.status === 'expanding');

        // ── La compuerta de revisión (v4.1404) ──
        //
        // Con la revisión pedida y alguna foto procesada (o que se intentó
        // procesar), NO se despacha ningún video: las fotos se adaptan y el
        // Reel se detiene en `reviewing_images` hasta que una persona las
        // apruebe. Sin nada procesado no hay comparación que hacer: se da por
        // aprobada sola y se sigue como siempre, con la nota puesta.
        const holdForReview = reviewImages === true && afterExpansion.some(sceneNeedsReview);
        if (reviewImages === true && !holdForReview) {
            await db.query(
                `UPDATE "ReelProject" SET config = jsonb_set(config, '{imageReview}', $2::jsonb), "updatedAt" = NOW() WHERE id = $1`,
                [projectId, JSON.stringify({ enabled: true, approvedAt: new Date().toISOString(), approvedBy: null, skipped: 'Ninguna fotografía necesitó adaptación ni limpieza.' })]
            );
            await appendNote(projectId, 'Ninguna fotografía necesitó adaptación ni limpieza: no hubo nada que revisar y el video arrancó directamente.');
        }

        // Las que no necesitan adaptación arrancan el video ya; las demás lo
        // harán cuando su lienzo esté listo. Con revisión pendiente, ninguna.
        const readyToAnimate = holdForReview ? [] : afterExpansion.filter(sc => sc.status === 'pending' && !sceneImageBlocksAnimation(sc));
        const dispatched = await Promise.allSettled(
            readyToAnimate.map(scene => dispatchScene(scene, { engineId: engineChoice.engineId, model: engineChoice.model }))
        );
        const failures = dispatched
            .map((r, i) => ({ r, i }))
            .filter(({ r }) => r.status === 'rejected');

        for (const { r, i } of failures) {
            console.error(`[REEL] escena ${readyToAnimate[i].position} no se pudo lanzar:`, r.reason?.message);
            await db.query(
                `UPDATE "ReelScene" SET status = 'error', "statusDetail" = $2, "updatedAt" = NOW() WHERE id = $1`,
                [readyToAnimate[i].id, r.reason?.message || 'No se pudo crear la tarea en el proveedor']
            );
        }

        // Si NINGUNA escena se pudo lanzar —ni animar ni adaptar—, el proyecto
        // nace muerto y conviene decirlo con el error del proveedor tal cual:
        // es lo único que permite corregir un id de modelo mal configurado sin
        // desplegar.
        if (!needExpansion.length && failures.length === readyToAnimate.length && readyToAnimate.length > 0) {
            const reason = failures[0].r.reason?.message || 'Error desconocido';
            await db.query(
                `UPDATE "ReelProject" SET status = 'error', "statusDetail" = $2, "updatedAt" = NOW() WHERE id = $1`,
                [projectId, `Ninguna escena pudo lanzarse: ${reason}`]
            );
            const { rows } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [projectId]);
            return { ok: false, status: 502, project: rows[0], error: rows[0]?.statusDetail || null };
        }

        // 4. Música, copies y locución NO se hacen acá (v4.669).
        //
        //    Hasta v4.668 las tres se resolvían dentro de esta petición, y las
        //    tres son lentas: la música de ElevenLabs es SÍNCRONA (20-40 s), el
        //    copy es una llamada de texto (~10 s) y la locución son varias
        //    síntesis seguidas. Sumaban ~40-60 s a un `POST /reels` que sólo
        //    tenía que confirmar que el Reel arrancó, así que el usuario se
        //    quedaba mirando "Analizando las fotos..." mientras los clips —lo
        //    único de verdad largo— ya estaban corriendo en KIE.
        //
        //    Ahora se lanzan en el PRIMER sondeo (`advanceSideTracks`), que
        //    ocurre unos segundos después y en su propia invocación. Siguen
        //    yendo en paralelo con los clips, que es lo que importaba, y la
        //    respuesta de creación baja a lo que tarda dirigir y despachar.
        //
        //    En Vercel no sirve dispararlas sin `await` y responder: la función
        //    se congela al cerrar la respuesta y el trabajo quedaría a medias.
        //    Por eso se difieren a un sondeo en vez de soltarse en segundo plano.

        // Sin ninguna adaptación en curso, la etapa se atraviesa sin pararse.
        await db.query(
            `UPDATE "ReelProject"
             SET "creditsEstimated" = (SELECT COALESCE(SUM("creditsEstimated"),0)::int FROM "ReelScene" WHERE "projectId" = $1),
                 "processingMs" = $2, status = $3, "updatedAt" = NOW()
             WHERE id = $1`,
            [projectId, Date.now() - startedAt, needExpansion.length ? 'expanding' : (holdForReview ? 'reviewing_images' : 'generating')]
        );

        for (const sc of afterExpansion) {
            const r = sc.expansionReport;
            if (r?.failed && r?.reason) await appendNote(projectId, `Escena ${sc.position + 1}: ${r.reason}`);
        }

        const { rows } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [projectId]);
        console.log(`[REEL] ${projectId} creado — preset «${preset.id}», ${sceneRows.length - failures.length}/${sceneCount} escenas lanzadas, ${timing.finalDurationSec}s, ${isEngineless(safeMotion) ? 'sin motor generativo' : engineChoice.engine.label}`);
        return { ok: true, status: 201, project: rows[0] };
    } catch (e) {
        console.error('[REEL] create:', e);
        return fallo(500, e.message);
    }
};

/**
 * `POST /reels`. La envoltura HTTP: traduce el resultado del motor a una
 * respuesta. Un proyecto que nació —aunque haya nacido con error— se devuelve
 * con su ficha completa, que es lo que la pantalla necesita para pintarlo con
 * su motivo en vez de dejar la tarjeta en blanco.
 */
export const createReel = async (req, res) => {
    const tenantScope = await resolveTenantScope(req);
    const callerUser = {
        ...req.user,
        clubId: tenantScope.primaryClubId || req.user?.clubId || null
    };
    const r = await startReelProject(req.body || {}, callerUser);
    // Un Reel que se detuvo al crearse (p. ej. visión no disponible, v4.1416)
    // viaja con su motivo en `error`: la pantalla lo muestra tal cual.
    if (r.project) return respondProject(res, r.project, r.status, r.ok === false && r.error ? { error: r.error } : null);
    if (r.ok) return res.status(r.status || 200).json(r);
    const cuerpo = { error: r.error };
    if (r.usage) cuerpo.usage = r.usage;
    return res.status(r.status || 500).json(cuerpo);
};

// ─── Avance de la máquina de estados ───────────────────────────────────────

// Baja el clip de una escena, lo mide, comprueba su fidelidad y lo sube a S3.
// El UPDATE condicional es el que decide quién hace el trabajo cuando el
// sondeo y el webhook ven "success" a la vez: la petición que no logra pasar la
// escena a `validating` se va sin descargar ni subir nada. La ventana de 5
// minutos es la salida de emergencia por si la que reclamó murió a mitad.
const ingestScene = async (scene, providerUrl, posterUrl = null) => {
    const { rows: claimed } = await db.query(
        `UPDATE "ReelScene"
         SET status = 'validating', "providerUrl" = $2, "updatedAt" = NOW()
         WHERE id = $1 AND (status <> 'validating' OR "updatedAt" < NOW() - INTERVAL '5 minutes')
         RETURNING id`,
        [scene.id, providerUrl]
    );
    if (claimed.length === 0) {
        const { rows } = await db.query('SELECT * FROM "ReelScene" WHERE id = $1', [scene.id]);
        return rows[0] || scene;
    }

    const buffer = await fetchKieVideoBuffer(providerUrl);

    // Lectura pura: el buffer que se sube es exactamente el que llegó.
    const probe = probeMp4(buffer);
    const quality = validateSceneFile(probe, { expectedDurationSec: Number(scene.durationSec) });

    const upload = await uploadBuffer(
        buffer,
        `clubs/${scene.clubId || 'global'}/reels/scenes/${scene.projectId}/${scene.position}-${Date.now()}.mp4`,
        'video/mp4'
    );

    // ── Fidelidad ──
    //
    // Los fotogramas se sacan del PROPIO clip con FFmpeg. Hasta v4.663 esto
    // dependía de que el proveedor entregara una portada, y Kling no la manda:
    // el resultado era «fidelidad no comprobada» en todas las escenas, siempre.
    // Depender de un dato opcional de un tercero para una comprobación propia
    // era el error.
    const fidelity = await runSceneFidelity(scene, buffer, probe, posterUrl);

    // Una escena que no conserva la fotografía no sirve, por buena que sea su
    // codificación. Es el sistema de preservación visual del módulo.
    const verdict = fidelity.state === 'failed' ? 'needs_review' : quality.verdict;
    const detail = [
        ...(quality.failures || []),
        ...(fidelity.state === 'failed' ? [fidelity.reason, ...(fidelity.issues || [])] : [])
    ].filter(Boolean);

    // El código de fallo sale de la fidelidad medida (v4.1028): es lo que la
    // ficha pinta y lo que la escalera de estrategias lee. `null` cuando el
    // clip conservó la foto.
    const errorCode = fidelity.state === 'failed' ? failureCodeOf(fidelity) : null;

    const { rows } = await db.query(
        `UPDATE "ReelScene"
         SET status = $2, "statusDetail" = $3, "videoUrl" = $4, "s3Key" = $5, "posterUrl" = $6,
             "generatedDurationSec" = $7, width = $8, height = $9, "bitrateKbps" = $10,
             "sizeBytes" = $11, quality = $12, fidelity = $13, frames = $14,
             "errorCode" = $15, "updatedAt" = NOW()
         WHERE id = $1 RETURNING *`,
        [
            scene.id, verdict, detail.length ? detail.join(' · ') : null,
            upload.url, upload.key,
            fidelity.frames?.[0]?.frameUrl || posterUrl,
            probe.durationSec, probe.width, probe.height, probe.bitrateKbps,
            probe.sizeBytes, JSON.stringify(quality), JSON.stringify(fidelity),
            JSON.stringify(fidelity.frames || []),
            errorCode
        ]
    );

    await touchLifecycle(scene.id, {
        event: {
            type: 'ingest', verdict, errorCode, fidelityScore: fidelity.score ?? null,
            lifeScore: fidelity.lifeScore ?? null, durationSec: probe.durationSec, sizeBytes: probe.sizeBytes
        }
    });
    // Un clip que conservó la fotografía es un asset: entra a la Biblioteca
    // en el acto. El que no la conservó espera al veredicto de `advance`,
    // que decide si se relanza, se conserva o se resuelve sin IA.
    if (fidelity.state !== 'failed') await saveSceneToLibrary(rows[0]);

    console.log(`[REEL] escena ${scene.projectId}/${scene.position} → ${verdict} (${probe.width}×${probe.height}, ${probe.durationSec}s, fidelidad=${fidelity.score ?? 'n/d'} por ${fidelity.method || 'sin comprobar'}${errorCode ? `, fallo=${errorCode}` : ''})`);
    return rows[0];
};

// Extrae los fotogramas, los publica y corre la comprobación de fidelidad.
// Aparte de `ingestScene` porque es la parte que puede fallar entera sin que
// eso invalide el clip: un fallo acá deja la escena sin comprobar, no rota.
const runSceneFidelity = async (scene, videoBuffer, probe, providerPosterUrl) => {
    try {
        const durationSec = probe.durationSec || Number(scene.durationSec) || 5;

        let frames = [];
        let temporal = null;
        if (await isFfmpegAvailable()) {
            // ── Control de consistencia temporal (v4.1415) ──
            //
            // Primero la secuencia COMPLETA: 24 muestras diminutas en una sola
            // pasada de FFmpeg, para medir saltos y parpadeo de punta a punta
            // (determinista, sin modelo). Después, el modelo de visión mira
            // OCHO fotogramas repartidos (eran cinco desde v4.801) MÁS los dos
            // instantes de mayor movimiento que reveló el barrido: es ahí donde
            // un rostro tiene más ocasiones de deformarse, y un muestreo fijo
            // podía caer justo antes y justo después del defecto.
            let dense = [];
            try { dense = await extractDenseFrames(videoBuffer, { durationSec, samples: QA_DENSE_SAMPLES }); }
            catch (e) { console.warn(`[REEL] escena ${scene.id}: sin muestreo denso (${e.message}).`); }
            temporal = await measureTemporalStability(dense);
            const even = evenStamps(durationSec, QA_EVEN_FRAMES);
            const peaks = temporal?.checked ? pickPeakStamps(temporal.peaks, even) : [];
            const stamps = [...even, ...peaks].sort((a, b) => a - b);
            const raw = (await extractFrames(videoBuffer, { durationSec, stamps }))
                .map(f => ({ ...f, peak: peaks.some(p => Math.abs(p - f.at) < 0.05) }));
            // Cada fotograma se sube: el modelo de visión los pide por URL, y
            // además quedan en el historial técnico de la escena.
            frames = await Promise.all(raw.map(async (f, i) => {
                const up = await uploadBuffer(
                    f.buffer,
                    `clubs/${scene.clubId || 'global'}/reels/frames/${scene.id}/${i}-${f.position}-${Date.now()}.jpg`,
                    'image/jpeg'
                );
                return {
                    ...f,
                    url: up.url,
                    // La comparación lado a lado se publica bajo demanda, sólo
                    // si se va a usar: son tres imágenes más por escena.
                    publish: async (composite) => {
                        const c = await uploadBuffer(
                            composite,
                            `clubs/${scene.clubId || 'global'}/reels/frames/${scene.id}/${i}-cmp-${Date.now()}.jpg`,
                            'image/jpeg'
                        );
                        return c.url;
                    }
                };
            }));
        } else if (providerPosterUrl) {
            // Sin FFmpeg se usa la portada del proveedor, si la hubo.
            const resp = await fetch(providerPosterUrl);
            if (resp.ok) {
                frames = [{
                    at: 0, position: 'inicio', url: providerPosterUrl,
                    buffer: Buffer.from(await resp.arrayBuffer()),
                    publish: async (composite) => {
                        const c = await uploadBuffer(
                            composite,
                            `clubs/${scene.clubId || 'global'}/reels/frames/${scene.id}/cmp-${Date.now()}.jpg`,
                            'image/jpeg'
                        );
                        return c.url;
                    }
                }];
            }
        }

        if (!frames.length) {
            return {
                state: 'unavailable', score: null, issues: [], frames: [],
                reason: 'No se pudieron extraer fotogramas del clip para comprobar la fidelidad.'
            };
        }

        // ── Se compara contra la imagen que SE ANIMÓ (v4.671) ──
        //
        // `animationSourceOf` es el único sitio donde se decide qué imagen va al
        // motor de video, y la comprobación tiene que usar la misma. Hasta
        // v4.670 comparaba siempre contra `sourceImageUrl`, la foto ORIGINAL, y
        // eso rompía las escenas cuyo lienzo se había adaptado: el clip es 9:16
        // y la foto original es apaisada, así que la huella perceptual daba una
        // nota baja POR CONSTRUCCIÓN, no por deriva del modelo.
        //
        // El daño no era sólo una etiqueta equivocada. Una escena marcada
        // `failed` se regenera sola, y la regeneración parte de la MISMA imagen
        // adaptada: vuelve a fallar igual. Eran dos rondas de créditos de video
        // gastados en un problema que no existía y que no se podía arreglar así.
        //
        // Lo que sí conserva sentido es medir la adaptación contra el original:
        // de eso se encarga `verifyExpansion`, que recorta la región donde vive
        // la foto y sólo compara ahí. Son dos comprobaciones distintas y cada
        // una mira su par correcto.
        const comparisonUrl = animationSourceOf(scene);
        const srcResp = await fetch(comparisonUrl);
        if (!srcResp.ok) {
            return {
                state: 'unavailable', score: null, issues: [],
                frames: frames.map(({ at, position, url }) => ({ at, position, frameUrl: url })),
                reason: `No se pudo descargar la imagen de origen (${srcResp.status}).`
            };
        }
        const originalBuffer = Buffer.from(await srcResp.arrayBuffer());

        // ── Las regiones de marca se REMAPEAN al lienzo adaptado (v4.802) ──
        //
        // `brandRegions` se declara sobre la FOTO ORIGINAL (0-1), pero cuando la
        // escena se animó desde el lienzo adaptado, el clip y su referencia
        // tienen OTRA geometría: la foto vive centrada dentro del lienzo, con
        // bandas nuevas alrededor. Aplicar las coordenadas crudas recorta otro
        // lugar — el «San Simón HOTEL 0/10 · no es visible en ninguna de las
        // imágenes» del reporte era un recorte de baldosas, y ese falso 0/10
        // descalificaba y regeneraba la escena. La geometría exacta la guardó la
        // verificación de la expansión (`region` + tamaño del lienzo).
        let analysisForCheck = scene.analysis;
        const expGeo = scene.expansionReport?.verification;
        if (scene.expandedImageUrl && expGeo?.region && expGeo.width && expGeo.height
            && Array.isArray(scene.analysis?.brandRegions) && scene.analysis.brandRegions.length) {
            const r = expGeo.region;
            analysisForCheck = {
                ...scene.analysis,
                brandRegions: scene.analysis.brandRegions.map(b => ({
                    ...b,
                    x: (r.left + b.x * r.width) / expGeo.width,
                    y: (r.top + b.y * r.height) / expGeo.height,
                    w: b.w * r.width / expGeo.width,
                    h: b.h * r.height / expGeo.height
                }))
            };
        }

        return await checkSceneFidelity({
            originalBuffer,
            frames,
            analysis: analysisForCheck,
            // El tamaño del clip contra el de la imagen animada: una
            // proporción traspuesta es la fotografía girada 90° (v4.1029).
            clipSize: { width: probe?.width, height: probe?.height },
            // La secuencia densa y el peldaño (v4.1415): en `camara` un clip
            // «sólo cámara» es lo pedido, no un defecto de movimiento.
            temporal,
            strategy: scene.strategy || null
        });
    } catch (e) {
        console.error(`[REEL] fidelidad de la escena ${scene.id}:`, e.message);
        return {
            state: 'unavailable', score: null, issues: [], frames: [],
            reason: `No se pudo comprobar la fidelidad: ${e.message}`
        };
    }
};

/**
 * Despacha una escena `pending` SIN tarea en el proveedor, con RECLAMO (v4.800).
 *
 * Dos defectos reportados juntos («se queda pegado en 53 % y consume los
 * créditos») y los dos viven acá:
 *
 *  · `advanceScene` ignoraba una escena sin `kieJobId`, y el único punto que
 *    despachaba tras la adaptación estaba dentro del bloque de `expanding`:
 *    si el despacho fallaba una vez —o la invocación moría entre adaptar y
 *    despachar—, ningún tick posterior la retomaba y el Reel quedaba clavado
 *    en «Generando escenas» con la escena en «Pendiente» para siempre.
 *  · Ese despacho no tenía candado: el sondeo (cada 3 s), el cron y el webhook
 *    podían ver la misma escena lista A LA VEZ y crear DOS tareas de video —
 *    dos cobros por la misma escena.
 *
 * El reclamo optimista va sobre `attempts` porque es un entero exacto: dos
 * vueltas leen el mismo valor y sólo la que gana el UPDATE condicional crea la
 * tarea. (No sobre `updatedAt`: el driver de pg trunca los microsegundos y la
 * igualdad no casaría nunca.) Agotados los intentos, la escena queda en
 * `error` CON su motivo — un error visible se arregla; un «pendiente» eterno
 * sólo se puede mirar.
 */
const dispatchPendingScene = async (scene, { engineId = null, model = null } = {}) => {
    if (scene.status !== 'pending' || scene.kieJobId) return scene;
    // Una foto que «Requiere corrección» NO se anima (v4.1407): ni la versión
    // que no pasó el control ni la original en su lugar. Decide una persona.
    if (sceneImageBlocksAnimation(scene)) return scene;

    // Un fallo TÉCNICO esperando su turno (v4.1028): no se toca hasta que
    // venza la espera exponencial. No cuesta un peldaño ni una generación.
    if (scene.nextAttemptAt && new Date(scene.nextAttemptAt).getTime() > Date.now()) return scene;

    // ── Tope ESTRICTO de generaciones pagadas (v4.1028, v4.1029) ──
    //
    // Agotada la escalera la escena queda `exhausted` —sin clip, sin cobrar
    // más— y el Reel sigue con las demás hasta `incomplete`. Ya NO cae al
    // respaldo sin IA por su cuenta (v4.1029).
    if ((Number(scene.attempts) || 0) >= ABSOLUTE_PAID_CAP) {
        return markSceneExhausted(scene, `consumió sus ${scene.attempts} generaciones de video sin conseguir un clip utilizable`);
    }

    const { rows: claimed } = await db.query(
        `UPDATE "ReelScene" SET attempts = attempts + 1, "nextAttemptAt" = NULL, "updatedAt" = NOW()
          WHERE id = $1 AND status = 'pending' AND "kieJobId" IS NULL AND attempts = $2
          RETURNING *`,
        [scene.id, scene.attempts]
    );
    if (!claimed.length) return scene; // otra vuelta la tomó: no se paga dos veces

    try {
        return await dispatchScene(claimed[0], {
            engineId: engineId || claimed[0].engine,
            model: model || claimed[0].engineModel
        });
    } catch (e) {
        console.error(`[REEL] escena ${scene.id} no se pudo despachar:`, e.message);
        return handleProviderFailure(claimed[0], e, { taskFailed: false });
    }
};

// ── Un fallo del proveedor: técnico o definitivo (v4.1028) ──
//
// Hasta v4.1027 TODO fallo consumía un intento y el reintento mandaba el
// MISMO prompt: un límite de tasa o un 502 de la pasarela gastaban el
// presupuesto de la escena sin que la fotografía tuviera nada que ver. Ahora
// un fallo TRANSITORIO devuelve el intento reclamado, anota una espera
// exponencial (30 s, 2 min, 5 min) y deja la escena `pending` sin tocar la
// escalera; agotados esos reintentos, queda en `error` con un código TÉCNICO
// (recuperable con «Continuar», sin más créditos). Un fallo DEFINITIVO deja la
// escena en `error` con la estrategia anotada como probada, que es lo que hace
// que el siguiente avance suba un peldaño en vez de repetir.
//
// `taskFailed` distingue «no se pudo crear la tarea» (nada se cobró: el
// intento se devuelve siempre) de «la tarea se creó y falló» (el intento se
// devuelve sólo si el fallo fue transitorio).
const handleProviderFailure = async (scene, err, { taskFailed = false } = {}) => {
    const message = String(err?.message || err || 'fallo del proveedor').slice(0, 500);
    const kind = err?.kind === 'validation' ? 'validation' : classifyProviderFailure(message);
    const life = scene.lifecycle || {};
    const transientRetries = Number(life.transientRetries) || 0;

    await recordUsage({
        projectId: scene.projectId, clubId: scene.clubId, sceneId: scene.id,
        operation: 'scene.animate', provider: 'kie', model: scene.engineModel || null,
        units: 0, unit: 'credits', credits: 0, ms: 0, status: 'error',
        target: `Escena ${scene.position + 1}`,
        detail: `${taskFailed ? 'La tarea falló' : 'No se pudo crear la tarea'} (${kind === 'transient' ? 'transitorio' : kind === 'validation' ? 'petición inválida' : 'definitivo'}): ${message}`,
        meta: { kind: `failure_${kind}`, taskFailed, engine: scene.engine || null, estimatedCredits: 0, actualCredits: 0 }
    });

    // ── VALIDACIÓN: el payload era NUESTRO (v4.1030) ──
    //
    // No se reintenta a ciegas ni se sube de peldaño: la fotografía no falló,
    // falló lo que le mandamos. La generación reclamada se devuelve, la
    // estrategia NO se marca como probada y la escena queda en `error` con un
    // código técnico que «Continuar» reanuda con la MISMA estrategia — ya con
    // la petición corregida por la capa de capacidades.
    if (kind === 'validation') {
        const { rows } = await db.query(
            `UPDATE "ReelScene"
                SET status = 'error', "kieJobId" = NULL, "errorCode" = 'invalid_request', "nextAttemptAt" = NULL,
                    attempts = GREATEST(attempts - 1, 0),
                    "statusDetail" = $2, "updatedAt" = NOW()
              WHERE id = $1 RETURNING *`,
            [scene.id, `La petición al proveedor era inválida y no se envió: ${message}. Es un fallo nuestro, no de la fotografía: se corrige el payload y se continúa sin gastar una generación.`]
        );
        await touchLifecycle(scene.id, { event: { type: 'provider_failure', code: 'invalid_request', message, taskFailed, attemptsRolledBack: true } });
        return rows[0] || scene;
    }

    if (kind === 'transient' && transientRetries < MAX_TRANSIENT_RETRIES) {
        const waitSec = transientBackoffSec(transientRetries);
        const { rows } = await db.query(
            `UPDATE "ReelScene"
                SET attempts = GREATEST(attempts - 1, 0), status = 'pending', "kieJobId" = NULL,
                    "errorCode" = 'provider_transient',
                    "nextAttemptAt" = NOW() + ($2 || ' seconds')::interval,
                    "statusDetail" = $3, "updatedAt" = NOW()
              WHERE id = $1 RETURNING *`,
            [scene.id, String(waitSec), `El proveedor no respondió (${message}). Se reintenta en ${waitSec} s sin gastar una generación (${transientRetries + 1}/${MAX_TRANSIENT_RETRIES}).`]
        );
        await touchLifecycle(scene.id, {
            transientRetries: transientRetries + 1,
            event: { type: 'transient', message, waitSec, taskFailed, attemptsRolledBack: true }
        });
        return rows[0] || scene;
    }

    const code = kind === 'transient' ? 'dispatch_failed' : 'provider_rejected';
    const { rows } = await db.query(
        `UPDATE "ReelScene"
            SET status = 'error', "kieJobId" = NULL, "errorCode" = $2, "nextAttemptAt" = NULL,
                attempts = CASE WHEN $4 THEN attempts ELSE GREATEST(attempts - 1, 0) END,
                "statusDetail" = $3, "updatedAt" = NOW()
          WHERE id = $1 RETURNING *`,
        [
            scene.id, code,
            code === 'dispatch_failed'
                ? `El proveedor no respondió tras ${MAX_TRANSIENT_RETRIES} reintentos: ${message}. Se puede continuar sin gastar más créditos.`
                : `${taskFailed ? 'La tarea falló en el proveedor' : 'El proveedor rechazó la tarea'}: ${message}`,
            taskFailed
        ]
    );
    await touchLifecycle(scene.id, {
        strategyTried: isSceneStrategy(scene.strategy) ? scene.strategy : DEFAULT_SCENE_STRATEGY,
        event: { type: 'provider_failure', code, message, taskFailed }
    });
    return rows[0] || scene;
};

// Relanza una escena conservando su dirección. El `AND attempts = $3` es el
// mismo reclamo optimista de `dispatchPendingScene` (v4.800): dos vueltas que
// ven el mismo fallo de tarea a la vez relanzaban DOS veces — dos tareas, dos
// cobros. Sólo la que gana el UPDATE despacha.
//
// ── Y desde v4.1028 un relanzamiento CAMBIA DE ESTRATEGIA ──
//
// Mandar dos veces el mismo prompt al mismo motor devolvía dos veces el mismo
// defecto (era el caso del reporte: «consumió sus 2 generaciones»). Con
// `strategy` el prompt se REARMA —conservador: la pose se sostiene, vive el
// ambiente— y la versión del prompt sube, así que la llave de idempotencia es
// otra y el registro dice qué se pidió cada vez. El despacho va por
// `dispatchPendingScene`, que es quien reclama el intento y quien sabe
// distinguir un fallo técnico de uno definitivo.
const relaunchScene = async (scene, { auto = false, reason = null, strategy = null, plan = null } = {}) => {
    const currentStrategy = isSceneStrategy(scene.strategy) ? scene.strategy : DEFAULT_SCENE_STRATEGY;
    let nextStrat = isSceneStrategy(strategy) ? strategy : currentStrategy;
    // «Sólo cámara» ya no es una animación (v4.1418): se rearma localizada.
    if (SCENE_STRATEGIES[nextStrat]?.retired) nextStrat = 'conservador';

    // ── Regeneración por DIAGNÓSTICO (v4.1418) ──
    // El plan trae las correcciones del rechazo y cuánto mover la intensidad;
    // sin plan (relanzamiento técnico) se diagnostica acá. El prompt se
    // rearma SIEMPRE que haya algo que corregir: nunca el mismo prompt.
    const diag = plan || diagnoseScene(scene);
    const corrections = Array.isArray(diag.corrections) ? diag.corrections : [];
    const shift = Number(plan?.intensityShift) || 0;
    const analysis = { ...(scene.analysis || {}) };
    if (shift) analysis.resolvedIntensity = shiftIntensity(analysis.resolvedIntensity || DEFAULT_MOTION_INTENSITY, shift);
    if (corrections.length) analysis.lastCorrections = corrections;

    let prompt = scene.prompt;
    if (nextStrat !== currentStrategy || !prompt || corrections.length || shift) {
        const { rows: pr } = await db.query('SELECT direction, config FROM "ReelProject" WHERE id = $1', [scene.projectId]);
        const proj = pr[0] || {};
        prompt = composeScenePrompt({
            style: scene.style,
            durationSec: engineRequestDuration(scene.engine || scene.engineModel, scene.durationSec),
            analysis,
            musicStyle: proj.direction?.musicStyle || DEFAULT_MUSIC_STYLE,
            intensity: analysis.resolvedIntensity || proj.config?.motionIntensity || DEFAULT_MOTION_INTENSITY,
            strictPeople: proj.config?.strictPeople === false ? false : true,
            strategy: nextStrat,
            position: scene.position,
            corrections
        });
    }
    if (shift || corrections.length) {
        await db.query('UPDATE "ReelScene" SET analysis = $2 WHERE id = $1', [scene.id, JSON.stringify(analysis)]);
    }
    await touchLifecycle(scene.id, {
        extra: { lastDiagnosis: { causes: diag.causes || [], summary: plan?.reason || null, at: new Date().toISOString() } }
    });

    // ── Respaldo de PROVEEDOR (v4.1030) ──
    //
    // Sólo tras un rechazo DEFINITIVO del proveedor sobre este motor —no por
    // una nota de fidelidad, que es del contenido y sigue su escalera— y sólo
    // si hay un motor de respaldo disponible y permitido. Cuenta como una
    // generación paga más, dentro del mismo tope: cambiar de motor no abre
    // presupuesto nuevo.
    let fallback = scene.errorCode === 'provider_rejected' ? resolveFallbackEngine(scene.engine) : null;
    // El modelo ALTERNATIVO autorizado para el último intento (v4.1418,
    // `REEL_ALT_ENGINE`): sólo si está disponible; dentro del mismo tope.
    if (!fallback && plan?.altEngine && isEngineAvailable(plan.altEngine) && VIDEO_ENGINES[plan.altEngine]) {
        fallback = { id: plan.altEngine, model: VIDEO_ENGINES[plan.altEngine].model, label: VIDEO_ENGINES[plan.altEngine].label };
    }
    const nextEngineId = fallback?.id || scene.engine;
    const nextModel = fallback?.model || scene.engineModel;

    const { rows } = await db.query(
        `UPDATE "ReelScene"
         SET status = 'pending', "statusDetail" = $2, "kieJobId" = NULL,
             strategy = $4, prompt = $5, "promptVersion" = COALESCE("promptVersion", 1) + 1,
             engine = COALESCE($6, engine), "engineModel" = COALESCE($7, "engineModel"),
             "errorCode" = NULL, "nextAttemptAt" = NULL, "updatedAt" = NOW()
         WHERE id = $1 AND attempts = $3 AND status <> 'pending' RETURNING *`,
        [
            scene.id,
            auto ? `Regenerando la escena: ${reason}${fallback ? ` · modelo: ${fallback.label}` : ''}` : (reason || null),
            scene.attempts, nextStrat, prompt,
            fallback ? nextEngineId : null, fallback ? nextModel : null
        ]
    );
    if (!rows.length) return scene; // otra vuelta la relanzó primero
    await touchLifecycle(scene.id, {
        event: {
            type: 'relaunch', auto, reason: reason || null, from: currentStrategy, to: nextStrat, promptVersion: rows[0].promptVersion,
            ...(fallback ? { engineFrom: scene.engine, engineTo: nextEngineId } : {})
        }
    });
    return dispatchPendingScene(rows[0], { engineId: rows[0].engine, model: rows[0].engineModel });
};

// ── Qué se hace con una escena SIN clip utilizable (v4.1028) ──
//
// El único punto de ejecución de `planSceneRecovery`: lo comparten el avance
// automático (una escena en `error` al final de la pasada), «Continuar N
// escenas pendientes» y el botón por escena. Los fallos TÉCNICOS
// (`cancelled`, `dispatch_failed`, `fallback_failed`) se reanudan con la MISMA
// estrategia —no fue la fotografía la que falló—; los demás suben la
// escalera o caen al respaldo, según el plan.
const recoverScene = async (scene, { auto = true, reason = null, forceStrategy = null } = {}) => {
    const technical = SCENE_FAILURE_CODES[scene.errorCode]?.kind === 'technical';
    // La regeneración inteligente es del Reel (v4.1415).
    let smart = true;
    try {
        const { rows: pc } = await db.query('SELECT config FROM "ReelProject" WHERE id = $1', [scene.projectId]);
        smart = pc[0]?.config?.smartRegeneration !== false;
    } catch { /* sin config se asume la de fábrica */ }
    const plan = planSceneRecovery(scene, { now: new Date(), forceStrategy, smart: auto ? smart : true });

    if (plan.action === 'skip') return { scene, plan, did: 'skip' };

    if (plan.action === 'wait') {
        if (auto) return { scene, plan, did: 'wait' };
        // A mano no se espera: la persona pidió continuar ahora.
        const { rows } = await db.query(
            `UPDATE "ReelScene" SET status = 'pending', "kieJobId" = NULL, "nextAttemptAt" = NULL, "errorCode" = NULL, "updatedAt" = NOW()
              WHERE id = $1 RETURNING *`, [scene.id]);
        return { scene: await dispatchPendingScene(rows[0] || scene), plan, did: 'relaunch' };
    }

    // Un respaldo sin IA que falló técnicamente sólo se reintenta A MANO
    // (v4.1029): el avance automático no vuelve a componer un paneo por su
    // cuenta. Quien lo pidió expresamente lo vuelve a pedir con «Continuar».
    if (scene.errorCode === 'fallback_failed' && !forceStrategy) {
        if (auto) return { scene, plan, did: 'skip' };
        return { scene: await fallbackSceneSafely(scene, reason || 'reintento del respaldo sin IA'), plan, did: 'fallback' };
    }

    if (technical && !forceStrategy && plan.action === 'retry_paid') {
        // El proveedor no respondió o se canceló: se vuelve a pedir lo MISMO,
        // con el reclamo y el tope de `dispatchPendingScene`.
        const { rows } = await db.query(
            `UPDATE "ReelScene" SET status = 'pending', "kieJobId" = NULL, "nextAttemptAt" = NULL, "errorCode" = NULL,
                    "statusDetail" = $2, "updatedAt" = NOW()
              WHERE id = $1 AND status <> 'pending' RETURNING *`,
            [scene.id, reason || 'Se reanuda tras un fallo técnico del proveedor']);
        if (!rows.length) return { scene, plan, did: 'skip' };
        await touchLifecycle(scene.id, { event: { type: 'resume_technical', reason: reason || null, code: scene.errorCode } });
        return { scene: await dispatchPendingScene(rows[0]), plan, did: 'relaunch' };
    }

    if (plan.action === 'retry_paid') {
        const next = await relaunchScene(scene, { auto, reason: reason || plan.reason, strategy: plan.strategy, plan });
        return { scene: next, plan, did: 'relaunch' };
    }

    // Escalera agotada (v4.1029): sin respaldo automático. La escena queda
    // `exhausted` y espera a una persona; si ya lo está, no se toca.
    if (plan.action === 'exhausted') {
        if (scene.status === 'error' && scene.errorCode === 'exhausted' && !scene.videoUrl) return { scene, plan, did: 'exhausted' };
        return { scene: await markSceneExhausted(scene, reason || plan.reason), plan, did: 'exhausted' };
    }

    // `fallback` SÓLO llega con `forceStrategy: 'fotografico'`: es la elección
    // expresa de una persona, no un respaldo del motor.
    // Desde v4.1415 también llega SOLO, como último peldaño de la escalera
    // (`plan.automatic`).
    if (plan.action === 'fallback' && (forceStrategy === 'fotografico' || plan.automatic)) {
        const next = await fallbackSceneSafely(scene, reason || plan.reason);
        return { scene: next, plan, did: 'fallback' };
    }
    return { scene, plan, did: 'skip' };
};

// Hace avanzar UNA escena consultando al proveedor.
const advanceScene = async (scene) => {
    if (SCENE_STATUSES[scene.status]?.terminal) return scene;
    // La adaptación del lienzo la resuelve `advanceSceneExpansion`, antes.
    if (scene.status === 'expanding') return scene;
    // Sin tarea creada no hay nada que sondear — pero una escena `pending` sin
    // tarea es una escena que NADIE despachó (v4.800): se despacha acá, con
    // reclamo, en vez de devolverla intacta para siempre. Era el «pegado en
    // 53 %» reportado: el despacho tras la adaptación falló una vez y ningún
    // tick posterior lo reintentaba.
    if (!scene.kieJobId) return dispatchPendingScene(scene);

    const task = await getKieVideoTask(scene.kieJobId);

    if (task.state === 'success') {
        // Algunos modelos devuelven una portada junto al video; es lo que
        // habilita la comprobación de fidelidad. Cuando no viene, no se
        // inventa: la comprobación queda como no realizada.
        const poster = extractPosterUrl(task.raw);
        return ingestScene(scene, task.videoUrl, poster);
    }

    if (task.state === 'failed') {
        await db.query('UPDATE "ReelScene" SET "kieRaw" = $2 WHERE id = $1', [scene.id, JSON.stringify(task.raw || null)]);
        // Técnico o definitivo lo decide `handleProviderFailure` (v4.1028): un
        // fallo transitorio devuelve el intento y espera; uno definitivo deja
        // la escena en `error` y el avance del proyecto sube la escalera —o
        // cae al respaldo— con el mismo criterio que el resto.
        console.warn(`[REEL] escena ${scene.id} falló en el proveedor (${task.failMsg}).`);
        const after = await handleProviderFailure(scene, new Error(task.failMsg || 'fallo del proveedor'), { taskFailed: true });
        if (after.status === 'error' && after.errorCode === 'provider_rejected') {
            try {
                const r = await recoverScene(after, { auto: true, reason: task.failMsg || 'el proveedor rechazó la tarea' });
                return r.scene;
            } catch (e) {
                console.error(`[REEL] escena ${scene.id}: la recuperación tras el fallo no pudo lanzarse:`, e.message);
                return after;
            }
        }
        return after;
    }

    const next = task.state === 'queued' ? 'generating' : 'rendering';
    if (next === scene.status) return scene;
    const { rows } = await db.query(
        `UPDATE "ReelScene" SET status = $2, "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
        [scene.id, next]
    );
    return rows[0];
};

// Busca una URL de portada en la respuesta del proveedor. Las pasarelas la
// nombran de varias formas y muchas no la mandan; devolver null es un resultado
// legítimo, no un fallo.
const extractPosterUrl = (raw) => {
    try {
        let result = {};
        const rj = raw?.data?.resultJson ?? raw?.data?.result;
        if (typeof rj === 'string' && rj.length) { try { result = JSON.parse(rj); } catch { result = {}; } }
        else if (rj && typeof rj === 'object') result = rj;
        const candidate = Object.keys(result).length ? result : (raw?.data?.output || {});
        const url = candidate.coverUrl || candidate.cover_url || candidate.posterUrl
            || candidate.poster_url || candidate.thumbnailUrl || candidate.thumbnail_url
            || (Array.isArray(candidate.coverUrls) ? candidate.coverUrls[0] : null)
            || (Array.isArray(candidate.thumbnails) ? candidate.thumbnails[0] : null);
        return typeof url === 'string' && url.startsWith('http') ? url : null;
    } catch { return null; }
};

// ─── Rótulos en pantalla ───────────────────────────────────────────────────
//
// Compone los PNG de los rótulos y calcula su ventana en la línea de tiempo.
// Devuelve `[]` cuando el preset no lleva texto, cuando no hay textos escritos
// o cuando la composición falla: un Reel sin rótulos es una pieza válida, y
// perder el montaje entero por un rótulo sería el intercambio equivocado.
//
// El mismo criterio de degradación que `fallbackDirection` y que la música: lo
// accesorio no puede tumbar lo principal.
const buildSceneOverlays = async (project, scenes) => {
    if (!project.config?.onScreenText) return [];

    const texts = project.config?.sceneTexts;
    if (!Array.isArray(texts) || !texts.some(Boolean)) return [];

    try {
        const tier = resolveTier(project.format, project.qualityTier);
        const ordered = [...scenes].sort((a, b) => a.position - b.position);

        // Las ventanas se calculan sobre las duraciones REALES de las escenas,
        // no sobre las previstas: si el usuario acortó una desde la
        // previsualización, el rótulo tiene que moverse con ella.
        const windows = sceneTextWindows({
            scenes: ordered.map(s => ({ durationSec: Number(s.durationSec) })),
            overlaps: ordered.slice(0, -1).map(s => TRANSITIONS[s.transitionOut]?.overlap ?? 0.5)
        });

        const out = [];
        for (const [i, scene] of ordered.entries()) {
            const text = texts[scene.sourceIndex] ?? texts[i];
            const win = windows[i];
            if (!text || !win) continue;
            const png = await renderTextOverlay({
                text, width: tier.width, height: tier.height
            });
            if (png) out.push({ buffer: png.buffer, ...win, text });
        }
        return out;
    } catch (e) {
        console.error('[REEL] no se pudieron componer los rótulos:', e.message);
        await appendNote(project.id,
            `Los textos en pantalla no se pudieron componer (${e.message}). El Reel se montó sin ellos.`);
        return [];
    }
};

// ─── Tarjeta de cierre ─────────────────────────────────────────────────────
//
// La placa institucional del final: quién convoca, qué se pide y a dónde ir.
// Se compone, se convierte en un clip quieto y se sube; devuelve la forma que
// espera `buildEditSpec` o `null`.
//
// DEGRADA COMO TODO LO ACCESORIO: si algo falla, se anota y el Reel se monta
// sin cierre. Es una pieza válida sin él.
//
// NO INVENTA NADA: el nombre del club, el distrito y la URL salen de la base y
// del formulario. Lo que no exista, no se escribe — un cierre con una URL
// inventada es peor que un cierre sin URL.
const CLOSING_CARD_SEC = 3;

const buildClosingClip = async (project) => {
    if (!project.config?.closingCard) return null;

    // ── La tarjeta se compone UNA vez por proyecto (v4.786) ──
    //
    // No depende de nada que cambie entre intentos de montaje —club, distrito,
    // CTA y URL están fijados desde la creación—, y hasta v4.785 se
    // re-renderizaba y re-subía EN CADA intento: otra corrida de ffmpeg dentro
    // de la misma invocación que después necesita todo su presupuesto para el
    // montaje. Con el clip cacheado, el reintento de un montaje que agotó el
    // tiempo no vuelve a pagar este paso.
    const cached = project.config?.closingClip;
    if (cached?.videoUrl) {
        return { videoUrl: cached.videoUrl, durationSec: cached.durationSec || CLOSING_CARD_SEC, transitionOut: 'fade' };
    }

    try {
        const entity = await entityFor(project);
        const emergency = project.config?.emergency || null;
        const tier = resolveTier(project.format, project.qualityTier);

        // El mensaje sale del llamado a la acción que eligió el usuario. Con
        // varios se toma el primero: una placa que se ve tres segundos admite
        // una sola petición, y enumerar tres diluye las tres.
        const firstCta = emergency?.ctas?.[0];
        const ctaLabel = firstCta ? CTA_TYPES[firstCta]?.imperative : null;
        const copy = defaultClosingCopy({ ctaLabel });

        // El logotipo del club, si lo tiene. Se descarga acá y no se pasa por
        // URL porque `renderClosingCard` compone píxeles, no documentos.
        let logoBuffer = null;
        if (entity.logoUrl) {
            try {
                const resp = await fetch(entity.logoUrl);
                if (resp.ok) logoBuffer = Buffer.from(await resp.arrayBuffer());
            } catch {
                // Sin logotipo la tarjeta sigue diciendo quién convoca, por su
                // nombre. No vale la pena perderla por una imagen.
            }
        }

        const card = await renderClosingCard({
            width: tier.width, height: tier.height,
            headline: copy.headline,
            message: copy.message,
            clubName: entity.clubName || null,
            districtName: entity.districtName || null,
            url: emergency?.contactUrl || null,
            logoBuffer
        });

        const clip = await renderCardClip(card.buffer, {
            width: tier.width, height: tier.height,
            fps: 30, durationSec: CLOSING_CARD_SEC
        });

        const upload = await uploadBuffer(
            clip,
            `clubs/${project.clubId || 'global'}/reels/closing/${project.id}-${Date.now()}.mp4`,
            'video/mp4'
        );

        // Se guarda para los intentos siguientes. Si la escritura falla, el
        // clip de este intento sirve igual — se pagará una vez más, no se
        // pierde el montaje.
        await db.query(
            `UPDATE "ReelProject" SET config = config || $2::jsonb, "updatedAt" = NOW() WHERE id = $1`,
            [project.id, JSON.stringify({ closingClip: { videoUrl: upload.url, durationSec: CLOSING_CARD_SEC } })]
        ).catch(e => console.warn('[REEL] no se pudo cachear la tarjeta de cierre:', e.message));

        return {
            videoUrl: upload.url,
            durationSec: CLOSING_CARD_SEC,
            transitionOut: 'fade'
        };
    } catch (e) {
        console.error('[REEL] no se pudo componer la tarjeta de cierre:', e.message);
        await appendNote(project.id,
            `La tarjeta de cierre no se pudo componer (${e.message}). El Reel se montó sin ella.`);
        return null;
    }
};

// Lanza el montaje. Sólo se llama con todas las escenas terminadas.
/**
 * El atajo del outro (v4.1245): pegarlo sobre el Reel ya montado sin outro
 * —la BASE— en vez de rehacer la pieza entera desde las escenas. Decide
 * `pickMontagePath` (puro, en `reelOutroAppend.js`); devuelve `null` cuando
 * hay que montar entero, y entonces sigue el camino de siempre.
 *
 * Si el atajo falla RÁPIDO (una descarga, un archivo ilegible) se monta
 * entero y se anota; si falla después de gastar tiempo, el error se dice: un
 * montaje completo ya no entraría en lo que queda de la invocación.
 */
const OUTRO_SHORTCUT_FALLBACK_MS = 30_000;
const OUTRO_APPEND_TIMEOUT_MS = Number(process.env.REEL_OUTRO_APPEND_TIMEOUT_MS) || 200_000;

const montarAtajoDelOutro = async (project, spec, camino) => {
    if (!camino || camino.mode === 'full') {
        if (spec.outro?.src) console.log(`[REEL] ${project.id} outro: montaje completo — ${camino.reason}`);
        return null;
    }
    console.log(`[REEL] ${project.id} outro: ${camino.mode} — ${camino.reason}`);
    const empezo = Date.now();
    const fetchBuffer = fetchBufferWithTimeout();
    try {
        let output;
        if (camino.mode === 'restore') {
            const buffer = await fetchBuffer(camino.base.url, 'el video base del Reel');
            output = {
                buffer, posterBuffer: null,
                expectedDurationSec: camino.base.durationSec,
                hasMusic: camino.base.hasAudio !== false,
                notes: ['Outro quitado: el video vuelve a ser el montaje sin outro, sin volver a codificar ninguna escena.'],
            };
        } else {
            output = await appendOutroToBase({
                baseUrl: camino.base.url, outro: spec.outro, fetchBuffer, timeoutMs: OUTRO_APPEND_TIMEOUT_MS,
            });
            // Un máster usado como base queda guardado como tal, con su huella:
            // la próxima vez la comparación es exacta.
            if (camino.base.source !== 'base') {
                output.baseStamp = baseRecord({
                    url: camino.base.url, s3Key: camino.base.s3Key,
                    probe: { durationSec: camino.base.durationSec, width: project.width, height: project.height, hasAudio: project.hasAudio },
                    key: baseMontageKey(spec), stampedAt: camino.base.stampedAt,
                });
            }
        }
        return { mode: 'local', provider: 'ffmpeg', output, attempted: [] };
    } catch (e) {
        if (Date.now() - empezo < OUTRO_SHORTCUT_FALLBACK_MS) {
            console.warn(`[REEL] ${project.id} el atajo del outro falló (${e.message}); se monta entero.`);
            await appendNote(project.id, `No se pudo pegar el outro sobre el video ya montado (${e.message}). Se montó el Reel entero.`);
            return null;
        }
        throw e;
    }
};

const submitAssembly = async (project, scenes, { outroEnDosPasos = false } = {}) => {
    // El montaje acepta `ready`, `needs_review` y `fallback_ready` (v4.1028):
    // lo que decide es el ESTADO, no que haya una URL — una escena en `error`
    // con un clip viejo colgado no entra.
    const usable = scenes
        .filter(s => hasUsableClip(s))
        .sort((a, b) => a.position - b.position);

    // Cuántas escenas TIENE que haber es lo que se guardó al crear el Reel, no
    // una constante: con cuatro fotos, comparar contra 3 daba por completo un
    // montaje al que le falta una escena, y el Reel salía con un hueco. Se cae
    // al conteo de escenas de la propia fila para los Reels creados antes de
    // que `sceneCount` existiera.
    const expected = Number(project.config?.sceneCount) || scenes.length || SCENE_COUNT;

    if (usable.length < expected) {
        // INCOMPLETO, no error, cuando hay algo que conservar (v4.1028): las
        // escenas con clip están guardadas y «Continuar» retoma sólo las que
        // faltan.
        const { rows } = await db.query(
            `UPDATE "ReelProject" SET status = $3, "statusDetail" = $2,
                    config = COALESCE(config, '{}'::jsonb) - 'renderClaimAt', "updatedAt" = NOW()
              WHERE id = $1 RETURNING *`,
            [project.id,
                `${usable.length} de ${expected} escenas listas: faltan ${expected - usable.length} para montar el Reel. ` +
                `Las ${usable.length} listas están guardadas y no vuelven a consumir créditos.`,
                usable.length > 0 ? 'incomplete' : 'error']
        );
        return rows[0];
    }

    // ── UN montaje a la vez (v4.786) ──
    //
    // El montaje local es SÍNCRONO dentro de la invocación y ahora puede durar
    // hasta 4 minutos. Las tres vías que llaman a `advance` —el sondeo del
    // navegador cada 3 s, el cron y el webhook— veían durante esos minutos un
    // proyecto en `assembling` sin `renderJobId` (el modo local no crea job) y
    // cada una relanzaba OTRO montaje completo del mismo Reel: invocaciones y
    // codificaciones en paralelo para producir el mismo archivo.
    //
    // Es el mismo UPDATE condicional de `sideTracksAt`, con marca propia en
    // `config` — no sobre `updatedAt`, que lo mueve cualquier nota y dejaría el
    // candado sin vencer nunca. La ventana (6 min) supera al montaje más largo
    // permitido (240 s): si el proceso murió sin liberar, el siguiente sondeo
    // pasada la ventana lo reintenta solo. Todos los caminos que terminan un
    // intento —éxito, fallo, job alojado creado, relanzamiento manual— liberan
    // la marca para no hacer esperar 6 minutos a un reintento legítimo.
    const { rows: claimed } = await db.query(
        `UPDATE "ReelProject"
            SET config = jsonb_set(COALESCE(config, '{}'::jsonb), '{renderClaimAt}', to_jsonb(NOW()::text)),
                "updatedAt" = NOW()
          WHERE id = $1
            AND (config->>'renderClaimAt' IS NULL
                 OR (config->>'renderClaimAt')::timestamptz < NOW() - INTERVAL '6 minutes')
          RETURNING id`,
        [project.id]
    );
    if (!claimed.length) {
        // Otro proceso está montando este Reel ahora mismo. No es un error:
        // se devuelve la fila tal cual y el sondeo siguiente verá el resultado.
        return project;
    }

    // ── Narración ──
    //
    // Normalmente ya está: se genera en paralelo con los clips desde v4.669
    // (`advanceSideTracks`). Esto es la red de seguridad para el Reel cuyo
    // intento anterior falló o que se creó con una versión previa — y para el
    // montaje relanzado a mano, que puede llegar acá sin haber pasado por un
    // sondeo. Sincroniza contra `config.timing.finalDurationSec`, el mismo
    // número en los dos caminos.
    let narration = await fetchNarration(project.id);
    if (!narration && project.config?.narration?.enabled) {
        narration = await produceNarration(project, usable);
    }

    // ── Rótulos en pantalla (v4.783) ──
    //
    // Se componen ACÁ y no al crear el Reel, por dos motivos. Uno: dependen de
    // la duración FINAL de cada escena, que puede haber cambiado si el usuario
    // la ajustó desde la previsualización. Dos: no cuestan créditos de video ni
    // esperan a ningún proveedor de imágenes, así que ponerlos en el camino
    // crítico de la creación sólo alargaría la espera inicial.
    //
    // Los TEXTOS, en cambio, se escribieron en paralelo con los clips y viven en
    // `config.sceneTexts`: volver a pedirlos en cada montaje gastaría una
    // llamada de texto por reintento y podría cambiar lo que la pieza dice entre
    // dos renders del MISMO Reel.
    const textOverlays = await buildSceneOverlays(project, usable);

    // ── La tarjeta de cierre ──
    //
    // Se compone acá y se sube a S3 como un clip más, porque `buildEditSpec`
    // trabaja con URLs: los adaptadores alojados descargan cada clip, y el local
    // también. Devolver un búfer obligaría a un camino especial en cada
    // proveedor.
    //
    // Va DESPUÉS de las escenas y con fundido de entrada, como una escena más:
    // no es un añadido pegado al final, es el último plano de la pieza.
    const closingClip = await buildClosingClip(project);

    // ── El outro (v4.1032) ──
    //
    // Va DESPUÉS de la tarjeta de cierre y con su propia transición. Si nunca
    // se pudo medir, se mide ahora: la duración es lo que fija dónde termina
    // la pieza y no se adivina. Si el archivo no sirve, el Reel se monta sin
    // outro y se anota — una pieza sin cierre es válida, una pieza sin montar
    // no.
    let outroClip = null;
    if (project.config?.outro?.enabled && project.config.outro.url) {
        let outroCfg = project.config.outro;
        if (!outroCfg.measuredAt) {
            const measured = await measureOutroAsset(outroCfg.url);
            if (measured) {
                outroCfg = normalizeOutroConfig(outroCfg, { previous: outroCfg, measured });
                await db.query(
                    `UPDATE "ReelProject" SET config = config || $2::jsonb WHERE id = $1`,
                    [project.id, JSON.stringify({ outro: outroCfg })]
                ).catch(e => console.warn('[REEL] no se pudo guardar la medición del outro:', e.message));
            }
        }
        outroClip = outroClipFor(outroCfg);
        if (!outroClip) {
            await appendNote(project.id,
                `El outro no se pudo montar (${outroView(outroCfg)?.problems?.join(' ') || 'archivo no medible'}). El Reel se montó sin él.`);
        }
    }

    const spec = buildEditSpec({
        scenes: [
            ...usable.map(s => ({
                videoUrl: s.videoUrl,
                durationSec: Number(s.durationSec),
                transitionOut: s.transitionOut
            })),
            ...(closingClip ? [closingClip] : [])
        ],
        tier: resolveTier(project.format, project.qualityTier),
        soundtrackUrl: project.musicUrl || null,
        voice: narration ? {
            src: narration.audioUrl,
            leadIn: narration.timing?.leadInSec ?? 0.35,
            stretch: narration.timing?.stretch ?? 1
        } : null,
        textOverlays,
        outro: outroClip,
        callbackUrl: `${process.env.APP_URL || 'https://app.clubplatform.org'}/api/content-studio/reel-webhook`
    });

    // El spec se guarda SIN los búferes de los rótulos. Un PNG de 1080×1920
    // serializado a JSON son ~70 KB en base64, y con cinco escenas eso mete
    // 350 KB de imagen en una fila que se lee en cada listado de la Biblioteca.
    // Lo que hace falta para diagnosticar es CUÁNDO aparece cada rótulo y qué
    // dice, no sus píxeles.
    const paraGuardar = (sp) => ({
        ...sp,
        textOverlays: (sp.textOverlays || []).map(o => ({
            startSec: o.startSec, endSec: o.endSec, text: o.text || null
        }))
    });
    const guardarSpec = (sp) => db.query(
        `UPDATE "ReelProject" SET status = 'assembling', "statusDetail" = NULL, "renderSpec" = $2, "updatedAt" = NOW() WHERE id = $1`,
        [project.id, JSON.stringify(paraGuardar(sp))]
    );

    // ── El outro, sin rehacer la pieza entera (v4.1245-v4.1246) ──
    //
    // Con una base al día (el Reel montado sin outro), el outro se PEGA encima.
    // Sin ella, el remontaje se hace en DOS PASOS: primero la base —la pieza
    // sin outro, que es lo que ya entraba en el tiempo— y, en la llamada
    // siguiente, el outro encima. Montar todo junto no entra en el vCPU de la
    // función: es el «se agotó el tiempo (224s)» del reporte.
    //
    // ⚠️ El spec que se GUARDA es el que se va a montar: el sello del máster
    // sale de él (v4.1049). Guardar el spec con outro y montar la base
    // sellaría un archivo sin cierre como si lo llevara.
    const camino = spec.outro?.src || project.config?.base ? pickMontagePath({ spec, project, narration }) : null;
    let specMontaje = spec;
    let baseLista = false;
    const pasarABase = () => {
        if (outroEnDosPasos && spec.outro?.src) {
            specMontaje = specWithoutOutro(spec);
            baseLista = true;
        }
    };
    if (camino?.mode === 'full') pasarABase();
    await guardarSpec(specMontaje);

    let submitted;
    const renderStartedAt = Date.now();
    try {
        submitted = await montarAtajoDelOutro(project, spec, camino);
        if (!submitted && camino && camino.mode !== 'full' && !baseLista) {
            // El atajo falló rápido: base primero, si esta vía lo admite.
            pasarABase();
            if (baseLista) await guardarSpec(specMontaje);
        }
        if (!submitted) submitted = await submitRender(specMontaje, project.config?.renderProvider || null);
        // Con montaje local el trabajo YA está hecho cuando esto vuelve, así
        // que el tiempo medido es el del render completo. Con un proveedor
        // alojado es sólo el de crear el trabajo, y se dice en el detalle.
        await recordUsage({
            projectId: project.id, clubId: project.clubId,
            operation: 'render.compose',
            provider: submitted.mode === 'local' ? 'ffmpeg' : 'render',
            model: submitted.provider,
            units: submitted.mode === 'local' ? (Date.now() - renderStartedAt) / 1000 : 0,
            unit: 'seconds',
            ms: Date.now() - renderStartedAt,
            target: 'Montaje final',
            detail: submitted.mode === 'local'
                ? `${usable.length} clips · ${project.config?.timing?.finalDurationSec || '?'}s`
                : `Trabajo creado en ${submitted.provider}; el tiempo de render corre en el proveedor.`
        });
    } catch (e) {
        console.error(`[REEL] ${project.id} montaje no se pudo lanzar:`, e.message);
        await recordUsage({
            projectId: project.id, clubId: project.clubId,
            operation: 'render.compose', provider: 'ffmpeg',
            ms: Date.now() - renderStartedAt, status: 'error', detail: e.message,
            target: 'Montaje final'
        });
        // El diagnóstico técnico se guarda en la fila, no sólo en el log: un
        // «no se pudo montar» sin el comando, el código de salida y la cola de
        // stderr obliga a reproducir el fallo a ciegas. Lo lee el panel de
        // administración; al usuario se le sigue mostrando el mensaje llano.
        if (e.diagnostics?.length) {
            await db.query(
                `UPDATE "ReelProject" SET "renderRaw" = $2, "updatedAt" = NOW() WHERE id = $1`,
                [project.id, JSON.stringify({ failedAt: new Date().toISOString(), diagnostics: e.diagnostics })]
            ).catch(() => { /* el diagnóstico no puede tumbar el manejo del error */ });
        }
        const { rows } = await db.query(
            `UPDATE "ReelProject" SET status = 'error', "statusDetail" = $2,
                    config = COALESCE(config, '{}'::jsonb) - 'renderClaimAt',
                    "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
            [project.id, e.code === 'NO_RENDER_PROVIDER'
                ? `${e.message} Las escenas están listas y se pueden descargar por separado.`
                : `No se pudo montar el Reel: ${e.message}`]
        );
        return rows[0];
    }

    // Que un proveedor fallara y lo salvara el siguiente es justo lo que hay
    // que poder ver después: va al historial del proyecto.
    for (const note of submitted.attempted || []) {
        await appendNote(project.id, `Montaje: falló ${note}; se usó ${submitted.provider}.`);
    }

    // ── Montaje local: ya está hecho cuando `submitRender` vuelve ──
    if (submitted.mode === 'local') {
        for (const note of submitted.output.notes || []) await appendNote(project.id, note);
        await db.query(
            'UPDATE "ReelProject" SET "renderProvider" = $2, "updatedAt" = NOW() WHERE id = $1',
            [project.id, submitted.provider]
        );
        const { rows: fresh } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [project.id]);
        const fila = await ingestLocalReel(fresh[0], submitted.output);
        // Primer paso de dos: la base quedó montada y falta pegar el outro.
        // No es una columna: describe ESTA operación (`remountOutcome`).
        if (baseLista && fila) {
            await appendNote(project.id, 'Primer paso: el Reel se montó sin outro y quedó guardado como base. El outro se pega encima en el paso siguiente.');
            return { ...fila, __baseLista: true };
        }
        return fila;
    }

    // ── Montaje alojado: crea el trabajo y se sondea ──
    const { rows } = await db.query(
        `UPDATE "ReelProject"
         SET status = 'assembling', "renderProvider" = $2, "renderJobId" = $3, "statusDetail" = NULL,
             config = COALESCE(config, '{}'::jsonb) - 'renderClaimAt',
             "updatedAt" = NOW()
         WHERE id = $1 RETURNING *`,
        [project.id, submitted.provider, submitted.jobId]
    );
    return rows[0];
};

/**
 * Un Reel con escenas SUSTITUIDAS no queda «listo» (v4.787).
 *
 * `validateReelFile` mira el archivo —resolución, duración, audio, tasa de
 * bits— y por eso daba `ready` a una pieza impecable cuyas tres escenas eran la
 * fotografía con la cámara paseando por encima. La ficha decía «Reel listo» y
 * cada escena «Fidelidad: 10/10»: es literalmente la captura del defecto
 * reportado. El archivo estaba bien; lo que no estaba bien era el contenido, y
 * eso el validador del contenedor no lo puede ver.
 *
 * Baja el veredicto a `needs_review` y lo DICE con el número de escenas. El
 * Reel se entrega igual —tiene archivo y se puede publicar—; lo que cambia es
 * que quien pidió escenas vivas se entera de cuáles no lo son.
 */
const foldSubstitutedScenes = async (projectId, quality) => {
    try {
        const { rows } = await db.query(
            `SELECT position FROM "ReelScene"
              WHERE "projectId" = $1 AND fidelity->>'substituted' = 'true'
              ORDER BY position`,
            [projectId]
        );
        // ── Las escenas CONSERVADAS con defecto también bajan el veredicto ──
        //
        // (v4.799) Hasta acá sólo plegaban las sustituidas, y el reporte trajo
        // la contradicción con captura: la insignia decía «Reel listo» mientras
        // una tarjeta de escena gritaba «REQUIERE REGENERACIÓN» — un clip
        // animado conservado en `needs_review` (marca alterada, rostros) no
        // plegaba nada. Las dos cosas no pueden decirse a la vez: el Reel se
        // entrega igual, pero su estado dice que hay algo que mirar y CUÁLES.
        const { rows: revisar } = await db.query(
            `SELECT position, "statusDetail" FROM "ReelScene"
              WHERE "projectId" = $1 AND status = 'needs_review'
                AND COALESCE(fidelity->>'substituted', 'false') <> 'true'
              ORDER BY position`,
            [projectId]
        );
        if (!rows.length && !revisar.length) return quality;
        const failures = [...(quality.failures || [])];
        if (rows.length) {
            const cuales = rows.map(r => r.position + 1).join(', ');
            failures.push(
                `${rows.length} escena(s) (${cuales}) son la fotografía en movimiento cinematográfico, sin IA: ` +
                `el motor no conservó la fotografía con ninguna estrategia y se resolvieron sin gastar más créditos. ` +
                `Las generaciones consumidas están anotadas en cada escena. ` +
                `Se pueden volver a intentar una a una desde la línea de tiempo.`
            );
        }
        if (revisar.length) {
            const cuales = revisar.map(r => r.position + 1).join(', ');
            failures.push(
                `${revisar.length} escena(s) (${cuales}) quedaron animadas pero con un defecto medido — ` +
                `revisá su tarjeta antes de publicar.`
            );
        }
        return {
            ...quality,
            verdict: 'needs_review',
            substitutedScenes: rows.length,
            reviewScenes: revisar.length,
            failures
        };
    } catch (e) {
        // El estado del Reel no puede depender de esta consulta.
        console.warn(`[REEL] ${projectId}: no se pudo comprobar si hay escenas sustituidas: ${e.message}`);
        return quality;
    }
};

/**
 * ⚠️ EL SELLO DEL MÁSTER (v4.1049).
 *
 * Qué lleva el ARCHIVO que acaba de quedar en `videoUrl`. Se escribe en el
 * MISMO `UPDATE` que el archivo y su duración medida, así que es atómico con
 * él: un montaje que no terminó no puede sellar nada.
 *
 * Hasta v4.1048 esa pregunta se le hacía al `renderSpec`, que se escribe al
 * EMPEZAR el montaje — o sea la INTENCIÓN. Con un montaje fallido la fila
 * quedaba con el máster anterior de 20 s y un spec que decía que llevaba el
 * cierre: de ahí salían el aviso «Outro integrado al video», la banda verde de
 * la ficha y —lo caro— el desbloqueo de Publicar, que mandaba a Meta la pieza
 * sin outro. Ver `masterOutroKey` en `reelOutro.js`.
 *
 * Se guarda el outro RESUELTO del spec (no la configuración): es lo que el
 * compositor recibió. `totalSec` y `durationSec` quedan al lado para poder
 * contrastar después lo que se pidió con lo que se midió.
 */
const masterStamp = (renderSpec, probe, { upload = null, base = null } = {}) => {
    // La huella de lo que va ANTES del outro (v4.1245). Un máster sin outro
    // ES una base: se guarda como tal, y poner el outro después lo pega encima
    // en vez de rehacer la pieza entera. `base` explícita = un máster anterior
    // que se acaba de usar como base.
    const baseKey = baseMontageKey(renderSpec);
    const sinOutro = !renderSpec?.outro?.src;
    const nuevaBase = base
        || (sinOutro && upload?.url && baseKey ? baseRecord({ url: upload.url, s3Key: upload.key || null, probe: probe || {}, key: baseKey }) : null);
    return JSON.stringify({
        master: {
            stampedAt: new Date().toISOString(),
            outro: renderSpec?.outro?.src ? renderSpec.outro : null,
            totalSec: renderSpec?.totalSec ?? null,
            durationSec: probe?.durationSec ?? null,
            baseKey
        },
        ...(nuevaBase ? { base: nuevaBase } : {})
    });
};

// Guarda el resultado de un montaje LOCAL. Mismo destino que `ingestReel` pero
// sin descarga: el buffer ya está en memoria.
const ingestLocalReel = async (project, output) => {
    const probe = probeMp4(output.buffer);
    const quality = validateReelFile(probe, {
        format: project.format,
        qualityTier: project.qualityTier,
        // El montaje manda sobre lo previsto al crear el Reel:
        // `config.timing.finalDurationSec` son las ESCENAS y no cuenta el
        // outro, así que con un cierre enganchado juzgaría un archivo correcto
        // de 24,6 s contra 20 y lo mandaría a «requiere revisión» (v4.1049).
        expectedDurationSec: output.expectedDurationSec || project.renderSpec?.totalSec
            || project.config?.timing?.finalDurationSec || TARGET_TOTAL_SEC,
        expectAudio: Boolean(output.hasMusic),
        // Lo codificamos nosotros, con objetivo de bitrate conocido.
        encoder: 'local'
    });
    const verdict = await foldSubstitutedScenes(project.id, quality);

    const upload = await uploadBuffer(
        output.buffer,
        `clubs/${project.clubId || 'global'}/reels/${Date.now()}-${slugify(project.title)}.mp4`,
        'video/mp4'
    );

    let posterUrl = null;
    if (output.posterBuffer) {
        try {
            const p = await uploadBuffer(
                output.posterBuffer,
                `clubs/${project.clubId || 'global'}/reels/posters/${project.id}-${Date.now()}.jpg`,
                'image/jpeg'
            );
            posterUrl = p.url;
        } catch (e) {
            console.warn(`[REEL] ${project.id} miniatura no se pudo subir: ${e.message}`);
        }
    }

    const { rows } = await db.query(
        `UPDATE "ReelProject"
         SET status = $2, "statusDetail" = $3, "videoUrl" = $4, "s3Key" = $5, "posterUrl" = COALESCE($6, "posterUrl"),
             "durationSec" = $7, width = $8, height = $9, "bitrateKbps" = $10,
             "sizeBytes" = $11, "hasAudio" = $12, quality = $13,
             config = (COALESCE(config, '{}'::jsonb) - 'renderClaimAt') || $14::jsonb,
             "processingMs" = EXTRACT(EPOCH FROM (NOW() - "createdAt"))::int * 1000,
             "updatedAt" = NOW()
         WHERE id = $1 RETURNING *`,
        [
            project.id, verdict.verdict,
            verdict.failures.length ? verdict.failures.join(' · ') : null,
            upload.url, upload.key, posterUrl,
            probe.durationSec, probe.width, probe.height, probe.bitrateKbps,
            probe.sizeBytes, probe.hasAudio, JSON.stringify(verdict),
            masterStamp(project.renderSpec, probe, { upload, base: output.baseStamp || null })
        ]
    );

    console.log(`[REEL] ${project.id} montado localmente → ${verdict.verdict} (${probe.width}×${probe.height}, ${probe.durationSec}s, ${probe.bitrateKbps} kbps, audio=${probe.hasAudio})`);
    await autoSaveToLibrary(rows[0]);
    return rows[0];
};

// Guarda el Reel en la Biblioteca en cuanto hay archivo, sin que nadie lo pida.
//
// Hasta v4.668 sólo entraba con veredicto `ready`, y como la validación marca
// `review` por cosas menores —una tasa de bits baja en un plano fijo, un desvío
// de dos décimas en la duración— había Reels perfectamente utilizables que no
// aparecían nunca. El criterio era equivocado: la Biblioteca es el inventario
// de lo que se generó, no la lista de lo aprobado. El estado viaja con la ficha
// y se ve en la tarjeta; quien mire sabe cuál pasó la validación y cuál no.
//
// Nunca lanza: que la Biblioteca falle no puede convertir un Reel terminado en
// un Reel con error.
const autoSaveToLibrary = async (project) => {
    if (!project?.videoUrl || project.mediaId) return project;
    if (project.status !== 'ready' && project.status !== 'needs_review') return project;
    try {
        const media = await createLibraryEntry(project);
        console.log(`[REEL] ${project.id} guardado automáticamente en la Biblioteca (${media.id})`);
    } catch (e) {
        console.error(`[REEL] ${project.id} no se pudo guardar en la Biblioteca:`, e.message);
        await appendNote(project.id, `No se pudo guardar automáticamente en la Biblioteca: ${e.message} Se puede guardar a mano desde la ficha.`);
    }
    return project;
};

// Baja el montaje terminado, lo mide y lo sube a nuestro bucket.
const ingestReel = async (project, providerUrl, posterUrl = null) => {
    const { rows: claimed } = await db.query(
        `UPDATE "ReelProject"
         SET status = 'validating', "providerUrl" = $2, "updatedAt" = NOW()
         WHERE id = $1 AND (status <> 'validating' OR "updatedAt" < NOW() - INTERVAL '5 minutes')
         RETURNING id`,
        [project.id, providerUrl]
    );
    if (claimed.length === 0) {
        const { rows } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [project.id]);
        return rows[0] || project;
    }

    const buffer = await fetchRenderBuffer(providerUrl);
    const probe = probeMp4(buffer);
    const quality = validateReelFile(probe, {
        format: project.format,
        qualityTier: project.qualityTier,
        // Igual que en el montaje local: lo que el spec dice que se montó, que
        // es lo único que incluye el outro (v4.1049).
        expectedDurationSec: project.renderSpec?.totalSec || project.config?.timing?.finalDurationSec || TARGET_TOTAL_SEC,
        expectAudio: Boolean(project.musicUrl)
    });
    const verdict = await foldSubstitutedScenes(project.id, quality);

    const upload = await uploadBuffer(
        buffer,
        `clubs/${project.clubId || 'global'}/reels/${Date.now()}-${slugify(project.title)}.mp4`,
        'video/mp4'
    );

    const { rows } = await db.query(
        `UPDATE "ReelProject"
         SET status = $2, "statusDetail" = $3, "videoUrl" = $4, "s3Key" = $5, "posterUrl" = COALESCE($6, "posterUrl"),
             "durationSec" = $7, width = $8, height = $9, "bitrateKbps" = $10,
             "sizeBytes" = $11, "hasAudio" = $12, quality = $13,
             config = (COALESCE(config, '{}'::jsonb) - 'renderClaimAt') || $14::jsonb,
             "processingMs" = EXTRACT(EPOCH FROM (NOW() - "createdAt"))::int * 1000,
             "updatedAt" = NOW()
         WHERE id = $1 RETURNING *`,
        [
            project.id, verdict.verdict,
            verdict.failures.length ? verdict.failures.join(' · ') : null,
            upload.url, upload.key, posterUrl,
            probe.durationSec, probe.width, probe.height, probe.bitrateKbps,
            probe.sizeBytes, probe.hasAudio, JSON.stringify(verdict),
            masterStamp(project.renderSpec, probe, { upload })
        ]
    );

    console.log(`[REEL] ${project.id} → ${verdict.verdict} (${probe.width}×${probe.height}, ${probe.durationSec}s, ${probe.bitrateKbps} kbps, audio=${probe.hasAudio})`);
    await autoSaveToLibrary(rows[0]);
    return rows[0];
};

// Resuelve la música pendiente. Devuelve true cuando ya no hay nada que esperar
// —esté lista o haya fallado—, que es lo que deja seguir al montaje.
const advanceMusic = async (project) => {
    if (!project.config?.withMusic) return true;
    if (project.musicUrl) return true;
    if (!project.musicTaskId) return true; // no se llegó a lanzar; ya está anotado

    let track;
    try {
        track = await pollSoundtrack(project.musicProvider, project.musicTaskId);
    } catch (e) {
        console.error(`[REEL] ${project.id} música:`, e.message);
        await appendNote(project.id, `La banda sonora falló: ${e.message} El Reel se monta sin música.`);
        await db.query('UPDATE "ReelProject" SET "musicTaskId" = NULL, "updatedAt" = NOW() WHERE id = $1', [project.id]);
        return true;
    }

    if (track.state === 'success' && track.url) {
        // Se copia a nuestro bucket por lo mismo que el video: la URL del
        // proveedor es efímera y el montaje puede reintentarse más tarde.
        try {
            const audio = await fetchAudioBuffer(track.url);
            const upload = await uploadBuffer(
                audio,
                `clubs/${project.clubId || 'global'}/reels/music/${project.id}-${Date.now()}.mp3`,
                'audio/mpeg'
            );
            await db.query(
                'UPDATE "ReelProject" SET "musicUrl" = $2, "musicS3Key" = $3, "updatedAt" = NOW() WHERE id = $1',
                [project.id, upload.url, upload.key]
            );
        } catch (e) {
            // Si no se pudo copiar, se usa la del proveedor: sirve para este
            // montaje aunque no sirva para uno futuro.
            console.warn(`[REEL] ${project.id} no se pudo copiar la música a S3: ${e.message}`);
            await db.query('UPDATE "ReelProject" SET "musicUrl" = $2, "updatedAt" = NOW() WHERE id = $1', [project.id, track.url]);
        }
        return true;
    }

    if (track.state === 'failed') {
        await appendNote(project.id, `La banda sonora falló: ${track.failMsg || 'sin detalle'} El Reel se monta sin música.`);
        await db.query('UPDATE "ReelProject" SET "musicTaskId" = NULL, "updatedAt" = NOW() WHERE id = $1', [project.id]);
        return true;
    }

    return false; // sigue generándose
};

// El corazón del módulo: mueve el proyecto un paso. Idempotente — si ya terminó,
// devuelve la fila sin llamar a nadie.
// Lanza en paralelo lo que NO depende de que los clips estén listos: la banda
// sonora, los copies y la locución. Se llama desde el primer sondeo.
//
// Por qué acá y no al crear el Reel: las tres son lentas y ninguna hace falta
// para contestar «el Reel arrancó». Corriéndolas dentro del `POST` sumaban
// ~40-60 s a la espera inicial mientras los clips —lo realmente largo— ya iban
// avanzando por su cuenta. Acá siguen siendo paralelas a los clips, que es lo
// que las hacía gratis en tiempo de reloj, pero ya no retrasan la respuesta.
//
// El UPDATE condicional es la reserva: dos sondeos simultáneos —el del
// navegador y el del webhook— no pueden lanzar la música dos veces. La ventana
// de 5 minutos deja que un intento que murió a medias se reintente.
const advanceSideTracks = async (project) => {
    const { rows: claimed } = await db.query(
        `UPDATE "ReelProject" SET "sideTracksAt" = NOW()
         WHERE id = $1 AND ("sideTracksAt" IS NULL OR "sideTracksAt" < NOW() - INTERVAL '5 minutes')
         RETURNING id`,
        [project.id]
    );
    if (!claimed.length) return;

    const scenes = await fetchScenes(project.id);
    const jobs = [];

    if (project.config?.withMusic && !project.musicUrl && !project.musicTaskId) {
        jobs.push((async () => {
            try {
                await resolveSoundtrack(project, {
                    style: project.direction?.musicStyle || project.musicStyle,
                    durationSec: project.config?.timing?.finalDurationSec || TARGET_TOTAL_SEC
                });
            } catch (e) {
                console.error(`[REEL] ${project.id} música no se pudo lanzar:`, e.message);
                await appendNote(project.id, `No se pudo generar la banda sonora: ${e.message} El Reel se monta sin música.`);
            }
        })());
    }

    if (!(await fetchCopies(project.id)).length) {
        jobs.push(produceCopy(project, scenes, {
            locale: project.config?.copyLocale || 'es',
            createdBy: project.userId || null
        }));
    }

    // ── Los rótulos en pantalla (v4.783) ──
    //
    // Se escriben acá, en paralelo con los clips, por el mismo motivo que los
    // copies: cuesta una llamada de texto y los clips tardan minutos, así que
    // en tiempo de reloj es gratis. Componer las IMÁGENES es otra cosa y ocurre
    // al montar, cuando ya se conocen las duraciones definitivas.
    //
    // Se guardan en `config.sceneTexts` indexados por `sourceIndex` —la foto
    // original—, no por posición: si alguien reordena o regenera una escena, el
    // rótulo tiene que seguir a SU foto. Por posición, un reordenamiento pondría
    // el texto del contexto sobre el llamado a la acción.
    if (project.config?.onScreenText && !project.config?.sceneTexts) {
        jobs.push((async () => {
            try {
                const entity = await entityFor(project);
                const ordered = [...scenes].sort((a, b) => a.position - b.position);
                const result = await generateSceneTexts({
                    scenes: ordered.map(s => ({ analysis: s.sourceReport || s.analysis || null })),
                    narrativeRoles: project.config?.narrativeRoles || null,
                    emergencyContext: project.config?.emergency || null,
                    context: resolveContext({
                        type: project.publicationType,
                        interestArea: project.interestArea
                    }),
                    clubName: entity.clubName,
                    clubCity: entity.clubCity
                });

                // Indexado por la foto de origen, no por el orden del montaje.
                const bySource = [];
                ordered.forEach((s, i) => { bySource[s.sourceIndex] = result.texts[i] ?? null; });

                await db.query(
                    `UPDATE "ReelProject" SET config = config || $2::jsonb, "updatedAt" = NOW() WHERE id = $1`,
                    [project.id, JSON.stringify({ sceneTexts: bySource })]
                );

                if (result.failed) {
                    await appendNote(project.id,
                        result.reason
                            ? `Textos en pantalla: ${result.reason} El Reel se monta sin ellos.`
                            : 'No se pudieron escribir los textos en pantalla. El Reel se monta sin ellos.');
                }
            } catch (e) {
                console.error(`[REEL] ${project.id} rótulos no se pudieron escribir:`, e.message);
                await appendNote(project.id, `No se pudieron escribir los textos en pantalla: ${e.message} El Reel se monta sin ellos.`);
            }
        })());
    }

    // La locución también sale de acá, no del montaje. El Narrative Timing
    // Engine se sincroniza contra `config.timing.finalDurationSec`, que se
    // calcula al crear el Reel y no cambia porque una escena se regenere: la
    // duración de cada escena está fijada desde el principio. Generarla al
    // montar no la hacía más exacta, sólo la ponía en el camino crítico.
    if (project.config?.narration?.enabled && !(await fetchNarration(project.id))) {
        jobs.push(produceNarration(project, scenes));
    }

    if (jobs.length) {
        await Promise.allSettled(jobs);
        console.log(`[REEL] ${project.id}: ${jobs.length} tarea/s paralelas (música/copy/voz) resueltas`);
    }
};

const advance = async (project) => {
    if (REEL_STATUSES[project.status]?.terminal) return project;
    // Esperando a una persona (v4.1404): nada que sondear ni despachar. Lo
    // mueven «Aprobar y continuar», «Regenerar» o «Cancelar».
    if (project.status === 'reviewing_images') return project;

    // ── Montaje en curso ──
    if (project.status === 'assembling' || project.status === 'validating') {
        // Sin job de render el proyecto quedaría atascado para siempre en
        // `assembling`. Pasa cuando alguien cambió la música o la duración de
        // una escena —esas acciones invalidan el montaje anterior y limpian el
        // job— y el relanzamiento no llegó a salir. Se vuelve a lanzar en vez
        // de devolver la fila sin tocar.
        if (!project.renderJobId) {
            return submitAssembly(project, await fetchScenes(project.id));
        }
        const render = await pollRender(project.renderJobId, project.renderProvider);

        if (render.state === 'success') {
            try {
                return await ingestReel(project, render.url, render.posterUrl);
            } catch (e) {
                // El montaje existe pero no se pudo guardar (red o S3). Se anota
                // y se deja en `validating`: al vencer la ventana de 5 minutos el
                // siguiente sondeo lo reintenta. `updatedAt` no se toca a
                // propósito, para no correr esa ventana.
                console.error(`[REEL] ${project.id} no se pudo guardar:`, e.message);
                await db.query('UPDATE "ReelProject" SET "statusDetail" = $2 WHERE id = $1',
                    [project.id, `No se pudo guardar el montaje: ${e.message}`]);
                throw e;
            }
        }
        if (render.state === 'failed') {
            const { rows } = await db.query(
                `UPDATE "ReelProject" SET status = 'error', "statusDetail" = $2, "renderRaw" = $3, "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
                [project.id, `El montaje falló: ${render.failMsg}`, JSON.stringify(render.raw || null)]
            );
            return rows[0];
        }
        return project; // sigue renderizando
    }

    // ── Música, copies y locución, en paralelo con los clips ──
    //
    // Se intenta en cada sondeo, pero la reserva de dentro hace que sólo el
    // primero trabaje. Va antes de las escenas para que arranque cuanto antes.
    // Con la revisión de fotos pendiente (v4.1404) tampoco arrancan la música,
    // la voz ni los copies: si la persona cancela tras mirar las fotos, no se
    // habrá pagado nada de eso. Arrancan en el primer sondeo tras aprobar.
    let reviewPending = isImageReviewPending(project.config);
    if (!reviewPending) await advanceSideTracks(project);

    // ── Adaptación del lienzo ──
    //
    // Va antes que las escenas de video porque es su entrada: no se puede
    // animar una foto cuyo lienzo todavía se está generando.
    const allScenes = await fetchScenes(project.id);
    const expanding = allScenes.filter(s => s.status === 'expanding');
    if (expanding.length) {
        const settings = EXPANSION_SETTINGS();
        const results = await Promise.allSettled(expanding.map(s => advanceSceneExpansion(s, settings)));
        results.forEach((r, i) => {
            if (r.status === 'rejected') console.error(`[EXPANSION] escena ${expanding[i].id}:`, r.reason?.message);
        });

        const after = await fetchScenes(project.id);
        // Las que ya tienen su lienzo listo arrancan el video en el acto: no
        // tienen por qué esperar a las otras dos.
        const ready = after.filter(s => s.status === 'pending' && !s.kieJobId);
        for (const sc of ready) {
            const r = sc.expansionReport;
            if (r?.judgement?.verdict) {
                await appendNote(project.id, `Escena ${sc.position + 1}: ${r.judgement.reason}`);
            } else if (r?.failed && r?.reason) {
                await appendNote(project.id, `Escena ${sc.position + 1}: ${r.reason}`);
            }
        }
        // Con RECLAMO (v4.800): el sondeo, el cron y el webhook pasan por acá a
        // la vez, y sin candado cada carrera creaba DOS tareas de video para la
        // misma escena — dos cobros. `dispatchPendingScene` deja pasar a uno.
        // Con la revisión pendiente NO se despacha: esperan la aprobación.
        if (!reviewPending) await Promise.allSettled(ready.filter(sc => !sceneImageBlocksAnimation(sc)).map(sc =>
            dispatchPendingScene(sc, { engineId: sc.engine || project.engine, model: sc.engineModel || project.engineModel })
        ));
        // Estas escenas se despachan DESPUÉS de crear el Reel, así que su
        // consumo no estaba en el total que se calculó entonces.
        await refreshProjectCredits(project.id);

        const stillExpanding = (await fetchScenes(project.id)).some(s => s.status === 'expanding');
        if (stillExpanding) {
            if (project.status !== 'expanding') {
                const { rows } = await db.query(
                    `UPDATE "ReelProject" SET status = 'expanding', "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
                    [project.id]
                );
                return rows[0];
            }
            return project;
        }
    }

    // ── Una foto en corrección DETIENE el Reel aunque nadie pidió revisar (v4.1407) ──
    //
    // Antes se animaba la original. Ahora, si alguna foto quedó «Requiere
    // corrección» —también en un Reel que nace de una Solicitud, que no pide
    // revisión—, la revisión se enciende y el Reel espera a una persona.
    if (!reviewPending) {
        const blocked = (await fetchScenes(project.id)).filter(sc => sc.expansionReport?.stage === 'needs_correction' && sc.expansionReport?.userChoice !== 'original');
        if (blocked.length && !(await fetchScenes(project.id)).some(sc => sc.status === 'expanding')) {
            await db.query(
                `UPDATE "ReelProject" SET config = jsonb_set(COALESCE(config, '{}'::jsonb), '{imageReview}', $2::jsonb), "updatedAt" = NOW() WHERE id = $1`,
                [project.id, JSON.stringify({ enabled: true, approvedAt: null, approvedBy: null, forced: true })]
            );
            await appendNote(project.id, `${blocked.length} fotografía(s) requieren corrección antes de animarse: el Reel se detuvo para revisarlas. No se anima ninguna original en su lugar.`);
            reviewPending = true;
        }
    }

    // ── La compuerta (v4.1404) ──
    //
    // Todas las fotos terminaron de procesarse y la revisión sigue pendiente:
    // el Reel se detiene acá, ANTES de los créditos de video. Con el reclamo
    // en el WHERE, dos sondeos simultáneos no escriben dos veces.
    if (reviewPending) {
        const { rows } = await db.query(
            `UPDATE "ReelProject" SET status = 'reviewing_images', "updatedAt" = NOW()
              WHERE id = $1 AND status <> 'reviewing_images' RETURNING *`,
            [project.id]
        );
        if (rows[0]) console.log(`[REEL] ${project.id}: fotografías procesadas, esperando la aprobación antes de animar.`);
        return rows[0] || project;
    }

    // ── Escenas ──
    const scenes = await fetchScenes(project.id);
    const pending = scenes.filter(s => !SCENE_STATUSES[s.status]?.terminal);

    if (pending.length) {
        // En paralelo: son independientes y así un sondeo hace avanzar las tres.
        const results = await Promise.allSettled(pending.map(advanceScene));
        await refreshProjectCredits(project.id);
        results.forEach((r, i) => {
            if (r.status === 'rejected') console.error(`[REEL] escena ${pending[i].id}:`, r.reason?.message);
        });

        const after = await fetchScenes(project.id);
        const stillPending = after.filter(s => !SCENE_STATUSES[s.status]?.terminal);
        if (stillPending.length) {
            if (project.status !== 'generating') {
                const { rows } = await db.query(
                    `UPDATE "ReelProject" SET status = 'generating', "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
                    [project.id]
                );
                return rows[0];
            }
            return project;
        }
    }

    // ── Todas las escenas terminaron ──
    let finalScenes = await fetchScenes(project.id);
    const broken = finalScenes.filter(s => !hasUsableClip(s));
    if (broken.length) {
        // ── UN FALLO PARCIAL NO DESTRUYE EL REEL (v4.1028) ──
        //
        // Hasta v4.1027 una sola escena en `error` mandaba el proyecto entero
        // a `error` —terminal—, el barrido dejaba de mirarlo y las escenas
        // buenas quedaban inalcanzables: era el «3/5 escenas listas» del
        // reporte, con el único botón a la vista contestando que no había
        // nada que reintentar. Ahora cada escena rota se RECUPERA por su
        // cuenta —sube un peldaño de la escalera o cae al respaldo sin IA— y,
        // si aun así queda alguna sin clip, el proyecto se marca INCOMPLETO:
        // terminal (el barrido no lo persigue) pero reanudable, con el
        // desglose escrito, y las escenas con clip intactas y ya guardadas en
        // la Biblioteca. `autoRecoveries` acota cuántas veces el avance
        // automático insiste sobre la misma escena.
        let relaunched = 0, fallen = 0;
        for (const sc of broken) {
            const life = sc.lifecycle || {};
            const autoRecoveries = Number(life.autoRecoveries) || 0;
            if (autoRecoveries >= MAX_AUTO_RECOVERIES) continue;
            await touchLifecycle(sc.id, { extra: { autoRecoveries: autoRecoveries + 1 } });
            try {
                const r = await recoverScene(sc, { auto: true, reason: sc.statusDetail || null });
                if (r.did === 'relaunch' || r.did === 'wait') relaunched += 1;
                if (r.did === 'fallback' && hasUsableClip(r.scene)) fallen += 1;
            } catch (e) {
                console.error(`[REEL] escena ${sc.id}: recuperación automática:`, e.message);
            }
        }
        if (relaunched) {
            await appendNote(project.id, `Se relanzaron ${relaunched} escena(s) sin clip con otra estrategia. Las que ya tienen clip no se tocan ni vuelven a consumir créditos.`);
            const { rows } = await db.query(
                `UPDATE "ReelProject" SET status = 'generating', "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
                [project.id]
            );
            return rows[0];
        }
        if (fallen) {
            await appendNote(project.id, `${fallen} escena(s) se resolvieron con la fotografía en movimiento cinematográfico (sin IA, sin gastar más créditos) tras agotar sus generaciones.`);
        }
        finalScenes = await fetchScenes(project.id);
        const stillBroken = finalScenes.filter(s => !hasUsableClip(s));
        if (stillBroken.length) {
            const usable = finalScenes.length - stillBroken.length;
            const status = usable > 0 ? 'incomplete' : 'error';
            const desglose = stillBroken
                .map(s => `escena ${s.position + 1}: ${s.statusDetail || SCENE_FAILURE_CODES[s.errorCode]?.label || 'sin clip'}`)
                .join(' · ');
            const { rows } = await db.query(
                `UPDATE "ReelProject" SET status = $2, "statusDetail" = $3, "renderJobId" = NULL,
                        config = COALESCE(config, '{}'::jsonb) - 'renderClaimAt', "updatedAt" = NOW()
                  WHERE id = $1 RETURNING *`,
                [project.id, status,
                    `${usable} de ${finalScenes.length} escenas listas; ${stillBroken.length} pendiente(s): ${desglose}. ` +
                    `Las ${usable} listas están guardadas y no vuelven a consumir créditos.`]
            );
            return rows[0];
        }
    }

    // Una escena que no conservó la fotografía se regenera SOLA antes de entrar
    // al montaje. Es el sistema de preservación visual: no se ensambla un Reel
    // con una escena que ya se sabe que deformó la marca.
    // ── Escenas congeladas (v4.675) ──
    //
    // Una escena puede conservar la fotografía perfectamente y no tener vida
    // ninguna: es el defecto que se reportó —«las escenas 2 y 3 permanecen
    // prácticamente estáticas»— y la comprobación de fidelidad no lo ve, porque
    // mide justo lo contrario. Con `lifeScore` sí se ve, y una escena congelada
    // se relanza como cualquier otra que no cumplió.
    //
    // Sólo cuenta cuando el modelo de visión pudo emitir el juicio: es el único
    // que distingue «se movió la gente» de «se movió el encuadre». Sin él no se
    // regenera a ciegas.
    const frozen = finalScenes.filter(sc =>
        sc.fidelity?.state === 'ok'
        && (sc.fidelity?.lifeSource === 'vision' || sc.fidelity?.lifeSource === 'frames')
        && sc.fidelity?.lifeScore != null
        && sc.fidelity.lifeScore < FROZEN_LIFE_SCORE
        && sc.engine !== 'still_motion'
        // En «Sólo cámara» las personas quedan quietas A PROPÓSITO (v4.1415):
        // poca vida interna es lo pedido, no un defecto que se regenere.
        && !isCameraStrategy(sc.strategy)
        && sc.attempts < MAX_PAID_GENERATIONS
    );
    if (frozen.length) {
        console.warn(`[REEL] ${project.id}: ${frozen.length} escena(s) sin movimiento interno; se regeneran.`);
        await Promise.allSettled(frozen.map(sc =>
            relaunchScene(sc, {
                auto: true,
                plan: planSceneRecovery({ ...sc, errorCode: 'frozen' }, { now: new Date(), ignoreClip: true }),
                strategy: 'narrativo',
                reason: sc.fidelity?.cameraOnly
                    ? 'el clip sólo desplazaba el encuadre: la escena no se movió'
                    : 'la escena quedó prácticamente estática'
            })));
        const paneadas = frozen.filter(sc => sc.fidelity?.cameraOnly).length;
        await appendNote(project.id,
            `Se regeneraron ${frozen.length} escena(s) sin movimiento interno: el motor conservó la fotografía pero no la animó`
            + (paneadas ? ` (${paneadas} entregaron sólo un desplazamiento de encuadre).` : '.'));
        const { rows } = await db.query(
            `UPDATE "ReelProject" SET status = 'generating', "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
            [project.id]
        );
        return rows[0];
    }

    const infidel = finalScenes.filter(s => s.fidelity?.state === 'failed');
    if (infidel.length) {
        // ── Alternativa segura en vez de regenerar (v4.672) ──
        //
        // Una escena con PERSONAS que no conservó la fotografía no se arregla
        // volviendo a pedírsela al mismo motor: un modelo image-to-video
        // redibuja lo que anima, así que la segunda pasada vuelve a rehacer los
        // rostros. Era gastar créditos para repetir el problema.
        //
        // Se cae a movimiento 2.5D sobre la propia foto, que conserva la
        // identidad por construcción —los píxeles son los del original— y
        // cuesta segundos y cero créditos.
        //
        // Sin personas sí tiene sentido reintentar con el motor: ahí lo que
        // falló fue el encuadre o la estabilidad, no una cara, y el motor puede
        // acertar en la segunda.
        // ── El respaldo 2.5D deja de sustituir al clip animado (v4.676) ──
        //
        // Hasta v4.675 una escena con personas que fallaba la fidelidad DOS
        // veces se reemplazaba por un paneo sobre la foto quieta. El resultado
        // es exactamente lo reportado: «una escena animada y dos que se mueven
        // de un lado a otro». Y era irreversible — el rescate de escenas
        // congeladas excluye a `still_motion`, así que ese paneo se quedaba.
        //
        // Peor: el criterio se volvía en contra del objetivo. Una escena que
        // cobró MÁS vida se parece MENOS a la foto de origen, así que es la más
        // propensa a suspender la fidelidad. Se estaba castigando justo lo que
        // se busca, y sustituyéndolo por lo que no se busca.
        //
        // Ahora el clip animado SE CONSERVA. Lo que falla la fidelidad se
        // anota y se muestra en la ficha, y la decisión de descartarlo es del
        // usuario, que es quien puede mirar el video. El paneo queda para lo
        // único que siempre fue: la elección expresa del estilo «Fotográfico».
        //
        // La excepción son los defectos que sí descalifican una pieza
        // institucional —un logotipo redibujado o un texto ilegible—: ahí no
        // hay criterio estético que valga y se reintenta mientras queden
        // intentos.
        //
        // Desde v4.705 la fidelidad HUMANA entra en esa excepción: una persona,
        // un rostro o una silueta que no está en la fotografía descalifica la
        // escena igual que un logotipo redibujado. No es una cuestión de nota
        // —el clip puede estar impecable— sino de que una pieza institucional
        // no puede mostrar a alguien que no estuvo ahí.
        // ── Identidad humana: nunca se usa una escena rechazada (v4.1415) ──
        //
        // El control de calidad de video separa lo que es IDENTIDAD —un rostro
        // deformado o que deriva, anatomía rota, ropa o dorsal cambiados, una
        // persona inventada o perdida, saltos entre fotogramas, un cuadro que
        // no es la foto— de lo que es calidad de una parte (marca, texto,
        // nitidez). Lo primero se rechaza sin apelación y sube la escalera;
        // agotada, el respaldo sin IA lo REEMPLAZA. El clip rechazado no
        // viaja al montaje por ninguna vía.
        // v4.1418: una escena SIN movimiento interno tampoco se usa nunca
        // («Living Moment Animation»): se regenera o queda pendiente.
        const esIdentidad = (sc) =>
            sc.fidelity?.people?.invented === true
            || sc.fidelity?.qa?.identityFailed === true
            || sc.fidelity?.qa?.motionFailed === true
            || sc.fidelity?.composition?.failed === true;
        const esDescalificante = (sc) =>
            esIdentidad(sc)
            || sc.fidelity?.brandAltered || sc.fidelity?.textIllegible || sc.fidelity?.people?.verdict === 'failed'
            || sc.fidelity?.qa?.verdict === 'failed';
        const smartRegeneration = project.config?.smartRegeneration !== false;

        // ── Quién decide es la ESCALERA (v4.1028) ──
        //
        // Hasta v4.1027 el criterio era `attempts < MAX_AUTO_RETRIES` y el
        // relanzamiento mandaba el MISMO prompt. `planSceneRecovery` mira la
        // estrategia actual, las ya probadas y el tope absoluto: la escena que
        // invirtió una entrega con el prompt narrativo se relanza CONSERVADORA
        // —la pose se sostiene—, y sólo si tampoco así se resuelve sin IA.
        // `ignoreClip` porque acá la escena TIENE clip y se está decidiendo si
        // ese clip sirve.
        const planOf = (sc) => planSceneRecovery(sc, { now: new Date(), ignoreClip: true, smart: smartRegeneration });
        const descalificados = infidel.filter(sc => esDescalificante(sc) && planOf(sc).action === 'retry_paid');

        // ── Agotados los reintentos, el clip contaminado NO entra al Reel (v4.785) ──
        //
        // Hasta v4.784, una escena descalificante que agotaba sus dos intentos
        // caía en `conservados`: se marcaba `needs_review` y EL CLIP SE USABA.
        // Es exactamente lo que muestran las capturas del reporte — la ficha
        // diciendo «Personas en la fotografía · 0 / Personas en el clip · 3 /
        // REQUIERE REGENERACIÓN» debajo de un Reel que ya llevaba ese clip
        // adentro. El control medía bien; la puerta no cerraba.
        //
        // El respaldo es `resolveSceneWithStillMotion`: la fotografía adaptada
        // se anima moviendo el encuadre, sin motor generativo, así que no puede
        // inventar a nadie. Su propio comentario documenta este caso desde
        // v4.676 («la medición dijo que el motor NO conservó a las personas...
        // se cae a esta vía») — pero nadie la llamaba por esta vía: sólo por
        // elección explícita del estilo Fotográfico. Este bloque cierra ese
        // circuito.
        //
        // NO contradice la regla de v4.676. Aquella prohíbe sustituir por 2.5D
        // una escena con NOTA BAJA —criterio estético, decisión del usuario— y
        // sigue intacta abajo. Esto aplica sólo a los tres defectos que la
        // propia regla declara sin criterio estético posible: una persona
        // inventada, un logotipo redibujado, un texto ilegible. En una pieza
        // institucional, y más en una campaña de emergencia, mostrar a alguien
        // que no estuvo ahí no es una nota: es una falsedad.
        //
        // ── Y agotados los reintentos, sólo la INVENCIÓN HUMANA se sustituye
        //    (v4.792) ──
        //
        // v4.785 metió los tres defectos en la misma bolsa y el resultado, con
        // fotografías reales de una campaña de emergencia —pendones, cajas
        // rotuladas, chalecos—, fue que TRES de cuatro escenas se descartaron
        // por «marca o texto» y el Reel entero salió en paneos. El cliente lo
        // reportó tres veces, y la tercera con la ficha delante: «no cobran
        // vida... y encima el motor cobra los créditos como si fuera un video».
        // Tenía razón en las dos cosas: se pagaban DOS generaciones por escena
        // y se tiraban las dos para entregar una foto que se desplaza.
        //
        // Los tres defectos no son equivalentes, y confundirlos fue el error:
        //
        //   · Una PERSONA INVENTADA es una falsedad sobre quién estuvo ahí. En
        //     una pieza institucional no se publica, no hay criterio estético
        //     que valga, y el cliente lo pidió explícitamente. Se sustituye.
        //   · Un LOGOTIPO o un TEXTO que el motor redibuja al animar es un
        //     defecto de calidad sobre una parte de la imagen. La escena sigue
        //     mostrando a las personas reales y lo que de verdad pasó. Ahí la
        //     decisión es del usuario, que puede MIRAR el clip — que es
        //     exactamente lo que dice la regla de v4.676, revertida a medias
        //     por v4.785 sin notar que se llevaba puesto este caso.
        //
        // Así que el clip animado se conserva, queda `needs_review` con su
        // motivo y su botón de regenerar, y lo que se descarta es sólo lo que
        // no se puede publicar.
        //
        // Y «invención humana» es QUIÉN está en el cuadro, no cómo está
        // dibujada una cara (v4.794). `people.verdict` junta seis
        // comprobaciones y tomarlo entero sustituyó tres de cuatro escenas por
        // «los rostros no se conservan (2/10)» — una nota de un modelo mirando
        // caras diminutas en una composición reducida, que es la misma
        // limitación de medición que ya se corrigió para el logotipo y para el
        // texto. La consistencia de rostros es calidad: se conserva el clip.
        // v4.1415: «invención humana» pasa a ser IDENTIDAD (`esIdentidad`):
        // también un rostro deformado, una anatomía rota o un dorsal cambiado
        // corroborados por el control de calidad. Y agotada la escalera, el
        // plan decide: respaldo sin IA (lo de fábrica) o espera a una persona.
        const agotados = infidel.filter(sc => esIdentidad(sc) && planOf(sc).action !== 'retry_paid');
        const conservados = infidel.filter(sc =>
            !esDescalificante(sc)
            || (!esIdentidad(sc) && planOf(sc).action !== 'retry_paid'));

        if (agotados.length) {
            // ── AGOTADA LA ESCALERA, EL RESPALDO SIN IA (v4.1028) ──
            //
            // Supersede en este punto la regla de v4.801 («sin respaldo Ken
            // Burns automático»). Aquélla nació de tres reportes donde el
            // paneo se presentaba COMO escena animada y con «Fidelidad
            // 10/10» — y ese veto sigue: acá la escena queda en su PROPIO
            // estado (`fallback_ready`), la ficha dice «foto en movimiento,
            // sin IA», el gasto se declara y hay botón para volver a intentar
            // la escena viva. Lo que cambia es que el Reel se COMPLETA en vez
            // de morir con la escena: es decisión expresa del cliente con el
            // argumento en contra delante («el objetivo es 5/5: por ejemplo 3
            // con IA + 2 cinematográficas»). El clip contaminado NO viaja al
            // montaje por ninguna vía: el respaldo lo REEMPLAZA y, si el
            // respaldo falla, la escena queda en `error` con `videoUrl` NULL.
            //
            // La elección EXPRESA del modo «Fotográfico — sin IA» no cambia:
            // ahí la foto en movimiento es exactamente lo pedido.
            // v4.1029: ya NO se sustituyen por la foto en movimiento. Quedan
            // `exhausted`, sin clip, y el Reel sigue con las demás hasta
            // `incomplete`. El gasto se DICE igual.
            // v4.1415: el último peldaño automático es la foto en movimiento
            // sin IA (pedido expreso del cliente), con su propio estado y su
            // aviso. Con la regeneración inteligente apagada o
            // `REEL_AUTO_STILL_FALLBACK=off`, queda como en v4.1029.
            let respaldadas = 0;
            for (const sc of agotados) {
                const motivo = sc.fidelity?.composition?.reason
                    || (sc.fidelity?.qa?.identityFailed ? sc.fidelity.qa.reason : null)
                    || sc.fidelity?.people?.reason
                    || 'el motor no conservó la identidad de las personas de la fotografía';
                if (planOf(sc).action === 'fallback') {
                    await fallbackSceneSafely(sc, motivo);
                    respaldadas++;
                } else {
                    await markSceneExhausted(sc, motivo);
                }
            }
            await appendNote(project.id, [
                respaldadas
                    ? `${respaldadas} escena(s) no conservaron la identidad de las personas con ninguna animación: se resolvieron con movimiento de cámara sin IA sobre la fotografía validada (último recurso), sin gastar más créditos. Se ven marcadas como tales en la ficha y se pueden volver a intentar.`
                    : '',
                agotados.length - respaldadas
                    ? `${agotados.length - respaldadas} escena(s) no conservaron la fotografía y quedan sin clip a la espera de tu decisión: el clip rechazado no entra al Reel.`
                    : ''
            ].filter(Boolean).join(' '));

            // La pasada TERMINA acá: `finalScenes` se leyó antes de marcar y
            // sus filas todavía apuntan al clip contaminado. El siguiente
            // sondeo relee las escenas y monta con el respaldo.
            const { rows } = await db.query(
                `UPDATE "ReelProject" SET status = 'generating', "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
                [project.id]
            );
            return rows[0];
        }

        if (descalificados.length) {
            await Promise.allSettled(descalificados.map(sc =>
                relaunchScene(sc, {
                    auto: true,
                    strategy: planOf(sc).strategy,
                    plan: planOf(sc),
                    reason: sc.fidelity?.qa?.verdict === 'failed'
                        ? `control de calidad: ${sc.fidelity.qa.reason || 'la escena no conservó la identidad'}`
                        : sc.fidelity?.people?.verdict === 'failed'
                        ? (sc.fidelity.people.reason || 'aparecieron personas que no están en la fotografía')
                        : 'la marca o el texto quedaron alterados'
                })));
            const humanas = descalificados.filter(sc => sc.fidelity?.people?.verdict === 'failed' || sc.fidelity?.qa?.verdict === 'failed').length;
            const marca = descalificados.length - humanas;
            await appendNote(project.id, [
                humanas ? `Se regeneraron ${humanas} escena(s) con el peldaño siguiente de la escalera (menos movimiento, más fidelidad): el control de calidad rechazó el clip anterior.` : '',
                marca ? `Se regeneraron ${marca} escena(s) con la estrategia siguiente: un logotipo o un texto quedó alterado.` : ''
            ].filter(Boolean).join(' '));
        }

        if (conservados.length) {
            // Se marcan como listas: el clip existe y se usa. La nota explica
            // qué se midió para que la decisión de rehacerlas sea informada.
            await db.query(
                `UPDATE "ReelScene" SET status = 'needs_review', "updatedAt" = NOW() WHERE id = ANY($1)`,
                [conservados.map(sc => sc.id)]
            );
            // El clip se aceptó: es un asset y entra a la Biblioteca ya.
            for (const sc of conservados) await saveSceneToLibrary({ ...sc, status: 'needs_review' });
            const porMarca = conservados.filter(sc => esDescalificante(sc)).length;
            const porNota = conservados.length - porMarca;
            await appendNote(project.id, [
                porNota ? `${porNota} escena(s) se apartan de la fotografía más de lo habitual —normal cuando el motor anima mucho—.` : '',
                porMarca ? `${porMarca} escena(s) conservan su clip ANIMADO aunque un logotipo o un texto quedó alterado tras los reintentos: la escena muestra a las personas y lo que ocurrió, así que la decisión de rehacerla es tuya —podés mirarla—.` : '',
                'Se conservan animadas; se pueden regenerar una a una desde la línea de tiempo.'
            ].filter(Boolean).join(' '));
        }

        if (descalificados.length) {
            const { rows } = await db.query(
                `UPDATE "ReelProject" SET status = 'generating', "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
                [project.id]
            );
            return rows[0];
        }
    }

    // ── Música ──
    const musicReady = await advanceMusic(project);
    if (!musicReady) {
        if (project.status !== 'scoring') {
            const { rows } = await db.query(
                `UPDATE "ReelProject" SET status = 'scoring', "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
                [project.id]
            );
            return rows[0];
        }
        return project;
    }

    // ── Montaje ──
    const { rows: fresh } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [project.id]);
    return submitAssembly(fresh[0], finalScenes);
};

export const syncReel = async (req, res) => {
    try {
        await ensureReelSchema();
        const row = await fetchProject(req.params.id, req.user);
        if (!row) return res.status(404).json({ error: 'Reel no encontrado' });
        const updated = await advance(row);
        await respondProject(res, updated);
    } catch (e) {
        console.error('[REEL] sync:', e);
        // Un fallo de red al consultar no marca el Reel como perdido: se informa
        // y el siguiente sondeo lo vuelve a intentar.
        res.status(502).json({ error: e.message });
    }
};

// Segunda vía: el proveedor avisa por webhook. Se llama desde el webhook
// compartido de Content Studio cuando el task no es de otro módulo.
export const handleReelSceneWebhook = async (taskId, payload = {}) => {
    await ensureReelSchema();
    const { rows } = await db.query('SELECT * FROM "ReelScene" WHERE "kieJobId" = $1', [taskId]);
    const scene = rows[0];
    if (!scene) return false;

    await db.query('UPDATE "ReelScene" SET "kieRaw" = $2, "updatedAt" = NOW() WHERE id = $1',
        [scene.id, JSON.stringify(payload)]);

    try {
        await advanceScene(scene);
        const { rows: project } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [scene.projectId]);
        if (project[0]) await advance(project[0]);
    } catch (e) {
        console.error(`[REEL] webhook escena ${taskId}:`, e.message);
    }
    return true;
};

// Webhook del proveedor de montaje. Ruta propia porque el cuerpo lo manda un
// servicio distinto de KIE y no comparte la forma del payload.
export const handleRenderWebhook = async (req, res) => {
    try {
        await ensureReelSchema();
        const payload = req.body || {};
        // Cada proveedor nombra el id de otra forma; se prueban las conocidas.
        const jobId = payload.id || payload.render_id || payload.project
            || payload.response?.id || payload.data?.id;
        if (!jobId) return res.json({ success: true, ignored: true });

        const { rows } = await db.query('SELECT * FROM "ReelProject" WHERE "renderJobId" = $1', [String(jobId)]);
        const project = rows[0];
        // 200 a propósito si no es nuestro: un 404 haría que el proveedor
        // reintentara el webhook indefinidamente.
        if (!project) return res.json({ success: true, ignored: true });

        await db.query('UPDATE "ReelProject" SET "renderRaw" = $2, "updatedAt" = NOW() WHERE id = $1',
            [project.id, JSON.stringify(payload)]);

        try { await advance(project); } catch (e) { console.error('[REEL] webhook montaje:', e.message); }
        res.json({ success: true, kind: 'reel-render' });
    } catch (e) {
        console.error('[REEL] render webhook:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Listado y ficha ───────────────────────────────────────────────────────

export const listReels = async (req, res) => {
    try {
        await ensureReelSchema();
        const { status, readyOnly, limit = 50 } = req.query;

        const where = [];
        const params = [];
        let p = 1;

        const scope = await scopeClause(req.user, p, req);
        if (scope.sql) { where.push(scope.sql); params.push(...scope.params); p = scope.next; }
        if (readyOnly === 'true') where.push(`status = 'ready' AND "videoUrl" IS NOT NULL`);
        else if (status && REEL_STATUSES[status]) { where.push(`status = $${p}`); params.push(status); p++; }

        const { rows } = await db.query(
            `SELECT * FROM "ReelProject"
             ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
             ORDER BY "createdAt" DESC LIMIT $${p}`,
            [...params, Math.min(Number(limit) || 50, 200)]
        );

        // Las escenas de todos los proyectos en una sola consulta: con una por
        // proyecto, un listado de 50 dispararía 51 viajes a la base.
        const ids = rows.map(r => r.id);
        const scenesById = new Map();
        if (ids.length) {
            const { rows: allScenes } = await db.query(
                'SELECT * FROM "ReelScene" WHERE "projectId" = ANY($1) ORDER BY position ASC', [ids]
            );
            for (const s of allScenes) {
                if (!scenesById.has(s.projectId)) scenesById.set(s.projectId, []);
                scenesById.get(s.projectId).push(s);
            }
        }

        res.json({
            reels: rows.map(r => projectToDto(r, scenesById.get(r.id) || [])),
            usage: await creditUsage(req.user)
        });
    } catch (e) {
        console.error('[REEL] list:', e);
        res.status(500).json({ error: e.message });
    }
};

export const getReel = async (req, res) => {
    try {
        await ensureReelSchema();
        const row = await fetchProject(req.params.id, req.user);
        if (!row) return res.status(404).json({ error: 'Reel no encontrado' });
        await respondProject(res, row);
    } catch (e) {
        console.error('[REEL] get:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Acciones sobre una escena ─────────────────────────────────────────────
//
// Regenerar UNA escena sin volver a generar el resto es el pedido explícito de
// la previsualización. El proyecto vuelve a `generating` y, cuando la escena
// termina, el montaje se rehace solo con las otras intactas.
//
// `regenerateReelScene` NO conoce Express (v4.1028): la llaman el Estudio de
// Contenido y la ficha de la solicitud, y con dos copias el candado contra el
// doble clic o la estrategia elegida se quedarían en una sola.
export const regenerateReelScene = async (projectId, sceneId, body = {}, { actor = null } = {}) => {
    await ensureReelSchema();
    const { rows: pr } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [projectId]);
    const project = pr[0];
    if (!project) return { ok: false, status: 404, error: 'Reel no encontrado' };

    const { rows } = await db.query(
        'SELECT * FROM "ReelScene" WHERE id = $1 AND "projectId" = $2',
        [sceneId, project.id]
    );
    const scene = rows[0];
    if (!scene) return { ok: false, status: 404, error: 'Escena no encontrada' };

    // Con las fotos en revisión (v4.1404) todavía no hay video que regenerar:
    // lo que se rehace ahí es la IMAGEN, con su propio botón.
    if (project.status === 'reviewing_images' || isImageReviewPending(project.config)) {
        return { ok: false, status: 409, project, error: 'Las fotografías están en revisión: aprobalas antes de regenerar el video de una escena.' };
    }

    // ── Candado contra el doble clic (v4.1028) ──
    //
    // Hasta v4.1027 dos pulsaciones de «Regenerar» creaban DOS tareas para la
    // misma escena: dos cobros. Una escena que todavía está en curso no admite
    // otra regeneración; se dice en qué está.
    if (!SCENE_STATUSES[scene.status]?.terminal) {
        return {
            ok: false, status: 409, project,
            error: `La escena ${scene.position + 1} ya está en curso («${SCENE_STATUSES[scene.status]?.label || scene.status}»): no se lanza una segunda tarea.`
        };
    }

    // Un cambio de estilo o de imagen que venga con la regeneración se
    // aplica antes de lanzar: así el prompt se rearma con lo nuevo.
    const { style, sourceImageUrl, sourceMediaId, durationSec, strategy: requestedStrategyRaw = null } = body || {};
    // «Sólo cámara» ya no es una animación (v4.1418): se pide localizada.
    const requestedStrategy = SCENE_STRATEGIES[requestedStrategyRaw]?.retired ? 'conservador' : requestedStrategyRaw;
    // Regeneración manual (v4.1418): lo que la persona pidió para ESTA escena
    // («Quiero que los corredores avancen naturalmente»), «menos movimiento»
    // y, si está autorizado, el modelo alternativo. Nada de esto desactiva los
    // controles de fidelidad: el clip vuelve a pasar el mismo control.
    const sceneInstructions = typeof body?.instructions === 'string' ? body.instructions.replace(/\s+/g, ' ').trim().slice(0, 400) : null;
    const lessMotion = body?.lessMotion === true;
    const requestedEngine = typeof body?.engine === 'string' && VIDEO_ENGINES[body.engine] && isEngineAvailable(body.engine) ? body.engine : null;
    const nextStyle = MOTION_STYLES[style] ? style : scene.style;
    const nextImage = typeof sourceImageUrl === 'string' && sourceImageUrl.startsWith('http')
        ? sourceImageUrl : scene.sourceImageUrl;
    const nextDuration = Number.isFinite(Number(durationSec))
        ? Math.min(MAX_SCENE_SEC, Math.max(MIN_SCENE_SEC, Number(durationSec)))
        : Number(scene.durationSec);
    const imageChanged = nextImage !== scene.sourceImageUrl;

    // ── «Usar imagen con movimiento cinematográfico», a mano (v4.1028) ──
    //
    // La persona eligió el respaldo sin IA para ESTA escena: no se gasta una
    // generación. Con otra foto se cambia primero la fuente; la adaptación de
    // lienzo no hace falta porque el 2.5D encuadra sobre el formato.
    if (requestedStrategy === 'fotografico') {
        const { rows: claimed } = await db.query(
            `UPDATE "ReelScene"
                SET status = 'rendering', "statusDetail" = 'Componiendo la fotografía en movimiento…',
                    "sourceImageUrl" = $3, "sourceMediaId" = COALESCE($4, "sourceMediaId"),
                    "expandedImageUrl" = CASE WHEN $5 THEN NULL ELSE "expandedImageUrl" END,
                    "durationSec" = $6, "updatedAt" = NOW()
              WHERE id = $1 AND status = $2 RETURNING *`,
            [scene.id, scene.status, nextImage, sourceMediaId || null, imageChanged, nextDuration]
        );
        if (!claimed.length) return { ok: false, status: 409, project, error: 'Otra acción tomó esta escena hace un instante.' };
        await touchLifecycle(scene.id, { extra: { autoRecoveries: 0 }, event: { type: 'manual_fallback', actor, imageChanged } });
        await fallbackSceneSafely(claimed[0], 'pedido a mano: fotografía con movimiento cinematográfico');
        const { rows: proj } = await db.query(
            `UPDATE "ReelProject"
                SET status = 'generating', "renderJobId" = NULL, "statusDetail" = NULL,
                    config = COALESCE(config, '{}'::jsonb) - 'renderClaimAt', "updatedAt" = NOW()
              WHERE id = $1 RETURNING *`,
            [project.id]
        );
        await appendNote(project.id, `Escena ${scene.position + 1}: resuelta a mano con la fotografía en movimiento cinematográfico (sin IA, sin créditos).`);
        const advanced = await advance(proj[0]).catch(e => { console.error(`[REEL] ${project.id} tras respaldo a mano:`, e.message); return proj[0]; });
        return { ok: true, project: advanced };
    }

    // Si cambió la imagen, el análisis viejo ya no describe nada: se
    // descarta y el prompt se arma sin refuerzos. Mantenerlo sería peor —
    // reforzaría la conservación de una marca que quizá ya no está.
    let analysis = !imageChanged ? scene.analysis : null;

    // Un análisis anterior a v4.797 no trae el mapa de acciones —quién
    // entrega, quién recibe, quién sostiene qué—, así que la protección
    // contra la acción invertida quedaría MUDA justo al regenerar, que es
    // cuando más se la necesita: `sanitizeAnalysis` siempre escribe
    // `interactions` (aunque sea vacío), de modo que su ausencia identifica
    // sin ambigüedad un análisis viejo. Se re-analiza ESTA foto — una
    // llamada de visión — y si la visión falla se degrada al análisis que
    // había: regenerar no puede fallar por una mejora accesoria.
    if (analysis && analysis.interactions === undefined) {
        try {
            const reUsage = [];
            const [fresh] = await analyzeImages([{ url: nextImage }], { usage: reUsage });
            if (fresh && !fresh.failed) analysis = { ...fresh, index: scene.sourceIndex };
            for (const u of reUsage) {
                await recordUsage({
                    projectId: project.id, clubId: scene.clubId || null, sceneId: scene.id,
                    operation: u.operation, provider: 'llm', model: u.model,
                    units: tokensOf(u.raw), unit: 'tokens', ms: u.ms, status: u.status,
                    target: u.target,
                    detail: 'Re-análisis al regenerar: el análisis guardado era anterior al mapa de acciones (v4.797)'
                });
            }
        } catch (e) {
            console.warn(`[REEL] re-análisis de la escena ${scene.id} falló, se usa el análisis guardado: ${e.message}`);
        }
    }

    const engineId = requestedEngine || (isEngineAvailable(scene.engine) ? scene.engine : DEFAULT_ENGINE);
    const engineChoice = resolveEngine({ engine: engineId, format: project.format, qualityTier: project.qualityTier });
    const generated = engineChoice.durations
        .filter(d => d >= nextDuration - 0.01)
        .sort((a, b) => a - b)[0] || Math.max(...engineChoice.durations);

    // La regeneración pasa por el MISMO criterio que la creación: si no, una
    // escena regenerada perdería la preservación estricta justo cuando se la
    // regenera por haber inventado a alguien.
    const strictPeople = project.config?.strictPeople === false ? false : true;
    const anim = resolveSceneAnimation({
        requested: resolveAnimationIntensity(project.config?.animationIntensity, project.config?.animationMode),
        analysis, autoControl: project.config?.autoControl !== false
    });
    // «Menos movimiento» baja UN nivel desde el que tenía la escena; nunca a cero.
    const baseIntensity = lessMotion ? shiftIntensity(scene.analysis?.resolvedIntensity || anim.intensity, -1) : anim.intensity;
    const level = resolveSceneIntensity({ analysis, requested: baseIntensity, strictPeople });
    if (analysis) {
        analysis.sceneNote = sceneInstructions || (imageChanged ? null : scene.analysis?.sceneNote || null);
        analysis.lastCorrections = null;
        analysis.animation = { intensity: level.intensity, requested: anim.requested, complexity: anim.complexity, sports: anim.sports, reason: lessMotion ? 'Regenerada a mano con menos movimiento.' : (anim.reason || level.reason) };
    }

    // ── La estrategia de este ciclo (v4.1028) ──
    //
    // La pedida a mano manda. Si no, el preflight sobre la foto; y si la
    // escena ya falló SEMÁNTICAMENTE con la narrativa, se arranca conservadora
    // en vez de pagar por repetir lo que ya se midió.
    const preflight = project.config?.preflight === false ? null : assessSceneMotionRisk(analysis);
    const tried = Array.isArray(scene.lifecycle?.strategiesTried) ? scene.lifecycle.strategiesTried : [];
    // v4.1418: siempre animada; la pedida a mano manda.
    void tried;
    const strategy = isSceneStrategy(requestedStrategy) ? requestedStrategy : anim.strategy;

    const prompt = composeScenePrompt({
        style: nextStyle,
        durationSec: generated,
        analysis,
        musicStyle: project.direction?.musicStyle || DEFAULT_MUSIC_STYLE,
        strictPeople,
        intensity: level.intensity,
        strategy,
        // Con otra foto el análisis se descarta, pero las instrucciones del
        // usuario siguen valiendo (v4.1404).
        editorNote: analysis?.editorNote || videoEditorNote(project.config?.editInstructions),
        mode: 'living',
        position: scene.position
    });

    // El ciclo se reinicia (`attempts = 0`): regenerar a mano es la ÚNICA vía
    // que vuelve a abrir el presupuesto de una escena, y es lo que el pedido
    // exige («salvo que el usuario explícitamente solicite regenerarla»). El
    // asset anterior NO se borra: sigue en la Biblioteca y en `lifecycle.assets`.
    const { rows: updated } = await db.query(
        `UPDATE "ReelScene"
         SET style = $2, "sourceImageUrl" = $3, "sourceMediaId" = COALESCE($4, "sourceMediaId"),
             analysis = $5, prompt = $6, "durationSec" = $7, "generatedDurationSec" = $8,
             status = 'pending', "statusDetail" = NULL, attempts = 0,
             quality = NULL, fidelity = NULL, "videoUrl" = NULL, "posterUrl" = NULL,
             "kieJobId" = NULL, "errorCode" = NULL, "nextAttemptAt" = NULL, "idempotencyKey" = NULL,
             strategy = $10, "promptVersion" = COALESCE("promptVersion", 1) + 1,
             -- Con otra foto, la adaptación anterior ya no describe nada:
             -- se descarta para que se rehaga desde la imagen nueva.
             "expandedImageUrl" = CASE WHEN $9 THEN NULL ELSE "expandedImageUrl" END,
             "expansionTaskId" = NULL,
             "expansionReport" = CASE WHEN $9 THEN NULL ELSE "expansionReport" END,
             "expansionAttempts" = CASE WHEN $9 THEN 0 ELSE "expansionAttempts" END,
             "updatedAt" = NOW()
         WHERE id = $1 AND status = $11 RETURNING *`,
        [
            scene.id, nextStyle, nextImage, sourceMediaId || null,
            analysis
                ? JSON.stringify({
                    ...analysis,
                    strictPeople: level.strictPeople,
                    resolvedIntensity: level.intensity,
                    intensityReason: level.reason,
                    preflight
                })
                : null,
            prompt,
            nextDuration, generated,
            imageChanged,
            strategy,
            scene.status
        ]
    );
    if (!updated.length) return { ok: false, status: 409, project, error: 'Otra acción tomó esta escena hace un instante.' };
    await touchLifecycle(scene.id, {
        extra: { autoRecoveries: 0, transientRetries: 0, strategiesTried: [], fallbackAttempts: 0 },
        event: { type: 'manual_regenerate', actor, strategy, style: nextStyle, imageChanged, promptVersion: updated[0].promptVersion }
    });

    // Con foto nueva hay que volver a adaptar el lienzo antes de animar.
    if (imageChanged) {
        const tier = resolveTier(project.format, project.qualityTier);
        const expandedScene = await startSceneExpansion(updated[0], {
            targetWidth: tier.width, targetHeight: tier.height, settings: EXPANSION_SETTINGS()
        });
        if (expandedScene.status === 'expanding') {
            const { rows: proj } = await db.query(
                `UPDATE "ReelProject" SET status = 'expanding', "renderJobId" = NULL, "statusDetail" = NULL,
                        config = COALESCE(config, '{}'::jsonb) - 'renderClaimAt', "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
                [project.id]
            );
            return { ok: true, project: proj[0] };
        }
        updated[0] = expandedScene;
    }

    // Por `dispatchPendingScene`: es quien reclama el intento y quien sabe
    // qué hacer si el proveedor no responde.
    await dispatchPendingScene(updated[0], { engineId: engineChoice.engineId, model: engineChoice.model });

    // El montaje anterior deja de valer: se limpia el job para que el
    // siguiente sondeo lance uno nuevo con la escena regenerada.
    const { rows: proj } = await db.query(
        `UPDATE "ReelProject"
         SET status = 'generating', "renderJobId" = NULL, "statusDetail" = NULL,
             config = COALESCE(config, '{}'::jsonb) - 'renderClaimAt', "updatedAt" = NOW()
         WHERE id = $1 RETURNING *`,
        [project.id]
    );

    console.log(`[REEL] escena ${scene.id} regenerada (estilo ${nextStyle}, estrategia ${strategy}, ${nextDuration}s)`);
    return { ok: true, project: proj[0] };
};

// ─── Revisión de las fotografías procesadas (v4.1404) ──────────────────────
//
// La etapa entre adaptar y animar. Mientras el Reel está en
// `reviewing_images` no se ha gastado ni un crédito de video, y estas son las
// únicas acciones que lo mueven: aprobar una foto, rehacerla con otras
// instrucciones, cambiarla por otra, quedarse con la original, o aprobar todo
// y continuar. Cada una toca SU escena: las demás quedan como están.

const reviewGuard = (project) => {
    if (!project) return { status: 404, error: 'Reel no encontrado' };
    if (!isImageReviewPending(project.config)) {
        return { status: 409, error: 'Las fotografías de este Reel ya se aprobaron: el video está en marcha.' };
    }
    if (REEL_STATUSES[project.status]?.terminal) {
        return { status: 409, error: `El Reel está en «${REEL_STATUSES[project.status].label}».` };
    }
    return null;
};

const fetchSceneOf = async (projectId, sceneId) => {
    const { rows } = await db.query('SELECT * FROM "ReelScene" WHERE id = $1 AND "projectId" = $2', [sceneId, projectId]);
    return rows[0] || null;
};

// Vuelve a poner el proyecto en `expanding` para que el sondeo procese la foto
// y, al terminar, `advance` lo devuelva solo a `reviewing_images`.
const reopenExpansion = async (projectId) => {
    const { rows } = await db.query(
        `UPDATE "ReelProject" SET status = 'expanding', "updatedAt" = NOW()
          WHERE id = $1 AND status IN ('reviewing_images', 'expanding') RETURNING *`,
        [projectId]
    );
    return rows[0] || null;
};

export const approveSceneImage = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        const bad = reviewGuard(project);
        if (bad) return res.status(bad.status).json({ error: bad.error });
        const approved = req.body?.approved !== false;
        const scene = await fetchSceneOf(project.id, req.params.sceneId);
        if (!scene) return res.status(404).json({ error: 'Escena no encontrada' });
        // La aprobación manual NO sustituye al control de calidad (v4.1407).
        if (approved && !sceneGatePassed(scene)) {
            const failing = (scene.expansionReport?.gate?.checks || []).filter(c => c.required && !c.ok).map(c => `${c.label}: ${c.detail}`);
            return res.status(409).json({
                error: `Esta fotografía no superó el control de calidad y no se puede aprobar${failing.length ? `: ${failing.join(' · ')}` : '.'} Corrígela, reemplázala, exclúyela o usa la original cambiando las reglas a sabiendas.`,
                gate: scene.expansionReport?.gate || null
            });
        }
        const { rows } = await db.query(
            `UPDATE "ReelScene"
                SET "expansionReport" = jsonb_set(COALESCE("expansionReport", '{}'::jsonb), '{review}', $3::jsonb),
                    "updatedAt" = NOW()
              WHERE id = $1 AND "projectId" = $2 AND status <> 'expanding' RETURNING id`,
            [scene.id, project.id, JSON.stringify({ approved, at: new Date().toISOString(), by: req.user?.email || null })]
        );
        if (!rows.length) return res.status(409).json({ error: 'La fotografía todavía se está procesando.' });
        await respondProject(res, project);
    } catch (e) {
        console.error('[REEL] aprobar foto:', e);
        res.status(500).json({ error: e.message });
    }
};

export const regenerateSceneImage = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        const bad = reviewGuard(project);
        if (bad) return res.status(bad.status).json({ error: bad.error });
        const scene = await fetchSceneOf(project.id, req.params.sceneId);
        if (!scene) return res.status(404).json({ error: 'Escena no encontrada' });

        const instructions = sanitizeEditInstructions(req.body?.instructions);
        // Qué corregir (v4.1407): sólo esa etapa se rehace. Sin operaciones,
        // se rehace todo.
        const ops = resolveRegenOperations(req.body?.operations);
        // Reclamo: un doble clic no lanza dos tareas de imagen (dos cobros).
        // La versión aprobada anterior queda en el historial y en S3.
        const { rows: claimed } = await db.query(
            `UPDATE "ReelScene"
                SET status = 'expanding', "expansionTaskId" = NULL,
                    "sourceReport" = jsonb_set(COALESCE("sourceReport", '{}'::jsonb), '{edit}', $3::jsonb),
                    "updatedAt" = NOW()
              WHERE id = $1 AND "projectId" = $2 AND status = 'pending' AND "kieJobId" IS NULL RETURNING *`,
            [scene.id, project.id, JSON.stringify({ instructions, operations: ops.operations, at: new Date().toISOString(), by: req.user?.email || null })]
        );
        if (!claimed.length) return res.status(409).json({ error: 'La fotografía ya se está procesando.' });

        await reopenExpansion(project.id);
        const tier = resolveTier(project.format, project.qualityTier);
        // `expandedImageUrl` sigue apuntando a la versión vigente: «eliminar
        // logotipos restantes» la limpia sin volver a ampliar.
        await startSceneExpansion(claimed[0], {
            targetWidth: tier.width, targetHeight: tier.height,
            settings: EXPANSION_SETTINGS(), force: true, operations: ops.operations
        });
        await db.query(`UPDATE "ReelScene" SET "expandedImageUrl" = NULL, "expandedS3Key" = NULL WHERE id = $1 AND status = 'expanding'`, [scene.id]);
        await refreshProjectCredits(project.id);
        await appendNote(project.id, `Foto ${scene.position + 1}: se pidió corregir — ${ops.operations.map(o => REGEN_LABELS[o] || o).join(', ')}${instructions ? ` («${instructions.slice(0, 120)}»)` : ''}.`);
        const fresh = await fetchProject(project.id, req.user);
        const advanced = await advance(fresh).catch(e => { console.error(`[REEL] ${project.id} tras regenerar foto:`, e.message); return fresh; });
        await respondProject(res, advanced);
    } catch (e) {
        console.error('[REEL] regenerar foto:', e);
        res.status(500).json({ error: e.message });
    }
};

const REGEN_LABELS = Object.fromEntries(regenOperationsCatalog().map(o => [o.id, o.label]));

export const replaceSceneImage = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        const bad = reviewGuard(project);
        if (bad) return res.status(bad.status).json({ error: bad.error });
        const scene = await fetchSceneOf(project.id, req.params.sceneId);
        if (!scene) return res.status(404).json({ error: 'Escena no encontrada' });
        const url = req.body?.sourceImageUrl;
        if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'Falta la URL de la fotografía nueva.' });

        // La foto nueva se mira con el mismo análisis del director: sin él, la
        // escena se animaría con el censo, la marca y los superpuestos de la
        // foto ANTERIOR. Si la visión falla se sigue con un análisis neutro.
        const usage = [];
        const [fresh] = await analyzeImages([{ url }], { usage });
        for (const u of usage) {
            await recordUsage({
                projectId: project.id, clubId: scene.clubId || null, sceneId: scene.id,
                operation: u.operation, provider: 'llm', model: u.model,
                units: tokensOf(u.raw), unit: 'tokens', ms: u.ms, status: u.status,
                target: `Foto ${scene.position + 1} (reemplazo)`
            });
        }
        const strictPeople = project.config?.strictPeople === false ? false : true;
        const level = resolveSceneIntensity({
            analysis: fresh, requested: project.config?.motionIntensity || DEFAULT_MOTION_INTENSITY, strictPeople
        });
        const preflight = project.config?.preflight === false ? null : assessSceneMotionRisk(fresh);
        const analysis = {
            ...fresh, index: scene.sourceIndex,
            strictPeople: level.strictPeople, resolvedIntensity: level.intensity, intensityReason: level.reason,
            preflight, editorNote: videoEditorNote(project.config?.editInstructions)
        };
        // v4.1418: la foto nueva entra animada, con la intensidad que admite.
        const anim = resolveSceneAnimation({
            requested: resolveAnimationIntensity(project.config?.animationIntensity, project.config?.animationMode),
            analysis, autoControl: project.config?.autoControl !== false
        });
        const animLevel = resolveSceneIntensity({ analysis: fresh, requested: anim.intensity, strictPeople });
        analysis.resolvedIntensity = animLevel.intensity;
        analysis.animation = { intensity: animLevel.intensity, requested: anim.requested, complexity: anim.complexity, sports: anim.sports, reason: anim.reason || animLevel.reason };
        analysis.startStrategy = { strategy: anim.strategy, downgraded: Boolean(anim.reason), reason: anim.reason, mode: anim.requested };
        void level;
        const strategy = anim.strategy;
        const prompt = composeScenePrompt({
            style: scene.style, durationSec: scene.generatedDurationSec || scene.durationSec, analysis,
            musicStyle: project.direction?.musicStyle || DEFAULT_MUSIC_STYLE,
            intensity: animLevel.intensity, strictPeople, strategy,
            mode: 'living', position: scene.position
        });

        const { rows: claimed } = await db.query(
            `UPDATE "ReelScene"
                SET "sourceImageUrl" = $3, "sourceMediaId" = $4, analysis = $5, prompt = $6, strategy = $7,
                    status = 'expanding', "expansionTaskId" = NULL,
                    "normalizedImageUrl" = NULL, "normalizedS3Key" = NULL, "sourceReport" = NULL,
                    "expandedImageUrl" = NULL, "expandedS3Key" = NULL,
                    "expansionReport" = NULL, "expansionAttempts" = 0, "updatedAt" = NOW()
              WHERE id = $1 AND "projectId" = $2 AND status = 'pending' AND "kieJobId" IS NULL RETURNING *`,
            [scene.id, project.id, url, req.body?.sourceMediaId || null, JSON.stringify(analysis), prompt, strategy]
        );
        if (!claimed.length) return res.status(409).json({ error: 'La fotografía de esta escena se está procesando: esperá a que termine.' });

        // El análisis del proyecto y la lista de fotos siguen a la escena:
        // los usan el copy, el guion y la ficha.
        const idx = Number(scene.sourceIndex);
        if (Number.isInteger(idx) && idx >= 0) {
            const list = Array.isArray(project.analysis) ? [...project.analysis] : [];
            list[idx] = { ...fresh, index: idx };
            await db.query(
                `UPDATE "ReelProject"
                    SET analysis = $2,
                        config = CASE WHEN jsonb_typeof(config->'sourceImages') = 'array'
                                      THEN jsonb_set(config, ARRAY['sourceImages', $3::text], $4::jsonb)
                                      ELSE config END,
                        "updatedAt" = NOW()
                  WHERE id = $1`,
                [project.id, JSON.stringify(list), String(idx), JSON.stringify({ id: req.body?.sourceMediaId || null, url })]
            );
        }

        await reopenExpansion(project.id);
        const tier = resolveTier(project.format, project.qualityTier);
        await startSceneExpansion(claimed[0], { targetWidth: tier.width, targetHeight: tier.height, settings: EXPANSION_SETTINGS() });
        await refreshProjectCredits(project.id);
        await appendNote(project.id, `Foto ${scene.position + 1}: reemplazada en la revisión. Las demás escenas no se tocaron.`);
        const after = await fetchProject(project.id, req.user);
        const advanced = await advance(after).catch(e => { console.error(`[REEL] ${project.id} tras reemplazar foto:`, e.message); return after; });
        await respondProject(res, advanced);
    } catch (e) {
        console.error('[REEL] reemplazar foto:', e);
        res.status(500).json({ error: e.message });
    }
};

export const useOriginalSceneImage = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        const bad = reviewGuard(project);
        if (bad) return res.status(bad.status).json({ error: bad.error });
        const scene = await fetchSceneOf(project.id, req.params.sceneId);
        if (!scene) return res.status(404).json({ error: 'Escena no encontrada' });
        if (scene.status !== 'pending') return res.status(409).json({ error: 'La fotografía todavía se está procesando.' });

        // ── Sin excepciones silenciosas (v4.1407) ──
        //
        // La original sólo se usa si CUMPLE las reglas activas. Si no está en el
        // formato, o tiene logotipos superpuestos que la regla pide quitar, hay
        // que desactivar esa regla para ESTA escena a sabiendas: la petición
        // tiene que traer `overrideRules` con cada regla que se incumple.
        const r = scene.expansionReport || {};
        const { rules } = await loadEditContext(scene);
        const tier = resolveTier(project.format, project.qualityTier);
        const removable = overlaysToRemove({ overlayGraphics: r.detection?.overlays || [] }, rules);
        const compliance = originalCompliance({
            sourceWidth: r.sourceWidth || scene.sourceReport?.normalized?.width, sourceHeight: r.sourceHeight || scene.sourceReport?.normalized?.height,
            target: { width: tier.width, height: tier.height }, rules, removableOverlays: removable,
            tolerance: EXPANSION_SETTINGS().tolerance
        });
        const overrides = Array.isArray(req.body?.overrideRules) ? req.body.overrideRules.filter(x => ['adaptFormat', 'removeOverlays'].includes(x)) : [];
        const uncovered = compliance.violations.filter(v => !overrides.includes(v.rule));
        if (uncovered.length) {
            return res.status(409).json({
                error: 'La fotografía original no cumple las reglas de esta pieza. Para usarla hay que desactivarlas para esta escena.',
                requiresRuleChange: uncovered
            });
        }
        const { rows } = await db.query(
            `UPDATE "ReelScene"
                SET "expandedImageUrl" = NULL, "expandedS3Key" = NULL,
                    "expansionReport" = COALESCE("expansionReport", '{}'::jsonb)
                        || jsonb_build_object('userChoice', 'original', 'discardedImageUrl', "expandedImageUrl",
                                              'ruleOverrides', $4::jsonb, 'stage', 'original',
                                              'review', $3::jsonb),
                    "updatedAt" = NOW()
              WHERE id = $1 AND "projectId" = $2 AND status = 'pending' RETURNING position`,
            [scene.id, project.id, JSON.stringify({ approved: true, at: new Date().toISOString(), by: req.user?.email || null }), JSON.stringify(overrides)]
        );
        if (!rows.length) return res.status(409).json({ error: 'La fotografía todavía se está procesando.' });
        await appendNote(project.id,
            `Foto ${rows[0].position + 1}: se usa la fotografía original` +
            (overrides.length ? `, desactivando para esta escena: ${overrides.map(o => o === 'adaptFormat' ? 'adaptar al formato (el montaje la encuadra al centro)' : 'eliminar logotipos superpuestos').join(' y ')}.` : ' (cumple las reglas).'));
        await respondProject(res, project);
    } catch (e) {
        console.error('[REEL] usar original:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── Recuperar una versión anterior que SÍ pasó el control (v4.1407) ──
export const restoreSceneImage = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        const bad = reviewGuard(project);
        if (bad) return res.status(bad.status).json({ error: bad.error });
        const scene = await fetchSceneOf(project.id, req.params.sceneId);
        if (!scene) return res.status(404).json({ error: 'Escena no encontrada' });
        if (scene.status !== 'pending') return res.status(409).json({ error: 'La fotografía todavía se está procesando.' });
        const r = { ...(scene.expansionReport || {}) };
        const idx = Number(req.body?.index);
        const entry = Array.isArray(r.history) ? r.history[idx] : null;
        if (!entry?.url || entry.gatePassed !== true) {
            return res.status(409).json({ error: 'Sólo se puede recuperar una versión que haya superado el control de calidad.' });
        }
        r.gate = entry.gate || r.gate; r.preservation = entry.preservation || r.preservation;
        r.stage = 'ready'; r.state = 'done'; r.failed = false; r.reason = null; r.consequence = null;
        r.candidateUrl = null; r.review = null; r.userChoice = null;
        logStage(r, 'validating', 'done', `Se recuperó la versión del ${entry.at}.`);
        r.stage = 'ready';
        await writeImageReport(scene.id, r, { status: 'pending', expanded: { url: entry.url, key: null } });
        await appendNote(project.id, `Foto ${scene.position + 1}: se recuperó una versión anterior aprobada por el control.`);
        await respondProject(res, project);
    } catch (e) {
        console.error('[REEL] restaurar foto:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── Excluir una escena del video (v4.1407) ──
//
// Una foto que no se puede corregir se puede SACAR del video, siempre que
// queden al menos las que el módulo exige. Se borra su escena, se renumeran
// las demás y la duración y la cantidad se recalculan: el montaje cuenta las
// escenas desde `config.sceneCount`.
export const excludeScene = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        const bad = reviewGuard(project);
        if (bad) return res.status(bad.status).json({ error: bad.error });
        const scenes = await fetchScenes(project.id);
        const scene = scenes.find(sc => sc.id === req.params.sceneId);
        if (!scene) return res.status(404).json({ error: 'Escena no encontrada' });
        if (scene.status === 'expanding' || scene.kieJobId) return res.status(409).json({ error: 'La escena está en proceso: espera a que termine.' });
        if (scenes.length - 1 < MIN_SCENE_COUNT) {
            return res.status(409).json({ error: `El video necesita al menos ${MIN_SCENE_COUNT} escenas: reemplaza la fotografía en vez de excluirla.` });
        }
        await db.query('DELETE FROM "ReelScene" WHERE id = $1 AND "projectId" = $2', [scene.id, project.id]);
        const rest = scenes.filter(sc => sc.id !== scene.id).sort((x, y) => x.position - y.position);
        for (let i = 0; i < rest.length; i++) {
            if (rest[i].position !== i) await db.query('UPDATE "ReelScene" SET position = $2 WHERE id = $1', [rest[i].id, i]);
        }
        const direction = project.direction && Array.isArray(project.direction.scenes)
            ? { ...project.direction, scenes: project.direction.scenes.filter(d => d.sourceIndex !== scene.sourceIndex) }
            : project.direction;
        const overlapsOf = (t) => (TRANSITIONS[t]?.overlap ?? 0.5);
        const total = rest.reduce((n, sc) => n + (Number(sc.durationSec) || 0), 0)
            - rest.slice(0, -1).reduce((n, sc) => n + overlapsOf(sc.transitionOut), 0);
        await db.query(
            `UPDATE "ReelProject"
                SET direction = $2,
                    config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('sceneCount', $3::int)
                             || jsonb_build_object('timing', COALESCE(config->'timing', '{}'::jsonb) || jsonb_build_object('finalDurationSec', $4::numeric)),
                    "updatedAt" = NOW()
              WHERE id = $1`,
            [project.id, JSON.stringify(direction), rest.length, Number(total.toFixed(2))]
        );
        await refreshProjectCredits(project.id);
        await appendNote(project.id, `Escena ${scene.position + 1} excluida del video desde la revisión: quedan ${rest.length} escenas (~${Math.round(total)} s).`);
        const fresh = await fetchProject(project.id, req.user);
        await respondProject(res, fresh);
    } catch (e) {
        console.error('[REEL] excluir escena:', e);
        res.status(500).json({ error: e.message });
    }
};

export const continueAfterImageReview = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        const bad = reviewGuard(project);
        if (bad) return res.status(bad.status).json({ error: bad.error });
        const scenes = await fetchScenes(project.id);
        if (scenes.some(s => s.status === 'expanding')) {
            return res.status(409).json({ error: 'Todavía se está procesando alguna fotografía: espera a que termine para continuar.' });
        }
        // Ninguna foto sin resolver pasa al motor de video (v4.1407): ni la que
        // requiere corrección ni la que no superó el control de calidad.
        const unresolved = scenes.filter(sc => sceneNeedsReview(sc) && !sceneGatePassed(sc));
        if (unresolved.length) {
            return res.status(409).json({
                error: `${unresolved.length === 1 ? 'La escena' : 'Las escenas'} ${unresolved.map(sc => sc.position + 1).join(', ')} ${unresolved.length === 1 ? 'requiere' : 'requieren'} corrección antes de animar: corrígelas, reemplázalas, exclúyelas o usa la original cambiando las reglas.`,
                unresolved: unresolved.map(sc => sc.id)
            });
        }
        const actor = req.user?.email || null;
        const at = new Date().toISOString();

        // Reclamo del proyecto: sólo UNA petición pasa de la revisión al video.
        const { rows: claimed } = await db.query(
            `UPDATE "ReelProject"
                SET status = 'generating',
                    config = jsonb_set(COALESCE(config, '{}'::jsonb), '{imageReview}', $2::jsonb),
                    "updatedAt" = NOW()
              WHERE id = $1 AND status IN ('reviewing_images', 'expanding') RETURNING *`,
            [project.id, JSON.stringify({ ...(project.config?.imageReview || {}), enabled: true, approvedAt: at, approvedBy: actor })]
        );
        if (!claimed.length) return res.status(409).json({ error: 'Otra acción tomó este Reel hace un instante.' });

        // «Aprobar todas»: las que quedaban sin marcar se aprueban con quien
        // continuó, para que la ficha diga quién dio el visto bueno.
        await db.query(
            `UPDATE "ReelScene"
                SET "expansionReport" = jsonb_set(COALESCE("expansionReport", '{}'::jsonb), '{review}', $2::jsonb)
              WHERE "projectId" = $1
                AND COALESCE(("expansionReport"->'review'->>'approved')::boolean, false) = false`,
            [project.id, JSON.stringify({ approved: true, at, by: actor, bulk: true })]
        );

        const pending = (await fetchScenes(project.id)).filter(s => s.status === 'pending' && !s.kieJobId);
        await Promise.allSettled(pending.map(sc =>
            dispatchPendingScene(sc, { engineId: sc.engine || project.engine, model: sc.engineModel || project.engineModel })
        ));
        await refreshProjectCredits(project.id);
        const summary = reviewSummary(scenes);
        await appendNote(project.id, `Fotografías aprobadas${actor ? ` por ${actor}` : ''} (${summary.toReview} revisadas): empieza la animación de ${scenes.length} escenas.`);
        const advanced = await advance(claimed[0]).catch(e => { console.error(`[REEL] ${project.id} tras aprobar:`, e.message); return claimed[0]; });
        await respondProject(res, advanced);
    } catch (e) {
        console.error('[REEL] continuar tras revisión:', e);
        res.status(500).json({ error: e.message });
    }
};

// ── «Aprobar escena» (v4.1415) ──
//
// Deja constancia de que una persona MIRÓ el clip y lo acepta: una escena en
// «Revisar» pasa a «Lista». No sirve para colar un clip que el control de
// calidad rechazó por IDENTIDAD —un rostro, un cuerpo o un dorsal alterados,
// una persona inventada—: ése no se usa nunca, se regenera o se resuelve sin
// IA. Es la regla del cliente, y la valida el servidor, no el botón.
export const approveSceneClip = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        const scene = await fetchSceneOf(project.id, req.params.sceneId);
        if (!scene) return res.status(404).json({ error: 'Escena no encontrada' });
        if (!scene.videoUrl || !isUsableSceneStatus(scene.status)) {
            return res.status(409).json({ error: 'La escena todavía no tiene un clip que se pueda aprobar.' });
        }
        const f = scene.fidelity || {};
        if (f.qa?.identityFailed || f.people?.invented === true || f.composition?.failed) {
            return res.status(409).json({
                error: 'El control de calidad rechazó este clip por identidad (rostros, anatomía, personas o encuadre): no se puede aprobar. Regenerá con menos movimiento, en modo cinematográfico seguro o animando sólo la cámara.',
                code: 'QA_IDENTITY_REJECTED'
            });
        }
        const actor = req.user?.email || null;
        await db.query(
            `UPDATE "ReelScene" SET status = CASE WHEN status = 'needs_review' THEN 'ready' ELSE status END,
                    "statusDetail" = CASE WHEN status = 'needs_review' THEN $2 ELSE "statusDetail" END, "updatedAt" = NOW()
              WHERE id = $1`,
            [scene.id, `Aprobada a mano${actor ? ` por ${actor}` : ''} tras revisar el clip.`]
        );
        await touchLifecycle(scene.id, { extra: { clipApprovedAt: new Date().toISOString(), clipApprovedBy: actor }, event: { type: 'clip_approved', actor } });
        await appendNote(project.id, `Escena ${scene.position + 1}: aprobada a mano tras revisar el clip.`);
        const fresh = await fetchProject(project.id, req.user);
        await respondProject(res, fresh || project);
    } catch (e) {
        console.error('[REEL] aprobar escena:', e);
        res.status(500).json({ error: e.message });
    }
};

export const regenerateScene = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        const r = await regenerateReelScene(project.id, req.params.sceneId, req.body || {}, { actor: req.user?.email || null });
        if (!r.ok) return res.status(r.status || 500).json({ error: r.error });
        await respondProject(res, r.project);
    } catch (e) {
        console.error('[REEL] regenerate scene:', e);
        res.status(500).json({ error: e.message });
    }
};

// Cambia la duración o la transición de una escena SIN regenerar el clip. Es
// una decisión de montaje: el clip ya existe y sólo se usa otro tramo de él.
export const updateScene = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        const { rows } = await db.query(
            'SELECT * FROM "ReelScene" WHERE id = $1 AND "projectId" = $2',
            [req.params.sceneId, project.id]
        );
        const scene = rows[0];
        if (!scene) return res.status(404).json({ error: 'Escena no encontrada' });

        const { durationSec, transitionOut } = req.body || {};
        const updates = [];
        const params = [scene.id];
        let p = 2;

        if (Number.isFinite(Number(durationSec))) {
            const want = Math.min(MAX_SCENE_SEC, Math.max(MIN_SCENE_SEC, Number(durationSec)));
            // No se puede usar más metraje del que el clip tiene. Alargar más
            // allá de lo generado exigiría regenerar, y eso es otro endpoint.
            const available = Number(scene.generatedDurationSec || scene.durationSec);
            if (want > available + 0.01) {
                return res.status(400).json({
                    error: `El clip generado dura ${available}s: para llegar a ${want}s hay que regenerar la escena.`,
                    maxDurationSec: available
                });
            }
            updates.push(`"durationSec" = $${p++}`); params.push(want);
        }
        if (TRANSITIONS[transitionOut]) {
            updates.push(`"transitionOut" = $${p++}`); params.push(transitionOut);
        }
        if (!updates.length) return res.status(400).json({ error: 'Nada que cambiar.' });

        await db.query(
            `UPDATE "ReelScene" SET ${updates.join(', ')}, "updatedAt" = NOW() WHERE id = $1`,
            params
        );

        // El montaje hay que rehacerlo, pero los clips no: se limpia el job.
        const { rows: proj } = await db.query(
            `UPDATE "ReelProject"
             SET "renderJobId" = NULL, "statusDetail" = NULL, "updatedAt" = NOW()
             WHERE id = $1 RETURNING *`,
            [project.id]
        );

        const scenes = await fetchScenes(project.id);
        const relaunched = await submitAssembly(proj[0], scenes);
        await respondProject(res, relaunched);
    } catch (e) {
        console.error('[REEL] update scene:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Música ────────────────────────────────────────────────────────────────
//
// Reemplazar la pista desde la previsualización. Se puede pedir otro estilo
// —que regenera— o una URL concreta de la Biblioteca —que no cuesta nada—.
// La duración REAL de la pieza tal como la va a montar `submitAssembly`:
// escenas utilizables menos los fundidos, más el outro con el suyo. Es lo que
// se le pide al motor de música al regenerar la banda sonora (v4.1034) — con
// `config.timing.finalDurationSec` la pista se pedía para las escenas de
// origen, sin el outro, y llegaba corta al montaje. Sin escenas usables se
// cae al valor previsto.
const timelineSecFor = (project, scenes) => {
    const usable = (scenes || []).filter(hasUsableClip);
    if (!usable.length) return project.config?.timing?.finalDurationSec || TARGET_TOTAL_SEC;
    const outroCfg = project.config?.outro;
    const spec = buildEditSpec({
        scenes: usable.map(s => ({ videoUrl: s.videoUrl, durationSec: Number(s.durationSec), transitionOut: s.transitionOut })),
        tier: resolveTier(project.format, project.qualityTier),
        outro: outroCfg?.enabled && outroCfg.url ? outroClipFor(outroCfg) : null
    });
    return Number(spec.totalSec) || project.config?.timing?.finalDurationSec || TARGET_TOTAL_SEC;
};

export const changeMusic = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        // `regenerate: true` vuelve a pedir la pista con el estilo que el Reel
        // ya tiene: es el gesto de la ficha cuando la música quedó corta.
        const body = req.body || {};
        const { url, mediaId, mute } = body;
        const style = body.regenerate ? (project.direction?.musicStyle || project.musicStyle) : body.style;

        if (mute) {
            await db.query(
                `UPDATE "ReelProject"
                 SET "musicUrl" = NULL, "musicTaskId" = NULL, "musicProvider" = NULL,
                     config = jsonb_set(config, '{withMusic}', 'false'::jsonb),
                     "renderJobId" = NULL, "updatedAt" = NOW()
                 WHERE id = $1`,
                [project.id]
            );
        } else if (typeof url === 'string' && url.startsWith('http')) {
            await db.query(
                `UPDATE "ReelProject"
                 SET "musicUrl" = $2, "musicMediaId" = $3, "musicProvider" = 'library',
                     "musicTaskId" = NULL, config = jsonb_set(config, '{withMusic}', 'true'::jsonb),
                     "renderJobId" = NULL, "updatedAt" = NOW()
                 WHERE id = $1`,
                [project.id, url, mediaId || null]
            );
        } else if (MUSIC_STYLES[style]) {
            await db.query(
                `UPDATE "ReelProject"
                 SET "musicUrl" = NULL, "musicTaskId" = NULL, "musicStyle" = $2,
                     direction = jsonb_set(COALESCE(direction,'{}'::jsonb), '{musicStyle}', $3::jsonb),
                     config = jsonb_set(config, '{withMusic}', 'true'::jsonb),
                     "renderJobId" = NULL, "updatedAt" = NOW()
                 WHERE id = $1`,
                [project.id, style, JSON.stringify(style)]
            );
            const track = await resolveSoundtrack(project, {
                style,
                durationSec: timelineSecFor(project, await fetchScenes(project.id))
            });
            // Con un proveedor síncrono la pista ya está: no hay nada que
            // sondear y el montaje puede relanzarse en el acto.
            if (track.state === 'queued') {
                await db.query(`UPDATE "ReelProject" SET status = 'scoring', "updatedAt" = NOW() WHERE id = $1`, [project.id]);
            }
        } else {
            return res.status(400).json({ error: 'Indicá un estilo musical válido, una URL de pista o `mute: true`.' });
        }

        // Con la música resuelta en el acto (biblioteca o silencio) el montaje
        // se relanza ya; si hay que generarla, lo hará el sondeo.
        const { rows } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [project.id]);
        let updated = rows[0];
        if (updated.status !== 'scoring') {
            const scenes = await fetchScenes(project.id);
            updated = await submitAssembly(updated, scenes);
        }
        await respondProject(res, updated);
    } catch (e) {
        console.error('[REEL] change music:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Montaje manual ────────────────────────────────────────────────────────
//
// Rehace el montaje con lo que ya está generado. Sirve tras cambiar la calidad
// de salida, al enganchar o quitar un outro, o cuando el proveedor falló y ya
// se corrigió su configuración.

/**
 * ⚠️ EL ÚNICO CAMINO DE REMONTAJE (v4.1047).
 *
 * Lo llaman el botón «Volver a montar» y las dos vías del outro. Con un
 * remontaje escrito en cada una, el día que se corrija cómo se libera el
 * candado —o qué se exige antes de montar— una se queda atrás y el fallo es
 * MUDO: las dos siguen devolviendo un proyecto, y lo que se separa es qué
 * archivo termina publicándose.
 *
 * NO REGENERA NADA: monta con los clips que ya existen. Ninguna llamada al
 * motor image-to-video, ningún crédito de video. Es la regla de v4.1032 y la
 * sostiene una prueba que lee este archivo.
 *
 * Devuelve `{ ok, project, reason }`. Que no se pueda montar no es una
 * excepción: es un estado que hay que poder decir con su motivo.
 */
const remountReel = async (project) => {
    const scenes = await fetchScenes(project.id);
    if (scenes.some(s => !s.videoUrl)) {
        return { ...remountOutcome({ launched: false, blockedReason: 'Todavía hay escenas sin generar.' }), project };
    }

    // ⚠️ NO SE PISA UN MONTAJE EN CURSO (v4.1050, regla de v4.786).
    //
    // Hasta acá se borraba `renderClaimAt` A CIEGAS antes de llamar a
    // `submitAssembly`, o sea que el botón LIBERABA el candado de un montaje
    // que estaba corriendo y lanzaba una SEGUNDA codificación del mismo Reel
    // en paralelo: dos procesos escribiendo `videoUrl`, `renderSpec` y el
    // sello del máster, y el que termina último gana. Con el montaje local
    // durando minutos, dos clics separados por dos minutos bastan — es
    // exactamente el reloj de las capturas del reporte.
    //
    // El candado ya se rescata solo: `submitAssembly` lo reclama con la
    // ventana de 6 minutos, así que uno huérfano no bloquea para siempre. Lo
    // que hacía falta acá era RESPETAR el vivo y DECIRLO, en vez de que el
    // montaje en curso se leyera como un montaje relanzado.
    const { rows: enCurso } = await db.query(
        `SELECT 1 FROM "ReelProject"
          WHERE id = $1
            AND (config->>'renderClaimAt')::timestamptz >= NOW() - INTERVAL '6 minutes'`,
        [project.id]
    );
    if (enCurso.length) {
        return {
            ...remountOutcome({
                launched: false, blockedState: 'en_curso',
                blockedReason: 'Ya hay un montaje de este Reel en curso. Cuando termine, la ficha se actualiza sola con el archivo nuevo.'
            }),
            project
        };
    }

    await db.query('UPDATE "ReelProject" SET "renderJobId" = NULL WHERE id = $1', [project.id]);

    const resultado = await submitAssembly(project, scenes, { outroEnDosPasos: true });

    // ⚠️ EL DESENLACE SE LEE DE LA FILA RESULTANTE, NO DE HABER LLEGADO ACÁ
    // (v4.1050). `submitAssembly` devuelve una fila TAMBIÉN cuando el montaje
    // terminó en `error`, cuando faltan escenas y cuando otro proceso tenía el
    // candado: sin releer, las tres se contestaban como un montaje logrado.
    return { ...remountOutcome({ ...remountReading(resultado), baseReady: Boolean(resultado?.__baseLista) }), project: resultado };
};

// Lo que hay que leer de una fila para saber qué pasó con su archivo. Vive en
// un solo sitio porque lo consumen el botón de montar y la vía de guardar el
// outro: con dos lecturas, una diría «al día» mientras la otra dice que no.
const remountReading = (row) => ({
    status: row?.status || null,
    statusDetail: row?.statusDetail || null,
    sync: outroSyncState({
        outro: row?.config?.outro,
        renderSpec: row?.renderSpec,
        hasMaster: Boolean(row?.videoUrl),
        master: row?.config?.master,
        masterDurationSec: row?.durationSec
    })
});

export const renderReel = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        const { qualityTier } = req.body || {};
        let current = project;
        if (qualityTier && resolveTier(project.format, qualityTier).id === qualityTier) {
            const { rows } = await db.query(
                'UPDATE "ReelProject" SET "qualityTier" = $2, "updatedAt" = NOW() WHERE id = $1 RETURNING *',
                [project.id, qualityTier]
            );
            current = rows[0];
        }

        const montado = await remountReel(current);

        // ⚠️ EL PROYECTO VIAJA SIEMPRE, TAMBIÉN CUANDO NO SE MONTÓ (v4.1050).
        // Un 400 dejaría a la ficha con la copia ANTERIOR —`onChanged` no
        // corre— y quien mira seguiría viendo el estado de hace un intento.
        // Lo que cambia es el DESENLACE, que viaja al lado y es lo que la
        // pantalla pinta: verde cuando el archivo quedó al día, rojo con su
        // motivo cuando no. Es ADITIVO: un cliente que no lo lea se comporta
        // como antes.
        await respondProject(res, montado.project, 200, {
            remount: { ok: montado.ok, state: montado.state, reason: montado.reason, next: montado.next || null }
        });
    } catch (e) {
        console.error('[REEL] render:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Banda sonora ──────────────────────────────────────────────────────────
//
// `startSoundtrack` devuelve una de tres formas según el proveedor que resolvió
// la cadena: un buffer (síncrono), una URL (biblioteca) o un id de tarea
// (asíncrono). Este helper las unifica y deja el proyecto con `musicUrl` puesto
// cuando ya hay archivo, para que el resto del flujo no tenga que saber por
// dónde vino.
const resolveSoundtrack = async (project, { style, durationSec }) => {
    const musicStartedAt = Date.now();
    const track = await startSoundtrack({
        style,
        durationSec,
        clubId: project.clubId,
        metadata: { reelProjectId: project.id }
    });

    // La música se registra contra el proveedor que REALMENTE la atendió, no
    // contra el que se pidió: si el principal cayó y respondió el respaldo, el
    // panel tiene que mostrar el respaldo.
    await recordUsage({
        projectId: project.id, clubId: project.clubId,
        operation: 'music.generate',
        provider: track.provider === 'stable_audio' ? 'stability'
            : track.provider === 'kie_music' ? 'kie' : 'elevenlabs',
        model: track.model || track.provider || null,
        units: durationSec, unit: 'seconds',
        ms: Date.now() - musicStartedAt,
        status: track.state === 'failed' ? 'error' : 'ok',
        detail: track.state === 'failed' ? track.failMsg : `${style} · ${durationSec}s`,
        target: 'Banda sonora'
    });

    // Lo que se intentó y falló va al historial: que el principal cayera y lo
    // salvara el respaldo es exactamente lo que hay que poder ver después.
    for (const note of track.attempted || []) {
        await appendNote(project.id, `Música: falló ${note}${track.provider ? `; se usó ${track.provider}.` : '.'}`);
    }

    let url = track.url;
    let s3Key = null;

    // Modo síncrono: el audio ya está en memoria. Se sube y queda listo — sin
    // sondeo y sin URL de proveedor que caduque antes de copiarla.
    if (track.buffer) {
        const upload = await uploadBuffer(
            track.buffer,
            `clubs/${project.clubId || 'global'}/reels/music/${project.id}-${Date.now()}.${track.extension || 'mp3'}`,
            track.contentType || 'audio/mpeg'
        );
        url = upload.url;
        s3Key = upload.key;
    }

    // ⚠️ PARA QUÉ DURACIÓN SE PIDIÓ LA PISTA QUEDA ESCRITO (v4.1058). Es el
    // `music_duration` del pedido y va en `config`, que ya es JSONB: una
    // columna nueva obligaría a enumerarla en el atajo del ensure y su ausencia
    // dejaría el `ALTER` sin correr jamás (la trampa de v4.908). Sin este dato,
    // «¿por qué el instrumental de este Reel dura 14 s?» no se puede contestar
    // después — y es justo lo que hay que poder comprobar cuando la duración
    // del Reel cambia y hay que decidir si la música se vuelve a pedir.
    await db.query(
        `UPDATE "ReelProject"
         SET "musicProvider" = $2, "musicTaskId" = $3, "musicUrl" = $4,
             "musicS3Key" = COALESCE($5, "musicS3Key"), "musicPrompt" = $6,
             config = jsonb_set(COALESCE(config, '{}'::jsonb), '{music}', $7::jsonb, true),
             "updatedAt" = NOW()
         WHERE id = $1`,
        [project.id, track.provider, track.taskId, url, s3Key, track.prompt || null,
            JSON.stringify({
                style: style || null,
                // La duración PEDIDA. La que de verdad tiene la pista la mide el
                // grafo al montar: acá se guarda para qué se pidió.
                requestedDurationSec: Number.isFinite(durationSec) ? Number(durationSec) : null,
                provider: track.provider || null,
                model: track.model || null,
                state: track.state || null,
                requestedAt: new Date().toISOString(),
            })]
    );

    if (track.state === 'failed') {
        await appendNote(project.id, `${track.failMsg} El Reel se monta sin música.`);
    }

    return { ...track, url, s3Key };
};

// ─── Narración ─────────────────────────────────────────────────────────────
//
// El guion NO es el copy: uno se lee y el otro se escucha. Un texto con
// hashtags narrado en voz alta suena absurdo, así que son dos generadores.
//
// La sincronía no se pide, se construye: el Narrative Timing Engine escribe,
// sintetiza, MIDE el archivo real con FFmpeg y corrige el presupuesto de
// palabras hasta que la locución entra en el hueco disponible.

// ⚠️ UNA VERSIÓN NUEVA PUEDE NACER COMO BORRADOR (v4.1236). El panel genera,
// se escucha y recién después se APLICA: hasta aplicarla, la versión vigente
// —la que el montaje mezcla— sigue siendo la anterior. `current: false` la
// inserta sin tocar la vigente; el índice único parcial sólo restringe las
// vigentes, así que los borradores conviven sin conflicto.
const insertNarrationVersion = async (project, fitted, meta, { current = true } = {}) => {
    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        const { rows: prev } = await client.query(
            'SELECT COALESCE(MAX(version), 0) AS v FROM "ReelNarration" WHERE "projectId" = $1',
            [project.id]
        );
        if (current) {
            await client.query(
                'UPDATE "ReelNarration" SET "isCurrent" = FALSE WHERE "projectId" = $1 AND "isCurrent"',
                [project.id]
            );
        }
        const { rows } = await client.query(
            `INSERT INTO "ReelNarration" (
                id, "projectId", "clubId", version, "isCurrent",
                script, words, rationale, language, style, gender, speed,
                "audioUrl", "audioS3Key", "ttsProvider", "voiceId",
                timing, "actualSec", "targetSec", "driftSec", "withinTolerance",
                source, "scriptProvider", "scriptModel", "createdBy", "createdAt"
             ) VALUES ($1,$2,$3,$4,$25,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,NOW())
             RETURNING *`,
            [
                randomUUID(), project.id, project.clubId, Number(prev[0].v) + 1,
                fitted.script, fitted.words, fitted.rationale,
                meta.language, meta.style, meta.gender, meta.speed,
                meta.audioUrl, meta.audioS3Key, fitted.ttsProvider, fitted.voiceId,
                JSON.stringify({
                    attempts: fitted.attempts, budget: fitted.budget,
                    leadInSec: fitted.leadInSec, stretch: fitted.stretch,
                    // Con qué modelo y por qué proveedor salió (v4.1236). Va en
                    // el JSONB y no en columnas nuevas: no hace falta un ALTER.
                    ttsModel: fitted.ttsModel || null,
                    voiceChosen: meta.voiceChosen || null,
                    fallbackFrom: fitted.fallbackFrom || null,
                    fallbackCode: fitted.fallbackCode || null,
                    fallbackReason: fitted.fallbackReason || null
                }),
                fitted.actualSec, fitted.targetSec, fitted.driftSec, fitted.withinTolerance,
                meta.source || 'ai', fitted.scriptProvider, fitted.scriptModel,
                meta.createdBy || null,
                Boolean(current)
            ]
        );
        await client.query('COMMIT');
        return rows[0];
    } catch (e) {
        await client.query('ROLLBACK').catch(() => { });
        throw e;
    } finally {
        client.release();
    }
};

// Resuelve el contexto de la fuente de la que nació el Reel (solicitud, campaña,
// artículo de blog relacionado) para enriquecer el guion de la narración (v4.1087).
const resolveReelSourceContext = async (project) => {
    try {
        const { rows: orig } = await db.query(
            `SELECT r."submissionId", r."campaignId", r."articleId",
                    s.title AS "submissionTitle", s.description AS "submissionDescription",
                    s.story, s.location, s.city, s."participatingClubs", s.club,
                    c.name AS "campaignName",
                    -- ContributionCampaign no tiene columna description: el texto de la
                    -- campaña vive en content (v4.1239; antes la consulta entera fallaba
                    -- y el guion se escribía sin el contexto de la solicitud).
                    COALESCE(c.content->>'intro', c.content->>'subtitle') AS "campaignDescription",
                    a.generated AS "articleGenerated"
               FROM "SubmissionReel" r
               LEFT JOIN "ContributionSubmission" s ON s.id = r."submissionId"
               LEFT JOIN "ContributionCampaign" c ON c.id = r."campaignId"
               LEFT JOIN "SubmissionArticle" a ON a."submissionId" = r."submissionId"
              WHERE r."reelProjectId" = $1 AND r."isCurrent"
              LIMIT 1`,
            [project.id]
        );
        if (orig.length && orig[0].submissionId) {
            const row = orig[0];
            const art = row.articleGenerated || {};
            return {
                campaignName: row.campaignName || null,
                campaignDescription: row.campaignDescription || null,
                submissionTitle: row.submissionTitle || null,
                story: row.story || null,
                description: row.submissionDescription || null,
                location: row.location || null,
                city: row.city || null,
                participatingClubs: row.participatingClubs || null,
                articleTitle: art.title || null,
                articleSummary: art.excerpt || (typeof art.content === 'string' ? art.content.slice(0, 300) : null)
            };
        }
    } catch (e) {
        console.warn('[REEL] resolveReelSourceContext degradado:', e.message);
    }
    return null;
};

// El proveedor del registro de consumo. El panel de auditoría agrupa por quién
// DEBÍA atender cada operación: OpenAI se registra como modelo de lenguaje
// (su credencial es la del texto) y el motor real queda en `meta.ttsProvider`.
const usageProviderForTts = (tts) => (tts === 'openai' ? 'llm' : tts === 'kie' ? 'kie' : tts === 'gemini' ? 'gemini' : 'elevenlabs');

// Genera guion + voz y la deja lista para el montaje.
//
// En el camino AUTOMÁTICO (el Reel que se monta solo) nunca lanza hacia
// arriba: un fallo de la narración no puede tumbar un Reel que se está
// renderizando bien — se anota y el Reel sale con música sola.
//
// En el camino MANUAL (el panel «Voz en off», `throwOnError`) lanza un
// `TtsError` con su código: la pantalla tiene que poder decir QUÉ falló. Hasta
// v4.1235 los dos caminos devolvían `null` y el panel sólo podía mostrar
// «No se pudo generar la narración».
const produceNarration = async (project, scenes, opts = {}) => {
    const cfg = project.config?.narration || {};
    // `force`: la pidió alguien a mano. No depende de que la configuración del
    // Reel tenga la voz encendida —un Reel montado sin locución no la tiene—.
    if (!cfg.enabled && !opts.force) return null;

    const language = NARRATION_LANGUAGES[opts.language || cfg.language] ? (opts.language || cfg.language) : NARRATION_DEFAULT_LANGUAGE;
    const style = NARRATION_STYLES[opts.style || cfg.style] ? (opts.style || cfg.style) : NARRATION_DEFAULT_STYLE;
    const gender = NARRATION_GENDERS[opts.gender || cfg.gender] ? (opts.gender || cfg.gender) : 'female';
    const speed = Number(opts.speed ?? cfg.speed ?? 1);
    const ttsProvider = opts.ttsProvider || cfg.provider || null;
    // La voz guardada en la configuración es del proveedor guardado: con otro
    // proveedor pedido a mano no se arrastra.
    const voiceId = opts.voiceId !== undefined
        ? (opts.voiceId || null)
        : (cfg.voiceId && (!opts.ttsProvider || opts.ttsProvider === cfg.provider) ? cfg.voiceId : null);

    const narrationStartedAt = Date.now();
    let stage = 'synthesize';
    try {
        const entity = await entityFor(project);
        const context = resolveContext({
            type: project.publicationType,
            interestArea: project.interestArea
        });
        const sourceContext = await resolveReelSourceContext(project);

        const fitted = await fitNarrationToDuration({
            scenes,
            durationSec: project.config?.timing?.finalDurationSec || TARGET_TOTAL_SEC,
            language, style, speed, gender, context,
            clubName: entity.clubName, clubCity: entity.clubCity,
            ttsProvider,
            voiceId,
            fallback: opts.fallback ?? null,
            measureAudio: measureAudioDuration,
            // ⚠️ EL GUION APROBADO A MANO GANA, y por eso se lee también de la
            // `config`: sin esta línea, el texto que alguien revisó y aprobó en
            // «Preparar Reel» viajaría al proyecto y el motor lo reescribiría
            // igual — la promesa de «leé y editá antes de gastar» sería falsa.
            // `opts` sigue primero: es el guion de una regeneración explícita.
            scriptOverride: opts.scriptOverride || cfg.script || null,
            // Contexto de la emergencia y estructura narrativa. Salen de la
            // `config` del proyecto, así que una locución regenerada meses
            // después usa los MISMOS datos con los que se creó la campaña: si
            // salieran de la petición, regenerar la voz podría cambiar lo que
            // el video afirma.
            emergencyContext: project.config?.emergency || null,
            // La guardia de datos de una pieza que NO es una emergencia
            // (v4.1006): la arma el módulo que conoce la fuente y viaja en la
            // `config`, así que regenerar la voz meses después usa los MISMOS
            // hechos con los que se creó — no los de la petición de ese día.
            facts: project.config?.facts || null,
            narrativeRoles: project.config?.narrativeRoles || null,
            sourceContext
        });

        stage = 'storage';
        let upload;
        try {
            upload = await uploadBuffer(
                fitted.audioBuffer,
                `clubs/${project.clubId || 'global'}/reels/narration/${project.id}-${Date.now()}.mp3`,
                'audio/mpeg'
            );
        } catch (e) {
            throw new TtsError('storage', `La voz se generó pero no se pudo guardar el audio en el almacenamiento: ${e.message}`, { provider: fitted.ttsProvider });
        }

        stage = 'save';
        const saved = await insertNarrationVersion(project, fitted, {
            language, style, gender, speed,
            audioUrl: upload.url, audioS3Key: upload.key,
            source: (opts.scriptOverride || cfg.script) ? 'manual' : 'ai',
            voiceChosen: voiceId,
            createdBy: opts.createdBy || null
        }, { current: !opts.asDraft });

        // Los avisos del Reel son para el camino automático. En el manual la
        // pantalla ya muestra el resultado al lado del botón, y cada intento
        // dejaría una nota más en la ficha.
        if (!opts.throwOnError) {
            if (!fitted.withinTolerance) {
                await appendNote(project.id,
                    `${describeTiming(fitted)} Se puede regenerar el guion o ajustar la velocidad desde la ficha.`);
            }
            if (fitted.fallbackFrom) {
                await appendNote(project.id,
                    `Voz sintetizada con ${TTS_PROVIDERS[fitted.ttsProvider]?.label || fitted.ttsProvider} como respaldo automático (${TTS_PROVIDERS[fitted.fallbackFrom]?.label || fitted.fallbackFrom} no estuvo disponible: ${fitted.fallbackReason}).`);
            }
        }

        // Dos filas, porque son dos proveedores distintos: el guion lo escribe
        // el modelo de lenguaje y la voz la sintetiza el motor de audio.
        // Meterlas juntas escondería justamente el reparto que hay que auditar.
        //
        // Los caracteres son los de TODOS los intentos del Narrative Timing
        // Engine, no los del texto final: el motor de voz cobra cada síntesis,
        // y contar sólo la última haría parecer más barato de lo que fue.
        if (fitted.scriptProvider || fitted.scriptModel) {
            await recordUsage({
                projectId: project.id, clubId: project.clubId,
                operation: 'script.generate', provider: 'llm',
                model: fitted.scriptModel || null,
                units: tokensOf(fitted.scriptRaw), unit: 'tokens',
                target: 'Guion de la locución',
                detail: `${fitted.words} palabras · ${(fitted.attempts || []).length} intento/s`
            });
        }
        await recordUsage({
            projectId: project.id, clubId: project.clubId,
            operation: 'voice.synthesize',
            provider: usageProviderForTts(fitted.ttsProvider),
            model: fitted.ttsModel || fitted.voiceId || fitted.ttsProvider || null,
            units: fitted.charsSynthesized || 0, unit: 'characters',
            ms: Date.now() - narrationStartedAt,
            target: 'Locución',
            detail: `${language} · ${fitted.actualSec}s de ${fitted.targetSec}s${fitted.fallbackFrom ? ` · respaldo de ${fitted.fallbackFrom}` : ''}${opts.asDraft ? ' · borrador' : ''}`,
            meta: {
                ttsProvider: fitted.ttsProvider, ttsModel: fitted.ttsModel || null,
                voiceId: fitted.voiceId || null, audioSec: fitted.actualSec,
                narrationId: saved?.id || null, draft: Boolean(opts.asDraft),
                fallbackFrom: fitted.fallbackFrom || null, fallbackCode: fitted.fallbackCode || null
            }
        });

        console.log(`[REEL] ${project.id} narración lista (${fitted.ttsProvider}/${fitted.ttsModel || '?'}${opts.asDraft ? ', borrador' : ''}): ${fitted.words} palabras, ${fitted.actualSec}s de ${fitted.targetSec}s (desvío ${fitted.driftSec}s, ${fitted.attempts.length} intento/s)`);
        return saved;
    } catch (e) {
        const err = asTtsError(e, ttsProvider || activeTtsProvider(), stage === 'synthesize' ? 'unknown' : 'storage');
        console.error(`[REEL] ${project.id} narración falló [${err.code}${err.provider ? ` · ${err.provider}` : ''} · etapa ${stage}]:`, err.message);
        await recordUsage({
            projectId: project.id, clubId: project.clubId,
            operation: 'voice.synthesize', provider: usageProviderForTts(err.provider),
            model: err.provider ? ttsModelFor(err.provider) : null,
            ms: Date.now() - narrationStartedAt, status: 'error',
            detail: `${err.code}: ${err.message}`,
            target: 'Locución',
            meta: {
                ttsProvider: err.provider || null, errorCode: err.code, httpStatus: err.httpStatus || null,
                stage, fallbackError: err.fallbackError || null
            }
        });
        if (opts.throwOnError) throw err;
        await appendNote(project.id, `La narración no se pudo generar (${TTS_ERRORS[err.code]?.label || err.code}): ${err.message} El Reel se monta con la música sola.`);
        return null;
    }
};

const fetchNarration = async (projectId, { includeHistory = false } = {}) => {
    const { rows } = await db.query(
        `SELECT * FROM "ReelNarration" WHERE "projectId" = $1 ${includeHistory ? '' : 'AND "isCurrent"'}
         ORDER BY version DESC`,
        [projectId]
    );
    return includeHistory ? rows : (rows[0] || null);
};

const narrationToDto = (row) => row && ({
    id: row.id,
    version: row.version,
    isCurrent: row.isCurrent,
    script: row.script,
    words: row.words,
    rationale: row.rationale,
    language: row.language,
    languageLabel: NARRATION_LANGUAGES[row.language]?.label || row.language,
    style: row.style,
    styleLabel: NARRATION_STYLES[row.style]?.label || row.style,
    gender: row.gender,
    // ⚠️ EL RÓTULO LO RESUELVE EL SERVIDOR (v4.1058). La ficha de la Biblioteca
    // tiene que decir «Femenina · Español · Colombia» y no carga el catálogo de
    // voces: con una segunda tabla de rótulos en la pantalla, un género nuevo
    // saldría con su clave cruda («androgino») y el fallo sería mudo. Es el
    // mismo criterio que `languageLabel` y `styleLabel`, que ya salían de acá.
    genderLabel: NARRATION_GENDERS[row.gender]?.label || row.gender,
    speed: row.speed,
    audioUrl: row.audioUrl,
    ttsProvider: row.ttsProvider,
    ttsProviderLabel: TTS_PROVIDERS[row.ttsProvider]?.label || row.ttsProvider,
    // Se dice si el motor usado puede hacer el acento pedido. Prometer «acento
    // colombiano» con un motor que no lo controla sería justo el tipo de
    // afirmación que este módulo no hace.
    accentControlled: TTS_PROVIDERS[row.ttsProvider]?.accentControl ?? null,
    voiceId: row.voiceId,
    ttsModel: row.timing?.ttsModel || null,
    // Si salió del respaldo, se dice: el usuario eligió otro proveedor.
    fallbackFrom: row.timing?.fallbackFrom || null,
    fallbackFromLabel: row.timing?.fallbackFrom ? (TTS_PROVIDERS[row.timing.fallbackFrom]?.label || row.timing.fallbackFrom) : null,
    fallbackReason: row.timing?.fallbackReason || null,
    actualSec: row.actualSec,
    targetSec: row.targetSec,
    driftSec: row.driftSec,
    withinTolerance: row.withinTolerance,
    timing: row.timing,
    source: row.source,
    createdAt: row.createdAt,
    summary: describeTiming({
        actualSec: row.actualSec, targetSec: row.targetSec, driftSec: row.driftSec,
        withinTolerance: row.withinTolerance, attempts: row.timing?.attempts || []
    })
});

export const getReelNarration = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        const history = req.query.history === 'true';
        const data = await fetchNarration(project.id, { includeHistory: history });
        res.json({
            narration: history ? data.map(narrationToDto) : narrationToDto(data),
            budget: computeWordBudget({
                durationSec: project.config?.timing?.finalDurationSec || TARGET_TOTAL_SEC
            })
        });
    } catch (e) {
        console.error('[REEL] narration:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Errores de la voz hacia la pantalla (v4.1236) ─────────────────────────
//
// Todo fallo del panel de voz sale con la misma forma: el mensaje concreto, el
// código que la pantalla traduce, el proveedor que falló y —si tiene sentido—
// la OFERTA de intentarlo con el otro. La oferta no se ejecuta sola: cada
// síntesis se cobra, y decidir gastar en otro proveedor es del administrador.
const sendTtsError = (res, e, fallbackProvider = null) => {
    const err = asTtsError(e);
    const offer = !err.fallbackError && FALLBACK_CODES.has(err.code)
        ? (fallbackProvider || (err.provider ? fallbackProviderFor(err.provider) : null))
        : null;
    return res.status(TTS_ERRORS[err.code]?.status || 500).json({
        error: err.message,
        code: err.code,
        codeLabel: TTS_ERRORS[err.code]?.label || err.code,
        provider: err.provider || null,
        providerLabel: err.provider ? (TTS_PROVIDERS[err.provider]?.label || err.provider) : null,
        httpStatus: err.httpStatus || null,
        retryable: Boolean(err.retryable),
        fallbackError: err.fallbackError || null,
        fallback: offer ? { provider: offer, label: TTS_PROVIDERS[offer]?.label || offer } : null
    });
};

// ⚠️ ENCENDER LA VOZ CON `jsonb_set` NO ALCANZABA (causa del fallo de v4.1235).
// `jsonb_set(config, '{narration,enabled}', 'true', true)` sólo crea la ÚLTIMA
// clave: si `config.narration` no existe —un Reel de «Video listo», uno creado
// antes de la narración, o una `config` nula— devuelve la `config` SIN
// CAMBIOS. `produceNarration` leía `enabled` vacío, devolvía `null` sin
// intentar nada y la pantalla mostraba «No se pudo generar la narración.
// Revisá los avisos del Reel» sin ningún aviso que revisar. Se fusiona el
// objeto entero, exista o no.
//
// Además guarda las PREFERENCIAS de la voz aplicada (proveedor, voz, región,
// estilo, género, velocidad y el guion aprobado): un montaje posterior que
// tenga que rehacer la locución usa lo que el administrador eligió.
const enableNarrationConfig = async (projectId, prefs = {}) => {
    const clean = Object.fromEntries(Object.entries({ enabled: true, ...prefs }).filter(([, v]) => v !== undefined));
    const { rows } = await db.query(
        `UPDATE "ReelProject"
            SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object(
                    'narration',
                    COALESCE(CASE WHEN jsonb_typeof(config->'narration') = 'object' THEN config->'narration' END, '{}'::jsonb)
                    || $2::jsonb
                ),
                "renderJobId" = NULL,
                "updatedAt" = NOW()
          WHERE id = $1
          RETURNING *`,
        [projectId, JSON.stringify(clean)]
    );
    return rows[0] || null;
};

const narrationPrefsFrom = (row) => ({
    language: row.language,
    style: row.style,
    gender: row.gender,
    speed: Number(row.speed) || 1,
    provider: row.ttsProvider || null,
    voiceId: row.timing?.voiceChosen || null,
    script: typeof row.script === 'string' && row.script.trim() ? row.script.trim().slice(0, 1200) : null
});

// Un «Video listo» se importó ya montado, con su música y su outro adentro:
// remontarlo para sumarle voz los duplicaría. Su voz se elige en su propio flujo.
const isPremountedReel = (project) => project.config?.preset === 'video_listo' || project.publicationType === 'video_ready';

// Aplica una versión: la vuelve vigente, enciende la voz en la `config` y
// rehace la MEZCLA con las escenas que ya existen. El video no se regenera.
const applyNarrationVersion = async (project, row, { remount = true } = {}) => {
    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        await client.query('UPDATE "ReelNarration" SET "isCurrent" = FALSE WHERE "projectId" = $1 AND "isCurrent"', [project.id]);
        await client.query('UPDATE "ReelNarration" SET "isCurrent" = TRUE WHERE id = $1', [row.id]);
        await client.query('COMMIT');
    } catch (e) {
        await client.query('ROLLBACK').catch(() => { });
        throw e;
    } finally {
        client.release();
    }

    const updated = await enableNarrationConfig(project.id, narrationPrefsFrom(row));
    if (!remount) return updated;
    const scenes = await fetchScenes(project.id);
    try {
        return await submitAssembly(updated, scenes);
    } catch (e) {
        throw new TtsError('mix', `La voz quedó aplicada, pero el montaje no pudo arrancar: ${e.message} Probá «Volver a montar» desde la sección Audio.`);
    }
};

// Genera la voz: otro idioma, otro acento, otro estilo, otra velocidad, otra
// voz — o un guion escrito a mano. NO vuelve a renderizar el video.
//
// Dos modos (v4.1236):
//   · `apply: false` (el panel) → la versión nace como BORRADOR: se escucha,
//     y se aplica con `POST /reels/:id/narration/:narrationId/apply`.
//   · `apply` ausente o `true` → compatibilidad: se aplica y se remonta al
//     toque, como hasta v4.1235.
export const regenerateNarration = async (req, res) => {
    let project = null;
    try {
        await ensureReelSchema();
        project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        const body = req.body || {};

        if (isPremountedReel(project)) {
            throw new TtsError('unsupported_reel', 'Este video se importó ya montado («Video listo para publicar»): sumarle voz acá duplicaría su música y su outro. La voz en off se elige en ese flujo.');
        }

        const requested = body.ttsProvider || null;
        if (requested && !TTS_PROVIDERS[requested]?.implemented) {
            throw new TtsError('not_configured', `«${String(requested).slice(0, 30)}» no es un motor de voz disponible.`, { provider: requested });
        }
        if (!requested && !activeTtsProvider()) {
            throw new TtsError('not_configured', 'No hay ningún proveedor de voz configurado: falta ELEVENLABS_API_KEY u OPENAI_API_KEY en el despliegue.');
        }

        const script = typeof body.script === 'string' && body.script.trim() ? body.script.trim() : null;
        // El panel siempre manda el guion. Sin guion y sin uno aprobado en la
        // configuración, el motor lo escribe con IA (camino histórico).
        const apply = body.apply !== false;
        const scenes = await fetchScenes(project.id);

        const saved = await produceNarration(project, scenes, {
            language: body.language,
            style: body.style,
            gender: body.gender,
            speed: body.speed,
            ttsProvider: requested,
            voiceId: body.voiceId === undefined ? undefined : (body.voiceId || null),
            // true / false explícitos desde el panel; ausente = configuración.
            fallback: typeof body.allowFallback === 'boolean' ? body.allowFallback : null,
            scriptOverride: script,
            createdBy: req.user?.id || null,
            force: true,
            asDraft: !apply,
            throwOnError: true
        });

        if (!apply) {
            return res.json({
                ok: true,
                draft: narrationToDto(saved),
                summary: describeTiming({
                    actualSec: saved.actualSec, targetSec: saved.targetSec, driftSec: saved.driftSec,
                    withinTolerance: saved.withinTolerance, attempts: saved.timing?.attempts || []
                })
            });
        }

        const updated = await applyNarrationVersion(project, saved, { remount: body.remount !== false });
        await respondProject(res, updated);
    } catch (e) {
        console.error('[REEL] regenerate narration:', e?.code || '', e?.message);
        if (res.headersSent) return;
        sendTtsError(res, e);
    }
};

// Aplica al Reel una versión ya generada (el borrador que se escuchó, o una
// anterior del historial). Rehace la mezcla; no regenera escenas ni sintetiza.
export const applyNarration = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        if (isPremountedReel(project)) {
            throw new TtsError('unsupported_reel', 'Este video se importó ya montado («Video listo para publicar»): sumarle voz acá duplicaría su música y su outro.');
        }
        const { rows } = await db.query(
            'SELECT * FROM "ReelNarration" WHERE id = $1 AND "projectId" = $2',
            [req.params.narrationId, project.id]
        );
        const row = rows[0];
        if (!row) return res.status(404).json({ error: 'Esa versión de la voz no existe en este Reel.' });
        if (!row.audioUrl) return res.status(409).json({ error: 'Esa versión no tiene audio guardado: generala de nuevo.', code: 'storage' });

        const updated = await applyNarrationVersion(project, row, { remount: req.body?.remount !== false });
        await recordUsage({
            projectId: project.id, clubId: project.clubId,
            operation: 'voice.synthesize', provider: usageProviderForTts(row.ttsProvider),
            model: row.timing?.ttsModel || row.ttsProvider || null,
            units: 0, unit: 'characters', target: 'Locución',
            detail: `Versión v${row.version} aplicada al Reel (sin nueva síntesis)`,
            meta: { ttsProvider: row.ttsProvider, narrationId: row.id, applied: true, audioSec: row.actualSec }
        });
        await respondProject(res, updated);
    } catch (e) {
        console.error('[REEL] apply narration:', e?.code || '', e?.message);
        if (res.headersSent) return;
        sendTtsError(res, e);
    }
};

// Estado de los motores de voz: credencial, conexión, cuota, modelo y voces.
// Llamadas de LECTURA a cada proveedor —no sintetizan ni consumen cuota—.
// ⚠️ «CONECTADO» NO ES «CON SALDO» (v4.1237). OpenAI no expone el saldo por
// API: su chequeo de lectura (`/v1/models`) sale bien con la cuenta en cero, y
// la tarjeta decía «Conectado» a un motor que rechazaba toda síntesis. Lo que
// sí se sabe es cómo terminó el ÚLTIMO intento real con cada motor, y está en
// el registro de consumo: si fue un fallo de cuota o de credencial y no hubo
// un éxito después, la tarjeta lo dice. Un éxito posterior lo borra solo.
const BLOCKING_FAILURES = new Set(['quota', 'auth']);
const recentVoiceOutcomes = async () => {
    try {
        await ensureReelSchema();
        const { rows } = await db.query(
            `SELECT DISTINCT ON (meta->>'ttsProvider')
                    meta->>'ttsProvider' AS provider, status, meta->>'errorCode' AS code, detail, "createdAt"
               FROM "ReelUsage"
              WHERE operation = 'voice.synthesize'
                AND meta->>'ttsProvider' IS NOT NULL
                AND "createdAt" > NOW() - INTERVAL '12 hours'
              ORDER BY meta->>'ttsProvider', "createdAt" DESC`
        );
        return rows;
    } catch (e) {
        console.warn('[REEL] últimos intentos de voz no disponibles:', e.message);
        return [];
    }
};

export const withRecentOutcome = (status, outcome) => {
    if (!outcome || outcome.status !== 'error') return status;
    // Los intentos registrados por v4.1236 anotaron «sin saldo» de OpenAI como
    // `rate_limit` (el 429 que comparte con el límite de solicitudes).
    const code = outcome.code === 'rate_limit' && /(no credits|add credits|insufficient_quota|exceeded your current quota)/i.test(outcome.detail || '')
        ? 'quota' : outcome.code;
    if (!BLOCKING_FAILURES.has(code)) return status;
    if (status.state !== 'ok' && status.state !== 'unknown') return status;
    const message = String(outcome.detail || '').replace(/^[a-z_]+:\s*/, '');
    return {
        ...status,
        state: code,
        lastFailure: { code, at: outcome.createdAt, message },
        message: `La conexión responde, pero el último intento de generar voz falló: ${message}`
    };
};

// El resultado de una síntesis de prueba MANDA sobre todo lo demás: es lo
// único que dice si el motor genera voz hoy. Un éxito borra el «Sin cuota» de
// un intento anterior (por ejemplo, después de recargar el saldo).
export const withProbe = (status, probe) => {
    if (!probe) return status;
    if (probe.ok) {
        return {
            ...status, state: 'ok', lastFailure: null,
            message: `Síntesis verificada ahora (${probe.model}${probe.voiceId ? ` · voz ${probe.voiceId}` : ''}).`,
            probe: { ok: true, at: new Date().toISOString() }
        };
    }
    return {
        ...status, state: probe.code, message: probe.message,
        lastFailure: { code: probe.code, at: new Date().toISOString(), message: probe.message },
        probe: { ok: false, code: probe.code, at: new Date().toISOString() }
    };
};

export const getNarrationProviders = async (req, res) => {
    try {
        const force = req.query.refresh === '1' || req.query.refresh === 'true';
        const [statuses, outcomes] = await Promise.all([ttsProvidersStatus({ force }), recentVoiceOutcomes()]);
        let providers = statuses.map(p => withRecentOutcome(p, outcomes.find(o => o.provider === p.id)));

        // «Verificar conexión» desde la ficha de un Reel: síntesis de prueba
        // con cada motor configurado. Se registra en el consumo de ESE Reel
        // —el registro exige un proyecto—, y así el «último intento» que leen
        // las demás instancias también queda al día.
        const project = force && req.query.reelId ? await fetchProject(String(req.query.reelId), req.user) : null;
        if (project) {
            const probes = await Promise.all(providers
                .filter(p => p.configured && p.implemented)
                .map(p => probeTtsProvider(p.id)));
            for (const probe of probes) {
                await recordUsage({
                    projectId: project.id, clubId: project.clubId,
                    operation: 'voice.synthesize', provider: usageProviderForTts(probe.provider),
                    model: probe.model || ttsModelFor(probe.provider),
                    units: probe.chars, unit: 'characters', ms: probe.ms,
                    status: probe.ok ? 'ok' : 'error',
                    target: 'Locución',
                    detail: probe.ok ? 'Prueba de síntesis (Verificar conexión)' : `${probe.code}: ${probe.message}`,
                    meta: { ttsProvider: probe.provider, probe: true, voiceId: probe.voiceId || null, errorCode: probe.ok ? null : probe.code }
                });
            }
            providers = providers.map(p => withProbe(p, probes.find(x => x.provider === p.id)));
        }
        res.json({
            providers,
            activeProvider: activeTtsProvider(),
            autoFallback: autoFallbackEnabled()
        });
    } catch (e) {
        console.error('[REEL] narration providers:', e);
        res.status(500).json({ error: e.message });
    }
};

// Muestra de la voz elegida: una frase fija de ~90 caracteres, sin respaldo.
// Un tope por usuario evita que un doble clic sean dos cobros.
const PREVIEW_MIN_INTERVAL_MS = 4_000;
const lastPreviewByUser = new Map();

export const previewNarrationVoice = async (req, res) => {
    try {
        const who = req.user?.id || req.ip || 'anon';
        const last = lastPreviewByUser.get(who) || 0;
        if (Date.now() - last < PREVIEW_MIN_INTERVAL_MS) {
            return res.status(429).json({ error: 'Esperá unos segundos antes de pedir otra muestra.', code: 'rate_limit' });
        }
        lastPreviewByUser.set(who, Date.now());

        const body = req.body || {};
        const provider = body.ttsProvider || activeTtsProvider();
        if (!provider || !TTS_PROVIDERS[provider]?.implemented) {
            throw new TtsError('not_configured', 'No hay un motor de voz disponible para la muestra.', { provider });
        }
        const voice = await previewVoice({
            provider,
            gender: NARRATION_GENDERS[body.gender] ? body.gender : 'female',
            language: NARRATION_LANGUAGES[body.language] ? body.language : NARRATION_DEFAULT_LANGUAGE,
            style: NARRATION_STYLES[body.style] ? body.style : NARRATION_DEFAULT_STYLE,
            speed: Number(body.speed) || 1,
            voiceId: body.voiceId || null
        });
        res.set('Content-Type', 'audio/mpeg');
        res.set('Cache-Control', 'no-store');
        res.set('X-Tts-Provider', voice.provider);
        res.set('X-Tts-Voice', String(voice.voiceId || ''));
        res.send(voice.buffer);
    } catch (e) {
        console.error('[REEL] narration preview:', e?.code || '', e?.message);
        if (res.headersSent) return;
        sendTtsError(res, e);
    }
};

// Genera o regenera únicamente el texto o guion con IA antes de generar el audio.
// NO vuelve a renderizar escenas, video, música ni consume créditos de video.
export const generateNarrationScript = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        const scenes = await fetchScenes(project.id);
        const entity = await entityFor(project);
        const context = resolveContext({
            type: project.publicationType,
            interestArea: project.interestArea
        });

        const cfg = project.config?.narration || {};
        const language = NARRATION_LANGUAGES[req.body?.language || cfg.language]
            ? (req.body?.language || cfg.language)
            : NARRATION_DEFAULT_LANGUAGE;
        const style = NARRATION_STYLES[req.body?.style || cfg.style]
            ? (req.body?.style || cfg.style)
            : NARRATION_DEFAULT_STYLE;
        const speed = Number(req.body?.speed ?? cfg.speed ?? 1);
        const durationSec = project.config?.timing?.finalDurationSec || project.durationSec || TARGET_TOTAL_SEC;

        const sourceContext = await resolveReelSourceContext(project);

        const written = await generateScript({
            scenes,
            durationSec,
            language,
            style,
            speed,
            context,
            clubName: entity.clubName,
            clubCity: entity.clubCity,
            emergencyContext: project.config?.emergency || null,
            facts: project.config?.facts || null,
            narrativeRoles: project.config?.narrativeRoles || null,
            sourceContext
        });

        // Registrar uso de auditoría (operación script.generate, sin créditos de video)
        await recordUsage({
            projectId: project.id,
            clubId: project.clubId,
            operation: 'script.generate',
            provider: 'llm',
            model: written.model || null,
            units: tokensOf(written.rawResponse),
            unit: 'tokens',
            target: 'Guion de la voz en off',
            detail: `${written.words} palabras (generación de texto con IA)`
        }).catch(() => {});

        res.json({
            ok: true,
            script: written.script,
            words: written.words,
            budget: written.budget,
            estimatedSec: written.estimatedSec,
            rationale: written.rationale
        });
    } catch (e) {
        console.error('[REEL] generateNarrationScript:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Copies de publicación ─────────────────────────────────────────────────
//
// Se generan al crear el Reel, EN PARALELO con los clips: el análisis de las
// tres fotos ya está hecho (lo hizo el director), así que escribir los textos
// cuesta una llamada de texto y ~10 s. Los clips tardan 1-3 minutos. Cuando el
// video está listo, los copies llevan rato esperando.
//
// VERSIONADO: nunca se actualiza una fila. Editar o regenerar inserta una
// versión nueva y baja la bandera de la anterior, así se puede volver a un
// texto que ya gustaba. Un índice único parcial impide que dos versiones se
// declaren vigentes a la vez.

// Datos de la entidad para el prompt. Sin club, el copy habla en primera
// persona plural sin inventar nombres — lo resuelve `identityClause`.
// `logo` y `district` se añadieron en v4.783 para la tarjeta de cierre. Es una
// ampliación ADITIVA: quien ya usaba `clubName`, `clubCategory` y `clubCity`
// —el guion, los copies— sigue recibiendo lo mismo.
//
// `district` es el número tal como lo guardó el sitio («4281», «Distrito 4281»,
// «4271, 4281»), así que se rotula pero NO se interpreta: deducir a cuál
// pertenece un sitio multi-distrito es exactamente lo que la regla de
// `districtEcosystem.js` prohíbe hacer a ojo. Para una placa de cierre alcanza
// con mostrar lo que el club declaró.
const entityFor = async (project) => {
    const fallback = {
        clubName: project.organizationName || null,
        clubCategory: null, clubCity: null,
        logoUrl: null, districtName: null
    };
    if (!project.clubId) return fallback;
    try {
        const { rows } = await db.query(
            'SELECT name, type, city, logo, district FROM "Club" WHERE id = $1',
            [project.clubId]
        );
        const raw = String(rows[0]?.district || '').trim();
        return {
            clubName: rows[0]?.name || project.organizationName || null,
            clubCategory: rows[0]?.type || null,
            clubCity: rows[0]?.city || null,
            logoUrl: rows[0]?.logo || null,
            // Si ya viene con la palabra, no se duplica: «Distrito Distrito
            // 4281» es el resultado de anteponer sin mirar.
            districtName: raw
                ? (/distrito/i.test(raw) ? raw : `Distrito ${raw}`)
                : null
        };
    } catch {
        return fallback;
    }
};

// Inserta una versión nueva y desmarca la anterior, en una transacción: si el
// UPDATE pasara y el INSERT fallara, la plataforma quedaría sin copy vigente.
const insertCopyVersion = async (projectId, clubId, platformData, common, meta) => {
    // `db` expone `query`, no `connect`: para una transacción hay que tomar un
    // cliente del pool y devolverlo siempre (el `finally`), o en serverless se
    // agotan las 10 conexiones del pool en pocas peticiones.
    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        const { rows: prev } = await client.query(
            `SELECT COALESCE(MAX(version), 0) AS v FROM "ReelCopy"
             WHERE "projectId" = $1 AND platform = $2 AND locale = $3`,
            [projectId, platformData.platform, common.locale]
        );
        await client.query(
            `UPDATE "ReelCopy" SET "isCurrent" = FALSE
             WHERE "projectId" = $1 AND platform = $2 AND locale = $3 AND "isCurrent"`,
            [projectId, platformData.platform, common.locale]
        );
        const { rows } = await client.query(
            `INSERT INTO "ReelCopy" (
                id, "projectId", "clubId", platform, locale, version, "isCurrent",
                title, subtitle, hook, category, "marketingGoal", audience, keywords,
                description, cta, hashtags, "fullText", "charCount",
                source, provider, model, prompt, "createdBy", "createdAt"
             ) VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,NOW())
             RETURNING *`,
            [
                randomUUID(), projectId, clubId, platformData.platform, common.locale,
                Number(prev[0].v) + 1,
                common.title, common.subtitle, common.hook, common.category,
                common.marketingGoal, common.audience, JSON.stringify(common.keywords || []),
                platformData.description, platformData.cta,
                JSON.stringify(platformData.hashtags || []),
                platformData.fullText, platformData.charCount,
                meta.source || 'ai', meta.provider || null, meta.model || null,
                meta.prompt || null, meta.createdBy || null
            ]
        );
        await client.query('COMMIT');
        return rows[0];
    } catch (e) {
        await client.query('ROLLBACK').catch(() => { });
        throw e;
    } finally {
        client.release();
    }
};

const persistCopy = async (project, copy, meta) => {
    const common = {
        locale: copy.locale, title: copy.title, subtitle: copy.subtitle, hook: copy.hook,
        category: copy.category, marketingGoal: copy.marketingGoal,
        audience: copy.audience, keywords: copy.keywords
    };
    const saved = [];
    for (const p of Object.values(copy.platforms)) {
        saved.push(await insertCopyVersion(project.id, project.clubId, p, common, meta));
    }
    return saved;
};

// Genera y guarda los copies. Nunca lanza hacia arriba: un fallo del
// copywriter no puede tumbar un Reel que se está renderizando bien. Se anota y
// el usuario puede regenerarlos desde la ficha.
const produceCopy = async (project, scenes, { locale = 'es', createdBy = null } = {}) => {
    const copyStartedAt = Date.now();
    try {
        const entity = await entityFor(project);
        const { copy, provider, model, prompt, rawResponse, factIssues } = await generateReelCopy({
            reel: project, scenes, ...entity, locale,
            context: resolveContext({ type: project.publicationType, interestArea: project.interestArea }),
            // Los mismos datos con los que se creó la campaña, no los de la
            // petición: regenerar un copy meses después no puede cambiar lo que
            // la pieza afirma sobre la emergencia.
            emergencyContext: project.config?.emergency || null,
            facts: project.config?.facts || null
        });
        await persistCopy(project, copy, { source: 'ai', provider, model, prompt, createdBy });

        // Los incumplimientos se DICEN, no se corrigen solos. El copy es
        // editable con historial de versiones, así que quien lo revise puede
        // arreglarlo; callarlo dejaría una cifra inventada publicada a nombre
        // del club sin que nadie se enterara.
        if (factIssues?.length) {
            await appendNote(project.id,
                `Revisar los textos de publicación antes de publicar: ${factIssues[0]}` +
                (factIssues.length > 1 ? ` (y ${factIssues.length - 1} aviso/s más).` : ''));
        }
        await recordUsage({
            projectId: project.id, clubId: project.clubId,
            operation: 'copy.generate', provider: 'llm', model,
            units: tokensOf(rawResponse), unit: 'tokens',
            ms: Date.now() - copyStartedAt,
            target: 'Copies por plataforma',
            detail: `${Object.keys(copy?.platforms || {}).length} plataforma/s · ${locale}`
        });
        console.log(`[REEL] ${project.id} copies generados (${locale}) por ${provider}/${model}`);
        return copy;
    } catch (e) {
        console.error(`[REEL] ${project.id} copies fallaron:`, e.message);
        await recordUsage({
            projectId: project.id, clubId: project.clubId,
            operation: 'copy.generate', provider: 'llm',
            ms: Date.now() - copyStartedAt, status: 'error', detail: e.message,
            target: 'Copies por plataforma'
        });
        await appendNote(project.id, `Los textos de publicación no se pudieron generar: ${e.message} Se pueden regenerar desde la ficha del Reel.`);
        return null;
    }
};

const fetchCopies = async (projectId, { locale = null, includeHistory = false } = {}) => {
    const where = ['"projectId" = $1'];
    const params = [projectId];
    if (!includeHistory) where.push('"isCurrent"');
    if (locale) { params.push(locale); where.push(`locale = $${params.length}`); }
    const { rows } = await db.query(
        `SELECT * FROM "ReelCopy" WHERE ${where.join(' AND ')}
         ORDER BY platform ASC, locale ASC, version DESC`,
        params
    );
    return rows;
};

const copyRowToDto = (row) => ({
    id: row.id,
    platform: row.platform,
    platformLabel: COPY_PLATFORMS[row.platform]?.label || row.platform,
    locale: row.locale,
    version: row.version,
    isCurrent: row.isCurrent,
    title: row.title,
    subtitle: row.subtitle,
    hook: row.hook,
    category: row.category,
    marketingGoal: row.marketingGoal,
    audience: row.audience,
    keywords: row.keywords || [],
    description: row.description,
    cta: row.cta,
    hashtags: row.hashtags || [],
    fullText: row.fullText,
    charCount: row.charCount,
    maxChars: COPY_PLATFORMS[row.platform]?.maxChars || null,
    source: row.source,
    provider: row.provider,
    model: row.model,
    isFavorite: row.isFavorite,
    createdBy: row.createdBy,
    createdAt: row.createdAt
});

// Reconstruye la forma que espera `reelCopy.js` a partir de las filas vigentes.
const copiesToShape = (rows) => {
    if (!rows.length) return null;
    const first = rows[0];
    const platforms = {};
    for (const r of rows) {
        platforms[r.platform] = {
            platform: r.platform,
            label: COPY_PLATFORMS[r.platform]?.label || r.platform,
            description: r.description, cta: r.cta,
            hashtags: r.hashtags || [], fullText: r.fullText,
            charCount: r.charCount, maxChars: COPY_PLATFORMS[r.platform]?.maxChars
        };
    }
    return {
        locale: first.locale, title: first.title, subtitle: first.subtitle,
        hook: first.hook, category: first.category, marketingGoal: first.marketingGoal,
        audience: first.audience, keywords: first.keywords || [], platforms
    };
};

export const getReelCopies = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        const rows = await fetchCopies(project.id, {
            locale: req.query.locale || null,
            includeHistory: req.query.history === 'true'
        });
        res.json({
            copies: rows.map(copyRowToDto),
            platforms: Object.values(COPY_PLATFORMS).map(p => ({
                id: p.id, label: p.label, maxChars: p.maxChars, priority: p.priority
            })),
            categories: CAMPAIGN_CATEGORIES,
            goals: MARKETING_GOALS
        });
    } catch (e) {
        console.error('[REEL] copies:', e);
        res.status(500).json({ error: e.message });
    }
};

// Regenera: todas las plataformas, o sólo una. `instruction` deja pedir un
// matiz ("más corto", "menos formal") sin tocar el prompt maestro.
export const regenerateReelCopy = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        const { platform, locale = 'es', instruction = null } = req.body || {};
        const scenes = await fetchScenes(project.id);
        const entity = await entityFor(project);

        if (platform) {
            if (!COPY_PLATFORMS[platform]) return res.status(400).json({ error: `Plataforma desconocida: ${platform}` });
            const current = await fetchCopies(project.id, { locale });
            const common = copiesToShape(current);
            const { platform: data, provider, model, prompt } = await regeneratePlatformCopy({
                reel: project, scenes, platform, ...entity, locale, instruction,
                context: resolveContext({ type: project.publicationType, interestArea: project.interestArea })
            });
            await insertCopyVersion(project.id, project.clubId, data, {
                locale,
                title: common?.title, subtitle: common?.subtitle, hook: common?.hook,
                category: common?.category, marketingGoal: common?.marketingGoal,
                audience: common?.audience, keywords: common?.keywords
            }, { source: 'ai', provider, model, prompt, createdBy: req.user?.id || null });
        } else {
            const copy = await produceCopy(project, scenes, { locale, createdBy: req.user?.id || null });
            if (!copy) return res.status(502).json({ error: 'No se pudieron generar los textos. Reintentá en unos segundos.' });
        }

        const rows = await fetchCopies(project.id, { locale });
        res.json({ copies: rows.map(copyRowToDto) });
    } catch (e) {
        console.error('[REEL] regenerate copy:', e);
        res.status(500).json({ error: e.message });
    }
};

// Edición manual. Guarda una versión nueva con `source: 'manual'`: el texto
// escrito a mano no se distingue del generado sólo por quién lo escribió, y esa
// distinción importa cuando alguien pregunta por qué un copy dice lo que dice.
export const updateReelCopy = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        const { platform, locale = 'es', description, cta, hashtags, title, subtitle } = req.body || {};
        if (!COPY_PLATFORMS[platform]) return res.status(400).json({ error: `Plataforma desconocida: ${platform}` });

        const current = await fetchCopies(project.id, { locale });
        const common = copiesToShape(current);
        const existing = current.find(r => r.platform === platform);

        const nextHashtags = Array.isArray(hashtags)
            ? hashtags.map(h => String(h).trim()).filter(Boolean).map(h => h.startsWith('#') ? h : `#${h}`)
            : (existing?.hashtags || []);
        const nextDescription = typeof description === 'string' ? description : (existing?.description || '');
        const nextCta = typeof cta === 'string' ? cta : (existing?.cta || '');
        const fullText = [nextDescription, nextCta, nextHashtags.join(' ')].filter(Boolean).join('\n\n');

        const saved = await insertCopyVersion(project.id, project.clubId, {
            platform,
            description: nextDescription,
            cta: nextCta,
            hashtags: nextHashtags,
            fullText,
            charCount: fullText.length
        }, {
            locale,
            title: typeof title === 'string' ? title : common?.title,
            subtitle: typeof subtitle === 'string' ? subtitle : common?.subtitle,
            hook: common?.hook, category: common?.category,
            marketingGoal: common?.marketingGoal, audience: common?.audience,
            keywords: common?.keywords
        }, { source: 'manual', createdBy: req.user?.id || null });

        res.json({ copy: copyRowToDto(saved) });
    } catch (e) {
        console.error('[REEL] update copy:', e);
        res.status(500).json({ error: e.message });
    }
};

// Vuelve a una versión anterior sin borrar nada: la recupera como versión
// nueva. Deshacer no puede destruir el historial que hace posible deshacer.
export const restoreReelCopy = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        const { rows } = await db.query(
            'SELECT * FROM "ReelCopy" WHERE id = $1 AND "projectId" = $2',
            [req.body?.copyId, project.id]
        );
        const old = rows[0];
        if (!old) return res.status(404).json({ error: 'Versión no encontrada' });

        const saved = await insertCopyVersion(project.id, project.clubId, {
            platform: old.platform, description: old.description, cta: old.cta,
            hashtags: old.hashtags || [], fullText: old.fullText, charCount: old.charCount
        }, {
            locale: old.locale, title: old.title, subtitle: old.subtitle, hook: old.hook,
            category: old.category, marketingGoal: old.marketingGoal,
            audience: old.audience, keywords: old.keywords
        }, { source: old.source, provider: old.provider, model: old.model, createdBy: req.user?.id || null });

        res.json({ copy: copyRowToDto(saved) });
    } catch (e) {
        console.error('[REEL] restore copy:', e);
        res.status(500).json({ error: e.message });
    }
};

export const toggleCopyFavorite = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        const { rows } = await db.query(
            `UPDATE "ReelCopy" SET "isFavorite" = NOT "isFavorite"
             WHERE id = $1 AND "projectId" = $2 RETURNING *`,
            [req.body?.copyId, project.id]
        );
        if (!rows[0]) return res.status(404).json({ error: 'Copy no encontrado' });
        res.json({ copy: copyRowToDto(rows[0]) });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
};

// ─── Exportación ───────────────────────────────────────────────────────────
//
// TXT, CSV, JSON y un ZIP con los tres más los metadatos. El PDF lo arma la
// pantalla con `jspdf`, que ya es dependencia del panel y es una librería de
// navegador: montarla en el servidor sería traer una segunda implementación
// para el mismo resultado.
export const exportReel = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        const format = String(req.query.format || 'json').toLowerCase();
        const locale = req.query.locale || 'es';
        const rows = await fetchCopies(project.id, { locale });
        const copy = copiesToShape(rows);
        if (!copy) return res.status(400).json({ error: 'Este Reel todavía no tiene textos generados.' });

        const base = slugify(project.title);
        const send = (body, type, ext) => {
            res.setHeader('Content-Type', type);
            res.setHeader('Content-Disposition', `attachment; filename="${base}-${locale}.${ext}"`);
            res.send(body);
        };

        if (format === 'txt') return send(copyToText(copy, project), 'text/plain; charset=utf-8', 'txt');
        if (format === 'csv') return send(copyToCsv(copy, project), 'text/csv; charset=utf-8', 'csv');
        if (format === 'json') {
            return send(copyToJson(copy, project, {
                scenes: (await fetchScenes(project.id)).map(sceneToDto),
                versions: (await fetchCopies(project.id, { includeHistory: true })).map(copyRowToDto)
            }), 'application/json; charset=utf-8', 'json');
        }

        if (format === 'zip') {
            const JSZip = (await import('jszip')).default;
            const zip = new JSZip();
            zip.file(`${base}-copies.txt`, copyToText(copy, project));
            zip.file(`${base}-copies.csv`, copyToCsv(copy, project));
            zip.file(`${base}-metadata.json`, copyToJson(copy, project, {
                scenes: (await fetchScenes(project.id)).map(sceneToDto)
            }));
            for (const p of Object.values(copy.platforms)) {
                zip.file(`copies/${p.platform}.txt`, p.fullText);
            }
            // El video va DENTRO del ZIP: el paquete tiene que servir para
            // publicar sin volver a la plataforma. Si falla la descarga, el ZIP
            // sale igual con los textos y un aviso — mejor que no salir.
            if (project.videoUrl) {
                try {
                    const resp = await fetch(project.videoUrl);
                    if (resp.ok) zip.file(`${base}.mp4`, Buffer.from(await resp.arrayBuffer()));
                    else zip.file('VIDEO-NO-INCLUIDO.txt', `No se pudo descargar el video (HTTP ${resp.status}). Está en: ${project.videoUrl}`);
                } catch (e) {
                    zip.file('VIDEO-NO-INCLUIDO.txt', `No se pudo descargar el video: ${e.message}\nEstá en: ${project.videoUrl}`);
                }
            }
            const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
            return send(buffer, 'application/zip', 'zip');
        }

        res.status(400).json({ error: `Formato no soportado: ${format}. Disponibles: txt, csv, json, zip.` });
    } catch (e) {
        console.error('[REEL] export:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Biblioteca ────────────────────────────────────────────────────────────
//
// Guardar en la Biblioteca es una acción EXPLÍCITA del usuario, distinta de
// copiar el archivo a S3 (que pasa solo, en cuanto está listo, porque la URL
// del proveedor caduca). Acá se crea la fila en `Media` con toda la metadata
// de producción, que es lo que permite reutilizar la pieza y versionarla.
// Crea la fila en `Media` con toda la metadata de producción. Una sola
// implementación para el guardado automático y el manual: si se duplicara, un
// Reel guardado solo y otro guardado a mano acabarían con fichas distintas.
//
// La metadata va en `Media.sourceLabel` y en la ficha del Reel; el archivo en
// S3 ya estaba subido desde antes (la URL del proveedor caduca, así que se
// copia en cuanto está listo). Guardar en la Biblioteca es OTRA cosa: es
// publicarlo como recurso reutilizable.
const createLibraryEntry = async (project) => {
    if (project.mediaId) {
        const { rows } = await db.query('SELECT * FROM "Media" WHERE id = $1', [project.mediaId]);
        if (rows[0]) return rows[0];
    }

    let sourceLabel = project.organizationName || null;
    if (project.clubId) {
        try {
            const { rows } = await db.query('SELECT name FROM "Club" WHERE id = $1', [project.clubId]);
            if (rows[0]?.name) sourceLabel = rows[0].name;
        } catch { /* se queda con el nombre escrito */ }
    }

    const filename = `${slugify(project.title)}-${project.format.replace(':', 'x')}.mp4`;
    const { rows: media } = await db.query(
        `INSERT INTO "Media" (id, filename, url, type, size, bucket, region, "clubId", "s3Key",
                              "sourceType", "sourceId", "sourceLabel", "createdAt")
         VALUES (gen_random_uuid(), $1, $2, 'video', $3, $4, $5, $6, $7, $8, $9, $10, NOW())
         RETURNING *`,
        [
            filename, project.videoUrl, Number(project.sizeBytes || 0),
            bucketName(), process.env.AWS_REGION || 'us-east-1',
            project.clubId, project.s3Key,
            project.clubId ? 'club' : 'platform', project.clubId, sourceLabel
        ]
    );

    await db.query(
        `UPDATE "ReelProject" SET "mediaId" = $2, "savedToLibraryAt" = NOW(), "updatedAt" = NOW() WHERE id = $1`,
        [project.id, media[0].id]
    );
    return media[0];
};

// ─── Biblioteca de Reels ───────────────────────────────────────────────────
//
// La fila de `Media` es el ARCHIVO: nombre, url, peso, bucket. Es lo que ya
// consumen el resto de los módulos y por eso no cambia de forma.
//
// La FICHA —motor, escenas, copies, locución, prompts, créditos— vive en
// `ReelProject` y sus tres tablas hijas, y es lo que lee esta vista. No se
// duplica en `Media`: duplicarla obligaría a mantener dos verdades y a tocar el
// modelo de Prisma, que es justo lo que la regla de base de datos evita.
// `mediaId` es el puente entre las dos.
export const listReelLibrary = async (req, res) => {
    try {
        await ensureReelSchema();
        const { search = '', status = '', format = '', limit = '60', offset = '0' } = req.query;

        // Sin filtro de archivo: el Reel entra en la Biblioteca desde que se
        // pide, no desde que termina (v4.670). Un render en curso es
        // exactamente lo que el usuario necesita poder ver al volver.
        const where = ['1 = 1'];
        const params = [];

        // Aislamiento por club con el MISMO helper que el resto del módulo.
        // Escribirlo otra vez acá era la forma de que un día divergiera.
        // `sql` viene vacío sólo para quien lo ve todo.
        const scope = await scopeClause(req.user, 1, req);
        if (scope.sql) { where.push(scope.sql); params.push(...scope.params); }

        if (search) {
            params.push(`%${search}%`);
            where.push(`(title ILIKE $${params.length} OR description ILIKE $${params.length})`);
        }
        if (status) { params.push(status); where.push(`status = $${params.length}`); }
        if (format) { params.push(format); where.push(`format = $${params.length}`); }

        const lim = Math.min(200, Math.max(1, parseInt(limit, 10) || 60));
        const off = Math.max(0, parseInt(offset, 10) || 0);
        params.push(lim, off);

        const { rows } = await db.query(
            `SELECT * FROM "ReelProject"
              WHERE ${where.join(' AND ')}
              ORDER BY COALESCE("savedToLibraryAt", "createdAt") DESC
              LIMIT $${params.length - 1} OFFSET $${params.length}`,
            params
        );

        const { rows: counted } = await db.query(
            `SELECT COUNT(*)::int AS total FROM "ReelProject" WHERE ${where.join(' AND ')}`,
            params.slice(0, -2)
        );

        // Una consulta por las escenas de TODOS los Reels de la página, no una
        // por Reel: con 60 tarjetas la diferencia son 60 viajes a la base.
        const ids = rows.map(r => r.id);
        const scenesByProject = new Map();
        const copiesByProject = new Map();
        if (ids.length) {
            const { rows: sceneRows } = await db.query(
                `SELECT * FROM "ReelScene" WHERE "projectId" = ANY($1) ORDER BY position ASC`, [ids]
            );
            for (const sc of sceneRows) {
                if (!scenesByProject.has(sc.projectId)) scenesByProject.set(sc.projectId, []);
                scenesByProject.get(sc.projectId).push(sc);
            }
            const { rows: copyRows } = await db.query(
                `SELECT * FROM "ReelCopy" WHERE "projectId" = ANY($1) AND "isCurrent"`, [ids]
            );
            for (const c of copyRows) {
                if (!copiesByProject.has(c.projectId)) copiesByProject.set(c.projectId, []);
                copiesByProject.get(c.projectId).push(c);
            }
        }

        // ── De qué solicitud salió cada Reel (v4.1006) ──
        //
        // El origen se resuelve para TODA la página en UNA consulta, nunca una
        // por fila. Y DEGRADA a {}: la Biblioteca no puede caerse porque falte
        // una tabla de otro módulo, así que un Reel sin origen conocido se
        // pinta como cualquier otro.
        const { originsForReels } = await import('../lib/submissionReelEngine.js');
        const origenes = await originsForReels(ids);

        res.json({
            total: counted[0]?.total || 0,
            limit: lim,
            offset: off,
            reels: rows.map(r => ({
                ...projectToDto(r, scenesByProject.get(r.id) || []),
                copies: (copiesByProject.get(r.id) || []).map(copyRowToDto),
                origin: origenes[r.id] || null
            }))
        });
    } catch (e) {
        console.error('[REEL] biblioteca:', e);
        res.status(500).json({ error: e.message });
    }
};

// Editar la ficha: título, descripción y etiquetas. No toca el archivo ni
// ninguna decisión de generación — para eso están regenerar y duplicar.
// ─── Outro (v4.1032) ───────────────────────────────────────────────────────
//
// Un clip ya renderizado que se engancha DESPUÉS de la última escena. Vive en
// `config.outro` y sólo toca el MONTAJE: activarlo, cambiarlo o quitarlo
// relanza `submitAssembly` con las escenas que ya existen — cero créditos de
// image-to-video. El criterio (qué se acota, cómo entra al grafo) está en
// `reelOutro.js`; acá va la I/O: medir el archivo y comprobar que el asset
// elegido de la Biblioteca sea del sitio que edita.

// Mide un archivo de video por su URL con `probeMp4`, el lector del Generador
// de Outros. Devuelve `null` si no se pudo — nunca lanza: medir es accesorio y
// el montaje mide otra vez si hace falta.
const measureOutroAsset = async (url) => {
    try {
        const resp = await fetch(url, { signal: AbortSignal.timeout(20_000) });
        if (!resp.ok) return null;
        const buffer = Buffer.from(await resp.arrayBuffer());
        const probe = probeMp4(buffer);
        if (!probe || probe.parseError || !probe.durationSec) return null;
        return {
            durationSec: probe.durationSec,
            width: probe.width,
            height: probe.height,
            hasAudio: Boolean(probe.hasAudio)
        };
    } catch (e) {
        console.warn('[REEL] no se pudo medir el outro:', e.message);
        return null;
    }
};

// Normaliza + mide. Con `previous` conserva lo que ya se sabía del mismo
// archivo y no vuelve a descargarlo: cambiar la transición no cuesta una
// descarga.
const resolveOutroConfig = async (raw, previous) => {
    if (!raw || typeof raw !== 'object') return previous || null;
    const url = typeof raw.url === 'string' && raw.url.trim() ? raw.url.trim() : previous?.url || null;
    if (!url) return null;
    const sameAsset = previous?.url === url && previous?.measuredAt;
    const measured = sameAsset ? null : await measureOutroAsset(url);
    return normalizeOutroConfig(raw, { previous, measured });
};

// El asset elegido de la Biblioteca tiene que ser del alcance de quien edita
// (multi-tenant): el `WHERE` lleva el sitio, no una comprobación posterior.
// Para un asset ajeno la respuesta es «no existe» — confirmar que existe es
// la mitad de lo que hace falta para ir a buscarlo.
const fetchOutroMedia = async (mediaId, user) => {
    const { sql, params } = scopeClause(user, 2);
    const where = sql ? `id = $1 AND (${sql} OR "clubId" IS NULL)` : 'id = $1';
    const { rows } = await db.query(
        `SELECT id, filename, url, type, "clubId", "thumbUrl" FROM "Media" WHERE ${where}`,
        [mediaId, ...params]
    );
    return rows[0] || null;
};

/**
 * ⚠️ GUARDAR EL OUTRO Y MONTAR SON UN SOLO GESTO (v4.1047).
 *
 * Hasta v4.1046 poner un outro sólo escribía `config.outro`: el archivo
 * publicable seguía siendo el montaje anterior hasta que alguien encontrara
 * «Volver a montar». Se reportó con las dos capturas juntas —la ficha con el
 * outro puesto y la pantalla de publicar con el Reel de 20 s sin cierre—, y no
 * era un fallo del compositor: el master con outro nunca se llegaba a pedir.
 *
 * Ahora el mismo gesto que guarda la configuración deja el MASTER al día, así
 * que no existe la ventana en la que la ficha dice una cosa y el archivo que
 * sale a Meta es otra. Sigue sin regenerarse ninguna escena: `remountReel`
 * monta con los clips que ya existen.
 *
 * Se monta SÓLO si hace falta (`outroSyncState`), así que cambiar el título de
 * un outro o volver a guardar lo mismo no cuesta una codificación.
 *
 * Si no se puede montar ahora —quedan escenas sin generar, u otro proceso
 * tiene el candado— el outro QUEDA GUARDADO y se dice por qué el video todavía
 * no lo lleva. La publicación sigue bloqueada por `outroSync`, así que lo peor
 * que puede pasar es tener que pulsar «Volver a montar»; nunca que salga a la
 * red la pieza anterior.
 */
const respondOutroChange = async (res, row) => {
    const sync = outroSyncState({
        outro: row.config?.outro,
        renderSpec: row.renderSpec,
        hasMaster: Boolean(row.videoUrl),
        master: row.config?.master,
        masterDurationSec: row.durationSec
    });
    if (!sync.stale) return respondProject(res, row);

    const montado = await remountReel(row);

    // ⚠️ QUE EL MONTAJE SE HAYA LANZADO NO ES QUE HAYA TERMINADO (v4.1049).
    // El montaje puede fallar después —un clip que no se descarga, el tiempo
    // agotado, el proveedor caído— y entonces `videoUrl` sigue siendo el
    // máster anterior. Desde v4.1050 el veredicto lo resuelve `remountReel`
    // releyendo la fila RESULTANTE, así que acá sólo se ANOTA y se dice: con
    // la relectura escrita también acá serían dos criterios sobre el mismo
    // archivo y se separarían en silencio.
    if (!montado.ok) {
        await appendNote(row.id, `El outro se guardó y el video final todavía no lo refleja: ${montado.reason}`);
    }
    return respondProject(res, montado.project, 200, {
        remount: { ok: montado.ok, state: montado.state, reason: montado.reason, next: montado.next || null }
    });
};

// PUT /reels/:id/outro — poner, reemplazar o ajustar el outro.
//
// Cuerpo: `{ mediaId }` (de la Biblioteca) o `{ url, title? }` (un asset
// recién subido por la vía de la Biblioteca, que ya devolvió su fila), más los
// ajustes opcionales `enabled`, `audioEnabled`, `transitionType`,
// `transitionSec`. Sin archivo nuevo se ajusta el que hay.
export const setReelOutro = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        if (!REEL_STATUSES[project.status]?.terminal && project.status !== 'queued') {
            return res.status(409).json({ error: 'El Reel está en proceso. Esperá a que termine para cambiar el outro.' });
        }

        const body = req.body || {};
        const previous = project.config?.outro || null;
        const raw = { ...body };

        // ── Un outro del GENERADOR DE OUTROS (v4.1040) ──
        //
        // Es la vía principal desde la Biblioteca de Reels: lo que el equipo
        // administra ahí es el contenido producido con IA, y el outro que
        // quiere enganchar es uno de los que ya generó. El id se resuelve en
        // el SERVIDOR y acotado al sitio (`loadOutroProject`): si viajara sólo
        // la URL, cualquiera con el endpoint engancharía un archivo ajeno.
        //
        // No se guarda ninguna medida declarada: `resolveOutroConfig` vuelve a
        // MEDIR el MP4, y lo medido manda — es lo que impide pedirle a ffmpeg
        // la pista de audio de un archivo mudo.
        if (typeof body.outroId === 'string' && body.outroId) {
            const row = await loadOutroProject(body.outroId, req.user, req);
            if (!row) return res.status(404).json({ error: 'Ese outro no existe en este sitio.' });
            if (!row.videoUrl) return res.status(400).json({ error: 'Ese outro todavía no tiene archivo generado.' });
            const asset = outroAssetFrom(row);
            raw.url = asset.url;
            raw.assetId = asset.mediaId;
            raw.outroId = asset.id;
            raw.title = body.title || asset.title;
            raw.posterUrl = asset.posterUrl;
            raw.source = 'outro_generator';
        } else if (typeof body.mediaId === 'string' && body.mediaId) {
            const media = await fetchOutroMedia(body.mediaId, req.user);
            if (!media) return res.status(404).json({ error: 'Ese archivo no existe en la Biblioteca de este sitio.' });
            if (media.type !== 'video') return res.status(400).json({ error: 'El outro tiene que ser un video.' });
            raw.url = media.url;
            raw.assetId = media.id;
            raw.title = body.title || media.filename;
            raw.posterUrl = media.thumbUrl || null;
            raw.source = 'library';
        }

        const outro = await resolveOutroConfig(raw, previous);
        if (!outro) return res.status(400).json({ error: 'Elegí o subí un video para el outro.' });

        const { rows } = await db.query(
            `UPDATE "ReelProject" SET config = COALESCE(config, '{}'::jsonb) || $2::jsonb, "updatedAt" = NOW()
              WHERE id = $1 RETURNING *`,
            [project.id, JSON.stringify({ outro })]
        );
        await respondOutroChange(res, rows[0]);
    } catch (e) {
        console.error('[REEL] outro:', e);
        res.status(500).json({ error: e.message });
    }
};

// DELETE /reels/:id/outro — quitar el outro del proyecto. El asset sigue en la
// Biblioteca: quitarlo de un Reel no es borrarlo.
export const removeReelOutro = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        // La misma guardia que al ponerlo: quitar el outro vuelve a montar, y
        // no se relanza un montaje sobre un Reel que ya está montando.
        if (!REEL_STATUSES[project.status]?.terminal && project.status !== 'queued') {
            return res.status(409).json({ error: 'El Reel está en proceso. Esperá a que termine para quitar el outro.' });
        }
        const { rows } = await db.query(
            `UPDATE "ReelProject" SET config = COALESCE(config, '{}'::jsonb) - 'outro', "updatedAt" = NOW()
              WHERE id = $1 RETURNING *`,
            [project.id]
        );
        await respondOutroChange(res, rows[0]);
    } catch (e) {
        console.error('[REEL] quitar outro:', e);
        res.status(500).json({ error: e.message });
    }
};

export const updateReelInfo = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        const { title, description, tags } = req.body || {};
        const sets = [];
        const params = [project.id];

        if (typeof title === 'string' && title.trim()) {
            params.push(title.trim().slice(0, 200));
            sets.push(`title = $${params.length}`);
        }
        if (typeof description === 'string') {
            params.push(description.trim().slice(0, 2000) || null);
            sets.push(`description = $${params.length}`);
        }
        if (Array.isArray(tags)) {
            params.push(JSON.stringify(
                tags.filter(t => typeof t === 'string' && t.trim())
                    .map(t => t.trim().slice(0, 40)).slice(0, 20)
            ));
            sets.push(`tags = $${params.length}::jsonb`);
        }
        if (!sets.length) return res.status(400).json({ error: 'No hay nada que cambiar.' });

        const { rows } = await db.query(
            `UPDATE "ReelProject" SET ${sets.join(', ')}, "updatedAt" = NOW() WHERE id = $1 RETURNING *`,
            params
        );
        await respondProject(res, rows[0]);
    } catch (e) {
        console.error('[REEL] editar ficha:', e);
        res.status(500).json({ error: e.message });
    }
};

// Duplicar: copia la configuración y las fotos de origen a un Reel NUEVO, sin
// copiar los clips.
//
// No se clonan los archivos a propósito: un duplicado existe para volver a
// generar con otra música, otro estilo o otro motor. Copiar los clips daría un
// gemelo idéntico e inútil, y copiar la ficha sin regenerar daría dos entradas
// de Biblioteca apuntando al MISMO mp4 — que es peor, porque borrar una
// rompería la otra.
export const duplicateReel = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        const images = project.config?.sourceImages || [];
        // Se comprueba contra el preset del ORIGINAL, no contra una constante:
        // un Reel de emergencia de cinco fotos no se puede duplicar si se le
        // exigen tres. Y contra el preset y no contra `sourceImages.length` a
        // secas, porque lo que hace inútil un duplicado es que le FALTEN fotos.
        const originalPreset = resolvePreset(project.config?.preset || DEFAULT_PRESET);
        if (!originalPreset.sceneCounts.includes(images.length)) {
            return res.status(400).json({
                error: `El Reel original no conserva sus fotos de origen (tiene ${images.length} y «${originalPreset.label}» necesita ${originalPreset.sceneCounts.join(' o ')}), así que no se puede duplicar. Se puede crear uno nuevo eligiéndolas otra vez.`
            });
        }

        // Se responde con lo necesario para que la pantalla abra el creador ya
        // relleno. Duplicar NO gasta créditos por sí solo: los gasta el usuario
        // cuando confirma, que es donde puede cambiar de idea.
        res.json({
            prefill: {
                images,
                format: project.format,
                qualityTier: project.qualityTier,
                motionStyle: project.motionStyle,
                transition: project.transition,
                musicStyle: project.musicStyle,
                engine: project.engine,
                publicationType: project.publicationType,
                interestArea: project.interestArea,
                withMusic: Boolean(project.config?.withMusic),
                narration: project.config?.narration || null,
                // Sin esto, duplicar una campaña de emergencia devolvía un Reel
                // estándar: se perdían el preset, el contexto de la emergencia y
                // —con cinco fotos— la propia cantidad de escenas, que el preset
                // estándar ni siquiera admite. Duplicar tiene que devolver la
                // MISMA clase de pieza.
                preset: originalPreset.id,
                sceneCount: images.length,
                emergency: project.config?.emergency || null,
                // Las reglas de edición y las instrucciones (v4.1404): la copia
                // se procesa igual que el original.
                editRules: project.config?.editRules || null,
                editInstructions: project.config?.editInstructions || null,
                // Fidelidad visual y animación (v4.1415).
                animationIntensity: project.config?.animationIntensity || null,
                autoControl: project.config?.autoControl !== false,
                smartRegeneration: project.config?.smartRegeneration !== false,
                title: `${project.title} (copia)`
            },
            from: { id: project.id, title: project.title }
        });
    } catch (e) {
        console.error('[REEL] duplicar:', e);
        res.status(500).json({ error: e.message });
    }
};

// Cancelar un Reel en curso.
//
// No se puede retirar un trabajo que ya está corriendo en KIE —su API no lo
// permite y sus créditos ya se consumieron—, así que lo que hace la
// cancelación es DEJAR DE AVANZAR la máquina de estados: no se descargan los
// clips que lleguen, no se lanza la música ni la locución que faltaran y el
// montaje no se pide. Decirlo así en la interfaz es lo honesto; prometer que
// se detiene el proveedor sería falso.
//
// Los clips que ya se hubieran ingerido se conservan, igual que las fotos y la
// configuración: cancelar no es borrar, y desde `cancelled` se puede reintentar.
export const cancelReel = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        if (REEL_STATUSES[project.status]?.terminal) {
            return res.status(400).json({ error: `El Reel ya está en estado «${REEL_STATUSES[project.status].label}»: no hay nada que cancelar.` });
        }

        const { rows } = await db.query(
            `UPDATE "ReelProject"
                SET status = 'cancelled', "statusDetail" = $2, "updatedAt" = NOW()
              WHERE id = $1 RETURNING *`,
            [project.id, `Cancelado por ${req.user?.email || 'el usuario'}.`]
        );
        // Las escenas que seguían en vuelo se marcan también: si llega su
        // webhook, `advanceScene` no tiene por qué descargar nada.
        await db.query(
            `UPDATE "ReelScene" SET status = 'error', "errorCode" = 'cancelled', "statusDetail" = 'Cancelado con el Reel', "updatedAt" = NOW()
              WHERE "projectId" = $1 AND status NOT IN ('ready', 'needs_review', 'fallback_ready', 'error')`,
            [project.id]
        );
        await appendNote(project.id, 'El usuario canceló la generación. Los clips que ya estaban descargados se conservan.');
        console.log(`[REEL] ${project.id} cancelado por ${req.user?.email || 'usuario'}`);
        await respondProject(res, rows[0]);
    } catch (e) {
        console.error('[REEL] cancelar:', e);
        res.status(500).json({ error: e.message });
    }
};

// ─── Continuar un Reel: sólo lo que falta (v4.1028) ──────────────────────────
//
// Reemplaza al «Reintentar» de v4.670, que ponía en `pending` toda escena sin
// clip SIN devolverle intentos —así que `dispatchPendingScene` la volvía a
// bloquear— y sólo aceptaba `error` y `cancelled`. Ahora:
//
//   · Se acepta también INCOMPLETO, que es donde queda un Reel con escenas
//     buenas y alguna sin resolver.
//   · Una escena con clip utilizable se SALTEA: no se toca, no se cobra. Es
//     la regla #1 del pedido y la fija una prueba.
//   · Cada escena sin clip pasa por `planSceneRecovery`: técnico → se reanuda
//     igual; semántico → sube la escalera (conservador) o cae al respaldo sin
//     IA. `strategy` fuerza un peldaño para todas.
//   · `sceneIds` acota a unas escenas: es lo que usa el botón por escena.
//
// Conserva TODO lo que ya costó dinero o tiempo: fotos, configuración,
// copies, banda sonora y locución. NO conoce Express: la llaman el Estudio, la
// ficha de la solicitud y su workflow.
export const resumeReelProject = async (projectId, { sceneIds = null, strategy = null, actor = null } = {}) => {
    await ensureReelSchema();
    const { rows: pr } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [projectId]);
    const project = pr[0];
    if (!project) return { ok: false, status: 404, error: 'Reel no encontrado' };
    if (!REEL_STATUSES[project.status]?.terminal) {
        return { ok: false, status: 409, project, error: `El Reel está en curso («${REEL_STATUSES[project.status]?.label || project.status}»): no hay nada que continuar todavía.` };
    }

    const scenes = await fetchScenes(project.id);
    const wanted = Array.isArray(sceneIds) && sceneIds.length ? new Set(sceneIds.map(String)) : null;
    const preserved = scenes.filter(s => hasUsableClip(s));
    const targets = scenes.filter(s => !hasUsableClip(s) && (!wanted || wanted.has(String(s.id))));

    if (!targets.length && !isResumableReelStatus(project.status)) {
        return { ok: false, status: 409, project, error: 'Todas las escenas tienen clip y el Reel ya está entregado: no hay nada que continuar.' };
    }

    const outcomes = [];
    for (const sc of targets) {
        await touchLifecycle(sc.id, { extra: { autoRecoveries: 0 }, event: { type: 'resume', actor, forceStrategy: isSceneStrategy(strategy) ? strategy : null } });
        try {
            const r = await recoverScene(sc, { auto: false, reason: 'Continuar las escenas pendientes', forceStrategy: isSceneStrategy(strategy) ? strategy : null });
            outcomes.push({ sceneId: sc.id, position: sc.position, did: r.did, plan: r.plan });
        } catch (e) {
            console.error(`[REEL] ${project.id} continuar escena ${sc.id}:`, e.message);
            outcomes.push({ sceneId: sc.id, position: sc.position, did: 'error', error: e.message });
        }
    }

    // Sin escenas rotas el fallo estaba en el montaje: se limpia el trabajo
    // de render para que se vuelva a pedir con los clips que ya existen.
    const nextStatus = targets.length ? 'generating' : 'assembling';
    const { rows } = await db.query(
        `UPDATE "ReelProject"
            SET status = $2, "statusDetail" = NULL, "renderJobId" = NULL,
                config = COALESCE(config, '{}'::jsonb) - 'renderClaimAt',
                attempts = attempts + 1, "updatedAt" = NOW()
          WHERE id = $1 RETURNING *`,
        [project.id, nextStatus]
    );
    await appendNote(project.id, targets.length
        ? `Se continúan ${targets.length} escena(s) pendiente(s)${actor ? ` (${actor})` : ''}: ` +
          `${outcomes.filter(o => o.did === 'relaunch').length} relanzada(s) con otra estrategia, ` +
          `${outcomes.filter(o => o.did === 'fallback').length} resuelta(s) con la foto en movimiento sin IA. ` +
          `Las ${preserved.length} escena(s) ya generadas se conservan y no vuelven a consumir créditos.`
        : 'Se vuelve a montar con los clips que ya existen. No se regenera ninguna escena.');

    // Se le da un empujón ya, sin esperar al barrido.
    const advanced = await advance(rows[0]).catch(e => {
        console.error(`[REEL] ${project.id} continuar:`, e.message);
        return rows[0];
    });
    console.log(`[REEL] ${project.id} continuado — ${targets.length} escena(s) retomadas, ${preserved.length} conservadas`);
    return { ok: true, project: advanced, resumed: targets.length, preserved: preserved.length, outcomes };
};

export const resumeReel = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        const r = await resumeReelProject(project.id, {
            sceneIds: Array.isArray(req.body?.sceneIds) ? req.body.sceneIds : null,
            strategy: req.body?.strategy || null,
            actor: req.user?.email || null
        });
        if (!r.ok) return res.status(r.status || 500).json({ error: r.error });
        await respondProject(res, r.project);
    } catch (e) {
        console.error('[REEL] continuar:', e);
        res.status(500).json({ error: e.message });
    }
};

// La ruta `/retry` de siempre: un navegador con el bundle anterior la sigue
// llamando, y continuar ES reintentar sin regenerar lo que ya está.
export const retryReel = resumeReel;

// ─── «Usar imagen con movimiento cinematográfico» para UNA escena (v4.1028) ──
//
// La persona decide que ESTA escena va sin IA: cero créditos, en el acto. Se
// admite sobre cualquier escena terminal —también una con clip, si quien
// mira el video prefiere la foto en movimiento— y nunca sobre una en curso.
export const fallbackReelScene = async (projectId, sceneId, { actor = null } = {}) =>
    regenerateReelScene(projectId, sceneId, { strategy: 'fotografico' }, { actor });

export const fallbackScene = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        const r = await fallbackReelScene(project.id, req.params.sceneId, { actor: req.user?.email || null });
        if (!r.ok) return res.status(r.status || 500).json({ error: r.error });
        await respondProject(res, r.project);
    } catch (e) {
        console.error('[REEL] respaldo de escena:', e);
        res.status(500).json({ error: e.message });
    }
};

/**
 * Barrido de los Reels en curso. Es el "worker" del módulo.
 *
 * En Vercel no hay proceso persistente: la función se congela al cerrar la
 * respuesta, así que no se puede dejar un trabajador corriendo. Lo que sí hay
 * —y el proyecto ya usa para publicaciones y correos— es Vercel Cron. Este
 * barrido corre cada minuto y hace avanzar la máquina de estados de todo Reel
 * que no haya terminado.
 *
 * Con esto la generación deja de depender de que alguien tenga la pantalla
 * abierta. Las otras dos vías siguen existiendo y son más rápidas cuando el
 * usuario está mirando: el webhook de KIE y el sondeo del navegador. Las tres
 * llaman al MISMO `advance`, y los UPDATE condicionales de dentro son los que
 * impiden que dos de ellas hagan el mismo trabajo a la vez.
 *
 * `timeBudgetMs` existe porque la función tiene un techo (300 s desde v4.786;
 * era 120): se atienden los
 * Reels que quepan y el resto espera al minuto siguiente. Un Reel que no se
 * atiende no se pierde — sigue en la cola.
 */
// El presupuesto del barrido NO cubre un montaje entero a propósito: el
// `continue` sólo corta ENTRE Reels, así que un `advance` que entró antes del
// corte puede correr sus ~4 minutos de montaje dentro de los 300 s de la
// función. Subir este número haría que el barrido ARRANCARA montajes cerca del
// techo de la función y los matara Vercel a mitad, que es peor que dejarlos
// para el minuto siguiente.
export const sweepActiveReels = async ({ limit = 10, timeBudgetMs = 90000 } = {}) => {
    await ensureReelSchema();
    const startedAt = Date.now();
    const summary = { evaluated: 0, advanced: 0, failed: 0, skipped: 0 };

    // Lo que espera a una persona (`awaitsUser`, v4.1404) tampoco se barre:
    // no hay nada que sondear y su `updatedAt` quieto lo pondría siempre
    // primero en un barrido ordenado por antigüedad, desplazando a los demás.
    const terminal = Object.entries(REEL_STATUSES).filter(([, st]) => st.terminal || st.awaitsUser).map(([id]) => id);
    const { rows } = await db.query(
        `SELECT * FROM "ReelProject"
          WHERE status <> ALL($1)
            -- Un Reel sin tocar en 6 horas no es un render lento, es uno
            -- perdido: se deja de barrer para no gastar el presupuesto del
            -- barrido en él indefinidamente.
            AND "updatedAt" > NOW() - INTERVAL '6 hours'
          ORDER BY "updatedAt" ASC
          LIMIT $2`,
        [terminal, limit]
    );

    for (const project of rows) {
        if (Date.now() - startedAt > timeBudgetMs) { summary.skipped += 1; continue; }
        summary.evaluated += 1;
        try {
            const before = project.status;
            const after = await advance(project);
            if (after?.status !== before) summary.advanced += 1;
        } catch (e) {
            // Un Reel que falla no puede cortar el barrido de los demás.
            summary.failed += 1;
            console.error(`[REEL-SWEEP] ${project.id}:`, e.message);
        }
    }

    return { ...summary, elapsedMs: Date.now() - startedAt };
};

// Reels en curso del usuario. Lo consume el aviso de recuperación del creador:
// «Existe un Reel generándose».
export const getActiveReels = async (req, res) => {
    try {
        await ensureReelSchema();
        const terminal = Object.entries(REEL_STATUSES).filter(([, st]) => st.terminal).map(([id]) => id);
        const scope = await scopeClause(req.user, 2, req);
        const where = ['status <> ALL($1)'];
        const params = [terminal];
        if (scope.sql) { where.push(scope.sql); params.push(...scope.params); }

        const { rows } = await db.query(
            `SELECT * FROM "ReelProject" WHERE ${where.join(' AND ')} ORDER BY "createdAt" DESC LIMIT 10`,
            params
        );
        const scenesByProject = new Map();
        if (rows.length) {
            const { rows: sceneRows } = await db.query(
                `SELECT * FROM "ReelScene" WHERE "projectId" = ANY($1) ORDER BY position ASC`,
                [rows.map(r => r.id)]
            );
            for (const sc of sceneRows) {
                if (!scenesByProject.has(sc.projectId)) scenesByProject.set(sc.projectId, []);
                scenesByProject.get(sc.projectId).push(sc);
            }
        }
        res.json({ reels: rows.map(r => projectToDto(r, scenesByProject.get(r.id) || [])) });
    } catch (e) {
        console.error('[REEL] activos:', e);
        res.status(500).json({ error: e.message });
    }
};

// Panel de auditoría: qué proveedor hizo qué, cuánto tardó y cuánto costó.
export const getReelUsage = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        const report = await usageReport(project.id);
        res.json({
            ...report,
            // El reparto declarado viaja con el informe para que el panel pueda
            // contrastar lo que DEBE hacer cada motor con lo que hizo, sin
            // tener esa tabla escrita a mano en el navegador.
            contract: Object.values(USAGE_PROVIDERS).map(p => ({
                id: p.id, label: p.label, role: p.role, note: p.note, allows: p.allows
            })),
            operations: Object.entries(USAGE_OPERATIONS).map(([id, o]) => ({
                id, label: o.label, provider: o.provider, scope: o.scope
            })),
            processingMs: project.processingMs || null,
            // Diagnóstico del montaje. Va acá porque toda esta pantalla es
            // administrativa; al usuario del Reel se le muestra el mensaje
            // llano y nada de esto.
            render: {
                environment: await checkFfmpegEnvironment(),
                provider: project.renderProvider || null,
                diagnostics: project.renderRaw?.diagnostics || []
            }
        });
    } catch (e) {
        console.error('[REEL] auditoría:', e);
        res.status(500).json({ error: e.message });
    }
};

export const saveReelToLibrary = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });
        if (!project.videoUrl) return res.status(400).json({ error: 'El Reel todavía no tiene archivo montado.' });
        // Mismo criterio que el guardado automático (v4.669): entra lo que se
        // generó, y el estado viaja con la ficha. Tenerlos distintos hacía que
        // el botón rechazara un Reel que el sistema ya había guardado solo.
        if (project.status !== 'ready' && project.status !== 'needs_review' && !req.body?.force) {
            return res.status(400).json({
                error: 'El Reel todavía no terminó de generarse.',
                quality: project.quality
            });
        }

        const alreadySaved = Boolean(project.mediaId);
        const media = await createLibraryEntry(project);
        const { rows: updated } = await db.query('SELECT * FROM "ReelProject" WHERE id = $1', [project.id]);
        const scenes = await fetchScenes(project.id);
        res.status(alreadySaved ? 200 : 201).json({
            media,
            reel: projectToDto(updated[0], scenes),
            alreadySaved
        });
    } catch (e) {
        console.error('[REEL] library:', e);
        res.status(500).json({ error: e.message });
    }
};

export const deleteReel = async (req, res) => {
    try {
        await ensureReelSchema();
        const project = await fetchProject(req.params.id, req.user);
        if (!project) return res.status(404).json({ error: 'Reel no encontrado' });

        // Sólo se borra el registro del creador. El archivo en S3 y la ficha de
        // la Biblioteca se conservan: si el Reel ya se guardó, puede estar
        // publicado. Las escenas caen por el ON DELETE CASCADE.
        await db.query('DELETE FROM "ReelProject" WHERE id = $1', [project.id]);
        res.json({ success: true, keptInLibrary: Boolean(project.mediaId) });
    } catch (e) {
        console.error('[REEL] delete:', e);
        res.status(500).json({ error: e.message });
    }
};
