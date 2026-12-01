// ─────────────────────────────────────────────────────────────────────────────
// AI VIDEO QUALITY ASSURANCE — identidad humana y consistencia (v4.1415)
//
// Lo pidió el cliente con capturas de la Rotary Run del Club Rotario Tuluá El
// Lago: rostros que se deforman a mitad del clip, identidades que derivan,
// dorsales que cambian. Antes de esto el control de fidelidad YA preguntaba al
// modelo de visión por deformación, deriva de identidad y anatomía, pero esas
// banderas sólo bajaban una nota: ninguna, por sí sola, rechazaba la escena.
//
// Este módulo convierte esas medidas en CRITERIOS con veredicto propio:
//
//   face       Fidelidad facial              (visión, por fotograma)
//   identity   Preservación de identidad     (visión, por fotograma)
//   anatomy    Proporciones anatómicas       (visión, por fotograma)
//   people     Sin duplicaciones ni ausencias (censo de ambas mitades)
//   clothing   Vestuario                     (visión, por fotograma)
//   gear       Dorsales, sillas de ruedas y equipo deportivo (visión)
//   temporal   Estabilidad temporal          (DETERMINISTA, secuencia densa)
//   sharpness  Nitidez frente a la fotografía (DETERMINISTA)
//   motion     Calidad del movimiento        (informativo)
//   format     Formato y encuadre            (orientación, collage, franjas)
//
// REGLAS DE CALIBRACIÓN (las mismas lecciones de v4.790 y v4.794):
//
//   · Una bandera del modelo de visión en UN solo fotograma es un aviso, no un
//     rechazo: con fotogramas reducidos y caras pequeñas el modelo se
//     equivoca. Rechaza cuando la CORROBORAN dos fotogramas independientes, o
//     cuando el desplome es tan grande que no se explica por un error de
//     lectura (rostro ≤ 3/10).
//   · Lo que no se midió se dice: estado `unmeasured` con el motivo. Nunca un
//     «✓» por defecto — es la regla de «no generar indicadores falsos».
//   · Las medidas deterministas (temporal, nitidez) no son opiniones: con sus
//     umbrales mandan solas.
//
// Es PURO salvo `measureTemporalStability` y `measureSharpness`, que usan
// sharp sobre buffers. Se prueba con `npm run test:reels:identity`.
// ─────────────────────────────────────────────────────────────────────────────

// Fotogramas que mira el modelo de visión: repartidos + picos de movimiento.
export const QA_EVEN_FRAMES = Math.max(5, Math.min(12, Number(process.env.REEL_QA_FRAMES) || 8));
export const QA_PEAK_FRAMES = 2;
// Muestras del barrido DENSO (deterministas, diminutas).
export const QA_DENSE_SAMPLES = 24;

export const QA_THRESHOLDS = {
    // Consistencia facial 0..10 por fotograma: por debajo de 6 los rasgos ya
    // no son los mismos (`MIN_FACE_CONSISTENCY` de reelQuality, v4.705).
    faceMin: 6,
    // Un rostro en 3/10 o menos en cualquier fotograma es un desplome que no
    // se explica por un error de lectura: rechaza sin corroboración.
    faceCollapse: 3,
    // Fotogramas que tienen que coincidir para que una bandera rechace.
    corroboration: 2,
    // Estabilidad temporal (ver `measureTemporalStability`): un destello
    // exige un cambio de al menos 0,06 de diferencia media que VUELVE; un
    // corte, un salto de 4,5 veces el ritmo del clip sobre al menos el 12 %
    // del cuadro. Un gesto rápido de una persona no llega a ninguno de los dos.
    spikeRatio: 4.5,
    spikeMinChange: 0.06,
    cutMinChange: 0.12,
    // Nitidez: varianza del laplaciano del clip frente a la de la imagen
    // animada, a la misma escala. El códec de video ya resta: un clip bueno
    // queda entre 0,45 y 1; un clip emborronado, por debajo de 0,3.
    sharpnessFail: 0.3,
    sharpnessWarn: 0.5
};

