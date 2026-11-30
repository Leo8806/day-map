import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { eventsApi, type EventStatus, type SubmittedEvent } from '../api';
import { useAuth } from '../auth';
import { useDay } from '../day';
import { colors } from '../theme';
import { campusRange, campusWeekday } from '../time';

const STATUS_TEXT: Record<EventStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'On the map',
  rejected: 'Not approved',
};

/** Profile sections: the user's own submitted events, plus the approval queue for admins. */
export function EventSubmissions({ onCreateEvent }: { onCreateEvent: () => void }) {
  const { user } = useAuth();
  const day = useDay();
  const [mine, setMine] = useState<SubmittedEvent[] | null>(null);
  const [pending, setPending] = useState<SubmittedEvent[] | null>(null);
  const [working, setWorking] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [ownEvents, queue] = await Promise.all([
        eventsApi.mine(),
        user?.is_admin ? eventsApi.pending() : Promise.resolve([]),
      ]);
      setMine(ownEvents);
      setPending(queue);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load events');
    }
  }, [user?.is_admin]);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(event: SubmittedEvent, approve: boolean) {
    setWorking(event.id);
    setError(null);
    try {
      await (approve ? eventsApi.approve(event.id) : eventsApi.reject(event.id));
      await Promise.all([load(), approve ? day.refresh() : Promise.resolve()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the event');
    } finally {
      setWorking(null);
    }
  }

  return (
    <>
      {user?.is_admin ? (
        <>
          <Text style={styles.section}>APPROVE EVENTS{pending?.length ? ` · ${pending.length}` : ''}</Text>
          {pending == null ? (
            <ActivityIndicator color={colors.ink} style={styles.loading} />
          ) : pending.length === 0 ? (
            <Text style={styles.muted}>No events waiting for approval.</Text>
          ) : (
            pending.map((event) => (
              <View key={event.id} style={styles.card}>
                <EventLines event={event} />
                <Text style={styles.description} numberOfLines={3}>
                  {event.description}
                </Text>
                <View style={styles.actions}>
                  <Pressable
                    onPress={() => decide(event, false)}
                    disabled={working != null}
                    style={[styles.action, styles.reject, working != null && styles.dim]}
                  >
                    <Text style={styles.rejectText}>Reject</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => decide(event, true)}
                    disabled={working != null}
                    style={[styles.action, styles.approve, working != null && styles.dim]}
                  >
                    {working === event.id ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Text style={styles.approveText}>Approve</Text>
                    )}
                  </Pressable>
                </View>
              </View>
            ))
          )}
        </>
      ) : null}

      <Text style={styles.section}>YOUR EVENTS</Text>
      <Pressable onPress={onCreateEvent} style={({ pressed }) => [styles.create, pressed && styles.dim]}>
        <Text style={styles.createText}>＋  Create an event</Text>
      </Pressable>
      {mine == null ? (
        <ActivityIndicator color={colors.ink} style={styles.loading} />
      ) : mine.length === 0 ? (
        <Text style={styles.muted}>Events you create show up here with their approval status.</Text>
      ) : (
        mine.map((event) => (
          <View key={event.id} style={styles.card}>
            <View style={[styles.status, styles[event.status]]}>
              <Text style={styles.statusText}>{STATUS_TEXT[event.status]}</Text>
            </View>
            <EventLines event={event} />
          </View>
        ))
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </>
  );
}

function EventLines({ event }: { event: SubmittedEvent }) {
  return (
    <>
      <Text style={styles.time}>
        {campusWeekday(new Date(event.start_time))} · {campusRange(event.start_time, event.end_time)} · {event.category}
      </Text>
      <Text style={styles.title}>{event.title}</Text>
      <Text style={styles.muted}>{event.location}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 22, marginBottom: 8, letterSpacing: 0.6, fontSize: 12, color: colors.muted },
  loading: { alignSelf: 'flex-start', marginVertical: 8 },
  muted: { marginTop: 2, color: colors.muted, fontSize: 14 },
  card: {
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 14,
    backgroundColor: colors.white,
    padding: 12,
  },
  time: { color: colors.muted, fontSize: 13 },
  title: { marginTop: 2, fontSize: 18, color: colors.ink, fontFamily: 'Georgia' },
  description: { marginTop: 8, color: colors.ink, lineHeight: 20 },
  actions: { marginTop: 12, flexDirection: 'row', gap: 10 },
  action: { flex: 1, borderRadius: 12, borderWidth: 1.5, borderColor: colors.ink, paddingVertical: 10, alignItems: 'center' },
  approve: { backgroundColor: colors.black },
  approveText: { color: colors.white },
  reject: { backgroundColor: colors.white },
  rejectText: { color: colors.ink },
  dim: { opacity: 0.6 },
  create: {
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderStyle: 'dashed',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  createText: { color: colors.ink, fontSize: 15 },
  status: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 6 },
  statusText: { fontSize: 12, color: colors.ink },
  pending: { backgroundColor: colors.yellowBg },
  approved: { backgroundColor: colors.greenCard },
  rejected: { backgroundColor: colors.dangerBg },
  error: { marginTop: 8, color: colors.danger },
});
