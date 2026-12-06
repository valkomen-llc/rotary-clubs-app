/**
 * Sitio web de Club Platform — los contenedores de las PÁGINAS DE SOLUCIONES
 * (v4.1437.0). La primera es «Soluciones → Distritos» (`/soluciones/distritos`).
 *
 *   · `purpose`      Propósito: relato + fotografía real + dos columnas
 *                    comparables (comunicación interna / externa).
 *   · `capabilities` Categorías con detalle desplegable y el esquema
 *                    «equipo → inteligencia institucional → asistentes».
 *   · `ecosystem`    Rotary en Acción: animación vectorial del distrito con
 *                    sus clubes (SVG + CSS, sin librerías).
 *   · `cases`        Experiencias reales (sólo las autorizadas llegan aquí).
 *   · `support`      Acompañamiento, continuidad entre periodos y llamado final.
 *
 * Usan los MISMOS patrones del renderizador (`Section`, botones, imágenes,
 * enlaces), que `PlatformSiteView` les pasa en `parts` para no importarse en
 * círculo. Nada de medidas ni colores propios fuera de la identidad: azul
 * Rotary, celeste, dorado #F7A81B, texturas del tema y Open Sans heredada.
 *
 * Movimiento: todo se detiene con «Reducir movimiento», con la animación
 * apagada desde el editor o fuera de la pantalla. Lo que se anima nunca es
 * información que no esté también escrita (los pasos se leen en la lista).
 * Todos los componentes van FUERA del principal (regla del repositorio).
 */
import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { ArrowDown, ArrowRight, ArrowUpDown, Check, ChevronDown, ShieldCheck } from 'lucide-react';
import PlatformIcon from './PlatformIcon';
import { isDarkBackground, type ResolvedBlock, type ResolvedButton, type ResolvedImage } from '../../lib/platformSiteSpec';

export interface SolutionCtx { accent: string; preview: boolean; previewToken?: string }
export interface SolutionParts {
    Section: ComponentType<{ block: ResolvedBlock; children: ReactNode; className?: string }>;
    SiteButton: ComponentType<{ b: ResolvedButton | null; dark: boolean; ctx: SolutionCtx; className?: string }>;
    SiteImage: ComponentType<{ img: ResolvedImage | null; className?: string; rounded?: string }>;
    SmartLink: ComponentType<{ b: ResolvedButton; className?: string; style?: CSSProperties; children: ReactNode; onNavigate?: () => void }>;
}
interface Props { block: ResolvedBlock; ctx: SolutionCtx; parts: SolutionParts }

const GOLD = '#F7A81B';
const reduced = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const paragraphs = (v: string) => String(v || '').split(/\n{2,}/).map(x => x.trim()).filter(Boolean);
const LINK = 'inline-flex items-center gap-1 font-bold text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-rotary-gold rounded';

/** ¿Está en pantalla? Para pausar la animación cuando nadie la ve. */
const useOnScreen = <T extends Element>() => {
    const ref = useRef<T>(null);
    const [on, setOn] = useState(false);
    useEffect(() => {
        if (!ref.current || typeof IntersectionObserver === 'undefined') { setOn(true); return; }
        const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold: 0.15 });
        io.observe(ref.current);
        return () => io.disconnect();
    }, []);
    return { ref, on };
};

/** Un paso que avanza solo mientras el bloque se ve; quieto con «Reducir movimiento». */
const useCycle = (length: number, ms: number, running: boolean) => {
    const [i, setI] = useState(0);
    const [n, setN] = useState(0);
    useEffect(() => {
        if (!running || length < 2) return;
        const t = setInterval(() => setI(x => { const next = (x + 1) % length; if (next === 0) setN(k => k + 1); return next; }), ms);
        return () => clearInterval(t);
    }, [running, length, ms]);
    return { i, n };
};

const Eyebrow = ({ text, dark, center }: { text?: string; dark: boolean; center?: boolean }) => (text ? <p className={`text-[11px] sm:text-xs font-bold tracking-[0.18em] uppercase mb-4 ${dark ? 'text-sky-200' : 'text-rotary-blue'} ${center ? 'text-center' : ''}`}>{text}</p> : null);

/** Antetítulo, título (el H2 del bloque) y descripción por párrafos. */
const SolHeading = ({ block, d, center, big }: { block: ResolvedBlock; d: any; center?: boolean; big?: boolean }) => {
    const dark = isDarkBackground(block.style.background);
    const c = center ?? block.style.align === 'center';
    return (
        <div className={`${c ? 'text-center mx-auto' : ''} max-w-3xl mb-12`}>
            <Eyebrow text={d.eyebrow} dark={dark} center={c} />
            <h2 id={`${block.id}-titulo`} className={`${big ? 'text-3xl md:text-5xl font-semibold tracking-tight' : 'text-3xl md:text-4xl font-light'} leading-tight ${dark ? 'text-white' : 'text-gray-800'}`}>{d.title || block.name}</h2>
            {paragraphs(d.description).map((p, i) => <p key={i} className={`mt-4 text-base md:text-lg leading-relaxed whitespace-pre-line ${dark ? 'text-white/85' : 'text-gray-600'}`}>{p}</p>)}
        </div>
    );
};

