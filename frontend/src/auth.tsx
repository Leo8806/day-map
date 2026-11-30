import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { ApiError, authApi, setAuthToken, setUnauthorizedHandler, type User } from './api';

// --------------------------------------------------
// Token storage (Keychain/Keystore on phones, localStorage on web)
// --------------------------------------------------

const TOKEN_KEY = 'daymap.accessToken';

const tokenStore =
  Platform.OS === 'web'
    ? {
        get: async () => globalThis.localStorage?.getItem(TOKEN_KEY) ?? null,
        set: async (value: string) => globalThis.localStorage?.setItem(TOKEN_KEY, value),
        clear: async () => globalThis.localStorage?.removeItem(TOKEN_KEY),
      }
    : {
        get: () => SecureStore.getItemAsync(TOKEN_KEY),
        set: (value: string) => SecureStore.setItemAsync(TOKEN_KEY, value),
        clear: () => SecureStore.deleteItemAsync(TOKEN_KEY),
      };

// --------------------------------------------------
// Context
// --------------------------------------------------

type AuthState = {
  status: 'loading' | 'signedOut' | 'signedIn';
  user: User | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  setUser: (user: User) => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [user, setUser] = useState<User | null>(null);

  const signOut = useCallback(async () => {
    setAuthToken(null);
    setUser(null);
    setStatus('signedOut');
    await tokenStore.clear();
  }, []);

  // Restore the previous session on launch.
  useEffect(() => {
    setUnauthorizedHandler(() => void signOut());
    (async () => {
      const token = await tokenStore.get();
      if (!token) {
        setStatus('signedOut');
        return;
      }
      setAuthToken(token);
      try {
        setUser(await authApi.me());
        setStatus('signedIn');
      } catch (error) {
        // Only forget the token when the server rejected it, not when it was unreachable.
        if (error instanceof ApiError && error.status === 401) await tokenStore.clear();
        setAuthToken(null);
        setStatus('signedOut');
      }
    })();
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { access_token } = await authApi.login(email.trim(), password);
    setAuthToken(access_token);
    try {
      const me = await authApi.me();
      await tokenStore.set(access_token);
      setUser(me);
      setStatus('signedIn');
    } catch (error) {
      setAuthToken(null);
      throw error;
    }
  }, []);

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      await authApi.register(name.trim(), email.trim(), password);
      await signIn(email, password);
    },
    [signIn],
  );

  const value = useMemo(
    () => ({ status, user, signIn, signUp, signOut, setUser }),
    [status, user, signIn, signUp, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
