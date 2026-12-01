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


// Caso de prueba de la Rotary Run (v4.1415, sigue vigente para la QA).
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
    // v4.1418: «sólo cámara» ya no es lo pedido en ninguna estrategia (ver la sección Living Moment).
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
// v4.1418 — «Living Moment Animation» (supersede la política de v4.1415)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n▸ Living Moment: el prompt de cada escena');
{
    const L = spec;
    const woman = {
        hasPeople: true, personCount: 3, faceScale: 'large', subjects: ['the woman with crossed arms', 'a runner behind', 'a runner far behind'],
        hasBrand: true, identityItems: ['race bib on the runner behind'],
        activity: 'a running race',
        motionPlan: { activityType: 'sport', primary: 'the woman keeps her arms crossed, breathes, blinks, her smile grows and her ponytail sways', secondary: 'runners behind her keep jogging past', environment: 'tree leaves sway', objects: '' }
    };
    check('el maestro «Living Moment» es el texto del cliente',
        L.LIVING_MOMENT_PROMPT.startsWith('Transform the reference photograph into a living, authentic, photorealistic cinematic moment.')
        && L.LIVING_MOMENT_PROMPT.endsWith('Generate a living moment, not an animated slideshow.')
        && L.LIVING_MOMENT_PROMPT.includes('Camera motion may enhance the cinematic result, but must never be the only source of motion.'));
    check('el negativo «Living Moment» es el del cliente (estático, Ken Burns, sólo cámara… y dorsales)',
        L.LIVING_MOMENT_NEGATIVE_PROMPT.startsWith('Static photograph, frozen subjects, still image slideshow, Ken Burns effect, camera-only movement')
        && L.LIVING_MOMENT_NEGATIVE_PROMPT.includes('bib number changes') && L.LIVING_MOMENT_NEGATIVE_PROMPT.endsWith('aggressive face restoration.'));
    const variants = [['narrativo', 'natural'], ['narrativo', 'deportiva'], ['narrativo', 'cinematografica'], ['conservador', 'sutil'], ['camara', 'sutil']];
    const out = {};
    for (const [st, int] of variants) {
        out[`${st}/${int}`] = await quiet(() => L.buildScenePrompt({ analysis: woman, strategy: st, intensity: int, mode: 'living', corrections: [L.CORRECTION_CLAUSES.face], sceneNote: 'Mantén la sonrisa', cameraMove: L.cameraMoveFor(1), durationSec: 5 }));
    }
    for (const [k, p] of Object.entries(out)) {
        check(`${k}: ≤ 2500, con el maestro, el plan, la corrección, la instrucción y el negativo integrado`,
            p.length <= 2500 && (p.startsWith(L.LIVING_MOMENT_PROMPT) || p.startsWith(L.LIVING_MOMENT_PROMPT_COMPACT.slice(0, 60)))
            && /Main subjects: the woman keeps her arms crossed/.test(p) && /Correction from the previous attempt: Keep head turns small/.test(p)
            && /Requested for this scene, within everything above: Mantén la sonrisa/.test(p) && p.includes(L.LIVING_GUARD_CLAUSE), `${p.length}`);
    }
    check('por defecto la cámara es estable y TODO el movimiento sale de la escena', /all the visible motion comes from inside the scene/.test(out['narrativo/natural']));
    check('«Cinematográfica»: la cámara complementa y el movimiento seguiría visible sin ella', /would still be visible with a locked-off camera/.test(out['narrativo/cinematografica']));
    check('«Deportiva»: continúa la acción (zancadas, ruedas)', /coordinated strides/.test(out['narrativo/deportiva']));
    check('«Movimiento localizado»: postura conservada pero claramente viva', /clearly alive within it/.test(out['conservador/sutil']));
    check('«Sólo cámara» (retirada) se arma como movimiento localizado, nunca con personas quietas',
        /clearly alive within it/.test(out['camara/sutil']) && !/stay visually still/.test(out['camara/sutil']));
    check('ningún prompt pide personas quietas ni cámara fija como única fuente', Object.values(out).every(p => !/visually still, exactly as photographed/.test(p)));
    const neg = L.buildSceneNegativePrompt({ analysis: woman, strategy: 'conservador' });
    check('el negativo «Living Moment» va primero y vale para toda estrategia', neg.startsWith('Static photograph, frozen subjects') && /ken burns effect/i.test(neg));
}

