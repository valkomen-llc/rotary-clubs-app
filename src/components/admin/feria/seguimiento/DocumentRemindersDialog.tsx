// ════════════════════════════════════════════════════════════════════
// Recordatorios de documentación (v4.1332)
//
// 1. Elegir a quién: selección, todos los incompletos, sólo Formulación, sólo
//    FDD o sólo documentos.
// 2. VISTA PREVIA: el servidor arma el plan —quién lo recibe, quién no y por
//    qué— y el correo real del primer destinatario. Nada sale todavía.
// 3. Confirmación explícita → envío. Un correo por responsable (con todos sus
//    proyectos), registrado antes de salir; fallidos con su error y reintento.
// ════════════════════════════════════════════════════════════════════
import React, { useEffect, useState } from 'react';
import { X, Loader2, Mail, Send, RefreshCw, CheckCircle2, AlertTriangle, ListChecks, MessageCircle, ExternalLink, Settings } from 'lucide-react';
import WhatsAppChannelCard from './WhatsAppChannelCard';
import CopyRecipientsField, { addCopies } from './CopyRecipientsField';
import { toast } from 'sonner';
import { docRequest, fmtDay, fmtDayTime, TONE_CLS } from '../../../../lib/documentTracking';

interface Props {
    eventId: string;
    selectedIds: string[];
    scopes: { key: string; label: string }[];
    /** v4.1455 — Alcance con el que abre (p. ej. «presentacion» desde su tarjeta). */
    initialScope?: string;
    /** v4.1462 — Qué se le pide al club: presentación, video o ambos (o todo lo pendiente). */
    initialFocus?: 'presentation' | 'video' | 'both' | null;
    /** v4.1462 — Puede configurar la línea y la plantilla de WhatsApp. */
    canConfig?: boolean;
    onClose: () => void;
    onSent: () => void;
}
interface PlanItem { id: string; publicRef: string; projectName: string; clubName: string; email: string; overallPct: number; pending: string[]; send: boolean; code: string | null; reason: string | null; reminderCount: number; lastReminderAt: string | null }
interface Plan {
    preview: true; plan: PlanItem[]; recipients: { email: string; name: string; projects: { id: string; publicRef: string; projectName: string }[] }[];
    willSend: number; projects: number; skipped: number; sample: { to: string; subject: string; html: string } | null;
    deadline: string | null; limits: { enabled: boolean; minDays: number; max: number };
    channels?: string[]; focus?: string | null; copies?: string[];
    noEmail?: { id: string; publicRef: string; projectName: string; reason: string }[];
    whatsapp?: { ready: boolean; status: { label: string } | null; line: { label: string; phone: string | null } | null; willSend: number;
        skipped: { id: string; publicRef: string; projectName: string; reason: string }[]; sample: { to: string; text: string } | null } | null;
}
// v4.1463 — Las plantillas que se ELIGEN (se administran en sus módulos).
interface NotifyTemplates {
    email: { templates: { id: string; name: string; subject: string }[]; byFocus: Record<string, string | null>; manageUrl: string };
    whatsapp: { status: { key: string; label: string; ready: boolean }; line: { label: string; phone: string | null } | null;
        templates: { name: string; displayName: string; focus: string; status: { key: string; label: string; ready: boolean }; preview: string }[] };
    seedError: string | null;
}
const focusKey = (f: string) => (f === 'presentation' || f === 'video' || f === 'both' ? f : 'all');
const FOCUS_OPTIONS: { key: '' | 'presentation' | 'video' | 'both'; label: string }[] = [
    { key: '', label: 'Todo lo pendiente' },
    { key: 'presentation', label: 'La presentación' },
    { key: 'video', label: 'El video' },
    { key: 'both', label: 'La presentación y el video' },
];
interface LogRow { id: string; channel?: string; recipient: string; status: string; error: string | null; attempts: number; sentAt: string | null; createdAt: string; actorName: string | null; submissionIds: string[]; snapshot: any }

