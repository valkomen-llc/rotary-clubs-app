// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — reglas de edición, revisión de fotos y etapas
// v4.1404.0 · `npm run test:reels:editing`
//
// Sin base, credenciales ni red: prueban el CRITERIO —qué se hace con cada
// foto, qué se le pide al modelo, cuándo se reutiliza, cuándo se detiene el
// Reel para revisar y cómo se pintan las ocho etapas—, más unas lecturas del
// código que fijan el cableado (la compuerta antes de los créditos de video).
// ════════════════════════════════════════════════════════════════════

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
    EDIT_RULES, LEGACY_EDIT_RULES, normalizeEditRules, sanitizeEditInstructions, combineInstructions,
    sanitizeOverlays, overlaysToRemove, authorshipKept, decideImageAction, buildEditPrompt,
    buildExpansionExtras, filterProtectAgainstOverlays, imageEditCacheKey, estimateImageProcessing,
    videoEditorNote, MAX_EDIT_INSTRUCTIONS, MAX_VIDEO_NOTE_CHARS
} from '../server/lib/reelEditRules.js';
import {
    PIPELINE_STAGES, buildPipelineStages, imageStateOf, sceneNeedsReview, isImageReviewPending, reviewSummary
} from '../server/lib/reelPipeline.js';
import { REEL_STATUSES, buildScenePrompt } from '../server/lib/reelSpec.js';
import { buildExpansionPrompt } from '../server/lib/canvasExpansion.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

let ok = 0, ko = 0;
const check = (name, cond, extra = '') => {
    if (cond) { ok += 1; console.log(`  OK    ${name}`); }
    else { ko += 1; console.log(`  FALLA ${name}${extra ? ` — ${extra}` : ''}`); }
};
const section = (t) => console.log(`\n▸ ${t}`);

section('LAS REGLAS');
check('el catálogo tiene las cinco reglas del pedido', Object.keys(EDIT_RULES).join(',') === 'adaptFormat,removeOverlays,preserveIdentity,enhanceQuality,autoOrder');
check('preservar identidad está bloqueada', EDIT_RULES.preserveIdentity.locked === true);
check('ordenar por IA está apagada por defecto (el orden del usuario manda, v4.797)', EDIT_RULES.autoOrder.default === false);
{
    const r = normalizeEditRules(null);
    check('sin reglas, el comportamiento de antes: adaptar sí, limpiar no, optimizar no',
        !r.provided && r.rules.adaptFormat && !r.rules.removeOverlays && !r.rules.enhanceQuality);
    const off = normalizeEditRules({ preserveIdentity: false, adaptFormat: false });
    check('la identidad no se puede apagar desde el navegador', off.rules.preserveIdentity === true);
    check('adaptar se puede apagar en el estándar', off.rules.adaptFormat === false);
    const forced = normalizeEditRules({ adaptFormat: false }, { requireExpansion: true });
    check('un preset que exige adaptar la vuelve a encender y lo DICE', forced.rules.adaptFormat === true && forced.notes.length === 1);
    const auth = normalizeEditRules({ removeOverlays: false, removeAuthorship: true });
    check('la autoría sólo se quita con la limpieza encendida', auth.rules.removeAuthorship === false);
}

section('LAS INSTRUCCIONES');
check('vacías → null', sanitizeEditInstructions('   \n ') === null);
check('se colapsan saltos y espacios', sanitizeEditInstructions('uno\n\n  dos\tTres') === 'uno dos Tres');
check('se acotan por palabra entera', sanitizeEditInstructions('palabra '.repeat(200)).length <= MAX_EDIT_INSTRUCTIONS);
check('global + foto, en ese orden', combineInstructions('conservar rostros', 'quitar el texto blanco') === 'conservar rostros quitar el texto blanco');
check('la nota al modelo de video es más corta', videoEditorNote('x '.repeat(400)).length <= MAX_VIDEO_NOTE_CHARS);

