// ════════════════════════════════════════════════════════════════════════════
// Canales de capacitación — /capacitaciones/:slug y /capacitaciones/:slug/:sub
// (v4.1426: un canal de CURSOS vive en /cursos/:slug[/:curso[/:leccion]])
// (v4.1423.0)
//
// La misma dirección sirve tres cosas, y quien decide cuál es el SERVIDOR
// (`public/resolve`), no esta pantalla:
//   · /capacitaciones/:slug        → otro canal del sitio, o (como siempre) un
//                                    video del canal principal;
//   · /capacitaciones/:canal/:sub  → un curso del canal, o un video suyo.
//
// Los contenidos externos se ven en el visor del PROVEEDOR (Drive, YouTube,
// Vimeo) con `ExternalContentPlayer`: nada se copia ni se descarga aquí. Si un
// archivo no deja verse sin sesión, se dice y se ofrece abrirlo en el proveedor.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Download, ExternalLink, GraduationCap, Search, Share2 } from 'lucide-react';
import Navbar from '../sections/Navbar';
import Footer from '../sections/Footer';
import { PAGE_HEADER_BACKGROUND } from '../lib/pageHeader';
import { useClub } from '../contexts/ClubContext';
import { useSEO } from '../hooks/useSEO';
import {
    fetchTraining, trackTraining, PROVIDER_LABELS, channelBase,
    type ChannelCardData, type CourseCardData, type InstitutionData, type MaterialData, type TrainingCard,
} from '../lib/trainingChannel';
import { CourseGrid, InstitutionLinks, MaterialList, VideoGrid, institutionLine } from '../components/training/ChannelBlocks';
import ExternalContentPlayer from '../components/learning/ExternalContentPlayer';
import CapacitacionDetalle from './CapacitacionDetalle';

const Shell = ({ children }: { children: ReactNode }) => (
    <div className="min-h-screen bg-rotary-concrete flex flex-col">
        <Navbar />
        <div className="flex-1">{children}</div>
        <Footer />
    </div>
);

const Spinner = () => (
    <Shell><div className="min-h-[50vh] flex items-center justify-center"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-rotary-blue" /></div></Shell>
);

const Missing = ({ text }: { text: string }) => (
    <Shell>
        <div className="mx-auto max-w-2xl px-4 py-24 text-center">
            <GraduationCap className="mx-auto mb-4 h-12 w-12 text-gray-300" />
            <p className="text-gray-600">{text}</p>
            <Link to="/capacitaciones" className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-rotary-blue hover:underline"><ArrowLeft className="h-4 w-4" /> Ir a Capacitaciones</Link>
        </div>
    </Shell>
);

const words = (q: string, hay: (string | null | undefined)[]) => {
    const text = hay.filter(Boolean).join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => text.includes(w));
};

/** La cabecera institucional de un canal: quién lo ofrece, con quién y adónde lleva. */
const ChannelHeader = ({ channel, institution, clubId, eyebrow, title, subtitle }: {
    channel: ChannelCardData; institution: InstitutionData | null; clubId?: string; eyebrow: string; title: string; subtitle?: string;
}) => {
    const collab = institutionLine(institution);
    return (
        <header style={PAGE_HEADER_BACKGROUND} className="relative px-4 py-8 text-white sm:px-6 sm:py-10">
            {channel.bannerUrl && <div className="absolute inset-0"><img src={channel.bannerUrl} alt="" className="h-full w-full object-cover opacity-25" /></div>}
            <div className="relative mx-auto flex max-w-6xl items-start gap-5 lg:px-2">
                {channel.logoUrl && <img src={channel.logoUrl} alt="" className="hidden h-20 w-20 flex-none rounded-xl bg-white object-contain p-2 sm:block" />}
                <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/70">{eyebrow}</p>
                    <h1 className="mt-1.5 text-2xl font-bold leading-tight sm:text-3xl">{title}</h1>
                    {collab && <p className="mt-1.5 text-sm font-semibold text-rotary-gold" data-no-translate>{collab}</p>}
                    {subtitle && <p className="mt-2 max-w-2xl text-sm text-white/85">{subtitle}</p>}
                    <InstitutionLinks institution={institution} onExternal={() => trackTraining(clubId, 'external_click', { channel: channel.slug })} />
                </div>
            </div>
        </header>
    );
};

