// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — control de calidad de las fotos procesadas
// v4.1407.0
//
// QUÉ ES. El criterio, puro y probado sin red, de:
//   · las ETAPAS de una foto (pendiente → analizando → limpiando → ampliando →
//     validando → requiere corrección / lista → aprobada);
//   · el CONTROL DE CALIDAD (quality gate) que decide si una foto procesada se
//     puede aprobar y animar — independiente del modelo que la generó;
//   · los REINTENTOS por causa: cada fallo tiene su corrección concreta, no se
//     repite el mismo pedido;
//   · y si la ORIGINAL cumple las reglas cuando alguien pide usarla.
//
// LA REGLA QUE LO ORDENA TODO (pedido del cliente, 2026-12-01): la IA deja de
// ser la única responsable de decir si su trabajo está bien. Un indicador verde
// se muestra sólo si una comprobación lo confirmó; una foto que no pasó el
// control NUNCA se anima en silencio — queda «Requiere corrección» y decide una
// persona.
// ════════════════════════════════════════════════════════════════════

// Versión del pipeline de imagen. Entra en la clave de reutilización: lo que se
// procesó con el pipeline anterior (una sola regeneración, sin control) no se
// reutiliza.
export const IMAGE_PIPELINE_VERSION = 2;

export const IMAGE_STAGES = {
    pending:          { label: 'Pendiente de procesamiento', tone: 'neutral' },
    analyzing:        { label: 'Analizando fotografía',      tone: 'running' },
    cleaning:         { label: 'Eliminando logotipos',       tone: 'running' },
    expanding:        { label: 'Ampliando lienzo',           tone: 'running' },
    validating:       { label: 'Validando calidad',          tone: 'running' },
    needs_correction: { label: 'Requiere corrección',        tone: 'warning' },
    ready:            { label: 'Lista para aprobación',      tone: 'ok' },
    approved:         { label: 'Aprobada',                   tone: 'ok' },
    untouched:        { label: 'Cumple sin cambios',         tone: 'ok' },
    original:         { label: 'Se usa la original',         tone: 'neutral' }
};

// ─── Lo que una persona puede pedir corregir ───────────────────────────────
//
// `stage` dice qué etapa se rehace —y sólo esa—; `correction` es la frase que
// se SUMA al pedido del modelo. En positivo: describe el resultado, no lo
// prohibido (regla del sitio: el modelo se obsesiona con lo prohibido).
export const REGEN_OPERATIONS = {
    logos:        { id: 'logos',        label: 'Eliminar logotipos restantes',   stage: 'cleanup',
        correction: 'Remove every remaining added graphic completely, including small letters, outlines and semi-transparent marks, and rebuild the surface underneath.' },
    edge_top:     { id: 'edge_top',     label: 'Completar borde superior',       stage: 'expand',
        correction: 'The new scenery reaches all the way to the very top edge of the frame, with real detail up to the last row of pixels.' },
    edge_bottom:  { id: 'edge_bottom',  label: 'Completar borde inferior',       stage: 'expand',
        correction: 'The new scenery reaches all the way to the very bottom edge of the frame, with real ground detail up to the last row of pixels.' },
    edge_sides:   { id: 'edge_sides',   label: 'Completar bordes laterales',     stage: 'expand',
        correction: 'The new scenery reaches all the way to the left and right edges of the frame, with real detail up to the last column of pixels.' },
    preservation: { id: 'preservation', label: 'Mejorar conservación del original', stage: 'expand',
        correction: 'The photograph keeps its exact size and position in the middle of the canvas, untouched; only the empty areas around it are painted.' },
    deformation:  { id: 'deformation',  label: 'Corregir deformaciones',         stage: 'expand',
        correction: 'People, wheelchairs, bicycles and objects keep their natural proportions and anatomy exactly as in the photograph.' },
    lighting:     { id: 'lighting',     label: 'Mejorar iluminación y calidad visual', stage: 'expand',
        correction: 'The added area matches the light, colour temperature, grain and sharpness of the photograph so the whole frame reads as one well-exposed picture.' },
    full:         { id: 'full',         label: 'Regenerar completamente la adaptación', stage: 'full',
        correction: null }
};

export const regenOperationsCatalog = () => Object.values(REGEN_OPERATIONS).map(o => ({ id: o.id, label: o.label, stage: o.stage }));

/** Las operaciones pedidas, normalizadas, y qué etapa hay que rehacer. */
export const resolveRegenOperations = (ids = []) => {
    const ops = (Array.isArray(ids) ? ids : []).map(id => REGEN_OPERATIONS[id]).filter(Boolean);
    const list = ops.length ? ops : [REGEN_OPERATIONS.full];
    const full = list.some(o => o.stage === 'full');
    const cleanup = full || list.some(o => o.stage === 'cleanup');
    const expand = full || list.some(o => o.stage === 'expand');
    return {
        operations: list.map(o => o.id),
        full,
        cleanup,
        expand,
        corrections: list.map(o => o.correction).filter(Boolean)
    };
};

