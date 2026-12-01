// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — espejo en el navegador
// v4.668.0
//
// Los CATÁLOGOS (motores, estilos, transiciones, música, formatos) NO se
// duplican aquí: se piden a `GET /api/content-studio/reels/options`, para que
// el servidor sea la única fuente de verdad y no puedan quedar desfasados.
//
// Lo que vive acá son los TIPOS y las constantes que la pantalla necesita antes
// de la primera respuesta (cuántas fotos pide, el rango de duración por escena)
// más el formateo de la línea de tiempo, que se recalcula al arrastrar y no
// puede pagar un viaje a la API en cada movimiento. El servidor vuelve a
// calcularlo al crear el Reel y su resultado es el que manda.
// ════════════════════════════════════════════════════════════════════

export const SCENE_COUNT = 3;
export const TARGET_TOTAL_SEC = 15;
export const MIN_SCENE_SEC = 4;
export const MAX_SCENE_SEC = 6;

export type ReelStatus =
    | 'draft' | 'queued' | 'analyzing' | 'directing' | 'expanding' | 'reviewing_images' | 'generating'
    | 'scoring' | 'assembling' | 'validating'
    | 'ready' | 'needs_review' | 'incomplete' | 'error' | 'cancelled';

export type SceneStatus =
    | 'pending' | 'expanding' | 'generating' | 'rendering' | 'validating'
    | 'ready' | 'needs_review' | 'fallback_ready' | 'error';

// v4.1028 — la recuperación por escena, resuelta en el SERVIDOR y pintada acá.
export type SceneStrategy = 'narrativo' | 'conservador' | 'camara' | 'fotografico';

// ── Fidelidad visual y animación (v4.1415) ──
export type AnimationMode = 'seguro' | 'natural' | 'dinamico';
/** v4.1418 — intensidad de «Living Moment Animation». */
export type AnimationIntensity = 'auto' | 'sutil' | 'natural' | 'dinamica' | 'deportiva' | 'cinematografica';
export interface AnimationIntensityOption { id: AnimationIntensity; label: string; badge: string | null; description: string; recommended: boolean }
export interface SceneAnimationInfo {
    intensity: string | null; intensityLabel: string | null; complexity: 'baja' | 'media' | 'alta' | null;
    reason: string | null; activity: string | null; sceneNote: string | null; model: string | null;
    plannedMotion: { activityType?: string; primary?: string | null; secondary?: string | null; environment?: string | null; objects?: string | null } | null;
    lastDiagnosis: { causes: string[]; summary: string | null; at: string } | null;
    rejectedClipUrl: string | null;
}
export interface AnimationModeOption {
    id: AnimationMode; label: string; badge: string | null; risk: string;
    description: string; bullets: string[]; isDefault: boolean; startStrategy: SceneStrategy;
}
export type QaState = 'ok' | 'warning' | 'failed' | 'unmeasured' | 'not_applicable' | 'by_construction';
export interface QaCriterion {
    id: string; label: string; identity: boolean; state: QaState;
    value?: number | null; threshold?: number | null; detail?: string | null; frames?: number[] | null;
}
export interface VideoQa {
    verdict: 'passed' | 'passed_with_warnings' | 'failed' | 'unmeasured';
    criteria: QaCriterion[]; failed: string[]; warnings: string[];
    identityFailed: boolean; motionFailed?: boolean; failureCode: string | null; reason: string | null;
    measuredCount: number; method?: string; checkedAt?: string;
}
export interface SceneStartStrategy { strategy: SceneStrategy; downgraded: boolean; reason: string | null; mode: AnimationMode }

export type SceneFailureKind = 'technical' | 'semantic' | 'quality';
export interface SceneRecoveryPlan {
    action: 'skip' | 'wait' | 'retry_paid' | 'exhausted' | 'fallback';
    strategy?: SceneStrategy | null;
    reason?: string | null;
    paid?: boolean;
    waitUntil?: string | null;
}
export interface SceneLifecycle {
    createdAt?: string;
    strategiesTried?: SceneStrategy[];
    transientRetries?: number;
    fallbackAttempts?: number;
    autoRecoveries?: number;
    assets?: Array<{ mediaId?: string; s3Key?: string; url?: string; promptVersion?: number; strategy?: string; at?: string }>;
    events?: Array<{ type: string; at?: string; [k: string]: unknown }>;
    preflight?: { risk?: string; strategy?: SceneStrategy; reasons?: string[] } | null;
}
export interface ReelCostSummary {
    paidGenerations: number;
    fallbackScenes: number;
    creditsEstimated: number;
    perScene: Array<{ sceneId: string; position: number; paidGenerations: number; creditsEstimated: number; strategy?: string | null; fallback?: boolean }>;
    note: string;
}

export interface QualityReport {
    verdict: 'ready' | 'needs_review';
    failures: string[];
    warnings: string[];
    checkedAt: string;
    measured?: Record<string, unknown>;
}

// Un fotograma extraído del clip y su comparación con la fotografía original.
// Se guarda para que el veredicto automático sea revisable: poder mirar QUÉ se
// comparó es lo que separa una comprobación de una afirmación.
export interface FrameCheck {
    at: number;
    position: 'inicio' | 'medio' | 'fin' | string;
    frameUrl: string | null;
    comparisonUrl?: string | null;
    score?: number | null;
    structural?: { structure: number | null; colour: number | null; score: number | null } | null;
    /** v4.1415: lo que el control de calidad leyó en ESE fotograma. */
    faceConsistency?: number | null;
    identityDrift?: boolean | null;
    anatomyErrors?: boolean | null;
    deformation?: boolean | null;
    /** Fotograma tomado en un pico de movimiento del clip. */
    peak?: boolean;
}

