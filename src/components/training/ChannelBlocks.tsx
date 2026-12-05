/**
 * Canales de capacitación — las piezas PÚBLICAS compartidas (v4.1423.0).
 *
 * Las usan /capacitaciones (el canal principal), /capacitaciones/:canal y la
 * ficha del club en el directorio. Todo lo que pintan viene del servidor ya
 * filtrado: sólo canales y cursos PUBLICADOS, y sólo datos institucionales que
 * existen (una web que no está cargada no se muestra; no se inventa).
 */
import { Link } from 'react-router-dom';
import { ExternalLink, FileText, Globe, GraduationCap, Link2, Play, Users } from 'lucide-react';
import type { ChannelCardData, CourseCardData, InstitutionData, MaterialData, TrainingCard } from '../../lib/trainingChannel';
import { PROVIDER_LABELS, fmtDuration } from '../../lib/trainingChannel';

const TINTS = ['bg-sky-50', 'bg-amber-50', 'bg-slate-100'];

/** Enlaces institucionales: sitio del club, su ficha en el directorio y la web de cada aliado. Sólo los que existen. */
export const InstitutionLinks = ({ institution, onExternal, tone = 'dark' }: { institution: InstitutionData | null | undefined; onExternal?: (url: string) => void; tone?: 'dark' | 'light' }) => {
    if (!institution) return null;
    const chip = tone === 'dark'
        ? 'inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20'
        : 'inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50';
    const { owner, partners } = institution;
    const hasAny = owner?.websiteUrl || owner?.directoryUrl || partners.some(p => p.url);
    if (!hasAny) return null;
    return (
        <div className="mt-4 flex flex-wrap gap-2">
            {owner?.websiteUrl && (
                <a href={owner.websiteUrl} target="_blank" rel="noopener noreferrer" onClick={() => onExternal?.(owner.websiteUrl!)} className={chip}>
                    <Globe className="h-3.5 w-3.5" /> Sitio del club
                </a>
            )}
            {owner?.directoryUrl && (
                <Link to={owner.directoryUrl} className={chip}><Users className="h-3.5 w-3.5" /> Directorio Rotary</Link>
            )}
            {partners.filter(p => p.url).map(p => (
                <a key={p.name} href={p.url!} target="_blank" rel="noopener noreferrer" onClick={() => onExternal?.(p.url!)} className={chip}>
                    <ExternalLink className="h-3.5 w-3.5" /> <span data-no-translate>{p.name}</span>
                </a>
            ))}
        </div>
    );
};

/** «En colaboración con…» y los clubes participantes, en texto. */
export const institutionLine = (institution: InstitutionData | null | undefined): string => {
    const names = (institution?.partners || []).map(p => p.name).filter(Boolean);
    return names.length ? `En colaboración con ${names.join(', ')}` : '';
};

