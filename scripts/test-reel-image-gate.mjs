// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — pipeline de imagen por etapas y control de calidad
// v4.1407.0 · `npm run test:reels:image`
//
// Sin base, credenciales ni red. Las imágenes se fabrican con sharp: una foto
// con textura y figuras, un «modelo» que la achica y la corre dentro de un
// lienzo vertical, una franja de logotipos y su limpieza. Prueba lo que el
// reporte del 2026-12-01 mostró roto:
//   · la conservación medida sobre la región REAL de la foto (no el centro
//     supuesto) y SIN contar lo limpiado a propósito;
//   · la limpieza LOCAL: fuera de los recuadros, la foto queda idéntica;
//   · la composición protegida: los píxeles de la foto vuelven intactos;
//   · el control de calidad, los reintentos por causa y «usar la original»;
//   · y, leyendo el código, que nada sin control llega al motor de video.
// ════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
    findPlacement, compositeProtected, compositeCleanup, changeInRects,
    consolidateOverlayBoxes, boxesToPixels, measurePreservation, enhancePhoto, PROTECT_SETTINGS
} from '../server/lib/reelImageProtect.js';
import {
    evaluateImageGate, planImageRetry, resolveRegenOperations, originalCompliance,
    sceneImageBlocksAnimation, REGEN_OPERATIONS, IMAGE_STAGES, IMAGE_PIPELINE_VERSION
} from '../server/lib/reelImageGate.js';
import { imageStateOf, sceneGatePassed, reviewSummary } from '../server/lib/reelPipeline.js';

const raiz = process.cwd();
const read = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');
let ok = 0, ko = 0;
const check = (name, cond, extra = '') => {
    if (cond) { ok += 1; console.log(`  OK    ${name}`); }
    else { ko += 1; console.log(`  FALLA ${name}${extra ? ` — ${extra}` : ''}`); }
};
const section = (t) => console.log(`\n▸ ${t}`);

// ── Imágenes de prueba ──
const noise = async (w, h, seed, blur = 6) => {
    const d = Buffer.alloc(w * h * 3); let s = seed;
    for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s >> 16) & 255; }
    return sharp(d, { raw: { width: w, height: h, channels: 3 } }).blur(blur).png().toBuffer();
};
const photo = async () => sharp(await noise(1600, 1000, 7)).composite([{ input: Buffer.from(
    `<svg width="1600" height="1000"><circle cx="500" cy="420" r="180" fill="#d33"/><rect x="950" y="260" width="260" height="420" fill="#36c"/>` +
    `<rect x="0" y="880" width="1600" height="120" fill="#fff"/><rect x="120" y="905" width="220" height="70" fill="#111"/><rect x="700" y="905" width="220" height="70" fill="#111"/><rect x="1250" y="905" width="220" height="70" fill="#111"/></svg>`) }]).png().toBuffer();

const base = await photo();
const fakeModel = async ({ scale = 0.94, dy = -110, tint = 1.04, seed = 99 } = {}) => {
    const rw = Math.round(1080 * scale), rh = Math.round(rw * 1000 / 1600);
    const left = Math.round((1080 - rw) / 2), top = Math.round((1920 - rh) / 2) + dy;
    const placed = await sharp(base).resize(rw, rh).modulate({ brightness: tint }).png().toBuffer();
    return { buffer: await sharp(await noise(1080, 1920, seed)).composite([{ input: placed, left, top }]).png().toBuffer(), truth: { left, top, width: rw, height: rh } };
};

section('DÓNDE QUEDÓ LA FOTO (alineación por escala y posición)');
{
    const { buffer, truth } = await fakeModel();
    const p = await findPlacement(base, buffer, { grows: 'vertical' });
    check('encuentra la foto achicada un 6 % y corrida hacia arriba', p.ok && Math.abs(p.region.width - truth.width) <= 20 && Math.abs(p.region.top - truth.top) <= 15,
        JSON.stringify({ found: p.region, truth }));
    check('con correlación alta', p.score >= 0.9, String(p.score));
    const other = await findPlacement(base, await noise(1080, 1920, 3), { grows: 'vertical' });
    check('en un lienzo AJENO la correlación es baja (no se compondría encima)', other.score < PROTECT_SETTINGS().minAlignScore, String(other.score));
    const centered = await fakeModel({ scale: 1, dy: 0 });
    const pc = await findPlacement(base, centered.buffer, { grows: 'vertical' });
    check('también la encuentra cuando el modelo sí la dejó centrada y a escala', Math.abs(pc.region.width - 1080) <= 22, JSON.stringify(pc.region));
}

