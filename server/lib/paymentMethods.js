// LOS MÉTODOS DE PAGO DE LA PLATAFORMA. Puro: sin base, sin red, sin DOM.
//
// v4.868 — El catálogo y su estado.
//
// ═════════════════════════════════════════════════════════════════════
// DOS COSAS DISTINTAS: CONFIGURADO Y ACTIVADO
// ═════════════════════════════════════════════════════════════════════
//
// CONFIGURADO lo dice el ENTORNO: si están las credenciales del proveedor. No
// se puede cambiar desde el panel y no debe poder cambiarse — el secreto vive
// en las variables de Vercel y no en la base, así que un volcado de la base no
// se lleva la llave de cobro y los entornos de preview y producción pueden
// tener cuentas distintas.
//
// ACTIVADO lo decide el OPERADOR desde el panel, y es lo que faltaba: «primero
// debemos habilitarlas, con el objetivo de que la persona tenga diferentes
// herramientas para hacer sus aportes».
//
// Un método se OFRECE cuando las dos cosas son ciertas. Separarlas es lo que
// permite tener las credenciales cargadas y el método todavía apagado mientras
// se prueba — que es exactamente el caso de PayPal en sandbox.
//
// ⚠️ EL DINERO SIGUE ENTRANDO A LA CUENTA DE LA PLATAFORMA en todos los
// métodos. Esto activa y desactiva DÓNDE se ofrece cada uno, no a qué cuenta
// entra: `PaymentProviderConfig` modela cuentas por club y sigue sin usarse,
// porque con el dinero yendo directo al club la retención no se podría aplicar
// y el saldo de la Bóveda dejaría de ser real.

/**
 * El catálogo. CERRADO: un método que no esté acá no se puede activar ni
 * ofrecer, así que no puede aparecer una vía de cobro que nadie declaró.
 *
 * `env` enumera las variables SIN LAS CUALES el método no funciona. Es lo que
 * hace que el panel pueda decir qué falta en vez de un «no configurado» a secas.
 */
export const PAYMENT_METHODS = [
    {
        id: 'card',
        label: 'Tarjeta de débito o crédito',
        provider: 'stripe',
        help: 'La vía de siempre. Procesa Stripe.',
        env: ['STRIPE_SECRET_KEY'],
        optionalEnv: ['STRIPE_WEBHOOK_SECRET'],
        // ⚠️ Viene ACTIVADO. Es la única vía de cobro que existía hasta v4.866:
        // si naciera apagada, desplegar esto dejaría a toda la plataforma sin
        // poder recibir aportes.
        defaultEnabled: true,
    },
    {
        id: 'paypal',
        label: 'PayPal',
        provider: 'paypal',
        help: 'El donante paga con su cuenta de PayPal. El dinero entra a la cuenta de la plataforma. Activado, es también el medio de pago por defecto de las inscripciones a eventos. PayPal no procesa pesos colombianos (COP): un cobro en pesos se hace convertido con la TRM del día.',
        env: ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET'],
        optionalEnv: ['PAYPAL_WEBHOOK_ID', 'PAYPAL_CURRENCY'],
        // Apagado hasta que alguien lo encienda a propósito, aunque las
        // credenciales estén cargadas. Es el paso que se pidió.
        defaultEnabled: false,
    },
];

