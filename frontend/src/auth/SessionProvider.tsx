import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ApiError,
  clearSecurityState,
  currentSession,
  mutate,
  type Session,
} from '../lib/api';
interface AuthState {
  session: Session | null;
  loading: boolean;
  unavailable: boolean;
  expired: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: (all?: boolean) => Promise<void>;
  refresh: () => Promise<void>;
}
const Context = createContext<AuthState | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null),
    [loading, setLoading] = useState(true),
    [unavailable, setUnavailable] = useState(false),
    [expired, setExpired] = useState(false);
  const generation = useRef(0),
    active = useRef(false),
    channel = useRef<BroadcastChannel | null>(null);
  const clear = () => {
    generation.current++;
    active.current = false;
    setSession(null);
    clearSecurityState();
  };
  const refresh = async () => {
    const version = ++generation.current;
    try {
      const result = await currentSession();
      if (version === generation.current) {
        setSession(result);
        active.current = true;
        setUnavailable(false);
        setExpired(false);
      }
    } catch (error) {
      if (version !== generation.current) return;
      if (error instanceof ApiError && error.status === 401) {
        if (active.current) setExpired(true);
        active.current = false;
        setSession(null);
        clearSecurityState();
        setUnavailable(false);
      } else {
        setUnavailable(true);
        setSession(null);
      }
    } finally {
      if (version === generation.current) setLoading(false);
    }
  };
  useEffect(() => {
    void refresh();
    const unauthorized = () => {
      clear();
      setLoading(false);
      setExpired(true);
    };
    const focus = () => void refresh();
    window.addEventListener('qaryati-unauthorized', unauthorized);
    window.addEventListener('focus', focus);
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel('qaryati-session');
      channel.current.onmessage = () => void refresh();
    }
    return () => {
      generation.current++;
      window.removeEventListener('qaryati-unauthorized', unauthorized);
      window.removeEventListener('focus', focus);
      channel.current?.close();
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => {
        clear();
        setExpired(true);
      },
      Math.max(0, session.expiresAt * 1000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [session]);
  const login = async (email: string, password: string) => {
    await mutate(
      '/api/v1/auth/browser/login',
      'POST',
      { email: email.trim(), password },
      'login',
    );
    const result = await currentSession();
    generation.current++;
    active.current = true;
    setSession(result);
    setUnavailable(false);
    setExpired(false);
    channel.current?.postMessage('changed');
  };
  const logout = async (all = false) => {
    try {
      await mutate(
        all ? '/api/v1/auth/logout-all' : '/api/v1/auth/browser/logout',
        'POST',
      );
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    clear();
    setExpired(false);
    channel.current?.postMessage('changed');
  };
  return (
    <Context.Provider
      value={{ session, loading, unavailable, expired, login, logout, refresh }}
    >
      {children}
    </Context.Provider>
  );
}
export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error('SessionProvider required');
  return value;
}
