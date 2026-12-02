import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ApiError, api, type DiscoveryEvent } from '../api';
import { campusBuildingId, type Building } from '../data';
import { fitLabel, isOnSchedule, toneForFeasibility, useDay } from '../day';
import { colors } from '../theme';
import { campusRange } from '../time';
import { useAuth } from '../auth';

type Attendee = { id: number; name: string; avatar_url?: string };

export function BuildingSheet({
  building,
  events,
  onClose,
  onOpenEvent,
  onAdded,
}: {
  building: Building | null;
  events: DiscoveryEvent[];
  onClose: () => void;
  onOpenEvent: (eventId: string) => void;
  onAdded: () => void;
}) {
  const day = useDay();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [overrideId, setOverrideId] = useState<number | null>(null);
  const listed = events
    .filter((event) => campusBuildingId(event.building) === building?.id || event.building === building?.name)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const { user } = useAuth();
  const [friends, setFriends] = useState<Record<number, Attendee[]>>({});
  const ids = listed.map(e => e.event_id).join(",");
  useEffect(() => {
    setFriends({});
    if (!building || !user || !ids) return;
    let active = true;
    let running = false;
    async function refresh() {
      if (running) return;
      running = true;
      try {
        const rows = await Promise.all(ids.split(",").map(async id => {
          try {
            const result = await api<{visible_attendees: Attendee[]}>(`/events/${id}/attendees`);
            return [Number(id), result.visible_attendees] as const;
          } catch { return [Number(id), []] as const; }
        }));
        if (active) setFriends(Object.fromEntries(rows));
      } finally { running = false; }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    return () => { active = false; clearInterval(timer); };
  }, [building?.id, user?.id, ids]);
  const countLabel = listed.length === 1 ? '1 event here' : `${listed.length} events here`;

  async function addEvent(eventId: number, override = false) {
    setBusyId(eventId);
    try {
      await day.add(eventId, override);
      setErrorMessage(null);
      setOverrideId(null);
      onAdded();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setOverrideId(eventId);
        setErrorMessage('Scheduling conflict');
      } else {
        setErrorMessage(error instanceof Error ? error.message : 'Could not add this event');
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Modal visible={building != null} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.heading}>
            <View style={styles.headingCopy}>
              <Text style={styles.kicker}>{building?.name.toUpperCase()}</Text>
              <Text style={styles.count}>{countLabel}</Text>
            </View>
            <Pressable onPress={onClose} style={styles.close}>
              <Text style={styles.closeMark}>×</Text>
            </Pressable>
          </View>
          <ScrollView style={{flexShrink: 1}}>{listed.map((event) => (
            <EventRow
              key={event.event_id}
              event={event}
              friends={friends[event.event_id] ?? []}
              emptyDay={day.isEmptyDay}
              added={isOnSchedule(day.schedule, event.event_id)}
              busy={busyId === event.event_id}
              onPress={() => onOpenEvent(String(event.event_id))}
              onAdd={() => {
                const blocked = !day.isEmptyDay && (event.feasibility === 'wont_make_it' || event.feasibility === 'unknown');
                if (blocked) {
                  setOverrideId(event.event_id);
                  setErrorMessage('Scheduling conflict');
                  return;
                }
                void addEvent(event.event_id, false);
              }}
            />
          ))}</ScrollView>
          {errorMessage ? <Text style={styles.conflictText}>{errorMessage}</Text> : null}
          {overrideId != null ? (
            <Pressable style={styles.anyway} onPress={() => void addEvent(overrideId, true)}>
              <Text style={styles.anywayText}>Add anyway</Text>
            </Pressable>
          ) : null}
          <Text style={styles.note}>
            {day.isEmptyDay
              ? "Add one to start your day. We'll check the walk to anything you add after it."
              : 'Walking time is checked against what is already on your day.'}
          </Text>
        </View>
      </View>
    </Modal>
  );
}

function EventRow({
  event,
  friends,
  emptyDay,
  added,
  busy,
  onPress,
  onAdd,
}: {
  event: DiscoveryEvent;
  friends: Attendee[];
  emptyDay: boolean;
  added: boolean;
  busy: boolean;
  onPress: () => void;
  onAdd: () => void;
}) {
  const floor = event.location.split('·')[1]?.trim();
  const reachable = emptyDay || (event.feasibility !== 'wont_make_it' && event.feasibility !== 'unknown');

  return (
    <View style={styles.row}>
      <View style={styles.rowCopy}>
        <Text style={styles.time}>{campusRange(event.start_time, event.end_time)}</Text>
        <Text style={[styles.title, !emptyDay && !reachable && styles.titleMuted]}>{event.title}</Text>
        <Text style={styles.time}>{[floor, event.category].filter(Boolean).join(' · ')}</Text>
        {emptyDay ? null : <FitPill fit={toneForFeasibility(event.feasibility)} label={fitLabel(event)} />}
        {friends.length > 0 && <View style={styles.friendLine}>
          {friends.slice(0, 3).map(person => person.avatar_url ? <Image key={person.id} source={{uri: person.avatar_url}} style={styles.avatar}/> : <View key={person.id} style={styles.avatar}><Text style={styles.initial}>{person.name.trim().split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase()}</Text></View>)}
          <Text style={styles.friendText}>{friends.slice(0,2).map(p=>p.name).join(', ')}{friends.length > 2 ? ` +${friends.length-2} more` : ''} planning to attend</Text>
        </View>}
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`More details about ${event.title}`} style={styles.details}><Text style={styles.detailsText}>More details ›</Text></Pressable>
      </View>
      <View style={styles.actions}>
      <Pressable accessibilityRole="button" accessibilityLabel={added ? 'Already added' : `Add ${event.title} to My Day`} onPress={onAdd} disabled={busy || added} style={[styles.plus, added || !reachable ? styles.plusOff : styles.plusOn]}>
        {busy ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <Text style={[styles.plusMark, added || !reachable ? styles.plusMarkOff : styles.plusMarkOn]}>{added ? '✓' : '+'}</Text>
        )}
      </Pressable>
      </View>
    </View>
  );
}