// ─── Reintentos por causa ──────────────────────────────────────────────────
//
// Cada código de fallo dice QUÉ se rehace y CON QUÉ corrección. Repetir el
// mismo pedido era lo que agotaba los intentos con el mismo defecto.
export const FAILURE_CODES = {
    cleanup_nochange: { stage: 'cleanup', label: 'La limpieza no cambió los logotipos',
        correction: REGEN_OPERATIONS.logos.correction, growBoxes: true },
    cleanup_remaining: { stage: 'cleanup', label: 'Quedan logotipos visibles tras la limpieza',
        correction: REGEN_OPERATIONS.logos.correction, growBoxes: true },
    cleanup_reframed: { stage: 'cleanup', label: 'La limpieza reencuadró la fotografía',
        correction: 'Keep the exact same framing and composition of the photograph; change only the listed graphics.' },
    align: { stage: 'expand', label: 'El modelo movió o redibujó la fotografía',
        correction: REGEN_OPERATIONS.preservation.correction },
    edge_flat: { stage: 'expand', label: 'Un borde del lienzo quedó sin completar',
        correction: null /* se arma por borde con `edgeCorrection` */ },
    band_empty: { stage: 'expand', label: 'El área ampliada quedó vacía',
        correction: 'The added area is filled with real scenery — sky, trees, ground, buildings — continuing the photograph, never a flat colour.' },
    tiling: { stage: 'expand', label: 'El área ampliada repite la fotografía',
        correction: 'The added area is new scenery continuing the place, never a second copy of the photograph or of its people.' },
    seam: { stage: 'expand', label: 'Se ve la unión entre la foto y lo generado',
        correction: 'The transition between the photograph and the added area is invisible: the same ground, light and texture continue across it.' },
    people: { stage: 'expand', label: 'El área ampliada agrega o repite personas',
        correction: 'The added area contains only surroundings — sky, trees, ground, buildings — and no people.' },
    preservation: { stage: 'expand', label: 'La conservación del original quedó por debajo del mínimo',
        correction: REGEN_OPERATIONS.preservation.correction },
    dimensions: { stage: 'expand', label: 'Las dimensiones no son las del formato',
        correction: null },
    provider: { stage: 'same', label: 'El proveedor no completó la tarea', correction: null }
};

/** La corrección para el borde que quedó plano. */
export const edgeCorrection = (bands = []) => {
    const names = bands.map(b => b.name);
    if (names.includes('superior') && !names.includes('inferior')) return REGEN_OPERATIONS.edge_top.correction;
    if (names.includes('inferior') && !names.includes('superior')) return REGEN_OPERATIONS.edge_bottom.correction;
    if (names.includes('izquierda') || names.includes('derecha')) return REGEN_OPERATIONS.edge_sides.correction;
    return 'The new scenery reaches every edge of the frame, with real detail up to the last pixel on all four sides.';
};

/**
 * ¿Se reintenta, y con qué? `null` si no quedan intentos o créditos: la foto
 * queda «Requiere corrección» y decide una persona — nunca se anima la
 * original por su cuenta.
 */
export const planImageRetry = ({ code, attempts = {}, credits = 0, settings, creditPerTask = 4, detail = null }) => {
    const f = FAILURE_CODES[code];
    if (!f) return null;
    const stage = f.stage === 'same' ? (detail?.stage || 'expand') : f.stage;
    const used = stage === 'cleanup' ? (attempts.cleanup || 0) : (attempts.expand || 0);
    const max = stage === 'cleanup' ? settings.maxCleanupAttempts : settings.maxExpandAttempts;
    if (used >= max) return null;
    if (credits + creditPerTask > settings.maxImageCreditsPerScene) return null;
    const correction = code === 'edge_flat' ? edgeCorrection(detail?.bands || []) : f.correction;
    return {
        stage,
        correction,
        // Los recuadros crecen en cada reintento de limpieza: un recuadro corto
        // es la causa más común de una letra que sobrevive.
        boxScale: f.growBoxes ? 1 + 0.5 * (attempts.cleanup || 0) : 1
    };
};

// ─── El control de calidad ─────────────────────────────────────────────────

/**
 * Decide si una foto procesada se puede aprobar. Cada comprobación dice si es
 * obligatoria, si pasó y por qué. `passed` sólo es verdadero si pasaron TODAS
 * las obligatorias: la aprobación manual no sustituye a ninguna.
 */
