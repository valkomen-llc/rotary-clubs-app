/**
 * Sitio web de Club Platform — la plantilla PERSISTENTE del dominio público (v4.1369.0)
 *
 * En clubplatform.org la barra superior, la cabecera y el pie NO se desmontan
 * al navegar: viven en una ruta de diseño (`PlatformHostLayout`) y sólo cambia
 * el contenido de <main>. Antes, cada página montaba su propia plantilla y
 * mostraba un cargador de pantalla completa mientras pedía la suya: al pulsar
 * «Agendar capacitación» la página quedaba en blanco y luego reaparecía.
 *
 * Este archivo es liviano a propósito: lo importa `App.tsx` en todos los sitios.
 */
import { createContext, useContext } from 'react';
import type { ResolvedButton, ResolvedChrome, ResolvedPage } from '../../lib/platformSiteSpec';

const API = import.meta.env.VITE_API_URL || '/api';

export interface PlatformHostCtx {
    /** La plantilla del sitio en vivo, ya ajustada a la dirección actual. */
    chrome: ResolvedChrome;
    /** Una página del sitio comunica su propia cabecera (anclas de esa página). */
    setPageChrome: (path: string, chrome: ResolvedChrome | null) => void;
}
export const PlatformHostContext = createContext<PlatformHostCtx | null>(null);
/** `null` fuera de la plantilla persistente (otro dominio, vista previa o sitio sin publicar). */
export const usePlatformHost = () => useContext(PlatformHostContext);

export interface PublicPayload { live: boolean; host: string; page: ResolvedPage; jsonLd: unknown; preview: boolean; version?: number }

/**
 * Lo público ya pedido en esta visita, por dirección: volver a una página la
 * pinta al instante y se refresca por detrás. Dura lo que la pestaña.
 */
const cache = new Map<string, PublicPayload>();
const inflight = new Map<string, Promise<{ ok: boolean; status: number; data: any }>>();
export const cachedPublic = (path: string) => cache.get(path) || null;

export const fetchPublic = (path: string, signal?: AbortSignal) => {
    const key = path || '/';
    const prev = inflight.get(key);
    if (prev) return prev;
    const p = (async () => {
        const r = await fetch(`${API}/platform-site/public?${new URLSearchParams({ path: key })}`, { signal, cache: 'no-store' });
        let data: any = null; try { data = await r.json(); } catch { data = null; }
        if (r.ok && data?.page) cache.set(key, data);
        return { ok: r.ok, status: r.status, data };
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
};

/** Fuera de la portada, un ancla de la portada (`#que-es`) se vuelve enlace a ella (`/#que-es`). */
const linkify = (b: ResolvedButton): ResolvedButton => {
    const out = b.kind === 'anchor' ? { ...b, kind: 'link' as const, href: `/${b.href}` } : b;
    return out.children?.length ? { ...out, children: out.children.map(linkify) } : out;
};
export const chromeForPath = (home: ResolvedChrome, path: string): ResolvedChrome => {
    if ((path || '/') === '/') return home;
    return { ...home, nav: home.nav.map(linkify), cta: home.cta ? linkify(home.cta) : null, footer: { ...home.footer, links: home.footer.links.map(linkify) } };
};
