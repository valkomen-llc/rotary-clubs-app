// ════════════════════════════════════════════════════════════════════════════
// Autogestión del Directorio de Clubes — lado del DISTRITO (v4.1438)
//
//   · RepresentativesPanel       representantes (cola del distrito o los de UN club)
//   · SelfServiceIndicators      indicadores (cuentan CLUBES, no representantes)
//   · SelfServiceSettings        «Autogestión del Directorio de Clubes» por distrito
//   · SubmissionAccountReview    quién envió, su representación y el comparador
//   · ActivateApplicantsDialog   (v4.1439) activar en un paso el acceso de los responsables
//
// Todo lo decide el servidor (alcance por distrito, transiciones, permisos):
// este archivo sólo pinta y pregunta.
// ════════════════════════════════════════════════════════════════════════════

import React, { useCallback, useEffect, useState } from 'react';
import {
    Loader2, RefreshCw, UserPlus, ShieldCheck, History, X, Check, AlertTriangle, Link2, Mail, Settings2, BarChart3,
} from 'lucide-react';
import { toast } from 'sonner';
import { leerJson } from '../../lib/leerJson';
import {
    REP_STATUS_LABELS, REP_STATUS_TONE, REP_PERMISSION_LABELS, ALL_PERMISSIONS, REP_SOURCE_LABELS,
    positionLabel, DEFAULT_POSITIONS, type RepStatus,
} from '../../lib/clubRepresentationSpec';

const API = import.meta.env.VITE_API_URL || '/api';
const adminToken = () => localStorage.getItem('rotary_token') || localStorage.getItem('token') || '';

async function adminCall(path: string, init: RequestInit = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
        const res = await fetch(`${API}${path}`, {
            ...init, signal: ctrl.signal,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken()}`, ...(init.headers || {}) },
        });
        const { data } = await leerJson<any>(res);
        if (!res.ok) throw Object.assign(new Error(data?.error || `Error ${res.status}`), { code: data?.code, status: res.status });
        return data || {};
    } finally { clearTimeout(timer); }
}

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const toDateInput = (d?: string | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');

export interface RepView {
    id: string; profileId: string; officialName: string; organizationType?: string; districtNumber?: number;
    accountId: string | null; name: string | null; email: string | null; phone: string | null;
    emailVerified: boolean; accountSuspended: boolean; invitePending: boolean;
    position: string; positionOther?: string; status: RepStatus; statusLabel: string; permissions: string[]; source: string;
    requestedAt?: string; approvedAt?: string; approvedBy?: string; validUntil?: string | null; daysToExpiry?: number | null;
    revokedAt?: string; revokedBy?: string; reason?: string | null; lastActivityAt?: string | null;
}

const ACTIONS: Array<{ key: string; label: string; from: RepStatus[]; tone: string; needsReason?: boolean }> = [
    { key: 'approve', label: 'Aprobar', from: ['pendiente_verificacion', 'pendiente_aprobacion', 'rechazado', 'vencido'], tone: 'bg-emerald-600 text-white hover:bg-emerald-700' },
    { key: 'reject', label: 'Rechazar', from: ['pendiente_verificacion', 'pendiente_aprobacion'], tone: 'bg-rose-50 text-rose-700 hover:bg-rose-100', needsReason: true },
    { key: 'update_permissions', label: 'Permisos', from: ['autorizado', 'suspendido', 'pendiente_aprobacion', 'pendiente_verificacion'], tone: 'bg-gray-100 text-gray-700 hover:bg-gray-200' },
    { key: 'renew', label: 'Renovar', from: ['autorizado', 'vencido'], tone: 'bg-blue-50 text-blue-800 hover:bg-blue-100' },
    { key: 'suspend', label: 'Suspender', from: ['autorizado'], tone: 'bg-orange-50 text-orange-800 hover:bg-orange-100', needsReason: true },
    { key: 'reactivate', label: 'Reactivar', from: ['suspendido'], tone: 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100' },
    { key: 'revoke', label: 'Revocar', from: ['pendiente_verificacion', 'pendiente_aprobacion', 'autorizado', 'suspendido', 'vencido'], tone: 'bg-gray-100 text-gray-700 hover:bg-gray-200', needsReason: true },
];

// ── Diálogo de una decisión ─────────────────────────────────────────────────
const DecisionDialog = ({ rep, action, onClose, onDone }: { rep: RepView; action: string; onClose: () => void; onDone: () => void }) => {
    const def = ACTIONS.find(a => a.key === action)!;
    const withPerms = ['approve', 'update_permissions', 'reactivate', 'renew'].includes(action);
    const withValidity = ['approve', 'renew', 'reactivate'].includes(action);
    const [perms, setPerms] = useState<string[]>(rep.permissions?.length ? rep.permissions : ALL_PERMISSIONS.filter(p => p !== 'manage_representatives'));
    const [validUntil, setValidUntil] = useState(toDateInput(rep.validUntil));
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const send = async () => {
        if (def.needsReason && reason.trim().length < 3) { toast.error('Escribe el motivo: lo verá la persona afectada.'); return; }
        setBusy(true);
        try {
            await adminCall(`/district-clubs/admin/representations/${encodeURIComponent(rep.id)}/decide`, {
                method: 'POST',
                body: JSON.stringify({
                    action, reason,
                    permissions: withPerms ? perms : undefined,
                    validUntil: withValidity && validUntil ? new Date(`${validUntil}T23:59:59`).toISOString() : undefined,
                }),
            });
            toast.success('Decisión registrada. La persona recibe el aviso.');
            onDone();
        } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
    };
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-lg space-y-4 rounded-3xl bg-white p-6 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 className="text-base font-black text-gray-900">{def.label} — {rep.name || rep.email}</h3>
                        <p className="text-xs text-gray-500">{rep.officialName} · {positionLabel(rep.position, rep.positionOther || '', DEFAULT_POSITIONS)}</p>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4 text-gray-400" /></button>
                </div>
                {action === 'approve' && !rep.emailVerified && rep.accountId && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Esta cuenta aún no confirmó su correo. Verifica la identidad de la persona antes de aprobar.</p>
                )}
                {action === 'approve' && rep.invitePending && (
                    <p className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">Viene del portal anterior y aún no tiene cuenta: al aprobar se le envía una invitación a {rep.email}.</p>
                )}
                {withPerms && (
                    <div>
                        <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-gray-500">Permisos sobre este club</p>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {ALL_PERMISSIONS.map(p => (
                                <label key={p} className="flex items-center gap-2 text-xs text-gray-700">
                                    <input type="checkbox" checked={perms.includes(p)} onChange={e => setPerms(prev => e.target.checked ? [...prev, p] : prev.filter(x => x !== p))} />
                                    {REP_PERMISSION_LABELS[p]}
                                </label>
                            ))}
                        </div>
                    </div>
                )}
                {withValidity && (
                    <div>
                        <label className="mb-1 block text-[11px] font-black uppercase tracking-wider text-gray-500">Vigente hasta</label>
                        <input type="date" value={validUntil} onChange={e => setValidUntil(e.target.value)} className="rounded-xl border border-gray-200 px-3 py-2 text-sm" />
                        <p className="mt-1 text-[11px] text-gray-400">Vacío: la vigencia que define la configuración del distrito (por defecto, el período rotario).</p>
                    </div>
                )}
                {(def.needsReason || action === 'approve') && (
                    <div>
                        <label className="mb-1 block text-[11px] font-black uppercase tracking-wider text-gray-500">{def.needsReason ? 'Motivo (lo verá la persona)' : 'Nota (opcional)'}</label>
                        <textarea rows={3} value={reason} onChange={e => setReason(e.target.value)} className="w-full rounded-2xl border border-gray-200 p-3 text-xs" />
                    </div>
                )}
                <div className="flex justify-end gap-2">
                    <button type="button" onClick={onClose} className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-bold text-gray-600">Cancelar</button>
                    <button type="button" disabled={busy} onClick={send} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-60 ${def.tone}`}>
                        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Confirmar
                    </button>
                </div>
            </div>
        </div>
    );
};

