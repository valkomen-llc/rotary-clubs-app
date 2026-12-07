#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// Autogestión del Directorio de Clubes — criterio PURO (v4.1438)
// npm run test:club-self-service   (corre también en `prebuild`)
//
// Sin base ni red: estados, permisos, vigencias, configuración por
// distrito, direcciones de retorno, lo que ve cada quien, comparador e
// indicadores. El recorrido completo con Postgres real está en
// `scripts/test-club-self-service-e2e.mjs`.
// ════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import fs from 'node:fs';
import S, * as spec from '../server/lib/clubRepresentationSpec.js';

void S;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

const {
    REP_STATUS, effectiveStatus, canRep, planRepAction, normalizePermissions, DEFAULT_GRANT, ALL_PERMISSIONS,
    normalizeSelfServiceConfig, isPilotDistrict, safeReturnPath, defaultValidUntil, rotaryPeriodEnd, rotaryPeriodLabel,
    ownerSubmissionView, diffClubVersions, staleBase, selfServiceIndicators, maskEmail, positionsFor, positionLabel, daysToExpiry,
} = spec;

const NOW = new Date('2026-12-07T12:00:00Z');

// ── Estados y permisos ─────────────────────────────────────────────
const rep = (o = {}) => ({ status: 'autorizado', permissions: DEFAULT_GRANT, validUntil: '2027-06-30T23:59:59Z', ...o });
ok(effectiveStatus(rep(), NOW) === 'autorizado', 'autorizada y vigente');
ok(effectiveStatus(rep({ validUntil: '2026-06-30T23:59:59Z' }), NOW) === 'vencido', 'la vigencia cumplida = vencida (derivado, nadie tuvo que guardarlo)');
ok(effectiveStatus(rep({ validUntil: null }), NOW) === 'autorizado', 'sin vigencia no vence');
ok(canRep(rep(), 'create_updates', NOW), 'autorizada con el permiso: puede');
ok(!canRep(rep({ permissions: ['view_profile'] }), 'create_updates', NOW), 'sin el permiso: no puede');
for (const st of ['pendiente_aprobacion', 'pendiente_verificacion', 'rechazado', 'suspendido', 'revocado']) {
    ok(!canRep(rep({ status: st }), 'view_profile', NOW), `«${st}» no puede nada aunque tenga permisos guardados`);
}
ok(!canRep(rep({ validUntil: '2026-01-01' }), 'view_profile', NOW), 'vencida no puede nada (revocación efectiva con sesión abierta)');
ok(!DEFAULT_GRANT.includes('manage_representatives'), 'administrar representantes NO viene de fábrica');
eq(normalizePermissions(['create_updates', 'x', 'create_updates', 'view_profile']), ['view_profile', 'create_updates'], 'permisos desconocidos y repetidos fuera, orden canónico');
eq(normalizePermissions(ALL_PERMISSIONS, { allowed: ['view_profile'] }), ['view_profile'], 'sólo los permitidos por el distrito');

// ── Transiciones del distrito ──────────────────────────────────────
ok(planRepAction(rep({ status: 'pendiente_aprobacion' }), 'approve', { now: NOW }).ok, 'aprobar una pendiente');
ok(!planRepAction(rep({ status: 'pendiente_aprobacion' }), 'reject', { now: NOW }).ok, 'rechazar exige motivo');
ok(planRepAction(rep({ status: 'pendiente_aprobacion' }), 'reject', { reason: 'No pertenece al club', now: NOW }).ok, 'rechazar con motivo');
ok(!planRepAction(rep({ status: 'revocado' }), 'reactivate', { now: NOW }).ok, 'una revocada no se reactiva (se pide de nuevo)');
ok(planRepAction(rep({ validUntil: '2026-01-01' }), 'renew', { now: NOW }).ok, 'una vencida se renueva');
ok(!planRepAction(rep({ validUntil: '2026-01-01' }), 'suspend', { reason: 'x y z', now: NOW }).ok, 'una vencida no se «suspende»');
ok(planRepAction(rep(), 'revoke', { reason: 'Cambio de junta', now: NOW }).to === 'revocado', 'revocar');
ok(!planRepAction(rep(), 'inventada', { now: NOW }).ok, 'acción desconocida');

