import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { endOfCampusDayStamp, startOfCampusDayStamp } from './time';

// --------------------------------------------------
// Server address
// --------------------------------------------------

function defaultApiUrl() {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/$/, '');
  // In development a phone loads the app from the computer running Expo, which is
  // usually the same computer running the backend, so reuse that host.
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (host && Platform.OS !== 'web') return `http://${host}:8000`;
  return 'http://localhost:8000';
}

export const API_URL = defaultApiUrl();

// --------------------------------------------------
// Request helper
// --------------------------------------------------

export class ApiError extends Error {
  constructor(public status: number, message: string, public data: unknown = null) {
    super(message);
  }
}

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

function messageFrom(data: unknown, status: number): string {
  const detail = (data as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    // FastAPI validation errors: [{ loc, msg }]
    const first = detail[0] as { msg?: string };
    return (first.msg ?? 'Invalid input').replace(/^Value error, /, '');
  }
  if (detail && typeof detail === 'object' && 'message' in detail) {
    return String((detail as { message: unknown }).message);
  }
  return `Request failed (${status})`;
}

type RequestOptions = { method?: string; body?: unknown; auth?: boolean };

export async function api<T>(path: string, { method = 'GET', body, auth = true }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && authToken) headers.Authorization = `Bearer ${authToken}`;

  let response: Response;
  try {
    response = await fetch(API_URL + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, `Can't reach the Day Map server at ${API_URL}. Is the backend running?`);
  }

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && auth && authToken) onUnauthorized?.();
    throw new ApiError(response.status, messageFrom(data, response.status), data);
  }
  return data as T;
}

// --------------------------------------------------
// Types
// --------------------------------------------------

export type User = {
  id: number;
  name: string;
  email: string;
  is_admin: boolean;
  interests: string;
};

export type CalendarStatus = {
  configured: boolean;
  connected: boolean;
  account: string | null;
  /** False for connections made before Day Map could add events to Google. */
  can_write: boolean;
  last_synced_at: string | null;
  last_error: string | null;
};

export type SyncResult = {
  mode: 'full' | 'incremental';
  added: number;
  updated: number;
  removed: number;
  complete: boolean;
  last_synced_at: string;
};

export type Commitment = {
  id: number;
  title: string;
  location: string;
  start_time: string;
  end_time: string;
  source: string;
};

// --------------------------------------------------
// Endpoints
// --------------------------------------------------

export const authApi = {
  login: (email: string, password: string) =>
    api<{ access_token: string }>('/auth/login', { method: 'POST', body: { email, password }, auth: false }),
  register: (name: string, email: string, password: string) =>
    api<User>('/auth/register', { method: 'POST', body: { name, email, password }, auth: false }),
  me: () => api<User>('/users/me'),
  updateMe: (changes: Partial<Pick<User, 'name' | 'interests'>>) =>
    api<User>('/users/me', { method: 'PATCH', body: changes }),
};

export type Feasibility = 'fits' | 'tight' | 'wont_make_it' | 'unknown';

export type DiscoveryEvent = {
  current_walk_minutes?: number;
  walk_origin?: string;
  event_id: number;
  title: string;
  description: string;
  category: string;
  location: string;
  building: string | null;
  start_time: string;
  end_time: string;
  feasibility: Feasibility;
  spare_minutes: number | null;
  conflicts: {
    warnings: {
      type: string;
      with?: string;
      source?: string;
      minutes?: number;
      shortfall_minutes?: number;
      travel_minutes?: number;
      buffer_minutes?: number;
      available_minutes?: number;
    }[];
    unverified_routes: { with?: string; reason?: string }[];
  };
};

export function isOverlapError(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  const detail = (error.data as {detail?: DiscoveryEvent['conflicts']} | null)?.detail;
  return detail?.warnings?.some(w => w.type === 'time_overlap') ?? false;
}

export type TravelLeg = {
  minutes: number | null;
  status: string;
  available_minutes: number;
  spare_minutes: number | null;
};

export type ScheduleItem = {
  id: number;
  title: string;
  location: string;
  start_time: string;
  end_time: string;
  source: 'daymap' | 'google' | 'manual' | string;
  conflicts: DiscoveryEvent['conflicts'];
  travel_from_previous: TravelLeg | null;
};

export const calendarApi = {
  status: () => api<CalendarStatus>('/google-calendar/status'),
  authorizeUrl: (appRedirect: string) =>
    api<{ authorization_url: string }>(
      `/google-calendar/authorize?app_redirect=${encodeURIComponent(appRedirect)}`,
    ),
  sync: (full = false) => api<SyncResult>(`/google-calendar/sync${full ? '?full=true' : ''}`, { method: 'POST' }),
  disconnect: () => api<{ message: string }>('/google-calendar/disconnect', { method: 'DELETE' }),
  commitments: () => api<Commitment[]>('/calendar/commitments'),
};

export const discoveryApi = {
  today: () => {
    const params = new URLSearchParams({
      start: startOfCampusDayStamp(),
      end: endOfCampusDayStamp(),
      include_unreachable: 'true',
      limit: '100',
    });
    return api<DiscoveryEvent[]>(`/discovery/recommendations?${params}`);
  },
  alternatives: (eventId: number) => api<DiscoveryEvent[]>(`/discovery/alternatives/${eventId}`),
  swap: (eventId: number, replacementId: number, override = false) =>
    api<{ removed_event_id: number; added_event_id: number }>(`/discovery/swap/${eventId}`, {
      method: 'POST',
      body: { replacement_event_id: replacementId, override_conflicts: override },
    }),
};

export const scheduleApi = {
  list: () => api<ScheduleItem[]>(`/schedule?${new URLSearchParams({start: startOfCampusDayStamp(), end: endOfCampusDayStamp()})}`),
  add: (eventId: number, override = false) =>
    api<{ message: string }>('/schedule/events', {
      method: 'POST',
      body: { event_id: eventId, override_conflicts: override },
    }),
  remove: (eventId: number) => api<{ message: string }>(`/schedule/events/${eventId}`, { method: 'DELETE' }),
};

// --------------------------------------------------
// Event submissions and moderation
// --------------------------------------------------

export type EventStatus = 'pending' | 'approved' | 'rejected';

export type SubmittedEvent = {
  id: number;
  title: string;
  description: string;
  location: string;
  start_time: string;
  end_time: string;
  category: string;
  created_by: number;
  status: EventStatus;
};

export type NewEvent = Pick<SubmittedEvent, 'title' | 'description' | 'location' | 'category' | 'start_time' | 'end_time'> & { speaker_messages?: boolean; registration_url?: string; repeat?: string; repeat_until?: string; repeat_days?: number[] };

export type CampusBuilding = {
  id: number;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
};

export const buildingsApi = {
  list: () => api<CampusBuilding[]>('/buildings'),
};

export const eventsApi = {
  create: (event: NewEvent) => api<SubmittedEvent>('/events', { method: 'POST', body: event }),
  mine: () => api<SubmittedEvent[]>('/users/me/events'),
  pending: () => api<SubmittedEvent[]>('/admin/events/pending'),
  approve: (id: number) => api<SubmittedEvent>(`/admin/events/${id}/approve`, { method: 'PATCH' }),
  reject: (id: number) => api<SubmittedEvent>(`/admin/events/${id}/reject`, { method: 'PATCH' }),
  buildings: () => api<CampusBuilding[]>('/buildings', { auth: false }),
};