const HistoryDialog = ({ rep, onClose }: { rep: RepView; onClose: () => void }) => {
    const [rows, setRows] = useState<any[] | null>(null);
    useEffect(() => {
        adminCall(`/district-clubs/admin/representations/${encodeURIComponent(rep.id)}/history`)
            .then(d => setRows(d.history || [])).catch(e => { toast.error(e.message); setRows([]); });
    }, [rep.id]);
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
            <div className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-xl">
                <div className="mb-4 flex items-start justify-between">
                    <h3 className="text-base font-black text-gray-900">Historial — {rep.name || rep.email}</h3>
                    <button type="button" onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4 text-gray-400" /></button>
                </div>
                {!rows ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-gray-400" /> : rows.length === 0 ? <p className="text-xs text-gray-500">Sin eventos.</p> : (
                    <ol className="space-y-2 text-xs">
                        {rows.map((h, i) => (
                            <li key={i} className="rounded-xl bg-gray-50 p-3">
                                <p className="font-bold text-gray-900">{h.type}{h.detail?.to ? ` → ${REP_STATUS_LABELS[h.detail.to as RepStatus] || h.detail.to}` : ''}</p>
                                <p className="text-gray-500">{new Date(h.createdAt).toLocaleString('es-CO')} · {h.actor || 'Sistema'}</p>
                                {h.detail?.reason && <p className="mt-1 text-gray-700">{h.detail.reason}</p>}
                            </li>
                        ))}
                    </ol>
                )}
            </div>
        </div>
    );
};