const Credits = ({ institution }: { institution: InstitutionData | null }) => {
    if (!institution) return null;
    const { owner, participants, partners, credits } = institution;
    if (!owner && !participants.length && !partners.length && !credits) return null;
    return (
        <section className="mt-12 rounded-2xl border border-gray-100 bg-white p-5 text-sm text-gray-600">
            <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-gray-400">Créditos</h2>
            <dl className="mt-3 grid gap-3 sm:grid-cols-3">
                {owner && <div><dt className="text-xs text-gray-400">Club responsable</dt><dd className="font-semibold text-gray-800" data-no-translate>{owner.name}</dd></div>}
                {participants.length > 0 && <div><dt className="text-xs text-gray-400">Clubes participantes</dt><dd className="font-semibold text-gray-800" data-no-translate>{participants.map(p => p.name).join(', ')}</dd></div>}
                {partners.length > 0 && <div><dt className="text-xs text-gray-400">Organizaciones aliadas</dt><dd className="font-semibold text-gray-800" data-no-translate>{partners.map(p => p.name).join(', ')}</dd></div>}
            </dl>
            {partners.some(p => p.logoUrl) && (
                <div className="mt-4 flex flex-wrap items-center gap-4">
                    {partners.filter(p => p.logoUrl).map(p => <img key={p.name} src={p.logoUrl!} alt={p.name} loading="lazy" className="h-12 max-w-[160px] object-contain" />)}
                </div>
            )}
            {credits && <p className="mt-3 whitespace-pre-line">{credits}</p>}
        </section>
    );
};

/** El visor del material elegido. El video propio cuenta como reproducción al dar «play»; lo ajeno, como apertura. */
const MaterialViewer = ({ material, onPlay, onOpenExternal }: { material: MaterialData; onPlay: () => void; onOpenExternal: () => void }) => {
    const provider = PROVIDER_LABELS[material.provider] || 'el proveedor';
    const openLink = material.openUrl && (
        <a href={material.openUrl} target="_blank" rel="noopener noreferrer" onClick={onOpenExternal} className="inline-flex items-center gap-1.5 text-sm font-bold text-rotary-blue hover:underline">
            <ExternalLink className="h-4 w-4" /> Abrir en <span data-no-translate>{provider}</span>
        </a>
    );
    let body: ReactNode;
    if (material.provider === 'library' && material.kind === 'video' && material.mediaUrl) {
        body = <div className="aspect-video overflow-hidden rounded-2xl bg-black"><video key={material.id} src={material.mediaUrl} poster={material.thumbUrl || undefined} controls playsInline preload="metadata" onPlay={onPlay} className="h-full w-full" /></div>;
    } else if (material.provider === 'library' && material.mediaUrl) {
        // Un archivo PROPIO de la Biblioteca (v4.1424): audio con su reproductor, PDF en el visor del navegador, lo demás para abrir o descargar.
        const isPdf = /\.pdf(\?|$)/i.test(material.mediaUrl);
        body = (
            <div className="space-y-3">
                {material.kind === 'audio' && <audio key={material.id} src={material.mediaUrl} controls preload="metadata" onPlay={onPlay} className="w-full" />}
                {material.kind === 'imagen' && <img src={material.mediaUrl} alt={material.title} className="w-full rounded-2xl bg-gray-100 object-contain" />}
                {material.kind === 'documento' && isPdf && <iframe key={material.id} src={material.mediaUrl} title={material.title} className="h-[70vh] w-full rounded-2xl border border-gray-100 bg-white" />}
                {material.kind === 'documento' && !isPdf && <p className="rounded-2xl border border-gray-100 bg-white p-8 text-center text-sm text-gray-500">Este documento se abre o se descarga desde la Biblioteca del sitio.</p>}
                <a href={material.mediaUrl} target="_blank" rel="noopener noreferrer" onClick={onOpenExternal} className="inline-flex items-center gap-1.5 text-sm font-bold text-rotary-blue hover:underline"><Download className="h-4 w-4" /> Abrir o descargar</a>
            </div>
        );
    } else if (material.embedUrl || (material.provider !== 'library' && material.provider !== 'link')) {
        body = (
            <div className={material.kind === 'video' ? 'aspect-video overflow-hidden rounded-2xl bg-black' : ''}>
                <ExternalContentPlayer
                    key={material.id}
                    embedUrl={material.embedUrl}
                    title={material.title}
                    provider={material.provider}
                    status={material.status}
                    openUrl={material.openUrl}
                    variant={material.kind === 'video' ? 'video' : 'document'}
                    className={material.kind === 'video' ? 'h-full w-full' : ''}
                />
            </div>
        );
    } else {
        body = (
            <div className="rounded-2xl border border-gray-100 bg-white p-8 text-center">
                <p className="text-sm text-gray-500">Este material se abre en una pestaña nueva.</p>
                <div className="mt-3">{openLink}</div>
            </div>
        );
    }
    // v4.1425 — Debajo del reproductor ya no se repite el título ni «Abrir en …»:
    // el material se está viendo ahí mismo. Un material externo que no se puede
    // mostrar conserva su enlace dentro del propio reproductor.
    return (
        <div>
            {body}
            {material.description && <p className="mt-4 whitespace-pre-line text-sm text-gray-600">{material.description}</p>}
        </div>
    );
};

