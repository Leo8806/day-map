import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';

import { ApiError, discoveryApi, type DiscoveryEvent } from '../api';
import { campusBuildingId } from '../data';
import { fitLabel, useDay } from '../day';
import { colors } from '../theme';
import { campusClock, campusRange } from '../time';
import type { CampusMapProps } from './CampusMap.web';

const CAMPUS = {
  latitude: 39.9518,
  longitude: -75.1935,
  latitudeDelta: 0.012,
  longitudeDelta: 0.012,
};

const MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#efe8d9' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#6e675c' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#efe8d9' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#fbf8f1' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#d8cebb' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#c9d9b8' }] },
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];

type PinTone = 'empty' | 'fits' | 'tight' | 'blocked' | 'day' | 'conflict';

function placeFor(name: string | null | undefined, buildings: CampusMapProps['buildings']) {
  if (!name) return null;
  const place = buildings.find((building) => building.name === name);
  if (place?.latitude == null || place.longitude == null) return null;
  return place;
}

function pinTone(events: DiscoveryEvent[], onDay: boolean, conflict: boolean, isEmptyDay: boolean): PinTone {
  if (onDay && conflict) return 'conflict';
  if (onDay) return 'day';
  if (isEmptyDay) return 'empty';
  if (events.some((event) => event.feasibility === 'fits')) return 'fits';
  if (events.some((event) => event.feasibility === 'tight')) return 'tight';
  return 'blocked';
}

function shortPlace(name: string) {
  return name.replace(/ Building$/, '').replace(/ Library$/, '');
}

function clockFace(iso: string) {
  return campusClock(iso).replace(/ [AP]M$/, '');
}

function fitSentence(event: DiscoveryEvent, catalog: CampusMapProps['catalog']) {
  const overlap = event.conflicts.warnings.find((warning) => warning.type === 'time_overlap');
  if (overlap?.with && overlap.minutes != null) {
    return `Overlaps ${overlap.with} by ${Math.round(overlap.minutes)} min.`;
  }
  const travel = event.conflicts.warnings.find((warning) => warning.type === 'travel');
  if (travel) {
    const walk = travel.travel_minutes;
    const buffer = travel.buffer_minutes ?? 5;
    const gap = travel.available_minutes;
    const neighbor = travel.with ?? 'your earlier event';
    const earlier = catalog.find((item) => item.title === travel.with);
    const where = earlier?.building ? ` at ${shortPlace(earlier.building)}` : '';
    const ends = earlier ? ` ends ${clockFace(earlier.end_time)}` : '';
    if (walk == null) return `You would not make it after ${neighbor}.`;
    const later = gap == null ? '' : `, and ${event.title} starts ${Math.round(gap)} min later`;
    return `Your ${neighbor}${where}${ends}. The walk is ${Math.round(walk)} min plus your ${Math.round(buffer)} min buffer${later}.`;
  }
  if (event.feasibility === 'unknown') return 'Walk time could not be checked.';
  return '';
}

function badgeText(event: DiscoveryEvent, emptyDay: boolean) {
  if (emptyDay || event.feasibility === 'fits') return 'fits';
  if (event.feasibility === 'tight') return 'tight';
  if (event.feasibility === 'unknown') return 'walk time unknown';
  const short = event.spare_minutes != null && event.spare_minutes < 0 ? Math.abs(event.spare_minutes) : event.conflicts.warnings.find((warning) => warning.shortfall_minutes != null)?.shortfall_minutes;
  return short == null ? "won't make it" : `won't make it · ${Math.round(short)} min short`;
}

