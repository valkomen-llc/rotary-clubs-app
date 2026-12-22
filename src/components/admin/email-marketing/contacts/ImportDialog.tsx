import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import Dialog from './Dialog';
import ListPicker from './ListPicker';
import { call, inputCls, messageOf, n, plainBtn, primaryBtn, type EmailList } from './api';
import { CONTACT_FIELDS, buildTable, checkRows, downloadCsv, parseEmail, parseFile, parseText, toCsv, toRows, type ContactField, type ParsedTable } from '../../../../lib/contactImport';

const BATCH = 500;
const MAX_ROWS = 50000;

interface Result {
    created: number; updated: number; unchanged: number; duplicates: number; optedOut: number; notSubscribed: number;
    phonesIgnored: number; listsCreated: number; added: number; errors: { row: number; email: string; error: string }[];
}
const EMPTY: Result = { created: 0, updated: 0, unchanged: 0, duplicates: 0, optedOut: 0, notSubscribed: 0, phonesIgnored: 0, listsCreated: 0, added: 0, errors: [] };

const downloadTemplate = () => downloadCsv('plantilla-contactos.csv', toCsv(
    ['Correo', 'Nombre', 'Apellidos', 'Teléfono', 'Club', 'Cargo', 'Ciudad', 'País', 'Listado', 'Etiquetas'],
    [['ana@ejemplo.org', 'Ana', 'Pérez', '+573001234567', 'Rotary Ejemplo', 'Presidente', 'Tuluá', 'Colombia', 'Socios activos', '']]
));

