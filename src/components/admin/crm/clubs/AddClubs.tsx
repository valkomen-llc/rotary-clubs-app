// ════════════════════════════════════════════════════════════════════
// Agregar clubes: pegar enlaces de My Rotary o subir una captura (v4.1486; importación
// de una lista en un paso: v4.1487)
//
// «Importar» lee y guarda los clubes nuevos; «Revisar antes» y las capturas
// muestran cada uno para corregirlo. Los enlaces se leen de a uno, sin ráfagas.
// ════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent } from 'react';
import { AlertTriangle, Bookmark, CheckCircle2, ChevronDown, Globe, ImageUp, Link2, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { myRotaryUrl, parseClubLinks } from '../../../../../server/lib/rotaryClubCardSpec.js';
import type { CardData } from '../../../../../server/lib/rotaryClubCardSpec.js';
import ClubForm from './ClubForm';
import { imageToJpeg, plural } from './clubsApi';
import type { ClubsApi, ReadResult, SearchHistoryRun } from './clubsApi';

interface Item { key: string; result?: ReadResult; data?: CardData; error?: string; saved?: boolean; link: string }
interface Props { api: ClubsApi; initialLinks: string[]; prefillLinks?: string[]; known: Set<string>; onClose: () => void; onSaved: () => void }

export default function AddClubs({ api, initialLinks, prefillLinks, known, onClose, onSaved }: Props) {
    const [text, setText] = useState(() => (prefillLinks?.length ? prefillLinks.join('\n') : ''));
    const [items, setItems] = useState<Item[]>([]);
    const [busy, setBusy] = useState('');
    const [open, setOpen] = useState<string | null>(null);
    const [savedLists, setSavedLists] = useState<SearchHistoryRun[]>([]);
    const [loadingListId, setLoadingListId] = useState<string | null>(null);
    const [activeListId, setActiveListId] = useState<string | null>(null);
    const alive = useRef(true);
    const stop = useRef(false);
    const patch = (key: string, p: Partial<Item>) => setItems(v => v.map(i => (i.key === key ? { ...i, ...p } : i)));

    useEffect(() => {
        let mounted = true;
        api.listSearchHistory()
            .then(res => { if (mounted) setSavedLists((res.runs || []).filter(r => r.uniqueLinks > 0)); })
            .catch(() => { /* opcional */ });
        return () => { mounted = false; };
    }, [api]);

    const loadSavedList = async (run: SearchHistoryRun) => {
        if (busy || loadingListId) return;
        setLoadingListId(run.id);
        try {
            const { run: detail } = await api.getSearchHistory(run.id);
            const links = (detail.items || []).map(i => i.url).filter((u): u is string => !!u);
            if (!links.length) {
                toast.error('Ese listado no tiene enlaces válidos de clubes.');
                return;
            }
            setText(links.join('\n'));
            setActiveListId(run.id);
            const title = run.label || [run.city, run.country].filter(Boolean).join(', ') || 'Búsqueda My Rotary';
            toast.success(`${plural(links.length, 'enlace cargado', 'enlaces cargados')} de «${title}». Pulsa «Importar clubes» para traer sus fichas y contactos.`);
        } catch (e) {
            toast.error((e as Error).message);
        } finally {
            setLoadingListId(null);
        }
    };

    const parsed = parseClubLinks(text);
    const isNew = (u: string) => !known.has(u) && !items.some(i => i.key === u && (i.saved || i.result));
    const fresh = parsed.uuids.filter(isNew);

    // De a un club, sin ráfagas. Con `direct`, el club nuevo se guarda apenas se
    // lee; el que ya existía o no trae lo necesario queda para revisar.
    const readLinks = async (uuids: string[], direct: boolean) => {
        if (!uuids.length) return;
        stop.current = false;
        setItems(v => [...v.filter(i => !uuids.includes(i.key)), ...uuids.map(u => ({ key: u, link: myRotaryUrl(u) || '' }))]);
        let saved = 0;
        let failed = 0;
        for (const [n, u] of uuids.entries()) {
            if (!alive.current || stop.current) break;
            setBusy(`${direct ? 'Importando' : 'Leyendo'} ${n + 1} de ${uuids.length}…`);
            try {
                const result = await api.read(myRotaryUrl(u) || '');
                failed = 0;
                patch(u, { result, data: result.data });
                if (direct && !result.existing) {
                    try { await api.save({ data: result.data, read: result.data, uuid: result.uuid, source: result.source }); saved += 1; patch(u, { saved: true }); } catch (e) { patch(u, { error: (e as Error).message }); }
                }
            } catch (e) {
                patch(u, { error: (e as Error).message });
                failed += 1;
                // Varios fallos seguidos: My Rotary no está respondiendo; no se insiste.
                if (failed === 4 && n < uuids.length - 1) { toast.error('My Rotary no está respondiendo. Se detuvo; puedes reintentar los que faltan.'); break; }
            }
        }
        setBusy('');
        if (saved) { toast.success(plural(saved, 'club importado', 'clubes importados')); onSaved(); }
    };
    const start = (direct: boolean) => { setText(''); readLinks(direct ? fresh : parsed.uuids, direct); };

    // Copiar una tabla o una página puede traer los enlaces detrás de los nombres.
    const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
        const html = e.clipboardData.getData('text/html');
        if (!html || parseClubLinks(e.clipboardData.getData('text/plain')).uuids.length) return;
        const hrefs = [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('a[href]')].map(x => x.getAttribute('href') || '');
        const { uuids } = parseClubLinks(hrefs.join('\n'));
        if (!uuids.length) return;
        e.preventDefault();
        setText(t => [t.trim(), ...uuids.map(u => myRotaryUrl(u) || '')].filter(Boolean).join('\n'));
    };

    useEffect(() => {
        alive.current = true;
        if (initialLinks.length) readLinks(parseClubLinks(initialLinks.join(' ')).uuids, false);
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
    const unread = items.filter(i => !i.result && i.link);
    const done = items.filter(i => i.saved).length;
    const saving = busy === 'Guardando…';
    const reading = /^(Leyendo|Importando) \d/.test(busy);
    const have = parsed.uuids.length - fresh.length;

    return (
        <section aria-label="Agregar clubes" className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h3 className="text-base font-bold text-gray-900">Agregar clubes</h3>
                    <p className="text-sm text-gray-600">Pega todos los enlaces de My Rotary que quieras, de una sola vez.</p>
                </div>
                <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 text-gray-500 hover:text-gray-800"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3">
                {savedLists.length > 0 && (
                    <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3 space-y-2">
                        <p className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                            <Bookmark className="w-3.5 h-3.5 text-rotary-blue" />
                            Listados guardados de My Rotary — haz clic en una ciudad para cargar todos sus enlaces
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {savedLists.map(run => {
                                const title = run.label || [run.city, run.country].filter(Boolean).join(', ') || 'Búsqueda My Rotary';
                                const isActive = activeListId === run.id;
                                const isLoading = loadingListId === run.id;
                                return (
                                    <button
                                        key={run.id}
                                        type="button"
                                        disabled={!!busy || !!loadingListId}
                                        onClick={() => loadSavedList(run)}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-colors disabled:opacity-50 ${
                                            isActive
                                                ? 'bg-rotary-blue text-white border-rotary-blue shadow-sm'
                                                : run.saved
                                                    ? 'bg-white text-rotary-blue border-sky-300 hover:bg-sky-100'
                                                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                                        }`}
                                        title={`Cargar los ${run.uniqueLinks} enlaces encontrados (${run.pagesProcessed} ${run.pagesProcessed === 1 ? 'página' : 'páginas'})`}
                                    >
                                        {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : run.saved ? <Bookmark className="w-3.5 h-3.5 fill-current" /> : <Globe className="w-3.5 h-3.5" />}
                                        <span>{title}</span>
                                        <span className={`px-1.5 py-0.5 rounded-full text-[11px] ${isActive ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'}`}>
                                            {run.uniqueLinks}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
                <textarea aria-label="Enlaces de My Rotary" rows={Math.min(12, Math.max(5, text.split('\n').length + 1))} value={text} onPaste={onPaste} onChange={e => { setText(e.target.value); setActiveListId(null); }} placeholder={'https://my.rotary.org/es/domui/club/…/details\nhttps://my.rotary.org/es/domui/club/…/details'}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-rotary-blue outline-none" />
                {text.trim() && (
                    <p role="status" className="text-sm text-gray-600">
                        {parsed.uuids.length ? plural(parsed.uuids.length, 'club detectado', 'clubes detectados') : 'Ningún enlace de ficha detectado: debe ser my.rotary.org/…/club/…/details'}
                        {have > 0 && ` · ${have} ya ${have === 1 ? 'está' : 'están'} en tu lista`}
                        {parsed.uuids.length > 0 && parsed.ignored.length > 0 && ` · ${plural(parsed.ignored.length, 'texto no es un enlace y se omite', 'textos no son enlaces y se omiten')}`}
                    </p>
                )}
                <div className="flex flex-wrap items-center gap-3">
                    <button type="button" disabled={!fresh.length || !!busy} onClick={() => start(true)} className="inline-flex items-center gap-2 bg-rotary-blue text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-sky-800 disabled:opacity-50">
                        <Link2 className="w-4 h-4" /> {fresh.length ? `Importar ${plural(fresh.length, 'club', 'clubes')}` : 'Importar clubes'}
                    </button>
                    <button type="button" disabled={!parsed.uuids.length || !!busy} onClick={() => start(false)} className="px-4 py-2 rounded-lg font-bold text-sm border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">Revisar antes de guardar</button>
                    <label className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg font-bold text-sm border border-gray-300 text-gray-700 hover:bg-gray-50 cursor-pointer focus-within:ring-2 focus-within:ring-rotary-blue ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
                        <ImageUp className="w-4 h-4" /> Subir captura
                        <input type="file" accept="image/png,image/jpeg,image/webp" multiple className="sr-only" onChange={e => { readFiles(e.target.files); e.target.value = ''; }} />
                    </label>
                    {busy && <span role="status" className="text-sm text-gray-600 inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {busy}</span>}
                    {reading && <button type="button" onClick={() => { stop.current = true; }} className="text-sm font-bold text-rotary-blue">Detener</button>}
                </div>
            </div>

            {items.length > 1 && (
                <p className="text-sm font-bold text-gray-900">
                    {[plural(done, 'guardado', 'guardados'), pending.length && !reading ? `${pending.length} por revisar` : '', unread.length ? `${unread.length} sin leer` : ''].filter(Boolean).join(' · ')}
                </p>
            )}
            {items.length > 0 && (
                <ul className="max-h-[32rem] overflow-y-auto divide-y divide-gray-100 border border-gray-200 rounded-lg">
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
            <div className="flex flex-wrap gap-3 empty:hidden">
            {pending.length > 0 && !reading && (
                <button type="button" disabled={!!busy} onClick={() => save(pending)} className="inline-flex items-center gap-2 bg-rotary-blue text-white px-5 py-2 rounded-lg font-bold text-sm hover:bg-sky-800 disabled:opacity-50">
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />} Guardar {plural(pending.length, 'club', 'clubes')}
                </button>
            )}
            {unread.length > 0 && !busy && (
                <button type="button" onClick={() => readLinks(unread.map(i => i.key), true)} className="px-4 py-2 rounded-lg font-bold text-sm border border-gray-300 text-gray-700 hover:bg-gray-50">Reintentar {plural(unread.length, 'club', 'clubes')}</button>
            )}
            </div>
        </section>
    );
}
