// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — especificación compartida
// v4.663.0
//
// Única fuente de verdad de: formatos y resoluciones, motores de video,
// estilos de animación, transiciones, estilos musicales, reparto de la duración
// entre escenas y construcción de los prompts. Su espejo mínimo en el navegador
// es `src/lib/reelSpec.ts`; el servidor valida siempre, aunque el navegador ya
// lo haya hecho.
//
// QUÉ CAMBIA RESPECTO DEL MÓDULO ANTERIOR
//
// El Creador de Video mandaba las tres imágenes juntas a UNA sola llamada de
// `kling-2.6/image-to-video`, que recibe UNA imagen. Nunca hubo tres clips.
// Acá cada imagen es una ESCENA independiente con su propia tarea, su propia
// duración y su propio prompt, y el montaje es un paso aparte.
//
// REGLA DURABLE HEREDADA (Generador de Publicaciones y de Outros): el archivo
// que devuelve un modelo NO se postprocesa. No se recorta para llegar a un
// formato, no se recomprime, no se le pega nada encima. Lo que el motor entrega
// es lo que se guarda.
//
// El MONTAJE no es una excepción a esa regla, es otra cosa: unir tres clips con
// fundidos y una pista musical es una operación de edición declarada de
// antemano, no un retoque del output. Se hace en un proveedor de render
// alojado (ver `reelRenderProviders.js`) porque esta infraestructura corre en
// Vercel sin ffmpeg. Lo que sigue prohibido es tocar el CONTENIDO de cada clip.
// ════════════════════════════════════════════════════════════════════

// ─── Formatos y resoluciones ───────────────────────────────────────────────
//
// `master` es el objetivo del archivo final. `tiers` son las calidades que se
// pueden pedir al render cuando el proveedor las soporta. Full HD es el piso,
// nunca menos: es lo que exige el pedido del cliente y lo que las redes
// verticales recomprimen sin destruir.
import { createHash } from 'crypto';
import { getModelCapabilities, snapDuration } from './videoModelCapabilities.js';

export const REEL_FORMATS = {
    '9:16': {
        id: '9:16',
        label: 'Vertical · Reels, TikTok y Shorts',
        master: { width: 1080, height: 1920 },
        minWidth: 1080,
        minHeight: 1920,
        isDefault: true,
        tiers: {
            fullhd: { id: 'fullhd', label: 'Full HD · 1080×1920', width: 1080, height: 1920 },
            '2k':   { id: '2k',     label: '2K · 1440×2560',      width: 1440, height: 2560 },
            '4k':   { id: '4k',     label: '4K · 2160×3840',      width: 2160, height: 3840 }
        }
    },
    '1:1': {
        id: '1:1', label: 'Cuadrado · Feed',
        master: { width: 1080, height: 1080 }, minWidth: 1080, minHeight: 1080,
        tiers: {
            fullhd: { id: 'fullhd', label: 'Full HD · 1080×1080', width: 1080, height: 1080 },
            '2k':   { id: '2k',     label: '2K · 1440×1440',      width: 1440, height: 1440 },
            '4k':   { id: '4k',     label: '4K · 2160×2160',      width: 2160, height: 2160 }
        }
    },
    '4:5': {
        id: '4:5', label: 'Vertical corto · Feed',
        master: { width: 1080, height: 1350 }, minWidth: 1080, minHeight: 1350,
        tiers: {
            fullhd: { id: 'fullhd', label: 'Full HD · 1080×1350', width: 1080, height: 1350 },
            '2k':   { id: '2k',     label: '2K · 1440×1800',      width: 1440, height: 1800 },
            '4k':   { id: '4k',     label: '4K · 2160×2700',      width: 2160, height: 2700 }
        }
    },
    '16:9': {
        id: '16:9', label: 'Horizontal · YouTube y web',
        master: { width: 1920, height: 1080 }, minWidth: 1920, minHeight: 1080,
        tiers: {
            fullhd: { id: 'fullhd', label: 'Full HD · 1920×1080', width: 1920, height: 1080 },
            '2k':   { id: '2k',     label: '2K · 2560×1440',      width: 2560, height: 1440 },
            '4k':   { id: '4k',     label: '4K · 3840×2160',      width: 3840, height: 2160 }
        }
    }
};
export const DEFAULT_FORMAT = '9:16';
export const DEFAULT_QUALITY_TIER = 'fullhd';

export const resolveTier = (format, tier) => {
    const spec = REEL_FORMATS[format] || REEL_FORMATS[DEFAULT_FORMAT];
    return spec.tiers[tier] || spec.tiers[DEFAULT_QUALITY_TIER];
};

// ─── Presupuesto de duración ───────────────────────────────────────────────
//
// Los límites por escena existen porque un motor image-to-video pierde
// estabilidad temporal cuanto más largo es el clip: por debajo de 4 s no da
// tiempo a leer la escena, y por encima de 6 s la deriva del modelo empieza a
// notarse en rostros y textos.
//
// `SCENE_COUNT` y `TARGET_TOTAL_SEC` son el DEFAULT, no el límite (v4.783).
// Hasta v4.782 eran la única cantidad posible y se comparaban con `!==` en
// quince sitios, así que agregar una pieza de cuatro o cinco fotos significaba
// un `if` por sitio. Quién decide cuántas escenas y cuánto duran es el PRESET
// (`reelPresets.js`), que las recibe como parámetros — `distributeDurations` ya
// aceptaba `count` y `totalSec`, sólo estaba llamada con constantes.
//
// Se conservan exportados porque son el valor de respaldo de las funciones que
// reciben `scenesTotal` opcional (`computeProgress`, `estimateRemainingSec`) y
// porque `estandar` sigue siendo exactamente esto.
export const SCENE_COUNT = 3;
export const TARGET_TOTAL_SEC = 15;
export const MIN_SCENE_SEC = 4;
export const MAX_SCENE_SEC = 6;
export const DEFAULT_SCENE_SEC = 5;

// Solapamiento de las transiciones. Cada fundido consume tiempo de las DOS
// escenas que une, así que la suma de los clips es mayor que el Reel final:
// tres clips de 5 s con dos fundidos de 0.5 s dan 14 s de pieza, no 15.
// `distributeDurations` lo compensa para que el resultado caiga en los 15 s.
export const TRANSITION_OVERLAP_SEC = 0.5;

// ─── Motores de video ──────────────────────────────────────────────────────
//
// Registro desacoplado, mismo criterio que el de Outros y el del Generador de
// Publicaciones: agregar un motor es una entrada acá más su `model`, sin tocar
// la lógica del módulo. El id del modelo es configurable por variable de
// entorno porque las pasarelas los renombran: si el default deja de existir se
// corrige el entorno y no se despliega.
//
// `provider` dice por qué servicio se despacha. Hoy sólo `kie` está
// implementado (es la pasarela que ya usa la plataforma y da acceso a Kling,
// Veo, Seedance y otros con el mismo endpoint). Los motores con `provider`
// distinto quedan declarados y `available:false` hasta que exista su adaptador,
// y la UI los muestra como "Próximamente" — igual que los placeholders del
// Generador de Publicaciones.
//
// `fidelity` es la nota de conservación de la imagen de origen, de 1 a 5. Es lo
// que decide el default: para una pieza institucional con logotipos y productos
// importa más no redibujar la marca que tener el movimiento más vistoso.
export const VIDEO_ENGINES = {
    kling26: {
        id: 'kling26',
        label: 'Kling 2.6 — máxima fidelidad a la imagen',
        provider: 'kie',
        model: process.env.REEL_MODEL_KLING26 || 'kling-2.6/image-to-video',
        // Las duraciones salen del catálogo de capacidades (v4.1030): UNA fuente.
        durations: getModelCapabilities(process.env.REEL_MODEL_KLING26 || 'kling-2.6/image-to-video').durations,
        resolutions: ['1080p'],
        nativeAudio: true,
        fidelity: 5,
        creditEstimate: Number(process.env.REEL_CREDITS_KLING26) || 20,
        available: true,
        isDefault: true,
        priority: 1,
        // Respaldo de PROVEEDOR (v4.1030): mismo contrato de input que Kling
        // 2.6 ({ prompt, image_urls, duration, sound }), ya verificado en
        // producción. Sólo se usa tras un rechazo DEFINITIVO del proveedor
        // (no por una nota de fidelidad), y sólo si REEL_FALLBACK_ENGINE lo
        // permite.
        fallbackEngine: 'kling21',
        note: 'Conserva la composición y la marca mejor que ningún otro. Clips de 5 s exactos.'
    },
    // v4.1418: el id de KIE es `kling/v2-1-pro` (docs.kie.ai/market/kling/v2-1-pro),
    // con `image_url` singular, `negative_prompt` y `cfg_scale`. Hasta acá se
    // pedía `kling-2.1/image-to-video` con la forma de 2.6: como respaldo del
    // proveedor fallaba sin remedio.
    kling21: {
        id: 'kling21',
        label: 'Kling 2.1 Pro — movimiento amplio',
        provider: 'kie',
        model: process.env.REEL_MODEL_KLING21 || 'kling/v2-1-pro',
        // Las duraciones salen del catálogo de capacidades (v4.1030): UNA fuente.
        durations: getModelCapabilities(process.env.REEL_MODEL_KLING21 || 'kling/v2-1-pro').durations,
        resolutions: ['1080p'],
        nativeAudio: false,
        fidelity: 4,
        creditEstimate: Number(process.env.REEL_CREDITS_KLING21) || 14,
        available: true,
        priority: 2,
        note: 'Más movimiento de cámara, algo menos de fidelidad. Útil en paisaje y ambiente.'
    },
    // ── Kling 2.5 Turbo Pro (v4.1418): el modelo ALTERNATIVO ──
    //
    // Auditado contra docs.kie.ai/market/kling/v25-turbo-image-to-video-pro:
    // `prompt` ≤ 2500, `image_url`, `duration` 5|10, `negative_prompt` ≤ 2496 y
    // `cfg_scale` 0–1. Es el único integrado con prompt negativo de verdad y
    // control de adherencia: el «modelo alternativo» de la regeneración
    // (`REEL_ALT_ENGINE`, de fábrica `kling25`). El costo es ESTIMADO hasta
    // medirlo en la cuenta (`REEL_CREDITS_KLING25`).
    kling25: {
        id: 'kling25',
        label: 'Kling 2.5 Turbo Pro — prompt negativo y control de adherencia',
        provider: 'kie',
        model: process.env.REEL_MODEL_KLING25 || 'kling/v2-5-turbo-image-to-video-pro',
        durations: getModelCapabilities(process.env.REEL_MODEL_KLING25 || 'kling/v2-5-turbo-image-to-video-pro').durations,
        resolutions: ['1080p'],
        nativeAudio: false,
        fidelity: 5,
        creditEstimate: Number(process.env.REEL_CREDITS_KLING25) || 20,
        available: true,
        priority: 3,
        note: 'Admite prompt negativo y control de adherencia al prompt. Clips de 5 o 10 s, sin audio nativo.'
    },
    seedance: {
        id: 'seedance',
        label: 'Seedance 1.0 Pro — cinematográfico',
        provider: 'kie',
        model: process.env.REEL_MODEL_SEEDANCE || 'bytedance/seedance-v1-pro-i2v',
        // Las duraciones salen del catálogo de capacidades (v4.1030): UNA fuente.
        durations: getModelCapabilities(process.env.REEL_MODEL_SEEDANCE || 'bytedance/seedance-v1-pro-i2v').durations,
        resolutions: ['1080p'],
        nativeAudio: false,
        fidelity: 4,
        creditEstimate: 18,
        available: true,
        note: 'Movimiento de cámara con profundidad de campo marcada.'
    },
    veo3: {
        id: 'veo3',
        label: 'Google Veo 3 — audio nativo',
        provider: 'kie',
        model: process.env.REEL_MODEL_VEO3 || 'google/veo-3-fast-image-to-video',
        // Las duraciones salen del catálogo de capacidades (v4.1030): UNA fuente.
        durations: getModelCapabilities(process.env.REEL_MODEL_VEO3 || 'google/veo-3-fast-image-to-video').durations,
        resolutions: ['1080p'],
        nativeAudio: true,
        fidelity: 4,
        creditEstimate: 60,
        // Se habilita por entorno: el id del modelo de Veo a través de la
        // pasarela cambió más de una vez y una ruta equivocada ya rompió el
        // Generador de Outros en v4.645. Se enciende cuando está verificado.
        available: process.env.REEL_ENGINE_VEO3_ENABLED === 'true',
        note: 'Clips de 8 s con audio generado. Verificar el id del modelo antes de habilitarlo.'
    },
    runway_gen4: {
        id: 'runway_gen4',
        label: 'Runway Gen-4',
        provider: 'runway',
        model: process.env.REEL_MODEL_RUNWAY || 'gen4_turbo',
        durations: [5, 10],
        resolutions: ['1080p'],
        nativeAudio: false,
        fidelity: 5,
        creditEstimate: 25,
        available: false,
        note: 'Próximamente — requiere adaptador propio de Runway.'
    },
    luma_ray2: {
        id: 'luma_ray2',
        label: 'Luma Ray 2',
        provider: 'luma',
        model: process.env.REEL_MODEL_LUMA || 'ray-2',
        durations: [5, 9],
        resolutions: ['1080p', '4k'],
        nativeAudio: false,
        fidelity: 4,
        creditEstimate: 22,
        available: false,
        note: 'Próximamente — requiere adaptador propio de Luma.'
    },
    minimax: {
        id: 'minimax',
        label: 'MiniMax Hailuo',
        provider: 'kie',
        model: process.env.REEL_MODEL_MINIMAX || 'minimax/hailuo-02-i2v',
        // Las duraciones salen del catálogo de capacidades (v4.1030): UNA fuente.
        durations: getModelCapabilities(process.env.REEL_MODEL_MINIMAX || 'minimax/hailuo-02-i2v').durations,
        resolutions: ['1080p'],
        nativeAudio: false,
        fidelity: 4,
        creditEstimate: 16,
        available: process.env.REEL_ENGINE_MINIMAX_ENABLED === 'true',
        note: 'Movimiento humano expresivo. Verificar el id del modelo antes de habilitarlo.'
    }
};

// El motor principal lo elige el administrador por entorno. Sin esa variable
// manda el que declara `isDefault`, que es el de mayor fidelidad.
export const DEFAULT_ENGINE =
    (process.env.REEL_DEFAULT_ENGINE && VIDEO_ENGINES[process.env.REEL_DEFAULT_ENGINE]?.available)
        ? process.env.REEL_DEFAULT_ENGINE
        : (Object.values(VIDEO_ENGINES).find(e => e.isDefault && e.available)?.id
            || Object.values(VIDEO_ENGINES).find(e => e.available)?.id
            || 'kling26');

export const isEngineAvailable = (engineId) => {
    const engine = VIDEO_ENGINES[engineId];
    if (!engine || !engine.available) return false;
    if (engine.provider === 'kie') return Boolean(process.env.KIE_API_KEY);
    return false; // proveedores sin adaptador todavía
};

// ─── Respaldo de proveedor y duración pedida (v4.1030) ─────────────────────
//
// `REEL_FALLBACK_ENGINE` manda si está y es un motor disponible; `off` lo
// apaga; sin la variable, el que declara cada motor (`fallbackEngine`). Nunca
// el mismo motor que acaba de fallar, y nunca uno que no tenga credencial.
export const resolveFallbackEngine = (engineId) => {
    const env = String(process.env.REEL_FALLBACK_ENGINE || '').trim();
    if (env.toLowerCase() === 'off') return null;
    const candidate = env || VIDEO_ENGINES[engineId]?.fallbackEngine || null;
    if (!candidate || candidate === engineId || !isEngineAvailable(candidate)) return null;
    return VIDEO_ENGINES[candidate];
};

// ─── El LEDGER de generaciones (v4.1030) ───────────────────────────────────
//
// Lee los eventos `dispatch` del ciclo de vida de cada escena y los clasifica
// por el evento que los precedió: la primera generación, un reintento
// automático de la escalera, una reanudación técnica, una regeneración pedida
// a mano o un cambio al motor de respaldo. Es lo que permite decir
// «5 iniciales = 100 · 1 reintento automático = 20 · total lanzado = 120» en
// vez de un solo número que no explica nada.
//
// PURO: recibe las filas y devuelve el desglose. `actualCredits` es null a
// propósito — KIE no devuelve el costo de una tarea— y `estimatedInitial` es
// lo que se dijo ANTES de generar (una generación por escena con su tarifa).
export const GENERATION_KINDS = {
    initial:          { label: 'Generaciones iniciales' },
    auto_retry:       { label: 'Reintentos automáticos' },
    resume:           { label: 'Reanudaciones tras fallo técnico' },
    manual_retry:     { label: 'Reintentos pedidos a mano' },
    manual_regenerate:{ label: 'Regeneraciones pedidas a mano' },
    fallback_engine:  { label: 'Generaciones en el motor de respaldo' },
    retry:            { label: 'Otros reintentos' }
};

const kindOfDispatch = (events, index) => {
    const prior = events.slice(0, index);
    const previousDispatch = [...prior].reverse().find(e => e.type === 'dispatch');
    const current = events[index];
    if (previousDispatch && previousDispatch.engine && current.engine && previousDispatch.engine !== current.engine) return 'fallback_engine';
    if (!previousDispatch) return 'initial';
    const last = prior[prior.length - 1];
    if (last?.type === 'relaunch') return last.auto ? 'auto_retry' : 'manual_retry';
    if (last?.type === 'manual_regenerate') return 'manual_regenerate';
    if (last?.type === 'resume' || last?.type === 'resume_technical') return 'resume';
    return 'retry';
};

