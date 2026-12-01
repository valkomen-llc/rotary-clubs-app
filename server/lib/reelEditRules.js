// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — reglas de edición con IA
// v4.1404.0
//
// QUÉ ES. Lo que el usuario decide sobre CÓMO se tratan sus fotografías antes
// de animarlas: si se adaptan al formato, si se limpian los logotipos
// superpuestos, si se optimiza la calidad, si la IA ordena las escenas, y unas
// instrucciones propias para los modelos.
//
// POR QUÉ ACÁ Y NO EN EL CONTROLADOR. Es CRITERIO puro, igual que
// `reelPresets.js` y `seoRules.js`: no consulta la base, no llama a ningún
// proveedor y no lee el reloj. Se prueba sin credenciales ni red
// (`npm run test:reels:editing`). Lo que decide si una foto pasa por un modelo
// de imagen, qué se le pide y si un resultado anterior se puede reutilizar vive
// acá; el controlador sólo lo ejecuta.
//
// ─── LAS REGLAS QUE NO SE NEGOCIAN ─────────────────────────────────────────
//
// · NO SE POSTPROCESA LA SALIDA DEL MODELO (regla #1 del sitio). La limpieza de
//   logotipos NO es una máscara pegada encima ni un composite: es una edición
//   COMPLETA de la fotografía con lo que hay que quitar NOMBRADO en el prompt,
//   la misma técnica que la adaptación de lienzo (`canvasExpansion.js`). La
//   máscara grande duplicaba en mosaico (v4.317-v4.320) y el composite lo
//   rechazó el cliente dos veces (v4.323-v4.324).
// · UNA FOTO QUE YA CUMPLE NO SE MANDA A UN MODELO. «Optimizar calidad» no es
//   motivo suficiente por sí solo para gastar un crédito ni para arriesgar
//   deriva: se aplica a las fotos que YA pasan por edición (adaptación o
//   limpieza). Lo dice la pantalla.
// · LO FÍSICO SE CONSERVA. Un logotipo estampado en una camiseta, un pendón,
//   una fachada o un uniforme ES parte de la escena real. Sólo se limpia lo
//   que se AÑADIÓ encima de la fotografía en edición —el logotipo en la
//   esquina, el marco, el texto sobreimpreso, la pegatina—. Y una marca de
//   AUTORÍA de un tercero (el crédito del fotógrafo, la marca de agua de una
//   agencia) sólo se quita si el usuario declara que tiene autorización.
// · LA IDENTIDAD DE LAS PERSONAS NO ES UNA OPCIÓN. Se muestra como regla
//   bloqueada: la casilla existe para que se vea que se cumple, no para
//   apagarla.
// ════════════════════════════════════════════════════════════════════

import { createHash } from 'crypto';

// Versión del criterio de edición. Entra en la clave de reutilización: cambiar
// un prompt de este archivo invalida lo procesado antes, en vez de servir una
// imagen hecha con instrucciones que ya no son las vigentes.
// v4.1407 → 2: pipeline por etapas (limpieza local + ampliación protegida +
// control de calidad). Lo procesado con el pipeline 1 no se reutiliza.
export const EDIT_PIPELINE_VERSION = 2;

// Tope de las instrucciones del usuario. Van a TRES modelos —el de imagen, el
// director y el de video— y el de video tiene 2500 caracteres para todo su
// prompt: unas instrucciones largas desplazarían frases afinadas durante
// treinta versiones.
export const MAX_EDIT_INSTRUCTIONS = 600;

// Lo que llega al prompt del modelo de VIDEO, recortado aparte y más corto.
export const MAX_VIDEO_NOTE_CHARS = 240;

