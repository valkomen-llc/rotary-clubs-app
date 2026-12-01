import { getStudioAuthToken } from '../../../../lib/contentStudioFeatures';
import { leerJson, describirNoJson } from '../../../../lib/leerJson';
import type {
    AssociableEntity,
    ComposerAccount,
    ComposerMediaItem,
    SocialPostRecord,
    StudioNotification,
} from './types';

const API = import.meta.env.VITE_API_URL || '/api';

const headers = () => {
    const token = getStudioAuthToken();
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
};

async function reqJson<T>(path: string, init?: RequestInit): Promise<T> {
    const resp = await fetch(`${API}/social-composer${path}`, {
        ...init,
        headers: { ...headers(), ...(init?.headers || {}) },
    });
    const { data, crudo, esJson } = await leerJson<any>(resp);
    if (!esJson) {
        throw new Error(describirNoJson(resp, crudo));
    }
    if (!resp.ok) {
        const err = new Error(data?.error || `Error HTTP ${resp.status}`) as Error & { validation?: any };
        if (data?.validation) err.validation = data.validation;
        throw err;
    }
    return data as T;
}

export const composerApi = {
    getCapabilities: () => reqJson<any>('/capabilities'),

    getAccounts: (clubId?: string) =>
        reqJson<{ accounts: ComposerAccount[]; graphVersion: string }>(
            clubId ? `/accounts?clubId=${encodeURIComponent(clubId)}` : '/accounts'
        ),

    getEntities: (q = '') =>
        reqJson<{ entities: AssociableEntity[] }>(q ? `/entities?q=${encodeURIComponent(q)}` : '/entities'),

    getMediaSources: (params?: { source?: string; q?: string; type?: string }) => {
        const sp = new URLSearchParams();
        if (params?.source) sp.set('source', params.source);
        if (params?.q) sp.set('q', params.q);
        if (params?.type) sp.set('type', params.type);
        const qs = sp.toString();
        return reqJson<{ items: ComposerMediaItem[] }>(`/media-sources${qs ? `?${qs}` : ''}`);
    },

    listPosts: (params?: { view?: string; status?: string; platform?: string; format?: string; entityType?: string; search?: string; clubId?: string }) => {
        const sp = new URLSearchParams();
        if (params?.view) sp.set('view', params.view);
        if (params?.status) sp.set('status', params.status);
        if (params?.platform) sp.set('platform', params.platform);
        if (params?.format) sp.set('format', params.format);
        if (params?.entityType) sp.set('entityType', params.entityType);
        if (params?.search) sp.set('search', params.search);
        if (params?.clubId) sp.set('clubId', params.clubId);
        const qs = sp.toString();
        return reqJson<{
            posts: SocialPostRecord[];
            counts: { drafts: number; scheduled: number; published: number; errors: number; total: number };
        }>(`/posts${qs ? `?${qs}` : ''}`);
    },

    getCalendar: (params: { from: string; to: string; platform?: string; entityType?: string; entityId?: string }) => {
        const sp = new URLSearchParams({ from: params.from, to: params.to });
        if (params.platform) sp.set('platform', params.platform);
        if (params.entityType) sp.set('entityType', params.entityType);
        if (params.entityId) sp.set('entityId', params.entityId);
        return reqJson<{ posts: SocialPostRecord[] }>(`/calendar?${sp.toString()}`);
    },

    getPost: (id: string) => reqJson<{ post: SocialPostRecord }>(`/posts/${encodeURIComponent(id)}`),

    createPost: (payload: Record<string, unknown>) =>
        reqJson<{ ok: boolean; post: SocialPostRecord }>('/posts', {
            method: 'POST',
            body: JSON.stringify(payload),
        }),

    updatePost: (id: string, payload: Record<string, unknown>) =>
        reqJson<{ ok: boolean; post: SocialPostRecord }>(`/posts/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
        }),

    deletePost: (id: string) =>
        reqJson<{ ok: boolean }>(`/posts/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    validatePost: (id: string) =>
        reqJson<{ ok: boolean; validation: any }>(`/posts/${encodeURIComponent(id)}/validate`, { method: 'POST' }),

    publishNow: (id: string) =>
        reqJson<{ ok: boolean; status: string; outcomes: any[]; post: SocialPostRecord }>(
            `/posts/${encodeURIComponent(id)}/publish`,
            { method: 'POST' }
        ),

    schedulePost: (id: string, payload: Record<string, unknown>) =>
        reqJson<{ ok: boolean; post: SocialPostRecord }>(`/posts/${encodeURIComponent(id)}/schedule`, {
            method: 'POST',
            body: JSON.stringify(payload),
        }),

    reschedulePost: (id: string, payload: { scheduledFor: string; timezone?: string }) =>
        reqJson<{ ok: boolean; post: SocialPostRecord }>(`/posts/${encodeURIComponent(id)}/reschedule`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
        }),

    cancelPost: (id: string) =>
        reqJson<{ ok: boolean; status: string }>(`/posts/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),

    duplicatePost: (id: string) =>
        reqJson<{ ok: boolean; post: SocialPostRecord }>(`/posts/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),

    retryTarget: (postId: string, targetId: string) =>
        reqJson<{ ok: boolean; outcome: any; post: SocialPostRecord }>(
            `/posts/${encodeURIComponent(postId)}/targets/${encodeURIComponent(targetId)}/retry`,
            { method: 'POST' }
        ),

    syncMetrics: (postId: string) =>
        reqJson<{ ok: boolean; synced: any[] }>(`/posts/${encodeURIComponent(postId)}/sync-metrics`, { method: 'POST' }),

    getAnalytics: (params?: { entityType?: string; entityId?: string }) => {
        const sp = new URLSearchParams();
        if (params?.entityType) sp.set('entityType', params.entityType);
        if (params?.entityId) sp.set('entityId', params.entityId);
        const qs = sp.toString();
        return reqJson<{ summary: any; items: any[] }>(`/analytics${qs ? `?${qs}` : ''}`);
    },

    generateCopy: (payload: Record<string, unknown>) =>
        reqJson<{
            ok: boolean;
            general: string;
            byPlatform: { facebook: string; instagram: string };
            variations: string[];
            suggestedHashtags: string[];
            missingData: string[];
            contextUsed: { clubName?: string | null; brainMemoriesCount: number; entityLabel?: string | null; visionAnalyzed: boolean };
            usage: { provider: string; model: string; inputTokens?: number; outputTokens?: number; latencyMs?: number };
        }>('/ai/generate-copy', {
            method: 'POST',
            body: JSON.stringify(payload),
        }),

    transformCopy: (payload: { text: string; action: 'optimize' | 'spellcheck' | 'translate' | 'shorten'; targetLanguage?: string; format?: string; platform?: string }) =>
        reqJson<{ ok: boolean; text: string; notes: string; usage: any }>('/ai/transform-copy', {
            method: 'POST',
            body: JSON.stringify(payload),
        }),

    getNotifications: () =>
        reqJson<{ notifications: StudioNotification[]; unreadCount: number }>('/notifications'),

    markNotificationRead: (id: string) =>
        reqJson<{ ok: boolean }>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
};
