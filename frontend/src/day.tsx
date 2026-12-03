import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Location from 'expo-location';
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

type Point = { latitude: number; longitude: number };

type DayValue = {
  locationEnabled: boolean;
  setLocationEnabled: (value: boolean) => void;
  userPoint: Point | null;
  manualBuilding: string;
  setManualBuilding: (value: string) => void;
  locationStatus: string;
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
  const [locationEnabled, setLocationEnabled] = useState(false);
  const [userPoint, setUserPoint] = useState<Point | null>(null);
  const [manualBuilding, setManualBuilding] = useState('');
  const [locationStatus, setLocationStatus] = useState('Location off');
  useEffect(() => {
    let active = true;
    let watcher: Location.LocationSubscription | undefined;
    setUserPoint(null);
    if (!locationEnabled) { setLocationStatus('Location off'); return; }
    setLocationStatus('Finding location…');
    const start = async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!active) return;
        if (!permission.granted) { setLocationStatus('Permission denied'); return; }
        watcher = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 20, timeInterval: 15000 }, position => {
          if (!active) return;
          setUserPoint({latitude: position.coords.latitude, longitude: position.coords.longitude});
          setLocationStatus('Live location');
        });
        if (!active) watcher.remove();
      } catch { if (active) setLocationStatus('Location unavailable'); }
    };
    void start();
    return () => { active = false; watcher?.remove(); };
  }, [locationEnabled]);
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

  const origin = userPoint ?? buildings.find(b => b.name === manualBuilding) ?? null;
  const locatedEvents = useMemo(() => events.map(event => {
    const destination = buildings.find(b => b.name === event.building);
    if (!origin || !destination) return event;
    return {...event, current_walk_minutes: estimateWalk(origin, destination), walk_origin: userPoint ? 'current location' : manualBuilding};
  }), [events, buildings, origin, userPoint, manualBuilding]);
  const value = useMemo(
    () => ({
      events: locatedEvents,
      locationEnabled, setLocationEnabled, userPoint, manualBuilding, setManualBuilding, locationStatus,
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
    [locatedEvents, buildings, schedule, loading, error, refresh, add, remove, swap, locationEnabled, userPoint, manualBuilding, locationStatus],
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

export function estimateWalk(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.latitude-a.latitude)*rad/2)**2 + Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin((b.longitude-a.longitude)*rad/2)**2;
  return Math.ceil(6371000*2*Math.asin(Math.min(1,Math.sqrt(h)))*1.35/72);
}
export function currentWalkLabel(event: DiscoveryEvent) {
  return event.current_walk_minutes == null ? null : `~${event.current_walk_minutes} min walk from ${event.walk_origin} (estimate)`;
}
