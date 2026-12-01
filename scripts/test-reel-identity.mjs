// Pruebas de «Fidelidad visual y animación» (v4.1415): preservación facial,
// identidad humana y consistencia visual del motor de video del Creador de
// Reels. Corre sin base y sin red: lógica pura, medidas deterministas sobre
// imágenes y un clip sintético hecho con FFmpeg, y el cableado leído de los
// archivos.
//
//   npm run test:reels:identity
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';

let ok = 0, ko = 0;
const check = (name, cond, extra = '') => {
    if (cond) { ok++; console.log(`  OK    ${name}`); }
    else { ko++; console.log(`  FALLA ${name}${extra ? ` — ${extra}` : ''}`); }
};
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };

const spec = await import('../server/lib/reelSpec.js');
const caps = await import('../server/lib/videoModelCapabilities.js');
const qaLib = await import('../server/lib/reelVideoQa.js');
const {
    MASTER_VIDEO_PROMPT, MASTER_VIDEO_PROMPT_COMPACT, MASTER_NEGATIVE_PROMPT, FIDELITY_GUARD_CLAUSE,
    SCENE_BASE_PROMPT, buildScenePrompt, buildSceneNegativePrompt, STRATEGY_LADDER, SCENE_STRATEGIES,
    planSceneRecovery, ANIMATION_MODES, DEFAULT_ANIMATION_MODE, resolveSceneStartStrategy,
    assessSceneMotionRisk, failureCodeOf, SCENE_FAILURE_CODES, cameraMoveFor, isCameraStrategy
} = spec;

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ Auditoría del proveedor: no se inventan parámetros');
{
    const k = caps.getModelCapabilities('kling-2.6/image-to-video');
    check('Kling 2.6 i2v NO declara negative_prompt (contrato publicado: prompt, image_urls, sound, duration)',
        !k.optionalFields.includes('negative_prompt'));
    check('Kling 2.6 i2v: prompt de 2500 caracteres, una imagen, duraciones 5 y 10',
        k.promptMaxChars === 2500 && k.imageCount === 1 && k.durations.join() === '5,10');
    const norm = caps.normalizeGenerationRequest({
        model: 'kling-2.6/image-to-video', prompt: 'x', imageUrls: ['https://a/b.jpg'], duration: 5,
        aspectRatio: '9:16', resolution: '1080p', enableAudio: false, negativePrompt: 'distorted faces'
    });
    check('el negativo se OMITE para Kling y se anota el ajuste', norm.request.negativePrompt == null
        && norm.adjustments.some(a => /negative_prompt omitido/.test(a)));
    const kie = readFileSync('server/services/kieService.js', 'utf8');
    check('el payload de Kling sigue siendo exactamente prompt, image_urls, duration, sound (+negativo sólo si llega)',
        /prompt,\s*\n\s*image_urls: imageUrls,\s*\n\s*duration: String\(duration\),\s*\n\s*sound: Boolean\(enableAudio\)/.test(kie));
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ Prompt maestro y prompt negativo del cliente');
{
    check('el maestro es el texto del cliente, palabra por palabra',
        MASTER_VIDEO_PROMPT.startsWith('Create a professional cinematic video using the supplied photograph as the primary and authoritative visual reference.')
        && MASTER_VIDEO_PROMPT.endsWith('The final result must look like the original photograph brought to life, not an artificial reconstruction of the people depicted.')
        && MASTER_VIDEO_PROMPT.includes('If human movement cannot be generated without introducing facial or anatomical distortions, keep the people visually static and animate only the camera or surrounding environment.'));
    check('el negativo es el del cliente (empieza y termina igual, con dorsales)',
        MASTER_NEGATIVE_PROMPT.startsWith('Distorted faces, deformed faces, facial warping, identity drift')
        && MASTER_NEGATIVE_PROMPT.includes('altered race bib numbers') && MASTER_NEGATIVE_PROMPT.endsWith('unnatural expressions.'));
    // Cada cláusula del maestro tiene su equivalente en la versión compacta.
    const clauses = [
        ['referencia autorizada', /authoritative reference/],
        ['identidad y rasgos', /identity, facial features and geometry/],
        ['piel, edad, proporciones, ropa y accesorios', /skin texture, apparent age, body proportions, clothing and accessories/],
        ['del primer al último fotograma', /first frame to the last/],
        ['sin reconstruir ni embellecer rostros', /never reconstructed, reinterpreted, replaced, beautified or stylized/],
        ['expresiones conservadas', /expressions stay as photographed/],
        ['cámara controlada, profundidad, entorno', /controlled camera movement, gentle depth and realistic environmental motion/],
        ['fidelidad antes que movimiento', /Fidelity comes before motion/],
        ['grupo: también los del fondo', /background subjects included/],
        ['nadie se agrega ni se quita', /Nobody is added or removed/],
        ['anatomía, texturas estables, luz natural', /realistic anatomy, stable textures and natural light/],
        ['si no se puede mover sin distorsión, quieto', /cannot move without distortion, they stay still and only the camera and the surroundings move/],
        ['la foto cobrando vida, no una reconstrucción', /original photograph brought to life, not a reconstruction/]
    ];
    for (const [n, re] of clauses) check(`el maestro compacto conserva: ${n}`, re.test(MASTER_VIDEO_PROMPT_COMPACT));
    check('la cláusula integrada cubre ojos, boca, dientes, dedos, dorsales, sillas, parpadeo, fantasmas',
        /eyes/.test(FIDELITY_GUARD_CLAUSE) && /teeth/.test(FIDELITY_GUARD_CLAUSE) && /five fingers/.test(FIDELITY_GUARD_CLAUSE)
        && /race bib numbers/.test(FIDELITY_GUARD_CLAUSE) && /wheelchairs/.test(FIDELITY_GUARD_CLAUSE)
        && /flicker/.test(FIDELITY_GUARD_CLAUSE) && /ghosting/.test(FIDELITY_GUARD_CLAUSE));
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ El prompt de cada peldaño (caso Rotary Run)');
const rotaryRun = {
    summary: 'Corredores cruzando la meta de la Rotary Run', subject: 'people',
    hasPeople: true, personCount: 9, peopleDensity: 'dense', occludedPeople: true,
    faceScale: 'small', imageQuality: 'medium', lighting: 'good',
    identityItems: ['race bib 214 on the runner in the blue shirt on the left', 'the wheelchair of the athlete in the centre'],
    subjects: Array.from({ length: 8 }, (_, i) => `the runner number ${i + 1} wearing a white shirt and a race bib`),
    hasBrand: true, hasText: true,
    inventory: ['the inflatable finish arch', 'crowd barriers on both sides', 'trees behind', 'a sponsor tent'],
    interactions: [{ from: 'the volunteer in the red vest', action: 'hands a medal', to: 'the runner in the blue shirt' }],
    motionHint: 'the runners keep jogging through the arch while the flags ripple and the spectators clap',
    editorNote: 'Que se lea el arco de meta'
};
{
    const prompts = {};
    for (const st of ['camara', 'conservador', 'narrativo']) {
        prompts[st] = await quiet(() => buildScenePrompt({ analysis: rotaryRun, strategy: st, mode: 'seguro', cameraMove: cameraMoveFor(1), durationSec: 5 }));
        check(`«${st}»: cabe en los 2500 caracteres de Kling (${prompts[st].length})`, prompts[st].length <= 2500);
        check(`«${st}»: arranca con el maestro (íntegro o compacto)`,
            prompts[st].startsWith(MASTER_VIDEO_PROMPT) || prompts[st].startsWith(MASTER_VIDEO_PROMPT_COMPACT.slice(0, 80)));
        check(`«${st}»: lleva la cláusula que integra el negativo`, prompts[st].includes(FIDELITY_GUARD_CLAUSE));
        check(`«${st}»: el censo de 9 personas no se recorta`, /Exactly 9 people are in this photograph/.test(prompts[st]));
        check(`«${st}»: la dirección de la entrega de la medalla no se recorta`, /hands a medal/.test(prompts[st]));
    }
    check('«Sólo cámara»: la cámara SÍ se mueve (dolly / paralaje)', /The camera performs a slow lateral tracking move/.test(prompts.camara));
    check('«Sólo cámara»: las personas quedan visualmente quietas', /The people stay visually still, exactly as photographed/.test(prompts.camara));
    check('«Sólo cámara»: no pide cámara fija ni acciones de las personas',
        !/locked off/.test(prompts.camara) && !/The people behave as they did/.test(prompts.camara) && !/keep jogging/.test(prompts.camara));
    check('«Conservadora»: las personas sostienen la pose', /hold the exact pose the photograph captured/.test(prompts.conservador));
    check('«Narrativa»: las personas se animan con la intensidad', /The people behave as they did in that moment/.test(prompts.narrativo));
    check('los dorsales y la silla de ruedas viajan como elementos de identidad (cuando caben)',
        Object.values(prompts).some(p => /race bib 214/.test(p)));
    const legacy = buildScenePrompt({ analysis: { hasPeople: false }, strategy: 'narrativo' });
    check('sin modo (llamadas anteriores) el prompt de siempre no cambia', legacy.startsWith(SCENE_BASE_PROMPT));
    const empty = await quiet(() => buildScenePrompt({ analysis: { hasPeople: false, inventory: ['a building'] }, strategy: 'camara', mode: 'seguro' }));
    check('sin personas el peldaño cámara mueve cámara y entorno, con censo cero', /Only the camera and the surroundings move/.test(empty) && /There are no people/.test(empty));
    check('los movimientos de cámara se alternan por posición', cameraMoveFor(0) !== cameraMoveFor(1) && cameraMoveFor(0) === cameraMoveFor(4));
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ Prompt negativo por peldaño');
{
    const cam = buildSceneNegativePrompt({ analysis: rotaryRun, strategy: 'camara' });
    const nar = buildSceneNegativePrompt({ analysis: rotaryRun, strategy: 'narrativo' });
    check('el negativo del cliente va primero', cam.startsWith('Distorted faces') && nar.startsWith('Distorted faces'));
    check('en «Sólo cámara» NO va el anti-paneo (contradiría lo pedido)', !/camera pan/.test(cam) && !/immobile people/.test(cam));
    check('en «Narrativa» sigue el anti-paneo', /camera pan/.test(nar));
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ Estilo de animación y peldaño de entrada');
{
    check('tres estilos, «Cinematográfico seguro» de fábrica y recomendado',
        Object.keys(ANIMATION_MODES).join() === 'seguro,natural,dinamico' && DEFAULT_ANIMATION_MODE === 'seguro'
        && ANIMATION_MODES.seguro.recommended === true);
    check('cada estilo entra por su peldaño', ANIMATION_MODES.seguro.startStrategy === 'camara'
        && ANIMATION_MODES.natural.startStrategy === 'conservador' && ANIMATION_MODES.dinamico.startStrategy === 'narrativo');
    const risk = assessSceneMotionRisk(rotaryRun);
    check('Rotary Run: riesgo alto y se recomienda el seguro', risk.level === 'alto' && risk.recommendedMode === 'seguro');
    check('rostros pequeños solos ya son riesgo alto',
        assessSceneMotionRisk({ hasPeople: true, personCount: 2, faceScale: 'small' }).level === 'alto');
    check('foto de baja calidad o en penumbra con personas: riesgo alto',
        assessSceneMotionRisk({ hasPeople: true, personCount: 1, imageQuality: 'low' }).level === 'alto'
        && assessSceneMotionRisk({ hasPeople: true, personCount: 1, lighting: 'poor' }).level === 'alto');
    check('un dorsal o una silla de ruedas: riesgo medio',
        assessSceneMotionRisk({ hasPeople: true, personCount: 1, faceScale: 'large', identityItems: ['race bib 1'] }).level === 'medio');
    check('un dato ausente no suma riesgo (no se inventa una medida)',
        assessSceneMotionRisk({ hasPeople: true, personCount: 1, faceScale: 'large' }).level === 'bajo');
    const down = resolveSceneStartStrategy({ mode: 'dinamico', risk, autoControl: true });
    check('dinámica + riesgo alto + control automático → entra por «Sólo cámara», con motivo',
        down.strategy === 'camara' && down.downgraded && /Control automático/.test(down.reason));
    check('sin control automático se respeta el estilo elegido',
        resolveSceneStartStrategy({ mode: 'dinamico', risk, autoControl: false }).strategy === 'narrativo');
    check('riesgo medio baja la dinámica a «Conservadora»',
        resolveSceneStartStrategy({ mode: 'dinamico', risk: assessSceneMotionRisk({ hasPeople: true, personCount: 3 }) }).strategy === 'conservador');
    check('el control automático NUNCA sube: seguro sigue en cámara con riesgo bajo',
        resolveSceneStartStrategy({ mode: 'seguro', risk: assessSceneMotionRisk({ hasPeople: true, personCount: 1, faceScale: 'large' }) }).strategy === 'camara');
    check('sin personas no hay rostro que proteger: el estilo tal cual',
        resolveSceneStartStrategy({ mode: 'dinamico', risk: assessSceneMotionRisk({ hasPeople: false }) }).strategy === 'narrativo');
    check('un estilo desconocido cae al seguro', resolveSceneStartStrategy({ mode: 'turbo' }).strategy === 'camara');
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ Regeneración progresiva');
{
    check('la escalera: movimiento → menos movimiento → sólo cámara → sin IA',
        STRATEGY_LADDER.join() === 'narrativo,conservador,camara,fotografico');
    check('sólo el último peldaño es gratis', STRATEGY_LADDER.filter(id => !SCENE_STRATEGIES[id].paid).join() === 'fotografico');
    const sc = (strategy, attempts, tried = []) => ({ status: 'needs_review', videoUrl: 'x', strategy, attempts, lifecycle: { strategiesTried: tried } });
    const p1 = planSceneRecovery(sc('narrativo', 1, ['narrativo']), { ignoreClip: true });
    check('narrativa rechazada → conservadora (paga)', p1.action === 'retry_paid' && p1.strategy === 'conservador');
    const p2 = planSceneRecovery(sc('conservador', 2, ['narrativo', 'conservador']), { ignoreClip: true });
    check('conservadora rechazada → sólo cámara (paga)', p2.action === 'retry_paid' && p2.strategy === 'camara');
    const p3 = planSceneRecovery(sc('camara', 3, ['narrativo', 'conservador', 'camara']), { ignoreClip: true });
    check('sólo cámara rechazada → respaldo sin IA, automático', p3.action === 'fallback' && p3.automatic === true && p3.strategy === 'fotografico');
    const p4 = planSceneRecovery(sc('camara', 1, ['camara']), { ignoreClip: true });
    check('modo seguro: su único respaldo es la foto en movimiento (1 generación)', p4.action === 'fallback');
    const p5 = planSceneRecovery(sc('narrativo', 3, ['narrativo']), { ignoreClip: true });
    check('el tope de 3 generaciones manda sobre la escalera', p5.action === 'fallback');
    const p6 = planSceneRecovery(sc('narrativo', 1, ['narrativo', 'conservador']), { ignoreClip: true });
    check('un peldaño ya probado se salta', p6.action === 'retry_paid' && p6.strategy === 'camara');
    check('regeneración inteligente apagada: la escena espera a una persona',
        planSceneRecovery(sc('narrativo', 1, ['narrativo']), { ignoreClip: true, smart: false }).action === 'exhausted');
    process.env.REEL_AUTO_STILL_FALLBACK = 'off';
    check('REEL_AUTO_STILL_FALLBACK=off restituye v4.1029 (sin respaldo automático)',
        planSceneRecovery(sc('camara', 3, ['camara']), { ignoreClip: true }).action === 'exhausted');
    delete process.env.REEL_AUTO_STILL_FALLBACK;
    check('a mano, la foto en movimiento NO es automática', planSceneRecovery({ status: 'error', strategy: 'narrativo', attempts: 1 }, { forceStrategy: 'fotografico' }).automatic === false);
    check('una escena con clip utilizable no se toca', planSceneRecovery({ status: 'ready', videoUrl: 'x' }).action === 'skip');
    check('«Sólo cámara» y la foto en movimiento son peldaños de cámara (no se rescatan como congeladas)',
        isCameraStrategy('camara') && isCameraStrategy('fotografico') && !isCameraStrategy('narrativo'));
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ AI Video Quality Assurance: criterios y calibración');
{
    const { assessVideoQa } = qaLib;
    const frames = (n, over = {}) => Array.from({ length: n }, (_, i) => ({ at: i * 0.5, faceConsistency: 9, identityDrift: false, deformation: false, anatomyErrors: false, clothingChanged: false, identityItemsAltered: false, peopleLeft: 3, ...((typeof over === 'function') ? over(i) : over) }));
    const people = { verdict: 'ok', invented: false };
    const temporalOk = { checked: true, stable: true, spikeRatio: 1.6, samples: 24 };
    const sharpOk = { checked: true, ratio: 0.8 };
    const base = { people, composition: { failed: false }, temporal: temporalOk, sharpness: sharpOk, lifeScore: 60, analysis: rotaryRun };

    const good = assessVideoQa({ ...base, perFrame: frames(10) });
    check('un clip fiel pasa con criterios medidos', good.verdict === 'passed' && good.measuredCount >= 8);
    const two = assessVideoQa({ ...base, perFrame: frames(10, i => (i === 3 || i === 7 ? { faceConsistency: 4 } : {})) });
    check('rostros bajo 6 en DOS fotogramas → rechazo de identidad', two.verdict === 'failed' && two.identityFailed && two.failureCode === 'face_altered');
    const one = assessVideoQa({ ...base, perFrame: frames(10, i => (i === 3 ? { faceConsistency: 5 } : {})) });
    check('un solo fotograma bajo 6 es un AVISO, no un rechazo', one.verdict === 'passed_with_warnings' && !one.identityFailed);
    const collapse = assessVideoQa({ ...base, perFrame: frames(10, i => (i === 5 ? { faceConsistency: 2 } : {})) });
    check('un rostro desfigurado (≤ 3/10) rechaza aun en un solo fotograma', collapse.verdict === 'failed');
    const anat = assessVideoQa({ ...base, perFrame: frames(10, i => (i < 2 ? { anatomyErrors: true } : {})) });
    check('anatomía rota corroborada → rechazo', anat.failed.includes('anatomy') && anat.failureCode === 'anatomy_altered');
    const bib = assessVideoQa({ ...base, perFrame: frames(10, i => (i > 7 ? { identityItemsAltered: true } : {})) });
    check('un dorsal o una silla de ruedas alterados en dos fotogramas → rechazo', bib.failed.includes('gear') && bib.identityFailed);
    const clothes = assessVideoQa({ ...base, perFrame: frames(10, i => (i % 4 === 0 ? { clothingChanged: true } : {})) });
    check('ropa cambiada corroborada → rechazo', clothes.failed.includes('clothing'));
    const temporal = assessVideoQa({ ...base, temporal: { checked: true, stable: false, spikeRatio: 7, spikeAt: 2.5, reason: 'salto' }, perFrame: frames(10) });
    check('un salto entre fotogramas rechaza (consistencia temporal)', temporal.failed.includes('temporal') && temporal.failureCode === 'temporal_unstable');
    const blurry = assessVideoQa({ ...base, sharpness: { checked: true, ratio: 0.2 }, perFrame: frames(10) });
    check('nitidez desplomada rechaza, pero no es identidad', blurry.failed.includes('sharpness') && !blurry.identityFailed);
    check('nitidez algo menor es aviso', assessVideoQa({ ...base, sharpness: { checked: true, ratio: 0.42 }, perFrame: frames(10) }).warnings.includes('sharpness'));
    const invented = assessVideoQa({ ...base, people: { verdict: 'failed', invented: true, reason: 'una persona de más' }, perFrame: frames(10) });
    check('una persona inventada o duplicada rechaza', invented.failed.includes('people') && invented.identityFailed);
    const noVision = assessVideoQa({ ...base, perFrame: [] });
    const faceNo = noVision.criteria.find(c => c.id === 'face');
    check('sin modelo de visión: rostros «Sin comprobar», nunca un ✓ por defecto', faceNo.state === 'unmeasured');
    const empty = assessVideoQa({ ...base, analysis: { hasPeople: false, personCount: 0 }, perFrame: frames(6, { peopleLeft: 0, faceConsistency: null }) });
    check('sin personas los criterios de rostro y anatomía no aplican', empty.criteria.find(c => c.id === 'face').state === 'not_applicable'
        && empty.criteria.find(c => c.id === 'anatomy').state === 'not_applicable');
    check('sin dorsales ni equipo en la foto el criterio no aplica',
        assessVideoQa({ ...base, analysis: { hasPeople: true, personCount: 2 }, perFrame: frames(6) }).criteria.find(c => c.id === 'gear').state === 'not_applicable');
    const cam = assessVideoQa({ ...base, strategy: 'camara', cameraOnly: true, lifeScore: 0, perFrame: frames(8) });
    check('en «Sólo cámara» un clip de cámara es lo pedido, no un aviso', cam.criteria.find(c => c.id === 'motion').state === 'ok' && cam.verdict === 'passed');
    check('el código de fallo de la QA llega a la escena (failureCodeOf)',
        failureCodeOf({ qa: two, people: { verdict: 'ok' } }) === 'face_altered' && SCENE_FAILURE_CODES.face_altered.kind === 'semantic');
    check('la composición sigue mandando sobre la QA', failureCodeOf({ qa: two, composition: { collage: true } }) === 'collage');
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ Medidas deterministas (sharp)');
{
    const sharp = (await import('sharp')).default;
    const W = 160, H = 284;
    // Una «escena» con detalle: un patrón de bloques que se desplaza 2 px por
    // muestra — movimiento continuo, como una cámara lenta.
    const frameAt = async (shift, { flash = false, alt = false, patch = false } = {}) => {
        const buf = Buffer.alloc(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            let v = ((((x + shift) >> 4) + (y >> 4)) % 2) ? 200 : 40;
            if (alt) v = (((x >> 2) + (y >> 5)) % 3) * 110;
            if (flash) v = 250;
            // Un «gesto»: una zona del 10 % del cuadro cambia y se queda.
            if (patch && x > 40 && x < 90 && y > 60 && y < 150) v = 255 - v;
            buf[y * W + x] = v;
        }
        return sharp(buf, { raw: { width: W, height: H, channels: 1 } }).png().toBuffer();
    };
    // Movimiento lento y continuo, como una cámara: 1 px por muestra.
    const smooth = [];
    for (let i = 0; i < 24; i++) smooth.push({ at: Number((i * 0.2).toFixed(1)), buffer: await frameAt(i) });
    const st = await qaLib.measureTemporalStability(smooth);
    check(`movimiento continuo: estable (pico ${st.spikeRatio}× el ritmo)`, st.checked && st.stable === true, JSON.stringify(st));
    const glitch = [...smooth];
    glitch[12] = { at: smooth[12].at, buffer: await frameAt(12, { flash: true }) };
    const gl = await qaLib.measureTemporalStability(glitch);
    check(`un fotograma roto que aparece y se va: inestable (${gl.kind}, en ${gl.spikeAt}s)`, gl.checked && gl.stable === false && gl.kind === 'flicker' && gl.spikeAt === 2.4);
    check('los picos de movimiento señalan el instante del defecto', gl.peaks.some(t => Math.abs(t - 2.4) < 0.25 || Math.abs(t - 2.6) < 0.25));
    const gesture = smooth.map((f, i) => i >= 12 ? f : f);
    for (let i = 12; i < 24; i++) gesture[i] = { at: smooth[i].at, buffer: await frameAt(i, { patch: true }) };
    const ge = await qaLib.measureTemporalStability(gesture);
    check(`un gesto rápido que se QUEDA no es inestabilidad (pico ${ge.spikeRatio}×)`, ge.checked && ge.stable === true, JSON.stringify(ge));
    const cutSeq = [...smooth];
    for (let i = 12; i < 24; i++) cutSeq[i] = { at: smooth[i].at, buffer: await frameAt(i, { alt: true }) };
    const cu = await qaLib.measureTemporalStability(cutSeq);
    check(`un corte a otra imagen a mitad del clip: inestable (${cu.kind})`, cu.checked && cu.stable === false && cu.kind === 'cut');
    check('menos de cuatro muestras: no se finge medir', (await qaLib.measureTemporalStability(smooth.slice(0, 2))).checked === false);

    const src = await frameAt(0);
    const same = await qaLib.measureSharpnessRatio(src, [src, src]);
    check(`misma imagen: nitidez ~1 (${same.ratio})`, same.checked && same.ratio > 0.95);
    const blurred = await sharp(src).blur(4).png().toBuffer();
    const bl = await qaLib.measureSharpnessRatio(src, [blurred, blurred]);
    check(`imagen emborronada: nitidez bajo el umbral (${bl.ratio})`, bl.checked && bl.ratio < qaLib.QA_THRESHOLDS.sharpnessFail);
    const flat = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#888' } }).png().toBuffer();
    check('una imagen lisa no tiene detalle que comparar: no se mide', (await qaLib.measureSharpnessRatio(flat, [flat])).checked === false);

    const even = qaLib.evenStamps(5, 8);
    check('ocho fotogramas repartidos por todo el clip', even.length === 8 && even[0] === 0.2 && Math.abs(even[7] - 4.8) < 0.01);
    const peaks = qaLib.pickPeakStamps([2.5, 2.52, 0.25, 3.8], even);
    check('los picos se suman sin repetir instantes ya muestreados', peaks.length === 2 && !peaks.includes(0.25));
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ Muestreo denso con FFmpeg real');
{
    let ffmpegPath = null;
    try { ffmpegPath = (await import('ffmpeg-static')).default; } catch { /* sin binario */ }
    if (!ffmpegPath || !existsSync(ffmpegPath)) {
        check('ffmpeg-static disponible', false, 'no se encontró el binario');
    } else {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'reel-qa-'));
        try {
            const out = path.join(dir, 'clip.mp4');
            execFileSync(ffmpegPath, ['-y', '-f', 'lavfi', '-i', 'testsrc2=size=270x480:rate=24:duration=5',
                '-vf', "drawbox=enable='between(t,2.4,2.75)':x=0:y=0:w=iw:h=ih:color=white:t=fill",
                '-pix_fmt', 'yuv420p', out], { stdio: 'ignore' });
            const ff = await import('../server/lib/reelFfmpeg.js');
            const buf = readFileSync(out);
            const dense = await ff.extractDenseFrames(buf, { durationSec: 5, samples: qaLib.QA_DENSE_SAMPLES });
            check(`24 muestras del clip completo en una pasada (${dense.length})`, dense.length >= 22);
            const t = await qaLib.measureTemporalStability(dense);
            check(`el destello de 0,35 s se detecta (${t.kind}, pico ${t.spikeRatio}×)`, t.checked && t.stable === false, JSON.stringify({ r: t.spikeRatio, max: t.max, med: t.median }));
            const clean = path.join(dir, 'clean.mp4');
            execFileSync(ffmpegPath, ['-y', '-f', 'lavfi', '-i', 'testsrc2=size=270x480:rate=24:duration=5', '-pix_fmt', 'yuv420p', clean], { stdio: 'ignore' });
            const tc = await qaLib.measureTemporalStability(await ff.extractDenseFrames(readFileSync(clean), { durationSec: 5, samples: qaLib.QA_DENSE_SAMPLES }));
            check(`el mismo clip SIN el destello es estable (sin falso positivo; pico ${tc.spikeRatio}×)`, tc.checked && tc.stable === true, JSON.stringify(tc));
            const picked = await ff.extractFrames(buf, { durationSec: 5, stamps: [0.2, 2.5, 4.8] });
            check('extractFrames acepta instantes explícitos (los picos)', picked.length === 3 && picked[1].at === 2.5);
        } finally { rmSync(dir, { recursive: true, force: true }); }
    }
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ Cableado del servidor (leído de los archivos)');
{
    const ctrl = readFileSync('server/controllers/reelController.js', 'utf8');
    const quality = readFileSync('server/lib/reelQuality.js', 'utf8');
    const routes = readFileSync('server/routes/contentStudio.js', 'utf8');
    const director = readFileSync('server/lib/reelDirector.js', 'utf8');
    check('al crear, el peldaño sale del estilo y del riesgo (control automático)',
        /resolveSceneStartStrategy\(\{ mode: safeAnimationMode, risk: preflight/.test(ctrl));
    check('el estilo, el control automático y la regeneración se guardan en el Reel',
        /animationMode: safeAnimationMode,\s*\n\s*autoControl: safeAutoControl,\s*\n\s*smartRegeneration: safeSmartRegeneration/.test(ctrl));
    check('todo prompt de escena se arma con el maestro (`mode`) y su movimiento de cámara',
        /mode: resolveAnimationMode\(mode\),\s*\n\s*cameraMove: cameraMoveFor\(position\)/.test(ctrl));
    check('el control de calidad muestrea la secuencia completa y los picos',
        /extractDenseFrames\(videoBuffer/.test(ctrl) && /pickPeakStamps\(temporal\.peaks, even\)/.test(ctrl));
    check('el verificador no aprueba con la QA rechazada', /&& qa\.verdict !== 'failed'/.test(quality));
    check('la identidad rechazada sube la escalera y, agotada, se REEMPLAZA sin IA',
        /const esIdentidad = \(sc\) =>/.test(ctrl) && /if \(planOf\(sc\)\.action === 'fallback'\) \{\s*\n\s*await fallbackSceneSafely\(sc, motivo\)/.test(ctrl));
    check('«Sólo cámara» no se rescata como escena congelada', /&& !isCameraStrategy\(sc\.strategy\)/.test(ctrl));
    check('«Aprobar escena» rechaza un clip con identidad rechazada (en el servidor)',
        /QA_IDENTITY_REJECTED/.test(ctrl) && /reels\/:id\/scenes\/:sceneId\/approve', authMiddleware, requireStudioTool\('video'\), approveSceneClip/.test(routes));
    check('el análisis pide tamaño de rostros, calidad, luz y elementos de identidad',
        /"faceScale"/.test(director) && /"imageQuality"/.test(director) && /"lighting"/.test(director) && /"identityItems"/.test(director));
    check('el modelo de visión compara ropa, dorsales/equipo y rostros borrosos',
        /"clothingChanged": boolean/.test(quality) && /"identityItemsAltered": boolean/.test(quality) && /"blurryFaces": boolean/.test(quality));
    check('el catálogo expone los estilos y la política de fidelidad', /animationModes: Object\.values\(ANIMATION_MODES\)/.test(ctrl) && /fidelityPolicy:/.test(ctrl));
    check('el desglose previo declara el techo de la regeneración', /paidGenerationsMaxPerScene: paidRungs/.test(ctrl));
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ Interfaz (leída de los archivos)');
{
    const vc = readFileSync('src/components/admin/content-studio/VideoCreator.tsx', 'utf8');
    const fp = readFileSync('src/components/admin/content-studio/ReelFidelityPanels.tsx', 'utf8');
    check('el creador envía estilo, control automático y regeneración inteligente',
        /animationMode: fidelity\.animationMode,\s*\n\s*autoControl: fidelity\.autoControl,\s*\n\s*smartRegeneration: fidelity\.smartRegeneration/.test(vc));
    check('la sección «Fidelidad visual y animación» está en el formulario', /<AnimationFidelityPanel/.test(vc) && /Fidelidad visual y animación/.test(fp));
    check('«Cinematográfico seguro» es el de fábrica en la pantalla', /animationMode: 'seguro'/.test(fp));
    check('las cuatro preservaciones se muestran como «Siempre activo»',
        ['Preservación de rostros', 'Preservación anatómica', 'Consistencia temporal', 'Preservación del vestuario'].every(l => fp.includes(l)) && /Siempre activo/.test(fp));
    check('cada escena tiene su panel de fidelidad', /<SceneFidelityPanel/.test(vc));
    for (const a of ['Aprobar escena', 'Regenerar con menor movimiento', 'Regenerar en modo cinematográfico seguro', 'Animar únicamente la cámara', 'Reemplazar fotografía', 'Comparar con la original']) {
        check(`acción por escena: «${a}»`, fp.includes(a));
    }
    check('estado de rostros y de anatomía por escena', /prefix="Rostros"/.test(fp) && /prefix="Anatomía"/.test(fp));
    check('lo no medido se dice «Sin comprobar»', /Sin comprobar/.test(fp));
}

console.log(`\n${ok} correctas, ${ko} fallidas`);
process.exit(ko ? 1 : 0);