section('LOS SUPERPUESTOS');
const analysis = {
    overlayGraphics: [
        { label: 'the club logo stamped in the bottom-right corner', kind: 'logo', authorship: false },
        { label: 'the photographer signature in the lower left', kind: 'watermark', authorship: true },
        { label: '', kind: 'logo' },
        { label: 'a sticker', kind: 'inventado' }
    ]
};
check('se descartan los sin nombre y el tipo desconocido cae a "other"',
    sanitizeOverlays(analysis.overlayGraphics).length === 3 && sanitizeOverlays(analysis.overlayGraphics)[2].kind === 'other');
check('con la limpieza apagada no se quita nada', overlaysToRemove(analysis, { removeOverlays: false }).length === 0);
check('la marca de autoría se CONSERVA sin autorización',
    overlaysToRemove(analysis, { removeOverlays: true }).every(o => !o.authorship)
    && authorshipKept(analysis, { removeOverlays: true }).length === 1);
check('con autorización, se quita también', overlaysToRemove(analysis, { removeOverlays: true, removeAuthorship: true }).length === 3);

section('QUÉ SE HACE CON CADA FOTO');
const R = { ...LEGACY_EDIT_RULES, removeOverlays: true, enhanceQuality: true };
const inFormat = { action: 'skip', ok: true };
const wide = { action: 'expand', ok: true, grows: 'vertical' };
const tooWide = { action: 'skip', ok: false, reason: 'demasiado apaisada' };
const ov = [{ label: 'corner logo' }];
check('ya cumple y sin superpuestos → NO pasa por un modelo (aunque «optimizar» esté encendida)',
    decideImageAction({ plan: inFormat, rules: R, overlays: [] }).action === 'skip');
check('ya cumple pero con logo pegado → edición (limpieza)',
    decideImageAction({ plan: inFormat, rules: R, overlays: ov }).action === 'edit');
check('fuera de formato → expansión, y la limpieza va en la MISMA pasada',
    (() => { const d = decideImageAction({ plan: wide, rules: R, overlays: ov }); return d.action === 'expand' && d.cleanup && d.reasons[0] === 'format'; })());
check('adaptación apagada → no se expande y se dice la consecuencia',
    (() => { const d = decideImageAction({ plan: wide, rules: { ...R, adaptFormat: false }, overlays: [] }); return d.action === 'skip' && d.declined && /centro/.test(d.consequence); })());
check('demasiado panorámica con logo → se limpia sin cambiar la proporción',
    (() => { const d = decideImageAction({ plan: tooWide, rules: R, overlays: ov }); return d.action === 'edit' && d.refused; })());
check('«regenerar» pedido a mano sobre una foto sana → edición',
    decideImageAction({ plan: inFormat, rules: R, overlays: [], force: true }).action === 'edit');

