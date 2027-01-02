// ════════════════════════════════════════════════════════════════════
// Importador y Extractor de Enlaces de Clubes de My Rotary
// Comunicaciones y CRM → Directorio CRM → Clubes
//
// Modalidad A: pegar URL de resultados de https://my.rotary.org/es/domui/club-search
// Modalidad B: búsqueda estructurada por país, ciudad, radio y filtros
// Historial: consultas guardadas, reapertura y comparación de cambios
// ════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle, Bookmark, Check, CheckCircle2, Clock, Copy, Download, ExternalLink, FileSpreadsheet,
    Globe, History, Layers, Link2, Loader2, MapPin, Play, PlusCircle, RefreshCw, RotateCcw, Search, Square, Trash2, Upload, X,
} from 'lucide-react';
import { getCountries } from 'libphonenumber-js';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { CLUB_TYPES, plain } from '../../../../../server/lib/rotaryClubCardSpec.js';
import {
    DEFAULT_PAGE_SIZE,
    MY_ROTARY_CLUB_TYPES,
    MY_ROTARY_LANGUAGES,
    MY_ROTARY_MEETING_FORMATS,
    MY_ROTARY_WEEKDAYS,
    deduplicateSearchResults,
    formatLinksForCopy,
    parseMultiCityInput,
    parseMyRotarySearchUrl,
} from '../../../../../server/lib/myRotarySearchSpec.js';
import type { MyRotarySearchCriteria, MyRotarySearchItem, SearchRunDiff } from '../../../../../server/lib/myRotarySearchSpec.js';
import { plural } from './clubsApi';
import type { ClubsApi, LocationSuggestion, SearchHistoryRun } from './clubsApi';

const ALL_COUNTRIES: Array<{ code: string; name: string }> = (() => {
    try {
        const display = new Intl.DisplayNames(['es'], { type: 'region' });
        return getCountries()
            .map(code => ({ code, name: display.of(code) || code }))
            .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    } catch {
        return [];
    }
})();
const ALL_COUNTRY_NAMES = ALL_COUNTRIES.map(c => c.name);

const DISTANCE_PRESETS: Array<{ mode: 'auto' | 'fixed'; km?: number; label: string; title: string }> = [
    { mode: 'auto', label: 'Ciudad (auto)', title: 'Ajusta el radio automáticamente al tamaño real de la ciudad' },
    { mode: 'fixed', km: 25, label: '25 km', title: 'Área metropolitana estándar (igual a My Rotary)' },
    { mode: 'fixed', km: 50, label: '50 km', title: 'Ciudad y municipios cercanos' },
    { mode: 'fixed', km: 100, label: '100 km', title: 'Cobertura regional amplia' },
    { mode: 'fixed', km: 200, label: '200 km', title: 'Cobertura zonal / distrital amplia' },
];

type TabMode = 'url' | 'form' | 'multi' | 'history';

interface CityRunStatus {
    city: string;
    status: 'pending' | 'running' | 'done' | 'error';
    found: number;
    pages: number;
    error?: string;
}

interface Props {
    api: ClubsApi;
    onClose: () => void;
    onSaved: () => void;
    onReviewLinks: (links: string[]) => void;
    onSendToAddClubs: (links: string[]) => void;
}

interface ProgressState {
    running: boolean;
    stopped: boolean;
    pagesExpected: number;
    pagesProcessed: number;
    currentPage: number;
    totalExpected: number;
    rawFound: number;
    uniqueLinks: number;
    duplicatesRemoved: number;
    failedPages: Array<{ page: number; error: string }>;
    status: 'idle' | 'running' | 'completed' | 'partial' | 'failed';
}

const EMPTY_PROGRESS: ProgressState = {
    running: false, stopped: false, pagesExpected: 0, pagesProcessed: 0, currentPage: 0,
    totalExpected: 0, rawFound: 0, uniqueLinks: 0, duplicatesRemoved: 0, failedPages: [], status: 'idle',
};

const inputCls = 'w-full px-3 py-2 rounded-lg border border-gray-300 text-sm bg-white focus:ring-2 focus:ring-rotary-blue outline-none';
const btnSec = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-bold text-xs border border-gray-300 text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50';
const btnPri = 'inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-bold text-xs bg-rotary-blue text-white hover:bg-sky-800 disabled:opacity-50';

const itemKey = (i: MyRotarySearchItem) => i.uuid || i.url || `${i.name}|${i.city}|${i.pageFound}`;

const typeLabel = (i: MyRotarySearchItem) => CLUB_TYPES[i.clubType] || i.clubTypeLabel || 'Otro';

