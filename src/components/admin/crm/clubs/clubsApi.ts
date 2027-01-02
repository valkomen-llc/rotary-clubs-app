// Clubes de My Rotary en el CRM (v4.1486): tipos y llamadas al servidor.
import { leerJson } from '../../../../lib/leerJson';
import type { CardData, ClubFilter, FieldChange, FieldKey } from '../../../../../server/lib/rotaryClubCardSpec.js';
import type { MyRotarySearchCriteria, MyRotarySearchItem, SearchRunDiff } from '../../../../../server/lib/myRotarySearchSpec.js';

const API = import.meta.env.VITE_API_URL || '/api';

export interface ClubCard {
    id: string; uuid: string | null; url: string | null; data: CardData; locked: FieldKey[]; source: string;
    verifiedAt: string; verifiedPeriod: string; needsCheck: boolean; external: boolean;
}
export type Source = 'link' | 'capture';
export interface ReadResult { data: CardData; uuid: string | null; source: Source; existing: { id: string; name: string } | null; changes: FieldChange[] }
export interface CheckResult { card: ClubCard; fresh: CardData; changes: FieldChange[]; source: Source; uuid: string | null }
export interface HistoryItem { action: string; changes: FieldChange[]; actorName: string | null; createdAt: string; period: string }
export interface SearchPageResult {
    pageNumber: number; pageSize: number; totalCount: number; totalPages: number; rawCount: number; items: MyRotarySearchItem[];
}
export interface SearchMatchResult {
    items: MyRotarySearchItem[]; duplicatesRemoved: number; newCount: number; existingCount: number; uniqueLinks: number;
    comparison: (SearchRunDiff & { previousRunId: string; previousDate: string }) | null;
}
export interface LocationSuggestion {
    label: string; displayName: string; city: string; state: string; country: string; countryCode: string;
    latitude: number; longitude: number; suggestedRadiusKm: number;
}
export interface SearchHistoryRun {
    id: string; label: string; saved: boolean; mode: 'url' | 'form'; city: string; country: string; radiusKm: number; distanceUnit: 'km' | 'mi';
    filters: Record<string, unknown>; searchUrl: string; status: 'completed' | 'partial' | 'failed';
    pagesExpected: number; pagesProcessed: number; failedPages: Array<{ page: number; error: string }>;
    totalResults: number; uniqueLinks: number; duplicatesRemoved: number; newClubsCount: number; existingClubsCount: number;
    actorName: string | null; uuids?: string[]; createdAt: string; updatedAt: string; items?: MyRotarySearchItem[];
}

export const clubsApi = (token: string | null) => {
    const call = async <T,>(path: string, method = 'GET', body?: unknown): Promise<T> => {
        const res = await fetch(`${API}/crm${path}`, {
            method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body),
        });
        const { data } = await leerJson<T & { error?: string }>(res);
        if (!res.ok || !data) throw new Error(data?.error || 'El servidor no respondió bien. Intenta de nuevo.');
        return data;
    };
    return {
        list: () => call<{ clubs: ClubCard[]; period: string }>('/rotary-clubs'),
        detail: (id: string) => call<{ card: ClubCard; history: HistoryItem[] }>(`/rotary-clubs/${id}`),
        read: (link: string) => call<ReadResult>('/rotary-clubs/read', 'POST', { link }),
        readCapture: (images: string[]) => call<ReadResult>('/rotary-clubs/read-capture', 'POST', { images }),
        save: (r: { data: CardData; read: CardData; uuid: string | null; source: Source }) => call<{ card: ClubCard; created: boolean }>('/rotary-clubs', 'POST', r),
        check: (id: string, images?: string[]) => call<CheckResult>(`/rotary-clubs/${id}/check`, 'POST', images ? { images } : {}),
        apply: (id: string, r: { fields: FieldKey[]; fresh: CardData; uuid: string | null; source: Source }) => call<{ card: ClubCard }>(`/rotary-clubs/${id}/apply`, 'POST', r),
        edit: (id: string, data: CardData) => call<{ card: ClubCard }>(`/rotary-clubs/${id}`, 'PUT', { data }),
        remove: (id: string) => call<{ ok: true }>(`/rotary-clubs/${id}`, 'DELETE'),
        createList: (name: string, filter: ClubFilter) => call<{ _count?: { members: number } }>('/lists', 'POST', { name, color: '#0067C8', tags: [], smart: { kind: 'rotary_clubs', filter } }),
        // Extractor de enlaces de búsquedas de My Rotary
        suggestLocations: (q: string, country = '') => call<{ locations: LocationSuggestion[] }>(`/rotary-clubs/search/locations?q=${encodeURIComponent(q)}&country=${encodeURIComponent(country)}`),
        prepareSearch: (payload: Record<string, unknown>) => call<{ criteria: MyRotarySearchCriteria }>('/rotary-clubs/search/prepare', 'POST', payload),
        fetchSearchPage: (criteria: MyRotarySearchCriteria, pageNumber: number, pageSize = 10) => call<SearchPageResult>('/rotary-clubs/search/page', 'POST', { criteria, pageNumber, pageSize }),
        matchSearch: (items: MyRotarySearchItem[], compareWithRunId?: string | null) => call<SearchMatchResult>('/rotary-clubs/search/match', 'POST', { items, compareWithRunId: compareWithRunId || undefined }),
        linkExisting: (payload: { cardId?: string | null; uuid: string }) => call<{ ok: true; linked: boolean; url: string }>('/rotary-clubs/search/link-existing', 'POST', payload),
        saveSearchHistory: (payload: Record<string, unknown>) => call<{ run: SearchHistoryRun }>('/rotary-clubs/search/history', 'POST', payload),
        listSearchHistory: () => call<{ runs: SearchHistoryRun[] }>('/rotary-clubs/search/history'),
        getSearchHistory: (runId: string) => call<{ run: SearchHistoryRun }>(`/rotary-clubs/search/history/${runId}`),
        updateSearchHistory: (runId: string, payload: { label?: string; saved?: boolean }) => call<{ run: SearchHistoryRun }>(`/rotary-clubs/search/history/${runId}`, 'PATCH', payload),
        deleteSearchHistory: (runId: string) => call<{ ok: true }>(`/rotary-clubs/search/history/${runId}`, 'DELETE'),
    };
};
export type ClubsApi = ReturnType<typeof clubsApi>;

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** La captura, liviana y en JPG: una pantalla completa en PNG pesa varios MB. */
export const imageToJpeg = async (file: File): Promise<string> => {
    const bitmap = await createImageBitmap(file).catch(() => { throw new Error(`«${file.name}» no se pudo abrir como imagen.`); });
    const scale = Math.min(1, 2600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('El navegador no pudo preparar la imagen.');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.88);
};
