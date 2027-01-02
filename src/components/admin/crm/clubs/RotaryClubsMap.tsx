// ════════════════════════════════════════════════════════════════════
// Mapa Inteligente del Directorio de Clubes (v4.1493.0)
//
// Visualización ejecutiva de la base de datos de clubes en Club Platform:
// - Mapa mundial dot-matrix interactivo con zoom por continente y país.
// - Niveles: Continentes, Países, Distritos y Ciudades sincronizados con la tabla.
// - Indicadores con anillos circulares: Correo, WhatsApp, Alcanzables y Al día.
// - Modo Ejecutivo Claro y Modo Comando Oscuro.
// ════════════════════════════════════════════════════════════════════
import { useMemo, useState } from 'react';
import {
    Building2, CheckCircle2, ChevronDown, ChevronUp, Globe2, Mail, MapPin, MessageCircle,
    Moon, RotateCcw, Sun, Users2,
} from 'lucide-react';
import { CLUB_TYPES, plain } from '../../../../../server/lib/rotaryClubCardSpec.js';
import type { ClubCard } from './clubsApi';
import {
    CONTINENT_MAP,
    GLOBAL_VIEWBOX,
    WORLD_CONTINENT_PATHS,
    computeClubGeoStats,
    projectLatLng,
} from './clubGeoIntelligence';
import type { CityStat, ContinentId, CountryStat } from './clubGeoIntelligence';

interface Props {
    allCards: ClubCard[];
    shownCards: ClubCard[];
    activeContinent: ContinentId | '';
    activeCountry: string;
    activeDistrict: string;
    activeCity: string;
    onSelectContinent: (id: ContinentId | '') => void;
    onSelectCountry: (country: string) => void;
    onSelectDistrict: (district: string) => void;
    onSelectCity: (city: string, country?: string) => void;
    onResetGeo: () => void;
}

type RankTab = 'countries' | 'districts' | 'cities';
type MapLayer = 'countries' | 'cities';

interface HoverInfo {
    title: string;
    subtitle: string;
    clubs: number;
    withEmail: number;
    withWhatsapp: number;
    extra?: string;
}

const fmt = (n: number) => n.toLocaleString('es-CO');

const RingKpi = ({
    pct, value, label, sublabel, color, dark, icon,
}: {
    pct: number; value: number; label: string; sublabel: string; color: string; dark: boolean; icon: React.ReactNode;
}) => {
    const r = 22;
    const c = 2 * Math.PI * r;
    const dash = c - (Math.max(0, Math.min(100, pct)) / 100) * c;
    return (
        <div className={`rounded-xl border p-3.5 flex items-center gap-3.5 transition-colors ${
            dark ? 'bg-white/[0.04] border-white/10' : 'bg-white border-gray-200/80 shadow-sm'
        }`}>
            <div className="relative w-14 h-14 shrink-0 flex items-center justify-center">
                <svg className="w-14 h-14 -rotate-90" viewBox="0 0 56 56">
                    <circle cx="28" cy="28" r={r} fill="none" stroke={dark ? 'rgba(255,255,255,0.1)' : '#E5E7EB'} strokeWidth="5" />
                    <circle
                        cx="28" cy="28" r={r} fill="none" stroke={color} strokeWidth="5"
                        strokeLinecap="round" strokeDasharray={c} strokeDashoffset={dash}
                        className="transition-all duration-500"
                    />
                </svg>
                <span className={`absolute text-xs font-black tabular-nums ${dark ? 'text-white' : 'text-gray-900'}`}>{pct}%</span>
            </div>
            <div className="min-w-0">
                <p className={`text-xs font-bold flex items-center gap-1.5 ${dark ? 'text-slate-300' : 'text-gray-600'}`}>
                    {icon} <span className="truncate">{label}</span>
                </p>
                <p className={`text-xl font-black tabular-nums leading-tight mt-0.5 ${dark ? 'text-white' : 'text-gray-900'}`}>{fmt(value)}</p>
                <p className={`text-[11px] truncate ${dark ? 'text-slate-400' : 'text-gray-500'}`}>{sublabel}</p>
            </div>
        </div>
    );
};

