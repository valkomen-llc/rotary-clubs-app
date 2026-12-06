/**
 * Sitio web de Club Platform — «Páginas y contenido» (v4.1348.0)
 *
 * El mismo editor por contenedores de la landing de Programas (v4.1281),
 * ampliado a un sitio: páginas con su dirección, lista de contenedores
 * (activar, reordenar, agregar, quitar) y el editor del contenedor elegido
 * con textos, imágenes de la Biblioteca con texto alternativo, íconos de
 * lista cerrada, botones de acción controlada, fondo, espaciado y animación.
 *
 * Todo lo que se toca aquí vive en el borrador EN MEMORIA: se guarda con
 * «Guardar borrador» (arriba) y no llega al público hasta publicar.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, AlertTriangle, Bot, Check, Eye, EyeOff, FilePlus2, Film, Loader2, Plus, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, setPath, type Payload } from './api';
import { Tarjeta, Campo, campo, btnPrimario, btnSecundario, Toggle, ImageField } from '../programas/ui';
import PlatformIcon from '../../platform-site/PlatformIcon';
import { InstitutionalVideoPlayer } from '../../platform-site/InstitutionalVideo';
import MediaPicker from '../content-studio/MediaPicker';
import HeroMediaFields from './HeroMediaFields';
import TalentFields from './TalentFields';
import SolutionFields, { type SolutionFieldParts } from './SolutionFields';
import { uploadMediaFiles, VIDEO_ACCEPT } from '../../../lib/mediaUpload';
import { resolveEventVideo } from '../../../lib/eventVideo';
import { ABOUT_VISUAL_TYPES, ACCENTS, VIDEO_ASPECTS, VIDEO_MODES, ANIMATIONS, BACKGROUNDS, BLOCK_TYPES, BLOCK_TYPE_IDS, BUTTON_ACTIONS, DEFAULT_PROCESS_MOTION, DEFAULT_VISUAL_AT, ICONS, isFigureLabel, LOGO_STRIP, PROCESS_ACCENTS, PROCESS_MOTION_LIMITS, PROCESS_TONES, PROCESS_VISUAL_LABELS, PROCESS_VISUAL_NAMES, PROCESS_VISUAL_SLOTS, PROCESS_VISUALS, processAccentHex, SOLUTION_BLOCK_TYPES, SPACINGS, slugifyPathTyping, type ProcessVisual, type Site, type SiteBlock, type SiteButton, type SitePage } from '../../../lib/platformSiteSpec';

const area = `${campo} min-h-[90px]`;
const move = <T,>(list: T[], i: number, d: -1 | 1): T[] => { const j = i + d; if (j < 0 || j >= list.length) return list; const a = [...list]; [a[i], a[j]] = [a[j], a[i]]; return a; };
const uid = (p: string) => `${p}-${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0')}`;
const EMPTY_BTN: SiteButton = { label: '', icon: '', variant: 'primary', action: { type: 'none', target: '' } };
const EMPTY_IMG = { url: '', alt: '', focalX: 50, focalY: 50 };

const IconSelect = ({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) => (
    <div className="flex items-center gap-2">
        <span className="text-rotary-blue shrink-0"><PlatformIcon id={value} className="w-5 h-5" /></span>
        <select className={campo} value={value || ''} disabled={disabled} onChange={e => onChange(e.target.value)} aria-label="Ícono"><option value="">Sin ícono</option>{ICONS.map(i => <option key={i.id} value={i.id}>{i.label}</option>)}</select>
    </div>
);

export const ButtonEditor = ({ value, onChange, page, pages, label = 'Botón', disabled }: { value: SiteButton; onChange: (b: SiteButton) => void; page: SitePage | null; pages: SitePage[]; label?: string; disabled?: boolean }) => {
    const v = value || EMPTY_BTN; const t = v.action?.type || 'none';
    const set = (k: string, x: any) => onChange(setPath(v, k, x));
    return (
        <fieldset className="rounded-xl border border-gray-100 p-3 space-y-2">
            <legend className="text-xs font-semibold text-gray-700 px-1">{label}</legend>
            <div className="grid sm:grid-cols-2 gap-2">
                <input className={campo} placeholder="Texto del botón (vacío = oculto)" value={v.label || ''} disabled={disabled} onChange={e => set('label', e.target.value)} aria-label={`${label}: texto`} />
                <IconSelect value={v.icon} onChange={x => set('icon', x)} disabled={disabled} />
                <select className={campo} value={v.variant || 'primary'} disabled={disabled} onChange={e => set('variant', e.target.value)} aria-label={`${label}: estilo`}><option value="primary">Estilo: principal</option><option value="secondary">Estilo: secundario</option><option value="gold">Estilo: acento</option></select>
                <select className={campo} value={t} disabled={disabled} onChange={e => onChange({ ...v, action: { type: e.target.value, target: '' } })} aria-label={`${label}: acción`}>{BUTTON_ACTIONS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select>
            </div>
            {t === 'section' ? <select className={campo} value={v.action.target} disabled={disabled} onChange={e => set('action.target', e.target.value)} aria-label="Contenedor de destino"><option value="">Elige el contenedor…</option>{(page || pages[0])?.blocks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}{page && page.id !== pages[0]?.id ? pages[0]?.blocks.map(b => <option key={`h-${b.id}`} value={b.id}>Portada · {b.name}</option>) : null}</select> : null}
            {t === 'page' ? <select className={campo} value={v.action.target} disabled={disabled} onChange={e => set('action.target', e.target.value)} aria-label="Página de destino">{pages.map((p, i) => <option key={p.id} value={i === 0 ? '' : p.slug}>{p.title}</option>)}</select> : null}
            {t === 'external' ? <input className={campo} placeholder="https://…" value={v.action.target} disabled={disabled} onChange={e => set('action.target', e.target.value)} aria-label="Enlace externo" /> : null}
        </fieldset>
    );
};

const ImageEditor = ({ value, onChange, label = 'Imagen', hint, disabled }: { value: any; onChange: (v: any) => void; label?: string; hint?: ReactNode; disabled?: boolean }) => {
    const v = value || EMPTY_IMG;
    return (
        <div className={disabled ? 'pointer-events-none opacity-70' : ''}>
            <ImageField label={label} value={v.url || ''} onChange={url => onChange({ ...v, url })} alt={v.alt || ''} onAlt={alt => onChange({ ...v, alt })} hint={hint || 'Sólo capturas e imágenes reales. El texto alternativo es obligatorio.'} />
        </div>
    );
};

const Lista = ({ items, render, onChange, make, addLabel, max, disabled }: { items: any[]; render: (it: any, set: (k: string, v: any) => void, i: number) => ReactNode; onChange: (items: any[]) => void; make: () => any; addLabel: string; max: number; disabled?: boolean }) => (
    <div className="space-y-3">
        {items.map((it, i) => (
            <div key={it.id || i} className="rounded-xl border border-gray-100 p-3">
                <div className="flex items-center justify-between gap-1 mb-2">
                    <span className="text-[11px] font-semibold text-gray-400">{i + 1}</span>
                    <span className="flex items-center gap-1">
                        <button type="button" className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30" disabled={disabled || i === 0} onClick={() => onChange(move(items, i, -1))} aria-label="Subir"><ArrowUp className="w-4 h-4" /></button>
                        <button type="button" className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30" disabled={disabled || i === items.length - 1} onClick={() => onChange(move(items, i, 1))} aria-label="Bajar"><ArrowDown className="w-4 h-4" /></button>
                        <button type="button" className="p-1 text-gray-400 hover:text-rose-600 disabled:opacity-30" disabled={disabled} onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Quitar"><Trash2 className="w-4 h-4" /></button>
                    </span>
                </div>
                {render(it, (k, v) => onChange(items.map((x, j) => (j === i ? setPath(x, k, v) : x))), i)}
            </div>
        ))}
        {items.length < max ? <button type="button" className={btnSecundario} disabled={disabled} onClick={() => onChange([...items, make()])}><Plus className="w-4 h-4" /> {addLabel}</button> : <p className="text-[11px] text-gray-500">Máximo {max}.</p>}
    </div>
);

/** Elegir sitios REALES y publicados del ecosistema. Sólo datos públicos. */
/** Por qué un sitio no sale en la franja (v4.1373). */
const REASON_LABEL: Record<string, string> = {
    sin_logo: 'Sin logotipo cargado',
    sin_dominio: 'Sin dominio propio conectado',
    en_construccion: 'Sitio en construcción',
    inactivo: 'Sitio inactivo o suspendido',
};
interface LogoCandidate { id: string; name: string; logo: string; kind: string; domain: string; eligible: boolean; reason: string }

