/**
 * Sitio web de Club Platform — campos de «Tecnología al servicio del talento
 * rotario» (Bloque 04, v4.1431.0).
 *
 * Textos (antetítulo, titular, fragmento destacado, descripción, cierre), las
 * dos fotografías de la Biblioteca con texto alternativo, encuadre y
 * visibilidad propios, los beneficios (agregar, editar, quitar, reordenar,
 * activar) y la presentación con colores de LISTA CERRADA de la identidad.
 *
 * Todo vive en el borrador en memoria: no llega al público hasta publicar. Las
 * fotos que faltan se muestran como marcadores SÓLO en la vista previa.
 */
import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, ImageOff, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { setPath } from './api';
import { Campo, campo, btnSecundario, Toggle, ImageField } from '../programas/ui';
import PlatformIcon from '../../platform-site/PlatformIcon';
import { ICONS, TALENT_COLORS, TALENT_MOTION, TALENT_SHAPES, TALENT_WIDTHS, type SiteBlock } from '../../../lib/platformSiteSpec';

const area = `${campo} min-h-[90px]`;
const uid = () => `tal-${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0')}`;
const move = <T,>(list: T[], i: number, d: -1 | 1): T[] => { const j = i + d; if (j < 0 || j >= list.length) return list; const a = [...list]; [a[i], a[j]] = [a[j], a[i]]; return a; };
const EMPTY = { url: '', alt: '', focalX: 50, focalY: 50, enabled: true };

const Seccion = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => (
    <fieldset className="rounded-xl border border-gray-100 p-4 space-y-3">
        <legend className="text-xs font-bold text-gray-700 px-1 uppercase tracking-wide">{title}</legend>
        {hint ? <p className="text-[11px] text-gray-500 -mt-1">{hint}</p> : null}
        {children}
    </fieldset>
);