/**
 * ⚠️ QUÉ GOBIERNA ESTE INTERRUPTOR — Y QUÉ NO.
 *
 * Gobierna los APORTES: el modal de donación (`/financial/donate`), la
 * membresía de un bloque de Aportes (`/financial/subscribe`) y PayPal
 * (`/financial/paypal/*`). Es lo que el propio panel dice de sí mismo: «con
 * qué puede aportar una persona».
 *
 * NO gobierna los otros SIETE cobros de la plataforma —inscripción a un
 * evento, postulación a la Feria, capacitaciones, solicitudes técnicas,
 * dominios, la tienda—, y es deliberado: cada uno tiene su precio congelado y
 * su propio flujo, ninguno pasa por el modal de aportes, y apagarlos no lo
 * pidió nadie. Apagar la tarjeta acá no puede dejar sin inscribirse a quien va
 * a la Feria. Es la lección de v4.737: al condicionar algo, preguntarse a
 * cuántos sitios alcanza además del que se tenía en mente.
 *
 * Se DECLARA en vez de deducirse, y el panel lo dice: un interruptor cuyo
 * alcance hay que adivinar se apaga esperando otra cosa.
 *
 * v4.1251 — UNA excepción, y es aditiva: el interruptor de PAYPAL también
 * decide si las INSCRIPCIONES A EVENTOS ofrecen PayPal, y cuando lo ofrecen va
 * POR DEFECTO (pedido del cliente: «debe ser el PayPal de COLROTARIOS»). El de
 * la tarjeta sigue sin alcanzarlas: apagarlo no deja a nadie sin inscribirse,
 * y la tarjeta queda siempre como alternativa en el evento.
 */
export const METHODS_SCOPE = 'Aportes: el modal de donación, la membresía de un bloque de Aportes y PayPal. Además, PayPal activado se ofrece POR DEFECTO en las inscripciones a eventos, con la tarjeta como alternativa. No alcanza a la Feria de Proyectos —que cobra SÓLO con tarjeta: ni sus inscripciones ni sus aportes ofrecen PayPal—, a las capacitaciones ni a la tienda: ésos son cobros aparte y se siguen procesando con tarjeta. Apagar la tarjeta acá no la quita de las inscripciones a eventos.';

export const METHOD_IDS = PAYMENT_METHODS.map(m => m.id);

export const methodById = (id) => PAYMENT_METHODS.find(m => m.id === id) || null;

/** La llave de `PlatformConfig` donde vive lo activado. */
export const PAYMENT_METHODS_KEY = 'payment_methods';

/**
 * El estado de un método, leyendo el entorno.
 *
 * ⚠️ NUNCA devuelve el secreto, ni recortado. Un panel que muestra los últimos
 * cuatro caracteres de una llave de cobro no ayuda a nadie a diagnosticar y sí
 * filtra: lo único que hace falta saber es si está o no está.
 */
export const methodStatus = (metodo, env = {}) => {
    const faltan = (metodo.env || []).filter(k => !String(env[k] || '').trim());
    const faltanOpcionales = (metodo.optionalEnv || []).filter(k => !String(env[k] || '').trim());
    return {
        configured: faltan.length === 0,
        missing: faltan,
        missingOptional: faltanOpcionales,
    };
};

/**
 * Lo que ACOTA dónde se ofrece un método, leyendo el entorno.
 *
 * ⚠️ `offered: true` NO significa «en todos los aportes», y eso fue justo lo
 * que costó una vuelta: con las credenciales cargadas y el interruptor puesto,
 * el panel decía «Se está ofreciendo» y el botón no aparecía en la página —
 * porque `PAYPAL_CURRENCY` lo acota a una sola moneda y el sitio cobra en otra.
 * Se reportó como «ya aparece sincronizado pero no aparece el botón».
 *
 * Un estado que afirma de más manda a diagnosticar donde no está el problema,
 * que es exactamente lo que este panel existe para evitar. Sale del ENTORNO,
 * como el resto del estado, y por eso es una función pura que lo recibe.
 */
export const methodLimits = (metodo, env = {}) => {
    const out = [];
    if (!metodo) return out;

    if (metodo.id === 'paypal') {
        // La moneda que la cuenta puede recibir. VACÍA = la que venga.
        const moneda = String(env.PAYPAL_CURRENCY || '').trim().toUpperCase();
        if (moneda) {
            out.push({
                kind: 'currency',
                value: moneda,
                text: `La cuenta cobra en ${moneda}. Un aporte en otra moneda se convierte con la tasa del día —la TRM se resuelve sola, y lo escrito abajo es el respaldo—, y al visitante se le muestra el importe convertido ANTES de cobrarle. Sin ninguna tasa para ese par, el botón no aparece: nunca se inventa una.`,
            });
        }

        // ⚠️ SANDBOX es el valor por defecto a propósito —una variable mal
        // escrita deja los cobros en pruebas, no en producción por descuido—,
        // así que hay que decirlo: un aporte hecho en sandbox no es dinero.
        if (String(env.PAYPAL_ENV || '').trim().toLowerCase() !== 'live') {
            out.push({
                kind: 'sandbox',
                text: 'Está en modo de PRUEBAS (sandbox): los pagos no son reales y no llega dinero. Para cobrar de verdad hacen falta las credenciales Live y PAYPAL_ENV=live.',
            });
        }
    }

    return out;
};