section('LOS PROMPTS');
{
    const p = buildEditPrompt({ overlays: ov, enhance: true, instructions: 'mantener la luz natural', protect: ['the corner logo watermark', 'the Rotary banner'] });
    check('la edición conserva personas y escena primero', p.indexOf('same people') > -1 && p.indexOf('same people') < p.indexOf('added on top'));
    check('nombra lo que se quita y protege lo físico', /corner logo/.test(p) && /printed on clothing, banners/.test(p));
    check('no pide a la vez conservar lo que se quita', !/Keep these exactly as they appear: the corner logo watermark/.test(p) && /Rotary banner/.test(p));
    check('lleva la optimización y las instrucciones', /well-exposed/.test(p) && /mantener la luz natural/.test(p));
    check('en positivo: sin listas de prohibiciones', !/\bnever\b|\bdo not\b|\bdon't\b/i.test(p));
    check('el filtro de protección deja lo que no se quita',
        filterProtectAgainstOverlays(['the club logo stamped on the corner', 'the woman in red'], [{ label: 'the club logo stamped in the bottom-right corner' }]).join() === 'the woman in red');
    check('sin nada extra, la expansión no suma cláusulas', buildExpansionExtras({}) === null);
    const expansion = buildExpansionPrompt({
        analysis: { photoType: 'evento', protect: ['the club logo stamped in the corner'], sceneAbove: 'sky', sceneBelow: 'grass', lighting: 'soft', perspective: 'eye level', depthOfField: 'deep' },
        plan: { grows: 'vertical' }, targetLabel: '1080x1920',
        extras: buildExpansionExtras({ overlays: ov, enhance: false, instructions: null }), removing: ov
    });
    check('la expansión con limpieza exceptúa los superpuestos y los nombra',
        /apart from the added graphics/.test(expansion) && /corner logo/.test(expansion));
    const legacy = buildExpansionPrompt({
        analysis: { photoType: 'evento', protect: [], sceneAbove: 'sky', sceneBelow: 'grass', lighting: 'soft', perspective: 'eye level', depthOfField: 'deep' },
        plan: { grows: 'vertical' }, targetLabel: '1080x1920'
    });
    check('sin reglas nuevas, el prompt de expansión no cambia de forma', !/added graphics|Additional direction/.test(legacy));
}
{
    const base = buildScenePrompt({ style: 'documental', durationSec: 5, analysis: null });
    const noted = buildScenePrompt({ style: 'documental', durationSec: 5, analysis: null, editorNote: 'movimientos suaves' });
    check('la nota del usuario entra en el prompt de video', noted.includes("Editor's direction") && noted.includes('movimientos suaves'));
    check('sin nota, el prompt de video es el de siempre', base === buildScenePrompt({ style: 'documental', durationSec: 5, analysis: null, editorNote: null }));
    const huge = buildScenePrompt({
        style: 'documental', durationSec: 5, editorNote: 'n'.repeat(240),
        analysis: { hasPeople: true, personCount: 8, subjects: Array.from({ length: 8 }, (_, i) => `person number ${i} wearing a long described outfit with many details`), hasBrand: true, hasText: true, inventory: Array.from({ length: 6 }, (_, i) => `object ${i} with a long description`), motionHint: 'm '.repeat(100) }
    });
    check('con la nota, el prompt sigue dentro del tope de 2500', huge.length <= 2500, String(huge.length));
}

section('REUTILIZACIÓN');
{
    const k = (o = {}) => imageEditCacheKey({ sourceUrl: 'https://x/a.jpg', targetWidth: 1080, targetHeight: 1920, action: 'expand', rules: R, instructions: 'hola', ...o });
    check('misma foto, mismo destino, mismas reglas → misma clave', k() === k());
    check('la firma de la URL no parte la caché', k() === k({ sourceUrl: 'https://x/a.jpg?X-Amz-Signature=1' }));
    check('otro formato → otra clave', k() !== k({ targetWidth: 1920, targetHeight: 1080 }));
    check('otras instrucciones → otra clave', k() !== k({ instructions: 'otra cosa' }));
    check('otras reglas → otra clave', k() !== k({ rules: { ...R, enhanceQuality: false } }));
    check('nada que hacer → sin clave', imageEditCacheKey({ sourceUrl: 'https://x', action: 'skip' }) === null);
    check('la edición sin cambio de proporción no depende de la calidad pedida',
        k({ action: 'edit' }) === k({ action: 'edit', targetWidth: 2160, targetHeight: 3840 }));
}

section('ESTIMACIÓN PREVIA');
{
    const e = estimateImageProcessing({ plans: [wide, inFormat, tooWide, wide], rules: R, expansionCredits: 4 });
    check('cuenta las que necesitan adaptación', e.needAdaptation === 2 && e.refused === 1);
    // v4.1407: la limpieza es su propia etapa y puede tocar las cuatro fotos.
    check('la limpieza se da como MÁXIMO (no se sabe sin mirar)', e.imageCredits.min === 8 && e.imageCredits.max === 24 && e.cleanupCandidates === 4);
    const off = estimateImageProcessing({ plans: [wide, inFormat], rules: { ...R, adaptFormat: false, removeOverlays: false } });
    check('con adaptación apagada, 0 créditos de imagen y se cuentan las que se recortan', off.imageCredits.max === 0 && off.declined === 1);
}

section('LA REVISIÓN');
{
    const sc = (o) => ({ id: o.id || 'x', position: o.position || 0, status: 'pending', expansionReport: null, expandedImageUrl: null, ...o });
    check('foto intacta: no hay nada que revisar', !sceneNeedsReview(sc({})) && imageStateOf(sc({})) === 'untouched');
    check('foto procesada: hay que revisarla', sceneNeedsReview(sc({ expandedImageUrl: 'u', expansionReport: { editAction: 'expand' } })));
    check('foto que falló: también se muestra', sceneNeedsReview(sc({ expansionReport: { failed: true } })));
    check('original elegida: no pide revisión', !sceneNeedsReview(sc({ expansionReport: { userChoice: 'original' } })));
    check('reutilizada: se distingue', imageStateOf(sc({ expandedImageUrl: 'u', expansionReport: { reusedFrom: 's1' } })) === 'reused');
    check('compuerta pendiente sólo con revisión encendida y sin aprobar',
        isImageReviewPending({ imageReview: { enabled: true } }) && !isImageReviewPending({ imageReview: { enabled: true, approvedAt: 'x' } }) && !isImageReviewPending({}));
    const sum = reviewSummary([
        sc({ id: 'a', expandedImageUrl: 'u', expansionReport: { editAction: 'expand', review: { approved: true } } }),
        sc({ id: 'b', expandedImageUrl: 'u', expansionReport: { editAction: 'edit' } }),
        sc({ id: 'c', status: 'expanding' }),
        sc({ id: 'd' })
    ]);
    check('el resumen cuenta aprobadas, en proceso e intactas', sum.toReview === 3 && sum.approved === 1 && sum.processing === 1 && sum.untouched === 1 && !sum.canContinue);
    check('el estado de revisión existe, no es terminal y lo saca el barrido',
        REEL_STATUSES.reviewing_images && !REEL_STATUSES.reviewing_images.terminal && REEL_STATUSES.reviewing_images.awaitsUser === true);
    check('va entre adaptar y animar',
        REEL_STATUSES.reviewing_images.order > REEL_STATUSES.expanding.order && REEL_STATUSES.reviewing_images.order < REEL_STATUSES.generating.order);
}

section('LAS OCHO ETAPAS');
{
    check('ocho etapas, en el orden del pedido', PIPELINE_STAGES.map(s => s.number).join() === '01,02,03,04,05,06,07,08');
    const scenes = [
        { id: 'a', position: 0, status: 'pending', expandedImageUrl: 'u', expansionReport: { editAction: 'expand' } },
        { id: 'b', position: 1, status: 'pending', expansionReport: { action: 'skip', ok: true } },
        { id: 'c', position: 2, status: 'pending', expansionReport: { action: 'skip', ok: true } }
    ];
    const review = buildPipelineStages({ status: 'reviewing_images', format: '9:16', analysis: [{}, {}, {}], direction: { scenes: [{}, {}, {}] }, config: { imageReview: { enabled: true } } }, scenes);
    const by = Object.fromEntries(review.map(s => [s.id, s]));
    check('en revisión: 04 espera a una persona', by.validation.state === 'waiting');
    check('en revisión: 03 lista, 06 pendiente', by.adaptation.state === 'done' && by.animation.state === 'pending');
    check('03 trae el estado de cada escena', by.adaptation.scenes.length === 3);
    const none = buildPipelineStages({ status: 'generating', analysis: [{}, {}, {}], direction: { scenes: [] }, config: {} },
        scenes.map(s => ({ ...s, expandedImageUrl: null, expansionReport: { action: 'skip', ok: true }, kieJobId: 'k', status: 'generating' })));
    check('sin fotos procesadas, 03 y 04 «no hizo falta»',
        none.find(s => s.id === 'adaptation').state === 'skipped' && none.find(s => s.id === 'validation').state === 'skipped');
    check('animando: 06 en curso', none.find(s => s.id === 'animation').state === 'running');
    const done = buildPipelineStages({ status: 'ready', videoUrl: 'v', width: 1920, height: 1080, durationSec: 27.5, analysis: [{}], direction: { scenes: [{}] }, config: {} },
        [{ id: 'a', position: 0, status: 'ready', videoUrl: 'c' }]);
    check('listo: todo terminado', done.every(s => ['done', 'skipped'].includes(s.state)), done.map(s => s.state).join());
    const broken = buildPipelineStages({ status: 'incomplete', analysis: [{}], direction: { scenes: [{}] }, config: {} },
        [{ id: 'a', position: 0, status: 'ready', videoUrl: 'c' }, { id: 'b', position: 1, status: 'error', kieJobId: 'k' }]);
    check('incompleto: 06 en error y dice cuántas faltan', broken.find(s => s.id === 'animation').state === 'error');
}

section('EL CABLEADO (se lee el código)');
{
    const ctrl = read('server/controllers/reelController.js');
    check('con la revisión pendiente, `advance` no despacha video', /if \(!reviewPending\) await Promise\.allSettled\(ready\.filter\(sc => !sceneImageBlocksAnimation\(sc\)\)\.map/.test(ctrl));
    check('con la revisión pendiente, no arrancan música, voz ni copies', /if \(!reviewPending\) await advanceSideTracks\(project\)/.test(ctrl));
    check('`advance` no toca un Reel que espera a una persona', /if \(project\.status === 'reviewing_images'\) return project;/.test(ctrl));
    check('el barrido del cron excluye lo que espera a una persona', /st\.terminal \|\| st\.awaitsUser/.test(ctrl));
    check('al crear, con revisión pendiente no se despacha nada', /const readyToAnimate = holdForReview \? \[\] :/.test(ctrl));
    check('continuar reclama el proyecto antes de despachar', /WHERE id = \$1 AND status IN \('reviewing_images', 'expanding'\) RETURNING \*/.test(ctrl));
    check('regenerar el VIDEO de una escena se bloquea durante la revisión', /Las fotografías están en revisión/.test(ctrl));
    check('la reutilización no se adueña del archivo (expandedS3Key NULL)', /expanded: \{ url: reusable\.expandedImageUrl, key: null \}/.test(ctrl));
    const routes = read('server/routes/contentStudio.js');
    for (const r of ['images/continue', 'image/approve', 'image/regenerate', 'image/replace', 'image/original']) {
        check(`ruta ${r}`, routes.includes(r));
    }
    const sub = read('server/lib/submissionReelSpec.js');
    check('el Reel de una solicitud sigue topado en 5', /MAX_REEL_IMAGES = Math\.min\(5, MAX_SCENE_COUNT\)/.test(sub));
    const ui = read('src/components/admin/content-studio/VideoCreator.tsx');
    check('la pantalla pide la revisión al crear', /reviewImages: true/.test(ui));
    check('la pantalla ya no dice «Las tres fotos del Reel»', !ui.includes('Las tres fotos del Reel') && ui.includes('Fotografías del video'));
    check('la pantalla no fija «~15 s»', !ui.includes('~15 s ·'));
    check('no se sondea mientras se espera la aprobación', /reel\.status === 'reviewing_images'\) \{\s*\n\s*if \(pollRef\.current\)/.test(ui));
}

console.log(`\n${ko ? '✗' : '✓'} ${ok} pruebas pasan, ${ko} fallan\n`);
process.exit(ko ? 1 : 0);
