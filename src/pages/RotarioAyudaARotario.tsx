// ════════════════════════════════════════════════════════════════════════════
// «Rotario ayuda a Rotario» — la landing de la campaña solidaria (v4.1387)
//
// Exclusiva del sitio del Distrito 4281. Toma el marco de La Fundación Rotaria
// (Navbar y Footer del sitio, banda azul con el patrón `geo-darkblue`, fondo
// `bg-rotary-concrete`, botón de píldora) y el contenido del CMS de siempre
// (`useCMSContent`), con lo de fábrica en `src/lib/solidarityCampaign.ts`.
//
// ⚠️ NO HAY PAGO NI FORMULARIO, a propósito: el recaudo lo hacen los tesoreros
// de los clubes. Ningún botón de esta página cobra ni registra un aporte.
// ⚠️ NADA SE INVENTA: sin foto no se pinta una de banco, sin documento no hay
// botón de descarga, y los datos bancarios sólo salen cuando el panel los marca
// como validados.
// ════════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    BedDouble, CalendarDays, CalendarClock, Check, Clock, Copy, Download, ExternalLink, FileText,
    HeartHandshake, HeartPulse, KeyRound, Landmark, Link2, Mail, Megaphone, MessageCircle,
    ClipboardList, Send, Share2, ShieldCheck, Store, Ticket, Users, Wallet,
} from 'lucide-react';
import Navbar from '../sections/Navbar';
import Footer from '../sections/Footer';
import RutaNoEncontrada from './RutaNoEncontrada';
import SolidarityContactDialog from '../components/solidarity/SolidarityContactDialog';
import { InstitutionalVideoPlayer } from '../components/platform-site/InstitutionalVideo';
import { resolveEventVideo } from '../lib/eventVideo';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../components/ui/accordion';
import { useClub } from '../contexts/ClubContext';
import { useAuth } from '../hooks/useAuth';
import { useCMSContent } from '../hooks/useCMSContent';
import { useSEO } from '../hooks/useSEO';
import {
    SOLIDARITY_PAGE, SOLIDARITY_PATH, SOLIDARITY_OG_IMAGE,
    mergeSolidarityContent, isSolidarityCampaignSite, solidarityPhase,
    daysUntilDeadline, countdownLabel, trackSolidarity, solidarityPublicUrl,
    resolveSolidarityDates, timelineStates,
    type Tarjeta, type HitoEstado,
} from '../lib/solidarityCampaign';

