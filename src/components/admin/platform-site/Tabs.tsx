/**
 * Sitio web de Club Platform — las demás pestañas del módulo (v4.1348.0):
 * vista previa responsive, diseño, SEO, dominio, versiones, solicitudes,
 * accesos y actividad. Todas fuera del componente principal.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ExternalLink, Globe, Loader2, Monitor, RefreshCw, RotateCcw, Smartphone, Tablet, Trash2, Undo2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { api, fecha, setPath, type Payload } from './api';
import { ButtonEditor } from './EditorTab';
import { Tarjeta, Campo, campo, btnPrimario, btnSecundario, btnPeligro, Toggle, ImageField, Cargando } from '../programas/ui';
import { ACCENTS, FOOTER_DEFAULTS, FOOTER_LIMITS, FOOTER_SOCIAL, FOOTER_LOGO_TONES, FOOTER_STYLES, HEADER_BUTTON_STYLES, LOGO_SIZE, NAV_CHILDREN_MAX, PREVIEW_BASE, ROLE_LABELS, type ResolvedChrome, type ResolvedFooter, type Site, type SiteBlock } from '../../../lib/platformSiteSpec';
import { InstitutionalFooter, SiteHeaderBar } from '../../platform-site/PlatformSiteView';
import { SOCIAL_NETWORKS } from '../../platform-site/SocialIcons';

const area = `${campo} min-h-[80px]`;
const uid = (p: string) => `${p}-${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0')}`;

// ── Vista previa responsive ───────────────────────────────────────────

const WIDTHS = [{ id: 'desktop', label: 'Escritorio', w: 1280, icon: Monitor }, { id: 'tablet', label: 'Tableta', w: 820, icon: Tablet }, { id: 'mobile', label: 'Móvil', w: 390, icon: Smartphone }];

export const PreviewTab = ({ site, dirty, draftVersion }: { site: Site; dirty: boolean; draftVersion: number }) => {
    const [token, setToken] = useState('');
    const [device, setDevice] = useState('desktop');
    const [slug, setSlug] = useState('');
    useEffect(() => { api<{ token: string }>('/admin/preview-token', { method: 'POST' }).then(r => setToken(r.token)).catch(e => toast.error(e?.message || 'No se pudo abrir la vista previa.')); }, [draftVersion]);
    const w = WIDTHS.find(x => x.id === device) || WIDTHS[0];
    const url = token ? `${PREVIEW_BASE}${slug ? `/${slug}` : ''}?t=${encodeURIComponent(token)}` : '';
    return (
        <Tarjeta title="Vista previa" actions={url ? <a className={btnSecundario} href={url} target="_blank" rel="noopener"><ExternalLink className="w-4 h-4" /> Abrir en otra pestaña</a> : null}>
            <div className="flex flex-wrap items-center gap-3 mb-4">
                <div className="inline-flex rounded-xl border border-gray-200 p-1" role="group" aria-label="Tamaño de pantalla">
                    {WIDTHS.map(x => <button key={x.id} type="button" aria-pressed={device === x.id} onClick={() => setDevice(x.id)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${device === x.id ? 'bg-rotary-blue text-white' : 'text-gray-600 hover:bg-gray-50'}`}><x.icon className="w-4 h-4" /> {x.label}</button>)}
                </div>
                <select className={`${campo} !w-auto`} value={slug} onChange={e => setSlug(e.target.value)} aria-label="Página">{site.pages.map((p, i) => <option key={p.id} value={i === 0 ? '' : p.slug}>{p.title}</option>)}</select>
                <span className="text-xs text-gray-500">Privada: enlace firmado de una hora, sin indexar.</span>
            </div>
            {dirty ? <p className="rounded-xl bg-amber-50 border border-amber-100 text-amber-900 text-sm px-3 py-2 mb-3">La vista previa muestra el borrador GUARDADO. Guarda para ver tus últimos cambios.</p> : null}
            <div className="rounded-2xl bg-gray-100 p-3 overflow-x-auto">
                {url ? <iframe key={`${url}-${draftVersion}`} title={`Vista previa (${w.label})`} src={url} className="bg-white rounded-xl shadow mx-auto block border-0" style={{ width: device === 'desktop' ? '100%' : w.w, minWidth: device === 'desktop' ? 960 : undefined, height: 760 }} /> : <Cargando />}
            </div>
        </Tarjeta>
    );
};

// ── Diseño y personalización ──────────────────────────────────────────

/**
 * ¿El enlace del menú se verá en público? Espejo liviano de `blockReadiness` y
 * `resolveButton` del servidor: un ancla a un contenedor apagado, inexistente o
 * sin contenido publicable (p. ej. «Soluciones» sin capacidades verificadas) se omite.
 */
const blockWillShow = (b: SiteBlock): boolean => {
    if (!b.enabled) return false;
    const c = b.content || {};
    if (b.type === 'solutions') return (c.items || []).some((i: any) => i.title && i.verified);
    if (b.type === 'sites') return (c.siteIds || []).length > 0;
    if (b.type === 'faq') return (c.items || []).some((i: any) => i.question && i.answer);
    return true;
};
const linkHiddenReason = (l: any, site: Site): string => {
    const t = l?.action?.type; const target = l?.action?.target || '';
    if (!l?.label) return 'Sin texto: no se muestra.';
    // v4.1376: con submenú, el padre se muestra si algún hijo lleva a algún lado.
    if ((l.children || []).some((c: any) => !linkHiddenReason(c, site)) && (t === 'none' || !t)) return '';
    if (t === 'none') return (l.children || []).length ? 'Ninguna opción del submenú lleva a algún lado: no se muestra.' : 'Sin acción: no se muestra.';
    if (t === 'section') {
        if (!target) return 'Sin contenedor elegido: no se muestra.';
        const b = site.pages[0]?.blocks.find(x => x.id === target);
        if (!b) return 'El contenedor ya no existe: no se muestra.';
        if (!b.enabled) return `«${b.name}» está apagado: el enlace no se muestra.`;
        if (!blockWillShow(b)) return `«${b.name}» todavía no tiene contenido publicable${b.type === 'solutions' ? ' (ninguna capacidad verificada)' : ''}: el enlace no se muestra.`;
    }
    if (t === 'page' && !site.pages.some(p => p.slug === target && p.enabled)) return 'La página no existe o está apagada: el enlace no se muestra.';
    return '';
};

/**
 * El submenú de un enlace del menú principal (v4.1376), como en los sitios de
 * clubes y distritos: un nivel, hasta `NAV_CHILDREN_MAX` opciones, cada una con
 * su destino (contenedor, página, agenda, enlace externo…). Con submenú, el
 * enlace padre puede quedar «Sin acción»: entonces sólo abre la lista.
 */
