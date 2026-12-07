// ════════════════════════════════════════════════════════════════════
// Plantillas de correo del SISTEMA DE IDENTIDAD — v4.1440.0
//
// AUTH_PASSWORD_RESET es la ÚNICA plantilla de recuperación de contraseña de
// la plataforma. No hay una por módulo (Feria, Eventos, Directorio…): el sitio
// de origen pone la identidad institucional con variables.
//
// Pensada para los clientes de correo reales:
//   · Estilos EN LÍNEA y tablas; nada de hojas externas.
//   · Fondo EXPLÍCITO en cada capa (`bgcolor` + `background-color`) y
//     `color-scheme: light`: en el modo oscuro de iCloud/Apple Mail el texto
//     azul oscuro quedaba sobre un fondo oscuro. Con fondo declarado, el
//     cliente no lo invierte a medias.
//   · Funciona con las imágenes bloqueadas: el nombre del sitio va en texto y
//     el logotipo lleva `alt`.
//   · Versión en TEXTO PLANO con el mismo contenido.
//   · Nunca lleva contraseñas, ni listas de servicios, ni referencias a un
//     evento o proyecto.
// ════════════════════════════════════════════════════════════════════

export const AUTH_PASSWORD_RESET = 'AUTH_PASSWORD_RESET';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** «60 minutos», «1 hora», «2 horas». */
export const humanDuration = (minutes) => {
    const m = Math.max(1, Math.round(Number(minutes) || 60));
    if (m % 60 === 0) { const h = m / 60; return h === 1 ? '1 hora' : `${h} horas`; }
    return m === 1 ? '1 minuto' : `${m} minutos`;
};

/**
 * @param {object} v
 * @param {string} v.site_name             «Rotary Distrito 4281»
 * @param {string} v.site_domain           «rotary4281.org»
 * @param {string|null} v.logo_url
 * @param {string|null} [v.platform_logo_url]  logotipo de Club Platform (pie, pequeño)
 * @param {string} v.primary_color         «#17458F»
 * @param {string|null} v.support_email
 * @param {string} v.reset_url
 * @param {number} v.expiration_minutes
 * @param {string|null} v.user_first_name
 * @param {string|null} v.privacy_policy_url
 * @param {string} [v.locale]              'es' (único idioma hoy)
 * @param {boolean} [v.platform_branding]  pie «impulsadas por Club Platform»
 */