export const summarizeGenerationLedger = (scenes = []) => {
    const byKind = {};
    let launchedCount = 0, launchedCredits = 0, estimatedInitial = 0;
    const unpaid = { transient: 0, rejected: 0, invalid: 0 };
    const perScene = [];

    for (const scene of Array.isArray(scenes) ? scenes : []) {
        const events = Array.isArray(scene.lifecycle?.events) ? scene.lifecycle.events : [];
        // El estimado INICIAL es con el motor con el que se lanzó la primera
        // generación: si después cayó al respaldo, la fila tiene otro motor y
        // otra tarifa, y eso ya no es lo que se dijo antes de generar.
        const firstEngineId = events.find(e => e.type === 'dispatch')?.engine || scene.engine;
        const engine = VIDEO_ENGINES[firstEngineId] || null;
        const perGen = Number(engine?.creditEstimate) || 0;
        // Una escena resuelta sin motor no estima nada (cuesta cero).
        if (firstEngineId !== 'still_motion') estimatedInitial += perGen;
        const rows = [];
        events.forEach((e, i) => {
            if (e.type === 'dispatch') {
                const kind = kindOfDispatch(events, i);
                const credits = Number(e.credits) || 0;
                byKind[kind] = byKind[kind] || { count: 0, credits: 0 };
                byKind[kind].count += 1; byKind[kind].credits += credits;
                launchedCount += 1; launchedCredits += credits;
                rows.push({ kind, credits, taskId: e.taskId || null, engine: e.engine || null, strategy: e.strategy || null, at: e.at || null });
            } else if (e.type === 'transient') unpaid.transient += 1;
            else if (e.type === 'provider_failure') {
                if (e.code === 'invalid_request') unpaid.invalid += 1; else unpaid.rejected += 1;
            }
        });
        perScene.push({ sceneId: scene.id, position: scene.position, engine: scene.engine || null, generations: rows, creditsEstimated: Number(scene.creditsEstimated) || 0 });
    }

    const lines = Object.entries(byKind).map(([kind, v]) => ({
        kind, label: GENERATION_KINDS[kind]?.label || kind, count: v.count, credits: v.credits
    }));
    return {
        estimatedInitial,
        launched: { count: launchedCount, credits: launchedCredits },
        lines,
        unpaid,
        actualCredits: null,
        perScene,
        note: 'El estimado inicial es una generación por escena. Lo lanzado suma cada reintento y regeneración. El costo REAL no lo devuelve el proveedor: revisarlo en el panel de KIE.'
    };
};

// La duración que se PIDE al motor sale de la duración de MONTAJE de la
// escena (`durationSec`, 4-6 s), ajustada a lo que el motor entrega. Nunca de
// la duración MEDIDA del clip anterior (`generatedDurationSec`, p. ej. 5.04),
// que es lo que mandó «5.04» a Kling en v4.1029.
export const engineRequestDuration = (engineOrModel, wantSec) => {
    const engine = typeof engineOrModel === 'string' ? (VIDEO_ENGINES[engineOrModel] || null) : engineOrModel;
    const durations = engine?.durations?.length ? engine.durations : getModelCapabilities(engine?.model || engineOrModel).durations;
    return snapDuration(Number(wantSec) || MIN_SCENE_SEC, durations);
};

// ─── Estilos de animación ──────────────────────────────────────────────────
//
// Los descriptores van en inglés porque son la entrada del modelo; las
// etiquetas en español porque son lo que ve el usuario. Mismo criterio que
// OUTRO_STYLES.
//
// `camera` describe el movimiento y `intensity` cuánto se permite (0-1). A
// diferencia del Generador de Outros —donde la cámara está fija por criterio de
// dirección de arte del Distrito— acá SÍ se mueve: el pedido es explícito
// (dolly, orbit, slider, push in, pull out, paneo). La contención va por otro
// lado: `preserve`, que es lo que se le dice al modelo que no puede cambiar, y
// se refuerza cuando el análisis detecta marca, texto o producto.
// ── La CÁMARA está fija; lo que se mueve es la ESCENA (v4.674) ──
//
// Hasta v4.673 cada estilo pedía un desplazamiento de cámara —dolly, push-in,
// orbit, slider— y eso es exactamente lo que el módulo NO debe hacer: el
// movimiento de cámara sustituía a la animación en vez de acompañarla, y el
// resultado se veía como una foto con paneo.
//
// Ahora `camera` describe una cámara quieta en todos los estilos, y lo que
// distingue a uno de otro es el CARÁCTER de la vida dentro del cuadro: qué se
// mueve, con cuánta amplitud y a qué ritmo. `motion` es esa descripción.
//
// `intensity` deja de ser «cuánto se mueve la cámara» y pasa a ser «cuánta
// actividad hay en la escena».
export const MOTION_STYLES = {
    cinematografico: {
        label: 'Cinematográfico',
        description: 'Luz suave y ritmo pausado. La escena respira despacio.',
        camera: 'The camera is locked off on a tripod: the framing does not move at all',
        motion: 'the movement is unhurried — slow breaths, unhurried glances, gestures that take their time',
        intensity: 0.5,
        pacing: 'unhurried and deliberate'
    },
    documental: {
        label: 'Documental',
        description: 'Registro real: la gente sigue a lo suyo, la cámara observa.',
        camera: 'The camera is locked off and observes without moving',
        motion: 'everyone simply carries on with what they were doing, unaware of being filmed',
        intensity: 0.55,
        pacing: 'natural and observational',
        isDefault: true
    },
    publicitario: {
        label: 'Publicitario',
        description: 'El motivo principal cobra vida y el resto lo acompaña.',
        camera: 'The camera is locked off; the framing stays exactly as photographed',
        motion: 'the main subject is the one that comes alive most clearly, while the rest of the scene moves more quietly behind',
        intensity: 0.6,
        pacing: 'assured and clear'
    },
    conversacion: {
        label: 'Conversación',
        description: 'Las personas se miran, asienten y hablan entre ellas.',
        camera: 'The camera is locked off and does not move',
        motion: 'the people talk quietly among themselves: heads turn towards one another, they nod, they answer, small laughs pass between them',
        intensity: 0.7,
        pacing: 'social and warm'
    },
    ceremonial: {
        label: 'Ceremonial',
        description: 'Actos y entregas: gestos contenidos y atención al centro.',
        camera: 'The camera is locked off, framing the moment as it was photographed',
        motion: 'the movement is composed and attentive — measured gestures, glances towards what is being presented, quiet acknowledgement between the people',
        intensity: 0.45,
        pacing: 'formal and composed'
    },
    intimo: {
        label: 'Íntimo',
        description: 'Cercanía: gestos pequeños, miradas, atención a una persona.',
        camera: 'The camera is locked off and stays close, exactly as framed',
        motion: 'the movement is small and human — a soft blink, a breath, a hand that shifts, an unhurried look',
        intensity: 0.35,
        pacing: 'close and human'
    },
    energico: {
        label: 'Enérgico',
        description: 'Actividad viva: varias personas moviéndose a la vez.',
        camera: 'The camera is locked off while the scene stays busy in front of it',
        motion: 'several people are active at once, each doing their own thing, hands and bodies busy with the task',
        intensity: 0.8,
        pacing: 'lively and busy'
    },
    sereno: {
        label: 'Sereno',
        description: 'Casi quieto. Sólo respiración y el aire del lugar.',
        camera: 'The camera is locked off completely',
        motion: 'almost nothing moves beyond breathing, a blink, and the air stirring fabric and hair',
        intensity: 0.2,
        pacing: 'still and quiet'
    },
    // ── Sin IA (v4.672) ──
    //
    // No va a ningún motor generativo: la fotografía se anima con un
    // desplazamiento lento de la ventana de encuadre (`renderStillMotion`). Los
    // píxeles son los de la foto, así que rostros, manos, insignias y textos son
    // los originales, no una reinterpretación.
    //
    // Es el estilo indicado para una foto de grupo institucional, que es donde
    // más se nota que un modelo redibuja las caras. Cuesta cero créditos y
    // segundos en vez de minutos.
    fotografico: {
        label: 'Fotográfico — sin IA, identidad garantizada',
        description: 'La fotografía se mueve, no se regenera. Rostros, insignias y textos quedan intactos.',
        camera: null,
        intensity: 0.15,
        pacing: 'still and documentary',
        // Marca que esta escena NO se despacha a un motor de video.
        engineless: true,
        drift: 'up'
    }
};
// Documental por defecto (v4.672): «cinematográfico» empujaba al motor hacia su
// propia idea de cine —luz dramática, destellos, partículas— y eso llegó a
// aparecer en piezas del Distrito. El registro institucional es el documental.
export const DEFAULT_MOTION_STYLE = 'documental';

// Estilos que se resuelven sin llamar a un motor generativo.
export const isEngineless = (styleId) => Boolean(MOTION_STYLES[styleId]?.engineless);

// `auto` deja que el director elija el estilo por escena a partir del análisis.
// Es el default de la UI: el pedido es que el usuario sólo elija tres fotos.
export const AUTO_MOTION_STYLE = 'auto';

// ─── Transiciones ──────────────────────────────────────────────────────────
//
// Sólo transiciones que un montaje profesional usaría. No hay estrellas,
// persianas ni giros de cubo a propósito: el pedido excluye explícitamente los
// efectos exagerados.
//
// `provider` es el nombre que entiende la capa de render; cada adaptador lo
// traduce al suyo. `overlap` es cuánto se solapan las dos escenas.
export const TRANSITIONS = {
    fade: {
        label: 'Fundido suave',
        description: 'Disolvencia limpia entre escenas. La más neutra y la más segura.',
        provider: 'fade', overlap: 0.5, isDefault: true
    },
    dissolve: {
        label: 'Disolvencia larga',
        description: 'Fundido extendido: las dos escenas conviven un instante.',
        provider: 'dissolve', overlap: 0.8
    },
    slide: {
        label: 'Desplazamiento',
        description: 'Una escena empuja a la otra con movimiento continuo.',
        provider: 'slideLeft', overlap: 0.5
    },
    blur: {
        label: 'Desenfoque',
        description: 'La escena pierde foco y la siguiente lo recupera.',
        provider: 'blur', overlap: 0.6
    },
    zoom: {
        label: 'Acercamiento',
        description: 'Continuidad por escala: la salida se acerca y la entrada retrocede.',
        provider: 'zoom', overlap: 0.55
    },
    cut: {
        label: 'Corte directo',
        description: 'Sin transición. Sólo cuando el ritmo lo pide.',
        provider: 'none', overlap: 0
    }
};
export const DEFAULT_TRANSITION = 'fade';
export const AUTO_TRANSITION = 'auto';

// ─── Música ────────────────────────────────────────────────────────────────
//
// El estilo lo elige el director a partir de lo que detecta en las fotos. El
// usuario puede reemplazarlo después desde la previsualización.
//
// `prompt` es lo que se le manda al modelo generativo de música; `mood` viaja
// también a la biblioteca licenciada cuando esa es la fuente.
export const MUSIC_STYLES = {
    institucional: {
        label: 'Institucional',
        prompt: 'warm corporate instrumental, soft piano and strings, hopeful and dignified, no vocals',
        mood: 'hopeful', bpm: 90
    },
    inspirador: {
        label: 'Inspirador',
        prompt: 'uplifting cinematic instrumental, rising strings and light percussion, emotional build, no vocals',
        mood: 'uplifting', bpm: 100
    },
    energico: {
        label: 'Enérgico',
        prompt: 'upbeat modern instrumental, driving drums and bright synths, confident and current, no vocals',
        mood: 'energetic', bpm: 124
    },
    calido: {
        label: 'Cálido',
        prompt: 'warm acoustic instrumental, soft guitar and gentle percussion, homely and close, no vocals',
        mood: 'warm', bpm: 84
    },
    elegante: {
        label: 'Elegante',
        prompt: 'refined minimal instrumental, sparse piano and subtle pads, premium and unhurried, no vocals',
        mood: 'refined', bpm: 76
    },
    gastronomico: {
        label: 'Gastronómico',
        prompt: 'playful light instrumental, marimba and soft claps, appetising and fresh, no vocals',
        mood: 'playful', bpm: 110
    },
    deportivo: {
        label: 'Deportivo',
        prompt: 'high-energy instrumental, punchy drums and bold bass, athletic and determined, no vocals',
        mood: 'driving', bpm: 132
    },
    natural: {
        label: 'Natural',
        prompt: 'ambient organic instrumental, airy pads and soft textures, open and calm, no vocals',
        mood: 'calm', bpm: 70
    },
    ceremonial: {
        label: 'Ceremonial',
        prompt: 'solemn orchestral instrumental, sustained strings and restrained brass, dignified, no vocals',
        mood: 'solemn', bpm: 72
    }
};
export const DEFAULT_MUSIC_STYLE = 'institucional';
export const AUTO_MUSIC_STYLE = 'auto';

// Cuánto suena la música bajo el video. Es una decisión de mezcla del montaje,
// no un retoque del clip.
export const MUSIC_VOLUME_DEFAULT = 0.85;
// Cola de entrada y salida de la música, en segundos.
export const MUSIC_FADE_SEC = 1.0;

// ─── Estados del proyecto ──────────────────────────────────────────────────
//
// Son las etapas que muestra la barra de progreso, en orden. `weight` es la
// fracción de la barra que ocupa cada una — reparto medido sobre lo que tarda
// de verdad: generar los tres clips es la mayor parte del tiempo.
export const REEL_STATUSES = {
    draft:       { label: 'Borrador',              terminal: false, weight: 0,    order: 0 },
    // El Reel existe en la Biblioteca desde este estado, antes de que se haya
    // llamado a ningún proveedor. Es lo que permite que la tarjeta aparezca en
    // el instante en que se pulsa «Renderizar», y no 20 s después.
    queued:      { label: 'En cola',               terminal: false, weight: 0.02, order: 1 },
    analyzing:   { label: 'Analizando imágenes',   terminal: false, weight: 0.06, order: 2 },
    directing:   { label: 'Construyendo narrativa', terminal: false, weight: 0.04, order: 3 },
    // Adaptación del lienzo al formato del Reel. Sólo actúa sobre las fotos que
    // no vienen ya en la proporción pedida; con las tres verticales, la etapa
    // se atraviesa sin gastar nada.
    expanding:   { label: 'Adaptando imágenes',    terminal: false, weight: 0.14, order: 4 },
    // ── Revisión de las fotografías procesadas (v4.1404) ──
    //
    // La compuerta ANTES de los créditos de video: el Reel se detiene hasta
    // que una persona compare cada foto original con su versión adaptada o
    // limpia y la apruebe. NO es terminal —se puede cancelar y aparece en «en
    // curso»— pero `awaitsUser` lo saca del barrido del cron: no hay nada que
    // sondear, y como su `updatedAt` no se mueve ocuparía para siempre los
    // primeros puestos de un barrido ordenado por antigüedad.
    reviewing_images: { label: 'Revisión de fotografías', terminal: false, awaitsUser: true, weight: 0, order: 4.5 },
    generating:  { label: 'Animando las fotos',    terminal: false, weight: 0.40, order: 5 },
    scoring:     { label: 'Componiendo la banda sonora', terminal: false, weight: 0.09, order: 6 },
    assembling:  { label: 'Uniendo las escenas',   terminal: false, weight: 0.18, order: 7 },
    validating:  { label: 'Codificando el video',  terminal: false, weight: 0.07, order: 8 },
    ready:       { label: 'Reel listo',            terminal: true,  weight: 0,    order: 9 },
    needs_review:{ label: 'Requiere revisión',     terminal: true,  weight: 0,    order: 9 },
    error:       { label: 'No se pudo completar',  terminal: true,  weight: 0,    order: 9 },
    // ── Incompleto (v4.1028): hay escenas listas y hay escenas pendientes ──
    //
    // Es TERMINAL para el barrido —no hay tarea en vuelo que sondear— y NO es
    // `error`: las escenas que salieron bien están guardadas y no se vuelven a
    // generar; lo que falta se continúa con «Continuar N escenas pendientes»
    // (`resumeReel`), que sólo toca las que no tienen clip. Hasta v4.1027 un
    // proyecto con 3 escenas buenas y 2 rotas caía en `error`, el estado se
    // leía como «se perdió todo» y el único camino ofrecido regeneraba a
    // ciegas. `resumable` es lo que lee la ficha para ofrecer el botón.
    incomplete:  { label: 'Incompleto — escenas pendientes', terminal: true, weight: 0, order: 9, resumable: true },
    // Cancelado por el usuario. Terminal, pero distinto de `error`: no hubo un
    // fallo que reintentar, y la ficha conserva sus fotos y su configuración.
    cancelled:   { label: 'Cancelado',             terminal: true,  weight: 0,    order: 9 }
};
/** Desde qué estados se puede CONTINUAR un Reel sin regenerar lo que ya está. */
export const RESUMABLE_REEL_STATUSES = ['incomplete', 'error', 'cancelled'];
export const isResumableReelStatus = (status) => RESUMABLE_REEL_STATUSES.includes(status);

// ─── Tiempo restante estimado ──────────────────────────────────────────────
//
// Segundos que suele tardar cada etapa, medidos sobre el caso real (tres fotos,
// Kling 2.6, montaje local). Es una ESTIMACIÓN y así se nombra en la interfaz:
// depende de la cola del proveedor, que no controlamos y que varía por hora.
//
// No se calcula a partir del histórico del club porque con tres o cuatro Reels
// generados la media diría más del azar que del proceso. Cuando haya volumen
// suficiente valdrá la pena; hoy sería precisión fingida.
export const STAGE_ETA_SEC = {
    queued: 20,
    analyzing: 18,
    directing: 8,
    expanding: 55,
    generating: 150,
    scoring: 25,
    assembling: 20,
    validating: 10
};

/**
 * Segundos que faltan, aproximadamente, para que el Reel esté listo.
 *
 * Sumar las etapas que quedan es lo único honesto que se puede hacer sin saber
 * la cola del proveedor. Dentro de una etapa por escena se descuenta la parte
 * ya cumplida, para que la cifra baje mientras los clips van llegando.
 *
 * Devuelve `null` en los estados terminales: ahí no queda nada que esperar y
 * mostrar un «0 s» sería ruido.
 */
export const estimateRemainingSec = (status, { scenesReady = 0, scenesTotal = SCENE_COUNT } = {}) => {
    const current = REEL_STATUSES[status];
    if (!current || current.terminal) return null;
    // Esperando a una persona (v4.1416): no hay tiempo que estimar. Mostrar
    // «aprox. 3 min» sobre un Reel que espera la aprobación de sus fotos hacía
    // creer que seguía procesando y que se había trabado en el 26 %.
    if (current.awaitsUser) return null;

    let remaining = 0;
    for (const [id, st] of Object.entries(REEL_STATUSES)) {
        if (st.terminal || st.order < current.order) continue;
        const full = STAGE_ETA_SEC[id] || 0;
        // La etapa en curso cuenta a prorrata de las escenas que ya terminaron.
        if (id === status && (status === 'generating' || status === 'expanding') && scenesTotal > 0) {
            remaining += full * Math.max(0, 1 - scenesReady / scenesTotal);
        } else {
            remaining += full;
        }
    }
    return Math.round(remaining);
};