const SubLinks = ({ link, onChange, site, ro }: { link: any; onChange: (children: any[]) => void; site: Site; ro: boolean }) => {
    const kids: any[] = link.children || [];
    const [open, setOpen] = useState(kids.length > 0);
    const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= kids.length) return; const n = [...kids]; [n[i], n[j]] = [n[j], n[i]]; onChange(n); };
    return (
        <div className="mt-2 rounded-xl border border-dashed border-gray-200 bg-gray-50/60">
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold text-gray-700">
                <span>Submenú {kids.length ? `(${kids.length})` : ''}</span><ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            {open ? (
                <div className="px-3 pb-3 space-y-3">
                    {kids.length ? <p className="text-[11px] text-gray-500">Con submenú, el enlace «{link.label}» abre esta lista. Si no debe llevar a ningún lado por sí mismo, deja su acción en «Sin acción (oculto)».</p> : <p className="text-[11px] text-gray-500">Agrega opciones para convertir «{link.label}» en un menú desplegable.</p>}
                    {kids.map((c, i) => {
                        const why = linkHiddenReason(c, site);
                        return (
                            <div key={c.id || i} className="flex items-start gap-2">
                                {!ro ? (
                                    <div className="flex flex-col mt-3">
                                        <button type="button" className="p-1 text-gray-400 hover:text-rotary-blue disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Subir «${c.label}»`}><ArrowUp className="w-3.5 h-3.5" /></button>
                                        <button type="button" className="p-1 text-gray-400 hover:text-rotary-blue disabled:opacity-30" disabled={i === kids.length - 1} onClick={() => move(i, 1)} aria-label={`Bajar «${c.label}»`}><ArrowDown className="w-3.5 h-3.5" /></button>
                                    </div>
                                ) : null}
                                <div className="flex-1 bg-white rounded-xl">
                                    <ButtonEditor label={`Opción ${i + 1}`} value={{ label: c.label, icon: c.icon || '', variant: 'primary', action: c.action }} onChange={b => onChange(kids.map((x, j) => (j === i ? { ...x, label: b.label, icon: b.icon || '', action: b.action } : x)))} page={null} pages={site.pages} disabled={ro} />
                                    {why ? <p className="mt-1 text-[11px] text-amber-700 flex items-center gap-1"><AlertTriangle className="w-3 h-3 shrink-0" /> {why}</p> : null}
                                </div>
                                {!ro ? <button type="button" className="p-2 text-gray-400 hover:text-rose-600 mt-3" onClick={() => onChange(kids.filter((_, j) => j !== i))} aria-label="Quitar opción"><Trash2 className="w-4 h-4" /></button> : null}
                            </div>
                        );
                    })}
                    {!ro && kids.length < NAV_CHILDREN_MAX ? <button type="button" className={btnSecundario} onClick={() => { setOpen(true); onChange([...kids, { id: uid('sub'), label: 'Nueva opción', action: { type: 'page', target: '' } }]); }}>Agregar opción al submenú</button> : null}
                </div>
            ) : null}
        </div>
    );
};

