import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { ArrowLeft, Calendar, MapPin, Clock, Tag, Loader2, ExternalLink } from 'lucide-react';
import Navbar from '../sections/Navbar';
import Footer from '../sections/Footer';
import RegistrationPanel from '../components/RegistrationPanel';
import EventRegistrationCta, { useEventCta, hasVisibleCta, ctaHiddenByAdmin } from '../components/EventRegistrationCta';
import MediaGallery from '../components/MediaGallery';
import EventVideoPlayer from '../components/EventVideoPlayer';
import { hasEventVideo } from '../lib/eventVideo';
import EventVenueCard from '../components/EventVenueCard';
import EventSidebarImageWidget from '../components/EventSidebarImageWidget';
import EventHotelsSection from '../components/EventHotelsSection';
import EventScheduleSection from '../components/EventScheduleSection';
import EventHeroImage from '../components/EventHeroImage';
import { normalizeHeroMotion } from '../lib/eventHeroMotion';
import { normalizeVenue } from '../lib/eventVenue';
import { sourceTraceOf } from '../lib/districtEcosystem';
import { useClub } from '../contexts/ClubContext';
import { useLang } from '../contexts/LanguageContext';
import { useSEO } from '../hooks/useSEO';
import { formatInZone, PLATFORM_TIMEZONE, TIMEZONE_OPTIONS } from '../../server/lib/eventLifecycle.js';

const API = import.meta.env.VITE_API_URL || '/api';

const typeImages: Record<string, string> = {
    'Servicio': 'https://images.unsplash.com/photo-1532938911079-1b06ac7ceec7?w=1200&h=500&fit=crop',
    'Fundraising': 'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?w=1200&h=500&fit=crop',
    'Fija': 'https://images.unsplash.com/photo-1517457373958-b7bdd4587205?w=1200&h=500&fit=crop',
    'Institucional': 'https://images.unsplash.com/photo-1505373877841-8d25f7d46678?w=1200&h=500&fit=crop',
    'Integración': 'https://images.unsplash.com/photo-1529543544282-ea49407407db?w=1200&h=500&fit=crop',
    'conference': 'https://images.unsplash.com/photo-1505373877841-8d25f7d46678?w=1200&h=500&fit=crop',
    'meeting': 'https://images.unsplash.com/photo-1517457373958-b7bdd4587205?w=1200&h=500&fit=crop',
};
const defaultImage = 'https://images.unsplash.com/photo-1517457373958-b7bdd4587205?w=1200&h=500&fit=crop';

const TYPE_LABELS: Record<string, string> = {
    meeting: 'Reunión', Servicio: 'Servicio', Fundraising: 'Fundraising',
    Fija: 'Fija', Institucional: 'Institucional', Integración: 'Integración',
    conference: 'Conferencia', other: 'Otro',
};

// Evento original de la Conferencia LATIR. El panel de inscripción nació
// cableado a este id; desde v4.603 cualquier evento de cualquier sitio puede
// tener el suyo, y este id sólo se conserva para que la ficha ya publicada de
// LATIR siga viéndose exactamente igual (sus textos y precios por defecto).
const LATIR_EVENT_ID = '2038324a-0e04-497c-9328-fbaeb9ce2992';

/**
 * ¿Este evento muestra el panel de inscripción?
 * El evento original de LATIR siempre. Los demás, cuando el administrador
 * activó el panel o llenó algún campo en la pestaña "Panel de inscripción".
 */
const hasRegistrationPanel = (event: any): boolean => {
    if (event?.id === LATIR_EVENT_ID) return true;
    // v4.606 — Con el registro de asistentes abierto, el panel se muestra
    // siempre: es la puerta de entrada al formulario de inscripción.
    if (event?.metadata?.registration?.enabled === true) return true;
    const cfg = event?.metadata?.latir;
    if (!cfg || typeof cfg !== 'object') return false;
    if (cfg.enabled === true) return true;
    if (cfg.enabled === false) return false;
    return Object.values(cfg).some(v => typeof v === 'string' && v.trim() !== '');
};

