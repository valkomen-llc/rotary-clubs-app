import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Loader2, Save, X, ShieldCheck, QrCode, Building2, Power, Send, AlertTriangle, CheckCircle2, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../../hooks/useAuth';
import { useSmartApi, fmtDateTime } from './smartApi';
import QrLinkPanel from './QrLinkPanel';
import AssistantEditor from './AssistantEditor';
import AssistantSimulator from './AssistantSimulator';
import KnowledgeEditor from './KnowledgeEditor';
import type { SmartLine, SmartCatalog } from './types';

interface Props {
    catalog: SmartCatalog;
    lineId: string | null;
    initialStep?: number;
    onClose: () => void;
}

const STEPS = [
    { n: 1, title: 'Crear la conexión', hint: 'A quién pertenece la línea y para qué.' },
    { n: 2, title: 'Vincular WhatsApp', hint: 'Conectar el número y verificar la sesión.' },
    { n: 3, title: 'Configurar el asistente', hint: 'Nombre, personalidad, idioma y reglas.' },
    { n: 4, title: 'Alimentar su conocimiento', hint: 'Información oficial del club y la entidad.' },
    { n: 5, title: 'Probar y activar', hint: 'Simular, probar por WhatsApp y activar.' },
];

const input = 'w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm focus:border-emerald-400 focus:bg-white focus:outline-none disabled:opacity-60';
const label = 'block text-sm font-semibold text-gray-800 mb-1';

interface IdentityForm {
    displayName: string; type: string; purpose: string; entityId: string; description: string; ownerName: string;
}

/** Paso 2 para Business Platform: identificadores de Meta + token, verificados en el servidor. */
function MetaLinkForm({ line, canManage, onLinked }: { line: SmartLine; canManage: boolean; onLinked: () => void }) {
    const { call } = useSmartApi();
    const [pnid, setPnid] = useState('');
    const [waba, setWaba] = useState('');
    const [token, setToken] = useState('');
    const [busy, setBusy] = useState(false);
    const verified = !!line.lastVerifiedAt;
    const submit = async () => {
        setBusy(true);
        try {
            const r = await call<any>('POST', `/lines/${line.id}/meta`, { phoneNumberId: pnid.trim(), wabaId: waba.trim(), accessToken: token.trim() || undefined });
            toast.success(`Verificada con Meta${r.verifiedName ? `: ${r.verifiedName}` : ''}${r.phone ? ` (${r.phone})` : ''}.`);
            setToken('');
            onLinked();
        } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
    };
    return (
        <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-gray-200 bg-white p-6 space-y-3">
                <h4 className="font-bold text-gray-900">WhatsApp Business Platform</h4>
                {verified && <p className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700"><CheckCircle2 className="w-4 h-4" /> Verificada con Meta el {fmtDateTime(line.lastVerifiedAt)} · {line.phoneNumber || 'número sin mostrar'}</p>}
                <div><label className={label}>ID del número de teléfono</label><input className={input} value={pnid} onChange={(e) => setPnid(e.target.value)} disabled={!canManage} placeholder="Sólo dígitos" /></div>
                <div><label className={label}>ID de la cuenta de WhatsApp Business (WABA)</label><input className={input} value={waba} onChange={(e) => setWaba(e.target.value)} disabled={!canManage} placeholder="Sólo dígitos" /></div>
                <div><label className={label}>Token de acceso{verified ? ' (déjalo vacío para conservar el guardado)' : ''}</label><input type="password" autoComplete="off" className={input} value={token} onChange={(e) => setToken(e.target.value)} disabled={!canManage} /></div>
                {canManage && (
                    <button onClick={submit} disabled={busy || !pnid.trim() || !waba.trim() || (!verified && !token.trim())} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />} Verificar con Meta y guardar
                    </button>
                )}
                <p className="text-xs text-gray-500">El token se guarda cifrado en el servidor y nunca vuelve al navegador.</p>
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white p-6 space-y-2 text-sm text-gray-600">
                <h4 className="font-bold text-gray-900">Dónde encontrar estos datos</h4>
                <ol className="list-decimal space-y-1.5 pl-5">
                    <li>Entra a Meta for Developers → tu aplicación → <b>WhatsApp → Configuración de la API</b>.</li>
                    <li>Copia el <b>ID del número de teléfono</b> y el <b>ID de la cuenta de WhatsApp Business</b>.</li>
                    <li>Genera un token permanente de un usuario del sistema con permiso <i>whatsapp_business_messaging</i>.</li>
                </ol>
                <p className="rounded-xl bg-sky-50 p-3 text-xs text-sky-800">Es el canal OFICIAL: admite plantillas aprobadas y campañas con consentimiento. Para recibir mensajes, la cuenta debe estar suscrita al webhook de la plataforma (Comunicaciones CRM → diagnóstico de la línea).</p>
            </div>
        </div>
    );
}

