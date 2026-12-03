import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { ApiError, discoveryApi, type DiscoveryEvent } from '../api';
import { fitLabel, useDay } from '../day';
import { colors } from '../theme';
import { campusRange } from '../time';

export function FixConflictSheet({
  visible,
  eventId,
  eventTitle,
  onClose,
  onSwapped,
  onKeep,
}: {
  visible: boolean;
  eventId: number | null;
  eventTitle: string;
  onClose: () => void;
  onSwapped: () => void;
  onKeep: () => void;
}) {
  const day = useDay();
  const [options, setOptions] = useState<DiscoveryEvent[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canOverride, setCanOverride] = useState(false);
  const swapping = useRef(false);
  const selected = options.find((item) => item.event_id === selectedId) ?? options[0];

  useEffect(() => {
    if (!visible || eventId == null) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setOptions([]);
    setCanOverride(false);
    discoveryApi
      .alternatives(eventId)
      .then((rows) => {
        if (cancelled) return;
        setOptions(rows);
        setSelectedId(rows[0]?.event_id ?? null);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'Could not load alternatives');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, eventId]);

  async function swap(override = false) {
    if (eventId == null || selected == null || swapping.current) return;
    swapping.current = true;
    setBusy(true);
    setError(null);
    setCanOverride(false);
    try {
      await day.swap(eventId, selected.event_id, override);
      onSwapped();
    } catch (caught) {
      const message = caught instanceof ApiError ? caught.message : 'Could not swap this event';
      setError(message);
      setCanOverride(caught instanceof ApiError && caught.status === 409 && !message.toLowerCase().includes('already scheduled'));
    } finally {
      swapping.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.heading}>
            <View style={styles.headingCopy}>
              <Text style={styles.kicker}>INSTEAD OF {eventTitle.toUpperCase()}</Text>
              <Text style={styles.title}>{options.length === 1 ? '1 thing you can make.' : `${options.length} things you can make.`}</Text>
              <Text style={styles.sub}>Same gap. A little more breathing room.</Text>
            </View>
            <Pressable onPress={onClose} style={styles.close}>
              <Text style={styles.closeMark}>×</Text>
            </Pressable>
          </View>

          {loading ? <ActivityIndicator color={colors.ink} /> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!loading && options.length === 0 && !error ? <Text style={styles.sub}>Nothing else fits this gap.</Text> : null}

          {options.map((option) => (
            <Pressable
              key={option.event_id}
              onPress={() => setSelectedId(option.event_id)}
              style={[styles.option, option.event_id === selected?.event_id && styles.optionOn, option.feasibility === 'tight' && styles.optionTight]}
            >
              <View style={[styles.radio, option.event_id === selected?.event_id && styles.radioOn]} />
              <View style={styles.optionCopy}>
                <Text style={styles.optionTitle}>{option.title}</Text>
                <Text style={styles.optionMeta}>{campusRange(option.start_time, option.end_time)} · {option.location}</Text>
              </View>
              <View style={[styles.pill, option.feasibility === 'tight' && styles.pillTight, option.feasibility !== 'fits' && option.feasibility !== 'tight' && styles.pillMuted]}>
                <Text style={[styles.pillText, option.feasibility === 'tight' && styles.pillTightText, option.feasibility !== 'fits' && option.feasibility !== 'tight' && styles.pillMutedText]}>
                  {fitLabel(option)}
                </Text>
              </View>
            </Pressable>
          ))}

          {selected && <Pressable onPress={() => void swap()} disabled={busy || selected == null} style={styles.swap}>
            {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.swapText}>Swap in {selected?.title ?? 'an event'}</Text>}
          </Pressable>}
          <Pressable disabled={busy} onPress={onKeep} style={[styles.swap,{backgroundColor:colors.green}]}><Text style={styles.swapText}>Keep event · Override conflict</Text></Pressable>
          <Pressable disabled={busy} onPress={async()=>{if(eventId==null)return;setBusy(true);try{await day.remove(eventId);onClose();}catch(e){setError(String(e));}finally{setBusy(false);}}} style={[styles.swap,{backgroundColor:colors.danger}]}><Text style={styles.swapText}>Remove event</Text></Pressable>
          {canOverride ? (
            <Pressable onPress={() => void swap(true)} disabled={busy} style={styles.override}>
              <Text style={styles.overrideText}>Swap anyway</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
  dismiss: { flex: 1 },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
  },
  handle: { alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: colors.line, marginBottom: 14 },
  heading: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  headingCopy: { flex: 1 },
  kicker: { letterSpacing: 0.8, fontSize: 11, color: colors.muted },
  title: { marginTop: 4, fontSize: 26, color: colors.ink, fontFamily: 'Georgia' },
  sub: { marginTop: 4, color: colors.muted },
  error: { color: colors.danger, marginBottom: 8 },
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
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: 16,
    backgroundColor: colors.white,
    padding: 12,
    marginBottom: 8,
  },
  optionOn: { borderColor: colors.ink },
  optionTight: { borderStyle: 'dashed' },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: colors.ink },
  radioOn: { backgroundColor: colors.orange, borderColor: colors.orange },
  optionCopy: { flex: 1 },
  optionTitle: { fontSize: 16, color: colors.ink },
  optionMeta: { marginTop: 2, color: colors.muted, fontSize: 13 },
  pill: { backgroundColor: colors.greenBg, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4 },
  pillTight: { backgroundColor: colors.yellowBg },
  pillMuted: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  pillText: { color: colors.green, fontSize: 12 },
  pillTightText: { color: colors.yellowInk },
  pillMutedText: { color: colors.muted },
  swap: {
    marginTop: 8,
    backgroundColor: colors.orange,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingVertical: 14,
    alignItems: 'center',
  },
  swapText: { color: colors.white, fontSize: 16 },
  override: { marginTop: 8, alignItems: 'center', paddingVertical: 8 },
  overrideText: { color: colors.ink, textDecorationLine: 'underline' },
});
