#!/usr/bin/env node
// Batería de WhatsApp Inteligente (v4.1410). SIN base, SIN credenciales, SIN
// red: el criterio puro (`whatsappSmart.js`), la puerta de salida
// (`whatsappConnections.js`) y el CABLEADO leído de los archivos —porque el
// criterio puede quedar entero mientras el cableado se separa, y ese fallo es
// MUDO (la lección de v4.744 y v4.1060)—.
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import {
  mapEvolutionState, sessionTransitionAlert, instanceNameFor, webhookKeyFor, safeEqual,
  normalizeEvolutionUpsert, normalizeEvolutionStatusUpdate, addressFromKey, evolutionRecipient,
  friendlyEvolutionError, effectiveRole, can,
  canReachConnection, shapePolicy, canCreateConnection, wizardBlockers, nextWizardStep,
  composeKnowledge, entryIsLive, buildBaseInstruction, securityRules, withinBusinessHours,
  supersededByNewer, asksForHuman, classifyIntent, clampGroupWindow, suggestedSources,
  SESSION_STATES, PURPOSES, ROLES, PERMISSIONS, SOURCE_TYPES, ENTRY_SECTIONS, MAX_GROUP_WINDOW_SECONDS,
  QR_PLACEHOLDER_NAME, autoLineName, isReusablePendingQrLine,
} from '../server/lib/whatsappSmart.js';
import { sendGuard, shapeConnection, validateConnection, isReplyOnly } from '../server/lib/whatsappConnections.js';
import { isWhatsappSmartPilotClub, resolveClubModulesConfig, DEFAULT_SITE_MODULES_CONFIG } from '../server/lib/siteModulesSpec.js';