// Estados de una escena individual. Una escena puede regenerarse sola sin
// tocar las otras dos — es el pedido explícito de la previsualización.
// Los estados que ve el usuario nombran lo que está pasando de verdad, no una
// etapa genérica: «Validando fidelidad» y «Clip listo» son cosas distintas y
// confundirlas es lo que hacía parecer que el módulo estaba parado.
export const SCENE_STATUSES = {
    pending:    { label: 'Pendiente',            terminal: false },
    expanding:  { label: 'Adaptando al formato', terminal: false },
    generating: { label: 'Generando',            terminal: false },
    rendering:  { label: 'Renderizando',         terminal: false },
    validating: { label: 'Validando fidelidad',  terminal: false },
    ready:      { label: 'Fidelidad verificada', terminal: true },
    needs_review:{ label: 'Requiere revisión',   terminal: true },
    // ── El respaldo SIN IA (v4.1028) ──
    //
    // La fotografía con movimiento cinematográfico —zoom o paneo lento sobre
    // los píxeles originales— cuando el motor generativo agotó su escalera sin
    // conservar la escena. Es un estado PROPIO y no `ready` ni `needs_review`
    // a propósito: se dice lo que es (la regla de v4.786, «una sustitución que
    // no se ve no es una degradación honesta»), el montaje lo acepta como una
    // escena válida más, y la línea de tiempo ofrece volver a intentar la
    // escena viva. Tiene clip, cuesta cero créditos y NO se pierde.
    fallback_ready: { label: 'Foto en movimiento (respaldo sin IA)', terminal: true, fallback: true },
    error:      { label: 'Error',                terminal: true }
};

/** Los estados de escena que tienen un clip UTILIZABLE por el montaje. Un
 *  `error` con `videoUrl` (una escena cancelada a mitad de ingesta) no entra. */
export const USABLE_SCENE_STATUSES = ['ready', 'needs_review', 'fallback_ready'];
export const isUsableSceneStatus = (status) => USABLE_SCENE_STATUSES.includes(status);

export const MAX_AUTO_RETRIES = 2;

// ═══════════════════════════════════════════════════════════════════════════
// RECUPERACIÓN POR ESCENA — la escalera de estrategias (v4.1028)
//
// Nace de un reporte con la ficha delante: «3/5 escenas listas», dos escenas
// en error tras «consumir sus 2 generaciones», el proyecto entero en `error`
// y el único botón a la vista («Reintentar esa etapa») contestando que no hay
// ninguna etapa que reintentar. Las tres escenas buenas existían en la base y
// no había forma de llegar a ellas; los reintentos habían mandado DOS veces el
// MISMO prompt al mismo motor y habían recibido el mismo defecto.
//
// Tres decisiones, y las tres hacen falta:
//
//   1. UN REINTENTO CAMBIA DE ESTRATEGIA, no repite el prompt. El prompt
//      NARRATIVO pide que las personas hagan lo que estaban haciendo —y es
//      justo ahí donde un motor image-to-video invierte una entrega o hace
//      desaparecer a alguien del fondo—. El CONSERVADOR sostiene la pose:
//      manos donde están, nada cambia de manos, nadie sale del cuadro; lo que
//      vive es la respiración, el parpadeo, la luz y el aire. Es lo que pide
//      el punto 4 del pedido: «el prompt debe adaptarse a la fotografía».
//   2. EL TOPE DE GENERACIONES PAGADAS ES ESTRICTO y no se «sube»: dos por
//      ciclo (`MAX_PAID_GENERATIONS`), tres absolutas (`ABSOLUTE_PAID_CAP`)
//      para que una escena heredada —que ya gastó dos narrativas— reciba UNA
//      conservadora antes del respaldo, y nunca una cuarta.
//   3. AGOTADA LA ESCALERA, LA ESCENA NO SE PIERDE: se resuelve con la
//      fotografía en movimiento cinematográfico (sin IA, cero créditos), en un
//      estado propio (`fallback_ready`) que el montaje acepta y que la ficha
//      DICE. Supersede en ese punto la regla de v4.801 («sin respaldo Ken
//      Burns»): aquélla nació de tres reportes donde el paneo se presentaba
//      COMO escena animada y con «Fidelidad 10/10»; acá se presenta como lo
//      que es, con su motivo y su botón para volver a intentar la escena viva,
//      y es decisión expresa del cliente con el argumento en contra delante
//      («el objetivo es 5/5: por ejemplo 3 con IA + 2 cinematográficas»).
//
// Los fallos TÉCNICOS del proveedor (límite de tasa, tiempo agotado, 5xx, red)
// van por OTRO camino: no consumen un peldaño de la escalera ni una generación
// pagada —se devuelve el intento reclamado— y se reintentan con espera
// exponencial. Un límite de tasa no es una escena que no se pudo animar.
// ═══════════════════════════════════════════════════════════════════════════

/** Generaciones pagadas por escena en un mismo ciclo (creación o regeneración
 *  a mano). Es el `MAX_AUTO_RETRIES` de siempre, con su nombre real. */
export const MAX_PAID_GENERATIONS = MAX_AUTO_RETRIES;
/** Tope ABSOLUTO de generaciones pagadas de una escena sin que una persona la
 *  regenere a mano. La tercera existe sólo para la estrategia conservadora
 *  sobre una escena que ya gastó las dos narrativas (el caso reportado). */
export const ABSOLUTE_PAID_CAP = MAX_AUTO_RETRIES + 1;
/** Reintentos de un fallo TÉCNICO del proveedor antes de dar la escena por
 *  bloqueada (recuperable con «Continuar», no con más créditos). */
export const MAX_TRANSIENT_RETRIES = 3;
/** Espera antes del reintento técnico n (0-based), en segundos. Exponencial y
 *  acotada: un límite de tasa no se resuelve insistiendo cada tres segundos. */
export const TRANSIENT_BACKOFF_SEC = [30, 120, 300];
export const transientBackoffSec = (n) => TRANSIENT_BACKOFF_SEC[Math.min(Math.max(0, Number(n) || 0), TRANSIENT_BACKOFF_SEC.length - 1)];

export const SCENE_STRATEGIES = {
    narrativo: {
        id: 'narrativo', label: 'Narrativa', paid: true, order: 0,
        description: 'La escena transcurre: las personas continúan lo que estaban haciendo y el entorno vive.'
    },
    conservador: {
        id: 'conservador', label: 'Movimiento localizado', paid: true, order: 1,
        description: 'Las personas conservan su postura y viven en movimientos pequeños pero visibles —respiración, parpadeo, cabeza, sonrisa, cabello—; el fondo y el entorno siguen moviéndose. Nada cambia de manos.'
    },
    // ── Sólo cámara: RETIRADA de la animación (v4.1418) ──
    //
    // Fue el peldaño de v4.1415 («personas quietas, se mueve la cámara»). La
    // política «Living Moment Animation» del cliente la invalida: un clip cuyo
    // único movimiento es la cámara NO es una animación image-to-video. Se
    // conserva la clave sólo para leer escenas viejas; ninguna vía automática
    // ni la pantalla la ofrecen, y una escena que la traiga se rearma como
    // «Movimiento localizado».
    camara: {
        id: 'camara', label: 'Sólo cámara (retirada)', paid: true, order: 2, automatic: false, retired: true,
        description: 'Retirada en v4.1418: el movimiento de cámara sin movimiento interno no es una animación válida.'
    },
    fotografico: {
        id: 'fotografico', label: 'Fotografía estática (recurso editorial)', paid: false, order: 3,
        // v4.1418: NUNCA automática. Sólo por decisión expresa de una persona,
        // como recurso editorial excepcional y separado de la animación.
        automatic: false,
        description: 'La fotografía con un movimiento de encuadre, sin IA. NO es una animación: sólo se usa si una persona lo decide expresamente como recurso editorial.'
    }
};
// ── La escalera AUTOMÁTICA: sólo animación (v4.1418) ──
//
// «Living Moment Animation»: toda escena tiene que tener movimiento INTERNO.
// Supersede v4.1415 —que terminaba en «sólo cámara» y en la foto en
// movimiento automática— por pedido expreso del cliente con las capturas de
// la Rotary Run («ESCENA SIN ANIMAR — SUSTITUIDA» en las tres escenas). La
// regeneración responde al DIAGNÓSTICO del intento anterior
// (`diagnoseScene`): misma estrategia con correcciones, luego movimiento
// localizado, luego —si está autorizado— el modelo alternativo. Agotado el
// tope, la escena queda «Animación pendiente de resolución»: sin clip, fuera
// del montaje y con sus acciones a mano. `REEL_AUTO_STILL_FALLBACK=on`
// restituye el respaldo automático de v4.1415.
export const STRATEGY_LADDER = ['narrativo', 'conservador'];
export const DEFAULT_SCENE_STRATEGY = 'narrativo';
export const isSceneStrategy = (id) => Object.prototype.hasOwnProperty.call(SCENE_STRATEGIES, String(id || ''));
/** Estrategias que el avance AUTOMÁTICO puede elegir. */
export const AUTOMATIC_STRATEGIES = STRATEGY_LADDER;
export const isAutomaticStrategy = (id) => AUTOMATIC_STRATEGIES.includes(String(id || ''));
/** Respaldo automático con la foto en movimiento: APAGADO salvo `=on`. */
export const autoStillFallbackEnabled = () =>
    String(process.env.REEL_AUTO_STILL_FALLBACK || '').toLowerCase() === 'on';
/** El peldaño siguiente de la escalera automática, o `null` si no hay más. */
export const nextStrategy = (current) => {
    const i = STRATEGY_LADDER.indexOf(isSceneStrategy(current) ? current : DEFAULT_SCENE_STRATEGY);
    return i >= 0 && i + 1 < STRATEGY_LADDER.length ? STRATEGY_LADDER[i + 1] : null;
};
/** Estrategias en las que un clip sin movimiento interno es lo PEDIDO: sólo
 *  la foto estática elegida a mano (v4.1418: «sólo cámara» ya no lo es). */
export const CAMERA_STRATEGIES = ['fotografico'];
export const isCameraStrategy = (id) => CAMERA_STRATEGIES.includes(String(id || ''));

// ─── Intensidad de la animación (v4.1418) ──────────────────────────────────
//
// Supersede los «estilos de animación» de v4.1415 (cuyo predeterminado era
// sólo cámara). La intensidad dice CUÁNTO se mueven las personas; ninguna es
// «sin movimiento». `auto` (de fábrica) la elige por la complejidad de cada
// foto, con «Natural» como base: pequeña y segura en escenas complejas,
// deportiva cuando la foto es de una actividad deportiva y la complejidad lo
// permite. «Sutil» no es ausencia de animación.
export const ANIMATION_INTENSITIES = {
    auto: { id: 'auto', order: 0, recommended: true, label: 'Automática', badge: 'Recomendado', description: 'Cada foto con la intensidad que admite: «Natural» de base, pequeña y segura en escenas complejas, deportiva en actividades deportivas.' },
    sutil: { id: 'sutil', order: 1, label: 'Sutil', description: 'Movimientos pequeños pero continuos: respiración, parpadeo, cabeza, cabello y entorno.' },
    natural: { id: 'natural', order: 2, label: 'Natural', description: 'Gestos, miradas y posturas que cambian con naturalidad, con el fondo y el entorno vivos.' },
    dinamica: { id: 'dinamica', order: 3, label: 'Dinámica', description: 'Más movimiento corporal e interacción entre personas, para fotos con pocas personas y rostros claros.' },
    deportiva: { id: 'deportiva', order: 4, label: 'Deportiva', description: 'Continúa la acción deportiva: zancadas, brazos, ruedas y prendas en movimiento coherente.' },
    cinematografica: { id: 'cinematografica', order: 5, label: 'Cinematográfica', description: 'Movimiento natural de las personas con un movimiento de cámara suave que lo complementa.' }
};
export const DEFAULT_ANIMATION_INTENSITY = 'auto';
/** La intensidad pedida, con lectura de los Reels de v4.1415 (`animationMode`). */
export const resolveAnimationIntensity = (id, legacyMode = null) => {
    const v = String(id || '');
    if (Object.prototype.hasOwnProperty.call(ANIMATION_INTENSITIES, v)) return v;
    if (legacyMode === 'dinamico') return 'dinamica';
    if (legacyMode === 'natural') return 'natural';
    return DEFAULT_ANIMATION_INTENSITY;
};

// Compatibilidad con los Reels creados en v4.1415: el «modo» viejo se lee
// como intensidad. No hay modos nuevos.
export const ANIMATION_MODES = ANIMATION_INTENSITIES;
export const DEFAULT_ANIMATION_MODE = DEFAULT_ANIMATION_INTENSITY;
export const resolveAnimationMode = (id) => resolveAnimationIntensity(id, id);

// Los movimientos de cámara del peldaño `camara`. Se alternan por posición
// para que dos escenas seguidas no hagan el mismo gesto (un Reel con cinco
// dolly-in idénticos se lee como un error de montaje).
export const CAMERA_MOVES = [
    'a slow, gentle dolly-in towards the centre of the scene',
    'a slow lateral tracking move that reveals subtle parallax between foreground and background',
    'a slow, gentle dolly-out that lets the scene breathe',
    'a slow, subtle crane-up with soft depth between the layers of the scene'
];
export const cameraMoveFor = (position = 0) =>
    CAMERA_MOVES[Math.abs(Number(position) || 0) % CAMERA_MOVES.length];

/** Catálogo CERRADO de por qué falla una escena. Separa lo TÉCNICO (el
 *  proveedor no respondió) de lo SEMÁNTICO (el clip no conservó la foto) y de
 *  lo de CALIDAD (marca, texto, congelada): se registran y se tratan aparte. */
export const SCENE_FAILURE_CODES = {
    provider_transient:   { kind: 'technical', label: 'El proveedor no respondió (temporal)', retryable: true },
    provider_rejected:    { kind: 'technical', label: 'El proveedor rechazó la tarea',        retryable: false },
    // Un payload NUESTRO que el proveedor no acepta (v4.1030): no es la foto ni
    // el modelo, y no se reintenta a ciegas — se corrige el payload y se
    // continúa con la MISMA estrategia, sin gastar una generación.
    invalid_request:      { kind: 'technical', label: 'La petición al proveedor era inválida (se corrige sin gastar)', retryable: true },
    dispatch_failed:      { kind: 'technical', label: 'No se pudo crear la tarea',            retryable: true },
    invented_person:      { kind: 'semantic',  label: 'Apareció alguien que no está en la fotografía', retryable: false },
    missing_person:       { kind: 'semantic',  label: 'Desapareció alguien de la fotografía', retryable: false },
    action_reversed:      { kind: 'semantic',  label: 'La animación invirtió una acción',     retryable: false },
    brand_altered:        { kind: 'quality',   label: 'Un logotipo quedó alterado',           retryable: false },
    text_illegible:       { kind: 'quality',   label: 'Un texto quedó ilegible',              retryable: false },
    // v4.1418: una escena sin movimiento interno NO es una animación válida
    // (Living Moment Animation): se rechaza y se regenera como un defecto.
    frozen:               { kind: 'semantic',  label: 'Sin movimiento interno (sólo cámara o fotografía quieta)', retryable: false },
    // ── Composición (v4.1029) ──
    // El cuadro entero está mal, no una parte: más de una fotografía en la
    // escena, la fotografía girada o espejada, o franjas negras. Descalifican
    // sin criterio estético posible, igual que una persona inventada.
    collage:              { kind: 'semantic',  label: 'La escena mezcla más de una fotografía (collage)', retryable: false },
    wrong_orientation:    { kind: 'semantic',  label: 'La fotografía salió girada o espejada',  retryable: false },
    letterbox:            { kind: 'quality',   label: 'La escena salió con franjas negras',    retryable: false },
    // ── Control de calidad de video: identidad humana (v4.1415) ──
    // Rechazan la escena sin apelación y suben la escalera: nunca se usa una
    // escena con un rostro, un cuerpo o un dorsal alterados.
    face_altered:         { kind: 'semantic',  label: 'Un rostro no se conservó (deformación o deriva de identidad)', retryable: false },
    anatomy_altered:      { kind: 'semantic',  label: 'La anatomía se deformó (manos, extremidades o proporciones)', retryable: false },
    clothing_altered:     { kind: 'semantic',  label: 'Cambió la ropa, un dorsal o un elemento de identidad', retryable: false },
    temporal_unstable:    { kind: 'semantic',  label: 'El clip es inestable entre fotogramas (saltos o parpadeo)', retryable: false },
    blurry:               { kind: 'quality',   label: 'El clip perdió nitidez frente a la fotografía', retryable: false },
    // La escalera automática se agotó sin un clip que conserve la fotografía.
    // NO hay respaldo automático (v4.1029): la escena espera a una persona.
    // v4.1418: «Animación pendiente de resolución» — sin clip, fuera del
    // montaje, con sus acciones a mano. Nunca se sustituye sola.
    exhausted:            { kind: 'semantic',  label: 'Animación pendiente de resolución', retryable: false },
    fallback_failed:      { kind: 'technical', label: 'El respaldo sin IA no se pudo componer', retryable: true },
    cancelled:            { kind: 'technical', label: 'Cancelada con el Reel',                retryable: true }
};

/** De la fidelidad medida al código de fallo. Semántico manda sobre calidad:
 *  una persona inventada descalifica aunque el logotipo también esté mal. */
export const failureCodeOf = (fidelity) => {
    const p = fidelity?.people || {};
    // La composición va PRIMERO (v4.1029): un collage o una foto girada
    // invalidan el cuadro entero, y cualquier otra medida sobre ese cuadro
    // está midiendo la imagen equivocada.
    const c = fidelity?.composition || {};
    if (c.collage) return 'collage';
    if (c.rotated) return 'wrong_orientation';
    if (p.actionReversed) return 'action_reversed';
    if (p.missingPerson) return 'missing_person';
    if (p.invented || p.verdict === 'failed') return 'invented_person';
    // El control de calidad de identidad (v4.1415): su criterio decisivo.
    const qaCode = fidelity?.qa?.failureCode;
    if (qaCode && SCENE_FAILURE_CODES[qaCode]) return qaCode;
    if (fidelity?.brandAltered) return 'brand_altered';
    if (fidelity?.textIllegible) return 'text_illegible';
    return null;
};

