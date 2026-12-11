// Proveedor de correo DEL SITIO (v4.1442). Cada organización envía sus
// campañas con su propio proveedor y sus credenciales; aquí se configuran,
// se verifican y se prueban. La credencial nunca vuelve al navegador: el
// servidor sólo dice si hay una guardada.
import React, { useCallback, useEffect, useState } from 'react';
import {
    Server, CheckCircle2, AlertTriangle, RefreshCw, Send, Save, ShieldCheck, Clock, Mail,
    PlugZap, Unplug, Webhook, Copy, Info, KeyRound, History,
} from 'lucide-react';
import { toast } from 'sonner';
import { leerJson } from '../../../lib/leerJson';

const API = import.meta.env.VITE_API_URL || '/api';
const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem('rotary_token')}` });
const jsonHeaders = () => ({ 'Content-Type': 'application/json', ...authHeaders() });

export interface ProviderView {
    configured: boolean;
    provider: 'resend' | 'smtp' | null;
    smtpPreset?: string | null;
    host?: string | null;
    port?: number | null;
    username?: string | null;
    fromName?: string;
    fromEmail?: string;
    replyTo?: string;
    sendingDomain?: string | null;
    domainStatus?: string | null;
    ratePerSecond?: number | null;
    dailyLimit?: number | null;
    status: 'unconfigured' | 'pending' | 'connected' | 'error';
    statusLabel: string;
    lastVerifiedAt?: string | null;
    lastError?: string | null;
    hasSecret: boolean;
    hasWebhookSecret: boolean;
    webhookUrl?: string | null;
    delegated?: boolean;
}
export interface SendingState {
    mode: 'central' | 'own' | 'delegated' | 'none';
    canSend: boolean;
    code: string | null;
    reason: string | null;
    isCentral: boolean;
    provider: ProviderView;
    presets?: Record<string, { label: string; host: string; port: number; hint?: string }>;
}
interface AuditEvent { id: string; action: string; actorEmail?: string | null; actorRole?: string | null; detail?: Record<string, unknown>; createdAt: string; }

const inputCls = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-rotary-blue outline-none';
const labelCls = 'block text-[11px] font-bold text-gray-500 uppercase tracking-wide mb-1';
const cardCls = 'bg-white rounded-2xl border border-gray-100 shadow-sm p-5';

const STATUS_CLS: Record<string, string> = {
    connected: 'bg-emerald-100 text-emerald-700',
    pending: 'bg-amber-100 text-amber-700',
    error: 'bg-rose-100 text-rose-700',
    unconfigured: 'bg-gray-100 text-gray-500',
};

const ACTION_LABEL: Record<string, string> = {
    provider_configured: 'Proveedor configurado',
    provider_updated: 'Configuración actualizada',
    provider_verified: 'Conexión verificada',
    provider_verify_failed: 'La verificación falló',
    provider_domain_pending: 'Dominio pendiente de autenticar',
    provider_restricted_key: 'Clave de sólo envío: falta el correo de prueba',
    provider_test_sent: 'Correo de prueba enviado',
    provider_test_failed: 'El correo de prueba falló',
    provider_rejected: 'El proveedor rechazó un envío',
    provider_disconnected: 'Proveedor desconectado',
    delegation_granted: 'Envío delegado autorizado por Club Platform',
    delegation_revoked: 'Envío delegado retirado',
    delegation_migrated: 'Envío delegado conservado (migración)',
    campaign_paused: 'Campaña detenida',
    campaign_cancelled: 'Envío cancelado',
    scheduled_waiting_provider: 'Campaña programada en espera del proveedor',
    support_audit_viewed: 'Registro consultado por soporte',
};

export const ProviderStatusBadge: React.FC<{ status: string; label?: string }> = ({ status, label }) => (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${STATUS_CLS[status] || STATUS_CLS.unconfigured}`}>
        {status === 'connected' ? <CheckCircle2 className="w-3 h-3" /> : status === 'error' ? <AlertTriangle className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
        {label || status}
    </span>
);

interface FormState {
    provider: 'resend' | 'smtp';
    smtpPreset: string;
    host: string;
    port: string;
    username: string;
    secret: string;
    fromName: string;
    fromEmail: string;
    replyTo: string;
    webhookSecret: string;
    ratePerSecond: string;
    dailyLimit: string;
}