export default function ConnectionWizard({ catalog, lineId, initialStep = 1, onClose }: Props) {
    const { call } = useSmartApi();
    const { user } = useAuth() as any;
    const [step, setStep] = useState(initialStep);
    const [id, setId] = useState<string | null>(lineId);
    const [line, setLine] = useState<SmartLine | null>(null);
    const [blockers, setBlockers] = useState<Record<string, string[]>>({});
    const [identity, setIdentity] = useState<IdentityForm>({
        displayName: '', type: catalog.policy.metaAllowed ? 'meta_cloud' : 'evolution_qr', purpose: 'event', entityId: '', description: '', ownerName: user?.name || '',
    });
    const [entities, setEntities] = useState<any[]>([]);
    const [saving, setSaving] = useState(false);
    const [probe, setProbe] = useState<{ code: string; instructions: string } | null>(null);
    const [activating, setActivating] = useState(false);

    const perms = catalog.permissions;

    const reload = useCallback(async (lid: string | null = id) => {
        if (!lid) return;
        try {
            const [l, r] = await Promise.all([
                call<SmartLine>('GET', `/lines/${lid}`),
                call<any>('GET', `/lines/${lid}/readiness`),
            ]);
            setLine(l);
            setBlockers(r.blockers || {});
            setIdentity((f) => ({
                ...f, displayName: l.displayName, type: l.type, purpose: l.purpose, entityId: l.entityId || '',
                description: l.description || '', ownerName: l.ownerName || f.ownerName,
            }));
        } catch (e: any) { toast.error(e.message); }
    }, [call, id]);

    useEffect(() => { reload(lineId); }, [lineId]); // eslint-disable-line react-hooks/exhaustive-deps

    const entityType = catalog.purposes[identity.purpose]?.entity || null;
    useEffect(() => {
        if (!entityType) { setEntities([]); return; }
        call<any[]>('GET', `/entities?type=${entityType}`).then(setEntities).catch(() => setEntities([]));
    }, [call, entityType]);

    // Mientras espera la prueba real, se mira la línea cada 4 s.
    useEffect(() => {
        if (!probe || line?.realTestAt) return;
        const t = window.setInterval(() => reload(), 4000);
        return () => window.clearInterval(t);
    }, [probe, line?.realTestAt, reload]);

    const saveIdentity = async (advance: boolean) => {
        setSaving(true);
        try {
            if (!id) {
                const created = await call<SmartLine>('POST', '/lines', identity);
                setId(created.id);
                await reload(created.id);
                toast.success('Conexión creada en borrador.');
            } else {
                await call('PUT', `/lines/${id}`, identity);
                await reload(id);
                toast.success('Datos guardados.');
            }
            if (advance) setStep(2);
        } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
    };

    const startProbe = async () => {
        if (!id) return;
        try { setProbe(await call<any>('POST', `/lines/${id}/probe`)); } catch (e: any) { toast.error(e.message); }
    };

    const setActive = async (enabled: boolean) => {
        if (!id) return;
        setActivating(true);
        try {
            await call('POST', `/lines/${id}/activate`, { enabled });
            toast.success(enabled ? 'Atención automatizada ACTIVADA.' : 'Asistente desactivado. La línea sigue conectada y recibiendo mensajes.');
            reload();
        } catch (e: any) { toast.error(e.message); } finally { setActivating(false); }
    };

    const stepDone = (n: number) => !!id && (blockers[String(n)] || []).length === 0;
    const canAdvance = step === 1 ? !!id : step === 2 ? stepDone(2) : true;

    return (
        <div className="rounded-3xl border border-gray-200 bg-white shadow-sm">
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 p-5">
                <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">{id ? 'Configurar conexión' : 'Nueva conexión'}</p>
                    <h3 className="text-xl font-bold text-gray-900">{line?.displayName || 'Asistente de configuración'}</h3>
                </div>
                <button onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Cerrar"><X className="w-5 h-5" /></button>
            </div>

            <ol className="grid grid-cols-5 gap-1 border-b border-gray-100 px-3 py-3 sm:gap-3 sm:px-5">
                {STEPS.map((s) => {
                    const done = stepDone(s.n);
                    const active = step === s.n;
                    return (
                        <li key={s.n}>
                            <button
                                onClick={() => { if (id || s.n === 1) setStep(s.n); }}
                                disabled={!id && s.n !== 1}
                                className={`flex w-full flex-col items-center gap-1 rounded-xl p-2 text-center sm:flex-row sm:text-left ${active ? 'bg-emerald-50' : 'hover:bg-gray-50'} disabled:opacity-40`}
                            >
                                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-emerald-600 text-white' : active ? 'border-2 border-emerald-600 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                                    {done ? <Check className="w-4 h-4" /> : s.n}
                                </span>
                                <span className="hidden min-w-0 sm:block">
                                    <span className="block truncate text-xs font-bold text-gray-900">{s.title}</span>
                                    <span className="block truncate text-[11px] text-gray-500">{s.hint}</span>
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ol>

            <div className="p-5">
                {step === 1 && (
                    <div className="grid gap-5 lg:grid-cols-2">
                        <div className="space-y-4">
                            <div><label className={label}>Nombre de la conexión</label><input className={input} value={identity.displayName} onChange={(e) => setIdentity({ ...identity, displayName: e.target.value })} placeholder="Ej.: Rotary Run" disabled={!perms.manage_connections} /></div>
                            <div>
                                <label className={label}>Tipo de conexión</label>
                                <div className="grid gap-2 sm:grid-cols-2">
                                    {Object.entries(catalog.connectionTypes).map(([k, t]) => {
                                        const blocked = !!id || (k === 'evolution_qr' && (!catalog.policy.qrAuthorized || !catalog.evolutionConfigured)) || (k === 'meta_cloud' && !catalog.policy.metaAllowed);
                                        return (
                                            <button key={k} type="button" disabled={blocked && identity.type !== k}
                                                onClick={() => setIdentity({ ...identity, type: k })}
                                                className={`rounded-xl border p-3 text-left text-sm ${identity.type === k ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200'} disabled:cursor-not-allowed disabled:opacity-50`}>
                                                <span className="flex items-center gap-2 font-semibold text-gray-900">{k === 'evolution_qr' ? <QrCode className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}{t.short}{t.official && <span className="rounded bg-sky-100 px-1.5 text-[10px] font-bold text-sky-700">oficial</span>}</span>
                                                <span className="mt-1 block text-xs text-gray-500">{t.help}</span>
                                                {k === 'evolution_qr' && !catalog.policy.qrAuthorized && <span className="mt-1 block text-xs font-semibold text-amber-700">No autorizada para esta organización.</span>}
                                            </button>
                                        );
                                    })}
                                </div>
                                {id && <p className="mt-1 text-xs text-gray-500">El tipo no se cambia después de crear la conexión.</p>}
                            </div>
                            <div>
                                <label className={label}>La línea pertenece a</label>
                                <select className={input} value={identity.purpose} onChange={(e) => setIdentity({ ...identity, purpose: e.target.value, entityId: '' })} disabled={!perms.manage_connections}>
                                    {Object.entries(catalog.purposes).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
                                </select>
                            </div>
                            {entityType && (
                                <div>
                                    <label className={label}>{catalog.purposes[identity.purpose].label} asociado</label>
                                    <select className={input} value={identity.entityId} onChange={(e) => setIdentity({ ...identity, entityId: e.target.value })} disabled={!perms.manage_connections}>
                                        <option value="">— Selecciona —</option>
                                        {entities.map((x) => <option key={x.id} value={x.id}>{x.name}{x.date ? ` · ${String(x.date).slice(0, 10)}` : ''}</option>)}
                                    </select>
                                    {entities.length === 0 && <p className="mt-1 text-xs text-amber-700">No hay registros de este tipo en el sitio. {entityType === 'event' ? 'Crea primero el evento en «Eventos» con su información oficial.' : 'Créalo primero en su módulo.'}</p>}
                                </div>
                            )}
                        </div>
                        <div className="space-y-4">
                            <div><label className={label}>Descripción</label><textarea rows={4} className={input} value={identity.description} onChange={(e) => setIdentity({ ...identity, description: e.target.value })} disabled={!perms.manage_connections} placeholder="Para qué se usa esta línea y quién la atiende." /></div>
                            <div><label className={label}>Responsable administrativo</label><input className={input} value={identity.ownerName} onChange={(e) => setIdentity({ ...identity, ownerName: e.target.value })} disabled={!perms.manage_connections} /></div>
                            <div className="rounded-xl bg-gray-50 p-3 text-xs text-gray-600">
                                <p className="flex items-center gap-1.5 font-semibold text-gray-800"><Building2 className="w-4 h-4" /> Límites del plan</p>
                                Hasta {catalog.policy.maxConnections} líneas y {catalog.policy.maxAssistants} asistentes activos · {catalog.policy.dailyAiReplies} respuestas de IA por día. Para ampliarlos, solicítalo al superadministrador.
                            </div>
                        </div>
                    </div>
                )}

                {step === 2 && line && (
                    line.type === 'evolution_qr'
                        ? <QrLinkPanel line={line} canManage={!!perms.manage_connections} qrTtlSeconds={catalog.qrTtlSeconds} onChanged={() => reload()} />
                        : <MetaLinkForm line={line} canManage={!!perms.manage_connections} onLinked={() => reload()} />
                )}

                {step === 3 && line && <AssistantEditor line={line} catalog={catalog} canEdit={!!perms.configure_assistant} onSaved={() => reload()} />}

                {step === 4 && line && <KnowledgeEditor line={line} catalog={catalog} canEdit={!!perms.manage_knowledge} onChanged={() => reload()} />}

                {step === 5 && line && (
                    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
                        <div className="space-y-4">
                            <div className="rounded-2xl border border-gray-200 p-5">
                                <h4 className="mb-3 font-bold text-gray-900">Lista de verificación</h4>
                                <ul className="space-y-2 text-sm">
                                    {[1, 2, 3, 4, 5].flatMap((n) => (blockers[String(n)] || []).map((b, i) => (
                                        <li key={`${n}-${i}`} className="flex items-start gap-2 text-amber-800"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> Paso {n}: {b}</li>
                                    )))}
                                    {[1, 2, 3, 4, 5].every((n) => !(blockers[String(n)] || []).length) && <li className="flex items-center gap-2 text-emerald-700"><CheckCircle2 className="w-4 h-4" /> Todo listo para activar la atención automatizada.</li>}
                                </ul>
                            </div>
                            <div className="rounded-2xl border border-gray-200 p-5 space-y-3">
                                <h4 className="font-bold text-gray-900">Prueba real por WhatsApp</h4>
                                <p className="text-sm text-gray-600">Comprueba la <b>recepción y el envío reales</b>: el mensaje pasa por WhatsApp, el proveedor, la plataforma y vuelve. El simulador no puede demostrar esto.</p>
                                {line.realTestAt ? (
                                    <p className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700"><CheckCircle2 className="w-4 h-4" /> Prueba superada el {fmtDateTime(line.realTestAt)}.</p>
                                ) : probe || line.probePending ? (
                                    <div className="rounded-xl bg-sky-50 p-3 text-sm text-sky-900">
                                        <p className="flex flex-wrap items-center gap-2">Código: <b className="font-mono text-base">{probe?.code || line.probePending?.code}</b>
                                            <button onClick={() => { navigator.clipboard?.writeText(probe?.code || line.probePending?.code || ''); toast.success('Código copiado'); }} className="inline-flex items-center gap-1 text-xs font-semibold underline"><Copy className="w-3 h-3" /> copiar</button>
                                        </p>
                                        <p className="mt-1">Desde <b>otro teléfono</b>, envía al número {line.session?.phone || line.phoneNumber || 'de la línea'} un mensaje que contenga ese código. Esperando… <Loader2 className="inline w-3.5 h-3.5 animate-spin" /></p>
                                    </div>
                                ) : (
                                    <button onClick={startProbe} disabled={!perms.configure_assistant} className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"><Send className="w-4 h-4" /> Iniciar prueba real</button>
                                )}
                            </div>
                            <div className="rounded-2xl border border-gray-200 p-5 space-y-3">
                                <h4 className="font-bold text-gray-900">Atención automatizada</h4>
                                <p className="text-sm text-gray-600">Con el asistente activo, responde los mensajes entrantes de esta línea 24/7 mientras la conexión y los servicios estén operativos. Puedes desactivarlo en cualquier momento sin desconectar WhatsApp.</p>
                                <button
                                    onClick={() => setActive(!line.agentConfig?.enabled)}
                                    disabled={activating || !perms.configure_assistant}
                                    className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-50 ${line.agentConfig?.enabled ? 'border border-rose-200 text-rose-700 hover:bg-rose-50' : 'bg-emerald-600 text-white hover:bg-emerald-700'}`}
                                >
                                    {activating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Power className="w-4 h-4" />}
                                    {line.agentConfig?.enabled ? 'Desactivar el asistente' : 'Activar la atención automatizada'}
                                </button>
                                {line.agentConfig?.enabled && line.activatedAt && <p className="text-xs text-emerald-700">Activa desde el {fmtDateTime(line.activatedAt)}.</p>}
                            </div>
                        </div>
                        <AssistantSimulator lineId={line.id} draft={{}} onSimulated={() => reload()} />
                    </div>
                )}
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-gray-100 p-5 sm:flex-row sm:items-center sm:justify-between">
                <button onClick={() => (step > 1 ? setStep(step - 1) : onClose())} className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                    <ArrowLeft className="w-4 h-4" /> {step > 1 ? 'Anterior' : 'Cancelar'}
                </button>
                <div className="flex flex-col gap-2 sm:flex-row">
                    {step === 1 && perms.manage_connections && (
                        <button onClick={() => saveIdentity(false)} disabled={saving || !identity.displayName.trim()} className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                            <Save className="w-4 h-4" /> Guardar borrador
                        </button>
                    )}
                    {step === 1 ? (
                        <button onClick={() => saveIdentity(true)} disabled={saving || !identity.displayName.trim() || !perms.manage_connections} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Guardar y continuar <ArrowRight className="w-4 h-4" />
                        </button>
                    ) : step < 5 ? (
                        <button onClick={() => setStep(step + 1)} disabled={!canAdvance} title={!canAdvance ? (blockers['2'] || []).join(' ') : undefined} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                            Continuar <ArrowRight className="w-4 h-4" />
                        </button>
                    ) : (
                        <button onClick={onClose} className="inline-flex items-center justify-center gap-2 rounded-xl bg-gray-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-gray-800">Terminar</button>
                    )}
                </div>
            </div>
            {step === 2 && !canAdvance && <p className="px-5 pb-5 text-xs text-amber-700">Para continuar, la vinculación tiene que quedar verificada. Puedes cerrar y retomar después: la conexión queda guardada como borrador.</p>}
        </div>
    );
}