/**
 * Un fallo del proveedor: ¿técnico y pasajero, o definitivo?
 *
 * Es lo que decide si se devuelve el intento reclamado y se espera, o si se
 * sube un peldaño de la escalera. Ante la duda es PERMANENTE: un error
 * desconocido reintentado en bucle es exactamente cómo un límite de tasa se
 * convierte en una factura. El catálogo es por FORMA del mensaje —KIE contesta
 * texto libre— y se puede ampliar sin tocar la máquina de estados.
 */
export const classifyProviderFailure = (message) => {
    const m = String(message || '').toLowerCase();
    if (!m) return 'permanent';
    // Un rechazo de PARÁMETROS es nuestro, no del modelo (v4.1030). No se
    // reintenta a ciegas ni sube de peldaño: se corrige el payload.
    const validation = [
        /not (with)?in (the )?range/, /allowed options/, /invalid (value|parameter|param|duration|input)/,
        /must be one of/, /is not (a )?valid/, /out of range/, /unsupported (value|duration|option)/,
        /rango de opciones/, /this field is required/, /petición inválida/
    ];
    if (validation.some(re => re.test(m))) return 'validation';
    const transient = [
        /rate ?limit/, /too many requests/, /\b429\b/, /\b5\d\d\b/, /timeout/, /timed out/,
        /econnreset/, /econnrefused/, /enotfound/, /socket hang up/, /network/, /fetch failed/,
        /temporarily/, /try again/, /service unavailable/, /overload/, /busy/, /queue is full/,
        /internal (server )?error/, /gateway/, /insufficient credits/, /credit(s)? (is|are) (not enough|insufficient)/
    ];
    return transient.some(re => re.test(m)) ? 'transient' : 'permanent';
};

/**
 * PREFLIGHT: cuánto riesgo tiene animar ESTA fotografía con un prompt
 * narrativo, y con qué estrategia conviene empezar. Se decide ANTES de gastar
 * el primer crédito, con el análisis que el director ya pagó.
 *
 * Lo que sube el riesgo es lo que el motor no sabe sostener: una TRANSFERENCIA
 * de objeto entre dos personas (entregar, recibir, repartir) —es el caso
 * exacto del reporte, «quien entregaba aparece recibiendo»—, un grupo denso,
 * varias personas tapadas. Con riesgo alto se empieza en CONSERVADOR: pedir
 * la acción y medir después que se invirtió es pagar por descubrir lo que la
 * foto ya decía.
 *
 * Pura: recibe el análisis y devuelve el juicio con sus motivos. Se guarda en
 * la escena para que la ficha pueda decir por qué esa escena arrancó quieta.
 */
const TRANSFER_RE = /\b(hand(s|ing|ed)?|give[sn]?|giving|gave|deliver(s|ing|ed)?|receiv(e|es|ing|ed)|pass(es|ing|ed)?|distribut(e|es|ing|ed)|serv(e|es|ing|ed)|offer(s|ing|ed)?|exchang(e|es|ing)|entreg\w*|recib\w*|repart\w*|pasa\w*)\b/i;
export const assessSceneMotionRisk = (analysis = null) => {
    const a = analysis || {};
    const reasons = [];
    const count = Number.isFinite(Number(a.personCount)) ? Number(a.personCount) : 0;
    const interactions = Array.isArray(a.interactions) ? a.interactions.filter(i => i && i.action) : [];
    const transfer = interactions.filter(i => TRANSFER_RE.test(String(i.action)) || TRANSFER_RE.test(`${i.from || ''} ${i.to || ''}`));
    const hasPeople = Boolean(a.hasPeople) || count > 0;
    // Lo que el análisis vio de los ROSTROS y de la foto (v4.1415). Un dato
    // ausente NO suma riesgo: no se inventa una medida que no se tomó.
    const faceScale = ['none', 'small', 'medium', 'large'].includes(a.faceScale) ? a.faceScale : null;
    const imageQuality = ['low', 'medium', 'high'].includes(a.imageQuality) ? a.imageQuality : null;
    const lighting = ['poor', 'adequate', 'good'].includes(a.lighting) ? a.lighting : null;
    const identityItems = Array.isArray(a.identityItems) ? a.identityItems.filter(Boolean) : [];
    let level = 'bajo';

    if (transfer.length) {
        level = 'alto';
        reasons.push('La fotografía muestra un objeto pasando entre personas: es la acción que un motor image-to-video invierte con más frecuencia.');
    }
    if (a.peopleDensity === 'dense' || count >= 6) {
        level = 'alto';
        reasons.push(`Grupo denso (${count || 'varias'} personas): cada movimiento pedido es una ocasión de que dos se fundan en una o de que alguien del fondo desaparezca.`);
    }
    if (a.occludedPeople === true && count >= 4) {
        level = 'alto';
        reasons.push('Hay personas parcialmente tapadas en un grupo: lo que la foto oculta es lo que el motor completa.');
    }
    if (hasPeople && faceScale === 'small') {
        level = 'alto';
        reasons.push('Los rostros se ven pequeños o lejanos: con pocos píxeles por cara, el motor la redibuja en vez de animarla.');
    }
    if (hasPeople && (imageQuality === 'low' || lighting === 'poor')) {
        level = 'alto';
        reasons.push(imageQuality === 'low'
            ? 'La fotografía tiene poca resolución o nitidez: el motor completa con rasgos inventados lo que no distingue.'
            : 'La iluminación es pobre sobre las personas: en la penumbra el motor reinterpreta los rasgos.');
    }
    if (level !== 'alto') {
        if (interactions.length) { level = 'medio'; reasons.push('Hay una interacción fotografiada que la animación tiene que conservar.'); }
        else if (count >= 3) { level = 'medio'; reasons.push('Hay un grupo de personas.'); }
        else if (hasPeople && faceScale === 'medium') { level = 'medio'; reasons.push('Los rostros tienen un tamaño medio: se animan con prudencia.'); }
        else if (hasPeople && identityItems.length) { level = 'medio'; reasons.push(`Hay elementos de identidad que no pueden cambiar (${identityItems.slice(0, 2).join('; ')}).`); }
        else if (a.hasBrand && hasPeople) { level = 'medio'; reasons.push('Hay una marca estampada sobre una persona.'); }
    }
    return {
        level,
        reasons,
        strategy: level === 'alto' ? 'conservador' : DEFAULT_SCENE_STRATEGY,
        // El modo más seguro que se recomienda para ESTA foto (v4.1415).
        // La intensidad recomendada para ESTA foto (v4.1418): nunca «sin movimiento».
        recommendedMode: !hasPeople ? 'natural' : (level === 'alto' ? 'sutil' : 'natural'),
        transfers: transfer.length,
        personCount: count,
        hasPeople,
        faceScale, imageQuality, lighting
    };
};

/**
 * Complejidad de animar una foto (v4.1418), para dosificar la AMPLITUD del
 * movimiento — nunca para quitarlo.
 *
 *   alta  → multitudes, grupos densos, personas tapadas, rostros pequeños,
 *           baja calidad o luz pobre con personas
 *   media → varias personas, interacciones, equipo de identidad (silla de
 *           ruedas, dorsales)
 *   baja  → una persona clara y pocos elementos
 */
export const assessSceneComplexity = (analysis = null) => {
    const risk = assessSceneMotionRisk(analysis);
    const level = risk.level === 'alto' ? 'alta' : risk.level === 'medio' ? 'media' : 'baja';
    return { level, reasons: risk.reasons, hasPeople: risk.hasPeople, personCount: risk.personCount };
};

// ¿La foto es de una actividad deportiva en curso? Lo dice el análisis
// (`activity`/`motionPlan`) o el texto del resumen; ante la duda, no.
const SPORT_RE = /\b(run|running|runner|race|racing|jog|sprint|marathon|bike|cycling|cyclist|wheelchair race|match|football|soccer|basketball|swim|carrera|corredor|maratón|ciclis|deport|partido|atleta|competencia)\w*/i;
export const isSportsScene = (analysis = null) => {
    const a = analysis || {};
    if (a.motionPlan?.activityType === 'sport') return true;
    return SPORT_RE.test(`${a.activity || ''} ${a.summary || ''} ${a.motionHint || ''}`);
};

/**
 * La intensidad y la estrategia con que ENTRA una escena (v4.1418). Siempre
 * es una animación (`narrativo`): la complejidad baja la AMPLITUD, no la
 * quita. Con «Automática», «Natural» de base; «Sutil» en complejidad alta;
 * «Deportiva» en una actividad deportiva si la complejidad no es alta. Una
 * intensidad elegida a mano se respeta salvo que el control automático la
 * acote por complejidad (nunca la sube).
 */
export const resolveSceneAnimation = ({ requested = DEFAULT_ANIMATION_INTENSITY, analysis = null, autoControl = true } = {}) => {
    const asked = resolveAnimationIntensity(requested);
    const cx = assessSceneComplexity(analysis);
    const sports = isSportsScene(analysis);
    let intensity;
    let reason = null;
    if (asked === 'auto') {
        intensity = cx.level === 'alta' ? 'sutil' : (sports ? 'deportiva' : 'natural');
        reason = cx.level === 'alta'
            ? `Complejidad alta (${cx.reasons[0] || 'escena con muchos detalles'}): movimientos pequeños y seguros, siempre visibles.`
            : sports ? 'Actividad deportiva: se continúa la acción con movimiento coherente.' : null;
    } else {
        intensity = asked;
        const order = ['sutil', 'natural', 'cinematografica', 'dinamica', 'deportiva'];
        const cap = autoControl && cx.hasPeople ? (cx.level === 'alta' ? 'sutil' : cx.level === 'media' ? 'natural' : null) : null;
        if (cap && order.indexOf(intensity) > order.indexOf(cap) && !(intensity === 'deportiva' && sports && cx.level !== 'alta')) {
            reason = `Control automático: complejidad ${cx.level} (${cx.reasons[0] || 'varias personas'}); se anima con «${ANIMATION_INTENSITIES[cap].label}» en vez de «${ANIMATION_INTENSITIES[intensity].label}».`;
            intensity = cap;
        }
    }
    return { intensity, requested: asked, complexity: cx.level, sports, strategy: DEFAULT_SCENE_STRATEGY, reason };
};

/** Baja o sube UN nivel de intensidad (para la regeneración por diagnóstico). */
export const shiftIntensity = (intensity, shift = 0) => {
    const v = intensity === 'expresivo' ? 'dinamica' : (ANIMATION_INTENSITIES[intensity] && intensity !== 'auto' ? intensity : 'natural');
    // Menos amplitud: lo amplio baja a «Natural» y «Natural» a «Sutil» (que
    // sigue siendo animación). Más: «Sutil» sube a «Natural», nunca más allá
    // por su cuenta —subir de golpe es invitar a la deformación—.
    if (shift < 0) return v === 'sutil' || v === 'natural' ? 'sutil' : 'natural';
    if (shift > 0) return v === 'sutil' ? 'natural' : v;
    return v;
};

/**
 * Qué se hace con una escena que NO tiene clip utilizable. Es el único punto
 * de decisión de la recuperación y lo comparten el avance automático, el
 * botón «Continuar» y el botón por escena — con dos criterios, la pantalla
 * prometería un reintento pagado que el motor resolvería con el respaldo.
 *
 *   skip        → ya tiene clip: NO se toca y NO se cobra (regla #1 del pedido)
 *   wait        → fallo técnico esperando su espera exponencial
 *   retry_paid  → una generación más, con la estrategia siguiente de la escalera
 *   exhausted   → escalera agotada: la escena espera a una persona, sin clip y
 *                 sin cobrar más (v4.1029: NO hay respaldo automático)
 *   fallback    → SÓLO pedido a mano (`forceStrategy: 'fotografico'`)
 *
 * Pura: recibe la fila y `now` como parámetro (v4.807: el reloj no se consulta
 * por dentro, o no se puede probar).
 */
// ─── Diagnóstico de un intento rechazado (v4.1418) ──────────────────────────
//
// «Cada reintento deberá responder al diagnóstico del intento anterior.» Se
// lee el código de fallo, los criterios rechazados del control de calidad y
// la medida de movimiento, y se traduce en CAUSAS y en las frases que el
// prompt siguiente suma. No se repite nunca el mismo prompt.
export const CORRECTION_CLAUSES = {
    face: 'Keep head turns small and slow and expressions gentle, so every face stays exactly the same person in every frame; let the body, hands, hair, clothing and the background carry the motion.',
    anatomy: 'Keep each action simple and close to the photographed pose: arms, hands and legs only move in ways that pose allows, with natural joints, five fingers and complete limbs.',
    people: 'Keep the framing steady and every person in view for the whole clip: nobody leaves, merges with someone else, is replaced or becomes hidden by new overlaps.',
    objects: 'Wheelchairs, wheels, bicycles, sports equipment, race bibs and held objects keep their exact shape, structure and numbers, and only move the way they physically can.',
    frozen: 'The people visibly move during the whole clip — breathing, blinking, turning their heads, shifting their weight and gesturing — and the people in the background and the environment move too; the camera stays almost still, so the motion clearly comes from inside the scene.',
    temporal: 'Every frame flows smoothly into the next, with no sudden jumps, flashes, flicker or changes in the background.',
    composition: 'The whole clip is this one photograph, upright and unmirrored, filling the frame.',
    brand: 'Logos, wordmarks, badges and printed text stay pixel-exact and legible while the fabric moves.'
};
const CAUSE_LABELS = {
    face: 'fidelidad facial', anatomy: 'anatomía', people: 'personas que desaparecen o se sustituyen',
    objects: 'deformación de objetos o equipo', frozen: 'sin movimiento interno', temporal: 'inestabilidad entre fotogramas',
    composition: 'composición', brand: 'marca o texto'
};
const IDENTITY_CAUSES = ['face', 'anatomy', 'people', 'objects'];

/** Las causas del rechazo de una escena, con las frases que las corrigen. */
export const diagnoseScene = (scene = {}) => {
    const f = scene.fidelity || {};
    const qaFailed = Array.isArray(f.qa?.failed) ? f.qa.failed : [];
    const causes = new Set();
    const byCode = {
        face_altered: ['face'], anatomy_altered: ['anatomy'], clothing_altered: ['objects'],
        invented_person: ['people'], missing_person: ['people'], action_reversed: ['people', 'anatomy'],
        temporal_unstable: ['temporal'], frozen: ['frozen'], collage: ['composition'], wrong_orientation: ['composition'],
        letterbox: ['composition'], brand_altered: ['brand'], text_illegible: ['brand']
    };
    (byCode[scene.errorCode] || []).forEach(c => causes.add(c));
    const byCriterion = { face: 'face', identity: 'face', anatomy: 'anatomy', people: 'people', clothing: 'objects', gear: 'objects', temporal: 'temporal', motion: 'frozen', format: 'composition' };
    qaFailed.forEach(id => byCriterion[id] && causes.add(byCriterion[id]));
    if (f.people?.invented) causes.add('people');
    if (f.composition?.failed) causes.add('composition');
    if (f.brandAltered || f.textIllegible) causes.add('brand');
    if (f.cameraOnly === true || (f.lifeScore != null && f.lifeScore < 25 && !isCameraStrategy(scene.strategy))) causes.add('frozen');
    const list = [...causes];
    return {
        causes: list,
        identity: list.some(c => IDENTITY_CAUSES.includes(c)),
        frozen: list.includes('frozen'),
        corrections: list.map(c => CORRECTION_CLAUSES[c]).filter(Boolean),
        summary: list.map(c => CAUSE_LABELS[c]).join(', ') || null
    };
};

/** El modelo ALTERNATIVO autorizado para el último intento (o `null`). */
export const alternativeEngineId = () => {
    const v = String(process.env.REEL_ALT_ENGINE ?? 'kling25').trim();
    return v && v !== 'off' && v !== 'none' ? v : null;
};

export const planSceneRecovery = (scene = {}, { now = null, forceStrategy = null, ignoreClip = false, autoStill = null, smart = true } = {}) => {
    // `ignoreClip` es para el control de fidelidad, que decide ANTES de aceptar
    // el clip que acaba de llegar: ahí la escena tiene `videoUrl` y un estado
    // utilizable y aun así hay que preguntarse qué se hace con ella.
    if (!ignoreClip && scene.videoUrl && isUsableSceneStatus(scene.status)) {
        return { action: 'skip', strategy: scene.strategy || null, reason: 'La escena ya tiene clip: no se vuelve a generar ni a cobrar.' };
    }
    const current = isSceneStrategy(scene.strategy) && !SCENE_STRATEGIES[scene.strategy].retired ? scene.strategy : DEFAULT_SCENE_STRATEGY;
    const attempts = Number(scene.attempts) || 0;
    const diag = diagnoseScene(scene);

    if (forceStrategy && isSceneStrategy(forceStrategy)) {
        if (forceStrategy === 'fotografico') return { action: 'fallback', strategy: 'fotografico', automatic: false, reason: 'Fotografía estática pedida a mano como recurso editorial.' };
        const forced = SCENE_STRATEGIES[forceStrategy].retired ? 'conservador' : forceStrategy;
        return { action: 'retry_paid', strategy: forced, corrections: diag.corrections, causes: diag.causes, reason: `Estrategia «${SCENE_STRATEGIES[forced].label}» pedida a mano.` };
    }

    // Un fallo técnico en espera: no se cobra ni se sube de peldaño.
    if (scene.errorCode === 'provider_transient' && scene.nextAttemptAt) {
        const due = new Date(scene.nextAttemptAt).getTime();
        const at = now instanceof Date ? now.getTime() : Number(now) || 0;
        if (at && due > at) return { action: 'wait', strategy: current, reason: `El proveedor no respondió; se reintenta a las ${new Date(due).toISOString()}.`, retryAt: due };
    }

    const pending = (why) => {
        // Respaldo automático sólo si alguien lo encendió a propósito.
        if (autoStillFallbackEnabled() && autoStill !== false) {
            return { action: 'fallback', strategy: 'fotografico', automatic: true, reason: `${why}: se resuelve con la fotografía en movimiento (respaldo encendido por REEL_AUTO_STILL_FALLBACK).` };
        }
        return {
            action: 'exhausted', strategy: null,
            reason: `Animación pendiente de resolución: ${why}. No se sustituye por una fotografía estática ni entra al montaje; podés regenerarla con instrucciones, con menos movimiento, reemplazar la foto o, como recurso editorial, usar la fotografía estática.`
        };
    };

    if (smart === false) return pending('la regeneración inteligente está desactivada en este Reel');
    if (attempts >= ABSOLUTE_PAID_CAP) {
        return pending(`${attempts} generaciones de video sin superar el control${diag.summary ? ` (${diag.summary})` : ''}`);
    }

    // El peldaño siguiente responde al diagnóstico:
    //   · identidad (rostro, anatomía, personas, objetos) desde el 2.º intento
    //     → movimiento localizado: menos amplitud, nunca sin animación;
    //   · sin movimiento interno → narrativa, con más movimiento de personas;
    //   · el resto → misma estrategia con sus correcciones.
    let strategy = current;
    let intensityShift = 0;
    if (diag.frozen) { strategy = 'narrativo'; intensityShift = 1; }
    else if (diag.identity) { intensityShift = -1; if (attempts >= 2) strategy = 'conservador'; }
    // El último intento autorizado puede ir por el modelo alternativo.
    const alt = attempts + 1 >= ABSOLUTE_PAID_CAP ? alternativeEngineId() : null;
    return {
        action: 'retry_paid', strategy, corrections: diag.corrections, causes: diag.causes,
        intensityShift, altEngine: alt && alt !== scene.engine ? alt : null,
        reason: `Se regenera con «${SCENE_STRATEGIES[strategy].label}»${diag.summary ? `, corrigiendo: ${diag.summary}` : ''} (generación ${attempts + 1} de ${ABSOLUTE_PAID_CAP} como máximo).`
    };
};