// Barra lateral con el panel de inscripción del evento. Desde v4.602 el panel
// vive en `RegistrationPanel` para poder reutilizarlo en otros sitios; aquí
// sólo se arman sus valores.
//
// Los textos y precios por defecto son los del evento original de LATIR y se
// aplican SÓLO a ese evento, para que su ficha publicada no cambie en nada. En
// cualquier otro evento el panel muestra únicamente lo que el administrador
// haya llenado, con el título y la sede del propio evento como respaldo — así
// un evento nuevo nunca hereda los datos de la Conferencia.
const EventRegistrationSidebar = ({ event, showCountdown }: { event: any; showCountdown: boolean }) => {
    const cfg = event?.metadata?.latir || {};
    const isLatir = event?.id === LATIR_EVENT_ID;
    const { club } = useClub();
    // v4.606 — Si el evento tiene el registro de asistentes abierto y el
    // administrador no puso un enlace propio, el botón lleva al formulario
    // de inscripción del evento.
    const selfRegistration = event?.metadata?.registration?.enabled === true
        ? `/eventos/${event.slug || event.id}/registro`
        : '';

    // v4.650 — Cuando el evento tiene categorías de inscripción configuradas,
    // el botón único se reemplaza por la botonera segmentada: el registro
    // principal y CADRES debajo.
    //
    // v4.652 — Cuál es el principal lo decide el IDIOMA ACTIVO del sitio, no el
    // país: `lang` entra en el hook y al cambiarlo se vuelven a pedir los
    // botones, así que la ficha se actualiza sola sin recargar.
    const eventRef = event?.slug || event?.id;
    const { lang } = useLang();
    const clubId = (club as any)?.id;
    const { cta, loading: ctaLoading } = useEventCta(clubId, eventRef, lang);
    const actions = hasVisibleCta(cta)
        ? <EventRegistrationCta cta={cta!} eventRef={eventRef} />
        : undefined;
    // v4.1266 — El botón de respaldo (`buttonLink`) sólo se pinta cuando ya se
    // sabe que la botonera por categoría no lo reemplaza: ni mientras se
    // consulta (aparecería y desaparecería) ni si el administrador escondió los
    // botones de las categorías («Mostrar botón de inscripción en la página
    // pública»). En ese caso el secundario —«Aporte realizado desde
    // COLROTARIOS»— queda como la acción principal del panel.
    const holdFallback = (ctaLoading && Boolean(clubId && eventRef)) || ctaHiddenByAdmin(cta);

    return (
        <RegistrationPanel
            actions={actions}
            headerLogo={cfg.headerLogo}
            title={cfg.title || (isLatir ? 'Distrito 4921,\nPatagonia\nArgentina' : event?.title || '')}
            subtitle={cfg.subtitle || (isLatir ? 'El destino de nuestras\nnuevas historias.' : event?.location || '')}
            // v4.1247 — La cuenta regresiva sólo tiene sentido ANTES del inicio:
            // en un evento en curso, finalizado, cancelado o sin fecha marcaría
            // 00:00:00:00 (o una fecha de relleno).
            startDate={showCountdown ? event?.startDate : undefined}
            buttonLabel={cfg.buttonLabel || 'Inscripciones'}
            buttonLink={holdFallback ? '' : (cfg.buttonLink || selfRegistration || (isLatir ? 'https://forms.gle/CXWqMj5w335h4qm69' : ''))}
            secondaryLabel={cfg.secondaryLabel}
            secondaryLink={cfg.secondaryLink}
            ticketGeneralLabel={cfg.ticketGeneralLabel || 'Ticket general:'}
            ticketGeneral={cfg.ticketGeneral || (isLatir ? 'USD 550' : '')}
            ticketNote={cfg.ticketDesc || (isLatir ? 'A partir del 15/03: USD 625' : '')}
            ticketRotexLabel={cfg.ticketRotexLabel || 'Ticket ROTEX:'}
            ticketRotex={cfg.ticketRotex || (isLatir ? 'USD 200' : '')}
            closeDateText={cfg.closeDateText || (isLatir ? '31/03/2026' : '')}
            footerImage={cfg.footerImage}
        />
    );
};

