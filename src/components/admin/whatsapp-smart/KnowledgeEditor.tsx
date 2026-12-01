import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Plus, Loader2, Save, Trash2, Eye, CheckCircle2, FileText, Wand2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useSmartApi, fmtDateTime } from './smartApi';
import type { SmartLine, SmartCatalog, KnowledgeEntry } from './types';

interface Props {
    line: SmartLine;
    catalog: SmartCatalog;
    canEdit: boolean;
    onChanged: () => void;
}

const input = 'w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm focus:border-emerald-400 focus:bg-white focus:outline-none disabled:opacity-60';

const emptyEntry = { id: '', section: 'general', title: '', content: '', status: 'draft' as 'draft' | 'approved', sourceNote: '', validFrom: '', validUntil: '' };

/**
 * El conocimiento de una línea (v4.1410): QUÉ fuentes lee el asistente —por
 * niveles— y las FICHAS que el club escribe y aprueba para esta línea.
 *
 * Nada se copia en la instrucción: las fuentes se leen en el momento de
 * responder. Una ficha en borrador NO llega al asistente; sólo las aprobadas y
 * vigentes. Así nada sale a la comunidad sin que el club lo haya autorizado.
 */
export default function KnowledgeEditor({ line, catalog, canEdit, onChanged }: Props) {
    const { call } = useSmartApi();
    const [loading, setLoading] = useState(true);
    const [sources, setSources] = useState<string[]>([]);
    const [suggested, setSuggested] = useState<string[]>([]);
    const [suggestedSections, setSuggestedSections] = useState<string[]>([]);
    const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
    const [editing, setEditing] = useState<typeof emptyEntry | null>(null);
    const [saving, setSaving] = useState(false);
    const [preview, setPreview] = useState<any | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const r = await call<any>('GET', `/lines/${line.id}/knowledge`);
            setSources(r.sources || []);
            setSuggested(r.suggestedSources || []);
            setSuggestedSections(r.suggestedSections || []);
            setEntries(r.entries || []);
        } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
    }, [call, line.id]);

    useEffect(() => { load(); }, [load]);

    const toggleSource = async (s: string) => {
        if (s === 'entries') return;
        const next = sources.includes(s) ? sources.filter((x) => x !== s) : [...sources, s];
        setSources(next);
        try {
            const r = await call<any>('PUT', `/lines/${line.id}/knowledge/sources`, { sources: next });
            setSources(r.sources);
            onChanged();
        } catch (e: any) { toast.error(e.message); load(); }
    };

    const applySuggested = async () => {
        try {
            const r = await call<any>('PUT', `/lines/${line.id}/knowledge/sources`, { sources: suggested });
            setSources(r.sources);
            toast.success('Fuentes sugeridas aplicadas.');
            onChanged();
        } catch (e: any) { toast.error(e.message); }
    };

    const scaffold = async () => {
        try {
            const r = await call<any>('POST', `/lines/${line.id}/knowledge/scaffold`, { sections: suggestedSections });
            toast.success(r.created.length ? `${r.created.length} fichas creadas en borrador. Complétalas con información oficial y apruébalas.` : 'Las fichas sugeridas ya existían.');
            load();
        } catch (e: any) { toast.error(e.message); }
    };

    const saveEntry = async () => {
        if (!editing) return;
        setSaving(true);
        try {
            const body = { ...editing, validFrom: editing.validFrom || null, validUntil: editing.validUntil || null };
            if (editing.id) await call('PUT', `/lines/${line.id}/knowledge/entries/${editing.id}`, body);
            else await call('POST', `/lines/${line.id}/knowledge/entries`, body);
            toast.success(editing.status === 'approved' ? 'Ficha aprobada: el asistente ya la usa.' : 'Ficha guardada en borrador (el asistente todavía no la usa).');
            setEditing(null);
            load();
            onChanged();
        } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
    };

    const archive = async (e: KnowledgeEntry) => {
        if (!window.confirm(`¿Retirar la ficha «${e.title}»? El asistente dejará de usarla.`)) return;
        try { await call('DELETE', `/lines/${line.id}/knowledge/entries/${e.id}`); load(); onChanged(); } catch (err: any) { toast.error(err.message); }
    };

    const loadPreview = async () => {
        setPreviewLoading(true);
        try { setPreview(await call<any>('GET', `/lines/${line.id}/knowledge/preview`)); } catch (e: any) { toast.error(e.message); } finally { setPreviewLoading(false); }
    };

    const tiers = [1, 2, 3, 4];

    if (loading) return <div className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Cargando conocimiento…</div>;

    return (
        <div className="space-y-6">
            <div className="rounded-2xl border border-gray-200 bg-white p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="flex items-center gap-2 font-bold text-gray-900"><BookOpen className="w-4 h-4 text-emerald-600" /> Fuentes de información</h4>
                    {canEdit && <button onClick={applySuggested} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50"><Wand2 className="w-3.5 h-3.5" /> Aplicar las sugeridas para {line.purposeLabel.toLowerCase()}</button>}
                </div>
                <p className="mb-4 text-sm text-gray-500">El asistente prioriza siempre lo más específico: nivel 1 manda sobre el 2, y así. Sólo se lee lo PUBLICADO; los datos privados del club no se comparten por estar guardados.</p>
                <div className="grid gap-4 md:grid-cols-2">
                    {tiers.map((t) => (
                        <div key={t} className="rounded-xl bg-gray-50 p-3">
                            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">Nivel {t} — {catalog.knowledgeTiers[String(t)]?.label}</p>
                            <div className="space-y-1.5">
                                {Object.entries(catalog.sourceTypes).filter(([, d]) => d.tier === t).map(([key, d]) => (
                                    <label key={key} className="flex items-start gap-2 text-sm text-gray-800">
                                        <input type="checkbox" className="mt-0.5" checked={sources.includes(key) || key === 'entries'} disabled={!canEdit || key === 'entries'} onChange={() => toggleSource(key)} />
                                        <span>{d.label}{suggested.includes(key) && <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">sugerida</span>}</span>
                                    </label>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
                {line.entityName && <p className="mt-3 text-xs text-gray-500">Entidad asociada: <b>{line.entityName}</b>. Cuando se actualiza en Club Platform, el asistente lo lee actualizado en menos de un minuto.</p>}
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="flex items-center gap-2 font-bold text-gray-900"><FileText className="w-4 h-4 text-emerald-600" /> Fichas de esta línea ({entries.length})</h4>
                    {canEdit && (
                        <div className="flex flex-wrap gap-2">
                            <button onClick={scaffold} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">Crear fichas sugeridas</button>
                            <button onClick={() => setEditing({ ...emptyEntry })} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"><Plus className="w-3.5 h-3.5" /> Nueva ficha</button>
                        </div>
                    )}
                </div>
                <p className="mb-3 text-sm text-gray-500">Escribe aquí sólo información oficial y autorizada por el club (etapas de inscripción, tarifas vigentes, puntos de venta con dirección exacta, horarios, reglamento…). Una ficha en <b>borrador</b> no la usa el asistente: hay que <b>aprobarla</b>.</p>
                {entries.length === 0 && <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">Todavía no hay fichas. Sin información oficial, el asistente dirá que no tiene el dato y ofrecerá el contacto del equipo, en vez de inventarlo.</p>}
                <ul className="divide-y divide-gray-100">
                    {entries.map((e) => (
                        <li key={e.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-gray-900">
                                    {e.title}{' '}
                                    <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${e.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{e.status === 'approved' ? 'Aprobada' : 'Borrador'}</span>
                                </p>
                                <p className="text-xs text-gray-500">{catalog.entrySections[e.section]?.label || e.section} · actualizada {fmtDateTime(e.updatedAt)}{e.validUntil ? ` · vigente hasta ${fmtDateTime(e.validUntil)}` : ''}</p>
                                <p className="mt-1 line-clamp-2 text-sm text-gray-600">{e.content || <i className="text-gray-400">Sin contenido todavía.</i>}</p>
                            </div>
                            {canEdit && (
                                <div className="flex shrink-0 gap-2">
                                    <button onClick={() => setEditing({ id: e.id, section: e.section, title: e.title, content: e.content, status: e.status === 'approved' ? 'approved' : 'draft', sourceNote: e.sourceNote || '', validFrom: e.validFrom ? e.validFrom.slice(0, 10) : '', validUntil: e.validUntil ? e.validUntil.slice(0, 10) : '' } as any)} className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50">Editar</button>
                                    <button onClick={() => archive(e)} className="rounded-lg border border-rose-200 px-2 py-1 text-rose-600 hover:bg-rose-50" aria-label="Retirar ficha"><Trash2 className="w-3.5 h-3.5" /></button>
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            </div>

            {editing && (
                <div className="rounded-2xl border-2 border-emerald-200 bg-white p-5 space-y-3">
                    <div className="flex items-center justify-between">
                        <h4 className="font-bold text-gray-900">{editing.id ? 'Editar ficha' : 'Nueva ficha'}</h4>
                        <button onClick={() => setEditing(null)} aria-label="Cerrar"><X className="w-4 h-4 text-gray-500" /></button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <select className={input} value={editing.section} onChange={(e) => setEditing({ ...editing, section: e.target.value })}>
                            {Object.entries(catalog.entrySections).map(([k, d]) => <option key={k} value={k}>{d.label}</option>)}
                        </select>
                        <input className={input} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="Título (ej.: Tarifas de preventa)" />
                    </div>
                    <p className="text-xs text-gray-500">{catalog.entrySections[editing.section]?.hint}</p>
                    <textarea rows={8} className={input} value={editing.content} onChange={(e) => setEditing({ ...editing, content: e.target.value })} placeholder="Escribe la información oficial tal como debe comunicarse." />
                    <div className="grid gap-3 sm:grid-cols-3">
                        <label className="text-xs font-semibold text-gray-600">Vigente desde<input type="date" className={input} value={editing.validFrom} onChange={(e) => setEditing({ ...editing, validFrom: e.target.value })} /></label>
                        <label className="text-xs font-semibold text-gray-600">Vigente hasta<input type="date" className={input} value={editing.validUntil} onChange={(e) => setEditing({ ...editing, validUntil: e.target.value })} /></label>
                        <label className="text-xs font-semibold text-gray-600">Fuente oficial<input className={input} value={editing.sourceNote} onChange={(e) => setEditing({ ...editing, sourceNote: e.target.value })} placeholder="Ej.: Circular del comité, 12/11" /></label>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <label className="flex items-center gap-2 text-sm font-semibold text-gray-800">
                            <input type="checkbox" checked={editing.status === 'approved'} onChange={(e) => setEditing({ ...editing, status: e.target.checked ? 'approved' : 'draft' } as any)} />
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Aprobada: es información oficial y el asistente puede usarla
                        </label>
                        <button onClick={saveEntry} disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Guardar ficha
                        </button>
                    </div>
                </div>
            )}

            <div className="rounded-2xl border border-gray-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="flex items-center gap-2 font-bold text-gray-900"><Eye className="w-4 h-4 text-emerald-600" /> Lo que el asistente leería ahora</h4>
                    <button onClick={loadPreview} disabled={previewLoading} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                        {previewLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />} Ver vista previa
                    </button>
                </div>
                {preview && (
                    <div className="mt-3 space-y-2">
                        <p className="text-xs text-gray-500">{preview.included.length} bloques · {preview.chars} caracteres{preview.omitted.length ? ` · ${preview.omitted.length} omitidos por tamaño` : ''}{preview.failed.length ? ` · ${preview.failed.length} fuentes no disponibles` : ''}</p>
                        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-gray-50 p-3 text-xs text-gray-700">{preview.text || '(vacío: el asistente no tiene datos oficiales todavía)'}</pre>
                    </div>
                )}
            </div>
        </div>
    );
}