const InviteForm = ({ profileId, onDone }: { profileId: string; onDone: () => void }) => {
    const [open, setOpen] = useState(false);
    const [email, setEmail] = useState('');
    const [position, setPosition] = useState('representante');
    const [busy, setBusy] = useState(false);
    const send = async () => {
        setBusy(true);
        try {
            const d = await adminCall('/district-clubs/admin/representations/invite', { method: 'POST', body: JSON.stringify({ profileId, email, position }) });
            toast.success(d.message || 'Invitación enviada.');
            setOpen(false); setEmail(''); onDone();
        } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
    };
    if (!open) return <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-rotary-blue px-3.5 py-2 text-xs font-bold text-white"><UserPlus className="h-3.5 w-3.5" /> Invitar representante</button>;
    return (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-gray-100 bg-gray-50 p-3">
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="correo@ejemplo.org" className="min-w-[200px] flex-1 rounded-xl border border-gray-200 px-3 py-2 text-xs" />
            <select value={position} onChange={e => setPosition(e.target.value)} className="rounded-xl border border-gray-200 px-3 py-2 text-xs">
                {DEFAULT_POSITIONS.filter(p => p.key !== 'otro').map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
            <button type="button" disabled={busy} onClick={send} className="inline-flex items-center gap-1.5 rounded-xl bg-rotary-blue px-3.5 py-2 text-xs font-bold text-white disabled:opacity-60">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />} Enviar invitación</button>
            <button type="button" onClick={() => setOpen(false)} className="text-xs font-bold text-gray-500">Cancelar</button>
        </div>
    );
};