/**
 * Qué logotipos van en la franja y cuáles faltan (v4.1373). En automático se
 * DESMARCAN los que no deben salir (`excludeIds`); en «sólo los que elijo» se
 * MARCAN los que sí (`siteIds`). «Faltan» lista los sitios que no pueden salir
 * todavía y por qué, con enlace a la gestión de sitios para completarlos.
 */
const LogoSitesManager = ({ mode, siteIds, excludeIds, includeIds, order, onSiteIds, onExcludeIds, onIncludeIds, onOrder, disabled }: { mode: string; siteIds: string[]; excludeIds: string[]; includeIds: string[]; order: string[]; onSiteIds: (v: string[]) => void; onExcludeIds: (v: string[]) => void; onIncludeIds: (v: string[]) => void; onOrder: (v: string[]) => void; disabled?: boolean }) => {
    const [sites, setSites] = useState<LogoCandidate[] | null>(null);
    const [vista, setVista] = useState<'si' | 'no' | 'faltan'>('si');
    const [q, setQ] = useState('');
    useEffect(() => { api<{ sites: LogoCandidate[] }>('/admin/sources/logo-candidates').then(r => setSites(r.sites)).catch(e => { toast.error(e?.message || 'No se pudieron cargar los sitios.'); setSites([]); }); }, []);
    if (!sites) return <p className="text-sm text-gray-500 inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando sitios…</p>;
    const auto = mode !== 'selected';
    const forced = (s: LogoCandidate) => includeIds.includes(s.id);
    const shown = (s: LogoCandidate) => {
        if (!s.logo) return false;
        if (forced(s)) return !excludeIds.includes(s.id);
        return s.eligible && (auto ? !excludeIds.includes(s.id) : siteIds.includes(s.id));
    };
    const toggle = (s: LogoCandidate, on: boolean) => {
        if (forced(s) || !s.eligible) { onIncludeIds(on ? [...includeIds.filter(x => x !== s.id), s.id] : includeIds.filter(x => x !== s.id)); if (on) onExcludeIds(excludeIds.filter(x => x !== s.id)); return; }
        if (auto) onExcludeIds(on ? excludeIds.filter(x => x !== s.id) : [...excludeIds, s.id]);
        else onSiteIds(on ? [...siteIds, s.id] : siteIds.filter(x => x !== s.id));
    };
    // El orden de la franja: el manual primero; el resto, por nombre (igual que en el público).
    const pos = new Map(order.map((id, i) => [id, i]));
    const enFranja = sites.filter(shown).sort((a, b) => { const pa = pos.has(a.id) ? pos.get(a.id)! : Infinity; const pb = pos.has(b.id) ? pos.get(b.id)! : Infinity; return pa !== pb ? pa - pb : a.name.localeCompare(b.name, 'es'); });
    const mover = (idx: number, d: number) => { const ids = enFranja.map(s => s.id); const j = idx + d; if (j < 0 || j >= ids.length) return; [ids[idx], ids[j]] = [ids[j], ids[idx]]; onOrder(ids); };
    const fuera = sites.filter(s => s.eligible && !shown(s));
    const faltan = sites.filter(s => !s.eligible && !(forced(s) && shown(s)));
    const filtro = (s: LogoCandidate) => !q || `${s.name} ${s.domain}`.toLowerCase().includes(q.toLowerCase());
    const lista = (vista === 'si' ? enFranja : vista === 'no' ? fuera : faltan).filter(filtro);
    const tab = (id: typeof vista, label: string, n: number) => <button type="button" onClick={() => setVista(id)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${vista === id ? 'bg-rotary-blue text-white' : 'text-gray-600 hover:bg-gray-50'}`}>{label} ({n})</button>;
    return (
        <div className="rounded-xl border border-gray-100 p-3">
            <div className="flex flex-wrap items-center gap-1 mb-2">{tab('si', 'En la franja', enFranja.length)}{tab('no', auto ? 'Ocultos' : 'Sin elegir', fuera.length)}{tab('faltan', 'Faltan', faltan.length)}</div>
            <input className={campo} placeholder="Buscar un sitio…" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar sitio" />
            {vista === 'si' ? <p className="text-[11px] text-gray-500 mt-1">Ordena con las flechas: así pasan en la franja. Desmarca los que no deben salir. Confirma con cada club antes de mostrar su logotipo.</p>
                : vista === 'faltan' ? <p className="text-[11px] text-gray-500 mt-1">Sitios que no cumplen el criterio automático. Si uno SÍ está activo (por ejemplo, figura «en construcción» pero ya funciona), márcalo en «Incluir» para mostrarlo igual; necesita logotipo. Para corregir el dato de origen: <a href="/admin/clubes" className="text-rotary-blue underline">Gestión de sitios</a> (el dominio de un distrito, en <a href="/admin/distritos" className="text-rotary-blue underline">Distritos</a>).</p>
                    : <p className="text-[11px] text-gray-500 mt-1">{auto ? 'Sitios ocultados a mano. Márcalos para que vuelvan a la franja.' : 'Marca los que deben salir.'}</p>}
            <ul className="mt-2 max-h-80 overflow-y-auto divide-y divide-gray-100 rounded-xl border border-gray-100">
                {lista.map((s, idx) => (
                    <li key={s.id} className="flex items-center gap-3 px-3 py-2">
                        {vista === 'si' && !q ? (
                            <span className="flex flex-col shrink-0">
                                <button type="button" className="p-0.5 text-gray-400 hover:text-rotary-blue disabled:opacity-30" disabled={disabled || idx === 0} onClick={() => mover(idx, -1)} aria-label={`Subir ${s.name}`}><ArrowUp className="w-3.5 h-3.5" /></button>
                                <button type="button" className="p-0.5 text-gray-400 hover:text-rotary-blue disabled:opacity-30" disabled={disabled || idx === lista.length - 1} onClick={() => mover(idx, 1)} aria-label={`Bajar ${s.name}`}><ArrowDown className="w-3.5 h-3.5" /></button>
                            </span>
                        ) : null}
                        {vista === 'faltan' ? (
                            s.logo ? <label className="flex flex-col items-center text-[10px] text-gray-500 shrink-0"><input type="checkbox" className="w-4 h-4 accent-[#17458f]" checked={forced(s)} disabled={disabled} onChange={e => toggle(s, e.target.checked)} aria-label={`Incluir ${s.name} de todas formas`} />Incluir</label> : <span className="w-8 shrink-0" />
                        ) : <input type="checkbox" className="w-4 h-4 accent-[#17458f] shrink-0" checked={shown(s)} disabled={disabled} onChange={e => toggle(s, e.target.checked)} aria-label={`Mostrar ${s.name}`} />}
                        <span className="w-16 h-8 flex items-center justify-center shrink-0">{s.logo ? <img src={s.logo} alt="" className="max-h-8 max-w-16 object-contain" loading="lazy" /> : <span className="text-[10px] text-gray-400">sin logo</span>}</span>
                        <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-gray-900 truncate">{s.name}</span><span className="block text-[11px] text-gray-500 truncate">{[s.kind, s.domain].filter(Boolean).join(' · ')}</span></span>
                        {vista === 'si' && !s.eligible ? <span className="text-[11px] font-semibold text-sky-800 bg-sky-50 rounded-full px-2 py-0.5 shrink-0">Incluido a mano</span> : null}
                        {vista === 'faltan' ? <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 rounded-full px-2 py-0.5 shrink-0">{REASON_LABEL[s.reason] || s.reason}</span> : null}
                    </li>
                ))}
                {!lista.length ? <li className="px-3 py-6 text-center text-sm text-gray-500">{vista === 'faltan' ? 'No falta ninguno.' : 'Ninguno.'}</li> : null}
            </ul>
        </div>
    );
};

const SitesPicker = ({ value, onChange, disabled }: { value: string[]; onChange: (ids: string[]) => void; disabled?: boolean }) => {
    const [sites, setSites] = useState<{ id: string; name: string; logo: string; url: string; kind: string }[] | null>(null);
    const [q, setQ] = useState('');
    useEffect(() => { api<{ sites: any[] }>('/admin/sources/sites').then(r => setSites(r.sites)).catch(e => { toast.error(e?.message || 'No se pudieron cargar los sitios.'); setSites([]); }); }, []);
    if (!sites) return <p className="text-sm text-gray-500 inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando sitios publicados…</p>;
    const visibles = sites.filter(s => !q || s.name.toLowerCase().includes(q.toLowerCase()));
    return (
        <div>
            <input className={campo} placeholder="Buscar un sitio…" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar sitio" />
            <p className="text-[11px] text-gray-500 mt-1">{value.length} elegido(s) de {sites.length} sitios publicados con dominio propio. Se muestra sólo el nombre, el logotipo y el enlace público. Confirma con cada club antes de mostrarlo.</p>
            <ul className="mt-2 max-h-64 overflow-y-auto divide-y divide-gray-100 rounded-xl border border-gray-100">
                {visibles.map(s => {
                    const on = value.includes(s.id);
                    return (
                        <li key={s.id}><label className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50">
                            <input type="checkbox" checked={on} disabled={disabled} onChange={() => onChange(on ? value.filter(x => x !== s.id) : [...value, s.id])} />
                            <span className="flex-1 min-w-0"><span className="block font-medium text-gray-900 truncate">{s.name}</span><span className="block text-[11px] text-gray-500 truncate">{s.kind ? `${s.kind} · ` : ''}{s.url.replace('https://', '')}</span></span>
                        </label></li>
                    );
                })}
                {!visibles.length ? <li className="px-3 py-3 text-xs text-gray-500">Ningún sitio coincide.</li> : null}
            </ul>
        </div>
    );
};

const AI_GOALS = [['improve', 'Mejorar la redacción'], ['shorten', 'Acortar'], ['seo', 'Optimizar titulares (SEO)'], ['consistency', 'Unificar el tono'], ['accessibility', 'Lenguaje claro']];

/** Asistente de redacción: PROPONE; nada cambia hasta «Aplicar al borrador» y guardar. */
const Asistente = ({ block, onApply, disabled }: { block: SiteBlock; onApply: (b: SiteBlock) => void; disabled?: boolean }) => {
    const [goal, setGoal] = useState('improve');
    const [cargando, setCargando] = useState(false);
    const [propuesta, setPropuesta] = useState<SiteBlock | null>(null);
    useEffect(() => { setPropuesta(null); }, [block.id]);
    const pedir = async () => {
        setCargando(true); setPropuesta(null);
        try { const r = await api<{ proposal: SiteBlock }>('/admin/ai/suggest', { method: 'POST', body: JSON.stringify({ block, goal }) }, 70000); setPropuesta(r.proposal); }
        catch (e: any) { toast.error(e?.message || 'El asistente no respondió.', { duration: 8000 }); }
        finally { setCargando(false); }
    };
    const textos = (c: any): string[] => { const out: string[] = []; const walk = (v: any) => { if (typeof v === 'string') { if (v.trim() && !/^https?:\/\//.test(v)) out.push(v); } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (!['id', 'icon', 'image', 'link', 'button', 'buttons', 'visual', 'variant', 'siteIds'].includes(k)) walk(x); }); }; walk(c); return out; };
    return (
        <div className="rounded-xl border border-violet-100 bg-violet-50/50 p-3">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-violet-900 inline-flex items-center gap-1.5"><Bot className="w-4 h-4" /> Asistente de redacción</span>
                <select className="rounded-lg border border-violet-200 bg-white px-2 py-1.5 text-xs" value={goal} onChange={e => setGoal(e.target.value)} aria-label="Objetivo">{AI_GOALS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
                <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 text-white px-3 py-1.5 text-xs font-semibold hover:bg-violet-800 disabled:opacity-50" disabled={disabled || cargando} onClick={pedir}>{cargando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null} Proponer</button>
            </div>
            <p className="text-[11px] text-violet-900/70 mt-1.5">Trabaja sólo con los hechos validados de la plataforma: no inventa clientes, cifras ni funciones. Lo que propone queda en borrador hasta que lo apliques, guardes y se publique.</p>
            {propuesta ? (
                <div className="mt-3 rounded-lg bg-white border border-violet-100 p-3">
                    <p className="text-xs font-semibold text-gray-700 mb-2">Propuesta</p>
                    <ul className="space-y-1.5 text-sm text-gray-800 max-h-56 overflow-y-auto">{textos(propuesta.content).map((t, i) => <li key={i} className="border-l-2 border-violet-200 pl-2 whitespace-pre-line">{t}</li>)}</ul>
                    <div className="flex gap-2 mt-3">
                        <button type="button" className={btnPrimario} onClick={() => { onApply(propuesta); setPropuesta(null); toast.success('Propuesta aplicada al borrador. Revísala y guarda.'); }}><Check className="w-4 h-4" /> Aplicar al borrador</button>
                        <button type="button" className={btnSecundario} onClick={() => setPropuesta(null)}><X className="w-4 h-4" /> Descartar</button>
                    </div>
                </div>
            ) : null}
        </div>
    );
};

/** Los campos de cada tipo de contenedor. */
/** Un control deslizante de porcentaje del movimiento (v4.1378). */
const Deslizador = ({ label, hint, value, min, max, step = 5, unit = '%', onChange, disabled }: { label: string; hint?: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; disabled?: boolean }) => (
    <Campo label={`${label}: ${value}${unit}`} hint={hint}>
        <input type="range" className="w-full accent-[#17458f]" min={min} max={max} step={step} value={value} disabled={disabled} onChange={e => onChange(Number(e.target.value))} />
    </Campo>
);

/** Las palabras de un dibujo, por lugar: vacía, vale la de fábrica (v4.1378). */
const PalabrasDelDibujo = ({ visual, labels, onChange, disabled }: { visual: ProcessVisual; labels: string[]; onChange: (v: string[]) => void; disabled?: boolean }) => {
    const defaults = PROCESS_VISUAL_LABELS[visual] || [];
    const slots = PROCESS_VISUAL_SLOTS[visual] || [];
    const own = Array.from({ length: defaults.length }, (_, i) => labels[i] || '');
    const cambios = own.filter(Boolean).length;
    return (
        <details className="text-sm">
            <summary className="cursor-pointer text-xs font-semibold text-gray-600">Palabras de la animación{cambios ? ` · ${cambios} cambiada(s)` : ' · las de fábrica'}</summary>
            <p className="text-[11px] text-gray-500 mt-2">Cada campo vacío usa la palabra de fábrica (en gris). Sin cifras, porcentajes ni montos: la animación ilustra el proceso, no muestra resultados.</p>
            <div className="grid sm:grid-cols-2 gap-2 mt-2">
                {defaults.map((d, i) => (
                    <label key={i} className="block">
                        <span className="block text-[11px] text-gray-500 mb-0.5">{slots[i] || `Palabra ${i + 1}`}</span>
                        <input className={`${campo} ${own[i] && isFigureLabel(own[i]) ? 'border-rose-400' : ''}`} maxLength={40} value={own[i]} placeholder={d} disabled={disabled}
                            onChange={e => { const next = [...own]; next[i] = e.target.value; let end = next.length; while (end > 0 && !next[end - 1]) end--; onChange(next.slice(0, end)); }} />
                        {own[i] && isFigureLabel(own[i]) ? <span className="block text-[11px] text-rose-600 mt-0.5">Lleva una cifra: no se guardará.</span> : null}
                    </label>
                ))}
            </div>
            {cambios && !disabled ? <button type="button" className="text-xs text-rotary-blue hover:underline mt-2" onClick={() => onChange([])}>Volver a las palabras de fábrica</button> : null}
        </details>
    );
};

/**
 * «Cómo trabajamos» (v4.1378): cabecera, tono, acento, disposición en tableta,
 * movimiento de las cuatro animaciones y los pasos con sus palabras. Cada
 * control está conectado al bloque: lo que no se usa no se ofrece.
 */
const ProcessFields = ({ c, set, ro, boton }: { c: any; set: (path: string, v: any) => void; ro: boolean; boton: (k: string, label: string) => ReactNode }) => {
    const m = { ...DEFAULT_PROCESS_MOTION, ...(c.motion || {}) };
    const L = PROCESS_MOTION_LIMITS;
    const setM = (k: string, v: any) => set('content.motion', { ...m, [k]: v });
    return (
        <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
                <Campo label="Cabecera"><select className={campo} value={c.head || 'statement'} disabled={ro} onChange={e => set('content.head', e.target.value)}><option value="statement">Enunciado: etiqueta a la izquierda, titular grande a la derecha</option><option value="title">Título con la descripción al lado</option></select></Campo>
                <Campo label="Tono del fondo"><select className={campo} value={c.tone || 'light'} disabled={ro} onChange={e => set('content.tone', e.target.value)}>{PROCESS_TONES.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Campo>
                <Campo label="Color de acento" hint="Números, selección, pulsos y etiquetas. Se ajusta solo al tono para que se lea.">
                    <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-full border border-gray-200 shrink-0" style={{ background: processAccentHex(c.accent || 'azure', c.tone || 'light') }} aria-hidden />
                        <select className={campo} value={c.accent || 'azure'} disabled={ro} onChange={e => set('content.accent', e.target.value)}>{PROCESS_ACCENTS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                    </div>
                </Campo>
                <Campo label="En tableta" hint="En escritorio siempre van las cuatro etapas en una fila; en el móvil, una debajo de otra."><select className={campo} value={c.tablet || 'two'} disabled={ro} onChange={e => set('content.tablet', e.target.value)}><option value="two">Dos por dos (como el original)</option><option value="one">Una columna</option></select></Campo>
            </div>

            <div className="rounded-xl border border-gray-100 p-4 space-y-3">
                <Toggle checked={m.enabled !== false} onChange={v => setM('enabled', v)} label="Animaciones activas" hint="Apagadas, los cuatro dibujos se quedan quietos en su primer cuadro. Las animaciones se pausan solas fuera de la pantalla, con la pestaña oculta y con el puntero encima." />
                {m.enabled !== false ? (<>
                    <div className="grid sm:grid-cols-2 gap-x-4">
                        <Deslizador label="Velocidad" hint="El ritmo de todo. 100 % es el del original." value={m.speed} min={L.speed[0]} max={L.speed[1]} onChange={v => setM('speed', v)} disabled={ro} />
                        <Deslizador label="Intensidad (profundidad)" hint="Cuánto se atenúa lo que no está seleccionado. 0 % deja todo igual." value={m.depth} min={L.depth[0]} max={L.depth[1]} onChange={v => setM('depth', v)} disabled={ro} />
                        <Deslizador label="Pausa en cada elemento" hint="01: cuánto se queda cada aspecto. 03: cuánto trabaja cada área." value={m.pause} min={L.pause[0]} max={L.pause[1]} onChange={v => setM('pause', v)} disabled={ro} />
                        <Deslizador label="Pausa final de la lista" hint="01: antes de volver a empezar." value={m.finalPause} min={L.finalPause[0]} max={L.finalPause[1]} onChange={v => setM('finalPause', v)} disabled={ro} />
                        <Deslizador label="Filas a la vista" hint="01, 02 y 04." value={m.rows} min={L.rows[0]} max={L.rows[1]} step={1} unit="" onChange={v => setM('rows', v)} disabled={ro} />
                        <Campo label="Si el dispositivo pide «Reducir movimiento»"><select className={campo} value={m.reducedMotion} disabled={ro} onChange={e => setM('reducedMotion', e.target.value)}><option value="gentle">Más lento y suave</option><option value="still">Quieto</option></select></Campo>
                    </div>
                    {!ro ? <button type="button" className="text-xs text-rotary-blue hover:underline" onClick={() => set('content.motion', { ...DEFAULT_PROCESS_MOTION })}>Volver al movimiento del original</button> : null}
                </>) : null}
            </div>

            <Campo label="Etapas" hint="La numeración (01, 02…) se pone sola según el orden. Hasta cuatro.">
                <Lista items={c.items || []} max={4} disabled={ro} addLabel="Agregar etapa"
                    make={() => ({ id: uid('proc'), title: '', text: '', visual: DEFAULT_VISUAL_AT[(c.items || []).length % 4], labels: [] })}
                    onChange={v => set('content.items', v)}
                    render={(it, s, i) => (
                        <div className="space-y-2">
                            <input className={campo} placeholder="Título de la etapa" maxLength={80} value={it.title} disabled={ro} onChange={e => s('title', e.target.value)} />
                            <textarea className={campo} placeholder="Descripción" maxLength={320} value={it.text} disabled={ro} onChange={e => s('text', e.target.value)} />
                            <Campo label="Animación"><select className={campo} value={it.visual} disabled={ro} onChange={e => set('content.items', (c.items || []).map((x: any, j: number) => (j === i ? { ...x, visual: e.target.value, labels: [] } : x)))}>{PROCESS_VISUALS.map(v => <option key={v} value={v}>{PROCESS_VISUAL_NAMES[v]}</option>)}</select></Campo>
                            <PalabrasDelDibujo visual={it.visual} labels={it.labels || []} onChange={v => s('labels', v)} disabled={ro} />
                        </div>
                    )} />
            </Campo>
            {boton('button', 'Enlace de cierre (opcional, bajo una línea)')}
        </div>
    );
};

/** El video institucional de «Qué es» (v4.1384): origen, portada, ajustes y vista previa EN VIVO. */
const EMPTY_VIDEO = { url: '', mode: 'ambient', poster: EMPTY_IMG, title: '', aspect: '16:9', controls: true, autoplay: false, loop: false, startMuted: true, fullscreen: true, soundButton: false, captionsUrl: '' };
const VideoFields = ({ value, onChange, ro, accentHex }: { value: any; onChange: (v: any) => void; ro: boolean; accentHex: string }) => {
    const v = { ...EMPTY_VIDEO, ...(value || {}) };
    const set = (k: string, x: any) => onChange({ ...v, [k]: x });
    const fileRef = useRef<HTMLInputElement>(null);
    const [picker, setPicker] = useState(false);
    const [subiendo, setSubiendo] = useState(false);
    const resolved = v.url ? resolveEventVideo({ url: v.url }) : null;
    const onFile = async (files: FileList | null) => {
        if (!files?.length) return;
        setSubiendo(true);
        try {
            const { uploaded, failed } = await uploadMediaFiles(Array.from(files).slice(0, 1));
            if (uploaded[0]?.url) { set('url', uploaded[0].url); toast.success('Video subido a la Biblioteca de medios.'); }
            if (failed.length) toast.error(failed[0].reason || 'No se pudo subir el video.');
        } finally { setSubiendo(false); if (fileRef.current) fileRef.current.value = ''; }
    };
    return (
        <div className="rounded-xl border border-gray-100 p-4 space-y-4">
            <Campo label="Video" hint="Sube un archivo (queda en la Biblioteca de medios), elige uno de la Biblioteca o pega un enlace de YouTube o Vimeo. Los enlaces externos se reproducen desde su proveedor: no se descargan.">
                <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                        <input ref={fileRef} type="file" accept={VIDEO_ACCEPT} className="hidden" onChange={e => onFile(e.target.files)} />
                        <button type="button" className={btnSecundario} disabled={ro || subiendo} onClick={() => fileRef.current?.click()}>{subiendo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} {subiendo ? 'Subiendo…' : 'Subir video'}</button>
                        <button type="button" className={btnSecundario} disabled={ro} onClick={() => setPicker(true)}><Film className="w-4 h-4" /> Biblioteca de medios</button>
                        {v.url ? <button type="button" className={btnSecundario} disabled={ro} onClick={() => set('url', '')}><X className="w-4 h-4" /> Quitar video</button> : null}
                    </div>
                    <input className={campo} placeholder="https://www.youtube.com/watch?v=… · https://vimeo.com/… · o la dirección del archivo" value={v.url} disabled={ro} onChange={e => set('url', e.target.value)} aria-label="Dirección del video" />
                    {v.url ? <p className={`text-[11px] ${resolved ? 'text-emerald-700' : 'text-rose-600'}`}>{resolved ? `Reconocido: ${resolved.provider === 'youtube' ? 'YouTube' : resolved.provider === 'vimeo' ? 'Vimeo' : 'archivo de video'}.` : 'Este enlace no es compatible: usa YouTube, Vimeo o un video de la Biblioteca. Al guardar se descartará.'}</p> : null}
                </div>
            </Campo>
            <Campo label="Modo de reproducción" hint={v.mode === 'ambient' ? 'Siempre en reproducción, en bucle y sin sonido, sin línea de tiempo ni duración ni botones. Fuera de la pantalla se pausa solo y se reanuda al volver.' : 'El video espera en reposo con su portada y un botón «Reproducir»; al pulsarlo se reproduce con los controles que elijas.'}>
                <select className={campo} value={v.mode} disabled={ro} onChange={e => set('mode', e.target.value)}>{VIDEO_MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
            </Campo>
            <ImageEditor value={v.poster} onChange={p => set('poster', p)} label="Imagen de portada" hint="En «Reproductor», se ve mientras el video está en reposo; en «Ambiente», sólo un instante mientras carga. Sin portada, un video de YouTube usa su miniatura. El texto alternativo describe la portada." disabled={ro} />
            <div className="grid sm:grid-cols-2 gap-3">
                <Campo label="Título accesible" hint="Lo anuncian los lectores de pantalla."><input className={campo} maxLength={120} value={v.title} disabled={ro} placeholder="Video institucional de Club Platform" onChange={e => set('title', e.target.value)} /></Campo>
                <Campo label="Relación de aspecto"><select className={campo} value={v.aspect} disabled={ro} onChange={e => set('aspect', e.target.value)}>{VIDEO_ASPECTS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Campo>
            </div>
            {v.mode === 'ambient' ? (
                // v4.1430 (pedido del cliente): sin ningún mando visible de fábrica; se habilita aquí si se necesita.
                <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-2">
                    <p className="text-sm font-semibold text-gray-800">Mandos del video</p>
                    <p className="text-[11px] text-gray-500">Por ahora desactivados: el video se ve siempre en reproducción, en bucle y sin sonido, sin ningún botón.</p>
                    <Toggle checked={Boolean(v.soundButton)} onChange={x => set('soundButton', x)} label="Botón para activar el sonido" hint="Discreto, abajo a la derecha; aparece al pasar el cursor y siempre en táctiles." />
                </div>
            ) : null}
            {v.mode !== 'ambient' ? <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
                <Toggle checked={v.controls} onChange={x => set('controls', x)} label="Mostrar los controles de reproducción" />
                <Toggle checked={v.fullscreen} onChange={x => set('fullscreen', x)} label="Permitir pantalla completa" />
                <Toggle checked={v.autoplay} onChange={x => set('autoplay', x)} label="Reproducción automática" hint="Empieza sin sonido al entrar en pantalla (lo exigen los navegadores) y nunca con «Reducir movimiento»." />
                <Toggle checked={v.loop} onChange={x => set('loop', x)} label="Reproducción en bucle" />
                <Toggle checked={!v.startMuted} onChange={x => set('startMuted', !x)} label="Empezar con sonido" hint="Sólo al pulsar «Reproducir»; con reproducción automática siempre empieza sin sonido." />
            </div> : null}
            {resolved?.provider === 'direct' ? <Campo label="Subtítulos (opcional)" hint="Un archivo WebVTT (.vtt) por https. YouTube y Vimeo usan los subtítulos de su propio reproductor."><input className={campo} value={v.captionsUrl} disabled={ro} placeholder="https://…/subtitulos.vtt" onChange={e => set('captionsUrl', e.target.value)} /></Campo> : null}
            <div>
                <p className="text-xs font-semibold text-gray-600 mb-2">Vista previa del video (como se verá en el sitio)</p>
                <div className="max-w-md">
                    {resolved ? <InstitutionalVideoPlayer key={`${v.url}|${v.aspect}|${v.mode}|${v.soundButton ? 1 : 0}`} video={{ ...v, poster: v.poster?.url ? v.poster : null }} accentHex={accentHex} preview /> : <p className="text-xs text-gray-500 rounded-xl border border-dashed border-gray-200 p-4">Sin video todavía: en el sitio público se siguen viendo las tarjetas informativas.</p>}
                </div>
            </div>
            <MediaPicker isOpen={picker} onClose={() => setPicker(false)} maxSelection={1} mediaType="video" onSelect={(items: any[]) => { if (items[0]?.url) set('url', items[0].url); setPicker(false); }} />
        </div>
    );
};

const BlockFields = ({ block, set, page, pages, ro, accentHex, onShowBlocks }: { block: SiteBlock; set: (path: string, v: any) => void; page: SitePage; pages: SitePage[]; ro: boolean; accentHex: string; onShowBlocks?: (ids: string[]) => void }) => {
    // v4.1431: «Tecnología al servicio del talento rotario» tiene sus propios campos (textos, fotos, beneficios y presentación).
    if (block.type === 'talent') return <TalentFields block={block} set={set} ro={ro} pageBlocks={page.blocks} onShowBlocks={onShowBlocks} />;
    const c: any = block.content; const t = block.type;
    const texto = (k: string, label: string, ph = '') => <Campo label={label}><input className={campo} value={c[k] || ''} placeholder={ph} disabled={ro} onChange={e => set(`content.${k}`, e.target.value)} /></Campo>;
    const largo = (k: string, label: string, hint?: string) => <Campo label={label} hint={hint}><textarea className={area} value={c[k] || ''} disabled={ro} onChange={e => set(`content.${k}`, e.target.value)} /></Campo>;
    const boton = (k: string, label: string) => <ButtonEditor label={label} value={c[k]} onChange={b => set(`content.${k}`, b)} page={page} pages={pages} disabled={ro} />;
    const solution = (SOLUTION_BLOCK_TYPES as readonly string[]).includes(t);
    return (
        <div className="space-y-4">
            {t === 'hero' || t === 'process' || t === 'faq' || solution ? texto('eyebrow', t === 'process' ? 'Etiqueta superior' : 'Antetítulo') : null}
            {t === 'process' ? largo('title', 'Titular principal', 'Un fragmento entre [[ y ]] va en el color de acento.') : texto('title', 'Título')}
            {t === 'text' ? largo('body', 'Texto', 'Separa los párrafos con una línea en blanco.') : largo('description', t === 'process' ? 'Descripción (opcional)' : 'Descripción', t === 'process' ? 'Con la cabecera «Enunciado», sigue al titular en gris, en el mismo párrafo.' : undefined)}

            {t === 'hero' ? (<>
                {/* v4.1429: «Recurso multimedia del Hero» —ventana original, imagen o video, contenedor, reproducción y móvil—. */}
                <HeroMediaFields content={c} set={set} ro={ro} accentHex={accentHex} />
                <ButtonEditor label="Botón principal" value={c.buttons?.[0]} onChange={b => set('content.buttons', [b, c.buttons?.[1] || EMPTY_BTN])} page={page} pages={pages} disabled={ro} />
                <ButtonEditor label="Botón secundario" value={c.buttons?.[1]} onChange={b => set('content.buttons', [c.buttons?.[0] || EMPTY_BTN, b])} page={page} pages={pages} disabled={ro} />
            </>) : null}

            {t === 'about' ? (<>
                {/* v4.1384: qué muestra la columna derecha. Lo que no se elige se CONSERVA, para volver a ello. */}
                <Campo label="Tipo de contenido visual" hint="Tarjetas, imagen o video. Cambiar de tipo no borra lo configurado en los otros.">
                    <div className="grid sm:grid-cols-3 gap-2" role="radiogroup" aria-label="Tipo de contenido visual">
                        {ABOUT_VISUAL_TYPES.map(o => {
                            const on = (c.visualType || 'cards') === o.id;
                            return <button key={o.id} type="button" role="radio" aria-checked={on} disabled={ro} onClick={() => set('content.visualType', o.id)} className={`rounded-xl border px-3 py-2.5 text-sm font-semibold text-left ${on ? 'border-rotary-blue bg-sky-50 text-rotary-blue' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}>{o.label}</button>;
                        })}
                    </div>
                </Campo>
                {(c.visualType || 'cards') === 'video' ? <VideoFields value={c.video} onChange={v => set('content.video', v)} ro={ro} accentHex={accentHex} /> : null}
                {(c.visualType || 'cards') === 'image' ? <ImageEditor value={c.image} onChange={v => set('content.image', v)} label="Imagen institucional" disabled={ro} /> : null}
                {(c.visualType || 'cards') === 'cards' ? (
                <Campo label="Recorrido (plataforma → sitios → herramientas)">
                    <Lista items={c.flow || []} max={4} disabled={ro} addLabel="Agregar paso" make={() => ({ id: uid('flow'), icon: 'layers', label: '', description: '' })} onChange={v => set('content.flow', v)}
                        render={(it, s) => (<div className="grid sm:grid-cols-2 gap-2"><input className={campo} placeholder="Nombre" value={it.label} disabled={ro} onChange={e => s('label', e.target.value)} /><IconSelect value={it.icon} onChange={v => s('icon', v)} disabled={ro} /><textarea className={`${campo} sm:col-span-2`} placeholder="Descripción" value={it.description} disabled={ro} onChange={e => s('description', e.target.value)} /></div>)} />
                </Campo>
                ) : null}
                {boton('button', 'Botón')}
            </>) : null}

            {t === 'solutions' ? (
                <Campo label="Capacidades" hint="Sólo las VERIFICADAS se publican. Marca una capacidad cuando hayas comprobado que está disponible hoy para los clubes; lo que está en desarrollo puede quedar redactado sin anunciarse.">
                    <Lista items={c.items || []} max={12} disabled={ro} addLabel="Agregar capacidad" make={() => ({ id: uid('sol'), icon: 'layers', title: '', description: '', image: EMPTY_IMG, link: EMPTY_BTN, verified: false })} onChange={v => set('content.items', v)}
                        render={(it, s) => (<div className="space-y-2">
                            <div className="grid sm:grid-cols-2 gap-2"><input className={campo} placeholder="Título" value={it.title} disabled={ro} onChange={e => s('title', e.target.value)} /><IconSelect value={it.icon} onChange={v => s('icon', v)} disabled={ro} /></div>
                            <textarea className={campo} placeholder="Descripción" value={it.description} disabled={ro} onChange={e => s('description', e.target.value)} />
                            <label className={`flex items-center gap-2 text-sm font-medium rounded-lg px-3 py-2 ${it.verified ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}><input type="checkbox" checked={Boolean(it.verified)} disabled={ro} onChange={e => s('verified', e.target.checked)} /><ShieldCheck className="w-4 h-4" /> {it.verified ? 'Capacidad verificada: se publica' : 'Sin verificar: no se publica'}</label>
                            <details className="text-sm"><summary className="cursor-pointer text-xs font-semibold text-gray-600">Recurso visual y enlace de ampliación</summary><div className="space-y-2 mt-2"><ImageEditor value={it.image} onChange={v => s('image', v)} label="Recurso visual (opcional)" disabled={ro} /><ButtonEditor label="Enlace de ampliación" value={it.link} onChange={b => s('link', b)} page={page} pages={pages} disabled={ro} /></div></details>
                        </div>)} />
                </Campo>
            ) : null}

            {t === 'steps' ? (
                <Campo label="Pasos" hint="La numeración (01, 02…) se pone sola según el orden.">
                    <Lista items={c.steps || []} max={8} disabled={ro} addLabel="Agregar paso" make={() => ({ id: uid('step'), title: '', description: '' })} onChange={v => set('content.steps', v)}
                        render={(it, s) => (<div className="space-y-2"><input className={campo} placeholder="Título" value={it.title} disabled={ro} onChange={e => s('title', e.target.value)} /><textarea className={campo} placeholder="Descripción" value={it.description} disabled={ro} onChange={e => s('description', e.target.value)} /></div>)} />
                </Campo>
            ) : null}

            {t === 'architecture' ? (<>
                <div className="grid sm:grid-cols-2 gap-3">
                    <Campo label="Centro del diagrama"><input className={campo} value={c.hub?.label || ''} disabled={ro} onChange={e => set('content.hub.label', e.target.value)} /></Campo>
                    <Campo label="Leyenda"><input className={campo} value={c.hub?.caption || ''} disabled={ro} onChange={e => set('content.hub.caption', e.target.value)} /></Campo>
                </div>
                <Campo label="Conexiones" hint="Deben corresponder a la arquitectura real de la plataforma.">
                    <Lista items={c.nodes || []} max={8} disabled={ro} addLabel="Agregar conexión" make={() => ({ id: uid('node'), icon: 'layers', label: '', description: '' })} onChange={v => set('content.nodes', v)}
                        render={(it, s) => (<div className="grid sm:grid-cols-2 gap-2"><input className={campo} placeholder="Nombre" value={it.label} disabled={ro} onChange={e => s('label', e.target.value)} /><IconSelect value={it.icon} onChange={v => s('icon', v)} disabled={ro} /><input className={`${campo} sm:col-span-2`} placeholder="Descripción breve" value={it.description} disabled={ro} onChange={e => s('description', e.target.value)} /></div>)} />
                </Campo>
            </>) : null}

            {t === 'benefits' ? (
                <Campo label="Beneficios" hint="Concretos y demostrables. Sin promesas absolutas.">
                    <Lista items={c.items || []} max={9} disabled={ro} addLabel="Agregar beneficio" make={() => ({ id: uid('ben'), icon: 'check', title: '', description: '' })} onChange={v => set('content.items', v)}
                        render={(it, s) => (<div className="grid sm:grid-cols-2 gap-2"><input className={campo} placeholder="Título" value={it.title} disabled={ro} onChange={e => s('title', e.target.value)} /><IconSelect value={it.icon} onChange={v => s('icon', v)} disabled={ro} /><textarea className={`${campo} sm:col-span-2`} placeholder="Descripción" value={it.description} disabled={ro} onChange={e => s('description', e.target.value)} /></div>)} />
                </Campo>
            ) : null}

            {t === 'sites' ? (<>
                <Campo label="Sitios que se muestran"><SitesPicker value={c.siteIds || []} onChange={v => set('content.siteIds', v)} disabled={ro} /></Campo>
                <div className="grid sm:grid-cols-2 gap-3"><Toggle checked={c.showLogo !== false} onChange={v => set('content.showLogo', v)} label="Mostrar logotipo" /><Toggle checked={c.showLink !== false} onChange={v => set('content.showLink', v)} label="Mostrar enlace público" /></div>
            </>) : null}

            {t === 'logos' ? (<>
                <div className="grid sm:grid-cols-2 gap-4">
                    <Campo label={`Velocidad: ${c.secondsPerLogo || LOGO_STRIP.seconds.default} s por logotipo`} hint="Más segundos = más lento.">
                        <input type="range" className="w-full accent-[#17458f]" min={LOGO_STRIP.seconds.min} max={LOGO_STRIP.seconds.max} step={1} value={c.secondsPerLogo || LOGO_STRIP.seconds.default} disabled={ro} onChange={e => set('content.secondsPerLogo', Number(e.target.value))} />
                    </Campo>
                    <Campo label={`Tamaño: ${c.height || LOGO_STRIP.height.default} px de alto`} hint="Todos los logotipos usan el mismo alto: la rueda de Rotary sale igual.">
                        <input type="range" className="w-full accent-[#17458f]" min={LOGO_STRIP.height.min} max={LOGO_STRIP.height.max} step={2} value={c.height || LOGO_STRIP.height.default} disabled={ro} onChange={e => set('content.height', Number(e.target.value))} />
                    </Campo>
                </div>
                <Campo label="Qué logotipos se muestran">
                    <select className={campo} value={c.mode || 'auto'} disabled={ro} onChange={e => set('content.mode', e.target.value)}>
                        <option value="auto">Automático: todos los sitios activos con dominio conectado, menos los que oculto</option>
                        <option value="selected">Sólo los sitios que elijo</option>
                    </select>
                </Campo>
                <LogoSitesManager mode={c.mode || 'auto'} siteIds={c.siteIds || []} excludeIds={c.excludeIds || []} includeIds={c.includeIds || []} order={c.order || []} onSiteIds={v => set('content.siteIds', v)} onExcludeIds={v => set('content.excludeIds', v)} onIncludeIds={v => set('content.includeIds', v)} onOrder={v => set('content.order', v)} disabled={ro} />
                <div className="grid sm:grid-cols-2 gap-3">
                    <Campo label="Enlace «ver todos»" hint="Lleva a «Sitios del ecosistema» si está publicado. Vacío: sin enlace."><input className={campo} maxLength={40} value={c.moreLabel || ''} disabled={ro} onChange={e => set('content.moreLabel', e.target.value)} placeholder="Ver todos los sitios" /></Campo>
                    <div className="space-y-2 pt-6"><Toggle checked={c.link !== false} onChange={v => set('content.link', v)} label="Cada logotipo abre su sitio" /><Toggle checked={!!c.grayscale} onChange={v => set('content.grayscale', v)} label="Logotipos en gris (color al pasar el puntero)" /></div>
                </div>
            </>) : null}

            {t === 'process' ? <ProcessFields c={c} set={set} ro={ro} boton={boton} /> : null}

            {t === 'feature' ? (<><ImageEditor value={c.image} onChange={v => set('content.image', v)} disabled={ro} />{boton('button', 'Botón')}</>) : null}

            {/* v4.1437: Propósito, Soluciones y capacidades, Rotary en Acción, Experiencias y Acompañamiento. */}
            {solution ? <SolutionFields block={block} set={set} ro={ro} parts={{ Lista, IconSelect, ImageEditor, boton: (value, onChange, label) => <ButtonEditor label={label} value={value} onChange={onChange} page={page} pages={pages} disabled={ro} /> } as SolutionFieldParts} /> : null}

            {t === 'faq' ? <Toggle checked={!!c.structuredData} onChange={v => set('content.structuredData', v)} label="Datos estructurados de preguntas frecuentes (FAQPage)" hint="Ayuda a los buscadores a entender las preguntas de ESTA página. Actívalo en una sola sección de preguntas por página." /> : null}
            {t === 'faq' ? (
                <Campo label="Preguntas" hint="Una pregunta sin respuesta no se muestra.">
                    <Lista items={c.items || []} max={20} disabled={ro} addLabel="Agregar pregunta" make={() => ({ id: uid('faq'), question: '', answer: '' })} onChange={v => set('content.items', v)}
                        render={(it, s) => (<div className="space-y-2"><input className={campo} placeholder="Pregunta" value={it.question} disabled={ro} onChange={e => s('question', e.target.value)} /><textarea className={area} placeholder="Respuesta" value={it.answer} disabled={ro} onChange={e => s('answer', e.target.value)} /></div>)} />
                </Campo>
            ) : null}

            {t === 'contact' ? (<>
                <Toggle checked={c.formEnabled !== false} onChange={v => set('content.formEnabled', v)} label="Mostrar el formulario de solicitud" hint="Las solicitudes llegan a la pestaña «Solicitudes» y, si hay correo de contacto en «Diseño», también por correo." />
                {c.formEnabled !== false ? (<div className="grid sm:grid-cols-2 gap-3">{texto('formTitle', 'Título del formulario')}{texto('submitLabel', 'Texto del botón de envío')}<div className="sm:col-span-2">{largo('successMessage', 'Mensaje al enviar')}</div><div className="sm:col-span-2">{largo('consentText', 'Texto de autorización de datos')}</div></div>) : null}
                {boton('button', 'Botón adicional (opcional)')}
            </>) : null}
        </div>
    );
};

interface Props { p: Payload; site: Site; update: (fn: (s: Site) => Site) => void; ro: boolean }

const EditorTab = ({ p, site, update, ro }: Props) => {
    const [pageId, setPageId] = useState(site.pages[0]?.id || '');
    const [sel, setSel] = useState(site.pages[0]?.blocks[0]?.id || '');
    const [nuevoTipo, setNuevoTipo] = useState('feature');
    const page = site.pages.find(x => x.id === pageId) || site.pages[0];
    const isHome = page.id === site.pages[0].id;
    const block = page.blocks.find(b => b.id === sel) || null;
    const setPage = (fn: (pg: SitePage) => SitePage) => update(s => ({ ...s, pages: s.pages.map(x => (x.id === page.id ? fn(x) : x)) }));
    const setBlock = (path: string, v: any) => setPage(pg => ({ ...pg, blocks: pg.blocks.map(b => (b.id === sel ? setPath(b, path, v) : b)) }));
    const singles = new Set(page.blocks.filter(b => BLOCK_TYPES[b.type]?.single).map(b => b.type));
    const tipos = BLOCK_TYPE_IDS.filter(t => !(BLOCK_TYPES[t].single && singles.has(t)));

    const addBlock = async () => {
        try { const r = await api<{ block: SiteBlock }>(`/admin/new-block?type=${nuevoTipo}`); setPage(pg => ({ ...pg, blocks: [...pg.blocks, r.block] })); setSel(r.block.id); }
        catch (e: any) { toast.error(e?.message || 'No se pudo agregar.'); }
    };
    const addPage = async () => {
        const title = window.prompt('Nombre de la página nueva (por ejemplo: Condiciones del servicio)');
        if (!title?.trim()) return;
        try { const r = await api<{ page: SitePage }>(`/admin/new-page?title=${encodeURIComponent(title.trim())}`); update(s => ({ ...s, pages: [...s.pages, r.page] })); setPageId(r.page.id); setSel(r.page.blocks[0]?.id || ''); }
        catch (e: any) { toast.error(e?.message || 'No se pudo crear la página.'); }
    };
    const removePage = () => {
        if (isHome || !window.confirm(`¿Eliminar la página «${page.title}» del borrador? La versión publicada no cambia hasta publicar.`)) return;
        update(s => ({ ...s, pages: s.pages.filter(x => x.id !== page.id) })); setPageId(site.pages[0].id); setSel(site.pages[0].blocks[0]?.id || '');
    };
    const removeBlock = (id: string) => { if (!window.confirm('¿Quitar este contenedor de la página? Podrás volver a agregarlo.')) return; setPage(pg => ({ ...pg, blocks: pg.blocks.filter(b => b.id !== id) })); if (sel === id) setSel(''); };
    const nota = block ? p.notes[block.id] : null;

    return (
        <div className="space-y-5">
            <Tarjeta title="Páginas" actions={!ro ? <button type="button" className={btnSecundario} onClick={addPage}><FilePlus2 className="w-4 h-4" /> Nueva página</button> : null}>
                <div className="flex flex-wrap gap-2" role="tablist" aria-label="Páginas del sitio">
                    {site.pages.map((pg, i) => <button key={pg.id} type="button" role="tab" aria-selected={pg.id === page.id} onClick={() => { setPageId(pg.id); setSel(pg.blocks[0]?.id || ''); }} className={`rounded-full px-4 py-1.5 text-sm font-semibold border ${pg.id === page.id ? 'bg-rotary-blue text-white border-rotary-blue' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'} ${pg.enabled ? '' : 'opacity-60'}`}>{pg.title}<span className="font-normal opacity-70"> · /{i === 0 ? '' : pg.slug}</span></button>)}
                </div>
                {!isHome ? (
                    <div className="grid md:grid-cols-4 gap-3 mt-4 pt-4 border-t border-gray-100">
                        <Campo label="Título de la página"><input className={campo} value={page.title} disabled={ro} onChange={e => setPage(pg => ({ ...pg, title: e.target.value }))} /></Campo>
                        <Campo label="Dirección" hint={`clubplatform.org/${page.slug} · admite hasta 3 niveles, por ejemplo soluciones/distritos`}><input className={campo} value={page.slug} disabled={ro} onChange={e => setPage(pg => ({ ...pg, slug: slugifyPathTyping(e.target.value) }))} /></Campo>
                        <Campo label="Nombre en el menú"><input className={campo} value={page.navLabel} disabled={ro} onChange={e => setPage(pg => ({ ...pg, navLabel: e.target.value }))} /></Campo>
                        <div className="space-y-2 self-end"><Toggle checked={page.showInNav} onChange={v => setPage(pg => ({ ...pg, showInNav: v }))} label="Mostrar en el menú" /><Toggle checked={page.enabled} onChange={v => setPage(pg => ({ ...pg, enabled: v }))} label="Página activa" /></div>
                        {!ro ? <button type="button" className="text-xs text-rose-600 hover:underline justify-self-start md:col-span-4" onClick={removePage}>Eliminar esta página</button> : null}
                    </div>
                ) : <p className="text-[11px] text-gray-500 mt-3">La portada es la dirección principal del sitio («/»). Su título y descripción para buscadores están en la pestaña «SEO».</p>}
            </Tarjeta>

            <div className="grid lg:grid-cols-[320px_1fr] gap-5 items-start">
                <Tarjeta title="Contenedores" className="lg:sticky lg:top-4">
                    <ol className="space-y-1.5">
                        {page.blocks.map((b, i) => {
                            const n = p.notes[b.id];
                            return (
                                <li key={b.id} className={`rounded-xl border px-2.5 py-2 flex items-center gap-1.5 ${sel === b.id ? 'border-rotary-blue bg-sky-50' : 'border-gray-100'} ${b.enabled ? '' : 'opacity-60'}`}>
                                    <button type="button" className="flex-1 text-left min-w-0" onClick={() => setSel(b.id)}>
                                        <span className="block text-sm font-semibold text-gray-900 truncate">{i + 1}. {b.name}</span>
                                        <span className="block text-[11px] text-gray-500 truncate">{BLOCK_TYPES[b.type]?.label}{!b.enabled ? ' · oculto' : n && !n.ready ? ' · no se publica aún' : ''}</span>
                                    </button>
                                    {n && b.enabled && (!n.ready || n.notes.length) ? <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" aria-label="Tiene avisos" /> : null}
                                    <button type="button" className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30" disabled={ro} onClick={() => setPage(pg => ({ ...pg, blocks: pg.blocks.map(x => (x.id === b.id ? { ...x, enabled: !x.enabled } : x)) }))} aria-label={b.enabled ? `Ocultar ${b.name}` : `Mostrar ${b.name}`}>{b.enabled ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}</button>
                                    <span className="flex flex-col">
                                        <button type="button" className="p-0.5 text-gray-400 hover:text-gray-700 disabled:opacity-30" disabled={ro || i === 0} onClick={() => setPage(pg => ({ ...pg, blocks: move(pg.blocks, i, -1) }))} aria-label={`Subir ${b.name}`}><ArrowUp className="w-3.5 h-3.5" /></button>
                                        <button type="button" className="p-0.5 text-gray-400 hover:text-gray-700 disabled:opacity-30" disabled={ro || i === page.blocks.length - 1} onClick={() => setPage(pg => ({ ...pg, blocks: move(pg.blocks, i, 1) }))} aria-label={`Bajar ${b.name}`}><ArrowDown className="w-3.5 h-3.5" /></button>
                                    </span>
                                </li>
                            );
                        })}
                    </ol>
                    {!ro ? (
                        <div className="flex gap-2 mt-4">
                            <select className={campo} value={tipos.includes(nuevoTipo) ? nuevoTipo : tipos[0]} onChange={e => setNuevoTipo(e.target.value)} aria-label="Tipo de contenedor">{tipos.map(t => <option key={t} value={t}>{BLOCK_TYPES[t].label}</option>)}</select>
                            <button type="button" className={btnSecundario} onClick={addBlock} aria-label="Agregar contenedor"><Plus className="w-4 h-4" /></button>
                        </div>
                    ) : null}
                </Tarjeta>

                {!block ? <Tarjeta><p className="text-sm text-gray-500">Elige un contenedor de la lista para editarlo.</p></Tarjeta> : (
                    <Tarjeta title={block.name} actions={!ro ? <button type="button" className="text-xs text-rose-600 hover:underline inline-flex items-center gap-1" onClick={() => removeBlock(block.id)}><Trash2 className="w-3.5 h-3.5" /> Quitar</button> : null}>
                        <p className="text-xs text-gray-500 -mt-2 mb-4">{BLOCK_TYPES[block.type]?.help}</p>
                        {nota && (!nota.ready || nota.notes.length) ? <div className="rounded-xl bg-amber-50 border border-amber-100 text-amber-900 text-xs px-3 py-2 mb-4">{nota.notes.join(' ') || 'Faltan datos: este contenedor no se mostrará en público.'}<span className="block text-amber-800/70 mt-0.5">Los avisos se actualizan al guardar.</span></div> : null}
                        <div className="grid md:grid-cols-2 xl:grid-cols-5 gap-3 mb-5 pb-5 border-b border-gray-100">
                            <Campo label="Nombre interno"><input className={campo} value={block.name} disabled={ro} onChange={e => setBlock('name', e.target.value)} /></Campo>
                            {/* «Cómo trabajamos» tiene su propio tono y su propia composición (v4.1378). */}
                            {block.type !== 'process' ? <Campo label="Fondo"><select className={campo} value={block.style.background} disabled={ro} onChange={e => setBlock('style.background', e.target.value)}>{BACKGROUNDS.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}</select></Campo> : null}
                            {block.type !== 'process' ? <Campo label="Alineación"><select className={campo} value={block.style.align} disabled={ro} onChange={e => setBlock('style.align', e.target.value)}><option value="left">Izquierda</option><option value="center">Centrada</option></select></Campo> : null}
                            <Campo label="Espaciado"><select className={campo} value={block.style.spacing} disabled={ro} onChange={e => setBlock('style.spacing', e.target.value)}>{SPACINGS.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}</select></Campo>
                            {block.type !== 'talent' ? <Campo label="Animación"><select className={campo} value={block.style.animation} disabled={ro} onChange={e => setBlock('style.animation', e.target.value)}>{ANIMATIONS.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}</select></Campo> : null}
                            {['hero', 'about', 'feature'].includes(block.type) ? <Campo label="Lado de la imagen"><select className={campo} value={block.style.imageSide} disabled={ro} onChange={e => setBlock('style.imageSide', e.target.value)}><option value="right">Derecha</option><option value="left">Izquierda</option></select></Campo> : null}
                        </div>
                        <BlockFields block={block} set={setBlock} page={page} pages={site.pages} ro={ro} accentHex={ACCENTS.find(a => a.id === site.settings.accent)?.hex || '#E29C00'} onShowBlocks={ids => setPage(pg => ({ ...pg, blocks: pg.blocks.map(x => (ids.includes(x.id) ? { ...x, enabled: true } : x)) }))} />
                        {!ro ? <div className="mt-5"><Asistente block={block} disabled={ro} onApply={b => setPage(pg => ({ ...pg, blocks: pg.blocks.map(x => (x.id === block.id ? { ...x, content: b.content } : x)) }))} /></div> : null}
                        <p className="text-[11px] text-gray-400 mt-4">Ancla pública: #{block.id}</p>
                    </Tarjeta>
                )}
            </div>
        </div>
    );
};

export default EditorTab;
