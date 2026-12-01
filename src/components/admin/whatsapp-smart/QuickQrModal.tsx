import { useCallback, useEffect, useRef, useState } from 'react';
import {
    X, Loader2, CheckCircle2, MessageCircle, Bot, MessagesSquare, RefreshCw, AlertTriangle, Clock, ShieldAlert, WifiOff,
} from 'lucide-react';
import { useSmartApi } from './smartApi';
import LineAvatar from './LineAvatar';
import type { SmartLine } from './types';

interface Props {
    /** Sin línea: conexión rápida nueva. Con línea: reconectar esa línea. */
    lineId?: string | null;
    qrTtlSeconds: number;
    onClose: (changed: boolean) => void;
    onConfigureAssistant: (lineId: string) => void;
    onViewConversations: (lineId: string) => void;
}

/** Cuántas veces se renueva solo un QR vencido antes de pedir un clic. */
const MAX_AUTO_RENEW = 6;

type ModalPhase =
    | 'preparing'
    | 'creating'
    | 'scan'
    | 'linking'
    | 'reconnecting'
    | 'connected'
    | 'expired'
    | 'auth_error'
    | 'service_unavailable'
    | 'error';

/**
 * CONECTAR → ESCANEAR → LISTO (v4.1413 → v4.1420).
 *
 * Abre directamente el QR de una sesión REAL del servidor de vinculación, sin
 * formularios previos. Muestra cada estado operativo real (preparando, creando
 * instancia, esperando escaneo, vinculando dispositivo, reconectando, conectado,
 * expirado, error de autenticación o servicio no disponible), renueva el código
 * al vencer y confirma la vinculación con el número y perfil reales de WhatsApp.
 */
