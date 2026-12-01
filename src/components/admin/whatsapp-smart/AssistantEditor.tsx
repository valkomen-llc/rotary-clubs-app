import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bot, Sparkles, Loader2, Save, History, RotateCcw, Wand2, Clock, UserRound, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { useSmartApi, fmtDateTime } from './smartApi';
import AssistantSimulator from './AssistantSimulator';
import { MODEL_LABELS, type SmartLine, type SmartCatalog } from './types';

interface Props {
    line: SmartLine;
    catalog: SmartCatalog;
    canEdit: boolean;
    /** 'full' = paso 3 completo; 'rules' = sólo reglas de atención (pestaña Automatizaciones). */
    mode?: 'full' | 'rules';
    showSimulator?: boolean;
    onSaved: () => void;
}

const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

interface FormState {
    name: string;
    modelSlug: string;
    systemPrompt: string;
    historyLimit: number;
    humanPauseMinutes: number;
    fallbackMessage: string;
    purpose: string;
    personality: string;
    tone: string;
    language: string;
    autoDetectLanguage: boolean;
    groupWindowSeconds: number;
    hoursEnabled: boolean;
    hoursStart: string;
    hoursEnd: string;
    hoursDays: number[];
    outsideHoursMessage: string;
    escalationKeywords: string;
    handoffMessage: string;
    dailyReplyLimit: string;
}

function formFromLine(line: SmartLine, allowed: string[]): FormState {
    const a = line.agentConfig;
    const p = line.assistant || {};
    return {
        name: a?.name || `Asistente Virtual ${line.entityName || line.displayName}`,
        modelSlug: a?.modelSlug && allowed.includes(a.modelSlug) ? a.modelSlug : allowed[0] || 'gemini-2.5-flash',
        systemPrompt: a?.systemPrompt || '',
        historyLimit: a?.historyLimit || 12,
        humanPauseMinutes: a?.humanPauseMinutes ?? 120,
        fallbackMessage: a?.fallbackMessage || '',
        purpose: p.purpose || '',
        personality: p.personality || '',
        tone: p.tone || '',
        language: p.language || 'es',
        autoDetectLanguage: p.autoDetectLanguage !== false,
        groupWindowSeconds: p.groupWindowSeconds ?? 8,
        hoursEnabled: !!p.businessHours,
        hoursStart: p.businessHours?.start || '08:00',
        hoursEnd: p.businessHours?.end || '18:00',
        hoursDays: p.businessHours?.days || [1, 2, 3, 4, 5],
        outsideHoursMessage: p.outsideHoursMessage || '',
        escalationKeywords: (p.escalationKeywords || []).join(', '),
        handoffMessage: p.handoffMessage || '',
        dailyReplyLimit: p.dailyReplyLimit ? String(p.dailyReplyLimit) : '',
    };
}

function assistantPayload(f: FormState) {
    return {
        purpose: f.purpose, personality: f.personality, tone: f.tone, language: f.language,
        autoDetectLanguage: f.autoDetectLanguage, groupWindowSeconds: f.groupWindowSeconds,
        businessHours: f.hoursEnabled ? { tz: 'America/Bogota', start: f.hoursStart, end: f.hoursEnd, days: f.hoursDays } : null,
        outsideHoursMessage: f.outsideHoursMessage, escalationKeywords: f.escalationKeywords,
        handoffMessage: f.handoffMessage, dailyReplyLimit: f.dailyReplyLimit ? Number(f.dailyReplyLimit) : null,
    };
}

const label = 'block text-sm font-semibold text-gray-800 mb-1';
const input = 'w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm focus:border-emerald-400 focus:bg-white focus:outline-none disabled:opacity-60';

