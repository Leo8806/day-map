import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { ApiError, calendarApi, type CalendarStatus, type Commitment } from './api';

// Opening the app re-syncs Google Calendar (Day Map spec: "sync on app open"),
// but not more than once in this window.
const AUTO_SYNC_MIN_GAP_MS = 2 * 60 * 1000;

type CalendarState = {
  status: CalendarStatus | null;
  commitments: Commitment[];
  busy: 'connecting' | 'syncing' | 'disconnecting' | null;
  message: string | null;
  error: string | null;
  connect: () => Promise<void>;
  sync: () => Promise<void>;
  disconnect: () => Promise<void>;
  refresh: () => Promise<void>;
};

const CalendarContext = createContext<CalendarState | null>(null);

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong';
}

export function CalendarProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<CalendarStatus | null>(null);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [busy, setBusy] = useState<CalendarState['busy']>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastAutoSync = useRef(0);

  const refresh = useCallback(async () => {
    const [nextStatus, nextCommitments] = await Promise.all([calendarApi.status(), calendarApi.commitments()]);
    setStatus(nextStatus);
    setCommitments(nextCommitments);
  }, []);

  const sync = useCallback(async () => {
    setBusy('syncing');
    setError(null);
    try {
      const result = await calendarApi.sync();
      const changes = result.added + result.updated + result.removed;
      setMessage(
        result.mode === 'full'
          ? `Synced ${result.added + result.updated} events from Google Calendar`
          : changes === 0
            ? 'Already up to date'
            : `Updated ${changes} event${changes === 1 ? '' : 's'} from Google Calendar`,
      );
    } catch (e) {
      // 409 means Google access was revoked; the server already removed the stale events.
      setError(errorText(e));
    } finally {
      setBusy(null);
      await refresh().catch(() => undefined);
    }
  }, [refresh]);

  const autoSync = useCallback(async () => {
    if (Date.now() - lastAutoSync.current < AUTO_SYNC_MIN_GAP_MS) return;
    lastAutoSync.current = Date.now();
    try {
      const current = await calendarApi.status();
      setStatus(current);
      if (current.connected) await sync();
      else setCommitments(await calendarApi.commitments());
    } catch {
      // Background sync failures are shown in the profile screen when it refreshes.
    }
  }, [sync]);

  // Sync when the app opens and whenever it comes back to the foreground.
  useEffect(() => {
    void autoSync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void autoSync();
    });
    return () => subscription.remove();
  }, [autoSync]);

  const connect = useCallback(async () => {
    setBusy('connecting');
    setError(null);
    setMessage(null);
    try {
      const returnUrl = Linking.createURL('google-calendar');
      const { authorization_url } = await calendarApi.authorizeUrl(returnUrl);
      const result = await WebBrowser.openAuthSessionAsync(authorization_url, returnUrl);
      if (result.type === 'success') {
        const { queryParams } = Linking.parse(result.url);
        const outcome = queryParams?.google_calendar;
        const note = typeof queryParams?.message === 'string' ? queryParams.message : null;
        if (outcome === 'connected') setMessage(note ?? 'Google Calendar connected');
        else setError(note ?? 'Google Calendar was not connected');
      }
    } catch (e) {
      setError(e instanceof ApiError && e.status === 503 ? 'Google Calendar is not set up on the server yet.' : errorText(e));
    } finally {
      setBusy(null);
      await refresh().catch(() => undefined);
    }
  }, [refresh]);

  const disconnect = useCallback(async () => {
    setBusy('disconnecting');
    setError(null);
    try {
      await calendarApi.disconnect();
      setMessage('Google Calendar disconnected');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
      await refresh().catch(() => undefined);
    }
  }, [refresh]);

  const value = useMemo(
    () => ({ status, commitments, busy, message, error, connect, sync, disconnect, refresh }),
    [status, commitments, busy, message, error, connect, sync, disconnect, refresh],
  );
  return <CalendarContext.Provider value={value}>{children}</CalendarContext.Provider>;
}

export function useCalendar() {
  const context = useContext(CalendarContext);
  if (!context) throw new Error('useCalendar must be used inside <CalendarProvider>');
  return context;
}
