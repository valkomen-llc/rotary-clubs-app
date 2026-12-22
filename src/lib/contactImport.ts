// Leer un archivo de contactos (CSV, Excel o texto pegado) para el Marketing
// por Correo (v4.1472.0). Sólo INTERPRETA: el servidor vuelve a validar cada
// fila. Sin React, para poder probarlo aparte.

export type ContactField = 'email' | 'name' | 'lastName' | 'phone' | 'company' | 'title' | 'city' | 'country' | 'lists' | 'tags';

export const CONTACT_FIELDS: { key: ContactField; label: string }[] = [
    { key: 'email', label: 'Correo electrónico' },
    { key: 'name', label: 'Nombre' },
    { key: 'lastName', label: 'Apellidos' },
    { key: 'phone', label: 'Teléfono' },
    { key: 'company', label: 'Club / Empresa' },
    { key: 'title', label: 'Cargo' },
    { key: 'city', label: 'Ciudad' },
    { key: 'country', label: 'País' },
    { key: 'lists', label: 'Listado (se crea si no existe)' },
    { key: 'tags', label: 'Etiquetas' },
];

const ALIASES: Record<ContactField, string[]> = {
    email: ['email', 'e mail', 'mail', 'correo', 'correo electronico', 'direccion de correo', 'direccion de correo electronico', 'email address', 'e mail 1 value'],
    name: ['nombre', 'nombres', 'name', 'first name', 'primer nombre', 'given name', 'nombre completo', 'full name', 'nombre y apellido', 'nombres y apellidos', 'contacto'],
    lastName: ['apellido', 'apellidos', 'last name', 'surname', 'family name'],
    phone: ['telefono', 'celular', 'movil', 'phone', 'phone number', 'whatsapp', 'tel', 'numero de telefono', 'phone 1 value'],
    company: ['empresa', 'club', 'club rotario', 'company', 'organizacion', 'organization', 'compania'],
    title: ['cargo', 'title', 'job title', 'rol', 'puesto'],
    city: ['ciudad', 'city', 'municipio'],
    country: ['pais', 'country'],
    lists: ['lista', 'listas', 'listado', 'listados', 'list', 'lists', 'grupo', 'grupos', 'segmento'],
    tags: ['etiqueta', 'etiquetas', 'tag', 'tags'],
};

const plain = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** El mismo criterio de `normalizeEmail` en el servidor. */
export const parseEmail = (raw: unknown): string => {
    let v = String(raw ?? '').trim();
    const angle = /<([^<>]+)>/.exec(v);
    if (angle) v = angle[1];
    v = v.replace(/^mailto:/i, '').replace(/\s+/g, '').replace(/[.,;]+$/, '').toLowerCase();
    return /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]{2,}$/.test(v) && v.length <= 254 ? v : '';
};

export interface ParsedTable { columns: string[]; rows: string[][]; firstRow: number; mapping: (ContactField | '')[] }

/** Matriz de celdas → columnas con nombre y su campo sugerido. */
export const buildTable = (matrix: unknown[][]): ParsedTable => {
    let data = matrix.map((r) => r.map((c) => String(c ?? '').trim())).map((cells, i) => ({ cells, line: i + 1 })).filter((r) => r.cells.some(Boolean));
    // «a@x.org, b@y.org, c@z.org» pegado en una línea: una persona por celda.
    if (data.length && data.every((r) => r.cells.filter(Boolean).every((c) => parseEmail(c))) && data.some((r) => r.cells.filter(Boolean).length > 1)) {
        data = data.flatMap((r) => r.cells.filter(Boolean).map((c) => ({ cells: [c], line: r.line })));
    }
    if (!data.length) return { columns: [], rows: [], firstRow: 1, mapping: [] };
    const hasHeader = !data[0].cells.some((c) => parseEmail(c));
    const width = Math.max(...data.map((r) => r.cells.length));
    const header = hasHeader ? data[0].cells : [];
    const body = hasHeader ? data.slice(1) : data;
    const columns = Array.from({ length: width }, (_, i) => header[i] || `Columna ${i + 1}`);
    const used = new Set<ContactField>();
    const mapping = columns.map((c, i): ContactField | '' => {
        if (!header[i]) return '';
        const p = plain(c);
        const f = (Object.keys(ALIASES) as ContactField[]).find((k) => !used.has(k) && ALIASES[k].includes(p));
        if (f) used.add(f);
        return f || '';
    });
    // Sin una columna que se llame «correo», la que tenga correos.
    if (!used.has('email')) {
        const sample = body.slice(0, 200);
        const score = columns.map((_, i) => sample.filter((r) => parseEmail(r.cells[i])).length);
        const best = score.indexOf(Math.max(...score));
        if (score[best] > 0) mapping[best] = 'email';
    }
    // Pegado sin encabezado «correo, nombre»: la otra columna es el nombre.
    if (!hasHeader && width === 2) { const other = mapping[0] === 'email' ? 1 : 0; if (!mapping[other]) mapping[other] = 'name'; }
    return { columns, rows: body.map((r) => Array.from({ length: width }, (_, i) => r.cells[i] || '')), firstRow: hasHeader ? 2 : 1, mapping };
};

export type ImportRow = Partial<Record<ContactField, string>> & { row: number };

export const toRows = (t: ParsedTable, mapping: (ContactField | '')[]): ImportRow[] => t.rows.map((cells, i) => {
    const out: ImportRow = { row: i + t.firstRow };
    mapping.forEach((f, c) => { if (f && cells[c]) out[f] = cells[c]; });
    // «Ana Pérez <ana@club.org>» en la columna del correo trae también el nombre.
    if (!out.name && out.email && /<[^<>]+>/.test(out.email)) out.name = out.email.replace(/<[^<>]*>.*/, '').replace(/["']/g, '').trim();
    return out;
});

export const checkRows = (rows: ImportRow[]) => {
    const seen = new Set<string>();
    let invalid = 0; let duplicates = 0;
    for (const r of rows) {
        const e = parseEmail(r.email);
        if (!e) invalid++;
        else if (seen.has(e)) duplicates++;
        else seen.add(e);
    }
    return { valid: seen.size, invalid, duplicates };
};

/** Excel en español guarda los CSV en Windows-1252: leerlos como UTF-8 rompe las tildes. */
export const decodeText = (buf: ArrayBuffer): string => {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
};

export const parseText = async (text: string): Promise<unknown[][]> => {
    const Papa = (await import('papaparse')).default;
    return Papa.parse<string[]>(text.replace(/^\ufeff/, ''), { skipEmptyLines: false, delimitersToGuess: ['\t', ';', ',', '|'] }).data;
};

export const parseFile = async (file: File): Promise<unknown[][]> => {
    const buf = await file.arrayBuffer();
    if (/\.(xlsx|xls|ods)$/i.test(file.name)) {
        const XLSX = await import('xlsx');
        const wb = XLSX.read(buf, { type: 'array' });
        // `raw: true`: un celular con formato numérico saldría «5.73E+11».
        const sheets = wb.SheetNames.map((n) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: true }));
        return sheets.find((s) => s.some((r) => r.some((c) => String(c ?? '').trim()))) || [];
    }
    return parseText(decodeText(buf));
};

/** CSV para Excel: BOM, y sin que una celda «=…» se ejecute como fórmula. */
export const toCsv = (header: string[], rows: unknown[][]): string => {
    const cell = (v: unknown) => {
        let s = String(v ?? '');
        if (/^[=@\t\r]|^[+-](?!\d+$)/.test(s)) s = `'${s}`;
        return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return `\ufeff${[header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}`;
};

export const downloadCsv = (name: string, csv: string) => {
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
};