/**
 * ¿El clip conserva la ORIENTACIÓN de la imagen que se animó? (v4.1029)
 *
 * Los modelos image-to-video heredan la proporción de la imagen: un clip cuya
 * proporción es la TRASPUESTA de la imagen es una imagen girada 90°. Se
 * compara la proporción del clip con la de la imagen; si no coincide pero sí
 * coincide con la traspuesta, está rotado. Pura y sin sharp: recibe medidas.
 *
 *   { checked, rotated, clipRatio, imageRatio, reason }
 */
export const ORIENTATION_TOLERANCE = 0.12;
export const checkClipOrientation = ({ clipWidth, clipHeight, imageWidth, imageHeight, tolerance = ORIENTATION_TOLERANCE } = {}) => {
    const cw = Number(clipWidth), ch = Number(clipHeight), iw = Number(imageWidth), ih = Number(imageHeight);
    if (!(cw > 0 && ch > 0 && iw > 0 && ih > 0)) return { checked: false, rotated: false, clipRatio: null, imageRatio: null, reason: 'Faltan las medidas del clip o de la imagen.' };
    const clipRatio = cw / ch;
    const imageRatio = iw / ih;
    const close = (a, b) => Math.abs(Math.log(a / b)) <= tolerance;
    // Una imagen casi cuadrada no tiene orientación que perder.
    if (close(imageRatio, 1)) return { checked: true, rotated: false, clipRatio, imageRatio, reason: null };
    if (close(clipRatio, imageRatio)) return { checked: true, rotated: false, clipRatio, imageRatio, reason: null };
    if (close(clipRatio, 1 / imageRatio)) {
        return {
            checked: true, rotated: true, clipRatio, imageRatio,
            reason: `El clip salió ${cw}×${ch} para una imagen ${iw}×${ih}: la proporción es la traspuesta, la fotografía está girada 90°.`
        };
    }
    // Ni igual ni traspuesta: otra cosa cambió (recorte, reencuadre). No se
    // afirma una rotación que no se midió.
    return { checked: true, rotated: false, clipRatio, imageRatio, reason: null };
};

/**
 * La llave de idempotencia de un despacho: la MISMA foto con el MISMO prompt
 * para la MISMA escena es la misma tarea, venga del doble clic, del refresco,
 * del webhook o de dos vueltas del cron a la vez. Es un hash y no la
 * concatenación cruda para que quepa en un índice y no arrastre la URL.
 */
export const sceneIdempotencyKey = ({ projectId, sceneId, promptVersion = 1, sourceUrl = '', strategy = DEFAULT_SCENE_STRATEGY }) =>
    createHash('sha256')
        .update([projectId || '', sceneId || '', String(promptVersion || 1), String(sourceUrl || ''), String(strategy || '')].join('|'))
        .digest('hex')
        .slice(0, 40);

// ─── Reparto de la duración ────────────────────────────────────────────────
//
// Distribuye los ~15 segundos entre las escenas respetando el rango 4-6 s y los
// pesos que propone el director (una escena con más que contar dura más).
//
// El solapamiento de las transiciones se compensa acá: se reparte el tiempo del
// Reel MÁS lo que se van a comer los fundidos, para que la pieza final caiga en
// los 15 s y no en 14.
//
// Después cada duración se ajusta a lo que el motor sabe entregar
// (`engineDurations`), porque un modelo que sólo hace clips de 5 s no va a
// entregar 4.3 s por mucho que lo pida el reparto. Lo que sobra lo recorta el
// montaje, que es una decisión de edición declarada, no un retoque del clip.
export const distributeDurations = ({
    weights = null,
    totalSec = TARGET_TOTAL_SEC,
    count = SCENE_COUNT,
    transitions = [],
    engineDurations = null,
    // ⚠️ LA DURACIÓN FIJADA A MANO (v4.1012). Cuando una persona editó la
    // duración de cada escena en el asistente «Preparar Reel», ese reparto MANDA
    // sobre los pesos del director: reordenar el tiempo que alguien acaba de
    // repartir sería desobedecerlo.
    //
    // Se resuelve ACÁ y no en el módulo que lo pide, para que siga habiendo UN
    // solo repartidor de duración: con dos, el día que cambie el techo por
    // escena o la compensación de los fundidos, una mitad se queda atrás y el
    // fallo es mudo — las dos siguen devolviendo un reparto.
    fixed = null
} = {}) => {
    const overlapTotal = transitions.reduce(
        (sum, t) => sum + (TRANSITIONS[t]?.overlap ?? TRANSITION_OVERLAP_SEC), 0
    );
    const budget = totalSec + overlapTotal;

    // Techo REAL por escena. No es MAX_SCENE_SEC a secas: pedirle 5.33 s a un
    // motor que sólo entrega 5 o 10 obliga a generar un clip de 10 para usar la
    // mitad — el doble de créditos y de espera para tirar 4.67 s.
    //
    // Así que el techo es la mayor duración que el motor entrega DENTRO del
    // rango permitido. Con [5, 10] el techo es 5 y las tres escenas salen de
    // clips de 5 s. Si ninguna de las que ofrece el motor entra en el rango
    // —un motor que sólo hiciera clips de 8 s—, se conserva MAX_SCENE_SEC y el
    // sobrante lo descarta el montaje: ahí el desperdicio es del proveedor, no
    // una decisión nuestra.
    const inRange = Array.isArray(engineDurations)
        ? engineDurations.filter(d => d >= MIN_SCENE_SEC && d <= MAX_SCENE_SEC)
        : [];
    const ceiling = Math.max(MIN_SCENE_SEC, inRange.length ? Math.max(...inRange) : MAX_SCENE_SEC);

    // Reparto FIJADO: se acota al rango real y se salta la propuesta del
    // director. El acotado no es negociable ni siquiera acá — pedirle 8 s por
    // escena a un motor que entrega 5 seguiría generando clips de 10 para tirar
    // 2, que es el desperdicio que el techo existe para impedir.
    const fijas = Array.isArray(fixed) && fixed.length === count && fixed.every(d => Number.isFinite(Number(d)) && Number(d) > 0)
        ? fixed.map(d => clamp(Number(d), MIN_SCENE_SEC, ceiling))
        : null;

    // Pesos normalizados. Sin propuesta del director, reparto parejo.
    const raw = Array.from({ length: count }, (_, i) => {
        const w = Number(weights?.[i]);
        return Number.isFinite(w) && w > 0 ? w : 1;
    });
    const sum = raw.reduce((a, b) => a + b, 0);

    // Primer reparto proporcional, ya recortado al rango permitido.
    let durations = fijas || raw.map(w => clamp(budget * (w / sum), MIN_SCENE_SEC, ceiling));

    // El recorte al rango rompe el total. Se reparte la diferencia entre las
    // escenas que todavía tienen margen, hasta agotarlo. Puede quedar corto: si
    // el motor tope a 5 s por escena, la pieza dura 14 s y no 15. Es la
    // "duración aproximada" del pedido, y `finalDurationSec` la dice exacta.
    for (let pass = 0; fijas === null && pass < 4; pass++) {
        const current = durations.reduce((a, b) => a + b, 0);
        const diff = budget - current;
        if (Math.abs(diff) < 0.05) break;
        const movable = durations
            .map((d, i) => ({ i, room: diff > 0 ? ceiling - d : d - MIN_SCENE_SEC }))
            .filter(x => x.room > 0.01);
        if (!movable.length) break;
        const roomTotal = movable.reduce((a, b) => a + b.room, 0);
        for (const { i, room } of movable) {
            durations[i] = clamp(durations[i] + diff * (room / roomTotal), MIN_SCENE_SEC, ceiling);
        }
    }

    const requested = durations.map(d => Number(d.toFixed(2)));

    // Lo que el motor sabe entregar: la duración soportada más cercana por
    // arriba, para que nunca falte metraje (sobrar lo resuelve el montaje;
    // faltar dejaría un hueco negro).
    const generated = requested.map(d => nearestEngineDuration(d, engineDurations));

    return {
        requested,
        generated,
        totalRequested: Number(requested.reduce((a, b) => a + b, 0).toFixed(2)),
        totalGenerated: Number(generated.reduce((a, b) => a + b, 0).toFixed(2)),
        overlapTotal: Number(overlapTotal.toFixed(2)),
        // Lo que va a durar la pieza montada: la suma de los tramos usados menos
        // lo que se solapan los fundidos.
        finalDurationSec: Number((requested.reduce((a, b) => a + b, 0) - overlapTotal).toFixed(2))
    };
};

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

const nearestEngineDuration = (want, engineDurations) => {
    if (!Array.isArray(engineDurations) || !engineDurations.length) return Number(want.toFixed(2));
    const atLeast = engineDurations.filter(d => d >= want - 0.01).sort((a, b) => a - b);
    if (atLeast.length) return atLeast[0];
    return Math.max(...engineDurations);
};

// ─── Resolución del motor ──────────────────────────────────────────────────
//
// Devuelve el motor efectivo y la lista de ajustes aplicados. Los ajustes NO
// son silenciosos: viajan a la UI y quedan en la metadata del proyecto, para
// que nadie descubra después que pidió 4K y recibió Full HD.
export const resolveEngine = ({ engine, format = DEFAULT_FORMAT, qualityTier = DEFAULT_QUALITY_TIER } = {}) => {
    const notes = [];

    let chosenId = engine && isEngineAvailable(engine) ? engine : null;
    if (engine && !chosenId) {
        const wanted = VIDEO_ENGINES[engine];
        notes.push(
            wanted
                ? `${wanted.label} no está disponible en este entorno: se usó el motor principal.`
                : `El motor "${engine}" no existe: se usó el motor principal.`
        );
    }
    if (!chosenId) chosenId = isEngineAvailable(DEFAULT_ENGINE) ? DEFAULT_ENGINE : null;
    if (!chosenId) {
        const fallback = Object.keys(VIDEO_ENGINES).find(isEngineAvailable);
        if (!fallback) {
            const err = new Error('No hay ningún motor de video disponible. Revisar KIE_API_KEY.');
            err.code = 'NO_ENGINE';
            throw err;
        }
        chosenId = fallback;
    }

    const selected = VIDEO_ENGINES[chosenId];
    const resolvedFormat = REEL_FORMATS[format] ? format : DEFAULT_FORMAT;

    // La calidad del MONTAJE la fija el proveedor de render, no el motor de
    // video: los clips llegan en 1080p y el render los compone a la resolución
    // pedida. Pedir 4K con clips de 1080p amplía, y eso se avisa.
    let tier = resolveTier(resolvedFormat, qualityTier).id;
    const engineMaxHeight = selected.resolutions.includes('4k') ? 2160 : 1080;
    const wanted = resolveTier(resolvedFormat, tier);
    const wantedShortSide = Math.min(wanted.width, wanted.height);
    if (wantedShortSide > engineMaxHeight) {
        notes.push(
            `${selected.label} genera hasta ${engineMaxHeight}p: el montaje se compone en ${wanted.label} ampliando los clips. Para 2K/4K nativo hace falta un motor que lo entregue.`
        );
    }

    return {
        engine: selected,
        engineId: chosenId,
        model: selected.model,
        provider: selected.provider,
        format: resolvedFormat,
        qualityTier: tier,
        tier: resolveTier(resolvedFormat, tier),
        durations: selected.durations,
        nativeAudio: selected.nativeAudio,
        creditEstimatePerScene: selected.creditEstimate,
        notes
    };
};

// ─── Intensidad del movimiento (v4.677) ───────────────────────────────────
//
// Cuánta ACTIVIDAD se le pide al motor. Es distinto del estilo y es el mando
// real de la velocidad aparente del clip.
//
// Nació de un defecto medido en producción: v4.672 congeló las escenas pidiendo
// que todo se quedara quieto, y v4.673 corrigió de más — enumeraba SIETE
// acciones («respiran, parpadean, cambian el peso, giran la cabeza, se miran,
// sonríen, terminan el gesto») para un clip de cinco segundos. Un modelo
// generativo al que se le dan siete acciones y cinco segundos las COMPRIME, y
// el resultado se ve acelerado, como un time-lapse.
//
// Menos acciones = más tiempo para cada una = cadencia humana. Por eso el
// control que ve el usuario es de intensidad, no de velocidad: la velocidad no
// se puede pedir, se obtiene no pidiendo demasiado.
export const MOTION_INTENSITY = {
    sutil: {
        id: 'sutil',
        label: 'Muy sutil',
        description: 'Movimiento pequeño pero continuo: respiración, parpadeos y el peso que se acomoda.',
        clause: 'Their movement is small but it never stops: they breathe steadily, their weight eases from one foot to the other, eyelids close and open, a shoulder settles. Something is always in motion, and each movement flows into the next without pausing.'
    },
    natural: {
        id: 'natural',
        label: 'Natural',
        description: 'Respiran y parpadean sin parar, y alguno gira la cabeza o termina un gesto.',
        isDefault: true,
        clause: 'They breathe and blink continuously, and across these seconds a head turns slowly towards someone beside them while another finishes the gesture their hands had already begun. The movements overlap and never stop: as one settles, the next is already under way.'
    },
    expresivo: {
        id: 'expresivo',
        label: 'Expresivo moderado',
        description: 'Más interacción entre las personas. Más vida, y algo más de riesgo de deriva.',
        clause: 'They breathe, blink and shift their weight without pause; a head turns towards someone, a glance passes between them, a smile grows and softens, and whoever had begun a gesture carries it through. More than one person is always in motion and the movements overlap continuously.'
    }
};
// ── Las intensidades de «Living Moment Animation» (v4.1418) ──
// Mismas reglas: pocas acciones, encadenadas y continuas, para que la
// cadencia sea humana y no un time-lapse.
MOTION_INTENSITY.dinamica = {
    id: 'dinamica', label: 'Dinámica',
    description: 'Más movimiento corporal e interacción entre personas.',
    clause: 'They move with clear, natural energy: heads turn, glances and smiles pass between them, hands and arms gesture, weight shifts from one foot to the other, and whoever had begun an action carries it through. Several people are in motion at once, each on their own timing, and the movement never stops.'
};
MOTION_INTENSITY.deportiva = {
    id: 'deportiva', label: 'Deportiva',
    description: 'Continúa la acción deportiva con movimiento coherente.',
    clause: 'The athletic action continues as it was photographed: runners keep running with coordinated strides and arm swings, the torso moves naturally with each step, wheelchair athletes push their wheels with smooth, physically coherent motion, and sportswear and race bibs move with the body. Feet meet the ground with real weight; nobody slides, and the motion flows into the next stride without pausing.'
};
MOTION_INTENSITY.cinematografica = {
    id: 'cinematografica', label: 'Cinematográfica',
    description: 'Movimiento natural de las personas con cámara suave que lo complementa.',
    clause: 'They breathe, blink and move naturally — a head turns, a gesture completes, a smile grows — with the unhurried rhythm of a filmed moment, each movement flows into the next.'
};
MOTION_INTENSITY.expresivo.label = 'Dinámica (anterior)';
export const DEFAULT_MOTION_INTENSITY = 'natural';

// Orden de menor a mayor actividad. Se usa para ACOTAR: nunca para subir.
const INTENSITY_ORDER = ['sutil', 'natural', 'cinematografica', 'dinamica', 'expresivo', 'deportiva'];

// ─── Preservación estricta de personas (v4.705) ────────────────────────────
//
// El defecto que motiva esto: en un clip generado a partir de una foto de
// grupo aparecía un rostro parcial que no está en la fotografía. El motor
// «completa» lo que la foto oculta —una cara detrás de un hombro, un cuerpo
// tapado por otro— y lo dibuja como una persona más.
//
// Es un defecto que hasta ahora NO SE MEDÍA. La comprobación de fidelidad
// preguntaba por deformación, deriva de identidad, marca y texto; una persona
// inventada no es ninguna de esas cosas, así que el modelo de visión podía
// contestar «todo bien» con honestidad mientras el clip tenía un sujeto de
// más. Por eso una escena con una cara fantasma pasaba con 8/10.
//
// El modo actúa en tres sitios y los tres hacen falta:
//   1. PROMPT — fija el número de personas y la oclusión, en positivo.
//   2. INTENSIDAD — un grupo denso o con caras tapadas se anima menos: cuanto
//      más movimiento se pide, más ocasiones tiene el motor de redibujar lo
//      que no ve.
//   3. MEDICIÓN — `reelQuality.js` cuenta personas en las dos mitades de la
//      comparación y una que aparece descalifica la escena.
export const isGroupSubject = (analysis) => {
    if (!analysis?.hasPeople) return false;
    return true;
};