export const evaluateImageGate = ({
    target, final = null, rules = {}, cleanup = null, expansion = null,
    preservation = null, people = null, minPreservation = 0.82, minAlign = 0.6, tolerance = 0.03
}) => {
    const checks = [];
    const add = (id, label, ok, detail, required = true) => checks.push({ id, label, ok: Boolean(ok), detail, required });

    add('file', 'Archivo procesado válido', Boolean(final?.width && final?.height),
        final?.width ? `${final.width}×${final.height}` : 'No hay un archivo procesado.');

    if (final?.width && target?.width) {
        const exact = final.width === target.width && final.height === target.height;
        const drift = Math.abs(final.width / final.height - target.width / target.height) / (target.width / target.height);
        add('dimensions', 'Dimensiones del formato', exact || drift <= tolerance,
            exact ? `Exactas: ${target.width}×${target.height}.`
                : `${final.width}×${final.height} (proporción a ${(drift * 100).toFixed(1)} % del formato${drift <= tolerance ? ', dentro de la tolerancia' : ''}).`);
    }

    if (expansion?.required) {
        const v = expansion.verification || {};
        const bands = v.tiling?.bands || [];
        add('coverage', 'Lienzo completo, sin márgenes ni bordes vacíos',
            !(v.tiling?.empty || v.tiling?.emptyEdge),
            v.tiling?.emptyEdge ? `Borde sin completar: ${bands.filter(b => b.edgeFlat).map(b => b.name).join(' y ')}.`
                : v.tiling?.empty ? 'Un área ampliada quedó plana.' : 'El área ampliada llega a los bordes.');
        add('tiling', 'Sin duplicación de la fotografía', !v.tiling?.detected,
            v.tiling?.detected ? 'El área ampliada repite la foto.' : 'Sin repeticiones.');
        add('seam', 'Unión invisible entre la foto y lo ampliado', !v.seam?.detected,
            v.seam?.detected ? 'Se detecta una costura recta.' : 'Sin costura detectada.');
        add('alignment', 'La foto conserva su escala y posición',
            expansion.placement?.score != null && expansion.placement.score >= minAlign,
            expansion.placement?.score != null
                ? `Correlación ${Math.round(expansion.placement.score * 100)} % (mínimo ${Math.round(minAlign * 100)} %).`
                : 'No se pudo ubicar la foto dentro del lienzo.');
    }

    if (people) {
        add('people', 'Sin personas agregadas ni repetidas',
            !people.checked || !(people.addedPeople || people.duplicatedPerson),
            !people.checked ? 'No se pudo comprobar con visión (no bloquea).'
                : people.duplicatedPerson ? 'Una persona aparece dos veces.'
                    : people.addedPeople ? 'Hay personas que no están en la foto.' : 'Mismas personas que en la foto.');
    }

    if (preservation) {
        add('preservation', 'Conservación del original',
            preservation.score != null && preservation.score >= minPreservation,
            preservation.score != null
                ? `${Math.round(preservation.score * 100)} % sobre la región de la foto, sin contar lo limpiado ni la transición (mínimo ${Math.round(minPreservation * 100)} %).`
                : 'No se pudo medir.');
    }

    if (rules.removeOverlays) {
        if (!cleanup || cleanup.detectionFailed) {
            add('logos', 'Logotipos superpuestos eliminados', false, 'No se pudo inspeccionar la fotografía en busca de logotipos superpuestos.');
        } else if (!cleanup.required) {
            add('logos', 'Logotipos superpuestos eliminados', true, 'No se detectaron logotipos superpuestos.');
        } else {
            add('logos', 'Logotipos superpuestos eliminados', cleanup.verified === true && !(cleanup.remaining || []).length,
                cleanup.verified === true && !(cleanup.remaining || []).length
                    ? `Verificado: ${cleanup.removed?.length || 0} elemento(s) ya no se ven.`
                    : (cleanup.remaining || []).length
                        ? `Siguen visibles: ${cleanup.remaining.join('; ')}.`
                        : 'La eliminación no se pudo verificar.');
        }
    }

    const required = checks.filter(c => c.required);
    return { passed: required.length > 0 && required.every(c => c.ok), checks };
};

// ─── ¿La original cumple las reglas? ───────────────────────────────────────
//
// «Usar la original» no es una excepción silenciosa: si la foto no está en el
// formato, o tiene logotipos superpuestos y la regla de limpiarlos está
// encendida, hay que CAMBIAR la regla para esa escena, a sabiendas.
export const originalCompliance = ({ sourceWidth, sourceHeight, target, rules = {}, removableOverlays = [], tolerance = 0.03 }) => {
    const violations = [];
    if (rules.adaptFormat !== false && sourceWidth && sourceHeight && target?.width) {
        const drift = Math.abs(sourceWidth / sourceHeight - target.width / target.height) / (target.width / target.height);
        if (drift > tolerance) {
            violations.push({ rule: 'adaptFormat', message: `La original (${sourceWidth}×${sourceHeight}) no está en el formato ${target.width}×${target.height}: el montaje la encuadraría al centro y se perderían sus bordes.` });
        }
    }
    if (rules.removeOverlays && removableOverlays.length) {
        violations.push({ rule: 'removeOverlays', message: `La original tiene logotipos superpuestos que la regla pide eliminar: ${removableOverlays.map(o => o.label || o).join('; ')}.` });
    }
    return { compliant: violations.length === 0, violations };
};

/** ¿Esta escena impide animar? (procesando, requiere corrección o sin aprobar). */
export const sceneImageBlocksAnimation = (scene) => {
    const r = scene?.expansionReport || {};
    if (scene?.status === 'expanding') return true;
    if (r.userChoice === 'original') return false;
    return r.stage === 'needs_correction';
};
