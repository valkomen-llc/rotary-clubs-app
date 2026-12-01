export interface SmartSession {
    provider: string;
    state: string;
    stateLabel: string;
    tone: string;
    phone: string | null;
    profileName: string | null;
    profilePicUrl?: string | null;
    sessionId?: string | null;
    serverId?: string;
    webhookConfigured?: boolean;
    qrIssuedAt: string | null;
    lastQrAt?: string | null;
    connectedAt: string | null;
    lastSeenAt: string | null;
    lastStateAt: string | null;
    lastError: string | null;
}

export interface SmartAgentConfig {
    enabled: boolean;
    name: string;
    modelSlug: string;
    useKnowledge: boolean;
    historyLimit: number;
    humanPauseMinutes: number;
    fallbackMessage: string;
    systemPrompt: string;
    temperature: number;
    maxTokens: number;
    updatedAt?: string;
}

export interface BusinessHours { tz: string; start: string; end: string; days: number[] }

export interface SmartAssistantProfile {
    purpose?: string;
    personality?: string;
    tone?: string;
    language?: string;
    autoDetectLanguage?: boolean;
    groupWindowSeconds?: number;
    businessHours?: BusinessHours | null;
    outsideHoursMessage?: string;
    escalationKeywords?: string[];
    handoffMessage?: string;
    dailyReplyLimit?: number | null;
}

export interface SmartLine {
    id: string;
    clubId: string;
    displayName: string;
    phoneNumber: string | null;
    status: 'draft' | 'active' | 'paused' | 'error';
    statusLabel: string;
    lastVerifiedAt: string | null;
    lastInboundAt: string | null;
    lastOutboundAt: string | null;
    lastError: string | null;
    type: 'meta_cloud' | 'evolution_qr';
    typeLabel: string;
    purpose: string;
    purposeLabel: string;
    entityType: string | null;
    entityId: string | null;
    entityName: string | null;
    description: string | null;
    ownerUserId: string | null;
    ownerName: string | null;
    createdBy?: string | null;
    assistant: SmartAssistantProfile;
    probePending: { code: string; issuedAt: string } | null;
    sources: string[];
    simulatedAt: string | null;
    realTestAt: string | null;
    activatedAt: string | null;
    session: SmartSession | null;
    agentConfig: SmartAgentConfig | null;
}

export interface SmartCatalog {
    clubId: string;
    role: string;
    roleLabel: string;
    permissions: Record<string, boolean>;
    purposes: Record<string, { label: string; entity: string | null }>;
    connectionTypes: Record<string, { label: string; short: string; official: boolean; help: string }>;
    sessionStates: Record<string, { label: string; tone: string; canReply: boolean; alert: boolean }>;
    roles: Record<string, { label: string; rank: number }>;
    entrySections: Record<string, { label: string; hint: string }>;
    sourceTypes: Record<string, { tier: number; label: string }>;
    knowledgeTiers: Record<string, { label: string }>;
    qrTtlSeconds: number;
    maxGroupWindowSeconds: number;
    evolutionConfigured: boolean;
    policy: {
        maxConnections: number; maxAssistants: number; dailyAiReplies: number; allowedModels: string[];
        qrAuthorized: boolean; metaAllowed: boolean; retentionDays: number; suspended: boolean; plan: string;
    };
}

export interface KnowledgeEntry {
    id: string;
    section: string;
    title: string;
    content: string;
    status: 'draft' | 'approved' | 'archived';
    sourceNote: string | null;
    validFrom: string | null;
    validUntil: string | null;
    approvedAt: string | null;
    updatedAt: string;
}

export interface LineMetrics {
    received: number; sent: number; contacts: number; aiReplies: number; otherReplies: number;
    humanPaused?: number; failed: number; avgReplyMs: number | null; conversations: number;
    pendingHuman: number; resolved: number; escalated: number; aiCalls: number; aiTokens: number; aiCostUsd: number | null;
}

export const MODEL_LABELS: Record<string, string> = {
    'gemini-2.5-flash': 'Gemini 2.5 Flash (rápido, recomendado)',
    'gemini-2.5-pro': 'Gemini 2.5 Pro (razonamiento avanzado)',
    'gpt-4o-mini': 'GPT-4o mini (legado)',
    'gpt-4o': 'GPT-4o (legado)',
};
