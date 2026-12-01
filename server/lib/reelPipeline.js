// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — las ocho etapas y la revisión de las fotografías
// v4.1404.0
//
// QUÉ ES. Dos piezas de criterio puro que el controlador consume:
//
//  1. `buildPipelineStages` — el estado de CADA etapa del pipeline, derivado de
//     la fila del proyecto y de sus escenas. No se guarda: se calcula al leer,
//     así no hay un segundo registro que pueda contradecir al primero. Cada
//     etapa dice su estado, su detalle y, cuando hay algo por escena, el de
//     cada escena — que es lo que permite reintentar UNA sin repetir el resto.
//
//  2. La COMPUERTA de revisión — después de adaptar y limpiar las fotos, y
//     ANTES de gastar los créditos de video (los caros), el Reel se detiene en
//     `reviewing_images` hasta que una persona apruebe las fotos procesadas.
//     Sólo se detiene si hay algo que mirar: con todas las fotos intactas no
//     hay comparación que hacer y la pieza sigue sola.
//
// El orden real del motor no es exactamente el de la lista del pedido: la
// DIRECCIÓN (orden, ritmo, estilo por escena) se decide con el análisis, antes
// de adaptar, porque necesita las fotos y no las adaptadas. Las etapas se
// presentan en el orden del pedido y cada una dice su propio estado; por eso
// la 05 puede figurar lista mientras la 03 trabaja, y no es un error.
// ════════════════════════════════════════════════════════════════════

export const PIPELINE_STAGES = [
    { id: 'config',     number: '01', label: 'Configuración del video',   description: 'Formato, fotografías y reglas de edición.' },
    { id: 'analysis',   number: '02', label: 'Análisis visual con IA',    description: 'Composición, protagonistas, dimensiones y elementos gráficos.' },
    { id: 'adaptation', number: '03', label: 'Adaptación y regeneración', description: 'Outpainting, inpainting y optimización visual.' },
    { id: 'validation', number: '04', label: 'Validación de imágenes',    description: 'Resolución, identidad, composición y calidad.' },
    { id: 'direction',  number: '05', label: 'Dirección audiovisual',     description: 'Narrativa, duración, movimientos y transiciones.' },
    { id: 'animation',  number: '06', label: 'Animación de escenas',      description: 'Generación individual de clips mediante IA.' },
    { id: 'post',       number: '07', label: 'Posproducción audiovisual', description: 'Música, branding, transiciones y composición.' },
    { id: 'render',     number: '08', label: 'Renderización final',       description: 'Exportación del video en el formato seleccionado.' }
];

const USABLE = ['ready', 'needs_review', 'fallback_ready'];
const hasClip = (s) => Boolean(s?.videoUrl) && USABLE.includes(s?.status);

// ─── Qué le pasó a la imagen de una escena ─────────────────────────────────
//
// `editAction` lo escribe el motor desde v4.1404; antes sólo había el `action`
// de `planExpansion`, que vale `expand` cuando hubo adaptación.
export const processedActionOf = (report) => {
    if (!report || typeof report !== 'object') return null;
    if (report.editAction === 'expand' || report.editAction === 'edit') return report.editAction;
    if (!report.editAction && report.action === 'expand') return 'expand';
    return null;
};

/**
 * El estado de la IMAGEN de una escena, para la revisión:
 *  · `untouched` — no pasó por ningún modelo (ya cumplía);
 *  · `processing` — el modelo de imagen está trabajando;
 *  · `processed` — hay una versión adaptada/limpia que mirar;
 *  · `reused`    — se reutilizó una versión ya procesada antes (sin créditos);
 *  · `failed`    — se intentó y no salió: se anima la original;
 *  · `declined`  — el usuario apagó la adaptación o eligió la original.
 */
export const imageStateOf = (scene) => {
    const r = scene?.expansionReport || {};
    if (scene?.status === 'expanding') return 'processing';
    if (r.userChoice === 'original') return 'declined';
    // v4.1407: una foto que no pasó el control NO se anima: requiere corrección.
    if (r.stage === 'needs_correction') return 'needs_correction';
    if (r.declined) return 'declined';
    if (scene?.expandedImageUrl && r.reusedFrom) return 'reused';
    if (scene?.expandedImageUrl) return 'processed';
    if (r.failed) return 'failed';
    return 'untouched';
};

/** ¿Hay algo que una persona tenga que mirar en esta escena? */
export const sceneNeedsReview = (scene) => {
    const st = imageStateOf(scene);
    return st === 'processed' || st === 'reused' || st === 'failed' || st === 'processing' || st === 'needs_correction';
};

/**
 * ¿La foto pasó el control de calidad? Los reportes del pipeline anterior
 * (sin `gate`) se consideran aprobables como antes; los del pipeline por
 * etapas, sólo si el control pasó.
 */