// El control de fidelidad tiene TRES estados, no dos. `unavailable` significa
// que no se pudo mirar. Desde v4.664 es un caso raro: los fotogramas se sacan
// del propio clip con FFmpeg, así que ya no depende de que el proveedor mande
// una portada.
/**
 * Fidelidad humana de una escena (v4.705): si en el clip hay alguien que no
 * está en la fotografía.
 *
 * Es una pregunta distinta de la fidelidad general y por eso viaja aparte: una
 * persona inventada puede estar perfectamente dibujada y ser perfectamente ella
 * misma, así que no es deformación ni deriva de identidad. Hasta v4.704 no se
 * medía, y por eso una escena con un rostro fantasma pasaba con 8/10.
 *
 * `null` en un indicador significa que esa comprobación no se pudo hacer, y se
 * pinta distinto de «bien». El campo entero es `null` cuando la fotografía no
 * tiene personas.
 */
export interface PeopleFidelity {
    verdict: 'ok' | 'failed';
    label: string;
    reason: string | null;
    /** Personas que contó el análisis de la fotografía, al dirigir. */
    sourceCount: number | null;
    /** Personas que el control contó en la mitad original de la comparación. */
    originalSeen: number | null;
    /** Personas que contó en el fotograma del clip. */
    clipSeen: number | null;
    countStable: boolean | null;
    /** Hubo desvío de recuento y no se corroboró: ruido de conteo, no un sujeto de más. */
    countNoise?: boolean;
    identitiesPreserved: boolean | null;
    occlusionsPreserved: boolean | null;
    facesConsistent: boolean | null;
    noNewSubjects: boolean | null;
    newSubjects?: boolean;
    /** Nadie desaparece (v4.801): quien está en la foto sigue en el clip. */
    noMissingPersons?: boolean | null;
    missingPerson?: boolean;
    occlusionBroken?: boolean;
    faceConsistency: number | null;
    countDelta: number | null;
    /** Por encima de ocho personas el recuento no decide solo. */
    countReliable: boolean | null;
    /** ¿La animación conserva quién hace qué? `null` = sin dato del modelo. */
    actionsConsistent?: boolean | null;
    actionReversed?: boolean;
    /** El juicio TEMPORAL de la dirección (v4.799): sobre la secuencia ordenada. */
    sequenceChecked?: boolean;
    sequenceReversed?: boolean;
    sequenceDetail?: string | null;
    /** Señal explícita vista una sola vez: ruido de lectura, no defecto. */
    signalNoise?: boolean;
    framesChecked?: number;
}

/**
 * Un logotipo comprobado de cerca (v4.715). El recorte se compara a resolución
 * NATIVA, no dentro de la comparación de escena completa: ahí un estampado de
 * camiseta llega con las letras a 9 px y no lo lee ningún modelo.
 */
export interface BrandLogoCheck {
    label: string;
    /** El logotipo no se pudo ver en su recorte: no se juzgó (v4.802). */
    notVisible?: boolean;
    region?: { label?: string; x: number; y: number; w: number; h: number };
    framesChecked: number;
    /** Parecido del recorte al original, 0-1. Determinista (sharp). */
    structuralScore: number | null;
    /** Estabilidad del recorte entre fotogramas del propio clip, 0-1. */
    temporalScore: number | null;
    /** Nota del logotipo, 0-10. */
    score: number | null;
    method: string;
    sameDesign: boolean | null;
    inventedGlyphs: boolean | null;
    geometryBroken: boolean | null;
    colorChanged: boolean | null;
    textKeptRatio: number | null;
    textOriginal: string | null;
    textRendered: string | null;
    comparisonUrl: string | null;
    issues: string[];
    altered: boolean;
    /** `vision` cuando decidió el modelo; `metrics` cuando no hubo modelo. */
    decidedBy?: 'vision' | 'metrics';
    metricsWarn?: boolean;
}

export interface BrandFidelity {
    state: 'ok' | 'failed' | 'unavailable';
    label: string;
    logos: BrandLogoCheck[];
    alteredCount?: number;
    total?: number;
    score?: number | null;
    reason?: string | null;
}

export interface FidelityReport {
    /** Nivel de vida de la escena, 0-100. `null` si no se pudo juzgar. */
    lifeScore?: number | null;
    /**
     * De dónde salió el juicio. `frames` es determinista: o el clip no cambia
     * un píxel, o su cambio se explica desplazando el encuadre (v4.787).
     * `still-motion` es la escena resuelta sin motor: no tiene vida interna por
     * construcción y no se finge medirla.
     */
    lifeSource?: 'vision' | 'frames' | 'still-motion' | null;
    /** Cambio medido entre fotogramas, 0-100. Determinista, sin proveedor. */
    lifeChange?: number | null;
    /** El cambio del clip se explica moviendo el encuadre: es cámara, no escena. */
    cameraOnly?: boolean;
    /** Qué parte del cambio explica ese desplazamiento, 0-1. */
    cameraExplained?: number | null;
    /** La escena se resolvió sustituyéndola por la fotografía en movimiento. */
    substituted?: boolean;
    state: 'ok' | 'failed' | 'unavailable';
    score: number | null;
    semanticScore?: number | null;
    structuralScore?: number | null;
    // 'estructural + visión' | 'sólo estructural' — se muestra, porque la
    // estructural sola no detecta un logotipo redibujado en su mismo sitio.
    method?: string | null;
    framesChecked?: number;
    issues: string[];
    reason?: string | null;
    frames?: FrameCheck[];
    text?: {
        keptRatio: number;
        /** Palabras comparadas. Sobre tres, una proporción no significa nada. */
        words?: number;
        /** Hubo desvío y no descalificó: ruido de transcripción, no texto roto. */
        noise?: boolean;
        samples: { ratio: number; original: string; rendered: string }[];
    } | null;
    deformation?: boolean;
    identityDrift?: boolean;
    brandAltered?: boolean;
    textIllegible?: boolean;
    colorShift?: boolean;
    anatomyErrors?: boolean;
    people?: PeopleFidelity | null;
    brand?: BrandFidelity | null;
    /** v4.1415: AI Video Quality Assurance, por criterio. */
    qa?: VideoQa | null;
    temporal?: { checked: boolean; samples?: number; spikeRatio?: number; stable?: boolean | null; reason?: string | null } | null;
    sharpness?: { checked: boolean; ratio: number | null; reason?: string } | null;
}