// ─── El catálogo de reglas ─────────────────────────────────────────────────
//
// `default` es lo que ve marcado quien abre el creador. `locked` es una regla
// que se cumple siempre: se pinta marcada y deshabilitada.
export const EDIT_RULES = {
    adaptFormat: {
        id: 'adaptFormat',
        label: 'Adaptar fotografías al formato seleccionado',
        description: 'Regenerar los espacios faltantes sin recortar ni deformar las fotografías.',
        default: true
    },
    removeOverlays: {
        id: 'removeOverlays',
        label: 'Eliminar logotipos superpuestos',
        description: 'Limpiar logotipos, marcas institucionales y elementos gráficos añadidos a las fotografías.',
        default: true
    },
    preserveIdentity: {
        id: 'preserveIdentity',
        label: 'Preservar rostros e identidad de las personas',
        description: 'Mantener las características originales de los protagonistas.',
        default: true,
        locked: true
    },
    enhanceQuality: {
        id: 'enhanceQuality',
        label: 'Optimizar calidad visual',
        description: 'Mejorar iluminación, nitidez y composición sin alterar el contexto original.',
        default: true
    },
    autoOrder: {
        id: 'autoOrder',
        label: 'Permitir que la IA ordene las escenas',
        description: 'Organizar las fotografías según una secuencia narrativa audiovisual.',
        default: false
    }
};

export const editRulesCatalog = () => Object.values(EDIT_RULES).map(r => ({
    id: r.id, label: r.label, description: r.description,
    default: r.default, locked: Boolean(r.locked)
}));

// ─── Normalización ─────────────────────────────────────────────────────────
//
// Nunca se confía en el navegador. Y el AUSENTE importa: un Reel creado antes
// de que existieran estas reglas —o por un motor que no las manda, como el del
// Reel que nace de una Solicitud— no tiene `editRules` y tiene que comportarse
// EXACTAMENTE como antes: adaptar sí, limpiar no, optimizar no. Por eso los
// valores por defecto de la normalización NO son los de la pantalla.
export const LEGACY_EDIT_RULES = Object.freeze({
    adaptFormat: true,
    removeOverlays: false,
    removeAuthorship: false,
    preserveIdentity: true,
    enhanceQuality: false,
    autoOrder: false
});

/**
 * Las reglas efectivas de una pieza.
 *
 * `requireExpansion` (presets de emergencia y de solicitud) obliga a adaptar:
 * ahí el recorte al centro se lleva evidencia, y apagarlo no es una elección
 * que el preset permita. Se devuelve la nota para decirlo.
 */
export const normalizeEditRules = (input, { requireExpansion = false } = {}) => {
    const notes = [];
    if (!input || typeof input !== 'object') {
        return { rules: { ...LEGACY_EDIT_RULES }, notes, provided: false };
    }
    const bool = (v, dflt) => (v === true || v === false) ? v : dflt;
    const rules = {
        adaptFormat: bool(input.adaptFormat, true),
        removeOverlays: bool(input.removeOverlays, false),
        // Sólo tiene sentido con la limpieza encendida.
        removeAuthorship: bool(input.removeOverlays, false) && input.removeAuthorship === true,
        // Bloqueada: lo que llegue da igual.
        preserveIdentity: true,
        enhanceQuality: bool(input.enhanceQuality, false),
        autoOrder: bool(input.autoOrder, false)
    };
    if (requireExpansion && !rules.adaptFormat) {
        rules.adaptFormat = true;
        notes.push('Este tipo de pieza adapta siempre las fotografías al formato: recortarlas al centro se llevaría a las personas de los bordes.');
    }
    return { rules, notes, provided: true };
};

/**
 * Las instrucciones del usuario, saneadas. `null` si no hay nada útil.
 *
 * Se quitan los caracteres de control y se colapsan los espacios —un salto de
 * línea dentro de un prompt de una sola línea parte la instrucción en dos—, y
 * se acota la longitud por la última palabra entera.
 */
export const sanitizeEditInstructions = (text, max = MAX_EDIT_INSTRUCTIONS) => {
    if (typeof text !== 'string') return null;
    // eslint-disable-next-line no-control-regex
    const clean = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return null;
    if (clean.length <= max) return clean;
    const cut = clean.slice(0, max);
    const sp = cut.lastIndexOf(' ');
    return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd();
};

/** Las instrucciones globales y las de la foto, juntas y en ese orden. */
export const combineInstructions = (global, scene) =>
    sanitizeEditInstructions([global, scene].filter(t => typeof t === 'string' && t.trim()).join(' '))
    || null;

