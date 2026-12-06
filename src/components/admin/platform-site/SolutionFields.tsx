/**
 * Sitio web de Club Platform — campos de los contenedores de las PÁGINAS DE
 * SOLUCIONES (v4.1437.0): Propósito, Soluciones y capacidades, Rotary en
 * Acción, Experiencias reales y Acompañamiento.
 *
 * El antetítulo, el título y la descripción los pinta `BlockFields` como en
 * cualquier contenedor; aquí va lo propio de cada tipo. Los ayudantes del
 * editor (listas, íconos, imágenes y botones) llegan en `parts` para no
 * importarse en círculo con `EditorTab`.
 *
 * Reglas del módulo que este editor hace visibles: una capacidad sólo se
 * publica VERIFICADA, una experiencia sólo AUTORIZADA, y un asistente de IA
 * dice su estado real (disponible, en piloto o próximamente).
 */
import type { ComponentType, ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Campo, campo, Toggle } from '../programas/ui';
import { ASSISTANT_STATUSES, type SiteBlock, type SiteButton } from '../../../lib/platformSiteSpec';

const area = `${campo} min-h-[90px]`;
const uid = (p: string) => `${p}-${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0')}`;
const EMPTY_BTN: SiteButton = { label: '', icon: '', variant: 'primary', action: { type: 'none', target: '' } };
const EMPTY_IMG = { url: '', alt: '', focalX: 50, focalY: 50 };

export interface SolutionFieldParts {
    Lista: ComponentType<{ items: any[]; render: (it: any, set: (k: string, v: any) => void, i: number) => ReactNode; onChange: (items: any[]) => void; make: () => any; addLabel: string; max: number; disabled?: boolean }>;
    IconSelect: ComponentType<{ value: string; onChange: (v: string) => void; disabled?: boolean }>;
    ImageEditor: ComponentType<{ value: any; onChange: (v: any) => void; label?: string; hint?: ReactNode; disabled?: boolean }>;
    /** Pinta el editor de un botón con la página y las páginas del sitio ya puestas (función, no componente). */
    boton: (value: SiteButton, onChange: (b: SiteButton) => void, label: string) => ReactNode;
}

const Seccion = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => (
    <fieldset className="rounded-xl border border-gray-100 p-4 space-y-3">
        <legend className="text-xs font-bold text-gray-700 px-1 uppercase tracking-wide">{title}</legend>
        {hint ? <p className="text-[11px] text-gray-500 -mt-1">{hint}</p> : null}
        {children}
    </fieldset>
);

