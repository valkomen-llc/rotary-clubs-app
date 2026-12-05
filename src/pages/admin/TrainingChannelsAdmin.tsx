/**
 * Canales de capacitación — el administrador (v4.1423.0) — `/admin/canales-capacitacion`
 *
 * Seis secciones: Canales · Cursos y contenidos · Fuentes externas · Clubes y
 * aliados · Analítica · Configuración.
 *
 * Capacitaciones es quien administra los canales; la Biblioteca de Medios es
 * UNO de sus proveedores de contenido, junto con Google Drive, YouTube, Vimeo
 * y los enlaces educativos. Un canal se crea aquí sin carpeta previa (y la
 * Biblioteca conserva «Administrar canal» para convertir una carpeta).
 *
 * Nada se copia: cada material es una referencia. Nada se inventa: lo que se
 * sincroniza entra en BORRADOR con su nombre real, y un material sin título
 * no se publica. El alcance (el sitio) lo decide el SERVIDOR con la sesión.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    AlertTriangle, Archive, ArrowDown, ArrowUp, BarChart3, BookOpen, Cloud, ExternalLink, Eye, EyeOff, FolderPlus, ImageIcon,
    FolderSearch, GraduationCap, LayoutDashboard, Link2, Loader2, Plus, RefreshCw, Settings, ShieldCheck, Trash2, Users,
} from 'lucide-react';
import { toast } from 'sonner';
import AdminLayout from '../../components/admin/AdminLayout';
import MediaPicker from '../../components/admin/content-studio/MediaPicker';
import { FolderCoursesDialog, PublishCoursesDialog } from '../../components/training/ChannelCourseTools';
import CoverDialog, { type CoverTarget } from '../../components/training/CoverDialog';
import { useAuth } from '../../hooks/useAuth';
import { useClub } from '../../contexts/ClubContext';
import { EXTERNAL_STATUSES, parseExternal, type ExternalStatus } from '../../lib/externalContent';
import { adminTraining, CHANNEL_STATE_LABELS, COURSE_KIND_LABELS, ITEM_KIND_LABELS, PROVIDER_LABELS, type ClubRef } from '../../lib/trainingChannel';
import { campo, btnPrimario, btnSecundario, btnPeligro, Campo, Cargando, Vacio, Dialogo, TARJETA } from '../../components/learning/learningUi';

type Tab = 'canales' | 'resumen' | 'contenidos' | 'fuentes' | 'aliados' | 'analitica' | 'config';
const TABS: { id: Tab; label: string; icon: typeof BookOpen }[] = [
    { id: 'canales', label: 'Canales', icon: GraduationCap },
    { id: 'resumen', label: 'Resumen', icon: LayoutDashboard },
    { id: 'contenidos', label: 'Cursos y contenidos', icon: BookOpen },
    { id: 'fuentes', label: 'Fuentes externas', icon: Cloud },
    { id: 'aliados', label: 'Clubes y aliados', icon: Users },
    { id: 'analitica', label: 'Analítica', icon: BarChart3 },
    { id: 'config', label: 'Configuración', icon: Settings },
];

interface Partner { name: string; url: string | null; logoUrl: string | null }
interface Channel {
    id: string; slug: string; name: string; description: string; status: string; active: boolean; folderId: string | null; folderName?: string | null;
    bannerUrl: string | null; logoUrl: string | null; credits: string; partners: Partner[]; categories: string[]; tags: string[];
    ownerClubProfileId: string | null; participantClubIds: string[]; commentsEnabled: boolean; seoTitle: string | null; seoDescription: string | null;
    publicUrl: string; mode?: string; owner?: ClubRef | null; coursesCount?: number; itemsCount?: number; videosCount?: number; sourcesCount?: number;
}
interface Course { id: string; slug: string; title: string; description: string; coverUrl: string | null; kind: string; status: string; category: string | null; syncState: string | null; sourceId: string | null; parentId?: string | null; sourceName?: string | null }
interface Item {
    id: string; courseId: string | null; moduleId?: string | null; kind: string; provider: string; title: string; description: string; status: string; complementary: boolean;
    url: string | null; syncState: string | null; external: { status?: string; detail?: string; checkedAt?: string } | null;
    thumbUrl?: string | null;
    view: { openUrl: string | null; embedUrl: string | null; thumbUrl?: string | null };
}
interface Source { id: string; provider?: string; externalId?: string; syncHistory?: { at: string; status: string; stats: any }[]; kind: string; url: string; label: string; mode: string; autoSync: boolean; lastSyncAt: string | null; lastSyncStatus: string | null; lastSyncDetail: string | null; lastSyncStats: any }
interface Full {
    channel: Channel; courses: Course[]; items: Item[]; sources: Source[]; covers: { id: string; title: string; url: string }[];
    clubs: { owner: ClubRef | null; participants: ClubRef[] };
    drive: { oauthConfigured: boolean; apiKeyConfigured: boolean; connection: { email: string | null; since: string } | null };
}

const STATE_TONE: Record<string, string> = {
    borrador: 'bg-gray-100 text-gray-600 border-gray-200', publicado: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    oculto: 'bg-amber-50 text-amber-700 border-amber-200', archivado: 'bg-slate-100 text-slate-500 border-slate-200',
};
const SYNC_LABEL: Record<string, string> = { nuevo: 'Nuevo · por revisar', modificado: 'Cambió en la fuente', inaccesible: 'Ya no está en la fuente' };
const libraryStats = (st: any) => st ? `${st.coursesNew || 0} cursos nuevos · ${st.modulesNew || 0} módulos · ${st.itemsNew || 0} archivos nuevos · ${st.itemsKept || 0} sin cambios · ${st.renamed || 0} renombradas · ${(st.coursesMissing || 0) + (st.itemsMissing || 0)} ya no están · ${st.restored || 0} recuperados` : '';
const NO_FILTER = { kind: '', provider: '', status: '', sync: '' };
// El TIPO del canal (v4.1425): lo elige quien lo crea y se cambia en Configuración.
const MODE_LABELS: Record<string, string> = { videos: 'Canal de capacitaciones', cursos: 'Canal de cursos' };
const MODE_HELP: Record<string, string> = { videos: 'Videos sueltos, uno detrás de otro.', cursos: 'Cursos con lecciones, módulos y materiales (por ejemplo, una carpeta con Curso 1, Curso 2…).' };
const SYNC_TONE: Record<string, string> = { nuevo: 'bg-sky-50 text-sky-700 border-sky-200', modificado: 'bg-amber-50 text-amber-700 border-amber-200', inaccesible: 'bg-rose-50 text-rose-700 border-rose-200' };
const EXT_TONE: Record<string, string> = { emerald: 'text-emerald-700', gray: 'text-gray-500', amber: 'text-amber-700', rose: 'text-rose-700' };
const chip = 'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold';
const fecha = (v?: string | null) => (v ? new Date(v).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const lista = (v: string) => v.split(',').map(s => s.trim()).filter(Boolean);

const StateChip = ({ status }: { status: string }) => <span className={`${chip} ${STATE_TONE[status] || STATE_TONE.borrador}`}>{CHANNEL_STATE_LABELS[status] || status}</span>;

const StateSelect = ({ value, onChange, disabled, label }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string }) => (
    <select aria-label={label} value={value} disabled={disabled} onChange={e => onChange(e.target.value)} className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-700 disabled:opacity-50">
        {Object.entries(CHANNEL_STATE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
);

/** El estado del archivo en su proveedor, con el motivo y qué hacer. */
const ExternalBadge = ({ item }: { item: Item }) => {
    if (item.provider === 'library' || item.provider === 'link') return null;
    const st = (item.external?.status || 'pending') as ExternalStatus;
    const spec = EXTERNAL_STATUSES[st];
    if (!spec) return null;
    return <span className={`text-[11px] font-semibold ${EXT_TONE[spec.tone] || 'text-gray-500'}`} title={`${spec.help}${item.external?.detail ? ` ${item.external.detail}` : ''}`}>{spec.label}</span>;
};

