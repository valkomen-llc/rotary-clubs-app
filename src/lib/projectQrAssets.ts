// ════════════════════════════════════════════════════════════════════════════
// Códigos QR de los proyectos — las piezas descargables (v4.1405)
//
// - El QR: la MISMA matriz y el mismo dibujo de los enlaces inteligentes
//   (`qrRender.ts`, librería `qrcode`), en el azul de Rotary sobre blanco,
//   corrección Q (resiste una mancha o un pliegue en la mesa de la Feria).
// - La FICHA IMPRIMIBLE: una plantilla parametrizada dibujada en un lienzo,
//   NO una imagen generada por IA: los textos, el logotipo y el código salen
//   exactamente de los datos del proyecto. Misma pieza en PNG y PDF.
// - El ZIP del lote: `XII-Feria-Valledupar-2027/<Club>/<FP-XXXX>-<Proyecto>.png|.svg`.
// ════════════════════════════════════════════════════════════════════════════
import { DESIGN_DEFAULTS, type QrDesign } from './linkQr';
import { renderSvg, drawCanvas, canvasToBlob } from './qrRender';
import { clubFolder, editionFolder, fileBase, linksCsv, hostOf, type BulkCodes, type BulkItem, type EditionInfo } from './projectPublic';

export const ROTARY_BLUE = '#17458F';
export const ROTARY_GOLD = '#F7A81B';

/** El diseño del código de los proyectos: fijo, legible, sin logotipo encima. */
export const PROJECT_QR_DESIGN: QrDesign = {
    ...DESIGN_DEFAULTS,
    fg: ROTARY_BLUE,
    bg: '#ffffff',
    size: 2048,
    margin: 4,
    ecLevel: 'Q',
    logoUrl: '',
    caption: '',
};

