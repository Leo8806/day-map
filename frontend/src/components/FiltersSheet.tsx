import { useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { categories, type Category } from '../data';
import { useDay } from '../day';
import { colors } from '../theme';
import { campusHour } from '../time';

const DAY_START = 0;
const DAY_END = 24;

export function FiltersSheet({
  visible,
  category,
  reachableOnly,
  startHour,
  endHour,
  onCategory,
  onHours,
  onReset,
  onClose,
}: {
  visible: boolean;
  category: Category | null;
  reachableOnly: boolean;
  startHour: number;
  endHour: number;
  onCategory: (category: Category | null) => void;
  onHours: (startHour: number, endHour: number) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const day = useDay();
  const count = day.events.filter((event) => {
    const inCategory = category == null || event.category === category;
    const hour = campusHour(event.start_time);
    return inCategory && hour >= startHour && hour < endHour &&
      (!reachableOnly || day.isEmptyDay || event.feasibility === "fits" || event.feasibility === "tight");
  }).length;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.heading}>
            <View style={styles.headingCopy}>
              <Text style={styles.kicker}>MAKE THE GAPS YOURS</Text>
              <Text style={styles.title}>Filters & interests</Text>
              <Text style={styles.sub}>A few things worth making time for.</Text>
            </View>
            <Pressable onPress={onClose} style={styles.close}>
              <Text style={styles.closeMark}>×</Text>
            </Pressable>
          </View>

          <Text style={styles.section}>Select categories</Text>
          <View style={styles.pills}>
            {categories.map((item) => {
              const on = item === category;
              return (
                <Pressable key={item} onPress={() => onCategory(on ? null : item)} style={[styles.pill, on && styles.pillOn]}>
                  <Text style={[styles.pillText, on && styles.pillTextOn]}>{item}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.section}>Available time today</Text>
          <Text style={styles.range}>
            {formatHour(startHour)} – {formatHour(endHour)}
          </Text>
          <RangeSlider startHour={startHour} endHour={endHour} onChange={onHours} />

          <View style={styles.actions}>
            <Pressable onPress={onReset}>
              <Text style={styles.reset}>Reset</Text>
            </Pressable>
            <Pressable onPress={onClose} style={styles.show}>
              <Text style={styles.showText}>Show {count} events</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function RangeSlider({
  startHour,
  endHour,
  onChange,
}: {
  startHour: number;
  endHour: number;
  onChange: (startHour: number, endHour: number) => void;
}) {
  const [width, setWidth] = useState(20);
  const drag = useRef<{ handle: 'start' | 'end'; origin: number; x: number } | null>(null);
  const usable = Math.max(1, width - 20);
  const position = (hour: number) => 10 + usable * (hour - DAY_START) / (DAY_END - DAY_START);
  const hourAt = (x: number) => Math.max(DAY_START, Math.min(DAY_END, Math.round(((x - 10) / usable * (DAY_END - DAY_START) + DAY_START) * 4) / 4));
  function move(x: number, handle: 'start' | 'end') {
    const hour = hourAt(x);
    if (handle === 'start') onChange(Math.min(hour, endHour - 0.25), endHour);
    else onChange(startHour, Math.max(hour, startHour + 0.25));
  }
  return (
    <View style={styles.slider}>
      <View style={{ height: 34 }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(event) => {
          const x = event.nativeEvent.locationX;
          const handle = Math.abs(x - position(startHour)) <= Math.abs(x - position(endHour)) ? 'start' : 'end';
          drag.current = { handle, origin: event.nativeEvent.pageX, x };
          move(x, handle);
        }}
        onResponderMove={(event) => {
          const active = drag.current;
          if (active) move(active.x + event.nativeEvent.pageX - active.origin, active.handle);
        }}
        onResponderRelease={() => { drag.current = null; }}
        onResponderTerminate={() => { drag.current = null; }}>
        <View pointerEvents="none" style={{ flex: 1, justifyContent: 'center' }}>
          <View style={[styles.track, { marginHorizontal: 10 }]} />
          <View style={[styles.fill, { top: 15.5, left: position(startHour), width: position(endHour) - position(startHour) }]} />
          <View style={[styles.knob, { top: 7, left: position(startHour) }]} />
          <View style={[styles.knob, { top: 7, left: position(endHour) }]} />
        </View>
      </View>
      <View style={styles.scale}>
        <Text style={styles.scaleText}>{formatHour(DAY_START)}</Text>
        <Text style={styles.scaleText}>{formatHour(DAY_END)}</Text>
      </View>
    </View>
  );
}

function formatHour(hour: number) {
  if (hour === 24) return '12 AM (next day)';
  const whole = Math.floor(hour);
  const minute = Math.round((hour - whole) * 60);
  return `${whole % 12 || 12}${minute ? ':' + String(minute).padStart(2, '0') : ''} ${whole >= 12 ? 'PM' : 'AM'}`;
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
  heading: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  headingCopy: { flex: 1 },
  kicker: { letterSpacing: 0.8, fontSize: 11, color: colors.muted },
  title: { marginTop: 4, fontSize: 28, color: colors.ink, fontFamily: 'Georgia' },
  sub: { marginTop: 4, color: colors.muted },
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
  section: { marginTop: 18, fontSize: 16, color: colors.ink },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  pill: { borderWidth: 1.5, borderColor: colors.ink, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: colors.white },
  pillOn: { backgroundColor: colors.black, borderColor: colors.black },
  pillText: { color: colors.ink },
  pillTextOn: { color: colors.white },
  range: { marginTop: 6, fontSize: 28, color: colors.ink, fontFamily: 'Georgia' },
  slider: { marginTop: 16, height: 54 },
  track: { height: 3, backgroundColor: colors.line, borderRadius: 2 },
  fill: { position: 'absolute', top: 25, height: 3, backgroundColor: colors.orange },
  knob: {
    position: 'absolute',
    top: 16,
    width: 20,
    height: 20,
    marginLeft: -10,
    borderRadius: 10,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.ink,
  },
  scale: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-between' },
  scaleText: { color: colors.muted, fontSize: 12 },
  actions: { marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 16 },
  reset: { color: colors.ink, textDecorationLine: 'underline', fontSize: 16 },
  show: {
    flex: 1,
    backgroundColor: colors.orange,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingVertical: 14,
    alignItems: 'center',
  },
  showText: { color: colors.white, fontSize: 16 },
});
