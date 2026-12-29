// Actualizar desde My Rotary: lee club por club, muestra el antes y el después y aplica lo aprobado.
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { FieldKey } from '../../../../../server/lib/rotaryClubCardSpec.js';
import { plural } from './clubsApi';
import type { CheckResult, ClubCard, ClubsApi } from './clubsApi';

interface Row { card: ClubCard; result?: CheckResult; picked: FieldKey[]; error?: string; done?: boolean }
interface Props { api: ClubsApi; cards: ClubCard[]; images?: string[]; onClose: () => void; onChanged: () => void }

export default function ClubUpdates({ api, cards, images, onClose, onChanged }: Props) {
    const [rows, setRows] = useState<Row[]>(() => cards.map(card => ({ card, picked: [] })));
    const [read, setRead] = useState(0);
    const [saving, setSaving] = useState(false);
    const alive = useRef(true);
    const patch = (id: string, p: Partial<Row>) => setRows(v => v.map(r => (r.card.id === id ? { ...r, ...p } : r)));

    useEffect(() => {
        alive.current = true;
        (async () => {
            for (const card of cards) {
                if (!alive.current) return;
                try {
                    const result = await api.check(card.id, images);
                    // Lo corregido a mano no se marca: se cambia sólo si la persona lo elige.
                    patch(card.id, { result, picked: result.changes.filter(c => !c.locked).map(c => c.field) });
                } catch (e) { patch(card.id, { error: (e as Error).message }); }
                setRead(n => n + 1);
            }
            if (alive.current) onChanged();
        })();
        return () => { alive.current = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const loading = read < cards.length;
    const changed = rows.filter(r => r.result?.changes.length && !r.done);
    const failed = rows.filter(r => r.error);
    const same = rows.filter(r => r.result && !r.result.changes.length).length;
    const ready = changed.filter(r => r.picked.length);

    const apply = async () => {
        setSaving(true);
        let n = 0;
        for (const r of ready) {
            if (!r.result) continue;
            try { await api.apply(r.card.id, { fields: r.picked, fresh: r.result.fresh, uuid: r.result.uuid, source: r.result.source }); patch(r.card.id, { done: true, error: undefined }); n += 1; } catch (e) { patch(r.card.id, { error: (e as Error).message }); }
        }
        setSaving(false);
        if (n) { toast.success(plural(n, 'club actualizado', 'clubes actualizados')); onChanged(); }
    };

    return (
        <section aria-label="Actualizar desde My Rotary" className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h3 className="text-base font-bold text-gray-900">Actualizar desde My Rotary</h3>
                    <p role="status" className="text-sm text-gray-600 flex items-center gap-2">
                        {loading ? <><Loader2 className="w-4 h-4 animate-spin" /> Leyendo {Math.min(read + 1, cards.length)} de {cards.length}…</>
                            : [changed.length && `${plural(changed.length, 'club con cambios', 'clubes con cambios')}`, same && `${plural(same, 'club sin cambios', 'clubes sin cambios')}`, failed.length && `${plural(failed.length, 'no se pudo leer', 'no se pudieron leer')}`].filter(Boolean).join(' · ') || 'Todo al día.'}
                    </p>
                </div>
                <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 text-gray-500 hover:text-gray-800"><X className="w-5 h-5" /></button>
            </div>
            {changed.map(r => (
                <div key={r.card.id} className="border border-gray-200 rounded-lg p-3 sm:p-4">
                    <p className="text-sm font-bold text-gray-900 mb-2">{r.card.data.name}</p>
                    <ul className="space-y-2">
                        {r.result?.changes.map(c => (
                            <li key={c.field}>
                                <label className="flex items-start gap-3 text-sm cursor-pointer">
                                    <input type="checkbox" className="mt-1" checked={r.picked.includes(c.field)} onChange={e => patch(r.card.id, { picked: e.target.checked ? [...r.picked, c.field] : r.picked.filter(x => x !== c.field) })} />
                                    <span className="min-w-0">
                                        <span className="font-bold text-gray-700">{c.label}</span>
                                        {c.locked && <span className="ml-2 text-xs font-bold text-amber-800">Corregido a mano</span>}
                                        <span className="block break-words whitespace-pre-line"><span className="text-gray-500 line-through">{c.from || 'Vacío'}</span> <ArrowRight className="inline w-3.5 h-3.5 text-gray-500" /> <span className="text-gray-900">{c.to || 'Vacío'}</span></span>
                                    </span>
                                </label>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
            {failed.length > 0 && <ul className="text-sm text-red-700 space-y-1">{failed.map(r => <li key={r.card.id}><strong>{r.card.data.name}:</strong> {r.error}</li>)}</ul>}
            {changed.length > 0 && (
                <button type="button" onClick={apply} disabled={loading || saving || !ready.length} className="inline-flex items-center gap-2 bg-rotary-blue text-white px-5 py-2 rounded-lg font-bold text-sm hover:bg-sky-800 disabled:opacity-50">
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />} Aplicar lo marcado
                </button>
            )}
        </section>
    );
}