// ─── Elementos superpuestos ────────────────────────────────────────────────
//
// Los detecta el análisis del director (`overlayGraphics`, v4.1404), con la
// foto delante. Acá sólo se decide CUÁLES se quitan.
export const OVERLAY_KINDS = ['logo', 'watermark', 'text', 'frame', 'sticker', 'other'];

export const sanitizeOverlays = (raw) => {
    if (!Array.isArray(raw)) return [];
    const clamp = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : null; };
    return raw
        .filter(o => o && typeof o.label === 'string' && o.label.trim())
        .slice(0, 6)
        .map(o => ({
            label: o.label.trim().slice(0, 120),
            kind: OVERLAY_KINDS.includes(o.kind) ? o.kind : 'other',
            authorship: o.authorship === true || o.authorship === 'true',
            x: clamp(o.x), y: clamp(o.y), w: clamp(o.w), h: clamp(o.h)
        }));
};

/** Lo que se va a limpiar de esta foto con estas reglas. */
export const overlaysToRemove = (analysis, rules) => {
    if (!rules?.removeOverlays) return [];
    const list = sanitizeOverlays(analysis?.overlayGraphics);
    return list.filter(o => !o.authorship || rules.removeAuthorship);
};

/** Las marcas de autoría que se CONSERVAN por no estar autorizada su eliminación. */
export const authorshipKept = (analysis, rules) => {
    if (!rules?.removeOverlays || rules.removeAuthorship) return [];
    return sanitizeOverlays(analysis?.overlayGraphics).filter(o => o.authorship);
};

// ─── Qué se hace con cada foto ─────────────────────────────────────────────

/**
 * Decide la acción de imagen de UNA foto.
 *
 *  · `expand` — no está en el formato y la adaptación está encendida: se
 *    regenera el lienzo (y, si hay qué limpiar, se limpia en la misma pasada:
 *    una sola llamada, un solo crédito, una sola deriva).
 *  · `edit`   — ya está en el formato (o no se adapta) pero hay logotipos
 *    superpuestos que limpiar, o el usuario pidió algo concreto para esta foto.
 *  · `skip`   — nada que hacer. Con `ok:false` es «no se pudo» (demasiado
 *    apaisada), con la consecuencia escrita, como desde v4.713.
 *
 * `force` es «el usuario pidió rehacer esta foto»: un `skip` sano pasa a
 * `edit`, porque si alguien escribe instrucciones para una foto y pulsa
 * «Regenerar», no hacer nada sería desobedecerlo.
 */
export const decideImageAction = ({ plan, rules = LEGACY_EDIT_RULES, overlays = [], force = false }) => {
    const reasons = [];
    const cleanup = overlays.length > 0;
    if (cleanup) reasons.push('overlays');

    if (plan?.action === 'expand') {
        if (rules.adaptFormat) {
            reasons.unshift('format');
            return { action: 'expand', reasons, cleanup, enhance: Boolean(rules.enhanceQuality) };
        }
        // Adaptación APAGADA por el usuario: la foto no está en formato y el
        // montaje la va a encuadrar al centro. Es su elección, pero se dice.
        const consequence = 'La adaptación al formato está desactivada: el montaje encuadra la foto al centro y se pierden sus bordes.';
        if (cleanup || force) {
            return { action: 'edit', reasons: cleanup ? reasons : ['manual'], cleanup, enhance: Boolean(rules.enhanceQuality), consequence };
        }
        return { action: 'skip', ok: true, declined: true, reasons: ['format_declined'], consequence };
    }

    // `skip` del plan: o ya está en formato (ok) o no se puede adaptar (refused).
    if (cleanup || force) {
        return {
            action: 'edit',
            reasons: cleanup ? reasons : ['manual'],
            cleanup,
            enhance: Boolean(rules.enhanceQuality),
            refused: plan?.ok === false
        };
    }
    return { action: 'skip', ok: plan?.ok !== false, reasons: [] };
};

// ─── Prompts ───────────────────────────────────────────────────────────────
//
// Cortos y en positivo. Las cláusulas se SUMAN al prompt de expansión, no lo
// reemplazan: el encargo principal sigue siendo el mismo.