const Opciones = ({ label, value, list, onChange, ro, hint }: { label: string; value: string; list: { id: string; label: string }[]; onChange: (v: string) => void; ro: boolean; hint?: string }) => (
    <Campo label={label} hint={hint}><select className={campo} value={value} disabled={ro} onChange={e => onChange(e.target.value)}>{list.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select></Campo>
);

/** Una fotografía: Biblioteca o subida, texto alternativo, encuadre y visibilidad. */
const FotoField = ({ label, hint, value, onChange, ro }: { label: string; hint: string; value: any; onChange: (v: any) => void; ro: boolean }) => {
    const v = { ...EMPTY, ...(value || {}) };
    return (
        <div className="rounded-xl border border-gray-100 p-3 space-y-3">
            <Toggle checked={v.enabled !== false} onChange={x => onChange({ ...v, enabled: x })} label={`Mostrar: ${label}`} hint={v.enabled === false ? 'Oculta: no se ve ni en la vista previa ni en público.' : undefined} />
            {v.enabled !== false ? (
                <>
                    <div className={ro ? 'pointer-events-none opacity-70' : ''}>
                        <ImageField label={label} value={v.url} onChange={url => onChange({ ...v, url })} alt={v.alt} onAlt={alt => onChange({ ...v, alt })} hint={hint} />
                    </div>
                    {!v.url ? <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-1.5 inline-flex items-center gap-1.5"><ImageOff className="w-3.5 h-3.5" /> Pendiente: en la vista previa se ve un MARCADOR; en público, nada (nunca una foto de relleno).</p> : null}
                    {v.url ? (
                        <div className="grid sm:grid-cols-[96px_1fr] gap-3 items-center">
                            <div className="w-24 h-24 rounded-full overflow-hidden border-2 border-dashed border-amber-400 bg-gray-100"><img src={v.url} alt="" className="w-full h-full object-cover" style={{ objectPosition: `${v.focalX}% ${v.focalY}%` }} /></div>
                            <div className="space-y-2">
                                <label className="block text-[11px] text-gray-600">Encuadre horizontal: {v.focalX}%<input type="range" className="w-full accent-[#17458f]" min={0} max={100} step={5} value={v.focalX} disabled={ro} onChange={e => onChange({ ...v, focalX: Number(e.target.value) })} /></label>
                                <label className="block text-[11px] text-gray-600">Encuadre vertical: {v.focalY}%<input type="range" className="w-full accent-[#17458f]" min={0} max={100} step={5} value={v.focalY} disabled={ro} onChange={e => onChange({ ...v, focalY: Number(e.target.value) })} /></label>
                            </div>
                        </div>
                    ) : null}
                </>
            ) : null}
        </div>
    );
};

/** Un beneficio de la cuadrícula. */
const Beneficio = ({ it, i, total, set, onMove, onRemove, ro }: { it: any; i: number; total: number; set: (k: string, v: any) => void; onMove: (d: -1 | 1) => void; onRemove: () => void; ro: boolean }) => (
    <div className={`rounded-xl border p-3 ${it.enabled === false ? 'border-dashed border-gray-200 bg-gray-50' : 'border-gray-100'}`}>
        <div className="flex items-center justify-between gap-1 mb-2">
            <span className="text-[11px] font-semibold text-gray-400">{i + 1}{it.enabled === false ? ' · desactivado' : ''}</span>
            <span className="flex items-center gap-1">
                <button type="button" className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30" disabled={ro} onClick={() => set('enabled', it.enabled === false)} aria-label={it.enabled === false ? 'Activar beneficio' : 'Desactivar beneficio'}>{it.enabled === false ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
                <button type="button" className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30" disabled={ro || i === 0} onClick={() => onMove(-1)} aria-label="Subir"><ArrowUp className="w-4 h-4" /></button>
                <button type="button" className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30" disabled={ro || i === total - 1} onClick={() => onMove(1)} aria-label="Bajar"><ArrowDown className="w-4 h-4" /></button>
                <button type="button" className="p-1 text-gray-400 hover:text-rose-600 disabled:opacity-30" disabled={ro} onClick={onRemove} aria-label="Quitar"><Trash2 className="w-4 h-4" /></button>
            </span>
        </div>
        <div className="grid sm:grid-cols-2 gap-2">
            <input className={campo} placeholder="Título" maxLength={80} value={it.title} disabled={ro} onChange={e => set('title', e.target.value)} aria-label="Título del beneficio" />
            <div className="flex items-center gap-2">
                <span className="text-rotary-blue shrink-0"><PlatformIcon id={it.icon} className="w-5 h-5" /></span>
                <select className={campo} value={it.icon} disabled={ro} onChange={e => set('icon', e.target.value)} aria-label="Ícono">{ICONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
            </div>
            <textarea className={`${campo} sm:col-span-2`} placeholder="Descripción breve" maxLength={300} value={it.description} disabled={ro} onChange={e => set('description', e.target.value)} aria-label="Descripción del beneficio" />
        </div>
    </div>
);

interface Props {
    block: SiteBlock;
    set: (path: string, v: any) => void;
    ro: boolean;
    /** Los contenedores de la página: para mostrar y restaurar los que este bloque reemplazó. */
    pageBlocks: SiteBlock[];
    onShowBlocks?: (ids: string[]) => void;
}

const TalentFields = ({ block, set, ro, pageBlocks, onShowBlocks }: Props) => {
    const c: any = block.content;
    const items: any[] = c.items || [];
    const setItems = (v: any[]) => set('content.items', v);
    const replaced = (c.replaced || []).map((id: string) => pageBlocks.find(b => b.id === id)).filter(Boolean) as SiteBlock[];
    const hidden = replaced.filter(b => !b.enabled);
    const highlightOk = !c.highlight || String(c.title || '').includes(c.highlight);

    return (
        <div className="space-y-4">
            {replaced.length ? (
                <div className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-xs text-sky-900 space-y-2">
                    <p><strong>Propuesta:</strong> este bloque reemplaza a {replaced.map(b => `«${b.name}»`).join(' y ')}, que dicen lo mismo con otras palabras. {hidden.length ? 'Quedaron OCULTOS en el borrador (no borrados).' : 'Ya están visibles otra vez.'} Lo publicado no cambia hasta publicar. Un enlace del menú que lleve a un bloque oculto deja de mostrarse.</p>
                    {hidden.length && onShowBlocks ? <button type="button" className={btnSecundario} disabled={ro} onClick={() => onShowBlocks(hidden.map(b => b.id))}><RotateCcw className="w-4 h-4" /> Restaurar los bloques reemplazados</button> : null}
                </div>
            ) : null}

            <Seccion title="Textos">
                <Campo label="Antetítulo"><input className={campo} maxLength={80} value={c.eyebrow || ''} disabled={ro} onChange={e => set('content.eyebrow', e.target.value)} /></Campo>
                <Campo label="Titular"><input className={campo} maxLength={160} value={c.title || ''} disabled={ro} onChange={e => set('content.title', e.target.value)} /></Campo>
                <Campo label="Fragmento destacado" hint="Debe aparecer TAL CUAL dentro del titular; va en el color de destaque." error={highlightOk ? undefined : 'Este fragmento no está en el titular: no se destacará nada.'}>
                    <input className={campo} maxLength={120} value={c.highlight || ''} disabled={ro} onChange={e => set('content.highlight', e.target.value)} />
                </Campo>
                <Campo label="Descripción"><textarea className={area} maxLength={900} value={c.description || ''} disabled={ro} onChange={e => set('content.description', e.target.value)} /></Campo>
                <Campo label="Frase de cierre"><textarea className={area} maxLength={300} value={c.closing || ''} disabled={ro} onChange={e => set('content.closing', e.target.value)} /></Campo>
            </Seccion>

            <Seccion title="Fotografías" hint="Personas reales en contexto rotario (la principal, más grande) y una de tecnología al servicio de las personas. Sin robots ni imágenes futuristas, y sólo fotos con permiso de uso: no copies las de rotary.org.">
                <FotoField label="Fotografía principal (personas)" hint="Biblioteca o subida. El texto alternativo es obligatorio para publicar." value={c.imagePrimary} onChange={v => set('content.imagePrimary', v)} ro={ro} />
                <FotoField label="Fotografía secundaria (tecnología)" hint="Más pequeña, superpuesta a la principal. Texto alternativo obligatorio." value={c.imageSecondary} onChange={v => set('content.imageSecondary', v)} ro={ro} />
                <div className="grid sm:grid-cols-2 gap-3">
                    <Opciones label="Forma de las fotografías" value={c.shape || 'circle'} list={TALENT_SHAPES} onChange={v => set('content.shape', v)} ro={ro} />
                    <div className="pt-6"><Toggle checked={c.outlines !== false} onChange={v => set('content.outlines', v)} label="Contornos decorativos discontinuos" /></div>
                </div>
            </Seccion>

            <Seccion title="Beneficios" hint="Sin tarjetas: ícono, título y descripción. Un beneficio desactivado se conserva pero no se muestra.">
                <div className="space-y-3">
                    {items.map((it, i) => (
                        <Beneficio key={it.id || i} it={it} i={i} total={items.length} ro={ro}
                            set={(k, v) => setItems(items.map((x, j) => (j === i ? setPath(x, k, v) : x)))}
                            onMove={d => setItems(move(items, i, d))}
                            onRemove={() => setItems(items.filter((_, j) => j !== i))} />
                    ))}
                    {items.length < 9 ? <button type="button" className={btnSecundario} disabled={ro} onClick={() => setItems([...items, { id: uid(), icon: 'check', title: '', description: '', enabled: true }])}><Plus className="w-4 h-4" /> Agregar beneficio</button> : <p className="text-[11px] text-gray-500">Máximo 9.</p>}
                </div>
            </Seccion>

            <Seccion title="Presentación" hint="Colores de la identidad (lista cerrada). Sobre un fondo claro, el bloque usa los colores del sitio: texto oscuro e íconos azules.">
                <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    <Opciones label="Color del titular" value={c.titleColor || 'white'} list={TALENT_COLORS.title} onChange={v => set('content.titleColor', v)} ro={ro} />
                    <Opciones label="Color del fragmento destacado" value={c.highlightColor || 'gold'} list={TALENT_COLORS.highlight} onChange={v => set('content.highlightColor', v)} ro={ro} />
                    <Opciones label="Color de la descripción" value={c.textColor || 'soft'} list={TALENT_COLORS.text} onChange={v => set('content.textColor', v)} ro={ro} />
                    <Opciones label="Color de los íconos" value={c.iconColor || 'sky'} list={TALENT_COLORS.icon} onChange={v => set('content.iconColor', v)} ro={ro} />
                    <Opciones label="Color de la decoración" value={c.decorColor || 'gold'} list={TALENT_COLORS.decor} onChange={v => set('content.decorColor', v)} ro={ro} hint="Antetítulo, contornos, arco y acentos." />
                    <Opciones label="Columnas de beneficios (escritorio)" value={String(c.columns || 3)} list={[{ id: '3', label: '3 columnas (3 × 2)' }, { id: '2', label: '2 columnas' }]} onChange={v => set('content.columns', Number(v))} ro={ro} hint="En tableta, 2; en el móvil, 1." />
                    <Opciones label="Ancho máximo" value={c.maxWidth || 'standard'} list={TALENT_WIDTHS} onChange={v => set('content.maxWidth', v)} ro={ro} />
                    <Opciones label="Intensidad de la animación" value={c.motion || 'subtle'} list={TALENT_MOTION} onChange={v => set('content.motion', v)} ro={ro} hint="Con «Reducir movimiento» en el dispositivo, nada se mueve." />
                    <div className="pt-6"><Toggle checked={c.decor !== false} onChange={v => set('content.decor', v)} label="Decoración geométrica (círculo y arco punteado)" /></div>
                </div>
            </Seccion>
        </div>
    );
};

export default TalentFields;