// Cuándo la preservación estricta se enciende sola.
//
// ── EL CENSO ES UNIVERSAL: cuenta también cuando es CERO (v4.785) ──
//
// Hasta v4.784 esta función exigía `analysis.hasPeople`, y esa única condición
// dejaba fuera exactamente el caso que se reportó con capturas: una fotografía
// de escombros SIN personas producía un clip con TRES rescatistas inventados.
// El prompt de esa escena no llevaba censo, ni cláusula de oclusión, ni prompt
// negativo — nada le decía al motor que no pusiera gente, porque toda la
// protección de v4.705 estaba armada para «que las 3 sigan siendo 3» y nunca
// para «que las 0 sigan siendo 0».
//
// Se verificó ejecutando `buildSceneNegativePrompt` y `buildScenePrompt` con
// `hasPeople:false`: el negativo no se mandaba y el censo no aparecía. Es la
// misma lección que quedó escrita en v4.705 — una nota alta sólo significa que
// no se encontró lo que se preguntó; acá, una protección sólo protege los casos
// para los que se armó.
//
// La preservación estricta pasa a estar SIEMPRE encendida (salvo apagado
// explícito del usuario). Con personas fija cuántas y quiénes; sin personas
// fija que no haya ninguna. `requested === true` tampoco exige ya `hasPeople`:
// pedir preservación estricta sobre una foto vacía significa «que siga vacía»,
// no «no hay nada que preservar».
export const DEFAULT_STRICT_PEOPLE = true;
export const strictPeopleFor = (analysis, requested = null) => {
    if (requested === false) return false;
    if (requested === true) return true;
    return DEFAULT_STRICT_PEOPLE;
};

/**
 * Acota la intensidad según lo que el análisis vio en la foto.
 *
 * NUNCA sube: si el usuario pidió «Muy sutil», sale «Muy sutil». Lo que hace es
 * bajar cuando el riesgo de que el motor invente un sujeto es alto:
 *
 *   · caras u cuerpos parcialmente tapados → `sutil`. Es el caso exacto del
 *     defecto: lo que está oculto es lo que el motor completa.
 *   · grupo denso (hombros superpuestos, o seis personas o más) → `sutil`.
 *   · tres a cinco personas → como mucho `natural`.
 *
 * Devuelve la intensidad y el motivo, porque el motivo se le muestra al usuario:
 * una escena que se mueve menos que las otras sin explicación se lee como un
 * fallo.
 */
export const resolveSceneIntensity = ({
    analysis = null,
    requested = DEFAULT_MOTION_INTENSITY,
    strictPeople = null
} = {}) => {
    const asked = MOTION_INTENSITY[requested] ? requested : DEFAULT_MOTION_INTENSITY;
    const strict = strictPeopleFor(analysis, strictPeople);
    if (!strict) return { intensity: asked, requested: asked, strictPeople: false, reason: null };

    const count = Number.isFinite(Number(analysis?.personCount)) ? Number(analysis.personCount) : null;
    const dense = analysis?.peopleDensity === 'dense' || (count != null && count >= 6);
    const occluded = analysis?.occludedPeople === true;

    // Una marca ESTAMPADA SOBRE UNA PERSONA es el caso de riesgo: la tela se
    // mueve con el cuerpo y cada movimiento pedido es una ocasión más de que el
    // motor redibuje el logotipo en vez de plegarlo. Un logotipo en un pendón
    // quieto no corre ese riesgo, por eso la condición es marca Y personas.
    //
    // Es la jerarquía declarada: la fidelidad de la marca manda sobre la
    // intensidad de la animación, nunca al revés.
    const brandOnPeople = Boolean(analysis?.hasBrand) && Boolean(analysis?.hasPeople);

    let cap = null;
    let reason = null;
    // La OCLUSIÓN ya no baja a «sutil» (v4.716). En una fotografía de grupo
    // institucional casi siempre hay alguien parcialmente detrás de otro, así
    // que esta condición se cumplía en la práctica SIEMPRE y todas las escenas
    // acababan en el nivel más quieto: es la causa de que los clips se vieran
    // congelados. Y era el lever equivocado — lo que el motor no debe completar
    // se le pide directamente con la cláusula de oclusión del prompt, que es
    // una instrucción concreta y en positivo, no apagando el movimiento entero.
    if (occluded) {
        cap = 'natural';
        reason = 'Hay personas parcialmente tapadas: la intensidad se limita a «Natural» para que el motor no complete lo que la foto no muestra.';
    } else if (dense) {
        cap = 'sutil';
        reason = 'El grupo está muy junto: se anima con el movimiento mínimo para que no se mezclen dos personas en una.';
        // Nota: `dense` exige que el análisis vea hombros superpuestos o seis
        // personas o más. Un grupo posando separado no entra acá.
    } else if (count != null && count >= 3) {
        cap = 'natural';
        reason = 'Hay un grupo de personas: la intensidad se limita a «Natural» para conservar cada rostro.';
    } else if (brandOnPeople) {
        cap = 'natural';
        reason = 'Hay logotipos estampados sobre las personas: la intensidad se limita a «Natural» para que la tela se pliegue sin redibujar la marca.';
    }

    if (!cap) return { intensity: asked, requested: asked, strictPeople: true, reason: null };

    const capped = INTENSITY_ORDER.indexOf(asked) > INTENSITY_ORDER.indexOf(cap) ? cap : asked;
    return {
        intensity: capped,
        requested: asked,
        strictPeople: true,
        reason: capped === asked ? null : reason
    };
};

// ─── Prompt negativo permanente para escenas con personas ──────────────────
//
// La lista es literalmente la que pidió el equipo. Se conserva palabra por
// palabra a propósito: es su criterio, no una interpretación nuestra.
//
// TENSIÓN DECLARADA, no resuelta en silencio. La regla del sitio —heredada del
// Generador de Publicaciones— es que las listas de prohibiciones son
// contraproducentes porque el modelo se obsesiona con lo prohibido, y por eso
// TODO el resto del prompt está escrito en positivo. Esto es la excepción, y
// va acotada de tres maneras para que la excepción no contamine la regla:
//
//   · va SÓLO en escenas con personas y con preservación estricta encendida;
//   · va al FINAL y en un bloque `Negative prompt:` claramente delimitado, que
//     es la convención que los modelos de video leen como exclusión — no
//     mezclada dentro de la descripción positiva, que es lo que provoca la
//     fijación;
//   · se puede apagar sin desplegar con `REEL_PEOPLE_NEGATIVE_PROMPT=off`, por
//     si la medición muestra que empeora las escenas en vez de mejorarlas.
//
// Y se puede MEDIR si sirve: el recuento de personas de `reelQuality.js` dice
// si la lista está evitando sujetos nuevos o no.
export const PEOPLE_NEGATIVE_TERMS = [
    'no new people', 'no extra person', 'no hidden person emerging', 'no ghost figure',
    'no duplicated face', 'no duplicated body', 'no disappearing person', 'no identity swap',
    'no morphing faces', 'no merging bodies', 'no splitting subjects',
    'no invented background characters', 'no transient silhouettes',
    'no reconstructed hidden body', 'no hallucinated limbs', 'no crowd expansion',
    'no face replacement', 'no body replacement', 'no flickering person',
    'no temporal inconsistency',
    // La coherencia de ACCIÓN (v4.797): la animación no puede invertir quién
    // entrega y quién recibe, ni mover un objeto al dueño equivocado.
    'no reversed interaction', 'no role switching', 'no swapped giver and receiver',
    'no object transfer in the wrong direction', 'no invented action',
    // La ropa es parte de la identidad (v4.799): en el clip del reporte una
    // niña cambió de camiseta y de falda a mitad de la escena.
    'no clothing change', 'no wardrobe swap', 'no outfit morphing'
];
export const PEOPLE_NEGATIVE_PROMPT = PEOPLE_NEGATIVE_TERMS.join(', ');
export const peopleNegativeEnabled = () =>
    String(process.env.REEL_PEOPLE_NEGATIVE_PROMPT || '').toLowerCase() !== 'off';

// ─── Lo que NO es animar una escena (v4.787) ────────────────────────────────
//
// El defecto reportado con tres clips de muestra: «no genera videos, solo les
// pone movimiento o desplazamiento a las imágenes». El prompt positivo lleva
// desde v4.674 diciendo que la cámara está fija y que lo que se mueve es la
// escena, y aun así el motor entrega a veces la salida más barata que satisface
// «hacé un video de esta foto»: la foto con la cámara paseando por encima.
//
// Va en `negative_prompt` y no en el positivo por la razón de siempre: dentro
// de la descripción de la escena, una prohibición fija al modelo en lo
// prohibido; en su campo la lee como una exclusión.
//
// Y va SIEMPRE, no sólo con personas: una fotografía de escombros sin nadie
// también tiene que moverse —polvo, tela, vegetación, luz— en vez de deslizarse
// bajo la cámara. Es la lección del censo universal de v4.785: una protección
// sólo protege los casos para los que se armó.
export const MOTION_NEGATIVE_TERMS = [
    'camera pan', 'camera zoom', 'zoom in', 'zoom out', 'dolly move', 'camera push',
    'ken burns effect', 'parallax slideshow', 'slideshow', 'panning still photograph',
    'static photograph', 'frozen frame', 'motionless subjects', 'immobile people',
    'photo animation with camera movement only', 'cropping drift', 'moving frame'
];
export const MOTION_NEGATIVE_PROMPT = MOTION_NEGATIVE_TERMS.join(', ');

// ─── Lo que NO es una escena (v4.1029) ──────────────────────────────────────
//
// Del reporte con capturas: una escena con DOS fotografías apiladas (collage),
// otra con la fotografía GIRADA 90°. Son defectos de COMPOSICIÓN, no de
// movimiento: el cuadro entero es otra cosa. Van en `negative_prompt` como el
// resto y van SIEMPRE.
export const COMPOSITION_NEGATIVE_TERMS = [
    'split screen', 'collage', 'photo grid', 'mosaic', 'picture-in-picture', 'duplicated photograph',
    'two photographs in one frame', 'stacked images', 'side-by-side images', 'tiled image',
    'rotated image', 'sideways image', 'upside-down image', 'mirrored image', 'flipped image',
    'letterbox', 'black bars', 'border frame'
];
export const COMPOSITION_NEGATIVE_PROMPT = COMPOSITION_NEGATIVE_TERMS.join(', ');

// ─── Prompt MAESTRO y prompt NEGATIVO del cliente (v4.1415) ─────────────────
//
// Los dos textos son literalmente los que entregó el cliente en el pedido de
// «preservación facial, identidad humana y consistencia visual». Se conservan
// palabra por palabra: es su criterio, no una interpretación nuestra.
//
// AUDITORÍA DEL PROVEEDOR (2026-12-01, docs.kie.ai/market/kling/image-to-video):
// el modelo por defecto, `kling-2.6/image-to-video`, acepta EXACTAMENTE
// `prompt` (≤ 2500 caracteres), `image_urls` (1 imagen), `sound` y `duration`
// ("5" | "10"). NO declara `negative_prompt`, ni `cfg_scale`, ni semilla, ni
// máscaras regionales, ni imágenes de referencia de rostro, ni controles de
// cámara o de movimiento. Por eso:
//
//   · el prompt negativo NO viaja en un campo propio a Kling (sería un
//     parámetro inventado): sus restricciones se INTEGRAN en el prompt
//     principal, como pidió el cliente para este caso, en la cláusula
//     `FIDELITY_GUARD_CLAUSE`; y viaja en `negative_prompt` sólo a los modelos
//     que lo declaran en `videoModelCapabilities.js`;
//   · la «preservación facial» del motor no existe como parámetro: se obtiene
//     con el prompt, con la ESTRATEGIA (cuánto se le pide mover a las
//     personas) y con el control de calidad posterior, que rechaza y regenera.
export const MASTER_VIDEO_PROMPT =
    'Create a professional cinematic video using the supplied photograph as the primary and authoritative visual reference. '
    + 'Preserve the original identity, facial features, facial geometry, skin texture, apparent age, body proportions, clothing, accessories and physical characteristics of every person visible in the source image. '
    + 'Maintain strict facial and anatomical consistency throughout the entire video sequence. '
    + 'Every person must remain visually consistent with the original photograph from the first frame to the last frame. '
    + 'Do not reconstruct, reinterpret, replace, beautify, stylize or modify human faces. '
    + 'Preserve the original facial expressions unless subtle natural movement can be generated without compromising facial identity. '
    + 'Use controlled cinematic camera movements, smooth camera tracking, gentle dolly movements, subtle depth effects and realistic environmental motion. '
    + 'Prioritize source-image fidelity over motion intensity or generative creativity. '
    + 'For group photographs, preserve every individual, including background subjects. '
    + 'Avoid unnecessary facial or body animation. '
    + 'Do not introduce new people, remove existing people or alter their physical characteristics. '
    + 'Maintain realistic human anatomy, stable textures, natural lighting and consistent visual details throughout all frames. '
    + 'If human movement cannot be generated without introducing facial or anatomical distortions, keep the people visually static and animate only the camera or surrounding environment. '
    + 'The final result must look like the original photograph brought to life, not an artificial reconstruction of the people depicted.';

// La versión COMPACTA del maestro: las mismas cláusulas, en menos caracteres.
// Viaja cuando el maestro íntegro no cabe junto al censo de una foto de grupo
// dentro de los 2500 caracteres de Kling — que es lo habitual con personas.
// Cada frase del maestro tiene aquí su equivalente; la prueba lo comprueba.
export const MASTER_VIDEO_PROMPT_COMPACT =
    'Bring the supplied photograph to life as a professional cinematic video; the photograph is the authoritative reference. '
    + 'Every visible person, background subjects included, keeps their identity, facial features and geometry, skin texture, apparent age, body proportions, clothing and accessories, '
    + 'strictly consistent from the first frame to the last. Faces are never reconstructed, reinterpreted, replaced, beautified or stylized, and expressions stay as photographed. '
    + 'Fidelity comes before motion: controlled camera movement, gentle depth and realistic environmental motion, with realistic anatomy, stable textures and natural light. '
    + 'Nobody is added or removed. If a person cannot move without distortion, they stay still and only the camera and the surroundings move. '
    + 'It must look like the original photograph brought to life, not a reconstruction of the people in it.';

export const MASTER_NEGATIVE_PROMPT =
    'Distorted faces, deformed faces, facial warping, identity drift, face morphing, face replacement, face swapping, inconsistent facial features, '
    + 'artificial faces, altered identity, asymmetrical eyes, distorted eyes, malformed mouths, unnatural teeth, altered facial expressions, facial flickering, '
    + 'texture flickering, blurry faces, plastic skin, unnatural skin texture, body morphing, deformed anatomy, extra limbs, missing limbs, extra fingers, '
    + 'malformed hands, duplicated people, disappearing people, artificial human reconstruction, unnatural movements, unstable facial geometry, '
    + 'temporal inconsistency, visual artifacts, ghosting, frame instability, distorted clothing, altered race bib numbers, excessive motion, unnatural expressions.';

// Las restricciones del negativo, INTEGRADAS en el prompt principal para los
// modelos sin campo negativo (Kling 2.6). Cubren lo que el maestro no nombra
// —ojos, boca, dientes, manos, dorsales, parpadeo de texturas, fantasmas— y se
// dicen como cualidad de cada fotograma, que es la forma que el modelo sigue
// mejor (regla del sitio: el modelo se fija en lo que se le prohíbe).
export const FIDELITY_GUARD_CLAUSE =
    'In every frame the eyes stay clear and symmetrical, mouths and teeth natural, skin real, hands with five fingers and limbs complete; '
    + 'race bib numbers, clothing, wheelchairs and sports gear stay identical; faces and textures hold steady with no flicker, ghosting, warping or morphing, nobody is duplicated or fades, and the motion stays restrained.';

// El invariante de COMPOSICIÓN del bloque base (v4.1029), sin la cámara: en
// el peldaño `camara` la cámara SÍ se mueve, y decir «fija» lo contradiría.
export const COMPOSITION_INVARIANT =
    'Use only this single photograph as one continuous scene filling the whole frame: upright, unmirrored, in its original composition, and shown exactly once.';

// ─── «Living Moment Animation» (v4.1418) ────────────────────────────────────
//
// Prompt maestro y negativo del cliente, palabra por palabra. Supersede como
// BASE al maestro de v4.1415 (que priorizaba quietud: «keep the people
// visually static»): ahora la regla es animar el instante sin cambiar a las
// personas. El de v4.1415 se conserva exportado por trazabilidad.
export const LIVING_MOMENT_PROMPT =
    'Transform the reference photograph into a living, authentic, photorealistic cinematic moment. '
    + 'The photograph represents a single captured instant within a real-world scene. Generate a natural continuation of that exact moment, as if a professional camera had recorded the scene for several seconds. '
    + 'Create genuine internal motion within the scene. People must exhibit contextually appropriate human movements, including subtle breathing, natural blinking, facial expressions, head movements, body gestures, posture adjustments and realistic interactions whenever appropriate. '
    + 'Animate relevant environmental elements and objects according to the physical conditions of the original photograph. '
    + 'All movements must be temporally coherent, anatomically accurate, physically plausible and consistent with the original activity. '
    + 'Preserve the original identities, facial characteristics, apparent ages, body proportions, clothing, accessories, equipment, spatial relationships and essential composition. '
    + 'Maintain every relevant person and object throughout the scene. '
    + 'Do not replace, reconstruct or redesign the original people. '
    + 'Use restrained and natural motion when the scene contains multiple people, complex anatomy, partially occluded subjects or specialized equipment. '
    + 'Camera motion may enhance the cinematic result, but must never be the only source of motion. '
    + 'The output must look like an authentic short video recording of the photographed moment, not a still photograph being moved across the screen. '
    + 'Maintain realistic lighting, photographic texture, environmental continuity and stable visual details across all frames. '
    + 'Generate a living moment, not an animated slideshow.';

// Las mismas cláusulas, en menos caracteres: viaja cuando el maestro íntegro
// (≈1700) no cabe junto al plan de movimiento y el censo en los 2500 de Kling.
export const LIVING_MOMENT_PROMPT_COMPACT =
    'Turn the reference photograph into a living, photorealistic cinematic moment: the natural continuation of that exact instant, as if a camera had recorded it for several seconds. '
    + 'Create genuine internal motion — breathing, blinking, expressions, head movements, gestures, posture adjustments and interactions where they fit — and animate the environment and objects as physics allows. '
    + 'Every movement is temporally coherent, anatomically accurate and true to the activity. '
    + 'Preserve identities, faces, apparent ages, body proportions, clothing, accessories, equipment, spatial relationships and composition; every person and object stays, nobody is replaced or redesigned. '
    + 'Keep motion restrained with many people, occlusions or specialized equipment. Camera motion may add to it but is never the only motion. '
    + 'Stable light, texture and detail in every frame: a living moment, not a slideshow.';

