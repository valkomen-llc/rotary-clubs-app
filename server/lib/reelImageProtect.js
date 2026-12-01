// ════════════════════════════════════════════════════════════════════
// Creador de Reels IA — protección de la fotografía original
// v4.1407.0
//
// QUÉ ES. La parte DETERMINISTA del procesamiento de una foto antes de
// animarla: dónde quedó la foto dentro del lienzo que devolvió el modelo,
// cómo se protegen sus píxeles, cómo se limpia SÓLO la región de un logotipo
// superpuesto y cómo se mide de verdad cuánto se conservó. Nada de esto le
// pregunta a un modelo: la IA genera, el código decide.
//
// POR QUÉ EXISTE (v4.1407, pedido expreso del cliente del 2026-12-01). Hasta
// v4.1406 la adaptación y la limpieza eran UNA regeneración completa de la
// foto, y la conservación se medía comparando la región central del resultado
// con el original como si el modelo hubiera dejado la foto exactamente
// centrada y a la misma escala, e INCLUYENDO las zonas que se cambiaron a
// propósito (la franja de logotipos limpiada, el color optimizado). Con eso:
//   · una foto bien adaptada pero con la franja de patrocinadores limpiada
//     daba 76-77 % (por debajo del 82 %) — el método castigaba lo pedido;
//   · un modelo que achicaba la foto un 4 % daba conservación baja aunque no
//     hubiera tocado nada — el método no buscaba dónde estaba la foto;
//   · y como la foto entera se regeneraba, sí había deriva real en rostros.
//
// ⚠️ ESTO REVIERTE A PROPÓSITO, PARA EL CREADOR DE REELS, LA REGLA #1 DEL
// GENERADOR DE PUBLICACIONES («no componer sobre la salida del modelo»). El
// cliente la había pedido por «se ve overlay / montaje» (v4.323-v4.324) y ahora
// pide lo contrario para piezas documentales: «proteger las regiones originales
// mediante máscaras y composición determinista». Lo que cambia respecto de
// aquellos intentos, y es lo que los hacía verse pegados:
//   1. La foto se compone donde el MODELO la puso (`findPlacement`), no donde
//      se supone que debería estar: sin eso, el original quedaba corrido sobre
//      su propia versión regenerada y se veía doble.
//   2. La unión es una TRANSICIÓN en las bandas generadas, nunca un borde duro.
//   3. La costura se MIDE después (`detectSeam`) y una costura visible reprueba.
// `REEL_PROTECT_ORIGINAL=off` vuelve a la salida del modelo tal cual.
// ════════════════════════════════════════════════════════════════════

const numberEnv = (key, dflt, min, max) => {
    const raw = Number(process.env[key]);
    return Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : dflt;
};

export const PROTECT_SETTINGS = () => ({
    // Componer el original sobre el lienzo generado. Encendido por defecto.
    enabled: process.env.REEL_PROTECT_ORIGINAL !== 'off',
    // Ancho de la transición entre el original y lo generado, en fracción del
    // lado que crece. 2,5 % de 1920 = 48 px: suficiente para no ver la unión,
    // poco para que la transición se coma contenido original.
    featherRatio: numberEnv('REEL_PROTECT_FEATHER', 0.025, 0.005, 0.08),
    // Correlación mínima para dar por encontrada la foto dentro del lienzo. Por
    // debajo, el modelo la movió o la redibujó tanto que componer encima
    // dejaría dos versiones de la misma escena: se rehace.
    minAlignScore: numberEnv('REEL_PROTECT_MIN_ALIGN', 0.6, 0.2, 0.98),
    // Margen alrededor de cada logotipo superpuesto: los recuadros que da un
    // modelo de visión son aproximados, y un margen corto deja letras sueltas.
    boxPad: numberEnv('REEL_CLEANUP_BOX_PAD', 0.25, 0, 1.5),
    boxMinPadPx: Math.round(numberEnv('REEL_CLEANUP_MIN_PAD_PX', 12, 0, 80)),
    cleanFeatherPx: Math.round(numberEnv('REEL_CLEANUP_FEATHER_PX', 10, 0, 60)),
    // Diferencia media mínima dentro de los recuadros para creer que algo se
    // quitó (0-255). Por debajo, el modelo devolvió la foto igual.
    minCleanupChange: numberEnv('REEL_CLEANUP_MIN_CHANGE', 6, 1, 60),
    maxCleanupAttempts: Math.round(numberEnv('REEL_CLEANUP_MAX_ATTEMPTS', 3, 1, 6)),
    maxExpandAttempts: Math.round(numberEnv('REEL_EXPAND_MAX_ATTEMPTS', 3, 1, 6)),
    // Tope de créditos de imagen por escena: el corte de los reintentos.
    maxImageCreditsPerScene: Math.round(numberEnv('REEL_IMAGE_MAX_CREDITS_PER_SCENE', 24, 4, 200))
});