export function CampusMap({
  events,
  catalog,
  schedule,
  buildings,
  isEmptyDay,
  reachableOnly,
  fittingLeft,
  onSelectBuilding,
  onOpenEvent,
  onAdded,
}: CampusMapProps) {
  const day = useDay();
  const mapRef = useRef<MapView>(null);
  const [located, setLocated] = useState(false);
  const [userPoint, setUserPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [paintPins, setPaintPins] = useState(true);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [conflictId, setConflictId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [alternatives, setAlternatives] = useState<DiscoveryEvent[]>([]);
  const [loadingAlts, setLoadingAlts] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const result = await Location.requestForegroundPermissionsAsync();
        if (!active) return;
        if (result.status !== 'granted') {
          setLocated(false);
          return;
        }
        setLocated(true);
        const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (active) {
          setUserPoint({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        }
      } catch {
        if (active) setLocated(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const shown = reachableOnly
    ? events.filter((event) => event.feasibility === 'fits' || event.feasibility === 'tight')
    : events;

  const late = schedule.find(
    (item, index) => index > 0 && item.travel_from_previous != null && (item.travel_from_previous.spare_minutes ?? 0) < 0,
  );
  const lateIndex = late ? schedule.indexOf(late) : -1;
  const previousItem = lateIndex > 0 ? schedule[lateIndex - 1] : null;
  const lateEvent = catalog.find((event) => late != null && event.event_id === late.id);
  const previousEvent = catalog.find((event) => previousItem != null && event.event_id === previousItem.id);
  const latePlace = placeFor(lateEvent?.building, buildings);
  const previousPlace = placeFor(previousEvent?.building, buildings);
  const conflictBuilding = latePlace?.name ?? null;

  const groups = new Map<string, DiscoveryEvent[]>();
  for (const event of shown) {
    if (!event.building || !placeFor(event.building, buildings)) continue;
    const list = groups.get(event.building) ?? [];
    list.push(event);
    groups.set(event.building, list);
  }

  const selected = selectedName ? groups.get(selectedName) ?? [] : [];
  const preview = [...selected].sort((a, b) => a.start_time.localeCompare(b.start_time));

  async function add(eventId: number, override: boolean) {
    setBusyId(eventId);
    setNotice(null);
    try {
      await day.add(eventId, override);
      setConflictId(null);
      setAlternatives([]);
      onAdded();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && !override) {
        if (error.message.toLowerCase().includes('already scheduled')) {
          setNotice('Already on your day');
        } else {
          setConflictId(eventId);
          setNotice('Scheduling conflict');
        }
      } else {
        setNotice(error instanceof Error ? error.message : 'Could not add this event');
      }
    } finally {
      setBusyId(null);
    }
  }

  async function findAlternatives(eventId: number) {
    setLoadingAlts(true);
    setNotice(null);
    try {
      setAlternatives(await discoveryApi.alternatives(eventId));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not load alternatives');
    } finally {
      setLoadingAlts(false);
    }
  }

  const route =
    previousPlace && latePlace && late?.travel_from_previous
      ? {
          from: { latitude: previousPlace.latitude, longitude: previousPlace.longitude },
          to: { latitude: latePlace.latitude, longitude: latePlace.longitude },
          walk: late.travel_from_previous.minutes,
          short: Math.abs(late.travel_from_previous.spare_minutes ?? 0),
        }
      : null;

  const pinSignature = [...groups.keys()].join('|') + (selectedName ?? '') + (conflictBuilding ?? '') + (route ? 'route' : '');
  useEffect(() => {
    setPaintPins(true);
    const timer = setTimeout(() => setPaintPins(false), 700);
    return () => clearTimeout(timer);
  }, [pinSignature]);

  function onDay(eventId: number) {
    return schedule.some((item) => item.source === 'daymap' && item.id === eventId);
  }

  function recenter() {
    const region = userPoint
      ? { ...userPoint, latitudeDelta: 0.012, longitudeDelta: 0.012 }
      : CAMPUS;
    mapRef.current?.animateToRegion(region, 400);
  }

  return (
    <View style={styles.fill}>
      <MapView
        ref={mapRef}
        style={styles.fill}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        initialRegion={CAMPUS}
        customMapStyle={MAP_STYLE}
        showsUserLocation={located}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        mapPadding={{ top: 16, right: 16, bottom: selectedName || route ? 220 : 96, left: 16 }}
      >
        {[...groups.entries()].map(([name, list]) => {
          const place = placeFor(name, buildings);
          if (!place) return null;
          const onDay = schedule.some((item) => {
            const match = catalog.find((event) => item.source === 'daymap' && event.event_id === item.id);
            return match?.building === name;
          });
          const tone = pinTone(list, onDay, conflictBuilding === name, isEmptyDay);
          const selectedPin = selectedName === name;
          return (
            <Marker
              key={`${name}-${tone}-${list.length}-${selectedPin ? 'on' : 'off'}`}
              coordinate={{ latitude: place.latitude, longitude: place.longitude }}
              tracksViewChanges={paintPins}
              onPress={() => {
                setSelectedName(name);
                setConflictId(null);
                setNotice(null);
                setAlternatives([]);
              }}
            >
              <Pin name={name} count={list.length} tone={tone} selected={selectedPin} />
            </Marker>
          );
        })}
        {route ? (
          <>
            <Polyline
              coordinates={[route.from, route.to]}
              strokeColor="#c9471f"
              strokeWidth={3.5}
              lineDashPattern={[7, 5]}
            />
            <Marker
              coordinate={{
                latitude: (route.from.latitude + route.to.latitude) / 2,
                longitude: (route.from.longitude + route.to.longitude) / 2,
              }}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={paintPins}
            >
              <View style={styles.routeLabel}>
                <Text style={styles.routeLabelText}>
                  {route.walk == null ? 'Walk unknown' : `${Math.round(route.walk)} min walk`} · {Math.round(route.short)} min short
                </Text>
              </View>
            </Marker>
          </>
        ) : null}
      </MapView>

      <Pressable style={styles.recenter} onPress={recenter} accessibilityLabel="Center on my location">
        <Text style={styles.recenterMark}>⌖</Text>
      </Pressable>

      {!isEmptyDay && selectedName == null && route == null ? (
        <View style={styles.legend} pointerEvents="none">
          <Legend fill="#4e8b5f" border="#22201c" label="fits" />
          <Legend fill="#f8ebc6" border="#d9a21b" label="tight" dashed />
          <Legend fill="#ece6da" border="#a49c8e" label="won't make it" muted />
          <Legend fill="#22201c" border="#22201c" label="on your day" />
        </View>
      ) : null}

      {selectedName == null && route == null ? (
        <View style={styles.floater} pointerEvents="none">
          <View style={styles.pill}>
            {isEmptyDay ? (
              <View style={styles.dots}>
                <View style={[styles.dot, { backgroundColor: '#4e8b5f' }]} />
                <View style={[styles.dot, { backgroundColor: '#d9a21b' }]} />
                <View style={[styles.dot, { backgroundColor: '#a49c8e' }]} />
              </View>
            ) : (
              <View style={[styles.dot, { backgroundColor: '#4e8b5f' }]} />
            )}
            <Text style={styles.pillText}>
              {isEmptyDay ? 'Colors appear once your day has an event' : `${fittingLeft} more events fit around your day`}
            </Text>
          </View>
          {isEmptyDay ? <Text style={styles.hint}>Tap a pin to see what's on.</Text> : null}
        </View>
      ) : null}

      {route && selectedName == null && previousItem && late ? (
        <View style={styles.summaryCard}>
          <View style={styles.summaryRow}>
            <View style={styles.summaryNum}><Text style={styles.summaryNumText}>1</Text></View>
            <Text style={styles.summaryLine}>
              <Text style={styles.summaryStrong}>{previousItem.title}</Text>
              {` · ${shortPlace(previousPlace?.name ?? previousItem.location.split('·')[0].trim())} · ${campusRange(previousItem.start_time, previousItem.end_time)}`}
            </Text>
          </View>
          <View style={styles.summaryWalk}>
            <View style={styles.summaryDash} />
            <Text style={styles.summaryWalkText}>
              {route.walk == null ? 'Walk time unknown' : `${Math.round(route.walk)} min walk + 5 min buffer, ${Math.round(late.travel_from_previous?.available_minutes ?? 0)} min to get there`}
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <View style={[styles.summaryNum, styles.summaryNumLate]}><Text style={styles.summaryNumText}>2</Text></View>
            <Text style={styles.summaryLine}>
              <Text style={styles.summaryStrong}>{late.title}</Text>
              {` · ${shortPlace(latePlace?.name ?? late.location.split('·')[0].trim())} · ${campusRange(late.start_time, late.end_time)}`}
            </Text>
          </View>
        </View>
      ) : null}

      {selectedName && preview.length > 0 ? (
        <View style={styles.card}>
          {preview.length === 1 ? null : (
          <View style={styles.cardHead}>
            <View style={styles.cardCopy}>
              <Text style={styles.kicker}>{selectedName.toUpperCase()} · {preview.length} EVENTS</Text>
            </View>
            <Pressable
              style={styles.closeButton}
              onPress={() => {
                setSelectedName(null);
                setAlternatives([]);
                setNotice(null);
              }}
              hitSlop={8}
            >
              <Text style={styles.close}>×</Text>
            </Pressable>
          </View>
          )}
          {preview.length === 1 ? (
            <EventPreview
              place={selectedName}
              event={preview[0]}
              catalog={catalog}
              emptyDay={isEmptyDay}
              busy={busyId === preview[0].event_id}
              onDay={onDay(preview[0].event_id)}
              conflict={conflictId === preview[0].event_id}
              onAdd={(override) => void add(preview[0].event_id, override)}
              onAlternatives={() => void findAlternatives(preview[0].event_id)}
              onOpen={() => onOpenEvent(String(preview[0].event_id))}
              onClose={() => {
                setSelectedName(null);
                setAlternatives([]);
                setNotice(null);
              }}
            />
          ) : (
            <>
              {preview.slice(0, 3).map((event) => {
                const saved = onDay(event.event_id);
                const blocked = !saved && !isEmptyDay && (event.feasibility === 'wont_make_it' || event.feasibility === 'unknown');
                return (
                <View key={event.event_id} style={styles.miniRow}>
                  <Pressable onPress={() => onOpenEvent(String(event.event_id))} style={styles.miniCopy}>
                    <Text style={styles.miniTime}>{campusRange(event.start_time, event.end_time)}</Text>
                    <Text style={styles.miniTitle} numberOfLines={1}>{event.title}</Text>
                    <Text style={styles.badge}>{saved ? 'on your day' : isEmptyDay ? 'fits' : fitLabel(event)}</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.miniPlus, saved && styles.miniPlusSaved, blocked && styles.miniPlusOff]}
                    disabled={busyId === event.event_id || saved}
                    onPress={() => {
                      if (saved) return;
                      if (blocked && conflictId !== event.event_id) {
                        setConflictId(event.event_id);
                        setNotice('Scheduling conflict');
                        return;
                      }
                      void add(event.event_id, conflictId === event.event_id);
                    }}
                  >
                    {busyId === event.event_id ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Text style={styles.miniPlusText}>{saved ? '✓' : conflictId === event.event_id ? '!' : '+'}</Text>
                    )}
                  </Pressable>
                </View>
                );
              })}
              <Pressable
                onPress={() => onSelectBuilding(campusBuildingId(selectedName) ?? selectedName, selectedName)}
              >
                <Text style={styles.link}>See all</Text>
              </Pressable>
            </>
          )}
          {loadingAlts ? <ActivityIndicator color={colors.ink} /> : null}
          {alternatives.map((option) => (
            <Pressable key={option.event_id} style={styles.alt} onPress={() => void add(option.event_id, false)}>
              <Text style={styles.miniTitle}>{option.title}</Text>
              <Text style={styles.miniTime}>{campusRange(option.start_time, option.end_time)}</Text>
            </Pressable>
          ))}
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

function EventPreview({
  place,
  event,
  catalog,
  emptyDay,
  busy,
  onDay,
  conflict,
  onAdd,
  onAlternatives,
  onOpen,
  onClose,
}: {
  place: string;
  event: DiscoveryEvent;
  catalog: CampusMapProps['catalog'];
  emptyDay: boolean;
  busy: boolean;
  onDay: boolean;
  conflict: boolean;
  onAdd: (override: boolean) => void;
  onAlternatives: () => void;
  onOpen: () => void;
  onClose: () => void;
}) {
  const blocked = !onDay && !emptyDay && (event.feasibility === 'wont_make_it' || event.feasibility === 'unknown');
  const sentence = fitSentence(event, catalog);
  const badge = onDay ? 'on your day' : badgeText(event, emptyDay);
  return (
    <View>
      <View style={styles.cardHead}>
        <View style={styles.cardCopy}>
          <Text style={styles.kicker}>{place.toUpperCase()} · 1 EVENT</Text>
          <Text style={styles.cardPlace}>{event.title}</Text>
          <Text style={styles.miniTime}>{campusRange(event.start_time, event.end_time)} · {event.category}</Text>
        </View>
        <Pressable style={styles.closeButton} onPress={onClose} hitSlop={8}>
          <Text style={styles.close}>×</Text>
        </Pressable>
      </View>
      <View style={[styles.badgePill, blocked && styles.badgePillMuted]}>
        <View style={[styles.dot, blocked ? { backgroundColor: '#a49c8e' } : { backgroundColor: '#4e8b5f' }]} />
        <Text style={[styles.badge, blocked && styles.badgeMuted]}>{badge}</Text>
      </View>
      {sentence ? <Text style={styles.sentence}>{sentence}</Text> : null}
      <View style={styles.actions}>
        {onDay ? (
          <View style={styles.onDay}>
            <Text style={styles.onDayText}>✓  On your day</Text>
          </View>
        ) : blocked || conflict ? (
          <>
            <Pressable style={styles.secondary} onPress={onAlternatives}>
              <Text style={styles.secondaryText}>Find alternatives</Text>
            </Pressable>
            <Pressable style={styles.primary} disabled={busy} onPress={() => onAdd(true)}>
              {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.primaryText}>Add anyway</Text>}
            </Pressable>
          </>
        ) : (
          <Pressable style={styles.primary} disabled={busy} onPress={() => onAdd(false)}>
            {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.primaryText}>Add to my day</Text>}
          </Pressable>
        )}
      </View>
      <Pressable onPress={onOpen}>
        <Text style={styles.link}>See event details</Text>
      </Pressable>
    </View>
  );
}

function Pin({ name, count, tone, selected }: { name: string; count: number; tone: PinTone; selected: boolean }) {
  const size = selected ? 46 : 38;
  const look = {
    empty: { backgroundColor: colors.white, borderColor: colors.ink, color: colors.ink, dashed: false, ring: false },
    fits: { backgroundColor: '#4e8b5f', borderColor: colors.ink, color: colors.white, dashed: false, ring: false },
    tight: { backgroundColor: colors.yellowBg, borderColor: colors.yellow, color: colors.ink, dashed: true, ring: false },
    blocked: { backgroundColor: '#ece6da', borderColor: '#b7afa6', color: colors.muted, dashed: false, ring: false },
    day: { backgroundColor: colors.black, borderColor: colors.black, color: colors.white, dashed: false, ring: false },
    conflict: { backgroundColor: colors.black, borderColor: '#c9471f', color: colors.white, dashed: false, ring: true },
  }[tone];
  const mark = tone === 'day' || tone === 'conflict' ? '✓' : String(count);
  return (
    <View style={styles.pinWrap} collapsable={false}>
      <View
        style={[
          styles.pin,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: look.backgroundColor,
            borderColor: look.borderColor,
            borderStyle: look.dashed ? 'dashed' : 'solid',
            borderWidth: look.ring ? 3 : 1.5,
          },
        ]}
      >
        <Text style={[styles.pinText, { color: look.color }]}>{mark}</Text>
      </View>
      <View style={[styles.tail, { borderTopColor: look.ring ? '#c9471f' : look.dashed ? colors.yellow : tone === 'blocked' ? '#a49c8e' : colors.ink }]} />
      <Text style={styles.pinName} numberOfLines={1}>{shortPlace(name)}</Text>
    </View>
  );
}

function Legend({ fill, border, label, dashed, muted }: { fill: string; border: string; label: string; dashed?: boolean; muted?: boolean }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: fill, borderColor: border }, dashed && styles.legendDashed]} />
      <Text style={[styles.legendLabel, muted && styles.legendMuted]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  recenter: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#fffdf8',
    borderWidth: 1.5,
    borderColor: '#22201c',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#22201c',
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  recenterMark: { fontSize: 18, color: colors.ink },
  legend: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: 'rgba(255, 253, 248, 0.94)',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#22201c',
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 6,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5 },
  legendDashed: { borderStyle: 'dashed', borderWidth: 2 },
  legendLabel: { color: '#22201c', fontSize: 12, fontWeight: '600' },
  legendMuted: { color: '#6e675c' },
  floater: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    alignItems: 'center',
    gap: 6,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fffdf8',
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#22201c',
    paddingHorizontal: 14,
    paddingVertical: 8,
    shadowColor: '#22201c',
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  dots: { flexDirection: 'row', gap: 3 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { color: '#22201c', fontSize: 13 },
  hint: {
    color: '#22201c',
    fontSize: 12,
    backgroundColor: 'rgba(255, 253, 248, 0.9)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  card: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 14,
    backgroundColor: '#fffdf8',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#22201c',
    padding: 14,
    gap: 10,
    shadowColor: '#22201c',
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  cardCopy: { flex: 1, gap: 2 },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 0.8, color: '#6e675c' },
  cardPlace: { fontSize: 20, color: '#22201c', fontFamily: 'Georgia' },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: '#22201c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  close: { fontSize: 22, color: '#22201c', marginTop: -2 },
  miniRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  miniCopy: { flex: 1, gap: 2 },
  miniTime: { color: '#6e675c', fontSize: 13 },
  miniTitle: { color: '#22201c', fontSize: 15 },
  miniPlus: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniPlusText: { color: colors.white, fontSize: 18 },
  miniPlusOff: { backgroundColor: colors.cardMuted },
  miniPlusSaved: { backgroundColor: '#22201c' },
  badgePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#4e8b5f',
    backgroundColor: '#e7f2ea',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  badgePillMuted: { backgroundColor: '#ece6da', borderColor: '#cfc6b5' },
  badge: { color: '#6e675c', fontSize: 12, fontWeight: '600' },
  badgeMuted: { color: '#6e675c' },
  sentence: { color: '#22201c', fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 8 },
  primary: {
    flex: 1,
    backgroundColor: '#22201c',
    borderRadius: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  primaryText: { color: '#fffdf8', fontSize: 14, fontWeight: '600' },
  secondary: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: '#22201c',
    borderRadius: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    backgroundColor: '#fffdf8',
  },
  secondaryText: { color: '#22201c', fontSize: 14, fontWeight: '600' },
  onDay: {
    flex: 1,
    backgroundColor: '#22201c',
    borderRadius: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onDayText: { color: '#fffdf8', fontSize: 14, fontWeight: '600' },
  link: { alignSelf: 'center', color: '#22201c', fontSize: 13, textDecorationLine: 'underline', marginTop: 2 },
  alt: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8 },
  notice: { color: colors.danger, fontSize: 13 },
  summaryCard: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 14,
    backgroundColor: '#fffdf8',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#22201c',
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 8,
    shadowColor: '#22201c',
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  summaryNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#22201c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryNumLate: { borderWidth: 2, borderColor: '#c9471f' },
  summaryNumText: { color: '#fffdf8', fontSize: 12, fontWeight: '600' },
  summaryLine: { flex: 1, fontSize: 14, color: '#22201c' },
  summaryStrong: { fontWeight: '700' },
  summaryWalk: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 10 },
  summaryDash: { width: 0, height: 18, borderLeftWidth: 2, borderStyle: 'dashed', borderColor: '#c9471f' },
  summaryWalkText: { fontSize: 13, fontWeight: '600', color: '#8f2f12' },
  pinWrap: { alignItems: 'center', width: 96 },
  pin: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#22201c',
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.85,
    shadowRadius: 0,
  },
  pinText: { fontSize: 15, fontWeight: '600' },
  tail: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    marginTop: -1,
  },
  pinName: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '600',
    color: '#22201c',
    textAlign: 'center',
    backgroundColor: 'rgba(255, 253, 248, 0.9)',
    borderRadius: 6,
    paddingHorizontal: 5,
    overflow: 'hidden',
  },
  routeLabel: {
    backgroundColor: '#fbe3d9',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#c9471f',
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  routeLabelText: { color: '#8f2f12', fontSize: 12, fontWeight: '600' },
});