console.log('\n▸ Intensidad automática y complejidad');
{
    const L = spec;
    check('seis intensidades, «Automática» de fábrica y recomendada', Object.keys(L.ANIMATION_INTENSITIES).join() === 'auto,sutil,natural,dinamica,deportiva,cinematografica'
        && L.DEFAULT_ANIMATION_INTENSITY === 'auto' && L.ANIMATION_INTENSITIES.auto.recommended);
    check('Rotary Run (multitud, rostros pequeños): complejidad alta → «Sutil», que sigue siendo animación',
        L.resolveSceneAnimation({ analysis: rotaryRun }).intensity === 'sutil' && L.resolveSceneAnimation({ analysis: rotaryRun }).strategy === 'narrativo');
    check('un corredor claro: «Deportiva»', L.resolveSceneAnimation({ analysis: { hasPeople: true, personCount: 1, faceScale: 'large', activity: 'a running race' } }).intensity === 'deportiva');
    check('una reunión sencilla: «Natural» de base', L.resolveSceneAnimation({ analysis: { hasPeople: true, personCount: 2, faceScale: 'large', summary: 'club meeting' } }).intensity === 'natural');
    check('«Dinámica» con varias personas y control automático baja a «Natural»',
        L.resolveSceneAnimation({ requested: 'dinamica', analysis: { hasPeople: true, personCount: 3 } }).intensity === 'natural');
    check('...sin control automático se respeta', L.resolveSceneAnimation({ requested: 'dinamica', autoControl: false, analysis: { hasPeople: true, personCount: 3 } }).intensity === 'dinamica');
    check('un Reel de v4.1415 («seguro») se lee como automático; «dinamico» como «Dinámica»',
        L.resolveAnimationIntensity(undefined, 'seguro') === 'auto' && L.resolveAnimationIntensity(undefined, 'dinamico') === 'dinamica');
    check('menos movimiento nunca llega a cero', L.shiftIntensity('sutil', -1) === 'sutil' && L.shiftIntensity('deportiva', -1) === 'natural');
}

console.log('\n▸ Diagnóstico de un intento rechazado');
{
    const L = spec;
    const d1 = L.diagnoseScene({ errorCode: 'face_altered', fidelity: { qa: { failed: ['face', 'anatomy'] } } });
    check('rostro y anatomía → sus correcciones', d1.causes.includes('face') && d1.causes.includes('anatomy') && d1.identity && d1.corrections.length === 2);
    const d2 = L.diagnoseScene({ strategy: 'narrativo', fidelity: { cameraOnly: true, lifeScore: 0 } });
    check('sólo cámara → «sin movimiento interno», con la corrección que pide animar a las personas', d2.frozen && /visibly move during the whole clip/.test(d2.corrections[0]));
    const d3 = L.diagnoseScene({ errorCode: 'missing_person' });
    check('una persona que desaparece → mantener a todos en cuadro', d3.causes.includes('people') && /every person in view/.test(d3.corrections[0]));
    check('sin respaldo estático automático de fábrica', L.autoStillFallbackEnabled() === false);
}

console.log('\n▸ Movimiento interno: la cámara se compensa (traslación y escala)');
{
    const sharp = (await import('sharp')).default;
    const { measureSceneLife } = await import('../server/lib/reelQuality.js');
    const W = 900, H = 1400;
    const lienzo = Buffer.alloc(W * H * 3);
    let semilla = 4181418;
    for (let i = 0; i < W * H; i++) { semilla = (semilla * 1103515245 + 12345) & 0x7fffffff; const v = 30 + (semilla % 210); lienzo[i * 3] = v; lienzo[i * 3 + 1] = (v * 5) % 256; lienzo[i * 3 + 2] = (v * 3) % 256; }
    const base = await sharp(lienzo, { raw: { width: W, height: H, channels: 3 } }).blur(2).png().toBuffer();
    const crop = async (scale, { patch = false, bright = 0 } = {}) => {
        const cw = Math.round(540 * scale), ch = Math.round(960 * scale);
        let img = sharp(base).extract({ left: Math.round((W - cw) / 2), top: Math.round((H - ch) / 2), width: cw, height: ch }).resize(540, 960);
        let buf = await img.png().toBuffer();
        if (patch) buf = await sharp(buf).composite([{ input: await sharp({ create: { width: 200, height: 260, channels: 3, background: '#f5d0a0' } }).png().toBuffer(), left: 170, top: 300 }]).png().toBuffer();
        if (bright) buf = await sharp(buf).modulate({ brightness: 1 + bright }).png().toBuffer();
        return buf;
    };
    const a = await crop(1), zoomed = await crop(0.92);
    const zoom = await measureSceneLife([a, zoomed]);
    check(`un zoom (Ken Burns) se reconoce como SÓLO cámara (escala ${zoom.cameraShift?.scale})`, zoom.cameraOnly === true, JSON.stringify(zoom));
    const zoomLife = await measureSceneLife([a, await crop(0.92, { patch: true })]);
    check('un zoom CON algo moviéndose dentro no es «sólo cámara»', zoomLife.cameraOnly === false, JSON.stringify(zoomLife));
    const light = await measureSceneLife([a, await crop(1, { bright: 0.12 })]);
    check('un cambio de luz no se confunde con movimiento de cámara', light.cameraOnly === false, JSON.stringify(light));
}

