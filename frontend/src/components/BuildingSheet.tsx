import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { ApiError, discoveryApi, type DiscoveryEvent } from '../api';
import { campusBuildingId, type Building } from '../data';
import { fitLabel, isOnSchedule, toneForFeasibility, useDay } from '../day';
import { colors } from '../theme';
import { campusRange } from '../time';

export function BuildingSheet({
  building,
  onClose,
  onOpenEvent,
  onAdded,
}: {
  building: Building | null;
  onClose: () => void;
  onOpenEvent: (eventId: string) => void;
  onAdded: () => void;
}) {
  const day = useDay();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [conflict, setConflict] = useState<{ id: number; message: string } | null>(null);
  const [alternatives, setAlternatives] = useState<DiscoveryEvent[]>([]);
  const listed = day.events
    .filter((event) => campusBuildingId(event.building) === building?.id)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const countLabel = listed.length === 1 ? '1 event here' : `${listed.length} events here`;

  async function addEvent(eventId: number, override = false) {
    setBusyId(eventId);
    try {
      await day.add(eventId, override);
      setConflict(null);
      setAlternatives([]);
      onAdded();
    } catch (error) {
      setConflict({ id: eventId, message: conflictMessage(error) });
    } finally {
      setBusyId(null);
    }
  }

  async function showAlternatives(eventId: number) {
    try {
      setAlternatives(await discoveryApi.alternatives(eventId));
    } catch (error) {
      setConflict({
        id: eventId,
        message: error instanceof ApiError ? error.message : 'Could not load alternatives',
      });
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
          {listed.map((event) => (
            <EventRow
              key={event.event_id}
              event={event}
              emptyDay={day.isEmptyDay}
              added={isOnSchedule(day.schedule, event.event_id)}
              busy={busyId === event.event_id}
              onPress={() => onOpenEvent(String(event.event_id))}
              onAdd={() => {
                const blocked = !day.isEmptyDay && (event.feasibility === 'wont_make_it' || event.feasibility === 'unknown');
                if (blocked) {
                  setConflict({ id: event.event_id, message: 'Scheduling conflict' });
                  setAlternatives([]);
                  return;
                }
                void addEvent(event.event_id);
              }}
            />
          ))}
          {conflict ? (
            <View style={styles.conflict}>
              <Text style={styles.conflictText}>{conflict.message}</Text>
              <View style={styles.conflictActions}>
                <Pressable onPress={() => void showAlternatives(conflict.id)}>
                  <Text style={styles.conflictLink}>Find alternatives</Text>
                </Pressable>
                <Pressable onPress={() => void addEvent(conflict.id, true)} style={styles.anyway}>
                  <Text style={styles.anywayText}>Add anyway</Text>
                </Pressable>
              </View>
              {alternatives.map((option) => (
                <Pressable key={option.event_id} onPress={() => void addEvent(option.event_id)} style={styles.alt}>
                  <Text style={styles.altTitle}>{option.title}</Text>
                  <Text style={styles.altMeta}>{fitLabel(option)}</Text>
                </Pressable>
              ))}
            </View>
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

function conflictMessage(error: unknown) {
  if (error instanceof ApiError && error.status === 409) return 'Scheduling conflict';
  return error instanceof Error ? error.message : 'Could not add this event';
}

function EventRow({
  event,
  emptyDay,
  added,
  busy,
  onPress,
  onAdd,
}: {
  event: DiscoveryEvent;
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
      <Pressable onPress={onPress} style={styles.rowCopy}>
        <Text style={styles.time}>{campusRange(event.start_time, event.end_time)}</Text>
        <Text style={[styles.title, !emptyDay && !reachable && styles.titleMuted]}>{event.title}</Text>
        <Text style={styles.time}>{[floor, event.category].filter(Boolean).join(' · ')}</Text>
        {emptyDay ? null : <FitPill fit={toneForFeasibility(event.feasibility)} label={fitLabel(event)} />}
      </Pressable>
      <Pressable onPress={onAdd} disabled={busy || added} style={[styles.plus, added || !reachable ? styles.plusOff : styles.plusOn]}>
        {busy ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <Text style={[styles.plusMark, added || !reachable ? styles.plusMarkOff : styles.plusMarkOn]}>{added ? '✓' : '+'}</Text>
        )}
      </Pressable>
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
  rowCopy: { flex: 1, gap: 4 },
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