export default function RotaryClubsMap({
    allCards, shownCards, activeContinent, activeCountry, activeDistrict, activeCity,
    onSelectContinent, onSelectCountry, onSelectDistrict, onSelectCity, onResetGeo,
}: Props) {
    const [collapsed, setCollapsed] = useState(false);
    const [dark, setDark] = useState(false);
    const [rankTab, setRankTab] = useState<RankTab>('countries');
    const [layerOverride, setLayerOverride] = useState<MapLayer | null>(null);
    const [hover, setHover] = useState<HoverInfo | null>(null);

    const globalStats = useMemo(() => computeClubGeoStats(allCards), [allCards]);
    const stats = useMemo(() => computeClubGeoStats(shownCards), [shownCards]);

    const hasGeoFilter = Boolean(activeContinent || activeCountry || activeDistrict || activeCity);
    // En vista global muestra países; al acercar a un continente/país muestra ciudades (salvo override manual).
    const activeLayer: MapLayer = layerOverride || (activeCountry || activeContinent ? 'cities' : 'countries');

    // Encuadre dinámico (viewBox) del mapa según el continente o país activo.
    const viewBox = useMemo<[number, number, number, number]>(() => {
        if (activeCountry) {
            const matchedCities = stats.cities.filter(c => plain(c.country) === plain(activeCountry));
            if (matchedCities.length >= 2) {
                const pts = matchedCities.map(c => projectLatLng(c.lat, c.lng));
                const xs = pts.map(p => p.x);
                const ys = pts.map(p => p.y);
                const minX = Math.min(...xs);
                const maxX = Math.max(...xs);
                const minY = Math.min(...ys);
                const maxY = Math.max(...ys);
                const padX = Math.max(45, (maxX - minX) * 0.35);
                const padY = Math.max(30, (maxY - minY) * 0.35);
                const w = Math.max(120, (maxX - minX) + padX * 2);
                const h = Math.max(70, (maxY - minY) + padY * 2);
                return [Math.max(0, minX - padX), Math.max(0, minY - padY), Math.min(1000, w), Math.min(500, h)];
            }
            const co = stats.countries.find(c => plain(c.name) === plain(activeCountry));
            if (co) {
                const p = projectLatLng(co.lat, co.lng);
                return [Math.max(0, p.x - 95), Math.max(0, p.y - 55), 190, 110];
            }
        }
        if (activeContinent && CONTINENT_MAP[activeContinent]) {
            return CONTINENT_MAP[activeContinent].viewBox;
        }
        return GLOBAL_VIEWBOX;
    }, [activeContinent, activeCountry, stats.cities, stats.countries]);

    // Escala inversa para que nodos y textos se mantengan proporcionados al hacer zoom.
    const zoomScale = Math.max(0.28, Math.min(1, viewBox[2] / GLOBAL_VIEWBOX[2]));

    // Arcos curvos conectando los principales hubs visibles (inspirado en Lepus / Beluga).
    const hubArcs = useMemo(() => {
        const hubs = (activeLayer === 'countries' ? stats.countries : stats.cities).slice(0, 6);
        if (hubs.length < 2) return [];
        const main = projectLatLng(hubs[0].lat, hubs[0].lng);
        return hubs.slice(1).map((h, i) => {
            const p = projectLatLng(h.lat, h.lng);
            const mx = (main.x + p.x) / 2;
            const my = (main.y + p.y) / 2 - Math.min(60, Math.hypot(p.x - main.x, p.y - main.y) * 0.22);
            return { key: `arc-${i}`, d: `M ${main.x} ${main.y} Q ${mx} ${my} ${p.x} ${p.y}` };
        });
    }, [stats.countries, stats.cities, activeLayer]);

    const maxCountryClubs = Math.max(1, stats.countries[0]?.clubs || 1);
    const maxCityClubs = Math.max(1, stats.cities[0]?.clubs || 1);

    const countryRadius = (clubs: number) => (5.5 + Math.sqrt(clubs / maxCountryClubs) * 10) * zoomScale;
    const cityRadius = (clubs: number) => (3.8 + Math.sqrt(clubs / maxCityClubs) * 7.5) * zoomScale;

    const topCalloutCountries: CountryStat[] = activeLayer === 'countries' ? stats.countries.slice(0, 4) : [];
    const visibleCities: CityStat[] = activeLayer === 'cities' ? stats.cities.slice(0, 140) : [];

    const shellCls = dark
        ? 'bg-[#121528] border-indigo-950/80 text-white shadow-xl'
        : 'bg-gradient-to-br from-white via-slate-50/70 to-sky-50/40 border-gray-200 text-gray-900 shadow-sm';
    const cardCls = dark
        ? 'bg-white/[0.04] border-white/10'
        : 'bg-white/95 border-gray-200/80 shadow-sm';
    const mutedText = dark ? 'text-slate-400' : 'text-gray-500';

    if (allCards.length === 0) return null;

    return (
        <section aria-label="Mapa inteligente de clubes" className={`rounded-2xl border overflow-hidden transition-colors duration-300 ${shellCls}`}>
            {/* Cabecera ejecutiva */}
            <div className={`px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b ${dark ? 'border-white/10' : 'border-gray-200/80'}`}>
                <div className="flex flex-wrap items-center gap-4">
                    <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${dark ? 'bg-indigo-500/20 text-indigo-300' : 'bg-sky-50 text-rotary-blue'}`}>
                            <Globe2 className="w-5 h-5" />
                        </div>
                        <div>
                            <div className="flex items-baseline gap-2.5">
                                <h3 className={`text-2xl font-black tracking-tight tabular-nums ${dark ? 'text-white' : 'text-gray-900'}`}>
                                    {fmt(stats.totalClubs)}
                                </h3>
                                <span className={`text-xs font-bold uppercase tracking-wider ${mutedText}`}>
                                    {hasGeoFilter ? `clubes en vista (de ${fmt(globalStats.totalClubs)})` : 'clubes en el directorio'}
                                </span>
                            </div>
                            <div className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs ${mutedText}`}>
                                <span><strong className={dark ? 'text-slate-200' : 'text-gray-800'}>{stats.continents.length}</strong> {stats.continents.length === 1 ? 'continente' : 'continentes'}</span>
                                <span>·</span>
                                <span><strong className={dark ? 'text-slate-200' : 'text-gray-800'}>{stats.countries.length}</strong> {stats.countries.length === 1 ? 'país' : 'países'}</span>
                                <span>·</span>
                                <span><strong className={dark ? 'text-slate-200' : 'text-gray-800'}>{stats.districts.length}</strong> {stats.districts.length === 1 ? 'distrito' : 'distritos'}</span>
                                <span>·</span>
                                <span><strong className={dark ? 'text-slate-200' : 'text-gray-800'}>{stats.cities.length}</strong> {stats.cities.length === 1 ? 'ciudad' : 'ciudades'}</span>
                            </div>
                        </div>
                    </div>

                    {/* Breadcrumb de selección geográfica activa */}
                    {hasGeoFilter && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            {activeContinent && (
                                <span className="px-2.5 py-1 rounded-full bg-rotary-blue text-white font-bold">
                                    {CONTINENT_MAP[activeContinent]?.label}
                                </span>
                            )}
                            {activeCountry && (
                                <span className="px-2.5 py-1 rounded-full bg-sky-600 text-white font-bold">
                                    {activeCountry}
                                </span>
                            )}
                            {activeDistrict && (
                                <span className="px-2.5 py-1 rounded-full bg-purple-600 text-white font-bold">
                                    Distrito {activeDistrict}
                                </span>
                            )}
                            {activeCity && (
                                <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white font-bold">
                                    {activeCity}
                                </span>
                            )}
                            <button
                                type="button"
                                onClick={() => { setLayerOverride(null); onResetGeo(); }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-bold border ${dark ? 'border-white/20 text-slate-200 hover:bg-white/10' : 'border-gray-300 text-gray-700 hover:bg-gray-100'}`}
                            >
                                <RotateCcw className="w-3 h-3" /> Vista global
                            </button>
                        </div>
                    )}
                </div>

                {/* Controles de capa, tema y colapso */}
                <div className="flex flex-wrap items-center gap-2">
                    {!collapsed && (
                        <>
                            <div className={`inline-flex rounded-lg p-0.5 border text-xs font-bold ${dark ? 'bg-white/5 border-white/10' : 'bg-gray-100 border-gray-200'}`}>
                                <button
                                    type="button"
                                    onClick={() => setLayerOverride('countries')}
                                    className={`px-2.5 py-1 rounded-md transition-colors ${activeLayer === 'countries' ? 'bg-rotary-blue text-white shadow-sm' : (dark ? 'text-slate-300 hover:text-white' : 'text-gray-600 hover:text-gray-900')}`}
                                >
                                    Países
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setLayerOverride('cities')}
                                    className={`px-2.5 py-1 rounded-md transition-colors ${activeLayer === 'cities' ? 'bg-rotary-blue text-white shadow-sm' : (dark ? 'text-slate-300 hover:text-white' : 'text-gray-600 hover:text-gray-900')}`}
                                >
                                    Ciudades
                                </button>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDark(d => !d)}
                                title={dark ? 'Cambiar a modo claro ejecutivo' : 'Cambiar a modo comando oscuro'}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
                                    dark ? 'bg-white/5 border-white/15 text-amber-300 hover:bg-white/10' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                                }`}
                            >
                                {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                                {dark ? 'Claro' : 'Oscuro'}
                            </button>
                        </>
                    )}
                    <button
                        type="button"
                        onClick={() => setCollapsed(c => !c)}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-bold ${
                            dark ? 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                        }`}
                    >
                        {collapsed ? <><ChevronDown className="w-3.5 h-3.5" /> Mostrar mapa</> : <><ChevronUp className="w-3.5 h-3.5" /> Ocultar mapa</>}
                    </button>
                </div>
            </div>

            {!collapsed && (
                <div className="p-4 sm:p-5 space-y-4">
                    {/* Cuadrícula principal: Continentes | Mapa Mundial Interactivo | Rankings */}
                    <div className="grid grid-cols-1 xl:grid-cols-[260px_1fr_290px] gap-4 items-stretch">
                        {/* Panel izquierdo: Continentes + Tipos */}
                        <div className="flex flex-col gap-3">
                            <div className={`rounded-xl border p-4 flex-1 flex flex-col ${cardCls}`}>
                                <div className="flex items-center justify-between mb-2">
                                    <h4 className={`text-xs font-bold uppercase tracking-wider ${mutedText}`}>Continentes</h4>
                                    {activeContinent && (
                                        <button type="button" onClick={() => onSelectContinent('')} className="text-[11px] font-bold text-rotary-blue hover:underline">
                                            Ver todos
                                        </button>
                                    )}
                                </div>

                                {/* Barra segmentada estilo Global Statistics */}
                                <div className="h-2 rounded-full overflow-hidden flex gap-0.5 mb-3 bg-gray-200/40">
                                    {globalStats.continents.map(c => (
                                        <div
                                            key={c.id}
                                            style={{ width: `${Math.max(4, c.pct)}%`, backgroundColor: c.color }}
                                            title={`${c.label}: ${fmt(c.clubs)} clubes (${c.pct}%)`}
                                        />
                                    ))}
                                </div>

                                <ul className="space-y-1.5 flex-1">
                                    {globalStats.continents.map(c => {
                                        const isActive = activeContinent === c.id;
                                        return (
                                            <li key={c.id}>
                                                <button
                                                    type="button"
                                                    onClick={() => onSelectContinent(isActive ? '' : c.id)}
                                                    className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-center justify-between gap-2 text-xs ${
                                                        isActive
                                                            ? 'bg-rotary-blue text-white shadow-sm'
                                                            : dark
                                                                ? 'hover:bg-white/10 text-slate-200'
                                                                : 'hover:bg-sky-50 text-gray-800'
                                                    }`}
                                                >
                                                    <span className="flex items-center gap-2 min-w-0">
                                                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: isActive ? '#FFFFFF' : c.color }} />
                                                        <span className="min-w-0">
                                                            <span className="font-bold block truncate">{c.shortLabel}</span>
                                                            <span className={`text-[10px] ${isActive ? 'text-sky-100' : mutedText}`}>
                                                                {c.countries} {c.countries === 1 ? 'país' : 'países'} · {c.districts} dist.
                                                            </span>
                                                        </span>
                                                    </span>
                                                    <span className="text-right shrink-0 tabular-nums">
                                                        <span className="font-black block">{fmt(c.clubs)}</span>
                                                        <span className={`text-[10px] ${isActive ? 'text-sky-100' : mutedText}`}>{c.pct}%</span>
                                                    </span>
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>

                            {/* Distribución por tipo de club */}
                            <div className={`rounded-xl border p-3.5 ${cardCls}`}>
                                <h4 className={`text-xs font-bold uppercase tracking-wider mb-2.5 ${mutedText}`}>Tipos de club</h4>
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    {(['rotary', 'rotaract', 'satellite', 'interact'] as const).map(t => (
                                        <div key={t} className={`rounded-lg px-2.5 py-1.5 ${dark ? 'bg-white/5' : 'bg-gray-50'}`}>
                                            <span className={`block text-[10px] truncate ${mutedText}`}>{CLUB_TYPES[t]}</span>
                                            <span className={`font-black tabular-nums ${dark ? 'text-white' : 'text-gray-900'}`}>{fmt(stats.byType[t])}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* Centro: Mapa Mundial Dot-Matrix Interactivo */}
                        <div className={`relative rounded-xl border overflow-hidden min-h-[340px] sm:min-h-[410px] flex items-center justify-center ${
                            dark
                                ? 'bg-gradient-to-b from-[#171B34] to-[#0E1122] border-indigo-900/60'
                                : 'bg-gradient-to-b from-[#F5F8FD] via-white to-[#EEF4FB] border-gray-200/80'
                        }`}>
                            {/* Halo radial sutil de fondo */}
                            <div
                                className="pointer-events-none absolute inset-0"
                                style={{
                                    background: dark
                                        ? 'radial-gradient(circle at 50% 45%, rgba(56,189,248,0.12), transparent 65%)'
                                        : 'radial-gradient(circle at 50% 45%, rgba(0,103,200,0.08), transparent 68%)',
                                }}
                            />

                            <svg
                                viewBox={viewBox.join(' ')}
                                className="w-full h-full max-h-[440px] select-none transition-all duration-500"
                                role="img"
                                aria-label="Mapa mundial de clubes rotarios"
                            >
                                <defs>
                                    {/* Patrón dot-matrix de los continentes (estilo Lepus / Beluga) */}
                                    <pattern id="rotary-map-dots" width="7" height="7" patternUnits="userSpaceOnUse">
                                        <circle cx="3.5" cy="3.5" r="1.9" fill={dark ? 'rgba(148,163,184,0.34)' : 'rgba(148,163,184,0.45)'} />
                                    </pattern>
                                    <pattern id="rotary-map-dots-active" width="7" height="7" patternUnits="userSpaceOnUse">
                                        <circle cx="3.5" cy="3.5" r="2.1" fill={dark ? 'rgba(96,165,250,0.68)' : 'rgba(0,103,200,0.42)'} />
                                    </pattern>
                                    <linearGradient id="rotary-arc-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                                        <stop offset="0%" stopColor="#0067C8" stopOpacity="0.85" />
                                        <stop offset="50%" stopColor="#7C3AED" stopOpacity="0.7" />
                                        <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.85" />
                                    </linearGradient>
                                    <filter id="rotary-node-glow" x="-50%" y="-50%" width="200%" height="200%">
                                        <feGaussianBlur stdDeviation="3" result="blur" />
                                        <feMerge>
                                            <feMergeNode in="blur" />
                                            <feMergeNode in="SourceGraphic" />
                                        </feMerge>
                                    </filter>
                                </defs>

                                {/* Líneas sutiles de latitud/longitud */}
                                {[125, 250, 375].map(y => (
                                    <line key={y} x1="0" y1={y} x2="1000" y2={y} stroke={dark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.04)'} strokeDasharray="3 5" strokeWidth={0.8 * zoomScale} />
                                ))}

                                {/* Continentes dot-matrix interactivos */}
                                {WORLD_CONTINENT_PATHS.map(c => {
                                    const hasClubs = globalStats.continents.some(x => x.id === c.id);
                                    const isSel = activeContinent === c.id;
                                    return (
                                        <path
                                            key={c.id}
                                            d={c.d}
                                            fill={isSel ? 'url(#rotary-map-dots-active)' : 'url(#rotary-map-dots)'}
                                            stroke={isSel ? '#0067C8' : (dark ? 'rgba(148,163,184,0.16)' : 'rgba(100,116,139,0.18)')}
                                            strokeWidth={(isSel ? 1.4 : 0.7) * zoomScale}
                                            className={hasClubs ? 'cursor-pointer transition-opacity hover:opacity-95' : 'opacity-65'}
                                            onClick={() => { if (hasClubs) onSelectContinent(isSel ? '' : c.id); }}
                                        />
                                    );
                                })}

                                {/* Arcos de conexión entre principales hubs */}
                                {hubArcs.map(a => (
                                    <path
                                        key={a.key}
                                        d={a.d}
                                        fill="none"
                                        stroke="url(#rotary-arc-grad)"
                                        strokeWidth={1.6 * zoomScale}
                                        strokeDasharray={`${4 * zoomScale} ${3 * zoomScale}`}
                                        opacity={dark ? 0.75 : 0.55}
                                    />
                                ))}

                                {/* Capa de PAÍSES */}
                                {activeLayer === 'countries' && stats.countries.map(co => {
                                    const pt = projectLatLng(co.lat, co.lng);
                                    const rad = countryRadius(co.clubs);
                                    const color = CONTINENT_MAP[co.continent]?.color || '#0067C8';
                                    const isSel = plain(activeCountry) === plain(co.name);
                                    return (
                                        <g
                                            key={co.name}
                                            className="cursor-pointer"
                                            onClick={() => onSelectCountry(isSel ? '' : co.name)}
                                            onMouseEnter={() => setHover({
                                                title: co.name,
                                                subtitle: `${CONTINENT_MAP[co.continent]?.label || ''} · ${co.districts} distritos · ${co.cities} ciudades`,
                                                clubs: co.clubs,
                                                withEmail: co.withEmail,
                                                withWhatsapp: co.withWhatsapp,
                                            })}
                                            onMouseLeave={() => setHover(null)}
                                        >
                                            <circle cx={pt.x} cy={pt.y} r={rad * 1.75} fill={color} opacity={dark ? 0.25 : 0.16} />
                                            <circle cx={pt.x} cy={pt.y} r={rad} fill={color} stroke="#FFFFFF" strokeWidth={1.5 * zoomScale} filter="url(#rotary-node-glow)" />
                                            {rad > 6.5 * zoomScale && (
                                                <text
                                                    x={pt.x}
                                                    y={pt.y + 3 * zoomScale}
                                                    textAnchor="middle"
                                                    fill="#FFFFFF"
                                                    fontSize={Math.max(7, 8.5 * zoomScale)}
                                                    fontWeight="800"
                                                >
                                                    {co.clubs}
                                                </text>
                                            )}
                                        </g>
                                    );
                                })}

                                {/* Tarjetas flotantes SVG para los top países en vista global */}
                                {topCalloutCountries.map((co, idx) => {
                                    const pt = projectLatLng(co.lat, co.lng);
                                    const dx = idx % 2 === 0 ? 14 * zoomScale : -116 * zoomScale;
                                    const dy = (idx < 2 ? -28 : 10) * zoomScale;
                                    const bw = 104 * zoomScale;
                                    const bh = 28 * zoomScale;
                                    return (
                                        <g
                                            key={`callout-${co.name}`}
                                            transform={`translate(${pt.x + dx}, ${pt.y + dy})`}
                                            className="cursor-pointer"
                                            onClick={() => onSelectCountry(co.name)}
                                        >
                                            <rect
                                                width={bw}
                                                height={bh}
                                                rx={6 * zoomScale}
                                                fill={dark ? 'rgba(18,21,40,0.92)' : 'rgba(255,255,255,0.94)'}
                                                stroke={dark ? 'rgba(148,163,184,0.28)' : 'rgba(0,103,200,0.22)'}
                                                strokeWidth={0.9 * zoomScale}
                                            />
                                            <text x={8 * zoomScale} y={12 * zoomScale} fill={dark ? '#94A3B8' : '#64748B'} fontSize={7.2 * zoomScale} fontWeight="700">
                                                {co.name.slice(0, 16)}
                                            </text>
                                            <text x={8 * zoomScale} y={22.5 * zoomScale} fill={dark ? '#FFFFFF' : '#0F172A'} fontSize={9.2 * zoomScale} fontWeight="900">
                                                {fmt(co.clubs)} clubes
                                            </text>
                                        </g>
                                    );
                                })}

                                {/* Capa de CIUDADES */}
                                {activeLayer === 'cities' && visibleCities.map(ci => {
                                    const pt = projectLatLng(ci.lat, ci.lng);
                                    const rad = cityRadius(ci.clubs);
                                    const color = CONTINENT_MAP[ci.continent]?.color || '#0067C8';
                                    const isSel = plain(activeCity) === plain(ci.city);
                                    return (
                                        <g
                                            key={ci.key}
                                            className="cursor-pointer"
                                            onClick={() => onSelectCity(isSel ? '' : ci.city, ci.country)}
                                            onMouseEnter={() => setHover({
                                                title: `${ci.city}${ci.state ? `, ${ci.state}` : ''}`,
                                                subtitle: `${ci.country}${ci.districts.length ? ` · Distrito ${ci.districts.slice(0, 3).join(', ')}` : ''}`,
                                                clubs: ci.clubs,
                                                withEmail: ci.withEmail,
                                                withWhatsapp: ci.withWhatsapp,
                                            })}
                                            onMouseLeave={() => setHover(null)}
                                        >
                                            <circle cx={pt.x} cy={pt.y} r={rad * 1.8} fill={isSel ? '#10B981' : color} opacity={dark ? 0.3 : 0.2} />
                                            <circle cx={pt.x} cy={pt.y} r={rad} fill={isSel ? '#10B981' : color} stroke="#FFFFFF" strokeWidth={1.2 * zoomScale} />
                                        </g>
                                    );
                                })}
                            </svg>

                            {/* Tarjeta flotante de inspección al pasar el mouse */}
                            {hover ? (
                                <div className={`absolute bottom-3 left-3 max-w-xs rounded-xl border px-3.5 py-2.5 backdrop-blur-md shadow-lg pointer-events-none ${
                                    dark ? 'bg-[#121528]/95 border-white/15 text-white' : 'bg-white/95 border-gray-200 text-gray-900'
                                }`}>
                                    <p className="text-xs font-black">{hover.title}</p>
                                    <p className={`text-[11px] ${mutedText}`}>{hover.subtitle}</p>
                                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] font-bold">
                                        <span className="text-rotary-blue">{fmt(hover.clubs)} clubes</span>
                                        <span className="text-sky-600 inline-flex items-center gap-1"><Mail className="w-3 h-3" /> {fmt(hover.withEmail)}</span>
                                        <span className="text-emerald-600 inline-flex items-center gap-1"><MessageCircle className="w-3 h-3" /> {fmt(hover.withWhatsapp)}</span>
                                    </div>
                                </div>
                            ) : (
                                <div className={`absolute bottom-3 left-3 rounded-lg px-2.5 py-1 text-[11px] font-medium pointer-events-none ${
                                    dark ? 'bg-white/5 text-slate-300' : 'bg-white/85 text-gray-500 border border-gray-200/70'
                                }`}>
                                    Haz clic en un continente, país o ciudad para filtrar el directorio
                                </div>
                            )}
                        </div>

                        {/* Panel derecho: Rankings interactivos (Países | Distritos | Ciudades) */}
                        <div className={`rounded-xl border p-4 flex flex-col ${cardCls}`}>
                            <div className={`grid grid-cols-3 gap-1 p-0.5 rounded-lg mb-3 text-[11px] font-bold ${dark ? 'bg-white/5' : 'bg-gray-100'}`}>
                                <button type="button" onClick={() => setRankTab('countries')} className={`py-1.5 rounded-md transition-colors ${rankTab === 'countries' ? 'bg-rotary-blue text-white' : mutedText}`}>
                                    Países ({stats.countries.length})
                                </button>
                                <button type="button" onClick={() => setRankTab('districts')} className={`py-1.5 rounded-md transition-colors ${rankTab === 'districts' ? 'bg-rotary-blue text-white' : mutedText}`}>
                                    Distritos ({stats.districts.length})
                                </button>
                                <button type="button" onClick={() => setRankTab('cities')} className={`py-1.5 rounded-md transition-colors ${rankTab === 'cities' ? 'bg-rotary-blue text-white' : mutedText}`}>
                                    Ciudades ({stats.cities.length})
                                </button>
                            </div>

                            <ul className="space-y-2 overflow-y-auto max-h-[340px] pr-1 flex-1">
                                {rankTab === 'countries' && stats.countries.slice(0, 15).map(co => {
                                    const isSel = plain(activeCountry) === plain(co.name);
                                    const barPct = Math.max(4, Math.round((co.clubs / maxCountryClubs) * 100));
                                    return (
                                        <li key={co.name}>
                                            <button
                                                type="button"
                                                onClick={() => onSelectCountry(isSel ? '' : co.name)}
                                                className={`w-full text-left p-2 rounded-lg transition-colors ${
                                                    isSel ? 'bg-rotary-blue/15 ring-1 ring-rotary-blue' : (dark ? 'hover:bg-white/5' : 'hover:bg-gray-50')
                                                }`}
                                            >
                                                <div className="flex items-center justify-between text-xs gap-2">
                                                    <span className={`font-bold truncate ${dark ? 'text-white' : 'text-gray-900'}`}>{co.name}</span>
                                                    <span className="font-black tabular-nums text-rotary-blue shrink-0">{fmt(co.clubs)}</span>
                                                </div>
                                                <div className={`mt-1 h-1.5 rounded-full overflow-hidden ${dark ? 'bg-white/10' : 'bg-gray-100'}`}>
                                                    <div className="h-full rounded-full" style={{ width: `${barPct}%`, backgroundColor: CONTINENT_MAP[co.continent]?.color || '#0067C8' }} />
                                                </div>
                                                <div className={`mt-1 flex items-center justify-between text-[10px] ${mutedText}`}>
                                                    <span>{co.districts} dist. · {co.cities} ciud.</span>
                                                    <span>✉ {co.withEmail} · WA {co.withWhatsapp}</span>
                                                </div>
                                            </button>
                                        </li>
                                    );
                                })}

                                {rankTab === 'districts' && stats.districts.slice(0, 15).map(di => {
                                    const isSel = String(activeDistrict) === String(di.district);
                                    const maxD = Math.max(1, stats.districts[0]?.clubs || 1);
                                    const barPct = Math.max(4, Math.round((di.clubs / maxD) * 100));
                                    return (
                                        <li key={di.district}>
                                            <button
                                                type="button"
                                                onClick={() => onSelectDistrict(isSel ? '' : String(di.district))}
                                                className={`w-full text-left p-2 rounded-lg transition-colors ${
                                                    isSel ? 'bg-purple-500/15 ring-1 ring-purple-500' : (dark ? 'hover:bg-white/5' : 'hover:bg-gray-50')
                                                }`}
                                            >
                                                <div className="flex items-center justify-between text-xs gap-2">
                                                    <span className={`font-bold truncate ${dark ? 'text-white' : 'text-gray-900'}`}>Distrito {di.district}</span>
                                                    <span className="font-black tabular-nums text-purple-600 shrink-0">{fmt(di.clubs)}</span>
                                                </div>
                                                <div className={`mt-1 h-1.5 rounded-full overflow-hidden ${dark ? 'bg-white/10' : 'bg-gray-100'}`}>
                                                    <div className="h-full rounded-full bg-purple-600" style={{ width: `${barPct}%` }} />
                                                </div>
                                                <div className={`mt-1 flex items-center justify-between text-[10px] ${mutedText}`}>
                                                    <span className="truncate">{di.country}</span>
                                                    <span>✉ {di.withEmail} · WA {di.withWhatsapp}</span>
                                                </div>
                                            </button>
                                        </li>
                                    );
                                })}

                                {rankTab === 'cities' && stats.cities.slice(0, 20).map(ci => {
                                    const isSel = plain(activeCity) === plain(ci.city);
                                    const barPct = Math.max(4, Math.round((ci.clubs / maxCityClubs) * 100));
                                    return (
                                        <li key={ci.key}>
                                            <button
                                                type="button"
                                                onClick={() => onSelectCity(isSel ? '' : ci.city, ci.country)}
                                                className={`w-full text-left p-2 rounded-lg transition-colors ${
                                                    isSel ? 'bg-emerald-500/15 ring-1 ring-emerald-500' : (dark ? 'hover:bg-white/5' : 'hover:bg-gray-50')
                                                }`}
                                            >
                                                <div className="flex items-center justify-between text-xs gap-2">
                                                    <span className={`font-bold truncate flex items-center gap-1 ${dark ? 'text-white' : 'text-gray-900'}`}>
                                                        <MapPin className="w-3 h-3 text-emerald-600 shrink-0" /> {ci.city}
                                                    </span>
                                                    <span className="font-black tabular-nums text-emerald-600 shrink-0">{fmt(ci.clubs)}</span>
                                                </div>
                                                <div className={`mt-1 h-1.5 rounded-full overflow-hidden ${dark ? 'bg-white/10' : 'bg-gray-100'}`}>
                                                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${barPct}%` }} />
                                                </div>
                                                <div className={`mt-1 flex items-center justify-between text-[10px] ${mutedText}`}>
                                                    <span className="truncate">{ci.country}</span>
                                                    <span>✉ {ci.withEmail} · WA {ci.withWhatsapp}</span>
                                                </div>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    </div>

                    {/* Fila inferior de indicadores circulares (Correo, WhatsApp, Alcanzables, Al día) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <RingKpi
                            pct={stats.emailPct}
                            value={stats.withEmail}
                            label="Con correo electrónico"
                            sublabel={`De ${fmt(stats.totalClubs)} clubes · listos para email`}
                            color="#0067C8"
                            dark={dark}
                            icon={<Mail className="w-3.5 h-3.5 text-rotary-blue" />}
                        />
                        <RingKpi
                            pct={stats.whatsappPct}
                            value={stats.withWhatsapp}
                            label="Con contacto WhatsApp"
                            sublabel={`Teléfonos válidos · ${fmt(stats.withBoth)} con ambos canales`}
                            color="#10B981"
                            dark={dark}
                            icon={<MessageCircle className="w-3.5 h-3.5 text-emerald-600" />}
                        />
                        <RingKpi
                            pct={stats.reachablePct}
                            value={stats.reachable}
                            label="Clubes alcanzables"
                            sublabel={`${fmt(stats.unreachable)} sin correo ni WhatsApp`}
                            color="#7C3AED"
                            dark={dark}
                            icon={<Users2 className="w-3.5 h-3.5 text-purple-600" />}
                        />
                        <RingKpi
                            pct={stats.upToDatePct}
                            value={stats.upToDate}
                            label="Fichas al día"
                            sublabel={`${fmt(stats.activeClubs)} activos · verificados en período`}
                            color="#F59E0B"
                            dark={dark}
                            icon={stats.upToDatePct === 100 ? <CheckCircle2 className="w-3.5 h-3.5 text-amber-500" /> : <Building2 className="w-3.5 h-3.5 text-amber-500" />}
                        />
                    </div>
                </div>
            )}
        </section>
    );
}
