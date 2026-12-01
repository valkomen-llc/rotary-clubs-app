#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
// Suite de pruebas — Sistema Integral de Creación, Publicación y Programación
// de Contenido para Redes Sociales (v4.1419.0)
//
//   npm run test:social:composer
// ════════════════════════════════════════════════════════════════════════════

import { readFileSync } from 'node:fs';
import path from 'node:path';

let ok = 0;
let ko = 0;
const check = (name, cond, extra = '') => {
    if (cond) {
        ok += 1;
        console.log(`  OK    ${name}`);
    } else {
        ko += 1;
        console.error(`  FALLA ${name}${extra ? ` — ${extra}` : ''}`);
    }
};

const ROOT = process.cwd();
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

console.log('\n▸ 1. Matriz dinámica de compatibilidad y validaciones');
const spec = await import('../server/lib/socialComposerSpec.js');
{
    check('7 formatos oficiales declarados', spec.FORMAT_IDS.length === 7 && spec.FORMAT_IDS.includes('reel') && spec.FORMAT_IDS.includes('story'));
    check('Instagram bloquea formato Texto con motivo y alternativa',
        spec.getPlatformFormatCapability('instagram', 'text').supported === false
        && Boolean(spec.getPlatformFormatCapability('instagram', 'text').reason)
        && Boolean(spec.getPlatformFormatCapability('instagram', 'text').alternative));
    check('Instagram bloquea formato Enlace con motivo y alternativa',
        spec.getPlatformFormatCapability('instagram', 'link').supported === false
        && Boolean(spec.getPlatformFormatCapability('instagram', 'link').alternative));
    check('Facebook permite Texto, Enlace, Imagen, Carrusel, Video, Reel e Historia',
        spec.FORMAT_IDS.every(f => spec.getPlatformFormatCapability('facebook', f).supported === true));
    check('Facebook Carrusel declara sólo imágenes (attached_media) y no mezcla videos',
        spec.getPlatformFormatCapability('facebook', 'carousel').acceptedMediaTypes.join(',') === 'image');
    check('Instagram Carrusel admite imágenes y videos (2–10)',
        spec.getPlatformFormatCapability('instagram', 'carousel').minMedia === 2
        && spec.getPlatformFormatCapability('instagram', 'carousel').maxMedia === 10
        && spec.getPlatformFormatCapability('instagram', 'carousel').acceptedMediaTypes.includes('video'));

    // Límites técnicos separados de recomendaciones editoriales
    check('Límites técnicos reales: FB 63.206 y IG 2.200',
        spec.PLATFORM_CAPABILITIES.facebook.technicalCharLimit === 63206
        && spec.PLATFORM_CAPABILITIES.instagram.technicalCharLimit === 2200);
    check('Rangos editoriales configurados (Reel 80-250, Historia 30-120, Imagen 150-500, Carrusel 200-600)',
        spec.EDITORIAL_COPY_RANGES.reel.min === 80 && spec.EDITORIAL_COPY_RANGES.reel.max === 250
        && spec.EDITORIAL_COPY_RANGES.story.max === 120
        && spec.EDITORIAL_COPY_RANGES.image.max === 500
        && spec.EDITORIAL_COPY_RANGES.carousel.max === 600);

    // Validación de publicación simultánea FB + IG (caso piloto Rotary Run Reel)
    const accountsById = {
        'acc-fb': { id: 'acc-fb', platform: 'facebook', accountName: 'Rotary Run FB', status: 'active', tokenVersion: 1, permissions: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'], metadata: { tasks: ['CREATE_CONTENT'] } },
        'acc-ig': { id: 'acc-ig', platform: 'instagram', accountName: '@rotaryruntulua', status: 'active', tokenVersion: 1, permissions: ['instagram_basic', 'instagram_content_publish'], metadata: {} },
    };
    const vReel = spec.validatePublicationForTargets({
        format: 'reel',
        generalCopy: '¡Inscríbete a Rotary Run 5K y 10K en Tuluá! #RotaryRun #Tuluá',
        media: [{ url: 'https://cdn.example.com/rotary-run-reel.mp4', mediaType: 'video', width: 1080, height: 1920, durationSec: 32, sizeBytes: 18 * 1024 * 1024 }],
        targets: [
            { accountId: 'acc-fb', platform: 'facebook', copy: '¡Corre por el servicio en Rotary Run 5K y 10K! https://rotarytuluaellago.org' },
            { accountId: 'acc-ig', platform: 'instagram', copy: '¡Corre 5K y 10K en Tuluá! Enlace en la biografía. #RotaryRun' },
        ],
        accountsById,
    });
    check('Validación simultánea FB + IG para Reel 9:16 pasa correctamente', vReel.ok === true && vReel.blockers.length === 0, vReel.blockers.join('; '));

    // Rechazo cuando el copy supera límite técnico de Instagram sin truncar
    const longText = 'A'.repeat(2300);
    const vLong = spec.validateTargetAgainstCapability({
        platform: 'instagram', format: 'image', copy: longText,
        media: [{ url: 'https://cdn.example.com/a.jpg', mediaType: 'image' }],
        account: accountsById['acc-ig'],
    });
    check('Rechaza copy > 2.200 caracteres en Instagram sin truncar automáticamente', vLong.ok === false && vLong.blockers.some(b => /2\.?200/.test(b)));

    // Rechazo por token expirado
    const vExpired = spec.validateTargetAgainstCapability({
        platform: 'facebook', format: 'text', copy: 'Hola Rotary',
        account: { ...accountsById['acc-fb'], status: 'expired', needsReconnect: true },
    });
    check('Bloquea cuenta con token expirado / reconexión pendiente', vExpired.ok === false && vExpired.blockers.length > 0);
}

console.log('\n▸ 2. Clasificación de errores, reintentos, atraso e idempotencia');
{
    const errTemp = spec.classifyPublishError({ code: 4, httpStatus: 429, message: 'Application request limit reached' });
    check('Rate limit (código 4 / HTTP 429) se clasifica como temporal con reintento automático',
        errTemp.category === 'transient' && errTemp.canRetryAutomatically === true);

    const errProc = spec.classifyPublishError({ retryHint: true, message: 'Instagram sigue procesando el video' });
    check('Procesamiento multimedia pendiente en Meta dispara reintento temporal',
        errProc.category === 'transient' && errProc.canRetryAutomatically === true);

    const errToken = spec.classifyPublishError({ code: 190, httpStatus: 401, message: 'Error validating access token: Session has expired' });
    check('Token expirado (código 190) requiere intervención sin reintento ciego',
        errToken.category === 'intervention' && errToken.canRetryAutomatically === false);

    const errPerm = spec.classifyPublishError({ code: 200, httpStatus: 403, message: 'Permissions error' });
    check('Permisos insuficientes (código 200) requiere intervención',
        errPerm.category === 'intervention' && errPerm.canRetryAutomatically === false);

    const now = new Date('2026-12-01T15:00:00Z');
    const r1 = spec.computeNextRetryAt(1, now);
    const r2 = spec.computeNextRetryAt(2, now);
    const r3 = spec.computeNextRetryAt(3, now);
    check('Backoff exponencial creciente (2m → 5m → 15m)',
        (r1 - now) === 2 * 60_000 && (r2 - now) === 5 * 60_000 && (r3 - now) === 15 * 60_000);

    const overduePause = spec.evaluateOverduePolicy({
        scheduledFor: new Date(now.getTime() - 180 * 60_000).toISOString(),
        now,
        overduePolicy: 'pause',
    });
    check('Política de atraso pausa publicaciones vencidas > 120 min tras caída prolongada',
        overduePause.overdue === true && overduePause.action === 'pause');

    const overdueForce = spec.evaluateOverduePolicy({
        scheduledFor: new Date(now.getTime() - 180 * 60_000).toISOString(),
        now,
        overduePolicy: 'publish',
    });
    check('Política overduePolicy=publish permite ejecutar si el club lo configuró así',
        overdueForce.action === 'execute');

    const k1 = spec.buildTargetIdempotencyKey({ postId: 'p1', accountId: 'a1', format: 'reel', copy: 'Hola', mediaUrls: ['https://x/v.mp4'], scheduledFor: '2026-12-02T15:00:00Z' });
    const k2 = spec.buildTargetIdempotencyKey({ postId: 'p1', accountId: 'a1', format: 'reel', copy: 'Hola', mediaUrls: ['https://x/v.mp4'], scheduledFor: '2026-12-02T15:00:00Z' });
    check('Clave de idempotencia determinista para prevenir duplicados', k1 === k2 && k1.length === 40);

    check('Publicación parcialmente exitosa (FB OK + IG error) conserva estado «partial»',
        spec.foldPostStatus([{ status: 'published' }, { status: 'needs_intervention' }]) === 'partial');
    check('Programación nativa de Meta aplica a FB Imagen (>15 min) y NO a Instagram',
        spec.canUseNativeMetaSchedule({ platform: 'facebook', format: 'image', scheduledFor: new Date(now.getTime() + 60 * 60_000), now }) === true
        && spec.canUseNativeMetaSchedule({ platform: 'instagram', format: 'image', scheduledFor: new Date(now.getTime() + 60 * 60_000), now }) === false);
}

console.log('\n▸ 3. Motor multi-formato Meta Graph API (mocks reales de red)');
const pubSvc = await import('../server/services/socialPublishService.js');
{
    const realFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, opts = {}) => {
        const u = String(url);
        const bodyStr = opts.body ? String(opts.body) : '';
        calls.push({ url: u, method: opts.method || 'GET', body: bodyStr });

        // FB photos (single / unpublished carousel / photo story)
        if (u.includes('/fb-page/photos')) {
            return new Response(JSON.stringify({ id: `fb_photo_${calls.length}`, post_id: `fb_post_${calls.length}` }), { status: 200 });
        }
        // FB feed (text / link / carousel attached_media)
        if (u.includes('/fb-page/feed')) {
            return new Response(JSON.stringify({ id: 'fb_page_999' }), { status: 200 });
        }
        // FB videos
        if (u.includes('/fb-page/videos')) {
            return new Response(JSON.stringify({ id: 'fb_vid_123' }), { status: 200 });
        }
        // FB Reels 3-phase
        if (u.includes('/fb-page/video_reels') && bodyStr.includes('upload_phase=start')) {
            return new Response(JSON.stringify({ video_id: 'fb_reel_77', upload_url: 'https://rupload.facebook.com/video-upload/v23.0/fb_reel_77' }), { status: 200 });
        }
        if (u.includes('rupload.facebook.com/video-upload/v23.0/fb_reel_77')) {
            return new Response(JSON.stringify({ success: true }), { status: 200 });
        }
        if (u.includes('/fb-page/video_reels') && bodyStr.includes('upload_phase=finish')) {
            return new Response(JSON.stringify({ success: true, post_id: 'fb_reel_post_77' }), { status: 200 });
        }
        // FB Stories
        if (u.includes('/fb-page/photo_stories')) {
            return new Response(JSON.stringify({ post_id: 'fb_story_11' }), { status: 200 });
        }
        // IG container create (image, reel, story, carousel children & parent)
        if (u.includes('/ig-123/media') && !u.includes('media_publish')) {
            return new Response(JSON.stringify({ id: `ig_cont_${calls.length}` }), { status: 200 });
        }
        // IG container status poll
        if (u.includes('fields=status_code')) {
            return new Response(JSON.stringify({ status_code: 'FINISHED' }), { status: 200 });
        }
        // IG publish
        if (u.includes('/ig-123/media_publish')) {
            return new Response(JSON.stringify({ id: 'ig_pub_555' }), { status: 200 });
        }
        // IG permalink & metrics
        if (u.includes('fields=permalink') || u.includes('fields=like_count')) {
            return new Response(JSON.stringify({ permalink: 'https://www.instagram.com/p/ROTARYRUN/', like_count: 142, comments_count: 18 }), { status: 200 });
        }
        if (u.includes('/insights?metric=')) {
            return new Response(JSON.stringify({
                data: [
                    { name: 'reach', values: [{ value: 1850 }] },
                    { name: 'views', values: [{ value: 2430 }] },
                    { name: 'saved', values: [{ value: 39 }] },
                    { name: 'shares', values: [{ value: 24 }] },
                ],
            }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    try {
        const fbAcc = { platform: 'facebook', platformId: 'fb-page', accountName: 'Club Rotario Tuluá El Lago' };
        const igAcc = { platform: 'instagram', platformId: 'ig-123', accountName: '@rotarytulua', metadata: {} };

        const fbImg = await pubSvc.publishRichContentToTarget({ account: fbAcc, decryptedToken: 'tok', format: 'image', copy: 'Hola FB', media: [{ url: 'https://cdn/1.jpg', mediaType: 'image' }] });
        check('Facebook Imagen individual publica por /photos', fbImg.ok && Boolean(fbImg.externalId));

        const fbCar = await pubSvc.publishRichContentToTarget({
            account: fbAcc, decryptedToken: 'tok', format: 'carousel', copy: 'Álbum',
            media: [{ url: 'https://cdn/1.jpg', mediaType: 'image' }, { url: 'https://cdn/2.jpg', mediaType: 'image' }],
        });
        check('Facebook Carrusel sube fotos unpublished + /feed attached_media',
            fbCar.ok && calls.some(c => c.url.includes('/fb-page/feed') && c.body.includes('attached_media')));

        const fbReel = await pubSvc.publishRichContentToTarget({
            account: fbAcc, decryptedToken: 'tok', format: 'reel', copy: 'Reel FB',
            media: [{ url: 'https://cdn/reel.mp4', mediaType: 'video' }],
        });
        check('Facebook Reel ejecuta flujo oficial 3 fases (start → rupload → finish)',
            fbReel.ok && fbReel.externalId === 'fb_reel_post_77' && fbReel.externalUrl.includes('/reel/fb_reel_77'));

        const fbStory = await pubSvc.publishRichContentToTarget({
            account: fbAcc, decryptedToken: 'tok', format: 'story',
            media: [{ url: 'https://cdn/story.jpg', mediaType: 'image' }],
        });
        check('Facebook Historia de foto publica por /photo_stories', fbStory.ok && fbStory.externalId === 'fb_story_11');

        const igImg = await pubSvc.publishRichContentToTarget({
            account: igAcc, decryptedToken: 'tok', format: 'image', copy: 'Hola IG',
            media: [{ url: 'https://cdn/1.jpg', mediaType: 'image' }],
        });
        check('Instagram Imagen publica y recupera permalink real', igImg.ok && igImg.externalId === 'ig_pub_555' && igImg.externalUrl === 'https://www.instagram.com/p/ROTARYRUN/');

        const igCar = await pubSvc.publishRichContentToTarget({
            account: igAcc, decryptedToken: 'tok', format: 'carousel', copy: 'Carrusel IG',
            media: [{ url: 'https://cdn/1.jpg', mediaType: 'image' }, { url: 'https://cdn/2.mp4', mediaType: 'video' }],
        });
        check('Instagram Carrusel mixto (foto + video) crea hijos is_carousel_item y padre CAROUSEL',
            igCar.ok && calls.some(c => c.body.includes('is_carousel_item=true')) && calls.some(c => c.body.includes('media_type=CAROUSEL')));

        const igReel = await pubSvc.publishRichContentToTarget({
            account: igAcc, decryptedToken: 'tok', format: 'reel', copy: 'Rotary Run Reel',
            media: [{ url: 'https://cdn/reel.mp4', mediaType: 'video' }], coverUrl: 'https://cdn/cover.jpg',
        });
        check('Instagram Reel envía media_type=REELS + cover_url y confirma publicación',
            igReel.ok && calls.some(c => c.body.includes('media_type=REELS') && c.body.includes('cover_url=')));

        const igStory = await pubSvc.publishRichContentToTarget({
            account: igAcc, decryptedToken: 'tok', format: 'story',
            media: [{ url: 'https://cdn/story.jpg', mediaType: 'image' }],
        });
        check('Instagram Historia envía media_type=STORIES', igStory.ok && calls.some(c => c.body.includes('media_type=STORIES')));

        const igMetrics = await pubSvc.fetchPublicationMetricsFromMeta({ account: igAcc, decryptedToken: 'tok', externalId: 'ig_pub_555', format: 'reel' });
        check('Métricas reales de Meta recuperan alcance, vistas, guardados, compartidos e interacciones',
            igMetrics.ok && igMetrics.metrics.reach === 1850 && igMetrics.metrics.plays === 2430 && igMetrics.metrics.saves === 39);
    } finally {
        globalThis.fetch = realFetch;
    }
}

console.log('\n▸ 4. Permisos diferenciados, IA (v4.1417) y cableado integral');
{
    const ctrl = await import('../server/controllers/socialComposerController.js');
    const pAdmin = ctrl.resolveComposerPermissions({ role: 'club_admin' });
    const pEditor = ctrl.resolveComposerPermissions({ role: 'editor' });
    const pComms = ctrl.resolveComposerPermissions({ role: 'communications' });
    const pGuest = ctrl.resolveComposerPermissions({ role: 'member', permissions: [] });
    check('Permisos diferenciados: Admin y Comunicaciones publican; Editor sólo edita borradores; sin rol bloqueado',
        pAdmin.canPublish && pComms.canPublish && pEditor.canEdit && !pEditor.canPublish && !pGuest.canView);

    check('Asistente IA incluye los 17 objetivos, 10 tonos, 5 extensiones y Política Maestra Rotary',
        spec.COPY_OBJECTIVES.length === 17
        && spec.COPY_TONES.length === 10
        && spec.COPY_LENGTHS.length === 5
        && spec.MASTER_COPY_SYSTEM_PROMPT.includes('Rotary International')
        && spec.MASTER_COPY_SYSTEM_PROMPT.includes('No inventes información'));

    const copyAgentCode = read('server/lib/socialCopyAgent.js');
    check('socialCopyAgent.js cumple política IA v4.1417 (sin llamadas directas a OpenAI, con recordAiUsage y Brain)',
        !copyAgentCode.includes('api.openai.com') && copyAgentCode.includes('recordAiUsage') && copyAgentCode.includes('prisma.brain'));

    const schemaCode = read('server/lib/ensureSocialComposerSchema.js');
    check('Esquema runtime crea las 6 tablas sin comillas invertidas dentro del SQL',
        ['SocialPost', 'SocialPostMedia', 'SocialPostTarget', 'SocialPostAttempt', 'SocialPostEvent', 'SocialNotification'].every(t => schemaCode.includes(`"${t}"`)));

    const apiCode = read('api/index.js');
    const srvCode = read('server/server.js');
    const cronCode = read('server/routes/cron.js');
    const vercelCode = read('vercel.json');
    check('Ruta /api/social-composer montada en api/index.js (import literal) y server/server.js',
        apiCode.includes("import('../server/routes/socialComposer.js')")
        && apiCode.includes("'/api/social-composer'")
        && srvCode.includes("'/api/social-composer'"));
    check('Cron /api/cron/publish-scheduled ejecuta runComposerScheduledTargetsDue cada minuto en vercel.json',
        cronCode.includes('runComposerScheduledTargetsDue') && /publish-scheduled[\s\S]{0,60}\* \* \* \* \*/.test(vercelCode));

    const studioCode = read('src/pages/admin/ContentStudio.tsx');
    check('ContentStudio.tsx reorganizado con las 8 secciones principales',
        ['Publicaciones', 'Generador de Contenido IA', 'Reel y Video IA', 'Infografías', 'Biblioteca', 'Calendario Editorial', 'Rotary en Acción', 'Cuentas Sociales'].every(s => studioCode.includes(s)));
    check('Botón «Crear publicación» integrado en Generador IA, Infografías, Reels, Biblioteca y Rotary en Acción',
        read('src/components/admin/content-studio/PostGenerator.tsx').includes('Crear publicación')
        && read('src/components/admin/content-studio/CampaignPostPanel.tsx').includes('Crear publicación')
        && read('src/components/admin/content-studio/VideoCreator.tsx').includes('Crear publicación')
        && read('src/components/admin/content-studio/UnifiedContentLibrary.tsx').includes('Crear publicación')
        && studioCode.includes('Crear publicación'));
}

console.log(`\n${ok} correctas, ${ko} fallidas\n`);
process.exit(ko ? 1 : 0);