const CRITERIA = {
    face:      { label: 'Fidelidad facial',                 identity: true },
    identity:  { label: 'Preservación de identidad',        identity: true },
    anatomy:   { label: 'Proporciones anatómicas',          identity: true },
    people:    { label: 'Sin duplicaciones ni ausencias',   identity: true },
    clothing:  { label: 'Vestuario',                        identity: true },
    gear:      { label: 'Dorsales y equipo deportivo',      identity: true },
    temporal:  { label: 'Estabilidad temporal',             identity: true },
    sharpness: { label: 'Nitidez',                          identity: false },
    // v4.1418 («Living Moment Animation»): el movimiento INTERNO es un
    // criterio obligatorio. Una escena sin él no es una animación válida.
    motion:    { label: 'Movimiento interno de la escena',  identity: false, required: true },
    format:    { label: 'Formato y encuadre',               identity: false }
};
export const QA_CRITERIA = CRITERIA;

// Código de fallo de cada criterio (`SCENE_FAILURE_CODES` en reelSpec).
const FAILURE_CODE = {
    face: 'face_altered', identity: 'face_altered', anatomy: 'anatomy_altered',
    clothing: 'clothing_altered', gear: 'clothing_altered', temporal: 'temporal_unstable',
    sharpness: 'blurry', motion: 'frozen'
};

const criterion = (id, state, { value = null, threshold = null, detail = null, frames = null } = {}) => ({
    id, label: CRITERIA[id].label, identity: CRITERIA[id].identity,
    state, value, threshold, detail, frames
});

// Cuántos fotogramas marcan una bandera, y cuáles.
const flagged = (perFrame, key) => {
    const hits = perFrame.filter(f => f && f[key] === true);
    return { count: hits.length, at: hits.map(f => f.at).filter(v => v != null) };
};

// ─── Medidas deterministas ──────────────────────────────────────────────────

/** Diferencia media absoluta 0..1 entre dos fotogramas en gris del mismo tamaño. */
const meanAbsDiff = (a, b) => {
    const n = Math.min(a.length, b.length);
    if (!n) return null;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Math.abs(a[i] - b[i]);
    return sum / n / 255;
};

/**
 * Estabilidad temporal sobre la secuencia DENSA. Mide el cambio entre cada par
 * de muestras consecutivas y busca SALTOS: un cambio muy por encima del ritmo
 * del propio clip. Un movimiento —de cámara o de personas— es continuo y da
 * cambios parecidos entre sí; un rostro que cambia de golpe, un parpadeo de
 * textura o un fotograma roto aparecen como un pico aislado.
 *
 *   { checked, samples, diffs, median, max, spikeRatio, spikeAt, stable, peaks }
 */
export const measureTemporalStability = async (dense = [], { sharp: injected = null } = {}) => {
    if (!Array.isArray(dense) || dense.length < 4) {
        return { checked: false, stable: null, reason: 'Hacen falta al menos cuatro muestras del clip para medir su estabilidad.' };
    }
    try {
        const sharp = injected || (await import('sharp')).default;
        const grays = await Promise.all(dense.map(async (d) => {
            const { data } = await sharp(d.buffer, { failOn: 'none' })
                .resize({ width: 64, height: 112, fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true });
            return { at: d.at, data };
        }));
        const diffs = [];
        for (let i = 1; i < grays.length; i++) {
            const v = meanAbsDiff(grays[i - 1].data, grays[i].data);
            if (v != null) diffs.push({ at: grays[i].at, from: grays[i - 1].at, value: Number(v.toFixed(5)) });
        }
        if (diffs.length < 3) return { checked: false, stable: null, reason: 'No se pudieron comparar las muestras del clip.' };
        const sorted = diffs.map(d => d.value).sort((x, y) => x - y);
        const median = sorted[Math.floor(sorted.length / 2)];
        const top = diffs.reduce((m, d) => (d.value > m.value ? d : m), diffs[0]);
        const ratio = top.value / Math.max(median, 0.004);

        // ── Dos firmas de inestabilidad, ninguna confundible con movimiento ──
        //
        //  · DESTELLO / PARPADEO (A → B → A): el cuadro cambia y VUELVE. Entre
        //    la muestra anterior y la siguiente casi no hay diferencia, pero
        //    con la del medio sí, en las dos direcciones. Un gesto no vuelve
        //    atrás en 0,2 s: un fotograma roto, una textura que parpadea o un
        //    rostro que «salta» y regresa, sí.
        //  · CORTE (A → B y se queda): un cambio GLOBAL del cuadro muy por
        //    encima del ritmo del clip. Un gesto de una persona cambia una
        //    parte pequeña de la imagen; el 12 % de diferencia media sobre
        //    todo el cuadro es otra escena.
        //
        // Un movimiento rápido pero continuo (alguien que gira la cabeza) da un
        // pico aislado de diferencia y NO es ninguna de las dos: no se
        // rechaza por eso. Era el falso positivo de mirar sólo el cociente.
        let flicker = null;
        for (let i = 1; i < grays.length - 1; i++) {
            const a = meanAbsDiff(grays[i - 1].data, grays[i].data);
            const b = meanAbsDiff(grays[i].data, grays[i + 1].data);
            const c = meanAbsDiff(grays[i - 1].data, grays[i + 1].data);
            if (a >= QA_THRESHOLDS.spikeMinChange && b >= QA_THRESHOLDS.spikeMinChange && c <= 0.5 * Math.min(a, b)) {
                if (!flicker || Math.min(a, b) > flicker.strength) flicker = { at: grays[i].at, strength: Number(Math.min(a, b).toFixed(4)) };
            }
        }
        const cut = !flicker && ratio >= QA_THRESHOLDS.spikeRatio && top.value >= QA_THRESHOLDS.cutMinChange;
        const unstable = Boolean(flicker) || cut;
        // Los instantes de MÁS cambio: ahí se mira de cerca con el modelo de
        // visión, porque es donde un rostro tiene más ocasiones de deformarse.
        const peaks = [...diffs].sort((x, y) => y.value - x.value).slice(0, 4).map(d => d.at);
        return {
            checked: true,
            samples: dense.length,
            median: Number(median.toFixed(5)),
            max: top.value,
            spikeRatio: Number(ratio.toFixed(2)),
            spikeAt: flicker ? flicker.at : top.at,
            kind: flicker ? 'flicker' : cut ? 'cut' : null,
            stable: !unstable,
            peaks,
            reason: flicker
                ? `Destello o parpadeo en el segundo ${flicker.at}: el cuadro cambia y vuelve en menos de medio segundo.`
                : cut
                    ? `Corte brusco en el segundo ${top.at}: el cuadro entero cambia ${ratio.toFixed(1)} veces más que el ritmo del clip.`
                    : null
        };
    } catch (e) {
        return { checked: false, stable: null, reason: `No se pudo medir la estabilidad temporal: ${e.message}` };
    }
};

