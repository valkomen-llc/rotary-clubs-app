// Recorte de los espacios vacíos de un logo (v4.1449.0).
//
// Pedido del cliente: los logos exportados sobre una mesa de trabajo 16:9
// traen mucho alto vacío y, en la cabecera de un correo, el logo real sale
// diminuto. Se recorta el borde uniforme (transparente o del color de la
// esquina) con `sharp().trim()` —el mismo criterio que ya usan el sitio de
// Club Platform (`/public/logo/:id`) y el correo de recuperación—, se deja un
// margen mínimo y se guarda como PNG para conservar la transparencia.
//
// Nunca se modifica el archivo original: el recorte es una COPIA nueva.

export const LOGO_TRIM_MAX_BYTES = 8 * 1024 * 1024;
export const LOGO_TRIM_THRESHOLD = 18;
export const LOGO_TRIM_PAD = 4;
export const LOGO_TRIM_MAX_SIDE = 2000;

/**
 * Devuelve { changed, buffer, before:{width,height}, after:{width,height} }.
 * `changed` es false cuando no había bordes que quitar (o lo que quedaría es
 * insignificante): entonces no se sube nada.
 */
export const trimLogoBuffer = async (input, { sharpLib = null } = {}) => {
  const sharp = sharpLib || (await import('sharp')).default;
  const base = sharp(input, { failOn: 'none' }).rotate();
  const meta = await base.metadata();
  const before = { width: meta.width || 0, height: meta.height || 0 };
  if (!before.width || !before.height) {
    const e = new Error('No se pudo leer la imagen del logo.'); e.status = 422; throw e;
  }
  let trimmed;
  try {
    trimmed = await sharp(input, { failOn: 'none' }).rotate()
      .trim({ threshold: LOGO_TRIM_THRESHOLD })
      .toBuffer({ resolveWithObject: true });
  } catch {
    // Imagen sin borde uniforme: sharp no tiene nada que quitar.
    return { changed: false, buffer: null, before, after: before };
  }
  const tw = trimmed.info.width; const th = trimmed.info.height;
  // Un recorte que deja casi nada es una imagen en blanco: no se aplica.
  if (tw < 8 || th < 8) return { changed: false, buffer: null, before, after: before };
  const ahorro = (before.width - tw) + (before.height - th);
  if (ahorro < 4) return { changed: false, buffer: null, before, after: before };

  let pipe = sharp(trimmed.data).extend({
    top: LOGO_TRIM_PAD, bottom: LOGO_TRIM_PAD, left: LOGO_TRIM_PAD, right: LOGO_TRIM_PAD,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  });
  if (Math.max(tw, th) + LOGO_TRIM_PAD * 2 > LOGO_TRIM_MAX_SIDE) {
    pipe = sharp(await pipe.png().toBuffer()).resize({ width: LOGO_TRIM_MAX_SIDE, height: LOGO_TRIM_MAX_SIDE, fit: 'inside' });
  }
  const out = await pipe.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
  return { changed: true, buffer: out.data, before, after: { width: out.info.width, height: out.info.height } };
};

export default { trimLogoBuffer, LOGO_TRIM_MAX_BYTES, LOGO_TRIM_THRESHOLD, LOGO_TRIM_PAD, LOGO_TRIM_MAX_SIDE };