export const sceneGatePassed = (scene) => {
    const r = scene?.expansionReport || {};
    if (r.userChoice === 'original') return true;
    if (!sceneNeedsReview(scene)) return true;
    if (r.pipeline >= 2) return r.gate?.passed === true && Boolean(scene?.expandedImageUrl);
    // Reporte del pipeline anterior (v4.1408): sólo una versión procesada
    // existente cuenta como aprobable. Una foto que falló NO —antes se animaba
    // la original en su lugar, que es justo lo que ya no se hace—.
    const st = imageStateOf(scene);
    return st === 'processed' || st === 'reused';
};

export const isSceneImageApproved = (scene) =>
    !sceneNeedsReview(scene) || scene?.expansionReport?.review?.approved === true;

// ─── La compuerta ──────────────────────────────────────────────────────────

/** La revisión está encendida y nadie la aprobó todavía. */
export const isImageReviewPending = (config) =>
    Boolean(config?.imageReview?.enabled) && !config?.imageReview?.approvedAt;

export const reviewSummary = (scenes = []) => {
    const out = { total: scenes.length, toReview: 0, approved: 0, processing: 0, failed: 0, untouched: 0, reused: 0, needsCorrection: 0, gatePassed: 0 };
    for (const s of scenes) {
        const st = imageStateOf(s);
        if (st === 'processing') out.processing += 1;
        if (st === 'failed') out.failed += 1;
        if (st === 'needs_correction') out.needsCorrection += 1;
        if (sceneNeedsReview(s) && sceneGatePassed(s)) out.gatePassed += 1;
        if (st === 'untouched' || st === 'declined') out.untouched += 1;
        if (st === 'reused') out.reused += 1;
        if (sceneNeedsReview(s)) {
            out.toReview += 1;
            if (s?.expansionReport?.review?.approved === true) out.approved += 1;
        }
    }
    out.allApproved = out.toReview === out.approved;
    // Se puede continuar sólo sin fotos en proceso ni en corrección: una foto
    // que no pasó el control no se anima (v4.1407).
    out.canContinue = out.processing === 0 && out.needsCorrection === 0 && out.gatePassed === out.toReview;
    return out;
};

// ─── Las etapas ────────────────────────────────────────────────────────────

const STATUS_STAGE = {
    draft: 'config', queued: 'analysis', analyzing: 'analysis', directing: 'direction',
    expanding: 'adaptation', reviewing_images: 'validation', generating: 'animation',
    scoring: 'post', assembling: 'post', validating: 'render'
};

/**
 * El estado de las ocho etapas.
 *
 * `state`: `pending` · `running` · `waiting` (espera a una persona) · `done` ·
 * `warning` (terminó con algo que mirar) · `error` · `skipped`.
 */
