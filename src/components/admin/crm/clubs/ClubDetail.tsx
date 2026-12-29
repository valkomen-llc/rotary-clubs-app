// La ficha completa de un club, sus clubes relacionados y su historial.
import { useEffect, useState } from 'react';
import { ExternalLink, ImageUp, Loader2, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { CLUB_STATUS, CLUB_TYPES, myRotaryUrl } from '../../../../../server/lib/rotaryClubCardSpec.js';
import type { CardData, Sponsor } from '../../../../../server/lib/rotaryClubCardSpec.js';
import ClubForm from './ClubForm';
import { imageToJpeg } from './clubsApi';
import type { ClubCard, ClubsApi, HistoryItem } from './clubsApi';

const ACTION: Record<string, string> = { my_rotary_import: 'Importado', my_rotary_update: 'Actualizado desde My Rotary', my_rotary_edit: 'Corregido a mano', my_rotary_remove: 'Quitado de los clubes' };
const day = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
const action = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-bold border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50';

interface Props {
    api: ClubsApi; card: ClubCard; known: Set<string>; onClose: () => void; onChanged: () => void;
    onUpdate: (images?: string[]) => void; onAdd: (links: string[]) => void;
}

export default function ClubDetail({ api, card, known, onClose, onChanged, onUpdate, onAdd }: Props) {
    const [history, setHistory] = useState<HistoryItem[] | null>(null);
    const [draft, setDraft] = useState<CardData | null>(null);
    const [busy, setBusy] = useState(false);
    const d = card.data;

    useEffect(() => {
        let alive = true;
        api.detail(card.id).then(r => { if (alive) setHistory(r.history); }).catch(() => { if (alive) setHistory([]); });
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [card.id, card.verifiedAt, card.data]);

    const run = async (fn: () => Promise<unknown>, done: string) => {
        setBusy(true);
        try { await fn(); toast.success(done); onChanged(); return true; } catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(false); }
    };
    const save = async () => { if (draft && await run(() => api.edit(card.id, draft), 'Ficha corregida')) setDraft(null); };
    const remove = async () => {
        if (!window.confirm(`¿Quitar «${d.name}» de los clubes? Saldrá de sus listas inteligentes. El contacto del CRM se conserva.`)) return;
        if (await run(() => api.remove(card.id), 'Club quitado')) onClose();
    };
    const capture = async (files: FileList | null) => {
        if (!files?.length) return;
        try { onUpdate(await Promise.all([...files].slice(0, 3).map(imageToJpeg))); } catch (e) { toast.error((e as Error).message); }
    };
    const facts: [string, string | number | null][] = [
        ['Nº de club', d.clubNumber], ['Distrito', d.district], ['Fundado en', d.foundedYear], ['Lugar', [d.city, d.state, d.country].filter(Boolean).join(', ')],
        ['Idioma', d.language], ['Teléfono', d.phone],
    ];
    const sponsors = (items: Sponsor[]) => items.map(s => {
        const url = myRotaryUrl(s.uuid);
        const canAdd = url && s.status === 'active' && !known.has(s.uuid || '');
        return (
            <li key={`${s.name}-${s.uuid}`} className="flex items-center justify-between gap-2 py-1">
                <span>{s.name} <span className="text-gray-500">({CLUB_TYPES[s.type]}{s.status === 'terminated' ? ', dado de baja' : ''})</span></span>
                {canAdd && <button type="button" onClick={() => onAdd([url])} className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-rotary-blue"><Plus className="w-3.5 h-3.5" /> Agregar</button>}
            </li>
        );
    });

    return (
        <section aria-label={`Ficha de ${d.name}`} className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-5 text-sm">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h3 className="text-lg font-bold text-gray-900">{d.name}</h3>
                    <p className="text-gray-600">{CLUB_TYPES[d.type]} · {CLUB_STATUS[d.status]} · Verificado el {day(card.verifiedAt)} (período {card.verifiedPeriod})</p>
                </div>
                <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 text-gray-500 hover:text-gray-800"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex flex-wrap gap-2">
                {card.url && <button type="button" className={action} disabled={busy} onClick={() => onUpdate()}><RefreshCw className="w-4 h-4" /> Actualizar desde My Rotary</button>}
                {card.url && <a className={action} href={card.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-4 h-4" /> Ver en My Rotary</a>}
                <label className={`${action} cursor-pointer focus-within:ring-2 focus-within:ring-rotary-blue`}><ImageUp className="w-4 h-4" /> Actualizar con captura
                    <input type="file" multiple accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => { capture(e.target.files); e.target.value = ''; }} /></label>
                <button type="button" className={action} disabled={busy} onClick={() => setDraft(draft ? null : d)}><Pencil className="w-4 h-4" /> Corregir</button>
                <button type="button" className={`${action} text-red-700`} disabled={busy} onClick={remove}><Trash2 className="w-4 h-4" /> Quitar</button>
            </div>
            {!card.url && <p className="text-amber-800 bg-amber-50 rounded-lg px-3 py-2">Falta el enlace de My Rotary de este club. Pégalo en «Agregar clubes» y se unirá a esta ficha.</p>}

            {draft ? (
                <div className="space-y-4">
                    <ClubForm data={draft} onChange={setDraft} />
                    <div className="flex gap-2">
                        <button type="button" onClick={save} disabled={busy} className="inline-flex items-center gap-2 bg-rotary-blue text-white px-5 py-2 rounded-lg font-bold disabled:opacity-50">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Guardar corrección</button>
                        <button type="button" onClick={() => setDraft(null)} className="px-4 py-2 font-bold text-gray-600">Cancelar</button>
                    </div>
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-5">
                    <dl className="grid grid-cols-[8rem_1fr] gap-y-2 content-start">
                        {facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-gray-500">{k}</dt><dd className="text-gray-900">{v}</dd></div>)}
                        {d.email && <><dt className="text-gray-500">Correo</dt><dd className="break-all"><a className="text-rotary-blue underline" href={`mailto:${d.email}`}>{d.email}</a></dd></>}
                        {d.website && <><dt className="text-gray-500">Sitio web</dt><dd className="break-all"><a className="text-rotary-blue underline" href={d.website} target="_blank" rel="noopener noreferrer">{d.website.replace(/^https?:\/\//, '')}</a></dd></>}
                    </dl>
                    <div className="space-y-4">
                        {d.meetings.map((m, i) => (
                            <div key={i}>
                                <h4 className="font-bold text-gray-900">{m.name || 'Reunión'}</h4>
                                <p className="text-gray-800">{[[m.weekday, m.time].filter(Boolean).join(' '), m.mode, m.language].filter(Boolean).join(' · ')}</p>
                                <p className="text-gray-800">{[m.place, m.address, m.city, m.postalCode].filter(Boolean).join(', ')}</p>
                                {m.notes && <p className="text-gray-600 whitespace-pre-line">{m.notes}</p>}
                            </div>
                        ))}
                        {d.sponsoredBy.length > 0 && <div><h4 className="font-bold text-gray-900">Patrocinado por</h4><ul>{sponsors(d.sponsoredBy)}</ul></div>}
                        {d.sponsorOf.length > 0 && <div><h4 className="font-bold text-gray-900">Patrocina a</h4><ul>{sponsors(d.sponsorOf)}</ul></div>}
                    </div>
                </div>
            )}

            {history && history.length > 0 && (
                <details>
                    <summary className="font-bold text-gray-900 cursor-pointer">Historial ({history.length})</summary>
                    <ul className="mt-2 space-y-3">
                        {history.map((h, i) => (
                            <li key={i}>
                                <p className="text-gray-700"><strong>{ACTION[h.action] || h.action}</strong> · {day(h.createdAt)} · Período {h.period}{h.actorName ? ` · ${h.actorName}` : ''}</p>
                                {h.action !== 'my_rotary_import' && <ul className="text-gray-600 break-words">{h.changes.map(c => <li key={c.field}>{c.label}: {c.from || 'vacío'} → {c.to || 'vacío'}</li>)}</ul>}
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </section>
    );
}
