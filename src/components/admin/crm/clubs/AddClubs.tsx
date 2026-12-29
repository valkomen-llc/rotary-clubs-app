// ════════════════════════════════════════════════════════════════════
// Agregar clubes: pegar enlaces de My Rotary o subir una captura (v4.1486)
//
// Nada se guarda sin revisión: cada club leído se muestra, se corrige si hace
// falta y se guarda. Los enlaces se leen de a uno, sin ráfagas.
// ════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ImageUp, Link2, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { myRotaryUrl, parseClubLinks } from '../../../../../server/lib/rotaryClubCardSpec.js';
import type { CardData } from '../../../../../server/lib/rotaryClubCardSpec.js';
import ClubForm from './ClubForm';
import { imageToJpeg, plural } from './clubsApi';
import type { ClubsApi, ReadResult } from './clubsApi';

interface Item { key: string; result?: ReadResult; data?: CardData; error?: string; saved?: boolean; link: string }
interface Props { api: ClubsApi; initialLinks: string[]; onClose: () => void; onSaved: () => void }

export default function AddClubs({ api, initialLinks, onClose, onSaved }: Props) {
    const [text, setText] = useState('');
    const [items, setItems] = useState<Item[]>([]);
    const [busy, setBusy] = useState('');
    const [open, setOpen] = useState<string | null>(null);
    const alive = useRef(true);
    const patch = (key: string, p: Partial<Item>) => setItems(v => v.map(i => (i.key === key ? { ...i, ...p } : i)));

    const readLinks = async (raw: string) => {
        const { uuids, ignored } = parseClubLinks(raw);
        if (ignored.length) toast.error(uuids.length ? `${plural(ignored.length, 'texto no era el enlace', 'textos no eran enlaces')} de una ficha y se omitió.` : 'Pega el enlace de la ficha del club: my.rotary.org/…/club/…/details');
        const fresh = uuids.filter(u => !items.some(i => i.key === u && !i.error));
        if (!fresh.length) return;
        setText('');
        setItems(v => [...v.filter(i => !fresh.includes(i.key)), ...fresh.map(u => ({ key: u, link: myRotaryUrl(u) || '' }))]);
        for (const [n, u] of fresh.entries()) {
            if (!alive.current) return;
            setBusy(`Leyendo ${n + 1} de ${fresh.length}…`);
            try { const result = await api.read(myRotaryUrl(u) || ''); patch(u, { result, data: result.data }); } catch (e) { patch(u, { error: (e as Error).message }); }
        }
        setBusy('');
    };

    useEffect(() => {
        alive.current = true;
        if (initialLinks.length) readLinks(initialLinks.join(' '));
        return () => { alive.current = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const readFiles = async (files: FileList | null) => {
        if (!files?.length) return;
        if (files.length > 3) { toast.error('Sube hasta 3 capturas, todas del mismo club.'); return; }
        const key = `captura-${Date.now()}`;
        setBusy('Leyendo la captura…');
        setItems(v => [...v, { key, link: '' }]);
        try {
            const result = await api.readCapture(await Promise.all([...files].map(imageToJpeg)));
            patch(key, { result, data: result.data, link: myRotaryUrl(result.uuid) || '' });
            setOpen(key);
        } catch (e) { patch(key, { error: (e as Error).message }); } finally { setBusy(''); }
    };

    const save = async (list: Item[]) => {
        let n = 0;
        setBusy('Guardando…');
        for (const it of list) {
            if (!it.result || !it.data) continue;
            const uuid = it.result.uuid || parseClubLinks(it.link).uuids[0] || null;
            try { await api.save({ data: it.data, read: it.result.data, uuid, source: it.result.source }); patch(it.key, { saved: true, error: undefined }); n += 1; } catch (e) { patch(it.key, { error: (e as Error).message }); setOpen(it.key); }
        }
        setBusy('');
        if (n) { toast.success(plural(n, 'club guardado', 'clubes guardados')); onSaved(); }
    };
    const pending = items.filter(i => i.result && !i.saved);
    const saving = busy === 'Guardando…';

    return (
        <section aria-label="Agregar clubes" className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h3 className="text-base font-bold text-gray-900">Agregar clubes</h3>
                    <p className="text-sm text-gray-600">Pega el enlace de la ficha del club en My Rotary, o varios, uno por renglón.</p>
                </div>
                <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 text-gray-500 hover:text-gray-800"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-2">
                <textarea aria-label="Enlaces de My Rotary" rows={2} value={text} onChange={e => setText(e.target.value)} placeholder="https://my.rotary.org/es/domui/club/…/details"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-rotary-blue outline-none" />
                <div className="flex flex-wrap items-center gap-3">
                    <button type="button" disabled={!text.trim() || !!busy} onClick={() => readLinks(text)} className="inline-flex items-center gap-2 bg-rotary-blue text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-sky-800 disabled:opacity-50">
                        <Link2 className="w-4 h-4" /> Leer ficha
                    </button>
                    <label className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg font-bold text-sm border border-gray-300 text-gray-700 hover:bg-gray-50 cursor-pointer focus-within:ring-2 focus-within:ring-rotary-blue ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
                        <ImageUp className="w-4 h-4" /> Subir captura
                        <input type="file" accept="image/png,image/jpeg,image/webp" multiple className="sr-only" onChange={e => { readFiles(e.target.files); e.target.value = ''; }} />
                    </label>
                    {busy && <span role="status" className="text-sm text-gray-600 inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {busy}</span>}
                </div>
            </div>

            {items.length > 0 && (
                <ul className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
                    {items.map(it => {
                        const d = it.data;
                        const expanded = open === it.key && d && !it.saved;
                        const ex = it.result?.existing;
                        return (
                            <li key={it.key} className="p-3 sm:p-4">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0 text-sm">
                                        {d ? <p className="font-bold text-gray-900">{d.name} <span className="font-normal text-gray-600">· {[d.city, d.state, d.country].filter(Boolean).join(', ')}{d.district ? ` · Distrito ${d.district}` : ''}</span></p>
                                            : <p className="text-gray-600 break-all">{it.link || 'Captura'}</p>}
                                        {it.saved ? <p className="text-emerald-700 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> Guardado</p>
                                            : ex && <p className="text-gray-600">Ya está en tus clubes{it.result?.changes.length ? `: cambia ${it.result.changes.map(c => c.label.toLowerCase()).join(', ')}.` : ' y no tiene cambios.'}</p>}
                                        {it.error && <p className="text-red-700 flex items-start gap-1"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {it.error}</p>}
                                    </div>
                                    {d && !it.saved && (
                                        <button type="button" aria-expanded={!!expanded} onClick={() => setOpen(expanded ? null : it.key)} className="shrink-0 inline-flex items-center gap-1 text-sm font-bold text-rotary-blue">
                                            Revisar <ChevronDown className={`w-4 h-4 ${expanded ? 'rotate-180' : ''}`} />
                                        </button>
                                    )}
                                </div>
                                {expanded && (
                                    <div className="mt-4 space-y-4">
                                        {it.result?.source === 'capture' && (
                                            <label className="block">
                                                <span className="block text-xs font-bold text-gray-600 mb-1">Enlace de My Rotary (necesario para actualizar con un botón)</span>
                                                <input value={it.link} onChange={e => patch(it.key, { link: e.target.value })} placeholder="https://my.rotary.org/es/domui/club/…/details" className="w-full px-3 py-2 rounded-lg border border-amber-300 text-sm outline-none focus:ring-2 focus:ring-rotary-blue" />
                                            </label>
                                        )}
                                        <ClubForm data={d} onChange={data => patch(it.key, { data })} />
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {pending.length > 0 && (
                <button type="button" disabled={!!busy} onClick={() => save(pending)} className="inline-flex items-center gap-2 bg-rotary-blue text-white px-5 py-2 rounded-lg font-bold text-sm hover:bg-sky-800 disabled:opacity-50">
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />} Guardar {plural(pending.length, 'club', 'clubes')}
                </button>
            )}
        </section>
    );
}
