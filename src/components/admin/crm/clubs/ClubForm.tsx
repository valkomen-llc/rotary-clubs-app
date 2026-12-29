// Los datos de una ficha, editables: al revisar una importación y al corregir a mano.
import { CLUB_STATUS, CLUB_TYPES, FIELD_LABEL } from '../../../../../server/lib/rotaryClubCardSpec.js';
import type { CardData, FieldKey, Meeting, Sponsor } from '../../../../../server/lib/rotaryClubCardSpec.js';

type TextKey = Exclude<FieldKey, 'type' | 'status' | 'meetings' | 'sponsoredBy' | 'sponsorOf'>;
const TEXT: TextKey[] = ['name', 'clubNumber', 'district', 'foundedYear', 'country', 'state', 'city', 'language', 'email', 'phone', 'website'];
const NUMERIC: TextKey[] = ['clubNumber', 'district', 'foundedYear'];
const MEETING: { key: 'name' | 'weekday' | 'time' | 'mode' | 'language' | 'place' | 'address' | 'city'; label: string }[] = [
    { key: 'name', label: 'Nombre de la reunión' }, { key: 'weekday', label: 'Día' }, { key: 'time', label: 'Hora' }, { key: 'mode', label: 'Modalidad' },
    { key: 'language', label: 'Idioma' }, { key: 'place', label: 'Lugar' }, { key: 'address', label: 'Dirección' }, { key: 'city', label: 'Ciudad' },
];
const label = 'block text-xs font-bold text-gray-600 mb-1';
const input = 'w-full px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white focus:ring-2 focus:ring-rotary-blue outline-none';

export const SponsorList = ({ items }: { items: Sponsor[] }) => (
    <ul className="space-y-0.5">
        {items.map(s => <li key={`${s.name}-${s.uuid || s.type}`}>{s.name} <span className="text-gray-500">({CLUB_TYPES[s.type]}{s.status === 'terminated' ? ', dado de baja' : ''})</span></li>)}
    </ul>
);

export default function ClubForm({ data, onChange }: { data: CardData; onChange: (d: CardData) => void }) {
    const set = (key: FieldKey, value: unknown) => onChange({ ...data, [key]: value } as CardData);
    const setMeeting = (i: number, key: keyof Meeting, value: string) => set('meetings', data.meetings.map((m, j) => (j === i ? { ...m, [key]: value } : m)));
    return (
        <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {TEXT.map(k => (
                    <label key={k}>
                        <span className={label}>{FIELD_LABEL[k]}</span>
                        <input className={input} value={data[k] ?? ''} inputMode={NUMERIC.includes(k) ? 'numeric' : undefined} onChange={e => set(k, e.target.value)} />
                    </label>
                ))}
                <label><span className={label}>{FIELD_LABEL.type}</span>
                    <select className={input} value={data.type} onChange={e => set('type', e.target.value)}>{Object.entries(CLUB_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label><span className={label}>{FIELD_LABEL.status}</span>
                    <select className={input} value={data.status} onChange={e => set('status', e.target.value)}>{Object.entries(CLUB_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            </div>
            {data.meetings.map((m, i) => (
                <fieldset key={i} className="border border-gray-200 rounded-lg p-3">
                    <legend className="px-1 text-xs font-bold text-gray-700">Reunión{data.meetings.length > 1 ? ` ${i + 1}` : ''}</legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {MEETING.map(f => <label key={f.key}><span className={label}>{f.label}</span><input className={input} value={m[f.key]} onChange={e => setMeeting(i, f.key, e.target.value)} /></label>)}
                        <label className="sm:col-span-2 lg:col-span-4"><span className={label}>Notas</span><textarea rows={2} className={input} value={m.notes} onChange={e => setMeeting(i, 'notes', e.target.value)} /></label>
                    </div>
                </fieldset>
            ))}
            {(data.sponsoredBy.length > 0 || data.sponsorOf.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-gray-800">
                    {data.sponsoredBy.length > 0 && <div><p className={label}>Patrocinado por</p><SponsorList items={data.sponsoredBy} /></div>}
                    {data.sponsorOf.length > 0 && <div><p className={label}>Patrocina a</p><SponsorList items={data.sponsorOf} /></div>}
                </div>
            )}
        </div>
    );
}