const DocumentRemindersDialog: React.FC<Props> = ({ eventId, selectedIds, scopes, initialScope, initialFocus = null, canConfig = false, onClose, onSent }) => {
    const [view, setView] = useState<'nuevo' | 'registro'>('nuevo');
    const [scope, setScope] = useState(initialScope || (selectedIds.length ? 'seleccion' : 'incompletos'));
    const [plan, setPlan] = useState<Plan | null>(null);
    const [busy, setBusy] = useState(false);
    const [checked, setChecked] = useState(false);
    const [result, setResult] = useState<any>(null);
    const [log, setLog] = useState<LogRow[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    // v4.1462 — Canales y foco.
    const [useEmail, setUseEmail] = useState(true);
    const [useWa, setUseWa] = useState(false);
    const [focus, setFocus] = useState<'' | 'presentation' | 'video' | 'both'>(initialFocus || '');
    const channels = [useEmail && 'email', useWa && 'whatsapp'].filter(Boolean) as string[];
    const [tpls, setTpls] = useState<NotifyTemplates | null>(null);
    const [emailTpl, setEmailTpl] = useState<string>('');
    const [waTpl, setWaTpl] = useState<string>('');
    const loadTemplates = () => docRequest<NotifyTemplates>('/plantillas', eventId).then(setTpls).catch(() => setTpls(null));
    useEffect(() => { loadTemplates(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [eventId]);
    // La plantilla de cada canal sigue al foco elegido (la de fábrica de ese foco).
    useEffect(() => {
        if (!tpls) return;
        const k = focusKey(focus);
        setEmailTpl(tpls.email.byFocus[k] || tpls.email.byFocus.all || '');
        const wa = tpls.whatsapp.templates.find(t => t.focus === k);
        setWaTpl(wa?.name || '');
    }, [tpls, focus]);
    const waSelected = tpls?.whatsapp.templates.find(t => t.name === waTpl) || null;
    // v4.1471 — Personas adicionales que reciben copia del correo.
    const [copies, setCopies] = useState<string[]>([]);
    const [copyDraft, setCopyDraft] = useState('');
    const [copyError, setCopyError] = useState<string | null>(null);
    const reset = () => { setPlan(null); setResult(null); setChecked(false); };
    useEffect(() => { if (tpls && !tpls.whatsapp.status.ready) setUseWa(false); }, [tpls]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const loadLog = () => docRequest<{ reminders: LogRow[] }>('/recordatorios', eventId).then(d => setLog(d.reminders)).catch(e => setError(e?.message));
    useEffect(() => { if (view === 'registro') loadLog(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [view]);

    const preview = async () => {
        // Lo escrito sin pulsar «Agregar» también cuenta.
        const added = addCopies(copies, useEmail ? copyDraft : '');
        if (added.error) { setCopyError(added.error); return; }
        setCopies(added.list); if (useEmail) setCopyDraft(''); setCopyError(null);
        setBusy(true); setError(null); setPlan(null); setChecked(false); setResult(null);
        try {
            setPlan(await docRequest<Plan>('/recordatorios', eventId, { method: 'POST', body: JSON.stringify({ scope, ids: scope === 'seleccion' ? selectedIds : [], channels, focus: focus || null, emailTemplateId: emailTpl || null, waTemplate: waTpl || null, copies: useEmail ? added.list : [] }) }));
        } catch (e: any) { setError(e?.message || 'No se pudo preparar la vista previa.'); }
        finally { setBusy(false); }
    };
    const send = async () => {
        if (!plan || !checked) return;
        setBusy(true); setError(null);
        try {
            const r = await docRequest('/recordatorios', eventId, { method: 'POST', body: JSON.stringify({ scope, ids: scope === 'seleccion' ? selectedIds : [], channels, focus: focus || null, emailTemplateId: emailTpl || null, waTemplate: waTpl || null, copies: plan.copies || [], confirm: true }) });
            setResult(r); setPlan(null);
            toast.success(`Notificaciones enviadas: ${r.sent}${r.failed ? ` · ${r.failed} fallida(s)` : ''}.`);
            onSent();
        } catch (e: any) { setError(e?.message || 'No se pudo enviar.'); }
        finally { setBusy(false); }
    };
    const retry = async (id: string) => {
        try {
            const r = await docRequest(`/recordatorios/${id}/reintentar`, eventId, { method: 'POST', body: '{}' });
            toast[r.status === 'sent' ? 'success' : 'error'](r.status === 'sent' ? 'Reenviado.' : r.status === 'cancelled' ? 'La documentación ya está completa: no se reintentó.' : (r.error || 'Volvió a fallar.'));
            loadLog(); onSent();
        } catch (e: any) { toast.error(e?.message || 'No se pudo reintentar.'); }
    };

    const skipped = plan?.plan.filter(p => !p.send) || [];
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3" role="dialog" aria-modal="true" aria-labelledby="doc-rem-title" onClick={onClose}>
            <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
                <header className="flex items-center gap-3 border-b border-slate-200 px-5 py-3">
                    <Mail size={18} className="text-[#17458F]" />
                    <h2 id="doc-rem-title" className="text-base font-bold text-slate-900">Notificaciones de documentación</h2>
                    <div role="tablist" className="ml-auto flex gap-1">
                        <button role="tab" aria-selected={view === 'nuevo'} onClick={() => setView('nuevo')} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${view === 'nuevo' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>Nuevo envío</button>
                        <button role="tab" aria-selected={view === 'registro'} onClick={() => setView('registro')} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${view === 'registro' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>Registro de envíos</button>
                    </div>
                    <button onClick={onClose} aria-label="Cerrar" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
                </header>

                <div className="flex-1 overflow-y-auto p-5">
                    {error && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}

                    {view === 'nuevo' && (
                        <>
                            <fieldset>
                                <legend className="text-sm font-semibold text-slate-800">¿A quién?</legend>
                                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                    {scopes.map(s => {
                                        const disabled = s.key === 'seleccion' && !selectedIds.length;
                                        return (
                                            <label key={s.key} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${scope === s.key ? 'border-[#17458F] bg-sky-50' : 'border-slate-200'} ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
                                                <input type="radio" name="scope" value={s.key} checked={scope === s.key} disabled={disabled} onChange={() => { setScope(s.key); reset(); }} className="mt-0.5" />
                                                <span>{s.label}{s.key === 'seleccion' && <span className="block text-xs text-slate-500">{selectedIds.length ? `${selectedIds.length} proyecto(s) marcado(s)` : 'Marca proyectos en el detalle por club o activa «Seleccionar» en la tabla'}</span>}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </fieldset>
                            <fieldset className="mt-4">
                                <legend className="text-sm font-semibold text-slate-800">¿Qué se les pide?</legend>
                                <div className="mt-2 flex flex-wrap gap-2">
                                    {FOCUS_OPTIONS.map(o => (
                                        <label key={o.key || 'all'} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${focus === o.key ? 'border-[#17458F] bg-sky-50 font-semibold text-[#17458F]' : 'border-slate-200 text-slate-700'}`}>
                                            <input type="radio" name="focus" className="sr-only" checked={focus === o.key} onChange={() => { setFocus(o.key); reset(); }} />{o.label}
                                        </label>
                                    ))}
                                </div>
                                <p className="mt-1 text-xs text-slate-500">El asunto y el mensaje se enfocan en eso. Un proyecto marcado que ya lo entregó no recibe nada.</p>
                            </fieldset>
                            <fieldset className="mt-4">
                                <legend className="text-sm font-semibold text-slate-800">¿Por qué canal y con qué plantilla?</legend>
                                <div className="mt-2 grid gap-2 md:grid-cols-2">
                                    <div className={`rounded-lg border p-3 text-sm ${useEmail ? 'border-[#17458F] bg-sky-50/60' : 'border-slate-200'}`}>
                                        <label className="flex cursor-pointer items-center gap-2 font-semibold">
                                            <input type="checkbox" checked={useEmail} onChange={e => { setUseEmail(e.target.checked); reset(); }} /> <Mail size={14} /> Correo electrónico
                                        </label>
                                        <select aria-label="Plantilla de correo" value={emailTpl} disabled={!useEmail} onChange={e => { setEmailTpl(e.target.value); reset(); }}
                                            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm disabled:opacity-50">
                                            {(tpls?.email.templates || []).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                                            <option value="">Formato integrado de la Feria</option>
                                        </select>
                                        <p className="mt-1 text-xs text-slate-500">
                                            Plantillas activas de <strong>Marketing por Correo → Plantillas</strong>.{' '}
                                            {emailTpl ? (
                                                <a href={`/admin/email-marketing?plantilla=${encodeURIComponent(emailTpl)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-[#17458F] underline">
                                                    Editar diseño <ExternalLink size={10} />
                                                </a>
                                            ) : (
                                                <a href="/admin/email-marketing?tab=plantillas" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-[#17458F] underline">Ir a Plantillas <ExternalLink size={10} /></a>
                                            )}
                                        </p>
                                        {tpls?.seedError && <p className="mt-1 text-xs text-red-700">{tpls.seedError}</p>}
                                    </div>
                                    <div className={`rounded-lg border p-3 text-sm ${useWa ? 'border-emerald-600 bg-emerald-50/60' : 'border-slate-200'}`}>
                                        <label className={`flex items-center gap-2 font-semibold ${tpls?.whatsapp.status.ready ? 'cursor-pointer' : 'opacity-60'}`}>
                                            <input type="checkbox" checked={useWa} disabled={!tpls?.whatsapp.status.ready} onChange={e => { setUseWa(e.target.checked); reset(); }} /> <MessageCircle size={14} /> WhatsApp
                                            {!tpls?.whatsapp.status.ready && <span className="text-xs font-normal text-slate-500">(no disponible aún)</span>}
                                        </label>
                                        <select aria-label="Plantilla de WhatsApp" value={waTpl} disabled={!useWa} onChange={e => { setWaTpl(e.target.value); reset(); }}
                                            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm disabled:opacity-50">
                                            {(tpls?.whatsapp.templates || []).map(t => <option key={t.name} value={t.name} disabled={!t.status.ready}>{t.displayName}{t.status.ready ? '' : ` — ${t.status.label}`}</option>)}
                                        </select>
                                        <p className="mt-1 text-xs text-slate-500">
                                            {tpls?.whatsapp.line ? <>Desde <strong>{tpls.whatsapp.line.label}</strong>. </> : null}
                                            {waSelected && !waSelected.status.ready ? <span className="text-amber-700">Esta plantilla aún no está aprobada por Meta.</span> : tpls?.whatsapp.status.label}
                                        </p>
                                    </div>
                                </div>
                                {useEmail && (
                                    <CopyRecipientsField list={copies} draft={copyDraft} error={copyError}
                                        onDraft={v => { setCopyDraft(v); setCopyError(null); if (plan) reset(); }}
                                        onError={setCopyError}
                                        onList={l => { setCopies(l); setCopyError(null); reset(); }} />
                                )}
                                {canConfig && (
                                    <details className="mt-2 rounded-lg border border-slate-200 px-3 py-2" onToggle={e => { if (!(e.target as HTMLDetailsElement).open) loadTemplates(); }}>
                                        <summary className="cursor-pointer text-xs font-semibold text-slate-700"><Settings size={12} className="mr-1 inline" />Configurar WhatsApp (línea de la Feria y plantillas en Meta)</summary>
                                        <div className="mt-2"><WhatsAppChannelCard eventId={eventId} canConfig={canConfig} onChange={c => { if (c) loadTemplates(); }} /></div>
                                    </details>
                                )}
                            </fieldset>
                            <p className="mt-3 text-xs text-slate-500">Sólo reciben quienes ya postularon, no están archivados, retirados ni rechazados, tienen algo pendiente y pueden editar sus formularios. Un responsable con varios proyectos recibe UN correo con el detalle de cada uno. El intervalo mínimo y el tope por proyecto los fija la configuración.</p>
                            <div className="mt-3 flex justify-end">
                                <button onClick={preview} disabled={busy || !channels.length} className="inline-flex items-center gap-1.5 rounded-lg border border-[#17458F] px-4 py-2 text-sm font-semibold text-[#17458F] hover:bg-sky-50 disabled:opacity-50">
                                    {busy && !plan ? <Loader2 size={14} className="animate-spin" /> : <ListChecks size={14} />} Preparar vista previa
                                </button>
                            </div>

                            {plan && (
                                <div className="mt-4 space-y-4">
                                    <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                                        <div className="rounded-xl bg-sky-50 p-3"><p className="text-2xl font-extrabold text-sky-700">{plan.willSend}</p><p className="text-xs text-sky-800">correo(s) a enviar{plan.projects ? ` · ${plan.projects} proyecto(s)` : ''}</p></div>
                                        <div className="rounded-xl bg-emerald-50 p-3"><p className="text-2xl font-extrabold text-emerald-700">{plan.whatsapp ? plan.whatsapp.willSend : '—'}</p><p className="text-xs text-emerald-800">WhatsApp a enviar</p></div>
                                        <div className="rounded-xl bg-slate-100 p-3"><p className="text-2xl font-extrabold text-slate-700">{plan.skipped}</p><p className="text-xs text-slate-600">proyecto(s) que no lo recibirán</p></div>
                                        <div className="rounded-xl bg-amber-50 p-3"><p className="text-2xl font-extrabold text-amber-700">{(plan.noEmail?.length || 0) + (plan.whatsapp?.skipped.length || 0)}</p><p className="text-xs text-amber-800">sin correo o sin WhatsApp</p></div>
                                    </div>
                                    <p className="text-xs text-slate-500">Fecha límite en el correo: <strong>{plan.deadline ? fmtDay(plan.deadline) : 'sin fecha (no se menciona ninguna)'}</strong> · Intervalo mínimo {plan.limits.minDays} día(s) · máximo {plan.limits.max} por proyecto.</p>
                                    {plan.recipients.length > 0 && (
                                        <details open className="rounded-xl border border-slate-200 p-3 text-sm">
                                            <summary className="cursor-pointer font-semibold text-slate-800">Destinatarios ({plan.recipients.length})</summary>
                                            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
                                                {plan.recipients.map(r => <li key={r.email}><strong>{r.email}</strong>{r.name ? ` · ${r.name}` : ''} — {r.projects.map(p => `${p.publicRef} ${p.projectName}`).join(' · ')}</li>)}
                                            </ul>
                                        </details>
                                    )}
                                    {(plan.copies?.length || 0) > 0 && (
                                        <p className="rounded-xl border border-slate-200 p-3 text-sm text-slate-700"><strong>Reciben copia ({plan.copies!.length}):</strong> <span className="break-words">{plan.copies!.join(', ')}</span></p>
                                    )}
                                    {skipped.length > 0 && (
                                        <details className="rounded-xl border border-slate-200 p-3 text-sm">
                                            <summary className="cursor-pointer font-semibold text-slate-800">No lo recibirán ({skipped.length})</summary>
                                            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs text-slate-600">
                                                {skipped.map(p => <li key={p.id}>{p.publicRef} · {p.projectName} — {p.reason}</li>)}
                                            </ul>
                                        </details>
                                    )}
                                    {((plan.noEmail?.length || 0) + (plan.whatsapp?.skipped.length || 0)) > 0 && (
                                        <details className="rounded-xl border border-amber-200 p-3 text-sm">
                                            <summary className="cursor-pointer font-semibold text-amber-900">Sin canal disponible</summary>
                                            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-slate-600">
                                                {(plan.noEmail || []).map(p => <li key={`e-${p.id}`}><Mail size={10} className="mr-1 inline" />{p.publicRef} · {p.projectName} — {p.reason}</li>)}
                                                {(plan.whatsapp?.skipped || []).map(p => <li key={`w-${p.id}`}><MessageCircle size={10} className="mr-1 inline" />{p.publicRef} · {p.projectName} — {p.reason}</li>)}
                                            </ul>
                                        </details>
                                    )}
                                    {plan.sample && (
                                        <div className="rounded-xl border border-slate-200">
                                            <p className="border-b border-slate-200 px-3 py-2 text-xs text-slate-600"><strong>Vista previa del correo</strong>{(plan as any).emailTemplate ? ` · Plantilla: ${(plan as any).emailTemplate.name}` : ' · Formato integrado'} · Para: {plan.sample.to} · Asunto: {plan.sample.subject}</p>
                                            <iframe title="Vista previa del correo" sandbox="" srcDoc={plan.sample.html} className="h-96 w-full" />
                                        </div>
                                    )}
                                    {plan.whatsapp?.sample && (
                                        <div className="rounded-xl border border-slate-200 p-3">
                                            <p className="text-xs text-slate-600"><strong>Vista previa de WhatsApp</strong>{(plan.whatsapp as any).template ? ` · ${(plan.whatsapp as any).template.displayName}` : ''} · Para: {plan.whatsapp.sample.to}{plan.whatsapp.line ? ` · Desde: ${plan.whatsapp.line.label}` : ''}</p>
                                            <div className="mt-2 max-w-md whitespace-pre-wrap rounded-xl rounded-tl-none bg-[#DCF8C6] px-3 py-2 text-[13px] text-slate-800 shadow-sm">{plan.whatsapp.sample.text}</div>
                                        </div>
                                    )}
                                    {(plan.willSend > 0 || (plan.whatsapp?.willSend || 0) > 0) ? (
                                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                                            <label className="flex items-center gap-2 text-sm text-amber-900">
                                                <input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} />
                                                Revisé la vista previa y autorizo enviar {[plan.willSend ? `${plan.willSend} correo(s)` : '', plan.whatsapp?.willSend ? `${plan.whatsapp.willSend} WhatsApp` : ''].filter(Boolean).join(' y ')}{plan.copies?.length ? `, más ${plan.copies.length} copia(s)` : ''}.
                                            </label>
                                            <button onClick={send} disabled={!checked || busy} className="inline-flex items-center gap-1.5 rounded-lg bg-[#17458F] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                                                {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Confirmar y enviar
                                            </button>
                                        </div>
                                    ) : <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">No hay a quién enviar una notificación ahora por los canales elegidos.</p>}
                                </div>
                            )}

                            {result && (
                                <div className="mt-4 rounded-xl border border-slate-200 p-3 text-sm">
                                    <p className="font-semibold text-slate-800">Resultado: {result.sent} enviado(s){result.failed ? `, ${result.failed} fallido(s)` : ''}{result.duplicates ? `, ${result.duplicates} omitido(s) por duplicado` : ''}.</p>
                                    <ul className="mt-2 space-y-1 text-xs">
                                        {(result.outcomes || []).map((o: any, i: number) => (
                                            <li key={i} className="flex items-center gap-1.5">
                                                {o.status === 'sent' ? <CheckCircle2 size={12} className="text-emerald-600" /> : <AlertTriangle size={12} className="text-amber-600" />}
                                                {o.channel === 'whatsapp' ? <MessageCircle size={11} className="text-emerald-700" /> : <Mail size={11} className="text-sky-700" />}
                                                {o.email || o.phone} · {o.status === 'sent' ? 'Enviado' : o.status === 'duplicate' ? 'Ya enviado hoy (no se repitió)' : `Fallido: ${o.error}`}
                                            </li>
                                        ))}
                                    </ul>
                                    {(result.copies || []).length > 0 && (
                                        <>
                                            <p className="mt-3 font-semibold text-slate-800">Copias</p>
                                            <ul className="mt-1 space-y-1 text-xs">
                                                {result.copies.map((c: any) => (
                                                    <li key={c.email} className="flex items-center gap-1.5">
                                                        {c.status === 'sent' ? <CheckCircle2 size={12} className="text-emerald-600" /> : <AlertTriangle size={12} className="text-amber-600" />}
                                                        {c.email} · {c.status === 'sent' ? 'Copia enviada' : c.status === 'skipped' ? c.error : `Fallida: ${c.error}`}
                                                    </li>
                                                ))}
                                            </ul>
                                        </>
                                    )}
                                    {(result.failed > 0 || (result.copies || []).some((c: any) => c.status === 'failed')) && <button onClick={() => setView('registro')} className="mt-2 text-xs font-semibold text-[#17458F] underline">Ver el registro y reintentar</button>}
                                </div>
                            )}
                        </>
                    )}

                    {view === 'registro' && (
                        !log ? <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={14} className="animate-spin" /> Cargando…</p>
                            : !log.length ? <p className="text-sm text-slate-500">Todavía no se ha enviado ninguna notificación de documentación en esta edición.</p>
                                : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[640px] text-xs">
                                            <thead className="bg-slate-50 text-left uppercase tracking-wide text-slate-500">
                                                <tr><th className="px-2 py-2">Fecha</th><th className="px-2 py-2">Canal</th><th className="px-2 py-2">Destinatario</th><th className="px-2 py-2">Proyectos</th><th className="px-2 py-2">Estado</th><th className="px-2 py-2">Por</th><th className="px-2 py-2" /></tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {log.map(r => (
                                                    <tr key={r.id}>
                                                        <td className="whitespace-nowrap px-2 py-2">{fmtDayTime(r.sentAt || r.createdAt)}</td>
                                                        <td className="px-2 py-2">{r.channel === 'whatsapp' ? 'WhatsApp' : r.channel === 'email_copy' ? 'Copia del correo' : 'Correo'}</td>
                                                        <td className="px-2 py-2">{r.recipient}</td>
                                                        <td className="px-2 py-2">{(r.snapshot?.projects || []).map((p: any) => (p.overallPct !== undefined ? `${p.publicRef} (${p.overallPct} %)` : p.publicRef)).join(' · ') || (r.channel === 'email_copy' ? '—' : r.submissionIds.length)}</td>
                                                        <td className="px-2 py-2">
                                                            <span className={`inline-block rounded-full px-1.5 py-0.5 font-semibold ring-1 ${r.status === 'sent' ? TONE_CLS.emerald : r.status === 'failed' ? TONE_CLS.red : TONE_CLS.slate}`}>{r.status === 'sent' ? 'Enviado' : r.status === 'failed' ? 'Fallido' : r.status === 'cancelled' ? 'Cancelado' : 'En cola'}</span>
                                                            {r.error && <span className="block text-red-700">{r.error}</span>}
                                                            {r.attempts > 1 && <span className="block text-slate-400">{r.attempts} intentos</span>}
                                                        </td>
                                                        <td className="px-2 py-2">{r.actorName || '—'}</td>
                                                        <td className="px-2 py-2">{r.status === 'failed' && <button onClick={() => retry(r.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"><RefreshCw size={11} /> Reintentar</button>}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )
                    )}
                </div>
            </div>
        </div>
    );
};

export default DocumentRemindersDialog;