const loadSharp = async () => (await import('sharp')).default;

// ─── Utilidades de píxeles ─────────────────────────────────────────────────

/** Escala de grises en baja resolución, como Float32Array. */
const grayAt = async (sharp, buffer, width, height) => {
    const { data } = await sharp(buffer, { failOn: 'none' })
        .removeAlpha().greyscale()
        .resize(Math.max(1, width), Math.max(1, height), { fit: 'fill' })
        .raw().toBuffer({ resolveWithObject: true });
    return Float32Array.from(data);
};

/**
 * Correlación cruzada normalizada (-1..1) entre una plantilla `tpl` (tw×th) y
 * la ventana de `img` (iw×ih) que empieza en (x, y). Sólo cuenta los píxeles
 * que caen dentro de `img` y no están excluidos. Devuelve también qué fracción
 * de la plantilla se pudo comparar.
 */
const nccAt = (img, iw, ih, tpl, tw, th, x, y, exclude = null) => {
    let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let j = 0; j < th; j++) {
        const yy = y + j;
        if (yy < 0 || yy >= ih) continue;
        for (let i = 0; i < tw; i++) {
            const xx = x + i;
            if (xx < 0 || xx >= iw) continue;
            if (exclude && exclude[j * tw + i]) continue;
            const a = tpl[j * tw + i];
            const b = img[yy * iw + xx];
            n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
        }
    }
    if (n < 16) return { score: -1, coverage: 0 };
    const cov = sab - (sa * sb) / n;
    const va = saa - (sa * sa) / n;
    const vb = sbb - (sb * sb) / n;
    const denom = Math.sqrt(Math.max(va, 1e-6) * Math.max(vb, 1e-6));
    return { score: cov / denom, coverage: n / (tw * th) };
};

// ─── Dónde quedó la foto dentro del lienzo generado ────────────────────────

/**
 * Mapa de bordes (magnitud del gradiente) de una imagen en escala de grises.
 * Se compara con BORDES y no con intensidades: medido con imágenes de prueba,
 * la correlación de intensidades a baja resolución prefería una plantilla más
 * chica (0,84 frente a la escala real 0,94) porque al reducir, el borde de la
 * foto se mezcla con el fondo; los bordes internos de la escena, en cambio,
 * sólo coinciden en la escala correcta.
 */
const gradientOf = (g, w, h) => {
    const out = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            out[i] = Math.abs(g[i + 1] - g[i - 1]) + Math.abs(g[i + w] - g[i - w]);
        }
    }
    return out;
};

/** Ventana interior de una plantilla (sin el margen que contamina el reescalado). */
const innerOf = (t, tw, th, m) => {
    const mx = Math.max(1, Math.round(tw * m)), my = Math.max(1, Math.round(th * m));
    const w = tw - 2 * mx, h = th - 2 * my;
    const out = new Float32Array(Math.max(0, w * h));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = t[(y + my) * tw + (x + mx)];
    return { data: out, w, h, mx, my };
};