const toForm = (p?: ProviderView | null): FormState => ({
    provider: p?.provider === 'smtp' ? 'smtp' : 'resend',
    smtpPreset: p?.smtpPreset || 'brevo',
    host: p?.host || '',
    port: p?.port ? String(p.port) : '587',
    username: p?.username || '',
    secret: '',
    fromName: p?.fromName || '',
    fromEmail: p?.fromEmail || '',
    replyTo: p?.replyTo || '',
    webhookSecret: '',
    ratePerSecond: p?.ratePerSecond ? String(p.ratePerSecond) : '',
    dailyLimit: p?.dailyLimit ? String(p.dailyLimit) : '',
});

const SiteProviderSettings: React.FC<{ onChange?: (s: SendingState) => void }> = ({ onChange }) => {
    const [state, setState] = useState<SendingState | null>(null);
    const [form, setForm] = useState<FormState>(toForm(null));
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<'' | 'save' | 'verify' | 'test' | 'disconnect'>('');
    const [testTo, setTestTo] = useState('');
    const [events, setEvents] = useState<AuditEvent[]>([]);
    const [notice, setNotice] = useState<string | null>(null);

    const apply = useCallback((s: SendingState, keepForm = false) => {
        setState((prev) => ({ ...s, presets: s.presets || prev?.presets }));
        if (!keepForm) setForm(toForm(s.provider));
        onChange?.(s);
    }, [onChange]);

    const loadAudit = useCallback(async () => {
        try {
            const r = await fetch(`${API}/email-marketing/provider/audit?limit=12`, { headers: authHeaders(), signal: AbortSignal.timeout(20000) });
            const { data: d } = await leerJson<{ events?: AuditEvent[] }>(r);
            if (r.ok) setEvents(d?.events || []);
        } catch { /* el registro es informativo */ }
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const r = await fetch(`${API}/email-marketing/provider`, { headers: authHeaders(), signal: AbortSignal.timeout(20000) });
            const { data: d } = await leerJson<SendingState & { error?: string }>(r);
            if (!r.ok || !d) throw new Error(d?.error || 'No se pudo cargar el proveedor de correo');
            apply(d);
            loadAudit();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo cargar el proveedor de correo');
        } finally {
            setLoading(false);
        }
    }, [apply, loadAudit]);

    useEffect(() => { load(); }, [load]);

    const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
    const presets = state?.presets || {};

    const pickPreset = (key: string) => {
        const p = presets[key];
        set({ smtpPreset: key, ...(p && key !== 'custom' ? { host: p.host, port: String(p.port) } : {}) });
    };

    const call = async (kind: 'save' | 'verify' | 'test' | 'disconnect') => {
        setBusy(kind);
        setNotice(null);
        try {
            const url = `${API}/email-marketing/provider${kind === 'verify' ? '/verify' : kind === 'test' ? '/test' : ''}`;
            const method = kind === 'save' ? 'PUT' : kind === 'disconnect' ? 'DELETE' : 'POST';
            const body = kind === 'save'
                ? JSON.stringify({ ...form, port: Number(form.port) || 0 })
                : kind === 'test' ? JSON.stringify({ to: testTo.trim() }) : undefined;
            const r = await fetch(url, { method, headers: jsonHeaders(), body, signal: AbortSignal.timeout(60000) });
            const { data: d } = await leerJson<SendingState & { error?: string; result?: { ok: boolean; message?: string } }>(r);
            if (d?.provider) apply(d, false);
            if (!r.ok) throw new Error(d?.error || 'No se pudo completar la acción');
            if (kind === 'save') toast.success('Proveedor guardado. Verifica la conexión para poder enviar.');
            if (kind === 'verify') {
                setNotice(d?.result?.message || null);
                if (d?.result?.ok) toast.success('Conexión verificada'); else toast.warning(d?.result?.message || 'La conexión no quedó verificada');
            }
            if (kind === 'test') toast.success(`Correo de prueba enviado a ${testTo.trim()}`);
            if (kind === 'disconnect') toast.success('Proveedor desconectado');
            loadAudit();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo completar la acción');
            loadAudit();
        } finally {
            setBusy('');
        }
    };

    const disconnect = () => {
        if (!window.confirm('¿Desconectar el proveedor de correo de este sitio? Las campañas quedarán preparadas, pero no podrán enviarse hasta configurar uno nuevo.')) return;
        call('disconnect');
    };

    if (loading) return <div className="p-16 text-center text-gray-400 flex flex-col items-center gap-3"><RefreshCw className="w-6 h-6 animate-spin" /> Cargando proveedor…</div>;
    if (!state) return <div className="p-12 text-center text-gray-400">No se pudo cargar la configuración del proveedor.</div>;

    const p = state.provider;
    const isSmtp = form.provider === 'smtp';
    const sameProvider = p.provider === form.provider;
    const secretPlaceholder = p.hasSecret && sameProvider ? 'Guardada — escribe una nueva sólo para reemplazarla' : (isSmtp ? 'Contraseña SMTP' : 're_…');
    const presetHint = isSmtp ? presets[form.smtpPreset]?.hint : null;

    return (
        <div className="space-y-6">
            {/* Estado */}
            <div className={cardCls}>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                    <h3 className="font-black text-gray-800 flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-rotary-blue" /> Estado del envío de este sitio</h3>
                    <button onClick={load} className="flex items-center gap-1.5 text-xs font-bold text-gray-500 hover:text-rotary-blue"><RefreshCw className="w-3.5 h-3.5" /> Actualizar</button>
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl border bg-gray-50 border-gray-100">
                        <p className="text-[10px] uppercase font-bold text-gray-400">Proveedor</p>
                        <p className="text-sm font-black text-gray-800">{p.provider === 'smtp' ? `SMTP${p.smtpPreset && presets[p.smtpPreset] ? ` · ${presets[p.smtpPreset].label}` : ''}` : p.provider === 'resend' ? 'Resend' : 'Sin configurar'}</p>
                    </div>
                    <div className="p-3 rounded-xl border bg-gray-50 border-gray-100">
                        <p className="text-[10px] uppercase font-bold text-gray-400">Conexión</p>
                        <div className="mt-0.5"><ProviderStatusBadge status={p.status} label={p.statusLabel} /></div>
                        {p.lastVerifiedAt && <p className="text-[10px] text-gray-400 mt-1">Verificada: {new Date(p.lastVerifiedAt).toLocaleString('es-CO')}</p>}
                    </div>
                    <div className={`p-3 rounded-xl border ${state.canSend ? 'bg-emerald-50 border-emerald-100' : 'bg-amber-50 border-amber-100'}`}>
                        <p className="text-[10px] uppercase font-bold text-gray-400">Campañas</p>
                        <p className={`text-sm font-black ${state.canSend ? 'text-emerald-700' : 'text-amber-700'}`}>{state.canSend ? 'Listas para enviar' : 'Se preparan, no se envían'}</p>
                    </div>
                </div>
                {p.sendingDomain && (
                    <p className="text-xs text-gray-500 mt-3">
                        Dominio de envío: <b>{p.sendingDomain}</b>
                        {p.domainStatus ? <> · autenticación: <b>{p.domainStatus === 'verified' ? 'verificada' : p.domainStatus === 'missing' ? 'no registrado en el proveedor' : p.domainStatus === 'unknown' ? 'sin confirmar' : p.domainStatus}</b></> : null}
                    </p>
                )}
                {state.mode === 'delegated' && (
                    <div className="mt-3 text-xs text-sky-800 bg-sky-50 border border-sky-100 rounded-lg px-3 py-2 flex gap-2">
                        <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
                        <span>Este sitio envía por la infraestructura de Club Platform con autorización expresa de su administrador central. Al conectar un proveedor propio, los envíos pasan a salir por él.</span>
                    </div>
                )}
                {!state.canSend && state.reason && (
                    <div className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 flex gap-2">
                        <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> <span>{state.reason}</span>
                    </div>
                )}
                {p.lastError && p.status === 'error' && (
                    <div className="mt-3 text-xs text-rose-700 bg-rose-50 border border-rose-100 rounded-lg px-3 py-2">Último error del proveedor: {p.lastError}</div>
                )}
                {notice && <div className="mt-3 text-xs text-gray-700 bg-gray-50 border border-gray-100 rounded-lg px-3 py-2">{notice}</div>}
            </div>

            {/* Proveedor y credenciales */}
            <div className={`${cardCls} space-y-4`}>
                <h3 className="font-black text-gray-800 flex items-center gap-2"><Server className="w-5 h-5 text-rotary-blue" /> Proveedor de envío</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                    <button type="button" onClick={() => set({ provider: 'resend' })}
                        className={`text-left p-4 rounded-xl border-2 transition-all ${!isSmtp ? 'border-rotary-blue bg-sky-50/50' : 'border-gray-200 hover:border-gray-300'}`}>
                        <span className="font-bold text-gray-800">Resend</span>
                        <p className="text-xs text-gray-500 mt-1">Cuenta de Resend de tu organización, con su API key y su dominio autenticado.</p>
                    </button>
                    <button type="button" onClick={() => set({ provider: 'smtp' })}
                        className={`text-left p-4 rounded-xl border-2 transition-all ${isSmtp ? 'border-rotary-blue bg-sky-50/50' : 'border-gray-200 hover:border-gray-300'}`}>
                        <span className="font-bold text-gray-800">SMTP</span>
                        <p className="text-xs text-gray-500 mt-1">Brevo, SendGrid, Mailgun, Amazon SES, Postmark u otro servidor que permita envíos masivos.</p>
                    </button>
                </div>

                {isSmtp && (
                    <div className="grid sm:grid-cols-3 gap-3">
                        <div>
                            <label className={labelCls}>Servicio</label>
                            <select className={inputCls} value={form.smtpPreset} onChange={(e) => pickPreset(e.target.value)}>
                                {Object.entries(presets).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className={labelCls}>Servidor (host)</label>
                            <input className={inputCls} value={form.host} onChange={(e) => set({ host: e.target.value })} placeholder="smtp.proveedor.com" />
                        </div>
                        <div>
                            <label className={labelCls}>Puerto</label>
                            <select className={inputCls} value={form.port} onChange={(e) => set({ port: e.target.value })}>
                                {['587', '465', '2525', '25'].map((x) => <option key={x} value={x}>{x}</option>)}
                            </select>
                        </div>
                        <div className="sm:col-span-3">
                            <label className={labelCls}>Usuario SMTP</label>
                            <input className={inputCls} value={form.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" />
                        </div>
                    </div>
                )}

                <div>
                    <label className={labelCls}><KeyRound className="w-3 h-3 inline mr-1" /> {isSmtp ? 'Contraseña SMTP' : 'API key de Resend'}</label>
                    <input className={inputCls} type="password" value={form.secret} onChange={(e) => set({ secret: e.target.value })} placeholder={secretPlaceholder} autoComplete="new-password" />
                    <p className="text-[11px] text-gray-400 mt-1">Se guarda cifrada y no vuelve a mostrarse. Sólo la usa el servicio de envío de este sitio.{presetHint ? ` ${presetHint}` : ''}</p>
                </div>
            </div>

            {/* Remitente */}
            <div className={`${cardCls} space-y-4`}>
                <h3 className="font-black text-gray-800 flex items-center gap-2"><Mail className="w-5 h-5 text-rotary-blue" /> Remitente institucional</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                        <label className={labelCls}>Nombre del remitente</label>
                        <input className={inputCls} value={form.fromName} onChange={(e) => set({ fromName: e.target.value })} placeholder="Nombre de tu organización" />
                    </div>
                    <div>
                        <label className={labelCls}>Correo del remitente</label>
                        <input className={inputCls} type="email" value={form.fromEmail} onChange={(e) => set({ fromEmail: e.target.value })} placeholder="comunicaciones@tudominio.org" />
                    </div>
                    <div>
                        <label className={labelCls}>Correo de respuesta (opcional)</label>
                        <input className={inputCls} type="email" value={form.replyTo} onChange={(e) => set({ replyTo: e.target.value })} placeholder="contacto@tudominio.org" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>Correos / segundo</label>
                            <input className={inputCls} type="number" min="0.2" max="14" step="0.1" value={form.ratePerSecond} onChange={(e) => set({ ratePerSecond: e.target.value })} placeholder="Automático" />
                        </div>
                        <div>
                            <label className={labelCls}>Tope diario</label>
                            <input className={inputCls} type="number" min="1" value={form.dailyLimit} onChange={(e) => set({ dailyLimit: e.target.value })} placeholder="Sin tope" />
                        </div>
                    </div>
                </div>
                <p className="text-[11px] text-gray-400">El dominio del correo del remitente debe estar autenticado (SPF y DKIM) en tu proveedor. El ritmo y el tope diario protegen la cuota de tu plan: lo que no salga hoy continúa al día siguiente.</p>
            </div>

            {/* Webhook */}
            {!isSmtp && (
                <div className={`${cardCls} space-y-3`}>
                    <h3 className="font-black text-gray-800 flex items-center gap-2"><Webhook className="w-5 h-5 text-rotary-blue" /> Eventos del proveedor (webhook)</h3>
                    <p className="text-xs text-gray-500">Para recibir entregas, rebotes y quejas de spam de tu cuenta, crea en Resend un webhook con esta dirección y pega aquí su secreto de firma. Sin él, las campañas se envían igual, pero la entrega efectiva no se confirma.</p>
                    {p.webhookUrl ? (
                        <div className="flex items-center gap-2">
                            <input className={`${inputCls} font-mono text-xs`} readOnly value={p.webhookUrl} />
                            <button type="button" onClick={() => { navigator.clipboard?.writeText(p.webhookUrl || ''); toast.success('Dirección copiada'); }} className="px-3 py-2 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-50 flex items-center gap-1"><Copy className="w-3.5 h-3.5" /> Copiar</button>
                        </div>
                    ) : <p className="text-xs text-gray-400">La dirección aparece al guardar el proveedor.</p>}
                    <div>
                        <label className={labelCls}>Secreto de firma (whsec_…)</label>
                        <input className={inputCls} type="password" value={form.webhookSecret} onChange={(e) => set({ webhookSecret: e.target.value })} placeholder={p.hasWebhookSecret ? 'Guardado — escribe uno nuevo sólo para reemplazarlo' : 'whsec_…'} autoComplete="new-password" />
                        <p className="text-[11px] text-gray-400 mt-1">Estado: {p.hasWebhookSecret ? 'eventos firmados activos' : 'sin secreto — los eventos se rechazan'}. Eventos sugeridos: delivered, bounced, complained, failed.</p>
                    </div>
                </div>
            )}

            {/* Acciones */}
            <div className={`${cardCls} flex flex-wrap items-end gap-3`}>
                <button onClick={() => call('save')} disabled={!!busy} className="flex items-center gap-2 bg-rotary-blue text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-sky-800 disabled:opacity-50">
                    {busy === 'save' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Guardar
                </button>
                <button onClick={() => call('verify')} disabled={!!busy || !p.hasSecret} className="flex items-center gap-2 border border-gray-200 text-gray-700 px-4 py-2 rounded-lg font-bold text-sm hover:bg-gray-50 disabled:opacity-50">
                    {busy === 'verify' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />} Verificar conexión
                </button>
                <div className="flex items-end gap-2 flex-1 min-w-[260px]">
                    <div className="flex-1">
                        <label className={labelCls}>Correo de prueba</label>
                        <input className={inputCls} type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="tucorreo@ejemplo.org" />
                    </div>
                    <button onClick={() => call('test')} disabled={!!busy || !p.hasSecret || !testTo.trim()} className="flex items-center gap-2 border border-gray-200 text-gray-700 px-4 py-2 rounded-lg font-bold text-sm hover:bg-gray-50 disabled:opacity-50">
                        {busy === 'test' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Enviar prueba
                    </button>
                </div>
                {p.configured && (
                    <button onClick={disconnect} disabled={!!busy} className="flex items-center gap-2 text-rose-600 px-3 py-2 rounded-lg font-bold text-sm hover:bg-rose-50 disabled:opacity-50">
                        <Unplug className="w-4 h-4" /> Desconectar
                    </button>
                )}
            </div>

            {/* Registro */}
            {events.length > 0 && (
                <div className={cardCls}>
                    <h3 className="font-black text-gray-800 flex items-center gap-2 mb-3"><History className="w-5 h-5 text-rotary-blue" /> Registro de actividad</h3>
                    <ul className="divide-y divide-gray-100">
                        {events.map((ev) => (
                            <li key={ev.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-gray-700">{ACTION_LABEL[ev.action] || ev.action}</span>
                                <span className="text-gray-400">{ev.actorEmail || (ev.actorRole ? ev.actorRole : 'sistema')} · {new Date(ev.createdAt).toLocaleString('es-CO')}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
};

export default SiteProviderSettings;
