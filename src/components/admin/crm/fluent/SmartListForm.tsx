// ════════════════════════════════════════════════════════════════════
// Crear una lista inteligente de la Feria de Proyectos (v4.1485)
//
// Se elige la edición y qué debe faltar; el servidor dice quiénes entran HOY
// antes de crearla. Después la lista se mantiene sola.
// ════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, MessageCircle, Mail, RefreshCw, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { leerJson } from '../../../../lib/leerJson';

const API = import.meta.env.VITE_API_URL || '/api';

interface Edition { eventId: string; title: string; location: string | null; submissions: number }
interface Criterion { key: string; label: string; short: string }
interface Project { publicRef: string | null; projectName: string; clubName: string | null }
interface Person { name: string; phone: string | null; phoneRaw: string | null; email: string | null; clubName: string | null; projects: Project[] }
interface Preview {
    stats: { projects: number; people: number; withWhatsapp: number; unreachable: number };
    people: Person[];
    unreachable: (Project & { name: string | null; phoneRaw: string | null })[];
}
interface Props {
    token: string | null;
    tags: { id: string; name: string; color?: string }[];
    colors: string[];
    onClose: () => void;
    onCreated: () => void;
}

// Lo que puede venir en cualquiera de las respuestas; `{}` si no era JSON.
type Respuesta = Partial<Preview> & { error?: string; allowed?: boolean; editions?: Edition[]; criteria?: Criterion[]; members?: number; _count?: { members: number } };
const leer = async (res: Response): Promise<Respuesta> => (await leerJson<Respuesta>(res)).data || {};