/** Elige los instantes de más movimiento que NO estén ya cubiertos por el
 *  muestreo repartido (a menos de `gap` segundos de un fotograma existente). */
export const pickPeakStamps = (peaks = [], evenStamps = [], { count = QA_PEAK_FRAMES, gap = 0.3 } = {}) => {
    const out = [];
    for (const t of peaks) {
        if (out.length >= count) break;
        const near = [...evenStamps, ...out].some(s => Math.abs(Number(s) - Number(t)) < gap);
        if (!near && Number.isFinite(Number(t))) out.push(Number(t));
    }
    return out;
};

/** Repartidos por todo el clip, con márgenes de 0,2 s (como `extractFrames`). */
export const evenStamps = (durationSec = 5, count = QA_EVEN_FRAMES) => {
    const span = Math.max(0.5, (Number(durationSec) || 5) - 0.4);
    if (count <= 1) return [Number((span / 2).toFixed(2))];
    return Array.from({ length: count }, (_, i) => Number((0.2 + (span * i) / (count - 1)).toFixed(2)));
};

/** Varianza del laplaciano (enfoque) del centro de la imagen, a 512 px. */
export const measureSharpness = async (buffer, { sharp: injected = null, width = 512 } = {}) => {
    const sharp = injected || (await import('sharp')).default;
    const { data, info } = await sharp(buffer, { failOn: 'none' })
        .resize({ width, withoutEnlargement: false })
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
    const w = info.width, h = info.height;
    // Sólo el centro: los bordes de una imagen adaptada son relleno generado
    // y el de un clip suele llevar viñeteo.
    const x0 = Math.floor(w * 0.15), x1 = Math.ceil(w * 0.85);
    const y0 = Math.floor(h * 0.15), y1 = Math.ceil(h * 0.85);
    let n = 0, sum = 0, sum2 = 0;
    for (let y = Math.max(1, y0); y < Math.min(h - 1, y1); y++) {
        for (let x = Math.max(1, x0); x < Math.min(w - 1, x1); x++) {
            const i = y * w + x;
            const lap = 4 * data[i] - data[i - 1] - data[i + 1] - data[i - w] - data[i + w];
            sum += lap; sum2 += lap * lap; n++;
        }
    }
    if (!n) return null;
    const mean = sum / n;
    return sum2 / n - mean * mean;
};

