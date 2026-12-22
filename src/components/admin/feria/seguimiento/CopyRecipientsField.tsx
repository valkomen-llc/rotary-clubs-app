// Destinatarios adicionales de una notificación de documentación (v4.1471):
// personas del comité que reciben copia del correo para comprobar que salió.
import React from 'react';
import { X, UserPlus } from 'lucide-react';

const MAX = 10; // el servidor aplica el mismo tope
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/;

/** Suma lo escrito (uno o varios, separados por coma, punto y coma o espacio). */
// eslint-disable-next-line react-refresh/only-export-components
export const addCopies = (list: string[], text: string): { list: string[]; error: string | null } => {
    const found = text.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
    const bad = found.find(x => !EMAIL_RE.test(x));
    if (bad) return { list, error: `«${bad}» no es un correo válido.` };
    const next = [...new Set([...list, ...found])];
    if (next.length > MAX) return { list, error: `Máximo ${MAX} destinatarios adicionales por envío.` };
    return { list: next, error: null };
};

interface Props {
    list: string[]; draft: string; error: string | null;
    onDraft: (v: string) => void; onList: (l: string[]) => void; onError: (e: string | null) => void;
}

const CopyRecipientsField: React.FC<Props> = ({ list, draft, error, onDraft, onList, onError }) => {
    const add = () => {
        if (!draft.trim()) return;
        const r = addCopies(list, draft);
        if (r.error) { onError(r.error); return; }
        onDraft(''); onList(r.list);
    };
    return (
        <div className="mt-2 rounded-lg border border-slate-200 p-3 text-sm">
            <label htmlFor="doc-rem-copies" className="font-semibold text-slate-800">Enviar copia a otras personas <span className="font-normal text-slate-500">(opcional)</span></label>
            <div className="mt-2 flex gap-2">
                <input id="doc-rem-copies" type="text" inputMode="email" autoComplete="off" value={draft} placeholder="nombre@correo.org"
                    aria-invalid={!!error} aria-describedby="doc-rem-copies-help"
                    onChange={e => onDraft(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ',' || e.key === ';') { e.preventDefault(); add(); } }}
                    className={`min-w-0 flex-1 rounded-lg border bg-white px-2 py-1.5 text-sm ${error ? 'border-red-400' : 'border-slate-300'}`} />
                <button type="button" onClick={add} disabled={!draft.trim()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><UserPlus size={14} /> Agregar</button>
            </div>
            {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
            {list.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                    {list.map(x => (
                        <li key={x} className="inline-flex max-w-full items-center gap-1 rounded-full bg-sky-50 py-1 pl-3 pr-1 text-xs font-medium text-[#17458F] ring-1 ring-sky-200">
                            <span className="truncate">{x}</span>
                            <button type="button" aria-label={`Quitar ${x}`} onClick={() => onList(list.filter(y => y !== x))} className="rounded-full p-1 hover:bg-sky-100"><X size={12} /></button>
                        </li>
                    ))}
                </ul>
            )}
            <p id="doc-rem-copies-help" className="mt-2 text-xs text-slate-500">Cada persona recibe una sola copia por envío, con el resultado: cuántos correos salieron y cuántos fallaron. No cuenta como recordatorio ni como apertura.</p>
        </div>
    );
};

export default CopyRecipientsField;