/**
 * Busca la escala y la posición en que el modelo dejó la fotografía `base`
 * dentro de su salida `out`. Devuelve la región en píxeles de `out`.
 *
 * Un modelo de edición NO garantiza dejar la foto centrada y al mismo tamaño:
 * suele achicarla unos puntos o correrla hacia arriba. Comparar contra el
 * centro supuesto daba conservación baja de una foto intacta — el defecto
 * medido en v4.1406 — y componer en el sitio supuesto dejaría la escena doble.
 *
 * Dos pasadas sobre mapas de bordes: gruesa a 96 px del lado fijo (escala
 * 0,80-1,10 cada 0,02) y fina a 192 px alrededor de la mejor.
 */
export const findPlacement = async (baseBuffer, outBuffer, { grows = 'vertical' } = {}) => {
    const sharp = await loadSharp();
    const [bm, om] = await Promise.all([
        sharp(baseBuffer, { failOn: 'none' }).metadata(),
        sharp(outBuffer, { failOn: 'none' }).metadata()
    ]);
    if (!bm.width || !om.width) return { ok: false, score: null, reason: 'No se pudo leer el tamaño de las imágenes.' };
    const W = om.width, H = om.height;
    const baseRatio = bm.width / bm.height;
    const vertical = grows !== 'horizontal';
    const nominalW = vertical ? W : H * baseRatio;
    const nominalH = vertical ? W / baseRatio : H;
    const MARGIN = 0.06;

    const pass = async (fixedPx, scales, around, range) => {
        const k = fixedPx / (vertical ? W : H);
        const iw = Math.max(8, Math.round(W * k)), ih = Math.max(8, Math.round(H * k));
        const img = gradientOf(await grayAt(sharp, outBuffer, iw, ih), iw, ih);
        let best = { score: -2 };
        for (const s of scales) {
            const tw = Math.max(10, Math.round(nominalW * s * k));
            const th = Math.max(10, Math.round(nominalH * s * k));
            const full = gradientOf(await grayAt(sharp, baseBuffer, tw, th), tw, th);
            const inner = innerOf(full, tw, th, MARGIN);
            // Centro buscado: el centro del lienzo, o el de la mejor hallada.
            const cx = around ? around.cx * k : iw / 2;
            const cy = around ? around.cy * k : ih / 2;
            const rx = Math.round(range.x * iw), ry = Math.round(range.y * ih);
            for (let dy = -ry; dy <= ry; dy++) {
                for (let dx = -rx; dx <= rx; dx++) {
                    const x = Math.round(cx - tw / 2 + dx), y = Math.round(cy - th / 2 + dy);
                    const r = nccAt(img, iw, ih, inner.data, inner.w, inner.h, x + inner.mx, y + inner.my);
                    if (r.coverage < 0.85) continue;
                    if (r.score > best.score) best = { score: r.score, scale: s, x: x / k, y: y / k, w: tw / k, h: th / k };
                }
            }
        }
        return best;
    };

    const coarseScales = [];
    for (let s = 0.8; s <= 1.101; s += 0.02) coarseScales.push(Number(s.toFixed(3)));
    const coarse = await pass(96, coarseScales, null, vertical ? { x: 0.05, y: 0.25 } : { x: 0.25, y: 0.05 });
    if (!(coarse.score > -2)) return { ok: false, score: null, reason: 'No se encontró la fotografía dentro del lienzo.' };
    const fineScales = [-0.015, -0.01, -0.005, 0, 0.005, 0.01, 0.015].map(d => Number((coarse.scale + d).toFixed(3)));
    const fine = await pass(192, fineScales, { cx: coarse.x + coarse.w / 2, cy: coarse.y + coarse.h / 2 }, { x: 0.015, y: 0.015 });
    const best = fine.score >= coarse.score - 0.02 ? fine : coarse;

    const region = {
        left: Math.round(best.x), top: Math.round(best.y),
        width: Math.round(best.w), height: Math.round(best.h)
    };
    return {
        ok: true,
        score: Number(Math.max(-1, best.score).toFixed(3)),
        scale: best.scale,
        region,
        canvas: { width: W, height: H },
        // Cuánto se corrió respecto del centro supuesto, en fracción del lienzo.
        offset: {
            x: Number(((region.left + region.width / 2) / W - 0.5).toFixed(3)),
            y: Number(((region.top + region.height / 2) / H - 0.5).toFixed(3))
        }
    };
};

