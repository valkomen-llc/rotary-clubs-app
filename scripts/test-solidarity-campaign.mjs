// ════════════════════════════════════════════════════════════════════
// «Rotario ayuda a Rotario» — plazo hasta el 23 de diciembre de 2026 (v4.1453–v4.1454)
//
//   npm run test:solidarity
//
// Comprueba el CRITERIO de `src/lib/solidarityCampaign.ts` y su espejo del
// servidor: la fecha límite única (23 de diciembre de 2026; selección el 26), la actualización al
// leer de lo guardado con las fechas anteriores, la fase y el contador, la
// línea de tiempo con un hito sin fecha, y que no quede ninguna fecha de
// cierre anterior en lo que se pinta. Sin base, credenciales ni red.
// ════════════════════════════════════════════════════════════════════

import { readFileSync } from 'node:fs';

let ok = 0; const malos = [];
const check = (n, cond, extra = '') => {
    if (cond) { ok++; console.log(`  ✓ ${n}`); }
    else { malos.push(n); console.log(`  ✗ ${n}${extra ? ` — ${extra}` : ''}`); }
};
const grupo = t => console.log(`\n${t}`);

let S = null;
try {
    const { build } = await import('esbuild');
    const out = await build({
        entryPoints: ['src/lib/solidarityCampaign.ts'], bundle: true, write: false,
        format: 'esm', platform: 'neutral', logLevel: 'silent',
    });
    S = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
} catch {
    console.log('⚠ Se omite: falta esbuild.  npm i --no-save esbuild');
    process.exit(0);
}

const OLD_DATES = /16 de diciembre|19 de diciembre|2026-12-16|16 de noviembre|30 de enero|2027-01-30|Próximamente|por confirmar/i;
const at = iso => new Date(`${iso}T17:00:00Z`); // mediodía en Bogotá

// Lo que había guardado en producción antes de la ampliación (fábrica v4.1422).
const LEGACY = {
    estado: { publicacion: 'publicada', fase: 'auto', cierreTexto: '… se realizará el 19 de diciembre de 2026.' },
    hero: { titulo: 'Hoy, quienes siempre ayudan, necesitan de nosotros.', ctaSecundarioUrl: 'https://cdn.example.org/presentacion-v2.pdf' },
    participar: { monto: '$50.000 COP', pasos: [{ titulo: 'Realiza tu aporte', texto: 'x' }] },
    reconocimiento: { seleccion: '19 de diciembre de 2026', nota: 'La selección se realizará tomando como referencia la Lotería de Boyacá.' },
    fechas: { titulo: 'Fechas importantes', limite: '2026-12-16', items: [{ titulo: '16 de diciembre de 2026', texto: 'Fecha límite' }] },
    banco: { validado: false, entidad: 'Banco de Occidente', tipo: 'Cuenta de ahorros', numero: '019848365', titular: 'Colrotarios', nit: '805.007.478-9' },
    faq: { titulo: 'Preguntas frecuentes', items: [
        { pregunta: '¿Hasta cuándo puedo participar?', respuesta: 'La fecha límite … es el 16 de diciembre de 2026.' },
        { pregunta: '¿Cómo funcionan los códigos de control?', respuesta: 'Cada socio activo cuenta con dos códigos preasignados…' },
        { pregunta: '¿Hay transmisión en vivo de la selección?', respuesta: 'Pregunta escrita a mano.' },
    ] },
    documentos: { titulo: 'Docs', items: [{ titulo: 'Presentación V3', descripcion: '', url: 'https://cdn.example.org/v3.pdf' }] },
    seo: { titulo: 'x', descripcion: 'Súmate… 16 de diciembre', ogTitulo: 'viejo', ogDescripcion: 'viejo', imagen: 'https://cdn.example.org/og.jpg' },
};

grupo('── La fecha única ─────────────────────────────────────────');
check('fábrica: fechas.limite = 2026-12-23', S.SOLIDARITY_DEFAULTS.fechas.limite === '2026-12-23');
check('formatFechaLarga', S.formatFechaLarga('2026-12-23') === '23 de diciembre de 2026');
const fresh = S.resolveSolidarityDates(S.mergeSolidarityContent(null));
check('el aviso dice la fecha en letras', fresh.aviso.fechaDestacada === '23 de diciembre de 2026');
check('el hito del cierre tiene la fecha ISO en `fecha`', fresh.fechas.items[1].fecha === '2026-12-23' && fresh.fechas.items[1].titulo === '23 de diciembre de 2026');
check('la meta description dice la fecha', fresh.seo.descripcion.startsWith('Ampliamos el plazo hasta el 23 de diciembre de 2026.'));
check('ningún {fecha_limite} sin resolver', !JSON.stringify(fresh).includes('{fecha_limite}'));
check('ninguna fecha anterior en la fábrica', !OLD_DATES.test(JSON.stringify(fresh)), JSON.stringify(fresh).match(OLD_DATES)?.[0]);
check('los tres correos', ['secretaria4281.2627@gmail.com', 'finanzas@colrotarios.org', 'caarango@comercializaresp.com'].every(c => fresh.reporte.correos.split('\n').includes(c)));
check('selección del benefactor el 26 de diciembre de 2026', fresh.reconocimiento.seleccion === '26 de diciembre de 2026' && fresh.fechas.items[2].fecha === '2026-12-26');
check('sin cantidad de códigos por socio', !/dos códigos/i.test(JSON.stringify(fresh)));
check('valor del aporte intacto', fresh.participar.monto === '$50.000 COP');

