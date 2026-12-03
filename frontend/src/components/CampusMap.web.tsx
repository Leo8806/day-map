import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { CampusBuilding, DiscoveryEvent, ScheduleItem } from '../api';
import { buildings, campusBuildingId } from '../data';
import { useDay } from '../day';
import { colors } from '../theme';

type Tone = 'green' | 'tight' | 'muted' | 'plain';

export type CampusMapProps = {
  events: DiscoveryEvent[];
  catalog: DiscoveryEvent[];
  schedule: ScheduleItem[];
  buildings: CampusBuilding[];
  isEmptyDay: boolean;
  reachableOnly: boolean;
  fittingLeft: number;
  selectedId: string | null;
  onSelectBuilding: (id: string, name: string) => void;
  onOpenEvent: (id: string) => void;
  onAdded: () => void;
};

function buildingTone(events: DiscoveryEvent[], reachableOnly: boolean): Tone {
  const shown = reachableOnly ? events.filter((event) => event.feasibility === 'fits' || event.feasibility === 'tight') : events;
  if (shown.length === 0) return 'muted';
  if (shown.some((event) => event.feasibility === 'fits')) return 'green';
  if (shown.some((event) => event.feasibility === 'tight')) return 'tight';
  return 'plain';
}

/** The hand-drawn campus map. Web keeps this because react-native-maps does not run there. */
function namedBuilding(location: string) {
  const known = ['Huntsman Hall', 'Houston Hall', 'Towne Building', 'Van Pelt Library', 'Levine Hall'];
  return known.find((name) => location.toLowerCase().includes(name.toLowerCase())) ?? null;
}

export function CampusMap({
  events,
  catalog,
  schedule,
  buildings: campusPlaces,
  isEmptyDay,
  reachableOnly,
  fittingLeft,
  selectedId,
  onSelectBuilding,
}: CampusMapProps) {
  const day = useDay();
  const atBuilding = (id: string) => events.filter((event) => (campusBuildingId(event.building) === id || event.building === id));
  function toneFor(id: string) {
    if (isEmptyDay) return 'plain' as const;
    return buildingTone(atBuilding(id), reachableOnly);
  }
  const scheduledBuildings = new Set(
    schedule
      .map((item) => {
        const match = catalog.find((event) => item.source === 'daymap' && event.event_id === item.id);
        return campusBuildingId(match?.building) ?? campusBuildingId(namedBuilding(item.location));
      })
      .filter((id): id is string => id != null),
  );

  return (
    <View>
      <View style={styles.map}>
        <Text style={styles.street}>WALNUT ST</Text>
        <View style={styles.row}>
          <BuildingBlock id="huntsman" tone={toneFor('huntsman')} checked={scheduledBuildings.has('huntsman')} count={atBuilding('huntsman').length} selected={selectedId === 'huntsman'} onPress={onSelectBuilding} />
          <BuildingBlock id="houston" tone={toneFor('houston')} checked={scheduledBuildings.has('houston')} count={atBuilding('houston').length} selected={selectedId === 'houston'} onPress={onSelectBuilding} wide />
          <BuildingBlock id="vanpelt" tone={toneFor('vanpelt')} checked={scheduledBuildings.has('vanpelt')} count={atBuilding('vanpelt').length} selected={selectedId === 'vanpelt'} onPress={onSelectBuilding} />
        </View>
        <Text style={styles.streetRight}>LOCUST WALK</Text>
        <View style={styles.row}>
          <View style={styles.trees}>
            <View style={styles.tree} />
            <View style={[styles.tree, styles.treeSmall]} />
            <View style={styles.tree} />
          </View>
          <BuildingBlock id="towne" tone={toneFor('towne')} checked={scheduledBuildings.has('towne')} count={atBuilding('towne').length} selected={selectedId === 'towne'} onPress={onSelectBuilding} wide />
          <BuildingBlock id="levine" tone={toneFor('levine')} checked={scheduledBuildings.has('levine')} count={atBuilding('levine').length} selected={selectedId === 'levine'} onPress={onSelectBuilding} />
        </View>
        <Text style={styles.hereText}>{day.userPoint ? "Live location enabled · walking estimates available" : "Campus schematic · not to scale"}</Text>
      </View>
      <View style={{flexDirection:"row",flexWrap:"wrap",gap:8,marginTop:8}}>{campusPlaces.filter(b=>!buildings.some(x=>x.id===campusBuildingId(b.name)) && atBuilding(b.name).length>0).map(b=><View key={b.id} style={{width:"30%",flexGrow:1}}><BuildingBlock id={b.name} tone={toneFor(b.name)} checked={false} count={atBuilding(b.name).length} selected={selectedId===b.name} onPress={onSelectBuilding}/></View>)}</View>
      {isEmptyDay ? null : (
        <View style={styles.legend}>
          <Legend swatch={colors.green} label="fits" />
          <Legend swatch={colors.yellow} label="tight" dashed />
          <Legend swatch={colors.faint} label="won't make it" hollow />
          <Legend swatch={colors.faint} label="walk time unknown" hollow />
        </View>
      )}
      <View style={styles.summary}>
        <View style={styles.summaryDot} />
        <Text style={styles.summaryText}>
          {isEmptyDay ? 'Colors appear once your day has an event' : `${fittingLeft} more events fit around your day`}
        </Text>
      </View>
      {isEmptyDay ? <Text style={styles.hint}>Tap a building to see what's on.</Text> : null}
    </View>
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
  onPress: (id: string, name: string) => void;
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
      onPress={() => onPress(id, building?.name ?? id)}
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
      <Text style={[styles.buildingName, { color: palette.color }]}>{checked ? '✓ ' : ''}{building?.name ?? id}</Text>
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
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 14 },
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
});