export interface SceneAnalysis {
    summary: string;
    subject: string;
    hasPeople: boolean;
    /** v4.1415: lo que decide cuánto se anima a las personas. */
    faceScale?: 'none' | 'small' | 'medium' | 'large' | null;
    imageQuality?: 'low' | 'medium' | 'high' | null;
    lighting?: 'poor' | 'adequate' | 'good' | null;
    identityItems?: string[];
    /** Censo de la fotografía (v4.705): contra esto se contrasta el clip. */
    personCount?: number;
    peopleDensity?: 'none' | 'sparse' | 'dense';
    occludedPeople?: boolean;
    /** Descripción corta por persona: el mapa de sujetos que viaja al prompt. */
    subjects?: string[];
    /** Preservación estricta aplicada a ESTA escena. */
    strictPeople?: boolean;
    /** Intensidad efectiva tras acotarla por lo que hay en la foto. */
    resolvedIntensity?: string;
    /** Por qué se acotó. Se muestra: una escena más quieta sin motivo parece un fallo. */
    intensityReason?: string | null;
    hasBrand: boolean;
    /** Dónde vive cada marca, normalizado 0-1. Es lo que permite mirarla de cerca. */
    brandRegions?: { label?: string; x: number; y: number; w: number; h: number }[];
    /** Elementos AÑADIDOS encima de la foto en edición (v4.1404). */
    overlayGraphics?: { label: string; kind: string; authorship: boolean }[];
    hasText: boolean;
    hasFoodOrLiquid: boolean;
    hasNature: boolean;
    shotSize: 'wide' | 'medium' | 'close';
    energy: number;
    riskNotes: string[];
}

// Adaptación del lienzo al formato del Reel. `action:'skip'` significa que la
// foto ya estaba en formato y no se tocó, que es el buen caso.
export interface ExpansionReport {
    action?: 'skip' | 'expand' | 'edit';
    /** Qué se hizo de verdad con la foto (v4.1404). */
    editAction?: 'expand' | 'edit' | null;
    editReasons?: string[];
    overlaysRemoved?: string[];
    authorshipKept?: string[];
    enhance?: boolean;
    instructions?: string | null;
    declined?: boolean;
    reusedFrom?: string | null;
    userChoice?: 'original' | null;
    review?: { approved: boolean; at?: string; by?: string | null } | null;
    // ── El pipeline por etapas y su control de calidad (v4.1407) ──
    pipeline?: number;
    stage?: string;
    stageLog?: { stage: string; state: string; at: string; detail?: string }[];
    gate?: ImageGate | null;
    candidateUrl?: string | null;
    failureCode?: string | null;
    credits?: number;
    targetWidth?: number;
    targetHeight?: number;
    finalWidth?: number;
    finalHeight?: number;
    detection?: { overlays?: { label: string }[]; physicalLogos?: string[]; source?: string; failed?: boolean } | null;
    cleanup?: { enabled?: boolean; required?: boolean; attempts?: number; verified?: boolean; removed?: string[]; remaining?: string[] } | null;
    expansion?: { required?: boolean; attempts?: number; protected?: boolean; placement?: { score: number | null } | null; modelPreservation?: { score: number | null } | null } | null;
    preservation?: { score: number | null; structure?: number | null; colour?: number | null } | null;
    history?: { url: string; at: string; gatePassed: boolean; reason?: string }[];
    ruleOverrides?: string[];
    rules?: { adaptFormat?: boolean; removeOverlays?: boolean; removeAuthorship?: boolean; enhanceQuality?: boolean } | null;
    ok?: boolean;
    failed?: boolean;
    reason?: string;
    /**
     * Qué le pasa a la foto si nadie interviene. Va aparte del motivo porque es
     * la CONSECUENCIA: «demasiado apaisada» no le dice a nadie que va a perder
     * a las personas de los bordes.
     */
    consequence?: string | null;
    orientation?: string;
    grows?: 'vertical' | 'horizontal';
    growth?: number;
    generatedFraction?: number;
    sourceWidth?: number;
    sourceHeight?: number;
    state?: string;
    analysis?: { photoType?: string; warnings?: string[]; protect?: string[] };
    verification?: { preservation: number | null; structure: number | null; colour: number | null; width: number | null; height: number | null };
    judgement?: { verdict: 'ok' | 'failed' | 'unverified'; reason: string };
}

