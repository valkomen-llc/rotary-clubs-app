// ════════════════════════════════════════════════════════════════════
// Clubes de otras ubicaciones, con su ficha de My Rotary (v4.1486)
// Comunicaciones CRM → Clubes. Filtrar por ubicación y convertir ese filtro en
// una lista que se llena sola.
// ════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Globe, ListPlus, Loader2, Plus, RefreshCw, Search, Users2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../../../hooks/useAuth';
import { CLUB_TYPES, FILTER_KEYS, coordsOf, describeFilter, isEmptyFilter, matchesFilter, myRotaryUrl, plain } from '../../../../../server/lib/rotaryClubCardSpec.js';
import type { ClubFilter } from '../../../../../server/lib/rotaryClubCardSpec.js';
import AddClubs from './AddClubs';
import ClubDetail from './ClubDetail';
import ClubUpdates from './ClubUpdates';
import MyRotaryImporter from './MyRotaryImporter';
import RotaryClubsMap from './RotaryClubsMap';
import { continentOf } from './clubGeoIntelligence';
import type { ContinentId } from './clubGeoIntelligence';
import { clubsApi, plural } from './clubsApi';
import type { ClubCard } from './clubsApi';

const LABELS: Record<string, string> = { countries: 'País', states: 'Estado', cities: 'Ciudad', districts: 'Distrito', languages: 'Idioma', types: 'Tipo' };
const KMS = [10, 30, 50, 100, 200];
const select = 'w-full min-w-0 truncate px-3 py-2 rounded-lg border border-gray-300 text-sm bg-white focus:ring-2 focus:ring-rotary-blue outline-none';
const secondary = 'inline-flex items-center gap-2 px-4 py-2 rounded-lg font-bold text-sm border border-gray-300 text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50';
type Panel = { kind: 'add'; links: string[]; prefill?: string[]; n: number } | { kind: 'update'; cards: ClubCard[]; images?: string[]; n: number } | { kind: 'search'; n: number } | null;