export const LIVING_MOMENT_NEGATIVE_PROMPT =
    'Static photograph, frozen subjects, still image slideshow, Ken Burns effect, camera-only movement, zoom-only animation, pan-only animation, artificial parallax as the only motion, '
    + 'facial distortion, face morphing, identity drift, face replacement, altered facial features, age changes, deformed anatomy, extra limbs, missing limbs, fused fingers, distorted hands, '
    + 'unnatural body movement, disappearing people, duplicated people, hallucinated people, object replacement, equipment deformation, wheelchair deformation, distorted wheels, clothing mutation, '
    + 'jersey mutation, bib number changes, unnatural expressions, excessive gestures, flickering, temporal instability, rubber-like movement, texture warping, unrealistic physics, sudden background changes, '
    + 'invented objects, artificial transitions, cartoon motion, plastic skin, aggressive face restoration.';

// El negativo INTEGRADO en el prompt para los modelos sin campo propio (Kling
// 2.6), dicho como cualidad de cada fotograma — la forma que el modelo sigue
// mejor (regla del sitio). Cubre lo que el maestro no nombra.
export const LIVING_GUARD_CLAUSE =
    'The motion lives inside the scene, never only in the camera; nobody stays frozen like a still photograph. '
    + 'In every frame faces keep their exact features and age, skin stays real, hands have five separate fingers and limbs are complete; '
    + 'wheelchairs, wheels, equipment, jerseys and race bib numbers keep their exact shape; nobody appears, disappears or is duplicated; '
    + 'textures and background stay stable, with no flicker, warping, rubbery or cartoon-like motion.';

/** Las frases del PLAN DE MOVIMIENTO de una foto (`analysis.motionPlan`). */
export const motionPlanClauses = (plan = null) => {
    if (!plan || typeof plan !== 'object') return [];
    const clean = (t, n = 240) => (typeof t === 'string' && t.trim() ? t.trim().slice(0, n) : null);
    return [
        clean(plan.primary) && `Main subjects: ${clean(plan.primary)}`,
        clean(plan.secondary) && `Background people: ${clean(plan.secondary, 180)}`,
        clean(plan.environment) && `Environment: ${clean(plan.environment, 180)}`,
        clean(plan.objects) && `Objects: ${clean(plan.objects, 180)}`
    ].filter(Boolean).map(t => (/[.!]$/.test(t) ? t : `${t}.`));
};

// ─── El bloque BASE del prompt image-to-video (v4.1029) ─────────────────────
//
// Es el invariante del pipeline y va PRIMERO en todo prompt de escena, con
// cualquier estrategia y cualquier preset: una sola fotografía, una sola
// escena, animar lo que ya existe sin reinterpretar. La instrucción concreta
// de cada escena se AGREGA después y nunca lo reemplaza. No entra en el
// recorte por presupuesto: si el prompt no cabe, cae lo demás.
//
// En positivo, como todo prompt del sitio (la lista de exclusiones vive en
// `COMPOSITION_NEGATIVE_TERMS` y `MOTION_NEGATIVE_TERMS`, en su campo).
export const SCENE_BASE_PROMPT =
    'Animate only this single photograph as one continuous scene filling the whole frame: upright, unmirrored, in its original framing, '
    + 'and shown exactly once. Every person, object, sign, logo and text stays as photographed, in the same place and number. '
    + 'The camera is fixed; the life is subtle, realistic motion of what is already in the picture.';

// La cláusula de personas de la estrategia CONSERVADORA (v4.1028). En positivo,
// como todo el prompt: dice qué se sostiene y qué vive, no qué se prohíbe.
export const CONSERVATIVE_PEOPLE_CLAUSE =
    'The people hold the exact pose the photograph captured, as if the shutter had stayed open a few seconds longer: '
    + 'every hand stays where it is, whatever is being held stays held by that same person, nobody hands anything over, '
    + 'nobody steps, turns around or changes place, and everyone who is in the photograph stays in the frame for the whole clip, '
    + 'in the same spot. The life is in the stillness: they breathe, they blink, their weight settles, a smile holds, '
    + 'and hair and fabric stir with the air, each person on their own quiet timing.';