// v4.1404 — qué le pasó a la imagen de una escena antes de animarla.
export type ImageState = 'untouched' | 'processing' | 'processed' | 'reused' | 'failed' | 'declined' | 'needs_correction';
export interface ImageGate {
    passed: boolean;
    checks: { id: string; label: string; ok: boolean; detail: string; required: boolean }[];
}
export type PipelineStageState = 'pending' | 'running' | 'waiting' | 'done' | 'warning' | 'error' | 'skipped';
export interface PipelineStage {
    id: 'config' | 'analysis' | 'adaptation' | 'validation' | 'direction' | 'animation' | 'post' | 'render';
    number: string;
    label: string;
    description: string;
    state: PipelineStageState;
    detail: string | null;
    scenes?: { sceneId: string; position: number; state: string; detail?: string | null }[];
}
export interface ImageReviewSummary {
    total: number; toReview: number; approved: number; processing: number;
    failed: number; untouched: number; reused: number; allApproved: boolean; canContinue: boolean;
    needsCorrection?: number; gatePassed?: number;
}
export interface EditRules {
    adaptFormat: boolean;
    removeOverlays: boolean;
    removeAuthorship?: boolean;
    preserveIdentity: boolean;
    enhanceQuality: boolean;
    autoOrder: boolean;
}
export interface PreflightBreakdown {
    photos: number;
    needAdaptation: number;
    refused: number;
    declined: number;
    cleanupCandidates: number;
    alreadyCompliant: number;
    scenesToAnimate: number;
    durationSec: number;
    format: string;
    resolution: { width: number; height: number; label: string };
    credits: { video: number; imageMin: number; imageMax: number; totalMin: number; totalMax: number };
    costUsd: { min: number; max: number } | null;
    costNote: string | null;
    reuseNote: string;
    /** v4.1415: techo de la regeneración progresiva según el estilo de animación. */
    regeneration?: { mode: AnimationMode; modeLabel: string; paidGenerationsMaxPerScene: number; videoCreditsWorstCase: number; note: string } | null;
}

export interface ReelScene {
    id: string;
    projectId: string;
    position: number;
    sourceIndex: number;
    sourceImageUrl: string;
    sourceMediaId: string | null;
    expandedImageUrl?: string | null;
    animationSourceUrl?: string | null;
    expansionProvider?: string | null;
    expansionReport?: ExpansionReport | null;
    expansionAttempts?: number;
    // ── La foto en la revisión (v4.1404) ──
    normalizedImageUrl?: string | null;
    imageState?: ImageState;
    imageAction?: 'expand' | 'edit' | null;
    imageNeedsReview?: boolean;
    imageApproved?: boolean;
    editInstructions?: string | null;
    imageStage?: string;
    imageStageLabel?: string | null;
    imageGatePassed?: boolean;
    candidateImageUrl?: string | null;
    style: string | null;
    styleLabel: string | null;
    transitionOut: string | null;
    transitionLabel: string | null;
    prompt: string | null;
    analysis: SceneAnalysis | null;
    note: string | null;
    durationSec: number | null;
    generatedDurationSec: number | null;
    engine: string | null;
    engineLabel: string | null;
    status: SceneStatus;
    statusLabel: string;
    statusDetail: string | null;
    attempts: number;
    videoUrl: string | null;
    posterUrl: string | null;
    width: number | null;
    height: number | null;
    bitrateKbps: number | null;
    sizeBytes: number | null;
    quality: QualityReport | null;
    fidelity: FidelityReport | null;
    frames?: FrameCheck[];
    creditsEstimated: number;
    // v4.1028 — lifecycle por escena. Todo OPCIONAL: un servidor anterior no
    // lo manda y la pantalla se comporta como antes.
    strategy?: SceneStrategy | null;
    strategyLabel?: string | null;
    promptVersion?: number | null;
    errorCode?: string | null;
    errorLabel?: string | null;
    errorKind?: SceneFailureKind | null;
    nextAttemptAt?: string | null;
    mediaId?: string | null;
    lifecycle?: SceneLifecycle | null;
    usable?: boolean;
    fallback?: boolean;
    paidGenerations?: number;
    recovery?: SceneRecoveryPlan | null;
    // v4.1415 — fidelidad visual y animación.
    qa?: VideoQa | null;
    qaHeadline?: { face: QaState; anatomy: QaState; verdict: VideoQa['verdict'] } | null;
    startStrategy?: SceneStartStrategy | null;
    preflight?: { level: 'bajo' | 'medio' | 'alto'; recommendedMode: AnimationMode | null; reasons: string[] } | null;
    cameraOnlyByDesign?: boolean;
    approvedAt?: string | null;
    animation?: SceneAnimationInfo | null;
}

// Un copy de publicación, en su versión vigente. El historial son filas con
// `isCurrent:false`: nunca se sobrescribe un texto, se inserta otra versión.
export interface ReelCopy {
    id: string;
    platform: string;
    platformLabel: string;
    locale: string;
    version: number;
    isCurrent: boolean;
    title: string | null;
    subtitle: string | null;
    hook: string | null;
    category: string | null;
    marketingGoal: string | null;
    audience: string | null;
    keywords: string[];
    description: string | null;
    cta: string | null;
    hashtags: string[];
    fullText: string | null;
    charCount: number | null;
    maxChars: number | null;
    source: 'ai' | 'manual' | 'translation' | string;
    provider: string | null;
    model: string | null;
    isFavorite: boolean;
    createdAt: string;
}

