// ════════════════════════════════════════════════════════════════════════════
// Ficha pública de un proyecto de la Feria — lo que abre el código QR (v4.1405)
//
// `/p/FP-XXXXXX`: UNA ficha por proyecto, la misma para todos los idiomas.
//   - Muestra lo PUBLICADO por el comité (una fotografía), nunca lo que el club
//     esté editando, ni datos personales, pagos o notas internas.
//   - Inglés SÓLO si un Cadre verificó la traducción; si no, español con un
//     aviso discreto. El idioma: el pedido (`?lang=`), el ya elegido en la
//     plataforma, el del navegador, español. Se puede cambiar sin salir.
//   - `translate="no"`: el traductor automático del sitio NO toca el proyecto
//     (publicar una traducción sin verificar es justo lo que se prohíbe).
//   - `?preview=1` (desde el panel): la vista previa con el token del panel;
//     no se registra como visita.
// ════════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Globe2, HandHeart, Loader2, Mail, MapPin, Share2, ShieldCheck, Users } from 'lucide-react';
import Navbar from '../sections/Navbar';
import Footer from '../sections/Footer';
import { useLang } from '../contexts/LanguageContext';
import { publicRequest, adminPreviewRequest, type EditionInfo } from '../lib/projectPublic';

type Lang = 'es' | 'en';
const BLUE = '#17458F';
const GOLD = '#F7A81B';

interface Item { text: string; original?: boolean }
interface ProjectContent {
    projectName: Item | null; club: Item | null; district: string; location: Item | null; focusAreas: string[];
    blocks: ({ key: string } & Item)[];
    money: { budgetUsd?: number | null; requestedFddUsd?: number | null; clubsDistrictUsd?: number | null; foreignClubsUsd?: number | null };
    pendingBlocks?: number;
}
interface Payload {
    code: string; state: 'published' | 'historic' | 'not_published' | 'retired' | 'unknown'; visible: boolean; reason?: string | null;
    preview?: boolean; publicState?: string; publicStateLabel?: string;
    canonicalUrl?: string; edition?: EditionInfo; publishedAt?: string | null; version?: number;
    langs: { es: boolean; en: boolean }; enVerifiedAt?: string | null; enPendingBlocks?: number;
    project: { es: ProjectContent; en: ProjectContent | null } | null;
    contact?: boolean; contribute?: { url: string; label: string | null } | null; historic?: boolean;
}