const statusMeta = (s?: MyRotarySearchItem['crmStatus']) => {
    if (s === 'existing') return { label: 'Ya en CRM', cls: 'bg-gray-100 text-gray-700 border-gray-200' };
    if (s === 'existing_no_url') return { label: 'En CRM sin URL', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    if (s === 'possible_match') return { label: 'Posible coincidencia', cls: 'bg-purple-50 text-purple-800 border-purple-200' };
    return { label: 'Nuevo', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
};

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export default function MyRotaryImporter({ api, onClose, onSaved, onReviewLinks, onSendToAddClubs }: Props) {
    const [tab, setTab] = useState<TabMode>('url');

    // Modalidad A — URL
    const [searchUrlInput, setSearchUrlInput] = useState('');

    // Modalidad B — Formulario (Ciudad primero, País con detección automática o lista completa)
    const [form, setForm] = useState({
        country: '',
        city: '',
        distance: '25',
        distanceUnit: 'km' as 'km' | 'mi',
        distanceMode: 'fixed' as 'auto' | 'fixed',
        clubType: '',
        clubName: '',
        meetingDay: '',
        meetingFormat: '',
        meetingLanguage: '',
    });
    const [selectedPlace, setSelectedPlace] = useState<LocationSuggestion | null>(null);
    const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
    const [suggestLoading, setSuggestLoading] = useState(false);
    const [showSuggestions, setShowSuggestions] = useState(false);

    // Modalidad C — Múltiples ciudades de un país
    const [multiCountry, setMultiCountry] = useState('');
    const [multiCitiesText, setMultiCitiesText] = useState('');
    const [multiDistance, setMultiDistance] = useState('25');
    const [multiDistanceUnit, setMultiDistanceUnit] = useState<'km' | 'mi'>('km');
    const [multiDistanceMode, setMultiDistanceMode] = useState<'auto' | 'fixed'>('fixed');
    const [multiClubType, setMultiClubType] = useState('');
    const [multiLanguage, setMultiLanguage] = useState('');
    const [multiCityRuns, setMultiCityRuns] = useState<CityRunStatus[]>([]);
    const [multiActiveLabel, setMultiActiveLabel] = useState('');

    // Estado de consulta y resultados
    const [criteria, setCriteria] = useState<MyRotarySearchCriteria | null>(null);
    const [rawCollected, setRawCollected] = useState<MyRotarySearchItem[]>([]);
    const [results, setResults] = useState<MyRotarySearchItem[]>([]);
    const [progress, setProgress] = useState<ProgressState>(EMPTY_PROGRESS);
    const [comparison, setComparison] = useState<(SearchRunDiff & { previousRunId: string; previousDate: string }) | null>(null);
    const [runError, setRunError] = useState('');
    const [currentRunId, setCurrentRunId] = useState<string | null>(null);
    const [saveLabel, setSaveLabel] = useState('');
    const [isSavedList, setIsSavedList] = useState(false);
    const [savingList, setSavingList] = useState(false);

    // Selección y filtros de tabla
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [statusFilter, setStatusFilter] = useState<'all' | 'new' | 'existing' | 'existing_no_url'>('all');
    const [onlyTargetCity, setOnlyTargetCity] = useState(false);
    const [typeFilter, setTypeFilter] = useState('');
    const [tableQuery, setTableQuery] = useState('');
    const [copiedKey, setCopiedKey] = useState<string | null>(null);

    // Importación al CRM
    const [importing, setImporting] = useState('');
    const [importStats, setImportStats] = useState<{ added: number; linked: number; skipped: number; failed: number } | null>(null);

    // Historial
    const [history, setHistory] = useState<SearchHistoryRun[]>([]);
    const [historyLoading, setHistoryLoading] = useState(false);

    const stopRef = useRef(false);
    const aliveRef = useRef(true);

    useEffect(() => {
        aliveRef.current = true;
        return () => { aliveRef.current = false; stopRef.current = true; };
    }, []);

    const loadHistory = useCallback(async () => {
        setHistoryLoading(true);
        try {
            const res = await api.listSearchHistory();
            if (aliveRef.current) setHistory(res.runs || []);
        } catch (e) {
            if (aliveRef.current) toast.error((e as Error).message);
        } finally {
            if (aliveRef.current) setHistoryLoading(false);
        }
    }, [api]);

    useEffect(() => {
        if (tab === 'history') loadHistory();
    }, [tab, loadHistory]);

    // Autocompletado debounced de ciudades (rellena país y coordenadas al seleccionar)
    useEffect(() => {
        const q = form.city.trim();
        if (tab !== 'form' || q.length < 2 || (selectedPlace && plain(selectedPlace.city) === plain(q))) {
            setSuggestions([]);
            return;
        }
        let cancelled = false;
        const t = setTimeout(async () => {
            setSuggestLoading(true);
            try {
                const res = await api.suggestLocations(q, form.country);
                if (!cancelled) {
                    setSuggestions(res.locations || []);
                    setShowSuggestions((res.locations || []).length > 0);
                }
            } catch {
                if (!cancelled) setSuggestions([]);
            } finally {
                if (!cancelled) setSuggestLoading(false);
            }
        }, 320);
        return () => { cancelled = true; clearTimeout(t); };
    }, [api, form.city, form.country, tab, selectedPlace]);

    const pickSuggestion = (place: LocationSuggestion) => {
        const matchedCountry = ALL_COUNTRIES.find(c => c.code === place.countryCode)?.name || place.country;
        setSelectedPlace(place);
        setShowSuggestions(false);
        setSuggestions([]);
        setForm(f => ({
            ...f,
            city: place.city || f.city,
            country: matchedCountry || f.country,
            distance: f.distanceMode === 'auto' ? String(place.suggestedRadiusKm) : f.distance,
        }));
    };

    const urlPreview = useMemo(() => {
        if (!searchUrlInput.trim()) return null;
        return parseMyRotarySearchUrl(searchUrlInput);
    }, [searchUrlInput]);

    const parsedMulti = useMemo(
        () => parseMultiCityInput(multiCitiesText, ALL_COUNTRY_NAMES),
        [multiCitiesText],
    );

    useEffect(() => {
        if (parsedMulti.detectedCountry && !multiCountry) {
            setMultiCountry(parsedMulti.detectedCountry);
        }
    }, [parsedMulti.detectedCountry, multiCountry]);

    const removeCityFromMulti = (cityToRemove: string) => {
        const remaining = parsedMulti.cities.filter(c => plain(c) !== plain(cityToRemove));
        setMultiCitiesText(remaining.join('\n'));
    };

    const finalizeAndSave = useCallback(async (
        activeCriteria: MyRotarySearchCriteria,
        collected: MyRotarySearchItem[],
        prog: ProgressState,
        compareWithRunId?: string | null,
    ) => {
        const matched = await api.matchSearch(collected, compareWithRunId);
        if (!aliveRef.current) return;

        setResults(matched.items);
        setComparison(matched.comparison);
        setSelected(new Set(matched.items.map(itemKey)));
        setProgress(p => ({
            ...p,
            running: false,
            uniqueLinks: matched.uniqueLinks,
            duplicatesRemoved: matched.duplicatesRemoved,
        }));

        const status = prog.failedPages.length > 0 || (prog.pagesExpected > 0 && prog.pagesProcessed < prog.pagesExpected)
            ? (prog.pagesProcessed === 0 ? 'failed' : 'partial')
            : 'completed';

        const defaultLabel = [activeCriteria.city || activeCriteria.meetingLocation, activeCriteria.country].filter(Boolean).join(', ')
            + (activeCriteria.radiusKm > 0 ? ` (${Math.round(activeCriteria.radiusKm)} km)` : '');
        setSaveLabel(defaultLabel || 'Búsqueda My Rotary');
        setIsSavedList(false);

        try {
            const savedRes = await api.saveSearchHistory({
                label: defaultLabel || 'Búsqueda My Rotary',
                saved: false,
                mode: activeCriteria.mode,
                city: activeCriteria.city || activeCriteria.meetingLocation,
                country: activeCriteria.country,
                radiusKm: activeCriteria.radiusKm,
                distanceUnit: activeCriteria.distanceUnit,
                filters: {
                    clubName: activeCriteria.clubName,
                    meetingLocation: activeCriteria.meetingLocation,
                    latitude: activeCriteria.latitude,
                    longitude: activeCriteria.longitude,
                    distance: activeCriteria.distance,
                    clubType: activeCriteria.clubType,
                    meetingDay: activeCriteria.meetingDay,
                    meetingFormat: activeCriteria.meetingFormat,
                    meetingLanguage: activeCriteria.meetingLanguage,
                },
                searchUrl: activeCriteria.searchUrl,
                status,
                pagesExpected: prog.pagesExpected,
                pagesProcessed: prog.pagesProcessed,
                failedPages: prog.failedPages,
                totalResults: prog.totalExpected || matched.items.length,
                duplicatesRemoved: matched.duplicatesRemoved,
                newClubsCount: matched.newCount,
                existingClubsCount: matched.existingCount,
                items: matched.items,
            });
            if (aliveRef.current && savedRes?.run?.id) setCurrentRunId(savedRes.run.id);
        } catch {
            // El guardado en historial no bloquea el uso de los resultados extraídos.
        }
    }, [api]);

    const handleSaveList = async () => {
        const toSave = onlyTargetCity ? filteredResults : results;
        if (!toSave.length) return;
        const label = saveLabel.trim() || [criteria?.city, criteria?.country].filter(Boolean).join(', ') || 'Listado My Rotary';
        setSavingList(true);
        try {
            if (currentRunId && !onlyTargetCity) {
                await api.updateSearchHistory(currentRunId, { label, saved: true });
            } else if (criteria) {
                const res = await api.saveSearchHistory({
                    label,
                    saved: true,
                    mode: criteria.mode,
                    city: criteria.city || criteria.meetingLocation,
                    country: criteria.country,
                    radiusKm: criteria.radiusKm,
                    distanceUnit: criteria.distanceUnit,
                    filters: { ...criteria, onlyTargetCity },
                    searchUrl: criteria.searchUrl,
                    status: progress.status === 'partial' ? 'partial' : 'completed',
                    pagesExpected: progress.pagesExpected,
                    pagesProcessed: progress.pagesProcessed,
                    failedPages: progress.failedPages,
                    totalResults: toSave.length,
                    duplicatesRemoved: progress.duplicatesRemoved,
                    newClubsCount: toSave.filter(r => r.crmStatus === 'new').length,
                    existingClubsCount: toSave.filter(r => r.crmStatus !== 'new').length,
                    items: toSave,
                });
                if (res?.run?.id) setCurrentRunId(res.run.id);
            }
            setIsSavedList(true);
            toast.success(`Listado «${label}» (${plural(toSave.filter(i => i.url).length, 'enlace', 'enlaces')}) guardado. Ya aparece como etiqueta en «Agregar clubes».`);
        } catch (err) {
            toast.error((err as Error).message);
        } finally {
            setSavingList(false);
        }
    };

    const runExtraction = useCallback(async (
        prepared: MyRotarySearchCriteria,
        opts: { compareWithRunId?: string | null; startPage?: number; existingRaw?: MyRotarySearchItem[]; existingFailed?: Array<{ page: number; error: string }>; pagesProcessedSoFar?: number; pagesExpectedSoFar?: number; totalExpectedSoFar?: number } = {},
    ) => {
        stopRef.current = false;
        setRunError('');
        setImportStats(null);
        setCriteria(prepared);

        const startPage = opts.startPage || 1;
        const collected: MyRotarySearchItem[] = opts.existingRaw ? [...opts.existingRaw] : [];
        const failedPages: Array<{ page: number; error: string }> = opts.existingFailed ? [...opts.existingFailed] : [];
        let pagesProcessed = opts.pagesProcessedSoFar || 0;
        let pagesExpected = opts.pagesExpectedSoFar || 0;
        let totalExpected = opts.totalExpectedSoFar || 0;

        if (startPage === 1) {
            setResults([]);
            setComparison(null);
            setSelected(new Set());
        }

        const updateProgress = (currentPage: number, running: boolean, status: ProgressState['status']) => {
            const { items: uniq, duplicatesRemoved } = deduplicateSearchResults(collected);
            const next: ProgressState = {
                running,
                stopped: stopRef.current,
                pagesExpected,
                pagesProcessed,
                currentPage,
                totalExpected,
                rawFound: collected.length,
                uniqueLinks: uniq.filter(i => i.url).length,
                duplicatesRemoved,
                failedPages: [...failedPages],
                status,
            };
            if (aliveRef.current) setProgress(next);
            return next;
        };

        updateProgress(startPage, true, 'running');

        // Página inicial (si startPage === 1) descubre totalCount y totalPages
        let loopStart = startPage;
        if (startPage === 1) {
            try {
                const first = await api.fetchSearchPage(prepared, 1, DEFAULT_PAGE_SIZE);
                totalExpected = first.totalCount;
                pagesExpected = first.totalPages;
                pagesProcessed = 1;
                collected.push(...first.items);
                if (aliveRef.current) setRawCollected([...collected]);
                updateProgress(1, pagesExpected > 1, pagesExpected > 1 ? 'running' : 'completed');
                loopStart = 2;
            } catch (err) {
                const msg = (err as Error).message || 'Error al consultar la página 1.';
                failedPages.push({ page: 1, error: msg });
                setRunError(msg);
                updateProgress(1, false, 'failed');
                return;
            }
        }

        for (let p = loopStart; p <= pagesExpected; p += 1) {
            if (!aliveRef.current || stopRef.current) break;
            updateProgress(p, true, 'running');
            await sleep(220);
            if (!aliveRef.current || stopRef.current) break;

            try {
                const res = await api.fetchSearchPage(prepared, p, DEFAULT_PAGE_SIZE);
                pagesProcessed += 1;
                collected.push(...res.items);
                if (aliveRef.current) setRawCollected([...collected]);
                updateProgress(p, p < pagesExpected, 'running');
            } catch (err) {
                failedPages.push({ page: p, error: (err as Error).message || `Error en la página ${p}` });
                updateProgress(p, p < pagesExpected, 'running');
            }
        }

        const finalStatus: ProgressState['status'] =
            failedPages.length > 0 || (pagesExpected > 0 && pagesProcessed < pagesExpected)
                ? (pagesProcessed === 0 ? 'failed' : 'partial')
                : 'completed';

        const finalProg = updateProgress(pagesExpected || startPage, false, finalStatus);
        if (aliveRef.current) {
            setRawCollected([...collected]);
            await finalizeAndSave(prepared, collected, finalProg, opts.compareWithRunId);
        }
    }, [api, finalizeAndSave]);

    const handleStartUrlSearch = async () => {
        setRunError('');
        setProgress({ ...EMPTY_PROGRESS, running: true, status: 'running' });
        try {
            const { criteria: prepared } = await api.prepareSearch({ mode: 'url', url: searchUrlInput.trim() });
            await runExtraction(prepared);
        } catch (err) {
            setRunError((err as Error).message);
            setProgress({ ...EMPTY_PROGRESS, status: 'failed' });
        }
    };

    const handleStartFormSearch = async () => {
        setRunError('');
        setOnlyTargetCity(false);
        setShowSuggestions(false);
        setProgress({ ...EMPTY_PROGRESS, running: true, status: 'running' });
        try {
            const { criteria: prepared } = await api.prepareSearch({
                mode: 'form',
                ...form,
                distance: Number(form.distance) || 25,
                latitude: selectedPlace?.latitude ?? null,
                longitude: selectedPlace?.longitude ?? null,
                suggestedRadiusKm: selectedPlace?.suggestedRadiusKm ?? null,
            });
            // Si el país venía vacío ("Detectar automáticamente"), reflejar el país detectado en el formulario.
            if (!form.country && prepared.country) {
                const matchedCountry = ALL_COUNTRIES.find(c => plain(c.name) === plain(prepared.country))?.name || prepared.country;
                setForm(f => ({ ...f, country: matchedCountry }));
            }
            await runExtraction(prepared);
        } catch (err) {
            setRunError((err as Error).message);
            setProgress({ ...EMPTY_PROGRESS, status: 'failed' });
        }
    };

    const runMultiCityBatch = async (
        citiesToRun: string[],
        opts: { existingRaw?: MyRotarySearchItem[]; existingRuns?: CityRunStatus[] } = {},
    ) => {
        if (!citiesToRun.length) return;
        stopRef.current = false;
        setRunError('');
        setImportStats(null);
        setOnlyTargetCity(false);
        setComparison(null);

        const countryLabel = multiCountry.trim() || parsedMulti.detectedCountry || '';
        const collected: MyRotarySearchItem[] = opts.existingRaw ? [...opts.existingRaw] : [];
        const failedPages: Array<{ page: number; error: string }> = [];
        let cityRuns: CityRunStatus[] = opts.existingRuns
            ? opts.existingRuns.map(r => (citiesToRun.includes(r.city) ? { ...r, status: 'pending', error: undefined } : r))
            : citiesToRun.map(city => ({ city, status: 'pending', found: 0, pages: 0 }));

        if (!opts.existingRaw) {
            setResults([]);
            setSelected(new Set());
        }
        setMultiCityRuns(cityRuns);

        let totalPagesExpected = 0;
        let totalPagesProcessed = 0;
        let totalRawExpected = 0;

        const syncBatchProgress = (running: boolean, status: ProgressState['status'], currentIdx: number) => {
            const { items: uniq, duplicatesRemoved } = deduplicateSearchResults(collected);
            const next: ProgressState = {
                running,
                stopped: stopRef.current,
                pagesExpected: totalPagesExpected || citiesToRun.length,
                pagesProcessed: totalPagesProcessed,
                currentPage: currentIdx,
                totalExpected: totalRawExpected || collected.length,
                rawFound: collected.length,
                uniqueLinks: uniq.filter(i => i.url).length,
                duplicatesRemoved,
                failedPages: [...failedPages],
                status,
            };
            if (aliveRef.current) setProgress(next);
            return next;
        };

        syncBatchProgress(true, 'running', 1);

        for (let idx = 0; idx < citiesToRun.length; idx += 1) {
            if (!aliveRef.current || stopRef.current) break;
            const city = citiesToRun[idx];
            cityRuns = cityRuns.map(r => (r.city === city ? { ...r, status: 'running', error: undefined } : r));
            if (aliveRef.current) {
                setMultiCityRuns(cityRuns);
                setMultiActiveLabel(`Ciudad ${idx + 1} de ${citiesToRun.length}: ${city}`);
            }

            if (idx > 0) await sleep(350);
            if (!aliveRef.current || stopRef.current) break;

            try {
                const { criteria: prepared } = await api.prepareSearch({
                    mode: 'form',
                    country: countryLabel,
                    city,
                    distance: Number(multiDistance) || 25,
                    distanceUnit: multiDistanceUnit,
                    distanceMode: multiDistanceMode,
                    clubType: multiClubType,
                    meetingLanguage: multiLanguage,
                });

                const first = await api.fetchSearchPage(prepared, 1, DEFAULT_PAGE_SIZE);
                const pages = first.totalPages || (first.items.length ? 1 : 0);
                totalPagesExpected += Math.max(1, pages);
                totalPagesProcessed += 1;
                totalRawExpected += first.totalCount;
                collected.push(...first.items);

                let cityFound = first.items.length;
                let cityPagesDone = 1;
                syncBatchProgress(true, 'running', totalPagesProcessed);

                for (let p = 2; p <= pages; p += 1) {
                    if (!aliveRef.current || stopRef.current) break;
                    if (aliveRef.current) setMultiActiveLabel(`Ciudad ${idx + 1} de ${citiesToRun.length}: ${city} · Pág. ${p} de ${pages}`);
                    await sleep(220);
                    if (!aliveRef.current || stopRef.current) break;
                    try {
                        const pageRes = await api.fetchSearchPage(prepared, p, DEFAULT_PAGE_SIZE);
                        totalPagesProcessed += 1;
                        cityPagesDone += 1;
                        cityFound += pageRes.items.length;
                        collected.push(...pageRes.items);
                        syncBatchProgress(true, 'running', totalPagesProcessed);
                    } catch (err) {
                        failedPages.push({ page: p, error: `${city} (pág. ${p}): ${(err as Error).message}` });
                    }
                }

                cityRuns = cityRuns.map(r => (r.city === city ? { ...r, status: 'done', found: cityFound, pages: cityPagesDone } : r));
                if (aliveRef.current) {
                    setMultiCityRuns(cityRuns);
                    setRawCollected([...collected]);
                }
            } catch (err) {
                const msg = (err as Error).message || `Error consultando ${city}`;
                cityRuns = cityRuns.map(r => (r.city === city ? { ...r, status: 'error', error: msg } : r));
                failedPages.push({ page: idx + 1, error: `${city}: ${msg}` });
                if (aliveRef.current) setMultiCityRuns(cityRuns);
            }
        }

        const hasFailedCities = cityRuns.some(r => r.status === 'error');
        const hasPendingCities = cityRuns.some(r => r.status === 'pending' || r.status === 'running');
        const doneCities = cityRuns.filter(r => r.status === 'done').length;
        const finalStatus: ProgressState['status'] =
            doneCities === 0 && (hasFailedCities || failedPages.length > 0)
                ? 'failed'
                : (hasFailedCities || hasPendingCities || failedPages.length > 0)
                    ? 'partial'
                    : 'completed';

        const finalProg = syncBatchProgress(false, finalStatus, totalPagesProcessed);
        if (!aliveRef.current) return;

        setMultiActiveLabel('');
        setRawCollected([...collected]);

        const totalCitiesCount = cityRuns.length;
        const radiusText = multiDistanceMode === 'auto' ? 'auto' : `${multiDistance} ${multiDistanceUnit}`;
        const batchLabel = `${countryLabel || 'Múltiples ciudades'} · ${totalCitiesCount} ${totalCitiesCount === 1 ? 'ciudad' : 'ciudades'} (${radiusText})`;
        const batchCriteria: MyRotarySearchCriteria = {
            mode: 'form',
            searchUrl: '',
            clubName: '',
            meetingLocation: `${countryLabel || 'Múltiples ciudades'} (${cityRuns.map(c => c.city).slice(0, 5).join(', ')}${cityRuns.length > 5 ? '…' : ''})`,
            city: `${totalCitiesCount} ciudades`,
            country: countryLabel,
            latitude: null,
            longitude: null,
            radiusKm: multiDistanceMode === 'auto' ? 0 : (Number(multiDistance) || 25),
            distance: Number(multiDistance) || 25,
            distanceUnit: multiDistanceUnit,
            clubType: multiClubType,
            rotaractType: '',
            meetingDay: '',
            meetingFormat: '',
            meetingLanguage: multiLanguage,
        };
        setCriteria(batchCriteria);

        await finalizeAndSave(batchCriteria, collected, finalProg);
        if (aliveRef.current) setSaveLabel(batchLabel);
    };

    const handleRetryFailedPages = async () => {
        if (!criteria || !progress.failedPages.length) return;
        stopRef.current = false;
        const toRetry = [...progress.failedPages];
        const collected = [...rawCollected];
        const stillFailed: Array<{ page: number; error: string }> = [];
        let processed = progress.pagesProcessed;

        setProgress(p => ({ ...p, running: true, status: 'running' }));

        for (const fp of toRetry) {
            if (!aliveRef.current || stopRef.current) {
                stillFailed.push(fp);
                continue;
            }
            setProgress(p => ({ ...p, currentPage: fp.page }));
            await sleep(250);
            try {
                const res = await api.fetchSearchPage(criteria, fp.page, DEFAULT_PAGE_SIZE);
                processed += 1;
                collected.push(...res.items);
            } catch (err) {
                stillFailed.push({ page: fp.page, error: (err as Error).message || fp.error });
            }
        }

        const { items: uniq, duplicatesRemoved } = deduplicateSearchResults(collected);
        const status: ProgressState['status'] =
            stillFailed.length > 0 || (progress.pagesExpected > 0 && processed < progress.pagesExpected)
                ? 'partial'
                : 'completed';

        const nextProg: ProgressState = {
            ...progress,
            running: false,
            stopped: stopRef.current,
            pagesProcessed: processed,
            rawFound: collected.length,
            uniqueLinks: uniq.filter(i => i.url).length,
            duplicatesRemoved,
            failedPages: stillFailed,
            status,
        };
        setRawCollected(collected);
        setProgress(nextProg);
        await finalizeAndSave(criteria, collected, nextProg);
    };

    const handleResumeFromLast = async () => {
        if (!criteria || progress.pagesProcessed >= progress.pagesExpected) return;
        await runExtraction(criteria, {
            startPage: progress.pagesProcessed + 1,
            existingRaw: rawCollected,
            existingFailed: progress.failedPages,
            pagesProcessedSoFar: progress.pagesProcessed,
            pagesExpectedSoFar: progress.pagesExpected,
            totalExpectedSoFar: progress.totalExpected,
        });
    };

    const handleOpenHistoryRun = async (runId: string) => {
        try {
            const { run } = await api.getSearchHistory(runId);
            const items = run.items || [];
            setResults(items);
            setRawCollected(items);
            setSelected(new Set(items.map(itemKey)));
            setComparison(null);
            setCurrentRunId(run.id);
            setSaveLabel(run.label || [run.city, run.country].filter(Boolean).join(', ') || 'Búsqueda My Rotary');
            setIsSavedList(Boolean(run.saved));
            setProgress({
                running: false,
                stopped: false,
                pagesExpected: run.pagesExpected,
                pagesProcessed: run.pagesProcessed,
                currentPage: run.pagesProcessed,
                totalExpected: run.totalResults,
                rawFound: run.totalResults,
                uniqueLinks: run.uniqueLinks,
                duplicatesRemoved: run.duplicatesRemoved,
                failedPages: run.failedPages || [],
                status: run.status,
            });
            setCriteria({
                mode: run.mode,
                searchUrl: run.searchUrl,
                clubName: String(run.filters?.clubName || ''),
                meetingLocation: String(run.filters?.meetingLocation || [run.city, run.country].filter(Boolean).join(', ')),
                city: run.city,
                country: run.country,
                latitude: typeof run.filters?.latitude === 'number' ? run.filters.latitude : null,
                longitude: typeof run.filters?.longitude === 'number' ? run.filters.longitude : null,
                radiusKm: run.radiusKm,
                distance: Number(run.filters?.distance || run.radiusKm || 25),
                distanceUnit: run.distanceUnit,
                clubType: String(run.filters?.clubType || ''),
                rotaractType: '',
                meetingDay: String(run.filters?.meetingDay || ''),
                meetingFormat: String(run.filters?.meetingFormat || ''),
                meetingLanguage: String(run.filters?.meetingLanguage || ''),
            });
            setTab(run.mode === 'form' ? 'form' : 'url');
            if (run.mode === 'url' && run.searchUrl) setSearchUrlInput(run.searchUrl);
            toast.success('Consulta cargada desde el historial.');
        } catch (err) {
            toast.error((err as Error).message);
        }
    };

    const handleRerunAndCompare = async (run: SearchHistoryRun) => {
        setTab(run.mode === 'form' ? 'form' : 'url');
        setRunError('');
        try {
            const payload = run.mode === 'url' && run.searchUrl
                ? { mode: 'url', url: run.searchUrl }
                : {
                    mode: 'form',
                    country: run.country,
                    city: run.city,
                    distance: Number(run.filters?.distance || run.radiusKm || 25),
                    distanceUnit: run.distanceUnit,
                    clubName: String(run.filters?.clubName || ''),
                    clubType: String(run.filters?.clubType || ''),
                    meetingDay: String(run.filters?.meetingDay || ''),
                    meetingFormat: String(run.filters?.meetingFormat || ''),
                    meetingLanguage: String(run.filters?.meetingLanguage || ''),
                };
            const { criteria: prepared } = await api.prepareSearch(payload);
            await runExtraction(prepared, { compareWithRunId: run.id });
        } catch (err) {
            setRunError((err as Error).message);
            toast.error((err as Error).message);
        }
    };

    // Filtrado de resultados
    const targetCityNorm = plain(criteria?.city || '');
    const exactCityCount = useMemo(
        () => (targetCityNorm ? results.filter(i => plain(i.city) === targetCityNorm).length : 0),
        [results, targetCityNorm],
    );

    const filteredResults = useMemo(() => results.filter(i => {
        if (onlyTargetCity && targetCityNorm && plain(i.city) !== targetCityNorm) return false;
        if (statusFilter === 'new' && i.crmStatus !== 'new') return false;
        if (statusFilter === 'existing' && i.crmStatus !== 'existing') return false;
        if (statusFilter === 'existing_no_url' && i.crmStatus !== 'existing_no_url' && i.crmStatus !== 'possible_match') return false;
        if (typeFilter && i.clubType !== typeFilter) return false;
        if (tableQuery.trim()) {
            const hay = plain([i.name, i.city, i.state, i.country, i.clubNumber, i.district, i.url].join(' '));
            if (!hay.includes(plain(tableQuery))) return false;
        }
        return true;
    }), [results, onlyTargetCity, targetCityNorm, statusFilter, typeFilter, tableQuery]);

    // Los botones de copia/exportación/importación respetan filtros y selección
    const activeTargetItems = useMemo(() => {
        const chosen = filteredResults.filter(i => selected.has(itemKey(i)));
        return chosen.length ? chosen : filteredResults;
    }, [filteredResults, selected]);

    const allFilteredSelected = filteredResults.length > 0 && filteredResults.every(i => selected.has(itemKey(i)));

    const toggleSelectAll = () => {
        setSelected(prev => {
            const next = new Set(prev);
            if (allFilteredSelected) {
                for (const i of filteredResults) next.delete(itemKey(i));
            } else {
                for (const i of filteredResults) next.add(itemKey(i));
            }
            return next;
        });
    };

    const toggleOne = (key: string) => {
        setSelected(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key); else next.add(key);
            return next;
        });
    };

    const copyText = async (text: string, label: string, key = '') => {
        if (!text) { toast.error('No hay enlaces válidos para copiar.'); return; }
        try {
            await navigator.clipboard.writeText(text);
            if (key) {
                setCopiedKey(key);
                setTimeout(() => setCopiedKey(k => (k === key ? null : k)), 1800);
            }
            toast.success(label);
        } catch {
            toast.error('No se pudo copiar al portapapeles.');
        }
    };

    const buildExportRows = () => activeTargetItems.map(i => ({
        Club: i.name,
        Tipo: typeLabel(i),
        'Nº de club': i.clubNumber || '',
        Ciudad: i.city || '',
        'Estado / Departamento': i.state || '',
        País: i.country || '',
        Distrito: i.district ? String(i.district) : '',
        'Enlace My Rotary': i.url || '',
        'ID Ficha': i.uuid || '',
        'Estado CRM': statusMeta(i.crmStatus).label,
        'Página encontrada': i.pageFound,
        'Fecha extracción': i.extractedAt,
        'URL búsqueda': i.searchUrl,
    }));

    const handleExportCsv = () => {
        const rows = buildExportRows();
        if (!rows.length) return;
        const headers = Object.keys(rows[0]);
        const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows.map(r => headers.map(h => esc((r as Record<string, unknown>)[h])).join(','))].join('\n');
        const slug = plain(criteria?.city || criteria?.country || 'my-rotary').replace(/[^a-z0-9]+/g, '-') || 'clubes';
        downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `clubes-my-rotary-${slug}.csv`);
        toast.success(`CSV exportado (${plural(rows.length, 'club', 'clubes')}).`);
    };

    const handleExportExcel = () => {
        const rows = buildExportRows();
        if (!rows.length) return;
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Clubes My Rotary');
        const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const slug = plain(criteria?.city || criteria?.country || 'my-rotary').replace(/[^a-z0-9]+/g, '-') || 'clubes';
        downloadBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `clubes-my-rotary-${slug}.xlsx`);
        toast.success(`Excel exportado (${plural(rows.length, 'club', 'clubes')}).`);
    };

    /**
     * Importa al CRM los clubes seleccionados:
     * - Nuevos → lee ficha oficial y guarda en CRM.
     * - Existentes sin URL → vincula la URL sin sobrescribir campos manuales.
     * - Existentes con URL → omite duplicados (sin sobrescribir ediciones manuales).
     */
    const handleImportToCrm = async () => {
        const list = activeTargetItems.filter(i => i.url && i.uuid);
        if (!list.length) { toast.error('No hay clubes con enlace válido seleccionados.'); return; }

        let added = 0; let linked = 0; let skipped = 0; let failed = 0;
        let consecutiveErrors = 0;
        setImportStats(null);

        for (const [idx, item] of list.entries()) {
            if (!aliveRef.current) break;
            setImporting(`Procesando ${idx + 1} de ${list.length}: ${item.name}…`);

            if (item.crmStatus === 'existing') {
                skipped += 1;
                continue;
            }

            try {
                if (item.crmStatus === 'existing_no_url' && item.matchedCardId && item.uuid) {
                    await api.linkExisting({ cardId: item.matchedCardId, uuid: item.uuid });
                    linked += 1;
                    consecutiveErrors = 0;
                } else if (item.url) {
                    const read = await api.read(item.url);
                    if (read.existing) {
                        if (item.uuid && !item.matchedUrl) {
                            await api.linkExisting({ cardId: read.existing.id, uuid: item.uuid });
                            linked += 1;
                        } else {
                            skipped += 1;
                        }
                    } else {
                        await api.save({ data: read.data, read: read.data, uuid: read.uuid, source: read.source });
                        added += 1;
                    }
                    consecutiveErrors = 0;
                }
            } catch {
                failed += 1;
                consecutiveErrors += 1;
                if (consecutiveErrors >= 4) {
                    toast.error('My Rotary dejó de responder tras varios intentos seguidos. Se detuvo la importación.');
                    break;
                }
            }
        }

        setImporting('');
        setImportStats({ added, linked, skipped, failed });
        if (added > 0 || linked > 0) {
            onSaved();
            // Refrescar estado CRM en la tabla actual
            try {
                const refreshed = await api.matchSearch(results);
                if (aliveRef.current) setResults(refreshed.items);
            } catch { /* no bloquea */ }
            toast.success(`${plural(added, 'club nuevo agregado', 'clubes nuevos agregados')} · ${plural(linked, 'enlace vinculado', 'enlaces vinculados')}${skipped ? ` · ${skipped} omitidos` : ''}`);
        } else if (skipped > 0 && failed === 0) {
            toast.info(`Todos los clubes seleccionados (${skipped}) ya existían en el CRM.`);
        } else if (failed > 0) {
            toast.error(`No se pudieron importar ${plural(failed, 'club', 'clubes')}.`);
        }
    };

    const pct = progress.pagesExpected > 0
        ? Math.min(100, Math.round((progress.pagesProcessed / progress.pagesExpected) * 100))
        : (progress.status === 'completed' ? 100 : 0);

    const newCount = results.filter(r => r.crmStatus === 'new').length;
    const existingCount = results.filter(r => r.crmStatus === 'existing').length;
    const linkableExistingCount = results.filter(r => r.crmStatus === 'existing_no_url' || r.crmStatus === 'possible_match').length;

    return (
        <section aria-label="Importar clubes de My Rotary" className="bg-white border border-gray-200 rounded-xl p-4 sm:p-6 space-y-5 shadow-sm">
            {/* Encabezado */}
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-sky-50 text-rotary-blue flex items-center justify-center shrink-0">
                        <Globe className="w-5 h-5" />
                    </div>
                    <div>
                        <h3 className="text-lg font-bold text-gray-900">Importar clubes de My Rotary</h3>
                        <p className="text-sm text-gray-600">Extrae automáticamente todos los enlaces individuales de clubes del buscador oficial de My Rotary, recorriendo todas las páginas de resultados.</p>
                    </div>
                </div>
                <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1.5 text-gray-500 hover:text-gray-800 rounded-lg hover:bg-gray-100">
                    <X className="w-5 h-5" />
                </button>
            </div>

            {/* Pestañas de modalidad */}
            <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setTab('url')}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-colors ${tab === 'url' ? 'bg-rotary-blue text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                    <Link2 className="w-4 h-4" /> Mediante URL
                </button>
                <button type="button" onClick={() => setTab('form')}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-colors ${tab === 'form' ? 'bg-rotary-blue text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                    <Search className="w-4 h-4" /> Buscar por ciudad
                </button>
                <button type="button" onClick={() => setTab('multi')}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-colors ${tab === 'multi' ? 'bg-rotary-blue text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                    <Layers className="w-4 h-4" /> Múltiples ciudades
                </button>
                <button type="button" onClick={() => setTab('history')}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-colors ${tab === 'history' ? 'bg-rotary-blue text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                    <History className="w-4 h-4" /> Historial de búsquedas
                </button>
                <a href="https://my.rotary.org/es/domui/club-search" target="_blank" rel="noopener noreferrer"
                    className="ml-auto inline-flex items-center gap-1.5 text-xs font-bold text-rotary-blue hover:underline py-2">
                    Abrir buscador de My Rotary <ExternalLink className="w-3.5 h-3.5" />
                </a>
            </div>

            {/* Modalidad A — URL */}
            {tab === 'url' && (
                <div className="space-y-3 bg-gray-50/70 border border-gray-200 rounded-xl p-4">
                    <label className="block">
                        <span className="block text-xs font-bold text-gray-700 mb-1.5">Enlace completo de resultados de My Rotary</span>
                        <textarea
                            rows={2}
                            value={searchUrlInput}
                            onChange={e => setSearchUrlInput(e.target.value)}
                            placeholder="https://my.rotary.org/es/domui/club-search?meetingLocationRange=25&clubName=&distance=25&meetingLocation=Tulu%C3%A1%2C%20Valle%20del%20Cauca%2C%20Colombia&meetingLocationLatitude=..."
                            className={inputCls}
                        />
                    </label>

                    {urlPreview && (
                        urlPreview.ok ? (
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-bold text-emerald-700 inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Filtros detectados:</span>
                                {urlPreview.criteria.meetingLocation && <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700">{urlPreview.criteria.meetingLocation}</span>}
                                {urlPreview.criteria.radiusKm > 0 && <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700">Radio: {urlPreview.criteria.distance} {urlPreview.criteria.distanceUnit}</span>}
                                {urlPreview.criteria.clubName && <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700">Nombre: {urlPreview.criteria.clubName}</span>}
                                {urlPreview.criteria.clubType && <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700">Tipo: {urlPreview.criteria.clubType}</span>}
                                {urlPreview.criteria.meetingDay && <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700">Día: {urlPreview.criteria.meetingDay}</span>}
                                {urlPreview.criteria.meetingFormat && <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700">Formato: {urlPreview.criteria.meetingFormat}</span>}
                                {urlPreview.criteria.meetingLanguage && <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700">Idioma: {urlPreview.criteria.meetingLanguage}</span>}
                            </div>
                        ) : (
                            <p className="text-xs text-amber-800 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {urlPreview.error}</p>
                        )
                    )}

                    <div className="flex flex-wrap items-center gap-3">
                        <button type="button" onClick={handleStartUrlSearch} disabled={progress.running || !urlPreview?.ok}
                            className="inline-flex items-center gap-2 bg-rotary-blue text-white px-5 py-2.5 rounded-lg font-bold text-sm hover:bg-sky-800 disabled:opacity-50">
                            {progress.running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                            Analizar resultados
                        </button>
                        <span className="text-xs text-gray-500">Sólo se aceptan URLs oficiales de <code>my.rotary.org/…/domui/club-search</code>.</span>
                    </div>
                </div>
            )}

            {/* Modalidad B — Búsqueda desde Club Platform */}
            {tab === 'form' && (
                <div className="space-y-4 bg-gray-50/70 border border-gray-200 rounded-xl p-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {/* Ciudad primero, con autocompletado inteligente que detecta el país */}
                        <div className="relative">
                            <label className="block">
                                <span className="block text-xs font-bold text-gray-700 mb-1">Ciudad</span>
                                <div className="relative">
                                    <input
                                        className={`${inputCls} pr-8`}
                                        value={form.city}
                                        onFocus={() => { if (suggestions.length) setShowSuggestions(true); }}
                                        onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                                        onChange={e => {
                                            setForm(f => ({ ...f, city: e.target.value }));
                                            setSelectedPlace(null);
                                        }}
                                        placeholder="Ej. Toronto, Tuluá, Miami…"
                                    />
                                    {suggestLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-400 absolute right-2.5 top-3" />}
                                </div>
                            </label>
                            {showSuggestions && suggestions.length > 0 && (
                                <ul className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-60 overflow-y-auto divide-y divide-gray-100">
                                    {suggestions.map(place => (
                                        <li key={`${place.label}-${place.latitude}`}>
                                            <button
                                                type="button"
                                                onMouseDown={e => { e.preventDefault(); pickSuggestion(place); }}
                                                className="w-full text-left px-3 py-2 hover:bg-sky-50 flex items-start gap-2 text-xs"
                                            >
                                                <MapPin className="w-3.5 h-3.5 text-rotary-blue shrink-0 mt-0.5" />
                                                <span className="min-w-0 flex-1">
                                                    <span className="font-bold text-gray-900 block truncate">{place.label}</span>
                                                    <span className="text-[11px] text-gray-500">Radio sugerido de ciudad: ~{place.suggestedRadiusKm} km</span>
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        {/* País con lista completa + detección automática */}
                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">País</span>
                            <select
                                className={inputCls}
                                value={form.country}
                                onChange={e => {
                                    setForm(f => ({ ...f, country: e.target.value }));
                                    setSelectedPlace(null);
                                }}
                            >
                                <option value="">Detectar automáticamente por ciudad</option>
                                {form.country && !ALL_COUNTRIES.some(c => c.name === form.country) && (
                                    <option value={form.country}>{form.country}</option>
                                )}
                                {ALL_COUNTRIES.map(c => (
                                    <option key={c.code} value={c.name}>{c.name}</option>
                                ))}
                            </select>
                        </label>

                        {/* Radio de distancia con modo automático o manual */}
                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">
                                Radio de distancia {form.distanceMode === 'auto' && <span className="text-rotary-blue font-normal">(auto)</span>}
                            </span>
                            <div className="flex gap-2">
                                <input
                                    type="number"
                                    min={1}
                                    max={500}
                                    disabled={form.distanceMode === 'auto'}
                                    className={`${inputCls} disabled:bg-gray-100 disabled:text-gray-500`}
                                    value={form.distanceMode === 'auto' ? (selectedPlace?.suggestedRadiusKm ?? form.distance) : form.distance}
                                    onChange={e => setForm(f => ({ ...f, distance: e.target.value, distanceMode: 'fixed' }))}
                                />
                                <select
                                    className="px-2.5 py-2 rounded-lg border border-gray-300 text-sm bg-white"
                                    value={form.distanceUnit}
                                    onChange={e => setForm(f => ({ ...f, distanceUnit: e.target.value === 'mi' ? 'mi' : 'km' }))}
                                >
                                    <option value="km">km</option>
                                    <option value="mi">mi</option>
                                </select>
                            </div>
                        </label>

                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">Tipo de club</span>
                            <select className={inputCls} value={form.clubType} onChange={e => setForm(f => ({ ...f, clubType: e.target.value }))}>
                                {MY_ROTARY_CLUB_TYPES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                        </label>
                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">Nombre de club (opcional)</span>
                            <input className={inputCls} value={form.clubName} onChange={e => setForm(f => ({ ...f, clubName: e.target.value }))} placeholder="Buscar por nombre" />
                        </label>
                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">Día de reunión (opcional)</span>
                            <select className={inputCls} value={form.meetingDay} onChange={e => setForm(f => ({ ...f, meetingDay: e.target.value }))}>
                                {MY_ROTARY_WEEKDAYS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                        </label>
                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">Formato de reunión (opcional)</span>
                            <select className={inputCls} value={form.meetingFormat} onChange={e => setForm(f => ({ ...f, meetingFormat: e.target.value }))}>
                                {MY_ROTARY_MEETING_FORMATS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                        </label>
                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">Idioma (opcional)</span>
                            <select className={inputCls} value={form.meetingLanguage} onChange={e => setForm(f => ({ ...f, meetingLanguage: e.target.value }))}>
                                {MY_ROTARY_LANGUAGES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                        </label>
                    </div>

                    {/* Botones rápidos de alcance geográfico */}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-bold text-gray-600 mr-1">Alcance rápido:</span>
                        {DISTANCE_PRESETS.map(p => {
                            const active = p.mode === 'auto'
                                ? form.distanceMode === 'auto'
                                : form.distanceMode === 'fixed' && Number(form.distance) === p.km && form.distanceUnit === 'km';
                            return (
                                <button
                                    key={p.label}
                                    type="button"
                                    title={p.title}
                                    onClick={() => setForm(f => ({
                                        ...f,
                                        distanceMode: p.mode,
                                        distance: p.mode === 'auto' ? String(selectedPlace?.suggestedRadiusKm || 25) : String(p.km),
                                        distanceUnit: 'km',
                                    }))}
                                    className={`px-2.5 py-1 rounded-full font-bold border transition-colors ${
                                        active ? 'bg-rotary-blue text-white border-rotary-blue' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                                    }`}
                                >
                                    {p.label}
                                </button>
                            );
                        })}
                        <span className="text-gray-500 ml-1">Los clubes ya importados en el CRM nunca se duplican aunque dos búsquedas cercanas se crucen.</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <button type="button" onClick={handleStartFormSearch} disabled={progress.running}
                            className="inline-flex items-center gap-2 bg-rotary-blue text-white px-5 py-2.5 rounded-lg font-bold text-sm hover:bg-sky-800 disabled:opacity-50">
                            {progress.running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                            Buscar clubes en My Rotary
                        </button>
                        <p className="text-xs text-gray-500">Consulta el buscador público de My Rotary usando los criterios indicados. Pueden existir ligeras diferencias por geolocalización respecto al mapa interactivo.</p>
                    </div>
                </div>
            )}

            {/* Modalidad C — Múltiples ciudades de un país */}
            {tab === 'multi' && (
                <div className="space-y-4 bg-gray-50/70 border border-gray-200 rounded-xl p-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">País</span>
                            <select
                                className={inputCls}
                                value={multiCountry}
                                onChange={e => setMultiCountry(e.target.value)}
                            >
                                <option value="">Detectar automáticamente (o selecciona país)</option>
                                {multiCountry && !ALL_COUNTRIES.some(c => c.name === multiCountry) && (
                                    <option value={multiCountry}>{multiCountry}</option>
                                )}
                                {ALL_COUNTRIES.map(c => (
                                    <option key={c.code} value={c.name}>{c.name}</option>
                                ))}
                            </select>
                        </label>
                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">
                                Radio por ciudad {multiDistanceMode === 'auto' && <span className="text-rotary-blue font-normal">(auto)</span>}
                            </span>
                            <div className="flex gap-2">
                                <input
                                    type="number"
                                    min={1}
                                    max={500}
                                    disabled={multiDistanceMode === 'auto'}
                                    className={`${inputCls} disabled:bg-gray-100 disabled:text-gray-500`}
                                    value={multiDistance}
                                    onChange={e => { setMultiDistance(e.target.value); setMultiDistanceMode('fixed'); }}
                                />
                                <select
                                    className="px-2.5 py-2 rounded-lg border border-gray-300 text-sm bg-white"
                                    value={multiDistanceUnit}
                                    onChange={e => setMultiDistanceUnit(e.target.value === 'mi' ? 'mi' : 'km')}
                                >
                                    <option value="km">km</option>
                                    <option value="mi">mi</option>
                                </select>
                            </div>
                        </label>
                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">Tipo de club (opcional)</span>
                            <select className={inputCls} value={multiClubType} onChange={e => setMultiClubType(e.target.value)}>
                                {MY_ROTARY_CLUB_TYPES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                        </label>
                        <label>
                            <span className="block text-xs font-bold text-gray-700 mb-1">Idioma (opcional)</span>
                            <select className={inputCls} value={multiLanguage} onChange={e => setMultiLanguage(e.target.value)}>
                                {MY_ROTARY_LANGUAGES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                        </label>
                    </div>

                    <label className="block">
                        <span className="block text-xs font-bold text-gray-700 mb-1">
                            Pega el listado de ciudades (una por línea, con viñetas o separadas por coma)
                        </span>
                        <textarea
                            rows={5}
                            value={multiCitiesText}
                            onChange={e => setMultiCitiesText(e.target.value)}
                            placeholder={'Canadá: 665 clubes\n• Toronto\n• Montreal\n• Vancouver\n• Calgary\n• Ottawa'}
                            className={inputCls}
                        />
                    </label>

                    {/* Alcances rápidos para lote */}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-bold text-gray-600 mr-1">Alcance por ciudad:</span>
                        {DISTANCE_PRESETS.map(p => {
                            const active = p.mode === 'auto'
                                ? multiDistanceMode === 'auto'
                                : multiDistanceMode === 'fixed' && Number(multiDistance) === p.km && multiDistanceUnit === 'km';
                            return (
                                <button
                                    key={p.label}
                                    type="button"
                                    title={p.title}
                                    onClick={() => {
                                        setMultiDistanceMode(p.mode);
                                        if (p.km) setMultiDistance(String(p.km));
                                        setMultiDistanceUnit('km');
                                    }}
                                    className={`px-2.5 py-1 rounded-full font-bold border transition-colors ${
                                        active ? 'bg-rotary-blue text-white border-rotary-blue' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                                    }`}
                                >
                                    {p.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Ciudades detectadas */}
                    {parsedMulti.cities.length > 0 && (
                        <div className="bg-white border border-gray-200 rounded-xl p-3 space-y-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-bold text-emerald-700 inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {plural(parsedMulti.cities.length, 'ciudad detectada', 'ciudades detectadas')}
                                </span>
                                {(multiCountry || parsedMulti.detectedCountry) && (
                                    <span className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-rotary-blue font-bold">
                                        País: {multiCountry || parsedMulti.detectedCountry}
                                    </span>
                                )}
                                <span className="text-gray-500">Todos los clubes se consolidan y deduplican en un solo listado del país.</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {parsedMulti.cities.map(c => (
                                    <span key={c} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gray-100 text-gray-800 text-xs font-medium">
                                        {c}
                                        <button type="button" onClick={() => removeCityFromMulti(c)} aria-label={`Quitar ${c}`} className="text-gray-400 hover:text-red-600">
                                            <X className="w-3 h-3" />
                                        </button>
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            onClick={() => runMultiCityBatch(parsedMulti.cities)}
                            disabled={progress.running || parsedMulti.cities.length === 0}
                            className="inline-flex items-center gap-2 bg-rotary-blue text-white px-5 py-2.5 rounded-lg font-bold text-sm hover:bg-sky-800 disabled:opacity-50"
                        >
                            {progress.running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}
                            {parsedMulti.cities.length
                                ? `Buscar en ${plural(parsedMulti.cities.length, 'ciudad', 'ciudades')}`
                                : 'Buscar en múltiples ciudades'}
                        </button>
                        {!progress.running && multiCityRuns.some(r => r.status === 'error') && (
                            <button
                                type="button"
                                onClick={() => runMultiCityBatch(
                                    multiCityRuns.filter(r => r.status === 'error').map(r => r.city),
                                    { existingRaw: rawCollected, existingRuns: multiCityRuns },
                                )}
                                className={btnSec}
                            >
                                <RotateCcw className="w-3.5 h-3.5" /> Reintentar {plural(multiCityRuns.filter(r => r.status === 'error').length, 'ciudad fallida', 'ciudades fallidas')}
                            </button>
                        )}
                    </div>

                    {/* Estado en vivo por ciudad */}
                    {multiCityRuns.length > 0 && (
                        <div className="border-t border-gray-200 pt-3 space-y-2">
                            {multiActiveLabel && (
                                <p className="text-xs font-bold text-rotary-blue flex items-center gap-1.5">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> {multiActiveLabel}
                                </p>
                            )}
                            <div className="flex flex-wrap gap-1.5">
                                {multiCityRuns.map(r => (
                                    <span
                                        key={r.city}
                                        title={r.error || `${r.found} resultados en ${r.pages} pág.`}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${
                                            r.status === 'done' ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                : r.status === 'running' ? 'bg-sky-50 text-rotary-blue border-sky-300'
                                                    : r.status === 'error' ? 'bg-red-50 text-red-700 border-red-200'
                                                        : 'bg-white text-gray-500 border-gray-200'
                                        }`}
                                    >
                                        {r.status === 'running' && <Loader2 className="w-3 h-3 animate-spin" />}
                                        {r.status === 'done' && <Check className="w-3 h-3" />}
                                        {r.status === 'error' && <AlertTriangle className="w-3 h-3" />}
                                        <span>{r.city}</span>
                                        {r.status === 'done' && <span className="opacity-75">({r.found})</span>}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Historial de búsquedas (Sección 8) */}
            {tab === 'history' && (
                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-gray-800">Consultas guardadas</p>
                        <button type="button" onClick={loadHistory} disabled={historyLoading} className={btnSec}>
                            <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} /> Actualizar
                        </button>
                    </div>
                    {historyLoading ? (
                        <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div>
                    ) : history.length === 0 ? (
                        <p className="text-sm text-gray-500 text-center py-8 border border-dashed border-gray-200 rounded-xl">Aún no hay búsquedas registradas en el historial.</p>
                    ) : (
                        <div className="overflow-x-auto border border-gray-200 rounded-xl">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-gray-50 text-gray-600 uppercase border-b border-gray-200">
                                    <tr>
                                        <th className="px-3 py-2.5">Ubicación / Filtros</th>
                                        <th className="px-3 py-2.5">Fecha</th>
                                        <th className="px-3 py-2.5">Páginas</th>
                                        <th className="px-3 py-2.5">Enlaces únicos</th>
                                        <th className="px-3 py-2.5">Nuevos / CRM</th>
                                        <th className="px-3 py-2.5">Estado</th>
                                        <th className="px-3 py-2.5 text-right">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {history.map(run => (
                                        <tr key={run.id} className="hover:bg-gray-50">
                                            <td className="px-3 py-2.5">
                                                <p className="font-bold text-gray-900 flex items-center gap-1.5">
                                                    {run.saved && <Bookmark className="w-3.5 h-3.5 text-rotary-blue fill-current shrink-0" />}
                                                    <span>{run.label || [run.city, run.country].filter(Boolean).join(', ') || 'Búsqueda por filtros'}</span>
                                                </p>
                                                <p className="text-gray-500">
                                                    {run.radiusKm > 0 ? `Radio ${run.radiusKm} km` : 'Sin radio'} · {run.mode === 'url' ? 'Desde URL' : 'Por ciudad'}{run.saved ? ' · Listado guardado' : ''}
                                                </p>
                                            </td>
                                            <td className="px-3 py-2.5 text-gray-600 whitespace-nowrap">
                                                <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {new Date(run.createdAt).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })}</span>
                                            </td>
                                            <td className="px-3 py-2.5 text-gray-700">{run.pagesProcessed}/{run.pagesExpected || run.pagesProcessed}</td>
                                            <td className="px-3 py-2.5 font-bold text-gray-900">{run.uniqueLinks} <span className="font-normal text-gray-500">({run.totalResults} tot.)</span></td>
                                            <td className="px-3 py-2.5">
                                                <span className="text-emerald-700 font-bold">{run.newClubsCount} nuevos</span> · <span className="text-gray-600">{run.existingClubsCount} en CRM</span>
                                            </td>
                                            <td className="px-3 py-2.5">
                                                <span className={`inline-flex px-2 py-0.5 rounded-full font-bold border ${run.status === 'completed' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : run.status === 'partial' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                                                    {run.status === 'completed' ? 'Completa' : run.status === 'partial' ? 'Parcial' : 'Fallida'}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1.5">
                                                <button type="button" onClick={async () => {
                                                    try {
                                                        const { run: detail } = await api.getSearchHistory(run.id);
                                                        const links = (detail.items || []).map(i => i.url).filter((u): u is string => !!u);
                                                        if (!links.length) { toast.error('Este listado no tiene enlaces.'); return; }
                                                        onSendToAddClubs(links);
                                                    } catch (e) { toast.error((e as Error).message); }
                                                }} className="px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50 font-bold text-emerald-700 hover:bg-emerald-100">Cargar en Agregar clubes</button>
                                                <button type="button" onClick={() => handleOpenHistoryRun(run.id)} className="px-2.5 py-1 rounded border border-gray-300 font-bold text-gray-700 hover:bg-gray-100">Ver</button>
                                                <button type="button" onClick={() => handleRerunAndCompare(run)} className="px-2.5 py-1 rounded border border-sky-200 bg-sky-50 font-bold text-rotary-blue hover:bg-sky-100">Reconsultar y comparar</button>
                                                <button type="button" onClick={async () => { await api.deleteSearchHistory(run.id); loadHistory(); toast.success('Registro eliminado.'); }} aria-label="Eliminar" className="p-1 text-gray-400 hover:text-red-600 align-middle"><Trash2 className="w-3.5 h-3.5" /></button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* Error general */}
            {runError && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{runError}</span>
                </div>
            )}

            {/* Progreso de paginación en vivo (Sección 5) */}
            {tab !== 'history' && progress.status !== 'idle' && (
                <div className="border border-gray-200 rounded-xl p-4 bg-white space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
                            {progress.running ? (
                                <><Loader2 className="w-4 h-4 animate-spin text-rotary-blue" /> Procesando página {progress.currentPage} de {progress.pagesExpected || '…'}</>
                            ) : progress.status === 'completed' ? (
                                <><CheckCircle2 className="w-4 h-4 text-emerald-600" /> Extracción completa</>
                            ) : progress.status === 'partial' ? (
                                <><AlertTriangle className="w-4 h-4 text-amber-600" /> Extracción parcial (faltan páginas por completar)</>
                            ) : (
                                <><AlertTriangle className="w-4 h-4 text-red-600" /> Extracción con errores</>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {progress.running && (
                                <button type="button" onClick={() => { stopRef.current = true; }} className={btnSec}>
                                    <Square className="w-3.5 h-3.5" /> Detener
                                </button>
                            )}
                            {!progress.running && progress.failedPages.length > 0 && (
                                <button type="button" onClick={handleRetryFailedPages} className={btnPri}>
                                    <RotateCcw className="w-3.5 h-3.5" /> Reintentar {plural(progress.failedPages.length, 'página fallida', 'páginas fallidas')}
                                </button>
                            )}
                            {!progress.running && progress.pagesExpected > 0 && progress.pagesProcessed < progress.pagesExpected && (
                                <button type="button" onClick={handleResumeFromLast} className={btnSec}>
                                    <Play className="w-3.5 h-3.5" /> Continuar desde página {progress.pagesProcessed + 1}
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="w-full h-2 rounded-full bg-gray-100 overflow-hidden">
                        <div className={`h-full transition-all duration-300 ${progress.status === 'partial' ? 'bg-amber-500' : progress.status === 'failed' ? 'bg-red-500' : 'bg-rotary-blue'}`} style={{ width: `${pct}%` }} />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                        <div className="bg-gray-50 rounded-lg p-2.5"><span className="block text-gray-500">Páginas detectadas</span><span className="font-bold text-gray-900 text-sm">{progress.pagesExpected}</span></div>
                        <div className="bg-gray-50 rounded-lg p-2.5"><span className="block text-gray-500">Páginas procesadas</span><span className="font-bold text-gray-900 text-sm">{progress.pagesProcessed}</span></div>
                        <div className="bg-gray-50 rounded-lg p-2.5"><span className="block text-gray-500">Clubes encontrados</span><span className="font-bold text-gray-900 text-sm">{progress.totalExpected || progress.rawFound}</span></div>
                        <div className="bg-gray-50 rounded-lg p-2.5"><span className="block text-gray-500">Enlaces únicos</span><span className="font-bold text-rotary-blue text-sm">{progress.uniqueLinks}</span></div>
                        <div className="bg-gray-50 rounded-lg p-2.5"><span className="block text-gray-500">Duplicados omitidos</span><span className="font-bold text-gray-900 text-sm">{progress.duplicatesRemoved}</span></div>
                        <div className="bg-gray-50 rounded-lg p-2.5"><span className="block text-gray-500">Errores de página</span><span className={`font-bold text-sm ${progress.failedPages.length ? 'text-red-700' : 'text-gray-900'}`}>{progress.failedPages.length}</span></div>
                    </div>

                    {progress.failedPages.length > 0 && (
                        <ul className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5 space-y-1">
                            {progress.failedPages.map(fp => <li key={fp.page}>Página {fp.page}: {fp.error}</li>)}
                        </ul>
                    )}
                </div>
            )}

            {/* Comparación contra búsqueda anterior */}
            {comparison && (
                <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 flex flex-wrap items-center gap-3">
                    <span className="font-bold">Comparación contra consulta del {new Date(comparison.previousDate).toLocaleDateString('es-CO')}:</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">+{comparison.addedCount} nuevos en búsqueda</span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">-{comparison.removedCount} ya no aparecen</span>
                    <span className="text-sky-800">{comparison.unchangedCount} sin cambios</span>
                </div>
            )}

            {/* Resultados consolidados (Secciones 6 y 7) */}
            {tab !== 'history' && results.length > 0 && (
                <div className="space-y-3">
                    {/* Guardar listado para autoseleccionar en «Agregar clubes» */}
                    <div className="flex flex-wrap items-center gap-2 bg-sky-50/70 border border-sky-200 rounded-xl p-3">
                        <Bookmark className={`w-4 h-4 shrink-0 ${isSavedList ? 'text-rotary-blue fill-current' : 'text-rotary-blue'}`} />
                        <span className="text-xs font-bold text-gray-800">{tab === 'multi' ? 'Guardar listado por país:' : 'Guardar listado por ciudad:'}</span>
                        <input
                            value={saveLabel}
                            onChange={e => { setSaveLabel(e.target.value); setIsSavedList(false); }}
                            placeholder="Ej. Tuluá, Colombia (25 km)"
                            className="px-3 py-1.5 rounded-lg border border-gray-300 text-xs bg-white w-56 outline-none focus:ring-2 focus:ring-rotary-blue"
                        />
                        <button type="button" disabled={savingList || !saveLabel.trim()} onClick={handleSaveList} className={btnPri}>
                            {savingList ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isSavedList ? <Check className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                            {isSavedList ? 'Listado guardado' : 'Guardar listado'}
                        </button>
                        <button
                            type="button"
                            disabled={!activeTargetItems.some(i => i.url)}
                            onClick={() => onSendToAddClubs(activeTargetItems.map(i => i.url).filter((u): u is string => !!u))}
                            className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-bold text-xs bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                            <PlusCircle className="w-3.5 h-3.5" /> Cargar {plural(activeTargetItems.filter(i => i.url).length, 'enlace', 'enlaces')} en Agregar clubes
                        </button>
                    </div>

                    {/* Filtros de tabla */}
                    <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => setStatusFilter('all')} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${statusFilter === 'all' ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-200'}`}>Todos ({results.length})</button>
                        <button type="button" onClick={() => setStatusFilter('new')} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${statusFilter === 'new' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-emerald-700 border-emerald-200'}`}>Nuevos ({newCount})</button>
                        <button type="button" onClick={() => setStatusFilter('existing')} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${statusFilter === 'existing' ? 'bg-gray-700 text-white border-gray-700' : 'bg-white text-gray-700 border-gray-200'}`}>Ya en CRM ({existingCount})</button>
                        {linkableExistingCount > 0 && (
                            <button type="button" onClick={() => setStatusFilter('existing_no_url')} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${statusFilter === 'existing_no_url' ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-amber-800 border-amber-200'}`}>Por vincular ({linkableExistingCount})</button>
                        )}
                        {criteria?.city && exactCityCount > 0 && exactCityCount < results.length && (
                            <button
                                type="button"
                                onClick={() => { setOnlyTargetCity(v => !v); setIsSavedList(false); }}
                                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold border ${onlyTargetCity ? 'bg-rotary-blue text-white border-rotary-blue' : 'bg-white text-rotary-blue border-sky-200 hover:bg-sky-50'}`}
                                title="Oculta los clubes de municipios vecinos que entraron por el radio de distancia"
                            >
                                <MapPin className="w-3.5 h-3.5" /> Sólo {criteria.city} ({exactCityCount})
                            </button>
                        )}
                        <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white">
                            <option value="">Todos los tipos</option>
                            <option value="rotary">Club Rotario</option>
                            <option value="rotaract">Club Rotaract</option>
                            <option value="satellite">Club satélite</option>
                        </select>
                        <input value={tableQuery} onChange={e => setTableQuery(e.target.value)} placeholder="Filtrar resultados…" className="ml-auto px-3 py-1.5 rounded-lg border border-gray-300 text-xs w-48 outline-none focus:ring-2 focus:ring-rotary-blue" />
                    </div>

                    {/* Barra de acciones masivas */}
                    <div className="flex flex-wrap items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl p-3">
                        <span className="text-xs font-bold text-gray-700 mr-2">
                            {plural(activeTargetItems.length, 'club seleccionado', 'clubes seleccionados')}
                        </span>
                        <button type="button" onClick={() => copyText(formatLinksForCopy(activeTargetItems, { includeNames: false }), `${plural(activeTargetItems.filter(i => i.url).length, 'URL copiada', 'URLs copiadas')} (una por línea)`)} className={btnSec}>
                            <Copy className="w-3.5 h-3.5" /> Copiar URLs
                        </button>
                        <button type="button" onClick={() => copyText(formatLinksForCopy(activeTargetItems, { includeNames: true }), 'Nombres y URLs copiados')} className={btnSec}>
                            <Copy className="w-3.5 h-3.5" /> Copiar Nombre + URL
                        </button>
                        <button type="button" onClick={handleExportCsv} className={btnSec}>
                            <Download className="w-3.5 h-3.5" /> Exportar CSV
                        </button>
                        <button type="button" onClick={handleExportExcel} className={btnSec}>
                            <FileSpreadsheet className="w-3.5 h-3.5" /> Exportar Excel
                        </button>
                        <div className="flex flex-wrap items-center gap-2 ml-auto">
                            <button type="button" disabled={!!importing || !activeTargetItems.some(i => i.url)}
                                onClick={() => onReviewLinks(activeTargetItems.map(i => i.url).filter((u): u is string => !!u))}
                                className={btnSec} title="Abre los enlaces seleccionados en el editor de fichas para revisar o actualizar campos específicos sin sobrescribir cambios manuales">
                                Revisar / actualizar fichas
                            </button>
                            <button type="button" disabled={!!importing || !activeTargetItems.some(i => i.url)} onClick={handleImportToCrm} className={btnPri}>
                                {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                                Importar / vincular al CRM
                            </button>
                        </div>
                    </div>

                    {importing && (
                        <p role="status" className="text-xs font-bold text-rotary-blue flex items-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin" /> {importing}
                        </p>
                    )}

                    {importStats && (
                        <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                            Resultado CRM: <strong>{importStats.added}</strong> nuevos agregados · <strong>{importStats.linked}</strong> enlaces vinculados · <strong>{importStats.skipped}</strong> duplicados omitidos{importStats.failed ? ` · ${importStats.failed} con error` : ''}. Los campos editados manualmente no se sobrescriben.
                        </p>
                    )}

                    {/* Tabla de resultados (Sección 6) */}
                    <div className="overflow-x-auto border border-gray-200 rounded-xl">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-gray-50 text-gray-600 uppercase border-b border-gray-200">
                                <tr>
                                    <th className="px-3 py-2.5 w-9">
                                        <input type="checkbox" aria-label="Seleccionar todos" checked={allFilteredSelected} onChange={toggleSelectAll} className="rounded border-gray-300" />
                                    </th>
                                    <th className="px-3 py-2.5">Club</th>
                                    <th className="px-3 py-2.5">Ciudad</th>
                                    <th className="px-3 py-2.5">País</th>
                                    <th className="px-3 py-2.5">Distrito</th>
                                    <th className="px-3 py-2.5">Tipo</th>
                                    <th className="px-3 py-2.5">Enlace My Rotary</th>
                                    <th className="px-3 py-2.5">Estado</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {filteredResults.map(item => {
                                    const k = itemKey(item);
                                    const st = statusMeta(item.crmStatus);
                                    return (
                                        <tr key={k} className="hover:bg-gray-50">
                                            <td className="px-3 py-2.5">
                                                <input type="checkbox" aria-label={`Seleccionar ${item.name}`} checked={selected.has(k)} onChange={() => toggleOne(k)} className="rounded border-gray-300" />
                                            </td>
                                            <td className="px-3 py-2.5">
                                                <p className="font-bold text-gray-900">{item.name}</p>
                                                <p className="text-[11px] text-gray-500">
                                                    {[item.clubNumber ? `Nº ${item.clubNumber}` : '', `Pág. ${item.pageFound}`].filter(Boolean).join(' · ')}
                                                </p>
                                            </td>
                                            <td className="px-3 py-2.5 text-gray-700">{[item.city, item.state].filter(Boolean).join(', ') || '—'}</td>
                                            <td className="px-3 py-2.5 text-gray-700">{item.country || '—'}</td>
                                            <td className="px-3 py-2.5 text-gray-700">{item.district ? `Distrito ${item.district}` : '—'}</td>
                                            <td className="px-3 py-2.5 text-gray-700">{typeLabel(item)}</td>
                                            <td className="px-3 py-2.5">
                                                {item.url ? (
                                                    <div className="flex items-center gap-1.5">
                                                        <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-rotary-blue hover:underline truncate max-w-[220px]" title={item.url}>
                                                            {item.url}
                                                        </a>
                                                        <button type="button" onClick={() => copyText(item.url || '', 'Enlace copiado', k)} title="Copiar enlace" className="p-1 text-gray-500 hover:text-gray-900 rounded hover:bg-gray-100">
                                                            {copiedKey === k ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                                        </button>
                                                        <a href={item.url} target="_blank" rel="noopener noreferrer" title="Abrir ficha en My Rotary" className="p-1 text-gray-500 hover:text-rotary-blue rounded hover:bg-gray-100">
                                                            <ExternalLink className="w-3.5 h-3.5" />
                                                        </a>
                                                    </div>
                                                ) : (
                                                    <span className="text-gray-400">Sin enlace</span>
                                                )}
                                            </td>
                                            <td className="px-3 py-2.5">
                                                <span className={`inline-flex px-2 py-0.5 rounded-full font-bold border whitespace-nowrap ${st.cls}`}>
                                                    {st.label}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                                {!filteredResults.length && (
                                    <tr><td colSpan={8} className="px-4 py-6 text-center text-gray-500">Ningún resultado coincide con el filtro actual.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {tab !== 'history' && progress.status === 'completed' && results.length === 0 && !progress.running && (
                <p className="text-sm text-gray-600 text-center py-6 border border-dashed border-gray-200 rounded-xl">
                    My Rotary no devolvió clubes para los filtros indicados.
                </p>
            )}
        </section>
    );
}
