// ════════════════════════════════════════════════════════════════════
// Recursos del panel «Mi proyecto»
//
//   · `usePresentationTemplate` — la plantilla oficial de presentación. Su
//     estado llega RESUELTO del servidor (`/portal/resources`); el botón no
//     lleva una URL escrita: pide la descarga con la sesión del club y el
//     servidor decide, registra y devuelve un enlace firmado que caduca.
//     v4.1480 — Ya no tiene tarjeta propia: se repetía con «Presentación del
//     proyecto», que es donde se descarga y donde se entrega.
//   · `NextStepCard` — «Subvenciones de Rotary 31A».
// ════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { BLUE } from './FormFields';
import CollapsibleCard, { type CardToggle } from './CollapsibleCard';
import { leerJson } from '../../lib/leerJson';

const API = (import.meta as any).env?.VITE_API_URL || '/api';
const FAIL_MESSAGE = 'No fue posible descargar la plantilla. Inténtalo nuevamente.';
// Ningún `fetch` sin tope de tiempo.
const TIMEOUT_MS = 20_000;
// `AbortSignal.timeout` no existe en Safari anterior a 16: sin él, la petición
// sale sin tope en vez de fallar antes de salir.
const timeoutSignal = () => (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(TIMEOUT_MS) : undefined);

export interface ResourceCardState {
    key: string;
    title: string;
    description: string;
    available: boolean;
    message: string | null;
    version: { number: number; format: string; formatLabel: string; sizeBytes: number; sizeLabel: string; publishedAt: string | null } | null;
    updated: boolean;
    downloaded: boolean;
    lastDownloadedAt: string | null;
    newerSinceDownload: boolean;
}

/**
 * El estado de la plantilla oficial y su descarga auditada. Un solo
 * camino de descarga, un solo registro.
 */
export const usePresentationTemplate = (token: string, onSessionExpired: () => void) => {
    const [state, setState] = useState<ResourceCardState | null>(null);
    const [loadError, setLoadError] = useState(false);
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<{ kind: 'ok' | 'error'; text: string; ref?: string | null } | null>(null);

    const load = useCallback(async () => {
        setLoadError(false);
        try {
            const res = await fetch(`${API}/project-fair/portal/resources`, {
                headers: { Authorization: `Bearer ${token}` },
                signal: timeoutSignal(),
            });
            if (res.status === 401) { onSessionExpired(); return; }
            const { data } = await leerJson<{ resources?: ResourceCardState[] }>(res);
            if (!res.ok || !data?.resources) throw new Error('load');
            setState(data.resources.find(r => r.key === 'presentation_template') || null);
        } catch {
            setLoadError(true);
        }
    }, [token, onSessionExpired]);

    useEffect(() => { load(); }, [load]);

    const download = useCallback(async () => {
        if (busy || !state?.available) return;
        setBusy(true);
        setResult(null);
        try {
            const res = await fetch(`${API}/project-fair/portal/resources/presentation_template/download`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: '{}',
                signal: timeoutSignal(),
            });
            if (res.status === 401) { onSessionExpired(); return; }
            const { data } = await leerJson<{ url?: string; error?: string; ref?: string | null; code?: string }>(res);
            if (!res.ok || !data?.url) {
                // «Próximamente» no es un fallo: se repinta la tarjeta con el estado real.
                if (data?.code === 'not_available' || data?.code === 'not_configured') { await load(); return; }
                setResult({ kind: 'error', text: data?.error || FAIL_MESSAGE, ref: data?.ref || null });
                return;
            }
            // El enlace firmado fuerza la descarga (Content-Disposition:
            // attachment): el navegador baja el archivo y la página no se mueve.
            window.location.assign(data.url);
            setResult({ kind: 'ok', text: 'Tu descarga comenzó. Si no ves el archivo, revisa la carpeta de descargas de tu dispositivo.' });
            load();
        } catch {
            setResult({ kind: 'error', text: FAIL_MESSAGE });
        } finally {
            setBusy(false);
        }
    }, [busy, state?.available, token, onSessionExpired, load]);

    return { state, loadError, busy, result, load, download };
};

export const NextStepCard = ({ nextStep, open, onToggle }: { nextStep: { url: string; name: string; label: string } } & CardToggle) => (
    <CollapsibleCard
        open={open} onToggle={onToggle} icon={<ExternalLink size={19} />} title={nextStep.name || 'Rotary Grants 31A'}
        action={(
            /* En línea, no flex: si el rótulo parte en dos renglones, el ícono
               sigue al final del texto y no queda suelto a la derecha. */
            <a href={nextStep.url} target="_blank" rel="noreferrer"
                className="break-words text-sm font-bold hover:underline"
                style={{ color: BLUE }}>
                {nextStep.label || 'Continuar hacia Rotary Grants 31A'}
                <ExternalLink size={15} className="ml-1.5 inline-block align-[-2px]" />
            </a>
        )}>
        <p className="break-words text-[13px] leading-relaxed text-slate-500">
            Cuando tengas tu proyecto formulado, continúa el proceso internacional en <strong className="text-slate-700">{nextStep.name || 'Rotary Grants 31A'}</strong>.
        </p>
    </CollapsibleCard>
);
