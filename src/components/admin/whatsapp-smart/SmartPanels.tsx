import { useCallback, useEffect, useState } from 'react';
import {
    Plus, QrCode, Settings2, Trash2, Loader2, Phone, Bot, BookOpen, Zap, MessageSquare, Users, Clock,
    Cpu, AlertTriangle, Radio, Hand, Play, Pause, ShieldCheck, Activity,
    Pencil, Link2, RefreshCw, Unplug, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useSmartApi, fmtDateTime, fmtMs, TONE_CLASSES } from './smartApi';
import type { SmartLine, SmartCatalog, LineMetrics } from './types';
import QuickQrModal from './QuickQrModal';
import LineEditModal from './LineEditModal';
import LineAvatar from './LineAvatar';

// ── Tarjeta de indicador ──────────────────────────────────────────────────

function Kpi({ icon: Icon, label, value, hint }: { icon: any; label: string; value: string | number; hint?: string }) {
    return (
        <div className="rounded-2xl border border-gray-200 bg-white p-4">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-500"><Icon className="w-3.5 h-3.5" /> {label}</p>
            <p className="mt-1 text-2xl font-bold text-gray-900">{value}</p>
            {hint && <p className="text-[11px] text-gray-400">{hint}</p>}
        </div>
    );
}

function lineStatus(line: SmartLine): { label: string; cls: string } {
    if (line.type === 'evolution_qr') {
        const s = line.session;
        return { label: s?.stateLabel || 'Pendiente de configuración', cls: TONE_CLASSES[s?.tone || 'gray'] };
    }
    if (line.lastVerifiedAt && line.status === 'active') return { label: 'Conectada', cls: TONE_CLASSES.green };
    if (line.status === 'error') return { label: 'Con error', cls: TONE_CLASSES.red };
    if (line.status === 'paused') return { label: 'Pausada', cls: TONE_CLASSES.gray };
    return { label: 'Pendiente de conexión', cls: TONE_CLASSES.amber };
}

// ── Resumen ───────────────────────────────────────────────────────────────

