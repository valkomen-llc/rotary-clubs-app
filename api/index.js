// ROTARY EN ACCION MULTIMEDIA V4.1192.0 | 2026-10-13 (ESTRUCTURA CONTINUA CTA-FOOTER, DEGRADADOS Y COLOR PICKER 🎨✨)
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
// Política de proveedores de IA (v4.1417): OpenAI deshabilitado, todo el texto
// por Gemini e imagen/video por KIE. Se importa ANTES que cualquier módulo del
// servidor y se vuelve a aplicar tras cargar el `.env`.
import { applyAiProviderPolicy } from '../server/lib/aiProviderPolicy.js';
dotenv.config();
applyAiProviderPolicy();
import { isBuildAssetPath, isBuildScriptPath, reloadShim } from '../server/lib/staticAssets.js';
import { withDeadline, createSwrCache, serverTiming } from '../server/lib/resilience.js';
import { DOCUMENT_BUDGET, documentCacheKey, baseDocumentHeaders } from '../server/lib/documentBudget.js';
import prisma from '../server/lib/prisma.js';
import Stripe from 'stripe';
import authRoutes from '../server/routes/auth.js';
import adminRoutes from '../server/routes/admin.js';
import clubRoutes from '../server/routes/clubs.js';
import publicRoutes from '../server/routes/public.js';
import mediaRoutes from '../server/routes/media.js';
import emailAccountsRoutes from '../server/routes/emailAccounts.js';
import institutionalAccessRoutes from '../server/routes/institutional-access.js';
import rbacRoutes from '../server/routes/rbac.js';
import bannerRoutes from '../server/routes/banner.js';


const app = express();
app.set('trust proxy', true);
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || '');

app.use(cors({
    origin: true,
    credentials: true
}));

// Webhooks
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), async (req, res, next) => {
    const { stripeWebhook } = await import('../server/controllers/paymentController.js');
    return stripeWebhook(req, res, next);
});

// Hub Social — webhook de Meta (Facebook/Instagram). Necesita el cuerpo CRUDO
// para validar la firma X-Hub-Signature-256, por eso va con express.raw ANTES
// del parser JSON (igual que el webhook de Stripe). El GET de verificación va
// por el router normal (/api/social/webhooks/meta).
app.post('/api/social/webhooks/meta', express.raw({ type: '*/*' }), async (req, res, next) => {
    const { handleMetaWebhook } = await import('../server/controllers/socialWebhookController.js');
    return handleMetaWebhook(req, res, next);
});

// El webhook de WhatsApp necesita el cuerpo CRUDO para comprobar la firma
// `X-Hub-Signature-256`, pero también necesita el cuerpo parseado (lo procesa
// entero antes de responder). Por eso se guarda desde `verify` en vez de
// montarlo con `express.raw` como el de Stripe o el del Hub Social.
//
// Se guarda SÓLO para esa ruta: hacerlo para todas duplicaría en memoria cada
// subida de hasta 25 MB.
app.use(express.json({
    limit: '25mb',
    verify: (req, _res, buf) => {
        const url = req.originalUrl || req.url || '';
        if (url.startsWith('/api/crm/webhook') || url.startsWith('/api/whatsapp/webhook') || url.startsWith('/api/public/em/webhook/')) {
            req.rawBody = buf;
        }
    },
}));

// ── Technical Requests Logic (Consolidated for Vercel Stability) ──────────────
app.post('/api/technical-requests', async (req, res) => {
    try {
        const { clubId, type, subject, description, details, amount } = req.body;
        console.log(`[TechnicalRequest] Creating ${type} for club ${clubId}...`);
        
        const request = await prisma.technicalRequest.create({
            data: {
                clubId,
                type: type || 'domain_transfer',
                subject,
                description,
                details: details || {},
                amount: amount || 29.00,
                status: 'pending',
                paymentStatus: 'unpaid'
            }
        });
        res.status(201).json(request);
    } catch (error) {
        console.error('[TechnicalRequest Error]:', error);
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/technical-requests/checkout', async (req, res) => {
    try {
        const { requestId } = req.body;
        if (!requestId) return res.status(400).json({ error: 'requestId required' });

        const request = await prisma.technicalRequest.findUnique({
            where: { id: requestId },
            include: { club: true }
        });

        if (!request) return res.status(404).json({ error: 'Request not found' });

        const protocol = req.headers['x-forwarded-proto'] || 'https';
        const host = request.club?.domain || req.headers.host;
        const baseUrl = `${protocol}://${host}`;

        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            line_items: [{
                price_data: {
                    currency: 'usd',
                    product_data: {
                        name: `Servicio Técnico: ${request.subject}`,
                        description: `Trámite técnico de transferencia de dominio (${request.details.domainName || ''}).`,
                        images: ['https://rotary.clubplatform.org/logo-main.png'],
                    },
                    unit_amount: Math.round(request.amount * 100),
                },
                quantity: 1,
            }],
            mode: 'payment',
            success_url: `${baseUrl}/admin/technical-requests?success=true&session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${baseUrl}/admin/technical-requests?canceled=true`,
            metadata: { requestId: request.id, clubId: request.clubId, type: 'technical_service' }
        });

        res.json({ url: session.url });
    } catch (error) {
        console.error('[Stripe Checkout Error]:', error);
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/technical-requests', async (req, res) => {
    try {
        const { clubId } = req.query;
        if (!clubId) return res.status(400).json({ error: 'clubId required' });
        const requests = await prisma.technicalRequest.findMany({
            where: { clubId },
            orderBy: { createdAt: 'desc' }
        });
        res.json(requests);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api', (req, res) => {
    res.json({ status: 'CONSOLIDATED_ACTIVE', version: '4.1154.0', release: 'Rotary En Accion S3 Fix 🎬' });
});

// ── Salud por capas (v4.1180) ────────────────────────────────────────────────
//
// Distinguen DÓNDE está una falla, que es lo que faltó para diagnosticar la
// página en blanco de rotary4281.org: `live` no toca nada (si falla, es el
// dominio, el DNS, el certificado o la plataforma); `deps` mide la base con
// tope (si falla sólo ésta, la página igual se sirve: degradada). Las consume
// `scripts/site-health.mjs` y el monitoreo externo. Sin caché, sin sesión.
app.get('/api/health/live', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'ok', layer: 'function', host: req.hostname, at: new Date().toISOString() });
});