// Narración: guion + voz, versionada igual que los copies.
export interface ReelNarration {
    id: string;
    version: number;
    isCurrent: boolean;
    script: string;
    words: number | null;
    rationale: string | null;
    language: string;
    languageLabel: string;
    style: string;
    styleLabel: string;
    gender: string;
    // El rótulo lo resuelve el SERVIDOR, como `languageLabel` y `styleLabel`:
    // la ficha de la Biblioteca no carga el catálogo de voces (v4.1058).
    genderLabel?: string;
    speed: number;
    audioUrl: string | null;
    ttsProvider: string | null;
    ttsProviderLabel: string | null;
    // null = el proveedor no controla el acento. Se muestra, porque prometer
    // «acento colombiano» con un motor que no lo elige sería falso.
    accentControlled: boolean | null;
    voiceId?: string | null;
    // Con qué modelo de voz salió y, si fue un respaldo, de qué proveedor
    // venía y por qué (v4.1236).
    ttsModel?: string | null;
    fallbackFrom?: string | null;
    fallbackFromLabel?: string | null;
    fallbackReason?: string | null;
    actualSec: number | null;
    targetSec: number | null;
    driftSec: number | null;
    withinTolerance: boolean | null;
    timing: { attempts?: { attempt: number; words: number; actualSec: number; driftSec: number }[]; budget?: Record<string, number>; leadInSec?: number; stretch?: number } | null;
    source: string;
    createdAt: string;
    summary: string;
}

// ─── Estado de un motor de voz (v4.1236) ───
// Lo devuelve `GET /reels/narration/providers`: llamadas de lectura a cada
// proveedor, que no sintetizan ni consumen cuota.
export type TtsProviderState =
    | 'ok' | 'not_configured' | 'not_implemented' | 'auth' | 'quota' | 'rate_limit'
    | 'model_unsupported' | 'voice_not_found' | 'provider_down' | 'timeout' | 'network'
    | 'bad_request' | 'unknown';

export interface TtsVoiceOption {
    id: string;
    label: string;
    gender: 'female' | 'male' | 'neutral' | string;
    accent?: string | null;
    language?: string | null;
    category?: string | null;
}

export interface TtsProviderStatus {
    id: string;
    label: string;
    model: string | null;
    implemented: boolean;
    configured: boolean;
    accentControl: boolean;
    voiceChoice: boolean;
    languages: string | null;
    billing: string | null;
    note: string | null;
    isDefault: boolean;
    state: TtsProviderState;
    message: string | null;
    quota: { used: number; limit: number; remaining: number; unit: string; resetsAt: string | null; tier: string | null } | null;
    voices: TtsVoiceOption[];
    warnings: string[];
    accentNote: string | null;
    // Qué voz usa «Automática» por género (ElevenLabs: la mejor de la cuenta).
    autoVoices?: Partial<Record<'female' | 'male', { id: string; label: string; accent: string | null }>> | null;
    // El último intento REAL de sintetizar falló por cuota o credencial
    // (v4.1237): el chequeo de lectura no lo ve, el registro de consumo sí.
    lastFailure?: { code: string; at: string; message: string } | null;
    checkedAt: string;
    latencyMs: number | null;
}

/** El error de la voz tal como lo devuelve el servidor (v4.1236). */
export interface TtsFailure {
    error: string;
    code?: string;
    codeLabel?: string;
    provider?: string | null;
    providerLabel?: string | null;
    retryable?: boolean;
    fallbackError?: { provider: string; code: string; message: string } | null;
    fallback?: { provider: string; label: string } | null;
}

export interface PublicationContext {
    type: string;
    typeLabel: string;
    tone: string;
    focus: string;
    interestArea: string;
    areaLabel: string;
    areaDescription: string;
}

export interface FidelitySummary {
    checked: number;
    failed: number;
    unavailable: number;
    total: number;
    framesChecked?: number;
    averageScore: number | null;
    label: string;
}

/**
 * De qué SOLICITUD DE CONTENIDO salió un Reel (v4.1006). Nulo para los que se
 * crearon a mano desde el Estudio, que son la mayoría: el campo es ADITIVO y su
 * ausencia significa exactamente eso.
 */
export interface ReelOrigin {
    reelId: string;
    status: string;
    submissionId: string;
    campaignId: string;
    versionNumber: number;
    club?: string | null;
    senderName?: string | null;
    submissionTitle?: string | null;
    campaignName?: string | null;
    postId?: string | null;
    articleTitle?: string | null;
}

/**
 * El outro de un Reel, tal como lo devuelve `outroView` en el servidor
 * (v4.1032). Es un ESPEJO de lectura: duración, medidas y relación de aspecto
 * vienen medidas del archivo; qué transición y qué duración se admiten lo
 * decide el servidor al guardar.
 */
export interface ReelOutro {
    enabled: boolean;
    url: string;
    assetId: string | null;
    /** De qué outro del Generador salió (v4.1040). `null` cuando el clip se
     *  eligió de la Biblioteca Multimedia o se subió a mano. */
    outroId: string | null;
    source: string;
    title: string | null;
    posterUrl: string | null;
    durationSec: number | null;
    width: number | null;
    height: number | null;
    aspectRatio: string | null;
    hasAudio: boolean | null;
    audioEnabled: boolean;
    transitionType: string;
    transitionLabel: string;
    transitionSec: number;
    problems: string[];
    measuredAt: string | null;
}


