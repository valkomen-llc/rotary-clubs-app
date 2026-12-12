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

// ── Leer de S3 y guardar la copia en la Biblioteca (v4.1450.0) ──────────────
//
// v4.1449 descargaba el logo por HTTPS con la guarda de los comprobantes y lo
// subía con `ACL: 'public-read'`: el bucket NO admite ACL (las subidas de la
// Biblioteca nunca la mandan) y el «No se pudo recortar el logo» venía de ahí.
// Ahora un logo del bucket propio se lee con GetObject, la copia se sube SIN
// ACL —como la Biblioteca— y queda registrada como un archivo más de la
// Biblioteca del sitio, en la misma carpeta que el original si se conoce.

const s3Deps = async () => {
  const [{ s3 }, aws] = await Promise.all([import('./storage.js'), import('@aws-sdk/client-s3')]);
  const mod = aws.default || aws;
  return { s3, GetObjectCommand: mod.GetObjectCommand, PutObjectCommand: mod.PutObjectCommand };
};

export const ownBucket = () => process.env.AWS_BUCKET_NAME || 'rotary-platform-assets';
export const ownRegion = () => process.env.AWS_REGION || 'us-east-1';

/** Si la URL es de un objeto del bucket propio, devuelve { bucket, key }. */
export const ownS3KeyOf = (raw, bucket = ownBucket()) => {
  let u;
  try { u = new URL(String(raw)); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const h = u.hostname.toLowerCase();
  const b = bucket.toLowerCase();
  let path = null;
  if (h === `${b}.s3.amazonaws.com` || (h.startsWith(`${b}.s3.`) && h.endsWith('.amazonaws.com')) || (h.startsWith(`${b}.s3-`) && h.endsWith('.amazonaws.com'))) {
    path = u.pathname.slice(1);
  } else if ((h === 's3.amazonaws.com' || (h.startsWith('s3.') && h.endsWith('.amazonaws.com'))) && u.pathname.startsWith(`/${bucket}/`)) {
    path = u.pathname.slice(bucket.length + 2);
  }
  if (!path) return null;
  let key;
  try { key = decodeURIComponent(path); } catch { return null; }
  if (!key || key.includes('..')) return null;
  return { bucket, key };
};

export const readS3Object = async (bucket, key, maxBytes = LOGO_TRIM_MAX_BYTES) => {
  const { s3, GetObjectCommand } = await s3Deps();
  const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (Number(obj.ContentLength || 0) > maxBytes) {
    const e = new Error('El logo pesa más de 8 MB.'); e.status = 413; throw e;
  }
  const chunks = []; let total = 0;
  for await (const c of obj.Body) {
    total += c.length;
    if (total > maxBytes) { const e = new Error('El logo pesa más de 8 MB.'); e.status = 413; throw e; }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
};

/** Tipo de imagen por los bytes (lo que dice la extensión no cuenta). */
export const imageMimeOf = (buf) => {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  return null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Sube la copia recortada y la registra en la Biblioteca. `clubId` sólo se
 * guarda si es un UUID (como hace `/media/save`); `folderId` es opcional.
 */
export const storeTrimmedCopy = async ({ db, buffer, clubId = null, baseName = 'logo', folderId = null }) => {
  const { createHash } = await import('crypto');
  const { s3, PutObjectCommand } = await s3Deps();
  const bucket = ownBucket(); const region = ownRegion();
  const club = clubId && UUID_RE.test(String(clubId)) ? String(clubId) : null;
  const limpio = String(baseName || 'logo').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'logo';
  const hash = createHash('sha256').update(buffer).digest('hex').slice(0, 12);
  const filename = `${limpio}-recortado-${hash}.png`;
  const key = `clubs/${club || 'global'}/images/${Date.now()}-${filename}`;
  await s3.send(new PutObjectCommand({
    Bucket: bucket, Key: key, Body: buffer, ContentType: 'image/png',
    CacheControl: 'public, max-age=31536000, immutable',
  }));
  const url = `https://${bucket}.s3.${region}.amazonaws.com/${key.split('/').map(encodeURIComponent).join('/')}`;
  let media = null;
  if (db) {
    try {
      const params = [filename, url, buffer.length, bucket, region, club, key];
      const conCarpeta = folderId && UUID_RE.test(String(folderId));
      const { rows } = await db.query(
        `INSERT INTO "Media" (id, filename, url, type, size, bucket, region, "clubId", "s3Key"${conCarpeta ? ', "folderId"' : ''}, "createdAt")
         VALUES (gen_random_uuid(), $1, $2, 'image', $3, $4, $5, $6, $7${conCarpeta ? ', $8' : ''}, NOW()) RETURNING id, filename, url`,
        conCarpeta ? [...params, folderId] : params,
      );
      media = rows[0] || null;
    } catch (e) {
      // Registrar en la Biblioteca no debe tumbar el recorte: la copia ya
      // está en S3 y la plantilla puede usarla.
      console.error('[LogoTrim] no se registró en la Biblioteca:', e?.message);
    }
  }
  return { url, key, filename, media };
};

export default { trimLogoBuffer, storeTrimmedCopy, ownS3KeyOf, readS3Object, imageMimeOf, LOGO_TRIM_MAX_BYTES, LOGO_TRIM_THRESHOLD, LOGO_TRIM_PAD, LOGO_TRIM_MAX_SIDE };
