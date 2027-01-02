export const ALLOWED_MY_ROTARY_HOST: string;
export const DEFAULT_PAGE_SIZE: number;
export const MAX_SEARCH_PAGES: number;

export const MY_ROTARY_CLUB_TYPES: Array<{ value: string; label: string }>;
export const MY_ROTARY_WEEKDAYS: Array<{ value: string; label: string }>;
export const MY_ROTARY_MEETING_FORMATS: Array<{ value: string; label: string }>;
export const MY_ROTARY_LANGUAGES: Array<{ code: string; value: string; label: string }>;

export interface MyRotarySearchCriteria {
    mode: 'url' | 'form';
    searchUrl: string;
    clubName: string;
    meetingLocation: string;
    city: string;
    country: string;
    latitude: number | null;
    longitude: number | null;
    radiusKm: number;
    distance: number;
    distanceUnit: 'km' | 'mi';
    clubType: string;
    rotaractType: string;
    meetingDay: string;
    meetingFormat: string;
    meetingLanguage: string;
}

export type CrmMatchStatus = 'new' | 'existing' | 'existing_no_url' | 'possible_match';

export interface MyRotarySearchItem {
    uuid: string | null;
    url: string | null;
    name: string;
    fullName: string;
    clubType: 'rotary' | 'rotaract' | 'satellite' | 'interact' | 'other';
    clubTypeLabel: string;
    city: string;
    state: string;
    country: string;
    district: number | null;
    clubNumber: string;
    meetingDay: string;
    meetingTime: string;
    meetingFormat: string;
    language: string;
    latitude: number | null;
    longitude: number | null;
    searchUrl: string;
    extractedAt: string;
    pageFound: number;
    crmStatus?: CrmMatchStatus;
    matchReason?: string | null;
    matchedCardId?: string | null;
    matchedProfileId?: string | null;
    matchedClubName?: string | null;
    matchedUrl?: string | null;
}

export interface SearchRunDiff {
    addedCount: number;
    removedCount: number;
    unchangedCount: number;
    added: MyRotarySearchItem[];
    removed: MyRotarySearchItem[];
}

export function parseMyRotarySearchUrl(rawUrl: string): { ok: true; criteria: MyRotarySearchCriteria } | { ok: false; error: string };
export function buildMyRotarySearchUrl(criteria: Partial<MyRotarySearchCriteria>): string;
export function buildFindClubsPayload(criteria: Partial<MyRotarySearchCriteria>): Record<string, unknown>;
export function normalizeSearchResultItem(raw: Record<string, unknown>, meta?: { pageFound?: number; searchUrl?: string; extractedAt?: string }): MyRotarySearchItem;
export function deduplicateSearchResults(items: MyRotarySearchItem[]): { items: MyRotarySearchItem[]; duplicatesRemoved: number };
export function diffSearchRuns(previousItems: MyRotarySearchItem[], currentItems: MyRotarySearchItem[]): SearchRunDiff;
export function formatLinksForCopy(items: MyRotarySearchItem[], opts?: { includeNames?: boolean }): string;
export function parseMultiCityInput(rawText: string, countryNames?: string[]): { cities: string[]; detectedCountry: string | null };