const ItemRow = ({ item, courses, busy, onPatch, onRemove, onMove, onCover }: {
    item: Item; courses: Course[]; busy: boolean; onPatch: (id: string, body: Record<string, unknown>) => void; onRemove: (item: Item) => void; onMove: (item: Item, dir: -1 | 1) => void;
    onCover: (item: Item) => void;
}) => {
    const [title, setTitle] = useState(item.title);
    useEffect(() => { setTitle(item.title); }, [item.title]);
    return (
        <li className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <div className="flex flex-none flex-col">
                <button type="button" aria-label="Subir" disabled={busy} onClick={() => onMove(item, -1)} className="text-gray-300 hover:text-gray-600 disabled:opacity-40"><ArrowUp className="h-3.5 w-3.5" /></button>
                <button type="button" aria-label="Bajar" disabled={busy} onClick={() => onMove(item, 1)} className="text-gray-300 hover:text-gray-600 disabled:opacity-40"><ArrowDown className="h-3.5 w-3.5" /></button>
            </div>
            {/* v4.1427 — la portada de la lección: propia, o la miniatura automática del archivo. */}
            <button type="button" onClick={() => onCover(item)} disabled={busy} title={item.thumbUrl ? 'Cambiar la portada' : 'Agregar portada'}
                className="group relative flex h-11 w-[72px] flex-none items-center justify-center overflow-hidden rounded-lg border border-dashed border-gray-200 bg-gray-50 text-gray-400 hover:border-rotary-blue hover:text-rotary-blue">
                {item.thumbUrl || item.view?.thumbUrl
                    ? <img src={item.thumbUrl || item.view?.thumbUrl || ''} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-cover" />
                    : <span className="flex flex-col items-center text-[9px] font-bold uppercase leading-tight"><ImageIcon className="h-4 w-4" />Portada</span>}
                {(item.thumbUrl || item.view?.thumbUrl) && <span className="absolute inset-0 hidden items-center justify-center bg-black/50 text-[10px] font-bold text-white group-hover:flex">Cambiar</span>}
            </button>
            <div className="min-w-[220px] flex-1">
                <input
                    aria-label="Título del material" value={title} placeholder="Escribe el título (obligatorio para publicar)" disabled={busy}
                    onChange={e => setTitle(e.target.value)} onBlur={() => { if (title.trim() !== item.title) onPatch(item.id, { title }); }}
                    className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold text-gray-900 hover:border-gray-200 focus:border-rotary-blue focus:bg-white focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1.5 text-[11px] text-gray-400">
                    <span>{ITEM_KIND_LABELS[item.kind] || item.kind}</span><span>·</span><span>{PROVIDER_LABELS[item.provider] || item.provider}</span>
                    <ExternalBadge item={item} />
                    {item.syncState && <span className={`${chip} ${SYNC_TONE[item.syncState] || ''}`}>{SYNC_LABEL[item.syncState] || item.syncState}</span>}
                    {item.view?.openUrl && <a href={item.view.openUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-rotary-blue hover:underline"><ExternalLink className="h-3 w-3" /> Abrir</a>}
                </div>
            </div>
            <select aria-label="Tipo" value={item.kind} disabled={busy} onChange={e => onPatch(item.id, { kind: e.target.value })} className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700">
                {Object.entries(ITEM_KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <select aria-label="Curso" value={item.courseId || ''} disabled={busy} onChange={e => onPatch(item.id, { courseId: e.target.value || null })} className="max-w-[170px] rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700">
                <option value="">Sin curso (material del canal)</option>
                {courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
            <label className="inline-flex items-center gap-1 text-[11px] text-gray-500"><input type="checkbox" checked={item.complementary} disabled={busy} onChange={e => onPatch(item.id, { complementary: e.target.checked })} /> Complementario</label>
            <StateSelect label="Estado del material" value={item.status} disabled={busy} onChange={v => onPatch(item.id, { status: v })} />
            <button type="button" aria-label="Quitar del canal" title="Quita la referencia; el archivo original no se toca" disabled={busy} onClick={() => onRemove(item)} className="text-gray-300 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
        </li>
    );
};

const TrainingChannelsAdmin = () => {
    const { user } = useAuth();
    const { club } = useClub();
    const [params, setParams] = useSearchParams();
    // El operador de la plataforma actúa sobre el sitio en el que está parado; el resto, sobre el de su sesión (lo decide el servidor).
    const scope = user?.role === 'administrator' ? (club?.id || null) : null;

    const [tab, setTab] = useState<Tab>('canales');
    const [channels, setChannels] = useState<Channel[] | null>(null);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [full, setFull] = useState<Full | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [newChannel, setNewChannel] = useState<{ name: string; description: string; mode: string } | null>(null);
    const [newCourse, setNewCourse] = useState<string | null>(null);
    const [courseEdit, setCourseEdit] = useState<Course | null>(null);
    // v4.1427 — portada de un curso, módulo o lección.
    const [coverEdit, setCoverEdit] = useState<CoverTarget | null>(null);
    const [addTo, setAddTo] = useState<{ courseId: string | null; text: string } | null>(null);
    const [picker, setPicker] = useState<{ kind: 'items'; courseId: string | null } | { kind: 'banner' | 'logo' | 'cover' | 'courseCover' } | null>(null);
    const [sourceForm, setSourceForm] = useState({ url: '', mode: 'manual', autoSync: false });
    const [form, setForm] = useState<Partial<Channel> & { categoriesText?: string; tagsText?: string }>({});
    const [clubQuery, setClubQuery] = useState('');
    const [clubResults, setClubResults] = useState<ClubRef[]>([]);
    const [metrics, setMetrics] = useState<any | null>(null);
    const [days, setDays] = useState(30);
    const [detectOpen, setDetectOpen] = useState(false);
    const [selected, setSelected] = useState<string[]>([]);
    const [publishIds, setPublishIds] = useState<string[] | null>(null);
    const [filter, setFilter] = useState(NO_FILTER);

    const api = useCallback((method: string, path: string, body?: unknown) => adminTraining(method, path, body, scope), [scope]);

    const loadChannels = useCallback(async () => {
        try {
            const res = await api('GET', 'admin/channels');
            setChannels(res.channels || []);
            setActiveId(prev => prev && res.channels.some((c: Channel) => c.id === prev) ? prev : (res.channels[0]?.id || null));
            setError(null);
        } catch (e: any) { setError(e?.message || 'No se pudieron cargar los canales.'); setChannels([]); }
    }, [api]);

    const loadFull = useCallback(async (id: string) => {
        try {
            const res: Full = await api('GET', `admin/channel/${id}/full`);
            setFull(res);
            setForm({ ...res.channel, categoriesText: (res.channel.categories || []).join(', '), tagsText: (res.channel.tags || []).join(', ') });
        } catch (e: any) { setError(e?.message || 'No se pudo cargar el canal.'); }
    }, [api]);

    useEffect(() => { if (user) loadChannels(); }, [user, loadChannels]);
    // Enlace directo desde la Biblioteca («Administrar canal» → ?canal=<id>&tab=…).
    useEffect(() => {
        const canal = params.get('canal'); const t = params.get('tab') as Tab | null;
        if (!canal && !t) return;
        if (canal) setActiveId(canal);
        if (t && TABS.some(x => x.id === t)) setTab(t);
        params.delete('canal'); params.delete('tab');
        setParams(params, { replace: true });
    }, [params, setParams]);
    useEffect(() => { setFull(null); setMetrics(null); setSelected([]); setFilter(NO_FILTER); if (activeId) loadFull(activeId); }, [activeId, loadFull]);

    // Retorno del consentimiento de Google Drive.
    useEffect(() => {
        const drive = params.get('drive');
        if (!drive) return;
        if (drive === 'conectado') toast.success('Google Drive quedó conectado para este sitio.');
        else if (drive === 'denegado') toast.error('No se autorizó el acceso a Google Drive.');
        else toast.error('No se pudo completar la conexión con Google Drive.');
        params.delete('drive');
        setParams(params, { replace: true });
        setTab('fuentes');
    }, [params, setParams]);

    useEffect(() => {
        if (tab !== 'analitica' || !activeId) return;
        let alive = true;
        api('GET', `admin/channel/${activeId}/analytics?days=${days}`).then(res => { if (alive) setMetrics(res); }).catch((e: any) => toast.error(e?.message));
        return () => { alive = false; };
    }, [tab, activeId, days, api]);

    useEffect(() => {
        const q = clubQuery.trim();
        if (q.length < 2) { setClubResults([]); return; }
        const t = setTimeout(() => { api('GET', `admin/clubs?q=${encodeURIComponent(q)}`).then(res => setClubResults(res.clubs || [])).catch(() => setClubResults([])); }, 250);
        return () => clearTimeout(t);
    }, [clubQuery, api]);

    /** Ejecuta una acción, avisa el resultado y recarga lo que cambió. Un fallo se MUESTRA: nada se da por hecho. */
    const run = useCallback(async (fn: () => Promise<any>, ok?: string | ((res: any) => string)) => {
        setBusy(true);
        try {
            const res = await fn();
            if (ok) toast.success(typeof ok === 'function' ? ok(res) : ok);
            if (activeId) await loadFull(activeId);
            await loadChannels();
            return res;
        } catch (e: any) { toast.error(e?.message || 'No se pudo completar la acción.'); return null; }
        finally { setBusy(false); }
    }, [activeId, loadFull, loadChannels]);

    const active = useMemo(() => channels?.find(c => c.id === activeId) || null, [channels, activeId]);
    const itemsByCourse = useMemo(() => {
        const map = new Map<string, Item[]>();
        for (const it of full?.items || []) { const k = it.courseId || ''; if (!map.has(k)) map.set(k, []); map.get(k)!.push(it); }
        return map;
    }, [full?.items]);
    const modulesByCourse = useMemo(() => {
        const map = new Map<string, Course[]>();
        for (const c of full?.courses || []) if (c.parentId) { if (!map.has(c.parentId)) map.set(c.parentId, []); map.get(c.parentId)!.push(c); }
        return map;
    }, [full?.courses]);
    const topCourses = useMemo(() => (full?.courses || []).filter(c => !c.parentId), [full?.courses]);
    const filtering = Boolean(filter.kind || filter.provider || filter.status || filter.sync);
    const passes = useCallback((it: Item) => (!filter.kind || it.kind === filter.kind) && (!filter.provider || it.provider === filter.provider)
        && (!filter.status || it.status === filter.status) && (!filter.sync || (filter.sync === 'ninguno' ? !it.syncState : it.syncState === filter.sync)), [filter]);
    const librarySource = useMemo(() => (full?.sources || []).find(s => s.provider === 'library') || null, [full?.sources]);
    const summary = useMemo(() => {
        if (!full) return null;
        const cursos = full.courses.filter(c => c.kind === 'curso');
        const items = full.items;
        const count = (f: (i: Item) => boolean) => items.filter(f).length;
        return {
            courses: cursos.length, coursesPublished: cursos.filter(c => c.status === 'publicado').length, modules: full.courses.filter(c => c.kind === 'modulo').length,
            reference: full.courses.filter(c => c.kind === 'referencia' || c.kind === 'portadas').length,
            videos: count(i => i.kind === 'video'), docs: count(i => i.kind === 'documento'), audio: count(i => i.kind === 'audio'), links: count(i => i.kind === 'enlace'),
            published: count(i => i.status === 'publicado'), pending: count(i => i.syncState === 'nuevo' || i.syncState === 'modificado'),
            drafts: count(i => i.status === 'borrador'), missing: count(i => i.syncState === 'inaccesible'),
            unavailable: count(i => ['needs_permission', 'not_found', 'unavailable', 'invalid'].includes(String(i.external?.status || ''))),
        };
    }, [full]);
    const linkPreview = useMemo(() => (addTo?.text || '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
        const i = line.lastIndexOf('|');
        const url = (i >= 0 ? line.slice(i + 1) : line).trim();
        const title = i >= 0 ? line.slice(0, i).trim() : '';
        const p = parseExternal(url);
        const what = !/^https?:\/\//i.test(url) ? 'No es un enlace http(s)' : p ? (p.valid ? (p.kind === 'folder' ? 'Carpeta de Drive: agrégala como fuente' : PROVIDER_LABELS[p.provider]) : 'Enlace del proveedor sin archivo') : 'Enlace externo (se abre en otra pestaña)';
        return { url, title, what };
    }), [addTo?.text]);

    const patchItem = (id: string, body: Record<string, unknown>) => { run(() => api('PATCH', `admin/items/${id}`, body)); };
    const coverOfItem = (it: Item) => setCoverEdit({ kind: 'item', id: it.id, title: it.title || 'Lección', url: it.thumbUrl || '', fallbackUrl: it.view?.thumbUrl && it.view.thumbUrl !== it.thumbUrl ? it.view.thumbUrl : null });
    const coverOfCourse = (c: Course) => setCoverEdit({ kind: c.kind === 'modulo' ? 'module' : 'course', id: c.id, title: c.title, url: c.coverUrl || '' });
    const saveCover = () => {
        const t = coverEdit;
        if (!t) return;
        const req = t.kind === 'item'
            ? api('PATCH', `admin/items/${t.id}`, { thumbUrl: t.url.trim() })
            : api('PATCH', `admin/courses/${t.id}`, { coverUrl: t.url.trim() });
        run(() => req, t.url.trim() ? 'Portada guardada.' : 'Portada quitada.').then(r => { if (r) setCoverEdit(null); });
    };
    const removeItem = (item: Item) => { if (window.confirm(`¿Quitar «${item.title || 'este material'}» del canal? El archivo original no se borra.`)) run(() => api('DELETE', `admin/items/${item.id}`), 'Material quitado del canal.'); };
    const moveItem = (item: Item, dir: -1 | 1) => {
        const list = [...(itemsByCourse.get(item.courseId || '') || [])];
        const i = list.findIndex(x => x.id === item.id); const j = i + dir;
        if (i < 0 || j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        run(() => api('POST', `admin/channel/${activeId}/order`, { items: list.map(x => x.id) }));
    };
    const moveCourse = (course: Course, dir: -1 | 1) => {
        const list = [...topCourses];
        const i = list.findIndex(x => x.id === course.id); const j = i + dir;
        if (i < 0 || j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        run(() => api('POST', `admin/channel/${activeId}/order`, { courses: list.map(x => x.id) }));
    };
    const createChannel = async () => {
        if (!newChannel?.name.trim()) return;
        setBusy(true);
        try {
            const res = await api('POST', 'admin/channel', { name: newChannel.name, description: newChannel.description, mode: newChannel.mode });
            toast.success('Canal creado en borrador.');
            setNewChannel(null);
            await loadChannels();
            setActiveId(res.channel.id);
            setTab('config');
        } catch (e: any) { toast.error(e?.message || 'No se pudo crear el canal.'); }
        finally { setBusy(false); }
    };
    const saveConfig = (extra: Record<string, unknown> = {}) => run(() => api('PATCH', `admin/channel/${activeId}`, {
        name: form.name, description: form.description || '', slug: form.slug, bannerUrl: form.bannerUrl || '', logoUrl: form.logoUrl || '', credits: form.credits || '',
        categories: lista(form.categoriesText || ''), tags: lista(form.tagsText || ''), commentsEnabled: form.commentsEnabled !== false,
        seoTitle: form.seoTitle || '', seoDescription: form.seoDescription || '', mode: form.mode === 'cursos' ? 'cursos' : 'videos', ...extra,
    }), 'Canal guardado.');
    const saveClubs = (body: Record<string, unknown>) => run(() => api('PATCH', `admin/channel/${activeId}`, body), 'Guardado.');
    const submitLinks = () => {
        if (!addTo) return;
        const entries = linkPreview.map(l => ({ title: l.title, url: l.url }));
        run(() => api('POST', `admin/channel/${activeId}/items`, { courseId: addTo.courseId, entries }), (res) => {
            const parts = [`${res.created.length} agregados`];
            if (res.duplicates) parts.push(`${res.duplicates} ya estaban`);
            if (res.rejected.length) parts.push(`${res.rejected.length} rechazados: ${res.rejected[0].reason}`);
            return parts.join(' · ');
        }).then(res => { if (res) setAddTo(null); });
    };
    const connectDrive = async () => {
        try { const res = await api('POST', 'admin/drive/oauth/start', {}); window.location.href = res.url; }
        catch (e: any) { toast.error(e?.message || 'No se pudo iniciar la conexión.'); }
    };

    /** Eliminar es definitivo y sólo para un canal ARCHIVADO (lo exige el servidor). */
    const removeChannel = async (c: Channel) => {
        if (!window.confirm(`¿Eliminar definitivamente «${c.name}»? Se borran el canal, sus cursos y sus referencias. Los archivos de la Biblioteca y de Google Drive NO se borran. No se puede deshacer.`)) return;
        setBusy(true);
        try {
            await api('DELETE', `admin/channel/${c.id}`);
            toast.success('Canal eliminado.');
            if (activeId === c.id) { setActiveId(null); setFull(null); }
            await loadChannels();
        } catch (e: any) { toast.error(e?.message || 'No se pudo eliminar el canal.'); }
        finally { setBusy(false); }
    };

    const needsChannel = tab !== 'canales';
    const partners = full?.channel.partners || [];
    const driveReady = Boolean(full?.drive.connection || full?.drive.apiKeyConfigured);

    return (
        <AdminLayout>
            <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900"><GraduationCap className="h-6 w-6 text-rotary-blue" /> Canales de capacitación</h1>
                        <p className="mt-1 text-sm text-gray-500">Espacios educativos del sitio. Los contenidos se muestran desde donde viven: Biblioteca de Medios, Google Drive, YouTube, Vimeo o un enlace.</p>
                    </div>
                    <button type="button" className={btnPrimario} onClick={() => setNewChannel({ name: '', description: '', mode: 'videos' })}><Plus className="h-4 w-4" /> Nuevo canal</button>
                </div>

                {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700"><AlertTriangle className="mt-0.5 h-4 w-4 flex-none" /> {error}</div>}

                <div className="flex flex-wrap items-center gap-2 border-b border-gray-200">
                    {TABS.map(t => (
                        <button key={t.id} type="button" onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}
                            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold ${tab === t.id ? 'border-rotary-blue text-rotary-blue' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
                            <t.icon className="h-4 w-4" /> {t.label}
                        </button>
                    ))}
                    {needsChannel && channels && channels.length > 0 && (
                        <select aria-label="Canal" value={activeId || ''} onChange={e => setActiveId(e.target.value)} className="ml-auto mb-1.5 max-w-xs rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-sm font-semibold text-gray-800">
                            {channels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    )}
                </div>

                {channels === null && <Cargando />}

                {/* ── Canales ─────────────────────────────────────────────── */}
                {tab === 'canales' && channels && (channels.length === 0 ? (
                    <Vacio texto="Este sitio todavía no tiene canales de capacitación."><button type="button" className={btnPrimario} onClick={() => setNewChannel({ name: '', description: '', mode: 'videos' })}><Plus className="h-4 w-4" /> Crear el primer canal</button></Vacio>
                ) : (
                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {channels.map(c => (
                            <article key={c.id} className={`${TARJETA} flex flex-col gap-3 ${c.id === activeId ? 'ring-2 ring-rotary-blue/30' : ''}`}>
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <h2 className="font-bold leading-snug text-gray-900">{c.name}</h2>
                                        <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-rotary-blue">{MODE_LABELS[c.mode || 'videos'] || MODE_LABELS.videos}</p>
                                    </div>
                                    <StateChip status={c.status} />
                                </div>
                                <dl className="space-y-1 text-xs text-gray-500">
                                    <div><dt className="inline font-semibold">Club responsable: </dt><dd className="inline">{c.owner?.name || 'Sin asignar'}</dd></div>
                                    <div><dt className="inline font-semibold">Contenido: </dt><dd className="inline">{c.coursesCount || 0} cursos · {c.itemsCount || 0} materiales · {c.videosCount || 0} videos de la Biblioteca · {c.sourcesCount || 0} fuentes</dd></div>
                                    <div><dt className="inline font-semibold">Carpeta de la Biblioteca: </dt><dd className="inline">{c.folderId ? (c.folderName || 'Vinculada') : 'Ninguna (canal independiente)'}</dd></div>
                                    <div><dt className="inline font-semibold">Dirección: </dt><dd className="inline" data-no-translate>{c.publicUrl}</dd></div>
                                </dl>
                                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                                    <button type="button" className={btnSecundario} onClick={() => { setActiveId(c.id); setTab('resumen'); }}>Administrar</button>
                                    {c.status === 'publicado'
                                        ? <button type="button" className={btnSecundario} disabled={busy} onClick={() => { setActiveId(c.id); run(() => api('PATCH', `admin/channel/${c.id}`, { status: 'oculto' }), 'Canal oculto.'); }}><EyeOff className="h-4 w-4" /> Ocultar</button>
                                        : <button type="button" className={btnSecundario} disabled={busy || c.status === 'archivado'} onClick={() => { setActiveId(c.id); run(() => api('PATCH', `admin/channel/${c.id}`, { status: 'publicado' }), 'Canal publicado.'); }}><Eye className="h-4 w-4" /> Publicar</button>}
                                    {c.status === 'archivado'
                                        ? <>
                                            <button type="button" className={btnSecundario} disabled={busy} onClick={() => run(() => api('PATCH', `admin/channel/${c.id}`, { status: 'borrador' }), 'Canal restaurado a borrador.')}>Restaurar</button>
                                            <button type="button" className={btnPeligro} disabled={busy} onClick={() => { removeChannel(c); }}><Trash2 className="h-4 w-4" /> Eliminar</button>
                                        </>
                                        : <button type="button" className={btnSecundario} disabled={busy} onClick={() => { if (window.confirm(`¿Archivar «${c.name}»? Deja de verse; no se borra nada.`)) run(() => api('PATCH', `admin/channel/${c.id}`, { status: 'archivado' }), 'Canal archivado.'); }}><Archive className="h-4 w-4" /> Archivar</button>}
                                    {c.status === 'publicado' && <a href={c.publicUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-rotary-blue hover:underline"><ExternalLink className="h-3.5 w-3.5" /> Ver</a>}
                                </div>
                            </article>
                        ))}
                    </div>
                ))}

                {needsChannel && channels && channels.length === 0 && <Vacio texto="Crea un canal para empezar." />}
                {needsChannel && active && !full && <Cargando />}

                {/* ── Resumen ─────────────────────────────────────────────── */}
                {tab === 'resumen' && full && summary && (
                    <div className="space-y-4">
                        <section className={`${TARJETA} flex flex-wrap items-start justify-between gap-3`}>
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-bold text-gray-900">{full.channel.name}</h2><StateChip status={full.channel.status} /><span className={`${chip} border-gray-200 bg-white text-gray-600`}>{full.channel.mode === 'cursos' ? 'Canal de cursos' : 'Canal de videos'}</span></div>
                                <p className="mt-1 text-xs text-gray-500">Carpeta de origen: {full.channel.folderId ? (active?.folderName || 'Biblioteca de Medios') : librarySource ? librarySource.label : 'Ninguna'} · Última sincronización: {fecha(librarySource?.lastSyncAt)}</p>
                                <p className="mt-1 text-xs text-gray-500">Dirección pública: <a href={full.channel.publicUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-rotary-blue hover:underline" data-no-translate>{full.channel.publicUrl}</a>{full.channel.status !== 'publicado' && ' (no visible hasta publicar el canal)'}</p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <button type="button" className={btnPrimario} onClick={() => setDetectOpen(true)}><FolderSearch className="h-4 w-4" /> Detectar cursos desde {full.channel.folderId || librarySource ? 'esta carpeta' : 'una carpeta'}</button>
                                {librarySource && <button type="button" className={btnSecundario} disabled={busy} onClick={() => run(() => api('POST', `admin/sources/${librarySource.id}/sync`, {}), (r) => `Sincronizado: ${libraryStats(r.stats)}.`)}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Sincronizar</button>}
                            </div>
                        </section>
                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                            {[
                                ['Cursos detectados', summary.courses, `${summary.modules} módulos · ${summary.reference} de referencia`],
                                ['Cursos publicados', summary.coursesPublished, `de ${summary.courses}`],
                                ['Videos', summary.videos, `${summary.docs} documentos · ${summary.audio} audios · ${summary.links} enlaces`],
                                ['Materiales publicados', summary.published, `${summary.drafts} en borrador`],
                                ['Pendientes de revisión', summary.pending, 'nuevos o cambiados en la fuente'],
                                ['Incidencias', summary.missing + summary.unavailable, `${summary.missing} ya no están · ${summary.unavailable} sin acceso`],
                            ].map(([label, value, hint]) => (
                                <div key={String(label)} className={TARJETA}><p className="text-xs font-semibold text-gray-500">{label}</p><p className="mt-1 text-2xl font-bold text-gray-900">{value}</p><p className="text-[11px] text-gray-400">{hint}</p></div>
                            ))}
                        </div>
                        {librarySource?.syncHistory && librarySource.syncHistory.length > 0 && (
                            <section className={TARJETA}>
                                <h3 className="font-bold text-gray-900">Historial de sincronización</h3>
                                <ul className="mt-2 divide-y divide-gray-100 text-xs text-gray-600">
                                    {librarySource.syncHistory.map((h, k) => <li key={k} className="flex flex-wrap gap-x-3 py-1.5"><span className="font-semibold">{fecha(h.at)}</span><span>{h.status === 'ok' ? 'Completa' : h.status}</span><span>{libraryStats(h.stats)}</span></li>)}
                                </ul>
                            </section>
                        )}
                    </div>
                )}

                {/* ── Cursos y contenidos ─────────────────────────────────── */}
                {tab === 'contenidos' && full && (
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <button type="button" className={btnPrimario} onClick={() => setNewCourse('')}><FolderPlus className="h-4 w-4" /> Nuevo curso</button>
                            <button type="button" className={btnSecundario} onClick={() => setDetectOpen(true)}><FolderSearch className="h-4 w-4" /> Detectar cursos desde una carpeta</button>
                            <button type="button" className={btnSecundario} onClick={() => setAddTo({ courseId: null, text: '' })}><Link2 className="h-4 w-4" /> Agregar enlaces</button>
                            <button type="button" className={btnSecundario} onClick={() => setPicker({ kind: 'items', courseId: null })}><Plus className="h-4 w-4" /> Desde la Biblioteca</button>
                            <button type="button" className={btnSecundario} disabled={busy} onClick={() => run(() => api('POST', `admin/channel/${activeId}/verify`, {}), (r) => `Disponibilidad verificada en ${r.checked} archivos${r.skipped ? ` (${r.skipped} pendientes)` : ''}.`)}>
                                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Verificar disponibilidad
                            </button>
                            {selected.length > 0 && <button type="button" className={btnPrimario} onClick={() => setPublishIds([...selected])}><Eye className="h-4 w-4" /> Publicar cursos seleccionados ({selected.length})</button>}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-gray-500">Filtrar materiales:</span>
                            <select aria-label="Tipo" value={filter.kind} onChange={e => setFilter(f => ({ ...f, kind: e.target.value }))} className="rounded-lg border border-gray-200 bg-white px-2 py-1"><option value="">Todo tipo</option>{Object.entries(ITEM_KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                            <select aria-label="Proveedor" value={filter.provider} onChange={e => setFilter(f => ({ ...f, provider: e.target.value }))} className="rounded-lg border border-gray-200 bg-white px-2 py-1"><option value="">Todo origen</option>{Object.entries(PROVIDER_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                            <select aria-label="Estado" value={filter.status} onChange={e => setFilter(f => ({ ...f, status: e.target.value }))} className="rounded-lg border border-gray-200 bg-white px-2 py-1"><option value="">Todo estado</option>{Object.entries(CHANNEL_STATE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                            <select aria-label="Sincronización" value={filter.sync} onChange={e => setFilter(f => ({ ...f, sync: e.target.value }))} className="rounded-lg border border-gray-200 bg-white px-2 py-1"><option value="">Toda sincronización</option><option value="ninguno">Sin novedades</option>{Object.entries(SYNC_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                            {filtering && <button type="button" className="font-bold text-rotary-blue hover:underline" onClick={() => setFilter(NO_FILTER)}>Quitar filtros</button>}
                        </div>
                        {full.courses.length === 0 && (itemsByCourse.get('') || []).length === 0 && <Vacio texto="Sin cursos ni materiales. Detecta los cursos de una carpeta de la Biblioteca, crea un curso, agrega enlaces o vincula una carpeta de Google Drive en «Fuentes externas»." />}
                        {topCourses.map(course => {
                            const all = itemsByCourse.get(course.id) || [];
                            const items = all.filter(passes);
                            const modules = modulesByCourse.get(course.id) || [];
                            const own = items.filter(it => !it.moduleId);
                            if (filtering && !items.length) return null;
                            return (
                                <section key={course.id} className="overflow-hidden rounded-2xl border border-gray-100 bg-white">
                                    <header className="flex flex-wrap items-center gap-2 border-b border-gray-100 bg-gray-50/60 px-3 py-2.5">
                                        {course.kind === 'curso' && <input type="checkbox" aria-label={`Seleccionar ${course.title}`} checked={selected.includes(course.id)} onChange={e => setSelected(sel => e.target.checked ? [...sel, course.id] : sel.filter(x => x !== course.id))} />}
                                        <div className="flex flex-col">
                                            <button type="button" aria-label="Subir curso" disabled={busy} onClick={() => moveCourse(course, -1)} className="text-gray-300 hover:text-gray-600"><ArrowUp className="h-3.5 w-3.5" /></button>
                                            <button type="button" aria-label="Bajar curso" disabled={busy} onClick={() => moveCourse(course, 1)} className="text-gray-300 hover:text-gray-600"><ArrowDown className="h-3.5 w-3.5" /></button>
                                        </div>
                                        <button type="button" onClick={() => coverOfCourse(course)} title={course.coverUrl ? 'Cambiar la portada del curso' : 'Agregar portada al curso'}
                                            className="flex h-10 w-16 flex-none items-center justify-center overflow-hidden rounded-md border border-dashed border-gray-200 bg-white text-gray-400 hover:border-rotary-blue hover:text-rotary-blue">
                                            {course.coverUrl ? <img src={course.coverUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <ImageIcon className="h-4 w-4" />}
                                        </button>
                                        <div className="min-w-[180px] flex-1">
                                            <h3 className="font-bold text-gray-900">{course.title}</h3>
                                            <p className="text-[11px] text-gray-400">{COURSE_KIND_LABELS[course.kind] || course.kind} · {all.length} {all.length === 1 ? 'material' : 'materiales'}{modules.length ? ` · ${modules.length} módulos` : ''}{course.kind !== 'curso' ? ' · no se publica' : ''}{course.sourceName && course.sourceName !== course.title ? ` · carpeta «${course.sourceName}»` : ''}</p>
                                        </div>
                                        {course.syncState && <span className={`${chip} ${SYNC_TONE[course.syncState] || ''}`}>{SYNC_LABEL[course.syncState] || course.syncState}</span>}
                                        <button type="button" className="text-xs font-bold text-rotary-blue hover:underline" onClick={() => setCourseEdit(course)}>Editar</button>
                                        <button type="button" className="text-xs font-bold text-rotary-blue hover:underline" onClick={() => coverOfCourse(course)}>Portada</button>
                                        <button type="button" className="text-xs font-bold text-rotary-blue hover:underline" onClick={() => setAddTo({ courseId: course.id, text: '' })}>+ Enlaces</button>
                                        <button type="button" className="text-xs font-bold text-rotary-blue hover:underline" onClick={() => setPicker({ kind: 'items', courseId: course.id })}>+ Biblioteca</button>
                                        <StateSelect label="Estado del curso" value={course.status} disabled={busy || course.kind !== 'curso'} onChange={v => run(() => api('PATCH', `admin/courses/${course.id}`, { status: v }))} />
                                    </header>
                                    {items.length === 0
                                        ? <p className="px-4 py-4 text-sm text-gray-400">Sin materiales.</p>
                                        : (
                                            <>
                                                {own.length > 0 && <ul className="divide-y divide-gray-100">{own.map(it => <ItemRow key={it.id} item={it} courses={topCourses} busy={busy} onPatch={patchItem} onRemove={removeItem} onMove={moveItem} onCover={coverOfItem} />)}</ul>}
                                                {modules.map(m => {
                                                    const mi = items.filter(it => it.moduleId === m.id);
                                                    if (!mi.length) return null;
                                                    return (
                                                        <div key={m.id} className="border-t border-gray-100">
                                                            <div className="flex items-center gap-2 bg-gray-50/40 px-4 py-1.5">
                                                                {m.coverUrl && <img src={m.coverUrl} alt="" referrerPolicy="no-referrer" className="h-6 w-10 flex-none rounded object-cover" />}
                                                                <p className="flex-1 text-xs font-bold uppercase tracking-wide text-gray-500">Módulo · {m.title}{m.syncState ? ` · ${SYNC_LABEL[m.syncState] || m.syncState}` : ''}</p>
                                                                <button type="button" className="text-[11px] font-bold text-rotary-blue hover:underline" onClick={() => coverOfCourse(m)}>{m.coverUrl ? 'Cambiar portada' : 'Portada'}</button>
                                                            </div>
                                                            <ul className="divide-y divide-gray-100">{mi.map(it => <ItemRow key={it.id} item={it} courses={topCourses} busy={busy} onPatch={patchItem} onRemove={removeItem} onMove={moveItem} onCover={coverOfItem} />)}</ul>
                                                        </div>
                                                    );
                                                })}
                                            </>
                                        )}
                                </section>
                            );
                        })}
                        {(itemsByCourse.get('') || []).filter(passes).length > 0 && (
                            <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white">
                                <header className="border-b border-gray-100 bg-gray-50/60 px-4 py-2.5"><h3 className="font-bold text-gray-900">Material del canal (sin curso)</h3></header>
                                <ul className="divide-y divide-gray-100">{(itemsByCourse.get('') || []).filter(passes).map(it => <ItemRow key={it.id} item={it} courses={topCourses} busy={busy} onPatch={patchItem} onRemove={removeItem} onMove={moveItem} onCover={coverOfItem} />)}</ul>
                            </section>
                        )}
                    </div>
                )}

                {/* ── Fuentes externas ────────────────────────────────────── */}
                {tab === 'fuentes' && full && (
                    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
                        <div className="space-y-4">
                            <section className={TARJETA}>
                                <h2 className="flex items-center gap-2 font-bold text-gray-900"><Cloud className="h-4 w-4 text-rotary-blue" /> Agregar fuente externa</h2>
                                <p className="mt-1 text-sm text-gray-500">Pega el enlace de una carpeta o de un archivo de Google Drive. Los archivos permanecen en Google Drive: aquí sólo se guarda la referencia y no se cambia ningún permiso.</p>
                                <div className="mt-4 space-y-3">
                                    <Campo label="Enlace de la carpeta o archivo de Google Drive">
                                        <input className={campo} value={sourceForm.url} onChange={e => setSourceForm(f => ({ ...f, url: e.target.value }))} placeholder="https://drive.google.com/drive/folders/…" />
                                    </Campo>
                                    <fieldset>
                                        <legend className="mb-1 text-xs font-semibold text-gray-600">Modalidad de sincronización</legend>
                                        <label className="flex items-start gap-2 py-1 text-sm text-gray-700"><input type="radio" name="modo" className="mt-1" checked={sourceForm.mode === 'manual'} onChange={() => setSourceForm(f => ({ ...f, mode: 'manual', autoSync: false }))} /><span><b>Manual</b> — se guarda el enlace y los archivos se agregan pegando el enlace de cada uno.</span></label>
                                        <label className="flex items-start gap-2 py-1 text-sm text-gray-700"><input type="radio" name="modo" className="mt-1" checked={sourceForm.mode === 'api'} onChange={() => setSourceForm(f => ({ ...f, mode: 'api' }))} /><span><b>Automática mediante conexión autorizada</b> — explora la carpeta, importa los nombres de carpetas y archivos y detecta cambios.{!driveReady && <em className="block text-xs not-italic text-amber-700">Requiere conectar Google Drive (panel de la derecha).</em>}</span></label>
                                        {sourceForm.mode === 'api' && <label className="ml-6 flex items-center gap-2 py-1 text-sm text-gray-700"><input type="checkbox" checked={sourceForm.autoSync} onChange={e => setSourceForm(f => ({ ...f, autoSync: e.target.checked }))} /> Sincronizar también cada día</label>}
                                    </fieldset>
                                    <button type="button" className={btnPrimario} disabled={busy || !sourceForm.url.trim()} onClick={() => run(() => api('POST', `admin/channel/${activeId}/sources`, sourceForm), 'Fuente vinculada.').then(r => { if (r) setSourceForm({ url: '', mode: 'manual', autoSync: false }); })}><Plus className="h-4 w-4" /> Vincular fuente</button>
                                </div>
                            </section>
                            {full.sources.filter(s => s.provider !== 'library').length === 0 ? <Vacio texto="Este canal no tiene fuentes externas vinculadas." /> : full.sources.filter(s => s.provider !== 'library').map(s => (
                                <section key={s.id} className={TARJETA}>
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <h3 className="font-bold text-gray-900">Google Drive · {s.kind === 'folder' ? 'Carpeta' : 'Archivo'}</h3>
                                            <a href={s.url} target="_blank" rel="noopener noreferrer" className="block truncate text-xs text-rotary-blue hover:underline" data-no-translate>{s.url}</a>
                                            <p className="mt-1 text-xs text-gray-500">Modalidad: {s.mode === 'api' ? `Conexión autorizada${s.autoSync ? ' · diaria' : ''}` : 'Manual'} · Última sincronización: {fecha(s.lastSyncAt)}</p>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            <button type="button" className={btnSecundario} disabled={busy} onClick={() => run(() => api('POST', `admin/sources/${s.id}/sync`, {}), (r) => `Sincronizado: ${r.stats.courses.nuevo} carpetas nuevas, ${r.stats.items.nuevo} archivos nuevos, ${r.stats.items.modificado} modificados, ${r.stats.items.inaccesible} ya no están.`)}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Sincronizar ahora</button>
                                            <button type="button" className={btnPeligro} disabled={busy} onClick={() => { if (window.confirm('¿Desvincular esta fuente? Lo ya importado se conserva.')) run(() => api('DELETE', `admin/sources/${s.id}`), 'Fuente desvinculada.'); }}>Desvincular</button>
                                        </div>
                                    </div>
                                    {s.lastSyncStatus === 'error' && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{s.lastSyncDetail}</p>}
                                    {s.lastSyncStatus && s.lastSyncStatus !== 'error' && s.lastSyncStats && (
                                        <p className="mt-3 rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-600">
                                            {s.lastSyncStats.courses.total} carpetas · {s.lastSyncStats.items.nuevo} archivos nuevos · {s.lastSyncStats.items.modificado} modificados · {s.lastSyncStats.items.inaccesible} inaccesibles · {s.lastSyncStats.items.sinCambios} sin cambios
                                            {s.lastSyncStats.skippedFolders ? ` · ${s.lastSyncStats.skippedFolders} subcarpetas profundas no importadas` : ''}{s.lastSyncDetail ? ` · ${s.lastSyncDetail}` : ''}
                                        </p>
                                    )}
                                </section>
                            ))}
                        </div>
                        <aside className={`${TARJETA} h-fit space-y-3`}>
                            <h2 className="font-bold text-gray-900">Conexión de Google Drive</h2>
                            {full.drive.connection ? (
                                <>
                                    <p className="text-sm text-emerald-700">Conectado{full.drive.connection.email ? <> como <b data-no-translate>{full.drive.connection.email}</b></> : ''} · sólo lectura.</p>
                                    <button type="button" className={btnPeligro} disabled={busy} onClick={() => run(() => api('DELETE', 'admin/drive/connection'), 'Google Drive desconectado.')}>Desconectar</button>
                                </>
                            ) : full.drive.oauthConfigured ? (
                                <>
                                    <p className="text-sm text-gray-600">Autoriza una cuenta de Google con acceso a las carpetas. Permiso de sólo lectura; la plataforma no modifica ni comparte archivos.</p>
                                    <button type="button" className={btnPrimario} onClick={connectDrive}><Cloud className="h-4 w-4" /> Conectar Google Drive</button>
                                </>
                            ) : (
                                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">La conexión autorizada todavía no está configurada en la plataforma (credenciales de Google). Mientras tanto usa la modalidad manual.</p>
                            )}
                            {full.drive.apiKeyConfigured && !full.drive.connection && <p className="text-xs text-gray-500">Sin conexión, la sincronización sólo ve carpetas compartidas con «cualquier persona con el enlace».</p>}
                            <p className="border-t border-gray-100 pt-3 text-xs text-gray-500">Para que el público vea un archivo dentro de la página, su propietario debe tenerlo compartido con «cualquier persona con el enlace». Si no, se informa y se ofrece abrirlo en Drive.</p>
                        </aside>
                    </div>
                )}

                {/* ── Clubes y aliados ────────────────────────────────────── */}
                {tab === 'aliados' && full && (
                    <div className="grid gap-5 lg:grid-cols-2">
                        <section className={`${TARJETA} space-y-3`}>
                            <h2 className="font-bold text-gray-900">Clubes del directorio</h2>
                            <p className="text-sm text-gray-500">Se relacionan por su ficha real del directorio; el nombre, el logotipo, la web y el enlace a la ficha salen de ahí.</p>
                            <div className="rounded-xl bg-gray-50 px-3 py-2 text-sm"><span className="text-xs font-semibold text-gray-500">Club responsable: </span>{full.clubs.owner ? <><b>{full.clubs.owner.name}</b> <button type="button" className="ml-2 text-xs font-bold text-rose-600 hover:underline" onClick={() => saveClubs({ ownerClubProfileId: '' })}>Quitar</button></> : <span className="text-gray-400">Sin asignar</span>}</div>
                            <div className="rounded-xl bg-gray-50 px-3 py-2 text-sm"><span className="text-xs font-semibold text-gray-500">Clubes participantes: </span>
                                {full.clubs.participants.length ? full.clubs.participants.map(p => <span key={p.id} className="mr-2 inline-flex items-center gap-1">{p.name}<button type="button" aria-label={`Quitar ${p.name}`} className="text-rose-500" onClick={() => saveClubs({ participantClubIds: full.channel.participantClubIds.filter(id => id !== p.id) })}>×</button></span>) : <span className="text-gray-400">Ninguno</span>}
                            </div>
                            <Campo label="Buscar un club en el directorio"><input className={campo} value={clubQuery} onChange={e => setClubQuery(e.target.value)} placeholder="Nombre del club…" /></Campo>
                            {clubResults.length > 0 && (
                                <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100">
                                    {clubResults.map(c => (
                                        <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                                            <span><b>{c.name}</b>{c.city ? <span className="text-gray-400"> · {c.city}</span> : null}</span>
                                            <span className="flex gap-3 text-xs font-bold text-rotary-blue">
                                                <button type="button" className="hover:underline" onClick={() => saveClubs({ ownerClubProfileId: c.id })}>Responsable</button>
                                                <button type="button" className="hover:underline" onClick={() => saveClubs({ participantClubIds: [...new Set([...(full.channel.participantClubIds || []), c.id])] })}>Participante</button>
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                        <section className={`${TARJETA} space-y-3`}>
                            <h2 className="font-bold text-gray-900">Organizaciones aliadas</h2>
                            <p className="text-sm text-gray-500">Sólo el nombre es obligatorio. La página web y el logotipo se muestran únicamente si los cargas.</p>
                            {partners.map((p, i) => (
                                <div key={`${p.name}-${i}`} className="space-y-2 rounded-xl border border-gray-100 p-3">
                                    <div className="flex items-center justify-between gap-2"><b className="text-sm text-gray-900">{p.name}</b><button type="button" className="text-xs font-bold text-rose-600 hover:underline" onClick={() => saveClubs({ partners: partners.filter((_, j) => j !== i) })}>Quitar</button></div>
                                    <input aria-label={`Página web de ${p.name}`} className={campo} defaultValue={p.url || ''} placeholder="Página web oficial (https://…)" onBlur={e => { if ((e.target.value || '') !== (p.url || '')) saveClubs({ partners: partners.map((x, j) => j === i ? { ...x, url: e.target.value } : x) }); }} />
                                    <input aria-label={`Logotipo de ${p.name}`} className={campo} defaultValue={p.logoUrl || ''} placeholder="URL del logotipo (https://…)" onBlur={e => { if ((e.target.value || '') !== (p.logoUrl || '')) saveClubs({ partners: partners.map((x, j) => j === i ? { ...x, logoUrl: e.target.value } : x) }); }} />
                                </div>
                            ))}
                            <form className="flex gap-2" onSubmit={e => { e.preventDefault(); const input = e.currentTarget.elements.namedItem('aliado') as HTMLInputElement; const name = input.value.trim(); if (!name) return; saveClubs({ partners: [...partners, { name, url: null, logoUrl: null }] }); input.value = ''; }}>
                                <input name="aliado" aria-label="Nombre de la organización aliada" className={campo} placeholder="Nombre de la organización aliada" />
                                <button type="submit" className={btnSecundario} disabled={busy}><Plus className="h-4 w-4" /> Agregar</button>
                            </form>
                        </section>
                    </div>
                )}

                {/* ── Analítica ───────────────────────────────────────────── */}
                {tab === 'analitica' && full && (
                    <div className="space-y-4">
                        <div className="flex items-center gap-2 text-sm">
                            <span className="text-gray-500">Período:</span>
                            {[7, 30, 90, 365].map(d => <button key={d} type="button" onClick={() => setDays(d)} className={`rounded-full px-3 py-1 text-xs font-bold ${days === d ? 'bg-rotary-blue text-white' : 'border border-gray-200 bg-white text-gray-600'}`}>{d} días</button>)}
                        </div>
                        {!metrics ? <Cargando /> : (
                            <>
                                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                                    {[
                                        ['channel_view', 'Visitas al canal'], ['course_open', 'Aperturas de cursos'], ['doc_open', 'Consultas de documentos'],
                                        ['external_click', 'Clics externos'], ['video_view', 'Reproducciones verificadas'], ['player_open', 'Aperturas de reproductores externos'],
                                    ].map(([k, label]) => (
                                        <div key={k} className="rounded-2xl border border-gray-100 bg-white p-4">
                                            <p className="text-2xl font-bold text-gray-900">{metrics.totals?.[k] || 0}</p>
                                            <p className="mt-0.5 text-xs text-gray-500">{label}</p>
                                        </div>
                                    ))}
                                </div>
                                <p className="rounded-xl bg-sky-50 px-4 py-3 text-xs text-sky-900">Una <b>reproducción verificada</b> es un «play» en el reproductor propio (archivos de la Biblioteca). De Google Drive, YouTube y Vimeo sólo se sabe que el visor se abrió: se cuenta como <b>apertura</b>, no como reproducción. No se miden finalizaciones de contenidos externos.</p>
                                {metrics.targets?.length > 0 ? (
                                    <div className="overflow-x-auto rounded-2xl border border-gray-100 bg-white">
                                        <table className="w-full text-sm">
                                            <thead className="bg-gray-50 text-left text-xs text-gray-500"><tr><th className="px-4 py-2">Curso o material</th><th className="px-3 py-2">Tipo</th><th className="px-3 py-2">Aperturas</th><th className="px-3 py-2">Reproducciones verificadas</th><th className="px-3 py-2">Clics externos</th></tr></thead>
                                            <tbody className="divide-y divide-gray-100">
                                                {metrics.targets.map((t: any) => (
                                                    <tr key={t.id}><td className="px-4 py-2 font-semibold text-gray-800">{t.title}</td><td className="px-3 py-2 text-gray-500">{ITEM_KIND_LABELS[t.what] || t.what}{t.provider ? ` · ${PROVIDER_LABELS[t.provider] || t.provider}` : ''}</td>
                                                        <td className="px-3 py-2">{(t.counts.course_open || 0) + (t.counts.doc_open || 0) + (t.counts.player_open || 0)}</td><td className="px-3 py-2">{t.counts.video_view || 0}</td><td className="px-3 py-2">{t.counts.external_click || 0}</td></tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : <Vacio texto="Todavía no hay eventos registrados en este período." />}
                            </>
                        )}
                    </div>
                )}

                {/* ── Configuración ───────────────────────────────────────── */}
                {tab === 'config' && full && (
                    <section className={`${TARJETA} space-y-4`}>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <h2 className="font-bold text-gray-900">Configuración del canal</h2>
                            <div className="flex items-center gap-2 text-sm"><span className="text-gray-500">Estado:</span><StateSelect label="Estado del canal" value={full.channel.status} disabled={busy} onChange={v => run(() => api('PATCH', `admin/channel/${activeId}`, { status: v }), 'Estado actualizado.')} /></div>
                        </div>
                        <div className="grid gap-4 md:grid-cols-2">
                            <Campo label="Nombre"><input className={campo} value={form.name || ''} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></Campo>
                            <Campo label="Tipo de canal" hint={MODE_HELP[form.mode === 'cursos' ? 'cursos' : 'videos']}>
                                <select className={campo} value={form.mode === 'cursos' ? 'cursos' : 'videos'} onChange={e => setForm(f => ({ ...f, mode: e.target.value }))}>
                                    {Object.entries(MODE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                                </select>
                            </Campo>
                            <Campo label="Dirección pública" hint={form.mode === 'cursos' ? `Canal de cursos: se ve en /cursos/${form.slug || ''}` : form.slug === 'capacitaciones' ? 'Es el canal principal: se ve en /capacitaciones' : `/capacitaciones/${form.slug || ''}`}><input className={campo} value={form.slug || ''} onChange={e => setForm(f => ({ ...f, slug: e.target.value }))} /></Campo>
                            <Campo label="Descripción" className="md:col-span-2"><textarea className={campo} rows={3} value={form.description || ''} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></Campo>
                            <Campo label="Portada"><div className="flex gap-2"><input className={campo} value={form.bannerUrl || ''} onChange={e => setForm(f => ({ ...f, bannerUrl: e.target.value }))} placeholder="https://…" /><button type="button" className={btnSecundario} onClick={() => setPicker({ kind: 'banner' })}>Biblioteca</button></div></Campo>
                            <Campo label="Logotipo institucional"><div className="flex gap-2"><input className={campo} value={form.logoUrl || ''} onChange={e => setForm(f => ({ ...f, logoUrl: e.target.value }))} placeholder="https://…" /><button type="button" className={btnSecundario} onClick={() => setPicker({ kind: 'logo' })}>Biblioteca</button></div></Campo>
                            <Campo label="Categorías" hint="Separadas por comas"><input className={campo} value={form.categoriesText || ''} onChange={e => setForm(f => ({ ...f, categoriesText: e.target.value }))} /></Campo>
                            <Campo label="Etiquetas temáticas" hint="Separadas por comas"><input className={campo} value={form.tagsText || ''} onChange={e => setForm(f => ({ ...f, tagsText: e.target.value }))} /></Campo>
                            <Campo label="Créditos" className="md:col-span-2" hint="Autoría, licencias y autorizaciones de publicación, tal como las entregó la organización."><textarea className={campo} rows={3} value={form.credits || ''} onChange={e => setForm(f => ({ ...f, credits: e.target.value }))} /></Campo>
                            <Campo label="Título para buscadores"><input className={campo} value={form.seoTitle || ''} onChange={e => setForm(f => ({ ...f, seoTitle: e.target.value }))} /></Campo>
                            <Campo label="Descripción para buscadores"><input className={campo} value={form.seoDescription || ''} onChange={e => setForm(f => ({ ...f, seoDescription: e.target.value }))} /></Campo>
                        </div>
                        <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={form.commentsEnabled !== false} onChange={e => setForm(f => ({ ...f, commentsEnabled: e.target.checked }))} /> Comentarios habilitados en los videos del canal</label>
                        <button type="button" className={btnPrimario} disabled={busy} onClick={() => saveConfig()}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Guardar</button>
                    </section>
                )}
            </div>

            {newChannel && (
                <Dialogo title="Nuevo canal de capacitación" onClose={() => setNewChannel(null)} footer={<><button type="button" className={btnSecundario} onClick={() => setNewChannel(null)}>Cancelar</button><button type="button" className={btnPrimario} disabled={busy || !newChannel.name.trim()} onClick={createChannel}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Crear en borrador</button></>}>
                    <div className="space-y-3">
                        <p className="text-sm text-gray-500">No necesita una carpeta de la Biblioteca. Nace en borrador; después eliges sus fuentes, cursos, club responsable y aliados.</p>
                        <Campo label="Nombre del canal"><input autoFocus className={campo} value={newChannel.name} onChange={e => setNewChannel(c => c && ({ ...c, name: e.target.value }))} /></Campo>
                        <Campo label="Descripción (opcional)"><textarea className={campo} rows={3} value={newChannel.description} onChange={e => setNewChannel(c => c && ({ ...c, description: e.target.value }))} /></Campo>
                        <fieldset>
                            <legend className="mb-1 text-xs font-semibold text-gray-600">Tipo de canal</legend>
                            {Object.entries(MODE_LABELS).map(([k, l]) => (
                                <label key={k} className="flex items-start gap-2 py-1 text-sm text-gray-700">
                                    <input type="radio" name="tipo-canal" className="mt-1" checked={newChannel.mode === k} onChange={() => setNewChannel(c => c && ({ ...c, mode: k }))} />
                                    <span><b>{l}</b> — {MODE_HELP[k]}</span>
                                </label>
                            ))}
                        </fieldset>
                    </div>
                </Dialogo>
            )}

            {newCourse !== null && (
                <Dialogo title="Nuevo curso" onClose={() => setNewCourse(null)} footer={<><button type="button" className={btnSecundario} onClick={() => setNewCourse(null)}>Cancelar</button><button type="button" className={btnPrimario} disabled={busy || !newCourse.trim()} onClick={() => run(() => api('POST', `admin/channel/${activeId}/courses`, { title: newCourse }), 'Curso creado en borrador.').then(r => { if (r) setNewCourse(null); })}>Crear</button></>}>
                    <Campo label="Título del curso"><input autoFocus className={campo} value={newCourse} onChange={e => setNewCourse(e.target.value)} /></Campo>
                </Dialogo>
            )}

            {courseEdit && (
                <Dialogo wide title={`Editar «${courseEdit.title}»`} onClose={() => setCourseEdit(null)} footer={<><button type="button" className={btnSecundario} onClick={() => setCourseEdit(null)}>Cancelar</button><button type="button" className={btnPrimario} disabled={busy} onClick={() => run(() => api('PATCH', `admin/courses/${courseEdit.id}`, { title: courseEdit.title, description: courseEdit.description || '', coverUrl: courseEdit.coverUrl || '', category: courseEdit.category || '', kind: courseEdit.kind, slug: courseEdit.slug }), 'Curso guardado.').then(r => { if (r) setCourseEdit(null); })}>Guardar</button></>}>
                    <div className="grid gap-3 md:grid-cols-2">
                        <Campo label="Título"><input className={campo} value={courseEdit.title} onChange={e => setCourseEdit(c => c && ({ ...c, title: e.target.value }))} /></Campo>
                        <Campo label="Dirección"><input className={campo} value={courseEdit.slug} onChange={e => setCourseEdit(c => c && ({ ...c, slug: e.target.value }))} /></Campo>
                        <Campo label="Descripción" className="md:col-span-2"><textarea className={campo} rows={3} value={courseEdit.description || ''} onChange={e => setCourseEdit(c => c && ({ ...c, description: e.target.value }))} /></Campo>
                        <Campo label="Tipo" hint="Sólo un «Curso» se puede publicar."><select className={campo} value={courseEdit.kind} onChange={e => setCourseEdit(c => c && ({ ...c, kind: e.target.value }))}>{Object.entries(COURSE_KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Campo>
                        <Campo label="Categoría"><input className={campo} value={courseEdit.category || ''} onChange={e => setCourseEdit(c => c && ({ ...c, category: e.target.value }))} /></Campo>
                        <Campo label="Portada" className="md:col-span-2"><div className="flex gap-2">{courseEdit.coverUrl && <img src={courseEdit.coverUrl} alt="" referrerPolicy="no-referrer" className="h-10 w-16 flex-none rounded-md object-cover" />}<input className={campo} value={courseEdit.coverUrl || ''} onChange={e => setCourseEdit(c => c && ({ ...c, coverUrl: e.target.value }))} placeholder="https://…" /><button type="button" className={btnSecundario} onClick={() => setPicker({ kind: 'courseCover' })}>Biblioteca</button></div></Campo>
                        {(full?.covers.length ?? 0) > 0 && (
                            <div className="md:col-span-2">
                                <p className="mb-2 text-xs font-semibold text-gray-600">Portadas de la carpeta de la fuente</p>
                                <div className="flex flex-wrap gap-2">
                                    {full!.covers.map(cv => (
                                        <button key={cv.id} type="button" title={cv.title} onClick={() => setCourseEdit(c => c && ({ ...c, coverUrl: cv.url }))} className={`overflow-hidden rounded-lg border-2 ${courseEdit.coverUrl === cv.url ? 'border-rotary-blue' : 'border-transparent'}`}>
                                            <img src={cv.url} alt={cv.title} referrerPolicy="no-referrer" loading="lazy" className="h-16 w-28 bg-gray-100 object-cover" />
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </Dialogo>
            )}

            {coverEdit && (
                <CoverDialog target={coverEdit} busy={busy} clubId={scope} suggestions={full?.covers || []}
                    onChange={url => setCoverEdit(t => t && ({ ...t, url }))}
                    onPickFromLibrary={() => setPicker({ kind: 'cover' })}
                    onSave={saveCover} onClose={() => setCoverEdit(null)} />
            )}

            {addTo && (
                <Dialogo wide title="Agregar enlaces" onClose={() => setAddTo(null)} footer={<><button type="button" className={btnSecundario} onClick={() => setAddTo(null)}>Cancelar</button><button type="button" className={btnPrimario} disabled={busy || !linkPreview.length} onClick={submitLinks}>Agregar {linkPreview.length || ''}</button></>}>
                    <div className="space-y-3">
                        <p className="text-sm text-gray-500">Un enlace por línea. Opcional: <code>Título | enlace</code>. Se aceptan archivos de Google Drive, videos de YouTube y Vimeo, y enlaces educativos (éstos se abren en otra pestaña). Entran en borrador.</p>
                        <textarea autoFocus className={`${campo} font-mono text-xs`} rows={6} value={addTo.text} onChange={e => setAddTo(a => a && ({ ...a, text: e.target.value }))} placeholder={'Introducción | https://drive.google.com/file/d/…/view\nhttps://www.youtube.com/watch?v=…'} />
                        {linkPreview.length > 0 && <ul className="space-y-1 text-xs">{linkPreview.map((l, i) => <li key={i} className="flex justify-between gap-3"><span className="truncate text-gray-600">{l.title || l.url}</span><span className="flex-none font-semibold text-gray-500">{l.what}</span></li>)}</ul>}
                    </div>
                </Dialogo>
            )}

            {detectOpen && activeId && (
                <FolderCoursesDialog api={api} channelId={activeId} folderId={full?.channel.folderId || librarySource?.externalId || null} folderName={active?.folderName || librarySource?.label || null}
                    onClose={() => setDetectOpen(false)} onDone={() => { setDetectOpen(false); setTab('contenidos'); if (activeId) loadFull(activeId); loadChannels(); }} />
            )}
            {publishIds && activeId && (
                <PublishCoursesDialog api={api} channelId={activeId} courseIds={publishIds}
                    onClose={() => setPublishIds(null)} onDone={() => { setPublishIds(null); setSelected([]); if (activeId) loadFull(activeId); loadChannels(); }} />
            )}

            {/* UN solo MediaPicker por pantalla, con destino declarado (regla v4.700). */}
            <MediaPicker
                isOpen={picker !== null}
                onClose={() => setPicker(null)}
                maxSelection={picker?.kind === 'items' ? 30 : 1}
                mediaType={picker?.kind === 'items' ? 'all' : 'image'}
                onSelect={(items) => {
                    const target = picker;
                    setPicker(null);
                    if (!target || !items.length) return;
                    if (target.kind === 'banner') setForm(f => ({ ...f, bannerUrl: items[0].url }));
                    else if (target.kind === 'logo') setForm(f => ({ ...f, logoUrl: items[0].url }));
                    else if (target.kind === 'cover') setCoverEdit(t => t && ({ ...t, url: items[0].url }));
                    else if (target.kind === 'courseCover') setCourseEdit(c => c && ({ ...c, coverUrl: items[0].url }));
                    else if (target.kind === 'items') run(() => api('POST', `admin/channel/${activeId}/items`, { courseId: target.courseId, mediaIds: items.map(i => i.id) }), (r) => `${r.created.length} archivos de la Biblioteca referenciados${r.duplicates ? ` · ${r.duplicates} ya estaban` : ''}.`);
                }}
            />
        </AdminLayout>
    );
};

export default TrainingChannelsAdmin;
