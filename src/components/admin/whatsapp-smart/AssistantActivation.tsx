import { useEffect, useState, type ReactNode } from 'react';
import { Power, Send, Loader2, CheckCircle2, AlertTriangle, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { useSmartApi, fmtDateTime } from './smartApi';
import type { SmartLine } from './types';

function Step({ done, label, children }: { done: boolean; label: string; children?: ReactNode }) {
    return (
        <li className="flex items-start gap-2">
            {done ? <CheckCircle2 className="mt-0.5 w-4 h-4 shrink-0 text-emerald-600" /> : <AlertTriangle className="mt-0.5 w-4 h-4 shrink-0 text-amber-600" />}
            <div className="min-w-0 text-sm"><p className={done ? 'text-gray-700' : 'font-semibold text-gray-900'}>{label}</p>{children}</div>
        </li>
    );
}

/**
 * Probar y activar el asistente de una línea, en la pestaña Asistentes IA
 * (v4.1413: ya no vive sólo en el paso 5 del asistente guiado).
 *
 * La línea puede estar conectada SIN asistente activo; no se envía ninguna
 * respuesta automática hasta que el administrador guarde, pruebe en el
 * simulador, haga la prueba real por WhatsApp y active expresamente.
 */
export default function AssistantActivation({ line, canEdit, onChanged }: { line: SmartLine; canEdit: boolean; onChanged: () => void }) {
    const { call } = useSmartApi();
    const [probe, setProbe] = useState<{ code: string } | null>(line.probePending ? { code: line.probePending.code } : null);
    const [busy, setBusy] = useState(false);

    const connected = line.type === 'evolution_qr' ? line.session?.state === 'connected' : line.status === 'active';
    const saved = !!line.agentConfig && !!String(line.agentConfig.systemPrompt || '').trim();
    const enabled = !!line.agentConfig?.enabled;

    // Mientras espera el mensaje de prueba, se refresca la línea cada 4 s.
    useEffect(() => {
        if (!probe || line.realTestAt) return;
        const t = window.setInterval(onChanged, 4000);
        return () => window.clearInterval(t);
    }, [probe, line.realTestAt, onChanged]);

    const startProbe = async () => {
        try { setProbe(await call<any>('POST', `/lines/${line.id}/probe`)); } catch (e: any) { toast.error(e.message); }
    };
    const toggle = async () => {
        setBusy(true);
        try {
            await call('POST', `/lines/${line.id}/activate`, { enabled: !enabled });
            toast.success(enabled ? 'Asistente desactivado. La línea sigue conectada y recibiendo mensajes.' : 'Atención automatizada ACTIVADA.');
            onChanged();
        } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
    };

    return (
        <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-bold text-gray-900">Probar y activar</h4>
                <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${enabled ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-gray-200 bg-gray-100 text-gray-600'}`}>{enabled ? 'Asistente activo' : 'Asistente inactivo'}</span>
            </div>
            <ul className="space-y-2">
                <Step done={connected} label="La línea está conectada" />
                <Step done={saved} label="El asistente está guardado (instrucción maestra)" />
                <Step done={!!line.simulatedAt} label="Prueba interna en el simulador" />
                <Step done={!!line.realTestAt} label={line.realTestAt ? `Prueba real por WhatsApp superada (${fmtDateTime(line.realTestAt)})` : 'Prueba real por WhatsApp'}>
                    {!line.realTestAt && (probe ? (
                        <div className="mt-1 rounded-xl bg-sky-50 p-3 text-sky-900">
                            <p className="flex flex-wrap items-center gap-2">Desde <b>otro teléfono</b>, envía al número {line.session?.phone || line.phoneNumber || 'de la línea'} un mensaje con el código <b className="font-mono">{probe.code}</b>
                                <button onClick={() => { navigator.clipboard?.writeText(probe.code); toast.success('Código copiado'); }} className="inline-flex items-center gap-1 text-xs font-semibold underline"><Copy className="w-3 h-3" /> copiar</button>
                            </p>
                            <p className="mt-1 text-xs">Esperando el mensaje… <Loader2 className="inline w-3 h-3 animate-spin" /></p>
                        </div>
                    ) : canEdit && connected ? (
                        <button onClick={startProbe} className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"><Send className="w-3.5 h-3.5" /> Iniciar prueba real</button>
                    ) : null)}
                </Step>
            </ul>
            {canEdit && (
                <button onClick={toggle} disabled={busy || (!enabled && (!connected || !saved))} className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-50 ${enabled ? 'border border-rose-200 text-rose-700 hover:bg-rose-50' : 'bg-emerald-600 text-white hover:bg-emerald-700'}`}>
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Power className="w-4 h-4" />}
                    {enabled ? 'Desactivar el asistente' : 'Activar la atención automatizada'}
                </button>
            )}
            <p className="text-xs text-gray-500">Activar o desactivar el asistente nunca desconecta WhatsApp. Sin asistente activo, la línea no responde sola: los mensajes llegan a «Conversaciones».</p>
        </div>
    );
}
