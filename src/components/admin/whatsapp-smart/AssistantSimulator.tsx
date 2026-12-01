import { useState } from 'react';
import { MessageSquare, Send, Loader2, BookOpen, RotateCcw } from 'lucide-react';
import { useSmartApi } from './smartApi';

interface Msg { role: 'user' | 'assistant'; content: string }

interface Props {
    lineId: string;
    draft: Record<string, any>;
    onSimulated?: () => void;
}

/**
 * El simulador INTERNO del asistente (v4.1410). Usa lo que está en pantalla
 * —guardado o no— y el conocimiento REAL de la línea. No pasa por WhatsApp, el
 * proveedor ni el webhook: para eso está la prueba real del paso 5.
 */
export default function AssistantSimulator({ lineId, draft, onSimulated }: Props) {
    const { call } = useSmartApi();
    const [messages, setMessages] = useState<Msg[]>([]);
    const [input, setInput] = useState('');
    const [busy, setBusy] = useState(false);
    const [lastInfo, setLastInfo] = useState<any | null>(null);

    const send = async () => {
        const text = input.trim();
        if (!text || busy) return;
        const history = messages;
        setMessages([...history, { role: 'user', content: text }]);
        setInput('');
        setBusy(true);
        try {
            const r = await call<any>('POST', `/lines/${lineId}/simulate`, { message: text, history, draft });
            setMessages((m) => [...m, { role: 'assistant', content: r.reply || (r.error ? `⚠️ ${r.error}` : '(sin respuesta)') }]);
            setLastInfo(r);
            onSimulated?.();
        } catch (e: any) {
            setMessages((m) => [...m, { role: 'assistant', content: `⚠️ ${e.message}` }]);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="flex h-full min-h-[480px] flex-col rounded-2xl border border-gray-200 bg-white">
            <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
                <h4 className="flex items-center gap-2 font-bold text-gray-900"><MessageSquare className="w-4 h-4 text-emerald-600" /> Simulador interno</h4>
                {messages.length > 0 && (
                    <button onClick={() => { setMessages([]); setLastInfo(null); }} className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-gray-800">
                        <RotateCcw className="w-3.5 h-3.5" /> Reiniciar
                    </button>
                )}
            </div>
            <p className="bg-amber-50 px-4 py-2 text-xs text-amber-800">
                Prueba interna de inteligencia artificial: usa la instrucción en pantalla y el conocimiento real de la línea. <b>No pasa por WhatsApp.</b> La recepción y el envío reales se comprueban en el paso 5.
            </p>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {messages.length === 0 && (
                    <p className="pt-10 text-center text-sm text-gray-400">Escribe como si fueras una persona interesada.<br />(Aquí no se envía nada por WhatsApp)</p>
                )}
                {messages.map((m, i) => (
                    <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm ${m.role === 'user' ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-800'}`}>{m.content}</div>
                    </div>
                ))}
                {busy && <div className="flex items-center gap-2 text-xs text-gray-400"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Redactando…</div>}
            </div>
            {lastInfo?.knowledge && (
                <div className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500">
                    <span className="inline-flex items-center gap-1 font-semibold text-gray-600"><BookOpen className="w-3.5 h-3.5" /> Conocimiento usado:</span>{' '}
                    {lastInfo.knowledge.included.length ? lastInfo.knowledge.included.map((k: any) => k.title).join(' · ') : 'ninguno (la base está vacía)'}
                    {lastInfo.model ? ` — ${lastInfo.model}, ${lastInfo.ms} ms` : ''}
                </div>
            )}
            <div className="flex gap-2 border-t border-gray-100 p-3">
                <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
                    placeholder="Escribe como si fueras un participante…"
                    className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm focus:border-emerald-400 focus:outline-none"
                />
                <button onClick={send} disabled={busy || !input.trim()} className="rounded-xl bg-emerald-600 px-3 text-white disabled:opacity-40" aria-label="Enviar">
                    <Send className="w-4 h-4" />
                </button>
            </div>
        </div>
    );
}