section('LA CONSERVACIÓN SE MIDE DONDE ESTÁ LA FOTO');
{
    const { buffer, truth } = await fakeModel();
    const assumed = { left: 0, top: Math.round((1920 - 675) / 2), width: 1080, height: 675 };
    const atAssumed = await measurePreservation({ baseBuffer: base, candidateBuffer: buffer, region: assumed });
    const atTruth = await measurePreservation({ baseBuffer: base, candidateBuffer: buffer, region: truth });
    check('medida en el centro supuesto, una foto intacta parece mal conservada (el defecto del reporte)', atAssumed.score < 0.82, String(atAssumed.score));
    check('medida en la región real, se ve conservada', atTruth.score >= 0.9, String(atTruth.score));
}

section('LA COMPOSICIÓN PROTEGIDA');
{
    const { buffer } = await fakeModel();
    const p = await findPlacement(base, buffer, { grows: 'vertical' });
    const comp = await compositeProtected({ outBuffer: buffer, baseBuffer: base, placement: p, targetWidth: 1080, targetHeight: 1920 });
    const meta = await sharp(comp.buffer).metadata();
    check('el resultado mide EXACTAMENTE 1080×1920', meta.width === 1080 && meta.height === 1920);
    const pres = await measurePreservation({ baseBuffer: base, candidateBuffer: comp.buffer, region: comp.region, featherPx: comp.feather });
    check('la foto vuelve con sus píxeles (conservación ≥ 0,97 fuera de la transición)', pres.score >= 0.97, String(pres.score));
    check('la foto conserva su proporción (no se estira)', Math.abs(comp.region.width / comp.region.height - 1.6) < 0.01, JSON.stringify(comp.region));
    // Horizontal: una foto vertical en un lienzo 16:9.
    const vbase = await sharp(base).rotate(90).png().toBuffer();
    const vw = Math.round(1080 * 0.95 * 1000 / 1600), vh = Math.round(1080 * 0.95);
    const hout = await sharp(await noise(1920, 1080, 5)).composite([{ input: await sharp(vbase).resize(vw, vh).png().toBuffer(), left: Math.round((1920 - vw) / 2) + 60, top: Math.round((1080 - vh) / 2) }]).png().toBuffer();
    const hp = await findPlacement(vbase, hout, { grows: 'horizontal' });
    const hcomp = await compositeProtected({ outBuffer: hout, baseBuffer: vbase, placement: hp, targetWidth: 1920, targetHeight: 1080, grows: 'horizontal' });
    const hmeta = await sharp(hcomp.buffer).metadata();
    check('vertical → horizontal: la encuentra y sale en 1920×1080', hp.score >= 0.9 && hmeta.width === 1920 && hmeta.height === 1080, `${hp.score}`);
}

