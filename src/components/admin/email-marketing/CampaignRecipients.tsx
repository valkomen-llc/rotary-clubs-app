import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Link2, Loader2, MailOpen, MousePointerClick, RefreshCw, Search, Send, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { downloadCsv, toCsv } from '../../../lib/contactImport';
import { linkLabel } from '../../../lib/emailLinkLabel';
import LinkRepair from './LinkRepair';
import { ago, call, messageOf, n } from './contacts/api';

// v4.1474 — Quién recibió la campaña, quién la abrió, quién hizo clic y en qué
// enlace. «Entregado» sólo si el proveedor lo confirmó; lo demás es «Enviado».
export type RecipientFilter = 'all' | 'opened' | 'not_opened' | 'clicked' | 'failed' | 'pending';
type State = 'sent' | 'delivered' | 'opened' | 'clicked' | 'failed' | 'bounced' | 'complained' | 'cancelled' | 'pending';
interface Recipient {
    id: string; email: string; name: string | null; state: State; sentAt: string | null; openedAt: string | null; clickedAt: string | null;
    openCount: number; clickCount: number; device: string | null; error: string | null; optedOut: boolean | null; links: { url: string | null; clicks: number }[];
}
interface PageData {
    recipients: Recipient[]; total: number; page: number; pageSize: number;
    counts: Record<RecipientFilter, number> & { delivered: number; unconfirmed: number };
    links: { url: string; clicks: number; people: number }[];
}
interface Detail { recipient: Recipient; events: { kind: 'open' | 'click'; url: string | null; device: string | null; at: string }[]; undetailed: { opens: number; clicks: number } }
interface Check { available: boolean; reason?: string; checked?: number; updated?: number }

const STATES: Record<State, { label: string; cls: string }> = {
    clicked: { label: 'Hizo clic', cls: 'bg-amber-50 text-amber-800' },
    opened: { label: 'Abierto', cls: 'bg-indigo-50 text-indigo-700' },
    delivered: { label: 'Entregado', cls: 'bg-emerald-50 text-emerald-700' },
    sent: { label: 'Enviado', cls: 'bg-sky-50 text-sky-700' },
    bounced: { label: 'Rebotado', cls: 'bg-rose-50 text-rose-700' },
    failed: { label: 'Fallido', cls: 'bg-rose-50 text-rose-700' },
    complained: { label: 'Marcado como spam', cls: 'bg-rose-50 text-rose-700' },
    cancelled: { label: 'No se envió', cls: 'bg-gray-100 text-gray-600' },
    pending: { label: 'En cola', cls: 'bg-gray-100 text-gray-600' },
};
const FILTERS: { key: RecipientFilter; label: string }[] = [
    { key: 'all', label: 'Todos' }, { key: 'opened', label: 'Abrieron' }, { key: 'clicked', label: 'Hicieron clic' },
    { key: 'not_opened', label: 'Sin abrir' }, { key: 'failed', label: 'No lo recibieron' }, { key: 'pending', label: 'En cola' },
];
const DEVICES: Record<string, string> = { mobile: 'móvil', desktop: 'computador', tablet: 'tableta' };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const plural = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;

