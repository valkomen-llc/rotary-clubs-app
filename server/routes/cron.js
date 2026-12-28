import { publicOriginOf } from '../lib/publicOrigin.js';
import express from 'express';
import { invalidateSiteConfig } from '../lib/siteConfigCache.js';
import { PrismaClient } from '@prisma/client';
import { routeToModel } from '../lib/ai-router.js';
import WhatsAppService from '../services/WhatsAppService.js';
import EmailService from '../services/EmailService.js';
import { runScheduledPublicationsDue } from '../controllers/socialPublishingController.js';
import { runComposerScheduledTargetsDue } from '../lib/socialComposerWorker.js';
import { processAllActivations } from '../services/activationService.js';
import { processScheduledCampaigns, processAbTests, processEmailQueue } from '../controllers/emailMarketingController.js';
import { processEmailAutomations } from '../controllers/emailAutomationController.js';
import { sweepStaleDossiers } from '../services/brainSynthesis.js';
import { decryptToken } from '../lib/tokenCrypto.js';
import { getAccountInsights } from '../services/insightsService.js';
import { auditSocial } from '../lib/socialAudit.js';

const router = express.Router();
const prisma = new PrismaClient();

// ── Vercel Cron endpoint: /api/cron/publish-scheduled ───────────────────────
// Configurar en vercel.json con schedule "*/5 * * * *" (cada 5 minutos).
// Tomá las SocialPublications con status='scheduled' y scheduledFor <= NOW
// y publicalas via la lógica de socialPublishingController.publishToAccount.
// Protegido por CRON_SECRET (Vercel envía Authorization: Bearer <CRON_SECRET>).
router.get('/publish-scheduled', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON publish-scheduled] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const startedAt = new Date();
        const [legacySummary, composerSummary] = await Promise.all([
            runScheduledPublicationsDue({ now: startedAt }).catch(e => ({ processed: 0, error: e.message })),
            runComposerScheduledTargetsDue({ now: startedAt, timeBudgetMs: 45_000 }).catch(e => ({ processed: 0, error: e.message })),
        ]);
        const elapsedMs = Date.now() - startedAt.getTime();
        console.log(`[CRON publish-scheduled] legacy=${legacySummary.processed} composer=${composerSummary.processed} in ${elapsedMs}ms`);
        res.json({
            ok: true,
            processed: (legacySummary.processed || 0) + (composerSummary.processed || 0),
            legacy: legacySummary,
            composer: composerSummary,
            elapsedMs,
        });
    } catch (e) {
        console.error('[CRON publish-scheduled] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ── Vercel Cron endpoint: /api/cron/distribution-tick ───────────────────────
// v4.864 — Cada minuto. Toma los destinos que vencieron y los publica, uno por
// uno, respetando el intervalo de su campaña.
//
// Es UNA de las tres vías que llaman al mismo `advance`: el cron (siempre), el
// sondeo del navegador (el más rápido cuando alguien mira) y el reintento
// manual. Los UPDATE condicionales de adentro impiden que dos hagan el mismo
// trabajo. No quitar el cron: sin él, una campaña se queda parada en cuanto el
// usuario cierra la pestaña.
//
// Presupuesto de tiempo porque la función corta: lo que no entra espera al
// minuto siguiente y se devuelve en `pending`, en vez de perderse en silencio.
router.get('/distribution-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON distribution-tick] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { advance } = await import('../lib/distributionQueue.js');
        const summary = await advance({ now: new Date(), timeBudgetMs: 45_000 });
        console.log(`[CRON distribution-tick] processed=${summary.processed} pending=${summary.pending ?? 0}`);
        res.json({ ok: true, ...summary });
    } catch (e) {
        console.error('[CRON distribution-tick] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// Vercel Cron endpoint: /api/cron/process-expirations
// Se ejecuta diariamente para alertar sobre renovaciones de SaaS
router.get('/process-expirations', async (req, res) => {
    try {
        // 1. Validación de seguridad de Vercel Cron
        const authHeader = req.headers.authorization;
        if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
            console.warn('[CRON] Intento de acceso no autorizado');
            return res.status(401).json({ error: 'Unauthorized cron trigger' });
        }

        console.log('[CRON] 🚀 Iniciando procesamiento de expiraciones de suscripción...');
        
        const gracePeriodDays = 5;
        const suspensionDate = new Date();
        suspensionDate.setDate(suspensionDate.getDate() - gracePeriodDays);

        // 1.5 SUSPENSIÓN AUTOMÁTICA (Clubs y Distritos)
        const [suspensionClubs, suspensionDistricts] = await Promise.all([
            prisma.club.updateMany({
                where: { status: 'active', expirationDate: { not: null, lt: suspensionDate } },
                data: { status: 'inactive', subscriptionStatus: 'expired' }
            }),
            prisma.district.updateMany({
                where: { status: 'active', expirationDate: { not: null, lt: suspensionDate } },
                data: { status: 'inactive', subscriptionStatus: 'expired' }
            })
        ]);

        if (suspensionClubs.count > 0 || suspensionDistricts.count > 0) {
            // v4.1204 — un sitio recién suspendido tiene que pintar su barra.
            invalidateSiteConfig();
            console.log(`[CRON] 🚨 SUSPENSIÓN AUTOMÁTICA: ${suspensionClubs.count} clubes y ${suspensionDistricts.count} distritos pasados a inactivos.`);
        }

        // 2. Obtener Entidades (Clubs y Distritos) para evaluar
        const [clubs, districts] = await Promise.all([
            prisma.club.findMany({
                where: {
                    expirationDate: { not: null },
                    OR: [ { subscriptionStatus: 'expired' }, { subscriptionStatus: 'active', expirationDate: { lt: new Date(Date.now() + 16 * 24 * 60 * 60 * 1000) } } ],
                    OR: [ { lastNotificationSent: null }, { lastNotificationSent: { lt: new Date(Date.now() - 23 * 60 * 60 * 1000) } } ]
                }
            }),
            prisma.district.findMany({
                where: {
                    expirationDate: { not: null },
                    OR: [ { subscriptionStatus: 'expired' }, { subscriptionStatus: 'active', expirationDate: { lt: new Date(Date.now() + 16 * 24 * 60 * 60 * 1000) } } ],
                    OR: [ { lastNotificationSent: null }, { lastNotificationSent: { lt: new Date(Date.now() - 23 * 60 * 60 * 1000) } } ]
                }
            })
        ]);

        const allEntities = [
            ...clubs.map(c => ({ ...c, entityType: 'club' })),
            ...districts.map(d => ({ ...d, entityType: 'district', name: d.name || `Distrito ${d.number}` }))
        ];

        console.log(`[CRON] Se encontraron ${allEntities.length} entidades para evaluar (${clubs.length} clubes, ${districts.length} distritos).`);
        let processedCount = 0;

        for (const entity of allEntities) {
            const today = new Date();
            const expDate = new Date(entity.expirationDate);
            const diffDays = Math.ceil((expDate - today) / (1000 * 60 * 60 * 24));
            
            let shouldNotify = false;
            let urgencyLevel = '';

            if (diffDays <= 0) {
                shouldNotify = true;
                urgencyLevel = 'CRÍTICA: PLATAFORMA VENCIDA';
            } else if (diffDays === 1) {
                shouldNotify = true;
                urgencyLevel = 'URGENTE: VENCE MAÑANA';
            } else if (diffDays === 7) {
                shouldNotify = true;
                urgencyLevel = 'PREVENTIVA: 1 SEMANA';
            } else if (diffDays === 15) {
                shouldNotify = true;
                urgencyLevel = 'AVISO: 15 DÍAS';
            }

            if (!shouldNotify && entity.subscriptionStatus !== 'expired') continue;
            if (entity.subscriptionStatus === 'expired') urgencyLevel = 'CRÍTICA: PLATAFORMA SUSPENDIDA';

            console.log(`[CRON] Notificando a ${entity.entityType === 'club' ? 'Club' : 'Distrito'} ${entity.name} (Días: ${diffDays}, Nivel: ${urgencyLevel})`);

            // 3. Generar mensaje con IA
            let messageContent = '';
            try {
                const isDistrict = entity.entityType === 'district';
                const systemPrompt = `Eres el "Concierge de Renovaciones" de Rotary ClubPlatform. Tu misión es redactar mensajes diplomáticos, persuasivos y cálidos para que los ${isDistrict ? 'distritos' : 'clubes'} rotarios renueven su infraestructura digital.
Tono: Institucional, agradecido, resaltando el impacto que su ${isDistrict ? 'distrito' : 'club'} tiene en la comunidad a través de su sitio web.
Instrucciones: Genera un texto para WhatsApp (con emojis profesionales) y un párrafo para Email. 
NO uses comillas. NO menciones precios específicos.`;

                const userPrompt = `${isDistrict ? 'Distrito' : 'Club'}: ${entity.name}
Estado: ${urgencyLevel}
Días restantes: ${diffDays < 0 ? 'Vencido hace ' + Math.abs(diffDays) : diffDays}
Link de Pago Seguro: https://${entity.domain || entity.subdomain + (isDistrict ? '.distrito.rotarylatir.org' : '.rotarylatir.org')}/admin/configuracion
Estructura de respuesta:
WHATSAPP: [Mensaje aquí]
EMAIL: [Mensaje aquí]`;

                const aiOutput = await routeToModel('gemini-2.5-flash', systemPrompt, userPrompt);
                messageContent = aiOutput;
            } catch (err) {
                messageContent = `WHATSAPP: Estimados directivos de ${entity.name}, les recordamos la renovación de su plataforma digital (${urgencyLevel}).\nEMAIL: Les informamos que su suscripción requiere atención para asegurar la continuidad.`;
            }

            const waMatch = messageContent.match(/WHATSAPP:\s*([\s\S]*?)(?=EMAIL:|$)/i);
            const emailMatch = messageContent.match(/EMAIL:\s*([\s\S]*)/i);
            const waMessage = waMatch ? waMatch[1].trim() : '';
            const emailBody = emailMatch ? emailMatch[1].trim() : '';

            // 4. WhatsApp
            if (entity.billingContactPhone && waMessage) {
                const waRes = await WhatsAppService.sendPlatformMessage({
                    to: entity.billingContactPhone,
                    message: waMessage
                });
                if (waRes.success) {
                    await EmailService.logCommunication({
                        clubId: entity.entityType === 'club' ? entity.id : null,
                        districtId: entity.entityType === 'district' ? entity.id : null,
                        type: 'whatsapp',
                        recipient: entity.billingContactPhone,
                        content: waMessage,
                        status: 'sent',
                        subject: 'Recordatorio de Renovación (SaaS)'
                    });
                }
            }

            // 5. Email
            if (entity.billingContactEmail && emailBody) {
                const subject = `📌 Acción Requerida: Renovación de Plataforma - ${entity.name}`;
                const html = `
                    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #eee; border-radius: 15px; overflow: hidden;">
                        <div style="background: #013388; color: white; padding: 30px; text-align: center;">
                            <h2 style="margin:0;">Rotary ClubPlatform</h2>
                        </div>
                        <div style="padding: 30px; color: #333; line-height: 1.6;">
                            <h3 style="color: #013388;">${urgencyLevel}</h3>
                            <p>${emailBody.replace(/\n/g, '<br>')}</p>
                            <div style="text-align: center; margin: 40px 0;">
                                <a href="https://${entity.domain || entity.subdomain + (entity.entityType === 'district' ? '.distrito.rotarylatir.org' : '.rotarylatir.org')}/admin/configuracion" 
                                   style="background: #E29C00; color: white; padding: 15px 30px; text-decoration: none; border-radius: 10px; font-weight: bold;">
                                   Renovar Ahora en mi Panel
                                </a>
                            </div>
                            <p style="font-size: 12px; color: #999;">Este es un mensaje automático del sistema de facturación centralizado de Valkomen LLC.</p>
                        </div>
                    </div>
                `;
                await EmailService.sendPlatformEmail({ to: entity.billingContactEmail, subject, html });
            }

            // 6. Actualizar registro
            if (entity.entityType === 'club') {
                await prisma.club.update({ where: { id: entity.id }, data: { lastNotificationSent: new Date() } });
            } else {
                await prisma.district.update({ where: { id: entity.id }, data: { lastNotificationSent: new Date() } });
            }

            processedCount++;
        }

        res.json({ success: true, processed: processedCount, message: `Completado. ${processedCount} entidades notificadas.` });

    } catch (error) {
        console.error('[CRON] Error fatal:', error);
        res.status(500).json({ error: error.message });
    }
});

// Vercel Cron endpoint: /api/cron/process-activations
// Supervisa el pipeline de activación de todos los sitios: detecta fases
// recién completadas y notifica al representante por WhatsApp + Email.
router.get('/process-activations', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON process-activations] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const startedAt = Date.now();
        const summary = await processAllActivations();
        const elapsedMs = Date.now() - startedAt;
        console.log(`[CRON process-activations] evaluados=${summary.clubsEvaluated} avanzaron=${summary.clubsAdvanced} notificaciones=${summary.notificationsSent} en ${elapsedMs}ms`);
        res.json({ ok: true, ...summary, elapsedMs });
    } catch (e) {
        console.error('[CRON process-activations] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// Vercel Cron endpoint: /api/cron/send-scheduled-emails
// Envía las campañas de Email Marketing programadas cuya hora ya llegó.
// Configurar en vercel.json con schedule "*/5 * * * *" (cada 5 minutos).
router.get('/send-scheduled-emails', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON send-scheduled-emails] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const startedAt = Date.now();
        const baseUrl = publicOriginOf(req);
        const summary = await processScheduledCampaigns({ baseUrl });
        // v4.1442 — las programadas sólo se ENCOLAN; la cola drena aquí y,
        // cada minuto, en /email-queue-tick (por turnos entre sitios).
        let queue = null;
        try {
            queue = await processEmailQueue({ baseUrl, budgetMs: 60000 });
        } catch (qErr) {
            console.error('[CRON send-scheduled-emails] cola error:', qErr.message);
        }
        // Procesa también las automatizaciones (secuencias por etiqueta) en la misma corrida.
        let automations = null;
        try {
            automations = await processEmailAutomations({ baseUrl });
        } catch (autoErr) {
            console.error('[CRON send-scheduled-emails] automations error:', autoErr.message);
        }
        // Decide el ganador de las pruebas A/B cuya ventana ya venció y envía al resto.
        let abTests = null;
        try {
            abTests = await processAbTests({ baseUrl });
        } catch (abErr) {
            console.error('[CRON send-scheduled-emails] A/B error:', abErr.message);
        }
        const elapsedMs = Date.now() - startedAt;
        console.log(`[CRON send-scheduled-emails] campañas: evaluadas=${summary.evaluated} enviadas=${summary.processed} fallidas=${summary.failed}` +
            (automations ? ` · automatizaciones: activas=${automations.automations} inscritos=${automations.enrolled} pasos=${automations.sent}` : '') +
            (abTests ? ` · A/B: evaluadas=${abTests.evaluated} decididas=${abTests.decided} resto=${abTests.remainderSent}` : '') +
            ` en ${elapsedMs}ms`);
        res.json({ ok: true, ...summary, queue, automations, abTests, elapsedMs });
    } catch (e) {
        console.error('[CRON send-scheduled-emails] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// Vercel Cron endpoint: /api/cron/email-queue-tick (v4.1442)
// Drena la cola de envío del Marketing por Correo Electrónico: cada campaña
// conserva el sitio dueño (`clubId`) y sale con el proveedor de ESE sitio.
// Configurar en vercel.json con schedule "* * * * *" (cada minuto).
router.get('/email-queue-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const startedAt = Date.now();
        const baseUrl = publicOriginOf(req);
        const queue = await processEmailQueue({ baseUrl, budgetMs: 45000 });
        if (queue.campaigns || queue.recovered) {
            console.log(`[CRON email-queue-tick] campañas=${queue.campaigns} enviados=${queue.sent} fallidos=${queue.failed} detenidas=${queue.paused} recuperados=${queue.recovered}`);
        }
        res.json({ ok: true, ...queue, elapsedMs: Date.now() - startedAt });
    } catch (e) {
        console.error('[CRON email-queue-tick] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// Vercel Cron endpoint: /api/cron/refresh-dossiers
// Resintetiza los Dossiers de sitios marcados "dirty" por publicaciones de
// secciones (noticias/proyectos/eventos) que aún no se reflejaron. Cubre la
// cola del debounce: el último cambio antes de un periodo de silencio.
// Configurar en vercel.json con schedule "*/10 * * * *" (cada 10 minutos).
router.get('/refresh-dossiers', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON refresh-dossiers] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const summary = await sweepStaleDossiers({ limit: 20, timeBudgetMs: 90000 });
        console.log(`[CRON refresh-dossiers] evaluados=${summary.evaluated ?? 0} refrescados=${summary.refreshed ?? 0} en ${summary.elapsedMs ?? 0}ms`);
        res.json({ ok: true, ...summary });
    } catch (e) {
        console.error('[CRON refresh-dossiers] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// Vercel Cron endpoint: /api/cron/social-maintenance
// Mantenimiento del Hub Social (recomendado: 1-2 veces al día):
//   1. Marca como 'expired' las cuentas cuyo token venció (expiresAt < now),
//      dejándolas visibles como "reconectar" en el panel.
//   2. Captura un snapshot de métricas (Insights) por cuenta activa, para
//      alimentar el dashboard ejecutivo con serie temporal.
// Tolerante: cada cuenta se procesa aislada; un fallo no corta el barrido.
router.get('/social-maintenance', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON social-maintenance] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    const startedAt = Date.now();
    const summary = { expired: 0, snapshots: 0, errors: 0 };
    try {
        // 1) Expiración de tokens.
        const expired = await prisma.socialAccount.updateMany({
            where: { status: 'active', expiresAt: { not: null, lt: new Date() } },
            data: { status: 'expired' }
        });
        summary.expired = expired.count;
        if (expired.count > 0) {
            await auditSocial({ action: 'token_expired_sweep', detail: { count: expired.count } });
        }

        // 2) Snapshots de métricas (batch acotado para respetar el timeout).
        const accounts = await prisma.socialAccount.findMany({
            where: { status: 'active', tokenVersion: { gt: 0 } },
            take: 40
        });
        for (const acc of accounts) {
            try {
                const token = decryptToken(acc.accessToken);
                const insights = await getAccountInsights({ account: acc, decryptedToken: token });
                await prisma.socialMetricSnapshot.create({
                    data: {
                        clubId: acc.clubId || null,
                        accountId: acc.id,
                        scope: 'account',
                        externalId: acc.platformId,
                        period: 'day',
                        metrics: { followers: insights.followers ?? null, ...insights.metrics }
                    }
                });
                summary.snapshots += 1;
            } catch (e) {
                summary.errors += 1;
                console.warn(`[CRON social-maintenance] cuenta ${acc.id}:`, e.message);
            }
        }

        const elapsedMs = Date.now() - startedAt;
        console.log(`[CRON social-maintenance] expired=${summary.expired} snapshots=${summary.snapshots} errors=${summary.errors} en ${elapsedMs}ms`);
        res.json({ ok: true, ...summary, elapsedMs });
    } catch (e) {
        console.error('[CRON social-maintenance] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ── Vercel Cron: /api/cron/training-reminders ───────────────────────────────
// Recordatorios de capacitaciones: 24h antes y 1h antes. Idempotente vía los
// flags reminder24SentAt / reminder1SentAt. Configurar cada ~10 min en vercel.json.
router.get('/training-reminders', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { sendReminder } = await import('../services/trainingNotificationService.js');
        const now = Date.now();
        const include = { appointmentType: true, responsible: true };
        const activeStatus = { in: ['confirmed', 'rescheduled', 'pending'] };

        // 24h: citas entre +23h y +25h sin recordatorio de 24h.
        const due24 = await prisma.trainingAppointment.findMany({
            where: {
                status: activeStatus,
                reminder24SentAt: null,
                startAt: { gte: new Date(now + 23 * 3600000), lte: new Date(now + 25 * 3600000) },
            },
            include,
        });
        // 1h: citas entre +30min y +90min sin recordatorio de 1h.
        const due1 = await prisma.trainingAppointment.findMany({
            where: {
                status: activeStatus,
                reminder1SentAt: null,
                startAt: { gte: new Date(now + 30 * 60000), lte: new Date(now + 90 * 60000) },
            },
            include,
        });

        let sent24 = 0, sent1 = 0, failed = 0;
        for (const a of due24) {
            const r = await sendReminder(a, '24h', {});
            // El de 24h no bloquea; se marca enviado igual (best-effort).
            await prisma.trainingAppointment.update({ where: { id: a.id }, data: { reminder24SentAt: new Date() } });
            if (r?.success !== false) sent24++;
        }
        for (const a of due1) {
            const r = await sendReminder(a, '1h', {});
            if (r?.success !== false) {
                // Éxito: marca enviado (evita duplicados) y limpia el error.
                await prisma.trainingAppointment.update({ where: { id: a.id }, data: { reminder1SentAt: new Date(), reminder1Error: null, reminder1Attempts: { increment: 1 } } });
                sent1++;
            } else {
                // Falla temporal: NO marca enviado; se reintenta en la próxima corrida.
                await prisma.trainingAppointment.update({ where: { id: a.id }, data: { reminder1Error: String(r.error || 'send_failed').slice(0, 300), reminder1Attempts: { increment: 1 } } });
                failed++;
            }
        }
        console.log(`[CRON training-reminders] 24h=${sent24} 1h=${sent1} fail=${failed}`);
        res.json({ ok: true, sent24, sent1, failed });
    } catch (e) {
        console.error('[CRON training-reminders] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ── Vercel Cron: /api/cron/reels-tick ───────────────────────────────────────
//
// El "worker" del Creador de Reels. En Vercel no hay proceso persistente —la
// función se congela al cerrar la respuesta—, así que un trabajador de cola
// clásico no es posible sin montar infraestructura aparte. Lo que sí hay, y el
// proyecto ya usa para publicaciones y correos, es este cron.
//
// Cada minuto hace avanzar la máquina de estados de todo Reel que no haya
// terminado. Es lo que hace que la generación NO dependa de que el usuario
// tenga la pantalla abierta: puede cerrar la pestaña, cambiar de módulo o
// apagar el computador, y el Reel sigue.
//
// Las otras dos vías siguen existiendo porque son más rápidas cuando el usuario
// está mirando: el webhook de KIE (reacciona en el acto) y el sondeo del
// navegador. Las tres llaman al MISMO `advance`, y los UPDATE condicionales de
// dentro impiden que dos hagan el mismo trabajo a la vez.
router.get('/reels-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON reels-tick] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { sweepActiveReels } = await import('../controllers/reelController.js');
        const summary = await sweepActiveReels({ limit: 10, timeBudgetMs: 90000 });
        if (summary.evaluated > 0) {
            console.log(`[CRON reels-tick] evaluados=${summary.evaluated} avanzaron=${summary.advanced} fallaron=${summary.failed} pospuestos=${summary.skipped} en ${summary.elapsedMs}ms`);
        }
        res.json({ ok: true, ...summary });
    } catch (e) {
        console.error('[CRON reels-tick] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ── Vercel Cron: /api/cron/notification-retries ─────────────────────────────
//
// Reintenta los correos de confirmación de aportes que fallaron por algo
// TEMPORAL. Lo definitivo —un rebote duro, un bloqueo— no se reintenta nunca:
// insistirle a una dirección que ya dijo que no es lo que, en volumen, hunde la
// reputación del dominio desde el que envía toda la plataforma.
//
// Cada cinco minutos y no cada minuto: un fallo pasajero no se resuelve en
// sesenta segundos, y la primera espera del reintento ya es de dos minutos.
router.get('/notification-retries', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON notification-retries] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { sweepRetries } = await import('../lib/notificationSender.js');
        const resumen = await sweepRetries({ limit: 20, timeBudgetMs: 60000 });
        if (resumen.reintentadas > 0) {
            console.log(`[CRON notification-retries] reintentadas=${resumen.reintentadas} logradas=${resumen.logradas} agotadas=${resumen.agotadas} en ${resumen.elapsedMs}ms`);
        }
        res.json({ ok: true, ...resumen });
    } catch (e) {
        console.error('[CRON notification-retries] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ── Vercel Cron: /api/cron/wallet-tick ──────────────────────────────────────
//
// v4.885 — Pone al día el estado del dinero de la Bóveda SIN que nadie abra la
// plataforma. Es la mitad que faltaba del ciclo de vida de un aporte.
//
// Hasta v4.884 el único proceso que consultaba a Stripe por un aporte ya
// registrado era el botón «Sincronizar con Stripe», que es manual. Si nadie
// entraba a la Bóveda, la columna `stripeStatus` se quedaba en «pending» para
// siempre y el aporte se veía «En tránsito» aunque hubieran pasado seis días o
// seis meses. Se reportó con aportes del 19 de agosto todavía en tránsito el 24.
//
// Cada QUINCE minutos y no cada uno: `available_on` es una fecha de Stripe con
// resolución de día, así que mirarla sesenta veces por hora no la adelanta ni un
// segundo. Cada vuelta gasta una llamada a Stripe por aporte desactualizado, y
// un aporte corregido deja de ser candidato solo — así que en régimen la
// mayoría de las vueltas no hacen nada, que es lo ESPERADO. Por eso sólo se
// registra en consola cuando hubo algo.
router.get('/wallet-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON wallet-tick] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { sweepWallet } = await import('../lib/walletSweep.js');
        const resumen = await sweepWallet({ limit: 40, timeBudgetMs: 90000 });
        if (resumen.actualizados > 0 || resumen.avanzados > 0 || resumen.fallidos > 0) {
            console.log(
                `[CRON wallet-tick] stripe=${resumen.consultadosAStripe} actualizados=${resumen.actualizados} ` +
                `avanzaron=${resumen.avanzados} fallaron=${resumen.fallidos} pendientes=${resumen.pendientes} ` +
                `en ${resumen.elapsedMs}ms`
            );
        }
        res.json({ ok: true, ...resumen });
    } catch (e) {
        console.error('[CRON wallet-tick] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ── Vercel Cron: /api/cron/emergency-feed ───────────────────────────────────
//
// Lee las fuentes del «Panorama de la emergencia» de cada campaña de
// contribución que lo tenga encendido, y deja PROPUESTAS.
//
// Cada 15 minutos y no cada minuto: cada vuelta gasta una llamada al modelo
// por fuente, y un balance oficial no cambia doce veces por hora. Es además
// `MIN_POLL_MINUTES` en `emergencyFeed.js` — al cambiar uno, mirar el otro.
//
// Que casi todas las vueltas no encuentren nada nuevo es lo ESPERADO: la
// deduplicación por `key` hace que una página que no cambió no deje ninguna
// propuesta. Por eso sólo se registra en consola cuando hubo algo.
router.get('/emergency-feed', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON emergency-feed] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { sweepCampaignFeeds } = await import('../controllers/contributionCampaignController.js');
        const summary = await sweepCampaignFeeds({ timeBudgetMs: 200000 });
        const nuevas = summary.detalle.reduce((n, c) => n + (c.propuestas || 0) + (c.aplicadas || 0), 0);
        if (nuevas > 0) {
            console.log(`[CRON emergency-feed] campañas=${summary.campanas} propuestas+aplicadas=${nuevas}`);
        }
        res.json({ ok: true, ...summary });
    } catch (e) {
        console.error('[CRON emergency-feed] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ── Motor de automatización del WhatsApp CRM ────────────────────────────────
// Tres etapas en el mismo tick, en este orden y no en otro:
//
//   1. OBSERVAR  — mirar el estado real de cada sitio, guardar su punto del
//                  ciclo de vida y registrar los eventos que se encuentren.
//   2. INSCRIBIR — por cada evento pendiente, meter en los recorridos a quien
//                  corresponda.
//   3. AVANZAR   — caminar las inscripciones vencidas y enviar.
//
// El orden importa: un evento observado en el paso 1 puede inscribir en el 2 y
// enviar su primer mensaje en el 3, todo en el mismo minuto. Al revés harían
// falta tres vueltas para el primer mensaje de un club recién activado.
//
// Cada etapa tiene su propio presupuesto y la suma queda por debajo de los 120 s
// de `vercel.json`. Lo que no entra espera al minuto siguiente: nada se pierde,
// porque las tres etapas trabajan sobre condiciones que siguen siendo ciertas.
router.get('/crm-automation-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON crm-automation] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    const startedAt = Date.now();
    try {
        const { runLifecycleSweep } = await import('../lib/crmLifecycle.js');
        const { enrollFromEvents, advanceRuns } = await import('../lib/journeyEngine.js');
        const { resolvePlatformClubId } = await import('../lib/crmTenant.js');
        const { ensureSeedJourneys } = await import('../lib/journeySeeds.js');

        const now = new Date();
        const clubId = await resolvePlatformClubId();

        // Mensajes de WhatsApp que quedaron a medias (v4.1285). VA PRIMERO:
        // es alguien esperando respuesta ahora, y lo demás puede esperar al
        // minuto siguiente. Sólo retoma lo que no pudo haber salido.
        let inboundRetry = { found: 0, retried: 0, closed: 0 };
        try {
            const { retryStuckInbound } = await import('../services/whatsappInboundProcessor.js');
            inboundRetry = await retryStuckInbound({ limit: 10 });
        } catch (e) {
            console.error('[CRON crm-automation] reintento de entrantes:', e.message);
        }

        // v4.1410 — WhatsApp Inteligente: el estado REAL de las sesiones QR. El
        // webhook avisa los cambios, pero uno perdido no puede dejar una línea
        // pintada «Conectada» mientras está caída. Nunca tumba el resto.
        let smartSessions = { checked: 0 };
        try {
            const { monitorSessions } = await import('../lib/whatsappSmartStore.js');
            smartSessions = await monitorSessions({ limit: 40 });
        } catch (e) {
            console.error('[CRON crm-automation] sesiones de WhatsApp Inteligente:', e.message);
        }

        // v4.1485 — Listas inteligentes: quien ya subió su video sale, aunque
        // nadie abra el CRM. Con tope de edad para no repetir lo recién hecho.
        let smartLists = { checked: 0 };
        try {
            const { refreshSmartLists } = await import('../lib/crmSmartLists.js');
            smartLists = await refreshSmartLists({ maxAgeMs: 120_000 });
        } catch (e) {
            console.error('[CRON crm-automation] listas inteligentes:', e.message);
        }

        // La observación corre SIEMPRE, haya o no cuenta de WhatsApp: el tablero
        // de ciclo de vida es útil por sí solo, y separar las dos cosas evita que
        // una integración a medias deje al panel sin datos.
        const lifecycle = await runLifecycleSweep({ now });

        let seeds = { created: [] }, enrollment = { events: 0, enrolled: 0 }, delivery = { processed: 0, sent: 0 };
        if (clubId) {
            seeds = await ensureSeedJourneys(clubId);
            enrollment = await enrollFromEvents({ clubId, now, limit: 200 });
            delivery = await advanceRuns({ clubId, now, timeBudgetMs: 60_000, limit: 200 });
        }

        // Las alertas se barren al final: dependen del estado que las tres etapas
        // anteriores acaban de dejar, y levantarlas antes las calcularía sobre
        // la foto de la vuelta pasada.
        let alerts = { created: 0 };
        if (clubId) {
            const { sweepAlerts } = await import('../lib/crmAlerts.js');
            const { getAutomationSettings } = await import('../lib/crmGuardrails.js');
            alerts = await sweepAlerts(clubId, { settings: await getAutomationSettings(), now });
        }

        const elapsedMs = Date.now() - startedAt;
        if (lifecycle.transitions || enrollment.enrolled || delivery.sent || alerts.created || inboundRetry.found) {
            console.log(`[CRON crm-automation] sitios=${lifecycle.sites} transiciones=${lifecycle.transitions} ` +
                `eventos=${lifecycle.eventsCreated} inscripciones=${enrollment.enrolled} enviados=${delivery.sent} ` +
                `alertas=${alerts.created} entrantes-retomados=${inboundRetry.retried}/${inboundRetry.found} en ${elapsedMs}ms`);
        }
        res.json({ ok: true, clubId, inboundRetry, smartSessions, smartLists, lifecycle, seeds, enrollment, delivery, alerts, elapsedMs });
    } catch (e) {
        console.error('[CRON crm-automation] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ── SEO Inteligente — AI Tracker (v4.703) ────────────────────────────────────
//
// Cada sitio se reaudita como mucho una vez al día (`SEO_AUDIT_INTERVAL_HOURS`).
// La cadencia del cron es más alta que eso a propósito: lo que reparte el
// trabajo es el presupuesto de tiempo, no la frecuencia. Con un solo disparo
// diario, un lote de sitios que no cupiera en 120 s quedaría sin auditar hasta
// el día siguiente.
router.get('/seo-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON seo] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { sweepSeoAudits, enrollActiveSites } = await import('../lib/seoSweep.js');

        // El alta va ANTES del barrido para que un sitio recién activado entre
        // en la misma vuelta. Al revés harían falta dos.
        const enrollment = await enrollActiveSites();
        const sweep = await sweepSeoAudits({ timeBudgetMs: 90_000, maxSites: 8 });

        if (sweep.audited || sweep.failed) {
            console.log(`[CRON seo] auditados=${sweep.audited} fallidos=${sweep.failed} pendientes=${sweep.pending} en ${sweep.elapsedMs}ms`);
        }
        res.json({ ok: true, enrollment, ...sweep });
    } catch (e) {
        console.error('[CRON seo] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ─── Solicitud → artículo de noticia (v4.1000) ─────────────────────────────
// El «trabajador» del workflow: cada minuto retoma lo que está en cola o a
// medias. Es lo que hace que un artículo se genere aunque nadie tenga la
// ficha abierta. Las otras dos vías —el sondeo de la ficha y el botón
// «Generar»— llaman al MISMO `advanceArticle`, y el reclamo sobre `attempts`
// impide que dos hagan la misma etapa.
router.get('/submission-articles-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON submission-articles] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { sweepArticles, sweepArticleLibrary } = await import('../lib/submissionArticleEngine.js');
        const inicio = Date.now();
        const r = await sweepArticles({ budgetMs: 200_000 });
        if (r.attended.length || r.expired) console.log(`[CRON submission-articles] atendidos=${r.attended.length} vencidos=${r.expired} pendientes=${r.pending}`);

        // ⚠️ SEGUNDA PASADA: el material de lo que YA se generó (v4.1004).
        // `sweepArticles` sólo mira los estados de trabajo, así que un artículo
        // de antes de v4.1002 —cerrado en «borrador listo»— no vuelve a pasar
        // por la etapa `biblioteca` por ninguna vía automática y se queda con
        // el «Faltan N archivos» para siempre. Va con lo que sobra del
        // presupuesto y NO toca el estado editorial de nada. En régimen no
        // encuentra candidatos, que es lo esperado: por eso sólo se registra
        // cuando hizo algo.
        let biblioteca = { candidates: 0, attended: [] };
        const restante = 230_000 - (Date.now() - inicio);
        if (restante > 15_000) {
            biblioteca = await sweepArticleLibrary({ budgetMs: restante });
            if (biblioteca.attended.length) console.log(`[CRON submission-articles] biblioteca: ${biblioteca.attended.length} de ${biblioteca.candidates}`);
        }
        res.json({ ...r, library: biblioteca });
    } catch (e) {
        console.error('[CRON submission-articles] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ─── Solicitud → Reel para redes (v4.1006) ─────────────────────────────────
// El mismo patrón que el artículo y por el mismo motivo: en Vercel la función
// se congela al cerrar la respuesta, así que no hay proceso persistente que
// espere a que KIE termine. Hay TRES vías que llaman al MISMO `advanceReel`
// —este cron, el sondeo de la ficha y el botón— y el reclamo sobre `attempts`
// impide que dos hagan la misma etapa. Sin el cron, un Reel se queda parado en
// cuanto el usuario cierra la pestaña.
router.get('/submission-reels-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON submission-reels] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { sweepReels } = await import('../lib/submissionReelEngine.js');
        const r = await sweepReels({ budgetMs: 200_000 });
        res.json(r);
    } catch (e) {
        console.error('[CRON submission-reels] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ─── Social Analytics: histórico propio de métricas de Meta (v4.1053) ───────
//
// ⚠️ CADA 6 HORAS, NO CADA MINUTO, y el motivo no es el costo: las métricas
// diarias de Meta son un dato con resolución de DÍA y consolidan a lo largo de
// la jornada, así que preguntar sesenta veces por hora no adelanta ni un
// número y sí gasta el presupuesto de llamadas de la app. Lo que hace útil el
// barrido es que el histórico se construya solo: el dashboard lee de NUESTRA
// base y no depende de que Meta conteste ni de que el token siga vivo.
//
// El objetivo declarado del módulo —«que Club Platform construya
// progresivamente su propio histórico»— lo sostiene este cron; la
// sincronización a mano desde el panel es la vía rápida, no la principal.
//
// Presupuesto de tiempo porque la función corta a los 300 s: lo que no entra
// espera a la vuelta siguiente y se devuelve en `pending`, nunca se pierde en
// silencio. El reclamo condicional sobre `SocialSyncRun` impide que dos vueltas
// sincronicen la misma cuenta.
router.get('/social-analytics-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON social-analytics] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { sweepAnalytics } = await import('../lib/socialAnalyticsSync.js');
        const r = await sweepAnalytics({ timeBudgetMs: 240_000 });
        // En régimen la mayoría de las vueltas no encuentran nada que
        // sincronizar, que es lo ESPERADO: por eso sólo se registra cuando
        // hubo trabajo. Un cron que escribe en cada vuelta hace ilegible el
        // registro justo el día que hay algo que mirar.
        if (r.synced || r.failed) {
            console.log(`[CRON social-analytics] cuentas=${r.synced} fallidas=${r.failed} filas=${r.rows} pendientes=${r.pending}`);
        }
        res.json(r);
    } catch (e) {
        console.error('[CRON social-analytics] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ─── Campañas de Activación de Contenido (v4.1117) ──────────────────────
// Recurrencia + seguimiento Día 0/3/7/14/21/30 con guardrails (opt-out,
// quiet hours, maxAttempts, stopOnResponse). Idempotente: lo no procesado
// espera a la siguiente vuelta.
router.get('/content-activation-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON content-activation] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { tickActivation } = await import('../lib/contentActivationEngine.js');
        const s = await tickActivation({ now: new Date(), limit: 100, baseUrl: publicOriginOf(req) });
        if (s.advanced || s.errors) console.log(`[CRON content-activation] advanced=${s.advanced} errors=${s.errors}`);
        res.json({ ok: true, ...s });
    } catch (e) {
        console.error('[CRON content-activation] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ─── Curaduría Visual IA: barrido de rotación programada (v4.1210) ─────────
router.get('/curation-rotation-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON curation-rotation] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { ensureVisualCurationSchema } = await import('../lib/ensureVisualCurationSchema.js');
        const { runCurationCycleForTenant } = await import('../lib/visualCurationEngine.js');
        await ensureVisualCurationSchema();
        const db = (await import('../lib/db.js')).default;

        // Seleccionar tenants con curaduría habilitada cuya fecha de próxima ejecución haya llegado
        const { rows: dueTenants } = await db.query(`
            SELECT "clubId", mode FROM "SiteImageCurationConfig"
             WHERE enabled = TRUE
               AND ("nextRunAt" IS NULL OR "nextRunAt" <= NOW())
             LIMIT 10
        `);

        const results = [];
        for (const t of dueTenants) {
            try {
                const r = await runCurationCycleForTenant(t.clubId);
                results.push({ clubId: t.clubId, status: 'ok', ...r });
            } catch (err) {
                results.push({ clubId: t.clubId, status: 'error', error: err.message });
            }
        }

        res.json({ ok: true, processedTenants: results.length, details: results });
    } catch (e) {
        console.error('[CRON curation-rotation] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ── Vercel Cron: /api/cron/agents-tick ──────────────────────────────────────
// v4.1316 — AI Agent Command Center. Cada minuto: vence aprobaciones, dispara
// las programaciones y los eventos de los módulos, y avanza la cola de tareas de
// los agentes por pasos dentro de 240 s (la función dura 300). Lo que no entra
// sigue en el tick siguiente: el lease impide que dos ticks tomen la misma tarea.
router.get('/agents-tick', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
        console.warn('[CRON agents-tick] Unauthorized');
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { tick } = await import('../lib/agentRuntimeStore.js');
        const summary = await tick({ budgetMs: 240_000 });
        console.log(`[CRON agents-tick] tasks=${summary.tasks} schedules=${summary.schedules} events=${summary.events} errors=${summary.errors?.length || 0}${summary.skipped ? ' skipped=' + summary.skipped : ''}`);
        res.json({ ok: true, ...summary });
    } catch (e) {
        console.error('[CRON agents-tick] error:', e);
        res.status(500).json({ error: e.message });
    }
});

// ── /api/cron/sync-training-sources (v4.1423) ───────────────────────────────
// Sincronización PROGRAMADA de las fuentes de Google Drive de los canales de
// capacitación: sólo las que están en modo API con «automática» encendida.
// Lee metadatos; no descarga archivos ni cambia permisos.
router.get('/sync-training-sources', async (req, res) => {
    if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
    }
    try {
        const { runScheduledSourceSync } = await import('../controllers/trainingCoursesController.js');
        const out = await runScheduledSourceSync();
        console.log(`[CRON sync-training-sources] ok=${out.processed} fallidas=${out.failed}`);
        return res.json({ ok: true, ...out });
    } catch (e) {
        console.error('[CRON sync-training-sources]', e?.message);
        return res.status(500).json({ error: e?.message });
    }
});

export default router;