/**
 * La analítica que el sitio ya tenga (GA4 por `gtag`). Sin analítica, nada:
 * medir nunca rompe la página. Ningún dato personal: el texto del botón y la
 * página.
 */
export const trackSite = (event: string, params: Record<string, string> = {}) => {
    try {
        const w = window as any;
        if (typeof w.gtag !== 'function') return;
        w.gtag('event', event, { page_path: window.location.pathname, ...params });
    } catch { /* medir nunca rompe la página */ }
};

// ── BLOQUE 02 — Propósito ─────────────────────────────────────────────

const ChannelRow = ({ label, text }: { label: string; text: string }) => (text ? (
    <div className="pt-5 mt-5 border-t border-gray-200/80">
        <dt className="text-[11px] font-bold tracking-[0.14em] uppercase text-rotary-blue">{label}</dt>
        <dd className="mt-1.5 text-gray-700 leading-relaxed">{text}</dd>
    </div>
) : null);

export const PurposeBlock = ({ block, parts }: Props) => {
    const d = block.data; const dark = isDarkBackground(block.style.background); const { Section, SiteImage } = parts;
    const textFirst = block.style.imageSide === 'right';
    return (
        <Section block={block}>
            <div className={`grid grid-cols-1 ${d.image ? 'lg:grid-cols-2' : ''} gap-10 lg:gap-16 items-center`}>
                <div className={`${textFirst ? '' : 'lg:order-2'} ${d.image ? '' : 'max-w-3xl'}`}>
                    <SolHeading block={{ ...block, style: { ...block.style, align: 'left' } }} d={{ ...d, description: '' }} center={false} />
                    <div className="-mt-8">
                        {paragraphs(d.description).map((p, i) => <p key={i} className={`mt-4 text-base md:text-lg leading-relaxed ${dark ? 'text-white/85' : 'text-gray-600'}`}>{p}</p>)}
                        {d.highlight ? <p className={`mt-7 border-l-4 pl-5 text-lg md:text-xl leading-relaxed font-medium ${dark ? 'text-white' : 'text-gray-800'}`} style={{ borderColor: GOLD }}>{d.highlight}</p> : null}
                    </div>
                </div>
                {d.image ? <div className={textFirst ? '' : 'lg:order-1'}><SiteImage img={d.image} rounded="rounded-[40px]" className="aspect-[4/3] object-cover" /></div> : null}
            </div>
            {d.channels?.length ? (
                <div className={`mt-16 md:mt-24 pt-14 border-t ${dark ? 'border-white/15' : 'border-gray-100'}`} data-solution-part="channels">
                    <div className="text-center max-w-3xl mx-auto mb-10">
                        {d.channelsTitle ? <h3 className={`text-2xl md:text-3xl font-light leading-tight ${dark ? 'text-white' : 'text-gray-800'}`}>{d.channelsTitle}</h3> : null}
                        {d.channelsIntro ? <p className={`mt-4 leading-relaxed ${dark ? 'text-white/85' : 'text-gray-600'}`}>{d.channelsIntro}</p> : null}
                    </div>
                    <div className={`grid grid-cols-1 ${d.channels.length > 1 ? 'md:grid-cols-2' : 'max-w-2xl mx-auto'} gap-6`}>
                        {d.channels.map((c: any, i: number) => (
                            <article key={c.id} className="rounded-3xl bg-gray-50 border border-gray-100 p-7 md:p-9 text-left text-gray-900">
                                {/* Iconografía diferenciada: la interna en celeste, la externa en azul lleno. */}
                                <span className={`w-14 h-14 rounded-full flex items-center justify-center ${i === 0 ? 'bg-sky-100 text-rotary-blue' : 'bg-rotary-blue text-white'}`}><PlatformIcon id={c.icon} className="w-7 h-7" /></span>
                                <h4 className="text-xl md:text-2xl font-bold text-gray-900 mt-5">{c.title}</h4>
                                {c.subtitle ? <p className="text-gray-600 mt-1">{c.subtitle}</p> : null}
                                <dl>
                                    <ChannelRow label="Públicos" text={c.audiences} />
                                    <ChannelRow label="Contenidos" text={c.contents} />
                                    <ChannelRow label="Propósito" text={c.purpose} />
                                </dl>
                            </article>
                        ))}
                    </div>
                    {d.closingTitle || d.closingText ? (
                        <div className="text-center max-w-3xl mx-auto mt-10">
                            {d.closingTitle ? <p className={`text-xl md:text-2xl font-semibold ${dark ? 'text-white' : 'text-rotary-blue'}`}>{d.closingTitle}</p> : null}
                            {d.closingText ? <p className={`mt-3 leading-relaxed ${dark ? 'text-white/85' : 'text-gray-600'}`}>{d.closingText}</p> : null}
                        </div>
                    ) : null}
                </div>
            ) : null}
        </Section>
    );
};

// ── BLOQUE 03 — Soluciones y capacidades ──────────────────────────────

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
    pilot: { label: 'En piloto', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    upcoming: { label: 'Próximamente', cls: 'bg-gray-100 text-gray-600 border-gray-200' },
};