grupo('── Lo guardado con las fechas anteriores ─────────────────');
check('needsDeadlineExtension(legado)', S.needsDeadlineExtension(LEGACY));
check('needsDeadlineExtension(nada guardado) = false', !S.needsDeadlineExtension(null) && !S.needsDeadlineExtension({}));
const m = S.mergeSolidarityContent(LEGACY);
const r = S.resolveSolidarityDates(m);
check('limite pasa a 2026-12-23', m.fechas.limite === '2026-12-23');
check('ninguna fecha anterior visible', !OLD_DATES.test(JSON.stringify({ ...r, documentos: { ...r.documentos, retirados: [] } })), JSON.stringify(r).match(OLD_DATES)?.[0]);
check('queda en revisión 3 (al guardar ya no se repite)', m.estado.revision === '3' && !S.needsDeadlineExtension({ ...LEGACY, estado: { ...LEGACY.estado, revision: '3' } }));
check('se conserva la publicación', m.estado.publicacion === 'publicada');
check('la portada no cambia', m.hero.titulo === LEGACY.hero.titulo);
check('la pregunta escrita a mano se conserva al final', m.faq.items.at(-1).pregunta === '¿Hay transmisión en vivo de la selección?');
check('sin preguntas duplicadas', new Set(m.faq.items.map(q => q.pregunta)).size === m.faq.items.length);
check('la pregunta vieja de los dos códigos sale', !m.faq.items.some(q => q.pregunta === '¿Cómo funcionan los códigos de control?'));
check('documentos con fechas viejas retirados del público', m.documentos.items.length === 0 && m.documentos.retirados.length === 2 && m.hero.ctaSecundarioUrl === '');
check('datos bancarios oficiales → validados', m.banco.validado === true);
check('la imagen social guardada se conserva', m.seo.imagen === LEGACY.seo.imagen);
check('og:title nuevo', m.seo.ogTitulo === 'Rotario ayuda a Rotario — ¡Ampliamos el plazo!');
const cerrada = S.mergeSolidarityContent({ ...LEGACY, estado: { ...LEGACY.estado, fase: 'cerrada' } });
check('una campaña cerrada a mano por la fecha vieja vuelve a «auto»', cerrada.estado.fase === 'auto');
const editado = S.mergeSolidarityContent({ ...LEGACY, estado: { ...LEGACY.estado, revision: '3' }, fechas: { ...LEGACY.fechas, limite: '2027-02-15' } });
check('tras guardar, lo escrito a mano manda', editado.fechas.limite === '2027-02-15');
// Lo guardado con v4.1453 (revisión 2: 30 de enero) pasa al 23 de diciembre sin retirar documentos nuevos.
const rev2 = S.mergeSolidarityContent({ ...LEGACY, estado: { ...LEGACY.estado, revision: '2' }, fechas: { ...LEGACY.fechas, limite: '2027-01-30' } });
check('revisión 2 → 23 de diciembre, documentos conservados', rev2.fechas.limite === '2026-12-23' && rev2.documentos.items.length === 1 && rev2.reconocimiento.seleccion === '26 de diciembre de 2026');

grupo('── Fase, contador y línea de tiempo ──────────────────────');
check('16 dic 2026: activa', S.solidarityPhase(m, at('2026-12-16')) === 'activa');
check('17 dic 2026: sigue activa', S.solidarityPhase(m, at('2026-12-17')) === 'activa');
check('23 dic 2026: último día, activa', S.solidarityPhase(m, at('2026-12-23')) === 'activa' && S.daysUntilDeadline(m.fechas.limite, at('2026-12-23')) === 0);
check('24 dic 2026 en Bogotá: cerrada', S.solidarityPhase(m, new Date('2026-12-24T05:30:00Z')) === 'cerrada');
check('23 dic 23:59 Bogotá: aún abierta', S.solidarityPhase(m, new Date('2026-12-24T04:59:00Z')) === 'activa');
check('contador el 16 dic: 7 días', S.daysUntilDeadline(m.fechas.limite, at('2026-12-16')) === 7);
const st = S.timelineStates(r.fechas.items, at('2026-12-16'));
check('hitos el 16 dic: realizado, vigente, próximo, próximo', JSON.stringify(st) === JSON.stringify(['cumplido', 'en-curso', 'proximo', 'proximo']), JSON.stringify(st));
const st2 = S.timelineStates([{ titulo: 'x', fecha: '' }], at('2027-03-01'));
check('hito sin fecha nunca «cumplido»', st2[0] === 'por-confirmar');
check('el 27 dic la selección ya está realizada', S.timelineStates(r.fechas.items, at('2026-12-27'))[2] === 'cumplido');
check('mayo 2027 vigente hasta fin de mes', S.timelineStates([{ titulo: 'Mayo', fecha: '2027-05' }], at('2027-05-20'))[0] === 'en-curso');

grupo('── Espejo del servidor ───────────────────────────────────');
const srv = readFileSync('server/lib/solidarityCampaign.js', 'utf8');
const pick = (name) => srv.match(new RegExp(`${name}: (\`[^\`]*\`|'[^']*')`))?.[1].slice(1, -1);
for (const k of ['titulo', 'descripcion', 'ogTitulo', 'ogDescripcion']) {
    const v = pick(k)?.replace('${DEADLINE_TOKEN}', '{fecha_limite}');
    check(`seo.${k} igual en navegador y servidor`, v === S.SOLIDARITY_DEFAULTS.seo[k], v);
}
check("servidor: SOLIDARITY_DEADLINE = '2026-12-23'", srv.includes("SOLIDARITY_DEADLINE = '2026-12-23'") && srv.includes('CONTENT_REVISION = 3'));
check('servidor: lee la fila fechas', /section IN \([^)]*'fechas'/.test(srv));

console.log(`\n${ok} correctas, ${malos.length} con fallas`);
if (malos.length) process.exit(1);
