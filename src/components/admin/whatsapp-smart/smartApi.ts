import { useCallback, useMemo } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { leerJson, describirNoJson } from '../../../lib/leerJson';

const API = import.meta.env.VITE_API_URL || '/api';

/**
 * El cliente del módulo WhatsApp Inteligente (v4.1410).
 *
 * El sitio lo decide el SERVIDOR con el token. Sólo el operador de la
 * plataforma puede supervisar otro sitio, con `?clubId=` en la dirección de la
 * página: se reenvía tal cual y el servidor lo ignora para cualquier otro rol.
 */
export function useSmartApi() {
    const { token } = useAuth();
    const clubParam = useMemo(() => {
        try { return new URLSearchParams(window.location.search).get('clubId') || ''; } catch { return ''; }
    }, []);

    const call = useCallback(async <T = any>(method: string, path: string, body?: unknown): Promise<T> => {
        const sep = path.includes('?') ? '&' : '?';
        const url = `${API}/whatsapp-smart${path}${clubParam ? `${sep}clubId=${encodeURIComponent(clubParam)}` : ''}`;
        const res = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const { data, crudo, esJson } = await leerJson<any>(res);
        if (!esJson) throw new Error(describirNoJson(res, crudo));
        if (!res.ok) {
            const err = new Error(data?.error || `Error HTTP ${res.status}`) as Error & {
                code?: string; status?: number; correlationId?: string; technicalDetail?: string;
            };
            err.code = data?.code;
            err.status = res.status;
            err.correlationId = data?.correlationId;
            err.technicalDetail = data?.technicalDetail;
            throw err;
        }
        return data as T;
    }, [token, clubParam]);

    return { call, clubParam };
}

export const fmtDateTime = (v?: string | null) => {
    if (!v) return '—';
    try { return new Date(v).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return v; }
};

export const fmtMs = (ms?: number | null) => {
    if (ms == null) return '—';
    if (ms < 1000) return `${ms} ms`;
    return `${(ms / 1000).toFixed(1)} s`;
};

export const TONE_CLASSES: Record<string, string> = {
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    blue: 'bg-sky-50 text-sky-700 border-sky-200',
    red: 'bg-rose-50 text-rose-700 border-rose-200',
    gray: 'bg-gray-100 text-gray-600 border-gray-200',
};
