import { useState } from 'react';
import { MessageCircle, ShieldCheck } from 'lucide-react';
import type { SmartLine } from './types';

/**
 * La foto del perfil de WhatsApp de una línea. La URL es del CDN de WhatsApp y
 * VENCE: si no carga, se muestra el ícono en vez de una imagen rota.
 */
export default function LineAvatar({ line, size = 48 }: { line: SmartLine | null; size?: number }) {
    const [broken, setBroken] = useState(false);
    const src = line?.session?.profilePicUrl || null;
    const style = { width: size, height: size };
    if (src && !broken) {
        return <img src={src} alt="" style={style} className="shrink-0 rounded-2xl object-cover" onError={() => setBroken(true)} referrerPolicy="no-referrer" />;
    }
    return (
        <span style={style} className={`flex shrink-0 items-center justify-center rounded-2xl ${line?.type === 'meta_cloud' ? 'bg-sky-50 text-sky-700' : 'bg-emerald-50 text-emerald-600'}`}>
            {line?.type === 'meta_cloud' ? <ShieldCheck className="w-5 h-5" /> : <MessageCircle className="w-5 h-5" />}
        </span>
    );
}
