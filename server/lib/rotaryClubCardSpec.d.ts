export type FieldKey = 'name' | 'type' | 'status' | 'clubNumber' | 'district' | 'foundedYear' | 'country' | 'state' | 'city' | 'email' | 'phone'
    | 'website' | 'language' | 'meetings' | 'sponsoredBy' | 'sponsorOf';
export interface Meeting { name: string; weekday: string; time: string; language: string; mode: string; place: string; address: string; city: string; postalCode: string; notes: string; lat: number | null; lng: number | null }
export interface Sponsor { name: string; type: string; status: string; uuid: string | null }
export interface CardData {
    name: string; type: string; status: string; clubNumber: string; district: number | null; foundedYear: number | null; country: string; state: string; city: string;
    email: string; phone: string; website: string; language: string; meetings: Meeting[]; sponsoredBy: Sponsor[]; sponsorOf: Sponsor[];
}
export interface FieldChange { field: FieldKey; label: string; from: string; to: string; locked?: boolean }
export interface ClubFilter { countries?: string[]; states?: string[]; cities?: string[]; districts?: string[]; languages?: string[]; types?: string[]; near?: { lat: number; lng: number; km: number; label: string } }
export const CARD_FIELDS: { key: FieldKey; label: string }[];
export const FIELD_LABEL: Record<FieldKey, string>;
export const CLUB_TYPES: Record<string, string>;
export const CLUB_STATUS: Record<string, string>;
export const FILTER_KEYS: { key: Exclude<keyof ClubFilter, 'near'>; field: FieldKey }[];
export const parseClubLinks: (text: string) => { uuids: string[]; ignored: string[] };
export const myRotaryUrl: (uuid: string | null) => string | null;
export const plain: (v: unknown) => string;
export const describeField: (key: FieldKey, value: unknown) => string;
export const coordsOf: (card: CardData) => { lat: number; lng: number } | null;
export const isEmptyFilter: (f: ClubFilter) => boolean;
export const matchesFilter: (card: CardData, filter: ClubFilter) => boolean;
export const describeFilter: (f: ClubFilter) => string;