const LinkList = ({ items, onChange, site, ro, addLabel, max = 8, withChildren = false }: { items: any[]; onChange: (v: any[]) => void; site: Site; ro: boolean; addLabel: string; max?: number; withChildren?: boolean }) => {
    const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= items.length) return; const n = [...items]; [n[i], n[j]] = [n[j], n[i]]; onChange(n); };
    return (
        <div className="space-y-3">
            {items.map((l, i) => {
                const why = linkHiddenReason(l, site);
                return (
                    <div key={l.id || i} className="flex items-start gap-2">
                        {!ro ? (
                            <div className="flex flex-col mt-3">
                                <button type="button" className="p-1 text-gray-400 hover:text-rotary-blue disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Subir «${l.label}»`}><ArrowUp className="w-4 h-4" /></button>
                                <button type="button" className="p-1 text-gray-400 hover:text-rotary-blue disabled:opacity-30" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Bajar «${l.label}»`}><ArrowDown className="w-4 h-4" /></button>
                            </div>
                        ) : null}
                        <div className="flex-1">
                            <ButtonEditor label={`Enlace ${i + 1}`} value={{ label: l.label, icon: l.icon || '', variant: 'primary', action: l.action }} onChange={b => onChange(items.map((x, j) => (j === i ? { ...x, label: b.label, icon: b.icon || '', action: b.action } : x)))} page={null} pages={site.pages} disabled={ro} />
                            {why ? <p className="mt-1 text-[11px] text-amber-700 flex items-center gap-1"><AlertTriangle className="w-3 h-3 shrink-0" /> {why}</p> : null}
                            {withChildren ? <SubLinks link={l} site={site} ro={ro} onChange={kids => onChange(items.map((x, j) => (j === i ? { ...x, children: kids } : x)))} /> : null}
                        </div>
                        {!ro ? <button type="button" className="p-2 text-gray-400 hover:text-rose-600 mt-3" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Quitar enlace"><Trash2 className="w-4 h-4" /></button> : null}
                    </div>
                );
            })}
            {!ro && items.length < max ? <button type="button" className={btnSecundario} onClick={() => onChange([...items, { id: uid('nav'), label: 'Nuevo enlace', action: { type: 'section', target: '' } }])}>{addLabel}</button> : null}
        </div>
    );
};

/** La cabecera tal como quedará, con los ajustes del borrador (sin navegar). */
const previewChrome = (site: Site): ResolvedChrome => {
    const s = site.settings; const n = s.nav;
    const btn = (label: string, id: string, icon = '') => ({ label, kind: 'anchor' as const, href: '#', id, icon });
    return {
        name: s.name, tagline: s.tagline, logoUrl: s.logoUrl, logoSize: s.logoSize || LOGO_SIZE.default, accent: s.accent, header: s.header, language: s.language, home: '#',
        nav: n.links.filter(l => !linkHiddenReason(l, site)).map(l => {
            const kids = (l.children || []).filter(c => !linkHiddenReason(c, site)).map(c => btn(c.label, c.id, c.icon || ''));
            return kids.length ? { ...btn(l.label, l.id, l.icon || ''), href: l.action?.type === 'none' ? '' : '#', children: kids } : btn(l.label, l.id, l.icon || '');
        }),
        cta: n.showCta !== false && n.cta?.label ? btn(n.cta.label, 'cta') : null, ctaStyle: n.ctaStyle || 'solid',
        showLogin: n.showLogin, loginLabel: n.loginLabel || 'Iniciar sesión', loginStyle: n.loginStyle || 'outline', loginHref: '#', buttonsOrder: n.buttonsOrder || 'cta-first',
        footer: { text: '', note: '', links: [] },
    };
};

/**
 * Pinta el contenido a ancho de escritorio y lo reduce para que quepa en la
 * tarjeta: a su ancho real, el menú se partía en dos líneas y el botón se cortaba.
 */
const ScaledPreview = ({ width, children }: { width: number; children: React.ReactNode }) => {
    const outer = useRef<HTMLDivElement>(null); const inner = useRef<HTMLDivElement>(null);
    const [k, setK] = useState(1); const [h, setH] = useState<number | undefined>(undefined);
    useEffect(() => {
        const el = outer.current; if (!el) return;
        const fit = () => { const s = Math.min(1, el.clientWidth / width); setK(s); setH(inner.current ? inner.current.offsetHeight * s : undefined); };
        fit(); const ro = new ResizeObserver(fit); ro.observe(el); if (inner.current) ro.observe(inner.current);
        return () => ro.disconnect();
    }, [width]);
    return (
        <div ref={outer} className="rounded-xl border border-gray-200 overflow-hidden pointer-events-none select-none" style={{ height: h }} aria-hidden="true">
            <div ref={inner} style={{ width, transform: `scale(${k})`, transformOrigin: 'top left' }}>{children}</div>
        </div>
    );
};

const HeaderCard = ({ site, set, ro }: { site: Site; set: (path: string, v: any) => void; ro: boolean }) => {
    const s = site.settings; const n = s.nav; const size = s.logoSize || LOGO_SIZE.default;
    return (
        <Tarjeta title="Cabecera">
            <div className="space-y-4">
                <ScaledPreview width={1280}><SiteHeaderBar chrome={previewChrome(site)} preview /></ScaledPreview>
                <p className="text-[11px] text-gray-500 -mt-2">Vista previa en vivo (escritorio). En el móvil, el menú y los botones van en el menú desplegable.</p>
                <Campo label={`Tamaño del logotipo: ${size} %`} hint="100 % es el tamaño de los sitios institucionales (hasta 60 px de alto).">
                    <input type="range" className="w-full accent-[#17458f]" min={LOGO_SIZE.min} max={LOGO_SIZE.max} step={LOGO_SIZE.step} value={size} disabled={ro} onChange={e => set('logoSize', Number(e.target.value))} />
                </Campo>
                <Campo label="Orden de los botones">
                    <select className={campo} value={n.buttonsOrder || 'cta-first'} disabled={ro} onChange={e => set('nav.buttonsOrder', e.target.value)}>
                        <option value="cta-first">Primero el botón destacado, después «{n.loginLabel || 'Iniciar sesión'}»</option>
                        <option value="login-first">Primero «{n.loginLabel || 'Iniciar sesión'}», después el botón destacado</option>
                    </select>
                </Campo>
                <div className="rounded-xl border border-gray-100 p-3 space-y-3">
                    <Toggle checked={n.showCta !== false} onChange={v => set('nav.showCta', v)} label={`Mostrar el botón destacado («${n.cta?.label || 'sin texto'}»)`} />
                    {n.showCta !== false ? (
                        <>
                            <ButtonEditor label="Botón destacado" value={n.cta} onChange={b => set('nav.cta', b)} page={null} pages={site.pages} disabled={ro} />
                            <Campo label="Estilo"><select className={campo} value={n.ctaStyle || 'solid'} disabled={ro} onChange={e => set('nav.ctaStyle', e.target.value)}>{HEADER_BUTTON_STYLES.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Campo>
                        </>
                    ) : null}
                </div>
                <div className="rounded-xl border border-gray-100 p-3 space-y-3">
                    <Toggle checked={n.showLogin} onChange={v => set('nav.showLogin', v)} label="Mostrar el botón de acceso (lleva a app.clubplatform.org)" />
                    {n.showLogin ? (
                        <div className="grid sm:grid-cols-2 gap-3">
                            <Campo label="Texto"><input className={campo} maxLength={30} value={n.loginLabel ?? ''} disabled={ro} onChange={e => set('nav.loginLabel', e.target.value)} placeholder="Iniciar sesión" /></Campo>
                            <Campo label="Estilo"><select className={campo} value={n.loginStyle || 'outline'} disabled={ro} onChange={e => set('nav.loginStyle', e.target.value)}>{HEADER_BUTTON_STYLES.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Campo>
                        </div>
                    ) : null}
                </div>
            </div>
        </Tarjeta>
    );
};

// ── Pie de página (v4.1386) ───────────────────────────────────────────

const HEX = /^#[0-9a-f]{6}$/i;
const isExternal = (a: any) => a?.type === 'external';

/** El pie tal como quedará con el borrador: los destinos internos se pintan como anclas. */
const previewFooterChrome = (site: Site): ResolvedChrome => {
    const f = site.settings.footer; const base = previewChrome(site);
    const legal = (label: string, a: any) => (a && a.type && a.type !== 'none' && (a.target || ['contact', 'login'].includes(a.type)) ? { label, kind: 'anchor' as const, href: '#' } : null);
    const footer: ResolvedFooter = {
        ...f,
        links: (f.links || []).filter(l => l.enabled !== false && l.label && !linkHiddenReason(l, site)).map(l => ({ id: l.id, label: l.label, kind: isExternal(l.action) ? 'external' as const : 'anchor' as const, href: '#', newTab: l.newTab, externalIcon: l.externalIcon })),
        social: (f.social || []).filter(x => x.enabled && x.url).map(x => ({ id: x.id, url: '#' })),
        privacy: legal('Política de Privacidad', f.privacy), terms: legal('Condiciones de uso', f.terms),
    };
    return { ...base, footer };
};

const Rango = ({ label, k, value, onChange, ro }: { label: string; k: keyof typeof FOOTER_LIMITS; value: number; onChange: (n: number) => void; ro: boolean }) => (
    <Campo label={`${label}: ${value} px`}>
        <input type="range" className="w-full accent-[#17458f]" min={FOOTER_LIMITS[k][0]} max={FOOTER_LIMITS[k][1]} step={k === 'maxWidth' ? 20 : 2} value={value} disabled={ro} onChange={e => onChange(Number(e.target.value))} />
    </Campo>
);

const ColorField = ({ label, value, fallback, onChange, ro }: { label: string; value: string; fallback: string; onChange: (v: string) => void; ro: boolean }) => {
    const ok = HEX.test(value || '');
    return (
        <Campo label={label} hint={`De fábrica ${fallback}.`}>
            <div className="flex items-center gap-2">
                <input type="color" className="h-10 w-12 rounded-lg border border-gray-200 bg-white p-1" value={ok ? value : fallback} disabled={ro} onChange={e => onChange(e.target.value.toUpperCase())} aria-label={`${label}: selector`} />
                <input className={`${campo} font-mono`} maxLength={7} value={value} disabled={ro} onChange={e => onChange(e.target.value)} aria-label={`${label}: hexadecimal`} />
                {!ro && value.toUpperCase() !== fallback ? <button type="button" className="p-2 text-gray-400 hover:text-rotary-blue" onClick={() => onChange(fallback)} aria-label={`${label}: volver al de fábrica`}><Undo2 className="w-4 h-4" /></button> : null}
            </div>
            {!ok ? <p className="mt-1 text-[11px] text-amber-700">Escribe un color como #0C3C7C; mientras tanto se usa el de fábrica.</p> : null}
        </Campo>
    );
};

/** Los enlaces del pie: los del menú más «visible», «pestaña nueva» e «ícono externo». */
const FooterLinks = ({ items, onChange, site, ro }: { items: any[]; onChange: (v: any[]) => void; site: Site; ro: boolean }) => {
    const patch = (i: number, p: any) => onChange(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
    const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= items.length) return; const n = [...items]; [n[i], n[j]] = [n[j], n[i]]; onChange(n); };
    return (
        <div className="space-y-3">
            {items.map((l, i) => {
                const why = l.enabled === false ? 'Desactivado: no se muestra.' : linkHiddenReason(l, site);
                return (
                    <div key={l.id || i} className="flex items-start gap-2">
                        {!ro ? (
                            <div className="flex flex-col mt-3">
                                <button type="button" className="p-1 text-gray-400 hover:text-rotary-blue disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Subir «${l.label}»`}><ArrowUp className="w-4 h-4" /></button>
                                <button type="button" className="p-1 text-gray-400 hover:text-rotary-blue disabled:opacity-30" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Bajar «${l.label}»`}><ArrowDown className="w-4 h-4" /></button>
                            </div>
                        ) : null}
                        <div className="flex-1 space-y-2">
                            <ButtonEditor label={`Enlace ${i + 1}`} value={{ label: l.label, icon: '', variant: 'primary', action: l.action }} onChange={b => {
                                const wasExt = isExternal(l.action); const nowExt = isExternal(b.action);
                                patch(i, { label: b.label, action: b.action, ...(wasExt !== nowExt ? { newTab: nowExt, externalIcon: nowExt } : {}) });
                            }} page={null} pages={site.pages} disabled={ro} />
                            <div className="flex flex-wrap gap-x-5 gap-y-2 px-1">
                                <Toggle checked={l.enabled !== false} onChange={v => patch(i, { enabled: v })} label="Visible" />
                                <Toggle checked={!!l.newTab} onChange={v => patch(i, { newTab: v })} label="Abrir en pestaña nueva" />
                                <Toggle checked={!!l.externalIcon} onChange={v => patch(i, { externalIcon: v })} label="Ícono de enlace externo" />
                            </div>
                            {why ? <p className="text-[11px] text-amber-700 flex items-center gap-1"><AlertTriangle className="w-3 h-3 shrink-0" /> {why}</p> : null}
                        </div>
                        {!ro ? <button type="button" className="p-2 text-gray-400 hover:text-rose-600 mt-3" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Quitar enlace"><Trash2 className="w-4 h-4" /></button> : null}
                    </div>
                );
            })}
            {!ro && items.length < 8 ? <button type="button" className={btnSecundario} onClick={() => onChange([...items, { id: uid('foot'), label: 'Nuevo enlace', action: { type: 'page', target: '' }, enabled: true, newTab: false, externalIcon: false }])}>Agregar enlace al pie</button> : null}
        </div>
    );
};

/** Las redes del pie: sólo se muestran las que tienen dirección https y están activas. */
const FooterSocial = ({ items, onChange, ro }: { items: { id: string; url: string; enabled: boolean }[]; onChange: (v: any[]) => void; ro: boolean }) => {
    const list = FOOTER_SOCIAL.map(id => items.find(x => x.id === id)).filter(Boolean).length === FOOTER_SOCIAL.length ? items : [...items, ...FOOTER_SOCIAL.filter(id => !items.some(x => x.id === id)).map(id => ({ id, url: '', enabled: false }))];
    const patch = (i: number, p: any) => onChange(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
    const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= list.length) return; const n = [...list]; [n[i], n[j]] = [n[j], n[i]]; onChange(n); };
    return (
        <div className="space-y-2">
            {list.map((x, i) => {
                const name = SOCIAL_NETWORKS.find(n => n.id === x.id)?.label || x.id;
                const bad = x.url && !/^https:\/\/[^\s]+\.[^\s]+/i.test(x.url);
                return (
                    <div key={x.id} className="flex items-center gap-2">
                        {!ro ? (
                            <div className="flex flex-col">
                                <button type="button" className="p-0.5 text-gray-400 hover:text-rotary-blue disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Subir ${name}`}><ArrowUp className="w-3.5 h-3.5" /></button>
                                <button type="button" className="p-0.5 text-gray-400 hover:text-rotary-blue disabled:opacity-30" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label={`Bajar ${name}`}><ArrowDown className="w-3.5 h-3.5" /></button>
                            </div>
                        ) : null}
                        <span className="w-24 text-sm font-semibold text-gray-700 shrink-0">{name}</span>
                        <div className="flex-1">
                            <input className={campo} type="url" placeholder="https://… (el perfil de Club Platform)" value={x.url} disabled={ro} onChange={e => patch(i, { url: e.target.value.trim(), enabled: e.target.value.trim() ? x.enabled || !x.url : false })} aria-label={`${name}: dirección`} />
                            {bad ? <p className="mt-1 text-[11px] text-amber-700">Debe empezar por https://; así no se muestra.</p> : null}
                        </div>
                        <Toggle checked={x.enabled && !!x.url} onChange={v => patch(i, { enabled: v })} label="Visible" />
                    </div>
                );
            })}
            <p className="text-[11px] text-gray-500">Sin dirección, la red no aparece. No se usan los perfiles de Rotary International: sólo los de Club Platform.</p>
        </div>
    );
};

