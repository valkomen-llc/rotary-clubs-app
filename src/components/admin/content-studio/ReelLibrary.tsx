/**
 * Biblioteca de Reels — Estudio de Contenido IA (v4.669)
 * ======================================================
 *
 * Inventario de todos los Reels generados, con su ficha completa.
 *
 * Por qué existe: el Reel SÍ se guardaba —`autoSaveToLibrary` crea su fila en
 * `Media` desde v4.663—, pero la pestaña «Biblioteca» sólo pintaba las
 * publicaciones sociales y, colapsada al fondo, la videoteca del Creador de
 * Video ANTERIOR (`VideoProject`). Ningún Reel aparecía por ninguna parte. El
 * fallo no era del guardado sino de que nadie los leía.
 *
 * De dónde salen los datos: la fila de `Media` es el ARCHIVO —nombre, url,
 * peso— y es lo que consumen los demás módulos. La FICHA —motor, escenas,
 * copies, locución, prompts, créditos— vive en `ReelProject` y sus tablas
 * hijas, que es lo que lee esta pantalla. No se duplica en `Media`: duplicarla
 * obligaría a mantener dos verdades y a tocar el modelo de Prisma.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Film, Search, Download, Copy as CopyIcon, Pencil, Trash2, X, Loader2,
    CheckCircle2, AlertTriangle, Clock, Coins, Music, Mic, Image as ImageIcon,
    Share2, Save, Ban, RotateCcw, RefreshCw, Check, Send, Sparkles, Eye
} from 'lucide-react';
import { toast } from 'sonner';
import type { Reel, ReelOutro, RemountOutcome } from '../../../lib/reelSpec';
import { leerJson, describirNoJson } from '@/lib/leerJson';
import { isTerminal, formatEta, outroChangeMessage } from '../../../lib/reelSpec';
import ReelNarrationPanel from './ReelNarrationPanel';
import { useAuth } from '../../../hooks/useAuth';
import { useClub } from '../../../contexts/ClubContext';
import { isContentSubmissionsAllowedSite } from '../../../lib/submissionInbox';

/**
 * La respuesta de una vía que MONTA, leída sin `.json()` a ciegas.
 *
 * ⚠️ UNA RESPUESTA QUE NO ES JSON REVIENTA EL PARSEO Y EL ERROR NO NOMBRA
 * NINGUNA CAPA (regla de v4.946, incumplida acá). El montaje corre dentro de
 * esta misma petición: cuando la invocación se acaba mientras codifica, lo que
 * llega es la página de error de la plataforma en texto plano, y `r.json()` lo
 * convierte en «Unexpected token 'A', "A server e"... is not valid JSON» — que
 * es literalmente lo que vio el usuario y no dice nada de nada.
 *
 * ⚠️ Y UN MONTAJE INTERRUMPIDO NO ES UN MONTAJE PERDIDO. El Reel queda marcado
 * como montando y el barrido de cada minuto lo retoma solo, así que lo honesto
 * es decir que sigue en curso: quien lea «no se pudo montar» vuelve a pulsar y
 * lanza un segundo montaje del mismo Reel.
 */
const leerRespuestaDeMontaje = async (r: Response): Promise<Reel> => {
    const { data, crudo, esJson } = await leerJson<Reel & { error?: string }>(r);
    if (!esJson) {
        throw new Error(
            `${describirNoJson(r, crudo)} El montaje puede seguir en curso: la ficha se actualiza sola cuando termine.`
        );
    }
    if (!r.ok || !data) throw new Error(data?.error || 'La operación no se pudo completar.');
    return data;
};

/**
 * El SEGUNDO PASO del remontaje con outro (v4.1246).
 *
 * Sin una base al día, el servidor monta primero el Reel sin outro —lo que
 * entra en el tiempo de la función— y contesta `next: 'outro'`. Acá se pide
 * en seguida el segundo paso, que pega el outro encima de esa base: para
 * quien pulsa es UN gesto. Una sola vez: si el segundo paso vuelve a pedir
 * otro, se dice en vez de entrar en un bucle.
 */
const pegarOutroSiFalta = async (
    reelId: string,
    data: Reel,
    onChanged: (r: Reel) => void,
    setBusy: (s: string | null) => void
): Promise<Reel> => {
    const r0 = (data as { remount?: RemountOutcome } | null)?.remount;
    if (r0?.next !== 'outro') return data;
    toast.info(r0.reason);
    setBusy('Pegando el outro sobre el video…');
    const r = await fetch(`${API}/content-studio/reels/${reelId}/render`, {
        method: 'POST', headers: authHeaders(), body: JSON.stringify({})
    });
    const segundo = await leerRespuestaDeMontaje(r);
    onChanged(segundo);
    return segundo;
};

/**
 * ⚠️ LO QUE SE DICE AL TERMINAR SALE DEL DESENLACE DEL SERVIDOR (v4.1050).
 *
 * Volver a montar responde 200 con el proyecto también cuando el montaje
 * terminó en `error`, cuando faltan escenas y cuando otro proceso tenía el
 * candado. Hasta v4.1049 la pantalla cantaba «Montaje relanzado con las
 * escenas existentes» en verde en los cuatro casos, y por eso el reporte llegó
 * con el toast verde, el reproductor en 20,0 s y Publicar bloqueado a la vez.
 *
 * El motivo CONCRETO —qué descarga falló, qué tiempo se agotó, qué escena
 * falta— lo escribió el servidor y hasta acá no llegaba a ninguna pantalla:
 * quien lo estaba viviendo tenía que reproducir el fallo a ciegas.
 *
 * Es ADITIVO: sin `remount` en la respuesta se usa el mensaje de siempre.
 */
const decirDesenlace = (data: unknown, exito: string) => {
    const r = (data as { remount?: RemountOutcome } | null)?.remount;
    if (!r) { toast.success(exito); return; }
    if (r.ok) { toast.success(r.reason || exito); return; }
    // `en_curso` no es un fallo: el montaje se está resolviendo solo y decirlo
    // en rojo mandaría a diagnosticar algo que no está roto.
    if (r.state === 'en_curso') toast.info(r.reason);
    else toast.error(r.reason, { duration: 10000 });
};
import { SavedOutroList, useSavedOutros, preselectOutro } from './SavedOutroPicker';
import MediaPicker from './MediaPicker';
import { uploadMediaFiles, VIDEO_ACCEPT } from '../../../lib/mediaUpload';
import ReelUsagePanel from './ReelUsagePanel';
import ScenePeopleCheck from './ScenePeopleCheck';
import SceneBrandCheck from './SceneBrandCheck';
import SceneLifeCheck from './SceneLifeCheck';

const API = import.meta.env.VITE_API_URL || '/api';
const getStoredToken = () => (typeof window !== 'undefined' ? localStorage.getItem('rotary_token') : null);
const authHeaders = (): Record<string, string> => ({
    'Authorization': `Bearer ${getStoredToken() || ''}`,
    'Content-Type': 'application/json'
});

const fmtBytes = (b: number | null) => {
    if (!b) return '—';
    const mb = b / (1024 * 1024);
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(b / 1024)} KB`;
};

const fmtDate = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const fmtMs = (ms: number | null) => {
    if (!ms) return '—';
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

// Un Reel `needs_review` está en la Biblioteca a propósito desde v4.669: la
// Biblioteca es el inventario de lo generado, no la lista de lo aprobado. Y
// desde v4.670 también están los que se están generando. El estado se ve
// siempre, para que nadie publique sin saber qué tiene delante.
const StatusChip: React.FC<{ reel: Reel }> = ({ reel }) => {
    // «Revisión de fotografías» ESPERA a una persona (v4.1416): sin spinner,
    // en ámbar y diciendo qué falta. Con el spinner parecía trabado en el 26 %.
    if (reel.status === 'reviewing_images') {
        return (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-200">
                <Eye className="w-3 h-3" />
                Esperando tu revisión de las fotos
            </span>
        );
    }
    const running = !isTerminal(reel.status);
    const tone = running ? 'bg-sky-50 text-sky-700 border-sky-200'
        : reel.status === 'ready' ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : reel.status === 'error' ? 'bg-red-50 text-red-700 border-red-200'
                : reel.status === 'cancelled' ? 'bg-gray-100 text-gray-600 border-gray-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200';
    const Icon = running ? Loader2
        : reel.status === 'ready' ? CheckCircle2
            : reel.status === 'cancelled' ? Ban : AlertTriangle;
    return (
        <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${tone}`}>
            <Icon className={`w-3 h-3 ${running ? 'animate-spin' : ''}`} />
            {reel.statusLabel}
        </span>
    );
};

// Barra de avance de un Reel en curso. Sólo se pinta mientras se está
// generando: en un Reel terminado una barra al 100 % no informa de nada.
const ProgressBar: React.FC<{ reel: Reel }> = ({ reel }) => {
    if (isTerminal(reel.status)) return null;
    if (reel.status === 'reviewing_images') {
        return (
            <p className="text-[10px] text-amber-800 leading-relaxed">
                Las fotos ya se procesaron. El video no avanza hasta que las revises y apruebes: los créditos de video se gastan después.
            </p>
        );
    }
    const pct = Math.round((reel.progress || 0) * 100);
    const eta = formatEta(reel.etaSec);
    return (
        <div className="space-y-1">
            <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-[width] duration-700 ease-out"
                    style={{ width: `${Math.max(3, pct)}%` }}
                />
            </div>
            <div className="flex items-center justify-between text-[10px] text-gray-500">
                <span className="font-bold tabular-nums">{pct}%</span>
                {/* «aprox.» no es un adorno: la cola del proveedor no la
                    controlamos y prometer un minuto exacto sería inventarlo. */}
                {eta && <span>aprox. {eta}</span>}
            </div>
        </div>
    );
};