// ── Vigencia por período rotario ───────────────────────────────────
eq(rotaryPeriodEnd(new Date('2026-12-07')).toISOString().slice(0, 10), '2027-06-30', 'diciembre → 30 de junio siguiente');
eq(rotaryPeriodEnd(new Date('2027-03-01')).toISOString().slice(0, 10), '2027-06-30', 'marzo → 30 de junio del mismo año');
eq(rotaryPeriodEnd(new Date('2027-07-01')).toISOString().slice(0, 10), '2028-06-30', '1 de julio → período nuevo');
eq(rotaryPeriodLabel(new Date('2026-12-07')), '2026–2027', 'rótulo del período');
eq(defaultValidUntil({ representationValidity: 'none' }, NOW), null, 'sin vencimiento');
eq(defaultValidUntil({ representationValidity: 12 }, NOW).toISOString().slice(0, 10), '2027-12-07', '12 meses');
ok(daysToExpiry(rep({ validUntil: '2026-12-17T12:00:00Z' }), NOW) === 10, 'días al vencimiento');

// ── Configuración por distrito ─────────────────────────────────────
const c0 = normalizeSelfServiceConfig({});
ok(c0.enabled === false && c0.authMode === 'optional', 'de fábrica: apagada y opcional');
ok(normalizeSelfServiceConfig({}, { enabledDefault: true }).enabled, 'el piloto la enciende sin guardar nada');
ok(normalizeSelfServiceConfig({ enabled: false }, { enabledDefault: true }).enabled === false, 'lo guardado manda sobre el piloto (reversión sin desplegar)');
ok(normalizeSelfServiceConfig({ requireRepresentativeApproval: false }).requireRepresentativeApproval === true, 'la aprobación distrital NO se puede apagar');
ok(normalizeSelfServiceConfig({ authMode: 'hack' }).authMode === 'optional', 'modo desconocido → opcional');
ok(normalizeSelfServiceConfig({ maxRepresentativesPerClub: 999 }).maxRepresentativesPerClub === 50, 'tope de representantes acotado');
ok(normalizeSelfServiceConfig({ positions: [{ key: 'pres', label: 'Presidente' }] }).positions.some(p => p.key === 'otro'), '«Otro» siempre existe');
ok(isPilotDistrict(4281, {}) && !isPilotDistrict(4271, {}), 'piloto por defecto: 4281');
ok(isPilotDistrict(4271, { CLUB_SELF_SERVICE_PILOT_DISTRICTS: '4271, 4281' }), 'el piloto se amplía por entorno');
ok(!isPilotDistrict(4281, { CLUB_SELF_SERVICE_PILOT_DISTRICTS: '' }), 'y se apaga por entorno');
ok(positionsFor(undefined, 'interact').some(p => p.key === 'asesor_interact') && !positionsFor(undefined, 'rotary').some(p => p.key === 'asesor_interact'), 'cargos por tipo de club');
eq(positionLabel('otro', 'Coordinador web'), 'Coordinador web', '«Otro» con su texto');

// ── Direcciones de retorno: sin redirecciones abiertas ─────────────
eq(safeReturnPath('/clubes/registro?paso=2'), '/clubes/registro?paso=2', 'ruta interna conocida');
eq(safeReturnPath('/mi-inscripcion?seccion=mi-club'), '/mi-inscripcion?seccion=mi-club', 'Mi Club');
for (const evil of ['https://evil.com', '//evil.com/x', '/\\evil.com', 'javascript:alert(1)', '/admin/usuarios', '/clubes/registro-falso', '/x:y', '']) {
    eq(safeReturnPath(evil), '/mi-inscripcion?seccion=mi-club', `rechaza «${evil}»`);
}

