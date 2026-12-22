/**
 * La ventana de idioma — v4.1468. Sólo pinta; quien decide es `LanguagePrompt`.
 * Radix la monta en <body>, fuera de `#root`: el traductor del sitio no la toca.
 * El título va en el idioma sugerido y debajo en el otro, para que la entienda
 * también quien tiene el navegador en un idioma que no es el suyo.
 */
import { useRef } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Globe, X } from 'lucide-react';
import { LOCALES, localeOf } from '../lib/locale';
import { promptCopy, promptOptions } from '../lib/languagePrompt';

export interface LanguagePromptDialogProps {
    open: boolean;
    active: string;
    detected: string | null;
    onChoose: (code: string) => void;
    onDismiss: () => void;
}

const Flag = ({ code }: { code: string }) => (
    <span className="h-4 w-6 shrink-0 overflow-hidden rounded-sm border border-black/5 shadow-sm">
        <img src={`https://flagcdn.com/w40/${code}.png`} alt="" className="h-full w-full object-cover" />
    </span>
);

const LanguagePromptDialog = ({ open, active, detected, onChoose, onDismiss }: LanguagePromptDialogProps) => {
    const firstRef = useRef<HTMLButtonElement>(null);
    const { suggested, primary, others } = promptOptions(active, detected);
    const [first, second] = primary;
    const copy = promptCopy(first);
    const alt = promptCopy(second);
    const byCode = (code: string) => LOCALES.find(l => l.code === code)!;

    return (
        <DialogPrimitive.Root open={open} onOpenChange={o => { if (!o) onDismiss(); }}>
            <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="fixed inset-0 z-[100000] bg-black/50 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none" />
                <DialogPrimitive.Content
                    data-no-translate
                    translate="no"
                    lang={localeOf(first)}
                    onOpenAutoFocus={e => { e.preventDefault(); firstRef.current?.focus(); }}
                    className="fixed left-1/2 top-1/2 z-[100001] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-white p-6 font-sans shadow-2xl outline-none sm:p-8 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none"
                >
                    <DialogPrimitive.Close aria-label={copy.close} className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600">
                        <X className="h-5 w-5" />
                    </DialogPrimitive.Close>

                    <Globe className="mx-auto h-9 w-9 text-rotary-blue" aria-hidden="true" />
                    <DialogPrimitive.Title className="mt-4 text-center text-xl font-semibold leading-snug text-gray-900">{copy.title}</DialogPrimitive.Title>
                    <p lang={localeOf(second)} className="mt-1 text-center text-sm text-gray-500">{alt.title}</p>

                    <div className="mt-6 space-y-3">
                        {primary.map((code, i) => (
                            <button
                                key={code}
                                ref={i === 0 ? firstRef : undefined}
                                type="button"
                                onClick={() => onChoose(code)}
                                className={`flex min-h-[52px] w-full items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 ${i === 0 ? 'border-transparent bg-rotary-blue text-white hover:opacity-90' : 'border-gray-200 text-gray-800 hover:border-gray-300 hover:bg-gray-50'}`}
                            >
                                <Flag code={byCode(code).flag} />
                                <span lang={localeOf(code)}>{byCode(code).name}</span>
                                {detected && code === suggested && <span className="ml-auto text-xs font-medium opacity-90">{copy.suggested}</span>}
                            </button>
                        ))}
                    </div>

                    <p className="mt-6 text-xs font-semibold text-gray-500">{copy.more}</p>
                    <div className="mt-2 grid grid-cols-2 gap-1">
                        {others.map(code => (
                            <button
                                key={code}
                                type="button"
                                onClick={() => onChoose(code)}
                                className="flex min-h-[44px] items-center gap-2.5 rounded-lg px-2 text-left text-sm text-gray-700 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
                            >
                                <Flag code={byCode(code).flag} />
                                <span lang={localeOf(code)}>{byCode(code).name}</span>
                            </button>
                        ))}
                    </div>

                    <DialogPrimitive.Description className="mt-5 text-center text-xs text-gray-500">{copy.text}</DialogPrimitive.Description>
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    );
};

export default LanguagePromptDialog;