/**
 * El desenlace de un REMONTAJE (v4.1050).
 *
 * No es parte de la ficha: describe la OPERACIÓN que se acaba de pedir. Viaja
 * al lado del Reel en la respuesta de «volver a montar» y de guardar el outro,
 * y es lo que la pantalla pinta — verde cuando el archivo quedó al día, rojo
 * con su motivo cuando no. Hasta v4.1049 el botón cantaba éxito pase lo que
 * pase: el servidor respondía 200 y el montaje podía haber terminado en
 * `error` con el máster anterior intacto.
 *
 * Quién DECIDE es el servidor (`remountOutcome`): acá sólo se declara la forma
 * para poder pintarla. Es OPCIONAL — un servidor anterior no lo manda y la
 * pantalla se comporta como antes.
 */
export type RemountState = 'montado' | 'en_curso' | 'bloqueado' | 'incompleto' | 'fallo' | 'sin_cambio' | 'base_lista';

export interface RemountOutcome {
    ok: boolean;
    state: RemountState;
    reason: string;
    /** `'outro'`: primer paso listo, la pantalla pide el segundo (v4.1246). */
    next?: 'outro' | null;
}

export interface Reel {
    /** Las ocho etapas con su estado (v4.1404). */
    pipeline?: PipelineStage[];
    imageReview?: {
        enabled: boolean; pending: boolean; approvedAt: string | null; approvedBy: string | null;
        skipped: string | null; summary: ImageReviewSummary;
    };
    editRules?: EditRules | null;
    editInstructions?: string | null;
    id: string;
    title: string;
    description?: string | null;
    tags?: string[];
    clubId: string | null;
    organizationName: string | null;
    userId?: string | null;
    userEmail?: string | null;
    format: string;
    formatLabel: string;
    qualityTier: string;
    qualityLabel: string;
    motionStyle: string;
    transition: string;
    musicStyle: string;
    musicStyleLabel: string | null;
    config: {
        timing?: {
            requested: number[];
            generated: number[];
            finalDurationSec: number;
            overlapTotal: number;
        };
        withMusic?: boolean;
        sourceImages?: { id: string | null; url: string }[];
    };
    engine: string;
    engineLabel: string;
    engineModel: string | null;
    direction: {
        order: number[];
        musicStyle: string;
        energy: number;
        rationale: string;
        fromModel: boolean;
    } | null;
    musicProvider: string | null;
    musicUrl: string | null;
    /** El outro del Reel (v4.1032), RESUELTO por el servidor. `null` = sin outro. */
    outro?: ReelOutro | null;
    /** Con qué outro se montó el video actual; `null` si se montó sin él. */
    outroRendered?: { src: string } | null;
    /**
     * Si el archivo publicable refleja el outro configurado (v4.1047).
     *
     * Viaja RESUELTO desde el servidor y es lo que decide el aviso de la ficha
     * y el bloqueo de «Publicar en redes sociales». NO se recalcula acá: con
     * la comparación escrita también en el navegador, la pantalla diría «al
     * día» y a Meta saldría el montaje anterior.
     */
    /**
     * El veredicto del outro respecto del ARCHIVO, resuelto por el servidor
     * (`outroSyncState`). `stale` dice que el master contradice a la
     * configuración —y de eso cuelga el bloqueo de publicar—; los cuatro
     * campos de v4.1048 dicen lo que NO es una contradicción y aun así hay que
     * contar: un outro guardado y desactivado deja el video sin cierre con las
     * dos huellas en «sin-outro», o sea `stale: false`.
     */
    outroSync?: {
        stale: boolean; reason: string | null; fix: string | null;
        /** Hay un outro guardado (con archivo), esté activo o no. */
        configured?: boolean;
        /** …y entraría al montaje: activo y sin problemas de archivo. */
        active?: boolean;
        /** El video montado que hay AHORA lleva un outro. */
        inMaster?: boolean;
        /** Guardado y apagado a propósito: por eso el video no lo lleva. */
        disabled?: boolean;
        note?: string | null;
        noteFix?: string | null;
    };
    outroOptions?: {
        transitions: { id: string; label: string; description: string; isDefault: boolean }[];
        transitionSec: { min: number; max: number; default: number };
    };
    renderProvider: string | null;
    renderProviderLabel: string | null;
    status: ReelStatus;
    statusLabel: string;
    statusDetail: string | null;
    progress: number;
    // Segundos que faltan, aproximadamente. `null` en estados terminales.
    etaSec?: number | null;
    cancellable?: boolean;
    retryable?: boolean;
    // v4.1028
    resumable?: boolean;
    scenesUsable?: number;
    scenesPending?: number;
    scenesFallback?: number;
    costSummary?: ReelCostSummary | null;
    notes: string[];
    videoUrl: string | null;
    posterUrl: string | null;
    durationSec: number | null;
    width: number | null;
    height: number | null;
    bitrateKbps: number | null;
    sizeBytes: number | null;
    hasAudio: boolean | null;
    quality: QualityReport | null;
    fidelitySummary: FidelitySummary;
    creditsEstimated: number;
    processingMs: number | null;
    mediaId: string | null;
    savedToLibraryAt?: string | null;
    createdAt: string;
    updatedAt: string;
    scenes: ReelScene[];
    copies?: ReelCopy[];
    narration?: ReelNarration | null;
    publicationType?: string;
    interestArea?: string;
    context?: PublicationContext;
    origin?: ReelOrigin | null;
}