const Sello = ({ on, yes, no, onChange, ro }: { on: boolean; yes: string; no: string; onChange: (v: boolean) => void; ro: boolean }) => (
    <label className={`flex items-center gap-2 text-sm font-medium rounded-lg px-3 py-2 ${on ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
        <input type="checkbox" checked={on} disabled={ro} onChange={e => onChange(e.target.checked)} /><ShieldCheck className="w-4 h-4" /> {on ? yes : no}
    </label>
);

interface Props { block: SiteBlock; set: (path: string, v: any) => void; ro: boolean; parts: SolutionFieldParts }

const PurposeFields = ({ block, set, ro, parts }: Props) => {
    const c: any = block.content; const { Lista, IconSelect, ImageEditor } = parts;
    return (<>
        <Campo label="Frase destacada" hint="Aparece con una barra dorada bajo el texto."><textarea className={area} value={c.highlight || ''} disabled={ro} onChange={e => set('content.highlight', e.target.value)} /></Campo>
        <ImageEditor value={c.image} onChange={v => set('content.image', v)} label="Fotografía real" hint="Una foto real de personas rotarias. Sin foto, el texto ocupa el ancho; nunca una imagen de relleno." disabled={ro} />
        <Seccion title="Comparación de comunicaciones">
            <Toggle checked={c.channelsEnabled !== false} onChange={v => set('content.channelsEnabled', v)} label="Mostrar la comparación" />
            {c.channelsEnabled !== false ? (<>
                <Campo label="Título"><input className={campo} value={c.channelsTitle || ''} disabled={ro} onChange={e => set('content.channelsTitle', e.target.value)} /></Campo>
                <Campo label="Introducción"><textarea className={area} value={c.channelsIntro || ''} disabled={ro} onChange={e => set('content.channelsIntro', e.target.value)} /></Campo>
                <Lista items={c.channels || []} max={2} disabled={ro} addLabel="Agregar columna" make={() => ({ id: uid('canal'), icon: 'users', title: '', subtitle: '', audiences: '', contents: '', purpose: '' })} onChange={v => set('content.channels', v)}
                    render={(it, s) => (<div className="space-y-2">
                        <div className="grid sm:grid-cols-2 gap-2"><input className={campo} placeholder="Título" value={it.title} disabled={ro} onChange={e => s('title', e.target.value)} /><IconSelect value={it.icon} onChange={v => s('icon', v)} disabled={ro} /></div>
                        <input className={campo} placeholder="Subtítulo" value={it.subtitle} disabled={ro} onChange={e => s('subtitle', e.target.value)} />
                        <textarea className={campo} placeholder="Públicos" value={it.audiences} disabled={ro} onChange={e => s('audiences', e.target.value)} />
                        <textarea className={campo} placeholder="Contenidos" value={it.contents} disabled={ro} onChange={e => s('contents', e.target.value)} />
                        <textarea className={campo} placeholder="Propósito" value={it.purpose} disabled={ro} onChange={e => s('purpose', e.target.value)} />
                    </div>)} />
                <Campo label="Cierre: título"><input className={campo} value={c.closingTitle || ''} disabled={ro} onChange={e => set('content.closingTitle', e.target.value)} /></Campo>
                <Campo label="Cierre: texto"><textarea className={area} value={c.closingText || ''} disabled={ro} onChange={e => set('content.closingText', e.target.value)} /></Campo>
            </>) : null}
        </Seccion>
    </>);
};

const CapabilitiesFields = ({ block, set, ro, parts }: Props) => {
    const c: any = block.content; const ai = c.ai || {}; const { Lista, IconSelect } = parts; const p = parts;
    return (<>
        <Campo label="Texto para desplegar el detalle"><input className={campo} maxLength={40} value={c.moreLabel || ''} disabled={ro} onChange={e => set('content.moreLabel', e.target.value)} placeholder="Ver capacidades" /></Campo>
        <Campo label="Categorías" hint="Sólo las VERIFICADAS se publican. Marca una categoría cuando hayas comprobado que lo que dice está disponible hoy; lo que está en desarrollo puede quedar redactado sin anunciarse.">
            <Lista items={c.items || []} max={12} disabled={ro} addLabel="Agregar categoría" make={() => ({ id: uid('cap'), icon: 'layers', title: '', summary: '', details: '', link: EMPTY_BTN, verified: false })} onChange={v => set('content.items', v)}
                render={(it, s) => (<div className="space-y-2">
                    <div className="grid sm:grid-cols-2 gap-2"><input className={campo} placeholder="Título" value={it.title} disabled={ro} onChange={e => s('title', e.target.value)} /><IconSelect value={it.icon} onChange={v => s('icon', v)} disabled={ro} /></div>
                    <textarea className={campo} placeholder="Resumen" value={it.summary} disabled={ro} onChange={e => s('summary', e.target.value)} />
                    <textarea className={area} placeholder="Capacidades (una por línea): se despliegan" value={it.details} disabled={ro} onChange={e => s('details', e.target.value)} />
                    <Sello on={Boolean(it.verified)} yes="Categoría verificada: se publica" no="Sin verificar: no se publica" onChange={v => s('verified', v)} ro={ro} />
                    <details className="text-sm"><summary className="cursor-pointer text-xs font-semibold text-gray-600">Enlace de ampliación (opcional)</summary><div className="mt-2">{p.boton(it.link, b => s('link', b), "Enlace")}</div></details>
                </div>)} />
        </Campo>
        <Seccion title="Esquema de inteligencia artificial" hint="Equipo → inteligencia institucional → asistentes. Acompaña a la categoría elegida: si ella no se publica, el esquema tampoco.">
            <Toggle checked={ai.enabled !== false} onChange={v => set('content.ai.enabled', v)} label="Mostrar el esquema" />
            {ai.enabled !== false ? (<>
                <Campo label="Categoría a la que acompaña">
                    <select className={campo} value={ai.itemId || ''} disabled={ro} onChange={e => set('content.ai.itemId', e.target.value)}>
                        <option value="">Ninguna (se muestra siempre)</option>
                        {(c.items || []).map((it: any) => <option key={it.id} value={it.id}>{it.title || it.id}</option>)}
                    </select>
                </Campo>
                <div className="grid sm:grid-cols-2 gap-2">
                    <Campo label="Título"><input className={campo} value={ai.title || ''} disabled={ro} onChange={e => set('content.ai.title', e.target.value)} /></Campo>
                    <Campo label="Introducción"><input className={campo} value={ai.intro || ''} disabled={ro} onChange={e => set('content.ai.intro', e.target.value)} /></Campo>
                    <Campo label="Equipo: título"><input className={campo} value={ai.teamTitle || ''} disabled={ro} onChange={e => set('content.ai.teamTitle', e.target.value)} /></Campo>
                    <Campo label="Equipo: texto"><input className={campo} value={ai.teamText || ''} disabled={ro} onChange={e => set('content.ai.teamText', e.target.value)} /></Campo>
                    <Campo label="Núcleo: título"><input className={campo} value={ai.coreTitle || ''} disabled={ro} onChange={e => set('content.ai.coreTitle', e.target.value)} /></Campo>
                    <Campo label="Núcleo: texto"><input className={campo} value={ai.coreText || ''} disabled={ro} onChange={e => set('content.ai.coreText', e.target.value)} /></Campo>
                </div>
                <Campo label="Asistentes" hint="Indica el estado REAL: «En piloto» y «Próximamente» se muestran con su etiqueta; nunca como si estuvieran operativos.">
                    <Lista items={ai.assistants || []} max={8} disabled={ro} addLabel="Agregar asistente" make={() => ({ id: uid('ia'), icon: 'bot', title: '', text: '', status: 'upcoming' })} onChange={v => set('content.ai.assistants', v)}
                        render={(it, s) => (<div className="grid sm:grid-cols-2 gap-2">
                            <input className={campo} placeholder="Nombre" value={it.title} disabled={ro} onChange={e => s('title', e.target.value)} />
                            <IconSelect value={it.icon} onChange={v => s('icon', v)} disabled={ro} />
                            <input className={campo} placeholder="Qué hace" value={it.text} disabled={ro} onChange={e => s('text', e.target.value)} />
                            <select className={campo} value={it.status} disabled={ro} onChange={e => s('status', e.target.value)} aria-label="Estado">{ASSISTANT_STATUSES.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
                        </div>)} />
                </Campo>
                <Campo label="Frase de cierre"><input className={campo} value={ai.closing || ''} disabled={ro} onChange={e => set('content.ai.closing', e.target.value)} /></Campo>
            </>) : null}
        </Seccion>
    </>);
};

const EcosystemFields = ({ block, set, ro, parts }: Props) => {
    const c: any = block.content; const { Lista } = parts; const p = parts;
    const t = (k: string, label: string, max = 40) => <Campo label={label}><input className={campo} maxLength={max} value={c[k] || ''} disabled={ro} onChange={e => set(`content.${k}`, e.target.value)} /></Campo>;
    return (<>
        <Seccion title="Diagrama" hint="Un distrito en el centro conectado con seis clubes. Los textos del centro son cortos para que quepan en el círculo.">
            <div className="grid sm:grid-cols-2 gap-2">
                {t('centerTitle', 'Centro: título')}{t('centerSubtitle', 'Centro: subtítulo')}{t('centerLabel', 'Centro: etiqueta dorada')}{t('centerCaption', 'Centro: leyenda')}
                {t('nodeLabel', 'Nombre de cada club', 30)}<span />
                {t('leftLabel', 'Rótulo izquierdo')}{t('rightLabel', 'Rótulo derecho')}
            </div>
            <Toggle checked={c.motion !== false} onChange={v => set('content.motion', v)} label="Animación sutil (pulsos y recorrido)" hint="Se detiene sola con «Reducir movimiento» del dispositivo y cuando el bloque no está en pantalla." />
        </Seccion>
        <Campo label="Recorrido (hasta 5 pasos)" hint="La animación ilumina un paso a la vez; la lista siempre se lee completa.">
            <Lista items={c.steps || []} max={5} disabled={ro} addLabel="Agregar paso" make={() => ({ id: uid('flujo'), title: '', text: '' })} onChange={v => set('content.steps', v)}
                render={(it, s) => (<div className="space-y-2"><input className={campo} placeholder="Título" value={it.title} disabled={ro} onChange={e => s('title', e.target.value)} /><textarea className={campo} placeholder="Descripción" value={it.text} disabled={ro} onChange={e => s('text', e.target.value)} /></div>)} />
        </Campo>
        <Campo label="Lo que circula (uno por línea)"><textarea className={area} value={c.contentTypes || ''} disabled={ro} onChange={e => set('content.contentTypes', e.target.value)} /></Campo>
        {t('message', 'Mensaje destacado', 200)}
        <Campo label="Nota de autorización" hint="Recuerda que nada se publica sin la aprobación del equipo autorizado."><input className={campo} maxLength={240} value={c.note || ''} disabled={ro} onChange={e => set('content.note', e.target.value)} /></Campo>
        {p.boton(c.button, b => set('content.button', b), "Botón")}
    </>);
};

const CasesFields = ({ block, set, ro, parts }: Props) => {
    const c: any = block.content; const { Lista, ImageEditor } = parts; const p = parts;
    return (
        <Campo label="Experiencias" hint="Sólo casos REALES. Una experiencia se publica cuando el equipo confirma que es real y que la organización autorizó mostrarla. Sin cifras ni testimonios que no estén documentados.">
            <Lista items={c.items || []} max={6} disabled={ro} addLabel="Agregar experiencia" make={() => ({ id: uid('caso'), image: EMPTY_IMG, title: '', organization: '', description: '', capabilities: '', link: EMPTY_BTN, authorized: false })} onChange={v => set('content.items', v)}
                render={(it, s) => (<div className="space-y-2">
                    <div className="grid sm:grid-cols-2 gap-2"><input className={campo} placeholder="Título" value={it.title} disabled={ro} onChange={e => s('title', e.target.value)} /><input className={campo} placeholder="Organización" value={it.organization} disabled={ro} onChange={e => s('organization', e.target.value)} /></div>
                    <textarea className={campo} placeholder="Descripción" value={it.description} disabled={ro} onChange={e => s('description', e.target.value)} />
                    <textarea className={campo} placeholder="Capacidades implementadas (una por línea)" value={it.capabilities} disabled={ro} onChange={e => s('capabilities', e.target.value)} />
                    <Sello on={Boolean(it.authorized)} yes="Real y autorizada: se publica" no="Sin autorizar: no se publica" onChange={v => s('authorized', v)} ro={ro} />
                    <details className="text-sm"><summary className="cursor-pointer text-xs font-semibold text-gray-600">Captura real y enlace</summary><div className="space-y-2 mt-2"><ImageEditor value={it.image} onChange={v => s('image', v)} label="Captura real (opcional)" hint="Sólo capturas reales del sitio; nunca simuladas." disabled={ro} />{p.boton(it.link, b => s('link', b), "Enlace")}</div></details>
                </div>)} />
        </Campo>
    );
};

const SupportFields = ({ block, set, ro, parts }: Props) => {
    const c: any = block.content; const k = c.continuity || {}; const { Lista, IconSelect, ImageEditor } = parts; const p = parts;
    const kt = (f: string, label: string) => <Campo label={label}><input className={campo} value={k[f] || ''} disabled={ro} onChange={e => set(`content.continuity.${f}`, e.target.value)} /></Campo>;
    return (<>
        <ImageEditor value={c.image} onChange={v => set('content.image', v)} label="Fotografía real" hint="Una sesión real de acompañamiento o capacitación. Sin foto, el texto ocupa el ancho." disabled={ro} />
        <Campo label="Pilares">
            <Lista items={c.pillars || []} max={4} disabled={ro} addLabel="Agregar pilar" make={() => ({ id: uid('pilar'), icon: 'check', title: '', text: '' })} onChange={v => set('content.pillars', v)}
                render={(it, s) => (<div className="grid sm:grid-cols-2 gap-2"><input className={campo} placeholder="Título" value={it.title} disabled={ro} onChange={e => s('title', e.target.value)} /><IconSelect value={it.icon} onChange={v => s('icon', v)} disabled={ro} /><textarea className={`${campo} sm:col-span-2`} placeholder="Descripción" value={it.text} disabled={ro} onChange={e => s('text', e.target.value)} /></div>)} />
        </Campo>
        <Seccion title="Continuidad entre periodos">
            <Toggle checked={k.enabled !== false} onChange={v => set('content.continuity.enabled', v)} label="Mostrar el diagrama de continuidad" />
            {k.enabled !== false ? (<>
                {kt('title', 'Título')}
                <Campo label="Descripción"><textarea className={area} value={k.description || ''} disabled={ro} onChange={e => set('content.continuity.description', e.target.value)} /></Campo>
                <div className="grid sm:grid-cols-2 gap-2">{kt('periodLabel', 'Rótulo de cada periodo')}{kt('periodCaption', 'Leyenda de cada periodo')}{kt('baseTitle', 'Base común: título')}</div>
                <Campo label="Base común: elementos (uno por línea)"><textarea className={area} value={k.baseItems || ''} disabled={ro} onChange={e => set('content.continuity.baseItems', e.target.value)} /></Campo>
                {kt('caption', 'Frase bajo el diagrama')}
            </>) : null}
        </Seccion>
        <Seccion title="Llamado final" hint="«Solicitar una propuesta» usa el formulario de contacto del sitio y «Agendar una presentación», la agenda de capacitación: no se crean formularios nuevos.">
            <Campo label="Título"><input className={campo} value={c.ctaTitle || ''} disabled={ro} onChange={e => set('content.ctaTitle', e.target.value)} /></Campo>
            {p.boton(c.buttons?.[0], b => set('content.buttons', [b, c.buttons?.[1] || EMPTY_BTN]), "Botón principal")}
            {p.boton(c.buttons?.[1], b => set('content.buttons', [c.buttons?.[0] || EMPTY_BTN, b]), "Botón secundario")}
        </Seccion>
    </>);
};

/** Los campos propios del contenedor de soluciones (o nada si el tipo no es uno de ellos). */
const SolutionFields = (props: Props) => {
    switch (props.block.type) {
        case 'purpose': return <PurposeFields {...props} />;
        case 'capabilities': return <CapabilitiesFields {...props} />;
        case 'ecosystem': return <EcosystemFields {...props} />;
        case 'cases': return <CasesFields {...props} />;
        case 'support': return <SupportFields {...props} />;
        default: return null;
    }
};

export default SolutionFields;
