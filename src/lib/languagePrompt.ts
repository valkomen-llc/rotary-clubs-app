// ════════════════════════════════════════════════════════════════════════════
// Ventana de idioma al entrar al sitio — v4.1468
//
// El sitio abre en UN idioma por defecto, el que fija cada administrador. En la
// Feria de Proyectos entran rotarios de todo el mundo y de Colombia, así que
// sea cual sea ese idioma, a la mitad le toca el que no es. Esta ventana
// pregunta una vez, con el idioma del navegador como sugerencia.
//
// La señal es `navigator.languages`, no la IP: dice qué lee la persona, no
// desde dónde se conecta (viaje, VPN), y no cuesta una consulta.
//
// Aquí vive sólo el CRITERIO (puro, sin React): `npm run test:language-prompt`.
// ════════════════════════════════════════════════════════════════════════════
import { BASE_LANG, LOCALES, isSupportedLang } from './locale';

/** always: a todo visitante nuevo · mismatch: sólo si su navegador está en otro idioma · off. */
export type LanguagePromptMode = 'always' | 'mismatch' | 'off';
export const LANGUAGE_PROMPT_MODES: LanguagePromptMode[] = ['always', 'mismatch', 'off'];

const FAIR_TYPES = ['feria de proyectos', 'project_fair'];

/** Lo configurado manda. Sin configurar: encendida en la Feria, apagada en el
 *  resto —un sitio que no la pidió no puede notar que existe—. */
export function resolvePromptMode(configured?: string | null, siteType?: string | null): LanguagePromptMode {
    if (LANGUAGE_PROMPT_MODES.includes(configured as LanguagePromptMode)) return configured as LanguagePromptMode;
    return FAIR_TYPES.includes(String(siteType || '').trim().toLowerCase()) ? 'always' : 'off';
}

/** El primer idioma del navegador que el sitio ofrece. `en-GB` → `en`.
 *  Si no ofrece ninguno (holandés, chino…), inglés. Sin datos, null. */
export function detectBrowserLang(languages?: readonly string[] | null): string | null {
    const list = (languages || []).filter(Boolean);
    if (!list.length) return null;
    for (const tag of list) {
        const short = tag.toLowerCase().split(/[-_]/)[0];
        if (isSupportedLang(short)) return short;
    }
    return 'en';
}

/** Los dos botones grandes y el resto. Siempre están el idioma sugerido y una
 *  alternativa; español e inglés nunca quedan escondidos si hay sitio. */
export function promptOptions(active: string, detected: string | null): { suggested: string; primary: string[]; others: string[] } {
    const suggested = detected || active;
    const order = [...new Set([suggested, active, BASE_LANG, 'en'])];
    const primary = order.slice(0, 2);
    return { suggested, primary, others: LOCALES.map(l => l.code).filter(c => !primary.includes(c)) };
}

// Rutas donde interrumpir estorba o que resuelven su propio idioma (`/p/`, la
// ficha del QR). Se comparan por segmento.
const EXCLUDED = ['/admin', '/login', '/registro', '/verify-email', '/recuperar', '/restablecer', '/informe', '/p'];
export function promptAllowedOnPath(path: string): boolean {
    return !EXCLUDED.some(p => path === p || path.startsWith(`${p}/`));
}

/** Un buscador no elige idioma, y una ventana encima le tapa el contenido. */
export const isBot = (ua = ''): boolean =>
    // Nombres concretos y no «bot» a secas: Cubot es una marca de teléfonos.
    /(google|bing|yandex|duckduck|apple|semrush|ahrefs|petal|twitter|linkedin|gpt|claude)bot|crawler|spider|slurp|facebookexternalhit|lighthouse/i.test(ua);

export function shouldPrompt(o: {
    mode: LanguagePromptMode; languageChosen: boolean; dismissed: boolean;
    path: string; active: string; detected: string | null;
}): boolean {
    if (o.mode === 'off' || o.languageChosen || o.dismissed) return false;
    if (!promptAllowedOnPath(o.path)) return false;
    return o.mode === 'always' || (!!o.detected && o.detected !== o.active);
}

// ── Cerrar sin elegir ───────────────────────────────────────────────────────
// No es una elección de idioma: sólo calla la ventana 30 días. Si el
// administrador cambia el idioma por defecto, esa persona verá el nuevo.
const DISMISS_KEY = 'site_language_prompt_dismissed';
const DISMISS_MS = 30 * 24 * 60 * 60 * 1000;

export function readDismissed(now = Date.now()): boolean {
    try {
        const at = Number(localStorage.getItem(DISMISS_KEY));
        return at > 0 && now - at < DISMISS_MS;
    } catch { return false; }
}
export function writeDismissed(now = Date.now()): void {
    try { localStorage.setItem(DISMISS_KEY, String(now)); } catch { /* modo privado */ }
}

// ── Textos ──────────────────────────────────────────────────────────────────
// Escritos a mano y no traducidos por el motor: la ventana tiene que entenderse
// ANTES de que haya traducción, y en el idioma de quien llega.
export interface PromptCopy { title: string; text: string; suggested: string; more: string; close: string }
export const PROMPT_COPY: Record<string, PromptCopy> = {
    es: { title: '¿En qué idioma quieres ver el sitio?', text: 'Puedes cambiarlo cuando quieras en la parte superior.', suggested: 'Sugerido', more: 'Otros idiomas', close: 'Cerrar' },
    en: { title: 'Which language would you like to use?', text: 'You can change it anytime at the top of the page.', suggested: 'Suggested', more: 'Other languages', close: 'Close' },
    fr: { title: 'Dans quelle langue souhaitez-vous voir le site ?', text: 'Vous pouvez la changer à tout moment en haut de la page.', suggested: 'Suggéré', more: 'Autres langues', close: 'Fermer' },
    pt: { title: 'Em qual idioma você quer ver o site?', text: 'Você pode mudar quando quiser no topo da página.', suggested: 'Sugerido', more: 'Outros idiomas', close: 'Fechar' },
    de: { title: 'In welcher Sprache möchten Sie die Website sehen?', text: 'Sie können sie jederzeit oben auf der Seite ändern.', suggested: 'Empfohlen', more: 'Weitere Sprachen', close: 'Schließen' },
    it: { title: 'In quale lingua vuoi vedere il sito?', text: 'Puoi cambiarla in qualsiasi momento in cima alla pagina.', suggested: 'Consigliato', more: 'Altre lingue', close: 'Chiudi' },
    ja: { title: 'どの言語でサイトを表示しますか？', text: 'ページ上部でいつでも変更できます。', suggested: 'おすすめ', more: 'その他の言語', close: '閉じる' },
    ko: { title: '어떤 언어로 사이트를 보시겠습니까?', text: '페이지 상단에서 언제든지 변경할 수 있습니다.', suggested: '추천', more: '다른 언어', close: '닫기' },
};
export const promptCopy = (code: string): PromptCopy => PROMPT_COPY[code] || PROMPT_COPY.en;
