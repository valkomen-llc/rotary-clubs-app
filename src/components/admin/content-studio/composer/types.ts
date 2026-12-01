import type { SocialFormat, SocialPlatform } from '../../../../lib/socialComposerSpec';

export interface ComposerAccount {
    id: string;
    clubId: string | null;
    club?: { id: string; name: string } | null;
    platform: SocialPlatform;
    accountName: string;
    username?: string | null;
    avatar?: string | null;
    status: string;
    needsReconnect: boolean;
    reconnectReason?: string | null;
    permissions: string[];
    lastVerifiedAt?: string | null;
    expiresAt?: string | null;
    accountType?: string;
    capabilities: Record<SocialFormat, { supported: boolean; reason?: string | null; alternative?: string | null }>;
}

export interface ComposerMediaItem {
    id?: string;
    mediaId?: string | null;
    targetPlatform?: 'all' | 'facebook' | 'instagram';
    url: string;
    originalUrl?: string | null;
    derivedUrl?: string | null;
    thumbUrl?: string | null;
    coverUrl?: string | null;
    mediaType: 'image' | 'video';
    filename?: string | null;
    mimeType?: string | null;
    width?: number | null;
    height?: number | null;
    aspectRatio?: number | null;
    sizeBytes?: number | null;
    durationSec?: number | null;
    sortOrder?: number;
    altText?: string | null;
    sourceType?: string | null;
    sourceLabel?: string | null;
    suggestedCopy?: string;
}

export interface ComposerTarget {
    id?: string;
    postId?: string;
    accountId: string;
    platform: SocialPlatform;
    accountName?: string | null;
    accountAvatar?: string | null;
    formatOverride?: SocialFormat | null;
    copy: string;
    hashtags?: string | null;
    linkUrl?: string | null;
    coverUrl?: string | null;
    mediaOverride?: ComposerMediaItem[] | null;
    status: string;
    scheduledFor?: string | null;
    timezone?: string;
    useNativeSchedule?: boolean;
    attemptCount?: number;
    maxAttempts?: number;
    nextRetryAt?: string | null;
    externalId?: string | null;
    externalUrl?: string | null;
    errorCategory?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    publishedAt?: string | null;
    metricsSnapshot?: {
        ok?: boolean;
        status?: 'available' | 'pending_sync' | 'unavailable';
        syncedAt?: string;
        metrics?: {
            reach: number | null;
            views: number | null;
            plays: number | null;
            interactions: number | null;
            reactions: number | null;
            comments: number | null;
            shares: number | null;
            saves: number | null;
        };
        unavailableFields?: { field: string; reason: string }[];
    } | null;
    metricsSyncedAt?: string | null;
}

export interface ComposerAttempt {
    id: string;
    targetId: string;
    attemptNumber: number;
    stage: string;
    status: string;
    endpoint?: string | null;
    httpStatus?: number | null;
    metaCode?: string | null;
    metaSubcode?: string | null;
    metaMessage?: string | null;
    externalId?: string | null;
    durationMs?: number | null;
    createdAt: string;
}

export interface ComposerEvent {
    id: string;
    targetId?: string | null;
    kind: string;
    message?: string | null;
    detail?: Record<string, unknown> | null;
    createdAt: string;
}

export interface SocialPostRecord {
    id: string;
    clubId: string;
    userId?: string | null;
    title: string;
    format: SocialFormat;
    status: string;
    generalCopy: string;
    linkUrl?: string | null;
    customizeByPlatform: boolean;
    entityType?: string | null;
    entityId?: string | null;
    entityLabel?: string | null;
    scheduledFor?: string | null;
    timezone: string;
    schedulingMode: 'immediate' | 'scheduled' | 'per_account';
    overduePolicy: 'pause' | 'publish';
    sourceOrigin?: Record<string, unknown> | null;
    aiMeta?: Record<string, unknown> | null;
    copyHistory?: { text: string; savedAt: string; source: string }[];
    duplicatedFromId?: string | null;
    publishedAt?: string | null;
    createdAt: string;
    updatedAt: string;
    media: ComposerMediaItem[];
    targets: ComposerTarget[];
    attempts?: ComposerAttempt[];
    events?: ComposerEvent[];
}

export interface AssociableEntity {
    entityType: 'project' | 'event' | 'program' | 'campaign' | 'news' | 'rotary_in_action' | 'fundraising' | 'service_activity';
    entityId: string;
    label: string;
    meta?: string;
}

export interface StudioNotification {
    id: string;
    postId?: string | null;
    targetId?: string | null;
    accountId?: string | null;
    kind: string;
    severity: 'info' | 'success' | 'warning' | 'error';
    title: string;
    message: string;
    isRead: boolean;
    createdAt: string;
}

export interface ComposerPrefill {
    title?: string;
    format?: SocialFormat;
    generalCopy?: string;
    facebookCopy?: string;
    instagramCopy?: string;
    linkUrl?: string;
    media?: ComposerMediaItem[];
    entityType?: AssociableEntity['entityType'];
    entityId?: string;
    entityLabel?: string;
    scheduledFor?: string;
    sourceOrigin?: {
        from: 'post_generator' | 'infographic' | 'reel_creator' | 'video_creator' | 'library' | 'rotary_in_action' | 'calendar' | 'manual';
        sourceId?: string;
    };
    nonce?: number;
}