/** Representantes: la cola del distrito (sin `profileId`) o los de UN club. */
export const RepresentativesPanel: React.FC<{ district?: number; profileId?: string; compact?: boolean }> = ({ district, profileId, compact }) => {
    const [rows, setRows] = useState<RepView[] | null>(null);
    const [filter, setFilter] = useState(profileId ? 'all' : 'pendientes');
    const [canWrite, setCanWrite] = useState(false);
    const [decision, setDecision] = useState<{ rep: RepView; action: string } | null>(null);
    const [history, setHistory] = useState<RepView | null>(null);
    const load = useCallback(async () => {
        try {
            const qs = new URLSearchParams();
            if (district) qs.set('district', String(district));
            if (profileId) qs.set('profileId', profileId);
            if (filter !== 'all') qs.set('status', filter);
            const d = await adminCall(`/district-clubs/admin/representations?${qs.toString()}`);
            setRows(d.representations || []); setCanWrite(Boolean(d.canWrite));
        } catch (e: any) { toast.error(e.message); setRows([]); }
    }, [district, profileId, filter]);
    useEffect(() => { load(); }, [load]);

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                    {[['pendientes', 'Pendientes'], ['activos', 'Autorizados'], ['suspendido', 'Suspendidos'], ['revocado', 'Revocados'], ['all', 'Todos']].map(([k, l]) => (
                        <button key={k} type="button" onClick={() => setFilter(k)} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold ${filter === k ? 'bg-rotary-blue text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>{l}</button>
                    ))}
                </div>
                <div className="flex items-center gap-2">
                    {profileId && canWrite && <InviteForm profileId={profileId} onDone={load} />}
                    <button type="button" onClick={load} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-gray-500 hover:bg-gray-100"><RefreshCw className="h-3 w-3" /> Actualizar</button>
                </div>
            </div>
            {!rows ? <div className="py-8 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-gray-400" /></div>
                : rows.length === 0 ? <p className="rounded-2xl border border-dashed border-gray-200 p-6 text-center text-xs text-gray-500">{profileId ? 'Este club todavía no tiene representantes.' : 'No hay representaciones en este estado.'}</p>
                    : (
                        <div className="overflow-x-auto rounded-2xl border border-gray-100">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-gray-50 text-[10px] font-black uppercase tracking-wider text-gray-500">
                                    <tr>
                                        {!profileId && <th className="px-3 py-2">Club</th>}
                                        <th className="px-3 py-2">Persona</th><th className="px-3 py-2">Cargo</th><th className="px-3 py-2">Estado</th>
                                        {!compact && <th className="px-3 py-2">Origen</th>}
                                        <th className="px-3 py-2">Vigencia</th><th className="px-3 py-2">Última actividad</th><th className="px-3 py-2 text-right">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {rows.map(r => (
                                        <tr key={r.id} className="align-top">
                                            {!profileId && <td className="px-3 py-2.5 font-bold text-gray-900">{r.officialName}</td>}
                                            <td className="px-3 py-2.5">
                                                <p className="font-bold text-gray-900">{r.name || '—'}</p>
                                                <p className="text-gray-500">{r.email}</p>
                                                <p className="text-[10px] text-gray-400">
                                                    {r.invitePending ? 'Invitación sin aceptar' : r.emailVerified ? 'Correo verificado' : 'Correo sin verificar'}
                                                    {r.accountSuspended ? ' · cuenta suspendida' : ''}
                                                </p>
                                            </td>
                                            <td className="px-3 py-2.5 text-gray-700">{positionLabel(r.position, r.positionOther || '', DEFAULT_POSITIONS)}</td>
                                            <td className="px-3 py-2.5">
                                                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${REP_STATUS_TONE[r.status] || ''}`}>{r.statusLabel}</span>
                                                {r.reason && <p className="mt-1 max-w-[200px] text-[10px] text-gray-500">{r.reason}</p>}
                                            </td>
                                            {!compact && <td className="px-3 py-2.5 text-gray-500">{REP_SOURCE_LABELS[r.source] || r.source}</td>}
                                            <td className="px-3 py-2.5 text-gray-700">{r.status === 'autorizado' || r.status === 'vencido' ? (r.validUntil ? fmt(r.validUntil) : 'Sin vencimiento') : '—'}</td>
                                            <td className="px-3 py-2.5 text-gray-500">{fmt(r.lastActivityAt)}</td>
                                            <td className="px-3 py-2.5">
                                                <div className="flex flex-wrap justify-end gap-1">
                                                    {canWrite && ACTIONS.filter(a => a.from.includes(r.status)).map(a => (
                                                        <button key={a.key} type="button" onClick={() => setDecision({ rep: r, action: a.key })} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${a.tone}`}>{a.label}</button>
                                                    ))}
                                                    <button type="button" onClick={() => setHistory(r)} className="rounded-lg px-2 py-1 text-gray-400 hover:bg-gray-100" title="Historial" aria-label="Historial"><History className="h-3.5 w-3.5" /></button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
            {decision && <DecisionDialog rep={decision.rep} action={decision.action} onClose={() => setDecision(null)} onDone={() => { setDecision(null); load(); }} />}
            {history && <HistoryDialog rep={history} onClose={() => setHistory(null)} />}
        </div>
    );
};

// ── Indicadores ─────────────────────────────────────────────────────────────
export const SelfServiceIndicators: React.FC<{ district: number }> = ({ district }) => {
    const [d, setD] = useState<any>(null);
    useEffect(() => {
        adminCall(`/district-clubs/admin/self-service/indicators?district=${district}`).then(setD).catch(() => setD({ error: true }));
    }, [district]);
    if (!d) return <div className="py-4 text-center"><Loader2 className="mx-auto h-4 w-4 animate-spin text-gray-400" /></div>;
    if (d.error) return null;
    const i = d.indicators || {};
    const cards: Array<[string, number | undefined, string]> = [
        ['Clubes con representante autorizado', i.clubsWithAuthorized, `de ${i.totalClubs ?? 0} clubes activos`],
        ['Clubes sin representante', i.clubsWithoutAuthorized, 'ninguna representación vigente'],
        ['Representaciones pendientes', i.pendingRepresentations, 'esperan la decisión del distrito'],
        ['Representantes autorizados', i.activeRepresentations, `${i.usersLinked ?? 0} cuentas vinculadas`],
        ['Clubes con borrador', i.clubsWithDrafts, 'actualizaciones en curso'],
        ['Clubes con solicitud abierta', i.clubsWithPendingUpdates, 'recibida, en revisión o con correcciones'],
        ['Clubes con información aprobada', i.clubsWithApprovedInfo, 'publicada por el distrito'],
        ['Clubes desactualizados', i.clubsOutdated, 'sin cambios en más de un año'],
        ['Registros recuperados', i.recoveredSubmissions, 'vinculados a una cuenta'],
    ];
    return (
        <div className="space-y-2">
            {!d.enabled && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">La autogestión está <strong>deshabilitada</strong> en este distrito: el formulario no muestra la Sección C y «Mi Club» no permite actualizar.</p>}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                {cards.map(([label, value, hint]) => (
                    <div key={label} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-xs">
                        <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">{label}</p>
                        <p className="mt-0.5 text-2xl font-black text-gray-900">{value ?? 0}</p>
                        <p className="text-[10px] text-gray-400">{hint}</p>
                    </div>
                ))}
            </div>
        </div>
    );
};

