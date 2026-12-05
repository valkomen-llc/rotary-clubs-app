// La portada de un curso, de un módulo o de un material — v4.1427
//
// En «Cursos y contenidos» cada curso, cada módulo y cada material (las
// lecciones «Módulo 1…7» del canal de Cali Pance) puede llevar su carátula.
// Las dos formas de poner una imagen de siempre (regla v4.700): SUBIR un
// archivo nuevo —por `uploadMediaFiles`, el único camino a la Biblioteca
// (v4.784), y a la RAÍZ, no a la carpeta del canal: una imagen dentro de la
// carpeta de un curso la detectaría la sincronización como un material más—
// o ELEGIR una que ya está en la Biblioteca. También las portadas de la
// carpeta de la fuente y una dirección escrita a mano.
//
// Sólo se guarda la DIRECCIÓN de la imagen: el archivo del curso no se toca.
import { useRef, useState } from 'react';
import { ImageIcon, Images, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { uploadMediaFiles, IMAGE_ACCEPT } from '../../lib/mediaUpload';
import { campo, btnPrimario, btnSecundario, Campo, Dialogo } from '../learning/learningUi';

export interface CoverTarget {
    kind: 'course' | 'module' | 'item';
    id: string;
    title: string;
    url: string;
    /** Lo que se ve si no se elige nada (la miniatura del video de la Biblioteca). */
    fallbackUrl?: string | null;
}

interface Props {
    target: CoverTarget;
    busy: boolean;
    clubId?: string | null;
    suggestions: { id: string; title: string; url: string }[];
    onChange: (url: string) => void;
    onPickFromLibrary: () => void;
    onSave: () => void;
    onClose: () => void;
}

const WHAT: Record<CoverTarget['kind'], string> = { course: 'del curso', module: 'del módulo', item: 'de la lección' };
const WHERE: Record<CoverTarget['kind'], string> = {
    course: 'Se ve en la tarjeta del curso, en la página del canal.',
    module: 'Se ve junto al nombre del módulo en el contenido del curso.',
    item: 'Se ve en la lista «Contenido del curso» y como imagen del video antes de reproducirlo.',
};

const CoverDialog = ({ target, busy, clubId, suggestions, onChange, onPickFromLibrary, onSave, onClose }: Props) => {
    const [uploading, setUploading] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);
    const preview = target.url || target.fallbackUrl || '';

    const upload = async (files: FileList | null) => {
        const file = files?.[0];
        if (!file) return;
        setUploading(true);
        try {
            const r = await uploadMediaFiles([file], { clubId: clubId || null, folderId: null, maxDimension: 2400 });
            if (r.failed[0]) toast.error(`${r.failed[0].name}: ${r.failed[0].reason}`);
            if (r.uploaded[0]?.url) onChange(r.uploaded[0].url);
        } catch (e: any) {
            toast.error(e?.message || 'No se pudo subir la imagen.');
        } finally {
            setUploading(false);
            if (fileRef.current) fileRef.current.value = '';
        }
    };

    return (
        <Dialogo wide title={`Portada ${WHAT[target.kind]} «${target.title}»`} onClose={onClose}
            footer={<><button type="button" className={btnSecundario} onClick={onClose}>Cancelar</button><button type="button" className={btnPrimario} disabled={busy || uploading} onClick={onSave}>Guardar portada</button></>}>
            <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_260px]">
                <div className="space-y-3">
                    <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-gray-50">
                        {preview
                            ? <img src={preview} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                            : <span className="flex flex-col items-center gap-1 text-sm text-gray-400"><ImageIcon className="h-7 w-7" /> Sin portada</span>}
                        {!target.url && target.fallbackUrl && <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">Miniatura automática</span>}
                        {uploading && <span className="absolute inset-0 flex items-center justify-center bg-white/70"><Loader2 className="h-6 w-6 animate-spin text-rotary-blue" /></span>}
                    </div>
                    <p className="text-xs text-gray-500">{WHERE[target.kind]} Proporción recomendada 16:9 (por ejemplo, 1600 × 900).</p>
                </div>
                <div className="space-y-3">
                    <label className={`${btnSecundario} w-full cursor-pointer justify-center`}>
                        <Upload className="h-4 w-4" /> Subir imagen
                        <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" disabled={uploading} onChange={e => upload(e.target.files)} />
                    </label>
                    <button type="button" className={`${btnSecundario} w-full justify-center`} onClick={onPickFromLibrary}><Images className="h-4 w-4" /> Elegir de la Biblioteca</button>
                    {target.url && <button type="button" className="w-full text-center text-xs font-semibold text-rose-600 hover:underline" onClick={() => onChange('')}>Quitar portada</button>}
                    <Campo label="O la dirección de una imagen"><input className={campo} value={target.url} onChange={e => onChange(e.target.value)} placeholder="https://…" /></Campo>
                </div>
            </div>
            {suggestions.length > 0 && (
                <div className="mt-4">
                    <p className="mb-2 text-xs font-semibold text-gray-600">Portadas de la carpeta de la fuente</p>
                    <div className="flex flex-wrap gap-2">
                        {suggestions.map(cv => (
                            <button key={cv.id} type="button" title={cv.title} onClick={() => onChange(cv.url)} className={`overflow-hidden rounded-lg border-2 ${target.url === cv.url ? 'border-rotary-blue' : 'border-transparent'}`}>
                                <img src={cv.url} alt={cv.title} referrerPolicy="no-referrer" loading="lazy" className="h-16 w-28 bg-gray-100 object-cover" />
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </Dialogo>
    );
};

export default CoverDialog;
