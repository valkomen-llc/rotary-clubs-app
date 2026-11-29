/**
 * Sitio web de Club Platform — la página de contacto (v4.1374.0)
 *
 * `clubplatform.org/contacto`, con la MISMA estructura que la página
 * «Contacto» de los sitios de clubes y distritos (`src/pages/Contacto.tsx`):
 * encabezado con la textura institucional, tarjetas de información sobre fondo
 * gris, el formulario y su columna lateral, y las preguntas frecuentes. El
 * contenido es el de Club Platform: el formulario es el de solicitudes del
 * sitio institucional (`/platform-site/public/lead`) y los textos salen del
 * contenedor «Llamado final y contacto», que ya no se muestra en la portada.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, ChevronDown, LogIn, Mail, MessageSquare, Loader2 } from 'lucide-react';
import { ContactForm } from './PlatformSiteView';
import { PAGE_HEADER_BACKGROUND } from '../../lib/pageHeader';
import { leerJson } from '../../lib/leerJson';
import { ADMIN_HOST } from '../../lib/platformSiteSpec';

const API = import.meta.env.VITE_API_URL || '/api';
const CONTAINER = 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8';

interface ContactData {
    contact: { title: string; description: string; formEnabled: boolean; formTitle: string; submitLabel: string; successMessage: string; consentText: string };
    faq: { title: string; items: { id: string; question: string; answer: string }[] } | null;
}

const Pregunta = ({ q, a }: { q: string; a: string }) => {
    const [open, setOpen] = useState(false);
    return (
        <div className="bg-white rounded-xl shadow-sm overflow-hidden">
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center justify-between px-6 py-5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-rotary-gold">
                <h3 className="font-bold text-gray-900 pr-4">{q}</h3>
                <ChevronDown className={`w-5 h-5 text-rotary-blue shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {open ? <p className="px-6 pb-5 text-gray-600 leading-relaxed whitespace-pre-line">{a}</p> : null}
        </div>
    );
};

const PlatformContactPage = () => {
    const [data, setData] = useState<ContactData | null>(null);
    const [error, setError] = useState(false);
    useEffect(() => {
        let vivo = true;
        const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 10000);
        fetch(`${API}/platform-site/public/contact`, { signal: ctrl.signal, cache: 'no-store' })
            .then(r => leerJson<ContactData>(r).then(({ data: j }) => { if (vivo) { if (r.ok && j?.contact) setData(j); else setError(true); } }))
            .catch(() => { if (vivo) setError(true); })
            .finally(() => clearTimeout(timer));
        return () => { vivo = false; ctrl.abort(); clearTimeout(timer); };
    }, []);

    const tarjetas = [
        { icono: Mail, titulo: 'Solicitar información', contenido: 'Escríbenos con el formulario', href: '#formulario', interno: false },
        { icono: CalendarClock, titulo: 'Agendar capacitación', contenido: 'Elige el tema, la fecha y la hora', href: '/agendar-capacitacion', interno: true },
        { icono: LogIn, titulo: '¿Ya tienes tu sitio?', contenido: 'Entra a tu panel', href: `https://${ADMIN_HOST}/`, interno: false },
    ];

    return (
        <div className="bg-white">
            <section className="relative overflow-hidden" style={PAGE_HEADER_BACKGROUND}>
                <div className={`relative ${CONTAINER} py-16 md:py-24`}>
                    <div className="text-center max-w-3xl mx-auto">
                        <h1 className="text-3xl md:text-5xl text-white mb-6">Contáctanos</h1>
                        <p className="text-white/80 text-lg md:text-xl">Estamos aquí para ayudarte</p>
                    </div>
                </div>
            </section>

            <section className="py-12 md:py-16 bg-rotary-concrete">
                <div className={CONTAINER}>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        {tarjetas.map(t => {
                            const inner = (
                                <>
                                    <span className="w-14 h-14 bg-rotary-blue/10 rounded-full flex items-center justify-center mx-auto mb-4"><t.icono className="w-7 h-7 text-rotary-blue" aria-hidden /></span>
                                    <h2 className="font-bold text-gray-900 mb-2 text-base">{t.titulo}</h2>
                                    <p className="text-gray-700">{t.contenido}</p>
                                </>
                            );
                            const cls = 'block bg-white rounded-xl p-6 shadow-sm hover:shadow-md transition-shadow text-center h-full focus:outline-none focus-visible:ring-2 focus-visible:ring-rotary-gold';
                            return <div key={t.titulo}>{t.interno ? <Link to={t.href} className={cls}>{inner}</Link> : <a href={t.href} className={cls}>{inner}</a>}</div>;
                        })}
                    </div>
                </div>
            </section>

            <section id="formulario" className="py-16 md:py-24 scroll-mt-24">
                <div className={CONTAINER}>
                    {!data ? (
                        <div className="min-h-[30vh] flex items-center justify-center text-gray-400 gap-2" role="status">{error ? 'No pudimos cargar el formulario. Inténtalo de nuevo en unos segundos.' : <><Loader2 className="w-5 h-5 animate-spin" aria-hidden /> Cargando…</>}</div>
                    ) : (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-start">
                            <div>
                                <h2 className="text-2xl md:text-3xl font-bold text-gray-900 mb-2">Envíanos un mensaje</h2>
                                <p className="text-gray-600 mb-8">Completa el formulario y te responderemos lo antes posible.</p>
                                {data.contact.formEnabled
                                    ? <ContactForm data={data.contact} ctx={{ accent: 'gold', preview: false }} />
                                    : <p className="text-gray-600">El formulario no está disponible en este momento.</p>}
                            </div>
                            <aside className="lg:pt-2">
                                <div className="rounded-2xl p-8 text-white" style={PAGE_HEADER_BACKGROUND}>
                                    <MessageSquare className="w-8 h-8 text-rotary-gold mb-4" aria-hidden />
                                    <h2 className="text-2xl md:text-3xl font-light leading-tight mb-4">{data.contact.title || 'Conoce Club Platform'}</h2>
                                    {data.contact.description ? <p className="text-white/85 leading-relaxed whitespace-pre-line">{data.contact.description}</p> : null}
                                    <ol className="mt-8 space-y-4">
                                        {['Recibimos tu solicitud.', 'El equipo de Club Platform te responde por correo.', 'Si lo necesitas, agendamos una presentación o una capacitación.'].map((paso, i) => (
                                            <li key={paso} className="flex items-start gap-3"><span className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center text-sm font-bold shrink-0">{i + 1}</span><span className="text-white/90 pt-0.5">{paso}</span></li>
                                        ))}
                                    </ol>
                                    <Link to="/agendar-capacitacion" className="mt-8 inline-flex items-center gap-2 rounded-full bg-white text-rotary-blue font-bold text-sm px-5 py-2.5 hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rotary-gold"><CalendarClock className="w-4 h-4" aria-hidden /> Agendar capacitación</Link>
                                </div>
                            </aside>
                        </div>
                    )}
                </div>
            </section>

            {data?.faq && data.faq.items.length ? (
                <section className="py-16 md:py-24 bg-rotary-concrete">
                    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
                        <div className="text-center mb-12"><h2 className="text-2xl md:text-3xl font-bold text-gray-900 mb-4">{data.faq.title}</h2></div>
                        <div className="space-y-4">{data.faq.items.map(f => <Pregunta key={f.id} q={f.question} a={f.answer} />)}</div>
                    </div>
                </section>
            ) : null}
        </div>
    );
};

export default PlatformContactPage;