app.get('/api/health/deps', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const t0 = Date.now();
    const checks = {};
    const medir = async (nombre, fn) => {
        const t = Date.now();
        try { await withDeadline(fn(), 3000, nombre); checks[nombre] = { ok: true, ms: Date.now() - t }; }
        catch (e) { checks[nombre] = { ok: false, ms: Date.now() - t, error: e?.code || e?.message || 'error' }; }
    };
    const { default: db } = await import('../server/lib/db.js');
    await Promise.all([
        medir('pg', () => db.query('SELECT 1')),
        medir('prisma', () => prisma.$queryRaw`SELECT 1`),
    ]);
    const ok = Object.values(checks).every(c => c.ok);
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', ms: Date.now() - t0, checks });
});

app.get('/api/health', async (req, res) => {
    try {
        const { createInitialAdmin } = await import('../server/controllers/authController.js');
        await createInitialAdmin();
        res.json({ status: 'ok' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── Route loaders (Legacy Dynamic for less critical routes) ──────────────────
let _emailMarketing, _emailAutomations;
let _calendar, _ai, _orders, _payments, _products, _communications, _translate, _analytics, _leads, _faqs, _agents, _siteProgress, _districts, _whatsappCRM, _crm, _platformConfig, _scoutGrants, _documents, _system, _whatsappQr, _contentStudio, _domains, _cron, _distAnalytics, _brains, _distribution;
const getCalendar = async () => _calendar || (({ default: _calendar } = await import('../server/routes/calendar.js')), _calendar);
const getAI = async () => _ai || (({ default: _ai } = await import('../server/routes/ai.js')), _ai);
const getBrains = async () => _brains || (({ default: _brains } = await import('../server/routes/brains.js')), _brains);
const getDistribution = async () => _distribution || (({ default: _distribution } = await import('../server/routes/distribution.js')), _distribution);
let _trainings;
const getTrainings = async () => _trainings || (({ default: _trainings } = await import('../server/routes/trainings.js')), _trainings);

const getOrders = async () => _orders || (({ default: _orders } = await import('../server/routes/orders.js')), _orders);
const getPayments = async () => _payments || (({ default: _payments } = await import('../server/routes/payments.js')), _payments);
const getProducts = async () => _products || (({ default: _products } = await import('../server/routes/products.js')), _products);
const getCommunications = async () => _communications || (({ default: _communications } = await import('../server/routes/communications.js')), _communications);
const getEmailMarketing = async () => _emailMarketing || (({ default: _emailMarketing } = await import('../server/routes/email-marketing.js')), _emailMarketing);
const getEmailAutomations = async () => _emailAutomations || (({ default: _emailAutomations } = await import('../server/routes/email-automations.js')), _emailAutomations);
const getTranslate = async () => _translate || (({ default: _translate } = await import('../server/routes/translate.js')), _translate);
const getAnalytics = async () => _analytics || (({ default: _analytics } = await import('../server/routes/analytics.js')), _analytics);
const getLeads = async () => _leads || (({ default: _leads } = await import('../server/routes/leads.js')), _leads);
const getFaqs = async () => _faqs || (({ default: _faqs } = await import('../server/routes/faqs.js')), _faqs);
const getAgents = async () => _agents || (({ default: _agents } = await import('../server/routes/agents.js')), _agents);
const getSiteProgress = async () => _siteProgress || (({ default: _siteProgress } = await import('../server/routes/site-progress.js')), _siteProgress);
const getDistricts = async () => _districts || (({ default: _districts } = await import('../server/routes/districts.js')), _districts);
const getWhatsAppCRM = async () => _whatsappCRM || (({ default: _whatsappCRM } = await import('../server/routes/crm.js')), _whatsappCRM);
const getCRM = async () => _crm || (({ default: _crm } = await import('../server/routes/crm.js')), _crm);
const getPlatformConfig = async () => _platformConfig || (({ default: _platformConfig } = await import('../server/routes/platform-config.js')), _platformConfig);

const getDistAnalytics = async () => _distAnalytics || (({ default: _distAnalytics } = await import('../server/routes/district-analytics.js')), _distAnalytics);
// v4.747 — Traer eventos de los sitios vinculados al distrito.
let _distEcosystem;
const getDistEcosystem = async () => _distEcosystem || (({ default: _distEcosystem } = await import('../server/routes/district-ecosystem.js')), _distEcosystem);
let _seoEngine;
const getSeoEngine = async () => _seoEngine || (({ default: _seoEngine } = await import('../server/routes/seo-engine.js')), _seoEngine);
let _contribution;
const getContribution = async () => _contribution || (({ default: _contribution } = await import('../server/routes/contribution-campaigns.js')), _contribution);
let _spotlight; const getSpotlight = async () => _spotlight || (({ default: _spotlight } = await import('../server/routes/spotlight-slides.js')), _spotlight);
let _linkRedirects; const getLinkRedirects = async () => _linkRedirects || (({ default: _linkRedirects } = await import('../server/routes/link-redirects.js')), _linkRedirects);
// Aniversarios IA (v4.895) — módulo INDEPENDIENTE del editor de Plantillas IA:
// otra ruta, otro controlador, otras tablas y otro flujo. Ver CLAUDE.md.
let _anniversaries; const getAnniversaries = async () => _anniversaries || (({ default: _anniversaries } = await import('../server/routes/anniversaries.js')), _anniversaries);
let _notifProfiles;
const getNotifProfiles = async () => _notifProfiles || (({ default: _notifProfiles } = await import('../server/routes/notification-profiles.js')), _notifProfiles);
const getScoutGrants = async () => _scoutGrants || (({ default: _scoutGrants } = await import('../server/routes/grants.js')), _scoutGrants);
const getDocuments = async () => _documents || (({ default: _documents } = await import('../server/routes/documents.js')), _documents);
const getSystem = async () => _system || (({ default: _system } = await import('../server/routes/system.js')), _system);
const getWhatsappQr = async () => _whatsappQr || (({ default: _whatsappQr } = await import('../server/routes/whatsapp-qr.js')), _whatsappQr);
// v4.1410 — WhatsApp Inteligente. Ruta LITERAL en el import(): Vercel sólo empaqueta lo que ve escrito.
let _whatsappSmart;
const getWhatsappSmart = async () => _whatsappSmart || (({ default: _whatsappSmart } = await import('../server/routes/whatsapp-smart.js')), _whatsappSmart);
const getContentStudio = async () => _contentStudio || (({ default: _contentStudio } = await import('../server/routes/contentStudio.js')), _contentStudio);
let _videoEditor;
const getVideoEditor = async () => _videoEditor || (({ default: _videoEditor } = await import('../server/routes/videoEditor.js')), _videoEditor);
const getDomains = async () => _domains || (({ default: _domains } = await import('../server/routes/domains.js')), _domains);
const getCron = async () => _cron || (({ default: _cron } = await import('../server/routes/cron.js')), _cron);
let _reports;
const getReports = async () => _reports || (({ default: _reports } = await import('../server/routes/reports.js')), _reports);
let _social;
const getSocial = async () => _social || (({ default: _social } = await import('../server/routes/social.js')), _social);
// v4.1419 — Compositor Integral de Redes Sociales (ruta LITERAL para Vercel).
let _socialComposer;
const getSocialComposer = async () => _socialComposer || (({ default: _socialComposer } = await import('../server/routes/socialComposer.js')), _socialComposer);
let _financial;
const getFinancial = async () => _financial || (({ default: _financial } = await import('../server/routes/financial.js')), _financial);
let _payouts;
const getPayouts = async () => _payouts || (({ default: _payouts } = await import('../server/routes/payouts.js')), _payouts);
let _training;
const getTraining = async () => _training || (({ default: _training } = await import('../server/routes/training.js')), _training);
let _projectFair;
const getProjectFair = async () => _projectFair || (({ default: _projectFair } = await import('../server/routes/project-fair.js')), _projectFair);
// v4.649 — Inscripciones a eventos. El archivo de rutas existía desde v4.606
// pero NUNCA se montó aquí, así que todo /api/event-registrations caía en el
// catch-all del frontend y se quedaba colgado.
let _eventRegistrations;
const getEventRegistrations = async () => _eventRegistrations || (({ default: _eventRegistrations } = await import('../server/routes/event-registrations.js')), _eventRegistrations);
// v4.1250 — Conciliación de inscripciones y traslados de un evento (dominio propio, sin la Bóveda).
let _eventFunds;
const getEventFunds = async () => _eventFunds || (({ default: _eventFunds } = await import('../server/routes/event-funds.js')), _eventFunds);
// v4.720 — Plantillas IA. Perezoso como el resto: el catálogo y el compilador
// sólo se cargan cuando alguien abre el módulo.
let _designStudio;
const getDesignStudio = async () => _designStudio || (({ default: _designStudio } = await import('../server/routes/design-studio.js')), _designStudio);
// v4.1114 — Centro de Control Operacional de Automatizaciones (tablero Kanban, ejecutor y destinos multi-tenant)
let _missionControl;
const getMissionControl = async () => _missionControl || (({ default: _missionControl } = await import('../server/routes/missionControl.js')), _missionControl);
// v4.1117 — Campañas de Activación de Contenido (SEGMENTAR→CONTACTAR→...→REACTIVAR)
let _contentActivation;
const getContentActivation = async () => _contentActivation || (({ default: _contentActivation } = await import('../server/routes/content-activation.js')), _contentActivation);
// v4.1118 — Rotary en Acción: motor universal de captación (canal permanente + contextos)
let _rotaryEnAccion;
const getRotaryEnAccion = async () => _rotaryEnAccion || (({ default: _rotaryEnAccion } = await import('../server/routes/rotary-en-accion.js')), _rotaryEnAccion);
// v4.1176 — Gestión Centralizada de Módulos y Permisos por Sitio
let _siteModules;
const getSiteModules = async () => _siteModules || (({ default: _siteModules } = await import('../server/routes/siteModules.js')), _siteModules);
// v4.1213 — Directorio Distrital Inteligente de Clubes (Rotary, Rotaract e Interact)
let _districtClubs;
const getDistrictClubs = async () => _districtClubs || (({ default: _districtClubs } = await import('../server/routes/district-clubs.js')), _districtClubs);
// v4.1269 — Catálogo Maestro de Clubes: la fuente única de clubes de todos los formularios
let _clubCatalog;
const getClubCatalog = async () => _clubCatalog || (({ default: _clubCatalog } = await import('../server/routes/club-catalog.js')), _clubCatalog);
// Programas (v4.1280): identidad única, vinculación distrital, activación por clubes.
let _programs; const getPrograms = async () => _programs || (({ default: _programs } = await import('../server/routes/programs.js')), _programs);
// v4.1321 — Routers que sólo estaban montados en server/server.js (el servidor
// LOCAL) y en producción respondían «Ruta de API no encontrada». Producción
// arranca por ESTE archivo: todo `app.use('/api/…')` de server.js tiene que
// estar también aquí. Lo fija `scripts/check-api-mounts.mjs` en el prebuild.
// ⚠️ La ruta del import va ESCRITA LITERALMENTE en cada uno: Vercel sólo
// empaqueta en la función los archivos que encuentra en un `import('…')`
// literal. Con `import(variable)` (v4.1321) el archivo no viajaba y producción
// respondía «No se puede encontrar el módulo …/agentCenter.js».
let _agentCenter, _learning, _sponsoredClubs, _youthExchange, _ngse, _rotex, _seo;
const getAgentCenter = async () => _agentCenter || (({ default: _agentCenter } = await import('../server/routes/agentCenter.js')), _agentCenter);
const getLearning = async () => _learning || (({ default: _learning } = await import('../server/routes/learning.js')), _learning);
const getSponsoredClubs = async () => _sponsoredClubs || (({ default: _sponsoredClubs } = await import('../server/routes/sponsored-clubs.js')), _sponsoredClubs);
const getYouthExchange = async () => _youthExchange || (({ default: _youthExchange } = await import('../server/routes/youth-exchange.js')), _youthExchange);
const getNgse = async () => _ngse || (({ default: _ngse } = await import('../server/routes/ngse.js')), _ngse);
const getRotex = async () => _rotex || (({ default: _rotex } = await import('../server/routes/rotex.js')), _rotex);
const getSeo = async () => _seo || (({ default: _seo } = await import('../server/routes/seo.js')), _seo);

// ── Route handlers ────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/clubs', clubRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/email-accounts', emailAccountsRoutes);
// Accesos institucionales (v4.932): las cuentas de correo del sitio como
// identidades de acceso, con sus permisos y su perfil.
app.use('/api/institutional', institutionalAccessRoutes);
app.use('/api/rbac', rbacRoutes);
app.use('/api/banner', bannerRoutes);
app.use('/api/design-studio', async (req, res, next) => { try { return (await getDesignStudio())(req, res, next); } catch (e) { console.error('API Error [design-studio]:', e); res.status(500).json({ error: e.message }); } });


app.use('/api/calendar', async (req, res, next) => { try { return (await getCalendar())(req, res, next); } catch (e) { console.error('API Error [calendar]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/ai', async (req, res, next) => { try { return (await getAI())(req, res, next); } catch (e) { console.error('API Error [ai]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/brains', async (req, res, next) => { try { return (await getBrains())(req, res, next); } catch (e) { console.error('API Error [brains]:', e); res.status(500).json({ error: 'Error in brains router', detail: e.message?.slice(0, 200) }); } });

// v4.362 — emergency endpoints declarados directamente acá, FUERA del router
// brains. Si en algún momento el router brains tiene un problema de carga, estos
// siguen respondiendo. Sin auth, sin DB.
app.get('/api/brain-quick', (req, res) => {
    res.json({
        ok: true,
        version: 'v4.362',
        timestamp: new Date().toISOString(),
        runtime: 'vercel-api-index',
        env: {
            node: process.version,
            vercelRegion: process.env.VERCEL_REGION || null,
            hasDbUrl: !!process.env.DATABASE_URL,
            hasGemini: !!process.env.GEMINI_API_KEY,
        },
    });
});

app.get('/api/brain-quick/db', async (req, res) => {
    const t0 = Date.now();
    try {
        const result = await Promise.race([
            prisma.brain.count().then(c => ({ ok: true, count: c })).catch(e => ({ ok: false, error: e.code || e.message?.slice(0, 100) })),
            new Promise(resolve => setTimeout(() => resolve({ ok: false, timeout: true }), 4000)),
        ]);
        res.json({ ...result, elapsedMs: Date.now() - t0, version: 'v4.362' });
    } catch (err) {
        res.status(500).json({ error: err.message?.slice(0, 200), elapsedMs: Date.now() - t0 });
    }
});
app.use('/api/orders', async (req, res, next) => { try { return (await getOrders())(req, res, next); } catch (e) { console.error('API Error [orders]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/payments', async (req, res, next) => { try { return (await getPayments())(req, res, next); } catch (e) { console.error('API Error [payments]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/products', async (req, res, next) => { try { return (await getProducts())(req, res, next); } catch (e) { console.error('API Error [products]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/communications', async (req, res, next) => { try { return (await getCommunications())(req, res, next); } catch (e) { console.error('API Error [communications]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/email-marketing', async (req, res, next) => { try { return (await getEmailMarketing())(req, res, next); } catch (e) { console.error('API Error [email-marketing]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/email-automations', async (req, res, next) => { try { return (await getEmailAutomations())(req, res, next); } catch (e) { console.error('API Error [email-automations]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/translate', async (req, res, next) => { try { return (await getTranslate())(req, res, next); } catch (e) { console.error('API Error [translate]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/analytics', async (req, res, next) => { try { return (await getAnalytics())(req, res, next); } catch (e) { console.error('API Error [analytics]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/leads', async (req, res, next) => { try { return (await getLeads())(req, res, next); } catch (e) { console.error('API Error [leads]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/faqs', async (req, res, next) => { try { return (await getFaqs())(req, res, next); } catch (e) { console.error('API Error [faqs]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/agents', async (req, res, next) => { try { return (await getAgents())(req, res, next); } catch (e) { console.error('API Error [agents]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/site-progress', async (req, res, next) => { try { return (await getSiteProgress())(req, res, next); } catch (e) { console.error('API Error [site-progress]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/admin/districts', async (req, res, next) => { try { return (await getDistricts())(req, res, next); } catch (e) { console.error('API Error [districts]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/whatsapp', async (req, res, next) => { try { return (await getWhatsAppCRM())(req, res, next); } catch (e) { console.error('API Error [whatsapp]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/crm', async (req, res, next) => { try { return (await getCRM())(req, res, next); } catch (e) { console.error('API Error [crm]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/platform-config', async (req, res, next) => { try { return (await getPlatformConfig())(req, res, next); } catch (e) { console.error('API Error [platform-config]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/documents', async (req, res, next) => { try { return (await getDocuments())(req, res, next); } catch (e) { console.error('API Error [documents]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/system', async (req, res, next) => { try { return (await getSystem())(req, res, next); } catch (e) { console.error('API Error [system]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/whatsapp-qr', async (req, res, next) => { try { return (await getWhatsappQr())(req, res, next); } catch (e) { console.error('API Error [whatsapp-qr]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/whatsapp-smart', async (req, res, next) => { try { return (await getWhatsappSmart())(req, res, next); } catch (e) { console.error('API Error [whatsapp-smart]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/content-studio', async (req, res, next) => { try { return (await getContentStudio())(req, res, next); } catch (e) { console.error('API Error [content-studio]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/video-editor', async (req, res, next) => { try { return (await getVideoEditor())(req, res, next); } catch (e) { console.error('API Error [video-editor]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/domains', async (req, res, next) => { try { return (await getDomains())(req, res, next); } catch (e) { console.error('API Error [domains]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/cron', async (req, res, next) => { try { return (await getCron())(req, res, next); } catch (e) { console.error('API Error [cron]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/scout-grants', async (req, res, next) => { try { return (await getScoutGrants())(req, res, next); } catch (e) { console.error('API Error [scout-grants]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/district-analytics', async (req, res, next) => { try { return (await getDistAnalytics())(req, res, next); } catch (e) { console.error('API Error [district-analytics]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/district-ecosystem', async (req, res, next) => { try { return (await getDistEcosystem())(req, res, next); } catch (e) { console.error('API Error [district-ecosystem]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/contribution-campaigns', async (req, res, next) => { try { return (await getContribution())(req, res, next); } catch (e) { console.error('API Error [contribution-campaigns]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/spotlight-slides', async (req, res, next) => { try { return (await getSpotlight())(req, res, next); } catch (e) { console.error('API Error [spotlight-slides]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/link-redirects', async (req, res, next) => { try { return (await getLinkRedirects())(req, res, next); } catch (e) { console.error('API Error [link-redirects]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/anniversaries', async (req, res, next) => { try { return (await getAnniversaries())(req, res, next); } catch (e) { console.error('API Error [anniversaries]:', e); res.status(500).json({ error: e.message }); } });
// Notificaciones de Contribuciones (v4.856) — perfiles, beneficiarios y plantillas.
app.use('/api/notification-profiles', async (req, res, next) => { try { return (await getNotifProfiles())(req, res, next); } catch (e) { console.error('API Error [notification-profiles]:', e); res.status(500).json({ error: e.message }); } });

// Club Platform Insights — Informes Ejecutivos Inteligentes (v4.552.0)
app.use('/api/reports', async (req, res, next) => { try { return (await getReports())(req, res, next); } catch (e) { console.error('API Error [reports]:', e); res.status(500).json({ error: e.message }); } });

// Social Publishing Engine — Phase 1 (Meta OAuth + accounts management)
app.use('/api/social', async (req, res, next) => { try { return (await getSocial())(req, res, next); } catch (e) { console.error('API Error [social]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/social-composer', async (req, res, next) => { try { return (await getSocialComposer())(req, res, next); } catch (e) { console.error('API Error [social-composer]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/distribution', async (req, res, next) => { try { return (await getDistribution())(req, res, next); } catch (e) { console.error('API Error [distribution]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/trainings', async (req, res, next) => { try { return (await getTrainings())(req, res, next); } catch (e) { console.error('API Error [trainings]:', e); res.status(500).json({ error: e.message, detail: e.message?.slice(0, 200) }); } });

// Donaciones + reportes financieros (v4.410 hotfix — el mount faltaba en api/index.js)
app.use('/api/financial', async (req, res, next) => { try { return (await getFinancial())(req, res, next); } catch (e) { console.error('API Error [financial]:', e); res.status(500).json({ error: e.message }); } });

// Bóveda de Fondos: balance + solicitudes de retiro (v4.411 hotfix — mismo bug que financial)
app.use('/api/payouts', async (req, res, next) => { try { return (await getPayouts())(req, res, next); } catch (e) { console.error('API Error [payouts]:', e); res.status(500).json({ error: e.message }); } });

// Calendario de Capacitaciones y Soporte (v4.563.0)
app.use('/api/training', async (req, res, next) => { try { return (await getTraining())(req, res, next); } catch (e) { console.error('API Error [training]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/project-fair', async (req, res, next) => { try { return (await getProjectFair())(req, res, next); } catch (e) { console.error('API Error [project-fair]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/event-registrations', async (req, res, next) => { try { return (await getEventRegistrations())(req, res, next); } catch (e) { console.error('API Error [event-registrations]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/event-funds', async (req, res, next) => { try { return (await getEventFunds())(req, res, next); } catch (e) { console.error('API Error [event-funds]:', e); res.status(500).json({ error: e.message }); } });

// SEO Inteligente (AI SEO Engine) — v4.703
app.use('/api/seo-engine', async (req, res, next) => { try { return (await getSeoEngine())(req, res, next); } catch (e) { console.error('API Error [seo-engine]:', e); res.status(500).json({ error: e.message }); } });

// Centro de Control Operacional de Automatizaciones (v4.1114.0)
app.use('/api/mission-control', async (req, res, next) => { try { return (await getMissionControl())(req, res, next); } catch (e) { console.error('API Error [mission-control]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/content-activation', async (req, res, next) => { try { return (await getContentActivation())(req, res, next); } catch (e) { console.error('API Error [content-activation]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/rotary-en-accion', async (req, res, next) => { try { return (await getRotaryEnAccion())(req, res, next); } catch (e) { console.error('API Error [rotary-en-accion]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/site-modules', async (req, res, next) => { try { return (await getSiteModules())(req, res, next); } catch (e) { console.error('API Error [site-modules]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/district-clubs', async (req, res, next) => { try { return (await getDistrictClubs())(req, res, next); } catch (e) { console.error('API Error [district-clubs]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/club-catalog', async (req, res, next) => { try { return (await getClubCatalog())(req, res, next); } catch (e) { console.error('API Error [club-catalog]:', e); res.status(500).json({ error: e.message }); } });
// Sitio web de Club Platform (v4.1348): el sitio institucional de la plataforma.
let _platformSite; const getPlatformSite = async () => _platformSite || (({ default: _platformSite } = await import('../server/routes/platform-site.js')), _platformSite);
app.use('/api/platform-site', async (req, res, next) => { try { return (await getPlatformSite())(req, res, next); } catch (e) { console.error('API Error [platform-site]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/programas', async (req, res, next) => { try { return (await getPrograms())(req, res, next); } catch (e) { console.error('API Error [programas]:', e); res.status(500).json({ error: e.message }); } });
// v4.1321 — AI Agent Command Center, Cursos (LMS) y los módulos de juventud: antes, sólo en server.js.
app.post('/api/ping-footer', (req, res) => {
    res.json({ status: 'alive', timestamp: new Date().toISOString(), bodySize: JSON.stringify(req.body || {}).length });
});
app.use('/api/agent-center', async (req, res, next) => { try { return (await getAgentCenter())(req, res, next); } catch (e) { console.error('API Error [agent-center]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/cursos', async (req, res, next) => { try { return (await getLearning())(req, res, next); } catch (e) { console.error('API Error [cursos]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/sponsored-clubs', async (req, res, next) => { try { return (await getSponsoredClubs())(req, res, next); } catch (e) { console.error('API Error [sponsored-clubs]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/youth-exchange', async (req, res, next) => { try { return (await getYouthExchange())(req, res, next); } catch (e) { console.error('API Error [youth-exchange]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/ngse', async (req, res, next) => { try { return (await getNgse())(req, res, next); } catch (e) { console.error('API Error [ngse]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/rotex', async (req, res, next) => { try { return (await getRotex())(req, res, next); } catch (e) { console.error('API Error [rotex]:', e); res.status(500).json({ error: e.message }); } });
app.use('/api/seo', async (req, res, next) => { try { return (await getSeo())(req, res, next); } catch (e) { console.error('API Error [seo]:', e); res.status(500).json({ error: e.message }); } });

// ── robots.txt y sitemap.xml EN LA RAÍZ ───────────────────────────────────────
//
// Van montados acá, antes del catch-all, porque un rastreador los pide siempre
// en la raíz del dominio y en ningún otro sitio. Hasta v4.702 sólo existían bajo
// `/api/public/seo/…`, así que `GET /robots.txt` caía en la SPA y devolvía HTML
// con un 200: para Google, un sitio sin robots.txt y sin sitemap.
app.get('/robots.txt', async (req, res, next) => {
    try {
        // En el dominio público del sitio institucional EN VIVO, el robots es el suyo (v4.1348).
        const { platformRobots } = await import('../server/lib/platformSiteServe.js');
        const own = await platformRobots(req.hostname).catch(() => null);
        if (own) return res.type('text/plain').send(own);
        const { getRobotsTxt } = await import('../server/controllers/seoController.js');
        return getRobotsTxt(req, res, next);
    } catch (e) {
        console.error('[seo] robots.txt:', e);
        res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\n');
    }
});
app.get(['/sitemap.xml', '/sitemap_index.xml'], async (req, res, next) => {
    try {
        const { platformSitemap } = await import('../server/lib/platformSiteServe.js');
        const own = await platformSitemap(req.hostname).catch(() => null);
        if (own) return res.type('application/xml').send(own);
        const { getSitemap } = await import('../server/controllers/seoController.js');
        return getSitemap(req, res, next);
    } catch (e) {
        console.error('[seo] sitemap.xml:', e);
        res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>');
    }
});

// Captura cualquier método (GET, POST, PUT, PATCH, DELETE) que empiece por /api y no esté montado
// Evita que Express responda con HTML a peticiones JSON no encontradas
app.all('/api/*', (req, res) => {
    console.error(`[api] Ruta no montada: ${req.method} ${req.path}`);
    return res.status(404).json({ error: `Ruta de API no encontrada: ${req.method} ${req.path}` });
});

// ── Frontend & SEO Injection ──────────────────────────────────────────────────
app.get('*', async (req, res) => {
    // v4.649 — Una ruta /api que no esté montada arriba llega hasta aquí. Antes
    // se hacía `return` a secas: la petición se quedaba SIN RESPUESTA y el
    // navegador giraba hasta el timeout, sin ningún error que mirar. Fue lo que
    // escondió durante tres versiones que /api/event-registrations nunca se
    // había montado. Ahora se contesta 404 y se deja constancia en el log.
    if (req.path.startsWith('/api')) {
        console.error(`[api] Ruta no montada: ${req.method} ${req.path}`);
        return res.status(404).json({ error: `Ruta de API no encontrada: ${req.path}` });
    }

    // ── Global SaaS Redirect Logic ──
    const hostname = req.hostname || '';
    const isMainDomain = hostname === 'clubplatform.org' || 
                         hostname === 'www.clubplatform.org' || 
                         hostname === 'rotaryclubplatform.org' || 
                         hostname === 'www.rotaryclubplatform.org';
    
    // Redirect root or any non-system path if active
    const isSystemPath = req.path.startsWith('/admin') || 
                         req.path.startsWith('/api') || 
                         req.path.startsWith('/media') || 
                         req.path.startsWith('/assets');
    
    // Con el sitio institucional EN VIVO en este host, la redirección al panel
    // se apaga sola: el dominio público muestra el sitio (v4.1348).
    let institutionalLive = false;
    if (isMainDomain && !isSystemPath) {
        try {
            const { liveSite, hostMatches } = await import('../server/lib/platformSiteServe.js');
            institutionalLive = hostMatches(await withDeadline(liveSite(), DOCUMENT_BUDGET.redirectsMs, 'platform_site_live'), hostname);
        } catch { institutionalLive = false; }
    }
    // Una vista previa privada nunca se indexa, se sirva donde se sirva.
    if (req.path.startsWith('/vista-previa')) res.setHeader('X-Robots-Tag', 'noindex, nofollow');

    if (isMainDomain && !isSystemPath && !institutionalLive) {
        try {
            const redirectConfig = await withDeadline(prisma.platformConfig.findFirst({
                where: { key: 'saas_redirect' }
            }), DOCUMENT_BUDGET.redirectsMs, 'saas_redirect');
            
            if (redirectConfig?.value === 'true') {
                const targetUrl = `https://app.clubplatform.org${req.path === '/' ? '' : req.path}`;
                res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
                return res.redirect(302, targetUrl);
            }
        } catch (e) {
            console.error('[RED-v4.142] Redirect Error:', e);
        }
    }

    // ── Redirecciones de enlaces del sitio ───────────────────────────────────
    //
    // Va ANTES de servir el documento: una dirección corta como
    // `/conferencia` no es una página de la aplicación, así que si llegara al
    // catch-all el visitante vería la pantalla de «no encontrado».
    //
    // Es un salto HTTP de verdad y no un `<Navigate>` de React a propósito: la
    // vista previa de WhatsApp, los rastreadores y `curl` no ejecutan
    // JavaScript. Mismo motivo por el que el `<head>` se resuelve acá (v4.702).
    try {
        const { readRedirectsForHost, recordClick, recordBlockedScan, lookupQrByCode } = await import('../server/lib/linkRedirectStore.js');
        const { matchLink } = await import('../server/lib/linkRedirects.js');
        const { describeClick, redirectStatus, forwardedSearch } = await import('../server/lib/linkTracking.js');
        const {
            readQrParam, stripQrParam, qrAccessState, linkAccessState, blockedHttpStatus, unavailablePage,
        } = await import('../server/lib/linkQr.js');

        const search = req.originalUrl.includes('?')
            ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
            : '';

        // v4.1278 — `?qr=código` es la marca de que la visita viene de un
        // código QR nuestro. Se lee de la query ANTES de todo: decide a qué
        // contador va el acceso y si el código sigue vigente.
        const qrCode = readQrParam(search);

        // La página que ve quien escanea un código que NO salta. Se sirve
        // entera desde acá —no la aplicación de React— y sin caché: un código
        // pausado que se reactiva tiene que volver a saltar en el escaneo
        // siguiente, y un teléfono no tiene por qué recordar la página vieja.
        const paginaNoDisponible = (state) => {
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            if (state === 'paused') res.setHeader('Retry-After', '3600');
            return res.status(blockedHttpStatus(state)).send(
                unavailablePage({ state, siteName: hostname, homeUrl: `https://${hostname}/` })
            );
        };

        // La lista del sitio va CACHEADA (60 s), así que una página normal no
        // paga ninguna consulta de más por pasar por acá.
        // v4.1180 — con TOPE: si la base no contesta, se sigue sin redirección en
        // vez de dejar al visitante esperando un documento que no llega.
        const link = matchLink(req.path, await withDeadline(
            readRedirectsForHost(hostname), DOCUMENT_BUDGET.redirectsMs, 'redirects'));
        if (link) {
            // Los UTM se leen ANTES de resolver el salto: son parte del clic, no
            // del destino, y se miden aunque el enlace no los propague.
            const click = describeClick({
                headers: req.headers,
                search,
                userAgent: req.headers['user-agent'] || '',
                ip: req.ip || req.headers['x-forwarded-for'] || '',
                method: req.method,
                clubId: link.clubId,
            });

            // El QR que trae la visita, si es de este enlace. Un código que no
            // es de este enlace —o que no existe— se trata como clic directo:
            // el enlace sigue funcionando y no se le atribuye nada a nadie.
            const qr = qrCode ? (link.qrs || []).find(q => q.code === qrCode) || null : null;
            if (qr) {
                const estado = qrAccessState(qr);
                if (estado !== 'active') {
                    // Vencido, pausado, deshabilitado o eliminado: no se salta y
                    // queda registrado que lo escanearon — eso es lo que le dice
                    // al administrador si vale la pena extender la vigencia.
                    await recordBlockedScan({ link, qr, state: estado, click });
                    return paginaNoDisponible(estado);
                }
            }

            // Se mide ANTES de responder y en UNA sola ida a la base. En Vercel
            // la función se CONGELA al cerrar la respuesta, así que «registrar
            // después» no existe: quedaría a medias. `recordClick` nunca lanza —
            // un fallo midiendo no puede costar la redirección.
            await recordClick({ link, click, qr });

            // Al destino le llega lo que traía el visitante, no nuestra
            // contabilidad: el `?qr=` se quita antes de reenviar la query.
            const destino = link.target + (() => {
                const q = forwardedSearch(stripQrParam(search), { forwardQuery: link.forwardQuery !== false });
                if (!q) return '';
                return (link.target.includes('?') ? '&' : '?') + q.slice(1);
            })();

            // Un acceso por QR NUNCA es permanente, aunque el enlace lo sea: un
            // 301 cacheado en el teléfono dejaría de contar cada escaneo
            // siguiente, y medir es exactamente lo que el QR vino a hacer.
            const permanente = Boolean(link.permanent) && !qr;

            // Una redirección temporal NO se cachea: es lo que permite
            // corregirla, que el cambio se note en la siguiente visita y —sobre
            // todo— que el clic se siga contando. Un 301 cacheado deja de
            // preguntar, así que deja de medirse. La permanente la elige el
            // administrador sabiendo eso.
            if (!permanente) res.setHeader('Cache-Control', 'no-store');
            return res.redirect(
                redirectStatus({ permanent: permanente, method: req.method }),
                destino
            );
        }

        // Ningún enlace ACTIVO casó, pero la visita trae un código QR: alguien
        // escaneó un afiche cuyo enlace fue pausado o eliminado. Merece la
        // página institucional, no la portada ni un «no encontrado». Es el
        // camino raro y es el único que consulta la base por código.
        if (qrCode) {
            const hit = await withDeadline(lookupQrByCode(qrCode), DOCUMENT_BUDGET.redirectsMs, 'qr-lookup');
            if (hit?.qr && hit.link) {
                const estadoQr = qrAccessState(hit.qr);
                const estadoEnlace = linkAccessState(hit.link);
                const estado = estadoQr !== 'active' ? estadoQr : estadoEnlace;
                if (estado !== 'active') {
                    const click = describeClick({
                        headers: req.headers, search,
                        userAgent: req.headers['user-agent'] || '',
                        ip: req.ip || req.headers['x-forwarded-for'] || '',
                        method: req.method, clubId: hit.link.clubId,
                    });
                    await recordBlockedScan({ link: hit.link, qr: hit.qr, state: estado, click });
                    return paginaNoDisponible(estado);
                }
            }
        }
    } catch (e) {
        // Nunca se rompe la página por esto: sin redirección, se sirve el sitio.
        console.error('[redirects]', e.message);
    }

    // ── SEO Inteligente: el <head> se resuelve en el servidor ────────────────
    //
    // Hasta v4.702 esto AÑADÍA `<meta name="description">`, `og:title` y
    // `og:image` antes de `</head>`, sin retirar los que `index.html` ya trae
    // escritos a mano. El documento quedaba con DOS `og:title` y toda red social
    // lee la primera aparición: la genérica de la plataforma. Ese es el motivo
    // exacto de que compartir cualquier sitio alojado mostrara la tarjeta
    // "Rotary ClubPlatform — Servicio por encima del interés propio" en vez de
    // la del sitio, y de que la vista previa no llevara imagen.
    //
    // Además la inyección era por SITIO, no por página —todas las direcciones
    // del mismo dominio compartían título y descripción— y el contenido se
    // interpolaba sin escapar, así que una comilla en el nombre o la
    // descripción del club partía la etiqueta.
    //
    // `renderPublicDocument` resuelve la entidad real de la dirección, retira lo
    // que va a escribir y escribe una sola vez, escapado, con canonical, JSON-LD
    // y Twitter Cards. Ver `server/lib/seoRender.js`.
    // ── Un archivo que no existe da 404, NO el documento (v4.789) ──
    //
    // `vercel.json` manda a esta función todo lo que no sea `/api/`, así que un
    // `/assets/ContentStudio-VIEJO.js` —que pide un navegador con el
    // `index.html` de un despliegue anterior— llegaba hasta abajo y recibía la
    // aplicación entera con estado 200 y `Content-Type: text/html`.
    //
    // Ese es el defecto del panel en blanco: el `import()` de `React.lazy`
    // intenta interpretar HTML como módulo, falla, y React CACHEA la promesa
    // rechazada — el componente ya no carga en toda la sesión, por más veces
    // que se navegue. Sólo lo arregla recargar, que es exactamente lo que se
    // reportó.
    //
    // Con un 404 de verdad el cliente puede atraparlo y recuperarse solo.
    if (isBuildAssetPath(req.path)) {
        res.setHeader('Cache-Control', 'no-store');

        // ── Rescate de una pestaña con el documento viejo en caché (v4.791) ──
        //
        // El 404 limpio corrige el diagnóstico pero no rescata a quien YA tenía
        // guardado el documento anterior a v4.789 —el que se servía sin
        // instrucciones de caché—: esa pestaña sigue pidiendo archivos de una
        // versión que no existe y se queda en blanco igual, porque el código
        // que sabría recuperarse vive justamente en el archivo que no llega.
        //
        // Lo único que ese navegador va a ejecutar es lo que le devolvamos en
        // el lugar del módulo. Se le devuelve un módulo mínimo que recarga: la
        // recarga trae el documento nuevo, que ya no se cachea, y con él los
        // archivos que sí existen.
        //
        // Sólo para peticiones de PROGRAMA (`Sec-Fetch-Dest: script`), que son
        // las de un `<script type="module">` o un `import()`. Una imagen o una
        // hoja de estilos siguen dando 404: ahí no hay nada que rescatar.
        if (isBuildScriptPath(req.path) && req.get('sec-fetch-dest') === 'script') {
            return res.status(200).type('application/javascript').send(reloadShim());
        }

        return res.status(404).type('text/plain')
            .send('Archivo no encontrado. Probablemente pertenece a una versión anterior del sitio.');
    }

    // ── El documento, con TOPE de tiempo y caché con respaldo (v4.1180) ──
    //
    // Causa raíz de la página en blanco de rotary4281.org: el documento HTML se
    // entregaba DESPUÉS de resolver el <head> contra la base, sin ningún tope.
    // Con la función compartida (Fluid compute atiende visitas y crons en la
    // misma instancia) y el pool de conexiones ocupado, esa espera podía durar
    // decenas de segundos: el navegador no recibía ni un byte, la pestaña se
    // quedaba en blanco con el indicador girando, y recargar o cambiar de red
    // «lo arreglaba» porque caía en otra instancia. Ahora:
    //   1. `index.html` se lee del disco UNA vez por instancia.
    //   2. El documento resuelto se cachea por dominio y ruta (SWR): una visita
    //      repetida no toca la base, y si la base falla se sirve el último bueno.
    //   3. Si nada de eso alcanza dentro de `DOCUMENT_BUDGET.renderMs`, se
    //      entrega el documento BASE: pierde las etiquetas de SEO de esa visita,
    //      no la página. Ninguna dependencia lenta deja el sitio en blanco.
    const t0 = Date.now();
    const html = readIndexHtml();
    if (!html) return res.status(404).send('Frontend not built.');

    let doc = null;
    let source = 'base';
    try {
        const { renderPublicDocument } = await import('../server/lib/seoServe.js');
        const key = documentCacheKey(hostname, req.path);
        const out = await documentCache.get(key, async () => {
            if (institutionalLive) {
                const { platformDocument } = await import('../server/lib/platformSiteServe.js');
                const own = await platformDocument({ html, host: hostname, path: req.path });
                if (own) return own;
            }
            return renderPublicDocument({
                html,
                host: hostname,
                path: req.path,
                protocol: req.headers['x-forwarded-proto'] || 'https',
            });
        }, { deadlineMs: DOCUMENT_BUDGET.renderMs });
        doc = out.value;
        source = out.source;
        if (out.error) console.warn(`[doc] ${hostname}${req.path}: se sirve copia previa (${out.error.message})`);
    } catch (err) {
        // Un fallo o una demora del módulo de SEO NUNCA puede dejar el sitio sin
        // servir: se entrega el documento base.
        console.error(`[doc] ${hostname}${req.path}: se sirve el documento base —`, err?.message || err);
    }

    const headers = baseDocumentHeaders();
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    // Diagnóstico sin abrir los logs: cuánto tardó y de dónde salió el
    // documento (computed | fresh | stale | base). Lo lee `scripts/site-health.mjs`.
    res.setHeader('Server-Timing', serverTiming([['doc', Date.now() - t0, source]]));
    res.setHeader('X-Doc-Source', source);
    // Una entidad que ya no existe responde 404 y no 200 con la SPA vacía (un
    // *soft 404* se indexa como página buena). Sólo con un documento resuelto:
    // el documento base no sabe si la entidad existe y responde 200.
    res.status(doc ? doc.status : 200);
    res.send(doc ? doc.html : html);
});

// `index.html` no cambia mientras viva la instancia (cambia con el despliegue,
// que es otra instancia): leerlo del disco en cada visita era trabajo sin
// motivo dentro del camino crítico.
let indexHtmlCache = null;
function readIndexHtml() {
    if (indexHtmlCache) return indexHtmlCache;
    try {
        const indexPath = path.resolve(process.cwd(), 'dist/index.html');
        if (!fs.existsSync(indexPath)) return null;
        indexHtmlCache = fs.readFileSync(indexPath, 'utf8');
        return indexHtmlCache;
    } catch (e) {
        console.error('[doc] no se pudo leer dist/index.html:', e.message);
        return null;
    }
}

const documentCache = createSwrCache({
    ttlMs: DOCUMENT_BUDGET.cacheTtlMs,
    staleMs: DOCUMENT_BUDGET.cacheStaleMs,
    max: DOCUMENT_BUDGET.cacheMax,
});

export default app;
// FORCE REBUILD 4.1191.0 (Visual Optimization CTA & Footer v4.1191.0 🎨📬✨)
