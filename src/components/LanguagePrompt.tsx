/**
 * Decide si se abre la ventana de idioma y cuándo — v4.1468.
 *
 * Espera a que llegue la configuración del sitio (antes no se sabe ni el modo
 * ni el idioma por defecto) y un instante más, para que se vea la página
 * detrás. La ventana se descarga aparte y sólo si se va a abrir; si esa
 * descarga falla no pasa nada: queda el selector de la barra.
 */
import { useEffect, useState, type ComponentType } from 'react';
import { useLocation } from 'react-router-dom';
import { useClub } from '../contexts/ClubContext';
import { useLang } from '../contexts/LanguageContext';
import { detectBrowserLang, isBot, readDismissed, resolvePromptMode, shouldPrompt, writeDismissed } from '../lib/languagePrompt';
import type { LanguagePromptDialogProps } from './LanguagePromptDialog';

const DELAY_MS = 800;

const track = (action: string, from: string, to: string) => {
    try { (window as any).gtag?.('event', 'language_prompt', { action, from_language: from, to_language: to }); } catch { /* sin analítica */ }
};

const LanguagePrompt = () => {
    const { club, isLoading, isMainPlatform, isAppPortal } = useClub();
    const { lang, languageChosen, setLang } = useLang();
    const { pathname } = useLocation();
    const [Dialog, setDialog] = useState<ComponentType<LanguagePromptDialogProps> | null>(null);
    const [open, setOpen] = useState(false);

    const detected = detectBrowserLang(navigator.languages?.length ? navigator.languages : [navigator.language]);
    const mode = resolvePromptMode((club as any)?.languagePrompt, (club as any)?.type);
    const wanted = !isLoading && !isMainPlatform && !isAppPortal
        && window.self === window.top && !isBot(navigator.userAgent)
        && shouldPrompt({ mode, languageChosen, dismissed: readDismissed(), path: pathname, active: lang, detected });

    useEffect(() => {
        if (!wanted) { setOpen(false); return; }
        let alive = true;
        const timer = setTimeout(() => {
            import('./LanguagePromptDialog')
                .then(m => {
                    if (!alive) return;
                    setDialog(() => m.default);
                    setOpen(true);
                    track('shown', lang, detected || lang);
                })
                .catch(() => { /* queda el selector de la barra */ });
        }, DELAY_MS);
        return () => { alive = false; clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wanted]);

    if (!Dialog) return null;
    return (
        <Dialog
            open={open}
            active={lang}
            detected={detected}
            onChoose={code => { track('chosen', lang, code); setOpen(false); setLang(code); }}
            onDismiss={() => { track('dismissed', lang, lang); writeDismissed(); setOpen(false); }}
        />
    );
};

export default LanguagePrompt;
