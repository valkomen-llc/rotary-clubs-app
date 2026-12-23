/** Un enlace pulsado de un correo, dicho para quien lee el reporte. */
export const linkLabel = (url: string | null) => {
    if (!url) return 'Enlace sin identificar';
    if (/\/api\/public\/unsubscribe/i.test(url)) return 'Cancelar suscripción';
    if (/\/api\/public\/preferences/i.test(url)) return 'Gestionar preferencias';
    return url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
};
