import React, { createContext, useContext, useState, useEffect } from 'react';
import { toast } from 'sonner';
import { installSessionExpiryWatcher, onSessionExpired, resetSessionExpiryNotice, clearSessionExpiryState, SESSION_PROBE_HEADER } from '../lib/sessionExpiry';

// El vigilante de la sesión vencida (v4.1406) se instala al cargar el módulo,
// antes de que ningún componente pida nada: así ve también las primeras
// peticiones de la pantalla.
installSessionExpiryWatcher();

const SESSION_TOAST_ID = 'session-expired';

interface User {
    id: string;
    email: string;
    role: string;
    clubId?: string;
    club?: {
        id: string;
        name: string;
    };
    /** Nombre de la fila `User`. Ya viajaba y la interfaz no lo declaraba. */
    name?: string | null;
    // ── Lo que agrega el perfil institucional (v4.932) ───────────────
    //
    // ⚠️ ES UNA FOTO DEL MOMENTO DEL INGRESO, no la fuente de verdad. Sirve
    // para pintar el menú y el avatar sin una consulta por visita; quien
    // decide de verdad es el servidor, que relee los permisos de la base en
    // CADA petición protegida —por eso quitarle una herramienta a alguien
    // surte efecto en el acto y no cuando venza su token—.
    //
    // Un administrador anterior a este módulo no trae ninguno de estos campos,
    // y eso es correcto: `can()` no le pide lista, su rol ya es la concesión.
    permissions?: string[];
    /** Su cuenta de correo institucional, si tiene una atada. */
    mailbox?: string | null;
    avatarUrl?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    position?: string | null;
    displayName?: string | null;
    /** La contraseña la puso el administrador: hay que cambiarla al entrar. */
    mustChangePassword?: boolean;
}

interface AuthContextType {
    user: User | null;
    token: string | null;
    login: (token: string, user: User) => void;
    logout: () => void;
    isAuthenticated: boolean;
    impersonate: (newToken: string, newUser: User) => void;
    revertImpersonation: () => void;
    isImpersonating: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<User | null>(() => {
        const savedUser = localStorage.getItem('rotary_user');
        return savedUser ? JSON.parse(savedUser) : null;
    });
    const [token, setToken] = useState<string | null>(() => {
        return localStorage.getItem('rotary_token');
    });

    useEffect(() => {
        // Validate token is still valid by hitting a lightweight endpoint
        if (token) {
            const apiUrl = import.meta.env.VITE_API_URL || '/api';
            fetch(`${apiUrl}/admin/stats`, {
                // v4.1443: marcada para que el vigilante no la tome por una
                // sesión que venció mientras se trabajaba (aquí no hay trabajo
                // que conservar: se descarta la sesión vieja en silencio).
                headers: { Authorization: `Bearer ${token}`, [SESSION_PROBE_HEADER]: '1' },
            }).then(r => {
                if (r.status === 401) {
                    // Token expired — clear stale session
                    clearSessionExpiryState();
                    setToken(null);
                    setUser(null);
                    localStorage.removeItem('rotary_token');
                    localStorage.removeItem('rotary_user');
                }
            }).catch(() => { /* network error, retain session */ });
        }
    }, []);

    // ── Sesión vencida mientras se trabaja (v4.1406) ──
    //
    // NO se cierra la sesión ni se redirige: eso se llevaría lo que la persona
    // tiene en pantalla. Se le dice qué pasó y se le ofrece volver a entrar en
    // OTRA pestaña; el token nuevo llega acá por el evento `storage`.
    useEffect(() => onSessionExpired(() => {
        toast.error('Tu sesión venció', {
            id: SESSION_TOAST_ID,
            description: 'Por eso las acciones fallan con «401». Vuelve a ingresar en otra pestaña: lo que tienes en esta pantalla se conserva y podrás reintentar.',
            duration: Infinity,
            action: {
                label: 'Ingresar de nuevo',
                onClick: () => { window.open('/login?reauth=1', '_blank', 'noopener'); }
            }
        });
    }), []);

    // ── El token renovado en otra pestaña llega a esta (v4.1406) ──
    //
    // Sólo cuando se ESCRIBE un token nuevo. Si otra pestaña lo BORRA (porque
    // detectó el vencimiento) no se vacía esta: echaría a la persona a la
    // portada con el trabajo a medias; el vigilante ya le avisa.
    useEffect(() => {
        const onStorage = (e: StorageEvent) => {
            if (e.key !== 'rotary_token' || !e.newValue || e.newValue === e.oldValue) return;
            setToken(e.newValue);
            try {
                const savedUser = localStorage.getItem('rotary_user');
                if (savedUser) setUser(JSON.parse(savedUser));
            } catch { /* el usuario anterior sigue valiendo para pintar */ }
            resetSessionExpiryNotice();
            toast.dismiss(SESSION_TOAST_ID);
            toast.success('Sesión renovada: ya puedes reintentar lo que falló.');
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, []);

    // Listen for 401 events from any API call to auto-logout
    useEffect(() => {
        const handle401 = () => {
            setToken(null);
            setUser(null);
            localStorage.removeItem('rotary_token');
            localStorage.removeItem('rotary_user');
        };
        window.addEventListener('auth:401', handle401);
        return () => window.removeEventListener('auth:401', handle401);
    }, []);

    const login = (newToken: string, newUser: User) => {
        resetSessionExpiryNotice();
        toast.dismiss(SESSION_TOAST_ID);
        setToken(newToken);
        setUser(newUser);
        localStorage.setItem('rotary_token', newToken);
        localStorage.setItem('rotary_user', JSON.stringify(newUser));
        // If an explicit login happens, clear any lingering impersonation state
        localStorage.removeItem('rotary_super_token');
        localStorage.removeItem('rotary_super_user');
    };

    const impersonate = (newToken: string, newUser: User) => {
        // Save current actual admin token and user
        if (!localStorage.getItem('rotary_super_token')) {
            localStorage.setItem('rotary_super_token', token || '');
            localStorage.setItem('rotary_super_user', JSON.stringify(user || {}));
        }

        // Apply new fake token
        setToken(newToken);
        setUser(newUser);
        localStorage.setItem('rotary_token', newToken);
        localStorage.setItem('rotary_user', JSON.stringify(newUser));
        window.location.href = '/admin/dashboard'; // Force full reload
    };

    const revertImpersonation = () => {
        const superToken = localStorage.getItem('rotary_super_token');
        const superUser = localStorage.getItem('rotary_super_user');

        if (superToken && superUser) {
            setToken(superToken);
            setUser(JSON.parse(superUser));
            localStorage.setItem('rotary_token', superToken);
            localStorage.setItem('rotary_user', superUser);
        }

        localStorage.removeItem('rotary_super_token');
        localStorage.removeItem('rotary_super_user');
        window.location.href = '/admin/clubs'; // Force full reload back to clubs
    };

    const logout = () => {
        clearSessionExpiryState();
        setToken(null);
        setUser(null);
        localStorage.removeItem('rotary_token');
        localStorage.removeItem('rotary_user');
        localStorage.removeItem('rotary_super_token');
        localStorage.removeItem('rotary_super_user');
    };

    return (
        <AuthContext.Provider value={{
            user, token, login, logout, impersonate, revertImpersonation,
            isAuthenticated: !!token,
            isImpersonating: !!localStorage.getItem('rotary_super_token')
        }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};