console.log('\n▸ El control de calidad exige movimiento interno');
{
    const { assessVideoQa } = qaLib;
    const frames = Array.from({ length: 8 }, (_, i) => ({ at: i * 0.6, faceConsistency: 9, identityDrift: false, deformation: false, anatomyErrors: false, clothingChanged: false, identityItemsAltered: false, peopleLeft: 2 }));
    const base = { perFrame: frames, people: { verdict: 'ok', invented: false }, composition: { failed: false }, temporal: { checked: true, stable: true, spikeRatio: 1.5, samples: 24 }, sharpness: { checked: true, ratio: 0.8 }, analysis: { hasPeople: true, personCount: 2 } };
    const cam = assessVideoQa({ ...base, strategy: 'camara', cameraOnly: true, lifeScore: 0 });
    check('un clip de sólo cámara se RECHAZA (también en la estrategia retirada «camara»)', cam.verdict === 'failed' && cam.motionFailed && cam.failureCode === 'frozen');
    const still = assessVideoQa({ ...base, strategy: 'narrativo', lifeScore: 10 });
    check('una escena prácticamente quieta se rechaza', still.verdict === 'failed' && still.failed.includes('motion'));
    const live = assessVideoQa({ ...base, strategy: 'narrativo', lifeScore: 70 });
    check('fidelidad Y movimiento: aprobada', live.verdict === 'passed');
    const editorial = assessVideoQa({ ...base, strategy: 'fotografico', cameraOnly: true, lifeScore: 0 });
    check('la foto estática elegida a mano se dice «Sin IA», no se finge animada', editorial.criteria.find(c => c.id === 'motion').state === 'by_construction');
    check('«frozen» es un fallo semántico que se regenera', spec.SCENE_FAILURE_CODES.frozen.kind === 'semantic' && spec.SCENE_FAILURE_CODES.exhausted.label === 'Animación pendiente de resolución');
}

console.log('\n▸ Modelos de KIE auditados (payload exacto)');
{
    process.env.KIE_API_KEY = 'kie-test';
    const kie = await import('../server/services/kieService.js');
    const real = globalThis.fetch;
    const bodies = [];
    globalThis.fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return new Response(JSON.stringify({ code: 200, data: { taskId: 't1' } }), { status: 200 }); };
    try {
        await quiet(() => kie.createKieVideoTask({ model: 'kling/v2-5-turbo-image-to-video-pro', prompt: 'p', imageUrl: 'https://x/y.jpg', duration: 5, negativePrompt: 'static photograph' }));
        await quiet(() => kie.createKieVideoTask({ model: 'kling/v2-1-pro', prompt: 'p', imageUrl: 'https://x/y.jpg', duration: 5, negativePrompt: 'a, '.repeat(400) + 'b' }));
        await quiet(() => kie.createKieVideoTask({ model: 'kling-2.6/image-to-video', prompt: 'p', imageUrl: 'https://x/y.jpg', duration: 5, negativePrompt: 'static photograph' }));
    } finally { globalThis.fetch = real; }
    const [k25, k21, k26] = bodies.map(b => b.input);
    check('Kling 2.5 Turbo Pro: prompt, image_url, duration y negative_prompt — nada más', JSON.stringify(Object.keys(k25)) === '["prompt","image_url","duration","negative_prompt"]');
    check('Kling 2.1 Pro: el negativo se recorta a su tope de 500', k21.negative_prompt.length <= 500 && k21.image_url === 'https://x/y.jpg');
    check('Kling 2.6: sin negative_prompt (no está en su contrato)', JSON.stringify(Object.keys(k26)) === '["prompt","image_urls","duration","sound"]');
    check('el modelo alternativo existe y está disponible', spec.VIDEO_ENGINES.kling25?.model === 'kling/v2-5-turbo-image-to-video-pro' && spec.alternativeEngineId() === 'kling25');
}