export default function AssistantEditor({ line, catalog, canEdit, mode = 'full', showSimulator = true, onSaved }: Props) {
    const { call } = useSmartApi();
    const allowed = catalog.policy.allowedModels;
    const [form, setForm] = useState<FormState>(() => formFromLine(line, allowed));
    const [baseInstruction, setBaseInstruction] = useState('');
    const [versions, setVersions] = useState<any[]>([]);
    const [showVersions, setShowVersions] = useState(false);
    const [saving, setSaving] = useState(false);
    const [generating, setGenerating] = useState(false);
    const [note, setNote] = useState('');

    const loadMeta = useCallback(async () => {
        try {
            const r = await call<any>('GET', `/lines/${line.id}/assistant`);
            setBaseInstruction(r.baseInstruction || '');
            const v = await call<any[]>('GET', `/lines/${line.id}/assistant/versions`);
            setVersions(v);
        } catch { /* la pantalla funciona sin esto */ }
    }, [call, line.id]);

    useEffect(() => { loadMeta(); }, [loadMeta]);
    useEffect(() => { setForm(formFromLine(line, allowed)); }, [line.id, line.agentConfig?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

    // La instrucción base si todavía no hay ninguna: el club la amplía después.
    useEffect(() => {
        if (baseInstruction && !form.systemPrompt && mode === 'full') setForm((f) => ({ ...f, systemPrompt: baseInstruction }));
    }, [baseInstruction]); // eslint-disable-line react-hooks/exhaustive-deps

    const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

    const draft = useMemo(() => ({
        systemPrompt: form.systemPrompt, modelSlug: form.modelSlug, fallbackMessage: form.fallbackMessage,
        assistant: assistantPayload(form),
    }), [form]);

    const save = async () => {
        setSaving(true);
        try {
            await call('PUT', `/lines/${line.id}/assistant`, {
                name: form.name, modelSlug: form.modelSlug, systemPrompt: form.systemPrompt,
                historyLimit: form.historyLimit, humanPauseMinutes: form.humanPauseMinutes,
                fallbackMessage: form.fallbackMessage, assistant: assistantPayload(form), note: note || undefined,
            });
            toast.success('Asistente guardado. Los cambios se aplican desde el próximo mensaje, sin volver a vincular la línea.');
            setNote('');
            await loadMeta();
            onSaved();
        } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
    };

    const generate = async () => {
        setGenerating(true);
        try {
            const r = await call<any>('POST', `/lines/${line.id}/assistant/generate`, { name: form.name, purpose: form.purpose, personality: form.personality, tone: form.tone });
            if (form.systemPrompt.trim() && !window.confirm('¿Reemplazar la instrucción actual por la generada? Puedes recuperar la anterior desde «Versiones» si ya estaba guardada.')) return;
            set('systemPrompt', r.instruction);
            toast.success('Instrucción generada. Revísala y guárdala.');
        } catch (e: any) { toast.error(e.message); } finally { setGenerating(false); }
    };

    const restore = async (versionId: string, v: number) => {
        if (!window.confirm(`¿Restaurar la versión ${v}? Se guarda como una versión nueva; no se pierde nada.`)) return;
        try {
            await call('POST', `/lines/${line.id}/assistant/versions/${versionId}/restore`);
            toast.success(`Versión ${v} restaurada.`);
            await loadMeta();
            onSaved();
        } catch (e: any) { toast.error(e.message); }
    };

    const rules = (
        <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
                <div>
                    <label className={label}><Clock className="inline w-4 h-4 mr-1" />Pausa tras respuesta humana (min)</label>
                    <input type="number" min={0} className={input} value={form.humanPauseMinutes} disabled={!canEdit} onChange={(e) => set('humanPauseMinutes', Number(e.target.value))} />
                    <p className="mt-1 text-xs text-gray-500">Cuando alguien del equipo responde, el asistente calla con ese contacto durante este tiempo.</p>
                </div>
                <div>
                    <label className={label}><Layers className="inline w-4 h-4 mr-1" />Agrupar mensajes seguidos (segundos)</label>
                    <input type="number" min={0} max={catalog.maxGroupWindowSeconds} className={input} value={form.groupWindowSeconds} disabled={!canEdit} onChange={(e) => set('groupWindowSeconds', Number(e.target.value))} />
                    <p className="mt-1 text-xs text-gray-500">Si la persona escribe varias frases seguidas, responde una sola vez considerando todas. 0 = desactivado (máx. {catalog.maxGroupWindowSeconds}).</p>
                </div>
                <div>
                    <label className={label}>Mensajes de contexto</label>
                    <input type="number" min={2} max={40} className={input} value={form.historyLimit} disabled={!canEdit} onChange={(e) => set('historyLimit', Number(e.target.value))} />
                </div>
                <div>
                    <label className={label}>Tope diario de respuestas de IA de esta línea</label>
                    <input type="number" min={0} className={input} value={form.dailyReplyLimit} placeholder={`Sin tope propio (org.: ${catalog.policy.dailyAiReplies}/día)`} disabled={!canEdit} onChange={(e) => set('dailyReplyLimit', e.target.value)} />
                </div>
            </div>
            <div className="rounded-2xl border border-gray-200 p-4 space-y-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-gray-800">
                    <input type="checkbox" checked={form.hoursEnabled} disabled={!canEdit} onChange={(e) => set('hoursEnabled', e.target.checked)} /> Horario de atención (hora de Colombia)
                </label>
                {form.hoursEnabled ? (
                    <>
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                            <input type="time" className={`${input} w-32`} value={form.hoursStart} disabled={!canEdit} onChange={(e) => set('hoursStart', e.target.value)} />
                            <span>a</span>
                            <input type="time" className={`${input} w-32`} value={form.hoursEnd} disabled={!canEdit} onChange={(e) => set('hoursEnd', e.target.value)} />
                            <div className="flex flex-wrap gap-1">
                                {DAYS.map((d, i) => (
                                    <button key={d} type="button" disabled={!canEdit}
                                        onClick={() => set('hoursDays', form.hoursDays.includes(i) ? form.hoursDays.filter((x) => x !== i) : [...form.hoursDays, i].sort())}
                                        className={`rounded-lg px-2 py-1 text-xs font-semibold ${form.hoursDays.includes(i) ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600'}`}>{d}</button>
                                ))}
                            </div>
                        </div>
                        <textarea rows={2} className={input} value={form.outsideHoursMessage} disabled={!canEdit} onChange={(e) => set('outsideHoursMessage', e.target.value)} placeholder="Mensaje fuera de horario. Si lo dejas vacío, el asistente responde igual (atención 24 h)." />
                    </>
                ) : <p className="text-xs text-gray-500">Sin horario: el asistente atiende las 24 horas mientras la línea y los servicios estén operativos.</p>}
            </div>
            <div className="rounded-2xl border border-gray-200 p-4 space-y-3">
                <p className="flex items-center gap-2 text-sm font-semibold text-gray-800"><UserRound className="w-4 h-4" /> Reglas de intervención humana</p>
                <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Palabras que transfieren a una persona (separadas por coma)</label>
                    <input className={input} value={form.escalationKeywords} disabled={!canEdit} onChange={(e) => set('escalationKeywords', e.target.value)} placeholder="hablar con una persona, asesor, queja, reclamo, reembolso" />
                </div>
                <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Mensaje al transferir</label>
                    <input className={input} value={form.handoffMessage} disabled={!canEdit} onChange={(e) => set('handoffMessage', e.target.value)} placeholder="Con gusto te comunico con una persona del equipo organizador…" />
                </div>
                <p className="text-xs text-gray-500">Al transferir, la conversación queda marcada para atención humana, el asistente se pausa con ese contacto y el equipo recibe un aviso.</p>
            </div>
            <div>
                <label className={label}>Mensaje de respaldo (si la IA falla)</label>
                <input className={input} value={form.fallbackMessage} disabled={!canEdit} onChange={(e) => set('fallbackMessage', e.target.value)} placeholder="Ej.: En un momento te atiende una persona del club." />
            </div>
        </div>
    );

    const editor = (
        <div className="space-y-5">
            {mode === 'full' && (
                <>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                            <label className={label}>Nombre del asistente</label>
                            <input className={input} value={form.name} disabled={!canEdit} onChange={(e) => set('name', e.target.value)} />
                        </div>
                        <div>
                            <label className={label}>Modelo de IA</label>
                            <select className={input} value={form.modelSlug} disabled={!canEdit} onChange={(e) => set('modelSlug', e.target.value)}>
                                {allowed.map((m) => <option key={m} value={m}>{MODEL_LABELS[m] || m}</option>)}
                            </select>
                        </div>
                        <div className="sm:col-span-2">
                            <label className={label}>Propósito</label>
                            <input className={input} value={form.purpose} disabled={!canEdit} onChange={(e) => set('purpose', e.target.value)} placeholder="Ej.: Orientar sobre inscripciones, tarifas, puntos de venta y logística del evento." />
                        </div>
                        <div>
                            <label className={label}>Personalidad</label>
                            <input className={input} value={form.personality} disabled={!canEdit} onChange={(e) => set('personality', e.target.value)} placeholder="Cercana, dinámica y servicial" />
                        </div>
                        <div>
                            <label className={label}>Tono de comunicación</label>
                            <input className={input} value={form.tone} disabled={!canEdit} onChange={(e) => set('tone', e.target.value)} placeholder="Profesional y cordial" />
                        </div>
                        <div>
                            <label className={label}>Idioma principal</label>
                            <select className={input} value={form.language} disabled={!canEdit} onChange={(e) => set('language', e.target.value)}>
                                <option value="es">Español</option><option value="en">Inglés</option><option value="pt">Portugués</option>
                            </select>
                        </div>
                        <label className="flex items-center gap-2 pt-7 text-sm font-semibold text-gray-800">
                            <input type="checkbox" checked={form.autoDetectLanguage} disabled={!canEdit} onChange={(e) => set('autoDetectLanguage', e.target.checked)} /> Detectar automáticamente el idioma de quien escribe
                        </label>
                    </div>
                    <div>
                        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                            <label className="text-sm font-semibold text-gray-800"><Bot className="inline w-4 h-4 mr-1" />Instrucción maestra (cómo debe comportarse)</label>
                            {canEdit && (
                                <div className="flex flex-wrap gap-2">
                                    {baseInstruction && (
                                        <button type="button" onClick={() => { if (!form.systemPrompt.trim() || window.confirm('¿Reemplazar por la instrucción base?')) set('systemPrompt', baseInstruction); }} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                                            <Wand2 className="w-3.5 h-3.5" /> Usar instrucción base
                                        </button>
                                    )}
                                    <button type="button" onClick={generate} disabled={generating} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">
                                        {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Generar instrucciones con IA
                                    </button>
                                </div>
                            )}
                        </div>
                        <textarea rows={14} className={`${input} font-mono text-[13px] leading-relaxed`} value={form.systemPrompt} disabled={!canEdit} onChange={(e) => set('systemPrompt', e.target.value)} />
                        <p className="mt-1 text-xs text-gray-500">Los datos concretos (fechas, tarifas, lugares, enlaces) NO van aquí: el asistente los lee en vivo de su base de conocimiento. Al final se agregan siempre reglas de seguridad que la instrucción no puede anular.</p>
                    </div>
                </>
            )}
            {rules}
            {canEdit && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input className={`${input} sm:flex-1`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota de la versión (opcional): qué cambió y por qué" />
                    <button onClick={save} disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Guardar asistente
                    </button>
                </div>
            )}
            <div className="rounded-2xl border border-gray-200">
                <button onClick={() => setShowVersions((s) => !s)} className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold text-gray-800">
                    <span className="inline-flex items-center gap-2"><History className="w-4 h-4" /> Versiones guardadas ({versions.length})</span>
                    <span className="text-xs text-gray-500">{showVersions ? 'Ocultar' : 'Ver'}</span>
                </button>
                {showVersions && (
                    <ul className="divide-y divide-gray-100 border-t border-gray-100">
                        {versions.length === 0 && <li className="px-4 py-3 text-sm text-gray-500">Todavía no hay versiones guardadas.</li>}
                        {versions.map((v) => (
                            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                                <span><b>v{v.version}</b> · {fmtDateTime(v.createdAt)} · {v.createdByName || '—'}{v.note ? ` — ${v.note}` : ''}</span>
                                {canEdit && v.version !== versions[0]?.version && (
                                    <button onClick={() => restore(v.id, v.version)} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"><RotateCcw className="w-3.5 h-3.5" /> Restaurar</button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );

    if (!showSimulator || mode === 'rules') return editor;
    return (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
            {editor}
            <AssistantSimulator lineId={line.id} draft={draft} onSimulated={onSaved} />
        </div>
    );
}