export default function QuickQrModal({ lineId = null, qrTtlSeconds, onClose, onConfigureAssistant, onViewConversations }: Props) {
    const { call } = useSmartApi();
    const [id, setId] = useState<string | null>(lineId);
    const [qr, setQr] = useState<string | null>(null);
    const [phase, setPhase] = useState<ModalPhase>('preparing');
    const [error, setError] = useState<string | null>(null);
    const [pollWarn, setPollWarn] = useState<string | null>(null);
    const [remaining, setRemaining] = useState(qrTtlSeconds);
    const [line, setLine] = useState<SmartLine | null>(null);
    const renewals = useRef(0);
    const pollErrors = useRef(0);
    const pollRef = useRef<number | null>(null);
    const tickRef = useRef<number | null>(null);
    const startedRef = useRef(false);

    const stop = useCallback(() => {
        if (pollRef.current) window.clearInterval(pollRef.current);
        if (tickRef.current) window.clearInterval(tickRef.current);
        pollRef.current = null;
        tickRef.current = null;
    }, []);

    const finishConnected = useCallback(async (lid: string) => {
        stop();
        setQr(null);
        setPollWarn(null);
        setPhase('connected');
        try { setLine(await call<SmartLine>('GET', `/lines/${lid}`)); } catch { /* la pantalla funciona sin la ficha */ }
    }, [call, stop]);

    const poll = useCallback(async (lid: string) => {
        try {
            const r = await call<any>('GET', `/lines/${lid}/qr/status`);
            pollErrors.current = 0;
            setPollWarn(null);
            if (r.error) {
                setPollWarn(r.error);
                return;
            }
            if (r.state === 'connected') {
                await finishConnected(lid);
            } else if (r.state === 'connecting') {
                setPhase('linking');
            } else if (r.state === 'reconnecting') {
                setPhase('reconnecting');
            } else if (r.state === 'expired') {
                stop();
                setQr(null);
                setPhase('expired');
            } else if (r.state === 'auth_required') {
                stop();
                setQr(null);
                setError('La sesión necesita vincularse nuevamente.');
                setPhase('expired');
            }
        } catch {
            pollErrors.current += 1;
            if (pollErrors.current >= 4) {
                setPollWarn('No pudimos confirmar el estado todavía; seguimos intentando…');
            }
        }
    }, [call, finishConnected, stop]);

    const issue = useCallback(async () => {
        setError(null);
        setPollWarn(null);
        setPhase((p) => (p === 'scan' ? p : (id ? 'preparing' : 'creating')));
        try {
            const r = id
                ? await call<any>('POST', `/lines/${id}/qr/start`)
                : await call<any>('POST', '/lines/quick-qr');
            const lid = r.lineId || id;
            if (lid && lid !== id) setId(lid);
            if (r.state === 'connected') { await finishConnected(lid); return; }
            setQr(r.qr);
            setPhase('scan');
            stop();
            setRemaining(r.expiresInSeconds || qrTtlSeconds);
            tickRef.current = window.setInterval(() => setRemaining((s) => (s > 0 ? s - 1 : 0)), 1000);
            pollRef.current = window.setInterval(() => poll(lid), 2500);
        } catch (e: any) {
            stop();
            setError(e.message || 'No pudimos conectar con el servicio de WhatsApp.');
            if (e.code === 'EVOLUTION_LLAVE_RECHAZADA' || e.status === 401 || e.status === 403) {
                setPhase('auth_error');
            } else if (e.code === 'EVOLUTION_SIN_CONFIGURAR' || (e.status && e.status >= 502)) {
                setPhase('service_unavailable');
            } else {
                setPhase('error');
            }
        }
    }, [call, finishConnected, id, poll, qrTtlSeconds, stop]);

    // Al abrir: el QR, sin formularios. (Una sola vez, aunque React monte dos.)
    useEffect(() => {
        if (startedRef.current) return;
        startedRef.current = true;
        issue();
    }, [issue]);

    useEffect(() => () => stop(), [stop]);

    // Renovación automática del código vencido.
    useEffect(() => {
        if (phase !== 'scan' || remaining > 0) return;
        if (renewals.current < MAX_AUTO_RENEW) {
            renewals.current += 1;
            issue();
        } else {
            stop();
            setQr(null);
            setPhase('expired');
        }
    }, [phase, remaining, issue, stop]);

    const close = () => { stop(); onClose(phase === 'connected' || !!id); };
    const isErrorPhase = phase === 'error' || phase === 'auth_error' || phase === 'service_unavailable';

    const statusHeadline = (() => {
        if (phase === 'preparing') return 'Preparando conexión…';
        if (phase === 'creating') return 'Creando instancia y generando código QR…';
        if (phase === 'linking') return 'Vinculando dispositivo…';
        if (phase === 'reconnecting') return 'Reconectando sesión…';
        if (phase === 'expired') return 'El código QR ha expirado';
        if (phase === 'auth_error') return 'Error de autenticación del servicio';
        if (phase === 'service_unavailable') return 'Servicio temporalmente no disponible';
        if (phase === 'error') return 'No pudimos generar el código QR';
        return 'Escanea el código QR';
    })();

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <div className="max-h-[95vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white shadow-2xl">
                <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                    <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><MessageCircle className="w-5 h-5" /></span>
                        <div>
                            <h3 className="font-bold text-gray-900">{lineId ? 'Reconectar WhatsApp' : 'Conectar WhatsApp'}</h3>
                            <p className="text-xs text-gray-500">Vincula tu línea al ecosistema del club.</p>
                        </div>
                    </div>
                    <button onClick={close} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Cerrar"><X className="w-5 h-5" /></button>
                </div>

                {phase === 'connected' ? (
                    <div className="space-y-4 p-6 text-center">
                        <CheckCircle2 className="mx-auto w-12 h-12 text-emerald-500" />
                        <div>
                            <h4 className="text-lg font-bold text-gray-900">¡Tu WhatsApp está conectado!</h4>
                            <p className="mt-1 text-sm text-gray-600">Tu línea de WhatsApp ya está vinculada a Club Platform. Ahora puedes gestionar tus conversaciones y configurar un asistente de inteligencia artificial para atender automáticamente a tu comunidad.</p>
                        </div>
                        <div className="rounded-2xl border border-gray-200 p-4 text-left">
                            <div className="flex items-center gap-3">
                                <LineAvatar line={line} size={44} />
                                <div className="min-w-0 flex-1">
                                    <p className="truncate font-semibold text-gray-900">{line?.displayName || 'Tu línea de WhatsApp'}</p>
                                    <p className="truncate text-xs text-gray-500">{line?.session?.phone || line?.phoneNumber || 'Número en verificación'}</p>
                                    {line?.session?.profileName && (
                                        <p className="truncate text-[11px] text-gray-400">Perfil: {line.session.profileName}</p>
                                    )}
                                </div>
                                <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Conectado</span>
                            </div>
                            <div className="mt-3 flex items-center justify-between border-t border-gray-100 pt-3 text-sm">
                                <span className="text-gray-500">Asistente IA</span>
                                <span className="font-semibold text-gray-700">{line?.agentConfig?.enabled ? `Activo · ${line.agentConfig.name}` : 'Sin configurar'}</span>
                            </div>
                        </div>
                        <p className="text-xs text-gray-500">La línea no responde sola hasta que configures, pruebes y actives un asistente. Mientras tanto, los mensajes llegan a «Conversaciones».</p>
                        <div className="space-y-2">
                            <button onClick={() => { stop(); if (id) onConfigureAssistant(id); }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700"><Bot className="w-4 h-4" /> Configurar asistente IA</button>
                            <button onClick={() => { stop(); if (id) onViewConversations(id); }} className="flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-800 hover:bg-gray-50"><MessagesSquare className="w-4 h-4" /> Ver conversaciones</button>
                            <button onClick={close} className="w-full py-2 text-sm font-semibold text-gray-500 hover:text-gray-800">Finalizar</button>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4 p-6">
                        <div className="mx-auto flex h-64 w-64 max-w-full items-center justify-center rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
                            {phase === 'scan' && qr ? (
                                <img src={qr} alt="Código QR para vincular WhatsApp" className="h-full w-full object-contain" />
                            ) : phase === 'preparing' || phase === 'creating' || phase === 'linking' || phase === 'reconnecting' ? (
                                <span className="flex flex-col items-center gap-2 px-4 text-center text-sm text-gray-500">
                                    <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
                                    {statusHeadline}
                                </span>
                            ) : phase === 'expired' ? (
                                <span className="flex flex-col items-center gap-2 px-4 text-center text-sm text-gray-500"><Clock className="w-8 h-8 text-gray-300" /> El código QR ha expirado.</span>
                            ) : phase === 'auth_error' ? (
                                <span className="flex flex-col items-center gap-2 px-4 text-center text-sm text-rose-700"><ShieldAlert className="w-8 h-8" /> Error de autenticación</span>
                            ) : phase === 'service_unavailable' ? (
                                <span className="flex flex-col items-center gap-2 px-4 text-center text-sm text-amber-700"><WifiOff className="w-8 h-8" /> Servicio temporalmente no disponible</span>
                            ) : (
                                <span className="flex flex-col items-center gap-2 px-4 text-center text-sm text-rose-700"><AlertTriangle className="w-8 h-8" /> No se pudo generar el código</span>
                            )}
                        </div>
                        <div className="text-center">
                            <p className="font-bold text-gray-900">{statusHeadline}</p>
                            {phase === 'scan' && (
                                <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-gray-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Esperando escaneo… el código se renueva solo ({remaining} s)</p>
                            )}
                            {(phase === 'linking' || phase === 'reconnecting') && (
                                <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-emerald-700"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Confirmando estado con WhatsApp…</p>
                            )}
                        </div>
                        <ol className="space-y-1 rounded-2xl bg-gray-50 p-4 text-sm text-gray-700 list-decimal pl-9">
                            <li>Abre WhatsApp en tu teléfono.</li>
                            <li>Ingresa a <b>Configuración</b> o <b>Menú</b>.</li>
                            <li>Selecciona <b>Dispositivos vinculados</b>.</li>
                            <li>Selecciona <b>Vincular un dispositivo</b>.</li>
                            <li>Escanea el código QR.</li>
                        </ol>
                        {pollWarn && phase === 'scan' && (
                            <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">{pollWarn}</p>
                        )}
                        {isErrorPhase && error && (
                            <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-800">{error}</p>
                        )}
                        {phase === 'scan' && (
                            <button onClick={() => { renewals.current = 0; issue(); }} className="flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"><RefreshCw className="w-3.5 h-3.5" /> Generar un código nuevo</button>
                        )}
                        {(phase === 'expired' || isErrorPhase) && (
                            <button onClick={() => { renewals.current = 0; issue(); }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700"><RefreshCw className="w-4 h-4" /> Generar un código nuevo</button>
                        )}
                        <p className="text-center text-xs text-gray-500">No necesitas configurar un asistente para conectar tu WhatsApp. La sesión se mantiene en el servidor aunque cierres esta ventana.</p>
                    </div>
                )}
            </div>
        </div>
    );
}
