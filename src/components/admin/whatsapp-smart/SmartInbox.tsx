import { useCallback, useEffect, useState } from 'react';
import { Search, Loader2, Send, Bot, UserRound, Hand, Pause, Play, CheckCircle2, StickyNote, Tag, UserCheck, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useSmartApi, fmtDateTime } from './smartApi';

const STATES: Record<string, string> = {
    nuevo: 'Nuevo', en_atencion: 'En atención', pendiente_respuesta: 'Pendiente de respuesta',
    seguimiento: 'Seguimiento', resuelto: 'Resuelto', cerrado: 'Cerrado',
};

/**
 * La bandeja de conversaciones de las líneas del CLUB (v4.1410).
 *
 * Una persona del equipo puede intervenir en cualquier momento: al responder,
 * el asistente se pausa con ese contacto el tiempo configurado en la línea,
 * para que no haya dos respuestas contradictorias.
 */
export default function SmartInbox({ initialConnectionId = '' }: { initialConnectionId?: string }) {
    const { call } = useSmartApi();
    const [list, setList] = useState<any[] | null>(null);
    const [lines, setLines] = useState<any[]>([]);
    const [filters, setFilters] = useState({ connectionId: initialConnectionId, state: 'open', q: '', mine: false, human: false });
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [detail, setDetail] = useState<any | null>(null);
    const [reply, setReply] = useState('');
    const [note, setNote] = useState('');
    const [tag, setTag] = useState('');
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        const qs = new URLSearchParams();
        if (filters.connectionId) qs.set('connectionId', filters.connectionId);
        if (filters.state) qs.set('state', filters.state);
        if (filters.q.trim()) qs.set('q', filters.q.trim());
        if (filters.mine) qs.set('mine', '1');
        if (filters.human) qs.set('human', '1');
        try {
            const r = await call<any>('GET', `/conversations?${qs}`);
            setList(r.conversations);
            setLines(r.lines);
        } catch (e: any) { toast.error(e.message); setList([]); }
    }, [call, filters]);

    const open = useCallback(async (id: string) => {
        setSelectedId(id);
        try { setDetail(await call<any>('GET', `/conversations/${id}`)); } catch (e: any) { toast.error(e.message); }
    }, [call]);

    useEffect(() => { load(); }, [load]);

    const act = async (action: string, body: any = {}, okMsg?: string) => {
        if (!selectedId) return;
        setBusy(true);
        try {
            await call('POST', `/conversations/${selectedId}/${action}`, body);
            if (okMsg) toast.success(okMsg);
            await open(selectedId);
            load();
        } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
    };

    const send = async () => {
        if (!reply.trim()) return;
        setBusy(true);
        try {
            const r = await call<any>('POST', `/conversations/${selectedId}/reply`, { text: reply });
            setReply('');
            toast.success(r.pausedMinutes ? `Enviado. El asistente queda en pausa ${r.pausedMinutes} min con este contacto.` : 'Enviado.');
            await open(selectedId!);
            load();
        } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
    };

    const paused = detail?.autoReplyPausedUntil && new Date(detail.autoReplyPausedUntil) > new Date();

    return (
        <div className="grid min-h-[600px] gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
            <div className="flex flex-col rounded-2xl border border-gray-200 bg-white">
                <div className="space-y-2 border-b border-gray-100 p-3">
                    <div className="flex items-center gap-2 rounded-xl border border-gray-200 px-2">
                        <Search className="w-4 h-4 text-gray-400" />
                        <input value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Buscar por nombre o número" className="min-w-0 flex-1 py-2 text-sm focus:outline-none" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        <select value={filters.connectionId} onChange={(e) => setFilters({ ...filters, connectionId: e.target.value })} className="rounded-lg border border-gray-200 px-2 py-1.5 text-xs">
                            <option value="">Todas las líneas</option>
                            {lines.map((l) => <option key={l.id} value={l.id}>{l.displayName}{l.entityName ? ` · ${l.entityName}` : ''}</option>)}
                        </select>
                        <select value={filters.state} onChange={(e) => setFilters({ ...filters, state: e.target.value })} className="rounded-lg border border-gray-200 px-2 py-1.5 text-xs">
                            <option value="open">Abiertas</option>
                            <option value="">Todas</option>
                            {Object.entries(STATES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                        <label className="flex items-center gap-1"><input type="checkbox" checked={filters.mine} onChange={(e) => setFilters({ ...filters, mine: e.target.checked })} /> Mías</label>
                        <label className="flex items-center gap-1"><input type="checkbox" checked={filters.human} onChange={(e) => setFilters({ ...filters, human: e.target.checked })} /> Piden a una persona</label>
                        <button onClick={load} className="ml-auto inline-flex items-center gap-1 text-gray-500 hover:text-gray-800"><RefreshCw className="w-3.5 h-3.5" /> Actualizar</button>
                    </div>
                </div>
                <ul className="flex-1 divide-y divide-gray-100 overflow-y-auto">
                    {!list && <li className="flex items-center gap-2 p-4 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</li>}
                    {list && list.length === 0 && <li className="p-4 text-sm text-gray-500">Sin conversaciones con estos filtros.</li>}
                    {list?.map((c) => (
                        <li key={c.id}>
                            <button onClick={() => open(c.id)} className={`w-full px-4 py-3 text-left hover:bg-gray-50 ${selectedId === c.id ? 'bg-emerald-50' : ''}`}>
                                <div className="flex items-center justify-between gap-2">
                                    <p className="truncate text-sm font-semibold text-gray-900">{c.contactName || c.phone}</p>
                                    <span className="shrink-0 text-[11px] text-gray-400">{fmtDateTime(c.lastMessageAt || c.lastInboundAt)}</span>
                                </div>
                                <p className="truncate text-xs text-gray-500">{c.lastMessage || '—'}</p>
                                <div className="mt-1 flex flex-wrap items-center gap-1">
                                    <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600">{STATES[c.state] || c.state}</span>
                                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">{c.lineName}</span>
                                    {c.escalatedAt && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">pide persona</span>}
                                    {c.assigneeName && <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">{c.assigneeName}</span>}
                                </div>
                            </button>
                        </li>
                    ))}
                </ul>
            </div>

            <div className="flex min-h-[600px] flex-col rounded-2xl border border-gray-200 bg-white">
                {!detail ? (
                    <div className="flex flex-1 items-center justify-center p-6 text-sm text-gray-400">Selecciona una conversación.</div>
                ) : (
                    <>
                        <div className="flex flex-col gap-2 border-b border-gray-100 p-4 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                                <p className="font-bold text-gray-900">{detail.contactName || detail.phone}</p>
                                <p className="text-xs text-gray-500">{detail.phone} · {detail.lineName} · {STATES[detail.state] || detail.state}</p>
                                <p className={`mt-1 text-xs font-semibold ${paused ? 'text-amber-700' : 'text-emerald-700'}`}>Asistente {paused ? `en pausa hasta ${fmtDateTime(detail.autoReplyPausedUntil)}` : 'activo para este contacto'}</p>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                <button disabled={busy} onClick={() => act('take', {}, 'Conversación tomada.')} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-gray-50"><UserCheck className="w-3.5 h-3.5" /> Tomar</button>
                                {paused
                                    ? <button disabled={busy} onClick={() => act('resume-assistant', {}, 'Asistente reactivado.')} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-gray-50"><Play className="w-3.5 h-3.5" /> Reactivar asistente</button>
                                    : <button disabled={busy} onClick={() => act('pause-assistant', { minutes: 240 }, 'Asistente en pausa 4 h para este contacto.')} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-gray-50"><Pause className="w-3.5 h-3.5" /> Pausar asistente</button>}
                                <button disabled={busy} onClick={() => act('request-human', {}, 'Marcada para atención humana.')} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-gray-50"><Hand className="w-3.5 h-3.5" /> Solicitar persona</button>
                                <button disabled={busy} onClick={() => act('state', { state: 'resuelto' }, 'Marcada como resuelta.')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" /> Resuelta</button>
                            </div>
                        </div>
                        {detail.assignable?.length > 0 && (
                            <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-2 text-xs">
                                <span className="font-semibold text-gray-600">Responsable:</span>
                                <select value={detail.assignedTo || ''} onChange={(e) => act('assign', { userId: e.target.value || null }, 'Responsable actualizado.')} className="rounded-lg border border-gray-200 px-2 py-1">
                                    <option value="">— Sin asignar —</option>
                                    {detail.assignable.map((u: any) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
                                </select>
                            </div>
                        )}
                        <div className="flex-1 space-y-2 overflow-y-auto bg-gray-50 p-4">
                            {detail.messages.length === 0 && <p className="text-center text-sm text-gray-400">Sin mensajes registrados por esta línea.</p>}
                            {detail.messages.map((m: any) => (
                                <div key={m.id} className={`flex ${m.direction === 'outgoing' ? 'justify-end' : 'justify-start'}`}>
                                    <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-sm ${m.direction === 'outgoing' ? (m.byAssistant ? 'bg-emerald-100 text-emerald-950' : 'bg-sky-100 text-sky-950') : 'bg-white text-gray-800'}`}>
                                        {m.direction === 'outgoing' && <p className="mb-0.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide opacity-70">{m.byAssistant ? <><Bot className="w-3 h-3" /> Asistente IA</> : <><UserRound className="w-3 h-3" /> Equipo</>}</p>}
                                        <p className="whitespace-pre-wrap">{m.bodyText}</p>
                                        <p className="mt-0.5 text-right text-[10px] opacity-60">{fmtDateTime(m.createdAt)}{m.direction === 'outgoing' && m.status ? ` · ${m.status}` : ''}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="space-y-2 border-t border-gray-100 p-3">
                            <div className="flex gap-2">
                                <textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Responder como persona del equipo (el asistente se pausará con este contacto)…" className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm focus:border-emerald-400 focus:outline-none" />
                                <button onClick={send} disabled={busy || !reply.trim()} className="rounded-xl bg-emerald-600 px-4 text-white disabled:opacity-40" aria-label="Enviar"><Send className="w-4 h-4" /></button>
                            </div>
                            <div className="grid gap-2 sm:grid-cols-2">
                                <div className="flex gap-1">
                                    <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota interna" className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2 py-1.5 text-xs" />
                                    <button disabled={!note.trim() || busy} onClick={() => { act('notes', { body: note }, 'Nota guardada.'); setNote(''); }} className="rounded-lg border border-gray-200 px-2 text-gray-600 disabled:opacity-40" aria-label="Guardar nota"><StickyNote className="w-3.5 h-3.5" /></button>
                                </div>
                                <div className="flex gap-1">
                                    <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder={`Etiqueta${detail.tags?.length ? ` (${detail.tags.join(', ')})` : ''}`} className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2 py-1.5 text-xs" />
                                    <button disabled={!tag.trim() || busy} onClick={() => { act('tags', { add: [tag.trim()] }, 'Etiqueta agregada.'); setTag(''); }} className="rounded-lg border border-gray-200 px-2 text-gray-600 disabled:opacity-40" aria-label="Agregar etiqueta"><Tag className="w-3.5 h-3.5" /></button>
                                </div>
                            </div>
                            {detail.notes?.length > 0 && (
                                <ul className="max-h-28 space-y-1 overflow-y-auto text-xs text-gray-600">
                                    {detail.notes.map((n: any) => <li key={n.id} className="rounded-lg bg-yellow-50 px-2 py-1"><b>{n.authorName || '—'}</b>: {n.body}</li>)}
                                </ul>
                            )}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