/**
 * Qué métodos hay, con su estado y si están activados.
 *
 * `config` es lo guardado: `{ [id]: { enabled: boolean } }`. Lo que no esté
 * declarado conserva su valor por defecto — misma regla aditiva que
 * `mergeRules` con las tarifas: un guardado parcial no puede apagar la única
 * vía de cobro.
 */
export const resolveMethods = (config, env = {}) => PAYMENT_METHODS.map(m => {
    const estado = methodStatus(m, env);
    const guardado = config?.[m.id];
    const enabled = typeof guardado?.enabled === 'boolean' ? guardado.enabled : m.defaultEnabled;
    return {
        id: m.id,
        label: m.label,
        provider: m.provider,
        help: m.help,
        ...estado,
        enabled,
        // Se OFRECE sólo si las dos cosas son ciertas. Activar sin credenciales
        // no hace aparecer el botón — y el panel lo dice en vez de dejar a
        // alguien esperando que aparezca.
        offered: enabled && estado.configured,
        // El motivo por el que NO se ofrece. Un método que no aparece sin
        // explicación es indistinguible de uno roto.
        reason: !estado.configured ? 'sin_credenciales' : (!enabled ? 'desactivado' : null),
        // Y lo que lo acota cuando SÍ se ofrece: «se está ofreciendo» no es
        // «en todos los aportes».
        limits: methodLimits(m, env),
        // Si se puede comprobar sin cobrarle a nadie. Se DECLARA: un botón que
        // no hace nada es peor que ninguno.
        testable: METHOD_TESTABLE.has(m.id),
    };
});

/**
 * Qué método se puede PROBAR sin cobrarle a nadie.
 *
 * Se declara en vez de deducirse: un método sin prueba tiene que decir que no
 * la tiene, no ofrecer un botón que no hace nada (v4.650).
 */
export const METHOD_TESTABLE = new Set(['paypal']);

/**
 * Qué significa un rechazo de credenciales, en palabras que se puedan seguir.
 *
 * ⚠️ «Client Authentication failed» —el `invalid_client` de PayPal— tiene DOS
 * causas frecuentes y el mensaje del proveedor no distingue entre ellas: las
 * credenciales son del otro entorno, o al pegar el secreto se coló un espacio.
 * Sin decirlo, quien lo recibe no tiene por dónde empezar; es lo que se
 * reportó como «aparece un mensaje que dice fallo en la autenticación».
 */
export const credentialHints = (id, { providerError, env } = {}) => {
    if (id !== 'paypal') return [];
    if (providerError && providerError !== 'invalid_client') return [];
    const otro = env === 'live' ? 'Sandbox' : 'Live';
    const esperado = env === 'live' ? 'Live' : 'Sandbox';
    return [
        `Las credenciales tienen que ser las de **${esperado}**, que es el entorno activo. Las de ${otro} son distintas y PayPal las rechaza con este mismo mensaje.`,
        'Revisá que al pegar PAYPAL_CLIENT_SECRET no se haya colado un espacio o un salto de línea al final.',
        'Y que las dos —id y secreto— sean de la MISMA aplicación de PayPal.',
    ];
};

/**
 * Lo que el camino PÚBLICO necesita saber de un método: si se ofrece y, si no,
 * por qué. El motivo no se le muestra al visitante —«Stripe está desactivado»
 * no le dice nada a quien quiere aportar— pero sí viaja, porque es lo que
 * permite diagnosticar un botón ausente sin abrir la base.
 */
