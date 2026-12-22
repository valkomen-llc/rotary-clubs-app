import { leerJson } from '../../../../lib/leerJson';

const BASE = `${import.meta.env.VITE_API_URL || '/api'}/email-marketing`;

export interface EmailList {
    id: string; name: string; description?: string | null; createdAt: string; isLinked: boolean;
    total: number; subscribed: number; lastCampaignAt?: string | null; visibleInPreferences: boolean;
}
export interface EmailContact {
    id: string; name: string; lastName?: string | null; email?: string | null; phone?: string | null;
    title?: string | null; company?: string | null; city?: string | null; country?: string | null;
    tags?: string[] | null; status: string; source: string; optedOutAt?: string | null; createdAt: string;
    sendable: boolean; lists: { id: string; name: string }[];
}
export interface ContactsPage {
    contacts: EmailContact[]; total: number; page: number; limit: number;
    summary: { total: number; sendable: number; unsubscribed: number; noemail: number };
}

/** Petición al módulo: con tope de tiempo y errores en palabras del servidor. */
export const call = async <T,>(path: string, method = 'GET', body?: unknown, timeoutMs = 60000): Promise<T> => {
    const ctl = new AbortController();
    const timer = window.setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const res = await fetch(`${BASE}${path}`, {
            method, signal: ctl.signal,
            headers: { Authorization: `Bearer ${localStorage.getItem('rotary_token')}`, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const { data } = await leerJson<T & { error?: string }>(res);
        if (!res.ok || !data) throw new Error(data?.error || `El servidor no respondió como se esperaba (${res.status}).`);
        return data;
    } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') throw new Error('El servidor tardó demasiado. Inténtalo de nuevo.');
        throw e;
    } finally { window.clearTimeout(timer); }
};

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Ocurrió un error.');
export const nameOf = (c: Pick<EmailContact, 'name' | 'lastName'>) => [c.name, c.lastName].filter(Boolean).join(' ');
export const n = (v: number) => v.toLocaleString('es-CO');

/** «hace 3 días» — la fecha exacta va en el `title`. */
export const ago = (iso?: string | null) => {
    if (!iso) return '—';
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    const f = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
    if (s < 60) return 'ahora';
    if (s < 3600) return f.format(-Math.floor(s / 60), 'minute');
    if (s < 86400) return f.format(-Math.floor(s / 3600), 'hour');
    if (s < 2592000) return f.format(-Math.floor(s / 86400), 'day');
    if (s < 31536000) return f.format(-Math.floor(s / 2592000), 'month');
    return f.format(-Math.floor(s / 31536000), 'year');
};

export const inputCls = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-rotary-blue outline-none bg-white';
export const primaryBtn = 'inline-flex items-center justify-center gap-2 bg-rotary-blue text-white px-4 py-2 rounded-lg hover:bg-sky-800 font-bold text-sm disabled:opacity-50';
export const plainBtn = 'inline-flex items-center justify-center gap-2 border border-gray-200 bg-white text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-50 font-bold text-sm disabled:opacity-50';