const T = {
    es: {
        loading: 'Cargando el proyecto…', club: 'Club Rotario', focus: 'Área de enfoque', location: 'Ubicación',
        budget: 'Presupuesto y financiación', budgetTotal: 'Presupuesto total del proyecto', requested: 'Solicitado al Fondo Distrital Designado (FDD)',
        clubsDistrict: 'Aportes del club y de otros clubes del Distrito', foreign: 'Aportes esperados de clubes del exterior',
        contactTitle: '¿Quieres apoyar o conocer más?', contactText: 'Escríbele al comité de la Feria: conectará tu mensaje con el club responsable del proyecto.',
        contact: 'Contactar al club', contribute: 'Contribuir al proyecto', share: 'Compartir', copied: 'Enlace copiado',
        published: 'Ficha publicada', version: 'versión', code: 'Código', enSoon: 'La versión en inglés aún no está disponible.',
        enVerified: 'Traducción al inglés verificada por Cadres de Rotary', original: 'Texto original en español: su versión en inglés está pendiente de verificación.',
        historic: 'Archivo histórico: este proyecto participó en una edición anterior de la Feria.',
        notYetTitle: 'Este proyecto aún no está disponible', notYetText: 'El comité de la Feria de Proyectos está preparando su ficha pública. Vuelve a escanear el código más adelante.',
        retiredTitle: 'Este proyecto ya no está disponible', retiredText: 'La ficha de este proyecto fue retirada de la Feria de Proyectos.',
        unknownTitle: 'No encontramos este proyecto', unknownText: 'Revisa el código o la dirección.',
        back: 'Ir a la Feria de Proyectos', previewBanner: 'Vista previa del panel — así se vería la ficha publicada con la información actual. No cuenta como visita.',
        previewState: 'Estado público actual', errorTitle: 'No pudimos cargar el proyecto', retry: 'Reintentar',
        formName: 'Nombre', formEmail: 'Correo electrónico', formPhone: 'Teléfono (opcional)', formMessage: 'Mensaje', send: 'Enviar mensaje', sending: 'Enviando…',
        sent: '¡Gracias! Recibimos tu mensaje y lo haremos llegar al club.', close: 'Cerrar', privacy: 'Usaremos tus datos sólo para responder a tu mensaje.',
        beneficiaries: 'beneficiarios', lang: 'Idioma',
    },
    en: {
        loading: 'Loading the project…', club: 'Rotary Club', focus: 'Area of focus', location: 'Location',
        budget: 'Budget and funding', budgetTotal: 'Total project budget', requested: 'Requested from the District Designated Fund (DDF)',
        clubsDistrict: 'Contributions from the club and other District clubs', foreign: 'Expected contributions from international clubs',
        contactTitle: 'Would you like to support or learn more?', contactText: 'Write to the Project Fair committee: they will connect your message with the club behind the project.',
        contact: 'Contact the club', contribute: 'Contribute to the project', share: 'Share', copied: 'Link copied',
        published: 'Published', version: 'version', code: 'Code', enSoon: 'The English version is not available yet.',
        enVerified: 'English translation verified by Rotary Cadres', original: 'Original Spanish text: its English version is pending verification.',
        historic: 'Historical record: this project took part in a previous edition of the Project Fair.',
        notYetTitle: 'This project is not available yet', notYetText: 'The Project Fair committee is preparing its public page. Please scan the code again later.',
        retiredTitle: 'This project is no longer available', retiredText: 'This project was withdrawn from the Project Fair.',
        unknownTitle: 'We could not find this project', unknownText: 'Please check the code or the address.',
        back: 'Go to the Project Fair', previewBanner: 'Admin preview — this is how the page would look if published with the current information. Not counted as a visit.',
        previewState: 'Current public status', errorTitle: 'We could not load the project', retry: 'Try again',
        formName: 'Name', formEmail: 'Email', formPhone: 'Phone (optional)', formMessage: 'Message', send: 'Send message', sending: 'Sending…',
        sent: 'Thank you! We received your message and will forward it to the club.', close: 'Close', privacy: 'We will only use your details to reply to your message.',
        beneficiaries: 'beneficiaries', lang: 'Language',
    },
};

const BLOCK_LABELS: Record<string, { es: string; en: string }> = {
    summary: { es: 'Descripción del proyecto', en: 'About the project' },
    problem: { es: 'Problemática identificada', en: 'The need' },
    objective: { es: 'Objetivo del proyecto', en: 'Project objective' },
    beneficiaries: { es: 'Población beneficiaria', en: 'Beneficiaries' },
    beneficiariesCount: { es: 'Número de beneficiarios', en: 'Number of beneficiaries' },
    impact: { es: 'Impacto esperado', en: 'Expected impact' },
    sustainability: { es: 'Sostenibilidad', en: 'Sustainability' },
    community: { es: 'Participación de la comunidad', en: 'Community involvement' },
};

/** Mismo orden que el servidor (`resolveLang`): pedido, elegido, navegador, español. */
const resolveLang = (explicit: string, chosen: string, browser: string, hasEn: boolean): { lang: Lang; unavailable: boolean } => {
    const norm = (l: string) => String(l || '').toLowerCase().slice(0, 2);
    let wantedEn = false;
    for (const l of [norm(explicit), norm(chosen), norm(browser)]) {
        if (l === 'es') return { lang: 'es', unavailable: wantedEn };
        if (l === 'en') { if (hasEn) return { lang: 'en', unavailable: false }; wantedEn = true; }
    }
    return { lang: 'es', unavailable: wantedEn };
};

const money = (n: number | null | undefined, lang: Lang) => (n || n === 0 ? `US$ ${Number(n).toLocaleString(lang === 'en' ? 'en-US' : 'es-CO', { maximumFractionDigits: 0 })}` : '');
const fmtDate = (iso: string | null | undefined, lang: Lang) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(lang === 'en' ? 'en-US' : 'es-CO', { year: 'numeric', month: 'long', day: 'numeric' });
};