// ─── Auditoría de consumo (v4.669) ─────────────────────────────────────────
//
// Espejo del informe que arma `usageReport` en el servidor. `costKnown: false`
// no significa «gastó cero»: significa que gastó unidades y no hay tarifa
// configurada para convertirlas a dinero. La pantalla dice esa diferencia con
// palabras en vez de pintar un «$0» que nadie sabría interpretar.
export interface ReelUsageOperation {
    operation: string;
    label: string;
    target: string | null;
    model: string | null;
    units: number;
    unit: string | null;
    credits: number;
    ms: number;
    status: 'ok' | 'error';
    detail: string | null;
    at: string;
}

export interface ReelUsageProvider {
    id: string;
    label: string;
    role: string | null;
    note: string | null;
    unitLabel: string | null;
    calls: number;
    errors: number;
    ms: number;
    credits: number;
    units: number;
    costUsd: number | null;
    costKnown: boolean;
    operations: ReelUsageOperation[];
    violations: { operation: string; label: string; scope: string; expected: string | null }[];
}

export interface ReelUsageReport {
    available: boolean;
    reason?: string;
    providers: ReelUsageProvider[];
    totals: {
        calls: number;
        errors: number;
        ms: number;
        credits: number;
        costUsd: number | null;
        costKnown: boolean;
        violations: number;
    } | null;
    contract: { id: string; label: string; role: string; note: string; allows: string[] }[];
    operations: { id: string; label: string; provider: string; scope: string }[];
    processingMs: number | null;
    // Diagnóstico del montaje. Administrativo: el comando, el código de salida
    // y la cola de stderr no se le muestran al usuario del Reel.
    render?: {
        environment: {
            ok: boolean; binary: boolean; executable: boolean; tmpWritable: boolean;
            version: string | null; error: string | null;
        };
        provider: string | null;
        diagnostics: {
            provider: string;
            message: string;
            code: string | null;
            ffmpeg: { label: string; args: string[]; exitCode: number | null; timedOut: boolean; stderrTail: string } | null;
            at: string;
        }[];
    };
}

export interface ReelOptions {
    /** Reglas de edición con IA (v4.1404). */
    editRules?: { id: keyof EditRules; label: string; description: string; default: boolean; locked: boolean }[];
    editInstructionsMaxChars?: number;
    regenOperations?: { id: string; label: string; stage: string }[];
    videoFormats?: { id: string; label: string; width: number; height: number; uses: string }[];
    formats: { id: string; label: string; isDefault: boolean; tiers: { id: string; label: string; width: number; height: number }[] }[];
    defaultFormat: string;
    defaultQualityTier: string;
    engines: { id: string; label: string; available: boolean; isDefault: boolean; fidelity: number; creditEstimate: number; note?: string }[];
    defaultEngine: string;
    motionStyles: { id: string; label: string; description: string; intensity: number }[];
    defaultMotionStyle: string;
    motionIntensities?: { id: string; label: string; description: string; isDefault: boolean }[];
    /** v4.1415: estilo de animación y política de fidelidad. */
    animationModes?: AnimationModeOption[];
    defaultAnimationMode?: AnimationMode;
    fidelityPolicy?: { autoStillFallback: boolean; ladder: { id: SceneStrategy; label: string; paid: boolean }[]; maxPaidGenerations: number; alternativeEngine?: { id: string; label: string } | null };
    animationIntensities?: AnimationIntensityOption[];
    defaultAnimationIntensity?: AnimationIntensity;
    defaultMotionIntensity?: string;
    transitions: { id: string; label: string; description: string; overlap: number }[];
    defaultTransition: string;
    musicStyles: { id: string; label: string; mood: string; bpm: number }[];
    defaultMusicStyle: string;
    musicProviders: {
        id: string; label: string; available: boolean; isDefault: boolean; note?: string;
        // 'cleared' = datos de entrenamiento licenciados. 'unclear' = no
        // divulgados o en litigio. Se muestra en el panel: para una pieza
        // institucional que se publica en YouTube, es el dato que decide.
        licensing?: 'cleared' | 'unclear' | string;
        licensingNote?: string;
        mode?: 'sync' | 'async' | string;
    }[];
    musicChain?: string[];
    render: {
        provider: string | null;
        providerLabel: string | null;
        available: boolean;
        candidates: { id: string; label: string; available: boolean; envKey: string; note?: string }[];
        unavailableReason: string | null;
    };
    expansion: {
        available: boolean;
        provider: string;
        providerLabel: string | null;
        providers: { id: string; label: string; available: boolean; isDefault: boolean; preservation: number; note?: string }[];
        photoTypes: { id: string; label: string }[];
        settings: Record<string, number | string | boolean>;
        note: string;
    };
    context?: {
        types: { id: string; label: string; tone: string; focus: string; isDefault: boolean }[];
        areas: { id: string; label: string; description: string; isDefault: boolean }[];
        defaultType: string;
        defaultArea: string;
    };
    narration?: {
        available: boolean;
        provider: string | null;
        providers: { id: string; label: string; available: boolean; accentControl: boolean; isDefault: boolean; note?: string }[];
        languages: { id: string; label: string; wordsPerSecond: number; isDefault: boolean }[];
        styles: { id: string; label: string; pace: number; isDefault: boolean }[];
        genders: { id: string; label: string }[];
        defaultLanguage: string;
        defaultStyle: string;
        toleranceSec: number;
        accentControlled: boolean | null;
        unavailableReason: string | null;
    };
    copy?: {
        platforms: { id: string; label: string; maxChars: number; sweetSpot: number; maxHashtags: number; priority: string }[];
        categories: string[];
        goals: string[];
        exportFormats: string[];
    };
    timing: {
        sceneCount: number;
        minSceneCount?: number;
        maxSceneCount?: number;
        targetTotalSec: number;
        minSceneSec: number;
        maxSceneSec: number;
    };
    // ── Presets de pieza (v4.783) ──
    //
    // Opcionales en el TIPO a propósito: la pantalla tiene que seguir
    // funcionando contra un servidor que todavía no los sirva —durante el
    // despliegue conviven las dos versiones—, y sin `?` el typecheck obligaría
    // a fingir que siempre están.
    presets?: {
        id: string;
        label: string;
        description: string;
        sceneCounts: number[];
        defaultSceneCount: number;
        totalSec: Record<number, number>;
        contextSchema: string | null;
        motionStyle: string;
        motionIntensity: string;
        transition: string;
        musicStyle: string;
        onScreenText: boolean;
        closingCard: boolean;
        requireExpansion: boolean;
        dynamicSceneCount?: boolean;
        hasNarrative: boolean;
        isDefault: boolean;
    }[];
    defaultPreset?: string;
    emergency?: {
        disasters: { id: string; label: string; magnitudeHint: string; freeText: boolean; isDefault: boolean }[];
        needs: { id: string; label: string }[];
        ctas: { id: string; label: string; isDefault: boolean }[];
        defaultDisaster: string;
        defaultCta: string;
    };
    usage: { spent: number; generations: number; limit: number | null; remaining: number | null; exceeded: boolean };
}