export const qrSvgString = (url: string): string => renderSvg(url, PROJECT_QR_DESIGN);
export const qrSvgDataUrl = (url: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvgString(url))}`;
export const qrPngBlob = (url: string, size = 2048): Promise<Blob> => canvasToBlob(drawCanvas(url, { ...PROJECT_QR_DESIGN, size }));

// ── Tipografía de la ficha: Open Sans (la de Rotary), los mismos TTF de las
// fichas PDF. Si no cargan, el lienzo usa la del sistema: la pieza sale igual.
const FONT = 'FPOpenSansPrint';
let fontsReady: Promise<string> | null = null;
const loadPrintFonts = (): Promise<string> => {
    if (fontsReady) return fontsReady;
    fontsReady = (async () => {
        try {
            if (typeof FontFace === 'undefined' || !(document as any).fonts) return `'Open Sans', Helvetica, Arial, sans-serif`;
            const faces = [
                new FontFace(FONT, 'url(/fonts/pdf/OpenSans-Regular.ttf)', { weight: '400', style: 'normal' }),
                new FontFace(FONT, 'url(/fonts/pdf/OpenSans-Bold.ttf)', { weight: '700', style: 'normal' }),
                new FontFace(FONT, 'url(/fonts/pdf/OpenSans-Italic.ttf)', { weight: '400', style: 'italic' }),
            ];
            const loaded = await Promise.all(faces.map(f => f.load()));
            loaded.forEach(f => (document as any).fonts.add(f));
            return `${FONT}, 'Open Sans', Helvetica, Arial, sans-serif`;
        } catch {
            return `'Open Sans', Helvetica, Arial, sans-serif`;
        }
    })();
    return fontsReady;
};

const loadImg = (src: string): Promise<HTMLImageElement | null> => new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    // Sólo data URL (la trae el servidor): una imagen de otro origen
    // «ensuciaría» el lienzo y el navegador no dejaría descargarlo.
    if (!/^data:image\//i.test(src)) return resolve(null);
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
});

/** Parte un texto en renglones que caben en `maxW`; el último lleva «…» si no cabe. */
export const wrapLines = (ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] => {
    const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const lines: string[] = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
        const next = cur ? `${cur} ${words[i]}` : words[i];
        if (ctx.measureText(next).width <= maxW || !cur) { cur = next; continue; }
        lines.push(cur);
        cur = words[i];
        if (lines.length === maxLines) { cur = ''; break; }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    const usedWords = lines.join(' ').split(' ').filter(Boolean).length;
    if (usedWords < words.length && lines.length) {
        let last = lines[lines.length - 1];
        while (last && ctx.measureText(`${last}…`).width > maxW) last = last.replace(/\s*\S+$/, '');
        lines[lines.length - 1] = `${last}…`;
    }
    return lines;
};

/** El primer párrafo, acotado: la ficha no es el expediente. */
export const shortSummary = (s: string, max = 220): string => {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max);
    const dot = cut.lastIndexOf('. ');
    return dot > 80 ? cut.slice(0, dot + 1) : cut.replace(/\s+\S*$/, '') + '…';
};

export interface FichaInput {
    edition: EditionInfo;
    logo?: string | null;
    projectName: string;
    clubName: string;
    district: string;
    summary: string;
    qrUrl: string;
    en: boolean;
    webHost: string;
}

/** «Pereira del Café» → «Club Rotario Pereira del Café». */
const clubLine = (club: string, district: string) => {
    const c = String(club || '').trim();
    const named = /^(club\s+rotario|rotary\s+club|rotaract)/i.test(c) ? c : (c ? `Club Rotario ${c}` : '');
    return [named, district].filter(Boolean).join(' · ');
};

/**
 * La ficha en un lienzo A4 a 300 ppp (2480 × 3508), o A3 con `scale` 1.4142.
 * Todo se mide en unidades de A4 y se multiplica por la escala.
 */
export async function drawFicha(input: FichaInput, { scale = 1 }: { scale?: number } = {}): Promise<HTMLCanvasElement> {
    const font = await loadPrintFonts();
    const logo = await loadImg(input.logo || '');
    const W = Math.round(2480 * scale), H = Math.round(3508 * scale);
    const u = (n: number) => Math.round(n * scale);
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('El navegador no permite dibujar la ficha.');
    const setFont = (size: number, weight: 400 | 700 = 400, italic = false) => { ctx.font = `${italic ? 'italic ' : ''}${weight} ${u(size)}px ${font}`; };
    const center = (text: string, y: number) => ctx.fillText(text, W / 2, y);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    // Logotipo oficial de la Feria (si el sitio lo tiene).
    let y = 0;
    if (logo) {
        const boxW = u(1500), boxH = u(330);
        const r = Math.min(boxW / logo.naturalWidth, boxH / logo.naturalHeight);
        const lw = logo.naturalWidth * r, lh = logo.naturalHeight * r;
        ctx.drawImage(logo, (W - lw) / 2, u(110) + (boxH - lh) / 2, lw, lh);
        y = u(560);
    }

    // Banda institucional: organización, edición, sede y año.
    const bandH = u(600);
    ctx.fillStyle = ROTARY_BLUE;
    ctx.fillRect(0, y, W, bandH);
    ctx.fillStyle = '#ffffff';
    setFont(64);
    center(input.edition.org || 'Feria de Proyectos Rotary Colombia', y + u(170));
    setFont(124, 700);
    const editionTitle = wrapLines(ctx, input.edition.short || input.edition.name, W - u(240), 1)[0] || '';
    center(editionTitle, y + u(345));
    setFont(72);
    center([input.edition.city, input.edition.year].filter(Boolean).join(' '), y + u(480));
    y += bandH;
    ctx.fillStyle = ROTARY_GOLD;
    ctx.fillRect(0, y, W, u(30));
    y += u(30);

    // Pie: la dirección institucional.
    const footH = u(250);
    ctx.fillStyle = ROTARY_BLUE;
    ctx.fillRect(0, H - footH, W, footH);
    ctx.fillStyle = '#ffffff';
    setFont(68, 700);
    center(input.webHost, H - footH / 2 + u(24));

    // Cuerpo.
    const maxW = W - u(320);
    y += u(170);
    ctx.fillStyle = '#475569';
    setFont(62);
    for (const line of wrapLines(ctx, clubLine(input.clubName, input.district), maxW, 2)) { center(line, y); y += u(84); }
    y += u(40);
    ctx.fillStyle = '#0f172a';
    setFont(112, 700);
    for (const line of wrapLines(ctx, input.projectName, maxW, 3)) { center(line, y); y += u(134); }
    const summary = shortSummary(input.summary);
    if (summary) {
        y += u(10);
        ctx.fillStyle = '#334155';
        setFont(58);
        for (const line of wrapLines(ctx, summary, maxW, 2)) { center(line, y); y += u(80); }
    }

    // El código: tan grande como quepa (mínimo 760, máximo 1400 unidades).
    const ctaBlock = u(430);
    const available = (H - footH) - y - ctaBlock - u(120);
    const box = Math.max(u(760), Math.min(u(1400), available));
    const pad = u(44);
    const bx = (W - box) / 2, by = y + u(70);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = u(4);
    roundRect(ctx, bx, by, box, box, u(48));
    ctx.fill(); ctx.stroke();
    const qr = drawCanvas(input.qrUrl, { ...PROJECT_QR_DESIGN, size: Math.round(box - pad * 2), margin: 2 });
    // A su tamaño natural (entero por módulo): estirarlo emborronaría los bordes.
    ctx.drawImage(qr, Math.round(bx + (box - qr.width) / 2), Math.round(by + (box - qr.height) / 2));
    y = by + box + u(130);

    // Llamado a la acción bilingüe e idiomas disponibles.
    ctx.fillStyle = '#0f172a';
    setFont(80, 700);
    center('Escanea y conoce nuestro proyecto', y);
    y += u(92);
    ctx.fillStyle = '#475569';
    setFont(62, 400, true);
    center('Scan to discover our project', y);
    y += u(110);
    const chips = input.en ? ['ES', 'EN'] : ['ES'];
    setFont(52, 700);
    const chipW = u(170), chipH = u(86), gap = u(36);
    let cx = W / 2 - (chips.length * chipW + (chips.length - 1) * gap) / 2;
    for (const c of chips) {
        ctx.fillStyle = '#eef2ff';
        roundRect(ctx, cx, y - chipH + u(20), chipW, chipH, chipH / 2);
        ctx.fill();
        ctx.fillStyle = ROTARY_BLUE;
        ctx.fillText(c, cx + chipW / 2, y);
        cx += chipW + gap;
    }
    return canvas;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
}

export type PrintFormat = 'a4' | 'letter' | 'a3';
export const PRINT_FORMATS: { key: PrintFormat; label: string; hint: string }[] = [
    { key: 'a4', label: 'A4', hint: 'Mesas de exhibición y stands' },
    { key: 'letter', label: 'Carta', hint: 'Impresoras de oficina' },
    { key: 'a3', label: 'A3 (alta resolución)', hint: 'Afiches; base para pendones' },
];

/** Una o varias fichas en un PDF (una por página). */
export async function fichasPdf(inputs: FichaInput[], format: PrintFormat = 'a4', onProgress?: (done: number, total: number) => void): Promise<Blob> {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'mm', format, compress: true });
    const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight();
    const scale = format === 'a3' ? Math.SQRT2 : 1;
    for (let i = 0; i < inputs.length; i++) {
        if (i > 0) doc.addPage(format, 'portrait');
        const canvas = await drawFicha(inputs[i], { scale });
        const ratio = canvas.width / canvas.height;
        let w = pw, h = pw / ratio;
        if (h > ph) { h = ph; w = ph * ratio; }
        doc.addImage(canvas.toDataURL('image/png'), 'PNG', (pw - w) / 2, (ph - h) / 2, w, h, undefined, 'FAST');
        onProgress?.(i + 1, inputs.length);
        await new Promise(r => setTimeout(r, 0)); // deja respirar a la pantalla
    }
    return doc.output('blob');
}

export async function fichaPng(input: FichaInput): Promise<Blob> {
    return canvasToBlob(await drawFicha(input));
}

export const fichaInputOf = (bulk: Pick<BulkCodes, 'edition' | 'logo' | 'baseUrl'>, item: BulkItem): FichaInput => ({
    edition: bulk.edition,
    logo: bulk.logo,
    projectName: item.projectName,
    clubName: item.clubName,
    district: item.district,
    summary: item.summary,
    qrUrl: item.qrUrl,
    en: item.en,
    webHost: hostOf(bulk.baseUrl || item.url),
});

/** El ZIP del lote: una carpeta por edición y una por club, PNG y SVG por proyecto. */
export async function buildQrZip(bulk: BulkCodes, onProgress?: (done: number, total: number) => void): Promise<{ blob: Blob; name: string }> {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const root = editionFolder(bulk.edition);
    const used = new Set<string>();
    for (let i = 0; i < bulk.items.length; i++) {
        const item = bulk.items[i];
        const folder = `${root}/${clubFolder(item.clubRegistered || item.clubName)}`;
        let base = `${folder}/${fileBase(item)}`;
        while (used.has(base)) base += '-2';
        used.add(base);
        zip.file(`${base}.png`, await qrPngBlob(item.qrUrl));
        zip.file(`${base}.svg`, qrSvgString(item.qrUrl));
        onProgress?.(i + 1, bulk.items.length);
    }
    zip.file(`${root}/enlaces-publicos.csv`, linksCsv(bulk.items));
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    return { blob, name: `${root}-codigos-QR.zip` };
}