const CapabilityCard = ({ it, n, moreLabel, aiAnchor, ctx, parts }: { it: any; n: number; moreLabel: string; aiAnchor: string; ctx: SolutionCtx; parts: SolutionParts }) => {
    const [open, setOpen] = useState(false);
    const panel = `cap-${it.id}-detalle`;
    const { SmartLink } = parts;
    return (
        <li className="bg-white rounded-2xl border border-gray-100 p-6 flex flex-col text-left hover:shadow-lg transition-shadow" data-capability={it.id}>
            <div className="flex items-start justify-between gap-3 mb-4">
                <span className="w-12 h-12 bg-sky-100 rounded-full flex items-center justify-center text-rotary-blue shrink-0"><PlatformIcon id={it.icon} className="w-6 h-6" /></span>
                <span className="text-sm font-light tabular-nums text-gray-400" aria-hidden="true">{String(n).padStart(2, '0')}</span>
            </div>
            <h3 className="text-lg font-bold text-gray-900 leading-snug">{it.title}</h3>
            {it.summary ? <p className="text-gray-600 text-sm leading-relaxed mt-2">{it.summary}</p> : null}
            {ctx.preview && !it.verified ? <p className="mt-3 text-[11px] font-semibold text-amber-700 bg-amber-50 rounded-full px-2.5 py-1 self-start">Sin verificar: no se publica</p> : null}
            {it.details?.length ? (
                <>
                    <button type="button" className={`${LINK} text-rotary-blue hover:text-sky-700 mt-4 self-start`} aria-expanded={open} aria-controls={panel} onClick={() => setOpen(o => !o)}>
                        {open ? 'Ocultar' : moreLabel}<ChevronDown className={`w-4 h-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden />
                    </button>
                    <ul id={panel} hidden={!open} className="mt-3 space-y-1.5 border-t border-gray-100 pt-3">
                        {it.details.map((x: string) => <li key={x} className="flex items-start gap-2 text-sm text-gray-700"><Check className="w-4 h-4 mt-0.5 shrink-0 text-rotary-blue" aria-hidden />{x}</li>)}
                    </ul>
                </>
            ) : null}
            <div className="mt-auto pt-4 flex flex-col gap-2 empty:hidden">
                {aiAnchor ? <a href={`#${aiAnchor}`} className={`${LINK} text-rotary-blue hover:text-sky-700`} onClick={e => { const el = document.getElementById(aiAnchor); if (el) { e.preventDefault(); el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' }); } }}>Ver los asistentes <ArrowRight className="w-4 h-4" aria-hidden /></a> : null}
                {it.link ? <SmartLink b={it.link} className={`${LINK} text-rotary-blue hover:text-sky-700`}>{it.link.label} <ArrowRight className="w-4 h-4" aria-hidden /></SmartLink> : null}
            </div>
        </li>
    );
};

/** El equipo arriba, la inteligencia institucional en medio y los asistentes debajo: la IA apoya, el equipo dirige. */
const AiDiagram = ({ ai, id }: { ai: any; id: string }) => (
    <div id={id} className="scroll-mt-24 mt-14 rounded-3xl bg-white border border-gray-100 shadow-sm p-6 md:p-10 text-left" data-solution-part="ai">
        {ai.title || ai.intro ? (
            <div className="text-center max-w-3xl mx-auto mb-8">
                {ai.title ? <h3 className="text-2xl md:text-3xl font-light text-gray-800 leading-tight">{ai.title}</h3> : null}
                {ai.intro ? <p className="mt-3 text-gray-600 leading-relaxed">{ai.intro}</p> : null}
            </div>
        ) : null}
        <div className="rounded-2xl bg-sky-50 border border-sky-100 text-center px-6 py-6">
            <span className="inline-flex text-rotary-blue"><PlatformIcon id="users" className="w-8 h-8" /></span>
            <p className="text-lg md:text-xl font-bold text-rotary-blue mt-2">{ai.teamTitle || 'Equipo'}</p>
            {ai.teamText ? <p className="text-gray-600 text-sm md:text-base mt-1">{ai.teamText}</p> : null}
        </div>
        <div className="flex justify-center py-2.5 text-gray-400" aria-hidden="true"><ArrowUpDown className="w-5 h-5" /></div>
        <div className="rounded-2xl bg-rotary-navy text-white text-center px-6 py-6">
            <span className="inline-flex" style={{ color: GOLD }}><PlatformIcon id="brain" className="w-8 h-8" /></span>
            <p className="text-lg md:text-xl font-bold mt-2">{ai.coreTitle || 'Inteligencia institucional'}</p>
            {ai.coreText ? <p className="text-white/80 text-sm md:text-base mt-1">{ai.coreText}</p> : null}
        </div>
        <svg className="hidden sm:block w-full h-8 text-slate-300" viewBox="0 0 400 32" preserveAspectRatio="none" aria-hidden="true">
            <path d="M200 0 V32 M110 16 H290 M110 16 V32 M290 16 V32" fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-4 sm:mt-0">
            {ai.assistants.map((a: any) => (
                <li key={a.id} className="rounded-2xl border border-gray-100 p-5 flex flex-col">
                    <span className="text-rotary-blue"><PlatformIcon id={a.icon} className="w-6 h-6" /></span>
                    <p className="font-bold text-gray-900 mt-3">{a.title}</p>
                    {a.text ? <p className="text-sm text-gray-600 mt-1">{a.text}</p> : null}
                    {STATUS_LABEL[a.status] ? <span className={`mt-3 self-start text-[11px] font-semibold rounded-full border px-2.5 py-0.5 ${STATUS_LABEL[a.status].cls}`}>{STATUS_LABEL[a.status].label}</span> : null}
                </li>
            ))}
        </ul>
        {ai.closing ? <p className="mt-8 pt-6 border-t border-gray-100 text-center text-gray-800 font-medium">{ai.closing}</p> : null}
    </div>
);

export const CapabilitiesBlock = ({ block, ctx, parts }: Props) => {
    const d = block.data; const { Section } = parts;
    const aiId = `${block.id}-ia`;
    return (
        <Section block={block}>
            <SolHeading block={block} d={d} />
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-start">
                {d.items.map((it: any, i: number) => <CapabilityCard key={it.id} it={it} n={i + 1} moreLabel={d.moreLabel || 'Ver capacidades'} aiAnchor={d.ai && d.ai.itemId === it.id ? aiId : ''} ctx={ctx} parts={parts} />)}
            </ul>
            {d.ai ? <AiDiagram ai={d.ai} id={aiId} /> : null}
        </Section>
    );
};

// ── BLOQUE 04 — Rotary en Acción ──────────────────────────────────────

/** Geometría del diagrama (unidades del viewBox 1000 × 640). */
const ECO = {
    w: 1000, h: 640, cx: 500, cy: 322, r: 128,
    node: { w: 210, h: 118 },
    // Tres clubes arriba y tres abajo, como en la referencia.
    nodes: [[210, 112], [500, 80], [790, 112], [210, 532], [500, 562], [790, 532]] as [number, number][],
    side: { w: 196, h: 68, left: [118, 322] as [number, number], right: [882, 322] as [number, number] },
};
const ECO_STEPS = 5;

const ClubNode = ({ x, y, label, active }: { x: number; y: number; label: string; active: boolean }) => {
    const { w, h } = ECO.node; const left = x - w / 2; const top = y - h / 2;
    return (
        <g data-eco-node className="eco-node" style={{ transformOrigin: `${x}px ${y}px`, transform: active ? 'scale(1.06)' : 'scale(1)' }}>
            <rect x={left} y={top} width={w} height={h} rx={16} fill="#EEF4FB" stroke={active ? GOLD : '#C9D8EA'} strokeWidth={active ? 4 : 2} />
            <rect x={left + 26} y={top + 16} width={w - 52} height={56} rx={6} fill="#FFFFFF" stroke="#C9D8EA" strokeWidth={1.5} />
            <rect x={left + 34} y={top + 23} width={w - 68} height={9} rx={3} fill="#17458F" />
            <rect x={left + 34} y={top + 38} width={50} height={26} rx={3} fill="#D3DFEE" />
            <rect x={left + 92} y={top + 40} width={w - 126} height={6} rx={3} fill="#B7C9DF" />
            <rect x={left + 92} y={top + 52} width={(w - 126) * 0.7} height={6} rx={3} fill="#D3DFEE" />
            <text x={x} y={top + h - 16} textAnchor="middle" fontSize="19" fontWeight="700" fill="#17458F">{label}</text>
            {active ? <circle cx={left + w - 12} cy={top + 12} r={9} fill={GOLD} className="eco-ping" /> : null}
        </g>
    );
};

const SideLabel = ({ at, text }: { at: [number, number]; text: string }) => {
    const { w, h } = ECO.side; const words = text.split(' '); const mid = Math.ceil(words.length / 2);
    const lines = text.length > 18 && words.length > 1 ? [words.slice(0, mid).join(' '), words.slice(mid).join(' ')] : [text];
    return (
        <g>
            <rect x={at[0] - w / 2} y={at[1] - h / 2} width={w} height={h} rx={12} fill="#EEF4FB" />
            {lines.map((l, i) => <text key={i} x={at[0]} y={at[1] + (i - (lines.length - 1) / 2) * 22 + 7} textAnchor="middle" fontSize="18" fill="#17458F">{l}</text>)}
        </g>
    );
};

/**
 * Un pulso que recorre una conexión. Se pinta en el origen y, en el cuadro
 * siguiente, se le da el destino con una transición CSS de `transform`
 * (unidades del viewBox): funciona igual en todos los navegadores modernos.
 */
const Pulse = ({ from, to, color, delay = 0, dur = 1100 }: { from: [number, number]; to: [number, number]; color: string; delay?: number; dur?: number }) => {
    const [go, setGo] = useState(false);
    useEffect(() => { const t = setTimeout(() => setGo(true), 30 + delay); return () => clearTimeout(t); }, [delay]);
    const p = go ? to : from;
    return <circle r={8} cx={0} cy={0} fill={color} style={{ transform: `translate(${p[0]}px, ${p[1]}px)`, transition: go ? `transform ${dur}ms cubic-bezier(.45,.05,.35,1)` : 'none', opacity: go ? 1 : 0.9 }} />;
};

export const EcosystemBlock = ({ block, ctx, parts }: Props) => {
    const d = block.data; const dark = isDarkBackground(block.style.background); const { Section, SiteButton } = parts;
    const { ref, on } = useOnScreen<HTMLDivElement>();
    const [still, setStill] = useState(true);
    useEffect(() => { setStill(!d.motion || reduced()); }, [d.motion]);
    const { i: step, n: lap } = useCycle(ECO_STEPS, 2400, on && !still);
    const club = lap % ECO.nodes.length;
    const C: [number, number] = [ECO.cx, ECO.cy];
    const steps: any[] = d.steps || [];
    const title = String(d.title || '');
    // Dos frases → dos líneas en escritorio, como en la referencia.
    const sentences = title.split(/(?<=\.)\s+/).filter(Boolean);
    const active = (k: number) => !still && step === k;
    const summary = `${d.centerTitle || 'Distrito'} en el centro, conectado con seis clubes. ${steps.map((s, k) => `${k + 1}. ${s.title}`).join(' ')}`;
    return (
        <Section block={block}>
            <style>{`
                @keyframes eco-flow { to { stroke-dashoffset: -28; } }
                @keyframes eco-ping { 0%,100% { opacity: 1; } 50% { opacity: .35; } }
                @keyframes eco-ring { 0% { transform: scale(1); opacity: .55; } 100% { transform: scale(1.18); opacity: 0; } }
                .eco-line { stroke-dasharray: 6 8; }
                .eco-moving .eco-line { animation: eco-flow 1.6s linear infinite; }
                .eco-ping { animation: eco-ping 1s ease-in-out infinite; }
                .eco-node { transition: transform .5s ease; }
                .eco-ring { transform-box: fill-box; transform-origin: center; animation: eco-ring 1.6s ease-out infinite; }
                @media (prefers-reduced-motion: reduce) { .eco-moving .eco-line, .eco-ping, .eco-ring { animation: none; } .eco-node { transition: none; } }
            `}</style>
            <div className="text-center max-w-4xl mx-auto mb-10">
                <Eyebrow text={d.eyebrow} dark={dark} center />
                <h2 id={`${block.id}-titulo`} className={`text-3xl md:text-5xl font-semibold tracking-tight leading-tight ${dark ? 'text-white' : 'text-gray-800'}`}>
                    {sentences.length > 1 ? sentences.map((s, k) => <span key={k} className="md:block">{s}{k < sentences.length - 1 ? ' ' : ''}</span>) : title}
                </h2>
                {paragraphs(d.description).map((p, k) => <p key={k} className={`mt-4 text-base md:text-lg leading-relaxed ${dark ? 'text-white/85' : 'text-gray-600'}`}>{p}</p>)}
            </div>

            <div ref={ref} className={`relative ${still ? '' : 'eco-moving'}`} data-eco-step={still ? 'still' : String(step)}>
                {/* Escritorio y tableta: el diagrama vectorial. */}
                <svg viewBox={`0 0 ${ECO.w} ${ECO.h}`} className="hidden md:block w-full max-w-5xl mx-auto h-auto" role="img" aria-label={summary}>
                    <title>{summary}</title>
                    {/* Retícula de puntos discreta, como la textura de la referencia. */}
                    <defs><pattern id={`${block.id}-dots`} width="34" height="34" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.3" fill="#FFFFFF" opacity="0.10" /></pattern></defs>
                    <rect width={ECO.w} height={ECO.h} fill={`url(#${block.id}-dots)`} />
                    {ECO.nodes.map(([x, y], k) => <line key={k} className="eco-line" x1={x} y1={y} x2={C[0]} y2={C[1]} stroke={(active(0) || active(1)) && k === club ? GOLD : '#9DB7D8'} strokeWidth={2.5} opacity={0.85} />)}
                    <line className="eco-line" x1={ECO.side.left[0] + ECO.side.w / 2} y1={C[1]} x2={C[0] - ECO.r} y2={C[1]} stroke="#9DB7D8" strokeWidth={2} opacity={0.6} />
                    <line className="eco-line" x1={C[0] + ECO.r} y1={C[1]} x2={ECO.side.right[0] - ECO.side.w / 2} y2={C[1]} stroke={active(4) ? GOLD : '#9DB7D8'} strokeWidth={2} opacity={0.75} />
                    {ECO.nodes.map(([x, y], k) => <ClubNode key={k} x={x} y={y} label={d.nodeLabel || 'Club rotario'} active={active(0) && k === club} />)}
                    {d.leftLabel ? <SideLabel at={ECO.side.left} text={d.leftLabel} /> : null}
                    {d.rightLabel ? <SideLabel at={ECO.side.right} text={d.rightLabel} /> : null}
                    {/* El distrito: anillo claro, aro dorado y los rótulos. */}
                    {active(3) ? <circle cx={C[0]} cy={C[1]} r={ECO.r + 14} fill="none" stroke={GOLD} strokeWidth={3} className="eco-ring" /> : null}
                    <circle cx={C[0]} cy={C[1]} r={ECO.r + 14} fill="#E6EEF8" />
                    <circle cx={C[0]} cy={C[1]} r={ECO.r} fill="#21468A" stroke={GOLD} strokeWidth={7} />
                    <text x={C[0]} y={C[1] - 48} textAnchor="middle" fontSize="27" fontWeight="700" fill="#FFFFFF">{d.centerTitle}</text>
                    <text x={C[0]} y={C[1] - 14} textAnchor="middle" fontSize="21" fill="#FFFFFF" data-no-translate>{d.centerSubtitle}</text>
                    <line x1={C[0] - 72} y1={C[1] + 6} x2={C[0] + 72} y2={C[1] + 6} stroke="#9DB7D8" strokeWidth={1.5} />
                    <text x={C[0]} y={C[1] + 40} textAnchor="middle" fontSize="23" fontWeight="700" fill={GOLD} style={{ transition: 'opacity .4s' }} opacity={!still && step < 3 ? 0.75 : 1}>{d.centerLabel}</text>
                    <text x={C[0]} y={C[1] + 66} textAnchor="middle" fontSize="15" fill="#DCE7F5">{d.centerCaption}</text>
                    {/* Revisión y aprobación del equipo autorizado (paso 3). */}
                    {active(2) ? (
                        <g>
                            <circle cx={C[0] + 92} cy={C[1] - 92} r={24} fill={GOLD} className="eco-ping" />
                            <path d={`M${C[0] + 81} ${C[1] - 92} l7 8 l14 -15`} fill="none" stroke="#1F2937" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
                        </g>
                    ) : null}
                    {/* Los pulsos: el club publica → el distrito integra; el distrito amplifica → los canales y los demás clubes. */}
                    {active(1) ? <Pulse key={`in-${lap}`} from={ECO.nodes[club]} to={C} color={GOLD} /> : null}
                    {active(4) ? (
                        <g key={`out-${lap}`}>
                            <Pulse from={C} to={ECO.side.right} color={GOLD} />
                            {ECO.nodes.map((n, k) => (k === club ? null : <Pulse key={k} from={C} to={n} color="#7FC4F2" delay={120 + k * 60} />))}
                        </g>
                    ) : null}
                </svg>

                {/* Móvil: la misma idea en secuencia vertical. */}
                <div className="md:hidden" aria-hidden="true">
                    <div className="grid grid-cols-3 gap-2">
                        {[0, 1, 2].map(k => (
                            <div key={k} className={`rounded-xl bg-[#EEF4FB] p-2 text-center border-2 transition-colors ${active(0) && k === club % 3 ? 'border-[#F7A81B]' : 'border-transparent'}`}>
                                <div className="rounded bg-white border border-slate-200 p-1"><div className="h-1.5 rounded bg-rotary-blue" /><div className="mt-1 flex gap-1"><div className="h-3 w-4 rounded-sm bg-slate-200" /><div className="flex-1 space-y-0.5"><div className="h-1 rounded bg-slate-300" /><div className="h-1 w-2/3 rounded bg-slate-200" /></div></div></div>
                                <p className="text-[11px] font-bold text-rotary-blue mt-1.5 leading-tight">{d.nodeLabel || 'Club rotario'}</p>
                            </div>
                        ))}
                    </div>
                    <div className="flex justify-center py-2"><ArrowDown className={`w-5 h-5 ${active(1) ? 'text-[#F7A81B]' : 'text-white/50'}`} /></div>
                    <div className="mx-auto w-60 h-60 rounded-full bg-[#E6EEF8] p-3">
                        <div className="w-full h-full rounded-full bg-[#21468A] border-[6px] border-[#F7A81B] flex flex-col items-center justify-center text-center px-4 relative">
                            {active(2) ? <span className="absolute -top-1 right-4 w-8 h-8 rounded-full bg-[#F7A81B] text-gray-900 flex items-center justify-center"><Check className="w-5 h-5" /></span> : null}
                            <p className="text-white font-bold text-lg leading-tight">{d.centerTitle}</p>
                            <p className="text-white/90 text-sm" data-no-translate>{d.centerSubtitle}</p>
                            <span className="block w-20 h-px bg-sky-200/60 my-2" />
                            <p className="font-bold text-[#F7A81B] leading-tight">{d.centerLabel}</p>
                            <p className="text-[11px] text-sky-100">{d.centerCaption}</p>
                        </div>
                    </div>
                    <div className="flex justify-center py-2"><ArrowDown className={`w-5 h-5 ${active(4) ? 'text-[#F7A81B]' : 'text-white/50'}`} /></div>
                    <div className="grid grid-cols-2 gap-2">
                        {[d.leftLabel, d.rightLabel].filter(Boolean).map((t: string) => <p key={t} className="rounded-xl bg-[#EEF4FB] text-rotary-blue text-sm text-center px-3 py-3">{t}</p>)}
                    </div>
                </div>

                {steps.length ? (
                    <ol className={`grid grid-cols-1 sm:grid-cols-2 ${steps.length >= 5 ? 'lg:grid-cols-5' : steps.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3 mt-10 text-left`}>
                        {steps.map((s: any, k: number) => (
                            <li key={s.id} className={`rounded-2xl p-4 border transition-colors duration-500 ${active(k) ? 'bg-white/15 border-[#F7A81B]' : 'bg-white/5 border-white/15'}`} data-eco-active={active(k) || undefined}>
                                <span className="text-2xl font-light tabular-nums" style={{ color: GOLD }} aria-hidden="true">{String(k + 1).padStart(2, '0')}</span>
                                <p className="font-bold text-white mt-1"><span className="sr-only">Paso {k + 1}: </span>{s.title}</p>
                                {s.text ? <p className="text-sm text-white/75 mt-1 leading-relaxed">{s.text}</p> : null}
                            </li>
                        ))}
                    </ol>
                ) : null}
            </div>

            {d.contentTypes?.length ? (
                <ul className="flex flex-wrap justify-center gap-2 mt-8" aria-label="Lo que circula por el ecosistema">
                    {d.contentTypes.map((t: string) => <li key={t} className="rounded-full border border-white/20 bg-white/5 px-3.5 py-1 text-xs sm:text-sm text-white/85">{t}</li>)}
                </ul>
            ) : null}
            {d.message ? <p className="text-center text-lg md:text-xl font-semibold text-white mt-10 max-w-3xl mx-auto">{String(d.message).split(/(?<=\.)\s+/).map((s, k) => <span key={k} className="block">{s}</span>)}</p> : null}
            {d.note ? <p className="flex items-center justify-center gap-2 text-sm text-white/70 mt-4 text-center"><ShieldCheck className="w-4 h-4 shrink-0" aria-hidden />{d.note}</p> : null}
            {d.button ? <div className="flex justify-center mt-8" onClickCapture={() => trackSite('platform_solution_cta', { cta: d.button.label, block: block.type })}><SiteButton b={d.button} dark={dark} ctx={ctx} /></div> : null}
        </Section>
    );
};

// ── BLOQUE 05 — Experiencias reales ───────────────────────────────────

export const CasesBlock = ({ block, ctx, parts }: Props) => {
    const d = block.data; const { Section, SiteImage, SmartLink } = parts;
    const n = d.items.length;
    return (
        <Section block={block}>
            <SolHeading block={block} d={d} />
            <ul className={`grid grid-cols-1 ${n > 1 ? 'md:grid-cols-2' : 'max-w-xl mx-auto'} ${n > 2 ? 'lg:grid-cols-3' : ''} gap-6 text-left`}>
                {d.items.map((it: any) => (
                    <li key={it.id} className={`bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden flex flex-col ${it.image ? '' : 'border-t-4 border-t-[#F7A81B]'}`}>
                        {it.image ? <SiteImage img={it.image} rounded="rounded-none" className="aspect-[16/10] object-cover" /> : null}
                        <div className="p-6 md:p-7 flex flex-col flex-1">
                            {it.organization ? <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-rotary-blue" data-no-translate>{it.organization}</p> : null}
                            <h3 className="text-xl font-bold text-gray-900 mt-1.5 leading-snug">{it.title}</h3>
                            {it.description ? <p className="text-gray-600 text-sm leading-relaxed mt-2">{it.description}</p> : null}
                            {it.capabilities?.length ? (
                                <ul className="flex flex-wrap gap-1.5 mt-4" aria-label="Capacidades implementadas">
                                    {it.capabilities.map((c: string) => <li key={c} className="rounded-full bg-sky-50 text-rotary-blue text-xs font-medium px-2.5 py-1">{c}</li>)}
                                </ul>
                            ) : null}
                            {ctx.preview && !it.authorized ? <p className="mt-4 text-[11px] font-semibold text-amber-700 bg-amber-50 rounded-full px-2.5 py-1 self-start">Sin autorizar: no se publica</p> : null}
                            {it.link ? <div className="mt-auto pt-5" onClickCapture={() => trackSite('platform_solution_case', { case: it.title })}><SmartLink b={it.link} className={`${LINK} text-rotary-blue hover:text-sky-700`}>{it.link.label} <ArrowRight className="w-4 h-4" aria-hidden /></SmartLink></div> : null}
                        </div>
                    </li>
                ))}
            </ul>
        </Section>
    );
};

// ── BLOQUE 06 — Acompañamiento y continuidad ──────────────────────────

/** Tres periodos que dejan su conocimiento en una base común: se acumula, no se borra. */
const Continuity = ({ k, motion }: { k: any; motion: boolean }) => {
    const { ref, on } = useOnScreen<HTMLDivElement>();
    const { i } = useCycle(4, 1800, on && motion);
    const labels = [1, 2, 3].map(n => `${k.periodLabel} ${String(n).padStart(2, '0')}`);
    const filled = motion ? i : 3; // cuántos periodos ya dejaron su aporte
    return (
        <div ref={ref} className="mt-16 rounded-3xl bg-white border border-gray-100 shadow-sm p-6 md:p-10" data-solution-part="continuity">
            <style>{`
                @keyframes cont-drop { 0% { top: 0; opacity: 0; } 15% { opacity: 1; } 100% { top: calc(100% - 12px); opacity: 1; } }
                .cont-drop { animation: cont-drop 1.2s ease-in forwards; }
                @media (prefers-reduced-motion: reduce) { .cont-drop { animation: none; top: calc(50% - 6px); } }
            `}</style>
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] gap-10 items-center">
                <div>
                    {k.title ? <h3 className="text-2xl md:text-3xl font-light text-gray-800 leading-tight">{k.title}</h3> : null}
                    {paragraphs(k.description).map((p, n) => <p key={n} className="mt-4 text-gray-600 leading-relaxed">{p}</p>)}
                </div>
                <div role="img" aria-label={`${labels.join(', ')}: cada ${k.periodCaption || 'periodo'} aporta a ${k.baseTitle || 'una base común'}. ${k.caption || ''}`}>
                    <div className="grid grid-cols-3 gap-3 sm:gap-5" aria-hidden="true">
                        {labels.map((l, n) => (
                            <div key={l} className="flex flex-col items-center">
                                <div className={`w-full rounded-2xl border-2 bg-[#EEF4FB] text-center px-2 py-4 sm:py-5 transition-colors duration-500 ${motion && n === i ? 'border-[#F7A81B]' : 'border-[#C9D8EA]'}`}>
                                    <p className="font-bold text-rotary-blue text-base sm:text-xl leading-tight">{l}</p>
                                    {k.periodCaption ? <p className="text-slate-600 text-xs sm:text-base mt-1">{k.periodCaption}</p> : null}
                                </div>
                                <div className="relative w-0.5 h-12 bg-[#9DB7D8]">
                                    {n < filled ? <span className="absolute left-1/2 -translate-x-1/2 top-[calc(50%-6px)] w-3 h-3 rounded-full" style={{ background: GOLD }} /> : null}
                                    {motion && n === i && i < 3 ? <span key={`d-${i}`} className="cont-drop absolute left-1/2 -translate-x-1/2 w-3 h-3 rounded-full" style={{ background: GOLD }} /> : null}
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="rounded-2xl bg-[#21468A] text-white text-center px-5 py-6 sm:py-8 relative overflow-hidden" aria-hidden="true">
                        {/* Capas que se acumulan: una por periodo que ya aportó. */}
                        <div className="absolute left-4 top-1/2 -translate-y-1/2 flex flex-col-reverse gap-1">
                            {[0, 1, 2].map(n => <span key={n} className={`block w-6 h-1.5 rounded-full transition-colors duration-500 ${n < filled ? 'bg-[#F7A81B]' : 'bg-white/20'}`} />)}
                        </div>
                        <p className="text-xl sm:text-2xl font-bold">{k.baseTitle}</p>
                        {k.baseItems?.length ? <p className="text-sky-100 text-sm sm:text-lg mt-1">{k.baseItems.join(' · ')}</p> : null}
                    </div>
                    {k.caption ? <p className="text-center text-gray-700 font-medium mt-5">{k.caption}</p> : null}
                </div>
            </div>
        </div>
    );
};

export const SupportBlock = ({ block, ctx, parts }: Props) => {
    const d = block.data; const dark = isDarkBackground(block.style.background); const { Section, SiteImage, SiteButton } = parts;
    const textFirst = block.style.imageSide === 'right';
    const [motion, setMotion] = useState(false);
    useEffect(() => { setMotion(block.style.animation !== 'none' && !reduced()); }, [block.style.animation]);
    return (
        <Section block={block}>
            <div className={`grid grid-cols-1 ${d.image ? 'lg:grid-cols-2' : ''} gap-10 lg:gap-16 items-center`}>
                <div className={textFirst ? '' : 'lg:order-2'}>
                    <SolHeading block={{ ...block, style: { ...block.style, align: 'left' } }} d={d} center={false} />
                    {d.pillars?.length ? (
                        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-7 -mt-2">
                            {d.pillars.map((p: any) => (
                                <li key={p.id} className="flex items-start gap-4 text-left">
                                    <span className={`w-12 h-12 shrink-0 rounded-full flex items-center justify-center ${dark ? 'bg-white text-rotary-blue' : 'bg-white text-rotary-blue shadow-sm'}`}><PlatformIcon id={p.icon} className="w-6 h-6" /></span>
                                    <div><h3 className={`font-bold ${dark ? 'text-white' : 'text-gray-900'}`}>{p.title}</h3>{p.text ? <p className={`text-sm leading-relaxed mt-1 ${dark ? 'text-white/85' : 'text-gray-600'}`}>{p.text}</p> : null}</div>
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </div>
                {d.image ? <div className={textFirst ? '' : 'lg:order-1'}><SiteImage img={d.image} rounded="rounded-[40px]" className="aspect-[4/3] object-cover" /></div> : null}
            </div>
            {d.continuity ? <Continuity k={d.continuity} motion={motion} /> : null}
            {d.ctaTitle || d.buttons?.length ? (
                <div className="mt-12 rounded-3xl bg-rotary-blue text-white px-6 py-10 md:px-12 md:py-12 relative overflow-hidden" data-solution-part="cta">
                    <svg className="absolute -right-16 -bottom-24 w-72 h-72 opacity-20" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="96" fill="none" stroke={GOLD} strokeWidth="2" strokeDasharray="4 8" /></svg>
                    <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                        {d.ctaTitle ? <h3 className="text-2xl md:text-3xl font-light leading-tight max-w-2xl">{d.ctaTitle}</h3> : null}
                        {d.buttons?.length ? (
                            <div className="flex flex-col sm:flex-row gap-3 shrink-0">
                                {d.buttons.map((b: ResolvedButton, n: number) => <span key={n} onClickCapture={() => trackSite('platform_solution_cta', { cta: b.label, block: block.type })}><SiteButton b={b} dark ctx={ctx} className="w-full sm:w-auto" /></span>)}
                            </div>
                        ) : null}
                    </div>
                </div>
            ) : null}
        </Section>
    );
};

/** El contenedor de una página de soluciones que corresponde a cada tipo. */
export const SOLUTION_BLOCKS: Record<string, ComponentType<Props>> = {
    purpose: PurposeBlock,
    capabilities: CapabilitiesBlock,
    ecosystem: EcosystemBlock,
    cases: CasesBlock,
    support: SupportBlock,
};