// ─── Composición protegida ─────────────────────────────────────────────────

/**
 * Máscara de un solo canal (0-255) del tamaño `w×h`: opaca adentro y con una
 * rampa de `feather` px en los lados indicados. Los lados que tocan el borde
 * del cuadro van opacos hasta el borde: ahí no hay nada con qué fundir.
 */
const rampMask = (w, h, feather, sides) => {
    const data = Buffer.alloc(w * h, 255);
    if (feather <= 0) return data;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let a = 1;
            if (sides.top && y < feather) a = Math.min(a, (y + 0.5) / feather);
            if (sides.bottom && h - 1 - y < feather) a = Math.min(a, (h - 1 - y + 0.5) / feather);
            if (sides.left && x < feather) a = Math.min(a, (x + 0.5) / feather);
            if (sides.right && w - 1 - x < feather) a = Math.min(a, (w - 1 - x + 0.5) / feather);
            data[y * w + x] = Math.round(255 * a);
        }
    }
    return data;
};

/**
 * Deja el lienzo generado en las medidas EXACTAS del formato y compone encima
 * la fotografía (ya limpia y optimizada, si correspondía) en el lugar donde el
 * modelo la puso. Devuelve el PNG final y la región que ocupa la foto.
 *
 * La salida del modelo se lleva al tamaño exacto con `fill`: su proporción ya
 * es la del formato salvo el redondeo de la pasarela (~1-2 %), y esa mínima
 * diferencia cae sobre lo generado, no sobre la foto, que se compone con su
 * proporción intacta.
 */
export const compositeProtected = async ({ outBuffer, baseBuffer, placement, targetWidth, targetHeight, grows = 'vertical', featherRatio = 0.025 }) => {
    const sharp = await loadSharp();
    const W = placement.canvas.width, H = placement.canvas.height;
    const sx = targetWidth / W, sy = targetHeight / H;
    const bm = await sharp(baseBuffer, { failOn: 'none' }).metadata();
    const baseRatio = bm.width / bm.height;

    // Región en el lienzo final, con la proporción de la FOTO (no estirada).
    let rw = Math.round(placement.region.width * sx);
    let rh = Math.round(rw / baseRatio);
    if (grows === 'horizontal') { rh = Math.round(placement.region.height * sy); rw = Math.round(rh * baseRatio); }
    const cxp = (placement.region.left + placement.region.width / 2) * sx;
    const cyp = (placement.region.top + placement.region.height / 2) * sy;
    const left = Math.round(cxp - rw / 2), top = Math.round(cyp - rh / 2);

    const canvas = await sharp(outBuffer, { failOn: 'none' })
        .removeAlpha().resize(targetWidth, targetHeight, { fit: 'fill' }).png().toBuffer();

    const vertical = grows !== 'horizontal';
    const feather = Math.max(2, Math.round((vertical ? targetHeight : targetWidth) * featherRatio));
    const sides = vertical
        ? { top: top > 0, bottom: top + rh < targetHeight, left: false, right: false }
        : { left: left > 0, right: left + rw < targetWidth, top: false, bottom: false };
    const mask = rampMask(rw, rh, Math.min(feather, Math.floor((vertical ? rh : rw) / 4)), sides);

    const photo = await sharp(baseBuffer, { failOn: 'none' })
        .removeAlpha().resize(rw, rh, { fit: 'fill' })
        .joinChannel(mask, { raw: { width: rw, height: rh, channels: 1 } })
        .png().toBuffer();

    // Recorte de lo que se sale del cuadro (escala > 1 en el eje fijo).
    const cl = Math.max(0, -left), ct = Math.max(0, -top);
    const cw = Math.min(rw - cl, targetWidth - Math.max(0, left));
    const ch = Math.min(rh - ct, targetHeight - Math.max(0, top));
    const piece = (cl || ct || cw !== rw || ch !== rh)
        ? await sharp(photo).extract({ left: cl, top: ct, width: cw, height: ch }).png().toBuffer()
        : photo;

    const buffer = await sharp(canvas)
        .composite([{ input: piece, left: Math.max(0, left), top: Math.max(0, top) }])
        .png().toBuffer();
    return {
        buffer,
        width: targetWidth, height: targetHeight,
        region: { left, top, width: rw, height: rh },
        feather,
        // Cuánto de la foto quedó fuera del cuadro por la escala del modelo.
        clippedFraction: Number((1 - (cw * ch) / (rw * rh)).toFixed(4))
    };
};

