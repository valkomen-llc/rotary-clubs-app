import { useCallback, useEffect, useRef, useState } from 'react';
import { QrCode, Loader2, RefreshCw, Unplug, Smartphone, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { useSmartApi, fmtDateTime, TONE_CLASSES } from './smartApi';
import type { SmartLine } from './types';

interface Props {
    line: SmartLine;
    canManage: boolean;
    qrTtlSeconds: number;
    onChanged: () => void;
}

/**
 * La vinculación por código QR de una línea (v4.1410).
 *
 * El QR sale de una sesión REAL en el servidor de vinculación: no se dibuja
 * nada local. La pantalla pregunta el estado real cada 3 s mientras espera y
 * avisa cuando el teléfono lo escaneó. La sesión NO depende de esta pantalla:
 * se puede cerrar y la línea sigue conectada.
 */
export default function QrLinkPanel({ line, canManage, qrTtlSeconds, onChanged }: Props) {
    const { call } = useSmartApi();
    const [qr, setQr] = useState<string | null>(null);
    const [state, setState] = useState<string>(line.session?.state || 'pending_config');
    const [phone, setPhone] = useState<string | null>(line.session?.phone || null);
    const [busy, setBusy] = useState(false);
    const [remaining, setRemaining] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const pollRef = useRef<number | null>(null);
    const tickRef = useRef<number | null>(null);

    const stopTimers = useCallback(() => {
        if (pollRef.current) window.clearInterval(pollRef.current);
        if (tickRef.current) window.clearInterval(tickRef.current);
        pollRef.current = null;
        tickRef.current = null;
    }, []);

    const poll = useCallback(async () => {
        try {
            const r = await call<any>('GET', `/lines/${line.id}/qr/status`);
            if (r.state) setState(r.state);
            if (r.phone) setPhone(r.phone);
            if (r.state === 'connected') {
                stopTimers();
                setQr(null);
                toast.success('WhatsApp vinculado: la sesión quedó verificada.');
                onChanged();
            }
        } catch { /* el siguiente sondeo lo intenta de nuevo */ }
    }, [call, line.id, onChanged, stopTimers]);

    const start = useCallback(async () => {
        setBusy(true);
        setError(null);
        try {
            const r = await call<any>('POST', `/lines/${line.id}/qr/start`);
            setState(r.state);
            if (r.state === 'connected') { setQr(null); onChanged(); return; }
            setQr(r.qr || null);
            if (!r.qr) setError('El servidor de vinculación no entregó un código. Intenta de nuevo en unos segundos.');
            stopTimers();
            setRemaining(r.expiresInSeconds || qrTtlSeconds);
            tickRef.current = window.setInterval(() => setRemaining((s) => (s > 0 ? s - 1 : 0)), 1000);
            pollRef.current = window.setInterval(poll, 3000);
        } catch (e: any) {
            setError(e.message);
        } finally {
            setBusy(false);
        }
    }, [call, line.id, onChanged, poll, qrTtlSeconds, stopTimers]);

    const logout = useCallback(async () => {
        if (!window.confirm('¿Desconectar este WhatsApp? El asistente dejará de responder hasta que se vuelva a vincular. El historial se conserva.')) return;
        setBusy(true);
        try {
            await call('POST', `/lines/${line.id}/qr/logout`);
            stopTimers();
            setQr(null);
            setState('disconnected');
            onChanged();
        } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
    }, [call, line.id, onChanged, stopTimers]);

    useEffect(() => () => stopTimers(), [stopTimers]);
    useEffect(() => { setState(line.session?.state || 'pending_config'); setPhone(line.session?.phone || null); }, [line.session?.state, line.session?.phone]);

    // QR vencido: se pide uno nuevo solo, mientras siga abierta la pantalla.
    useEffect(() => {
        if (qr && remaining === 0 && state !== 'connected') {
            setQr(null);
            stopTimers();
        }
    }, [qr, remaining, state, stopTimers]);

    const connected = state === 'connected';
    const tone = line.session ? (TONE_CLASSES[line.session.tone] || TONE_CLASSES.gray) : TONE_CLASSES.gray;

    return (
        <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-gray-200 bg-white p-6 flex flex-col items-center text-center">
                <h4 className="font-bold text-gray-900 mb-4">Emparejamiento del dispositivo</h4>
                {connected ? (
                    <div className="flex flex-col items-center gap-3 py-6">
                        <CheckCircle2 className="w-16 h-16 text-emerald-500" />
                        <p className="font-semibold text-gray-900">WhatsApp conectado</p>
                        <p className="text-sm text-gray-500">{phone || 'Número en verificación'}</p>
                    </div>
                ) : qr ? (
                    <>
                        <div className="rounded-2xl border border-gray-100 bg-white p-3 shadow-sm">
                            <img src={qr} alt="Código QR para vincular WhatsApp" className="w-60 h-60 max-w-full" />
                        </div>
                        <p className={`mt-3 inline-flex items-center gap-1.5 text-xs font-semibold ${remaining <= 10 ? 'text-rose-600' : 'text-gray-500'}`}>
                            <Clock className="w-3.5 h-3.5" /> {remaining > 0 ? `El código vence en ${remaining} s` : 'Código vencido'}
                        </p>
                    </>
                ) : (
                    <div className="flex flex-col items-center gap-3 py-8">
                        <QrCode className="w-16 h-16 text-gray-300" />
                        <p className="text-sm text-gray-500 max-w-xs">Genera un código y escanéalo con el teléfono de la línea. El código se renueva cada {qrTtlSeconds} s aproximadamente.</p>
                    </div>
                )}
                {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
                {canManage && (
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                        {!connected && (
                            <button onClick={start} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : qr ? <RefreshCw className="w-4 h-4" /> : <QrCode className="w-4 h-4" />}
                                {qr ? 'Generar un código nuevo' : ['disconnected', 'expired', 'auth_required', 'error'].includes(state) ? 'Volver a vincular' : 'Generar código QR'}
                            </button>
                        )}
                        {(connected || state === 'reconnecting') && (
                            <button onClick={logout} disabled={busy} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                                <Unplug className="w-4 h-4" /> Desconectar
                            </button>
                        )}
                    </div>
                )}
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                    <h4 className="font-bold text-gray-900">Estado de la sesión</h4>
                    <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${tone}`}>{line.session?.stateLabel || 'Pendiente de configuración'}</span>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-sm">
                    <div><dt className="text-gray-500">Número vinculado</dt><dd className="font-semibold text-gray-900">{phone || '—'}</dd></div>
                    <div><dt className="text-gray-500">Perfil</dt><dd className="font-semibold text-gray-900">{line.session?.profileName || '—'}</dd></div>
                    <div><dt className="text-gray-500">Conectada desde</dt><dd className="font-semibold text-gray-900">{fmtDateTime(line.session?.connectedAt)}</dd></div>
                    <div><dt className="text-gray-500">Última actividad</dt><dd className="font-semibold text-gray-900">{fmtDateTime(line.session?.lastSeenAt)}</dd></div>
                    <div><dt className="text-gray-500">Último cambio de estado</dt><dd className="font-semibold text-gray-900">{fmtDateTime(line.session?.lastStateAt)}</dd></div>
                    <div><dt className="text-gray-500">Sincronización</dt><dd className="font-semibold text-gray-900">{connected ? 'Recibiendo mensajes nuevos' : 'Sin sesión activa'}</dd></div>
                </dl>
                {line.session?.lastError && !connected && (
                    <p className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{line.session.lastError}</p>
                )}
                <ol className="space-y-1.5 text-sm text-gray-600 list-decimal pl-5">
                    <li>Abre WhatsApp en el teléfono de la línea.</li>
                    <li>Toca <b>Menú</b> o <b>Configuración</b> → <b>Dispositivos vinculados</b>.</li>
                    <li>Toca <b>Vincular un dispositivo</b> y apunta la cámara a este código.</li>
                </ol>
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                    <Smartphone className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>La vinculación por QR funciona como WhatsApp Web y <b>no es un canal oficial de Meta</b>: la línea sólo responde a quien le escribe, nunca envía campañas. El teléfono puede quedar sin conexión; si WhatsApp cierra la sesión, recibirás un aviso para volver a escanear.</span>
                </div>
            </div>
        </div>
    );
}