// ── Lo que ve el autor ─────────────────────────────────────────────
const v = ownerSubmissionView({ id: 's1', trackingNumber: 'BORR-X', status: 'borrador', stepReached: 3, draftToken: 'draft_a', adminFeedback: 'nota interna', history: [{ secret: 1 }] });
ok(v.trackingNumber === null && v.progress === 50 && v.canEdit && v.draftToken === 'draft_a', 'borrador: sin número falso, avance y token para continuar');
ok(v.feedback === null && !('history' in v), 'sin observaciones internas ni historial interno');
const v2 = ownerSubmissionView({ id: 's2', trackingNumber: 'DIR-1', status: 'recibida', draftToken: 'draft_b' });
ok(v2.draftToken === null && !v2.canEdit, 'una solicitud enviada no se edita desde el token');
ok(ownerSubmissionView({ status: 'correcciones_solicitadas', adminFeedback: 'Falta el logo' }).feedback === 'Falta el logo', 'las observaciones al club sí las ve');
eq(maskEmail('responsable@clubrotario.org'), 're******@c******.org', 'correo enmascarado');

// ── Comparador ─────────────────────────────────────────────────────
const pub = { officialName: 'Club Rotario Cali', motto: 'Dar de sí', foundationYear: 1927, socialMedia: { instagram: '@viejo' }, serviceAreas: ['Medioambiente'], boardMembers: [{ name: 'Ana', role: 'Presidente' }], logoUrl: 'https://x/logo1.png', gallery: [{ url: 'https://x/g1.jpg' }] };
const prop = { officialName: 'Club Rotario Cali', motto: 'Dar de sí antes de pensar en sí', foundationYear: '1927', description: '', socialMedia: { instagram: '@nuevo', facebook: 'fb.com/cali' }, serviceAreas: ['Medioambiente', 'Paz y prevención de conflictos'], boardMembers: [{ name: 'Luis', role: 'Presidente' }], logoUrl: 'https://x/logo2.png', gallery: [{ url: 'https://x/g1.jpg' }, { url: 'https://x/g2.jpg' }] };
const d = diffClubVersions(pub, prop);
const by = (f) => d.changes.filter(c => c.field === f);
ok(by('motto')[0]?.kind === 'modified', 'lema modificado');
ok(!by('foundationYear').length, '«1927» vs 1927 no es un cambio');
ok(!by('description').length, 'un campo vacío en la solicitud conserva lo publicado (como la aprobación)');
ok(by('socialMedia.instagram')[0]?.kind === 'modified' && by('socialMedia.facebook')[0]?.kind === 'added', 'redes por red');
ok(by('serviceAreas').length === 1 && by('serviceAreas')[0].kind === 'added', 'área agregada');
ok(by('boardMembers').some(c => c.kind === 'added') && by('boardMembers').some(c => c.kind === 'removed'), 'junta: entra uno, sale otro');
ok(by('logoUrl')[0]?.kind === 'replaced' && by('logoUrl')[0].media, 'logotipo reemplazado (imagen)');
ok(by('gallery').length === 1 && by('gallery')[0].kind === 'added', 'galería: una foto nueva');
ok(d.total === d.changes.length && d.summary.contacto >= 2, 'resumen por sección');
ok(diffClubVersions(pub, {}).total === 0, 'una solicitud vacía no cambia nada');

// ── Conflictos ─────────────────────────────────────────────────────
ok(staleBase('2026-11-01T00:00:00Z', '2026-11-05T00:00:00Z'), 'lo publicado cambió después: conflicto');
ok(!staleBase('2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.400Z'), 'el mismo instante (redondeo) no es conflicto');
ok(!staleBase(null, '2026-11-05'), 'sin base (registro nuevo) no hay conflicto');

