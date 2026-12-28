import db from './db.js';

// El teléfono es opcional desde v4.570, pero la tabla original se creó con
// NOT NULL. Se comprueba una vez por arranque; sólo altera si hace falta.
let _phoneReady = null;
export const ensurePhoneOptional = () => {
    _phoneReady = _phoneReady || (async () => {
        const r = await db.query(`SELECT is_nullable FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'WhatsAppContact' AND column_name = 'phone'`);
        if (r.rows[0]?.is_nullable === 'NO') await db.query(`ALTER TABLE "WhatsAppContact" ALTER COLUMN "phone" DROP NOT NULL`);
    })().catch((e) => { _phoneReady = null; throw e; });
    return _phoneReady;
};