// ─── Recuadros de los logotipos superpuestos ───────────────────────────────

/**
 * Une los superpuestos que forman una FRANJA en el borde de la foto. Una fila
 * de logotipos de patrocinadores llega del modelo de visión como seis
 * recuadros sueltos con huecos entre ellos; limpiarlos de a uno deja los
 * huecos, que son parte de la misma franja gráfica. Lo que cae en el cuarto
 * inferior (o superior) de la foto se une en un solo recuadro.
 */
export const consolidateOverlayBoxes = (overlays = []) => {
    const boxes = overlays
        .filter(o => [o.x, o.y, o.w, o.h].every(v => Number.isFinite(v)) && o.w > 0 && o.h > 0)
        .map(o => ({ x: o.x, y: o.y, w: o.w, h: o.h, label: o.label }));
    const near = (b, edge) => edge === 'bottom' ? b.y + b.h / 2 > 0.72 : b.y + b.h / 2 < 0.28;
    const out = [];
    for (const edge of ['bottom', 'top']) {
        const band = boxes.filter(b => near(b, edge));
        if (band.length >= 2) {
            const x0 = Math.min(...band.map(b => b.x)), x1 = Math.max(...band.map(b => b.x + b.w));
            const y0 = Math.min(...band.map(b => b.y)), y1 = Math.max(...band.map(b => b.y + b.h));
            out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, label: band.map(b => b.label).filter(Boolean).join('; '), merged: band.length, edge });
            band.forEach(b => { b.used = true; });
        }
    }
    for (const b of boxes) if (!b.used) out.push({ x: b.x, y: b.y, w: b.w, h: b.h, label: b.label });
    return out;
};

/** Recuadros normalizados → píxeles, con su margen, recortados al cuadro. */
export const boxesToPixels = (boxes, width, height, { pad = 0.25, minPadPx = 12, scale = 1 } = {}) =>
    boxes.map(b => {
        const px = Math.max(minPadPx, b.w * width * pad * scale);
        const py = Math.max(minPadPx, b.h * height * pad * scale);
        const left = Math.max(0, Math.floor(b.x * width - px));
        const top = Math.max(0, Math.floor(b.y * height - py));
        const right = Math.min(width, Math.ceil((b.x + b.w) * width + px));
        const bottom = Math.min(height, Math.ceil((b.y + b.h) * height + py));
        return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top), label: b.label };
    });