// ── Indicadores: cuentan CLUBES, no representantes ─────────────────
const profiles = [{ id: 'a', updatedAt: NOW }, { id: 'b', updatedAt: NOW, publishedBy: 'Comité' }, { id: 'c', updatedAt: '2024-01-01' }];
const representations = [
    { profileId: 'a', accountId: 'u1', status: 'autorizado', validUntil: '2027-06-30' },
    { profileId: 'a', accountId: 'u2', status: 'autorizado', validUntil: '2027-06-30' },
    { profileId: 'b', accountId: 'u1', status: 'pendiente_aprobacion' },
    { profileId: 'c', accountId: 'u3', status: 'autorizado', validUntil: '2026-01-01' },
    { profileId: 'zzz', accountId: 'u9', status: 'autorizado' },
];
const submissions = [{ profileId: 'a', status: 'borrador' }, { profileId: 'a', status: 'borrador' }, { profileId: 'b', status: 'recibida', claimedVia: 'admin' }];
const ind = selfServiceIndicators({ profiles, representations, submissions, now: NOW });
eq([ind.totalClubs, ind.clubsWithAuthorized, ind.clubsWithoutAuthorized], [3, 1, 2], 'dos representantes del mismo club = UN club; la vencida no cuenta');
eq([ind.pendingRepresentations, ind.activeRepresentations, ind.usersLinked], [1, 2, 2], 'pendientes, activos y cuentas distintas');
eq([ind.clubsWithDrafts, ind.clubsWithPendingUpdates, ind.recoveredSubmissions, ind.clubsOutdated], [1, 1, 1, 1], 'clubes con borrador, por revisar, recuperados, desactualizados');
ok(!JSON.stringify(ind).includes('zzz'), 'un club de otro distrito no se cuela');

// ── Barreras de código: lo que nunca debe volver ───────────────────
const ctrl = fs.readFileSync(new URL('../server/controllers/districtClubsController.js', import.meta.url), 'utf8');
ok(!/resetToken:\s*token/.test(ctrl), 'el olvido de contraseña del portal anterior NO devuelve el token');
ok(!/INSERT INTO "DistrictClubAccount"/.test(ctrl), 'el envío ya no crea cuentas propias del directorio');
const form = fs.readFileSync(new URL('../src/components/directory/UnifiedClubForm.tsx', import.meta.url), 'utf8');
ok(!/type="password"/.test(form), 'el formulario de 6 pasos no pide contraseñas propias (las pide la Sección C, de la cuenta)');
const store = fs.readFileSync(new URL('../server/lib/clubSelfServiceStore.js', import.meta.url), 'utf8');
for (const [t, cols] of Object.entries({ ClubRepresentation: ['inviteEmail', 'reminderSentAt', 'lastActivityAt'], DistrictClubSubmission: ['accountId', 'baseProfileUpdatedAt', 'claimedAt', 'claimedVia', 'approvedDiff'] })) {
    for (const col of cols) ok(store.includes(`"${col}"`), `${t}.${col} está en el ensure`);
}
const sql = [...store.matchAll(/db\.query\(\s*`([\s\S]*?)`/g)].map(m => m[1]);
ok(sql.every(q => !q.includes('`')), 'ninguna comilla invertida dentro del SQL');
const api = fs.readFileSync(new URL('../server/routes/district-clubs.js', import.meta.url), 'utf8');
ok(api.indexOf("'/me/submissions/:id'") > api.indexOf("'/me/recover/confirm'"), 'rutas literales antes que las paramétricas');
for (const route of ["'/me/clubs'", "'/me/representations'", "'/admin/representations/:id/decide'", "'/admin/submissions/:id/diff'"]) {
    ok(api.includes(route), `ruta ${route}`);
}
ok(/router\.get\('\/me\/clubs', attendeeAuth/.test(api), '«Mi Club» exige la sesión del participante');
ok(/'\/admin\/representations\/:id\/decide', authMiddleware, requireRoleOrPermission\(SITE_ADMIN_ROLES, 'clubs\.manage'\)/.test(api), 'decidir exige clubs.manage');

console.log(`✓ test:club-self-service — ${n} comprobaciones del criterio de autogestión del Directorio de Clubes.`);