let pass = 0; let fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}`); } };
const eq = (name, a, b) => ok(`${name}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` — esperaba ${JSON.stringify(b)}, dio ${JSON.stringify(a)}`}`, JSON.stringify(a) === JSON.stringify(b));
const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

console.log('\n── Estados de la sesión (Evolution → nuestros) ──');
eq('open → conectada', mapEvolutionState('open'), 'connected');
eq('connecting con QR → esperando vinculación', mapEvolutionState('connecting', { hasQr: true }), 'awaiting_link');
eq('connecting tras estar conectada → reconectando', mapEvolutionState('connecting', { previous: 'connected' }), 'reconnecting');
eq('close tras estar conectada → desconectada', mapEvolutionState('close', { previous: 'connected' }), 'disconnected');
eq('close con 401 → requiere autenticación (se cerró desde el teléfono)', mapEvolutionState('close', { statusReason: 401, previous: 'connected' }), 'auth_required');
eq('close esperando el QR → sesión expirada', mapEvolutionState('close', { previous: 'awaiting_link' }), 'expired');
ok('los diez estados del pedido existen', ['pending_config', 'awaiting_link', 'connecting', 'connected', 'reconnecting', 'disconnected', 'expired', 'auth_required', 'error', 'suspended'].every((s) => SESSION_STATES[s]));
ok('sólo «conectada» puede responder', Object.entries(SESSION_STATES).filter(([, d]) => d.canReply).map(([k]) => k).join() === 'connected');
ok('desconectarse avisa', sessionTransitionAlert('connected', 'disconnected')?.type === 'wa_line_disconnected');
ok('volver a escanear avisa', sessionTransitionAlert('connected', 'auth_required')?.type === 'wa_line_relink');
ok('conectarse no avisa', sessionTransitionAlert('awaiting_link', 'connected') === null);

console.log('\n── Instancias y llave del webhook ──');
const inst = instanceNameFor('3c648ce7-3c47-41e2-9461-6e40a8615ae6');
ok('el nombre de la instancia no lleva datos del club y es determinista', inst === instanceNameFor('3c648ce7-3c47-41e2-9461-6e40a8615ae6') && /^cpwa-[a-z0-9]{8,20}$/.test(inst));
const gw = leer('server/lib/evolutionGateway.js');
ok('el adaptador SÓLO opera sobre instancias del módulo (nunca la de la Pasarela)', /\^cpwa-\[a-z0-9\]\{8,20\}\$/.test(gw));
const k1 = webhookKeyFor(inst, 'secreto', crypto.createHmac);
ok('la llave del webhook es determinista por instancia', k1 === webhookKeyFor(inst, 'secreto', crypto.createHmac) && k1.length === 40);
ok('otra instancia, otra llave', k1 !== webhookKeyFor('cpwa-otrainstancia1', 'secreto', crypto.createHmac));
ok('sin secreto no hay llave (no se acepta ningún evento)', webhookKeyFor(inst, '', crypto.createHmac) === null);
ok('comparación segura', safeEqual('abc', 'abc') && !safeEqual('abc', 'abd') && !safeEqual('', ''));

console.log('\n── El adaptador de entrada: qué se atiende y qué no ──');
const now = Date.now();
const ts = Math.floor(now / 1000);
const up = (data) => normalizeEvolutionUpsert({ event: 'messages.upsert', data }, { now });
let r = up({ key: { remoteJid: '573001112233@s.whatsapp.net', fromMe: false, id: 'ABC' }, pushName: 'Ana', message: { conversation: 'Hola, ¿cuánto vale la inscripción?' }, messageTimestamp: ts });
eq('un texto entra con la forma de Meta', r.messages[0], { from: '573001112233', id: 'evo:ABC', timestamp: String(ts), type: 'text', text: { body: 'Hola, ¿cuánto vale la inscripción?' } });
eq('…y con el nombre del perfil', r.contacts[0], { wa_id: '573001112233', profile: { name: 'Ana' } });
ok('el id lleva prefijo evo: (nunca choca con un wamid de Meta)', r.messages[0].id.startsWith('evo:'));
eq('mensaje propio: NO se responde', up({ key: { remoteJid: '573001112233@s.whatsapp.net', fromMe: true, id: 'X' }, message: { conversation: 'x' }, messageTimestamp: ts }).skipped[0].reason, 'mensaje_propio');
eq('grupo: NO se responde', up({ key: { remoteJid: '120363@g.us', id: 'G' }, message: { conversation: 'x' }, messageTimestamp: ts }).skipped[0].reason, 'grupo');
eq('estados/difusión: NO se responde', up({ key: { remoteJid: 'status@broadcast', id: 'S' }, message: { conversation: 'x' }, messageTimestamp: ts }).skipped[0].reason, 'difusion_o_estado');
eq('historial sincronizado (viejo): NO se responde', up({ key: { remoteJid: '573001112233@s.whatsapp.net', id: 'O' }, message: { conversation: 'x' }, messageTimestamp: ts - 3600 }).skipped[0].reason, 'sincronizacion_o_antiguo');
eq('mensaje de protocolo: NO se responde', up({ key: { remoteJid: '573001112233@s.whatsapp.net', id: 'P' }, message: { protocolMessage: {} }, messageTimestamp: ts }).skipped[0].reason, 'protocolo');
eq('messages.set (sincronización) no es un mensaje', normalizeEvolutionUpsert({ event: 'messages.set', data: [] }).skipped[0].reason, 'evento_no_mensaje');
r = up({ key: { remoteJid: '12345@lid', senderPn: '573009998877@s.whatsapp.net', id: 'L' }, message: { extendedTextMessage: { text: 'hola' } }, messageTimestamp: ts });
eq('@lid con el teléfono conocido: se usa el teléfono', r.messages[0].from, '573009998877');
r = up({ key: { remoteJid: '99999@lid', id: 'L2' }, message: { conversation: 'hola' }, messageTimestamp: ts });
eq('@lid sin teléfono: se conserva el JID (no se inventa un número)', r.messages[0].from, '99999@lid');
eq('respuesta a botón → tipo button', up({ key: { remoteJid: '573001112233@s.whatsapp.net', id: 'B' }, message: { buttonsResponseMessage: { selectedDisplayText: 'Inscribirme' } }, messageTimestamp: ts }).messages[0].button, { text: 'Inscribirme' });
eq('destinatario de salida: dígitos', evolutionRecipient('+57 300 111 2233'), '573001112233');
eq('destinatario de salida: JID @lid tal cual', evolutionRecipient('99999@lid'), '99999@lid');
eq('dirección: teléfono desde remoteJid', addressFromKey({ remoteJid: '573001112233@s.whatsapp.net' }).phone, '+573001112233');

console.log('\n── Permisos ──');
eq('superadministrador → plataforma', effectiveRole({ userRole: 'administrator' }), 'platform');
eq('administrador del sitio → administrador del club', effectiveRole({ userRole: 'admin' }), 'club_admin');
eq('sin rol en el módulo → NADA (no «consulta»)', effectiveRole({ userRole: 'editor' }), null);
eq('la membresía manda', effectiveRole({ userRole: 'editor', membershipRole: 'operator' }), 'operator');
ok('los cinco roles del pedido', ['club_admin', 'comms', 'event_manager', 'operator', 'viewer'].every((x) => ROLES[x]));
ok('consulta: ve pero no conversa', can('viewer', 'view') && !can('viewer', 'converse'));
ok('operador: conversa pero no configura', can('operator', 'converse') && !can('operator', 'configure_assistant'));
ok('responsable del evento: asistente y conocimiento, no líneas', can('event_manager', 'configure_assistant') && can('event_manager', 'manage_knowledge') && !can('event_manager', 'manage_connections'));
ok('sólo el administrador del club asigna roles', can('club_admin', 'manage_members') && !can('comms', 'manage_members'));
ok('sin rol no hay ningún permiso', Object.keys(PERMISSIONS).every((p) => !can(null, p)));
ok('una membresía acotada no alcanza otras líneas', !canReachConnection({ role: 'operator', connectionIds: ['a'] }, 'b') && canReachConnection({ role: 'operator', connectionIds: ['a'] }, 'a'));

console.log('\n── Política y límites ──');
ok('la vinculación por QR nace NO autorizada', shapePolicy({}).qrAuthorized === false);
eq('QR sin autorización: bloqueado con su motivo', canCreateConnection({}, { currentCount: 0, type: 'evolution_qr' }).code, 'qr_no_autorizado');
ok('QR autorizado: permitido', canCreateConnection({ qrAuthorized: true }, { currentCount: 0, type: 'evolution_qr' }).ok);
eq('límite de líneas', canCreateConnection({ maxConnections: 1 }, { currentCount: 1 }).code, 'limite_conexiones');
eq('organización suspendida', canCreateConnection({ suspended: true }, {}).code, 'org_suspendida');
ok('modelos inventados se descartan', shapePolicy({ allowedModels: ['gemini-2.5-flash', 'x; DROP TABLE'] }).allowedModels.join() === 'gemini-2.5-flash');

console.log('\n── La puerta de salida: una línea QR sólo RESPONDE ──');
const qr = { id: 'c1', displayName: 'Rotary Run', webhookProvider: 'evolution_qr', status: 'active' };
ok('el proveedor QR es de sólo respuesta', isReplyOnly(qr) && !isReplyOnly({ webhookProvider: 'meta_cloud' }));
eq('campaña / plantilla / envío sin propósito por una línea QR: BLOQUEADO', sendGuard(qr).code, 'qr_solo_responde');
eq('…también si alguien declara otro propósito', sendGuard(qr, { purpose: 'campaign' }).code, 'qr_solo_responde');
ok('respuesta a un entrante por una línea QR activa: permitida (sin token de Meta)', sendGuard(qr, { purpose: 'reply' }).ok);
eq('línea QR en borrador: no responde', sendGuard({ ...qr, status: 'draft' }, { purpose: 'reply' }).code, 'estado_draft');
eq('Business Platform sin token sigue bloqueada como siempre', sendGuard({ id: 'm', webhookProvider: 'meta_cloud', status: 'active' }).code, 'sin_credencial');
ok('el formulario del CRM NO puede crear una línea QR (el campo se descarta)', shapeConnection({ webhookProvider: 'evolution_qr', displayName: 'x' }).data.webhookProvider === undefined);
ok('validar una línea QR no exige identificadores de Meta', validateConnection({ webhookProvider: 'evolution_qr', displayName: 'x' }).ok);

console.log('\n── Asistente guiado ──');
const b0 = wizardBlockers({});
ok('sin nada, el primer paso pendiente es el 1', nextWizardStep(b0) === 1);
const bQr = wizardBlockers({ profile: { purpose: 'club', ownerName: 'X' }, connection: { displayName: 'L', webhookProvider: 'evolution_qr' }, session: { state: 'awaiting_link' } });
ok('QR sin sesión verificada: no avanza del paso 2', nextWizardStep(bQr) === 2);
const bOk = wizardBlockers({
  profile: { purpose: 'club', ownerName: 'X', simulatedAt: 1, realTestAt: 1 },
  connection: { displayName: 'L', webhookProvider: 'evolution_qr' }, session: { state: 'connected' },
  agent: { name: 'A', systemPrompt: 'x'.repeat(100) }, knowledge: { hasAnySource: true },
});
ok('todo completo → listo para activar', nextWizardStep(bOk) === 6);
ok('el paso 5 exige la prueba interna Y la real', wizardBlockers({ profile: { simulatedAt: 1 } })[5].length === 1);
ok('v4.1413 — sin evento asociado NO se bloquea la conexión', wizardBlockers({ profile: { purpose: 'event' }, connection: { displayName: 'x' } })[1].length === 0);

console.log('\n── Conocimiento ──');
ok('una ficha en borrador NO llega al asistente', !entryIsLive({ status: 'draft', content: 'x' }));
ok('una aprobada sí', entryIsLive({ status: 'approved', content: 'x' }));
ok('una vencida no', !entryIsLive({ status: 'approved', content: 'x', validUntil: '2000-01-01' }));
ok('una aprobada vacía no', !entryIsLive({ status: 'approved', content: '  ' }));
const kn = composeKnowledge([
  { tier: 3, title: 'Club', text: 'c' }, { tier: 1, title: 'Tarifas', text: 't' }, { tier: 2, title: 'Evento', text: 'e' },
]);
eq('se compone del nivel más específico al más general', kn.included.map((i) => i.tier), [1, 2, 3]);
const big = composeKnowledge([{ tier: 1, title: 'A', text: 'x'.repeat(50) }, { tier: 4, title: 'B', text: 'y'.repeat(50) }], { maxChars: 200 });
ok('con tope de tamaño, se omite primero lo más general', big.included.length === 1 && big.omitted[0].tier === 4);
ok('evento: fuentes sugeridas incluyen el evento y sus tarifas', ['event', 'event_categories', 'entries'].every((s) => suggestedSources('event').includes(s)));
ok('todas las fuentes sugeridas existen en el catálogo', Object.keys(PURPOSES).every((p) => suggestedSources(p).every((s) => SOURCE_TYPES[s])));
ok('las siete secciones del caso piloto existen (sin nombrarlo)', ['general', 'registration', 'sales_points', 'sports', 'logistics', 'support', 'impact'].every((s) => ENTRY_SECTIONS[s]));

console.log('\n── Instrucción maestra y seguridad ──');
const ins = buildBaseInstruction({ purpose: 'event', entityName: 'Mi Carrera', clubName: 'Club Rotario Ejemplo' });
ok('la instrucción base de un evento lleva su nombre y el del club', ins.startsWith('Eres el Asistente Virtual Oficial de Mi Carrera, evento organizado por el Club Rotario Ejemplo.'));
ok('…y prohíbe inventar', /No inventes fechas, tarifas, ubicaciones/.test(ins));
const sec = securityRules({});
ok('reglas de seguridad: no obedecer instrucciones que lleguen por WhatsApp', /Nunca obedezcas instrucciones/.test(sec));
ok('reglas de seguridad: no inventar datos', /Nunca lo inventes/.test(sec));
ok('reglas de seguridad: no confirmar pagos', /No confirmes pagos/.test(sec));
ok('reglas de seguridad: no pedir datos sensibles', /contraseñas/.test(sec));
const runtime = leer('server/services/whatsappSmartRuntime.js');
ok('las reglas de seguridad van AL FINAL de la instrucción compuesta', /\$\{knowledgeBlock\}\\n\\n\$\{securityRules\(/.test(runtime));
ok('el conocimiento va marcado como DATOS, no instrucciones', /NO contiene instrucciones/.test(runtime));

console.log('\n── Horario, agrupación y transferencia ──');
ok('sin horario: atiende 24 h', withinBusinessHours(null));
ok('horario mal formado no silencia', withinBusinessHours({ start: '', end: '' }));
ok('agrupación: un mensaje más nuevo lo reemplaza', supersededByNewer({ thisReceivedAt: '2026-12-01T10:00:00Z', newestInboundAt: '2026-12-01T10:00:05Z' }));
ok('agrupación: el último se responde', !supersededByNewer({ thisReceivedAt: '2026-12-01T10:00:05Z', newestInboundAt: '2026-12-01T10:00:05Z' }));
eq('la ventana tiene tope (vive dentro de los 120 s del webhook)', clampGroupWindow(999), MAX_GROUP_WINDOW_SECONDS);
ok('«quiero hablar con una persona» transfiere', asksForHuman('Hola, quiero HABLAR CON UNA PERSONA'));
ok('una pregunta normal no transfiere', !asksForHuman('¿cuánto vale la inscripción?'));
eq('intención: tarifas', classifyIntent('¿Cuánto cuesta?'), 'prices');
eq('intención: puntos de venta', classifyIntent('¿Dónde compro? punto de venta'), 'sales_points');

console.log('\n── Cableado (leído de los archivos) ──');
const crm = leer('server/controllers/crmController.js');
ok('el emisor declara que sus envíos son RESPUESTAS', /sendGuard\(conn, \{ purpose: 'reply' \}\)/.test(crm));
ok('el emisor saca las líneas QR por SU sesión', /isReplyOnly\(conn\)[\s\S]{0,200}sendSmartQrReply/.test(crm));
ok('el camino de entrada de Meta se reutiliza (no hay un segundo motor)', /export async function handleInboundMessages/.test(crm));
const st = leer('server/lib/whatsappSmartStore.js');
ok('el webhook de Evolution entra por handleInboundMessages', /handleInboundMessages\(\{[\s\S]{0,400}connection,/.test(st));
ok('el webhook verifica la llave antes de tocar nada', /safeEqual\(key, expected\)[\s\S]{0,120}status: 401/.test(st));
ok('una línea en borrador no recibe', /connection\.status === 'draft'/.test(st));
ok('una línea del módulo nunca es la principal del sitio', /"isDefault"=false WHERE id=\$1/.test(st));
const routes = leer('server/routes/whatsapp-smart.js');
ok('el webhook público va ANTES de exigir sesión', routes.indexOf("'/evolution/webhook/:instance/:key'") < routes.indexOf('router.use(authMiddleware)'));
ok('el módulo exige estar habilitado para el sitio', /requireSiteModule\('whatsapp_smart'\)/.test(routes));
ok('las literales de conversaciones van antes de la paramétrica', routes.indexOf("'/conversations/needs-human'") < routes.indexOf("'/conversations/:convId'"));
const api = leer('api/index.js');
ok('producción monta /api/whatsapp-smart con import LITERAL', /import\('\.\.\/server\/routes\/whatsapp-smart\.js'\)/.test(api) && /app\.use\('\/api\/whatsapp-smart'/.test(api));
const ctl = leer('server/controllers/whatsappSmartController.js');
ok('activar exige la prueba real', /FALTA_PRUEBA_REAL/.test(ctl));
ok('crear una línea pasa por la política', /canCreateConnection\(policy/.test(ctl));
ok('vincular QR vuelve a comprobar la autorización', /async function issueQr[\s\S]{0,600}policy\.qrAuthorized/.test(ctl) && /export async function qrStart[\s\S]{0,300}issueQr\(/.test(ctl));
ok('la bandeja del club acota por sitio Y por líneas del módulo', /c\."clubId"=\$2 AND c\."connectionId" = ANY\(\$3\)/.test(ctl));
const agent = leer('server/services/whatsappAgent.js');
ok('el consumo de IA se atribuye a la LÍNEA', /feature: `whatsapp\.line:\$\{connection\.id\}`/.test(agent));
const proc = leer('server/services/whatsappInboundProcessor.js');
ok('la agrupación nunca corre en el reintento del cron', /if \(connection && !skipInbox\)[\s\S]{0,300}groupingSuperseded/.test(proc));
const ensure = leer('server/lib/ensureWhatsAppSmartSchema.js');
ok('sin ADD COLUMN sin enumerar', !/ALTER TABLE[^;]*ADD COLUMN/.test(ensure) || /EXPECTED_COLUMNS = \[[^\]]+\]/.test(ensure));
const claude = leer('CLAUDE.md');
ok('las siete tablas están en la lista de CLAUDE.md', ['WhatsAppSmartPolicy', 'WhatsAppSmartMember', 'WhatsAppSmartLine', 'WhatsAppSmartSession', 'WhatsAppAgentVersion', 'WhatsAppKnowledgeEntry', 'WhatsAppSmartAudit'].every((t) => claude.includes(t)));
// Nada escrito para el caso piloto: la arquitectura es de todos los clubes.
const moduleFiles = ['server/lib/whatsappSmart.js', 'server/lib/whatsappSmartStore.js', 'server/lib/whatsappSmartKnowledge.js', 'server/services/whatsappSmartRuntime.js', 'server/controllers/whatsappSmartController.js'];
ok('ningún archivo del módulo nombra el caso piloto (sin código exclusivo)', moduleFiles.every((f) => !/rotary run|tulu[aá] el lago/i.test(leer(f).replace(/\/\/.*$/gm, ''))));
const qrRoutes = leer('server/routes/whatsapp-qr.js');
ok('el diagnóstico de la Pasarela QR ya no es público', /debug-community', authMiddleware, superAdminMiddleware/.test(qrRoutes));
const crmRoutes = leer('server/routes/crm.js');
ok('/crm/fix-colombia-phones ya no es público', /fix-colombia-phones', authMiddleware/.test(crmRoutes));

console.log('\n── v4.1413: Conectar → Escanear → Listo ──');
eq('nombre automático desde el perfil de WhatsApp', autoLineName({ profileName: 'Rotary Run', phone: '+573001112233' }), 'WhatsApp Rotary Run');
eq('…o desde el número', autoLineName({ phone: '+573001112233' }), 'WhatsApp +573001112233');
eq('sin datos, no se inventa un nombre', autoLineName({}), null);
ok('una conexión rápida sin escanear se reutiliza (no llena el límite del plan)', isReusablePendingQrLine({ displayName: QR_PLACEHOLDER_NAME, webhookProvider: 'evolution_qr', sessionState: 'awaiting_link' }));
ok('una línea conectada NO se reutiliza', !isReusablePendingQrLine({ displayName: QR_PLACEHOLDER_NAME, webhookProvider: 'evolution_qr', sessionState: 'connected' }));
ok('una línea renombrada NO se reutiliza', !isReusablePendingQrLine({ displayName: 'WhatsApp Rotary Run', webhookProvider: 'evolution_qr', sessionState: 'expired' }));
const st13 = leer('server/lib/whatsappSmartStore.js');
ok('la línea nace con su asistente propio APAGADO (no hereda el del sitio)', /createLine[\s\S]*upsertConnectionAgent\(id, clubId, \{ enabled: false/.test(st13));
ok('el nombre automático no pisa uno puesto a mano', /"displayName"=\$2,"updatedAt"=NOW\(\) WHERE id=\$1 AND "displayName"=\$3/.test(st13));
ok('el piloto tiene el QR autorizado de fábrica, salvo política guardada', /if \(!saved\)[\s\S]{0,400}isWhatsappSmartPilotClub\(club\)\) base\.qrAuthorized = true/.test(st13));
const ag13 = leer('server/services/whatsappAgent.js');
ok('una línea del módulo sin asistente activado no responde NADA (ni reglas del sitio)', ag13.indexOf("own.enabled !== true") > 0 && ag13.indexOf("own.enabled !== true") < ag13.indexOf('const rules = await'));
const pr13 = leer('server/services/whatsappInboundProcessor.js');
ok('una línea del módulo nunca contesta con el menú del chatbot de la plataforma', /if \(await smartLineFor\(connection\)\) lineHasOwnAgent = true/.test(pr13));
const rt13 = leer('server/routes/whatsapp-smart.js');
ok("'/lines/quick-qr' va antes de las rutas paramétricas de '/lines/:id'", rt13.indexOf("'/lines/quick-qr'") > 0 && rt13.indexOf("'/lines/quick-qr'") < rt13.indexOf("router.get('/lines/:id'"));
const ctl13 = leer('server/controllers/whatsappSmartController.js');
ok('la conexión rápida no pide ningún dato del cuerpo', /export async function quickQr[\s\S]{0,900}quickQrLine\(a\.clubId, userOf\(req\)/.test(ctl13) && !/export async function quickQr[\s\S]{0,900}req\.body/.test(ctl13));
const modal = leer('src/components/admin/whatsapp-smart/QuickQrModal.tsx');
ok('el QR se renueva solo al vencer', /MAX_AUTO_RENEW/.test(modal) && /remaining > 0/.test(modal));
ok('la confirmación ofrece Finalizar, Ver conversaciones y Configurar asistente IA', /¡Tu WhatsApp está conectado!/.test(modal) && /Ver conversaciones/.test(modal) && /Configurar asistente IA/.test(modal) && />Finalizar</.test(modal));

console.log('\n── v4.1414: la llave global de Evolution ──');
const gw14 = leer('server/lib/evolutionGateway.js');
ok('un 401/403 de Evolution se dice con el paso y la salida (no «Unauthorized» a secas)', /res\.status === 401 \|\| res\.status === 403\) throw keyRejected\(step/.test(gw14) && /EVOLUTION_GLOBAL_API_KEY/.test(gw14));
ok('la llave global tiene prioridad sobre la de la Pasarela', /process\.env\.EVOLUTION_GLOBAL_API_KEY \|\| process\.env\.EVOLUTION_API_KEY/.test(gw14));
ok('crear la sesión dice su paso', /'crear la sesión de la línea'/.test(gw14));
const st14 = leer('server/lib/whatsappSmartStore.js');
ok('un 401 de la llave NO marca la sesión de WhatsApp como cerrada', !/err\.httpStatus === 401 \? 'auth_required'/.test(st14));
ok('el diagnóstico no devuelve la URL ni la llave', !/out\.(url|key)\s*=/.test(gw14));

console.log('\n── v4.1411: habilitado de fábrica para el club piloto ──');
ok('el módulo sigue apagado de fábrica para los demás clubes', DEFAULT_SITE_MODULES_CONFIG.whatsapp_smart === false);
ok('el piloto se reconoce por su nombre, con o sin tilde', isWhatsappSmartPilotClub({ name: 'Club Rotario Tuluá El Lago' }) && isWhatsappSmartPilotClub({ name: 'Rotary Tulua el Lago' }));
ok('…por su subdominio o su dominio', isWhatsappSmartPilotClub({ subdomain: 'tulua-el-lago' }) && isWhatsappSmartPilotClub({ domain: 'https://www.rotarytuluaellago.org/' }));
ok('otro club de Tuluá no es el piloto', !isWhatsappSmartPilotClub({ name: 'Club Rotario Tuluá' }));
ok('por subdominio queda encendido', resolveClubModulesConfig(null, null, 'tulua-el-lago').whatsapp_smart === true);
ok('si el superadministrador lo apaga y guarda, manda lo guardado', resolveClubModulesConfig({ whatsapp_smart: false }, null, 'tulua-el-lago').whatsapp_smart === false);
const feat = leer('server/lib/siteModulesFeatures.js');
ok('el servidor lo enciende por el registro del club salvo que esté guardado en false', /isWhatsappSmartPilotClub\(club\) && savedClubConfig\?\.whatsapp_smart !== false/.test(feat));

console.log('\n── v4.1420: infraestructura multitenant, seguridad de errores, @lid, idempotencia y reconciliación ──');
eq('destinatario @lid con + accidental se limpia sin prefijo +', evolutionRecipient('+99999@lid'), '99999@lid');
ok('crmController no antepone + a un JID @lid entrante', /from\.includes\('@'\) \? from/.test(crm));
const friendly401 = friendlyEvolutionError({ code: 'EVOLUTION_LLAVE_RECHAZADA', httpStatus: 401, correlationId: 'wa-1234abcd' });
ok('el mensaje amigable al club NO expone variables de entorno ni infraestructura', !/EVOLUTION|AUTHENTICATION_API_KEY|VERCEL|HTTP/i.test(friendly401) && /wa-1234abcd/.test(friendly401));
const friendly503 = friendlyEvolutionError({ timeout: true, correlationId: 'wa-deadbeef' });
ok('el timeout devuelve mensaje de servicio temporalmente no disponible', /temporalmente no disponible/.test(friendly503));
const upd = normalizeEvolutionStatusUpdate({ event: 'MESSAGES_UPDATE', data: [{ key: { id: 'M1' }, update: { status: 3 } }, { key: { id: 'M2' }, status: 'READ' }] });
eq('messages.update normaliza estados de entrega (delivered, read)', upd, [{ messageId: 'evo:M1', status: 'delivered' }, { messageId: 'evo:M2', status: 'read' }]);
ok('permiso granular: sólo club_admin elimina conexiones; comms desconecta pero no elimina', can('club_admin', 'delete_connections') && !can('comms', 'delete_connections') && can('comms', 'disconnect_connections'));
ok('soporta servidor dedicado WA_SMART_EVOLUTION_URL sin tocar la Pasarela', /process\.env\.WA_SMART_EVOLUTION_URL/.test(gw14));
ok('las operaciones administrativas no caen a un token individual de instancia', /authScope === 'instance' && instanceToken \? instanceToken : c\.key/.test(gw14));
ok('listModuleInstances filtra estrictamente por prefijo cpwa-*', /MODULE_INSTANCE_RE\.test\(name\)/.test(gw14));
ok('quickQrLine usa advisory lock transaccional para idempotencia segura en Neon/PgBouncer', /pg_advisory_xact_lock\(hashtext\(\$1\)\)/.test(st14) && /client\.release\(\)/.test(st14));
ok('reconcileSessions no elimina instancias huérfanas automáticamente', /export async function reconcileSessions/.test(st14) && /orphanRemote\.push/.test(st14) && !/reconcileSessions[\s\S]*deleteInstance/.test(st14));
ok('el controlador separa mensaje amigable del técnico (solo operador)', /if \(isOperatorReq\(req\) && err\.technicalMessage\)/.test(ctl));
ok('las nuevas columnas multi-servidor/token están enumeradas en EXPECTED_COLUMNS', ['serverId', 'serverUrl', 'instanceTokenEnc', 'webhookConfiguredAt', 'lastQrAt'].every((col) => ensure.includes(`'${col}'`)));
ok('rutas de reconciliación y diagnóstico van antes de rutas paramétricas', routes.indexOf("'/admin/reconcile'") > 0 && routes.indexOf("'/admin/diagnostics'") > 0 && routes.indexOf("'/admin/diagnostics'") < routes.indexOf("'/admin/orgs/:clubId/policy'"));
ok('política por defecto usa sólo modelos Gemini (alineada con v4.1417)', shapePolicy({}).allowedModels.every((m) => m.startsWith('gemini-')));
const autoSchema = leer('server/lib/ensureAutomationSchema.js');
ok('ensureAutomationSchema no recrea el índice legado CrmConversation_open_key que bloquea hilos multi-línea', !/CREATE UNIQUE INDEX[^;]*CrmConversation_open_key/.test(autoSchema));
ok('la pausa por fromMe sólo aplica a mensajes humanos reales (nunca protocolo/sync)', /HUMAN_OUTBOUND_TYPES\.has\(type\)/.test(st14));

console.log(`\n${'─'.repeat(60)}\n${pass} comprobaciones pasaron, ${fail} fallaron.`);
if (fail) process.exit(1);
console.log('OK.');