// ─── Prompts ───────────────────────────────────────────────────────────────
//
// Cortos y en positivo, igual que en el resto del sitio. Aprendizaje del
// Generador de Publicaciones (ver CLAUDE.md): las listas de prohibiciones son
// contraproducentes — el modelo se obsesiona con lo prohibido.
//
// Por eso "que no deforme el logo" se escribe como "el logotipo se mantiene
// exactamente como está". Es la misma indicación, dicha como cualidad.
//
// `analysis` es lo que devolvió el director para esta escena. Cuando detecta
// marca, texto o producto, la frase de conservación se vuelve más específica:
// es el único momento en que el prompt crece, y crece nombrando lo que se
// conserva, no lo que se prohíbe.
export const buildScenePrompt = ({
    style = DEFAULT_MOTION_STYLE,
    durationSec = DEFAULT_SCENE_SEC,
    analysis = null,
    withAudio = false,
    musicStyle = DEFAULT_MUSIC_STYLE,
    intensity = DEFAULT_MOTION_INTENSITY,
    strictPeople = null,
    // La ESTRATEGIA (v4.1028). `narrativo` es el prompt de siempre, sin cambiar
    // una palabra: las pruebas de las treinta versiones anteriores siguen
    // valiendo. `conservador` sostiene la pose y deja vivir el ambiente — es el
    // segundo peldaño de la escalera de recuperación y el primero cuando el
    // preflight ve una transferencia de objeto o un grupo denso.
    strategy = DEFAULT_SCENE_STRATEGY,
    // Las instrucciones del usuario (v4.1404), ya recortadas por
    // `videoEditorNote`. Se SUMAN al prompt y entran en su presupuesto: se
    // recortan antes que el censo y nunca lo desplazan.
    editorNote = null,
    // El ESTILO DE ANIMACIÓN (v4.1415). Con un modo, el prompt se arma sobre
    // el prompt MAESTRO del cliente; sin él (llamadas antiguas y pruebas de
    // treinta versiones) queda el prompt de siempre. El peldaño `camara`
    // siempre usa el armado nuevo: no existía antes.
    mode = null,
    // El movimiento de cámara complementario (intensidad cinematográfica).
    cameraMove = null,
    // v4.1418 — las correcciones del diagnóstico del intento anterior y las
    // instrucciones que la persona escribió al regenerar ESTA escena.
    corrections = null,
    sceneNote = null
} = {}) => {
    const s = MOTION_STYLES[style] || MOTION_STYLES[DEFAULT_MOTION_STYLE];
    const strict = strictPeopleFor(analysis, strictPeople);
    const conservative = strategy === 'conservador';
    // Las tres frases del mapa de sujetos se arman abajo y se ensamblan al
    // final, porque son las que se sacrifican primero si el prompt no cabe.
    let census = null, subjectMap = null, occlusion = null;
    const parts = [
        // El invariante del pipeline (v4.1029): una fotografía, una escena,
        // derecha y entera, animar lo que ya existe. Va PRIMERO y no se recorta.
        SCENE_BASE_PROMPT,
        // «documentary», no «cinematic» (v4.672). La palabra importa: pedirle a
        // un modelo generativo un plano «cinematográfico» es invitarlo a añadir
        // lo que él entiende por cine —destellos, halos, partículas, luz
        // dramática—, y eso apareció de verdad en piezas institucionales. El
        // registro que se busca acá es el de un documental.
        // «This is the moment the photograph was taken, filmed» dice en una
        // frase lo que se pide: que la escena TRANSCURRA. La versión anterior
        // decía «animated from the provided photograph», que un modelo puede
        // satisfacer moviendo sólo la cámara — y eso es lo que salía.
        `A ${Math.round(durationSec)}-second documentary video: this is the moment the photograph was taken, filmed as it happened.`,
        // La cadencia se declara aparte y en positivo. No basta con decir «N
        // segundos de tiempo real» junto a la duración: hay que afirmar que lo
        // que se ve OCUPA esos segundos, o el modelo entrega un resumen
        // comprimido de un momento más largo — que es el time-lapse reportado.
        `Everything happens at the speed it happens in life: ${Math.round(durationSec)} unhurried seconds of that moment, at natural human cadence, evenly paced from the first frame to the last.`,
        // CONTINUIDAD (v4.716). Es lo que separa un vídeo de una secuencia de
        // poses, y lo que faltaba: un clip con movimiento pequeño pero A RATOS
        // se lee como fotogramas sueltos —los pocos cambios que ocurren
        // aparecen como saltos sobre una imagen quieta—. La amplitud del
        // movimiento no arregla eso; la continuidad sí. Se pide en positivo y
        // por separado de la cadencia: «despacio» y «sin pausas» son
        // compatibles, y hacen falta las dos.
        'The motion is continuous film, not a series of still poses: at every instant something is already moving, and each movement flows into the next without stopping or holding.',
        // La identidad es lo que NO cambia. Ojo con el alcance: se enumeran
        // atributos y encuadre, NO el movimiento. Confundir las dos cosas fue
        // el error de v4.672: pedir que «todo lo demás se quede quieto»
        // congelaba la escena entera.
        'Everyone and everything stays exactly who and what they are: the same faces, ages, hair, glasses, clothing, badges and lanyards, the same room, furniture, colours and light. The camera keeps the same framing as the photograph.',
        // Sobriedad institucional, dicha EN POSITIVO. La regla del sitio es no
        // enumerar prohibiciones —el modelo se obsesiona con lo prohibido—, así
        // que en vez de «sin humo ni chispas» se afirma qué luz y qué aire hay:
        // los del original, y ninguno más.
        'The only light is the light already in the photograph, the air stays clear, and nothing is added to the room that was photographed.'
    ];

    // ── El inventario de la escena (v4.785) ──
    //
    // Nombra las COSAS que hay —edificios, árboles, vehículos, señales,
    // escombros— para fijarlas. Hasta v4.784 sólo se reforzaba marca, texto,
    // personas y naturaleza: en un plano de escombros, sin nada de eso, quitar
    // un árbol o reordenar un edificio no contradecía ninguna instrucción del
    // prompt. Lo que no se nombra, el modelo lo trata como negociable.
    //
    // Se dice en positivo y con la posición que vio el análisis: «the collapsed
    // building on the right stays on the right». Es la misma técnica del mapa
    // de sujetos, aplicada al decorado.
    let inventory = null;
    if (Array.isArray(analysis?.inventory) && analysis.inventory.length) {
        const items = analysis.inventory
            .filter(t => typeof t === 'string' && t.trim())
            .slice(0, 6)
            .map(t => t.trim().slice(0, 100));
        if (items.length) {
            inventory = `The scene keeps everything it holds, each thing in its place: ${items.join('; ')}. Nothing is added to the scene, nothing is removed from it, and nothing trades places.`;
        }
    }

    // ── El mapa de INTERACCIONES (v4.797) ──
    //
    // La dirección de cada acción, fijada en positivo. Es la corrección del
    // defecto reportado con el comedor: la fila que RECIBÍA mercados terminó
    // entregándolos — la animación invirtió los roles. La foto es la verdad
    // semántica, no sólo la visual: quien entrega sigue entregando, quien
    // recibe sigue recibiendo, y cada objeto se queda con quien lo sostiene.
    let interactions = null;
    if (Array.isArray(analysis?.interactions) && analysis.interactions.length) {
        const acts = analysis.interactions
            .filter(i => i && i.from && i.action && i.to)
            .slice(0, 3)
            .map(i => `${i.from} keeps ${String(i.action).replace(/^keeps /, '')} ${i.to}`);
        if (acts.length) {
            interactions = conservative
                // Conservador: la acción se SOSTIENE en el instante de la foto.
                // No transcurre, así que no puede invertirse ni avanzar hacia
                // una entrega que la fotografía no muestra.
                ? `Every interaction is held at the instant of the photograph and does not progress: ${acts.join('; ')}. `
                  + 'Nothing changes hands, nothing moves further along, no one steps forward to give or to receive: the hands and the objects stay exactly where the photograph shows them.'
                : `The direction of every interaction stays exactly as photographed: ${acts.join('; ')}. `
                  + 'Whoever is giving keeps giving, whoever is receiving keeps receiving, every object stays with the person holding it, and anyone waiting in line stays in line.';
        }
    }

    // Refuerzo específico según lo que trae la escena. Cada rama nombra lo que
    // se conserva y, cuando corresponde, a qué se le permite moverse.
    if (analysis?.hasBrand || analysis?.hasText) {
        // Sin la última frase esto contradecía la rama de personas: «sólo la
        // cámara se mueve» le dice al modelo que congele a la gente. Lo que hay
        // que fijar es el DIBUJO de la marca, no la escena a su alrededor.
        parts.push('Logos, wordmarks, badges and text stay pixel-exact and legible, keeping their typography, colours and proportions, and never redraw themselves even while the person wearing them moves.');
    }
    if (analysis?.hasPeople && conservative) {
        // ── La estrategia CONSERVADORA (v4.1028) ──
        //
        // No se le pide a nadie que haga nada: se sostiene la pose que la
        // fotografía capturó, como si el obturador hubiera quedado abierto
        // unos segundos más. Lo que vive es lo que no puede invertir una
        // acción ni hacer desaparecer a nadie —respiración, parpadeo, el peso
        // que se acomoda, la tela y el pelo con el aire—. Se dice en positivo
        // y se dice DÓNDE queda cada cosa: es el prompt que se manda cuando el
        // narrativo ya demostró, midiendo, que este motor no sostiene la
        // acción de esta foto.
        parts.push(CONSERVATIVE_PEOPLE_CLAUSE);
        parts.push('Their faces stay the same faces throughout, and their hands keep five fingers and their natural shape.');
    } else if (analysis?.hasPeople) {
        // La cantidad de acciones la fija la INTENSIDAD, no el prompt fijo.
        // Enumerar de más es lo que produce el efecto de cámara rápida: el
        // modelo comprime todo lo que se le pide en los segundos que tiene.
        const level = MOTION_INTENSITY[intensity] || MOTION_INTENSITY[DEFAULT_MOTION_INTENSITY];
        parts.push(`The people behave as they did in that moment. ${level.clause}`);
        parts.push(
            'Each person moves on their own timing, never all together, so the group looks alive rather than posed.'
        );
        // El límite va aparte y es sobre la IDENTIDAD, no sobre el movimiento.
        parts.push('Their faces stay the same faces throughout, and their hands keep five fingers and their natural shape.');
    }
    if (analysis?.hasPeople) {
        // ── Mapa de sujetos (v4.705) ──
        //
        // Fija el CENSO de la escena. Es la pieza que faltaba: el prompt decía
        // que cada persona conserva su identidad, pero no decía CUÁNTAS
        // personas hay, así que añadir una no contradecía nada de lo pedido.
        //
        // Se dice en positivo —«hay exactamente N y son esas N»— y se enumeran
        // los sujetos con su descripción para que el modelo tenga un anclaje
        // por persona a lo largo del clip, que es lo que pide un identificador
        // temporal estable en un motor que no expone ninguno.
        if (strict) {
            const n = Number(analysis?.personCount);
            census = Number.isFinite(n) && n > 0
                ? `Exactly ${n} ${n === 1 ? 'person is' : 'people are'} in this photograph, and exactly ` +
                  `${n === 1 ? 'that same person is' : `those same ${n} people are`} in every frame of the clip, first to last: the count stays ${n}, and each keeps their own place and their own face.`
                : 'The clip holds exactly the people who are in the photograph, the same ones from the first frame to the last: the count stays as it is.';

            const list = Array.isArray(analysis?.subjects)
                ? analysis.subjects.filter(t => typeof t === 'string' && t.trim()).slice(0, 5)
                : [];
            if (list.length) {
                subjectMap = `They are: ${list.map(t => t.trim().slice(0, 80)).join('; ')}. Each stays that same person in that same place.`;
            }

            // Oclusión. Es el mecanismo concreto del defecto reportado: lo que
            // la foto tapa es lo que el motor completa e inventa. Se pide en
            // positivo —lo oculto SIGUE oculto—, que además es lo que hay que
            // conservar para que el plano se lea igual.
            occlusion = 'What the photograph hides stays hidden: a face behind a shoulder stays behind that shoulder, and whatever the frame cuts off stays cut off. What cannot be seen simply stays out of view.';
        }
    } else if (strict) {
        // ── El censo CERO (v4.785) ──
        //
        // Una fotografía SIN personas también tiene censo: cero. Hasta v4.784
        // esta rama no existía y es la que faltó en el caso reportado con
        // capturas — una foto de escombros producía un clip con tres
        // rescatistas, porque el prompt no decía una sola palabra sobre
        // personas y el motor «pobló» la escena como puebla cualquier calle.
        //
        // Se dice en positivo y con el porqué —el lugar está vacío TAL COMO se
        // fotografió—, que es lo que el modelo respeta mejor que una
        // prohibición seca. La lista negra va aparte, en su campo negativo,
        // como siempre.
        census = 'There are no people in this photograph, and there are none in any frame of the clip: the place is exactly as empty of people as it was photographed, from the first frame to the last.';
        occlusion = 'Nothing emerges from behind the rubble, the trees, the vehicles or the edges of the frame: what the photograph shows is all there is.';
    }
    // Ambiente. Es sabor: da vida al fondo, pero es lo primero que sobra si el
    // prompt no cabe.
    //
    // OJO: la frase de interior nombraba «anyone in the background carries on»
    // y «loose hair moves» SIN mirar si había personas. Sobre una foto vacía
    // eso es una INVITACIÓN a poblar el fondo — contribuyó al caso reportado
    // (tres rescatistas inventados en una foto de escombros sin gente). Desde
    // v4.785 el ambiente sin personas sólo nombra materia: polvo, tela, luz.
    const ambience = analysis?.hasNature
        ? (analysis?.hasPeople
            ? 'The air moves through the scene: leaves and branches sway, flags and fabric ripple, loose hair drifts, water carries small ripples, and clouds slide slowly across the sky.'
            : 'The air moves through the empty scene: leaves and branches sway, loose fabric and debris stir slightly, dust drifts, water carries small ripples, and clouds slide slowly across the sky.')
        : (analysis?.hasPeople
            // Interior: también hay vida, sólo que menos. Sin esta rama, una
            // escena de salón quedaba con las personas moviéndose sobre un
            // fondo muerto.
            ? 'Indoors the scene still lives: fabric and lanyards settle, loose hair moves, and anyone in the background carries on with what they were doing.'
            // ── Una escena SIN personas también cobra vida (v4.796) ──
            //
            // El cliente lo pidió con estas palabras: «no necesariamente tiene
            // que tener personas; el entorno o el contexto de la imagen debe
            // cobrar vida». La cláusula anterior era corta y genérica —«fabric
            // settles, dust drifts»— y un modelo la cumple con un temblor
            // mínimo. Se nombran las cosas que de verdad se mueven en una foto
            // de exteriores o de escombros y se exige que el movimiento sea
            // CONTINUO, que es lo que separa un vídeo de una foto con temblor.
            // Sigue siendo positivo y sin inventar: sólo actúa sobre lo que la
            // fotografía ya muestra.
            : 'The scene is fully alive even with nobody in it, and something is '
              + 'always in motion: dust and fine particles drift through the air, '
              + 'smoke or haze rises and thins, loose fabric, tarpaulins and plastic '
              + 'sheeting lift and settle, leaves and branches sway, hanging cables, '
              + 'flags and cloth swing, water runs or ripples, and light shifts across '
              + 'the surfaces. Only the things already visible in the photograph move; '
              + 'nothing new enters the frame.');

    // Lo que hace ESTA foto en concreto, según lo que vio el análisis. Va antes
    // que la cámara porque es la instrucción principal: sin ella, las tres
    // escenas reciben la misma descripción genérica y se mueven igual.
    // En CONSERVADOR el hint no viaja: es la instrucción de acción por foto
    // —qué hacen las manos, hacia dónde van— y es justo lo que el peldaño
    // conservador existe para no pedir. El ambiente sigue viajando.
    const hint = analysis?.motionHint && !conservative ? String(analysis.motionHint) : null;

    // Un estilo sin motor no tiene descripción de cámara: su movimiento lo hace
    // FFmpeg sobre la foto, no un modelo. El prompt no llega a usarse, pero
    // escribir «Camera: null» sería basura guardada en la fila de la escena.
    //
    // La cámara se declara QUIETA y el movimiento se atribuye a la escena. Es el
    // punto del módulo: un desplazamiento de cámara sustituyendo a la animación
    // da una fotografía con paneo, que es justo lo que no se quiere. Se dice en
    // la misma frase para que no queden como dos ideas sueltas que el modelo
    // pueda promediar.
    const camera = s.camera
        ? `${s.camera}, so every bit of movement in the shot comes from the people and the room themselves, never from the lens: ${s.motion}, ${s.pacing}.`
        : null;

    // El audio nativo sólo se pide si el motor lo tiene Y no vamos a poner
    // música encima: dos pistas compitiendo es peor que ninguna. Cuando hay
    // banda sonora del montaje, los clips se piden mudos a propósito.
    const audio = withAudio
        ? `Audio: a quiet ambient bed matching the scene, ${MUSIC_STYLES[musicStyle]?.mood || 'calm'}, with no speech.`
        : 'The clip itself carries no speech and no music; the soundtrack is added in the edit.';

    // ── Presupuesto de longitud (v4.705) ──
    //
    // Kling declara un tope de 2500 caracteres para el prompt. Con el mapa de
    // sujetos y la oclusión, el peor caso medido —ocho personas descritas,
    // marca, texto y naturaleza— se pasa, y un prompt rechazado es un Reel que
    // no se genera. Mandarle a un modelo algo que no acepta es exactamente lo
    // que rompió el módulo en v4.645, así que se acota acá en vez de
    // descubrirlo en producción. `REEL_PROMPT_MAX_CHARS` corrige el tope por
    // entorno si resulta ser otro, sin desplegar.
    //
    // El recorte tiene ORDEN y sacrifica primero lo menos cargante:
    //   1. la frase de ambiente — da vida al fondo, pero es sabor;
    //   2. el mapa de sujetos — refuerza el censo, que va aparte y se conserva;
    //   3. el `motionHint`, RECORTADO por la última palabra entera y nunca
    //      eliminado: es la instrucción de ESTA foto, y sin ella las tres
    //      escenas se mueven igual.
    //
    // El censo y la oclusión no se tocan: son lo que se añadió para resolver el
    // defecto, y recortarlos sería dejar de hacer lo que se dice que se hace.
    // Lo que se deja fuera queda anotado en consola — un recorte silencioso
    // convierte «lo pedimos» en una afirmación falsa.
    //
    // El bloque negativo NO entra en este presupuesto: viaja en su propio campo
    // (`buildSceneNegativePrompt`), que en Kling tiene su propio tope de 2500.
    // Inline consumía 640 de los 2500 del positivo —el 26 %— y empujaba fuera
    // frases afinadas a lo largo de treinta versiones.
    const limit = Number(process.env.REEL_PROMPT_MAX_CHARS) || 2500;
    const trimWords = (t, n) => {
        if (t.length <= n) return t;
        const cut = t.slice(0, n);
        const sp = cut.lastIndexOf(' ');
        return (sp > n * 0.6 ? cut.slice(0, sp) : cut).trimEnd();
    };

    const note = typeof editorNote === 'string' && editorNote.trim()
        ? `Editor's direction, applied within everything above: ${editorNote.trim()}`
        : null;
    // ── El armado sobre el prompt MAESTRO (v4.1415) ──
    //
    // Mismas piezas de escena —censo, oclusión, interacciones, inventario,
    // marca, instrucciones— sobre la base que pidió el cliente: el maestro
    // primero, la composición, el peldaño (cuánto se mueven las personas), y
    // al final la cláusula que integra el prompt negativo. El censo, la
    // oclusión, las interacciones y esa cláusula no se recortan nunca.
    if (mode || strategy === 'camara') {
        // ── El armado «Living Moment» (v4.1418) ──
        //
        // Sobre el prompt maestro del cliente: la composición, el plan de
        // movimiento de ESTA foto (sujetos, fondo, entorno, objetos), la
        // intensidad, la cámara como complemento, las correcciones del
        // diagnóstico y las instrucciones de la persona; al final, el censo,
        // la oclusión, las interacciones y el negativo integrado, que no se
        // recortan. «Sólo cámara» (v4.1415) ya no existe: se arma como
        // movimiento localizado.
        const dur = Math.round(durationSec);
        const localized = conservative || strategy === 'camara';
        const people = Boolean(analysis?.hasPeople);
        const level = MOTION_INTENSITY[intensity] || MOTION_INTENSITY[DEFAULT_MOTION_INTENSITY];
        const planClauses = motionPlanClauses(analysis?.motionPlan);
        const peopleClauses = [];
        if (people) {
            if (localized) {
                peopleClauses.push('The people keep the posture the photograph shows, and they are clearly alive within it: they breathe, blink, turn their heads slightly, their smiles evolve, their weight settles and their hair and clothing move, each on their own timing. Whatever is being held stays with the same person.');
            } else {
                peopleClauses.push(`The people behave as they did in that moment. ${level.clause}`);
                peopleClauses.push('Each person moves on their own timing, never all together.');
            }
        }
        const camera = intensity === 'cinematografica' && !localized
            ? `The camera adds ${cameraMove || CAMERA_MOVES[0]}, but the people and the scene keep moving on their own: the motion would still be visible with a locked-off camera.`
            : 'The camera is steady, at most a subtle handheld feel: all the visible motion comes from inside the scene.';
        const cadence = `A ${dur}-second clip at the speed of real life, evenly paced from the first frame to the last, as continuous film rather than a series of poses.`;
        const brandClause = (analysis?.hasBrand || analysis?.hasText)
            ? 'Logos, wordmarks, badges and text stay pixel-exact and legible, keeping their typography, colours and proportions.'
            : null;
        const items = Array.isArray(analysis?.identityItems)
            ? analysis.identityItems.filter(t => typeof t === 'string' && t.trim()).slice(0, 4).map(t => t.trim().slice(0, 90))
            : [];
        const itemsClause = items.length ? `These stay exactly as photographed in every frame: ${items.join('; ')}.` : null;
        const fixes = Array.isArray(corrections) ? corrections.filter(t => typeof t === 'string' && t.trim()).slice(0, 4) : [];
        const fixClause = fixes.length ? `Correction from the previous attempt: ${fixes.join(' ')}` : null;
        const userScene = typeof sceneNote === 'string' && sceneNote.trim()
            ? `Requested for this scene, within everything above: ${sceneNote.trim().slice(0, 400)}`
            : null;
        // Sin plan de movimiento (análisis anterior a v4.1418) se usa el hint.
        const hintFid = planClauses.length ? null : (localized ? null : hint);
        const assemble = ({ compact = false, withSubjects = true, withAmbience = true, withInventory = true, withPlanBg = true, hintChars = Infinity, withNote = true, withCadence = true, withAudio = true } = {}) => [
            compact ? LIVING_MOMENT_PROMPT_COMPACT : LIVING_MOMENT_PROMPT,
            COMPOSITION_INVARIANT,
            withCadence ? cadence : null,
            ...peopleClauses,
            ...(withPlanBg ? planClauses : planClauses.slice(0, 1)),
            hintFid ? (hintChars === Infinity ? hintFid : trimWords(hintFid, hintChars)) : null,
            camera,
            fixClause,
            userScene,
            brandClause,
            itemsClause,
            withInventory ? inventory : null,
            withAmbience && !planClauses.length ? ambience : null,
            withNote ? note : null,
            withAudio ? audio : null,
            census,
            withSubjects ? subjectMap : null,
            occlusion,
            interactions,
            LIVING_GUARD_CLAUSE
        ].filter(Boolean).join(' ');
        // Orden del recorte: el ambiente genérico; el maestro a su versión
        // compacta; el mapa de sujetos; el inventario; el plan del fondo y
        // entorno (se conserva el de los sujetos); el hint; la nota del Reel;
        // la cadencia y el audio. El plan de los sujetos, las correcciones, las
        // instrucciones de la escena y el núcleo nunca.
        const fidSteps = [
            {},
            { withAmbience: false },
            { withAmbience: false, compact: true },
            { withAmbience: false, compact: true, withSubjects: false },
            { withAmbience: false, compact: true, withSubjects: false, withInventory: false },
            { withAmbience: false, compact: true, withSubjects: false, withInventory: false, withPlanBg: false, hintChars: 90 },
            { withAmbience: false, compact: true, withSubjects: false, withInventory: false, withPlanBg: false, hintChars: 90, withNote: false },
            { withAmbience: false, compact: true, withSubjects: false, withInventory: false, withPlanBg: false, hintChars: 90, withNote: false, withCadence: false, withAudio: false }
        ];
        let out = assemble();
        for (let i = 1; i < fidSteps.length && out.length > limit; i++) {
            console.warn(`[REEL] prompt «Living Moment» de ${out.length} caracteres sobre el tope de ${limit}: se recorta (paso ${i}).`);
            out = assemble(fidSteps[i]);
        }
        if (out.length > limit) {
            const core = [COMPOSITION_INVARIANT, ...peopleClauses, planClauses[0], camera, fixClause, userScene, itemsClause, census, occlusion, interactions, LIVING_GUARD_CLAUSE].filter(Boolean).join(' ');
            console.warn(`[REEL] prompt «Living Moment» aún de ${out.length} caracteres: se recorta el maestro compacto.`);
            out = `${trimWords(LIVING_MOMENT_PROMPT_COMPACT, Math.max(0, limit - core.length - 1))} ${core}`.trim().slice(0, limit);
        }
        return out;
    }

    const build = ({ withSubjects = true, withAmbience = true, withInventory = true, hintChars = Infinity, withNote = true } = {}) => [
        ...parts,
        // El inventario va pegado a la identidad, antes del ambiente: es la
        // lista de lo que NO es negociable, y lo que va primero pesa más.
        withInventory ? inventory : null,
        withAmbience ? ambience : null,
        hint ? (hintChars === Infinity ? hint : trimWords(hint, hintChars)) : null,
        withNote ? note : null,
        camera,
        audio,
        census,
        withSubjects ? subjectMap : null,
        occlusion,
        // Las interacciones van con el núcleo que NO se recorta, junto al censo
        // y la oclusión: invertir quién entrega y quién recibe es una falsedad
        // del mismo orden que una persona inventada, y la cláusula que lo
        // impide no puede ser la que se sacrifica cuando el prompt no cabe.
        interactions
    ].filter(Boolean).join(' ');

    // Orden del recorte (v4.785): el ambiente sigue siendo lo primero que
    // sobra; el inventario cae DESPUÉS del mapa de sujetos y antes que el
    // motionHint — las personas importan más que el decorado, y el hint es lo
    // único que distingue el movimiento de ESTA foto. El censo y la oclusión
    // no se tocan nunca, como siempre.
    const steps = [
        {},
        { withAmbience: false },
        { withSubjects: false, withAmbience: false },
        { withSubjects: false, withAmbience: false, withInventory: false },
        { withSubjects: false, withAmbience: false, withInventory: false, hintChars: 90 },
        // La nota del usuario cae ANTES que la descripción fija: es una
        // preferencia; lo que no se negocia (censo, oclusión, cámara) va primero.
        { withSubjects: false, withAmbience: false, withInventory: false, hintChars: 90, withNote: false }
    ];
    let prompt = build();
    for (let i = 1; i < steps.length && prompt.length > limit; i++) {
        console.warn(`[REEL] prompt de ${prompt.length} caracteres sobre el tope de ${limit}: se recorta (paso ${i}).`);
        prompt = build(steps[i]);
    }
    if (prompt.length > limit) {
        // Última red. Se recorta la descripción fija y se vuelven a pegar el
        // censo y la oclusión, que van al final y no se sacrifican.
        // La cámara fija va con el núcleo (v4.1029): sin ella el motor
        // devuelve la salida más barata —la foto con paneo—.
        const keep = [camera, census, occlusion, interactions].filter(Boolean).join(' ');
        console.warn(`[REEL] prompt de ${prompt.length} caracteres aún sobre el tope de ${limit}: se recorta la descripción fija.`);
        // El bloque base tampoco se recorta: se separa, se recorta el resto y
        // se vuelve a pegar delante (v4.1029).
        const rest = prompt.startsWith(SCENE_BASE_PROMPT) ? prompt.slice(SCENE_BASE_PROMPT.length).trimStart() : prompt;
        prompt = `${SCENE_BASE_PROMPT} ${trimWords(rest, Math.max(0, limit - SCENE_BASE_PROMPT.length - keep.length - 2))} ${keep}`.trim();
    }
    return prompt;
};

/**
 * El prompt negativo de la escena, para el campo `negative_prompt` del motor.
 *
 * Va SEPARADO del positivo por dos motivos y los dos importan:
 *
 *   · Presupuesto. Kling da 2500 caracteres al prompt y otros 2500 al negativo.
 *     Inline, esta lista se comía 640 del positivo —el 26 %— y expulsaba frases
 *     afinadas durante treinta versiones. En su campo no cuesta nada.
 *   · Regla del sitio. Los prompts se escriben en POSITIVO porque el modelo se
 *     obsesiona con lo prohibido; mezclar una lista de veinte negaciones dentro
 *     de la descripción de la escena es exactamente lo que produce esa
 *     fijación. En un campo aparte el modelo la lee como lo que es.
 *
 * Lleva SIEMPRE el bloque anti-paneo: pedirle a un motor image-to-video que
 * anime una fotografía y recibir la fotografía con la cámara paseando por
 * encima es el fallo del módulo, no un caso raro, y no depende de que haya
 * personas. El bloque de personas se suma cuando corresponde y se puede apagar
 * con `REEL_PEOPLE_NEGATIVE_PROMPT=off`; el anti-paneo no, porque apagarlo
 * significaría aceptar justo lo que el módulo no entrega.
 *
 * Nunca devuelve `null`: siempre hay algo que excluir. Si la pasarela rechaza
 * el campo, `createKieVideoTask` reintenta sin él.
 */
export const buildSceneNegativePrompt = ({ analysis = null, strictPeople = null, strategy = null } = {}) => {
    // El negativo del cliente va PRIMERO (v4.1415). El anti-paneo sólo con la
    // estrategia narrativa: en `conservador` y `camara` las personas quedan
    // quietas A PROPÓSITO, y «immobile people» o «camera pan» contradirían
    // exactamente lo que se pide. Sólo llega a los modelos que declaran el
    // campo (`videoModelCapabilities.js`); Kling 2.6 no lo declara y por eso
    // el prompt principal lleva `FIDELITY_GUARD_CLAUSE`.
    // v4.1418: el negativo «Living Moment» del cliente manda y va PRIMERO
    // (Kling 2.1 Pro admite sólo 500 caracteres y se recorta por el final).
    // Ya incluye lo estático —Ken Burns, sólo cámara, zoom, paneo—, así que
    // el anti-paneo de v4.787 vale para TODA estrategia: ninguna es «quieta».
    void strategy;
    const blocks = [LIVING_MOMENT_NEGATIVE_PROMPT.replace(/\.$/, ''), COMPOSITION_NEGATIVE_PROMPT, MOTION_NEGATIVE_PROMPT];
    if (strictPeopleFor(analysis, strictPeople) && peopleNegativeEnabled()) {
        blocks.push(PEOPLE_NEGATIVE_PROMPT);
    }
    return blocks.join(', ');
};

export const buildReelTitle = ({ organizationName, motionStyle, format }) => {
    const org = String(organizationName || '').trim();
    const styleLabel = (MOTION_STYLES[motionStyle] || MOTION_STYLES[DEFAULT_MOTION_STYLE]).label;
    return `${org ? `${org} · ` : ''}Reel ${styleLabel} ${format}`;
};

// Progreso 0-1 del proyecto, a partir del estado y de cuántas escenas van.
// Vive acá y no en la pantalla para que el número sea el mismo en los dos lados.
export const computeProgress = (status, { scenesReady = 0, scenesTotal = SCENE_COUNT } = {}) => {
    const order = REEL_STATUSES[status]?.order ?? 0;
    if (REEL_STATUSES[status]?.terminal) return 1;

    let progress = 0;
    for (const st of Object.values(REEL_STATUSES)) {
        if (st.order < order) progress += st.weight;
    }
    // Dentro de las etapas por escena, el avance es cuántas terminaron.
    if ((status === 'generating' || status === 'expanding') && scenesTotal > 0) {
        progress += REEL_STATUSES[status].weight * (scenesReady / scenesTotal);
    }
    return Number(Math.min(0.99, progress).toFixed(3));
};