/** Máscara (0-255) de los recuadros, con borde suave. */
const boxesMask = (width, height, rects, feather) => {
    const data = Buffer.alloc(width * height, 0);
    for (const r of rects) {
        for (let y = Math.max(0, r.top - feather); y < Math.min(height, r.top + r.height + feather); y++) {
            const dy = y < r.top ? r.top - y : (y >= r.top + r.height ? y - (r.top + r.height - 1) : 0);
            for (let x = Math.max(0, r.left - feather); x < Math.min(width, r.left + r.width + feather); x++) {
                const dx = x < r.left ? r.left - x : (x >= r.left + r.width ? x - (r.left + r.width - 1) : 0);
                const d = Math.max(dx, dy);
                const a = d === 0 ? 1 : Math.max(0, 1 - d / (feather + 1));
                const v = Math.round(255 * a);
                if (v > data[y * width + x]) data[y * width + x] = v;
            }
        }
    }
    return data;
};

/**
 * Limpieza LOCAL: de la foto editada por el modelo se toma sólo lo que cae en
 * los recuadros de los superpuestos; todo lo demás es la foto de entrada,
 * píxel a píxel. Es lo que hace que limpiar una franja de logotipos no
 * redibuje rostros, dorsales ni sillas de ruedas.
 */
export const compositeCleanup = async ({ baseBuffer, editedBuffer, rects, featherPx = 10 }) => {
    const sharp = await loadSharp();
    const bm = await sharp(baseBuffer, { failOn: 'none' }).metadata();
    const W = bm.width, H = bm.height;
    const edited = await sharp(editedBuffer, { failOn: 'none' }).removeAlpha().resize(W, H, { fit: 'fill' }).png().toBuffer();
    const mask = boxesMask(W, H, rects, featherPx);
    const patch = await sharp(edited).joinChannel(mask, { raw: { width: W, height: H, channels: 1 } }).png().toBuffer();
    const buffer = await sharp(baseBuffer, { failOn: 'none' }).removeAlpha().composite([{ input: patch, left: 0, top: 0 }]).png().toBuffer();
    const covered = mask.reduce((n, v) => n + (v > 0 ? 1 : 0), 0) / (W * H);
    return { buffer, width: W, height: H, maskCoverage: Number(covered.toFixed(4)) };
};

/** Diferencia media (0-255) dentro de los recuadros: ¿el modelo cambió algo ahí? */
export const changeInRects = async (aBuffer, bBuffer, rects) => {
    const sharp = await loadSharp();
    const m = await sharp(aBuffer, { failOn: 'none' }).metadata();
    const W = Math.min(512, m.width), H = Math.round(W * m.height / m.width), k = W / m.width;
    const [a, b] = await Promise.all([grayAt(sharp, aBuffer, W, H), grayAt(sharp, bBuffer, W, H)]);
    let sum = 0, n = 0;
    for (const r of rects) {
        for (let y = Math.floor(r.top * k); y < Math.min(H, Math.ceil((r.top + r.height) * k)); y++) {
            for (let x = Math.floor(r.left * k); x < Math.min(W, Math.ceil((r.left + r.width) * k)); x++) {
                sum += Math.abs(a[y * W + x] - b[y * W + x]); n++;
            }
        }
    }
    return n ? Number((sum / n).toFixed(2)) : 0;
};

// ─── Conservación medida de verdad ─────────────────────────────────────────

/**
 * Cuánto de la foto de entrada sobrevive en `candidate`, medido SOLO donde la
 * foto está (`region`, hallada por `findPlacement`) y EXCLUYENDO lo que se
 * cambió a propósito: los recuadros limpiados y la franja de transición.
 *
 * Estructura = correlación de los grises (no la huella 16×16, que con una
 * franja de logotipos limpiada caía 20 puntos); color = diferencia media por
 * canal. 0-1, con el mismo reparto 65/35 de siempre.
 */