function FitPill({ fit, label }: { fit: 'fits' | 'tight' | 'wont' | 'unknown'; label: string }) {
  const tone = {
    fits: { box: styles.pillFits, text: styles.pillFitsText },
    tight: { box: styles.pillTight, text: styles.pillTightText },
    wont: { box: styles.pillWont, text: styles.pillWontText },
    unknown: { box: styles.pillWont, text: styles.pillWontText },
  }[fit];

  return (
    <View style={[styles.pill, tone.box]}>
      <View style={[styles.dot, fit === 'fits' && styles.dotFits, fit === 'tight' && styles.dotTight, fit === 'wont' && styles.dotWont]} />
      <Text style={tone.text}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
  dismiss: { flex: 1 },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 28,
    maxHeight: "85%",
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    marginBottom: 16,
  },
  heading: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  headingCopy: { flex: 1 },
  kicker: { letterSpacing: 1, fontSize: 12, color: colors.muted },
  count: { marginTop: 4, fontSize: 28, color: colors.ink, fontFamily: 'Georgia' },
  walk: { marginTop: 4, color: colors.muted },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeMark: { fontSize: 22, color: colors.ink, marginTop: -2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingVertical: 14,
  },
  rowCopy: { flex: 1, minWidth: 0, gap: 4 },
  actions: { alignItems: 'flex-end', gap: 8 },
  details: { alignSelf: 'flex-start', marginTop: 4, paddingVertical: 8, paddingRight: 12 },
  detailsText: { color: colors.orange, fontSize: 13, fontWeight: '600' },
  friendLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginTop: 5 },
  avatar: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.greenBg, alignItems: 'center', justifyContent: 'center' },
  initial: { color: colors.green, fontSize: 10, fontWeight: '600' },
  friendText: { color: colors.green, fontSize: 12, flexShrink: 1 },
  time: { color: colors.muted, fontSize: 13 },
  title: { fontSize: 18, color: colors.ink, fontFamily: 'Georgia' },
  titleMuted: { color: colors.muted },
  plus: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  plusOn: { backgroundColor: colors.orange },
  plusOff: { backgroundColor: colors.cardMuted },
  plusMark: { fontSize: 24, marginTop: -2 },
  plusMarkOn: { color: colors.white },
  plusMarkOff: { color: colors.faint },
  note: { marginTop: 8, color: colors.muted, fontSize: 13 },
  conflict: { marginTop: 8, backgroundColor: colors.dangerBg, borderRadius: 12, padding: 12, gap: 8 },
  conflictText: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  conflictActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  conflictLink: { color: colors.ink, textDecorationLine: 'underline' },
  anyway: { backgroundColor: colors.ink, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  anywayText: { color: colors.white },
  alt: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8 },
  altTitle: { color: colors.ink, fontSize: 16 },
  altMeta: { color: colors.muted, marginTop: 2 },
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
  },
  pillFits: { backgroundColor: colors.greenBg, borderColor: colors.greenBg },
  pillFitsText: { color: colors.green, fontSize: 12 },
  pillTight: { backgroundColor: colors.yellowBg, borderColor: colors.yellow, borderStyle: 'dashed' },
  pillTightText: { color: colors.yellowInk, fontSize: 12 },
  pillWont: { backgroundColor: colors.white, borderColor: colors.line },
  pillWontText: { color: colors.muted, fontSize: 12 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  dotFits: { backgroundColor: colors.green },
  dotTight: { backgroundColor: colors.yellow },
  dotWont: { backgroundColor: colors.faint },
});