section('LA LIMPIEZA LOCAL DE LOGOTIPOS');
{
    const boxes = consolidateOverlayBoxes([
        { label: 'logo A', x: 0.075, y: 0.905, w: 0.14, h: 0.07 },
        { label: 'logo B', x: 0.44, y: 0.905, w: 0.14, h: 0.07 },
        { label: 'logo C', x: 0.78, y: 0.905, w: 0.14, h: 0.07 }
    ]);
    check('una fila de logotipos abajo se une en UNA franja', boxes.length === 1 && boxes[0].merged === 3 && boxes[0].edge === 'bottom');
    const rects = boxesToPixels(boxes, 1600, 1000, { pad: 0.25, minPadPx: 12 });
    // El «modelo» limpia la franja pero también redibuja el resto de la foto.
    const edited = await sharp(base).modulate({ brightness: 1.15, hue: 20 }).composite([{ input: Buffer.from('<svg width="1600" height="1000"><rect x="0" y="870" width="1600" height="130" fill="#7a7a7a"/></svg>') }]).png().toBuffer();
    const cl = await compositeCleanup({ baseBuffer: base, editedBuffer: edited, rects });
    const outside = await measurePreservation({ baseBuffer: base, candidateBuffer: cl.buffer, region: { left: 0, top: 0, width: 1600, height: 1000 }, excludeRects: rects });
    check('fuera de los recuadros la foto queda idéntica aunque el modelo la redibujara', outside.score >= 0.99, String(outside.score));
    check('dentro de los recuadros sí cambió (algo se quitó)', (await changeInRects(base, cl.buffer, rects)) > PROTECT_SETTINGS().minCleanupChange);
    check('si el modelo devolvió la foto igual, se detecta', (await changeInRects(base, (await compositeCleanup({ baseBuffer: base, editedBuffer: base, rects })).buffer, rects)) < PROTECT_SETTINGS().minCleanupChange);
    const sinExcluir = await measurePreservation({ baseBuffer: base, candidateBuffer: cl.buffer, region: { left: 0, top: 0, width: 1600, height: 1000 } });
    check('contar lo limpiado como «pérdida» hundía la nota (por qué se excluye)', sinExcluir.score < outside.score - 0.05, `${sinExcluir.score} vs ${outside.score}`);
    const more = boxesToPixels(boxes, 1600, 1000, { pad: 0.25, minPadPx: 12, scale: 2 });
    check('el reintento agranda los recuadros', more[0].height > rects[0].height);
}

section('OPTIMIZACIÓN EN PÍXELES');
{
    const e = await enhancePhoto(base);
    const m = await sharp(e).metadata();
    const pres = await measurePreservation({ baseBuffer: base, candidateBuffer: e, region: { left: 0, top: 0, width: 1600, height: 1000 } });
    check('mismo tamaño y misma estructura (no redibuja)', m.width === 1600 && pres.structure >= 0.97, String(pres.structure));
}

section('EL CONTROL DE CALIDAD');
{
    const target = { width: 1080, height: 1920 };
    const okExp = { required: true, verification: { tiling: { bands: [] }, seam: { detected: false } }, placement: { score: 0.95 } };
    const good = evaluateImageGate({ target, final: { width: 1080, height: 1920 }, rules: { removeOverlays: true },
        cleanup: { required: true, verified: true, remaining: [], removed: ['franja'] }, expansion: okExp, preservation: { score: 0.98 }, people: { checked: true } });
    check('todo bien → pasa', good.passed, JSON.stringify(good.checks.filter(c => !c.ok)));
    const notVerified = evaluateImageGate({ target, final: { width: 1080, height: 1920 }, rules: { removeOverlays: true },
        cleanup: { required: true, verified: false, remaining: [] }, expansion: okExp, preservation: { score: 0.98 } });
    check('limpieza NO verificada → no pasa (no hay verde sin comprobación)', !notVerified.passed && notVerified.checks.find(c => c.id === 'logos').ok === false);
    const remaining = evaluateImageGate({ target, final: { width: 1080, height: 1920 }, rules: { removeOverlays: true },
        cleanup: { required: true, verified: true, remaining: ['logo RUN'] }, expansion: okExp, preservation: { score: 0.98 } });
    check('quedan logotipos → no pasa y dice cuáles', !remaining.passed && /logo RUN/.test(remaining.checks.find(c => c.id === 'logos').detail));
    const edge = evaluateImageGate({ target, final: { width: 1080, height: 1920 }, rules: {},
        expansion: { required: true, verification: { tiling: { emptyEdge: true, bands: [{ name: 'inferior', edgeFlat: true }] }, seam: {} }, placement: { score: 0.9 } }, preservation: { score: 0.95 } });
    check('borde inferior sin completar → no pasa (escena 3 del reporte)', !edge.passed && /inferior/.test(edge.checks.find(c => c.id === 'coverage').detail));
    const low = evaluateImageGate({ target, final: { width: 1080, height: 1920 }, rules: {}, expansion: okExp, preservation: { score: 0.77 } });
    check('conservación 77 % → no pasa: el umbral del 82 % NO se bajó', !low.passed);
    const dims = evaluateImageGate({ target, final: { width: 768, height: 1344 }, rules: {}, expansion: okExp, preservation: { score: 0.95 } });
    check('768×1344 (9:16 redondeado por la pasarela) está dentro de la tolerancia', dims.checks.find(c => c.id === 'dimensions').ok);
    const wrong = evaluateImageGate({ target, final: { width: 1600, height: 1000 }, rules: {}, preservation: { score: 1 } });
    check('una foto apaisada en un video vertical → no pasa', !wrong.passed);
    const noFile = evaluateImageGate({ target, final: null, rules: {} });
    check('sin archivo procesado → no pasa', !noFile.passed);
}

