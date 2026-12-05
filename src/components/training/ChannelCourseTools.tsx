/**
 * Herramientas de un canal MULTICURSO (v4.1424.0):
 *
 * - `FolderCoursesDialog` — «Detectar cursos desde esta carpeta»: la PROPUESTA
 *   del servidor (subcarpeta = curso, subcarpeta de segundo nivel = módulo,
 *   cada archivo con su tipo real), elegir qué se incorpora y qué archivo se
 *   excluye, y confirmar. Nada se mueve, copia ni vuelve a subir: se crean
 *   referencias en BORRADOR. Repetirlo no duplica (claves por id).
 * - `PublishCoursesDialog` — «Publicar cursos seleccionados»: el RESUMEN de lo
 *   que quedará visible y lo que NO, antes de confirmar.
 */
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, FolderSearch, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { COURSE_KIND_LABELS, ITEM_KIND_LABELS } from '../../lib/trainingChannel';
import { campo, btnPrimario, btnSecundario, Campo, Dialogo } from '../learning/learningUi';

type Api = (method: string, path: string, body?: unknown) => Promise<any>;
interface Counts { video: number; documento: number; imagen: number; audio: number; total: number }
interface PlanFile { mediaId: string; title: string; kind: string }
interface PlanCourse {
    folderId: string; name: string; kind: string; counts: Counts; existing: boolean; files: PlanFile[];
    modules: { folderId: string; name: string; counts: Counts; files: PlanFile[] }[];
}
interface Detection {
    folder: { id: string; name: string };
    plan: { loose: number; totals: Counts; deepFolders: number; cycles: number; truncated: boolean; courses: PlanCourse[] };
    diff: { coursesNew: number; modulesNew: number; renamed: { id: string; title: string; name: string }[]; itemsNew: number; itemsKept: number; coursesMissing: { id: string; title: string }[]; itemsMissing: number };
    suggestedMode: string;
}

const countsText = (c: Counts) => [
    c.video && `${c.video} ${c.video === 1 ? 'video' : 'videos'}`,
    c.documento && `${c.documento} ${c.documento === 1 ? 'documento' : 'documentos'}`,
    c.audio && `${c.audio} ${c.audio === 1 ? 'audio' : 'audios'}`,
    c.imagen && `${c.imagen} ${c.imagen === 1 ? 'imagen' : 'imágenes'}`,
].filter(Boolean).join(' · ') || 'Sin archivos';

