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
const AUTO_SYNC_MIN_GAP_MS = 15 * 1000;
// While the app stays open, pick up changes made in Google Calendar this often.
// Incremental syncs only fetch what changed, so this is cheap.
const BACKGROUND_SYNC_INTERVAL_MS = 60 * 1000;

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
  const inFlight = useRef(false);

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

  // A sync with no visible spinner or message. Status (and with it the map and
  // My Day, which reload when last_synced_at changes) only updates when Google
  // actually had changes, so an idle minute does not reload every screen.
  const quietSync = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const current = await calendarApi.status();
      if (!current.connected) {
        setStatus(current);
        setCommitments(await calendarApi.commitments());
        return;
      }
      const result = await calendarApi.sync();
      if (result.mode === 'full' || result.added + result.updated + result.removed > 0) await refresh();
    } catch {
      // Failures show on the Profile tab the next time it refreshes.
    } finally {
      inFlight.current = false;
    }
  }, [refresh]);

  const autoSync = useCallback(async () => {
    if (Date.now() - lastAutoSync.current < AUTO_SYNC_MIN_GAP_MS) return;
    lastAutoSync.current = Date.now();
    await quietSync();
  }, [quietSync]);

  // Sync when the app opens, whenever it comes back to the foreground, and
  // every minute while it stays open.
  useEffect(() => {
    void autoSync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void autoSync();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void autoSync();
    }, BACKGROUND_SYNC_INTERVAL_MS);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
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