export const methodAvailability = (id, config, env = {}) => {
    const m = resolveMethods(config, env).find(x => x.id === id);
    if (!m) return { available: false, reason: 'desconocido' };
    return { available: m.offered, reason: m.reason };
};

export const MOTIVOS = {
    sin_credenciales: 'Faltan las credenciales del proveedor en las variables de entorno.',
    desactivado: 'Está configurado pero todavía no se activó desde el panel.',
};

/** ¿Se ofrece este método? Lo consulta el camino público. */
export const isMethodOffered = (id, config, env = {}) =>
    !!resolveMethods(config, env).find(m => m.id === id)?.offered;

/**
 * Valida lo que llega del panel. El operador escribe, el CÓDIGO decide.
 *
 * Sólo se acepta `enabled` y sólo de los métodos del catálogo: nada más se
 * puede ni expresar en la petición. Es el patrón `stripProtected` — esconder
 * campos en la pantalla no protege de quien conoce el endpoint.
 */
export const validateMethods = (input, env = {}) => {
    const out = {};
    const errors = [];
    const warnings = [];

    for (const [id, val] of Object.entries(input || {})) {
        const m = methodById(id);
        if (!m) { errors.push(`«${id}» no es un método de pago conocido.`); continue; }
        if (typeof val?.enabled !== 'boolean') { errors.push(`${m.label}: «activado» tiene que ser verdadero o falso.`); continue; }
        out[id] = { enabled: val.enabled };

        // Activar sin credenciales no es un error —se puede dejar listo y
        // cargar las variables después— pero se DICE, o alguien lo enciende y
        // se queda esperando un botón que no va a aparecer.
        if (val.enabled) {
            const { configured, missing } = methodStatus(m, env);
            if (!configured) warnings.push(`${m.label} quedó activado pero no se ofrecerá: falta ${missing.join(' y ')}.`);
        }
    }

    // ⚠️ Que no queden CERO métodos ofrecidos. Sin ninguno, la plataforma deja
    // de poder recibir aportes y el modal se queda sin botones — eso no se
    // descubre hasta que alguien intenta donar.
    const resultado = resolveMethods({ ...defaultConfig(), ...out }, env);
    if (!resultado.some(m => m.offered)) {
        warnings.push('Ningún método quedaría disponible: nadie podría aportar hasta que actives al menos uno con sus credenciales cargadas.');
    }

    return { methods: out, errors, warnings };
};

/** Lo activado por defecto, para que un guardado parcial no apague nada. */
export const defaultConfig = () =>
    Object.fromEntries(PAYMENT_METHODS.map(m => [m.id, { enabled: m.defaultEnabled }]));

/** Mezcla lo guardado sobre los valores por defecto. Aditivo, como `mergeRules`. */
export const mergeMethods = (saved) => {
    const out = defaultConfig();
    for (const [id, val] of Object.entries(saved || {})) {
        if (!methodById(id)) continue;
        if (typeof val?.enabled === 'boolean') out[id] = { enabled: val.enabled };
    }
    return out;
};

/**
 * Lee lo guardado, que llega como texto desde `PlatformConfig`.
 *
 * NUNCA lanza: esto corre en el camino del cobro. Una configuración ilegible
 * degrada a los valores por defecto —la tarjeta activada— en vez de dejar la
 * plataforma sin poder recibir aportes.
 */
export const parseMethods = (raw) => {
    if (!raw) return defaultConfig();
    try {
        return mergeMethods(typeof raw === 'string' ? JSON.parse(raw) : raw);
    } catch (e) {
        console.warn(`[PAYMENT-METHODS] Configuración ilegible, se usan los valores por defecto: ${e?.message}`);
        return defaultConfig();
    }
};

export default {
    PAYMENT_METHODS, METHOD_IDS, PAYMENT_METHODS_KEY, MOTIVOS,
    methodById, methodStatus, methodLimits, resolveMethods, isMethodOffered,
    methodAvailability, METHODS_SCOPE,
    METHOD_TESTABLE, credentialHints,
    validateMethods, defaultConfig, mergeMethods, parseMethods,
};
