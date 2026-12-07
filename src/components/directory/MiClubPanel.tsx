// ════════════════════════════════════════════════════════════════════════════
// «Mi Club» — la autogestión del club dentro del panel personal (v4.1438)
//
// No es un segundo panel: es una pestaña de /mi-inscripcion, con la MISMA
// sesión de participante. Muestra los clubes que la persona representa (con
// su estado, vigencia y permisos), sus borradores y solicitudes, y las
// acciones que el servidor le permite. Cada acción se vuelve a autorizar en el
// servidor: lo que aquí se oculta es sólo para no ofrecer botones inútiles.
// ════════════════════════════════════════════════════════════════════════════

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Building2, Loader2, RefreshCw, PencilLine, ExternalLink, Clock, ShieldCheck, History, Plus,
    FileText, AlertCircle, CheckCircle2, Trash2, Send, ChevronDown, ChevronUp,
} from 'lucide-react';
import { leerJson } from '../../lib/leerJson';
import {
    REP_STATUS_LABELS, REP_STATUS_TONE, REP_PERMISSION_LABELS, positionLabel, positionsFor,
    type RepStatus, type PositionOption,
} from '../../lib/clubRepresentationSpec';

const API = import.meta.env.VITE_API_URL || '/api';
const BLUE = '#17458f';
const TIMEOUT = 20000;

interface ClubCard {
    id: string; profileId: string;
    club: { id: string; officialName: string; shortName?: string; organizationType?: string; logoUrl?: string; status?: string; completionPercentage?: number; districtNumber?: number; updatedAt?: string; publicPath?: string | null };
    position: string; positionOther?: string;
    status: RepStatus; statusLabel: string; permissions: string[]; source: string;
    requestedAt?: string; approvedAt?: string; validUntil?: string | null; daysToExpiry?: number | null; reason?: string | null;
    canDo: Record<string, boolean>;
    pending: { drafts: number; inReview: number; corrections: number };
    lastSubmission?: string | null;
}
interface SubmissionItem {
    id: string; trackingNumber: string | null; clubName: string; profileId?: string | null; submissionType: string;
    status: string; statusLabel: string; progress: number; feedback?: string | null; canEdit: boolean; draftToken?: string | null;
    createdAt: string; updatedAt: string; claimedVia?: string | null;
}
interface MyClubsData {
    account: { email: string; name: string; emailVerified: boolean };
    clubs: ClubCard[]; submissions: SubmissionItem[];
    activity: Array<{ type: string; at: string; club?: string; reason?: string | null }>;
    configs: Record<string, { enabled: boolean; historicalRecovery: boolean; positions: PositionOption[] }>;
}

const ACTIVITY_LABELS: Record<string, string> = {
    requested: 'Solicitaste acceso', approve: 'El distrito aprobó tu representación', reject: 'El distrito rechazó tu solicitud',
    suspend: 'Tu acceso fue suspendido', reactivate: 'Tu acceso fue reactivado', revoke: 'Tu acceso fue revocado',
    renew: 'Tu autorización fue renovada', invite_accepted: 'Aceptaste una invitación', submission_claimed: 'Recuperaste un registro anterior',
    legacy_attached: 'Se vinculó tu acceso del portal anterior (pendiente de aprobación)', update_permissions: 'El distrito modificó tus permisos',
};

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

async function call(path: string, token: string, init: RequestInit = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
    try {
        const res = await fetch(`${API}${path}`, {
            ...init,
            signal: ctrl.signal,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers || {}) },
        });
        const { data } = await leerJson<any>(res);
        if (!res.ok) throw Object.assign(new Error(data?.error || `No pudimos completar la operación (HTTP ${res.status}).`), { code: data?.code });
        return data || {};
    } finally { clearTimeout(timer); }
}