const FooterCard = ({ site, set, ro }: { site: Site; set: (path: string, v: any) => void; ro: boolean }) => {
    const f = site.settings.footer; const D = FOOTER_DEFAULTS;
    const style = f.style || 'myrotary';
    const c = f.colors || { bg: D.bg, utilityBg: D.utilityBg, text: D.text };
    const L = f.layout || { maxWidth: D.maxWidth, padY: D.padY, padX: D.padX, gap: D.gap, iconSize: D.iconSize };
    const legalBtn = (label: string, a: any) => ({ label, icon: '', variant: 'primary' as const, action: a || { type: 'none', target: '' } });
    return (
        <Tarjeta title="Pie de página">
            <div className="space-y-4">
                <Campo label="Diseño del pie"><select className={campo} value={style} disabled={ro} onChange={e => set('footer.style', e.target.value)}>{FOOTER_STYLES.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Campo>
                {style !== 'classic' ? (
                    <>
                        <ScaledPreview width={1280}><InstitutionalFooter chrome={previewFooterChrome(site)} /></ScaledPreview>
                        <p className="text-[11px] text-gray-500 -mt-2">Vista previa en vivo (escritorio). En tableta y móvil el menú baja en una columna bajo el logotipo; revísalo en «Vista previa».</p>

                        <fieldset className="rounded-xl border border-gray-100 p-3 space-y-3">
                            <legend className="text-xs font-semibold text-gray-700 px-1">Logotipo</legend>
                            <ImageField label="Logotipo del pie (opcional)" value={f.logoUrl || ''} onChange={v => set('footer.logoUrl', v)} hint="Puede ser el logotipo a color: «Color del logotipo» lo pasa a blanco sin subir otra versión. Mejor en PNG o SVG con fondo transparente. Sin logotipo se muestra el nombre del sitio en texto blanco." />
                            <Campo label="Color del logotipo" hint="Se aplica al pintar sobre el mismo archivo: nada se sube ni se modifica. Blanco y gris claro necesitan un fondo transparente (con fondo sólido se vería un rectángulo).">
                                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color del logotipo">
                                    {FOOTER_LOGO_TONES.map(t => {
                                        const on = (f.logoTone || 'white') === t.id;
                                        return <button key={t.id} type="button" role="radio" aria-checked={on} disabled={ro} onClick={() => set('footer.logoTone', t.id)} className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${on ? 'border-[#17458f] bg-[#17458f] text-white' : 'border-gray-200 text-gray-700 hover:bg-gray-50'} disabled:opacity-60`}>{t.label}</button>;
                                    })}
                                </div>
                            </Campo>
                            <Rango label="Alto del logotipo" k="logoHeight" value={f.logoHeight || D.logoHeight} onChange={n => set('footer.logoHeight', n)} ro={ro} />
                            <Campo label="Texto complementario (opcional)" hint="Va a la derecha del logotipo, tras una línea vertical, como «Para socios» en My Rotary."><input className={campo} maxLength={40} value={f.label || ''} disabled={ro} onChange={e => set('footer.label', e.target.value)} /></Campo>
                        </fieldset>

                        <fieldset className="rounded-xl border border-gray-100 p-3 space-y-3">
                            <legend className="text-xs font-semibold text-gray-700 px-1">Colores</legend>
                            <div className="grid sm:grid-cols-3 gap-3">
                                <ColorField label="Banda principal" value={c.bg} fallback={D.bg} onChange={v => set('footer.colors.bg', v)} ro={ro} />
                                <ColorField label="Franja del copyright" value={c.utilityBg} fallback={D.utilityBg} onChange={v => set('footer.colors.utilityBg', v)} ro={ro} />
                                <ColorField label="Texto" value={c.text} fallback={D.text} onChange={v => set('footer.colors.text', v)} ro={ro} />
                            </div>
                        </fieldset>
                    </>
                ) : (
                    <Campo label="Texto"><textarea className={area} value={f.text} disabled={ro} onChange={e => set('footer.text', e.target.value)} /></Campo>
                )}

                <fieldset className="rounded-xl border border-gray-100 p-3 space-y-3">
                    <legend className="text-xs font-semibold text-gray-700 px-1">Menú del pie</legend>
                    <p className="text-[11px] text-gray-500">Independiente del menú principal: no se llena solo con los contenedores de la portada.</p>
                    <FooterLinks items={f.links} onChange={v => set('footer.links', v)} site={site} ro={ro} />
                </fieldset>

                {style !== 'classic' ? (
                    <>
                        <fieldset className="rounded-xl border border-gray-100 p-3 space-y-3">
                            <legend className="text-xs font-semibold text-gray-700 px-1">Redes sociales</legend>
                            <FooterSocial items={f.social || []} onChange={v => set('footer.social', v)} ro={ro} />
                        </fieldset>

                        <fieldset className="rounded-xl border border-gray-100 p-3 space-y-3">
                            <legend className="text-xs font-semibold text-gray-700 px-1">Copyright y enlaces legales</legend>
                            <Campo label="Titular" hint="La entidad legal que firma el sitio."><input className={campo} maxLength={80} value={f.holder || ''} disabled={ro} onChange={e => set('footer.holder', e.target.value)} placeholder="Club Platform" /></Campo>
                            <Campo label="Texto del copyright (opcional)" hint="Usa {año} y {titular}; el año cambia solo. Vacío: «©{año} {titular}. Todos los derechos reservados.»"><input className={campo} maxLength={200} value={f.copyright || ''} disabled={ro} onChange={e => set('footer.copyright', e.target.value)} /></Campo>
                            <Campo label="Nota legal (opcional)" hint="Línea pequeña bajo el copyright."><input className={campo} value={f.note} disabled={ro} onChange={e => set('footer.note', e.target.value)} /></Campo>
                            <ButtonEditor label="Política de Privacidad (sin destino no se muestra)" value={legalBtn('Política de Privacidad', f.privacy)} onChange={b => set('footer.privacy', b.action)} page={null} pages={site.pages} disabled={ro} />
                            <ButtonEditor label="Condiciones de uso (sin destino no se muestra)" value={legalBtn('Condiciones de uso', f.terms)} onChange={b => set('footer.terms', b.action)} page={null} pages={site.pages} disabled={ro} />
                        </fieldset>

                        <fieldset className="rounded-xl border border-gray-100 p-3 space-y-1">
                            <legend className="text-xs font-semibold text-gray-700 px-1">Medidas</legend>
                            <div className="grid sm:grid-cols-2 gap-x-4">
                                <Rango label="Ancho máximo del contenido" k="maxWidth" value={L.maxWidth} onChange={n => set('footer.layout.maxWidth', n)} ro={ro} />
                                <Rango label="Margen vertical" k="padY" value={L.padY} onChange={n => set('footer.layout.padY', n)} ro={ro} />
                                <Rango label="Margen lateral (escritorio)" k="padX" value={L.padX} onChange={n => set('footer.layout.padX', n)} ro={ro} />
                                <Rango label="Separación entre enlaces" k="gap" value={L.gap} onChange={n => set('footer.layout.gap', n)} ro={ro} />
                                <Rango label="Tamaño de los íconos" k="iconSize" value={L.iconSize} onChange={n => set('footer.layout.iconSize', n)} ro={ro} />
                            </div>
                            {!ro ? <button type="button" className={btnSecundario} onClick={() => set('footer.layout', { maxWidth: D.maxWidth, padY: D.padY, padX: D.padX, gap: D.gap, iconSize: D.iconSize })}><RotateCcw className="w-4 h-4" /> Medidas de fábrica (My Rotary)</button> : null}
                        </fieldset>
                    </>
                ) : (
                    <Campo label="Nota legal"><input className={campo} value={f.note} disabled={ro} onChange={e => set('footer.note', e.target.value)} /></Campo>
                )}
            </div>
        </Tarjeta>
    );
};

export const DesignTab = ({ site, update, ro }: { site: Site; update: (fn: (s: Site) => Site) => void; ro: boolean }) => {
    const s = site.settings;
    const set = (path: string, v: any) => update(x => ({ ...x, settings: setPath(x.settings, path, v) }));
    return (
        <div className="grid xl:grid-cols-2 gap-5 items-start">
            <div className="space-y-5">
                <Tarjeta title="Identidad">
                    <div className="space-y-4">
                        <Campo label="Nombre del sitio"><input className={campo} value={s.name} disabled={ro} onChange={e => set('name', e.target.value)} /></Campo>
                        <Campo label="Lema"><input className={campo} value={s.tagline} disabled={ro} onChange={e => set('tagline', e.target.value)} /></Campo>
                        <ImageField label="Logotipo (opcional)" value={s.logoUrl} onChange={v => set('logoUrl', v)} hint="Sin logotipo se muestra el nombre «Club Platform for Rotary» en texto. El tamaño se ajusta en «Cabecera»." />
                        <div className="grid sm:grid-cols-2 gap-3">
                            <Campo label="Color de acento"><select className={campo} value={s.accent} disabled={ro} onChange={e => set('accent', e.target.value)}>{ACCENTS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Campo>
                            <Campo label="Idioma inicial"><select className={campo} value={s.language} disabled={ro} onChange={e => set('language', e.target.value)}><option value="es">Español</option><option value="en">Inglés</option><option value="pt">Portugués</option></select></Campo>
                        </div>
                        <p className="text-[11px] text-gray-500">La barra superior (Endpolio.org · My Rotary · idioma), la cabecera blanca, la paleta, las tipografías y los fondos son los de la plantilla institucional de los sitios del ecosistema; aquí se elige el acento propio de Club Platform.</p>
                        <Campo label="Correo de contacto" hint="A este correo llega el aviso de cada solicitud del formulario. No se muestra en el sitio."><input type="email" className={campo} value={s.contact.email} disabled={ro} onChange={e => set('contact.email', e.target.value)} placeholder="contacto@…" /></Campo>
                    </div>
                </Tarjeta>
                <HeaderCard site={site} set={set} ro={ro} />
            </div>
            <div className="space-y-5">
                <Tarjeta title="Menú">
                    <p className="text-[11px] text-gray-500 mb-3">Qué enlaces van en el menú y en qué orden (flechas). Cada enlace puede tener un submenú desplegable (por ejemplo «Soluciones» → para distritos, clubes, Rotaract…). Las páginas con «Mostrar en el menú» se agregan solas al final. Un enlace a un contenedor apagado o sin contenido publicable no se muestra en público.</p>
                    <LinkList items={s.nav.links} onChange={v => set('nav.links', v)} site={site} ro={ro} addLabel="Agregar enlace al menú" withChildren />
                </Tarjeta>
                <FooterCard site={site} set={set} ro={ro} />
            </div>
        </div>
    );
};

// ── SEO y metadatos ───────────────────────────────────────────────────

const Largo = ({ n, max }: { n: number; max: number }) => <span className={`text-[11px] ${n > max ? 'text-rose-600' : 'text-gray-400'}`}>{n}/{max}</span>;

export const SeoTab = ({ site, update, ro, host }: { site: Site; update: (fn: (s: Site) => Site) => void; ro: boolean; host: string }) => {
    const s = site.settings.seo;
    const set = (k: string, v: any) => update(x => ({ ...x, settings: setPath(x.settings, `seo.${k}`, v) }));
    const setPageSeo = (id: string, k: string, v: any) => update(x => ({ ...x, pages: x.pages.map(p => (p.id === id ? { ...p, seo: { ...p.seo, [k]: v } } : p)) }));
    return (
        <div className="space-y-5">
            <Tarjeta title="SEO del sitio">
                <div className="grid lg:grid-cols-2 gap-5">
                    <div className="space-y-4">
                        <Campo label={<>Metatítulo <Largo n={s.title.length} max={60} /></>}><input className={campo} value={s.title} disabled={ro} onChange={e => set('title', e.target.value)} maxLength={70} /></Campo>
                        <Campo label={<>Metadescripción <Largo n={s.description.length} max={160} /></>}><textarea className={area} value={s.description} disabled={ro} onChange={e => set('description', e.target.value)} maxLength={170} /></Campo>
                        <Toggle checked={s.organization} onChange={v => set('organization', v)} label="Datos estructurados de la organización (schema.org)" hint="Nombre, dirección web y logotipo. Sin valoraciones ni cifras." />
                    </div>
                    <div className="space-y-4">
                        <ImageField label="Imagen para compartir (Open Graph)" value={s.image} onChange={v => set('image', v)} hint="Recomendado 1200 × 630 px. Es la que muestran WhatsApp, Facebook y LinkedIn." />
                        <div className="rounded-xl border border-gray-100 p-3" aria-label="Así se vería en un buscador">
                            <p className="text-[11px] text-gray-400 mb-1">Así se vería en un buscador</p>
                            <p className="text-xs text-emerald-700">https://{host}/</p>
                            <p className="text-blue-700 text-base leading-snug">{s.title || site.settings.name}</p>
                            <p className="text-xs text-gray-600 mt-0.5">{s.description || 'Sin metadescripción.'}</p>
                        </div>
                    </div>
                </div>
                <ul className="text-xs text-gray-600 mt-5 pt-4 border-t border-gray-100 grid sm:grid-cols-2 gap-x-6 gap-y-1">
                    <li>· Etiqueta canónica y Open Graph resueltos en el servidor (los rastreadores no ejecutan JavaScript).</li>
                    <li>· <code>sitemap.xml</code> con las páginas activas e indexables.</li>
                    <li>· <code>robots.txt</code>: cerrado mientras el sitio no esté en vivo; nunca <code>/admin</code> ni <code>/api</code>.</li>
                    <li>· La vista previa privada va siempre con <code>noindex</code>.</li>
                </ul>
            </Tarjeta>
            <Tarjeta title="SEO por página">
                <div className="space-y-4">
                    {site.pages.map((p, i) => (
                        <div key={p.id} className="rounded-xl border border-gray-100 p-3">
                            <p className="text-sm font-semibold text-gray-900 mb-2">{p.title} <span className="font-normal text-gray-400">· /{i === 0 ? '' : p.slug}</span></p>
                            <div className="grid lg:grid-cols-2 gap-3">
                                <input className={campo} placeholder={i === 0 ? 'Metatítulo (vacío = el del sitio)' : `Metatítulo (vacío = «${p.title} | ${site.settings.name}»)`} value={p.seo.title} disabled={ro} maxLength={80} onChange={e => setPageSeo(p.id, 'title', e.target.value)} aria-label={`Metatítulo de ${p.title}`} />
                                <input className={campo} placeholder="Metadescripción (vacía = la del sitio)" value={p.seo.description} disabled={ro} maxLength={200} onChange={e => setPageSeo(p.id, 'description', e.target.value)} aria-label={`Metadescripción de ${p.title}`} />
                            </div>
                            {/* v4.1437: imagen para compartir por página (vacía = la del sitio). */}
                            {i > 0 ? <div className="mt-3"><ImageField label="Imagen para compartir de esta página (opcional)" value={p.seo.image || ''} onChange={v => setPageSeo(p.id, 'image', v)} hint="1200 × 630 px. Vacía: se usa la imagen para compartir del sitio." /></div> : null}
                            <div className="mt-2"><Toggle checked={p.seo.noindex} onChange={v => setPageSeo(p.id, 'noindex', v)} label="No indexar esta página" /></div>
                        </div>
                    ))}
                </div>
            </Tarjeta>
        </div>
    );
};

// ── Dominio ───────────────────────────────────────────────────────────

const Linea = ({ ok, children }: { ok: boolean | null; children: React.ReactNode }) => (
    <li className="flex items-start gap-2 text-sm">{ok === null ? <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" /> : ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" /> : <XCircle className="w-4 h-4 text-rose-500 mt-0.5 shrink-0" />}<span>{children}</span></li>
);

export const DomainTab = ({ p, onPayload }: { p: Payload; onPayload: (p: Payload) => void }) => {
    const can = p.abilities.includes('domain');
    const [host, setHost] = useState(p.domain.publicHost);
    const [confirm, setConfirm] = useState('');
    const [st, setSt] = useState<any>(null);
    const [busy, setBusy] = useState(false);
    const check = useCallback(async () => { setSt(null); try { setSt(await api('/admin/domain-status')); } catch (e: any) { setSt({ error: e?.message }); } }, []);
    useEffect(() => { if (can) check(); }, [can, check, p.domain.publicHost]);
    const save = async (body: any, ok: string) => {
        setBusy(true);
        try { onPayload(await api<Payload>('/admin/config', { method: 'PUT', body: JSON.stringify(body) })); toast.success(ok); setConfirm(''); }
        catch (e: any) { toast.error(e?.message || 'No se pudo guardar.', { duration: 8000 }); }
        finally { setBusy(false); }
    };
    if (!can) return <Tarjeta title="Dominio"><p className="text-sm text-gray-600">Dominio público previsto: <strong>{p.domain.publicHost}</strong> · {p.domain.publicLive ? 'en vivo' : 'sin activar'}. Sólo un administrador central puede cambiar esta configuración.</p></Tarjeta>;
    return (
        <div className="grid xl:grid-cols-2 gap-5 items-start">
            <Tarjeta title="Separación de entornos">
                <dl className="text-sm space-y-3">
                    <div><dt className="text-xs font-semibold text-gray-500">Aplicación y administración</dt><dd className="font-mono text-gray-900">{p.adminHost}</dd><dd className="text-xs text-gray-500">No cambia. El panel, el inicio de sesión y la API siguen ahí.</dd></div>
                    <div><dt className="text-xs font-semibold text-gray-500">Sitio institucional público</dt><dd className="font-mono text-gray-900">{p.domain.publicHost}</dd><dd className="text-xs text-gray-500">{p.domain.publicLive ? `En vivo desde ${fecha(p.domain.liveAt)} (${p.domain.liveByName || '—'}).` : 'Sin activar: el dominio sigue llevando al panel.'}</dd></div>
                </dl>
                <div className="mt-5 pt-4 border-t border-gray-100">
                    <Campo label="Dominio público" hint="Sólo el nombre, sin https:// ni www."><div className="flex gap-2"><input className={campo} value={host} onChange={e => setHost(e.target.value)} /><button type="button" className={btnSecundario} disabled={busy || host === p.domain.publicHost} onClick={() => save({ publicHost: host }, 'Dominio guardado.')}>Guardar</button></div></Campo>
                </div>
                <div className="mt-5 pt-4 border-t border-gray-100">
                    <Toggle checked={p.review.required} onChange={v => save({ requireReview: v }, v ? 'La revisión previa vuelve a ser obligatoria.' : 'La revisión previa ya no es obligatoria.')} label="Exigir revisión antes de publicar" hint="Con esto activo, sólo se publica un borrador que un revisor (o un administrador central) aprobó tal como está." />
                </div>
            </Tarjeta>
            <div className="space-y-5">
                <Tarjeta title="Estado de conexión del dominio" actions={<button type="button" className={btnSecundario} onClick={check}><RefreshCw className="w-4 h-4" /> Comprobar</button>}>
                    {!st ? <Cargando /> : st.error ? <p className="text-sm text-rose-700">{st.error}</p> : (
                        <div className="space-y-4">
                            {(st.variants || [st]).map((v: any) => (
                                <div key={v.host}>
                                    <p className="text-sm font-semibold font-mono text-gray-900">{v.host}</p>
                                    <ul className="space-y-1.5 mt-1.5">
                                        <Linea ok={v.dns.ok}>DNS: {v.dns.ok ? `resuelve (${v.dns.cname ? `CNAME ${v.dns.cname} → ` : ''}${v.dns.records.join(', ')})` : `no resuelve${v.dns.error ? ` (${v.dns.error})` : ''}`}</Linea>
                                        <Linea ok={!(v.dns.ipv6 || []).length}>IPv6 (AAAA): {(v.dns.ipv6 || []).length ? `presente (${v.dns.ipv6.join(', ')}): hay que borrarlo` : 'ninguno, correcto'}</Linea>
                                        <Linea ok={v.https}>HTTPS / certificado: {v.https ? 'responde por HTTPS' : `sin respuesta${v.httpsError ? ` (${v.httpsError})` : ''}`}</Linea>
                                        <Linea ok={v.servesSite ?? v.reachesThisApp}>{v.reachesThisApp ? 'Llega a esta aplicación.' : v.redirectsTo ? <>Redirige a <span className="font-mono">{v.redirectsTo}</span>{v.servesSite ? ', que llega a esta aplicación.' : '.'}</> : 'Todavía no llega a esta aplicación.'}</Linea>
                                    </ul>
                                    {v.hint ? <p className="text-xs text-amber-900 bg-amber-50 rounded-lg px-3 py-2 mt-2">{v.hint}</p> : null}
                                </div>
                            ))}
                            {!st.reachesThisApp ? (
                                <div className="rounded-xl bg-sky-50 border border-sky-100 p-3 text-xs text-sky-950">
                                    <p className="font-semibold mb-1">Registros DNS que espera Vercel (en el proveedor del dominio)</p>
                                    <table className="w-full font-mono"><tbody>
                                        <tr><td className="pr-3">A</td><td className="pr-3">@</td><td>76.76.21.21</td></tr>
                                        <tr><td className="pr-3">CNAME</td><td className="pr-3">www</td><td>cname.vercel-dns.com</td></tr>
                                    </tbody></table>
                                    <p className="mt-1.5 text-sky-900/80">Borra cualquier otro registro A, y todo registro AAAA (IPv6), de @ y de www. El certificado HTTPS lo emite Vercel solo, unos minutos después de que el DNS se propague.</p>
                                </div>
                            ) : null}
                        </div>
                    )}
                    <p className="text-[11px] text-gray-500 mt-3">Comprobación de sólo lectura. Este módulo no modifica DNS ni la configuración del proveedor de alojamiento: conectar el dominio a esta aplicación es un paso manual y autorizado (ver «Pendientes para publicación» en la documentación).</p>
                </Tarjeta>
                <Tarjeta title="Activación del sitio público">
                    {p.domain.publicLive ? (<>
                        <p className="text-sm text-gray-700">El sitio está <strong className="text-emerald-700">en vivo</strong>: {p.domain.publicHost} muestra la versión publicada {p.publishedVersion}.</p>
                        <button type="button" className={`${btnPeligro} mt-4`} disabled={busy} onClick={() => { if (window.confirm('¿Desactivar el sitio público? El dominio volverá a llevar al panel. No se borra nada.')) save({ publicLive: false }, 'Sitio público desactivado.'); }}><Undo2 className="w-4 h-4" /> Desactivar el sitio público</button>
                    </>) : (<>
                        <p className="text-sm text-gray-700">Al activarlo, <strong>{p.domain.publicHost}</strong> dejará de redirigir al panel y mostrará la versión publicada. Los demás sitios y <span className="font-mono">{p.adminHost}</span> no cambian. Se puede desactivar en cualquier momento.</p>
                        {!p.hasPublished ? <p className="text-sm text-amber-800 bg-amber-50 rounded-xl px-3 py-2 mt-3">Todavía no hay ninguna versión publicada.</p> : null}
                        {st && !st.error && !st.reachesThisApp ? <p className="text-sm text-amber-800 bg-amber-50 rounded-xl px-3 py-2 mt-3">El dominio aún no llega a esta aplicación: activarlo no tendrá efecto visible hasta conectarlo.</p> : null}
                        <Campo label={`Para confirmar, escribe ${p.domain.publicHost}`} className="mt-4"><input className={campo} value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="off" /></Campo>
                        <button type="button" className={`${btnPrimario} mt-3`} disabled={busy || !p.hasPublished || confirm.trim().toLowerCase() !== p.domain.publicHost} onClick={() => save({ publicLive: true, confirmHost: confirm }, 'Sitio público activado.')}><Globe className="w-4 h-4" /> Activar el sitio público</button>
                    </>)}
                </Tarjeta>
            </div>
        </div>
    );
};

// ── Historial de versiones ────────────────────────────────────────────

export const VersionsTab = ({ p, onPayload, dirty }: { p: Payload; onPayload: (p: Payload) => void; dirty: boolean }) => {
    const [versions, setVersions] = useState<any[] | null>(null);
    const [events, setEvents] = useState<any[]>([]);
    const load = useCallback(() => { api<{ versions: any[] }>('/admin/versions').then(r => setVersions(r.versions)).catch(e => { toast.error(e?.message); setVersions([]); }); api<{ events: any[] }>('/admin/events').then(r => setEvents(r.events)).catch(() => {}); }, []);
    useEffect(() => { load(); }, [load, p.publishedVersion, p.draftVersion]);
    const canEdit = p.abilities.includes('edit'); const canPublish = p.abilities.includes('publish');
    const restore = async (version: number) => {
        if (dirty) { toast.error('Guarda o descarta tus cambios antes de restaurar.'); return; }
        if (!window.confirm(`¿Traer la versión ${version} al BORRADOR? No cambia lo publicado.`)) return;
        try { onPayload(await api<Payload>('/admin/versions/restore', { method: 'POST', body: JSON.stringify({ version }) })); toast.success(`Versión ${version} restaurada al borrador.`); } catch (e: any) { toast.error(e?.message || 'No se pudo restaurar.'); }
    };
    const rollback = async (version: number) => {
        const note = window.prompt(`REVERSIÓN: el público volverá a ver la versión ${version} de inmediato.\nIndica el motivo:`);
        if (!note?.trim()) return;
        try { onPayload(await api<Payload>('/admin/rollback', { method: 'POST', body: JSON.stringify({ version, note }) })); toast.success(`Se volvió a publicar la versión ${version}.`); } catch (e: any) { toast.error(e?.message || 'No se pudo revertir.', { duration: 8000 }); }
    };
    const LABEL: Record<string, string> = { site_created: 'Sitio creado', draft_saved: 'Borrador guardado', published: 'Publicación', rolled_back: 'Reversión', version_restored_to_draft: 'Versión restaurada al borrador', review_in_review: 'Enviado a revisión', review_approved: 'Aprobado', review_changes_requested: 'Cambios solicitados', config_updated: 'Configuración del dominio', member_granted: 'Acceso concedido', member_removed: 'Acceso retirado', lead_updated: 'Solicitud gestionada', ai_suggested: 'Propuesta del asistente' };
    return (
        <div className="grid xl:grid-cols-[3fr_2fr] gap-5 items-start">
            <Tarjeta title="Versiones publicadas">
                {!versions ? <Cargando /> : !versions.length ? <p className="text-sm text-gray-500">Todavía no se publicó ninguna versión.</p> : (
                    <ol className="space-y-3">
                        {versions.map(v => (
                            <li key={v.id} className={`rounded-xl border p-4 ${v.version === p.publishedVersion ? 'border-emerald-200 bg-emerald-50/40' : 'border-gray-100'}`}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="font-semibold text-gray-900">Versión {v.version}{v.version === p.publishedVersion ? <span className="ml-2 text-[11px] font-semibold text-emerald-700 bg-emerald-100 rounded-full px-2 py-0.5">Publicada</span> : null}{v.restoredFrom ? <span className="ml-2 text-[11px] text-gray-500">reversión a la {v.restoredFrom}</span> : null}</p>
                                    <span className="flex gap-2">
                                        {canEdit ? <button type="button" className={btnSecundario} onClick={() => restore(v.version)}><RotateCcw className="w-4 h-4" /> Al borrador</button> : null}
                                        {canPublish && v.version !== p.publishedVersion ? <button type="button" className={btnPeligro} onClick={() => rollback(v.version)}><Undo2 className="w-4 h-4" /> Revertir a ésta</button> : null}
                                    </span>
                                </div>
                                <p className="text-xs text-gray-500 mt-1">{v.publishedByName || '—'} · {fecha(v.publishedAt)}{v.note ? ` · «${v.note}»` : ''}</p>
                                <ul className="text-xs text-gray-700 mt-2 list-disc pl-5 space-y-0.5">{(v.summary || []).slice(0, 8).map((s: string, i: number) => <li key={i}>{s}</li>)}{(v.summary || []).length > 8 ? <li>… y {(v.summary || []).length - 8} cambio(s) más.</li> : null}</ul>
                            </li>
                        ))}
                    </ol>
                )}
            </Tarjeta>
            <Tarjeta title="Actividad">
                <ul className="divide-y divide-gray-100 max-h-[560px] overflow-y-auto">
                    {events.map(e => <li key={e.id} className="py-2 text-sm"><span className="font-medium text-gray-900">{LABEL[e.action] || e.action}</span>{e.detail?.version ? ` · v${e.detail.version}` : ''}{e.detail?.note ? ` · «${e.detail.note}»` : ''}<span className="block text-[11px] text-gray-500">{e.actorName || '—'} · {fecha(e.createdAt)}</span></li>)}
                    {!events.length ? <li className="py-2 text-sm text-gray-500">Sin actividad todavía.</li> : null}
                </ul>
            </Tarjeta>
        </div>
    );
};

// ── Solicitudes ───────────────────────────────────────────────────────

const LEAD_LABEL: Record<string, string> = { nueva: 'Nueva', en_gestion: 'En gestión', respondida: 'Respondida', descartada: 'Descartada' };

export const LeadsTab = () => {
    const [status, setStatus] = useState('');
    const [data, setData] = useState<{ leads: any[]; counts: Record<string, number> } | null>(null);
    const load = useCallback(() => { api<any>(`/admin/leads?status=${status}`).then(setData).catch(e => { toast.error(e?.message || 'No se pudieron cargar.'); setData({ leads: [], counts: {} }); }); }, [status]);
    useEffect(() => { load(); }, [load]);
    const mover = async (id: string, s: string) => { try { await api(`/admin/leads/${id}`, { method: 'PATCH', body: JSON.stringify({ status: s }) }); load(); } catch (e: any) { toast.error(e?.message || 'No se pudo actualizar.'); } };
    return (
        <Tarjeta title="Solicitudes de información" actions={<select className={`${campo} !w-auto`} value={status} onChange={e => setStatus(e.target.value)} aria-label="Filtrar por estado"><option value="">Todas</option>{Object.entries(LEAD_LABEL).map(([k, l]) => <option key={k} value={k}>{l}{data?.counts[k] ? ` (${data.counts[k]})` : ''}</option>)}</select>}>
            <p className="text-[11px] text-gray-500 -mt-2 mb-3">Lo que llega por el formulario del sitio institucional. Datos personales: privados, sólo para responder la solicitud.</p>
            {!data ? <Cargando /> : !data.leads.length ? <p className="text-sm text-gray-500">No hay solicitudes{status ? ' en este estado' : ' todavía'}.</p> : (
                <ul className="space-y-3">
                    {data.leads.map(l => (
                        <li key={l.id} className="rounded-xl border border-gray-100 p-4">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0"><p className="font-semibold text-gray-900">{l.name}</p><p className="text-sm text-gray-600 break-all"><a className="text-rotary-blue hover:underline" href={`mailto:${l.email}`}>{l.email}</a>{l.phone ? ` · ${l.phone}` : ''}</p><p className="text-xs text-gray-500">{[l.organization, l.roleTitle, l.country].filter(Boolean).join(' · ') || '—'} · {fecha(l.createdAt)}</p></div>
                                <select className={`${campo} !w-auto`} value={l.status} onChange={e => mover(l.id, e.target.value)} aria-label={`Estado de la solicitud de ${l.name}`}>{Object.entries(LEAD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                            </div>
                            {l.message ? <p className="text-sm text-gray-700 mt-2 whitespace-pre-line">{l.message}</p> : null}
                        </li>
                    ))}
                </ul>
            )}
        </Tarjeta>
    );
};

// ── Accesos ───────────────────────────────────────────────────────────

export const MembersTab = ({ canManage }: { canManage: boolean }) => {
    const [members, setMembers] = useState<any[] | null>(null);
    const [email, setEmail] = useState(''); const [role, setRole] = useState('editor');
    useEffect(() => { if (canManage) api<{ members: any[] }>('/admin/members').then(r => setMembers(r.members)).catch(e => { toast.error(e?.message); setMembers([]); }); }, [canManage]);
    const add = async () => { try { const r = await api<{ members: any[] }>('/admin/members', { method: 'POST', body: JSON.stringify({ email, role }) }); setMembers(r.members); setEmail(''); toast.success('Acceso concedido.'); } catch (e: any) { toast.error(e?.message || 'No se pudo conceder.', { duration: 8000 }); } };
    const remove = async (id: string) => { if (!window.confirm('¿Retirar este acceso?')) return; try { setMembers((await api<{ members: any[] }>(`/admin/members/${id}`, { method: 'DELETE' })).members); } catch (e: any) { toast.error(e?.message); } };
    return (
        <Tarjeta title="Accesos al sitio institucional">
            <ul className="text-sm text-gray-700 space-y-1 mb-4">
                <li><strong>{ROLE_LABELS.admin}:</strong> todo, incluido publicar, revertir, el dominio y los accesos. Es el rol de administrador de la plataforma; no se asigna aquí.</li>
                <li><strong>{ROLE_LABELS.editor}:</strong> edita el borrador, lo envía a revisión y gestiona solicitudes. No publica.</li>
                <li><strong>{ROLE_LABELS.reviewer}:</strong> ve el borrador y lo aprueba o pide cambios. No edita ni publica.</li>
                <li><strong>Sin acceso:</strong> cualquier otra cuenta. El servidor responde 403.</li>
            </ul>
            {!canManage ? <p className="text-sm text-gray-500">Sólo un administrador central gestiona los accesos.</p> : (<>
                <div className="flex flex-wrap gap-2 items-end">
                    <Campo label="Correo de una cuenta existente" className="flex-1 min-w-[220px]"><input type="email" className={campo} value={email} onChange={e => setEmail(e.target.value)} /></Campo>
                    <Campo label="Rol"><select className={campo} value={role} onChange={e => setRole(e.target.value)}><option value="editor">{ROLE_LABELS.editor}</option><option value="reviewer">{ROLE_LABELS.reviewer}</option></select></Campo>
                    <button type="button" className={btnPrimario} disabled={!email.trim()} onClick={add}>Conceder acceso</button>
                </div>
                <p className="text-[11px] text-gray-500 mt-2">Quien recibe acceso entra directamente a <span className="font-mono">/admin/sitio-institucional</span>. Este módulo no crea cuentas ni contraseñas.</p>
                <ul className="divide-y divide-gray-100 mt-4">
                    {!members ? <li className="py-3"><Loader2 className="w-4 h-4 animate-spin text-gray-400" /></li> : !members.length ? <li className="py-3 text-sm text-gray-500">Nadie más tiene acceso.</li> : members.map(m => (
                        <li key={m.id} className="py-2.5 flex items-center justify-between gap-3 text-sm"><span><span className="font-medium text-gray-900">{m.email}</span><span className="block text-[11px] text-gray-500">{ROLE_LABELS[m.role] || m.role} · lo concedió {m.grantedByName || '—'} · {fecha(m.createdAt)}</span></span><button type="button" className="p-1.5 text-gray-400 hover:text-rose-600" onClick={() => remove(m.id)} aria-label={`Retirar acceso a ${m.email}`}><Trash2 className="w-4 h-4" /></button></li>
                    ))}
                </ul>
            </>)}
        </Tarjeta>
    );
};
