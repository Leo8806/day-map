import { Ionicons } from '@expo/vector-icons';
import { useNotifications } from '../notifications';
import { useState } from 'react';
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { buildings, campusBuildingId, mapChips, type Category } from '../data';
import { useDay } from '../day';
import type { DiscoveryEvent } from '../api';
import { colors } from '../theme';
import { campusClock, campusHour } from '../time';
import { BuildingSheet } from './BuildingSheet';
import { CreateEventScreen } from './CreateEventScreen';
import { EventDetail } from './EventDetail';
import { FiltersSheet } from './FiltersSheet';
import { MyDayScreen } from './MyDayScreen';
import { ProfileScreen } from './ProfileScreen';
import { SearchScreen } from './SearchScreen';

type Tone = 'green' | 'tight' | 'muted' | 'plain';

function categoryMatch(category: Category | null, eventCategory: string) {
  return category == null || category === eventCategory;
}

function namedBuilding(location: string) {
  const known = ['Huntsman Hall', 'Houston Hall', 'Towne Building', 'Van Pelt Library', 'Levine Hall'];
  return known.find((name) => location.toLowerCase().includes(name.toLowerCase())) ?? null;
}

function inWindow(event: DiscoveryEvent, startHour: number, endHour: number) {
  const hour = campusHour(event.start_time);
  return hour >= startHour && hour < endHour;
}

function buildingTone(events: DiscoveryEvent[], reachableOnly: boolean): Tone {
  const shown = reachableOnly ? events.filter((event) => event.feasibility === 'fits' || event.feasibility === 'tight') : events;
  if (shown.length === 0) return 'muted';
  if (shown.some((event) => event.feasibility === 'fits')) return 'green';
  if (shown.some((event) => event.feasibility === 'tight')) return 'tight';
  return 'plain';
}