// ── Configuración por distrito ──────────────────────────────────────────────
export const SelfServiceSettings: React.FC<{ district: number }> = ({ district }) => {
    const [cfg, setCfg] = useState<any>(null);
    const [meta, setMeta] = useState<{ canWrite: boolean; updatedBy?: string; updatedAt?: string; saved?: boolean }>({ canWrite: false });
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        adminCall(`/district-clubs/admin/self-service/config?district=${district}`)
            .then(d => { setCfg(d.config); setMeta({ canWrite: d.canWrite, updatedBy: d.updatedBy, updatedAt: d.updatedAt, saved: d.saved }); })
            .catch(e => toast.error(e.message));
    }, [district]);
    if (!cfg) return <div className="py-6 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-gray-400" /></div>;
    const set = (k: string, v: unknown) => setCfg((p: any) => ({ ...p, [k]: v }));
    const save = async () => {
        setBusy(true);
        try { const d = await adminCall('/district-clubs/admin/self-service/config', { method: 'PUT', body: JSON.stringify({ district, settings: cfg }) }); setCfg(d.config); toast.success('Configuración guardada.'); }
        catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
    };
    const toggle = (k: string, text: string, hint?: string) => (
        <label className="flex items-start gap-2.5 text-xs text-gray-700">
            <input type="checkbox" disabled={!meta.canWrite} checked={Boolean(cfg[k])} onChange={e => set(k, e.target.checked)} className="mt-0.5" />
            <span><strong>{text}</strong>{hint && <span className="block text-gray-500">{hint}</span>}</span>
        </label>
    );
    return (
        <div className="space-y-5 rounded-3xl border border-gray-100 bg-white p-6 shadow-sm">
            <div className="flex items-start gap-3">
                <Settings2 className="h-5 w-5 text-rotary-blue" />
                <div>
                    <h3 className="text-sm font-black text-gray-900">Autogestión del Directorio de Clubes — Distrito {district}</h3>
                    <p className="text-xs text-gray-500">{meta.saved ? `Última modificación: ${meta.updatedBy || '—'}, ${fmt(meta.updatedAt)}.` : 'Sin configuración guardada: se usan los valores de fábrica.'}</p>
                </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {toggle('enabled', 'Autogestión habilitada', 'Muestra la Sección C en el formulario y habilita «Mi Club».')}
                {toggle('allowAccountCreation', 'Permitir crear cuentas desde el formulario')}
                {toggle('integratedLogin', 'Inicio de sesión integrado en el formulario')}
                {toggle('requireEmailVerification', 'Exigir correo verificado para enviar (con cuenta obligatoria)')}
                {toggle('allowMultipleRepresentatives', 'Varios representantes por club')}
                {toggle('historicalRecovery', 'Recuperación de registros anteriores')}
                {toggle('autosave', 'Guardado automático del borrador')}
                {toggle('notifications', 'Notificaciones por correo')}
                <label className="flex items-start gap-2.5 text-xs text-gray-500">
                    <input type="checkbox" checked disabled className="mt-0.5" />
                    <span><strong className="text-gray-700">Aprobación distrital de representantes</strong><span className="block">Siempre activa: seleccionar un club no otorga permisos.</span></span>
                </label>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                    <label className="mb-1 block text-[11px] font-black uppercase tracking-wider text-gray-500">Cuenta en el formulario</label>
                    <select disabled={!meta.canWrite} value={cfg.authMode} onChange={e => set('authMode', e.target.value)} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs">
                        <option value="optional">Opcional (transición)</option>
                        <option value="required">Obligatoria antes de enviar</option>
                        <option value="off">No ofrecer la cuenta</option>
                    </select>
                </div>
                <div>
                    <label className="mb-1 block text-[11px] font-black uppercase tracking-wider text-gray-500">Vigencia de la autorización</label>
                    <select disabled={!meta.canWrite} value={String(cfg.representationValidity)} onChange={e => set('representationValidity', e.target.value === 'rotary_period' || e.target.value === 'none' ? e.target.value : Number(e.target.value))} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs">
                        <option value="rotary_period">Hasta el fin del período rotario (30 de junio)</option>
                        <option value="12">12 meses</option>
                        <option value="24">24 meses</option>
                        <option value="none">Sin vencimiento</option>
                    </select>
                </div>
                <div>
                    <label className="mb-1 block text-[11px] font-black uppercase tracking-wider text-gray-500">Máximo de representantes por club</label>
                    <input disabled={!meta.canWrite} type="number" min={1} max={50} value={cfg.maxRepresentativesPerClub} onChange={e => set('maxRepresentativesPerClub', Number(e.target.value))} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs" />
                </div>
                <div>
                    <label className="mb-1 block text-[11px] font-black uppercase tracking-wider text-gray-500">Aviso de vencimiento (días antes)</label>
                    <input disabled={!meta.canWrite} type="number" min={0} max={120} value={cfg.renewalReminderDays} onChange={e => set('renewalReminderDays', Number(e.target.value))} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs" />
                </div>
            </div>
            <div>
                <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-gray-500">Permisos que recibe un representante aprobado (por defecto)</p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    {ALL_PERMISSIONS.map(p => (
                        <label key={p} className="flex items-center gap-2 text-xs text-gray-700">
                            <input type="checkbox" disabled={!meta.canWrite} checked={(cfg.defaultPermissions || []).includes(p)}
                                onChange={e => set('defaultPermissions', e.target.checked ? [...(cfg.defaultPermissions || []), p] : (cfg.defaultPermissions || []).filter((x: string) => x !== p))} />
                            {REP_PERMISSION_LABELS[p]}
                        </label>
                    ))}
                </div>
            </div>
            <div>
                <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-gray-500">Cargos que se pueden declarar (uno por línea; «Otro» siempre existe)</p>
                <textarea disabled={!meta.canWrite} rows={5} className="w-full rounded-2xl border border-gray-200 p-3 text-xs"
                    value={(cfg.positions || []).map((p: any) => p.label).join('\n')}
                    onChange={e => set('positions', e.target.value.split('\n').map(l => l.trim()).filter(Boolean).map(label => {
                        const prev = (cfg.positions || []).find((p: any) => p.label === label);
                        return prev || { key: label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''), label, orgs: ['rotary', 'rotaract', 'interact'] };
                    }))} />
            </div>
            {meta.canWrite ? (
                <div className="flex justify-end">
                    <button type="button" disabled={busy} onClick={save} className="inline-flex items-center gap-1.5 rounded-xl bg-rotary-blue px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Guardar configuración</button>
                </div>
            ) : <p className="text-xs text-gray-500">Puedes consultar esta configuración; la modifica el equipo distrital.</p>}
        </div>
    );
};

