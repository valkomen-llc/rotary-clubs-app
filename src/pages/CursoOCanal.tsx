// /cursos/:slug — un curso del LMS o un canal de CURSOS (v4.1426).
//
// El prefijo /cursos es de la biblioteca de Cursos y capacitaciones (LMS,
// v4.1302) y, desde v4.1426, también de los canales de capacitación de tipo
// «cursos». Se pregunta UNA vez al servidor: si el slug es un canal de cursos
// publicado del sitio, se muestra el canal; en cualquier otro caso (también
// si la pregunta falla) sigue la ficha del curso del LMS, como siempre.
// El servidor impide que un canal de cursos tome el slug de un curso del LMS
// del mismo sitio, así que los dos no compiten por la misma dirección.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useClub } from '../contexts/ClubContext';
import { fetchTraining } from '../lib/trainingChannel';
import CapacitacionCanal, { type Resolved } from './CapacitacionCanal';
import CursoPublico from './CursoPublico';

const CursoOCanal = () => {
    const { slug = '' } = useParams();
    const { club } = useClub();
    const [resolved, setResolved] = useState<Resolved | 'lms' | null>(null);

    useEffect(() => {
        if (!slug) return;
        if (!club?.id) { setResolved(null); return; }
        let alive = true;
        setResolved(null);
        fetchTraining('public/resolve', { clubId: club.id, slug })
            .then(res => {
                if (!alive) return;
                setResolved(res?.kind === 'channel' && res?.mode === 'cursos' ? { kind: 'channel', mode: 'cursos', base: res.base } : 'lms');
            })
            .catch(() => { if (alive) setResolved('lms'); });
        return () => { alive = false; };
    }, [club?.id, slug]);

    if (!resolved) {
        return (
            <div className="flex min-h-[60vh] items-center justify-center">
                <div className="h-10 w-10 animate-spin rounded-full border-4 border-sky-200 border-t-rotary-blue" />
            </div>
        );
    }
    if (resolved === 'lms') return <CursoPublico />;
    return <CapacitacionCanal preResolved={resolved} />;
};

export default CursoOCanal;