const CampaignRecipients: React.FC<{ campaignId: string; campaignName: string; initialFilter?: RecipientFilter; unmeasured?: boolean; onClose: () => void; onRepaired?: () => void }> = ({ campaignId, campaignName, initialFilter = 'all', unmeasured, onClose, onRepaired }) => {
    const [filter, setFilter] = useState<RecipientFilter>(initialFilter);
    const [link, setLink] = useState('');
    const [search, setSearch] = useState('');
    const [q, setQ] = useState('');
    const [page, setPage] = useState(1);
    const [data, setData] = useState<PageData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [checking, setChecking] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [exporting, setExporting] = useState(false);
    const [detail, setDetail] = useState<Detail | null>(null);
    const [detailLoading, setDetailLoading] = useState<string | null>(null);
    const latest = useRef(0);

    const query = `filter=${filter}&q=${encodeURIComponent(q)}&link=${encodeURIComponent(link)}`;
    const load = useCallback(async () => {
        const turn = ++latest.current;
        setLoading(true); setError(null);
        try {
            const d = await call<PageData>(`/${campaignId}/recipients?${query}&page=${page}`);
            if (turn === latest.current) setData(d);
        } catch (e) {
            if (turn === latest.current) setError(messageOf(e));
        } finally {
            if (turn === latest.current) setLoading(false);
        }
    }, [campaignId, query, page]);
    useEffect(() => { load(); }, [load]);
    useEffect(() => {
        const t = window.setTimeout(() => { setQ(search.trim()); setPage(1); }, 350);
        return () => window.clearTimeout(t);
    }, [search]);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (detail) setDetail(null); else onClose(); } };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, detail]);

    const pick = (f: RecipientFilter) => { setFilter(f); setPage(1); };
    const pickLink = (url: string) => { setLink(url); setFilter('all'); setPage(1); };

    // Sólo consulta al proveedor: no envía nada.
    const verify = async () => {
        setChecking(true); setNotice(null);
        try {
            const r = await call<Check>(`/${campaignId}/verify-delivery`, 'POST');
            setNotice(r.available ? `Se consultaron ${plural(r.checked || 0, 'correo', 'correos')} y el proveedor informó el resultado de ${n(r.updated || 0)}.` : `No se pudo comprobar la entrega. ${r.reason || ''}`);
            if (r.available) await load();
        } catch (e) { setNotice(`No se pudo comprobar la entrega. ${messageOf(e)}`); } finally { setChecking(false); }
    };

    const exportCsv = async () => {
        setExporting(true);
        try {
            const { recipients } = await call<{ recipients: Recipient[] }>(`/${campaignId}/recipients/export?${query}`);
            downloadCsv(`destinatarios-${campaignName.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 50)}.csv`, toCsv(
                ['Nombre', 'Correo', 'Estado', 'Enviado', 'Aperturas', 'Primera apertura', 'Clics', 'Primer clic', 'Enlaces pulsados', 'Motivo del fallo'],
                recipients.map((r) => [r.name || '', r.email, STATES[r.state].label, when(r.sentAt), r.openCount, when(r.openedAt), r.clickCount, when(r.clickedAt),
                    r.links.map((l) => `${l.url || 'sin identificar'} (${l.clicks})`).join(' | '), r.error || ''])));
        } catch (e) { toast.error(messageOf(e)); } finally { setExporting(false); }
    };

    const openDetail = async (id: string) => {
        setDetailLoading(id);
        try { setDetail(await call<Detail>(`/${campaignId}/recipients/${id}`)); } catch (e) { toast.error(messageOf(e)); } finally { setDetailLoading(null); }
    };

    const counts = data?.counts;
    const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
    const shown = FILTERS.filter((f) => f.key !== 'pending' || !!counts?.pending || filter === 'pending');

    // En el <body>: la franja superior del panel tapaba el título y la «×».
    return createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-2 sm:p-4 bg-black/50" role="dialog" aria-modal="true" aria-label="Destinatarios de la campaña">
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-7xl h-[94vh] overflow-hidden flex flex-col">
                <div className="px-4 sm:px-6 py-4 border-b border-gray-100 flex justify-between items-center gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                        {detail
                            ? <button type="button" onClick={() => setDetail(null)} aria-label="Volver a la lista" className="p-1 text-gray-500 hover:text-gray-800"><ArrowLeft className="w-5 h-5" /></button>
                            : <Users className="w-5 h-5 text-rotary-blue shrink-0" />}
                        <div className="min-w-0">
                            <h2 className="text-lg font-bold text-gray-800 truncate">{detail ? (detail.recipient.name || detail.recipient.email) : 'Destinatarios'}</h2>
                            <p className="text-xs text-gray-500 truncate">{campaignName}</p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Cerrar" className="text-gray-400 hover:text-gray-700"><X className="w-6 h-6" /></button>
                </div>

                {detail ? (
                    <div className="p-4 sm:p-6 overflow-y-auto flex-1">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-600">
                            <span className="font-medium text-gray-800 break-all">{detail.recipient.email}</span>
                            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${STATES[detail.recipient.state].cls}`}>{STATES[detail.recipient.state].label}</span>
                            <span>{plural(detail.recipient.openCount, 'apertura', 'aperturas')}</span>
                            <span>{plural(detail.recipient.clickCount, 'clic', 'clics')}</span>
                            {detail.recipient.optedOut && <span className="text-rose-700">Canceló la suscripción después de este correo</span>}
                        </div>
                        {detail.recipient.error && <p className="mt-3 text-sm text-rose-700">{detail.recipient.error}</p>}
                        {detail.recipient.links.length > 0 && (
                            <div className="mt-6">
                                <h3 className="font-bold text-gray-800 text-sm mb-2">Enlaces que pulsó</h3>
                                <ul className="divide-y divide-gray-100 border border-gray-100 rounded-xl">
                                    {detail.recipient.links.map((l) => (
                                        <li key={l.url || '-'} className="px-3 py-2 flex items-start justify-between gap-4 text-sm">
                                            {l.url && !/\/api\/public\//.test(l.url) ? <a href={l.url} target="_blank" rel="noreferrer" className="text-rotary-blue break-all hover:underline">{linkLabel(l.url)}</a> : <span className="text-gray-700">{linkLabel(l.url)}</span>}
                                            <span className="font-bold text-gray-700 shrink-0">{plural(l.clicks, 'clic', 'clics')}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                        <h3 className="font-bold text-gray-800 text-sm mt-6 mb-2">Actividad</h3>
                        <ul className="space-y-3 text-sm">
                            {detail.recipient.sentAt && <li className="flex gap-3"><Send className="w-4 h-4 mt-0.5 text-sky-600 shrink-0" /><span className="text-gray-700">Se envió el correo<span className="block text-xs text-gray-500">{when(detail.recipient.sentAt)}</span></span></li>}
                            {detail.events.map((e, i) => (
                                <li key={i} className="flex gap-3">
                                    {e.kind === 'click' ? <MousePointerClick className="w-4 h-4 mt-0.5 text-amber-600 shrink-0" /> : <MailOpen className="w-4 h-4 mt-0.5 text-indigo-600 shrink-0" />}
                                    <span className="text-gray-700 min-w-0">
                                        {e.kind === 'click' ? <>Hizo clic en <strong className="break-all">{linkLabel(e.url)}</strong></> : 'Abrió el correo'}
                                        <span className="block text-xs text-gray-500">{when(e.at)}{e.device && DEVICES[e.device] ? ` · desde ${DEVICES[e.device]}` : ''}</span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                        {!detail.events.length && !detail.undetailed.opens && !detail.undetailed.clicks && <p className="text-sm text-gray-500 mt-3">Sin aperturas ni clics registrados.</p>}
                        {(detail.undetailed.opens > 0 || detail.undetailed.clicks > 0) && (
                            <p className="mt-4 text-sm text-gray-600">
                                Además: {[detail.undetailed.opens > 0 && plural(detail.undetailed.opens, 'apertura', 'aperturas'), detail.undetailed.clicks > 0 && plural(detail.undetailed.clicks, 'clic', 'clics')].filter(Boolean).join(' y ')} sin detalle
                                {detail.recipient.openedAt && ` (primera apertura: ${when(detail.recipient.openedAt)})`}.
                            </p>
                        )}
                    </div>
                ) : (
                    <>
                        <div className="px-4 sm:px-6 pt-4 pb-3 space-y-3 border-b border-gray-100">
                            <div className="flex flex-wrap items-center gap-2">
                                {shown.map((f) => (
                                    <button key={f.key} type="button" onClick={() => pick(f.key)} aria-pressed={filter === f.key}
                                        className={`px-3 py-1.5 rounded-lg text-sm font-bold border ${filter === f.key ? 'bg-rotary-blue text-white border-rotary-blue' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}>
                                        {f.label} {counts && <span className={filter === f.key ? 'text-white/80' : 'text-gray-400'}>{n(counts[f.key])}</span>}
                                    </button>
                                ))}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <div className="relative flex-1 min-w-[200px]">
                                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre o correo" aria-label="Buscar destinatario" className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-rotary-blue outline-none" />
                                </div>
                                {!!data?.links.length && (
                                    <select value={link} onChange={(e) => pickLink(e.target.value)} aria-label="Filtrar por enlace pulsado" className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white max-w-full sm:max-w-xs">
                                        <option value="">Todos los enlaces</option>
                                        {data.links.map((l) => <option key={l.url} value={l.url}>{linkLabel(l.url).slice(0, 60)} ({plural(l.people, 'persona', 'personas')})</option>)}
                                    </select>
                                )}
                                <button type="button" onClick={load} disabled={loading} title="Actualizar" aria-label="Actualizar" className="p-2 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 disabled:opacity-50"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
                                <button type="button" onClick={exportCsv} disabled={exporting || !data?.total} className="inline-flex items-center gap-2 px-3 py-2 border border-gray-200 rounded-lg text-sm font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                                    {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Exportar
                                </button>
                            </div>
                            {counts && counts.unconfirmed + counts.delivered > 0 && !unmeasured && (
                                <p className="text-sm text-gray-600">
                                    {counts.unconfirmed > 0
                                        ? <>Entrega confirmada por el proveedor: {n(counts.delivered)}. Sin confirmar: {n(counts.unconfirmed)}. <button type="button" onClick={verify} disabled={checking} className="font-bold text-rotary-blue hover:underline disabled:opacity-60">{checking ? 'Comprobando…' : 'Comprobar entrega'}</button></>
                                        : <>El proveedor confirmó la entrega de {plural(counts.delivered, 'correo', 'correos')}.</>}
                                </p>
                            )}
                            {unmeasured && <p className="text-sm text-gray-600">Este envío salió sin seguimiento: no se sabe quién lo abrió.</p>}
                            <LinkRepair campaignId={campaignId} onDone={() => { onRepaired?.(); onClose(); }} />
                            {notice && <p role="status" className="text-sm text-gray-700">{notice}</p>}
                        </div>

                        <div className="flex-1 overflow-auto">
                            {error ? (
                                <div className="p-10 text-center text-sm text-gray-600">{error} <button type="button" onClick={load} className="font-bold text-rotary-blue">Reintentar</button></div>
                            ) : !data ? (
                                <div className="p-16 text-center text-gray-500"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></div>
                            ) : !data.recipients.length ? (
                                <p className="p-16 text-center text-sm text-gray-500">{q || link ? 'Nadie coincide con esta búsqueda.' : filter === 'clicked' ? 'Nadie ha hecho clic todavía.' : filter === 'opened' ? 'Nadie ha abierto el correo todavía.' : 'No hay destinatarios en este grupo.'}</p>
                            ) : (
                                <table className={`w-full text-left text-sm ${loading ? 'opacity-60' : ''}`}>
                                    <thead className="sticky top-0 bg-gray-50 text-gray-600">
                                        <tr>
                                            <th className="px-4 sm:px-6 py-3 font-bold">Destinatario</th>
                                            <th className="px-4 py-3 font-bold">Aperturas</th>
                                            <th className="px-4 py-3 font-bold">Clics</th>
                                            <th className="px-4 py-3 font-bold hidden md:table-cell">Dónde hizo clic</th>
                                            <th className="px-4 py-3 font-bold hidden lg:table-cell">Fecha de envío</th>
                                            <th className="px-4 sm:px-6 py-3 font-bold">Estado</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {data.recipients.map((r) => (
                                            <tr key={r.id} className="hover:bg-gray-50 align-top">
                                                <td className="px-4 sm:px-6 py-3">
                                                    <button type="button" onClick={() => openDetail(r.id)} className="text-left group">
                                                        <span className="font-medium text-gray-800 group-hover:text-rotary-blue group-hover:underline break-words">{r.name || r.email}</span>
                                                        {detailLoading === r.id && <Loader2 className="inline w-3.5 h-3.5 ml-2 animate-spin text-gray-400" />}
                                                        {r.name && <span className="block text-xs text-gray-500 break-all">{r.email}</span>}
                                                    </button>
                                                </td>
                                                <td className="px-4 py-3 whitespace-nowrap">
                                                    {r.openedAt ? <span className="inline-flex items-center gap-1.5 text-indigo-700 font-bold" title={when(r.openedAt)}><MailOpen className="w-4 h-4" /> {n(Math.max(1, r.openCount))}<span className="hidden sm:inline font-normal text-xs text-gray-500">{ago(r.openedAt)}</span></span> : <span className="text-gray-300">—</span>}
                                                </td>
                                                <td className="px-4 py-3 whitespace-nowrap">
                                                    {r.clickCount > 0 ? <span className="inline-flex items-center gap-1.5 text-amber-700 font-bold" title={when(r.clickedAt)}><MousePointerClick className="w-4 h-4" /> {n(r.clickCount)}</span> : <span className="text-gray-300">—</span>}
                                                </td>
                                                <td className="px-4 py-3 hidden md:table-cell max-w-xs">
                                                    {r.links.slice(0, 2).map((l) => <span key={l.url || '-'} className="flex items-center gap-1.5 text-gray-700" title={l.url || ''}><Link2 className="w-3.5 h-3.5 text-gray-400 shrink-0" /><span className="truncate">{linkLabel(l.url)}</span>{l.clicks > 1 && <span className="text-xs text-gray-500">×{l.clicks}</span>}</span>)}
                                                    {r.links.length > 2 && <button type="button" onClick={() => openDetail(r.id)} className="text-xs font-bold text-rotary-blue">y {r.links.length - 2} más</button>}
                                                    {r.clickCount > 0 && !r.links.length && <span className="text-xs text-gray-500">Enlace no registrado</span>}
                                                    {!r.clickCount && <span className="text-gray-300">—</span>}
                                                </td>
                                                <td className="px-4 py-3 text-gray-500 whitespace-nowrap hidden lg:table-cell">{when(r.sentAt) || '—'}</td>
                                                <td className="px-4 sm:px-6 py-3">
                                                    <span className={`inline-block whitespace-nowrap text-xs font-bold px-2 py-0.5 rounded-full ${STATES[r.state].cls}`}>{STATES[r.state].label}</span>
                                                    {r.error && <span className="block text-xs text-rose-700 mt-1 max-w-xs break-words">{r.error}</span>}
                                                    {r.optedOut && <span className="block text-xs text-gray-500 mt-1">Canceló la suscripción</span>}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>

                        {data && data.total > 0 && (
                            <div className="px-4 sm:px-6 py-3 border-t border-gray-100 flex items-center justify-between gap-3 text-sm text-gray-600">
                                <span>{plural(data.total, 'destinatario', 'destinatarios')}</span>
                                {pages > 1 && (
                                    <span className="flex items-center gap-2">
                                        <button type="button" onClick={() => setPage((p) => p - 1)} disabled={page <= 1 || loading} aria-label="Página anterior" className="p-1.5 border border-gray-200 rounded-lg disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
                                        Página {page} de {pages}
                                        <button type="button" onClick={() => setPage((p) => p + 1)} disabled={page >= pages || loading} aria-label="Página siguiente" className="p-1.5 border border-gray-200 rounded-lg disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
                                    </span>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>,
        document.body,
    );
};

export default CampaignRecipients;