/** Importar contactos: archivo o texto → revisar columnas → elegir listados → importar por lotes. */
const ImportDialog: React.FC<{
    lists: EmailList[]; initialListIds?: string[]; onClose: () => void; onImported: () => void; onListsChanged: () => Promise<void> | void;
}> = ({ lists, initialListIds = [], onClose, onImported, onListsChanged }) => {
    const [table, setTable] = useState<ParsedTable | null>(null);
    const [mapping, setMapping] = useState<(ContactField | '')[]>([]);
    const [source, setSource] = useState('');
    const [text, setText] = useState('');
    const [reading, setReading] = useState(false);
    const [listIds, setListIds] = useState<string[]>(initialListIds);
    const [mode, setMode] = useState<'fill' | 'update'>('fill');
    const [consent, setConsent] = useState(false);
    const [done, setDone] = useState(0);
    const [running, setRunning] = useState(false);
    const [result, setResult] = useState<Result | null>(null);
    const [failure, setFailure] = useState('');

    const rows = useMemo(() => (table ? toRows(table, mapping) : []), [table, mapping]);
    const check = useMemo(() => checkRows(rows), [rows]);

    const load = async (read: () => Promise<unknown[][]>, name: string) => {
        setReading(true);
        try {
            const t = buildTable(await read());
            if (!t.rows.length) throw new Error('No encontramos contactos ahí. Revisa que haya al menos una fila con un correo.');
            if (t.rows.length > MAX_ROWS) throw new Error(`Son ${n(t.rows.length)} filas y el máximo por archivo es ${n(MAX_ROWS)}. Divídelo en varios.`);
            setTable(t); setMapping(t.mapping); setSource(name);
        } catch (e) { toast.error(messageOf(e)); } finally { setReading(false); }
    };

    const pickFile = (f?: File | null) => {
        if (!f) return;
        if (f.size > 20 * 1024 * 1024) { toast.error('El archivo pesa más de 20 MB.'); return; }
        load(() => parseFile(f), f.name);
    };

    const setField = (i: number, f: ContactField | '') => setMapping(mapping.map((m, j) => (j === i ? f : f && m === f ? '' : m)));

    const run = async () => {
        setRunning(true); setFailure('');
        const acc: Result = { ...EMPTY, errors: [] };
        let i = 0;
        try {
            for (; i < rows.length; i += BATCH) {
                const r = await call<Result>('/contacts/import', 'POST', { rows: rows.slice(i, i + BATCH), listIds, mode, consent }, 90000);
                (Object.keys(EMPTY) as (keyof Result)[]).forEach((k) => {
                    if (k === 'errors') acc.errors.push(...r.errors); else acc[k] += r[k];
                });
                setDone(Math.min(i + BATCH, rows.length));
            }
        } catch (e) {
            setFailure(`La importación se detuvo en la fila ${n(i + (table?.firstRow || 1))}: ${messageOf(e)} Lo anterior quedó guardado; puedes volver a importar el mismo archivo sin duplicar contactos.`);
        }
        setResult(acc); setRunning(false);
        onImported();
    };

    if (result) {
        const lines: [string, number][] = [
            ['Contactos nuevos', result.created], ['Contactos completados o actualizados', result.updated], ['Ya estaban, sin cambios', result.unchanged],
            ['Agregados a listados', result.added], ['Listados creados', result.listsCreated], ['Repetidos en el archivo', result.duplicates], ['Teléfonos no guardados (inválidos o de otro contacto)', result.phonesIgnored],
        ];
        return (
            <Dialog title="Resultado de la importación" onClose={onClose} footer={<>
                {result.errors.length > 0 && <button type="button" className={plainBtn} onClick={() => downloadCsv('filas-no-importadas.csv', toCsv(['Fila', 'Correo', 'Motivo'], result.errors.map((x) => [x.row, x.email, x.error])))}><Download className="w-4 h-4" /> Descargar filas no importadas</button>}
                <button type="button" className={primaryBtn} onClick={onClose}>Listo</button>
            </>}>
                {failure
                    ? <p className="flex gap-2 text-sm text-rose-700 bg-rose-50 rounded-lg p-3 mb-4"><AlertTriangle className="w-5 h-5 shrink-0" /> {failure}</p>
                    : <p className="flex gap-2 text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3 mb-4"><CheckCircle2 className="w-5 h-5 shrink-0" /> Importación terminada.</p>}
                <dl className="divide-y divide-gray-100 text-sm">
                    {lines.filter(([, v], i) => v > 0 || i === 0).map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-gray-600">{k}</dt><dd className="font-bold text-gray-800">{n(v)}</dd></div>)}
                    {result.errors.length > 0 && <div className="flex justify-between gap-4 py-2"><dt className="text-rose-700">Filas no importadas</dt><dd className="font-bold text-rose-700">{n(result.errors.length)}</dd></div>}
                </dl>
                {result.optedOut > 0 && <p className="text-sm text-amber-800 bg-amber-50 rounded-lg p-3 mt-3">{n(result.optedOut)} contacto(s) se habían dado de baja: quedaron en el listado, pero no recibirán campañas.</p>}
                {result.notSubscribed > 0 && <p className="text-sm text-amber-800 bg-amber-50 rounded-lg p-3 mt-3">{n(result.notSubscribed)} contacto(s) no tienen la suscripción activa y no recibirán campañas.</p>}
                {result.errors.length > 0 && (
                    <ul className="mt-3 text-xs text-gray-500 space-y-1">
                        {result.errors.slice(0, 5).map((x) => <li key={x.row}>Fila {x.row}: {x.error}{x.email ? ` (${x.email})` : ''}</li>)}
                    </ul>
                )}
            </Dialog>
        );
    }

    if (!table) {
        return (
            <Dialog title="Importar contactos" onClose={onClose} footer={<button type="button" className={plainBtn} onClick={downloadTemplate}><Download className="w-4 h-4" /> Descargar plantilla</button>}>
                <label className="block border-2 border-dashed border-gray-300 rounded-xl p-8 text-center cursor-pointer hover:border-rotary-blue hover:bg-sky-50/40 focus-within:border-rotary-blue"
                    onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pickFile(e.dataTransfer.files?.[0]); }}>
                    <UploadCloud className="w-8 h-8 mx-auto text-rotary-blue mb-2" />
                    <span className="block font-bold text-gray-800">{reading ? 'Leyendo…' : 'Elige un archivo o arrástralo aquí'}</span>
                    <span className="block text-sm text-gray-500">Excel (.xlsx, .xls) o CSV, hasta {n(MAX_ROWS)} contactos</span>
                    <input type="file" className="sr-only" accept=".csv,.txt,.tsv,.xlsx,.xls,.ods" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                <div className="mt-5">
                    <label htmlFor="em-paste" className="block text-sm font-bold text-gray-700 mb-1">O pega los contactos</label>
                    <textarea id="em-paste" className={`${inputCls} font-mono`} rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={'ana@correo.org, Ana Pérez\nluis@correo.org, Luis Gómez'} />
                    <button type="button" className={`${plainBtn} mt-2`} disabled={!text.trim() || reading} onClick={() => load(() => parseText(text), 'Texto pegado')}>Continuar con lo pegado</button>
                </div>
            </Dialog>
        );
    }

    const hasEmail = mapping.includes('email');
    return (
        <Dialog title="Importar contactos" wide locked={running} onClose={onClose} footer={running ? (
            <div className="w-full" role="status">
                <div className="h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full bg-rotary-blue transition-all" style={{ width: `${Math.round((done / rows.length) * 100)}%` }} /></div>
                <p className="text-sm text-gray-600 mt-2">Importando {n(done)} de {n(rows.length)}… No cierres esta ventana.</p>
            </div>
        ) : <>
            <button type="button" className={plainBtn} onClick={() => setTable(null)}>Cambiar archivo</button>
            <button type="button" className={primaryBtn} onClick={run} disabled={!hasEmail || !check.valid || !consent}>Importar {n(check.valid)} contacto(s)</button>
        </>}>
            <fieldset disabled={running} className="space-y-5 min-w-0">{/* min-w-0: un fieldset crece con su tabla y recortaría la ventana */}
                <p className="flex items-center gap-2 text-sm text-gray-600"><FileSpreadsheet className="w-4 h-4 text-emerald-600" /> <strong className="text-gray-800">{source}</strong> · {n(rows.length)} fila(s)</p>
                <div>
                    <p className="text-sm font-bold text-gray-700 mb-2">Revisa a qué dato corresponde cada columna</p>
                    <div className="border border-gray-200 rounded-lg overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-gray-50"><tr>{table.columns.map((c, i) => (
                                <th key={i} className="px-3 py-2 min-w-[170px] align-top">
                                    <span className="block text-xs text-gray-500 truncate mb-1" title={c}>{c}</span>
                                    <select className={`${inputCls} font-normal ${mapping[i] ? '' : 'text-gray-400'}`} value={mapping[i]} aria-label={`Dato de la columna ${c}`} onChange={(e) => setField(i, e.target.value as ContactField | '')}>
                                        <option value="">No importar</option>
                                        {CONTACT_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                                    </select>
                                </th>))}</tr></thead>
                            <tbody className="divide-y divide-gray-100">{table.rows.slice(0, 4).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`px-3 py-2 max-w-[220px] truncate ${mapping[j] === 'email' && !parseEmail(c) ? 'text-rose-600' : mapping[j] ? 'text-gray-700' : 'text-gray-300'}`}>{c || '—'}</td>)}</tr>)}</tbody>
                        </table>
                    </div>
                    {hasEmail
                        ? <p className="text-sm text-gray-600 mt-2"><strong className="text-emerald-700">{n(check.valid)}</strong> con correo válido{check.duplicates > 0 && ` · ${n(check.duplicates)} repetido(s), se unen`}{check.invalid > 0 && <span className="text-rose-700"> · {n(check.invalid)} sin correo válido, no se importan</span>}</p>
                        : <p className="text-sm text-rose-700 mt-2">Indica qué columna tiene el correo electrónico.</p>}
                </div>
                <div>
                    <p className="text-sm font-bold text-gray-700 mb-1">Agregar todos a estos listados</p>
                    <ListPicker lists={lists} value={listIds} onChange={setListIds} onCreated={onListsChanged} />
                </div>
                <div>
                    <label htmlFor="em-mode" className="block text-sm font-bold text-gray-700 mb-1">Si el contacto ya existe</label>
                    <select id="em-mode" className={inputCls} value={mode} onChange={(e) => setMode(e.target.value as 'fill' | 'update')}>
                        <option value="fill">Conservar sus datos y completar sólo lo que esté vacío</option>
                        <option value="update">Actualizar sus datos con los del archivo</option>
                    </select>
                </div>
                <label className="flex items-start gap-3 cursor-pointer bg-sky-50 rounded-lg p-3">
                    <input type="checkbox" className="mt-0.5 w-4 h-4 rounded border-gray-300 text-rotary-blue" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                    <span className="text-sm text-gray-700">Confirmo que estas personas autorizaron recibir correos de nuestra organización.
                        <span className="block text-xs text-gray-500">Quien se haya dado de baja seguirá sin recibir correos aunque esté en el archivo.</span></span>
                </label>
            </fieldset>
        </Dialog>
    );
};
export default ImportDialog;