const setMeta = (name: string, content: string | null) => {
    try {
        let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
        if (!content) { el?.remove(); return; }
        if (!el) { el = document.createElement('meta'); el.name = name; document.head.appendChild(el); }
        el.content = content;
    } catch { /* sin DOM */ }
};

const ContactForm = ({ code, lang, src, onSent, onClose }: { code: string; lang: Lang; src: string; onSent: () => void; onClose: () => void }) => {
    const t = T[lang];
    const [form, setForm] = useState({ name: '', email: '', phone: '', message: '', website: '' });
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState<string | null>(null);
    const [done, setDone] = useState(false);
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true); setErr(null);
        try {
            await publicRequest(`/p/${encodeURIComponent(code)}/contacto`, { method: 'POST', body: { ...form, lang, src, referrer: document.referrer } });
            setDone(true); onSent();
        } catch (ex: any) { setErr(ex?.message || 'Error'); } finally { setBusy(false); }
    };
    const field = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[16px] focus:border-blue-600 focus:outline-none sm:text-sm';
    return (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" onClick={onClose}>
            <div role="dialog" aria-modal="true" aria-labelledby="fp-contact" onClick={e => e.stopPropagation()} className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl">
                <h2 id="fp-contact" className="text-lg font-bold text-slate-900">{t.contact}</h2>
                {done ? (
                    <div className="mt-4 space-y-4">
                        <p className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={18} className="mt-0.5 shrink-0" /> {t.sent}</p>
                        <button onClick={onClose} className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white" style={{ background: BLUE }}>{t.close}</button>
                    </div>
                ) : (
                    <form onSubmit={submit} className="mt-3 space-y-3">
                        <p className="text-sm text-slate-600">{t.contactText}</p>
                        <label className="block text-sm font-semibold text-slate-700">{t.formName}<input required minLength={2} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className={field} autoComplete="name" /></label>
                        <label className="block text-sm font-semibold text-slate-700">{t.formEmail}<input required type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} className={field} autoComplete="email" /></label>
                        <label className="block text-sm font-semibold text-slate-700">{t.formPhone}<input type="tel" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} className={field} autoComplete="tel" /></label>
                        <label className="block text-sm font-semibold text-slate-700">{t.formMessage}<textarea required minLength={5} rows={4} value={form.message} onChange={e => setForm(f => ({ ...f, message: e.target.value }))} className={field} /></label>
                        {/* Trampa para robots: oculta a las personas. */}
                        <input tabIndex={-1} aria-hidden="true" autoComplete="off" value={form.website} onChange={e => setForm(f => ({ ...f, website: e.target.value }))} className="hidden" name="website" />
                        {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
                        <p className="text-xs text-slate-400">{t.privacy}</p>
                        <div className="flex gap-2">
                            <button type="submit" disabled={busy} className="flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60" style={{ background: BLUE }}>{busy ? t.sending : t.send}</button>
                            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700">{t.close}</button>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
};

const ProyectoFeriaPublico = () => {
    const { code = '' } = useParams();
    const [params] = useSearchParams();
    const site = useLang();
    const preview = params.get('preview') === '1';
    const [data, setData] = useState<Payload | null>(null);
    const [error, setError] = useState<{ status: number; message: string } | null>(null);
    const [lang, setLangLocal] = useState<Lang>('es');
    const [enWanted, setEnWanted] = useState(false);
    const [contactOpen, setContactOpen] = useState(false);
    const [copied, setCopied] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);
    // Lo que trajo la URL al llegar (el QR trae `src=qr`); se quita de la barra
    // para que la dirección que se copie después no se atribuya al QR.
    const arrival = useRef({ src: params.get('src') || '', utmSource: params.get('utm_source') || '', utmMedium: params.get('utm_medium') || '', lang: params.get('lang') || '' });
    const viewSent = useRef(false);

    useEffect(() => {
        let alive = true;
        setData(null); setError(null);
        const req = preview ? adminPreviewRequest<Payload>(code) : publicRequest<Payload>(`/p/${encodeURIComponent(code)}`);
        req.then(d => { if (alive) setData(d); })
            .catch((e: any) => { if (alive) setError({ status: e?.status || 0, message: e?.message || 'Error' }); });
        return () => { alive = false; };
    }, [code, preview, reloadKey]);

    // El idioma: pedido → elegido en la plataforma → navegador → español.
    useEffect(() => {
        if (!data) return;
        // v4.1421 — Sin ficha visible no hay contenido que traducir: los avisos
        // («no disponible») salen en el idioma del visitante, que es interfaz.
        const r = resolveLang(arrival.current.lang, site.languageChosen ? site.lang : '', typeof navigator !== 'undefined' ? navigator.language : '', !!data.langs?.en || !data.visible);
        setLangLocal(r.lang);
        setEnWanted(r.unavailable);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data]);

    // Dirección canónica: el QR siempre lleva al dominio de la Feria. Se compara
    // sin «www.» para no entrar en un bucle con la redirección del dominio.
    // (Puro: decide; el salto lo da el efecto de abajo, y la vista no se
    // registra en el dominio equivocado.)
    const redirectTo = useMemo(() => {
        if (!data?.canonicalUrl || preview) return null;
        try {
            const target = new URL(data.canonicalUrl);
            const bare = (h: string) => h.replace(/^www\./, '').toLowerCase();
            const here = window.location.hostname;
            if (here === 'localhost' || here === '127.0.0.1' || bare(target.hostname) === bare(here)) return null;
            const q = new URLSearchParams();
            if (arrival.current.src) q.set('src', arrival.current.src);
            if (arrival.current.lang) q.set('lang', arrival.current.lang);
            return `${data.canonicalUrl}${q.toString() ? `?${q}` : ''}`;
        } catch { return null; }
    }, [data, preview]);
    const redirected = !!redirectTo;
    useEffect(() => { if (redirectTo) window.location.replace(redirectTo); }, [redirectTo]);

    const sendEvent = useCallback((kind: string, extra: Record<string, unknown> = {}) => {
        if (preview || !data?.visible) return;
        publicRequest(`/p/${encodeURIComponent(data.code)}/evento`, {
            method: 'POST',
            body: { kind, src: arrival.current.src, utmSource: arrival.current.utmSource, utmMedium: arrival.current.utmMedium, referrer: document.referrer, lang, ...extra },
        }).catch(() => { /* medir nunca rompe la ficha */ });
    }, [preview, data, lang]);

    // Una vista por carga (no cuenta la vista previa del panel).
    useEffect(() => {
        if (!data || redirected || viewSent.current || preview || !data.visible) return;
        viewSent.current = true;
        sendEvent('view');
        try {
            const u = new URL(window.location.href);
            if (u.searchParams.has('src')) { u.searchParams.delete('src'); window.history.replaceState(null, '', u.toString()); }
        } catch { /* ignorar */ }
    }, [data, redirected, preview, sendEvent]);

    const content = data?.project ? (lang === 'en' && data.project.en ? data.project.en : data.project.es) : null;
    const t = T[lang];

    useEffect(() => {
        const name = content?.projectName?.text;
        document.title = name ? `${name} · ${data?.edition?.short || 'Feria de Proyectos'}` : (data?.edition?.name || 'Feria de Proyectos Rotary Colombia');
        setMeta('robots', preview || !data?.visible ? 'noindex, nofollow' : null);
        return () => setMeta('robots', null);
    }, [content, data, preview]);

    const switchLang = (l: Lang) => {
        if (l === lang) return;
        if (l === 'en' && !data?.langs?.en) return;
        setLangLocal(l);
        try { site.setLang(l); } catch { /* el sitio conserva la elección */ }
        try { const u = new URL(window.location.href); u.searchParams.set('lang', l); window.history.replaceState(null, '', u.toString()); } catch { /* ignorar */ }
        sendEvent('lang', { lang: l });
    };

    const share = async () => {
        const url = `${data?.canonicalUrl || window.location.href.split('?')[0]}?src=share`;
        const title = content?.projectName?.text || '';
        sendEvent('share');
        try {
            if ((navigator as any).share) { await (navigator as any).share({ title, url }); return; }
            await navigator.clipboard.writeText(url);
            setCopied(true); setTimeout(() => setCopied(false), 2500);
        } catch { /* cancelado */ }
    };
    const contribute = () => {
        if (!data?.contribute?.url) return;
        sendEvent('contribute');
        window.open(data.contribute.url, '_blank', 'noopener,noreferrer');
    };

    const edition = data?.edition;
    const header = (
        <div style={{ background: BLUE }} className="text-white">
            <div className="mx-auto max-w-3xl px-4 pb-7 pt-24 sm:px-6 sm:pt-28">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-wider text-white/70">{edition?.org || 'Feria de Proyectos Rotary Colombia'}</p>
                        <p className="text-sm font-bold">{edition?.short}{edition?.city ? ` · ${edition.city}` : ''}{edition?.year ? ` ${edition.year}` : ''}</p>
                    </div>
                    {data?.visible && (
                        <div role="group" aria-label={t.lang} className="flex shrink-0 overflow-hidden rounded-full bg-white/10 p-0.5 ring-1 ring-white/30">
                            {(['es', 'en'] as Lang[]).map(l => {
                                const enabled = l === 'es' || !!data.langs?.en;
                                return (
                                    <button key={l} type="button" onClick={() => switchLang(l)} disabled={!enabled} aria-pressed={lang === l}
                                        title={enabled ? undefined : T[lang].enSoon}
                                        className={`rounded-full px-3 py-1 text-xs font-bold ${lang === l ? 'bg-white text-slate-900' : enabled ? 'text-white hover:bg-white/10' : 'cursor-not-allowed text-white/40'}`}>
                                        {l.toUpperCase()}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
                {content && (
                    <>
                        <h1 className="mt-5 text-2xl font-bold leading-tight sm:text-3xl">{content.projectName?.text}</h1>
                        <p className="mt-2 text-sm text-white/85">{content.club?.text}{content.district ? ` · ${content.district}` : ''}</p>
                        {content.focusAreas.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                                {content.focusAreas.map(a => <span key={a} className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold">{a}</span>)}
                            </div>
                        )}
                    </>
                )}
            </div>
            <div style={{ background: GOLD }} className="h-1.5" />
        </div>
    );

    const blocking = (title: string, text: string) => (
        <div className="mx-auto max-w-3xl px-4 py-12 text-center sm:px-6">
            <h1 className="text-xl font-bold text-slate-900">{title}</h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">{text}</p>
            <Link to="/" className="mt-6 inline-flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold text-white" style={{ background: BLUE }}><ArrowLeft size={15} /> {t.back}</Link>
        </div>
    );

    return (
        <div className="min-h-screen bg-slate-50">
            <Navbar />
            <main translate="no" className="notranslate">
                {preview && data && (
                    <div className="fixed inset-x-0 bottom-0 z-[60] bg-amber-400 px-4 py-2 text-center text-xs font-semibold text-amber-950 shadow-lg">
                        {t.previewBanner} {data.publicStateLabel ? `${t.previewState}: ${data.publicStateLabel}.` : ''}
                    </div>
                )}
                {!data && !error && (
                    <>
                        <div style={{ background: BLUE }} className="h-48" />
                        <p className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> {t.loading}</p>
                    </>
                )}
                {error && (
                    <>
                        <div style={{ background: BLUE }} className="h-40" />
                        {error.status === 404 ? blocking(t.unknownTitle, t.unknownText) : (
                            <div className="mx-auto max-w-md px-4 py-12 text-center">
                                <h1 className="text-lg font-bold text-slate-900">{t.errorTitle}</h1>
                                <p className="mt-2 text-sm text-slate-600">{error.message}</p>
                                <button onClick={() => setReloadKey(k => k + 1)} className="mt-5 rounded-lg px-4 py-2.5 text-sm font-semibold text-white" style={{ background: BLUE }}>{t.retry}</button>
                            </div>
                        )}
                    </>
                )}
                {data && !redirected && (
                    <>
                        {header}
                        {!data.visible && (data.state === 'retired' ? blocking(t.retiredTitle, t.retiredText) : blocking(t.notYetTitle, t.notYetText))}
                        {data.visible && content && (
                            <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-6">
                                {data.historic && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">{t.historic}</p>}
                                {(enWanted || (lang === 'es' && !data.langs.en)) && (
                                    <p className="flex items-center gap-2 text-xs text-slate-500"><Globe2 size={14} /> {T.en.enSoon}{lang === 'es' ? ` · ${T.es.enSoon}` : ''}</p>
                                )}
                                {content.location?.text && (
                                    <p className="flex items-center gap-1.5 text-sm text-slate-600"><MapPin size={15} className="text-slate-400" /> <span className="font-semibold text-slate-700">{t.location}:</span> {content.location.text}</p>
                                )}
                                {content.blocks.map(b => (
                                    <section key={b.key} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                                        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide" style={{ color: BLUE }}>
                                            {b.key === 'beneficiaries' || b.key === 'beneficiariesCount' ? <Users size={15} /> : null}{BLOCK_LABELS[b.key]?.[lang] || b.key}
                                        </h2>
                                        <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-slate-700">{b.text}</p>
                                        {b.original && lang === 'en' && <p className="mt-2 text-xs italic text-slate-400">{t.original}</p>}
                                    </section>
                                ))}
                                {(content.money.budgetUsd || content.money.requestedFddUsd || content.money.foreignClubsUsd) ? (
                                    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                                        <h2 className="text-sm font-bold uppercase tracking-wide" style={{ color: BLUE }}>{t.budget}</h2>
                                        <dl className="mt-3 divide-y divide-slate-100 text-sm">
                                            {([
                                                ['budgetUsd', t.budgetTotal], ['requestedFddUsd', t.requested], ['clubsDistrictUsd', t.clubsDistrict], ['foreignClubsUsd', t.foreign],
                                            ] as const).filter(([k]) => content.money[k]).map(([k, l]) => (
                                                <div key={k} className="flex items-start justify-between gap-3 py-2">
                                                    <dt className="text-slate-600">{l}</dt>
                                                    <dd className={`shrink-0 font-bold ${k === 'budgetUsd' ? 'text-slate-900' : 'text-slate-700'}`}>{money(content.money[k], lang)}</dd>
                                                </div>
                                            ))}
                                        </dl>
                                    </section>
                                ) : null}
                                {(data.contact || data.contribute) && (
                                    <section className="rounded-2xl p-5 text-white shadow-sm" style={{ background: BLUE }}>
                                        <h2 className="text-lg font-bold">{t.contactTitle}</h2>
                                        <p className="mt-1 text-sm text-white/85">{t.contactText}</p>
                                        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                                            {data.contribute && (
                                                <button onClick={contribute} className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold text-slate-900" style={{ background: GOLD }}>
                                                    <HandHeart size={16} /> {data.contribute.label || t.contribute}
                                                </button>
                                            )}
                                            {data.contact && (
                                                <button onClick={() => setContactOpen(true)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-bold text-slate-900">
                                                    <Mail size={16} /> {t.contact}
                                                </button>
                                            )}
                                        </div>
                                    </section>
                                )}
                                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                                    <button onClick={share} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                                        <Share2 size={15} /> {copied ? t.copied : t.share}
                                    </button>
                                    <p className="text-xs text-slate-400">{t.code} {data.code}{data.publishedAt ? ` · ${t.published} ${fmtDate(data.publishedAt, lang)}` : ''}{data.version ? ` · ${t.version} ${data.version}` : ''}</p>
                                </div>
                                {lang === 'en' && data.enVerifiedAt && (
                                    <p className="flex items-center gap-1.5 text-xs text-emerald-700"><ShieldCheck size={14} /> {t.enVerified} · {fmtDate(data.enVerifiedAt, 'en')}</p>
                                )}
                            </div>
                        )}
                    </>
                )}
            </main>
            {contactOpen && data && (
                <ContactForm code={data.code} lang={lang} src={arrival.current.src} onSent={() => { /* la conversión la registra el servidor */ }} onClose={() => setContactOpen(false)} />
            )}
            <Footer />
        </div>
    );
};

export default ProyectoFeriaPublico;