const EventoDetalle = () => {
    const { locale } = useLang();
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const { club } = useClub();
    const [event, setEvent] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    useEffect(() => { window.scrollTo(0, 0); }, [id]);

    useEffect(() => {
        if (!club?.id || !id) return;
        const load = async () => {
            setLoading(true);
            try {
                const res = await fetch(`${API}/clubs/${club.id}/events/${id}`);
                if (!res.ok) { setError('Evento no encontrado'); return; }
                const data = await res.json();
                setEvent(data);
            } catch {
                setError('Error al cargar el evento');
            } finally {
                setLoading(false);
            }
        };
        load();
    }, [club?.id, id]);

    // ── Dirección canónica del evento (v4.658) ───────────────────────
    //
    // La ficha se abre igual con el id interno que con el slug, porque el
    // endpoint acepta los dos. Pero un enlace guardado antes de que el evento
    // tuviera slug —o escrito con el id a mano— deja al visitante mirando
    // "/eventos/205348ec-83fd-475d-931c-9cdc3fdf8f62" en la barra de
    // direcciones. Cuando el evento TIENE slug, esa es su dirección: se
    // reemplaza la del navegador por ella.
    //
    // Va con `replace` para no dejar la dirección con el id en el historial, y
    // conserva la query y el ancla. Sólo actúa cuando hay slug y es distinto
    // del parámetro actual, así que no puede entrar en bucle.
    const canonicalRef = event?.slug || id;
    useEffect(() => {
        if (!event?.slug || !id || id === event.slug) return;
        navigate(`/eventos/${event.slug}${location.search}${location.hash}`, { replace: true });
    }, [event?.slug, id, location.search, location.hash, navigate]);

    useSEO({
        title: event?.title || 'Evento',
        description: event?.description?.slice(0, 150) || '',
        path: `/eventos/${canonicalRef}`,
    });

    // v4.1247 — Las fechas se escriben en la zona horaria DEL EVENTO (la que
    // resolvió el servidor), no en la del visitante: el Instituto de Cancún
    // empieza a las 07:30 de Cancún aunque se consulte desde Madrid.
    const lifecycle = event?.lifecycle;
    const eventTz: string = lifecycle?.timezone || PLATFORM_TIMEZONE;
    const formatDate = (dateStr: string) => {
        if (!dateStr) return '';
        return formatInZone(dateStr, eventTz, locale, {
            weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
        });
    };

    const formatTime = (dateStr: string) => {
        if (!dateStr || lifecycle?.allDay) return '';
        return formatInZone(dateStr, eventTz, locale, { hour: '2-digit', minute: '2-digit' });
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-white">
                <Navbar />
                <div className="flex items-center justify-center py-32">
                    <Loader2 className="w-10 h-10 text-rotary-blue animate-spin" />
                </div>
                <Footer />
            </div>
        );
    }

    if (error || !event) {
        return (
            <div className="min-h-screen bg-white">
                <Navbar />
                <div className="flex flex-col items-center justify-center py-32 gap-4">
                    <p className="text-gray-500 text-lg">{error || 'Evento no encontrado'}</p>
                    <Link to="/eventos" className="text-rotary-blue font-semibold hover:underline flex items-center gap-2">
                        <ArrowLeft className="w-4 h-4" /> Volver a Eventos
                    </Link>
                </div>
                <Footer />
            </div>
        );
    }

    const descriptionParagraphs = event.description
        ? event.description.split(/\n\n+/).map((p: string) => p.trim()).filter(Boolean)
        : [];

    const hasImages = event.images && event.images.length > 0;

    // Estado del evento: lo calculó el servidor con SU hora al servir la ficha
    // (no el reloj del visitante, que puede estar mal puesto).
    const editorial: string = lifecycle?.editorial || 'published';
    const temporal: string = lifecycle?.temporal || 'upcoming';
    const isCancelled = editorial === 'cancelled';
    const isTbd = temporal === 'tbd';
    const isFinished = temporal === 'finished';
    const showCountdown = !isCancelled && temporal === 'upcoming';
    const tzLabel = TIMEZONE_OPTIONS.find(o => o.value === eventTz)?.label || eventTz;
    const statusChip = isCancelled
        ? { label: 'Cancelado', className: 'bg-red-600 text-white' }
        : isFinished
            ? { label: 'Evento finalizado', className: 'bg-gray-900/70 text-white' }
            : temporal === 'ongoing'
                ? { label: 'En curso', className: 'bg-emerald-600 text-white' }
                : isTbd
                    ? { label: 'Fecha por confirmar', className: 'bg-rotary-gold text-white' }
                    : null;
    const coverImg = event.image || (event.images && event.images[0]) || null;
    // v4.1276.0 — Con el movimiento de la portada, el título entra con un fundido.
    const heroMotionOn = normalizeHeroMotion(event.metadata?.heroMotion).enabled;

    return (
        <div className="min-h-screen bg-white">
            <Navbar />

            {/* Hero */}
            <div className="relative h-[420px] md:h-[520px] overflow-hidden">
                {/* v4.1276.0 — Acercamiento muy suave al cargar (configurable por evento). */}
                <EventHeroImage
                    src={coverImg || (typeImages[event.type] || defaultImage)}
                    alt={event.title}
                    motion={event.metadata?.heroMotion}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
                <div className={`absolute bottom-0 left-0 right-0 px-6 pb-10 max-w-7xl mx-auto ${heroMotionOn ? 'animate-in fade-in slide-in-from-bottom-3 duration-1000 motion-reduce:animate-none' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2 mb-4">
                        <span className="inline-block bg-white/20 backdrop-blur-md text-white text-[11px] font-black uppercase tracking-widest px-3 py-1 rounded-full">
                            {TYPE_LABELS[event.type] || event.type || 'Evento'}
                        </span>
                        {statusChip && (
                            <span className={`inline-block text-[11px] font-black uppercase tracking-widest px-3 py-1 rounded-full ${statusChip.className}`}>
                                {statusChip.label}
                            </span>
                        )}
                    </div>
                    <h1 className="text-3xl md:text-5xl font-black text-white leading-tight max-w-4xl">
                        {event.title}
                    </h1>
                </div>
            </div>

            {/* Content */}
            <div className="max-w-7xl mx-auto px-6 py-12">

                {/* Back — v4.1247: un evento finalizado vuelve a su historial. */}
                <Link
                    to={isFinished && !isCancelled ? '/eventos/anteriores' : '/eventos'}
                    className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-rotary-blue transition-colors mb-10"
                >
                    <ArrowLeft className="w-4 h-4" /> {isFinished && !isCancelled ? 'Volver a Eventos anteriores' : 'Volver a Eventos'}
                </Link>

                {/* v4.1247 — La ficha de un evento que ya pasó o se canceló sigue
                    disponible (los enlaces compartidos no se rompen), pero lo dice. */}
                {(isCancelled || isFinished) && (
                    <div className={`mb-10 rounded-2xl border px-5 py-4 text-sm ${isCancelled ? 'border-red-100 bg-red-50 text-red-900' : 'border-gray-200 bg-gray-50 text-gray-700'}`}>
                        {isCancelled
                            ? <>Este evento fue <strong>cancelado</strong>. Conservamos su información como referencia.</>
                            : <>Este evento <strong>ya finalizó</strong>. Conservamos su información, galería y materiales como memoria de la actividad.</>}
                    </div>
                )}

                {/* v4.747 — Un evento traído de otro sitio del ecosistema ACREDITA a
                    su organizador y enlaza a su ficha original. Es lo que separa
                    promocionar de apropiarse, y es además donde vive la inscripción:
                    la copia no la tiene (el formulario cuelga del id del evento
                    original), así que quien quiera inscribirse tiene que llegar allá. */}
                {sourceTraceOf(event) && (
                    <div className="mb-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sky-100 bg-sky-50/70 px-5 py-4">
                        <p className="text-sm text-sky-900">
                            Organiza <strong>{sourceTraceOf(event)?.clubName || 'otra organización del distrito'}</strong>.
                            {' '}Publicamos este evento para difundirlo; la información oficial y la
                            inscripción están en su sitio.
                        </p>
                        {sourceTraceOf(event)?.url && (
                            <a
                                href={sourceTraceOf(event)?.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-2 rounded-xl bg-rotary-blue px-4 py-2 text-sm font-bold text-white transition hover:bg-rotary-navy"
                            >
                                Ver el evento original <ExternalLink className="w-4 h-4" />
                            </a>
                        )}
                    </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">

                    {/* Main content */}
                    <div className="lg:col-span-2 space-y-6">
                        {descriptionParagraphs.length > 0 ? (
                            <div className="space-y-5 text-gray-700 text-base leading-relaxed">
                                {descriptionParagraphs.map((p: string, i: number) => (
                                    <p key={i}>{p}</p>
                                ))}
                            </div>
                        ) : (
                            !event.htmlContent && <p className="text-gray-400 italic">Sin descripción disponible.</p>
                        )}

                        {/* Video promocional / informativo del evento */}
                        {hasEventVideo(event.metadata?.video) && (
                            <div className="my-8">
                                <EventVideoPlayer
                                    video={event.metadata?.video}
                                    fallbackCover={coverImg}
                                    title={event.title}
                                />
                            </div>
                        )}

                        {/* Galería del evento — v4.607
                            Mosaico de tres columnas con miniaturas del mismo tamaño, que
                            se pasan en grupos. Al pulsar una, el visor la muestra completa
                            sin recortar. Antes era una sola imagen grande cuyo alto cambiaba
                            con cada foto, y la sección quedaba despareja. */}
                        {hasImages && (
                            <MediaGallery
                                images={event.images}
                                className="my-10"
                                altPrefix={`Imagen de ${event.title}`}
                            />
                        )}

                        {/* Hoteles de la conferencia — v4.1275.0
                            Entre el carrusel de fotos y el contenido HTML («¿Qué incluye
                            tu inscripción?»). Apagada o sin diapositivas, no pinta nada. */}
                        <EventHotelsSection
                            hotels={(event as any)?.metadata?.hotels}
                            eventTitle={event.title}
                            eventId={event.id}
                            className="my-10"
                        />

                        {/* Programación del evento — v4.1457.0
                            El mismo carrusel de la galería, con sus propias imágenes y
                            título, justo antes del contenido HTML. Sin imágenes, nada. */}
                        <EventScheduleSection
                            schedule={(event as any)?.metadata?.schedule}
                            eventTitle={event.title}
                            className="my-10"
                        />

                        {/* Rich HTML content */}
                        {/* Las imágenes pegadas dentro del contenido se muestran completas y
                            centradas, aunque vengan con un ancho o un alto fijo en el HTML. */}
                        {event.htmlContent && (
                            <div
                                className="prose prose-blue max-w-none text-gray-700
                                    [&_img]:mx-auto [&_img]:h-auto [&_img]:max-w-full [&_img]:w-auto
                                    [&_img]:object-contain [&_img]:rounded-xl"
                                dangerouslySetInnerHTML={{ __html: event.htmlContent }}
                            />
                        )}
                    </div>

                    {/* Sidebar info */}
                    <div className="space-y-4">
                        {hasRegistrationPanel(event) && (
                            <EventRegistrationSidebar event={event} showCountdown={showCountdown} />
                        )}

                        <div className="bg-gray-50 rounded-2xl p-6 space-y-5 border border-gray-100">

                            {isTbd ? (
                                <div className="flex items-start gap-3">
                                    <Calendar className="w-5 h-5 text-rotary-blue mt-0.5 flex-shrink-0" />
                                    <div>
                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Fecha</p>
                                        <p className="text-sm font-semibold text-gray-800">Por confirmar</p>
                                    </div>
                                </div>
                            ) : (
                                <div className="flex items-start gap-3">
                                    <Calendar className="w-5 h-5 text-rotary-blue mt-0.5 flex-shrink-0" />
                                    <div>
                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Inicio</p>
                                        <p className="text-sm font-semibold text-gray-800 capitalize">{formatDate(event.startDate)}</p>
                                        <p className="text-sm text-gray-500">{formatTime(event.startDate)}</p>
                                    </div>
                                </div>
                            )}

                            {!isTbd && event.endDate && (
                                <div className="flex items-start gap-3">
                                    <Clock className="w-5 h-5 text-rotary-blue mt-0.5 flex-shrink-0" />
                                    <div>
                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Fin</p>
                                        <p className="text-sm font-semibold text-gray-800 capitalize">{formatDate(event.endDate)}</p>
                                        <p className="text-sm text-gray-500">{formatTime(event.endDate)}</p>
                                    </div>
                                </div>
                            )}

                            {!isTbd && !lifecycle?.allDay && lifecycle?.timezone && (
                                <p className="text-xs text-gray-400 -mt-2 pl-8">Hora local del evento · {tzLabel}</p>
                            )}

                            {event.location && (
                                <div className="flex items-start gap-3">
                                    <MapPin className="w-5 h-5 text-rotary-blue mt-0.5 flex-shrink-0" />
                                    <div>
                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Ubicación</p>
                                        <p className="text-sm font-semibold text-gray-800">{event.location}</p>
                                    </div>
                                </div>
                            )}

                            <div className="flex items-start gap-3">
                                <Tag className="w-5 h-5 text-rotary-blue mt-0.5 flex-shrink-0" />
                                <div>
                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Tipo</p>
                                    <p className="text-sm font-semibold text-gray-800">{TYPE_LABELS[event.type] || event.type}</p>
                                </div>
                            </div>
                        </div>

                        {/* La sede: foto, sitio web, contactos y mapa. Sale de
                            `metadata.venue`, que se edita por evento desde el
                            panel — no está escrita en el código, al contrario
                            que el mapa de LATIR que hay debajo. */}
                        <EventVenueCard
                            venue={normalizeVenue((event as any)?.metadata?.venue)}
                            fallbackName={event.location || ''}
                        />

                        {/* Mapa de la sede de la Conferencia LATIR: la dirección está
                            escrita en el código, así que sigue siendo sólo de ese evento. */}
                        {event.id === LATIR_EVENT_ID && (
                            <div className="bg-white rounded-2xl p-3 border border-gray-100 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.05)]">
                                <h3 className="font-normal text-[1.1rem] mt-2 mb-3 text-center text-[#1B2B4D]">Ubicación de la Conferencia</h3>
                                <div className="rounded-xl overflow-hidden h-96 relative bg-gray-100 pointer-events-auto">
                                    <iframe 
                                        width="100%" 
                                        height="100%" 
                                        frameBorder="0" 
                                        scrolling="no" 
                                        src="https://maps.google.com/maps?q=Rayentray+Grand+Hotel,+Puerto+Madryn&hl=es&z=15&output=embed"
                                        title="Ubicación Conferencia LATIR"
                                        className="absolute inset-0 w-full h-full"
                                    ></iframe>
                                </div>
                                <a 
                                    href="https://www.google.com/maps/place/Rayentray+Grand+Hotel/@-42.784889,-65.0097973,843m/data=!3m2!1e3!4b1!4m9!3m8!1s0xbe024aad7797ae1f:0xb4c7f0e9503ba46f!5m2!4m1!1i2!8m2!3d-42.784889!4d-65.0097973!16s%2Fg%2F11b6ts1_39?hl=en-US" 
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    className="block text-center mt-3 mb-1 text-sm font-semibold text-rotary-blue hover:underline"
                                >
                                    Ver ubicación en Google Maps
                                </a>
                            </div>
                        )}

                        {/* Widget de imagen promocional lateral (código de vestuario, afiche, etc.) */}
                        <EventSidebarImageWidget
                            widget={(event as any)?.metadata?.widgets?.sidebarImage || (event as any)?.metadata?.sidebarImage}
                            eventTitle={event.title}
                        />

                    </div>
                </div>
            </div>

            <Footer />
        </div>
    );
};

export default EventoDetalle;
