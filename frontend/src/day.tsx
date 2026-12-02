import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import {
  ApiError,
  buildingsApi,
  discoveryApi,
  scheduleApi,
  type CampusBuilding,
  type DiscoveryEvent,
  type Feasibility,
  type ScheduleItem,
} from './api';
import { useCalendar } from './calendar';

type DayValue = {
  events: DiscoveryEvent[];
  buildings: CampusBuilding[];
  schedule: ScheduleItem[];
  loading: boolean;
  error: string | null;
  isEmptyDay: boolean;
  refresh: () => Promise<void>;
  add: (eventId: number, override?: boolean) => Promise<void>;
  remove: (eventId: number) => Promise<void>;
  swap: (eventId: number, replacementId: number, override?: boolean) => Promise<void>;
};

const DayContext = createContext<DayValue | null>(null);

export function DayProvider({ children }: { children: ReactNode }) {
  const calendar = useCalendar();
  const [events, setEvents] = useState<DiscoveryEvent[]>([]);
  const [buildings, setBuildings] = useState<CampusBuilding[]>([]);
  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const removing = useRef(new Set<number>());

  const refresh = useCallback(async () => {
    try {
      const [nextEvents, nextSchedule, nextBuildings] = await Promise.all([
        discoveryApi.today(),
        scheduleApi.list(),
        buildingsApi.list(),
      ]);
      setEvents(nextEvents);
      setSchedule(nextSchedule);
      setBuildings(nextBuildings);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load your day');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  useEffect(() => {
    void refresh();
  }, [calendar.status?.last_synced_at, refresh]);

  const add = useCallback(
    async (eventId: number, override = false) => {
      await scheduleApi.add(eventId, override);
      await refresh();
    },
    [refresh],
  );

  const remove = useCallback(
    async (eventId: number) => {
      if (removing.current.has(eventId)) return;
      removing.current.add(eventId);
      try {
        try {
          await scheduleApi.remove(eventId);
        } catch (caught) {
          // A second tap can arrive after the first delete already succeeded.
          if (!(caught instanceof ApiError) || caught.status !== 404) throw caught;
        }
        await refresh();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Could not remove that event');
      } finally {
        removing.current.delete(eventId);
      }
    },
    [refresh],
  );

  const swap = useCallback(
    async (eventId: number, replacementId: number, override = false) => {
      await discoveryApi.swap(eventId, replacementId, override);
      await refresh();
    },
    [refresh],
  );

  const value = useMemo(
    () => ({
      events,
      buildings,
      schedule,
      loading,
      error,
      isEmptyDay: schedule.length === 0,
      refresh,
      add,
      remove,
      swap,
    }),
    [events, buildings, schedule, loading, error, refresh, add, remove, swap],
  );

  return <DayContext.Provider value={value}>{children}</DayContext.Provider>;
}

export function useDay() {
  const context = useContext(DayContext);
  if (!context) throw new Error('useDay must be used inside <DayProvider>');
  return context;
}

export function fitLabel(event: Pick<DiscoveryEvent, 'feasibility' | 'spare_minutes'>) {
  if (event.feasibility === 'unknown') return 'walk time unknown';
  if (event.feasibility === 'wont_make_it') return "won't make it";
  if (event.feasibility === 'tight') {
    return event.spare_minutes == null ? 'tight' : `tight · ${Math.round(event.spare_minutes)} min`;
  }
  return event.spare_minutes == null ? 'fits' : `fits · ${Math.round(event.spare_minutes)} min spare`;
}

export function isOnSchedule(schedule: ScheduleItem[], eventId: number) {
  return schedule.some((item) => item.source === 'daymap' && item.id === eventId);
}

export function toneForFeasibility(feasibility: Feasibility): 'fits' | 'tight' | 'wont' | 'unknown' {
  if (feasibility === 'fits') return 'fits';
  if (feasibility === 'tight') return 'tight';
  if (feasibility === 'unknown') return 'unknown';
  return 'wont';
}

export { ApiError };