export const FolderCoursesDialog = ({ api, channelId, folderId, folderName, onClose, onDone }: {
    api: Api; channelId: string; folderId: string | null; folderName?: string | null; onClose: () => void; onDone: () => void;
}) => {
    const [folders, setFolders] = useState<{ id: string; name: string; parentId: string | null }[] | null>(null);
    const [chosen, setChosen] = useState<string>(folderId || '');
    const [data, setData] = useState<Detection | null>(null);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [include, setInclude] = useState<Set<string>>(new Set());
    const [exclude, setExclude] = useState<Set<string>>(new Set());
    const [open, setOpen] = useState<string | null>(null);

    // Un canal sin carpeta elige una de la Biblioteca del sitio.
    useEffect(() => {
        if (folderId) return;
        let alive = true;
        api('GET', 'admin/library-folders').then(r => { if (alive) setFolders(r.folders || []); }).catch((e: any) => { if (alive) setError(e?.message || 'No se pudieron cargar las carpetas.'); });
        return () => { alive = false; };
    }, [api, folderId]);

    const folderPath = useMemo(() => {
        const byId = new Map((folders || []).map(f => [f.id, f]));
        return (folders || []).map(f => {
            const parts = [f.name]; let p = f.parentId; let guard = 0;
            while (p && byId.has(p) && guard++ < 8) { parts.unshift(byId.get(p)!.name); p = byId.get(p)!.parentId; }
            return { id: f.id, label: parts.join(' / ') };
        }).sort((a, b) => a.label.localeCompare(b.label, 'es', { numeric: true }));
    }, [folders]);

    const detect = async () => {
        if (!chosen) return;
        setLoading(true); setError(null); setData(null);
        try {
            const res: Detection = await api('POST', `admin/channel/${channelId}/folder/detect`, { folderId: chosen });
            setData(res);
            // Por defecto se proponen los CURSOS; referencia y portadas también se incorporan (nunca se publican).
            setInclude(new Set(res.plan.courses.map(c => c.folderId)));
            setExclude(new Set());
        } catch (e: any) { setError(e?.message || 'No se pudo analizar la carpeta.'); }
        finally { setLoading(false); }
    };
    useEffect(() => { if (folderId) detect(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [folderId]);

    const toggle = (set: Set<string>, id: string, setter: (s: Set<string>) => void) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); setter(n); };
    const selectedFiles = useMemo(() => {
        if (!data) return 0;
        return data.plan.courses.filter(c => include.has(c.folderId))
            .reduce((n, c) => n + [...c.files, ...c.modules.flatMap(m => m.files)].filter(f => !exclude.has(f.mediaId)).length, 0);
    }, [data, include, exclude]);

    const confirm = async () => {
        if (!data) return;
        setSaving(true);
        try {
            const res = await api('POST', `admin/channel/${channelId}/folder/import`, { folderId: data.folder.id, include: [...include], exclude: [...exclude] });
            const s = res.stats || {};
            toast.success(`Incorporado en borrador: ${s.coursesNew || 0} cursos, ${s.modulesNew || 0} módulos y ${s.itemsNew || 0} archivos${s.itemsKept ? ` · ${s.itemsKept} ya estaban` : ''}.`);
            onDone();
        } catch (e: any) { toast.error(e?.message || 'No se pudieron incorporar los cursos.'); }
        finally { setSaving(false); }
    };

    return (
        <Dialogo wide title={<span className="inline-flex items-center gap-2"><FolderSearch className="h-4 w-4 text-rotary-blue" /> Detectar cursos desde esta carpeta</span>} onClose={onClose}
            footer={<>
                <button type="button" className={btnSecundario} onClick={onClose}>Cancelar</button>
                <button type="button" className={btnPrimario} disabled={!data || saving || include.size === 0} onClick={confirm}>{saving && <Loader2 className="h-4 w-4 animate-spin" />} Incorporar {include.size} {include.size === 1 ? 'carpeta' : 'carpetas'} ({selectedFiles} archivos)</button>
            </>}>
            <div className="space-y-4">
                <p className="text-sm text-gray-500">Cada subcarpeta se propone como un curso y cada subcarpeta interna como un módulo. Los archivos NO se mueven, copian ni vuelven a subir: se crean referencias en borrador. Puedes repetirlo; lo ya incorporado no se duplica ni se sobrescribe.</p>
                {!folderId && (
                    <div className="flex flex-wrap items-end gap-2">
                        <Campo label="Carpeta de la Biblioteca" className="min-w-[260px] flex-1">
                            <select className={campo} value={chosen} onChange={e => { setChosen(e.target.value); setData(null); }}>
                                <option value="">{folders === null ? 'Cargando…' : 'Elige una carpeta'}</option>
                                {folderPath.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                            </select>
                        </Campo>
                        <button type="button" className={btnSecundario} disabled={!chosen || loading} onClick={detect}>{loading && <Loader2 className="h-4 w-4 animate-spin" />} Analizar</button>
                    </div>
                )}
                {folderId && <p className="text-sm text-gray-700">Carpeta: <b>{folderName || data?.folder.name || '…'}</b></p>}
                {loading && <p className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Analizando la carpeta…</p>}
                {error && <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"><AlertTriangle className="mt-0.5 h-4 w-4 flex-none" /> {error}</p>}

                {data && (
                    <>
                        <div className="grid gap-2 rounded-xl bg-gray-50 p-3 text-xs text-gray-600 sm:grid-cols-2">
                            <p><b>{data.plan.courses.length}</b> subcarpetas · <b>{data.plan.totals.total}</b> archivos ({countsText(data.plan.totals)})</p>
                            <p>Nuevo: <b>{data.diff.coursesNew}</b> cursos · <b>{data.diff.modulesNew}</b> módulos · <b>{data.diff.itemsNew}</b> archivos · Ya incorporados: {data.diff.itemsKept}</p>
                            {data.plan.loose > 0 && <p>{data.plan.loose} archivos sueltos en la carpeta principal (quedan como material del canal).</p>}
                            {data.diff.renamed.length > 0 && <p>{data.diff.renamed.length} carpetas cambiaron de nombre: se registra, el título público NO se cambia.</p>}
                            {(data.diff.coursesMissing.length > 0 || data.diff.itemsMissing > 0) && <p className="text-amber-700">Ya no están en la carpeta: {data.diff.coursesMissing.length} carpetas y {data.diff.itemsMissing} archivos. Se marcan, no se borran.</p>}
                            {data.plan.deepFolders > 0 && <p className="text-amber-700">{data.plan.deepFolders} carpetas a más de dos niveles: sus archivos se agrupan en el módulo que las contiene.</p>}
                            {data.plan.truncated && <p className="text-amber-700">La carpeta es muy grande: se analizó una parte.</p>}
                        </div>
                        {data.plan.courses.length === 0 && <p className="text-sm text-gray-500">Esta carpeta no tiene subcarpetas. Sus archivos se muestran como un canal de videos.</p>}
                        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100">
                            {data.plan.courses.map(c => {
                                const files = [...c.files.map(f => ({ ...f, module: '' })), ...c.modules.flatMap(m => m.files.map(f => ({ ...f, module: m.name })))];
                                return (
                                    <li key={c.folderId} className="px-3 py-2">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <input type="checkbox" aria-label={`Incorporar ${c.name}`} checked={include.has(c.folderId)} onChange={() => toggle(include, c.folderId, setInclude)} />
                                            <button type="button" className="text-gray-400" aria-label="Ver archivos" onClick={() => setOpen(o => (o === c.folderId ? null : c.folderId))}>{open === c.folderId ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</button>
                                            <span className="font-semibold text-gray-900">{c.name}</span>
                                            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${c.kind === 'curso' ? 'border-sky-200 bg-sky-50 text-sky-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>{COURSE_KIND_LABELS[c.kind] || c.kind}{c.kind !== 'curso' ? ' · no se publica' : ''}</span>
                                            {c.existing && <span className="text-[11px] text-gray-400">ya incorporado</span>}
                                            <span className="ml-auto text-xs text-gray-500">{countsText(c.counts)}{c.modules.length ? ` · ${c.modules.length} ${c.modules.length === 1 ? 'módulo' : 'módulos'}` : ''}</span>
                                        </div>
                                        {open === c.folderId && (
                                            <ul className="ml-12 mt-2 space-y-1 text-xs">
                                                {files.map(f => (
                                                    <li key={f.mediaId} className="flex items-center gap-2">
                                                        <input type="checkbox" aria-label={`Incluir ${f.title}`} checked={!exclude.has(f.mediaId)} onChange={() => toggle(exclude, f.mediaId, setExclude)} />
                                                        <span className={`truncate ${exclude.has(f.mediaId) ? 'text-gray-400 line-through' : 'text-gray-700'}`}>{f.title}</span>
                                                        <span className="flex-none text-gray-400">{ITEM_KIND_LABELS[f.kind] || f.kind}{f.module ? ` · ${f.module}` : ''}</span>
                                                    </li>
                                                ))}
                                                {files.length === 0 && <li className="text-gray-400">Sin archivos.</li>}
                                            </ul>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </>
                )}
            </div>
        </Dialogo>
    );
};

interface PublishSummary {
    summary: { id: string; title: string; alreadyPublished: boolean; video: number; documento: number; audio: number; enlace: number; blocked: { id: string; title: string; reason: string }[] }[];
    warnings: string[]; itemsToPublish: number;
}

export const PublishCoursesDialog = ({ api, channelId, courseIds, onClose, onDone }: {
    api: Api; channelId: string; courseIds: string[]; onClose: () => void; onDone: () => void;
}) => {
    const [data, setData] = useState<PublishSummary | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        let alive = true;
        api('POST', `admin/channel/${channelId}/publish-courses`, { courseIds, dryRun: true })
            .then(r => { if (alive) setData(r); }).catch((e: any) => { if (alive) setError(e?.message || 'No se pudo preparar el resumen.'); });
        return () => { alive = false; };
    }, [api, channelId, courseIds]);

    const confirm = async () => {
        setSaving(true);
        try {
            const r = await api('POST', `admin/channel/${channelId}/publish-courses`, { courseIds });
            toast.success(`Publicados ${r.published.courses} cursos y ${r.published.items} materiales.`);
            onDone();
        } catch (e: any) { toast.error(e?.message || 'No se pudieron publicar los cursos.'); }
        finally { setSaving(false); }
    };

    return (
        <Dialogo wide title="Publicar cursos seleccionados" onClose={onClose}
            footer={<><button type="button" className={btnSecundario} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimario} disabled={!data || saving || data.summary.length === 0} onClick={confirm}>{saving && <Loader2 className="h-4 w-4 animate-spin" />} Confirmar publicación</button></>}>
            {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            {!data && !error && <p className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Preparando el resumen…</p>}
            {data && (
                <div className="space-y-3">
                    {data.warnings.map(w => <p key={w} className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"><AlertTriangle className="mt-0.5 h-4 w-4 flex-none" /> {w}</p>)}
                    <p className="text-sm text-gray-600">Quedarán visibles {data.summary.length} cursos y {data.itemsToPublish} materiales que hoy están en borrador. Lo bloqueado no se publica.</p>
                    <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100">
                        {data.summary.map(s => (
                            <li key={s.id} className="px-3 py-2 text-sm">
                                <div className="flex flex-wrap items-center gap-2">
                                    <b className="text-gray-900">{s.title}</b>
                                    {s.alreadyPublished && <span className="text-[11px] text-gray-400">ya publicado</span>}
                                    <span className="ml-auto text-xs text-gray-500">{s.video} videos · {s.documento} documentos · {s.audio} audios · {s.enlace} enlaces</span>
                                </div>
                                {s.blocked.length > 0 && (
                                    <ul className="mt-1 space-y-0.5 text-xs text-rose-700">
                                        {s.blocked.map(b => <li key={b.id}>No se publica «{b.title}»: {b.reason}</li>)}
                                    </ul>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </Dialogo>
    );
};