/** Nitidez del clip relativa a la imagen animada (mediana de los fotogramas). */
export const measureSharpnessRatio = async (sourceBuffer, frameBuffers = [], opts = {}) => {
    try {
        if (!sourceBuffer || !frameBuffers.length) return { checked: false, ratio: null, reason: 'Sin imagen de origen o sin fotogramas.' };
        const ref = await measureSharpness(sourceBuffer, opts);
        if (!ref || ref < 1) return { checked: false, ratio: null, reason: 'La imagen de origen no tiene detalle medible (es casi lisa).' };
        const vals = [];
        for (const b of frameBuffers) {
            const v = await measureSharpness(b, opts);
            if (v != null) vals.push(v / ref);
        }
        if (!vals.length) return { checked: false, ratio: null, reason: 'No se pudo medir la nitidez de los fotogramas.' };
        vals.sort((a, b) => a - b);
        const ratio = vals[Math.floor(vals.length / 2)];
        return { checked: true, ratio: Number(ratio.toFixed(3)), min: Number(vals[0].toFixed(3)) };
    } catch (e) {
        return { checked: false, ratio: null, reason: `No se pudo medir la nitidez: ${e.message}` };
    }
};

// ─── El veredicto ───────────────────────────────────────────────────────────

/**
 * Convierte las medidas de una escena en criterios con veredicto.
 *
 *   perFrame   [{ at, faceConsistency, identityDrift, deformation, anatomyErrors,
 *                 clothingChanged, identityItemsAltered, blurryFaces }]
 *   people     el informe de personas de `buildPeopleReport`
 *   composition, temporal, sharpness, lifeScore, cameraOnly
 *   strategy   la estrategia de la escena: en `camara` el clip «sólo cámara»
 *              es lo pedido, no un defecto
 *   analysis   lo que vio el director en la foto
 *
 * Devuelve { verdict, criteria, failed, warnings, identityFailed, failureCode,
 *            reason, measuredCount }.
 */