// Los nombres de lo que se quita, en una frase. El análisis los escribe en
// inglés con su posición («the club logo stamped in the bottom-right corner»).
const overlayList = (overlays) => overlays.map(o => o.label).join('; ');

export const buildCleanupClause = (overlays) => overlays.length
    ? `These graphics were added on top of the photograph afterwards and are not part of the real scene: ${overlayList(overlays)}. Remove them and rebuild what lies underneath as the natural continuation of the surrounding surfaces, with the same texture, light and perspective, so no trace, outline or blur remains where they were. Logos and text printed on clothing, banners, signs, buildings and real objects belong to the scene and stay exactly as they are.`
    : null;

export const buildEnhanceClause = (enhance) => enhance
    ? 'Render it with clean, natural exposure, crisp detail and faithful colour, as a well-exposed photograph of the same moment: the real light, the real colours and the real setting.'
    : null;

export const buildInstructionsClause = (instructions) => {
    const t = sanitizeEditInstructions(instructions);
    return t ? `Additional direction from the editor, applied within everything above: ${t}` : null;
};

// Un elemento de `protect` que nombra un superpuesto que se va a quitar se
// contradice con la limpieza («keep exactly the logo watermark» / «remove the
// logo watermark»). Se filtra por palabras compartidas.
const STOP = new Set(['the', 'and', 'with', 'from', 'that', 'this', 'into', 'onto', 'over', 'corner', 'left', 'right', 'top', 'bottom', 'upper', 'lower', 'photo', 'image', 'photograph']);
const words = (s) => String(s || '').toLowerCase().match(/[a-záéíóúñ]{4,}/g)?.filter(w => !STOP.has(w)) || [];
export const filterProtectAgainstOverlays = (protect = [], overlays = []) => {
    if (!overlays.length) return protect;
    const overlayWords = overlays.map(o => new Set(words(o.label)));
    return protect.filter(p => {
        const lw = String(p).toLowerCase();
        if (/\b(watermark|overlay|superimposed|stamped)\b/.test(lw)) return false;
        const pw = words(p);
        return !overlayWords.some(set => pw.filter(w => set.has(w)).length >= 2);
    });
};

/**
 * El prompt de una foto que NO cambia de proporción: limpieza, optimización
 * y/o las instrucciones del usuario. Misma forma que `buildExpansionPrompt`:
 * lo que se conserva primero, lo que cambia después.
 */
export const buildEditPrompt = ({ overlays = [], enhance = false, instructions = null, protect = [] } = {}) => {
    const parts = [
        'Edit this photograph while keeping it the same photograph: the same framing, the same aspect ratio and the same moment.',
        'Everything that belongs to the real scene stays exactly as it is: the same people, the same faces and expressions, the same clothing, posture and hands, the same objects, places, colours and light. Nobody is added, removed, moved or redrawn.'
    ];
    const safeProtect = filterProtectAgainstOverlays(protect, overlays);
    if (safeProtect.length) parts.push(`Keep these exactly as they appear: ${safeProtect.join('; ')}.`);
    const cleanup = buildCleanupClause(overlays);
    if (cleanup) parts.push(cleanup);
    const enh = buildEnhanceClause(enhance);
    if (enh) parts.push(enh);
    const ins = buildInstructionsClause(instructions);
    if (ins) parts.push(ins);
    parts.push('Output a single natural photograph.');
    return parts.join(' ');
};

/**
 * Las cláusulas que se suman al prompt de EXPANSIÓN cuando además hay que
 * limpiar, optimizar o seguir instrucciones. Devuelve `null` si no hay nada.
 */
export const buildExpansionExtras = ({ overlays = [], enhance = false, instructions = null, corrections = [] } = {}) => {
    const parts = [
        buildCleanupClause(overlays), buildEnhanceClause(enhance),
        // Las correcciones de un reintento (v4.1407): la frase concreta que
        // describe el resultado que faltó, no el mismo pedido otra vez.
        ...(Array.isArray(corrections) ? corrections.filter(Boolean) : []),
        buildInstructionsClause(instructions)
    ].filter(Boolean);
    return parts.length ? parts.join(' ') : null;
};