// Un estado terminal es en el que el Reel deja de moverse solo: o está listo, o
// hay algo que decidir. Es lo que corta el sondeo.
export const isTerminal = (status: ReelStatus): boolean =>
    status === 'ready' || status === 'needs_review' || status === 'incomplete' || status === 'error' || status === 'cancelled';

// Texto del tiempo restante. Devuelve null cuando no hay nada que esperar, para
// que la tarjeta no pinte un hueco. Nunca promete: es «aprox.» en la interfaz.
export const formatEta = (sec: number | null | undefined): string | null => {
    if (sec == null || sec <= 0) return null;
    if (sec < 60) return `${sec} s`;
    const m = Math.floor(sec / 60);
    const r = sec % 60;
    return r < 5 ? `${m} min` : `${m} min ${r} s`;
};

export const isSceneTerminal = (status: SceneStatus): boolean =>
    status === 'ready' || status === 'needs_review' || status === 'fallback_ready' || status === 'error';

// Una escena con clip que el montaje ACEPTA (v4.1028): la foto en movimiento
// sin IA cuenta, la que quedó en error no.
export const isSceneUsable = (status: SceneStatus): boolean =>
    status === 'ready' || status === 'needs_review' || status === 'fallback_ready';

// Duración de la pieza montada: la suma de los tramos menos lo que se comen los
// fundidos. Se recalcula al arrastrar el control de una escena, por eso vive
// acá y no se le pide al servidor.
export const timelineDuration = (
    scenes: { durationSec: number | null; transitionOut: string | null }[],
    overlaps: Record<string, number>
): number => {
    const total = scenes.reduce((sum, s) => sum + (s.durationSec || 0), 0);
    const lost = scenes
        .slice(0, -1)
        .reduce((sum, s) => sum + (overlaps[s.transitionOut || 'fade'] ?? 0.5), 0);
    return Number((total - lost).toFixed(2));
};

export const formatSeconds = (sec: number | null | undefined): string => {
    if (sec == null) return '—';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

export const formatBytes = (bytes: number | null | undefined): string => {
    if (!bytes) return '—';
    const mb = bytes / (1024 * 1024);
    return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(1)} MB`;
};

/**
 * Qué se le dice a alguien después de tocar el outro (v4.1048).
 *
 * ⚠️ SE DESCRIBE EL RESULTADO, NO LA ACCIÓN QUE SE PIDIÓ. Hasta v4.1047 el
 * aviso era `montando ? 'Outro integrado al video' : label`, así que DESACTIVAR
 * el outro —que vuelve a montar sin él— contestaba «Outro integrado al video»:
 * lo contrario de lo que acababa de pasar. Es la captura del reporte, con la
 * casilla «Activar outro» desmarcada y el mensaje verde al lado, y es lo que
 * hizo creer que el video llevaba un cierre que nunca tuvo.
 *
 * Los dos veredictos los da el servidor (`outroSync`): el de ANTES lo tenía la
 * ficha en pantalla y el de DESPUÉS viene en la respuesta. Comparar `inMaster`
 * entre los dos es lo que distingue «se acaba de integrar» de «ya lo llevaba y
 * sólo se ajustó algo», sin que la pantalla tenga que adivinar si hubo montaje.
 */
export const outroChangeMessage = (
    antes: { inMaster?: boolean } | null | undefined,
    despues: { inMaster?: boolean; disabled?: boolean } | null | undefined,
    label: string
): string => {
    const llevaba = Boolean(antes?.inMaster);
    const lleva = Boolean(despues?.inMaster);
    if (!llevaba && lleva) return 'Outro integrado al video';
    if (llevaba && !lleva) return 'El video se volvió a montar sin el outro';
    // Ni se integró ni se quitó. Si quedó apagado hay que decirlo: es el
    // estado en el que la ficha muestra un outro y el archivo no lo lleva, y
    // callarlo es exactamente cómo se llega al reporte.
    if (!lleva && despues?.disabled) return 'El outro quedó DESACTIVADO: el video no lo lleva';
    return label;
};