export const CourseGrid = ({ courses, base }: { courses: CourseCardData[]; base: string }) => (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {courses.map((c, i) => (
            <Link key={c.slug} to={`${base}/${c.slug}`} className="group flex flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white transition-shadow hover:shadow-lg">
                <div className={`relative flex aspect-video items-center justify-center ${c.coverUrl ? 'bg-gray-100' : TINTS[i % TINTS.length]}`}>
                    {c.coverUrl ? (
                        <img src={c.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                    ) : (
                        <div className="flex flex-col items-center gap-1 text-rotary-blue">
                            <GraduationCap className="h-8 w-8" />
                            <span className="text-[11px] font-bold uppercase tracking-[0.18em]" data-no-translate>Formación {String(i + 1).padStart(2, '0')}</span>
                        </div>
                    )}
                </div>
                <div className="flex flex-1 flex-col gap-1.5 p-4">
                    <h3 className="font-bold leading-snug text-gray-900 line-clamp-2">{c.title}</h3>
                    {c.description && <p className="text-sm text-gray-500 line-clamp-2">{c.description}</p>}
                    <div className="mt-auto flex items-center justify-between border-t border-gray-100 pt-3 text-[12px]">
                        <span className="text-gray-400">{c.itemsCount ? `${c.itemsCount} ${c.itemsCount === 1 ? 'material' : 'materiales'}` : 'Material educativo'}</span>
                        <span className="font-bold text-rotary-blue group-hover:underline">Explorar curso →</span>
                    </div>
                </div>
            </Link>
        ))}
    </div>
);

export const ChannelGrid = ({ channels }: { channels: ChannelCardData[] }) => (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {channels.map(c => (
            <Link key={c.slug} to={c.url} className="group flex flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white transition-shadow hover:shadow-lg">
                <div className="relative flex h-28 items-center justify-center bg-rotary-blue">
                    {c.bannerUrl && <img src={c.bannerUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-40" />}
                    {c.logoUrl
                        ? <img src={c.logoUrl} alt="" loading="lazy" className="relative max-h-16 max-w-[60%] object-contain" />
                        : <GraduationCap className="relative h-9 w-9 text-white/80" />}
                </div>
                <div className="flex flex-1 flex-col gap-1.5 p-4">
                    <h3 className="font-bold leading-snug text-gray-900">{c.name}</h3>
                    {c.partners && c.partners.length > 0 && <p className="text-xs font-semibold text-amber-700" data-no-translate>Con {c.partners.join(', ')}</p>}
                    {c.description && <p className="text-sm text-gray-500 line-clamp-2">{c.description}</p>}
                    <span className="mt-auto pt-2 text-[12px] font-bold text-rotary-blue group-hover:underline">
                        {typeof c.coursesCount === 'number' && c.coursesCount > 0 ? `${c.coursesCount} ${c.coursesCount === 1 ? 'curso' : 'cursos'} · ` : ''}Ver canal →
                    </span>
                </div>
            </Link>
        ))}
    </div>
);

/** Videos de un canal de carpeta que NO es el principal: su dirección lleva el canal delante. */
export const VideoGrid = ({ videos, base }: { videos: TrainingCard[]; base: string }) => (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {videos.map(v => (
            <Link key={v.slug} to={`${base}/${v.slug}`} className="group flex flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white transition-shadow hover:shadow-lg">
                <div className="relative aspect-video bg-gray-900">
                    {v.thumbUrl
                        ? <img src={v.thumbUrl} alt={v.title} loading="lazy" className="h-full w-full object-cover opacity-90 group-hover:opacity-100" />
                        : <div className="flex h-full w-full items-center justify-center text-gray-500"><GraduationCap className="h-10 w-10" /></div>}
                    <div className="absolute inset-0 flex items-center justify-center">
                        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/50 group-hover:bg-rotary-blue"><Play className="ml-0.5 h-5 w-5 text-white" /></span>
                    </div>
                    {v.durationSec ? <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-white" data-no-translate>{fmtDuration(v.durationSec)}</span> : null}
                </div>
                <div className="flex flex-1 flex-col gap-1 p-4">
                    <h3 className="font-bold leading-snug text-gray-900 line-clamp-2">{v.title}</h3>
                    {v.description && <p className="text-sm text-gray-500 line-clamp-2">{v.description}</p>}
                </div>
            </Link>
        ))}
    </div>
);

export const materialIcon = (m: MaterialData) => (m.kind === 'video' ? Play : m.kind === 'enlace' ? Link2 : FileText);

/** La lista de materiales de un curso o del canal. `onPick` los abre en el visor; un enlace común sale a otra pestaña. */
export const MaterialList = ({ items, activeId, onPick }: { items: MaterialData[]; activeId?: string | null; onPick: (m: MaterialData) => void }) => (
    <ul className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-100 bg-white">
        {items.map(m => {
            const Icon = materialIcon(m);
            const blocked = m.status === 'needs_permission' || m.status === 'not_found';
            return (
                <li key={m.id}>
                    <button
                        type="button"
                        onClick={() => onPick(m)}
                        aria-current={activeId === m.id ? 'true' : undefined}
                        className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${activeId === m.id ? 'bg-sky-50' : ''}`}
                    >
                        {/* v4.1427 — con portada, la lección se reconoce por su imagen; el ícono queda encima. */}
                        {m.thumbUrl ? (
                            <span className={`relative mt-0.5 flex h-11 w-[72px] flex-none overflow-hidden rounded-lg bg-gray-100 ${activeId === m.id ? 'ring-2 ring-rotary-blue' : ''}`}>
                                <img src={m.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} className="h-full w-full object-cover" />
                                <span className={`absolute bottom-1 left-1 flex h-5 w-5 items-center justify-center rounded-md ${activeId === m.id ? 'bg-rotary-blue text-white' : 'bg-white/90 text-gray-700'}`}><Icon className="h-3 w-3" /></span>
                            </span>
                        ) : (
                            <span className={`mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-lg ${activeId === m.id ? 'bg-rotary-blue text-white' : 'bg-gray-100 text-gray-500'}`}><Icon className="h-4 w-4" /></span>
                        )}
                        <span className="min-w-0 flex-1">
                            <span className="block text-sm font-bold leading-snug text-gray-900">{m.title}</span>
                            <span className="mt-0.5 block text-[11px] text-gray-400">
                                <span data-no-translate>{PROVIDER_LABELS[m.provider] || m.provider}</span>
                                {m.complementary ? ' · Material complementario' : ''}
                                {blocked ? ' · Se abre en el proveedor' : ''}
                            </span>
                        </span>
                        {m.kind === 'enlace' && <ExternalLink className="mt-1 h-4 w-4 flex-none text-gray-300" />}
                    </button>
                </li>
            );
        })}
    </ul>
);