// v4.1422 — La respuesta de una pregunta frecuente: un salto de línea es un
// renglón, una línea en blanco separa párrafos, «• » o «* » al inicio es una
// viñeta y los correos se vuelven enlaces. Texto plano: nunca HTML.
const CORREO = /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const conCorreos = (linea: string) => linea.split(CORREO).map((parte, i) => (
    i % 2 === 1
        ? <a key={i} href={`mailto:${parte}`} className="font-semibold text-rotary-blue underline underline-offset-2">{parte}</a>
        : parte
));
function RespuestaFaq({ texto }: { texto: string }) {
    const parrafos = String(texto || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    return (
        <div className="space-y-3">
            {parrafos.map((parrafo, i) => {
                const lineas = parrafo.split('\n').map(l => l.trim()).filter(Boolean);
                const vinetas = lineas.filter(l => /^[•*-]\s+/.test(l));
                const renglones = lineas.filter(l => !/^[•*-]\s+/.test(l));
                return (
                    <div key={i} className="space-y-2">
                        {renglones.map((l, j) => <p key={j}>{conCorreos(l)}</p>)}
                        {vinetas.length > 0 && (
                            <ul className="list-disc space-y-1 pl-6">
                                {vinetas.map((l, j) => <li key={j} className="font-semibold text-gray-900">{conCorreos(l.replace(/^[•*-]\s+/, ''))}</li>)}
                            </ul>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

// El azul y el patrón de la banda de La Fundación Rotaria, tal cual.
const GEO_BLUE: React.CSSProperties = {
    backgroundColor: '#0c3c7c',
    backgroundImage: "url('/geo-darkblue.png')",
    backgroundPosition: '50% 0',
    backgroundRepeat: 'repeat',
    backgroundSize: '71px 85px',
};

// Los bloques a los que se puede llegar con un ancla (`…#como-participar`).
// v4.1389: la página ya no pinta un menú propio ni la franja de vista previa
// sobre la portada; las anclas siguen sirviendo para enlazar un bloque.
const ANCHORS = ['sobre-la-campana', 'como-participar', 'reconocimiento', 'informacion-para-clubes', 'preguntas-frecuentes'];

const PROPOSITO_ICONS = [Store, HeartPulse, Users];
const ROLES_ICONS = [Megaphone, ClipboardList, Wallet];
const CODIGOS_ICONS = [Mail, KeyRound, ShieldCheck];

// v4.1453 — Cómo se ve cada hito de la línea de tiempo.
const HITO_BADGE: Record<HitoEstado, { label: string; className: string }> = {
    'cumplido': { label: 'Realizado', className: 'bg-gray-100 text-gray-600' },
    'en-curso': { label: 'Vigente', className: 'bg-[#F7A81B] text-[#00246C]' },
    'proximo': { label: 'Próximo', className: 'bg-blue-50 text-rotary-blue' },
    'por-confirmar': { label: 'Por confirmar', className: 'bg-blue-50 text-rotary-blue' },
};
const RECONOCIMIENTO_ICONS = [Ticket, BedDouble];

const prefersReducedMotion = () =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const paragraphs = (text: string) => String(text || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
const lines = (text: string) => String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
const withTitle = <T extends Tarjeta>(items: T[]): T[] => (items || []).filter(i => i && (i.titulo || i.texto));

// ── Piezas ───────────────────────────────────────────────────────────────────

function Etiqueta({ children, light = false }: { children: React.ReactNode; light?: boolean }) {
    if (!children) return null;
    return (
        <p className={`text-xs sm:text-sm font-bold uppercase tracking-[0.18em] mb-3 ${light ? 'text-[#F7A81B]' : 'text-rotary-blue'}`}>
            {children}
        </p>
    );
}

function Titulo({ children, light = false, id }: { children: React.ReactNode; light?: boolean; id?: string }) {
    return (
        <h2 id={id} className={`text-3xl md:text-4xl font-bold leading-tight ${light ? 'text-white' : 'text-[#333333]'}`}>
            {children}
        </h2>
    );
}

const BTN_GOLD = 'inline-flex items-center justify-center gap-2 rounded-full bg-[#F7A81B] px-8 py-3.5 text-sm font-bold tracking-wide text-[#00246C] transition-colors duration-300 hover:bg-[#ffc04d] focus:outline-none focus-visible:ring-4 focus-visible:ring-white/60';
const BTN_GHOST = 'inline-flex items-center justify-center gap-2 rounded-full border-2 border-white/80 px-8 py-3 text-sm font-bold tracking-wide text-white transition-colors duration-300 hover:bg-white hover:text-[#00246C] focus:outline-none focus-visible:ring-4 focus-visible:ring-white/60';

/** Compartir: la hoja nativa del teléfono si existe; si no, WhatsApp o copiar. */
function ShareButton({ label, url, title, text }: { label: string; url: string; title: string; text: string }) {
    const [open, setOpen] = useState(false);
    const [copied, setCopied] = useState(false);

    const share = async () => {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            try {
                await navigator.share({ title, text, url });
                trackSolidarity('solidarity_campaign_share', { method: 'native' });
            } catch { /* el visitante cerró la hoja: no es un error */ }
            return;
        }
        setOpen(o => !o);
    };

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            trackSolidarity('solidarity_campaign_share', { method: 'copy_link' });
            setTimeout(() => setCopied(false), 2500);
        } catch { /* sin permiso de portapapeles: el enlace sigue visible en la barra */ }
    };

    return (
        <div className="relative inline-block">
            <button type="button" onClick={share} aria-expanded={open} className={BTN_GHOST}>
                <Share2 className="h-4 w-4" aria-hidden="true" /> {label}
            </button>
            {open && (
                <div className="absolute left-1/2 z-20 mt-3 w-60 -translate-x-1/2 rounded-xl bg-white p-2 text-left shadow-lg ring-1 ring-black/5">
                    <a
                        href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`}
                        target="_blank" rel="noopener noreferrer"
                        onClick={() => trackSolidarity('solidarity_campaign_share', { method: 'whatsapp' })}
                        className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rotary-blue"
                    >
                        <MessageCircle className="h-4 w-4 text-green-600" aria-hidden="true" /> Compartir por WhatsApp
                    </a>
                    <button
                        type="button" onClick={copy}
                        className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rotary-blue"
                    >
                        {copied ? <Check className="h-4 w-4 text-green-600" aria-hidden="true" /> : <Link2 className="h-4 w-4 text-rotary-blue" aria-hidden="true" />}
                        <span aria-live="polite">{copied ? 'Enlace copiado' : 'Copiar enlace'}</span>
                    </button>
                </div>
            )}
        </div>
    );
}

/** La tarjeta de consignaciones. Sólo se monta con los datos validados. */
function BankCard({ banco, aclaracion }: { banco: { entidad: string; tipo: string; numero: string; titular: string; nit: string }; aclaracion: string }) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(banco.numero);
            setCopied(true);
            trackSolidarity('solidarity_campaign_bank_copy');
            setTimeout(() => setCopied(false), 2500);
        } catch { /* el número queda a la vista para copiarlo a mano */ }
    };
    const rows = [
        ['Entidad bancaria', banco.entidad],
        ['Tipo de cuenta', banco.tipo],
        ['Titular', banco.titular],
        ['NIT', banco.nit],
    ].filter(r => r[1]);

    return (
        <div className="mt-12 rounded-2xl border border-gray-200 bg-white p-6 sm:p-8">
            <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rotary-blue text-white">
                    <Landmark className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="text-xl font-bold text-[#333333]">Información para consignaciones de los clubes</h3>
            </div>
            <div className="mt-6 grid gap-6 md:grid-cols-2">
                <div className="rounded-xl bg-gray-50 p-5">
                    <p className="text-xs font-bold uppercase tracking-wider text-gray-500">Número de cuenta</p>
                    <p className="mt-1 break-all text-2xl font-bold tracking-wide text-rotary-blue" data-no-translate>{banco.numero}</p>
                    <button
                        type="button" onClick={copy}
                        className="mt-4 inline-flex items-center gap-2 rounded-full border-2 border-rotary-blue px-5 py-2 text-sm font-bold text-rotary-blue transition-colors hover:bg-rotary-blue hover:text-white focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200"
                    >
                        {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                        <span aria-live="polite">{copied ? 'Número copiado' : 'Copiar número de cuenta'}</span>
                    </button>
                </div>
                <dl className="grid content-start gap-3">
                    {rows.map(([k, v]) => (
                        <div key={k} className="flex flex-wrap justify-between gap-x-4 border-b border-gray-100 pb-2">
                            <dt className="text-sm text-gray-500">{k}</dt>
                            <dd className="text-sm font-semibold text-gray-900" data-no-translate>{v}</dd>
                        </div>
                    ))}
                </dl>
            </div>
            {aclaracion && <p className="mt-6 text-sm text-gray-600">{aclaracion}</p>}
        </div>
    );
}

/** Copia un texto y avisa durante unos segundos. */
function useCopy() {
    const [copied, setCopied] = useState('');
    const copy = async (key: string, text: string, params: Record<string, unknown> = {}) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(key);
            trackSolidarity('solidarity_campaign_report_copy', params);
            setTimeout(() => setCopied(c => (c === key ? '' : c)), 2500);
        } catch { /* sin permiso de portapapeles: el texto sigue a la vista */ }
    };
    return { copied, copy };
}

/**
 * v4.1453 — Cómo reporta el tesorero los aportes. Sólo informa: el envío lo hace
 * el tesorero desde SU correo; la página no recibe soportes ni datos de aportantes.
 */
function ReportCard({ reporte }: { reporte: { titulo: string; descripcion: string; requisitos: string; correosTitulo: string; correos: string; asunto: string } }) {
    const { copied, copy } = useCopy();
    const correos = lines(reporte.correos).filter(c => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c));
    const requisitos = lines(reporte.requisitos);
    if (!reporte.titulo && correos.length === 0) return null;
    const mailto = `mailto:${correos.join(',')}${reporte.asunto ? `?subject=${encodeURIComponent(reporte.asunto)}` : ''}`;

    return (
        <div className="mt-8 rounded-2xl border border-gray-200 bg-white p-6 sm:p-8">
            <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F7A81B] text-[#00246C]">
                    <Send className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="text-xl font-bold text-[#333333]">{reporte.titulo}</h3>
            </div>
            {reporte.descripcion && <p className="mt-5 leading-relaxed text-gray-700">{reporte.descripcion}</p>}
            {requisitos.length > 0 && (
                <ul className="mt-4 space-y-2">
                    {requisitos.map((r, i) => (
                        <li key={i} className="flex items-start gap-2 font-semibold text-gray-900">
                            <Check className="mt-0.5 h-5 w-5 shrink-0 text-rotary-blue" aria-hidden="true" /> {r}
                        </li>
                    ))}
                </ul>
            )}
            {correos.length > 0 && (
                <>
                    {reporte.correosTitulo && <p className="mt-6 text-sm font-semibold text-gray-700">{reporte.correosTitulo}</p>}
                    <ul className="mt-3 grid gap-3">
                        {correos.map(c => (
                            <li key={c} className="flex flex-col gap-2 rounded-xl bg-gray-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                                <a href={`mailto:${c}`} className="break-all font-semibold text-rotary-blue underline underline-offset-2" data-no-translate>{c}</a>
                                <button
                                    type="button" onClick={() => copy(c, c, { target: 'email' })}
                                    className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-rotary-blue px-3 py-1.5 text-xs font-bold text-rotary-blue transition-colors hover:bg-rotary-blue hover:text-white focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 sm:self-auto"
                                >
                                    {copied === c ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                                    <span aria-live="polite">{copied === c ? 'Copiado' : 'Copiar'}</span>
                                    <span className="sr-only">: {c}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                        <button
                            type="button" onClick={() => copy('*', correos.join(', '), { target: 'all_emails' })}
                            className="inline-flex items-center justify-center gap-2 rounded-full border-2 border-rotary-blue px-6 py-2.5 text-sm font-bold text-rotary-blue transition-colors hover:bg-rotary-blue hover:text-white focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200"
                        >
                            {copied === '*' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                            <span aria-live="polite">{copied === '*' ? 'Correos copiados' : 'Copiar todos los correos'}</span>
                        </button>
                        <a
                            href={mailto}
                            onClick={() => trackSolidarity('solidarity_campaign_report_mailto')}
                            className="inline-flex items-center justify-center gap-2 rounded-full bg-rotary-blue px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#00246C] focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200"
                        >
                            <Mail className="h-4 w-4" aria-hidden="true" /> Enviar reporte de aportes
                        </a>
                    </div>
                </>
            )}
        </div>
    );
}

/**
 * Lo que ocupa en vertical la portada SIN el video: relleno, etiqueta, título en
 * dos líneas, márgenes, descripción en dos o tres líneas, botones y un respiro.
 * Medido en Chromium a 1280–1920 px de ancho (v4.1393).
 */
const HERO_TEXT_RESERVE = 385;
/** Lo que ocupa la barra del navegador simulada del marco del video. */
const FRAME_BAR = 52;

/** Ancho máximo del video para que la portada entera quepa en la ventana. */
function heroVideoMaxWidth(heroTop: number): string {
    const reserve = heroTop + HERO_TEXT_RESERVE + FRAME_BAR;
    // 16/9 del alto disponible; nunca más de 48rem ni menos de 20rem.
    return `clamp(18rem, calc((100svh - ${reserve}px) * 16 / 9), 48rem)`;
}

/** La configuración del reproductor a partir de los campos de la portada. */
function heroVideoOf(h: { video: string; videoPortada: string; videoTitulo: string; videoModo: string; videoSonido: string }) {
    const url = String(h.video || '').trim();
    if (!url || !resolveEventVideo({ url })) return null;
    return {
        url,
        // v4.1399 — Siempre arranca solo: «reproductor» ya no muestra el botón de Play,
        // sino los controles al pasar el cursor (`withControls`).
        mode: 'ambient' as 'ambient' | 'player',
        poster: h.videoPortada ? { url: h.videoPortada, alt: '' } : null,
        title: h.videoTitulo || 'Rotario ayuda a Rotario',
        aspect: '16:9',
        controls: true, autoplay: false, loop: true, startMuted: false, fullscreen: true, captionsUrl: '',
        // v4.1430: esta landing CONSERVA su botón de sonido (el cambio sin mandos es del sitio de Club Platform).
        soundButton: true,
    };
}

// ── La página ────────────────────────────────────────────────────────────────

const RotarioAyudaARotario = () => {
    const { club, isLoading: clubLoading } = useClub();
    const { isAuthenticated } = useAuth();
    const { sections, isLoading: cmsLoading } = useCMSContent(SOLIDARITY_PAGE, club?.id);

    // v4.1453 — Cada `{fecha_limite}` se pinta con la fecha límite de `fechas.limite`.
    const content = useMemo(() => resolveSolidarityDates(mergeSolidarityContent(sections)), [sections]);
    const esSitio = isSolidarityCampaignSite(club, typeof window !== 'undefined' ? window.location.hostname : '');
    const publicada = content.estado.publicacion === 'publicada';
    // v4.1388 — La vista previa del borrador se abre con `?vista-previa=1`. La
    // sesión del panel NO alcanza: el panel vive en otro dominio
    // (app.clubplatform.org) y su sesión no existe en el dominio del sitio, así
    // que «sólo con sesión» dejaba al administrador sin forma de ver su borrador.
    // El borrador no guarda secretos (los datos bancarios tienen su propia
    // validación): lo que protege es que no se indexe ni reciba tráfico, y eso
    // lo sigue garantizando el servidor (404 + noindex mientras no se publique).
    const pidePrevia = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('vista-previa');
    const visible = esSitio && (publicada || isAuthenticated || pidePrevia);

    // El reloj se refresca cada diez minutos: el contador es por DÍAS, y así una
    // pestaña abierta de un día para otro cierra la campaña sin recargar.
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const t = setInterval(() => setNow(new Date()), 10 * 60 * 1000);
        return () => clearInterval(t);
    }, []);
    const fase = solidarityPhase(content, now);
    const abierta = fase === 'activa';
    const dias = daysUntilDeadline(content.fechas.limite, now);
    const contador = abierta ? countdownLabel(dias) : '';

    // Cuánto ocupa la barra del sitio, para que un ancla no quede tapada. Se MIDE: la barra cambia de alto con el
    // aviso de vencimiento y con el ancho.
    const [siteNavHeight, setSiteNavHeight] = useState(0);
    useEffect(() => {
        const nav = document.querySelector('nav.sticky') as HTMLElement | null;
        if (!nav) return;
        const measure = () => {
            const top = parseFloat(getComputedStyle(nav).top) || 0;
            setSiteNavHeight(Math.round(nav.offsetHeight + top));
        };
        measure();
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
        ro?.observe(nav);
        window.addEventListener('resize', measure);
        return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
    }, [visible]);
    const anchorOffset = siteNavHeight + 16;

    // v4.1393 — Dónde EMPIEZA la portada en la página (barra superior + menú +
    // avisos del sitio). Es lo que se descuenta para que la portada con video
    // entre completa en la primera pantalla.
    const [heroTop, setHeroTop] = useState(0);
    const [contactOpen, setContactOpen] = useState(false);
    useEffect(() => {
        const measure = () => {
            const el = document.getElementById('inicio');
            if (el) setHeroTop(Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY)));
        };
        measure();
        const t = setTimeout(measure, 400);
        window.addEventListener('resize', measure);
        return () => { clearTimeout(t); window.removeEventListener('resize', measure); };
    }, [visible, cmsLoading]);

    const goTo = useCallback((id: string, origin?: string) => {
        if (origin) trackSolidarity('solidarity_campaign_cta_click', { cta: origin, target: id });
        const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';
        if (id === 'inicio') {
            window.scrollTo({ top: 0, behavior });
        } else {
            document.getElementById(id)?.scrollIntoView({ behavior, block: 'start' });
        }
        // El ancla queda en la dirección para poder compartir el bloque, sin
        // sumar una entrada al historial por cada clic del menú.
        const { pathname, search } = window.location;
        window.history.replaceState(null, '', `${pathname}${search}${id === 'inicio' ? '' : `#${id}`}`);
    }, []);

    // Al llegar: arriba, o al bloque que pide el ancla del enlace compartido.
    const ready = visible && !cmsLoading;
    useEffect(() => {
        if (!ready) return;
        const id = window.location.hash.replace(/^#/, '');
        if (id && ANCHORS.includes(id)) {
            requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
        } else {
            window.scrollTo(0, 0);
        }
    }, [ready]);

    // Analítica: la visita, y una sola vez la llegada a «Cómo participar».
    useEffect(() => {
        if (!ready || !publicada) return;
        trackSolidarity('solidarity_campaign_view', { phase: fase });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, publicada]);
    useEffect(() => {
        if (!ready || !publicada || typeof IntersectionObserver === 'undefined') return;
        const el = document.getElementById('como-participar');
        if (!el) return;
        const io = new IntersectionObserver((entries) => {
            if (entries.some(e => e.isIntersecting)) {
                trackSolidarity('solidarity_campaign_participation_view');
                io.disconnect();
            }
        }, { threshold: 0.3 });
        io.observe(el);
        return () => io.disconnect();
    }, [ready, publicada]);

    // El <head> durante la navegación interna. La fuente principal es el
    // servidor (`seoServe.js`); esto lo mantiene al pasar de otra página a ésta.
    const seoImage = content.seo.imagen || content.hero.imagen || SOLIDARITY_OG_IMAGE;
    useSEO({
        title: content.seo.titulo,
        description: content.seo.descripcion,
        path: SOLIDARITY_PATH,
        image: seoImage.startsWith('/') && typeof window !== 'undefined' ? `${window.location.origin}${seoImage}` : seoImage,
        // Mientras carga NO se declara nada: el servidor ya mandó la etiqueta
        // correcta y un `noindex` provisional la pisaría.
        noindex: !clubLoading && !cmsLoading && !(visible && publicada),
    });
    useEffect(() => {
        if (!visible) return;
        // `useSEO` le añade el nombre del sitio al título; acá se deja el que
        // la campaña declara, y la tarjeta social con su propio titular.
        document.title = content.seo.titulo;
        const set = (attr: 'name' | 'property', key: string, value: string) => {
            if (value) document.querySelector(`meta[${attr}="${key}"]`)?.setAttribute('content', value);
        };
        if (publicada) set('name', 'robots', 'index, follow, max-image-preview:large');
        set('property', 'og:title', content.seo.ogTitulo);
        set('property', 'og:description', content.seo.ogDescripcion);
        set('name', 'twitter:title', content.seo.ogTitulo);
        set('name', 'twitter:description', content.seo.ogDescripcion);
    }, [visible, publicada, content.seo.titulo, content.seo.ogTitulo, content.seo.ogDescripcion]);

    // ── Qué se pinta ─────────────────────────────────────────────────────────
    if (clubLoading || (esSitio && cmsLoading)) {
        return <div className="min-h-screen bg-white" aria-busy="true" />;
    }
    // En otro sitio la dirección no existe; en borrador, sólo la ve el panel.
    if (!visible) return <RutaNoEncontrada />;

    // v4.1390 — El video de la portada, con el MISMO reproductor y marco que el
    // video institucional de Club Platform. Un enlace que no se puede resolver
    // no se pinta: nunca un reproductor roto en la portada.
    const heroVideo = heroVideoOf(content.hero);
    // Con video, la portada va centrada: la foto lateral no se muestra (sigue guardada).
    const conFoto = !!content.hero.imagen && !heroVideo;
    const { hero, aviso, causa, proposito, participar, reconocimiento, fechas, clubes, banco, reporte, faq, documentos, cierre, estado } = content;
    const shareUrl = solidarityPublicUrl(club);
    const docs = (documentos.items || []).filter(d => d && d.titulo && /^https?:\/\//i.test(d.url || ''));
    const preguntas = (faq.items || []).filter(q => q && q.pregunta && q.respuesta);
    const hitos = withTitle(fechas.items);
    const hitoEstados = timelineStates(hitos, now);
    const codigos = withTitle(clubes.codigos);
    const pasos = withTitle(participar.pasos);
    const section = { scrollMarginTop: anchorOffset };
    const hayResultado = fase === 'finalizada' && !!(estado.resultadoTitulo || estado.resultadoTexto);

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col font-sans overflow-x-clip">
            <Navbar />

            <main className="flex-1">

                {/* 01 · Hero */}
                <section id="inicio" style={{ ...GEO_BLUE, ...section }}>
                    <div className={`mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:px-8 ${heroVideo ? 'pt-6 pb-12 md:pt-7 md:pb-14' : 'py-14 md:py-20'} ${conFoto ? 'lg:grid-cols-2' : ''}`}>
                        <div className={conFoto ? '' : `mx-auto text-center ${heroVideo ? 'max-w-4xl' : 'max-w-3xl'}`}>
                            {hero.logo && (
                                <img
                                    src={hero.logo} alt="Rotario ayuda a Rotario"
                                    className={`mb-8 h-20 w-auto max-w-[260px] object-contain md:h-24 ${conFoto ? '' : 'mx-auto'}`}
                                />
                            )}
                            <Etiqueta light>{hero.etiqueta}</Etiqueta>
                            <h1 className="text-4xl leading-tight text-white md:text-5xl">{hero.titulo}</h1>
                            {heroVideo && (
                                // v4.1393 — Con video, la portada COMPLETA (etiqueta, título, video,
                                // descripción y botones) entra en la primera pantalla: el ancho del
                                // video se acota por la ALTURA de la ventana, descontando lo que hay
                                // sobre la portada (medido) y el texto de la portada (HERO_TEXT_RESERVE).
                                <div className="mx-auto mt-6 text-left" style={{ width: '100%', maxWidth: heroVideoMaxWidth(heroTop || siteNavHeight) }}>
                                    <InstitutionalVideoPlayer video={heroVideo} accentHex="#F7A81B" address="rotary4281.org" withSound={content.hero.videoSonido !== 'silencio'} withControls={content.hero.videoModo === 'reproductor'} />
                                </div>
                            )}
                            <p className={`${heroVideo ? 'mt-5' : 'mt-6'} text-lg font-light leading-relaxed text-white/90`}>{hero.descripcion}</p>
                            <div className={`${heroVideo ? 'mt-6' : 'mt-9'} flex flex-col gap-4 sm:flex-row ${conFoto ? '' : 'sm:justify-center'}`}>
                                {abierta ? (
                                    <a href="#como-participar" onClick={(e) => { e.preventDefault(); goTo('como-participar', 'hero_primary'); }} className={BTN_GOLD}>
                                        {hero.ctaPrincipal}
                                    </a>
                                ) : (
                                    <a href="#como-participar" onClick={(e) => { e.preventDefault(); goTo('como-participar', 'hero_closed'); }} className={BTN_GOLD}>
                                        {hayResultado ? 'Conoce el resultado' : 'Gracias por tu solidaridad'}
                                    </a>
                                )}
                                {/^https?:\/\//i.test((hero.ctaSecundarioUrl || '').trim()) ? (
                                    // v4.1397 — Con enlace (un PDF de la Biblioteca u otro), se abre en una pestaña nueva.
                                    <a href={hero.ctaSecundarioUrl.trim()} target="_blank" rel="noopener noreferrer"
                                        onClick={() => trackSolidarity('solidarity_campaign_document_download', { document: 'hero_secondary', url: hero.ctaSecundarioUrl.trim() })}
                                        className={BTN_GHOST}>
                                        {hero.ctaSecundario} <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                        <span className="sr-only"> (se abre en una pestaña nueva)</span>
                                    </a>
                                ) : (
                                    <a href="#sobre-la-campana" onClick={(e) => { e.preventDefault(); goTo('sobre-la-campana', 'hero_secondary'); }} className={BTN_GHOST}>
                                        {hero.ctaSecundario}
                                    </a>
                                )}
                            </div>
                        </div>
                        {conFoto && (
                            <img
                                src={hero.imagen} alt={hero.imagenAlt || ''}
                                fetchPriority="high" decoding="async"
                                className="aspect-[4/3] w-full rounded-2xl object-cover lg:aspect-[5/4]"
                            />
                        )}
                    </div>
                </section>

                {/* 02 · La franja de datos se retiró a pedido del cliente (v4.1391). */}

                {/* 02b · v4.1453 — Aviso de la ampliación del plazo: compacto, sin tocar la portada. */}
                {abierta && aviso.visible && (aviso.titulo || aviso.fechaDestacada) && (
                    <section aria-labelledby="aviso-ampliacion" className="bg-white py-8 md:py-10">
                        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
                            <div className="grid items-center gap-6 rounded-2xl border border-gray-200 border-l-[6px] border-l-[#F7A81B] bg-white p-6 shadow-sm sm:p-8 lg:grid-cols-[1fr_auto] lg:gap-10">
                                <div>
                                    <Etiqueta>{aviso.etiqueta}</Etiqueta>
                                    <h2 id="aviso-ampliacion" className="text-2xl font-bold leading-tight text-[#333333] md:text-3xl">{aviso.titulo}</h2>
                                    {aviso.descripcion && <p className="mt-3 leading-relaxed text-gray-700">{aviso.descripcion}</p>}
                                    {aviso.frase && <p className="mt-3 font-semibold text-rotary-blue">{aviso.frase}</p>}
                                </div>
                                <div className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-center lg:flex-col lg:items-stretch">
                                    {aviso.fechaDestacada && (
                                        <div className="rounded-xl px-6 py-4 text-center" style={GEO_BLUE}>
                                            {aviso.destacado && <p className="text-xs font-bold uppercase tracking-wider text-white/90">{aviso.destacado}</p>}
                                            <p className="mt-1 flex items-center justify-center gap-2 text-xl font-bold text-[#F7A81B] sm:text-2xl">
                                                <CalendarClock className="h-5 w-5 shrink-0" aria-hidden="true" /> {aviso.fechaDestacada}
                                            </p>
                                        </div>
                                    )}
                                    {aviso.cta && (
                                        <a href="#como-participar" onClick={(e) => { e.preventDefault(); goTo('como-participar', 'extension_notice'); }} className={BTN_GOLD}>
                                            {aviso.cta}
                                        </a>
                                    )}
                                </div>
                            </div>
                        </div>
                    </section>
                )}

                {/* 03 · Sobre la campaña */}
                <section id="sobre-la-campana" style={section} className="bg-rotary-concrete py-16 md:py-24">
                    <div className="mx-auto grid max-w-6xl items-start gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
                        <div>
                            <Etiqueta>{causa.etiqueta}</Etiqueta>
                            <Titulo>{causa.titulo}</Titulo>
                            <div className="mt-7 space-y-5">
                                {paragraphs(causa.parrafos).map((p, i) => (
                                    <p key={i} className="text-lg leading-relaxed text-gray-800">{p}</p>
                                ))}
                            </div>
                        </div>
                        <div className="lg:pt-10">
                            {causa.frase && (
                                <blockquote className="border-l-4 border-[#F7A81B] bg-white py-6 pl-6 pr-6">
                                    <p className="text-2xl font-light leading-snug text-rotary-blue">{causa.frase}</p>
                                </blockquote>
                            )}
                            {/* v4.1395 — La fotografía va DEBAJO de la frase destacada. */}
                            {causa.imagen && (
                                <img
                                    src={causa.imagen} alt={causa.imagenAlt || ''}
                                    loading="lazy" decoding="async"
                                    className={`${causa.frase ? 'mt-8' : ''} aspect-[4/3] w-full rounded-2xl object-cover`}
                                />
                            )}
                        </div>
                    </div>
                </section>

                {/* 04 · Nuestro propósito */}
                <section className="bg-white py-16 md:py-24">
                    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
                        <div className="mx-auto max-w-3xl text-center">
                            <Etiqueta>{proposito.etiqueta}</Etiqueta>
                            <Titulo>{proposito.titulo}</Titulo>
                        </div>
                        <ul className="mt-12 grid gap-10 md:grid-cols-3">
                            {withTitle(proposito.items).map((it, i) => {
                                const Icon = PROPOSITO_ICONS[i % PROPOSITO_ICONS.length];
                                return (
                                    <li key={i} className="text-center">
                                        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-blue-50 text-rotary-blue">
                                            <Icon className="h-7 w-7" aria-hidden="true" />
                                        </span>
                                        <h3 className="mt-5 text-xl font-bold text-[#333333]">{it.titulo}</h3>
                                        <p className="mt-3 leading-relaxed text-gray-700">{it.texto}</p>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                </section>

                {/* 05 · ¿Cómo puedes ayudar? — o el cierre, cuando el plazo venció */}
                <section id="como-participar" style={{ ...GEO_BLUE, ...section }} className="py-16 md:py-24">
                    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
                        {abierta ? (
                            <>
                                <div className="mx-auto max-w-3xl text-center">
                                    <Etiqueta light>{participar.etiqueta}</Etiqueta>
                                    <Titulo light>{participar.titulo}</Titulo>
                                    <p className="mt-6 text-lg font-light leading-relaxed text-white/90">{participar.descripcion}</p>
                                    <div className="mt-10 inline-block rounded-2xl bg-white/10 px-8 py-7 ring-1 ring-white/20 sm:px-14">
                                        <p className="text-4xl font-bold text-[#F7A81B] sm:text-5xl">{participar.monto}</p>
                                        <p className="mt-2 text-sm font-semibold uppercase tracking-wider text-white">{participar.montoEtiqueta}</p>
                                    </div>
                                    {participar.nota && <p className="mx-auto mt-6 max-w-xl text-white/85">{participar.nota}</p>}
                                    {contador && (
                                        <p className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#00246C] px-5 py-2 text-sm font-semibold text-white">
                                            <Clock className="h-4 w-4 text-[#F7A81B]" aria-hidden="true" /> {contador}
                                        </p>
                                    )}
                                </div>
                                <ol className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                                    {pasos.map((p, i) => (
                                        <li key={i} className="rounded-2xl bg-white p-6">
                                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rotary-blue text-sm font-bold text-white" aria-hidden="true">
                                                {String(i + 1).padStart(2, '0')}
                                            </span>
                                            <h3 className="mt-4 text-lg font-bold text-[#333333]">
                                                <span className="sr-only">Paso {i + 1}: </span>{p.titulo}
                                            </h3>
                                            <p className="mt-2 text-sm leading-relaxed text-gray-700">{p.texto}</p>
                                        </li>
                                    ))}
                                </ol>
                                {participar.cta && (
                                    <div className="mt-12 text-center">
                                        <a href="#informacion-para-clubes" onClick={(e) => { e.preventDefault(); goTo('informacion-para-clubes', 'participation'); }} className={BTN_GOLD}>
                                            {participar.cta}
                                        </a>
                                    </div>
                                )}
                            </>
                        ) : (
                            <div className="mx-auto max-w-3xl text-center">
                                <HeartHandshake className="mx-auto h-12 w-12 text-[#F7A81B]" aria-hidden="true" />
                                <div className="mt-6">
                                    <Titulo light>{hayResultado ? (estado.resultadoTitulo || 'Resultado de la campaña') : estado.cierreTitulo}</Titulo>
                                </div>
                                <div className="mt-6 space-y-4">
                                    {paragraphs(hayResultado ? estado.resultadoTexto : estado.cierreTexto).map((p, i) => (
                                        <p key={i} className="text-lg font-light leading-relaxed text-white/90">{p}</p>
                                    ))}
                                </div>
                                {hayResultado && /^https?:\/\//i.test(estado.informeUrl) && (
                                    <a
                                        href={estado.informeUrl} target="_blank" rel="noopener noreferrer"
                                        onClick={() => trackSolidarity('solidarity_campaign_document_download', { document: 'informe' })}
                                        className={`${BTN_GOLD} mt-9`}
                                    >
                                        <Download className="h-4 w-4" aria-hidden="true" /> Consultar el informe
                                    </a>
                                )}
                            </div>
                        )}
                    </div>
                </section>

                {/* 06 · Reconocimiento a la solidaridad */}
                <section id="reconocimiento" style={section} className="bg-rotary-concrete py-16 md:py-24">
                    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
                        <div className={`grid items-center gap-12 ${reconocimiento.imagen ? 'lg:grid-cols-2' : ''}`}>
                            <div className={reconocimiento.imagen ? '' : 'mx-auto max-w-3xl text-center'}>
                                <Etiqueta>{reconocimiento.etiqueta}</Etiqueta>
                                <Titulo>{reconocimiento.titulo}</Titulo>
                                <p className="mt-6 text-lg leading-relaxed text-gray-800">{reconocimiento.descripcion}</p>
                            </div>
                            {reconocimiento.imagen && (
                                <img
                                    src={reconocimiento.imagen} alt={reconocimiento.imagenAlt || ''}
                                    loading="lazy" decoding="async"
                                    className="aspect-[16/10] w-full rounded-2xl object-cover"
                                />
                            )}
                        </div>
                        <ul className="mt-12 grid gap-6 md:grid-cols-2">
                            {withTitle(reconocimiento.items).map((it, i) => {
                                const Icon = RECONOCIMIENTO_ICONS[i % RECONOCIMIENTO_ICONS.length];
                                return (
                                    <li key={i} className="flex gap-5 rounded-2xl border border-gray-200 bg-white p-6 sm:p-8">
                                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#F7A81B]/20 text-[#00246C]">
                                            <Icon className="h-6 w-6" aria-hidden="true" />
                                        </span>
                                        <div>
                                            <h3 className="text-xl font-bold text-[#333333]">{it.titulo}</h3>
                                            <p className="mt-2 leading-relaxed text-gray-700">{it.texto}</p>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                        {/* v4.1453 — Sin fecha confirmada, «Próximamente»: nunca se infiere de la Lotería. */}
                        <p className="mx-auto mt-10 max-w-3xl text-center text-gray-700">
                            <CalendarDays className="mr-2 inline h-5 w-5 text-rotary-blue" aria-hidden="true" />
                            <strong className="text-[#333333]">Fecha de selección: {reconocimiento.seleccion.trim() || 'Próximamente'}.</strong>{' '}
                            {reconocimiento.nota}
                        </p>
                    </div>
                </section>

                {/* 07 · Fechas importantes */}
                {hitos.length > 0 && (
                    <section className="bg-white py-16 md:py-24">
                        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
                            <div className="text-center">
                                <Titulo>{fechas.titulo}</Titulo>
                                {contador && (
                                    <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-blue-50 px-5 py-2 text-sm font-semibold text-rotary-blue">
                                        <Clock className="h-4 w-4" aria-hidden="true" /> {contador}
                                    </p>
                                )}
                            </div>
                            {/* Vertical en el móvil, horizontal desde `lg`. */}
                            <ol className="relative mt-12 border-l-2 border-gray-200 pl-8 lg:grid lg:border-l-0 lg:border-t-2 lg:pl-0" style={{ gridTemplateColumns: `repeat(${hitos.length}, minmax(0, 1fr))` }}>
                                {hitos.map((h, i) => {
                                    const st = hitoEstados[i];
                                    const badge = HITO_BADGE[st];
                                    return (
                                    <li key={i} className="relative pb-10 last:pb-0 lg:px-4 lg:pb-0 lg:pt-8 lg:text-center">
                                        <span className={`absolute -left-[41px] top-1 h-4 w-4 rounded-full border-4 border-white ring-2 lg:-top-[9px] lg:left-1/2 lg:-translate-x-1/2 ${st === 'cumplido' ? 'bg-gray-400 ring-gray-300' : st === 'en-curso' ? 'bg-[#F7A81B] ring-rotary-blue' : 'bg-white ring-rotary-blue'}`} aria-hidden="true" />
                                        <span className={`mb-2 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${badge.className}`}>{badge.label}</span>
                                        <h3 className={`text-lg font-bold ${st === 'cumplido' ? 'text-gray-500' : 'text-rotary-blue'}`}>{h.titulo}</h3>
                                        <p className="mt-2 text-sm leading-relaxed text-gray-700">{h.texto}</p>
                                    </li>
                                    );
                                })}
                            </ol>
                        </div>
                    </section>
                )}

                {/* 08 · Información para clubes */}
                <section id="informacion-para-clubes" style={section} className="bg-rotary-concrete py-16 md:py-24">
                    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
                        <div className="mx-auto max-w-3xl text-center">
                            <Etiqueta>{clubes.etiqueta}</Etiqueta>
                            <Titulo>{clubes.titulo}</Titulo>
                            <p className="mt-6 text-lg leading-relaxed text-gray-800">{clubes.descripcion}</p>
                        </div>
                        <ul className="mt-12 grid gap-6 md:grid-cols-3">
                            {withTitle(clubes.roles).map((r, i) => {
                                const Icon = ROLES_ICONS[i % ROLES_ICONS.length];
                                return (
                                    <li key={i} className="rounded-2xl border border-gray-200 bg-white p-6 sm:p-8">
                                        <Icon className="h-8 w-8 text-rotary-blue" aria-hidden="true" />
                                        <h3 className="mt-4 text-xl font-bold text-[#333333]">{r.titulo}</h3>
                                        <p className="mt-2 leading-relaxed text-gray-700">{r.texto}</p>
                                    </li>
                                );
                            })}
                        </ul>
                        {/* v4.1392: sin la línea suelta de aclaración ni el aviso de vista
                            previa. La aclaración sólo va dentro de la tarjeta bancaria. */}
                        {/* v4.1453 — Distribución, activación y validez de los códigos de control. */}
                        {codigos.length > 0 && (
                            <div className="mt-12">
                                {clubes.codigosTitulo && <h3 className="text-center text-2xl font-bold text-[#333333]">{clubes.codigosTitulo}</h3>}
                                <ul className="mt-6 grid gap-6 md:grid-cols-3">
                                    {codigos.map((c, i) => {
                                        const Icon = CODIGOS_ICONS[i % CODIGOS_ICONS.length];
                                        return (
                                            <li key={i} className="flex gap-4 rounded-2xl bg-white p-6">
                                                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-50 text-rotary-blue">
                                                    <Icon className="h-5 w-5" aria-hidden="true" />
                                                </span>
                                                <div>
                                                    <h4 className="font-bold text-[#333333]">{c.titulo}</h4>
                                                    <p className="mt-1 text-sm leading-relaxed text-gray-700">{c.texto}</p>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        )}
                        {banco.validado && banco.numero && <BankCard banco={banco} aclaracion={clubes.aclaracion} />}
                        {/* v4.1453 — Inmediatamente después de los datos bancarios. */}
                        <ReportCard reporte={reporte} />
                    </div>
                </section>

                {/* 09 · Preguntas frecuentes */}
                <section id="preguntas-frecuentes" style={section} className="bg-white py-16 md:py-24">
                    <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
                        <div className="text-center"><Titulo>{faq.titulo}</Titulo></div>
                        <Accordion
                            type="single" collapsible className="mt-10"
                            onValueChange={(v) => { if (v) trackSolidarity('solidarity_campaign_faq_open', { question: preguntas[Number(v)]?.pregunta }); }}
                        >
                            {preguntas.map((q, i) => (
                                <AccordionItem key={i} value={String(i)} className="border-gray-200">
                                    <AccordionTrigger className="py-5 text-left text-lg font-semibold text-[#333333] hover:no-underline hover:text-rotary-blue">
                                        {q.pregunta}
                                    </AccordionTrigger>
                                    <AccordionContent className="text-base leading-relaxed text-gray-700">
                                        <RespuestaFaq texto={q.respuesta} />
                                    </AccordionContent>
                                </AccordionItem>
                            ))}
                        </Accordion>
                    </div>
                </section>

                {/* 10 · Documentación oficial — sólo con archivos reales publicados; sin
                    documentos el bloque no existe, tampoco en la vista previa (v4.1392) */}
                {docs.length > 0 && (
                    <section className="bg-rotary-concrete py-16 md:py-20">
                        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
                            <div className="text-center"><Titulo>{documentos.titulo}</Titulo></div>
                            {(
                                <ul className="mt-10 grid gap-4">
                                    {docs.map((d, i) => (
                                        <li key={i} className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                                            <div className="flex items-start gap-4">
                                                <FileText className="mt-0.5 h-7 w-7 shrink-0 text-rotary-blue" aria-hidden="true" />
                                                <div>
                                                    <h3 className="font-bold text-[#333333]">{d.titulo}</h3>
                                                    {d.descripcion && <p className="mt-1 text-sm text-gray-600">{d.descripcion}</p>}
                                                </div>
                                            </div>
                                            <a
                                                href={d.url} target="_blank" rel="noopener noreferrer"
                                                onClick={() => trackSolidarity('solidarity_campaign_document_download', { document: d.titulo })}
                                                className={`shrink-0 inline-flex items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 ${i === 0 ? 'bg-rotary-blue text-white hover:bg-[#00246C]' : 'border-2 border-rotary-blue text-rotary-blue hover:bg-rotary-blue hover:text-white'}`}
                                            >
                                                <Download className="h-4 w-4" aria-hidden="true" /> Descargar
                                                <span className="sr-only">: {d.titulo}</span>
                                            </a>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </section>
                )}

                {/* 11 · Cierre */}
                <section style={GEO_BLUE} className="py-16 md:py-24">
                    <div className="mx-auto max-w-3xl px-4 text-center sm:px-6 lg:px-8">
                        <Titulo light>{cierre.titulo}</Titulo>
                        <p className="mt-6 text-lg font-light leading-relaxed text-white/90">{cierre.descripcion}</p>
                        {cierre.frase && <p className="mt-8 text-2xl font-light leading-snug text-[#F7A81B]">{cierre.frase}</p>}
                        <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
                            {/* v4.1396 — Abre el formulario de contacto: el envío queda en «Contactos & Leads». */}
                            <button type="button" onClick={() => setContactOpen(true)} className={BTN_GOLD}>
                                <Mail className="h-4 w-4" aria-hidden="true" /> {cierre.ctaPrincipal}
                            </button>
                            <ShareButton label={cierre.ctaSecundario} url={shareUrl} title={content.seo.ogTitulo} text={content.seo.ogDescripcion} />
                        </div>
                        <div className="mt-14 border-t border-white/20 pt-8">
                            {cierre.lema && <p className="text-xl font-bold text-white">{cierre.lema}</p>}
                            {lines(cierre.firma).map((l, i) => (
                                <p key={i} className="mt-1 text-sm text-white/80" data-no-translate>{l}</p>
                            ))}
                        </div>
                    </div>
                </section>

            </main>

            <SolidarityContactDialog open={contactOpen} onOpenChange={setContactOpen} clubId={(club as any)?.id || ''} />

            <Footer />
        </div>
    );
};

export default RotarioAyudaARotario;