// ── Revisión de una solicitud: cuenta, representación y comparador ──────────
const KIND_LABEL: Record<string, string> = { added: 'Nuevo', modified: 'Modificado', removed: 'Eliminado', replaced: 'Reemplazado' };
const KIND_TONE: Record<string, string> = { added: 'bg-emerald-50 text-emerald-800', modified: 'bg-blue-50 text-blue-800', removed: 'bg-rose-50 text-rose-700', replaced: 'bg-purple-50 text-purple-800' };
const SECTION_LABEL: Record<string, string> = { contacto: 'Información de contacto', identidad: 'Identidad institucional', liderazgo: 'Liderazgo y membresía', proyectos: 'Proyectos y actividades', multimedia: 'Galería multimedia' };

export const SubmissionAccountReview: React.FC<{ submissionId: string; status?: string }> = ({ submissionId, status }) => {
    const [acc, setAcc] = useState<any>(null);
    const [diff, setDiff] = useState<any>(null);
    const [linkEmail, setLinkEmail] = useState('');
    const [busy, setBusy] = useState(false);
    const [decision, setDecision] = useState<{ rep: RepView; action: string } | null>(null);
    const load = useCallback(() => {
        adminCall(`/district-clubs/admin/submissions/${encodeURIComponent(submissionId)}/account`).then(setAcc).catch(() => setAcc({ error: true }));
        adminCall(`/district-clubs/admin/submissions/${encodeURIComponent(submissionId)}/diff`).then(setDiff).catch(() => setDiff({ error: true }));
    }, [submissionId]);
    useEffect(() => { load(); }, [load]);

    const link = async () => {
        setBusy(true);
        try { const d = await adminCall(`/district-clubs/admin/submissions/${encodeURIComponent(submissionId)}/link-account`, { method: 'POST', body: JSON.stringify({ email: linkEmail }) }); toast.success(d.message); load(); }
        catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
    };

    const rep: RepView | null = acc?.representation || null;
    const changes: any[] = status === 'aprobada' && diff?.approvedDiff ? diff.approvedDiff.changes || [] : diff?.diff?.changes || [];
    const bySection = changes.reduce((m: Record<string, any[]>, c) => { (m[c.section] ||= []).push(c); return m; }, {});

    return (
        <div className="space-y-4">
            <div className="rounded-2xl border border-gray-100 bg-white p-4">
                <p className="mb-2 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-gray-400"><ShieldCheck className="h-3.5 w-3.5" /> Cuenta y representación</p>
                {!acc ? <Loader2 className="h-4 w-4 animate-spin text-gray-400" /> : acc.error ? <p className="text-xs text-gray-500">No pudimos leer la cuenta.</p> : acc.account ? (
                    <div className="space-y-2 text-xs">
                        <p><strong>{acc.account.name}</strong> · {acc.account.email}{acc.account.phone ? ` · ${acc.account.phone}` : ''}</p>
                        <p className="text-gray-500">
                            {acc.account.emailVerified ? 'Correo verificado' : 'Correo sin verificar'} · Cuenta creada {fmt(acc.account.createdAt)} · Último ingreso {fmt(acc.account.lastLoginAt)}
                            {acc.claimedVia ? ` · Recuperada (${acc.claimedVia === 'admin' ? 'vinculada por el distrito' : 'enlace al correo'})` : ''}
                        </p>
                        {acc.declaredRole && <p className="text-gray-600">Cargo declarado: <strong>{acc.declaredRole}</strong></p>}
                        {rep ? (
                            <div className="flex flex-wrap items-center gap-2">
                                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${REP_STATUS_TONE[rep.status]}`}>{rep.statusLabel}</span>
                                {ACTIONS.filter(a => a.from.includes(rep.status) && ['approve', 'reject'].includes(a.key)).map(a => (
                                    <button key={a.key} type="button" onClick={() => setDecision({ rep, action: a.key })} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${a.tone}`}>{a.key === 'approve' ? 'Aprobar representación' : 'Rechazar representación'}</button>
                                ))}
                            </div>
                        ) : <p className="text-gray-500">Sin representación sobre este club.</p>}
                        {acc.otherSubmissions?.length > 0 && <p className="text-gray-500">Otras solicitudes de esta cuenta: {acc.otherSubmissions.length}</p>}
                        <p className="text-[11px] text-gray-400">Aprobar la solicitud publica la información; aprobar la representación da acceso a la persona. Son decisiones separadas.</p>
                    </div>
                ) : (
                    <div className="space-y-2 text-xs">
                        <p className="text-gray-600">Enviada <strong>sin cuenta</strong>. Puedes vincularla a una cuenta existente (con correo verificado). Vincular no da permisos.</p>
                        <div className="flex flex-wrap gap-2">
                            <input type="email" value={linkEmail} onChange={e => setLinkEmail(e.target.value)} placeholder="correo de la cuenta" className="min-w-[220px] flex-1 rounded-xl border border-gray-200 px-3 py-2" />
                            <button type="button" disabled={busy || !linkEmail} onClick={link} className="inline-flex items-center gap-1.5 rounded-xl bg-gray-900 px-3 py-2 font-bold text-white disabled:opacity-50">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />} Vincular</button>
                        </div>
                    </div>
                )}
            </div>

            <div className="rounded-2xl border border-gray-100 bg-white p-4">
                <p className="mb-2 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-gray-400"><BarChart3 className="h-3.5 w-3.5" /> {status === 'aprobada' ? 'Cambios aprobados' : 'Publicado ↔ solicitado'}</p>
                {!diff ? <Loader2 className="h-4 w-4 animate-spin text-gray-400" /> : diff.error ? <p className="text-xs text-gray-500">No pudimos comparar.</p> : (
                    <div className="space-y-3 text-xs">
                        {diff.stale && status !== 'aprobada' && (
                            <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> La información publicada cambió el {fmt(diff.profileUpdatedAt)}, después de que se preparó esta solicitud ({fmt(diff.baseProfileUpdatedAt)}). Al aprobar, lo que la solicitud modifique reemplazará lo publicado.</p>
                        )}
                        {diff.isNew && <p className="text-gray-600">Club nuevo en el directorio: todo lo enviado se publicará.</p>}
                        {!diff.isNew && changes.length === 0 && <p className="text-gray-500">La solicitud no cambia nada de lo publicado.</p>}
                        {!diff.isNew && Object.entries(bySection).map(([sec, list]) => (
                            <div key={sec}>
                                <p className="mb-1 font-black text-gray-700">{SECTION_LABEL[sec] || sec} <span className="font-normal text-gray-400">({(list as any[]).length})</span></p>
                                <ul className="space-y-1.5">
                                    {(list as any[]).map((c, i) => (
                                        <li key={i} className="rounded-xl bg-gray-50 p-2.5">
                                            <span className={`mr-2 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${KIND_TONE[c.kind]}`}>{KIND_LABEL[c.kind] || c.kind}</span>
                                            <strong>{c.label}</strong>
                                            {c.media ? (
                                                <div className="mt-1.5 flex items-center gap-2">
                                                    {c.before && <img src={c.before} alt="Antes" className="h-12 w-12 rounded-lg border object-cover" />}
                                                    {c.before && c.after && <span className="text-gray-400">→</span>}
                                                    {c.after && <img src={c.after} alt="Después" className="h-12 w-12 rounded-lg border object-cover" />}
                                                </div>
                                            ) : (
                                                <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
                                                    {c.kind !== 'added' && <p className="text-gray-500 line-through decoration-rose-300">{c.before || '—'}</p>}
                                                    {c.kind !== 'removed' && <p className="text-gray-900">{c.after || '—'}</p>}
                                                </div>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                        {!diff.isNew && <p className="text-[11px] text-gray-400">Un campo vacío en la solicitud conserva lo publicado.</p>}
                    </div>
                )}
            </div>
            {decision && <DecisionDialog rep={decision.rep} action={decision.action} onClose={() => setDecision(null)} onDone={() => { setDecision(null); load(); }} />}
        </div>
    );
};

// ── v4.1439 — Activar acceso de los responsables ─────────────────────────────
// Vista previa (el servidor dice qué hará con cada fila) → confirmar. La cuenta
// se crea SIN contraseña: la persona la crea con «Olvidé mi contraseña».

interface ActivationRow {
    submissionId: string; trackingNumber?: string; clubName?: string; officialName?: string; applicantName?: string | null;
    email?: string | null; action: 'activate' | 'already' | 'skip' | 'activated' | 'error'; reason?: string;
    accountExists?: boolean; hasPassword?: boolean; accountCreated?: boolean; notified?: boolean;
}

const ACTIVATION_LABEL: Record<ActivationRow['action'], { text: string; tone: string }> = {
    activate: { text: 'Se activará', tone: 'bg-blue-50 text-blue-800' },
    already: { text: 'Ya tiene acceso', tone: 'bg-gray-100 text-gray-600' },
    skip: { text: 'No se activa', tone: 'bg-amber-50 text-amber-900' },
    activated: { text: 'Activado', tone: 'bg-emerald-50 text-emerald-800' },
    error: { text: 'Error', tone: 'bg-rose-50 text-rose-700' },
};

export const ActivateApplicantsDialog: React.FC<{ submissionIds: string[]; onClose: () => void; onDone?: () => void }> = ({ submissionIds, onClose, onDone }) => {
    const [rows, setRows] = useState<ActivationRow[] | null>(null);
    const [loading, setLoading] = useState(true);
    const [running, setRunning] = useState(false);
    const [done, setDone] = useState(false);
    const [notify, setNotify] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let alive = true;
        setLoading(true);
        adminCall('/district-clubs/admin/representations/activate-applicants', { method: 'POST', body: JSON.stringify({ submissionIds, dryRun: true }) })
            .then(d => { if (alive) setRows(d.results || []); })
            .catch(e => { if (alive) setError(e.message); })
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, [submissionIds]);

    const pending = (rows || []).filter(r => r.action === 'activate');
    const run = async () => {
        setRunning(true); setError('');
        try {
            const d = await adminCall('/district-clubs/admin/representations/activate-applicants', {
                method: 'POST', body: JSON.stringify({ submissionIds: pending.map(r => r.submissionId), dryRun: false, notify }),
            });
            const byId = new Map<string, ActivationRow>((d.results || []).map((r: ActivationRow) => [r.submissionId, r]));
            setRows(prev => (prev || []).map(r => byId.get(r.submissionId) || r));
            setDone(true);
            toast.success(`${d.summary?.activated || 0} acceso(s) activado(s).`);
            onDone?.();
        } catch (e: any) { setError(e.message); } finally { setRunning(false); }
    };

    return (
        <div className="fixed inset-0 z-[120] bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                    <div>
                        <h3 className="text-base font-extrabold text-gray-900 flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-emerald-600" /> Activar acceso de los responsables</h3>
                        <p className="text-xs text-gray-500 mt-0.5">Crea la cuenta de Club Platform de cada responsable (sin contraseña) y lo autoriza como representante de su club. La persona entra eligiendo «Olvidé mi contraseña» con su correo.</p>
                    </div>
                    <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X className="w-4 h-4" /></button>
                </div>
                <div className="flex-1 overflow-auto px-5 py-3">
                    {loading ? (
                        <div className="py-12 flex justify-center text-gray-400"><Loader2 className="w-6 h-6 animate-spin" /></div>
                    ) : error && !rows ? (
                        <p className="text-sm text-rose-700 py-6">{error}</p>
                    ) : (
                        <table className="w-full text-xs">
                            <thead>
                                <tr className="text-[10px] uppercase tracking-wider text-gray-400 border-b border-gray-100">
                                    <th className="text-left py-2 pr-3">Club</th>
                                    <th className="text-left py-2 pr-3">Responsable</th>
                                    <th className="text-left py-2 pr-3">Resultado</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {(rows || []).map(r => (
                                    <tr key={r.submissionId}>
                                        <td className="py-2 pr-3">
                                            <p className="font-bold text-gray-900">{r.officialName || r.clubName || '—'}</p>
                                            {r.trackingNumber && <p className="font-mono text-[10px] text-gray-400">{r.trackingNumber}</p>}
                                        </td>
                                        <td className="py-2 pr-3">
                                            <p className="font-semibold text-gray-800">{r.applicantName || '—'}</p>
                                            <p className="font-mono text-[11px] text-gray-500">{r.email || 'sin correo'}</p>
                                        </td>
                                        <td className="py-2 pr-3">
                                            <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${ACTIVATION_LABEL[r.action].tone}`}>{ACTIVATION_LABEL[r.action].text}</span>
                                            {r.reason && <p className="text-[11px] text-gray-500 mt-0.5">{r.reason}</p>}
                                            {r.action === 'activate' && <p className="text-[11px] text-gray-500 mt-0.5">{r.accountExists ? 'Ya tiene cuenta: se autoriza su acceso al club.' : 'Se crea su cuenta y se autoriza su acceso al club.'}</p>}
                                            {r.action === 'activated' && <p className="text-[11px] text-gray-500 mt-0.5">{r.accountCreated ? 'Cuenta creada' : 'Cuenta existente'} · {r.notified ? 'aviso enviado' : 'sin aviso'}</p>}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                    {error && rows && <p className="text-sm text-rose-700 mt-3">{error}</p>}
                </div>
                <div className="px-5 py-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs text-gray-700">
                        <input type="checkbox" checked={notify} disabled={done} onChange={e => setNotify(e.target.checked)} />
                        Avisar por correo a cada responsable (sin contraseñas: le indica entrar con «Olvidé mi contraseña»)
                    </label>
                    <div className="flex gap-2">
                        <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-bold bg-gray-100 text-gray-700 hover:bg-gray-200">{done ? 'Cerrar' : 'Cancelar'}</button>
                        {!done && (
                            <button onClick={run} disabled={running || loading || pending.length === 0}
                                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1.5">
                                {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                Activar {pending.length} acceso(s)
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default RepresentativesPanel;