console.log('\n▸ Cableado del servidor (leído de los archivos)');
{
    const ctrl = readFileSync('server/controllers/reelController.js', 'utf8');
    const quality = readFileSync('server/lib/reelQuality.js', 'utf8');
    const routes = readFileSync('server/routes/contentStudio.js', 'utf8');
    const director = readFileSync('server/lib/reelDirector.js', 'utf8');
    check('al crear, cada escena entra ANIMADA con la intensidad que admite', /const anim = resolveSceneAnimation\(\{/.test(ctrl) && /const strategy = anim\.strategy;/.test(ctrl));
    check('la intensidad, el control automático y la regeneración se guardan en el Reel',
        /animationIntensity: safeAnimationIntensity,\s*\n\s*autoControl: safeAutoControl,\s*\n\s*smartRegeneration: safeSmartRegeneration/.test(ctrl));
    check('todo prompt de escena es «Living Moment», con correcciones e instrucciones de la escena',
        /mode: mode \|\| 'living'/.test(ctrl) && /corrections: corrections \|\| analysis\?\.lastCorrections/.test(ctrl) && /sceneNote: analysis\?\.sceneNote/.test(ctrl));
    check('la regeneración automática responde al diagnóstico (plan con correcciones e intensidad)', /const diag = plan \|\| diagnoseScene\(scene\);/.test(ctrl) && /shiftIntensity\(analysis\.resolvedIntensity/.test(ctrl));
    check('el último intento puede ir por el modelo alternativo autorizado', /plan\?\.altEngine && isEngineAvailable\(plan\.altEngine\)/.test(ctrl));
    check('una escena sin movimiento interno nunca se usa: se regenera o queda pendiente', /sc\.fidelity\?\.qa\?\.motionFailed === true/.test(ctrl));
    check('pendiente de resolución: sin clip en el montaje, con el último rechazado a la vista', /Animación pendiente de resolución\. No fue posible animar/.test(ctrl) && /rejectedClipUrl: scene\.videoUrl/.test(ctrl));
    check('el montaje no se arma con escenas pendientes', /const stillBroken = finalScenes\.filter\(s => !hasUsableClip\(s\)\);/.test(ctrl));
    check('«Regenerar escena» acepta instrucciones, menos movimiento y el modelo alternativo',
        /const sceneInstructions = typeof body\?\.instructions === 'string'/.test(ctrl) && /const lessMotion = body\?\.lessMotion === true/.test(ctrl) && /const requestedEngine = typeof body\?\.engine === 'string'/.test(ctrl));
    check('el control de calidad muestrea la secuencia completa y los picos', /extractDenseFrames\(videoBuffer/.test(ctrl) && /pickPeakStamps\(temporal\.peaks, even\)/.test(ctrl));
    check('el verificador no aprueba con la QA rechazada', /&& qa\.verdict !== 'failed'/.test(quality));
    check('la visión distingue moverse de deformarse, ocluirse de desaparecer', /NO es una extremidad deformada/.test(quality) && /NO desapareció/.test(quality));
    check('«Aprobar escena» rechaza un clip con identidad rechazada (en el servidor)', /QA_IDENTITY_REJECTED/.test(ctrl) && /approveSceneClip/.test(routes));
    check('el director entrega el plan de movimiento por dimensiones', /"motionPlan": \{/.test(director) && /primary: String\(raw\.motionPlan\.primary/.test(director) && /maxTokens: 1400/.test(director));
}

console.log('\n▸ Interfaz (leída de los archivos)');
{
    const vc = readFileSync('src/components/admin/content-studio/VideoCreator.tsx', 'utf8');
    const fp = readFileSync('src/components/admin/content-studio/ReelFidelityPanels.tsx', 'utf8');
    check('el creador envía intensidad, control automático y regeneración inteligente',
        /animationIntensity: fidelity\.animationIntensity,\s*\n\s*autoControl: fidelity\.autoControl,\s*\n\s*smartRegeneration: fidelity\.smartRegeneration/.test(vc));
    check('«Automática» es la de fábrica y «Movimiento interno obligatorio» está siempre activo', /animationIntensity: 'auto'/.test(fp) && /Movimiento interno obligatorio/.test(fp) && /Siempre activo/.test(fp));
    check('no queda «Cinematográfico seguro» ni «Animar únicamente la cámara»', !/Cinematográfico seguro/.test(fp) && !/Animar únicamente la cámara/.test(fp));
    for (const a of ['Aprobar escena', 'Regenerar con menos movimiento', 'Regenerar escena con estas instrucciones', 'Probar con el modelo alternativo', 'Reemplazar fotografía', 'Comparar con la original']) {
        check(`acción por escena: «${a}»`, fp.includes(a));
    }
    check('la foto estática es un recurso editorial APARTE, con confirmación', /Recurso editorial: usar la fotografía estática/.test(fp) && /No es una animación/.test(fp) && /setConfirmStill\(true\)/.test(fp));
    for (const st of ['Preparando la fotografía', 'Planificando el movimiento', 'Generando la animación', 'Validando movimiento interno y fidelidad', 'Regenerando la escena', 'Animación validada', 'Requiere revisión', 'Animación pendiente de resolución']) {
        check(`estado por escena: «${st}»`, fp.includes(st));
    }
    check('la ficha muestra movimiento planificado, intensidad, modelo, intentos y créditos', /Movimiento planificado/.test(fp) && /Intensidad/.test(fp) && /Modelo/.test(fp) && /Intentos · créditos/.test(fp));
    check('lo no medido se dice «Sin comprobar»', /Sin comprobar/.test(fp));
}


console.log(`\n${ok} correctas, ${ko} fallidas`);
process.exit(ko ? 1 : 0);