export const assessVideoQa = ({
    perFrame = [], people = null, composition = null, temporal = null, sharpness = null,
    lifeScore = null, cameraOnly = false, strategy = null, analysis = null
} = {}) => {
    const T = QA_THRESHOLDS;
    const frames = Array.isArray(perFrame) ? perFrame.filter(Boolean) : [];
    const hasVision = frames.some(f => f.faceConsistency != null || f.identityDrift != null || f.deformation != null);
    const hasPeople = Boolean(analysis?.hasPeople) || Number(analysis?.personCount) > 0
        || frames.some(f => Number(f.peopleLeft) > 0);
    const out = [];

    // ── Rostros ──
    if (!hasPeople) {
        out.push(criterion('face', 'not_applicable', { detail: 'La fotografía no tiene personas.' }));
        out.push(criterion('identity', 'not_applicable', { detail: 'La fotografía no tiene personas.' }));
    } else if (!hasVision) {
        out.push(criterion('face', 'unmeasured', { detail: 'El modelo de visión no respondió: los rostros no se compararon.' }));
        out.push(criterion('identity', 'unmeasured', { detail: 'El modelo de visión no respondió.' }));
    } else {
        const faces = frames.map(f => ({ at: f.at, v: f.faceConsistency })).filter(f => f.v != null);
        if (!faces.length) {
            out.push(criterion('face', 'unmeasured', { detail: 'El modelo de visión no calificó los rostros.' }));
        } else {
            const low = faces.filter(f => f.v < T.faceMin);
            const min = Math.min(...faces.map(f => f.v));
            const collapse = min <= T.faceCollapse;
            const state = (collapse || low.length >= T.corroboration) ? 'failed' : (low.length ? 'warning' : 'ok');
            out.push(criterion('face', state, {
                value: min, threshold: T.faceMin, frames: low.map(f => f.at),
                detail: state === 'failed'
                    ? (collapse
                        ? `Un rostro se desfiguró (consistencia ${min}/10 en el segundo ${faces.find(f => f.v === min)?.at}).`
                        : `Los rostros no se conservan en ${low.length} fotogramas (mínimo ${min}/10; el umbral es ${T.faceMin}).`)
                    : state === 'warning'
                        ? `Un fotograma aislado con consistencia ${min}/10: no se corrobora en otro.`
                        : `Rostros consistentes en ${faces.length} fotogramas (mínimo ${min}/10).`
            }));
        }
        const drift = flagged(frames, 'identityDrift');
        out.push(criterion('identity', drift.count >= T.corroboration ? 'failed' : drift.count ? 'warning' : 'ok', {
            value: drift.count, threshold: T.corroboration, frames: drift.at,
            detail: drift.count >= T.corroboration
                ? `La identidad de una persona deriva en ${drift.count} fotogramas.`
                : drift.count ? 'Deriva de identidad señalada en un solo fotograma: no se corrobora.' : 'Las personas siguen siendo las mismas en todo el clip.'
        }));
    }

    // ── Anatomía ──
    if (!hasPeople) out.push(criterion('anatomy', 'not_applicable', { detail: 'Sin personas.' }));
    else if (!hasVision) out.push(criterion('anatomy', 'unmeasured', { detail: 'El modelo de visión no respondió.' }));
    else {
        const anat = flagged(frames.map(f => ({ ...f, _a: f.anatomyErrors === true || f.deformation === true })), '_a');
        out.push(criterion('anatomy', anat.count >= T.corroboration ? 'failed' : anat.count ? 'warning' : 'ok', {
            value: anat.count, threshold: T.corroboration, frames: anat.at,
            detail: anat.count >= T.corroboration
                ? `Deformaciones de manos, extremidades o proporciones en ${anat.count} fotogramas.`
                : anat.count ? 'Una deformación en un solo fotograma: no se corrobora.' : 'Anatomía y proporciones conservadas.'
        }));
    }

    // ── Personas: duplicaciones, inventadas, ausentes ──
    if (!people || people.verdict == null || people.verdict === 'unmeasured') {
        out.push(criterion('people', hasVision ? 'unmeasured' : 'unmeasured', { detail: people?.reason || 'El censo de personas no se pudo comparar.' }));
    } else {
        const failed = people.verdict === 'failed' && (people.invented || people.missingPerson || people.duplicated);
        out.push(criterion('people', failed ? 'failed' : people.verdict === 'failed' ? 'warning' : 'ok', {
            detail: failed ? (people.reason || 'Apareció, se duplicó o desapareció una persona.') : (people.reason || 'Las mismas personas, sin duplicados ni ausencias.')
        }));
    }

    // ── Vestuario y elementos de identidad ──
    const clothesMeasured = frames.some(f => f.clothingChanged != null);
    if (!hasPeople) out.push(criterion('clothing', 'not_applicable', { detail: 'Sin personas.' }));
    else if (!clothesMeasured) out.push(criterion('clothing', 'unmeasured', { detail: 'El modelo de visión no comparó la ropa.' }));
    else {
        const c = flagged(frames, 'clothingChanged');
        out.push(criterion('clothing', c.count >= T.corroboration ? 'failed' : c.count ? 'warning' : 'ok', {
            value: c.count, threshold: T.corroboration, frames: c.at,
            detail: c.count >= T.corroboration ? `La ropa cambia en ${c.count} fotogramas.` : c.count ? 'Cambio de ropa en un solo fotograma: no se corrobora.' : 'La ropa se conserva.'
        }));
    }
    const items = Array.isArray(analysis?.identityItems) ? analysis.identityItems : [];
    const gearMeasured = frames.some(f => f.identityItemsAltered != null);
    if (!items.length && !frames.some(f => f.identityItemsAltered === true)) {
        out.push(criterion('gear', 'not_applicable', { detail: 'La fotografía no muestra dorsales, sillas de ruedas ni equipo de identidad.' }));
    } else if (!gearMeasured) {
        out.push(criterion('gear', 'unmeasured', { detail: 'El modelo de visión no comparó dorsales ni equipo.' }));
    } else {
        const g = flagged(frames, 'identityItemsAltered');
        out.push(criterion('gear', g.count >= T.corroboration ? 'failed' : g.count ? 'warning' : 'ok', {
            value: g.count, threshold: T.corroboration, frames: g.at,
            detail: g.count >= T.corroboration
                ? `Un dorsal, una silla de ruedas o el equipo deportivo cambia en ${g.count} fotogramas.`
                : g.count ? 'Un cambio de equipo en un solo fotograma: no se corrobora.' : `Se conservan: ${items.slice(0, 2).join('; ') || 'los elementos de identidad'}.`
        }));
    }

    // ── Estabilidad temporal (determinista) ──
    if (!temporal?.checked) out.push(criterion('temporal', 'unmeasured', { detail: temporal?.reason || 'No se midió la secuencia completa.' }));
    else out.push(criterion('temporal', temporal.stable ? 'ok' : 'failed', {
        value: temporal.spikeRatio, threshold: T.spikeRatio,
        frames: temporal.stable ? null : [temporal.spikeAt],
        detail: temporal.stable
            ? `${temporal.samples} muestras de la secuencia sin saltos (pico ${temporal.spikeRatio}× el ritmo del clip).`
            : temporal.reason
    }));

    // ── Nitidez (determinista) ──
    if (!sharpness?.checked) out.push(criterion('sharpness', 'unmeasured', { detail: sharpness?.reason || 'No se midió la nitidez.' }));
    else {
        const r = sharpness.ratio;
        const state = r < T.sharpnessFail ? 'failed' : r < T.sharpnessWarn ? 'warning' : 'ok';
        out.push(criterion('sharpness', state, {
            value: r, threshold: T.sharpnessFail,
            detail: state === 'failed'
                ? `El clip conserva sólo el ${Math.round(r * 100)} % del detalle de la fotografía.`
                : state === 'warning'
                    ? `Nitidez algo menor que la fotografía (${Math.round(r * 100)} % del detalle).`
                    : `Nitidez conservada (${Math.round(Math.min(1, r) * 100)} % del detalle).`
        }));
    }

    // ── Movimiento INTERNO (v4.1418: obligatorio) ──
    //
    // La cámara puede complementar, nunca sustituir: un clip cuyo cambio lo
    // explica la cámara (paneo, zoom, Ken Burns) o que tras compensarla queda
    // quieto se RECHAZA. Sólo la fotografía estática elegida a mano como
    // recurso editorial está exenta, y se dice.
    const editorialStill = strategy === 'fotografico';
    if (editorialStill) out.push(criterion('motion', 'by_construction', { value: lifeScore, detail: 'Fotografía estática elegida a mano como recurso editorial: no es una animación.' }));
    else if (lifeScore == null && !cameraOnly) out.push(criterion('motion', 'unmeasured', { detail: 'No se pudo medir el movimiento interno.' }));
    else if (cameraOnly) out.push(criterion('motion', 'failed', { value: 0, threshold: 25, detail: 'El único movimiento es el de la cámara (paneo, zoom o desplazamiento): las personas y el entorno no se mueven. No es una animación válida.' }));
    else if (lifeScore != null && lifeScore < 25) out.push(criterion('motion', 'failed', { value: lifeScore, threshold: 25, detail: `La escena está prácticamente quieta (movimiento interno ${lifeScore}/100).` }));
    else out.push(criterion('motion', lifeScore != null && lifeScore < 40 ? 'warning' : 'ok', {
        value: lifeScore, threshold: 25,
        detail: lifeScore != null && lifeScore < 40 ? `Movimiento interno escaso (${lifeScore}/100).` : `Movimiento interno real (${lifeScore}/100), independiente de la cámara.`
    }));

    // ── Formato ──
    if (!composition) out.push(criterion('format', 'unmeasured', { detail: 'No se comprobó la composición.' }));
    else out.push(criterion('format', composition.failed ? 'failed' : 'ok', {
        detail: composition.failed ? (composition.reason || 'La composición no es la de la fotografía.') : 'Una sola fotografía, derecha, sin franjas.'
    }));

    const failed = out.filter(c => c.state === 'failed');
    const warnings = out.filter(c => c.state === 'warning');
    const measured = out.filter(c => ['ok', 'warning', 'failed'].includes(c.state));
    const identityFailed = failed.some(c => c.identity);
    // Sin movimiento interno: tampoco entra nunca al montaje (v4.1418).
    const motionFailed = failed.some(c => c.id === 'motion');
    const first = failed.find(c => FAILURE_CODE[c.id]) || null;
    return {
        verdict: failed.length ? 'failed' : (measured.length ? (warnings.length ? 'passed_with_warnings' : 'passed') : 'unmeasured'),
        criteria: out,
        failed: failed.map(c => c.id),
        warnings: warnings.map(c => c.id),
        identityFailed,
        motionFailed,
        failureCode: first ? FAILURE_CODE[first.id] : null,
        reason: failed.length ? failed.map(c => c.detail).filter(Boolean).join(' ') : null,
        measuredCount: measured.length,
        checkedAt: new Date().toISOString()
    };
};

/** Resumen para la ficha: estado de rostros y de anatomía en una línea. */
export const qaHeadline = (qa) => {
    if (!qa?.criteria) return null;
    const by = Object.fromEntries(qa.criteria.map(c => [c.id, c]));
    return {
        face: by.face?.state || 'unmeasured',
        anatomy: by.anatomy?.state || 'unmeasured',
        verdict: qa.verdict
    };
};