// ── El canal ─────────────────────────────────────────────────────────────────

interface ChannelPayload {
    channel: ChannelCardData | null; videos: TrainingCard[]; categories: string[];
    courses: CourseCardData[]; materials: MaterialData[]; institution: InstitutionData | null; channels: ChannelCardData[];
}

const ChannelView = ({ slug }: { slug: string }) => {
    const { club } = useClub();
    const [data, setData] = useState<ChannelPayload | null>(null);
    const [failed, setFailed] = useState(false);
    const [term, setTerm] = useState('');
    const [category, setCategory] = useState<string | null>(null);
    const [open, setOpen] = useState<MaterialData | null>(null);
    const tracked = useRef(false);

    useEffect(() => {
        if (!club?.id) return;
        let alive = true;
        fetchTraining('public/channel', { clubId: club.id, channel: slug })
            .then(res => { if (alive) { setData(res); setFailed(false); } })
            .catch(() => { if (alive) setFailed(true); });
        return () => { alive = false; };
    }, [club?.id, slug]);

    useEffect(() => {
        if (!club?.id || !data?.channel || tracked.current) return;
        tracked.current = true;
        trackTraining(club.id, 'channel_view', { channel: slug });
    }, [club?.id, data?.channel, slug]);

    useSEO({
        title: data?.channel?.name || 'Capacitaciones',
        description: data?.channel?.description || undefined,
        path: data?.channel ? channelBase(data.channel) : `/capacitaciones/${slug}`,
        image: data?.channel?.bannerUrl || undefined,
    });

    const courseCategories = useMemo(() => [...new Set((data?.courses || []).map(c => c.category).filter(Boolean))] as string[], [data?.courses]);
    const courses = useMemo(() => (data?.courses || []).filter(c => (!category || c.category === category) && words(term, [c.title, c.description, c.category, ...(c.tags || [])])), [data?.courses, term, category]);
    const videos = useMemo(() => (data?.videos || []).filter(v => (!category || v.category === category) && words(term, [v.title, v.description, v.instructor, v.category, ...(v.tags || [])])), [data?.videos, term, category]);
    const materials = useMemo(() => (data?.materials || []).filter(m => !category && words(term, [m.title, m.description])), [data?.materials, term, category]);

    if (failed) return <Missing text="No se pudo cargar el canal. Recarga la página para intentarlo de nuevo." />;
    if (!club || !data) return <Spinner />;
    if (!data.channel) return <Missing text="Este canal no está publicado." />;
    const { channel, institution } = data;
    const base = channelBase(channel);
    const isCourses = channel.mode === 'cursos';
    const filters = [...new Set([...courseCategories, ...data.categories])];
    const empty = !courses.length && !videos.length && !materials.length;

    const pick = (m: MaterialData) => {
        if (m.kind === 'enlace' || (!m.embedUrl && m.provider !== 'library' && m.openUrl)) {
            trackTraining(club.id, 'external_click', { channel: slug, itemId: m.id });
            if (m.openUrl) window.open(m.openUrl, '_blank', 'noopener,noreferrer');
            return;
        }
        setOpen(m);
        // El video propio se cuenta al dar «play»; lo ajeno, como apertura del visor.
        if (!(m.kind === 'video' && m.provider === 'library')) trackTraining(club.id, m.kind === 'video' ? 'player_open' : 'doc_open', { channel: slug, itemId: m.id });
    };

    return (
        <Shell>
            <ChannelHeader channel={channel} institution={institution} clubId={club.id} eyebrow={isCourses ? 'Cursos · Canal educativo' : 'Capacitaciones · Canal educativo'} title={channel.name} subtitle={channel.description} />
            <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
                <Link to="/capacitaciones" className="mb-5 inline-flex items-center gap-1.5 text-sm font-bold text-gray-500 hover:text-rotary-blue"><ArrowLeft className="h-4 w-4" /> {isCourses ? 'Todos los canales' : 'Todas las capacitaciones'}</Link>
                <div className="mb-8 flex flex-wrap items-center gap-3">
                    <div className="relative min-w-[240px] max-w-md flex-1">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                        <input value={term} onChange={e => setTerm(e.target.value)} aria-label="Buscar cursos y materiales" placeholder="Buscar cursos y materiales…" className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-sky-300" />
                    </div>
                    {filters.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {[null, ...filters].map(c => (
                                <button key={c || 'todas'} type="button" onClick={() => setCategory(c)} className={`rounded-full px-3 py-1.5 text-sm font-bold transition-colors ${category === c ? 'bg-rotary-blue text-white' : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-100'}`}>{c || 'Todas'}</button>
                            ))}
                        </div>
                    )}
                </div>

                {courses.length > 0 && (
                    <section className="mb-10">
                        <div className="mb-4 flex items-baseline justify-between gap-3">
                            <h2 className="text-xl font-light text-gray-800">Cursos</h2>
                            <span className="text-xs text-gray-400">{courses.length} {courses.length === 1 ? 'curso' : 'cursos'}</span>
                        </div>
                        <CourseGrid courses={courses} base={base} />
                    </section>
                )}
                {videos.length > 0 && (
                    <section className="mb-10">
                        <h2 className="mb-4 text-xl font-light text-gray-800">Videos</h2>
                        <VideoGrid videos={videos} base={base} />
                    </section>
                )}
                {materials.length > 0 && (
                    <section className="mb-10">
                        <h2 className="mb-4 text-xl font-light text-gray-800">Material del canal</h2>
                        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
                            <div>{open ? <MaterialViewer material={open} onPlay={() => trackTraining(club.id, 'video_view', { channel: slug, itemId: open.id })} onOpenExternal={() => trackTraining(club.id, 'external_click', { channel: slug, itemId: open.id })} /> : <p className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-500">Elige un material de la lista para verlo aquí.</p>}</div>
                            <MaterialList items={materials} activeId={open?.id} onPick={pick} />
                        </div>
                    </section>
                )}
                {empty && <p className="rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center text-sm text-gray-500">{term || category ? 'Nada coincide con la búsqueda.' : 'Este canal todavía no tiene cursos publicados.'}</p>}
                <Credits institution={institution} />
            </div>
        </Shell>
    );
};

