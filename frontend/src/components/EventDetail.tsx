import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ApiError, discoveryApi, type DiscoveryEvent } from '../api';
import { fitLabel, useDay } from '../day';
import { colors } from '../theme';
import { campusRange } from '../time';

export function EventDetail({
  eventId,
  added,
  onAdd,
  onBack,
  onViewDay,
}: {
  eventId: string;
  added: boolean;
  onAdd: () => void;
  onBack: () => void;
  onViewDay: () => void;
}) {
  const day = useDay();
  const event = day.events.find((item) => String(item.event_id) === eventId);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [alternatives, setAlternatives] = useState<DiscoveryEvent[]>([]);
  if (!event) return null;
  const emptyFit = day.isEmptyDay;
  const label = emptyFit ? 'fits' : fitLabel(event);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable onPress={onBack} style={styles.back}>
            <Text style={styles.backMark}>←</Text>
            <Text style={styles.backLabel}>Event details</Text>
          </Pressable>
          <Text style={styles.wordmark}>DAY MAP</Text>
        </View>

        <Text style={styles.eyebrow}>{event.category.toUpperCase()}</Text>
        <Text style={styles.title}>{event.title}</Text>
        <Text style={styles.meta}>⌂  {event.location}</Text>
        <Text style={styles.meta}>◷  {campusRange(event.start_time, event.end_time)}</Text>

        <View style={styles.fitCard}>
          <Text style={styles.kicker}>DOES IT FIT?</Text>
          <Text style={styles.body}>
            {emptyFit ? 'Nothing else on your day yet, so this fits.' : fitSentence(event)}
          </Text>
          <View style={[styles.spare, event.feasibility === 'tight' && styles.spareTight, (event.feasibility === 'wont_make_it' || event.feasibility === 'unknown') && styles.spareWont]}>
            <Text
              style={[
                styles.spareText,
                event.feasibility === 'tight' && styles.spareTightText,
                (event.feasibility === 'wont_make_it' || event.feasibility === 'unknown') && styles.spareWontText,
              ]}
            >
              {label}
            </Text>
          </View>
        </View>

        <Text style={styles.section}>ABOUT THIS EVENT</Text>
        <Text style={styles.about}>{event.description}</Text>
      </ScrollView>

      <View style={styles.footer}>
        {conflict ? <Text style={styles.conflict}>{conflict}</Text> : null}
        {alternatives.map((option) => (
          <Pressable key={option.event_id} onPress={() => void save(option.event_id)} style={styles.alt}>
            <Text style={styles.altTitle}>{option.title}</Text>
            <Text style={styles.altMeta}>{fitLabel(option)}</Text>
          </Pressable>
        ))}
        {added ? (
          <View style={styles.added}>
            <Text style={styles.addedText}>✓  Added to your day</Text>
            <Pressable onPress={onViewDay}>
              <Text style={styles.viewDay}>View day →</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {conflict ? (
              <Pressable onPress={() => void loadAlternatives()}>
                <Text style={styles.find}>Find alternatives</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => {
                const blocked = !conflict && !day.isEmptyDay && (event.feasibility === 'wont_make_it' || event.feasibility === 'unknown');
                if (blocked) {
                  setConflict('Scheduling conflict');
                  return;
                }
                void save(event.event_id, Boolean(conflict));
              }}
              disabled={busy}
              style={styles.add}
            >
              {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.addText}>{conflict ? 'Add anyway' : 'Add to my day'}</Text>}
            </Pressable>
          </>
        )}
      </View>
    </View>
  );

  async function save(id: number, override = false) {
    setBusy(true);
    try {
      await day.add(id, override);
      setConflict(null);
      setAlternatives([]);
      onAdd();
    } catch (error) {
      setConflict(error instanceof ApiError && error.status === 409 ? 'Scheduling conflict' : error instanceof Error ? error.message : 'Could not add this event');
    } finally {
      setBusy(false);
    }
  }

  async function loadAlternatives() {
    try {
      setAlternatives(await discoveryApi.alternatives(event!.event_id));
    } catch (error) {
      setConflict(error instanceof ApiError ? error.message : 'Could not load alternatives');
    }
  }
}

function fitSentence(event: DiscoveryEvent) {
  const overlap = event.conflicts.warnings.find((warning) => warning.type === 'time_overlap');
  if (overlap?.with && overlap.minutes != null) return `Overlaps ${overlap.with} by ${Math.round(overlap.minutes)} min`;
  const travel = event.conflicts.warnings.find((warning) => warning.type === 'travel');
  if (travel?.with) return `Won't make it before ${travel.with}`;
  if (event.feasibility === 'unknown') return 'Walk time unknown';
  return fitLabel(event);
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  backMark: { fontSize: 18, color: colors.ink },
  backLabel: { fontSize: 16, color: colors.ink },
  wordmark: { fontSize: 11, letterSpacing: 1.2, color: colors.muted },
  eyebrow: { marginTop: 22, color: colors.orange, letterSpacing: 0.6, fontSize: 12 },
  title: { marginTop: 6, fontSize: 32, color: colors.ink, fontFamily: 'Georgia' },
  meta: { marginTop: 6, color: colors.muted, fontSize: 14 },
  fitCard: {
    marginTop: 18,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 16,
    backgroundColor: colors.white,
    padding: 14,
  },
  kicker: { fontSize: 11, letterSpacing: 0.8, color: colors.muted },
  body: { marginTop: 6, color: colors.ink, lineHeight: 20 },
  arrive: {
    marginTop: 10,
    alignSelf: 'flex-start',
    backgroundColor: colors.yellowBg,
    color: colors.ink,
    fontSize: 18,
    fontFamily: 'Georgia',
  },
  spare: {
    marginTop: 10,
    alignSelf: 'flex-start',
    backgroundColor: colors.greenBg,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  spareTight: { backgroundColor: colors.yellowBg },
  spareWont: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  spareText: { color: colors.green, fontSize: 13 },
  spareTightText: { color: colors.yellowInk },
  spareWontText: { color: colors.muted },
  walk: { marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stop: { borderWidth: 1.5, borderColor: colors.ink, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.white },
  stopEnd: { backgroundColor: colors.greenSoft },
  stopText: { color: colors.ink },
  walkTime: { color: colors.orange, fontSize: 13 },
  before: { marginTop: 12, backgroundColor: colors.greenCard, borderRadius: 14, padding: 14 },
  beforeKicker: { color: colors.green, letterSpacing: 0.6, fontSize: 12 },
  beforeBody: { marginTop: 4, color: colors.ink, lineHeight: 20 },
  section: { marginTop: 18, letterSpacing: 0.6, fontSize: 12, color: colors.muted },
  going: { marginTop: 8, flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.yellowBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 11, color: colors.ink },
  goingText: { marginLeft: 8, color: colors.ink, flex: 1 },
  about: { marginTop: 8, fontSize: 16, lineHeight: 22, color: colors.ink },
  footer: { paddingHorizontal: 20, paddingBottom: 8, gap: 10 },
  find: { textAlign: 'center', color: colors.ink, textDecorationLine: 'underline', fontSize: 15 },
  conflict: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  alt: { borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 10 },
  altTitle: { color: colors.ink, fontSize: 16 },
  altMeta: { color: colors.muted, marginTop: 2 },
  add: {
    backgroundColor: colors.orange,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingVertical: 14,
    alignItems: 'center',
  },
  addText: { color: colors.white, fontSize: 16 },
  added: {
    backgroundColor: colors.black,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  addedText: { color: colors.white, fontSize: 15 },
  viewDay: { color: colors.yellow, fontSize: 15 },
});