section('REINTENTOS POR CAUSA');
{
    const settings = PROTECT_SETTINGS();
    const edgePlan = planImageRetry({ code: 'edge_flat', attempts: { expand: 1 }, credits: 8, settings, detail: { bands: [{ name: 'inferior' }] } });
    check('borde inferior plano → se rehace la AMPLIACIÓN pidiendo llegar al borde inferior', edgePlan?.stage === 'expand' && /bottom edge/.test(edgePlan.correction));
    const logoPlan = planImageRetry({ code: 'cleanup_remaining', attempts: { cleanup: 1 }, credits: 8, settings });
    check('quedan logotipos → se rehace SÓLO la limpieza, con recuadros más grandes', logoPlan?.stage === 'cleanup' && logoPlan.boxScale > 1);
    check('alineación perdida → corrección de escala y posición', /exact size and position/.test(planImageRetry({ code: 'align', attempts: { expand: 1 }, credits: 4, settings })?.correction || ''));
    check('agotados los intentos → null (la foto queda en corrección)', planImageRetry({ code: 'seam', attempts: { expand: settings.maxExpandAttempts }, credits: 4, settings }) === null);
    check('tope de créditos por escena → null', planImageRetry({ code: 'seam', attempts: { expand: 1 }, credits: settings.maxImageCreditsPerScene, settings }) === null);
    check('cada reintento lleva una corrección distinta del pedido original', ['tiling', 'seam', 'people', 'band_empty', 'preservation'].every(c => planImageRetry({ code: c, attempts: {}, credits: 0, settings })?.correction));
}

section('CORRECCIÓN DESDE LA REVISIÓN');
{
    const r1 = resolveRegenOperations(['logos']);
    check('«eliminar logotipos restantes» rehace sólo la limpieza (conserva la ampliación)', r1.cleanup && !r1.expand && !r1.full);
    const r2 = resolveRegenOperations(['edge_bottom', 'lighting']);
    check('bordes e iluminación rehacen sólo la ampliación, con sus dos correcciones', r2.expand && !r2.cleanup && r2.corrections.length === 2);
    check('sin marcar nada → se regenera todo', resolveRegenOperations([]).full);
    check('las ocho operaciones del pedido', Object.keys(REGEN_OPERATIONS).length === 8);
}

section('«USAR LA ORIGINAL» SIN EXCEPCIONES SILENCIOSAS');
{
    const target = { width: 1080, height: 1920 };
    const wide = originalCompliance({ sourceWidth: 1600, sourceHeight: 1000, target, rules: { adaptFormat: true, removeOverlays: true }, removableOverlays: [{ label: 'franja' }] });
    check('apaisada con logotipos → dos reglas a desactivar a sabiendas', !wide.compliant && wide.violations.map(v => v.rule).join() === 'adaptFormat,removeOverlays');
    const vertical = originalCompliance({ sourceWidth: 1080, sourceHeight: 1920, target, rules: { adaptFormat: true, removeOverlays: true }, removableOverlays: [] });
    check('ya vertical y sin logotipos → cumple', vertical.compliant);
}