export const buildPipelineStages = (project = {}, scenes = []) => {
    const status = project.status || 'draft';
    const config = project.config || {};
    const terminal = ['ready', 'needs_review', 'incomplete', 'error', 'cancelled'].includes(status);
    const hasAnalysis = Array.isArray(project.analysis) && project.analysis.length > 0;
    const hasDirection = Boolean(project.direction && Array.isArray(project.direction.scenes));
    const processed = scenes.filter(s => processedActionOf(s.expansionReport) || imageStateOf(s) === 'processing' || imageStateOf(s) === 'reused');
    const anyAnimationStarted = scenes.some(s => s.kieJobId || s.videoUrl || ['generating', 'rendering', 'validating'].includes(s.status) || USABLE.includes(s.status));
    const allClips = scenes.length > 0 && scenes.every(hasClip);
    const current = STATUS_STAGE[status] || null;

    const st = {};
    const set = (id, state, detail = null, extra = {}) => { st[id] = { state, detail, ...extra }; };

    // 01 — siempre lista: la pieza existe con su configuración.
    const rules = config.editRules || null;
    set('config', 'done',
        `${project.format || '9:16'} · ${scenes.length || config.sceneCount || '—'} fotografías` +
        (rules ? ` · ${[rules.adaptFormat && 'adaptar', rules.removeOverlays && 'limpiar logotipos', rules.enhanceQuality && 'optimizar'].filter(Boolean).join(', ') || 'sin edición'}` : ''));

    // 02 — análisis.
    if (hasAnalysis) {
        const failed = project.analysis.filter(a => a?.failed).length;
        set('analysis', failed ? 'warning' : 'done',
            failed ? `${failed} de ${project.analysis.length} fotos sin analizar: se usó el criterio por defecto.` : `${project.analysis.length} fotografías analizadas.`);
    } else if (status === 'error' || status === 'cancelled') {
        set('analysis', 'error', project.statusDetail || 'No se pudo analizar.');
    } else {
        set('analysis', current === 'analysis' ? 'running' : 'pending');
    }

    // 03 — adaptación y regeneración, por escena.
    const sceneImages = scenes.map(s => ({
        sceneId: s.id, position: s.position, state: imageStateOf(s),
        action: processedActionOf(s.expansionReport),
        detail: s.expansionReport?.reason || s.expansionReport?.judgement?.reason || null
    }));
    if (!scenes.length) {
        set('adaptation', hasAnalysis ? 'running' : 'pending');
    } else if (scenes.some(s => s.status === 'expanding')) {
        const n = scenes.filter(s => s.status === 'expanding').length;
        set('adaptation', 'running', `Procesando ${n} de ${scenes.length} fotografías.`, { scenes: sceneImages });
    } else if (!processed.length && !scenes.some(s => s.expansionReport?.failed)) {
        set('adaptation', 'skipped', 'Ninguna fotografía necesitó adaptación ni limpieza: no se gastaron créditos de imagen.', { scenes: sceneImages });
    } else {
        const failed = scenes.filter(s => imageStateOf(s) === 'failed').length;
        const reused = scenes.filter(s => imageStateOf(s) === 'reused').length;
        const corr = scenes.filter(s => imageStateOf(s) === 'needs_correction').length;
        if (corr) { set('adaptation', 'warning', `${corr} foto(s) requieren corrección antes de animar.`, { scenes: sceneImages }); }
        else set('adaptation', failed ? 'warning' : 'done',
            [`${processed.length - failed > 0 ? processed.length - failed : 0} procesadas`, reused && `${reused} reutilizadas sin costo`, failed && `${failed} sin adaptar (se anima la original)`].filter(Boolean).join(' · '),
            { scenes: sceneImages });
    }

    // 04 — validación (medición automática + aprobación humana).
    const summary = reviewSummary(scenes);
    if (status === 'reviewing_images') {
        set('validation', 'waiting', `Esperando tu aprobación: ${summary.approved} de ${summary.toReview} fotografías aprobadas.`, { review: summary });
    } else if (st.adaptation.state === 'skipped') {
        set('validation', 'skipped', 'Sin fotografías procesadas que validar.');
    } else if (st.adaptation.state === 'running' || st.adaptation.state === 'pending') {
        set('validation', 'pending');
    } else {
        const approvedAt = config.imageReview?.approvedAt;
        set('validation', summary.failed ? 'warning' : 'done',
            approvedAt ? `Fotografías aprobadas${config.imageReview?.approvedBy ? ` por ${config.imageReview.approvedBy}` : ''}.` : 'Conservación, costuras y personas medidas automáticamente.',
            { review: summary });
    }

    // 05 — dirección.
    if (hasDirection) {
        const d = project.direction;
        set('direction', 'done', `${d.scenes.length} escenas${config.timing?.finalDurationSec ? ` · ${config.timing.finalDurationSec} s` : ''}${d.fromModel === false ? ' · criterio por defecto' : ''}.`);
    } else if (status === 'error' && hasAnalysis) {
        set('direction', 'error', project.statusDetail || null);
    } else {
        set('direction', current === 'direction' ? 'running' : 'pending');
    }

    // 06 — animación, por escena.
    const sceneClips = scenes.map(s => ({
        sceneId: s.id, position: s.position, status: s.status,
        state: hasClip(s) ? (s.status === 'fallback_ready' ? 'warning' : 'done')
            : s.status === 'error' ? 'error'
                : ['generating', 'rendering', 'validating'].includes(s.status) ? 'running' : 'pending',
        detail: s.statusDetail || null
    }));
    if (allClips) {
        const fb = scenes.filter(s => s.status === 'fallback_ready').length;
        set('animation', fb ? 'warning' : 'done', fb ? `${fb} escena(s) con la foto en movimiento, sin IA.` : `${scenes.length} clips listos.`, { scenes: sceneClips });
    } else if (current === 'animation' || (anyAnimationStarted && !terminal)) {
        const ready = scenes.filter(hasClip).length;
        set('animation', 'running', `${ready} de ${scenes.length} clips listos.`, { scenes: sceneClips });
    } else if (terminal && anyAnimationStarted) {
        const broken = scenes.filter(s => !hasClip(s)).length;
        set('animation', 'error', `${broken} escena(s) sin clip. Se pueden reintentar una por una.`, { scenes: sceneClips });
    } else {
        set('animation', 'pending', null, { scenes: sceneClips });
    }

    // 07 — posproducción.
    if (project.videoUrl) {
        set('post', 'done', project.musicUrl ? 'Música, transiciones y composición aplicadas.' : 'Transiciones y composición aplicadas.');
    } else if (current === 'post') {
        set('post', 'running', status === 'scoring' ? 'Componiendo la banda sonora.' : 'Uniendo las escenas.');
    } else if (status === 'error' && allClips) {
        set('post', 'error', project.statusDetail || null);
    } else {
        set('post', 'pending');
    }

    // 08 — render final.
    if (project.videoUrl && (status === 'ready' || status === 'needs_review')) {
        set('render', status === 'ready' ? 'done' : 'warning',
            `${project.width && project.height ? `${project.width}×${project.height}` : project.format}${project.durationSec ? ` · ${Number(project.durationSec).toFixed(1)} s` : ''}.`);
    } else if (current === 'render') {
        set('render', 'running', 'Codificando y validando el archivo.');
    } else {
        set('render', 'pending');
    }

    return PIPELINE_STAGES.map(s => ({ ...s, ...st[s.id] }));
};