// ── Un curso ─────────────────────────────────────────────────────────────────

interface CoursePayload {
    channel: ChannelCardData; institution: InstitutionData | null; course: CourseCardData;
    items: MaterialData[]; courses: CourseCardData[]; modules?: { id: string; title: string; coverUrl?: string | null }[];
}

/** El contenido del curso en el orden en que se recorre: primero lo del curso, luego cada módulo (v4.1424). */
const lessonGroups = (items: MaterialData[], modules: { id: string; title: string; coverUrl?: string | null }[]) => {
    const known = new Set(modules.map(m => m.id));
    const groups: { id: string; title: string | null; coverUrl?: string | null; items: MaterialData[] }[] = [
        { id: '', title: null, items: items.filter(i => !i.moduleId || !known.has(i.moduleId)) },
        ...modules.map(m => ({ id: m.id, title: m.title, coverUrl: m.coverUrl || null, items: items.filter(i => i.moduleId === m.id) })),
    ];
    return groups.filter(g => g.items.length);
};

const CourseView = ({ channelSlug, courseSlug, lessonId }: { channelSlug: string; courseSlug: string; lessonId?: string }) => {
    const { club } = useClub();
    const navigate = useNavigate();
    const [copied, setCopied] = useState(false);
    const [data, setData] = useState<CoursePayload | null>(null);
    const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'failed'>('loading');
    const [activeId, setActiveId] = useState<string | null>(null);
    const played = useRef<Set<string>>(new Set());

    useEffect(() => {
        if (!club?.id) return;
        let alive = true;
        setState('loading');
        fetchTraining('public/course', { clubId: club.id, channel: channelSlug, course: courseSlug })
            .then((res: CoursePayload) => {
                if (!alive) return;
                setData(res);
                setState('ok');
                // La lección del enlace, si existe; si no, el primer material PRINCIPAL que se puede ver aquí.
                const asked = lessonId ? res.items.find(i => i.id === lessonId && i.kind !== 'enlace') : null;
                const first = asked || res.items.find(i => !i.complementary && i.kind !== 'enlace') || res.items.find(i => i.kind !== 'enlace') || null;
                setActiveId(first?.id || null);
                trackTraining(club.id, 'course_open', { channel: channelSlug, course: courseSlug });
            })
            .catch((e: any) => { if (alive) setState(/404|no encontrado|no disponible/i.test(String(e?.message)) ? 'missing' : 'failed'); });
        return () => { alive = false; };
    }, [club?.id, channelSlug, courseSlug]);

    const active = useMemo(() => data?.items.find(i => i.id === activeId) || null, [data?.items, activeId]);
    const groups = useMemo(() => lessonGroups((data?.items || []).filter(i => !i.complementary), data?.modules || []), [data?.items, data?.modules]);
    // El recorrido «anterior / siguiente»: todo lo que se ve aquí, en el orden de la lista (los enlaces salen a otra pestaña).
    const sequence = useMemo(() => groups.flatMap(g => g.items).filter(i => i.kind !== 'enlace'), [groups]);

    // Volver o avanzar con el navegador entre lecciones.
    useEffect(() => {
        if (lessonId && data?.items.some(i => i.id === lessonId && i.kind !== 'enlace')) setActiveId(lessonId);
    }, [lessonId, data?.items]);

    // La apertura de un visor ajeno o de un documento se cuenta UNA vez por material y visita.
    useEffect(() => {
        if (!club?.id || !active || played.current.has(active.id)) return;
        if (active.provider === 'library' && active.kind === 'video') return; // se cuenta al dar «play»
        played.current.add(active.id);
        trackTraining(club.id, active.kind === 'video' ? 'player_open' : 'doc_open', { channel: channelSlug, itemId: active.id });
    }, [club?.id, active, channelSlug]);

    useSEO({
        title: data ? `${data.course.title} — ${data.channel.name}` : 'Capacitaciones',
        description: data?.course.description || undefined,
        path: data ? `${channelBase(data.channel)}/${courseSlug}` : `/capacitaciones/${channelSlug}/${courseSlug}`,
        image: data?.course.coverUrl || data?.channel.bannerUrl || undefined,
    });

    if (state === 'missing') return <Missing text="Este curso no está publicado." />;
    if (state === 'failed') return <Missing text="No se pudo cargar el curso. Recarga la página para intentarlo de nuevo." />;
    if (!club || !data || state === 'loading') return <Spinner />;

    const { channel, institution, course, items, courses } = data;
    const base = channelBase(channel);
    const idx = courses.findIndex(c => c.slug === course.slug);
    const prev = idx > 0 ? courses[idx - 1] : null;
    const next = idx >= 0 && idx < courses.length - 1 ? courses[idx + 1] : null;
    const extra = items.filter(i => i.complementary);
    const pos = active ? sequence.findIndex(i => i.id === active.id) : -1;
    const prevLesson = pos > 0 ? sequence[pos - 1] : null;
    const nextLesson = pos >= 0 && pos < sequence.length - 1 ? sequence[pos + 1] : null;

    // Cambia la lección SIN recargar: sólo el reproductor y la dirección (que se puede compartir).
    const pick = (m: MaterialData) => {
        if (m.kind === 'enlace') {
            trackTraining(club.id, 'external_click', { channel: channelSlug, itemId: m.id });
            if (m.openUrl) window.open(m.openUrl, '_blank', 'noopener,noreferrer');
            return;
        }
        setActiveId(m.id);
        navigate(`${base}/${course.slug}/${m.id}`, { replace: true });
    };
    const share = async () => {
        const url = window.location.href;
        try {
            if (navigator.share) { await navigator.share({ title: active?.title || course.title, url }); return; }
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch { /* la persona canceló */ }
    };
    const onPlay = () => {
        if (!active || played.current.has(active.id)) return;
        played.current.add(active.id);
        trackTraining(club.id, 'video_view', { channel: channelSlug, itemId: active.id });
    };

    return (
        <Shell>
            <ChannelHeader channel={channel} institution={institution} clubId={club.id} eyebrow={channel.name} title={course.title} subtitle={course.description} />
            <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
                <Link to={channel.primary && channel.mode !== 'cursos' ? '/capacitaciones' : base} className="mb-5 inline-flex items-center gap-1.5 text-sm font-bold text-gray-500 hover:text-rotary-blue"><ArrowLeft className="h-4 w-4" /> Volver al canal</Link>
                {items.length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center text-sm text-gray-500">Este curso todavía no tiene materiales publicados.</p>
                ) : (
                    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
                        <div className="min-w-0 space-y-4">
                            {active
                                ? <MaterialViewer material={active} onPlay={onPlay} onOpenExternal={() => trackTraining(club.id, 'external_click', { channel: channelSlug, itemId: active.id })} />
                                : <p className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-500">Elige un material de la lista.</p>}
                            {active && (
                                <div className="flex flex-wrap items-center justify-end gap-3">
                                    <div className="flex items-center gap-2">
                                        <button type="button" onClick={share} className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-600 hover:bg-gray-50"><Share2 className="h-3.5 w-3.5" /> {copied ? 'Enlace copiado' : 'Compartir'}</button>
                                        <button type="button" aria-label="Lección anterior" disabled={!prevLesson} onClick={() => prevLesson && pick(prevLesson)} className="rounded-full border border-gray-200 bg-white p-2 text-gray-600 hover:bg-gray-50 disabled:opacity-40"><ArrowLeft className="h-4 w-4" /></button>
                                        <button type="button" aria-label="Lección siguiente" disabled={!nextLesson} onClick={() => nextLesson && pick(nextLesson)} className="rounded-full border border-gray-200 bg-white p-2 text-gray-600 hover:bg-gray-50 disabled:opacity-40"><ArrowRight className="h-4 w-4" /></button>
                                    </div>
                                </div>
                            )}
                        </div>
                        <aside className="space-y-5">
                            {groups.map(g => (
                                <div key={g.id || 'curso'}>
                                    {g.coverUrl && <img src={g.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="mb-2 aspect-video w-full rounded-xl object-cover" />}
                                    <h2 className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-gray-400">{g.title || 'Contenido del curso'}</h2>
                                    <MaterialList items={g.items} activeId={activeId} onPick={pick} />
                                </div>
                            ))}
                            {extra.length > 0 && <div><h2 className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-gray-400">Material complementario</h2><MaterialList items={extra} activeId={activeId} onPick={pick} /></div>}
                        </aside>
                    </div>
                )}
                {(prev || next) && (
                    <nav aria-label="Otros cursos del canal" className="mt-10 grid gap-3 sm:grid-cols-2">
                        {prev ? <Link to={`${base}/${prev.slug}`} className="rounded-2xl border border-gray-100 bg-white p-4 hover:shadow-md"><span className="flex items-center gap-1 text-xs font-bold text-gray-400"><ArrowLeft className="h-3.5 w-3.5" /> Curso anterior</span><span className="mt-1 block font-bold text-gray-900">{prev.title}</span></Link> : <span />}
                        {next && <Link to={`${base}/${next.slug}`} className="rounded-2xl border border-gray-100 bg-white p-4 text-right hover:shadow-md"><span className="flex items-center justify-end gap-1 text-xs font-bold text-gray-400">Curso siguiente <ArrowRight className="h-3.5 w-3.5" /></span><span className="mt-1 block font-bold text-gray-900">{next.title}</span></Link>}
                    </nav>
                )}
                <Credits institution={institution} />
            </div>
        </Shell>
    );
};

// ── La ruta ──────────────────────────────────────────────────────────────────

export interface Resolved { kind: string; mode?: string; base?: string }

/** `preResolved`: lo que ya resolvió `CursoOCanal` en /cursos/:slug, para no preguntar dos veces. */
const CapacitacionCanal = ({ preResolved }: { preResolved?: Resolved } = {}) => {
    const { slug = '', sub = '', lesson = '' } = useParams();
    const { club } = useClub();
    const { pathname, search } = useLocation();
    const [resolved, setResolved] = useState<Resolved | null>(preResolved || null);
    // v4.1426 — la misma vista sirve /capacitaciones/… y /cursos/…: el prefijo
    // correcto lo decide el TIPO del canal, no la dirección que se abrió.
    const underCourses = pathname.startsWith('/cursos/');

    useEffect(() => {
        if (!club?.id || !slug || preResolved) return;
        let alive = true;
        setResolved(null);
        fetchTraining('public/resolve', { clubId: club.id, slug, ...(sub ? { sub } : {}) })
            .then(res => { if (alive) setResolved({ kind: res?.kind || 'video', mode: res?.mode, base: res?.base }); })
            // Si la resolución falla, el enlace de siempre (un video) sigue funcionando.
            .catch(() => { if (alive) setResolved({ kind: sub ? 'none' : 'video' }); });
        return () => { alive = false; };
    }, [club?.id, slug, sub, preResolved]);

    if (!resolved) return <Spinner />;
    const { kind, mode, base } = resolved;
    const isChannel = kind === 'channel' || ((kind === 'course' || kind === 'video') && !!base);
    // Un canal abierto con el prefijo que no es el de su tipo se lleva a su
    // dirección canónica (los enlaces /capacitaciones/… de un canal de cursos
    // que ya circulan siguen funcionando).
    if (isChannel && base && ((mode === 'cursos') !== underCourses)) {
        const rest = [sub, lesson].filter(Boolean).map(encodeURIComponent).join('/');
        return <Navigate to={`${base}${rest ? `/${rest}` : ''}${search}`} replace />;
    }
    // Bajo /cursos sólo viven canales de cursos: lo demás no es de aquí.
    if (underCourses && !isChannel) return <Missing text="Esta dirección no corresponde a ningún canal ni curso publicado." />;
    if (kind === 'channel') return <ChannelView slug={slug} />;
    if (kind === 'course') return <CourseView channelSlug={slug} courseSlug={sub} lessonId={lesson || undefined} />;
    if (kind === 'none') return <Missing text="Esta dirección no corresponde a ningún canal ni curso publicado." />;
    return sub ? <CapacitacionDetalle channelSlug={slug} videoSlug={sub} /> : <CapacitacionDetalle />;
};

export default CapacitacionCanal;