// ─── Outro (v4.1032) ───────────────────────────────────────────────────────
//
// Un clip ya renderizado que cierra el Reel después de la última escena.
// Vive en `config.outro` del proyecto y sólo toca el MONTAJE: activarlo,
// cambiarlo o quitarlo relanza la composición con las escenas que ya existen
// — ninguna se regenera y no se gasta un crédito de image-to-video. La
// pantalla lo dice junto al botón que monta.
//
// Las dos vías de siempre para un archivo (v4.700): elegir de la Biblioteca
// Multimedia o subir uno nuevo, que entra a la Biblioteca por
// `uploadMediaFiles` —el mismo camino que toda subida del sitio— y queda como
// asset reutilizable del sitio. Duración, medidas y relación de aspecto llegan
// MEDIDAS del servidor; acá se pintan.
//
// ── El audio se vuelve a montar sin regenerar nada (v4.1034) ──
//
// El archivo final NO se rehace solo cuando cambia el compositor: un Reel
// montado antes conserva su música corta hasta que alguien vuelva a montar.
// Dos gestos, los dos sobre las escenas que ya existen: volver a montar
// (`/render`: la música da la vuelta o se recorta a la duración real, con su
// fundido al final) y regenerar la banda sonora (`/music` con `regenerate`,
// que pide la pista para la línea de tiempo real y monta). Ninguno toca una
// escena ni gasta un crédito de image-to-video. Vive en el ámbito del módulo
// (v4.971).
const AudioSection: React.FC<{
    reel: Reel;
    onChanged: (r: Reel) => void;
}> = ({ reel, onChanged }) => {
    const [busy, setBusy] = useState<string | null>(null);
    const quieto = isTerminal(reel.status);
    const puedeMontar = quieto && reel.status !== 'cancelled' && (reel.scenesPending ?? 0) === 0 && Boolean(reel.videoUrl);
    if (!puedeMontar) return null;

    const llamar = async (path: string, body: Record<string, unknown>, label: string, okMsg: string) => {
        setBusy(label);
        try {
            const r = await fetch(`${API}/content-studio/reels/${reel.id}/${path}`, {
                method: 'POST', headers: authHeaders(), body: JSON.stringify(body)
            });
            const data = await r.json();
            if (!r.ok) throw new Error(data.error || 'No se pudo relanzar');
            onChanged(data);
            decirDesenlace(data, okMsg);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo relanzar');
        } finally {
            setBusy(null);
        }
    };
    const puedeRegenerarMusica = Boolean(reel.musicStyle) && reel.musicStyle !== 'none';
    const dur = reel.durationSec ? `${reel.durationSec.toFixed(1)} s` : 'la duración real';

    return (
        <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
            <div>
                <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Instrumental y mezcla</div>
                <p className="text-[11px] text-gray-600 mt-1">
                    La música se pide para {dur}, que es lo que duran las escenas y el cierre: una pista corta da la vuelta y una larga se recorta, con fundido al final.
                    Ninguna de estas acciones regenera escenas ni consume créditos de video — sólo se vuelve a montar.
                </p>
                {/* ⚠️ LA VOZ Y EL INSTRUMENTAL SON DOS ACCIONES SEPARADAS (v4.1058).
                    Con un solo botón de «audio» no había forma de cambiar la voz sin
                    tocar la música ni al revés, que es literalmente lo que se pidió. */}
                <p className="text-[10px] text-gray-400 mt-1">La voz en off se cambia en su propio panel, justo debajo.</p>
            </div>
            <div className="flex flex-wrap gap-2">
                <button
                    onClick={() => llamar('render', {}, 'montar', 'Montaje relanzado con las escenas existentes: el audio se sincroniza con la duración real.')}
                    disabled={Boolean(busy)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-700 disabled:opacity-50"
                >
                    {busy === 'montar' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    Volver a montar el audio
                </button>
                {puedeRegenerarMusica && (
                    <button
                        onClick={() => llamar('music', { regenerate: true }, 'musica', 'Banda sonora pedida para la duración real del Reel. El montaje se relanza cuando la pista esté lista.')}
                        disabled={Boolean(busy)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold hover:bg-emerald-100 disabled:opacity-50"
                    >
                        {busy === 'musica' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Music className="w-3.5 h-3.5" />}
                        Regenerar instrumental ({reel.musicStyleLabel || reel.musicStyle})
                    </button>
                )}
            </div>
        </div>
    );
};

// Vive en el ámbito del módulo: declarado dentro de `ReelDetail` sería un
// tipo nuevo en cada render y React desmontaría el árbol a cada pulsación
// (v4.971).
/**
 * El selector del outro de un Reel (v4.1040).
 *
 * La vía PRINCIPAL son los outros del Generador: la Biblioteca de Reels es
 * donde el equipo administra el contenido producido con IA, y el cierre que
 * quiere enganchar es uno de los que ya generó. Las otras dos vías —un video
 * de la Biblioteca Multimedia y subir un archivo— se conservan enteras: toda
 * casilla de este tipo ofrece las dos (regla de v4.700).
 *
 * Vive en el ÁMBITO DEL MÓDULO: declarado dentro de `OutroSection` sería un
 * tipo nuevo en cada render y React lo desmontaría a cada pulsación (v4.971).
 */
const ReelOutroPicker: React.FC<{
    currentOutroId: string | null;
    onUse: (outroId: string) => void;
    onFromLibrary: () => void;
    onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
    uploading: boolean;
    busy: boolean;
    onClose: () => void;
}> = ({ currentOutroId, onUse, onFromLibrary, onUpload, uploading, busy, onClose }) => {
    const { outros, loading, error, defaultOutroId } = useSavedOutros(API, getStoredToken);
    const [selectedId, setSelectedId] = useState<string | null>(currentOutroId);

    useEffect(() => {
        setSelectedId(prev => preselectOutro(outros, prev, defaultOutroId));
    }, [outros, defaultOutroId]);

    const defaultOutro = useMemo(() => {
        return outros.find(o => o.id === defaultOutroId || o.isDefault) || null;
    }, [outros, defaultOutroId]);

    return (
        <div className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={busy ? undefined : onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[88vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="px-5 py-4 border-b border-gray-100 flex items-start justify-between gap-3">
                    <div>
                        <h3 className="font-bold text-gray-800 flex items-center gap-2">
                            <Film className="w-5 h-5 text-rotary-blue" /> Elegir <span data-no-translate>outro</span>
                        </h3>
                        <p className="text-[11px] text-gray-500 mt-0.5">
                            Se engancha después de la última escena. Cambiarlo sólo vuelve a montar: no regenera escenas ni gasta créditos de video.
                        </p>
                    </div>
                    <button onClick={onClose} disabled={busy} className="p-2 rounded-full hover:bg-gray-100 text-gray-400 disabled:opacity-50"><X className="w-5 h-5" /></button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                    {defaultOutro && (
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <span className="text-[10px] font-black text-amber-800 uppercase tracking-wider flex items-center gap-1">
                                    <Sparkles className="w-3 h-3 text-amber-600" /> Outro predeterminado del sitio
                                </span>
                                <p className="text-xs font-bold text-gray-800 truncate">{defaultOutro.title}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => onUse(defaultOutro.id)}
                                disabled={busy}
                                className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-500 text-white text-[11px] font-extrabold hover:bg-amber-600 shadow-sm"
                            >
                                Usar este
                            </button>
                        </div>
                    )}
                    <div className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest">
                        <span data-no-translate>Outros</span> generados en la plataforma
                    </div>
                    <SavedOutroList
                        outros={outros}
                        loading={loading}
                        error={error}
                        selectedId={selectedId}
                        currentId={currentOutroId}
                        onSelect={setSelectedId}
                    />
                </div>

                <div className="px-5 py-4 border-t border-gray-100 space-y-2">
                    <button
                        type="button"
                        onClick={() => selectedId && onUse(selectedId)}
                        disabled={!selectedId || busy}
                        className="w-full px-4 py-2.5 rounded-xl bg-rotary-blue text-white text-sm font-extrabold hover:bg-rotary-navy disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                        Usar este <span data-no-translate>outro</span>
                    </button>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            onClick={onFromLibrary}
                            disabled={busy}
                            className="flex-1 px-3 py-2 rounded-lg bg-gray-100 text-gray-700 text-[11px] font-bold hover:bg-gray-200 disabled:opacity-50"
                        >
                            Elegir un video de la Biblioteca Multimedia
                        </button>
                        <label className={`flex-1 text-center px-3 py-2 rounded-lg bg-gray-100 text-gray-700 text-[11px] font-bold hover:bg-gray-200 cursor-pointer ${(uploading || busy) ? 'opacity-50 pointer-events-none' : ''}`}>
                            {uploading ? 'Subiendo…' : 'Subir un video'}
                            <input type="file" accept={VIDEO_ACCEPT} className="hidden" onChange={onUpload} disabled={uploading || busy} />
                        </label>
                    </div>
                </div>
            </div>
        </div>
    );
};

/**
 * ¿Se le puede tocar el outro a este Reel? UN solo punto de decisión (v4.1041).
 *
 * Lo preguntan la sección del outro y el atajo de la columna de acciones.
 * Escrito dos veces, uno de los dos ofrecería el control sobre un Reel que
 * todavía se está moviendo y el servidor rechazaría — es la lección de la
 * casilla de distritos (v4.748) y del selector de pools (v4.877).
 */
const puedeTocarOutro = (reel: Reel): boolean => isTerminal(reel.status);

const OutroSection: React.FC<{
    reel: Reel;
    onChanged: (r: Reel) => void;
    /** El selector se puede abrir desde FUERA —el atajo de la columna de
     *  acciones— sin que exista un segundo camino: es el mismo estado y el
     *  mismo `ReelOutroPicker`. Aditivo: sin estas dos props la sección se
     *  comporta exactamente como antes. */
    chooserOpen?: boolean;
    onChooserOpenChange?: (open: boolean) => void;
    defaultOutro?: { id: string; title: string; durationSec?: number | null } | null;
}> = ({ reel, onChanged, chooserOpen: chooserOpenProp, onChooserOpenChange, defaultOutro }) => {
    const outro: ReelOutro | null = reel.outro || null;
    const options = reel.outroOptions;
    const [pickerOpen, setPickerOpen] = useState(false);
    const [chooserLocal, setChooserLocal] = useState(false);
    const controlado = typeof chooserOpenProp === 'boolean' && typeof onChooserOpenChange === 'function';
    const chooserOpen = controlado ? chooserOpenProp! : chooserLocal;
    const setChooserOpen = controlado ? onChooserOpenChange! : setChooserLocal;
    const [busy, setBusy] = useState<string | null>(null);
    const [uploading, setUploading] = useState(false);
    const quieto = puedeTocarOutro(reel);
    const puedeMontar = quieto && reel.status !== 'cancelled' && (reel.scenesPending ?? 0) === 0;

    /**
     * Guardar el outro es TAMBIÉN montar (v4.1047): el servidor deja el
     * archivo publicable al día en el mismo gesto, así que esto puede tardar
     * lo que tarde una codificación. Mientras corre se dice qué está pasando
     * —«Integrando el outro al video…»— y no «Guardando», que haría pensar que
     * se colgó. Sólo se anuncia el montaje cuando hay master que rehacer: en
     * un Reel sin montar, guardar es guardar.
     */
    const guardar = async (body: Record<string, unknown>, label = 'Outro guardado') => {
        const montando = Boolean(reel.videoUrl);
        // El veredicto de ANTES, para poder decir qué CAMBIÓ y no qué se pidió.
        const antes = reel.outroSync;
        setBusy(montando ? 'Integrando el outro al video…' : label);
        try {
            const r = await fetch(`${API}/content-studio/reels/${reel.id}/outro`, {
                method: 'PUT', headers: authHeaders(), body: JSON.stringify(body)
            });
            const primero = await leerRespuestaDeMontaje(r);
            onChanged(primero);
            const data = montando ? await pegarOutroSiFalta(reel.id, primero, onChanged, setBusy) : primero;
            // Lo que se dice al terminar sale del veredicto del servidor, no
            // de lo que se pidió: si el montaje no se pudo hacer, prometer
            // «outro integrado» sería falso y se publicaría creyendo que sí.
            // Con montaje de por medio manda el DESENLACE: dice por qué no
            // cambió el archivo —una descarga, el tiempo, una escena que
            // falta—, mientras que `outroSync.reason` sólo dice que no
            // coincide. Sin montaje, guardar es guardar.
            if (!montando) toast.success(label);
            else decirDesenlace(data, outroChangeMessage(antes, data?.outroSync, label));
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar el outro');
        } finally {
            setBusy(null);
        }
    };

    // La vía principal: un outro del Generador. El id se resuelve en el
    // SERVIDOR y acotado al sitio — la pantalla manda el id, nunca la URL.
    const usarOutro = async (outroId: string) => {
        setChooserOpen(false);
        await guardar({ outroId, enabled: true }, 'Outro asociado al Reel');
    };

    const quitar = async () => {
        if (!confirm('El outro se quita de este Reel. El archivo sigue en la Biblioteca Multimedia y se puede volver a elegir.')) return;
        // Si el archivo no lo llevaba —porque estaba apagado— decir que se
        // quitó «del video montado» sería afirmar un montaje que no ocurrió.
        const llevaba = Boolean(reel.outroSync?.inMaster);
        setBusy(reel.videoUrl ? 'Quitando el outro del video…' : 'quitar');
        try {
            const r = await fetch(`${API}/content-studio/reels/${reel.id}/outro`, { method: 'DELETE', headers: authHeaders() });
            const data = await leerRespuestaDeMontaje(r);
            onChanged(data);
            // Quitar también vuelve a montar: el archivo publicable deja de
            // llevar el cierre en el mismo gesto.
            decirDesenlace(data, llevaba ? 'Outro quitado del Reel y del video montado.' : 'Outro quitado del Reel.');
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo quitar el outro');
        } finally {
            setBusy(null);
        }
    };

    const subir = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        // Se limpia tras cada elección: volver a elegir el MISMO archivo no
        // dispara `change` (v4.784).
        e.target.value = '';
        if (!file) return;
        setUploading(true);
        try {
            const { uploaded, failed } = await uploadMediaFiles([file], { clubId: reel.clubId });
            if (failed.length || !uploaded[0]) throw new Error(failed[0]?.reason || 'No se pudo subir el video');
            const m = uploaded[0];
            if (m.type !== 'video') throw new Error('El outro tiene que ser un video.');
            await guardar({ mediaId: m.id, url: m.url, title: m.filename, enabled: true }, 'Outro subido a la Biblioteca y asociado al Reel');
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo subir el video');
        } finally {
            setUploading(false);
        }
    };

    const montar = async () => {
        setBusy('montar');
        try {
            const r = await fetch(`${API}/content-studio/reels/${reel.id}/render`, {
                method: 'POST', headers: authHeaders(), body: JSON.stringify({})
            });
            const primero = await leerRespuestaDeMontaje(r);
            onChanged(primero);
            const data = await pegarOutroSiFalta(reel.id, primero, onChanged, setBusy);
            decirDesenlace(data, 'Montaje relanzado con las escenas existentes. No se regenera ninguna.');
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo relanzar el montaje');
        } finally {
            setBusy(null);
        }
    };

    const transitions = options?.transitions || [];
    const secOpts = [0.4, 0.6, 0.8];
    // ⚠️ EL VEREDICTO LO DA EL SERVIDOR (v4.1047). Acá se comparaba la URL del
    // outro contra la del spec a mano, y ese mismo criterio hacía falta en la
    // publicación: con dos copias, una diría «al día» mientras la otra manda a
    // Meta el montaje anterior. `outroSync` es el único punto que lo decide y
    // lo consumen la ficha, el botón de publicar y el propio montaje.
    const desincronizado = Boolean(reel.outroSync?.stale);

    // Lo que está pasando AHORA, para decirlo en pantalla. Un botón apagado sin
    // explicación durante una codificación de un minuto se lee como que el
    // módulo se colgó.
    const enCurso = busy && busy.endsWith('…') ? busy : null;

    // ⚠️ UN OUTRO APAGADO SE VEÍA IGUAL QUE UNO ACTIVO (v4.1048). La tarjeta
    // pinta el archivo, su duración, su transición y su audio sin mirar
    // `enabled`, así que un outro guardado y desactivado se lee como un outro
    // puesto — y como las dos huellas son «sin-outro», el veredicto es «al
    // día», no hay banda de desincronización y publicar se permite. Todo
    // correcto y todo mudo: es el reporte de «lo activé y el video sigue en
    // 20 s». El estado lo resuelve el servidor; acá sólo se pinta.
    const apagado = Boolean(reel.outroSync?.disabled);
    const enElVideo = Boolean(reel.outroSync?.inMaster);

    return (
        <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                    <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500" data-no-translate>Outro</div>
                    <p className="text-[11px] text-gray-500">
                        Clip de cierre después de la última escena, con transición suave. Cambiarlo sólo vuelve a montar: no regenera escenas ni gasta créditos de video.
                    </p>
                </div>
                {outro && (
                    <label className="flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={outro.enabled}
                            disabled={!quieto || Boolean(busy)}
                            onChange={e => guardar({ enabled: e.target.checked }, e.target.checked ? 'Outro activado' : 'Outro desactivado')}
                            className="rounded"
                        />
                        Activar outro
                    </label>
                )}
            </div>

            {!quieto && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    El Reel está en proceso. El outro se puede cambiar cuando termine.
                </p>
            )}

            {outro ? (
                <div className={`grid sm:grid-cols-[120px_1fr] gap-3 ${apagado ? 'opacity-60' : ''}`}>
                    <video
                        src={outro.url}
                        poster={outro.posterUrl || undefined}
                        controls
                        muted
                        className="w-full rounded-xl bg-black aspect-[9/16] object-contain"
                    />
                    <div className="space-y-2 min-w-0">
                        {outro.title && <p className="text-sm font-bold text-gray-800 truncate">{outro.title}</p>}
                        <dl className="grid grid-cols-3 gap-2 text-[11px]">
                            <div>
                                <dt className="text-gray-400 font-bold uppercase tracking-wide text-[9px]">Duración</dt>
                                <dd className="text-gray-800 font-semibold" data-no-translate>{outro.durationSec != null ? `${outro.durationSec.toFixed(1)} s` : '—'}</dd>
                            </div>
                            <div>
                                <dt className="text-gray-400 font-bold uppercase tracking-wide text-[9px]">Resolución</dt>
                                <dd className="text-gray-800 font-semibold" data-no-translate>{outro.width && outro.height ? `${outro.width} × ${outro.height}` : '—'}</dd>
                            </div>
                            <div>
                                <dt className="text-gray-400 font-bold uppercase tracking-wide text-[9px]">Relación de aspecto</dt>
                                <dd className="text-gray-800 font-semibold" data-no-translate>{outro.aspectRatio || '—'}</dd>
                            </div>
                        </dl>
                        {outro.aspectRatio && reel.format === '9:16' && outro.aspectRatio !== '9:16' && (
                            <p className="text-[11px] text-gray-500">
                                El outro no es 9:16: el montaje lo escala y lo recorta al centro para llenar el cuadro, sin bandas negras.
                            </p>
                        )}
                        {outro.problems.length > 0 && (
                            <p className="text-[11px] text-red-600">{outro.problems.join(' ')}</p>
                        )}

                        <div className="flex flex-wrap gap-2 items-center">
                            <label className="text-[11px] text-gray-600 flex items-center gap-1.5">
                                Transición
                                <select
                                    value={outro.transitionType}
                                    disabled={!quieto || Boolean(busy)}
                                    onChange={e => guardar({ transitionType: e.target.value }, 'Transición guardada')}
                                    className="text-[11px] border border-gray-200 rounded-lg px-2 py-1"
                                >
                                    {transitions.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                                </select>
                            </label>
                            {outro.transitionType !== 'cut' && (
                                <label className="text-[11px] text-gray-600 flex items-center gap-1.5">
                                    Duración
                                    <select
                                        value={String(secOpts.includes(outro.transitionSec) ? outro.transitionSec : outro.transitionSec)}
                                        disabled={!quieto || Boolean(busy)}
                                        onChange={e => guardar({ transitionSec: Number(e.target.value) }, 'Transición guardada')}
                                        className="text-[11px] border border-gray-200 rounded-lg px-2 py-1"
                                    >
                                        {(secOpts.includes(outro.transitionSec) ? secOpts : [...secOpts, outro.transitionSec]).sort((a, b) => a - b).map(v => (
                                            <option key={v} value={String(v)}>{v.toFixed(1)} s</option>
                                        ))}
                                    </select>
                                </label>
                            )}
                            {outro.hasAudio === true && (
                                <label className="text-[11px] text-gray-600 flex items-center gap-1.5 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={outro.audioEnabled}
                                        disabled={!quieto || Boolean(busy)}
                                        onChange={e => guardar({ audioEnabled: e.target.checked }, e.target.checked ? 'El outro sonará con su propio audio' : 'El outro irá mudo; la música del Reel sigue debajo')}
                                        className="rounded"
                                    />
                                    Usar el audio del outro
                                </label>
                            )}
                            {outro.hasAudio === false && (
                                <span className="text-[11px] text-gray-400">Sin audio propio: la música del Reel continúa y cierra con fundido.</span>
                            )}
                        </div>

                        <div className="flex flex-wrap gap-2">
                            <button
                                onClick={() => setChooserOpen(true)}
                                disabled={!quieto || Boolean(busy)}
                                className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-[11px] font-bold hover:bg-gray-200 disabled:opacity-50"
                            >
                                Cambiar <span data-no-translate>outro</span>
                            </button>
                            <button
                                onClick={quitar}
                                disabled={!quieto || Boolean(busy)}
                                className="px-3 py-1.5 rounded-lg bg-red-50 text-red-600 text-[11px] font-bold hover:bg-red-100 disabled:opacity-50"
                            >
                                Quitar
                            </button>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="flex flex-wrap items-center gap-2">
                    {defaultOutro ? (
                        <>
                            <button
                                onClick={() => usarOutro(defaultOutro.id)}
                                disabled={!quieto || Boolean(busy)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-white text-[11px] font-extrabold hover:bg-amber-600 disabled:opacity-50 shadow-sm transition-all"
                            >
                                <Sparkles className="w-3.5 h-3.5" /> Agregar outro predeterminado ({defaultOutro.title})
                            </button>
                            <button
                                onClick={() => setChooserOpen(true)}
                                disabled={!quieto || Boolean(busy)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-[11px] font-bold hover:bg-gray-200 disabled:opacity-50"
                            >
                                <Film className="w-3.5 h-3.5" /> Elegir otro <span data-no-translate>outro</span>…
                            </button>
                        </>
                    ) : (
                        <button
                            onClick={() => setChooserOpen(true)}
                            disabled={!quieto || Boolean(busy)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-900 text-white text-[11px] font-bold hover:bg-gray-800 disabled:opacity-50"
                        >
                            <Film className="w-3.5 h-3.5" /> Agregar <span data-no-translate>outro</span>
                        </button>
                    )}
                </div>
            )}

            {enCurso && (
                <div className="flex items-center gap-2 rounded-xl bg-indigo-50 border border-indigo-200 px-3 py-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 shrink-0" />
                    <p className="text-[11px] font-bold text-indigo-800">
                        {enCurso} Publicar queda bloqueado hasta que el archivo esté al día. No se regenera ninguna escena.
                    </p>
                </div>
            )}

            {/* ⚠️ EL ESTADO QUE FALTABA: el outro está puesto y APAGADO, así que
                el video no lo lleva y NO hay ninguna contradicción que avisar
                (`stale` es false y publicar se permite, correctamente). Sin
                esta banda, la ficha muestra un outro con su duración y su
                transición mientras el archivo sigue sin cierre — que es el
                reporte. Lleva su SALIDA: un aviso que sólo dice «no» es un
                callejón (v4.1008). */}
            {!enCurso && apagado && (
                <div className="flex items-center justify-between gap-3 flex-wrap rounded-xl bg-amber-50 border border-amber-200 px-3 py-2">
                    <p className="text-[11px] text-amber-800">
                        <strong className="font-bold">{reel.outroSync?.note || 'El outro está guardado pero DESACTIVADO, así que el video montado no lo lleva.'}</strong>{' '}
                        {reel.outroSync?.noteFix || 'Activá el outro para integrarlo al video.'}{' '}
                        Integrarlo vuelve a montar con las escenas que ya existen: no regenera ninguna ni consume créditos de video.
                    </p>
                    <button
                        onClick={() => guardar({ enabled: true }, 'Outro activado')}
                        disabled={!quieto || Boolean(busy)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-[11px] font-bold hover:bg-amber-700 disabled:opacity-50"
                    >
                        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Film className="w-3.5 h-3.5" />}
                        Activar <span data-no-translate>outro</span> e integrarlo al video
                    </button>
                </div>
            )}

            {/* Y cuando SÍ está en el archivo, se dice: es la pregunta que trae
                a alguien a esta sección —«¿el video lleva el cierre?»— y hasta
                acá había que deducirla de la duración. */}
            {!enCurso && !apagado && !desincronizado && enElVideo && (
                <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                    El video montado lleva este <span data-no-translate>outro</span>: es el archivo que se reproduce, se descarga y se publica.
                </p>
            )}

            {!enCurso && desincronizado && puedeMontar && (
                <div className="flex items-center justify-between gap-3 flex-wrap rounded-xl bg-indigo-50 border border-indigo-200 px-3 py-2">
                    <p className="text-[11px] text-indigo-800">
                        {reel.outroSync?.reason || 'El video final todavía no refleja este cambio.'}{' '}
                        No se puede publicar hasta volver a montar. El montaje usa las escenas que ya existen: no regenera ninguna ni consume créditos de video.
                    </p>
                    <button
                        onClick={montar}
                        disabled={Boolean(busy)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-700 disabled:opacity-50"
                    >
                        {busy === 'montar' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                        Volver a montar con el outro
                    </button>
                </div>
            )}

            {/* Desincronizado y sin poder montar ahora —quedan escenas
                pendientes, o el Reel está en curso—. Sin esto no se pinta
                NADA: el outro queda guardado, el video sin cierre y publicar
                bloqueado sin decir por qué, que es un callejón (v4.1008). */}
            {!enCurso && desincronizado && !puedeMontar && (
                <p className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2">
                    {reel.outroSync?.reason || 'El video final todavía no refleja este cambio.'}{' '}
                    {(reel.scenesPending ?? 0) > 0
                        ? 'Falta terminar las escenas pendientes; en cuanto estén, volvé a montar desde acá.'
                        : 'No se puede volver a montar en este estado. Publicar queda bloqueado hasta que el video lleve el cierre.'}
                </p>
            )}

            {chooserOpen && (
                <ReelOutroPicker
                    currentOutroId={outro?.outroId || null}
                    onUse={usarOutro}
                    onFromLibrary={() => { setChooserOpen(false); setPickerOpen(true); }}
                    onUpload={subir}
                    uploading={uploading}
                    busy={Boolean(busy)}
                    onClose={() => setChooserOpen(false)}
                />
            )}

            <MediaPicker
                isOpen={pickerOpen}
                onClose={() => setPickerOpen(false)}
                maxSelection={1}
                mediaType="video"
                onSelect={items => {
                    setPickerOpen(false);
                    const m = items[0];
                    if (!m) return;
                    void guardar({ mediaId: m.id, title: m.filename, enabled: true }, 'Outro asociado al Reel');
                }}
            />
        </div>
    );
};

// ─── Ficha ─────────────────────────────────────────────────────────────────

const ReelDetail: React.FC<{
    reel: Reel;
    onClose: () => void;
    onChanged: (r: Reel) => void;
    onDeleted: (id: string) => void;
    onDuplicate: (r: Reel) => void;
    /** Abre la Distribución multi-destino con este video ya cargado (v4.1040).
     *  No hay un segundo motor de publicación: es el de siempre. */
    onPublish?: (r: Reel) => void;
}> = ({ reel, onClose, onChanged, onDeleted, onDuplicate, onPublish }) => {
    const { user } = useAuth();
    const { club } = useClub();
    const canSeeSubmissions = useMemo(() => isContentSubmissionsAllowedSite({
        user,
        club,
        hostname: typeof window !== 'undefined' ? window.location.hostname : undefined,
    }), [user, club]);

    const [tab, setTab] = useState<'ficha' | 'escenas' | 'textos' | 'consumo'>('ficha');
    const [editing, setEditing] = useState(false);
    const [title, setTitle] = useState(reel.title);
    const [description, setDescription] = useState(reel.description || '');
    const [tags, setTags] = useState((reel.tags || []).join(', '));
    const [saving, setSaving] = useState(false);
    // El selector del outro lo abren DOS controles —el atajo de la columna de
    // acciones y el botón de la sección—, así que su estado vive acá: con uno
    // por control habría dos selectores y dos verdades sobre lo mismo.
    const [outroChooserOpen, setOutroChooserOpen] = useState(false);
    const [defaultOutro, setDefaultOutro] = useState<{ id: string; title: string; durationSec?: number | null } | null>(null);

    useEffect(() => {
        let active = true;
        (async () => {
            try {
                const token = getStoredToken();
                const r = await fetch(`${API}/content-studio/outros/default`, {
                    headers: {
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                        'Content-Type': 'application/json'
                    }
                });
                if (!r.ok) return;
                const data = await r.json();
                if (active && data?.outro) {
                    setDefaultOutro(data.outro);
                }
            } catch {
                // Silencioso: si no hay predeterminado o falla, sigue el flujo normal
            }
        })();
        return () => { active = false; };
    }, []);

    const save = async () => {
        setSaving(true);
        try {
            const r = await fetch(`${API}/content-studio/reels/${reel.id}`, {
                method: 'PATCH',
                headers: authHeaders(),
                body: JSON.stringify({
                    title,
                    description,
                    tags: tags.split(',').map(t => t.trim()).filter(Boolean)
                })
            });
            if (!r.ok) throw new Error((await r.json()).error || 'No se pudo guardar');
            onChanged(await r.json());
            setEditing(false);
            toast.success('Ficha actualizada');
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar');
        } finally {
            setSaving(false);
        }
    };

    // ── Regenerar UNA escena desde la ficha (v4.1031) ──
    // «Editar en el Estudio» aterriza acá, y hasta v4.1030 la pestaña de
    // escenas no ofrecía ninguna acción: el clip se miraba y nada más. Es el
    // MISMO endpoint que usan el Creador y la ficha de la solicitud; gasta
    // una generación y se dice antes. Sólo sobre un Reel que no esté en
    // curso y una escena terminal: el servidor vuelve a comprobarlo (409).
    const [regenerating, setRegenerating] = useState<string | null>(null);
    const regenerateScene = async (sc: { id: string; position: number; creditsEstimated?: number }) => {
        const costo = sc.creditsEstimated ? ` (${sc.creditsEstimated} créditos estimados, medidor propio)` : '';
        if (!window.confirm(`Se vuelve a generar SÓLO la escena ${sc.position + 1}. Gasta una generación de video${costo}. El clip actual se conserva en la Biblioteca y las demás escenas no se tocan. ¿Seguir?`)) return;
        setRegenerating(sc.id);
        try {
            const r = await fetch(`${API}/content-studio/reels/${reel.id}/scenes/${sc.id}/regenerate`, {
                method: 'POST', headers: authHeaders(), body: JSON.stringify({})
            });
            const data = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(data.error || 'No se pudo regenerar la escena');
            onChanged(data);
            toast.success(`Se regenera la escena ${sc.position + 1}. Las demás no se tocan.`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo regenerar la escena');
        } finally {
            setRegenerating(null);
        }
    };

    const remove = async () => {
        if (!window.confirm(`¿Quitar «${reel.title}» del Creador de Reels?\n\nEl archivo y su ficha en la Biblioteca multimedia se conservan: si ya se publicó, el enlace sigue funcionando.`)) return;
        try {
            const r = await fetch(`${API}/content-studio/reels/${reel.id}`, {
                method: 'DELETE', headers: authHeaders()
            });
            if (!r.ok) throw new Error('No se pudo eliminar');
            onDeleted(reel.id);
            toast.success('Reel eliminado del creador');
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo eliminar');
        }
    };

    const TABS = [
        { id: 'ficha' as const, label: 'Ficha' },
        { id: 'escenas' as const, label: `Escenas (${reel.scenes?.length || 0})` },
        { id: 'textos' as const, label: `Textos (${reel.copies?.length || 0})` },
        { id: 'consumo' as const, label: 'Consumo' }
    ];

    return (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
            <div
                className="bg-white rounded-3xl w-full max-w-5xl max-h-[92vh] overflow-hidden flex flex-col shadow-2xl"
                onClick={e => e.stopPropagation()}
            >
                <div className="p-5 border-b border-gray-100 flex items-start gap-4">
                    <div className="flex-1 min-w-0">
                        {editing ? (
                            <input
                                value={title}
                                onChange={e => setTitle(e.target.value)}
                                className="w-full text-lg font-black text-gray-900 border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                            />
                        ) : (
                            <h3 className="text-lg font-black text-gray-900 truncate">{reel.title}</h3>
                        )}
                        <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                            <StatusChip reel={reel} />
                            <span className="text-xs text-gray-500">{reel.formatLabel}</span>
                            <span className="text-xs text-gray-400">·</span>
                            <span className="text-xs text-gray-500">{fmtDate(reel.savedToLibraryAt || reel.createdAt)}</span>
                        </div>
                        {/* ⚠️ EL MOTIVO SE VE DONDE SE ESTÁ INTENTANDO ARREGLAR
                            (v4.1050). El listado pinta `statusDetail` desde
                            siempre y la FICHA no: quien abre el Reel para
                            volver a montarlo veía un badge rojo sin una sola
                            palabra de por qué, y el único sitio donde estaba
                            escrito qué falló —una descarga, el tiempo, una
                            escena— era una fila de la base. Sin recortar: el
                            motivo del compositor termina justo en la parte que
                            un `line-clamp` se come. */}
                        {(reel.status === 'error' || reel.status === 'incomplete') && reel.statusDetail && (
                            <p className="mt-1.5 text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                                {reel.statusDetail}
                            </p>
                        )}
                    </div>
                    <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100 shrink-0">
                        <X className="w-5 h-5 text-gray-500" />
                    </button>
                </div>

                <div className="px-5 pt-3 flex gap-1 border-b border-gray-100">
                    {TABS.map(t => (
                        <button
                            key={t.id}
                            onClick={() => setTab(t.id)}
                            className={`px-3 py-2 text-xs font-bold rounded-t-lg transition-colors ${
                                tab === t.id ? 'text-indigo-600 border-b-2 border-indigo-600' : 'text-gray-500 hover:text-gray-800'
                            }`}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>

                <div className="flex-1 overflow-y-auto p-5">
                    {tab === 'ficha' && (
                        <div className="grid md:grid-cols-[280px_1fr] gap-6">
                            <div>
                                {reel.videoUrl && (
                                    <video
                                        src={reel.videoUrl}
                                        poster={reel.posterUrl || undefined}
                                        controls
                                        className="w-full rounded-2xl bg-black aspect-[9/16] object-contain"
                                    />
                                )}
                                {/* Publicar va PRIMERO y a lo ancho: es lo que se hace
                                    con un Reel terminado. Sólo se ofrece con archivo
                                    montado — un botón que no lleva a ninguna parte es
                                    peor que ninguno (v4.650). */}
                                {onPublish && reel.videoUrl && (
                                    /* ⚠️ NO SE PUBLICA UN MASTER DESACTUALIZADO (v4.1047).
                                       El botón leía sólo `videoUrl`, así que con un outro
                                       recién enganchado mandaba a Facebook e Instagram el
                                       montaje anterior —el Reel sin su cierre—, y una
                                       publicación no se deshace desde acá. El veredicto es el
                                       MISMO que aplica el servidor al publicar (`outroSync`),
                                       así que la pantalla no puede prometer lo que la API va a
                                       rechazar. Se bloquea DICIENDO el motivo y la salida: un
                                       botón apagado sin explicación se lee como una avería. */
                                    <>
                                        <button
                                            onClick={() => onPublish(reel)}
                                            disabled={Boolean(reel.outroSync?.stale)}
                                            title={reel.outroSync?.stale ? reel.outroSync.reason || undefined : undefined}
                                            className="mt-3 w-full flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-rotary-blue text-white text-xs font-extrabold hover:bg-rotary-navy disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-rotary-blue"
                                        >
                                            <Send className="w-3.5 h-3.5" /> Publicar en redes sociales
                                        </button>
                                        {reel.outroSync?.stale && (
                                            <p className="mt-1.5 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                                                {reel.outroSync.reason} {reel.outroSync.fix}
                                            </p>
                                        )}
                                    </>
                                )}
                                {/* ── El outro, donde se busca qué hacerle al video (v4.1041) ──
                                    Se reportó como «no aparece la opción de agregar el
                                    outro» con el botón EN la captura: vivía al final de la
                                    otra columna, debajo de los metadatos y cortado por el
                                    borde del modal. Ésta es la columna de las acciones
                                    sobre el video, que es donde se miró. NO es un segundo
                                    camino: abre el MISMO selector de la sección de abajo,
                                    con su mismo estado (v4.1007, dos puertas y ninguna
                                    escondida). */}
                                {puedeTocarOutro(reel) && (
                                    reel.outro ? (
                                        <button
                                            onClick={() => setOutroChooserOpen(true)}
                                            className="mt-2 w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold hover:bg-gray-200"
                                        >
                                            <Film className="w-3.5 h-3.5" />
                                            Cambiar <span data-no-translate>outro</span>
                                        </button>
                                    ) : defaultOutro ? (
                                        <div className="mt-2 space-y-1.5">
                                            <button
                                                onClick={async () => {
                                                    const montando = Boolean(reel.videoUrl);
                                                    const antes = reel.outroSync;
                                                    try {
                                                        const r = await fetch(`${API}/content-studio/reels/${reel.id}/outro`, {
                                                            method: 'PUT',
                                                            headers: authHeaders(),
                                                            body: JSON.stringify({ outroId: defaultOutro.id, enabled: true })
                                                        });
                                                        const data = await leerRespuestaDeMontaje(r);
                                                        onChanged(data);
                                                        if (!montando) toast.success('Outro predeterminado asociado');
                                                        else decirDesenlace(data, outroChangeMessage(antes, data?.outroSync, 'Outro predeterminado asociado'));
                                                    } catch (e) {
                                                        toast.error(e instanceof Error ? e.message : 'No se pudo asociar el outro');
                                                    }
                                                }}
                                                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 text-white text-xs font-extrabold hover:bg-amber-600 shadow-sm transition-all"
                                            >
                                                <Sparkles className="w-3.5 h-3.5" />
                                                Agregar outro predeterminado
                                            </button>
                                            <button
                                                onClick={() => setOutroChooserOpen(true)}
                                                className="w-full flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-bold text-gray-500 hover:text-gray-800"
                                            >
                                                <Film className="w-3 h-3" /> Elegir otro <span data-no-translate>outro</span>…
                                            </button>
                                        </div>
                                    ) : (
                                        <button
                                            onClick={() => setOutroChooserOpen(true)}
                                            className="mt-2 w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold hover:bg-gray-200"
                                        >
                                            <Film className="w-3.5 h-3.5" />
                                            Agregar <span data-no-translate>outro</span>
                                        </button>
                                    )
                                )}
                                <div className="mt-2 flex gap-2">
                                    <a
                                        href={reel.videoUrl || '#'}
                                        download
                                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gray-900 text-white text-xs font-bold hover:bg-gray-800"
                                    >
                                        <Download className="w-3.5 h-3.5" /> Descargar
                                    </a>
                                    <button
                                        onClick={() => onDuplicate(reel)}
                                        title="Abre el creador con las mismas fotos y ajustes. No gasta créditos hasta que confirmes."
                                        className="px-3 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold hover:bg-gray-200"
                                    >
                                        <CopyIcon className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                        onClick={() => setEditing(e => !e)}
                                        className="px-3 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold hover:bg-gray-200"
                                    >
                                        <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                        onClick={remove}
                                        className="px-3 py-2 rounded-xl bg-red-50 text-red-600 text-xs font-bold hover:bg-red-100"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-4 min-w-0">
                                {editing && (
                                    <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
                                        <div>
                                            <label className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Descripción</label>
                                            <textarea
                                                value={description}
                                                onChange={e => setDescription(e.target.value)}
                                                rows={3}
                                                className="mt-1 w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                                                placeholder="Para qué se hizo, dónde se publicó…"
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Etiquetas (separadas por coma)</label>
                                            <input
                                                value={tags}
                                                onChange={e => setTags(e.target.value)}
                                                className="mt-1 w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                                                placeholder="feria, valledupar, 2027"
                                            />
                                        </div>
                                        <button
                                            onClick={save}
                                            disabled={saving}
                                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50"
                                        >
                                            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                            Guardar ficha
                                        </button>
                                    </div>
                                )}

                                {!editing && reel.description && (
                                    <p className="text-sm text-gray-600 leading-relaxed">{reel.description}</p>
                                )}
                                {/* ── De dónde salió (v4.1006) ──
                                    La trazabilidad del punto 21: un Reel que nació de una
                                    solicitud lo DICE, con su campaña y su artículo. Sin
                                    esto se ve igual que uno hecho a mano y no hay forma
                                    de saber qué material lo alimentó. */}
                                {!editing && reel.origin && (
                                    <div className="rounded-xl bg-fuchsia-50 border border-fuchsia-200 p-3 space-y-0.5">
                                        <p className="text-[10px] font-black text-fuchsia-700 uppercase tracking-wider">
                                            Generado desde Solicitud{reel.origin.versionNumber > 1 ? ` · v${reel.origin.versionNumber}` : ''}
                                        </p>
                                        {reel.origin.campaignName && (
                                            <p className="text-[11px] text-gray-700">Campaña: <b data-no-translate>{reel.origin.campaignName}</b></p>
                                        )}
                                        {(reel.origin.submissionTitle || reel.origin.club) && (
                                            <p className="text-[11px] text-gray-700">
                                                Solicitud: <span data-no-translate>{reel.origin.submissionTitle || '—'}</span>
                                                {reel.origin.club ? <> · <span data-no-translate>{reel.origin.club}</span></> : null}
                                            </p>
                                        )}
                                        {reel.origin.articleTitle && (
                                            <p className="text-[11px] text-gray-700">Artículo: <span data-no-translate>{reel.origin.articleTitle}</span></p>
                                        )}
                                        {canSeeSubmissions && (
                                            <a href={`/admin/rotary-en-accion?tab=solicitudes&abrir=${reel.origin.submissionId}`}
                                                className="inline-block mt-1 text-[11px] font-bold text-fuchsia-700 hover:underline">
                                                Ver la solicitud de origen
                                            </a>
                                        )}
                                    </div>
                                )}
                                {!editing && (reel.tags?.length || 0) > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                        {reel.tags!.map(t => (
                                            <span key={t} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">{t}</span>
                                        ))}
                                    </div>
                                )}

                                {/* ── Lo que se HACE va antes de lo que se CONSULTA (v4.1041) ──
                                    Audio y outro estaban DEBAJO de los dieciséis campos de
                                    metadatos, así que en una ventana de 1000 px el botón
                                    «Agregar outro» caía en y=992 — medido: fuera de la
                                    pantalla, con 97 px de desplazamiento por delante. El
                                    control existía y estaba cableado, y para quien lo
                                    buscaba no estaba (v4.1007). Los metadatos son
                                    referencia: se consultan, no se accionan. */}
                                <AudioSection reel={reel} onChanged={onChanged} />
                                {/* ⚠️ EL MISMO PANEL QUE EL CREADOR DE REELS (v4.1058).
                                    Regenerar la voz rehace la MEZCLA con las escenas que ya
                                    existen: ni una llamada al motor de video, ni un crédito
                                    de escena, y el outro se conserva. */}
                                <ReelNarrationPanel reel={reel} onChanged={onChanged} />
                                <OutroSection
                                    reel={reel}
                                    onChanged={onChanged}
                                    chooserOpen={outroChooserOpen}
                                    onChooserOpenChange={setOutroChooserOpen}
                                    defaultOutro={defaultOutro}
                                />

                                <dl className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                                    {[
                                        ['Identificador', reel.id],
                                        ['Creado por', reel.userEmail || '—'],
                                        ['Organización', reel.organizationName || '—'],
                                        ['Fecha de creación', fmtDate(reel.createdAt)],
                                        ['En Biblioteca desde', fmtDate(reel.savedToLibraryAt)],
                                        ['Motor de video', reel.engineLabel],
                                        ['Modelo', reel.engineModel || '—'],
                                        ['Montaje', reel.renderProviderLabel || '—'],
                                        ['Resolución', reel.width && reel.height ? `${reel.width} × ${reel.height}` : '—'],
                                        ['Relación de aspecto', reel.formatLabel],
                                        ['Duración', reel.durationSec ? `${reel.durationSec.toFixed(1)} s` : '—'],
                                        ['Peso', fmtBytes(reel.sizeBytes)],
                                        ['Tasa de bits', reel.bitrateKbps ? `${reel.bitrateKbps} kbps` : '—'],
                                        ['Audio', reel.hasAudio ? 'Sí' : 'No'],
                                        ['Música', reel.musicStyleLabel || (reel.musicUrl ? 'Sí' : 'No')],
                                        // ⚠️ CON QUÉ VOZ SE CREÓ, SIN ADIVINAR NADA. Un Reel
                                        // anterior a que esto se guardara dice que no quedó
                                        // registrada, en vez de inventarle un género y una
                                        // región (punto 11 del pedido).
                                        ['Voz en off', reel.narration
                                            ? [reel.narration.genderLabel, reel.narration.languageLabel,
                                               reel.narration.actualSec != null ? `${reel.narration.actualSec.toFixed(1)} s` : null]
                                                .filter(Boolean).join(' · ')
                                            : 'No registrada'],
                                        ['Créditos estimados', String(reel.creditsEstimated ?? 0)],
                                        ['Tiempo total', fmtMs(reel.processingMs)]
                                    ].map(([k, v]) => (
                                        <div key={k as string} className="min-w-0">
                                            <dt className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{k}</dt>
                                            <dd className="text-gray-800 font-medium truncate" title={String(v)}>{v}</dd>
                                        </div>
                                    ))}
                                </dl>

                                {/* Recursos que produjo la pieza. Son enlaces al archivo real,
                                    no una promesa: si no existe, no se pinta el botón. */}
                                <div className="flex flex-wrap gap-2 pt-1">
                                    {reel.musicUrl && (
                                        <a href={reel.musicUrl} target="_blank" rel="noreferrer"
                                           className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold hover:bg-emerald-100">
                                            <Music className="w-3.5 h-3.5" /> Banda sonora
                                        </a>
                                    )}
                                    {reel.narration?.audioUrl && (
                                        <a href={reel.narration.audioUrl} target="_blank" rel="noreferrer"
                                           className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-50 text-sky-700 text-[11px] font-bold hover:bg-sky-100">
                                            <Mic className="w-3.5 h-3.5" /> Locución
                                        </a>
                                    )}
                                    <a href={`${API}/content-studio/reels/${reel.id}/export?format=zip`}
                                       className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-[11px] font-bold hover:bg-gray-200">
                                        <Download className="w-3.5 h-3.5" /> Exportar textos
                                    </a>
                                </div>

                                {reel.notes?.length > 0 && (
                                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                                        <div className="text-[10px] font-bold uppercase tracking-wide text-amber-700 mb-1">Anotaciones del proceso</div>
                                        <ul className="text-[11px] text-amber-900 space-y-1 list-disc list-inside">
                                            {reel.notes.map((n, i) => <li key={i}>{n}</li>)}
                                        </ul>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* ── Por qué una escena no se animó, ARRIBA (v4.790) ──
                        v4.787 puso el aviso en la tarjeta de cada escena y aun
                        así el reporte siguiente fue «no veo ninguna de las
                        dos»: hay que bajar hasta la tarjeta y saber qué se
                        busca. El resumen va antes de la rejilla, que es lo
                        primero que se mira al abrir la pestaña. */}
                    {tab === 'escenas' && (reel.scenes || []).some(sc => sc.fidelity?.substituted) && (
                        <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50/70 p-4">
                            <div className="text-xs font-black uppercase tracking-wide text-amber-800">
                                {(reel.scenes || []).filter(sc => sc.fidelity?.substituted).length} de {(reel.scenes || []).length} escenas
                                no se animaron con IA
                            </div>
                            <p className="text-[11px] text-amber-800 mt-1 leading-snug">
                                El motor generó estas escenas, el control de calidad las descartó y se
                                resolvieron con la fotografía en movimiento cinematográfico, sin IA y sin
                                gastar más créditos. Se pueden volver a intentar una por una.
                            </p>
                            <ul className="mt-2 space-y-1">
                                {(reel.scenes || []).filter(sc => sc.fidelity?.substituted).map(sc => (
                                    <li key={sc.id} className="text-[11px] text-amber-900 leading-snug">
                                        <b>Escena {sc.position + 1}:</b>{' '}
                                        {sc.fidelity?.reason || sc.statusDetail || 'sin motivo registrado'}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {tab === 'escenas' && (
                        <div className="grid sm:grid-cols-3 gap-4">
                            {(reel.scenes || []).map(sc => (
                                <div key={sc.id} className="rounded-2xl border border-gray-100 overflow-hidden">
                                    {sc.videoUrl ? (
                                        <video src={sc.videoUrl} controls className="w-full bg-black aspect-[9/16] object-contain" />
                                    ) : (
                                        <div className="w-full aspect-[9/16] bg-gray-100 flex items-center justify-center">
                                            <ImageIcon className="w-6 h-6 text-gray-300" />
                                        </div>
                                    )}
                                    <div className="p-3 space-y-1">
                                        <div className="text-xs font-black text-gray-900">Escena {sc.position + 1}</div>
                                        <div className="text-[11px] text-gray-500">
                                            {sc.styleLabel} · {sc.durationSec}s
                                        </div>
                                        {sc.fidelity && (
                                            <div className={`text-[10px] font-bold ${
                                                sc.fidelity.method === 'still-motion' ? 'text-gray-500'
                                                    : sc.fidelity.state === 'ok' ? 'text-emerald-600'
                                                    : sc.fidelity.state === 'failed' ? 'text-red-600' : 'text-gray-400'
                                            }`}>
                                                {/* La escala de fidelidad es 0-10, no 0-1: mostrarla como
                                                    porcentaje daba «800 %». Se muestra igual que en el
                                                    Creador, que es donde el usuario la ve primero. */}
                                                {/* Una escena resuelta sin motor no se puntúa como
                                                    una animada: «10/10» sobre la fotografía misma
                                                    es cierto y se lee como una escena lograda, que
                                                    es justo la confusión reportada. */}
                                                Fidelidad: {sc.fidelity.method === 'still-motion' ? 'es la fotografía original'
                                                    : sc.fidelity.state === 'ok' ? `${sc.fidelity.score ?? '—'}/10`
                                                    : sc.fidelity.state === 'failed' ? 'no conservó la foto' : 'no comprobada'}
                                            </div>
                                        )}
                                        {/* Que la escena VIVA es otra pregunta que la fidelidad,
                                            y hasta v4.786 esta ficha no la hacía: una escena
                                            sustituida por la fotografía en movimiento se leía
                                            como lograda porque sólo se veía «Fidelidad: 10/10».
                                            Es el mismo componente que el Creador, a propósito. */}
                                        <SceneLifeCheck fidelity={sc.fidelity} engine={sc.engine} />
                                        <ScenePeopleCheck people={sc.fidelity?.people} />
                                        <SceneBrandCheck brand={sc.fidelity?.brand} />
                                        {sc.sourceImageUrl && (
                                            <a href={sc.sourceImageUrl} target="_blank" rel="noreferrer"
                                               className="text-[10px] font-bold text-indigo-600 hover:underline block">
                                                Foto original
                                            </a>
                                        )}
                                        {isTerminal(reel.status) && (
                                            <button
                                                onClick={() => regenerateScene(sc)}
                                                disabled={regenerating !== null}
                                                title="Vuelve a generar sólo esta escena. Gasta una generación de video; el clip actual se conserva."
                                                className="mt-1 px-2 py-1 rounded-md border border-gray-200 text-[10px] font-bold text-gray-700 hover:border-indigo-300 flex items-center gap-1 disabled:opacity-50"
                                            >
                                                {regenerating === sc.id
                                                    ? <Loader2 className="w-3 h-3 animate-spin" />
                                                    : <RefreshCw className="w-3 h-3" />}
                                                Regenerar escena
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {tab === 'textos' && (
                        <div className="space-y-3">
                            {(reel.copies || []).length === 0 && (
                                <p className="text-sm text-gray-500">Este Reel no tiene textos generados.</p>
                            )}
                            {(reel.copies || []).map(c => (
                                <div key={c.id} className="rounded-2xl border border-gray-100 p-4">
                                    <div className="flex items-center gap-2 mb-2">
                                        <Share2 className="w-3.5 h-3.5 text-gray-400" />
                                        <span className="text-xs font-black text-gray-900">{c.platformLabel}</span>
                                        <span className="text-[10px] text-gray-400">v{c.version} · {c.charCount} caracteres</span>
                                    </div>
                                    <pre className="text-xs text-gray-700 whitespace-pre-wrap font-sans leading-relaxed">{c.fullText}</pre>
                                </div>
                            ))}
                        </div>
                    )}

                    {tab === 'consumo' && <ReelUsagePanel reelId={reel.id} />}
                </div>
            </div>
        </div>
    );
};

// ─── Listado ───────────────────────────────────────────────────────────────

const ReelLibrary: React.FC<{ onDuplicate?: (prefill: unknown) => void; onPublish?: (reel: Reel) => void; initialReelId?: string | null; onOpenInCreator?: (reelId: string) => void }> = ({ onDuplicate, onPublish, initialReelId = null, onOpenInCreator }) => {
    const [reels, setReels] = useState<Reel[]>([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState<Reel | null>(null);

    // ── Abrir un Reel EXISTENTE por su id (v4.1030) ──
    // «Editar en el Estudio» tiene que aterrizar en la ficha del MISMO
    // proyecto —con sus escenas listas, la fallida y sus acciones—, no en un
    // creador vacío. Se pide la ficha completa al servidor: el listado trae
    // 60 y el Reel puede no estar entre ellos. Un id que no existe se dice.
    useEffect(() => {
        if (!initialReelId) return;
        let cancelled = false;
        (async () => {
            try {
                const r = await fetch(`${API}/content-studio/reels/${initialReelId}`, { headers: authHeaders() });
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                const data = await r.json();
                if (!cancelled && data?.id) setSelected(data);
            } catch {
                // Un id que no existe para ESTE sitio se dice con su causa: la
                // ficha del Reel vive en el sitio que lo generó.
                if (!cancelled) toast.error('No se encontró ese Reel en la Biblioteca de este sitio: puede pertenecer a otro sitio o haberse eliminado.');
            }
        })();
        return () => { cancelled = true; };
    }, [initialReelId]);

    const load = useCallback(async (term: string) => {
        setLoading(true);
        try {
            const qs = new URLSearchParams({ limit: '60' });
            if (term) qs.set('search', term);
            const r = await fetch(`${API}/content-studio/reels/library?${qs}`, { headers: authHeaders() });
            if (!r.ok) throw new Error('No se pudo cargar la biblioteca');
            const data = await r.json();
            setReels(data.reels || []);
            setTotal(data.total || 0);
        } catch {
            toast.error('No se pudieron cargar los Reels');
        } finally {
            setLoading(false);
        }
    }, []);

    // Se espera a que el usuario deje de escribir antes de consultar: sin esto
    // son seis peticiones para escribir «feria».
    useEffect(() => {
        const id = window.setTimeout(() => load(search), search ? 350 : 0);
        return () => window.clearTimeout(id);
    }, [search, load]);

    // ── Refresco automático mientras haya algo generándose ──
    //
    // Sondeo y no WebSocket/SSE a propósito: la API corre en funciones
    // serverless con un tope de 120 s por invocación, así que una conexión
    // abierta se cortaría sola y consumiría tiempo de función mientras espera.
    //
    // El intervalo sólo existe mientras hay trabajo: en cuanto los Reels
    // terminan, el efecto se desmonta y la Biblioteca deja de consultar. Una
    // pantalla abierta toda la tarde sobre Reels terminados no genera tráfico.
    const hasRunning = useMemo(() => reels.some(r => !isTerminal(r.status)), [reels]);
    useEffect(() => {
        if (!hasRunning) return;
        const id = window.setInterval(() => { load(search); }, 5000);
        return () => window.clearInterval(id);
    }, [hasRunning, search, load]);

    const duplicate = async (reel: Reel) => {
        try {
            const r = await fetch(`${API}/content-studio/reels/${reel.id}/duplicate`, {
                method: 'POST', headers: authHeaders()
            });
            const data = await r.json();
            if (!r.ok) throw new Error(data.error || 'No se pudo duplicar');
            setSelected(null);
            onDuplicate?.(data.prefill);
            toast.success('Ajustes copiados al creador', {
                description: 'Revisá las fotos y confirmá para generar. Todavía no se gastó ningún crédito.'
            });
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo duplicar');
        }
    };

    // Cancelar no detiene al proveedor —su API no lo permite y los créditos ya
    // se gastaron—: detiene NUESTRA máquina de estados. El texto lo dice así.
    const cancel = async (reel: Reel) => {
        if (!window.confirm(
            `¿Cancelar la generación de «${reel.title}»?\n\n` +
            'Los clips que el proveedor ya esté generando no se pueden retirar y sus créditos ya se consumieron. ' +
            'Lo que se detiene es el resto del proceso: no se montará el Reel. Podrás reintentarlo después.'
        )) return;
        try {
            const r = await fetch(`${API}/content-studio/reels/${reel.id}/cancel`, {
                method: 'POST', headers: authHeaders()
            });
            const data = await r.json();
            if (!r.ok) throw new Error(data.error || 'No se pudo cancelar');
            setReels(rs => rs.map(x => (x.id === data.id ? data : x)));
            if (selected?.id === data.id) setSelected(data);
            toast.success('Generación cancelada');
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo cancelar');
        }
    };

    const retry = async (reel: Reel) => {
        try {
            const r = await fetch(`${API}/content-studio/reels/${reel.id}/retry`, {
                method: 'POST', headers: authHeaders()
            });
            const data = await r.json();
            if (!r.ok) throw new Error(data.error || 'No se pudo reintentar');
            setReels(rs => rs.map(x => (x.id === data.id ? data : x)));
            if (selected?.id === data.id) setSelected(data);
            toast.success(reel.status === 'incomplete' ? 'Continuando las escenas pendientes' : 'Reintentando', {
                description: 'Se conservan las fotos, los textos, la música, la locución y las escenas ya generadas. Sólo se relanza lo que falló, y lo listo no vuelve a consumir créditos.'
            });
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo reintentar');
        }
    };

    const stats = useMemo(() => ({
        credits: reels.reduce((s, r) => s + (r.creditsEstimated || 0), 0),
        bytes: reels.reduce((s, r) => s + (r.sizeBytes || 0), 0)
    }), [reels]);

    return (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm">
            <div className="p-5 border-b border-gray-100 flex items-center gap-4 flex-wrap">
                <div className="flex items-center gap-2">
                    <span className="w-9 h-9 rounded-xl bg-violet-50 border border-violet-200 flex items-center justify-center">
                        <Film className="w-4.5 h-4.5 text-violet-600" />
                    </span>
                    <div>
                        <h3 className="font-black text-gray-900 text-sm">Reels IA</h3>
                        <p className="text-[11px] text-gray-500">
                            {total} pieza{total === 1 ? '' : 's'}
                            {stats.credits > 0 && <> · {stats.credits} créditos estimados</>}
                            {stats.bytes > 0 && <> · {fmtBytes(stats.bytes)}</>}
                        </p>
                    </div>
                </div>
                <div className="flex-1" />
                <div className="relative">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Buscar por título o descripción…"
                        className="pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-xl w-64 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    />
                </div>
            </div>

            <div className="p-5">
                {loading && reels.length === 0 && (
                    <div className="flex items-center gap-2 text-sm text-gray-500 py-8 justify-center">
                        <Loader2 className="w-4 h-4 animate-spin" /> Cargando…
                    </div>
                )}

                {!loading && reels.length === 0 && (
                    <div className="text-center py-12">
                        <Film className="w-10 h-10 text-gray-200 mx-auto mb-3" />
                        <p className="text-sm font-bold text-gray-600">
                            {search ? 'Ningún Reel coincide con la búsqueda' : 'Todavía no hay Reels generados'}
                        </p>
                        <p className="text-xs text-gray-400 mt-1">
                            {search
                                ? 'Probá con otro término.'
                                : 'Los Reels entran acá solos en cuanto terminan de montarse.'}
                        </p>
                    </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {reels.map(reel => {
                        const running = !isTerminal(reel.status);
                        // La miniatura provisional es la PRIMERA FOTO de origen.
                        // Un Reel en curso no tiene portada todavía, y un
                        // rectángulo gris no dice de cuál se trata; su propia
                        // foto sí, y es la que el usuario acaba de elegir.
                        const placeholder = reel.config?.sourceImages?.[0]?.url || null;
                        return (
                            <div
                                key={reel.id}
                                className="text-left rounded-2xl border border-gray-100 overflow-hidden hover:border-indigo-300 hover:shadow-md transition-all group flex flex-col"
                            >
                                <button onClick={() => setSelected(reel)} className="text-left">
                                    <div className="relative bg-black aspect-[9/16]">
                                        {reel.posterUrl ? (
                                            <img src={reel.posterUrl} alt={reel.title} className="w-full h-full object-cover" />
                                        ) : reel.videoUrl ? (
                                            <video src={reel.videoUrl} muted preload="metadata" className="w-full h-full object-cover" />
                                        ) : placeholder ? (
                                            <img src={placeholder} alt="" className={`w-full h-full object-cover ${running ? 'opacity-40' : 'opacity-70'}`} />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center">
                                                <Film className="w-6 h-6 text-gray-600" />
                                            </div>
                                        )}
                                        {reel.status === 'reviewing_images' ? (
                                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/40 px-4 text-center">
                                                <Eye className="w-6 h-6 text-white" />
                                                <span className="text-[11px] font-black text-white">Esperando tu revisión</span>
                                            </div>
                                        ) : running && (
                                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/30">
                                                <Loader2 className="w-6 h-6 text-white animate-spin" />
                                                <span className="text-[10px] font-black text-white tabular-nums">
                                                    {Math.round((reel.progress || 0) * 100)}%
                                                </span>
                                            </div>
                                        )}
                                        {!running && reel.durationSec && (
                                            <span className="absolute bottom-2 right-2 text-[10px] font-bold text-white bg-black/70 px-1.5 py-0.5 rounded">
                                                {Math.round(reel.durationSec)}s
                                            </span>
                                        )}
                                    </div>
                                    <div className="p-3 space-y-1.5">
                                        <div className="text-xs font-black text-gray-900 line-clamp-2 leading-snug">{reel.title}</div>
                                        <StatusChip reel={reel} />
                                        <ProgressBar reel={reel} />
                                        <div className="flex items-center gap-2 text-[10px] text-gray-400">
                                            <span className="flex items-center gap-0.5"><Clock className="w-3 h-3" />{fmtDate(reel.savedToLibraryAt || reel.createdAt)}</span>
                                            {reel.creditsEstimated > 0 && (
                                                <span className="flex items-center gap-0.5"><Coins className="w-3 h-3" />{reel.creditsEstimated}</span>
                                            )}
                                            {reel.engineLabel && (
                                                <span className="truncate">{reel.engineLabel.split('—')[0].trim()}</span>
                                            )}
                                        </div>
                                    </div>
                                </button>

                                {reel.status === 'reviewing_images' && onOpenInCreator && (
                                    <div className="px-3 pb-2 -mt-1">
                                        <button
                                            onClick={() => onOpenInCreator(reel.id)}
                                            className="w-full flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-amber-500 text-white text-[10px] font-black hover:bg-amber-600"
                                        >
                                            <Eye className="w-3 h-3" /> Revisar fotografías
                                        </button>
                                    </div>
                                )}
                                {(reel.cancellable || reel.retryable) && (
                                    <div className="px-3 pb-3 -mt-1 flex gap-1.5">
                                        {reel.cancellable && (
                                            <button
                                                onClick={() => cancel(reel)}
                                                className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-gray-100 text-gray-600 text-[10px] font-bold hover:bg-gray-200"
                                            >
                                                <Ban className="w-3 h-3" /> Cancelar
                                            </button>
                                        )}
                                        {reel.retryable && (
                                            <button
                                                onClick={() => retry(reel)}
                                                className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-bold hover:bg-indigo-100"
                                            >
                                                <RotateCcw className="w-3 h-3" />
                                                {reel.status === 'incomplete'
                                                    ? `Continuar ${reel.scenesPending ?? ''} pendiente${(reel.scenesPending ?? 0) === 1 ? '' : 's'}`.replace(/\s+/g, ' ')
                                                    : 'Reintentar'}
                                            </button>
                                        )}
                                    </div>
                                )}

                                {reel.status === 'error' && reel.statusDetail && (
                                    <p className="px-3 pb-3 -mt-1 text-[10px] text-red-600 line-clamp-2">{reel.statusDetail}</p>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>

            {selected && (
                <ReelDetail
                    reel={selected}
                    onClose={() => setSelected(null)}
                    onChanged={updated => {
                        setSelected(updated);
                        setReels(rs => rs.map(r => (r.id === updated.id ? { ...r, ...updated } : r)));
                    }}
                    onDeleted={id => {
                        setSelected(null);
                        setReels(rs => rs.filter(r => r.id !== id));
                        setTotal(t => Math.max(0, t - 1));
                    }}
                    onDuplicate={duplicate}
                    onPublish={onPublish}
                />
            )}
        </div>
    );
};

export default ReelLibrary;