const Badge = ({ status, label }: { status: RepStatus; label?: string }) => (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${REP_STATUS_TONE[status] || 'bg-slate-100 text-slate-700 border-slate-200'}`}>
        {label || REP_STATUS_LABELS[status] || status}
    </span>
);

// ── Tarjeta de un club ──────────────────────────────────────────────────────
const ClubCardView = ({ c, positions, busy, onUpdate }: {
    c: ClubCard; positions: PositionOption[]; busy: boolean; onUpdate: (profileId: string) => void;
}) => {
    const [open, setOpen] = useState(false);
    const authorized = c.status === 'autorizado';
    return (
        <article className="rounded-2xl bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start gap-4">
                {c.club.logoUrl
                    ? <img src={c.club.logoUrl} alt="" className="h-14 w-14 rounded-xl border border-slate-100 object-contain bg-white" />
                    : <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-slate-100"><Building2 className="text-slate-400" size={26} /></div>}
                <div className="min-w-0 flex-1">
                    <h3 className="text-lg font-bold text-slate-900">{c.club.officialName}</h3>
                    <p className="text-sm text-slate-500">
                        {positionLabel(c.position, c.positionOther || '', positions)}
                        {c.club.districtNumber ? ` · Distrito ${c.club.districtNumber}` : ''}
                    </p>
                </div>
                <Badge status={c.status} label={c.statusLabel} />
            </div>

            {c.status === 'pendiente_aprobacion' && (
                <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    Tu solicitud de acceso está siendo revisada por el administrador distrital.
                </p>
            )}
            {c.status === 'pendiente_verificacion' && (
                <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Confirma tu correo electrónico para que el distrito pueda revisar tu solicitud.</p>
            )}
            {c.reason && (
                <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700"><strong>Motivo:</strong> {c.reason}</p>
            )}
            {authorized && c.daysToExpiry !== null && c.daysToExpiry !== undefined && c.daysToExpiry <= 30 && (
                <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    Tu autorización vence en {Math.max(0, c.daysToExpiry)} día(s). El distrito puede renovarla.
                </p>
            )}

            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Información completa</dt><dd className="font-bold text-slate-900">{c.club.completionPercentage ?? 0}%</dd></div>
                <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Vigente hasta</dt><dd className="font-bold text-slate-900">{authorized ? (c.validUntil ? fmt(c.validUntil) : 'Sin vencimiento') : '—'}</dd></div>
                <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">En revisión</dt><dd className="font-bold text-slate-900">{c.pending.inReview}</dd></div>
                <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Correcciones</dt><dd className={`font-bold ${c.pending.corrections ? 'text-amber-700' : 'text-slate-900'}`}>{c.pending.corrections}</dd></div>
            </dl>

            <div className="mt-5 flex flex-wrap gap-2">
                {authorized && c.canDo.create_updates && (
                    <button type="button" disabled={busy} onClick={() => onUpdate(c.profileId)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-60" style={{ background: BLUE }}>
                        {busy ? <Loader2 size={15} className="animate-spin" /> : <PencilLine size={15} />}
                        {c.pending.drafts ? 'Continuar la actualización' : 'Actualizar la información del club'}
                    </button>
                )}
                {c.club.publicPath && (
                    <a href={c.club.publicPath} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                        <ExternalLink size={15} /> Ver el perfil publicado
                    </a>
                )}
                {authorized && (
                    <button type="button" onClick={() => setOpen(v => !v)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">
                        <ShieldCheck size={15} /> Mis permisos {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                )}
            </div>
            {open && authorized && (
                <ul className="mt-3 grid grid-cols-1 gap-1 text-sm text-slate-700 sm:grid-cols-2">
                    {c.permissions.map(p => <li key={p} className="flex items-center gap-1.5"><CheckCircle2 size={14} className="text-emerald-600" /> {REP_PERMISSION_LABELS[p] || p}</li>)}
                </ul>
            )}
        </article>
    );
};

// ── Solicitar acceso a un club del catálogo ─────────────────────────────────
const RequestAccess = ({ token, district, onDone }: { token: string; district?: string; onDone: (msg: string) => void }) => {
    const [open, setOpen] = useState(false);
    const [catalog, setCatalog] = useState<Array<{ id: string; name: string; organizationType: string; city?: string }>>([]);
    const [positions, setPositions] = useState<PositionOption[]>([]);
    const [enabled, setEnabled] = useState(true);
    const [q, setQ] = useState('');
    const [profileId, setProfileId] = useState('');
    const [position, setPosition] = useState('');
    const [other, setOther] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open || catalog.length) return;
        call(`/district-clubs/me/catalog${district ? `?district=${encodeURIComponent(district)}` : ''}`, token)
            .then(d => { setCatalog(d.clubs || []); setPositions(d.positions || []); setEnabled(d.enabled !== false); })
            .catch(e => setError(e.message));
    }, [open, catalog.length, token, district]);

    const selected = catalog.find(c => c.id === profileId);
    const options = useMemo(() => {
        const t = q.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
        const list = t ? catalog.filter(c => `${c.name} ${c.city || ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(t)) : catalog;
        return list.slice(0, 80);
    }, [catalog, q]);
    const posList = positionsFor(positions, selected?.organizationType || 'rotary');

    const send = async () => {
        setError(null);
        if (!profileId) { setError('Selecciona tu club del catálogo oficial.'); return; }
        if (!position) { setError('Selecciona tu cargo dentro del club.'); return; }
        setBusy(true);
        try {
            const d = await call('/district-clubs/me/representations', token, { method: 'POST', body: JSON.stringify({ profileId, position, positionOther: other }) });
            setOpen(false); setProfileId(''); setPosition(''); setOther('');
            onDone(d.created === false ? 'Ya tenías una solicitud abierta para ese club.' : (d.message || 'Solicitud enviada.'));
        } catch (e: any) { setError(e.message); } finally { setBusy(false); }
    };

    if (!open) {
        return (
            <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                <Plus size={15} /> Solicitar acceso a un club
            </button>
        );
    }
    return (
        <section className="space-y-4 rounded-2xl bg-white p-6 shadow-sm">
            <div>
                <h3 className="text-base font-bold text-slate-900">Solicitar acceso a un club</h3>
                <p className="text-sm text-slate-500">Seleccionar un club no da acceso: el administrador distrital revisa y aprueba cada solicitud.</p>
            </div>
            {!enabled && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">La autogestión del directorio aún no está habilitada en este distrito.</p>}
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Busca por nombre o ciudad…" className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm" />
            <select value={profileId} onChange={e => setProfileId(e.target.value)} size={6} className="w-full rounded-xl border border-slate-200 p-2 text-sm">
                {options.map(c => <option key={c.id} value={c.id}>{c.name}{c.city ? ` — ${c.city}` : ''}</option>)}
            </select>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select value={position} onChange={e => setPosition(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
                    <option value="">Tu cargo dentro del club…</option>
                    {posList.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select>
                {position === 'otro' && <input value={other} onChange={e => setOther(e.target.value)} maxLength={80} placeholder="¿Cuál?" className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />}
            </div>
            {error && <p className="text-sm text-red-700">{error}</p>}
            <div className="flex gap-2">
                <button type="button" disabled={busy || !enabled} onClick={send} className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-60" style={{ background: BLUE }}>
                    {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Enviar solicitud
                </button>
                <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
            </div>
        </section>
    );
};

// ── Recuperar un registro anterior ──────────────────────────────────────────
const RecoverBox = ({ token, email, startOpen, onDone }: { token: string; email: string; startOpen: boolean; onDone: (msg: string) => void }) => {
    const [open, setOpen] = useState(startOpen);
    const [tracking, setTracking] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const send = async () => {
        setBusy(true); setError(null);
        try {
            const d = await call('/district-clubs/me/recover', token, { method: 'POST', body: JSON.stringify({ trackingNumber: tracking.trim() }) });
            onDone(d.sent && d.sentTo?.length ? `Te enviamos un enlace a ${d.sentTo.join(', ')}. Ábrelo con esta sesión iniciada; vence en 2 horas.` : d.message);
            setOpen(false);
        } catch (e: any) { setError(e.message); } finally { setBusy(false); }
    };
    return (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-start gap-3">
                <History size={20} className="mt-0.5 shrink-0 text-slate-500" />
                <div className="flex-1 text-sm text-slate-700">
                    <p><strong>¿Ya registraste la información de tu club?</strong> Recupera tu registro anterior. Buscamos las solicitudes enviadas con <strong>{email}</strong> (o con su número de seguimiento) y te enviamos un enlace al correo con que se enviaron. Recuperarlas no te da acceso al club.</p>
                    {open ? (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                            <input value={tracking} onChange={e => setTracking(e.target.value)} placeholder="Número de seguimiento (opcional)" className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                            <button type="button" disabled={busy} onClick={send} className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-60" style={{ background: BLUE }}>
                                {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Enviar enlace
                            </button>
                        </div>
                    ) : (
                        <button type="button" onClick={() => setOpen(true)} className="mt-2 font-bold underline" style={{ color: BLUE }}>Recuperar mi registro anterior</button>
                    )}
                    {error && <p className="mt-2 text-red-700">{error}</p>}
                </div>
            </div>
        </section>
    );
};

// ════════════════════════════════════════════════════════════════════════════
export const MiClubPanel: React.FC<{ token: string; onUnauthorized: () => void }> = ({ token, onUnauthorized }) => {
    const [data, setData] = useState<MyClubsData | null>(null);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
    const params = useMemo(() => new URLSearchParams(window.location.search), []);
    const invitation = params.get('invitacion');
    const recovery = params.get('recuperar');
    const wantsRecover = params.get('accion') === 'recuperar';

    const load = useCallback(async () => {
        setLoading(true);
        try { setData(await call('/district-clubs/me/clubs', token) as MyClubsData); }
        catch (e: any) {
            if (/sesi[oó]n/i.test(e.message || '')) onUnauthorized();
            else setNotice({ kind: 'error', text: e.message });
        } finally { setLoading(false); }
    }, [token, onUnauthorized]);

    // Enlaces que llegan por correo: invitación del distrito y recuperación.
    useEffect(() => {
        const clean = (key: string) => {
            const url = new URL(window.location.href);
            url.searchParams.delete(key);
            window.history.replaceState(null, '', url.toString());
        };
        (async () => {
            if (invitation) {
                try {
                    const d = await call('/district-clubs/me/invitations/accept', token, { method: 'POST', body: JSON.stringify({ token: invitation }) });
                    setNotice({ kind: 'ok', text: d.already ? 'Esa invitación ya estaba aceptada.' : `Aceptaste la invitación: ya representas a ${d.representation?.club?.officialName || 'tu club'}.` });
                } catch (e: any) { setNotice({ kind: 'error', text: e.message }); }
                clean('invitacion');
            }
            if (recovery) {
                try {
                    const d = await call('/district-clubs/me/recover/confirm', token, { method: 'POST', body: JSON.stringify({ token: recovery }) });
                    setNotice({ kind: 'ok', text: d.linked ? `Recuperamos ${d.linked} solicitud(es) en tu cuenta.${d.representationRequested ? ' Además, pedimos al distrito que revise tu representación del club.' : ''}` : 'No había solicitudes pendientes de recuperar con ese enlace.' });
                } catch (e: any) { setNotice({ kind: 'error', text: e.message }); }
                clean('recuperar');
            }
            await load();
        })();
        // Sólo al montar.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const goToForm = (draftToken: string) => {
        window.location.href = `/clubes/actualizar?draft=${encodeURIComponent(draftToken)}`;
    };

    const startUpdate = async (profileId: string) => {
        setBusyId(profileId);
        try {
            const d = await call(`/district-clubs/me/clubs/${encodeURIComponent(profileId)}/update-draft`, token, { method: 'POST' });
            goToForm(d.draftToken);
        } catch (e: any) { setNotice({ kind: 'error', text: e.message }); setBusyId(null); }
    };
    const reopen = async (id: string) => {
        setBusyId(id);
        try { const d = await call(`/district-clubs/me/submissions/${encodeURIComponent(id)}/reopen`, token, { method: 'POST' }); goToForm(d.draftToken); }
        catch (e: any) { setNotice({ kind: 'error', text: e.message }); setBusyId(null); }
    };
    const discard = async (id: string) => {
        if (!window.confirm('¿Descartar este borrador? No se puede deshacer.')) return;
        setBusyId(id);
        try { await call(`/district-clubs/me/submissions/${encodeURIComponent(id)}/discard`, token, { method: 'POST' }); await load(); }
        catch (e: any) { setNotice({ kind: 'error', text: e.message }); } finally { setBusyId(null); }
    };

    if (loading && !data) {
        return <div className="flex items-center justify-center py-16 text-slate-500"><Loader2 className="mr-2 animate-spin" size={20} /> Cargando tus clubes…</div>;
    }
    if (!data) {
        return (
            <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
                {notice && <p className="mb-4 text-sm text-red-700">{notice.text}</p>}
                <button type="button" onClick={load} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold"><RefreshCw size={15} /> Reintentar</button>
            </div>
        );
    }

    const anyConfig = Object.values(data.configs)[0];
    const positions = anyConfig?.positions || [];
    const drafts = data.submissions.filter(s => s.status === 'borrador');
    const sent = data.submissions.filter(s => s.status !== 'borrador');

    return (
        <div className="space-y-6">
            {notice && (
                <div className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${notice.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'}`}>
                    {notice.kind === 'ok' ? <CheckCircle2 size={17} className="mt-0.5 shrink-0" /> : <AlertCircle size={17} className="mt-0.5 shrink-0" />}
                    <span>{notice.text}</span>
                </div>
            )}

            <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-bold text-slate-900">Mis clubes</h2>
                    <div className="flex gap-2">
                        <button type="button" onClick={load} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-white"><RefreshCw size={14} /> Actualizar</button>
                        <RequestAccess token={token} district={Object.keys(data.configs)[0]} onDone={(m) => { setNotice({ kind: 'ok', text: m }); load(); }} />
                    </div>
                </div>
                {data.clubs.length === 0 ? (
                    <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
                        <Building2 className="mx-auto mb-3" size={36} style={{ color: BLUE }} />
                        <h3 className="mb-1 text-lg font-bold text-slate-900">Todavía no representas a ningún club</h3>
                        <p className="text-sm text-slate-600">Solicita acceso a tu club, recupera un registro anterior o diligencia el <a href="/clubes/registro" className="font-bold underline" style={{ color: BLUE }}>formulario del Directorio</a>. El distrito aprueba cada representación.</p>
                    </div>
                ) : data.clubs.map(c => (
                    <ClubCardView key={c.id} c={c} positions={positions} busy={busyId === c.profileId} onUpdate={startUpdate} />
                ))}
            </section>

            {(drafts.length > 0 || sent.length > 0) && (
                <section className="space-y-3">
                    <h2 className="text-lg font-bold text-slate-900">Mis borradores y solicitudes</h2>
                    {[...drafts, ...sent].map(s => (
                        <article key={s.id} className="rounded-2xl bg-white p-5 shadow-sm">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <h3 className="font-bold text-slate-900">{s.clubName || 'Club sin nombre'}</h3>
                                    <p className="text-[13px] text-slate-500">
                                        {s.submissionType === 'update' ? 'Actualización' : 'Registro'}
                                        {s.trackingNumber ? ` · ${s.trackingNumber}` : ''} · {fmt(s.updatedAt)}
                                        {s.claimedVia ? ' · recuperada' : ''}
                                    </p>
                                </div>
                                <span className={`inline-flex items-center rounded-full px-3 py-1 text-[12px] font-bold ${s.status === 'aprobada' ? 'bg-emerald-50 text-emerald-800' : s.status === 'correcciones_solicitadas' ? 'bg-amber-50 text-amber-800' : s.status === 'rechazada' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700'}`}>{s.statusLabel}</span>
                            </div>
                            {s.status === 'borrador' && (
                                <div className="mt-3">
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${s.progress}%`, background: BLUE }} /></div>
                                    <p className="mt-1 text-[12px] text-slate-500">{s.progress}% del formulario</p>
                                </div>
                            )}
                            {s.feedback && (
                                <p className={`mt-3 rounded-xl px-4 py-3 text-sm ${s.status === 'correcciones_solicitadas' ? 'border border-amber-200 bg-amber-50 text-amber-900' : 'bg-slate-50 text-slate-700'}`}>
                                    {s.status === 'correcciones_solicitadas' && <strong className="block">El administrador ha solicitado algunos ajustes:</strong>}
                                    {s.feedback}
                                </p>
                            )}
                            {s.status === 'aprobada' && <p className="mt-3 text-sm text-emerald-800">La información de tu club ha sido actualizada en el Directorio Distrital.</p>}
                            {s.status === 'recibida' && <p className="mt-3 flex items-center gap-1.5 text-sm text-slate-600"><Clock size={14} /> Esperando la revisión del distrito. Lo publicado sigue igual hasta que se apruebe.</p>}
                            <div className="mt-4 flex flex-wrap gap-2">
                                {s.status === 'borrador' && s.draftToken && (
                                    <button type="button" onClick={() => goToForm(s.draftToken!)} className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold text-white" style={{ background: BLUE }}><FileText size={15} /> Continuar</button>
                                )}
                                {s.status === 'correcciones_solicitadas' && (
                                    <button type="button" disabled={busyId === s.id} onClick={() => reopen(s.id)} className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-60" style={{ background: BLUE }}>
                                        {busyId === s.id ? <Loader2 size={15} className="animate-spin" /> : <PencilLine size={15} />} Corregir y reenviar
                                    </button>
                                )}
                                {s.status === 'borrador' && (
                                    <button type="button" disabled={busyId === s.id} onClick={() => discard(s.id)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-50"><Trash2 size={14} /> Descartar</button>
                                )}
                            </div>
                        </article>
                    ))}
                </section>
            )}

            {(anyConfig?.historicalRecovery ?? true) && (
                <RecoverBox token={token} email={data.account.email} startOpen={wantsRecover}
                    onDone={(m) => setNotice({ kind: 'ok', text: m })} />
            )}

            {data.activity.length > 0 && (
                <section className="rounded-2xl bg-white p-6 shadow-sm">
                    <h2 className="mb-3 text-base font-bold text-slate-900">Actividad reciente</h2>
                    <ul className="space-y-2 text-sm text-slate-700">
                        {data.activity.map((a, i) => (
                            <li key={i} className="flex flex-wrap gap-x-2">
                                <span className="text-slate-400">{fmt(a.at)}</span>
                                <span>{ACTIVITY_LABELS[a.type] || a.type}{a.club ? ` — ${a.club}` : ''}{a.reason ? ` (${a.reason})` : ''}</span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
};

export default MiClubPanel;