export function renderAuthPasswordReset(v) {
    const site = String(v.site_name || 'Club Platform');
    const domain = String(v.site_domain || 'app.clubplatform.org');
    const color = /^#[0-9a-f]{6}$/i.test(String(v.primary_color || '')) ? v.primary_color : '#17458F';
    const greeting = v.user_first_name ? `Hola, ${String(v.user_first_name).trim()}:` : 'Hola:';
    const ttl = humanDuration(v.expiration_minutes);
    const branding = v.platform_branding !== false;

    const subject = `Restablece tu contraseña — ${site}`;
    const intro = `Hemos recibido una solicitud para restablecer la contraseña de tu cuenta en ${site}. Con tu cuenta podrás acceder a tu panel personal y a las herramientas y servicios que tengas habilitados dentro del ecosistema de Club Platform.`;
    const security = `Este enlace estará disponible durante ${ttl} y solo podrá utilizarse una vez. Si no solicitaste este cambio, puedes ignorar este mensaje: tu contraseña actual seguirá funcionando.`;
    const fallback = 'Si el botón no funciona, copia y pega este enlace en tu navegador:';
    const supportLine = v.support_email ? `¿Necesitas ayuda? Escríbenos a ${v.support_email}.` : '';
    const footerBrand = branding ? 'Tecnología e identidad digital impulsadas por Club Platform.' : '';

    const text = [
        greeting, '',
        intro, '',
        'Restablecer mi contraseña:', v.reset_url, '',
        security, '',
        supportLine,
        '—',
        site, domain,
        footerBrand,
        v.privacy_policy_url ? `Política de privacidad: ${v.privacy_policy_url}` : '',
    ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n').trim() + '\n';

    const F = "'Open Sans',Arial,Helvetica,sans-serif";
    const isHttps = (u) => /^https:\/\/[^\s"'<>]+$/i.test(String(u || ''));
    const platformLogo = isHttps(v.platform_logo_url) ? v.platform_logo_url : null;
    const logo = isHttps(v.logo_url)
        ? `<img src="${esc(v.logo_url)}" alt="${esc(site)}" height="64" style="display:block;margin:0 auto 12px;height:64px;width:auto;max-width:260px;border:0;outline:none;text-decoration:none;color:#1F2937;font-family:${F};font-size:16px;font-weight:700">`
        : '';

    const html = `<!DOCTYPE html>
<html lang="es" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(subject)}</title>
<style>:root{color-scheme:light;supported-color-schemes:light}</style>
</head>
<body style="margin:0;padding:0;background-color:#F3F4F6;color:#1F2937" bgcolor="#F3F4F6">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#F3F4F6">${esc(`Recupera el acceso a tu cuenta en ${site}.`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F3F4F6" style="background-color:#F3F4F6">
<tr><td align="center" style="padding:24px 12px" bgcolor="#F3F4F6">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #E5E7EB;border-radius:12px" bgcolor="#FFFFFF">
    <tr><td align="center" bgcolor="#FFFFFF" style="background-color:#FFFFFF;padding:28px 32px 8px;border-top:4px solid ${esc(color)};border-radius:12px 12px 0 0">
      ${logo}
      <div style="font-family:${F};font-size:15px;font-weight:700;color:#1F2937;line-height:1.4">${esc(site)}</div>
    </td></tr>
    <tr><td bgcolor="#FFFFFF" style="background-color:#FFFFFF;padding:16px 32px 8px;font-family:${F};color:#1F2937">
      <h1 style="margin:0 0 16px;font-family:${F};font-size:22px;line-height:1.3;font-weight:700;color:#111827">Recupera el acceso a tu cuenta</h1>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#1F2937">${esc(greeting)}</p>
      <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#1F2937">${esc(intro)}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 24px">
        <tr><td align="center" bgcolor="${esc(color)}" style="background-color:${esc(color)};border-radius:8px">
          <a href="${esc(v.reset_url)}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 28px;font-family:${F};font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:8px;background-color:${esc(color)}">Restablecer mi contraseña</a>
        </td></tr>
      </table>
      <p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#374151">${esc(security)}</p>
      <p style="margin:0 0 4px;font-size:12px;line-height:1.5;color:#4B5563">${esc(fallback)}</p>
      <p style="margin:0 0 16px;font-size:12px;line-height:1.5;word-break:break-all"><a href="${esc(v.reset_url)}" style="color:#1D4ED8;text-decoration:underline">${esc(v.reset_url)}</a></p>
      ${supportLine ? `<p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#374151">¿Necesitas ayuda? Escríbenos a <a href="mailto:${esc(v.support_email)}" style="color:#1D4ED8">${esc(v.support_email)}</a>.</p>` : ''}
    </td></tr>
    <tr><td bgcolor="#F9FAFB" style="background-color:#F9FAFB;padding:16px 32px 24px;border-top:1px solid #E5E7EB;border-radius:0 0 12px 12px;font-family:${F};font-size:12px;line-height:1.6;color:#4B5563" align="center">
      <div style="font-weight:700;color:#1F2937">${esc(site)}</div>
      <div><a href="https://${esc(domain)}" style="color:#4B5563;text-decoration:none">${esc(domain)}</a></div>
      ${footerBrand ? `<div style="margin-top:6px;color:#4B5563">${esc(footerBrand)}</div>` : ''}
      ${footerBrand && platformLogo ? `<img src="${esc(platformLogo)}" alt="Club Platform" height="22" style="display:block;margin:8px auto 0;height:22px;width:auto;max-width:140px;border:0;outline:none;text-decoration:none;color:#4B5563;font-family:${F};font-size:11px">` : ''}
      ${v.privacy_policy_url ? `<div style="margin-top:6px"><a href="${esc(v.privacy_policy_url)}" style="color:#4B5563">Política de privacidad</a></div>` : ''}
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

    return { template: AUTH_PASSWORD_RESET, subject, html, text };
}

export default { AUTH_PASSWORD_RESET, renderAuthPasswordReset, humanDuration };