section('NADA SIN CONTROL SE ANIMA');
{
    const blocked = { status: 'pending', expansionReport: { stage: 'needs_correction', pipeline: 2 } };
    check('«Requiere corrección» bloquea la animación', sceneImageBlocksAnimation(blocked));
    check('…salvo que se eligió la original a sabiendas', !sceneImageBlocksAnimation({ status: 'pending', expansionReport: { stage: 'needs_correction', userChoice: 'original' } }));
    check('su estado es «needs_correction»', imageStateOf(blocked) === 'needs_correction');
    check('y no pasa el control', !sceneGatePassed(blocked));
    const ready = { status: 'pending', expandedImageUrl: 'u', expansionReport: { pipeline: 2, editAction: 'expand', gate: { passed: true } } };
    check('una lista con el control superado sí pasa', sceneGatePassed(ready));
    const sum = reviewSummary([blocked, ready]);
    check('con una en corrección no se puede continuar', sum.needsCorrection === 1 && !sum.canContinue);
    // v4.1408: Reels procesados con el pipeline anterior que siguen en revisión.
    check('una foto VIEJA que falló no es aprobable (no se anima la original)', !sceneGatePassed({ status: 'pending', expansionReport: { failed: true, action: 'expand' } }));
    check('una foto VIEJA procesada sigue siendo aprobable', sceneGatePassed({ status: 'pending', expandedImageUrl: 'u', expansionReport: { action: 'expand' } }));
    check('etapas con los nombres del pedido', IMAGE_STAGES.needs_correction.label === 'Requiere corrección' && IMAGE_STAGES.ready.label === 'Lista para aprobación');
    check('pipeline versión 2', IMAGE_PIPELINE_VERSION === 2);
}

section('EL CABLEADO (se lee el código)');
{
    const ctrl = read('server/controllers/reelController.js');
    check('el despacho al motor de video bloquea la foto en corrección', /if \(sceneImageBlocksAnimation\(scene\)\) return scene;/.test(ctrl));
    check('ya no existe «se anima la fotografía original» tras agotar reintentos', !/Se agotaron los reintentos de adaptación: se anima la fotografía original/.test(ctrl));
    check('el mensaje nuevo', ctrl.includes('La fotografía requiere ajustes adicionales antes de ser animada.'));
    check('aprobar exige el control superado', /if \(approved && !sceneGatePassed\(scene\)\)/.test(ctrl));
    check('continuar exige todas resueltas', /const unresolved = scenes\.filter\(sc => sceneNeedsReview\(sc\) && !sceneGatePassed\(sc\)\)/.test(ctrl));
    check('la limpieza se verifica con una segunda inspección', /verifyOverlaysRemoved\(url,/.test(ctrl));
    check('la ampliación se valida sobre la región hallada', /verifyExpansion\(base, final, \{ grows \}, \{ region \}\)/.test(ctrl));
    check('un Reel sin revisión pedida se detiene si hay fotos en corrección', /forced: true/.test(ctrl));
    check('«usar la original» exige desactivar las reglas incumplidas', /requiresRuleChange: uncovered/.test(ctrl));
    check('«eliminar logotipos restantes» también limpia una foto del pipeline anterior sin volver a ampliar', /const legacyOnto = previous\.pipeline !== IMAGE_PIPELINE_VERSION/.test(ctrl));
    const ui = read('src/components/admin/content-studio/ReelImageReview.tsx');
    check('«Aprobar» deshabilitado sin el control superado', /disabled=\{busy \|\| \(!scene\.imageApproved && !gateOk\)\}/.test(ui));
    check('se muestra el candidato que no pasó, con su advertencia', /No superó el control — no se animará/.test(ui));
    check('ya no queda «Sin versión procesada: se anima la original»', !/Sin versión procesada: se anima la original/.test(ui));
}

console.log(`\n${ko ? '✗' : '✓'} ${ok} pruebas pasan, ${ko} fallan\n`);
process.exit(ko ? 1 : 0);