export function MapScreen() {
  const [reachableOnly, setReachableOnly] = useState(false);
  const [category, setCategory] = useState<Category | null>(null);
  const [startHour, setStartHour] = useState(0);
  const [endHour, setEndHour] = useState(24);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [tab, setTab] = useState<'map' | 'day' | 'profile'>('map');
  const [searching, setSearching] = useState(false);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState(false);
  const day = useDay();
  const {count}=useNotifications();

  function addToDay() {
    setToast(true);
  }

  const selectedBuilding = buildings.find((building) => building.id === selectedId) ?? null;

  const visibleEvents = day.events.filter(
    (event) => categoryMatch(category, event.category) && inWindow(event, startHour, endHour) &&
      (!reachableOnly || day.isEmptyDay || event.feasibility === 'fits' || event.feasibility === 'tight'),
  );
  const atBuilding = (id: string) => visibleEvents.filter((event) => campusBuildingId(event.building) === id);
  const others = visibleEvents.filter((event) => campusBuildingId(event.building) == null);
  const scheduledBuildings = new Set(
    day.schedule
      .map((item) => {
        const match = day.events.find((event) => item.source === 'daymap' && event.event_id === item.id);
        return campusBuildingId(match?.building) ?? campusBuildingId(namedBuilding(item.location));
      })
      .filter((id): id is string => id != null),
  );
  const fittingLeft = visibleEvents.filter(
    (event) =>
      (event.feasibility === 'fits' || event.feasibility === 'tight') &&
      !day.schedule.some((item) => item.source === 'daymap' && item.id === event.event_id),
  ).length;
  const nextUp = [...day.schedule]
    .filter((item) => new Date(item.end_time).getTime() > Date.now())
    .sort((a, b) => a.start_time.localeCompare(b.start_time))[0];

  function toneFor(id: string) {
    if (day.isEmptyDay) return 'plain';
    return buildingTone(atBuilding(id), reachableOnly);
  }

  return (
    <SafeAreaView style={styles.screen}>
      {creating ? (
        <CreateEventScreen
          onClose={() => setCreating(false)}
          onViewMap={() => {
            setCreating(false);
            setTab('map');
          }}
        />
      ) : tab === 'day' ? (
        <MyDayScreen onBrowse={() => setTab('map')} />
      ) : tab === 'profile' ? (
        <ProfileScreen onFilters={() => setFiltersOpen(true)} />
      ) : searching ? (
        <SearchScreen
          onCancel={() => setSearching(false)}
          onOpenEvent={(id) => {
            setSearching(false);
            setEventId(id);
          }}
        />
      ) : eventId ? (
        <EventDetail
          eventId={eventId}
          added={day.schedule.some((item) => item.source === 'daymap' && String(item.id) === eventId)}
          onAdd={addToDay}
          onBack={() => setEventId(null)}
          onViewDay={() => {
            setEventId(null);
            setTab('day');
          }}
        />
      ) : (
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>Map</Text>
            <Pressable onPress={() => setSearching(true)} style={styles.search}>
              <Ionicons name="search" size={20} color={colors.ink}/>
            </Pressable>
            <Pressable
              onPress={() => setCreating(true)}
              style={styles.search}
              accessibilityLabel="Create an event"
            >
              <Text style={styles.searchMark}>＋</Text>
            </Pressable>
          </View>
          <Text style={styles.wordmark}>DAY MAP</Text>
        </View>

        <Pressable accessibilityRole="button" onPress={()=>setSearching(true)} style={{flexDirection:'row',alignItems:'center',gap:10,padding:12,borderWidth:1,borderColor:colors.line,borderRadius:12,backgroundColor:colors.white,marginBottom:12}}><Ionicons name="search" size={20} color={colors.muted}/><Text style={{color:colors.muted}}>Search events, locations, categories</Text></Pressable>
        <Pressable style={styles.freeCard} onPress={() => setFiltersOpen(true)}>
          {day.isEmptyDay ? (
            <>
              <View style={styles.freeCopy}>
                <Text style={styles.freeLabel}>YOUR DAY</Text>
                <Text style={styles.freeTitle}>Nothing planned</Text>
              </View>
              <View style={styles.freeRule} />
              <View style={styles.freeCopy}>
                <Text style={styles.minutes}>{day.events.length}</Text>
                <Text style={styles.freeHint}>events</Text>
                <Text style={styles.freeHint}>on campus today</Text>
              </View>
            </>
          ) : nextUp ? (
            <View style={styles.freeCopy}>
              <Text style={styles.freeLabel}>NEXT UP</Text>
              <Text style={styles.freeTitle}>{nextUp.title}</Text>
              <Text style={styles.freeHint}>
                {campusClock(nextUp.start_time)}
                {nextUp.location ? ` · ${nextUp.location.split('·')[0].trim()}` : ''}
              </Text>
            </View>
          ) : (
            <View style={styles.freeCopy}>
              <Text style={styles.freeLabel}>YOUR DAY</Text>
              <Text style={styles.freeTitle}>Browse more events</Text>
            </View>
          )}
        </Pressable>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {day.isEmptyDay ? null : (
            <Pressable
              onPress={() => setReachableOnly((on) => !on)}
              style={[styles.chip, reachableOnly && styles.chipOn]}
            >
              <Text style={[styles.chipText, reachableOnly && styles.chipTextOn]}>
                {reachableOnly ? '✓  ' : ''}Reachable only
              </Text>
            </Pressable>
          )}
          {mapChips.map((chip) => {
            const on = category === chip;
            return (
              <Pressable
                key={chip}
                onPress={() => setCategory(on ? null : chip)}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{chip}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.meta}>
          <Text style={styles.metaText}>University City</Text>
          <Text style={styles.metaText}>Today · {campusClock(new Date().toISOString())}</Text>
        </View>
        {day.error ? <Text style={styles.hint}>{day.error}</Text> : null}

        <View style={styles.map}>
          <Text style={styles.street}>WALNUT ST</Text>
          <View style={styles.row}>
            <BuildingBlock id="huntsman" tone={toneFor('huntsman')} checked={scheduledBuildings.has('huntsman')} count={atBuilding('huntsman').length} selected={selectedId === 'huntsman'} onPress={setSelectedId} />
            <BuildingBlock id="houston" tone={toneFor('houston')} checked={scheduledBuildings.has('houston')} count={atBuilding('houston').length} selected={selectedId === 'houston'} onPress={setSelectedId} wide />
            <BuildingBlock id="vanpelt" tone={toneFor('vanpelt')} checked={scheduledBuildings.has('vanpelt')} count={atBuilding('vanpelt').length} selected={selectedId === 'vanpelt'} onPress={setSelectedId} />
          </View>
          <Text style={styles.streetRight}>LOCUST WALK</Text>
          <View style={styles.row}>
            <View style={styles.trees}>
              <View style={styles.tree} />
              <View style={[styles.tree, styles.treeSmall]} />
              <View style={styles.tree} />
            </View>
            <BuildingBlock id="towne" tone={toneFor('towne')} checked={scheduledBuildings.has('towne')} count={atBuilding('towne').length} selected={selectedId === 'towne'} onPress={setSelectedId} wide />
            <BuildingBlock id="levine" tone={toneFor('levine')} checked={scheduledBuildings.has('levine')} count={atBuilding('levine').length} selected={selectedId === 'levine'} onPress={setSelectedId} />
          </View>
          <View style={styles.here}>
            <View style={styles.hereDot} />
            <Text style={styles.hereText}>you are here</Text>
          </View>
        </View>

        {day.isEmptyDay ? null : (
          <>
            <View style={styles.legend}>
              <Legend swatch={colors.green} label="fits" />
              <Legend swatch={colors.yellow} label="tight" dashed />
              <Legend swatch={colors.faint} label="won't make it" hollow />
              <Legend swatch={colors.faint} label="walk time unknown" hollow />
            </View>
          </>
        )}

        <View style={styles.summary}>
          <View style={styles.summaryDot} />
          <Text style={styles.summaryText}>
            {day.isEmptyDay ? 'Colors appear once your day has an event' : `${fittingLeft} more events fit around your day`}
          </Text>
        </View>
        {day.isEmptyDay ? <Text style={styles.hint}>Tap a building to see what's on.</Text> : null}
        {others.length > 0 ? (
          <View style={styles.others}>
            <Text style={styles.othersTitle}>Other locations</Text>
            {others.map((event) => (
              <Pressable key={event.event_id} onPress={() => setEventId(String(event.event_id))} style={styles.otherRow}>
                <Text style={styles.otherTitle}>{event.title}</Text>
                <Text style={styles.otherMeta}>{event.location}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {toast ? (
          <View style={styles.toast}>
            <Text style={styles.toastText}>Added to your day</Text>
            <Pressable
              onPress={() => {
                setToast(false);
                setTab('day');
              }}
            >
              <Text style={styles.toastAction}>View day</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
      )}

      <View style={styles.tabs}>
        <Pressable
          style={styles.tab}
          onPress={() => {
            setCreating(false);
            setTab('map');
          }}
        >
          <Ionicons name="map-outline" size={25} color={tab==='map'?colors.orange:colors.muted}/>
          <Text style={[styles.tabLabel, tab !== 'map' && styles.tabIdle]}>Map</Text>
          {tab === 'map' ? <View style={styles.tabMark} /> : null}
        </Pressable>
        <Pressable
          style={styles.tab}
          onPress={() => {
            setCreating(false);
            setEventId(null);
            setSelectedId(null);
            setSearching(false);
            setTab('day');
          }}
        >
          <Ionicons name="calendar-outline" size={25} color={tab==='day'?colors.orange:colors.muted}/>
          <View style={styles.tabLabelRow}>
            <Text style={[styles.tabLabel, tab !== 'day' && styles.tabIdle]}>My day</Text>
            {day.schedule.length > 0 ? (
              <View style={styles.dayBadge}>
                <Text style={styles.dayBadgeText}>{day.schedule.length}</Text>
              </View>
            ) : null}
          </View>
          {tab === 'day' ? <View style={styles.tabMark} /> : null}
        </Pressable>
        <Pressable
          style={styles.tab}
          onPress={() => {
            setCreating(false);
            setEventId(null);
            setSelectedId(null);
            setSearching(false);
            setTab('profile');
          }}
        >
          <Ionicons name="person-circle-outline" size={25} color={tab==='profile'?colors.orange:colors.muted}/>
          <Text style={[styles.tabLabel, tab !== 'profile' && styles.tabIdle]}>Profile</Text>{count>0&&<Text style={{position:"absolute",top:0,right:"25%",backgroundColor:colors.orange,color:colors.white,borderRadius:12,paddingHorizontal:5,fontSize:11}}>{count}</Text>}
          {tab === 'profile' ? <View style={styles.tabMark} /> : null}
        </Pressable>
      </View>
      <BuildingSheet
        building={creating || eventId || searching || tab !== 'map' || filtersOpen ? null : selectedBuilding}
        events={visibleEvents}
        onClose={() => setSelectedId(null)}
        onOpenEvent={setEventId}
        onAdded={() => {
          setSelectedId(null);
          setToast(true);
        }}
      />
      <FiltersSheet
        visible={filtersOpen && !searching && !eventId}
        category={category}
        reachableOnly={reachableOnly}
        startHour={startHour}
        endHour={endHour}
        onCategory={setCategory}
        onHours={(start, end) => {
          setStartHour(start);
          setEndHour(end);
        }}
        onReset={() => {
          setCategory(null);
          setStartHour(0);
          setEndHour(24);
        }}
        onClose={() => setFiltersOpen(false)}
      />
    </SafeAreaView>
  );
}

function BuildingBlock({
  id,
  tone,
  checked,
  count,
  selected,
  onPress,
  wide,
}: {
  id: string;
  tone: Tone;
  checked: boolean;
  count: number;
  selected: boolean;
  onPress: (id: string) => void;
  wide?: boolean;
}) {
  const building = buildings.find((item) => item.id === id);
  const palette = {
    green: { backgroundColor: colors.greenSoft, borderColor: colors.ink, color: colors.ink },
    tight: { backgroundColor: colors.white, borderColor: colors.yellow, color: colors.ink },
    muted: { backgroundColor: colors.cardMuted, borderColor: colors.line, color: colors.faint },
    plain: { backgroundColor: colors.white, borderColor: colors.ink, color: colors.ink },
  }[tone];

  return (
    <Pressable
      onPress={() => onPress(id)}
      style={[
        styles.building,
        wide && styles.buildingWide,
        { backgroundColor: palette.backgroundColor, borderColor: palette.borderColor },
        tone === 'tight' && styles.buildingTight,
        selected && styles.buildingSelected,
      ]}
    >
      <View style={[styles.badge, tone === 'muted' && styles.badgeMuted]}>
        <Text style={[styles.badgeText, tone === 'muted' && styles.badgeTextMuted]}>{count}</Text>
      </View>
      <Text style={[styles.buildingName, { color: palette.color }]}>{checked ? '✓ ' : ''}{building?.name}</Text>
    </Pressable>
  );
}

function Legend({ swatch, label, dashed, hollow }: { swatch: string; label: string; dashed?: boolean; hollow?: boolean }) {
  return (
    <View style={styles.legendItem}>
      <View
        style={[
          styles.legendDot,
          { backgroundColor: hollow ? 'transparent' : swatch, borderColor: swatch },
          dashed && styles.legendDashed,
        ]}
      />
      <Text style={styles.legendLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 20, paddingBottom: 12 },
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 40, color: colors.ink, fontFamily: 'Georgia' },
  search: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchMark: { fontSize: 18, color: colors.ink, marginTop: -2 },
  wordmark: { fontSize: 11, letterSpacing: 1.2, color: colors.muted, marginBottom: 10 },
  freeCard: {
    marginTop: 16,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 18,
    backgroundColor: colors.white,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  freeCopy: { flex: 1 },
  freeLabel: { fontSize: 11, letterSpacing: 0.8, color: colors.muted },
  freeTitle: { marginTop: 2, fontSize: 22, color: colors.ink, fontFamily: 'Georgia' },
  freeRule: { width: 1, alignSelf: 'stretch', backgroundColor: colors.line, marginHorizontal: 12 },
  minutes: { fontSize: 28, color: colors.ink, fontFamily: 'Georgia', backgroundColor: colors.yellowBg },
  freeHint: { color: colors.muted, marginTop: 2 },
  chips: { gap: 8, paddingVertical: 14 },
  chip: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.white,
  },
  chipOn: { backgroundColor: colors.black, borderColor: colors.black },
  chipText: { color: colors.ink, fontSize: 14 },
  chipTextOn: { color: colors.white },
  meta: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  metaText: { color: colors.muted, fontSize: 13 },
  map: {
    backgroundColor: colors.map,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 10,
    minHeight: 280,
  },
  street: { fontSize: 10, letterSpacing: 0.8, color: colors.muted, marginBottom: 6 },
  streetRight: { alignSelf: 'flex-end', fontSize: 10, letterSpacing: 0.8, color: colors.muted, marginVertical: 6 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  trees: { width: 54, justifyContent: 'center', gap: 6, paddingLeft: 6 },
  tree: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#B7CDB4' },
  treeSmall: { width: 12, height: 12, marginLeft: 10 },
  building: {
    flex: 1,
    minHeight: 92,
    borderWidth: 1.5,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  buildingWide: { flex: 1.3 },
  buildingTight: { borderStyle: 'dashed', borderWidth: 2 },
  buildingSelected: { transform: [{ scale: 0.98 }] },
  badge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
    backgroundColor: colors.white,
  },
  badgeMuted: { borderColor: colors.faint, backgroundColor: 'transparent' },
  badgeText: { fontSize: 12, color: colors.ink },
  badgeTextMuted: { color: colors.faint },
  buildingName: { textAlign: 'center', fontSize: 13 },
  here: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, marginLeft: 88 },
  hereDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.orange },
  hereText: { color: colors.orange, fontSize: 13 },
  walkNote: { position: 'absolute', top: 108, left: 128, color: colors.orange, fontSize: 12 },
  legend: { flexDirection: 'row', gap: 14, marginTop: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  legendDashed: { borderStyle: 'dashed' },
  legendLabel: { color: colors.ink, fontSize: 13 },
  summary: {
    marginTop: 14,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  summaryDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.green },
  summaryText: { color: colors.ink, fontSize: 13 },
  hint: { textAlign: 'center', color: colors.muted, marginTop: 8, fontSize: 13 },
  others: { marginTop: 16, gap: 8 },
  othersTitle: { fontSize: 13, letterSpacing: 0.6, color: colors.muted },
  otherRow: { borderWidth: 1.5, borderColor: colors.ink, borderRadius: 14, backgroundColor: colors.white, padding: 12 },
  otherTitle: { fontSize: 16, color: colors.ink, fontFamily: 'Georgia' },
  otherMeta: { marginTop: 2, color: colors.muted },
  toast: {
    marginTop: 14,
    backgroundColor: colors.black,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  toastText: { color: colors.white, fontSize: 15 },
  toastAction: { color: colors.yellow, fontSize: 15 },
  tabs: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.bg,
    paddingTop: 8,
    paddingBottom: 10,
  },
  tab: { flex: 1, alignItems: 'center', gap: 2 },
  tabLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dayBadge: {
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  dayBadgeText: { color: colors.white, fontSize: 10 },
  tabIcon: { fontSize: 16, color: colors.ink },
  tabIdleIcon: { color: colors.faint },
  tabLabel: { fontSize: 12, color: colors.ink },
  tabIdle: { color: colors.muted },
  tabMark: { marginTop: 4, width: 28, height: 3, borderRadius: 2, backgroundColor: colors.orange },
});