export default function RotaryClubsManager({ onListCreated }: { onListCreated: () => void }) {
    const { token } = useAuth();
    const api = useMemo(() => clubsApi(token), [token]);
    const [cards, setCards] = useState<ClubCard[] | null>(null);
    const [error, setError] = useState('');
    const [continent, setContinent] = useState<ContinentId | ''>('');
    const [filter, setFilter] = useState<Record<string, string>>({});
    const [km, setKm] = useState(0);
    const [q, setQ] = useState('');
    const [onlyCheck, setOnlyCheck] = useState(false);
    const [panel, setPanel] = useState<Panel>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const [listName, setListName] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        try { setCards((await api.list()).clubs); setError(''); } catch (e) { setError((e as Error).message); }
    }, [api]);
    useEffect(() => { load(); }, [load]);

    const all = useMemo(() => cards || [], [cards]);
    const options = useMemo(() => Object.fromEntries(FILTER_KEYS.map(({ key, field }) => [key, [...new Set(all.map(c => String(c.data[field] || '')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))])), [all]);

    // El centro de «cerca de» es el de los clubes ya cargados de esa ciudad.
    const rule = useMemo<ClubFilter>(() => {
        const f: ClubFilter = {};
        for (const { key } of FILTER_KEYS) if (filter[key]) f[key] = [filter[key]];
        if (km && filter.cities) {
            const pts = all.filter(c => plain(c.data.city) === plain(filter.cities)).map(c => coordsOf(c.data)).filter(p => p !== null);
            if (pts.length) {
                delete f.cities;
                f.near = { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length, km, label: filter.cities };
            }
        }
        return f;
    }, [filter, km, all]);

    const shown = useMemo(() => all.filter(c => (!continent || continentOf(c.data.country, coordsOf(c.data)) === continent)
        && matchesFilter(c.data, rule) && (!onlyCheck || c.needsCheck)
        && (!q.trim() || plain([c.data.name, c.data.clubNumber, c.data.city, c.data.email, c.data.district].join(' ')).includes(plain(q)))), [all, continent, rule, q, onlyCheck]);
    const known = useMemo(() => new Set(all.map(c => c.uuid).filter((u): u is string => !!u)), [all]);
    const related = useMemo(() => {
        const out = new Map<string, string>();
        for (const c of shown) for (const s of [...c.data.sponsoredBy, ...c.data.sponsorOf]) if (s.uuid && s.status === 'active' && !known.has(s.uuid)) out.set(s.uuid, s.name);
        return out;
    }, [shown, known]);

    const opened = all.find(c => c.id === openId) || null;
    const stale = all.filter(c => c.needsCheck).length;
    const linkable = shown.filter(c => c.url);
    const inList = shown.filter(c => c.data.status === 'active' && (c.data.email || /^\+\d+$/.test(c.data.phone))).length;
    const set = (key: string, v: string) => { setFilter(f => ({ ...f, [key]: v })); if (key === 'cities' && !v) setKm(0); setListName(null); };
    const showPanel = (p: Panel) => { setPanel(p); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    const add = (links: string[]) => showPanel({ kind: 'add', links, n: Date.now() });
    const prefillAdd = (prefill: string[]) => showPanel({ kind: 'add', links: [], prefill, n: Date.now() });
    const inSearchView = panel?.kind === 'search';

    const createList = async () => {
        if (!listName?.trim()) return;
        setSaving(true);
        try {
            const r = await api.createList(listName.trim(), rule);
            toast.success(`Lista creada con ${plural(r._count?.members || 0, 'contacto', 'contactos')}`);
            onListCreated();
        } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
    };

    if (error && !cards) return <p className="text-sm text-red-700 bg-red-50 rounded-lg p-4">{error}</p>;
    if (!cards) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>;

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="text-xl font-bold text-gray-900">{inSearchView ? 'Importar desde My Rotary' : 'Clubes'}</h2>
                    <p className="text-sm text-gray-600">{inSearchView ? 'Herramienta independiente para buscar, recopilar y guardar listados de enlaces de clubes por ciudad.' : 'Clubes de otras ubicaciones con su ficha de My Rotary.'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {inSearchView ? (
                        <button type="button" onClick={() => setPanel(null)} className={secondary}><ArrowLeft className="w-4 h-4" /> Volver a clubes</button>
                    ) : (
                        <button type="button" onClick={() => showPanel({ kind: 'search', n: Date.now() })} className="inline-flex items-center gap-2 bg-sky-50 border border-sky-200 text-rotary-blue px-4 py-2 rounded-lg font-bold text-sm hover:bg-sky-100"><Globe className="w-4 h-4" /> Importar desde My Rotary</button>
                    )}
                    <button type="button" onClick={() => add([])} className="inline-flex items-center gap-2 bg-rotary-blue text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-sky-800"><Plus className="w-4 h-4" /> Agregar clubes</button>
                </div>
            </div>

            {panel?.kind === 'search' && <MyRotaryImporter key={panel.n} api={api} onClose={() => setPanel(null)} onSaved={load} onReviewLinks={add} onSendToAddClubs={prefillAdd} />}
            {panel?.kind === 'add' && <AddClubs key={panel.n} api={api} initialLinks={panel.links} prefillLinks={panel.prefill} known={known} onClose={() => setPanel(null)} onSaved={load} />}
            {panel?.kind === 'update' && <ClubUpdates key={panel.n} api={api} cards={panel.cards} images={panel.images} onClose={() => setPanel(null)} onChanged={load} />}

            {!inSearchView && stale > 0 && (
                <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
                    Empezó un nuevo período rotario: {plural(stale, 'club está', 'clubes están')} por verificar. {!onlyCheck && <button type="button" className="font-bold underline" onClick={() => setOnlyCheck(true)}>Ver cuáles</button>}
                </p>
            )}

            {!inSearchView && (all.length === 0 ? (
                <div className="text-center border border-dashed border-gray-300 rounded-xl py-12 px-4">
                    <Users2 className="w-8 h-8 mx-auto text-gray-400" />
                    <p className="mt-3 font-bold text-gray-900">Aún no hay clubes</p>
                    <p className="text-sm text-gray-600">Agrega el primero con el enlace de su ficha en My Rotary.</p>
                </div>
            ) : (
                <>
                    <RotaryClubsMap
                        allCards={all}
                        shownCards={shown}
                        activeContinent={continent}
                        activeCountry={filter.countries || ''}
                        activeDistrict={filter.districts || ''}
                        activeCity={filter.cities || ''}
                        onSelectContinent={(id) => {
                            setContinent(id);
                            setFilter(f => ({ ...f, countries: '', states: '', cities: '', districts: '' }));
                            setKm(0);
                            setListName(null);
                        }}
                        onSelectCountry={(country) => {
                            setFilter(f => ({ ...f, countries: country, states: '', cities: '', districts: '' }));
                            setKm(0);
                            setListName(null);
                        }}
                        onSelectDistrict={(district) => {
                            setFilter(f => ({ ...f, districts: district }));
                            setListName(null);
                        }}
                        onSelectCity={(city, country) => {
                            setFilter(f => ({ ...f, countries: country || f.countries || '', cities: city }));
                            setKm(0);
                            setListName(null);
                        }}
                        onResetGeo={() => {
                            setContinent('');
                            setFilter({});
                            setKm(0);
                            setQ('');
                            setOnlyCheck(false);
                            setListName(null);
                        }}
                    />

                    <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-4">
                        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 [&>label]:min-w-0">
                            {FILTER_KEYS.map(({ key }) => (
                                <label key={key}>
                                    <span className="block text-xs font-bold text-gray-600 mb-1">{LABELS[key]}</span>
                                    <select className={select} value={filter[key] || ''} onChange={e => set(key, e.target.value)}>
                                        <option value="">Todos</option>
                                        {options[key].map(o => <option key={o} value={o}>{key === 'types' ? CLUB_TYPES[o] : o}</option>)}
                                    </select>
                                </label>
                            ))}
                            <label>
                                <span className="block text-xs font-bold text-gray-600 mb-1">Alrededores</span>
                                <select className={select} value={km} disabled={!filter.cities} title={filter.cities ? undefined : 'Elige primero una ciudad'} onChange={e => { setKm(Number(e.target.value)); setListName(null); }}>
                                    <option value={0}>{filter.cities ? 'Sólo la ciudad' : 'Elige una ciudad'}</option>
                                    {KMS.map(k => <option key={k} value={k}>A {k} km</option>)}
                                </select>
                            </label>
                            <label>
                                <span className="block text-xs font-bold text-gray-600 mb-1">Buscar</span>
                                <span className="relative block"><Search className="absolute left-2.5 top-2.5 w-4 h-4 text-gray-400" /><input className={`${select} pl-8`} value={q} onChange={e => setQ(e.target.value)} placeholder="Nombre o número" /></span>
                            </label>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                            <p className="text-sm font-bold text-gray-900 mr-auto">{plural(shown.length, 'club', 'clubes')}
                                {(continent || !isEmptyFilter(rule) || q || onlyCheck) && <button type="button" className="ml-3 font-bold text-rotary-blue" onClick={() => { setContinent(''); setFilter({}); setKm(0); setQ(''); setOnlyCheck(false); setListName(null); }}>Quitar filtros</button>}</p>
                            {related.size > 0 && <button type="button" className={secondary} onClick={() => add([...related.keys()].map(u => myRotaryUrl(u) || ''))} title={[...related.values()].join(', ')}><Plus className="w-4 h-4" /> Agregar {plural(related.size, 'club relacionado', 'clubes relacionados')}</button>}
                            <button type="button" className={secondary} disabled={!linkable.length} onClick={() => showPanel({ kind: 'update', cards: linkable, n: Date.now() })}><RefreshCw className="w-4 h-4" /> Actualizar {plural(linkable.length, 'club', 'clubes')}</button>
                            <button type="button" className={secondary} disabled={isEmptyFilter(rule) || !shown.length} title={isEmptyFilter(rule) ? 'Elige al menos un filtro' : undefined} onClick={() => setListName(`Clubes · ${describeFilter(rule)}`)}><ListPlus className="w-4 h-4" /> Crear lista</button>
                        </div>
                        {listName !== null && (
                            <div className="border-t border-gray-100 pt-4 space-y-3">
                                <label className="block"><span className="block text-xs font-bold text-gray-600 mb-1">Nombre de la lista</span><input className={select} value={listName} onChange={e => setListName(e.target.value)} /></label>
                                <p className="text-sm text-gray-600">Regla: {describeFilter(rule)}. Los clubes que agregues después y la cumplan entran solos.
                                    {(q || onlyCheck) ? ' La búsqueda no forma parte de la regla.' : ` Hoy entran ${inList}.`}</p>
                                <div className="flex gap-2">
                                    <button type="button" onClick={createList} disabled={saving || !listName.trim()} className="inline-flex items-center gap-2 bg-rotary-blue text-white px-5 py-2 rounded-lg font-bold text-sm disabled:opacity-50">{saving && <Loader2 className="w-4 h-4 animate-spin" />} Crear lista</button>
                                    <button type="button" onClick={() => setListName(null)} className="px-4 py-2 font-bold text-sm text-gray-600">Cancelar</button>
                                </div>
                            </div>
                        )}
                    </div>

                    {opened && <ClubDetail key={opened.id} api={api} card={opened} known={known} onClose={() => setOpenId(null)} onChanged={load} onAdd={add}
                        onUpdate={images => showPanel({ kind: 'update', cards: [opened], images, n: Date.now() })} />}

                    <ul className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
                        {shown.map(c => (
                            <li key={c.id}>
                                <button type="button" aria-expanded={openId === c.id} onClick={() => setOpenId(openId === c.id ? null : c.id)}
                                    className={`w-full text-left px-4 py-3 grid grid-cols-1 md:grid-cols-[2fr_2fr_1fr_2fr_auto] gap-x-4 gap-y-0.5 items-center text-sm hover:bg-gray-50 ${openId === c.id ? 'bg-sky-50' : ''}`}>
                                    <span><span className="font-bold text-gray-900">{c.data.name}</span><span className="block text-xs text-gray-500">{CLUB_TYPES[c.data.type]}{c.data.clubNumber ? ` · Nº ${c.data.clubNumber}` : ''}{c.data.status === 'terminated' ? ' · Dado de baja' : ''}</span></span>
                                    <span className="text-gray-700">{[c.data.city, c.data.state, c.data.country].filter(Boolean).join(', ')}</span>
                                    <span className="text-gray-700">Distrito {c.data.district}</span>
                                    <span className="text-gray-700 min-w-0"><span className="block truncate">{c.data.email}</span><span className="block text-xs text-gray-500">{c.data.phone}</span></span>
                                    <span className={`text-xs font-bold ${c.needsCheck ? 'text-amber-800' : 'text-gray-500'}`}>{c.needsCheck ? 'Por verificar' : `Al día ${c.verifiedPeriod}`}</span>
                                </button>
                            </li>
                        ))}
                        {!shown.length && <li className="p-6 text-center text-sm text-gray-600">Ningún club cumple estos filtros.</li>}
                    </ul>
                </>
            ))}
        </div>
    );
}