export const measurePreservation = async ({ baseBuffer, candidateBuffer, region, excludeRects = [], featherPx = 0, grows = 'vertical' }) => {
    const sharp = await loadSharp();
    const cm = await sharp(candidateBuffer, { failOn: 'none' }).metadata();
    const bm = await sharp(baseBuffer, { failOn: 'none' }).metadata();
    const clip = {
        left: Math.max(0, region.left), top: Math.max(0, region.top),
        width: Math.min(region.width, cm.width - Math.max(0, region.left)),
        height: Math.min(region.height, cm.height - Math.max(0, region.top))
    };
    if (clip.width < 8 || clip.height < 8) return { structure: null, colour: null, score: null };
    const crop = await sharp(candidateBuffer, { failOn: 'none' }).extract(clip).toBuffer();
    // La foto se compara en la misma porción que quedó dentro del cuadro.
    const baseClip = {
        left: Math.round((clip.left - region.left) / region.width * bm.width),
        top: Math.round((clip.top - region.top) / region.height * bm.height),
        width: Math.max(1, Math.round(clip.width / region.width * bm.width)),
        height: Math.max(1, Math.round(clip.height / region.height * bm.height))
    };
    baseClip.width = Math.min(baseClip.width, bm.width - baseClip.left);
    baseClip.height = Math.min(baseClip.height, bm.height - baseClip.top);
    const baseCrop = await sharp(baseBuffer, { failOn: 'none' }).extract(baseClip).toBuffer();

    const w = 128, h = Math.max(8, Math.round(128 * clip.height / clip.width));
    const [a, b] = await Promise.all([grayAt(sharp, baseCrop, w, h), grayAt(sharp, crop, w, h)]);
    const ex = new Uint8Array(w * h);
    const fx = w / baseClip.width, fy = h / baseClip.height;
    for (const r of excludeRects) {
        // `excludeRects` viene en píxeles de la FOTO de entrada.
        for (let y = Math.max(0, Math.floor((r.top - baseClip.top) * fy)); y < Math.min(h, Math.ceil((r.top + r.height - baseClip.top) * fy)); y++) {
            for (let x = Math.max(0, Math.floor((r.left - baseClip.left) * fx)); x < Math.min(w, Math.ceil((r.left + r.width - baseClip.left) * fx)); x++) ex[y * w + x] = 1;
        }
    }
    const band = Math.ceil(featherPx * (grows === 'horizontal' ? w / clip.width : h / clip.height));
    if (band > 0) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const edge = grows === 'horizontal' ? Math.min(x, w - 1 - x) : Math.min(y, h - 1 - y);
        if (edge < band) ex[y * w + x] = 1;
    }
    const r = nccAt(b, w, h, a, w, h, 0, 0, ex);
    let cs = 0, n = 0;
    for (let i = 0; i < w * h; i++) if (!ex[i]) { cs += Math.abs(a[i] - b[i]); n++; }
    const structure = Math.max(0, Math.min(1, r.score));
    const colour = n ? Math.max(0, 1 - (cs / n) / 128) : null;
    return {
        structure: Number(structure.toFixed(3)),
        colour: colour != null ? Number(colour.toFixed(3)) : null,
        score: colour != null ? Number((structure * 0.65 + colour * 0.35).toFixed(3)) : null,
        excludedFraction: Number((ex.reduce((s, v) => s + v, 0) / (w * h)).toFixed(3))
    };
};

// ─── Optimización de calidad, en el espacio de píxeles ─────────────────────
//
// Determinista y suave, sobre la foto de ENTRADA (la receta de
// `enhanceOriginal` del Generador de Publicaciones, más contenida). No se le
// pide a un modelo: así no cambia caras y no cuesta créditos, y la foto se
// optimiza aunque no necesite adaptación ni limpieza.
export const enhancePhoto = async (buffer) => {
    const sharp = await loadSharp();
    return sharp(buffer, { failOn: 'none' })
        .removeAlpha()
        .modulate({ brightness: 1.02, saturation: 1.05 })
        .linear(1.04, -2)
        .sharpen({ sigma: 0.8, m1: 0.5, m2: 1.5 })
        .png().toBuffer();
};
