// Contactos y listados del Marketing por Correo (v4.1472) — sin base ni red.
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
import { normalizeEmail, normalizeContactRow, mergeDuplicates, splitCell, isListPublic, sendableSql } from '../server/lib/emailContactsSpec.js';

let bad = 0; let good = 0;
const ok = (name, cond, extra = '') => { if (cond) good++; else { bad++; console.error(`  ✗ ${name} ${extra}`); } };

// Se compila junto a node_modules para que resuelva papaparse y xlsx.
const tmp = `node_modules/.cache/contact-import-${process.pid}.mjs`;
mkdirSync('node_modules/.cache', { recursive: true });
await build({ entryPoints: ['src/lib/contactImport.ts'], bundle: true, format: 'esm', platform: 'node', outfile: tmp, external: ['papaparse', 'xlsx'] });
const ci = await import(`../${tmp}`).finally(() => rmSync(tmp, { force: true }));

for (const [raw, want] of [['  ANA@Club.org ', 'ana@club.org'], ['Ana <ana@club.org>', 'ana@club.org'], ['mailto:a@b.co', 'a@b.co'], ['a@b.co;', 'a@b.co'], ['a@b', ''], ['a@@b.co', ''], ['sin correo', ''], ['', ''], ['a@b.co, c@d.co', '']]) {
    ok(`correo «${raw}» en el servidor`, normalizeEmail(raw) === want, normalizeEmail(raw));
    ok(`correo «${raw}» en la pantalla (mismo criterio)`, ci.parseEmail(raw) === want, ci.parseEmail(raw));
}
const r1 = normalizeContactRow({ email: 'x@y.co', phone: '300 123 4567', name: ' Ana\n María ' }, { defaultCountry: 'Colombia' });
ok('teléfono colombiano sin indicativo → E.164', r1.contact.phone === '+573001234567', r1.contact.phone);
ok('nombre sin saltos de línea', r1.contact.name === 'Ana María');
const r2 = normalizeContactRow({ email: 'x@y.co', phone: '12' }, { defaultCountry: 'Colombia' });
ok('un teléfono malo no descarta el contacto', r2.ok && r2.phoneIgnored && r2.contact.phone === '');
ok('sin correo no entra y se dice por qué', normalizeContactRow({ name: 'Ana' }).reason === 'Sin correo electrónico');
const m = mergeDuplicates([{ email: 'a@b.co', name: '', phone: '', tags: ['x'], lists: ['L1'] }, { email: 'a@b.co', name: 'Ana', phone: '', tags: ['y'], lists: ['L2'] }]);
ok('repetidos: una persona con todo', m.contacts.length === 1 && m.duplicates === 1 && m.contacts[0].name === 'Ana' && m.contacts[0].lists.length === 2);
ok('una celda, varios listados', splitCell('Socios; Junta ,Socios').join('|') === 'Socios|Junta');
ok('listado interno no se muestra a la persona', !isListPublic({ metadata: '{"prefsHidden":true}' }) && isListPublic({ metadata: null }) && isListPublic({ metadata: 'no es json' }));
ok('la condición de envío excluye bajas y archivados', /optedOutAt" IS NULL/.test(sendableSql('c')) && /archivedAt" IS NULL/.test(sendableSql('c')));

const t = ci.buildTable(await ci.parseText('Correo electrónico;Nombre;Teléfono;Lista\nana@x.org;Ana;300;Socios\n;Vacío;;'));
ok('CSV con «;»: columnas reconocidas', t.mapping.join() === 'email,name,phone,lists', t.mapping.join());
const rows = ci.toRows(t, t.mapping);
ok('la fila conserva su número en el archivo', rows[0].row === 2 && rows[0].email === 'ana@x.org' && rows[0].lists === 'Socios');
ok('conteo previo', JSON.stringify(ci.checkRows(rows)) === JSON.stringify({ valid: 1, invalid: 1, duplicates: 0 }));
const t2 = ci.buildTable(await ci.parseText('ana@x.org, Ana Pérez\nluis@x.org, Luis'));
ok('pegado sin encabezado: correo y nombre', t2.rows.length === 2 && t2.mapping.join() === 'email,name' && t2.firstRow === 1, t2.mapping.join());
ok('varios correos en una línea', ci.buildTable(await ci.parseText('a@x.org, b@x.org, c@x.org')).rows.length === 3);
ok('una columna de correos', ci.buildTable(await ci.parseText('a@x.org\nb@x.org')).rows.length === 2);
const t3 = ci.buildTable([['Persona', 'Contacto web'], ['Ana', 'ana@x.org']]);
ok('columna de correo reconocida por su contenido', t3.mapping[1] === 'email', t3.mapping.join());
ok('«Nombre <correo>» trae el nombre', ci.toRows({ columns: ['c'], rows: [['Ana P <ana@x.org>']], firstRow: 1, mapping: ['email'] }, ['email'])[0].name === 'Ana P');
ok('CSV en Windows-1252 conserva las tildes', ci.decodeText(new Uint8Array([0x4d, 0x61, 0x72, 0xed, 0x61]).buffer) === 'María');
const XLSX = await import('xlsx');
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Correo', 'Celular'], ['ana@x.org', 573001234567]]), 'H');
const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
const x = await ci.parseFile({ name: 'a.xlsx', arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) });
ok('Excel: celular numérico completo, sin notación científica', String(x[1][1]) === '573001234567', String(x[1][1]));
ok('descarga: una fórmula no se ejecuta', ci.toCsv(['a'], [['=1+1'], ['+573001234567']]).includes("'=1+1") && ci.toCsv(['a'], [['+573001234567']]).includes('\n+573'));

const ctl = readFileSync('server/controllers/emailContactsController.js', 'utf8');
ok('el sitio sale de la sesión', ctl.includes('resolveMarketingClubId(req') && !/req\.(body|query)\??\.clubId/.test(ctl));
const routes = readFileSync('server/routes/email-marketing.js', 'utf8');
ok('rutas de contactos antes que «/:id»', routes.indexOf("'/contacts'") > 0 && routes.indexOf("'/contacts'") < routes.indexOf("router.get('/:id/report'"));
ok('la pantalla ya no usa los listados del CRM', !readFileSync('src/pages/admin/EmailMarketing.tsx', 'utf8').includes('/crm/lists'));

console.log(`${bad ? '✗' : '✓'} Contactos y listados: ${good} comprobaciones en verde${bad ? `, ${bad} en rojo` : ''}`);
process.exit(bad ? 1 : 0);