const suggestedName = (ed?: Edition, c?: Criterion) => (ed && c ? `${c.short} · ${ed.title}` : '');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function SmartListForm({ token, tags, colors, onClose, onCreated }: Props) {
    const [editions, setEditions] = useState<Edition[]>([]);
    const [criteria, setCriteria] = useState<Criterion[]>([]);
    const [allowed, setAllowed] = useState(true);
    const [ready, setReady] = useState(false);
    const [eventId, setEventId] = useState('');
    const [criterion, setCriterion] = useState('video');
    const [name, setName] = useState('');
    const [touched, setTouched] = useState(false);
    const [color, setColor] = useState('#8B5CF6');
    const [picked, setPicked] = useState<string[]>(() => tags.filter(t => /feria de proyectos/i.test(t.name)).map(t => t.name));
    const [preview, setPreview] = useState<Preview | null>(null);
    const [previewError, setPreviewError] = useState('');
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

    useEffect(() => {
        let alive = true;
        (async () => {
            try {
                const res = await fetch(`${API}/crm/lists/smart/options`, { headers });
                const d = await leer(res);
                if (!alive) return;
                if (!res.ok) throw new Error(d?.error || 'No se pudieron leer las ediciones de la Feria.');
                setAllowed(d.allowed !== false);
                setEditions(d.editions || []);
                setCriteria(d.criteria || []);
                // La edición con más proyectos postulados es la que está en marcha.
                const main = [...(d.editions || [])].sort((a: Edition, b: Edition) => b.submissions - a.submissions)[0];
                if (main) setEventId(main.eventId);
            } catch (e) { if (alive) setPreviewError((e as Error).message); } finally { if (alive) setReady(true); }
        })();
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const edition = editions.find(e => e.eventId === eventId);
    const crit = criteria.find(c => c.key === criterion);
    const finalName = touched ? name : suggestedName(edition, crit);

    useEffect(() => {
        if (!eventId) return undefined;
        let alive = true;
        setLoading(true); setPreview(null); setPreviewError('');
        (async () => {
            try {
                const res = await fetch(`${API}/crm/lists/smart/preview`, { method: 'POST', headers, body: JSON.stringify({ eventId, criterion }) });
                const d = await leer(res);
                if (!alive) return;
                if (!res.ok || !d.stats) throw new Error(d.error || 'No se pudo leer la Feria de Proyectos.');
                setPreview(d as Preview);
            } catch (e) { if (alive) setPreviewError((e as Error).message); } finally { if (alive) setLoading(false); }
        })();
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [eventId, criterion]);

    const create = async () => {
        setSaving(true);
        try {
            const res = await fetch(`${API}/crm/lists`, {
                method: 'POST', headers,
                body: JSON.stringify({ name: finalName.trim(), description: crit ? `Encargados de proyectos: ${crit.label.toLowerCase()}` : '', color, tags: picked, smart: { eventId, criterion } }),
            });
            const d = await leer(res);
            if (!res.ok) throw new Error(d?.error || 'No se pudo crear la lista.');
            toast.success(`Lista creada con ${plural(d._count?.members || 0, 'contacto', 'contactos')}`);
            onCreated();
        } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
    };

    const label = 'block text-xs font-bold text-gray-500 mb-1';
    const input = 'w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white focus:ring-2 focus:ring-rotary-blue outline-none';

    return (
        <div className="bg-violet-50/40 border border-violet-200 rounded-xl p-5 mb-6">
            <div className="flex items-start justify-between mb-4 gap-3">
                <div>
                    <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-violet-600" /> Lista inteligente de la Feria de Proyectos</h3>
                    <p className="text-xs text-gray-500 mt-0.5">Reúne a los encargados de los proyectos que tienen algo pendiente. Cuando el club lo sube, su encargado sale solo de la lista.</p>
                </div>
                <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>
            </div>

            {!ready ? <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div>
                : !allowed ? <p className="text-sm text-gray-600">Sólo la administración de la plataforma puede crear estas listas.</p>
                    : !editions.length ? <p className="text-sm text-gray-600">{previewError || 'No hay ediciones de la Feria de Proyectos.'}</p> : (
                        <div className="space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className={label} htmlFor="smart-event">Edición de la Feria</label>
                                    <select id="smart-event" value={eventId} onChange={e => setEventId(e.target.value)} className={input}>
                                        {editions.map(e => <option key={e.eventId} value={e.eventId}>{e.title}{e.location ? ` — ${e.location}` : ''}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className={label} htmlFor="smart-crit">Quiénes entran</label>
                                    <select id="smart-crit" value={criterion} onChange={e => setCriterion(e.target.value)} className={input}>
                                        {criteria.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label className={label} htmlFor="smart-name">Nombre de la lista</label>
                                <input id="smart-name" value={finalName} onChange={e => { setTouched(true); setName(e.target.value); }} className={input} />
                            </div>
                            <div className="flex items-center gap-x-6 gap-y-3 flex-wrap">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-bold text-gray-500">Color:</span>
                                    {colors.map(c => (
                                        <button key={c} type="button" aria-label={`Color ${c}`} onClick={() => setColor(c)}
                                            className={`w-5 h-5 rounded-full ${color === c ? 'ring-2 ring-offset-2 ring-gray-800' : ''}`} style={{ backgroundColor: c }} />
                                    ))}
                                </div>
                                {tags.length > 0 && (
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-xs font-bold text-gray-500">Etiquetas:</span>
                                        {tags.map(t => {
                                            const on = picked.includes(t.name);
                                            return (
                                                <button key={t.id} type="button" onClick={() => setPicked(on ? picked.filter(x => x !== t.name) : [...picked, t.name])}
                                                    className={`px-2.5 py-1 rounded-full text-xs font-bold border ${on ? 'text-white border-transparent' : 'bg-white text-gray-600 border-gray-200'}`}
                                                    style={on ? { backgroundColor: t.color || '#64748B' } : {}}>{t.name}</button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            <div className="bg-white border border-gray-200 rounded-lg">
                                {loading ? <p className="p-4 text-sm text-gray-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Consultando quiénes faltan…</p>
                                    : previewError ? <p className="p-4 text-sm text-red-600">{previewError}</p>
                                        : preview && (
                                            <>
                                                <p className="px-4 py-3 text-sm text-gray-700 border-b border-gray-100">
                                                    Hoy entran <strong>{plural(preview.stats.people, 'encargado', 'encargados')}</strong> de {plural(preview.stats.projects, 'proyecto pendiente', 'proyectos pendientes')}; {preview.stats.withWhatsapp} con número de WhatsApp.
                                                </p>
                                                {preview.people.length > 0 && (
                                                    <ul className="max-h-60 overflow-y-auto divide-y divide-gray-50">
                                                        {preview.people.map(p => (
                                                            <li key={p.phone || p.email} className="px-4 py-2 text-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4">
                                                                <span className="min-w-0">
                                                                    <span className="font-semibold text-gray-900">{p.name}</span>
                                                                    <span className="block text-xs text-gray-500 truncate">{p.clubName ? `${p.clubName} · ` : ''}{p.projects.map(x => x.projectName).join(' · ')}</span>
                                                                </span>
                                                                <span className="shrink-0 text-xs text-gray-600 flex items-center gap-1">
                                                                    {p.phone ? <><MessageCircle className="w-3.5 h-3.5 text-emerald-600" /> +{p.phone}</> : <><Mail className="w-3.5 h-3.5 text-sky-600" /> Sólo correo{p.phoneRaw ? ` (teléfono no válido: ${p.phoneRaw})` : ''}</>}
                                                                </span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                )}
                                                {preview.unreachable.length > 0 && (
                                                    <p className="px-4 py-3 text-xs text-amber-800 bg-amber-50 border-t border-amber-100 flex gap-2">
                                                        <AlertTriangle className="w-4 h-4 shrink-0" />
                                                        <span>No pueden entrar porque no tienen un teléfono ni un correo válido: {preview.unreachable.map(u => `${u.projectName}${u.phoneRaw ? ` (${u.phoneRaw})` : ''}`).join(', ')}.</span>
                                                    </p>
                                                )}
                                            </>
                                        )}
                            </div>

                            <div className="flex gap-2">
                                <button type="button" onClick={create} disabled={saving || loading || !preview || !finalName.trim()}
                                    className="flex items-center gap-2 bg-rotary-blue text-white px-5 py-2 rounded-lg font-bold text-sm hover:bg-sky-800 disabled:opacity-50">
                                    {saving && <Loader2 className="w-4 h-4 animate-spin" />} Crear lista inteligente
                                </button>
                                <button type="button" onClick={onClose} className="px-5 py-2 rounded-lg font-bold text-sm text-gray-600 hover:bg-gray-200">Cancelar</button>
                            </div>
                        </div>
                    )}
        </div>
    );
}

export interface SmartInfo {
    kind?: string;
    criterionLabel: string; eventTitle: string | null; syncedAt: string | null; error: string | null;
    stats: Preview['stats'] | null; lastChange: { at: string; added: number; removed: number } | null;
}

const when = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Qué regla sigue la lista, cuándo se actualizó y quién se movió. */
export const SmartListStatus = ({ listId, smart, token, onRefreshed }: { listId: string; smart: SmartInfo; token: string | null; onRefreshed: () => void }) => {
    const [busy, setBusy] = useState(false);
    const refresh = async () => {
        setBusy(true);
        try {
            const res = await fetch(`${API}/crm/lists/${listId}/refresh`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
            const d = await leer(res);
            if (!res.ok) throw new Error(d?.error || 'No se pudo actualizar.');
            toast.success(`Lista al día: ${plural(d.members || 0, 'contacto', 'contactos')}`);
            onRefreshed();
        } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
    };
    const c = smart.lastChange;
    return (
        <div className="text-xs text-gray-600 mb-2 space-y-1">
            <p className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold bg-violet-100 text-violet-800"><Sparkles className="w-3 h-3" /> Inteligente · {smart.criterionLabel}</span>
                <button type="button" onClick={refresh} disabled={busy} title="Actualizar ahora" aria-label="Actualizar la lista ahora" className="p-1 text-gray-500 hover:text-rotary-blue">
                    <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                </button>
            </p>
            {smart.error ? <p className="text-red-600">No se pudo actualizar: {smart.error} Conserva los contactos anteriores.</p>
                : smart.syncedAt && <p>Actualizada: {when(smart.syncedAt)}</p>}
            {c && <p>Último cambio ({when(c.at)}): {[c.removed ? plural(c.removed, 'salió', 'salieron') : '', c.added ? plural(c.added, 'entró', 'entraron') : ''].filter(Boolean).join(', ')}</p>}
            {!!smart.stats?.unreachable && <p className="text-amber-700">{smart.kind === 'rotary_clubs'
                ? plural(smart.stats.unreachable, 'club sin correo ni teléfono válido', 'clubes sin correo ni teléfono válido')
                : plural(smart.stats.unreachable, 'proyecto sin contacto válido', 'proyectos sin contacto válido')}</p>}
        </div>
    );
};