export function SmartOverview({ onOpenLine }: { onOpenLine: (id: string, step?: number) => void }) {
    const { call } = useSmartApi();
    const [data, setData] = useState<any | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [days, setDays] = useState(30);

    useEffect(() => {
        setData(null);
        call<any>('GET', `/overview?days=${days}`).then(setData).catch((e) => setError(e.message));
    }, [call, days]);

    if (error) return <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{error}</p>;
    if (!data) return <div className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Cargando resumen…</div>;
    const t = data.totals || {};
    return (
        <div className="space-y-6">
            <div className="flex items-center justify-end">
                <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm">
                    <option value={7}>Últimos 7 días</option><option value={30}>Últimos 30 días</option><option value={90}>Últimos 90 días</option>
                </select>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Kpi icon={Phone} label="Líneas registradas" value={data.counts.lines} hint={`de ${data.limits.maxConnections} del plan`} />
                <Kpi icon={Radio} label="Líneas conectadas" value={data.counts.connected} />
                <Kpi icon={Bot} label="Asistentes activos" value={data.counts.assistantsActive} hint={`de ${data.limits.maxAssistants} del plan`} />
                <Kpi icon={MessageSquare} label="Conversaciones recibidas" value={t.conversations ?? 0} />
                <Kpi icon={Zap} label="Atendidas por IA" value={t.aiReplies ?? 0} hint="respuestas del asistente" />
                <Kpi icon={Hand} label="Pendientes de atención humana" value={t.pendingHuman ?? 0} />
                <Kpi icon={Clock} label="Tiempo promedio de respuesta" value={fmtMs(t.avgReplyMs)} />
                <Kpi icon={Cpu} label="Consumo de IA" value={t.aiCostUsd != null ? `US$ ${Number(t.aiCostUsd).toFixed(2)}` : `${t.aiCalls ?? 0} llamadas`} hint={`${(t.aiTokens || 0).toLocaleString('es-CO')} tokens · hoy ${data.aiRepliesToday}/${data.limits.dailyAiReplies}`} />
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white">
                <h4 className="border-b border-gray-100 px-5 py-3 font-bold text-gray-900">Estado de las conexiones</h4>
                {data.lines.length === 0 && <p className="px-5 py-6 text-sm text-gray-500">Todavía no hay líneas. Crea la primera desde «Conexiones».</p>}
                <ul className="divide-y divide-gray-100">
                    {data.lines.map((l: SmartLine) => {
                        const st = lineStatus(l);
                        const m: LineMetrics | undefined = data.perLine[l.id];
                        return (
                            <li key={l.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                                <button onClick={() => onOpenLine(l.id)} className="min-w-0 text-left">
                                    <p className="truncate text-sm font-semibold text-gray-900">{l.displayName}</p>
                                    <p className="text-xs text-gray-500">{l.typeLabel} · {l.purposeLabel}{l.entityName ? ` · ${l.entityName}` : ''}</p>
                                </button>
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    {m && <span className="text-gray-500">{m.received} recibidos · {m.aiReplies} por IA</span>}
                                    <span className={`rounded-full border px-2 py-0.5 font-semibold ${st.cls}`}>{st.label}</span>
                                    <span className={`rounded-full border px-2 py-0.5 font-semibold ${l.agentConfig?.enabled ? TONE_CLASSES.green : TONE_CLASSES.gray}`}>{l.agentConfig?.enabled ? 'Asistente activo' : 'Asistente inactivo'}</span>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            </div>
        </div>
    );
}

// ── Conexiones (tarjetas) ─────────────────────────────────────────────────

interface ConnectionsProps {
    catalog: SmartCatalog;
    onOpenWizard: (id: string | null, step?: number) => void;
    onConfigureAssistant: (id: string) => void;
    onViewConversations: (id: string) => void;
}

/**
 * Las líneas del club (v4.1413). «Nueva conexión» ofrece dos caminos:
 * CÓDIGO QR (rápido: Conectar → Escanear → Listo, sin formularios) y
 * WhatsApp Business Platform (el asistente guiado de siempre). Todo lo demás
 * —asistente, conocimiento, asociación— se hace DESPUÉS, desde la tarjeta.
 */
export function SmartConnections({ catalog, onOpenWizard, onConfigureAssistant, onViewConversations }: ConnectionsProps) {
    const { call } = useSmartApi();
    const [lines, setLines] = useState<SmartLine[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [chooser, setChooser] = useState(false);
    const [qrModal, setQrModal] = useState<{ lineId: string | null } | null>(null);
    const [editing, setEditing] = useState<{ line: SmartLine; mode: 'edit' | 'associate' } | null>(null);

    const load = useCallback(() => {
        call<SmartLine[]>('GET', '/lines').then(setLines).catch((e) => setError(e.message));
    }, [call]);
    useEffect(() => { load(); }, [load]);

    const remove = async (l: SmartLine) => {
        if (!window.confirm(`¿Eliminar la conexión «${l.displayName}»? ${l.type === 'evolution_qr' ? 'Se cerrará la sesión de WhatsApp vinculada. ' : ''}El historial de mensajes y conversaciones se conserva.`)) return;
        try { await call('DELETE', `/lines/${l.id}`); toast.success('Conexión eliminada.'); load(); } catch (e: any) { toast.error(e.message); }
    };
    const disconnect = async (l: SmartLine) => {
        if (!window.confirm(`¿Desconectar «${l.displayName}»? Dejará de recibir y responder mensajes hasta que se vuelva a vincular. El historial se conserva.`)) return;
        try { await call('POST', `/lines/${l.id}/qr/logout`); toast.success('Línea desconectada.'); load(); } catch (e: any) { toast.error(e.message); }
    };

    if (error) return <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{error}</p>;
    if (!lines) return <div className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Cargando conexiones…</div>;
    const pendingPlaceholder = lines.find((l) => l.type === 'evolution_qr' && l.session?.state !== 'connected' && l.displayName === 'Nueva línea de WhatsApp');
    const atLimit = lines.length >= catalog.policy.maxConnections && !pendingPlaceholder;
    const qrOk = catalog.policy.qrAuthorized && catalog.evolutionConfigured;
    const canManage = !!catalog.permissions.manage_connections;
    const canDisconnect = catalog.permissions.disconnect_connections ?? canManage;
    const canDelete = catalog.permissions.delete_connections ?? canManage;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-bold text-gray-900">Mis conexiones</h3>
                {canManage && (
                    <button onClick={() => setChooser(true)} disabled={atLimit || catalog.policy.suspended} title={atLimit ? 'Se alcanzó el límite de líneas del plan' : undefined} className="inline-flex items-center gap-2 rounded-xl bg-[#17458f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#123a78] disabled:opacity-50">
                        <Plus className="w-4 h-4" /> Nueva conexión
                    </button>
                )}
            </div>
            {catalog.policy.suspended && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">El módulo está suspendido para esta organización. Las líneas no responden automáticamente; los mensajes siguen llegando a la bandeja.</p>}
            {lines.length === 0 && (
                <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
                    <MessageSquare className="mx-auto w-10 h-10 text-gray-300" />
                    <p className="mt-2 font-semibold text-gray-800">Aún no hay conexiones</p>
                    <p className="text-sm text-gray-500">Conecta el WhatsApp del club en segundos: escanea un código QR y listo. El asistente de IA se configura después, cuando quieras.</p>
                    {canManage && qrOk && (
                        <button onClick={() => setQrModal({ lineId: null })} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"><QrCode className="w-4 h-4" /> Conectar WhatsApp</button>
                    )}
                </div>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
                {lines.map((l) => {
                    const st = lineStatus(l);
                    const isQr = l.type === 'evolution_qr';
                    const linked = isQr ? l.session?.state === 'connected' : !!l.lastVerifiedAt;
                    const lastActivity = l.lastInboundAt || l.session?.lastSeenAt || null;
                    return (
                        <div key={l.id} className="rounded-2xl border border-gray-200 bg-white p-5">
                            <div className="flex items-start justify-between gap-3">
                                <div className="flex min-w-0 items-start gap-3">
                                    <LineAvatar line={l} size={48} />
                                    <div className="min-w-0">
                                        <p className="truncate font-bold text-gray-900">{l.displayName}</p>
                                        <p className="truncate text-sm text-gray-500">{l.session?.phone || l.phoneNumber || 'Número pendiente de vinculación'}</p>
                                        <p className="truncate text-xs text-gray-400">{l.entityName ? `${l.purposeLabel} · ${l.entityName}` : 'Sin asociar a proyecto, programa o evento'}</p>
                                    </div>
                                </div>
                                <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${st.cls}`}>{st.label}</span>
                            </div>
                            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-gray-100 pt-4 text-sm">
                                <div><dt className="text-gray-500">Tipo de conexión</dt><dd className="font-semibold text-gray-900">{isQr ? 'WhatsApp QR' : l.typeLabel}</dd></div>
                                <div><dt className="text-gray-500">Asistente IA</dt><dd className="truncate font-semibold text-gray-900">{l.agentConfig?.enabled ? `Activo · ${l.agentConfig.name}` : l.agentConfig?.systemPrompt ? 'Configurado, inactivo' : 'Sin configurar'}</dd></div>
                                <div><dt className="text-gray-500">Vinculada</dt><dd className="font-semibold text-gray-900">{fmtDateTime(isQr ? l.session?.connectedAt : l.lastVerifiedAt)}</dd></div>
                                <div><dt className="text-gray-500">Última actividad</dt><dd className="font-semibold text-gray-900">{fmtDateTime(lastActivity)}</dd></div>
                            </dl>
                            {l.lastError && !linked && <p className="mt-3 flex items-start gap-1.5 text-xs text-rose-600"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {l.lastError}</p>}
                            <div className="mt-4 grid gap-2 sm:grid-cols-2">
                                {linked ? (
                                    <button onClick={() => onConfigureAssistant(l.id)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"><Bot className="w-4 h-4" /> Configurar asistente IA</button>
                                ) : (
                                    <button onClick={() => (isQr ? setQrModal({ lineId: l.id }) : onOpenWizard(l.id, 2))} disabled={!canManage || (isQr && !qrOk)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                                        {isQr ? <QrCode className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />} {isQr ? 'Conectar WhatsApp' : 'Completar vinculación'}
                                    </button>
                                )}
                                <button onClick={() => onViewConversations(l.id)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 px-3 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-50"><MessageSquare className="w-4 h-4" /> Ver conversaciones</button>
                            </div>
                            {(canManage || canDisconnect || canDelete) && (
                                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold">
                                    {canManage && <button onClick={() => setEditing({ line: l, mode: 'edit' })} className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900"><Pencil className="w-3.5 h-3.5" /> Editar conexión</button>}
                                    {canManage && <button onClick={() => setEditing({ line: l, mode: 'associate' })} className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900"><Link2 className="w-3.5 h-3.5" /> Asociar</button>}
                                    {canManage && isQr && linked && <button onClick={() => setQrModal({ lineId: l.id })} className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900"><RefreshCw className="w-3.5 h-3.5" /> Reconectar</button>}
                                    {canDisconnect && isQr && linked && <button onClick={() => disconnect(l)} className="inline-flex items-center gap-1 text-rose-600 hover:underline"><Unplug className="w-3.5 h-3.5" /> Desconectar</button>}
                                    {canManage && !isQr && <button onClick={() => onOpenWizard(l.id, 2)} className="inline-flex items-center gap-1 text-gray-600 hover:text-gray-900"><Settings2 className="w-3.5 h-3.5" /> Credenciales</button>}
                                    {canDelete && <button onClick={() => remove(l)} className="inline-flex items-center gap-1 text-rose-600 hover:underline"><Trash2 className="w-3.5 h-3.5" /> Eliminar</button>}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {chooser && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
                    <div className="w-full max-w-lg rounded-3xl bg-white p-5 shadow-2xl">
                        <div className="mb-4 flex items-center justify-between">
                            <h3 className="font-bold text-gray-900">Nueva conexión</h3>
                            <button onClick={() => setChooser(false)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Cerrar"><X className="w-5 h-5" /></button>
                        </div>
                        <div className="space-y-3">
                            <button disabled={!qrOk} onClick={() => { setChooser(false); setQrModal({ lineId: null }); }} className="w-full rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-4 text-left disabled:cursor-not-allowed disabled:border-gray-200 disabled:bg-gray-50 disabled:opacity-60">
                                <span className="flex items-center gap-2 font-bold text-gray-900"><QrCode className="w-5 h-5 text-emerald-600" /> Conectar mediante código QR <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">RÁPIDO</span></span>
                                <span className="mt-1 block text-sm text-gray-600">Escanea un código con el WhatsApp de la línea, como en WhatsApp Web. Sin formularios: el nombre, el número y la foto se toman de WhatsApp.</span>
                                {!catalog.policy.qrAuthorized && <span className="mt-1 block text-xs font-semibold text-amber-700">No autorizada para esta organización: la habilita el superadministrador.</span>}
                                {catalog.policy.qrAuthorized && !catalog.evolutionConfigured && <span className="mt-1 block text-xs font-semibold text-amber-700">El servidor de vinculación no está configurado en la plataforma.</span>}
                            </button>
                            <button disabled={!catalog.policy.metaAllowed} onClick={() => { setChooser(false); onOpenWizard(null, 1); }} className="w-full rounded-2xl border border-gray-200 p-4 text-left hover:bg-gray-50 disabled:opacity-50">
                                <span className="flex items-center gap-2 font-bold text-gray-900"><ShieldCheck className="w-5 h-5 text-sky-700" /> Conectar mediante WhatsApp Business Platform</span>
                                <span className="mt-1 block text-sm text-gray-600">El canal oficial de Meta: requiere una cuenta de WhatsApp Business (WABA) y su token. Admite plantillas y campañas con consentimiento.</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {qrModal && (
                <QuickQrModal
                    lineId={qrModal.lineId}
                    qrTtlSeconds={catalog.qrTtlSeconds}
                    onClose={(changed) => { setQrModal(null); if (changed) load(); }}
                    onConfigureAssistant={(id) => { setQrModal(null); onConfigureAssistant(id); }}
                    onViewConversations={(id) => { setQrModal(null); onViewConversations(id); }}
                />
            )}
            {editing && (
                <LineEditModal line={editing.line} catalog={catalog} mode={editing.mode} onClose={(changed) => { setEditing(null); if (changed) load(); }} />
            )}
        </div>
    );
}

// ── Conversaciones que piden a una persona ────────────────────────────────

export function NeedsHumanList() {
    const { call } = useSmartApi();
    const [rows, setRows] = useState<any[] | null>(null);
    const load = useCallback(() => { call<any[]>('GET', '/conversations/needs-human').then(setRows).catch(() => setRows([])); }, [call]);
    useEffect(() => { load(); }, [load]);
    const act = async (contactId: string, action: 'pause' | 'resume') => {
        try {
            await call('POST', `/contacts/${contactId}/assistant`, { action, minutes: 240 });
            toast.success(action === 'pause' ? 'Asistente en pausa para este contacto (4 h).' : 'Asistente reactivado para este contacto.');
            load();
        } catch (e: any) { toast.error(e.message); }
    };
    if (!rows) return null;
    return (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/50">
            <h4 className="flex items-center gap-2 border-b border-amber-100 px-5 py-3 font-bold text-gray-900"><Hand className="w-4 h-4 text-amber-600" /> Piden atención humana ({rows.length})</h4>
            {rows.length === 0 && <p className="px-5 py-4 text-sm text-gray-500">Ninguna conversación pendiente de una persona.</p>}
            <ul className="divide-y divide-amber-100">
                {rows.map((r) => {
                    const paused = r.autoReplyPausedUntil && new Date(r.autoReplyPausedUntil) > new Date();
                    return (
                        <li key={r.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0 text-sm">
                                <p className="font-semibold text-gray-900">{r.contactName || r.phone}</p>
                                <p className="text-xs text-gray-500">{r.lineName || 'Línea'} · desde {fmtDateTime(r.escalatedAt)} · asistente {paused ? `en pausa hasta ${fmtDateTime(r.autoReplyPausedUntil)}` : 'activo'}</p>
                            </div>
                            <button onClick={() => act(r.contactId, paused ? 'resume' : 'pause')} className="inline-flex items-center gap-1.5 self-start rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                                {paused ? <><Play className="w-3.5 h-3.5" /> Reactivar asistente</> : <><Pause className="w-3.5 h-3.5" /> Pausar asistente</>}
                            </button>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

// ── Analíticas ────────────────────────────────────────────────────────────

export function SmartAnalytics() {
    const { call } = useSmartApi();
    const [days, setDays] = useState(30);
    const [data, setData] = useState<any | null>(null);
    useEffect(() => { setData(null); call<any>('GET', `/analytics?days=${days}`).then(setData).catch((e) => toast.error(e.message)); }, [call, days]);
    if (!data) return <div className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Cargando analíticas…</div>;
    const maxIntent = Math.max(1, ...data.intents.map((i: any) => i.n));
    const cols: [keyof LineMetrics, string][] = [
        ['received', 'Recibidos'], ['sent', 'Enviados'], ['contacts', 'Contactos únicos'], ['conversations', 'Conversaciones'],
        ['aiReplies', 'Respuestas IA'], ['otherReplies', 'Reglas'], ['escalated', 'Transferidas'], ['resolved', 'Resueltas'],
        ['failed', 'Fallidas'], ['avgReplyMs', 'T. respuesta'], ['aiTokens', 'Tokens'], ['aiCostUsd', 'Costo IA'],
    ];
    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-gray-500">Datos registrados por la plataforma; nada se estima. Los clics y conversiones de enlaces sólo aparecen donde hay medición habilitada.</p>
                <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm">
                    <option value={7}>7 días</option><option value={30}>30 días</option><option value={90}>90 días</option>
                </select>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                <table className="min-w-full text-sm">
                    <thead className="bg-gray-50 text-xs text-gray-500"><tr><th className="px-4 py-2 text-left">Línea</th>{cols.map(([, l]) => <th key={l} className="px-3 py-2 text-right whitespace-nowrap">{l}</th>)}</tr></thead>
                    <tbody className="divide-y divide-gray-100">
                        {data.lines.map((l: any) => {
                            const m = data.perLine[l.id] || {};
                            return (
                                <tr key={l.id}>
                                    <td className="px-4 py-2 font-semibold text-gray-900 whitespace-nowrap">{l.displayName}</td>
                                    {cols.map(([k]) => <td key={String(k)} className="px-3 py-2 text-right tabular-nums">{k === 'avgReplyMs' ? fmtMs(m[k]) : k === 'aiCostUsd' ? (m[k] != null ? `US$ ${Number(m[k]).toFixed(3)}` : '—') : (m[k] ?? 0).toLocaleString('es-CO')}</td>)}
                                </tr>
                            );
                        })}
                        {data.lines.length === 0 && <tr><td colSpan={cols.length + 1} className="px-4 py-6 text-center text-gray-500">Sin líneas todavía.</td></tr>}
                    </tbody>
                </table>
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white p-5">
                <h4 className="mb-1 flex items-center gap-2 font-bold text-gray-900"><Activity className="w-4 h-4 text-emerald-600" /> Qué pregunta la comunidad</h4>
                <p className="mb-4 text-xs text-gray-500">Clasificación por temas de los mensajes recibidos (inscripciones, tarifas, preventa, puntos de venta, logística…). Sin IA ni costo.</p>
                {data.intents.length === 0 && <p className="text-sm text-gray-500">Sin mensajes en el período.</p>}
                <div className="space-y-2">
                    {data.intents.map((i: any) => (
                        <div key={i.key} className="flex items-center gap-3 text-sm">
                            <span className="w-44 shrink-0 truncate text-gray-700">{i.label}</span>
                            <div className="h-3 flex-1 rounded-full bg-gray-100"><div className="h-3 rounded-full bg-emerald-500" style={{ width: `${(i.n / maxIntent) * 100}%` }} /></div>
                            <span className="w-12 text-right tabular-nums text-gray-600">{i.n}</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

// ── Configuración: miembros y bitácora ────────────────────────────────────

export function SmartSettings({ catalog }: { catalog: SmartCatalog }) {
    const { call } = useSmartApi();
    const [data, setData] = useState<any | null>(null);
    const [lines, setLines] = useState<SmartLine[]>([]);
    const [audit, setAudit] = useState<any[]>([]);
    const [userId, setUserId] = useState('');
    const [role, setRole] = useState('operator');
    const [selectedLines, setSelectedLines] = useState<string[]>([]);
    const load = useCallback(() => {
        call<any>('GET', '/members').then(setData).catch((e) => toast.error(e.message));
        call<SmartLine[]>('GET', '/lines').then(setLines).catch(() => setLines([]));
        if (catalog.permissions.manage_settings) call<any[]>('GET', '/audit?limit=60').then(setAudit).catch(() => setAudit([]));
    }, [call, catalog.permissions.manage_settings]);
    useEffect(() => { load(); }, [load]);
    const toggleLine = (lid: string) => setSelectedLines((prev) => (prev.includes(lid) ? prev.filter((x) => x !== lid) : [...prev, lid]));
    const add = async () => {
        if (!userId) return;
        try { await call('PUT', '/members', { userId, role, connectionIds: selectedLines }); toast.success('Permiso asignado.'); setUserId(''); setSelectedLines([]); load(); } catch (e: any) { toast.error(e.message); }
    };
    const removeMember = async (id: string) => {
        try { await call('DELETE', `/members/${id}`); load(); } catch (e: any) { toast.error(e.message); }
    };
    if (!data) return <div className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</div>;
    const p = data.policy;
    const lineName = (lid: string) => lines.find((l) => l.id === lid)?.displayName || lid.slice(0, 8);
    return (
        <div className="space-y-6">
            <div className="rounded-2xl border border-gray-200 bg-white p-5">
                <h4 className="mb-3 flex items-center gap-2 font-bold text-gray-900"><Users className="w-4 h-4 text-emerald-600" /> Permisos del equipo</h4>
                <p className="mb-3 text-sm text-gray-500">El administrador del sitio lo puede todo. Las demás personas sólo ven lo que su rol y las líneas asignadas permitan; sin rol asignado no ven conversaciones (son datos personales de terceros).</p>
                {catalog.permissions.manage_members && (
                    <div className="mb-4 space-y-2">
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <select value={userId} onChange={(e) => setUserId(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm">
                                <option value="">— Persona del sitio —</option>
                                {data.users.map((u: any) => <option key={u.id} value={u.id}>{u.name || u.email} ({u.email})</option>)}
                            </select>
                            <select value={role} onChange={(e) => setRole(e.target.value)} className="rounded-xl border border-gray-200 px-3 py-2 text-sm">
                                {Object.entries(catalog.roles).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
                            </select>
                            <button onClick={add} disabled={!userId} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Asignar</button>
                        </div>
                        {lines.length > 0 && role !== 'club_admin' && (
                            <div className="rounded-xl bg-gray-50 p-3 text-xs">
                                <p className="mb-1.5 font-semibold text-gray-700">Alcance de conexiones (opcional — sin marcar = todas las líneas del club):</p>
                                <div className="flex flex-wrap gap-2">
                                    {lines.map((l) => (
                                        <label key={l.id} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-gray-700">
                                            <input type="checkbox" checked={selectedLines.includes(l.id)} onChange={() => toggleLine(l.id)} />
                                            <span>{l.displayName}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
                <ul className="divide-y divide-gray-100">
                    {data.members.length === 0 && <li className="py-3 text-sm text-gray-500">Sin roles asignados todavía.</li>}
                    {data.members.map((m: any) => (
                        <li key={m.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                            <span>
                                <b>{m.name || m.email}</b> · {catalog.roles[m.role]?.label || m.role}
                                <span className="ml-2 text-xs text-gray-500">
                                    {Array.isArray(m.connectionIds) && m.connectionIds.length > 0 ? `(${m.connectionIds.map(lineName).join(', ')})` : '(todas las líneas)'}
                                </span>
                            </span>
                            {catalog.permissions.manage_members && <button onClick={() => removeMember(m.id)} className="text-xs font-semibold text-rose-600 hover:underline">Quitar</button>}
                        </li>
                    ))}
                </ul>
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white p-5">
                <h4 className="mb-3 font-bold text-gray-900">Límites y políticas de la organización</h4>
                <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                    <div><dt className="text-gray-500">Líneas</dt><dd className="font-semibold">{p.maxConnections}</dd></div>
                    <div><dt className="text-gray-500">Asistentes activos</dt><dd className="font-semibold">{p.maxAssistants}</dd></div>
                    <div><dt className="text-gray-500">Respuestas IA / día</dt><dd className="font-semibold">{p.dailyAiReplies}</dd></div>
                    <div><dt className="text-gray-500">Retención</dt><dd className="font-semibold">{p.retentionDays} días</dd></div>
                    <div><dt className="text-gray-500">Vinculación por QR</dt><dd className="font-semibold">{p.qrAuthorized ? 'Autorizada' : 'No autorizada'}</dd></div>
                    <div className="col-span-2 md:col-span-3"><dt className="text-gray-500">Modelos permitidos</dt><dd className="font-semibold">{p.allowedModels.join(', ')}</dd></div>
                </dl>
                <p className="mt-3 text-xs text-gray-500">Los fija el superadministrador de Club Platform. Las campañas salientes sólo salen por líneas de WhatsApp Business Platform, con plantillas aprobadas y consentimiento.</p>
            </div>
            {catalog.permissions.manage_settings && (
                <div className="rounded-2xl border border-gray-200 bg-white p-5">
                    <h4 className="mb-3 font-bold text-gray-900">Bitácora</h4>
                    <ul className="max-h-96 divide-y divide-gray-100 overflow-y-auto text-sm">
                        {audit.length === 0 && <li className="py-2 text-gray-500">Sin registros.</li>}
                        {audit.map((a) => <li key={a.id} className="py-2"><span className="text-gray-500">{fmtDateTime(a.createdAt)}</span> · <b>{a.actorName || 'Sistema'}</b> · {a.action}</li>)}
                    </ul>
                </div>
            )}
        </div>
    );
}

// ── Administración central (superadministrador) ───────────────────────────

const POLICY_FIELDS: [string, string, 'number' | 'bool' | 'list'][] = [
    ['maxConnections', 'Líneas máximas', 'number'],
    ['maxAssistants', 'Asistentes activos máximos', 'number'],
    ['dailyAiReplies', 'Respuestas de IA por día', 'number'],
    ['retentionDays', 'Retención (días)', 'number'],
    ['allowedModels', 'Modelos permitidos (coma)', 'list'],
    ['metaAllowed', 'Permitir Business Platform', 'bool'],
    ['qrAuthorized', 'Autorizar vinculación por QR (no oficial)', 'bool'],
    ['suspended', 'Suspender el módulo', 'bool'],
];

export function SmartAdmin() {
    const { call } = useSmartApi();
    const [data, setData] = useState<any | null>(null);
    const [diagnostics, setDiagnostics] = useState<any[]>([]);
    const [reconcile, setReconcile] = useState<any | null>(null);
    const [reconciling, setReconciling] = useState(false);
    const [q, setQ] = useState('');
    const [found, setFound] = useState<any[]>([]);
    const [editing, setEditing] = useState<{ clubId: string; name: string; policy: any } | null>(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(() => {
        call<any>('GET', '/admin/orgs').then(setData).catch((e) => toast.error(e.message));
        call<any[]>('GET', '/admin/diagnostics?limit=25').then(setDiagnostics).catch(() => setDiagnostics([]));
    }, [call]);
    useEffect(() => { load(); }, [load]);
    useEffect(() => {
        if (q.trim().length < 2) { setFound([]); return; }
        const t = window.setTimeout(() => call<any[]>('GET', `/admin/clubs?q=${encodeURIComponent(q)}`).then(setFound).catch(() => setFound([])), 300);
        return () => window.clearTimeout(t);
    }, [q, call]);

    const savePolicy = async () => {
        if (!editing) return;
        if (editing.policy.qrAuthorized && !window.confirm('La vinculación por QR NO es un canal oficial de Meta (usa el protocolo de WhatsApp Web). El número puede ser restringido por WhatsApp. La línea sólo podrá RESPONDER mensajes entrantes, nunca campañas. ¿Autorizarla para esta organización?')) return;
        setBusy(true);
        try {
            await call('PUT', `/admin/orgs/${editing.clubId}/policy`, editing.policy);
            toast.success('Política guardada.');
            setEditing(null);
            load();
        } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
    };
    const [evoCheck, setEvoCheck] = useState<any | null>(null);
    const [checking, setChecking] = useState(false);
    const checkEvolution = async () => {
        setChecking(true);
        try { setEvoCheck(await call<any>('GET', '/admin/evolution-check')); } catch (e: any) { toast.error(e.message); } finally { setChecking(false); }
    };
    const monitor = async () => {
        try { const r = await call<any>('POST', '/admin/monitor'); toast.success(`Sesiones revisadas: ${r.checked ?? 0}${r.changed ? `, ${r.changed} cambiaron` : ''}.`); load(); } catch (e: any) { toast.error(e.message); }
    };
    const runReconcile = async (repairWebhooks = false) => {
        setReconciling(true);
        try {
            const r = await call<any>('POST', '/admin/reconcile', { repairWebhooks });
            setReconcile(r);
            toast.success(`Reconciliación completada (${r.checkedLocal ?? 0} locales · ${r.checkedRemoteModule ?? 0} remotas del módulo).`);
            load();
        } catch (e: any) { toast.error(e.message); } finally { setReconciling(false); }
    };

    if (!data) return <div className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Cargando administración…</div>;
    const countState = (states: string[]) => data.sessionsByState.filter((s: any) => states.includes(s.state)).reduce((a: number, s: any) => a + s.n, 0);
    const sm = data.serverMeta || {};
    return (
        <div className="space-y-6">
            {sm.httpsWarning && (
                <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                    <span><b>Advertencia de seguridad:</b> El servidor Evolution configurado usa HTTP sin cifrar. Para producción, despliega Evolution detrás de un subdominio HTTPS con TLS y configúralo en <b>WA_SMART_EVOLUTION_URL</b>.</span>
                </div>
            )}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
                <Kpi icon={Users} label="Organizaciones" value={data.orgs.length} />
                <Kpi icon={Radio} label="Conectadas" value={countState(['connected'])} />
                <Kpi icon={Clock} label="Pendientes QR" value={countState(['pending_config', 'awaiting_link', 'connecting'])} />
                <Kpi icon={AlertTriangle} label="Con incidencias" value={countState(['disconnected', 'expired', 'auth_required', 'error'])} />
                <Kpi icon={Bot} label="Asistentes activos" value={data.assistantsActive ?? 0} />
                <Kpi icon={QrCode} label="Servidor Evolution" value={data.evolutionConfigured ? (sm.dedicatedServer ? 'Dedicado' : 'Compartido') : 'Sin configurar'} hint={data.evolutionConfigured ? `${String(sm.protocol || '').toUpperCase()} · ${data.diagnosticErrors24h ?? 0} errores 24h` : undefined} />
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-bold text-gray-900">Infraestructura y organizaciones</h4>
                    <div className="flex flex-wrap gap-2">
                        <button onClick={checkEvolution} disabled={checking} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">{checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <QrCode className="w-3.5 h-3.5" />} Probar servidor de vinculación</button>
                        <button onClick={() => runReconcile(false)} disabled={reconciling} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">{reconciling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Reconciliar instancias</button>
                        <button onClick={monitor} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"><Activity className="w-3.5 h-3.5" /> Revisar sesiones ahora</button>
                    </div>
                </div>
                {evoCheck && (
                    <div className={`rounded-xl p-3 text-xs ${evoCheck.globalKey ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
                        <p><b>Servidor:</b> {evoCheck.reachable ? `responde${evoCheck.version ? ` (Evolution ${evoCheck.version})` : ''}` : 'no responde'} · <b>Protocolo:</b> {String(evoCheck.protocol || '—').toUpperCase()} ({evoCheck.dedicatedServer ? 'dedicado' : 'compartido'}) · <b>Llave usada:</b> {evoCheck.keySource} · <b>Aceptada:</b> {evoCheck.keyAccepted == null ? '—' : evoCheck.keyAccepted ? 'sí' : 'no'} · <b>Llave global:</b> {evoCheck.globalKey == null ? 'no se puede confirmar (sólo se ve la instancia de la Pasarela)' : evoCheck.globalKey ? 'sí' : 'no'}{evoCheck.instances != null ? ` · ${evoCheck.instances} instancias (${evoCheck.moduleInstances} de WhatsApp Inteligente)` : ''}</p>
                        {!evoCheck.webhookSecretDedicated && <p className="mt-1">Recomendación: configura un secreto dedicado <b>WA_SMART_WEBHOOK_SECRET</b> en Vercel para desacoplar las firmas de webhook de JWT_SECRET.</p>}
                        {evoCheck.globalKey !== true && <p className="mt-1">Para crear sesiones por club hace falta la llave GLOBAL del servidor Evolution (AUTHENTICATION_API_KEY). Cárgala en Vercel como <b>EVOLUTION_GLOBAL_API_KEY</b> y vuelve a desplegar.</p>}
                        {evoCheck.error && <p className="mt-1">{evoCheck.error}{evoCheck.correlationId ? ` (ref: ${evoCheck.correlationId})` : ''}</p>}
                    </div>
                )}
                {reconcile && (
                    <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-950 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold">Reconciliación: {reconcile.checkedLocal} sesiones locales · {reconcile.checkedRemoteModule} instancias del módulo (`cpwa-*`)</p>
                            {reconcile.webhookIssues?.length > 0 && (
                                <button onClick={() => runReconcile(true)} disabled={reconciling} className="rounded-lg bg-sky-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-800 disabled:opacity-50">Reparar {reconcile.webhookIssues.length} webhook(s)</button>
                            )}
                        </div>
                        <p>
                            Sincronizadas: <b>{reconcile.staleStatesSynced?.length || 0}</b> · Sin instancia remota: <b>{reconcile.missingRemote?.length || 0}</b> · Huérfanas remotas (sólo reporte): <b>{reconcile.orphanRemote?.length || 0}</b> · Webhooks por corregir: <b>{reconcile.webhookIssues?.length || 0}</b>{reconcile.webhooksRepaired ? ` (${reconcile.webhooksRepaired} reparados)` : ''} · Borradores &gt;24h: <b>{reconcile.stalePending?.length || 0}</b> · Teléfonos duplicados: <b>{reconcile.duplicatePhones?.length || 0}</b>
                        </p>
                        {reconcile.orphanRemote?.length > 0 && (
                            <p className="text-[11px] text-sky-800">Instancias huérfanas detectadas (no se eliminan automáticamente): {reconcile.orphanRemote.map((o: any) => o.instanceName).join(', ')}</p>
                        )}
                    </div>
                )}
                <p className="text-xs text-gray-500">Para que un club vea el módulo: habilita «WhatsApp Inteligente» en <b>Gestión de Módulos</b> y fija aquí su política (si no la fijas, aplica la de fábrica: {data.defaults.maxConnections} líneas, QR no autorizado).</p>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar un club para fijar su política…" className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" />
                {found.length > 0 && (
                    <ul className="rounded-xl border border-gray-100">
                        {found.map((c) => <li key={c.id}><button onClick={() => { setEditing({ clubId: c.id, name: c.name, policy: { ...data.defaults } }); setQ(''); }} className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50">{c.name} <span className="text-xs text-gray-400">{c.city || ''}</span></button></li>)}
                    </ul>
                )}
                <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                        <thead className="text-xs text-gray-500">
                            <tr>
                                <th className="py-2 text-left">Organización</th>
                                <th className="text-right">Líneas</th>
                                <th className="text-right">Conectadas</th>
                                <th className="text-right">Pendientes</th>
                                <th className="text-right">Incidencias</th>
                                <th className="text-right">Asistentes</th>
                                <th className="text-right">IA (30d)</th>
                                <th className="text-left pl-4">QR</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {data.orgs.map((o: any) => (
                                <tr key={o.id}>
                                    <td className="py-2 font-semibold text-gray-900">{o.name}{o.policy.suspended && <span className="ml-2 rounded bg-rose-100 px-1.5 text-[10px] font-bold text-rose-700">suspendida</span>}</td>
                                    <td className="text-right tabular-nums">{o.lines}/{o.policy.maxConnections}</td>
                                    <td className="text-right tabular-nums">{o.connected}</td>
                                    <td className="text-right tabular-nums">{o.pending ?? 0}</td>
                                    <td className="text-right tabular-nums">{o.needsAttention}</td>
                                    <td className="text-right tabular-nums">{o.assistantsActive ?? 0}/{o.policy.maxAssistants}</td>
                                    <td className="text-right tabular-nums">{o.aiReplies30d ?? 0}</td>
                                    <td className="pl-4">{o.policy.qrAuthorized ? 'Autorizada' : '—'}</td>
                                    <td className="text-right whitespace-nowrap">
                                        <button onClick={() => setEditing({ clubId: o.id, name: o.name, policy: { ...o.policy } })} className="text-xs font-semibold text-emerald-700 hover:underline">Política</button>
                                        {' · '}
                                        <a href={`/admin/whatsapp-inteligente?clubId=${o.id}`} className="text-xs font-semibold text-sky-700 hover:underline">Supervisar</a>
                                    </td>
                                </tr>
                            ))}
                            {data.orgs.length === 0 && <tr><td colSpan={9} className="py-4 text-center text-gray-500">Ninguna organización con política todavía.</td></tr>}
                        </tbody>
                    </table>
                </div>
            </div>
            {diagnostics.length > 0 && (
                <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-3">
                    <h4 className="font-bold text-gray-900">Diagnóstico técnico central (exclusivo superadministrador)</h4>
                    <div className="overflow-x-auto">
                        <table className="min-w-full text-xs">
                            <thead className="text-gray-500">
                                <tr>
                                    <th className="py-1.5 text-left">Fecha</th>
                                    <th className="py-1.5 text-left">Ref</th>
                                    <th className="py-1.5 text-left">Organización</th>
                                    <th className="py-1.5 text-left">Operación</th>
                                    <th className="py-1.5 text-right">HTTP</th>
                                    <th className="py-1.5 text-left pl-3">Causa técnica</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {diagnostics.map((d) => (
                                    <tr key={d.id}>
                                        <td className="py-2 whitespace-nowrap text-gray-500">{fmtDateTime(d.createdAt)}</td>
                                        <td className="py-2 font-mono text-gray-700">{d.detail?.correlationId || '—'}</td>
                                        <td className="py-2 font-semibold text-gray-900">{d.clubName || d.clubId}</td>
                                        <td className="py-2 text-gray-700">{d.detail?.operation || '—'}</td>
                                        <td className="py-2 text-right tabular-nums text-rose-700">{d.detail?.httpStatus || '—'}</td>
                                        <td className="py-2 pl-3 text-gray-600 max-w-md truncate" title={d.detail?.cause}>{d.detail?.cause || '—'}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
            {editing && (
                <div className="rounded-2xl border-2 border-emerald-200 bg-white p-5 space-y-3">
                    <h4 className="font-bold text-gray-900">Política de {editing.name}</h4>
                    <div className="grid gap-3 sm:grid-cols-2">
                        {POLICY_FIELDS.map(([k, l, t]) => (
                            <label key={k} className={`text-sm ${t === 'bool' ? 'flex items-center gap-2 font-semibold text-gray-800' : 'block text-xs font-semibold text-gray-600'}`}>
                                {t === 'bool' ? (
                                    <><input type="checkbox" checked={!!editing.policy[k]} onChange={(e) => setEditing({ ...editing, policy: { ...editing.policy, [k]: e.target.checked } })} /> {l}</>
                                ) : (
                                    <>{l}<input className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" type={t === 'number' ? 'number' : 'text'}
                                        value={t === 'list' ? (editing.policy[k] || []).join(', ') : editing.policy[k]}
                                        onChange={(e) => setEditing({ ...editing, policy: { ...editing.policy, [k]: t === 'list' ? e.target.value.split(',').map((x) => x.trim()).filter(Boolean) : Number(e.target.value) } })} /></>
                                )}
                            </label>
                        ))}
                    </div>
                    <div className="flex justify-end gap-2">
                        <button onClick={() => setEditing(null)} className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold">Cancelar</button>
                        <button onClick={savePolicy} disabled={busy} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Guardando…' : 'Guardar política'}</button>
                    </div>
                </div>
            )}
            <p className="flex items-start gap-2 rounded-xl bg-gray-50 p-3 text-xs text-gray-600"><BookOpen className="w-4 h-4 shrink-0" /> Procedimiento para habilitar un club nuevo: (1) Gestión de Módulos → habilitar «WhatsApp Inteligente» en su sitio; (2) aquí, fijar su política; (3) el administrador del club crea la conexión con el asistente guiado de cinco pasos.</p>
        </div>
    );
}