/**
 * El pedido de la etapa de LIMPIEZA, sola (v4.1407): sin cambiar la proporción
 * ni el encuadre, quitar los superpuestos nombrados. Del resultado se toma
 * después SÓLO la región de cada recuadro (`compositeCleanup`): lo demás de la
 * foto no lo toca el modelo aunque lo redibuje.
 */
export const buildCleanupOnlyPrompt = ({ overlays = [], corrections = [], instructions = null } = {}) => [
    'Edit this photograph while keeping it the same photograph: the same framing, the same aspect ratio and the same moment.',
    buildCleanupClause(overlays),
    ...(Array.isArray(corrections) ? corrections.filter(Boolean) : []),
    'Everything else in the photograph stays exactly as it is.',
    buildInstructionsClause(instructions),
    'Output a single natural photograph.'
].filter(Boolean).join(' ');

/** La nota para el modelo de VIDEO: corta, y sólo si hay instrucciones. */
export const videoEditorNote = (instructions) => sanitizeEditInstructions(instructions, MAX_VIDEO_NOTE_CHARS);

// ─── Reutilización ─────────────────────────────────────────────────────────
//
// Una foto ya procesada con la MISMA fuente, el MISMO destino, las MISMAS
// reglas y las MISMAS instrucciones no se vuelve a mandar a un modelo: se
// reutiliza el resultado aprobado por la verificación. Lo que entra en la
// clave es exactamente lo que cambia el resultado; el análisis no entra
// porque es del mismo modelo sobre la misma foto.
export const imageEditCacheKey = ({ sourceUrl, targetWidth, targetHeight, action, rules = LEGACY_EDIT_RULES, instructions = null, provider = null }) => {
    if (!sourceUrl || !action || action === 'skip') return null;
    const payload = JSON.stringify({
        v: EDIT_PIPELINE_VERSION,
        src: String(sourceUrl).split('?')[0],
        w: Number(targetWidth) || 0, h: Number(targetHeight) || 0,
        action,
        // El destino de una edición sin cambio de proporción no depende del
        // tamaño pedido sino del de la foto: se normaliza para no partir la
        // caché por una calidad de exportación distinta.
        ...(action === 'edit' ? { w: 0, h: 0 } : {}),
        removeOverlays: Boolean(rules.removeOverlays),
        removeAuthorship: Boolean(rules.removeAuthorship),
        enhance: Boolean(rules.enhanceQuality),
        ins: sanitizeEditInstructions(instructions) || '',
        provider: provider || ''
    });
    return createHash('sha256').update(payload).digest('hex').slice(0, 40);
};

// ─── Estimación previa ─────────────────────────────────────────────────────
//
// Lo que se sabe ANTES de gastar nada: cuántas fotos necesitan adaptación
// (por su tamaño), cuántas no se pueden adaptar, y cuántas PODRÍAN necesitar
// limpieza. Esto último no se sabe sin mirarlas con un modelo de visión —que
// cuesta—, así que se dice como un máximo, no como un número.
export const estimateImageProcessing = ({ plans = [], rules = LEGACY_EDIT_RULES, expansionCredits = 4 }) => {
    const total = plans.length;
    const needAdaptation = rules.adaptFormat ? plans.filter(p => p?.action === 'expand').length : 0;
    const refused = plans.filter(p => p?.action === 'skip' && p?.ok === false).length;
    const declined = rules.adaptFormat ? 0 : plans.filter(p => p?.action === 'expand').length;
    // Las que podrían pasar por limpieza. Desde v4.1407 la limpieza es su
    // PROPIA etapa (antes de ampliar), así que cualquier foto puede necesitarla
    // — también las que se amplían.
    const cleanupCandidates = rules.removeOverlays ? total : 0;
    const minEdits = needAdaptation;
    const maxEdits = needAdaptation + cleanupCandidates;
    return {
        total,
        needAdaptation,
        refused,
        declined,
        cleanupCandidates,
        alreadyCompliant: total - needAdaptation - refused - declined,
        imageCredits: { min: minEdits * expansionCredits, max: maxEdits * expansionCredits },
        imageEdits: { min: minEdits, max: maxEdits }
    };
};
