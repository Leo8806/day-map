import { SocialPanel } from './SocialPanel';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth';
import { useCalendar } from '../calendar';
import { colors } from '../theme';
import { ago, timeRange } from '../time';
import { EventSubmissions } from './EventSubmissions';

const UPCOMING_LIMIT = 8;

export function ProfileScreen({ onCreateEvent }: { onCreateEvent: () => void }) {
  const { user, signOut } = useAuth();
  const calendar = useCalendar();
  const { status, busy } = calendar;

  useEffect(() => {
    void calendar.refresh().catch(() => undefined);
    // Refresh once when the tab opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const now = Date.now();
  const upcoming = calendar.commitments
    .filter((item) => item.source === 'google' && new Date(item.end_time).getTime() > now)
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .slice(0, UPCOMING_LIMIT);

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <Text style={styles.title}>Profile</Text>
        <Text style={styles.wordmark}>DAY MAP</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials(user?.name ?? '')}</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.name}>{user?.name}</Text>
          <Text style={styles.muted}>{user?.email}</Text>
        </View>
      </View>

      <Text style={styles.section}>GOOGLE CALENDAR</Text>
      <View style={styles.card}>
        <View style={styles.flex}>
          <View style={styles.syncIcons}>
            <View style={styles.iconCircle}>
              <Text style={styles.iconText}>▦</Text>
            </View>
            <Text style={styles.arrows}>⇄</Text>
            <View style={styles.iconCircle}>
              <Text style={[styles.iconText, styles.googleG]}>G</Text>
            </View>
          </View>

          {status == null ? (
            <ActivityIndicator color={colors.ink} style={styles.loading} />
          ) : !status.configured ? (
            <>
              <Text style={styles.cardTitle}>Not set up yet</Text>
              <Text style={styles.body}>
                The Day Map server doesn't have Google credentials yet. Add them to backend/.env (see
                GOOGLE_CALENDAR_SETUP.md) and restart the backend.
              </Text>
            </>
          ) : status.connected ? (
            <>
              <Text style={styles.cardTitle}>Connected</Text>
              {status.account ? <Text style={styles.body}>{status.account}</Text> : null}
              <Text style={styles.muted}>
                {status.last_synced_at ? `Last synced ${ago(status.last_synced_at)}` : 'Not synced yet'}
              </Text>
              <PrimaryButton
                label="Sync with Google Calendar"
                busy={busy === 'syncing'}
                disabled={busy != null}
                onPress={calendar.sync}
              />
              <Pressable onPress={calendar.disconnect} disabled={busy != null}>
                <Text style={styles.link}>{busy === 'disconnecting' ? 'Disconnecting…' : 'Disconnect'}</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.cardTitle}>Connect to Google Calendar</Text>
              <Text style={styles.body}>
                Sync your classes and events from Google Calendar so Day Map can tell what fits in your day.
                Day Map only reads your calendar. It never changes it.
              </Text>
              <PrimaryButton
                label="Connect Google Calendar"
                busy={busy === 'connecting'}
                disabled={busy != null}
                onPress={calendar.connect}
              />
            </>
          )}

          {calendar.error ? <Text style={styles.error}>{calendar.error}</Text> : null}
          {!calendar.error && status?.last_error ? <Text style={styles.error}>{status.last_error}</Text> : null}
          {calendar.message && !calendar.error ? <Text style={styles.success}>✓  {calendar.message}</Text> : null}
        </View>
      </View>

      {status?.connected ? (
        <>
          <Text style={styles.section}>COMING UP FROM GOOGLE CALENDAR</Text>
          {upcoming.length === 0 ? (
            <Text style={styles.muted}>Nothing scheduled in your Google Calendar.</Text>
          ) : (
            upcoming.map((item) => (
              <View key={item.id} style={styles.event}>
                <Text style={styles.eventTime}>{timeRange(item.start_time, item.end_time)}</Text>
                <Text style={styles.eventTitle}>{item.title}</Text>
                {item.location ? <Text style={styles.muted}>{item.location}</Text> : null}
              </View>
            ))
          )}
        </>
      ) : null}

      <SocialPanel />
      <EventSubmissions onCreateEvent={onCreateEvent} />

      <Pressable onPress={signOut} style={styles.signOut}>
        <Text style={styles.signOutText}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

function PrimaryButton({
  label,
  busy,
  disabled,
  onPress,
}: {
  label: string;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.button, (pressed || disabled) && styles.buttonDim]}
    >
      {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>{label}</Text>}
    </Pressable>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] ?? '?').toUpperCase() + (parts[1]?.[0] ?? '').toUpperCase();
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: 24 },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 },
  title: { fontSize: 40, color: colors.ink, fontFamily: 'Georgia' },
  wordmark: { fontSize: 11, letterSpacing: 1.2, color: colors.muted, marginBottom: 10 },
  section: { marginTop: 22, marginBottom: 8, letterSpacing: 0.6, fontSize: 12, color: colors.muted },
  card: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 16,
    backgroundColor: colors.white,
    padding: 16,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.yellowBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 15, color: colors.ink },
  name: { fontSize: 20, color: colors.ink, fontFamily: 'Georgia' },
  muted: { marginTop: 2, color: colors.muted, fontSize: 14 },
  syncIcons: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
  },
  iconText: { fontSize: 17, color: colors.ink },
  googleG: { fontWeight: '700' },
  arrows: { fontSize: 18, color: colors.muted },
  loading: { alignSelf: 'flex-start', marginVertical: 8 },
  cardTitle: { fontSize: 20, color: colors.ink, fontFamily: 'Georgia' },
  body: { marginTop: 6, color: colors.ink, lineHeight: 20 },
  button: {
    marginTop: 14,
    backgroundColor: colors.black,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  buttonDim: { opacity: 0.75 },
  buttonText: { color: colors.white, fontSize: 15 },
  link: { marginTop: 12, textAlign: 'center', color: colors.ink, textDecorationLine: 'underline' },
  error: { marginTop: 12, color: colors.danger, lineHeight: 20 },
  success: { marginTop: 12, color: colors.green },
  event: {
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 14,
    backgroundColor: colors.white,
    padding: 12,
  },
  eventTime: { color: colors.muted, fontSize: 13 },
  eventTitle: { marginTop: 2, fontSize: 18, color: colors.ink, fontFamily: 'Georgia' },
  signOut: {
    marginTop: 28,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  signOutText: { color: colors.ink, fontSize: 15 },
});
