import { RepeatFields, noRepeat, type Repeat } from './RepeatFields';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Modal, TextInput, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, type ScheduleItem, type TravelLeg } from '../api';
import { campusParts, parseClock, campusDateLabel, upcomingCampusDates, campusWallClockStamp } from '../time';
import { useDay } from '../day';
import { colors } from '../theme';
import { campusClock, campusRange, campusWeekday } from '../time';
import { FixConflictSheet } from './FixConflictSheet';

const steps = [
  'Tap a building and add the first event you want to join.',
  'The map colors in to show what else fits around it.',
  'If two events are too close to walk between, Fix it offers a swap.',
];

export function MyDayScreen({ onBrowse }: { onBrowse: () => void }) {
  const day = useDay();
  const [adding,setAdding]=useState(false);
  const [editing,setEditing]=useState<number|null>(null);
  const [repeat,setRepeat]=useState<Repeat>(noRepeat);
  const [title,setTitle]=useState(''); const [place,setPlace]=useState('');
  const p=campusParts(new Date());
  const [date,setDate]=useState(`${p.year}-${p.month}-${p.day}`);
  const [start,setStart]=useState('2:00 PM'); const [end,setEnd]=useState('3:00 PM');
  const dates=upcomingCampusDates(7); const dateKey=(d:typeof dates[number])=>`${d.year}-${String(d.month).padStart(2,'0')}-${String(d.day).padStart(2,'0')}`;
  const [error,setError]=useState(''); const [saving,setSaving]=useState(false);
  async function save(){
    setSaving(true);setError('');
    try {
      const st=parseClock(start), en=parseClock(end), chosen=/^\d{4}-\d{2}-\d{2}$/.test(date)?{year:+date.slice(0,4),month:+date.slice(5,7),day:+date.slice(8,10)}:null;
      if(!title.trim()||!chosen||st===null||en===null)throw new Error('Enter a title and valid times.');
      const a=new Date(campusWallClockStamp(chosen,st)), b=new Date(campusWallClockStamp(chosen,en));
      if(!(b>a))throw new Error('End must be after start.');
      await api(editing===null?'/calendar/commitments':`/calendar/commitments/${editing}`,{method:editing===null?'POST':'PUT',body:{...(editing===null?repeat:noRepeat),title:title.trim(),location:place.trim(),start_time:a.toISOString(),end_time:b.toISOString()}});
      await day.refresh();setAdding(false);setTitle('');setPlace('');
    }catch(e){setError(String(e));}finally{setSaving(false);}
  }
  const [fixingId, setFixingId] = useState<number | null>(null);
  const [settled, setSettled] = useState(false);
  const [kept,setKept]=useState<string[]>([]);
  const signature=JSON.stringify(day.schedule.map(i=>[i.source,i.id,i.start_time,i.end_time]));
  const conflicts = day.schedule.filter(isConflict);
  const actionable=conflicts.filter(i=>i.source==='daymap'&&!kept.includes(signature+':'+i.id));
  const fixing = day.schedule.find((item) => item.source === 'daymap' && item.id === fixingId) ?? null;

  useEffect(() => {
    if (conflicts.length > 0) setSettled(false);
  }, [conflicts.length]);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.title}>My day</Text>
          <Pressable accessibilityLabel="Add personal commitment" onPress={()=>{setError('');setEditing(null);setRepeat(noRepeat);setTitle('');setPlace('');setDate(dateKey(dates[0]));setStart('2:00 PM');setEnd('3:00 PM');setAdding(true)}} style={{backgroundColor:colors.orange,borderRadius:22,width:44,height:44,alignItems:'center',justifyContent:'center'}}><Ionicons name="add" size={28} color={colors.white}/></Pressable>
        </View>
        <Modal visible={adding} transparent animationType="fade" onRequestClose={()=>setAdding(false)}>
          <View style={{flex:1,backgroundColor:'#0006',justifyContent:'center',padding:20}}><ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0}} contentContainerStyle={{alignItems:'center'}}><View style={{width:'100%',maxWidth:440,padding:20,gap:14,backgroundColor:colors.white,borderRadius:20}}>
          <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}><Text style={styles.cardTitle}>{editing===null?"Add to My Day":"Edit commitment"}</Text><Pressable accessibilityLabel="Close" onPress={()=>setAdding(false)}><Ionicons name="close" size={24} color={colors.ink}/></Pressable></View>
          <TextInput accessibilityLabel="Event title" placeholder="Event title" value={title} onChangeText={setTitle} style={commitInput}/>
          <TextInput accessibilityLabel="Location" placeholder="Location (optional)" value={place} onChangeText={setPlace} style={commitInput}/>
          <Text style={styles.note}>Day · {date}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{dates.map((d,i)=><Pressable key={dateKey(d)} onPress={()=>setDate(dateKey(d))} style={{padding:9,borderRadius:16,backgroundColor:date===dateKey(d)?colors.orange:colors.bg}}><Text style={{color:date===dateKey(d)?colors.white:colors.ink}}>{campusDateLabel(d,i)}</Text></Pressable>)}</View>
          <View style={{flexDirection:'row',gap:12}}>{([{label:'Starts',value:start,set:setStart},{label:'Ends',value:end,set:setEnd}]).map(f=><View key={f.label} style={{flex:1,gap:5}}><Text style={styles.note}>{f.label}</Text><TextInput accessibilityLabel={f.label} value={f.value} onChangeText={f.set} placeholder="2:00 PM" style={commitInput}/></View>)}</View>
          {editing===null&&<RepeatFields value={repeat} onChange={setRepeat}/>}
          {error?<Text style={{color:colors.danger}}>{error}</Text>:null}
          <Pressable disabled={saving} onPress={()=>void save()} style={styles.browse}><Text style={styles.browseText}>{saving?'Saving…':editing===null?'Add to schedule':'Save changes'}</Text></Pressable>
          </View></ScrollView></View>
        </Modal>{!adding&&error?<Text style={{color:colors.danger}}>{error}</Text>:null}
        <View style={styles.subhead}>
          <Text style={styles.date}>Today · {campusWeekday()}</Text>
          <View style={styles.countPill}>
            <Text style={styles.countText}>
              {day.schedule.length} {day.schedule.length === 1 ? 'event' : 'events'}
            </Text>
          </View>
        </View>

        {day.schedule.length === 0 ? (
          <>
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>Nothing on your day yet</Text>
              <Text style={styles.emptyBody}>Add an event from the map and Day Map will check the walk from there.</Text>
              <Pressable onPress={onBrowse} style={styles.browse}>
                <Text style={styles.browseText}>Browse the map</Text>
              </Pressable>
            </View>
            <Text style={styles.section}>HOW IT WORKS</Text>
            {steps.map((step, index) => (
              <View key={step} style={styles.step}>
                <Text style={styles.stepIndex}>{index + 1}</Text>
                <Text style={styles.stepText}>{step}</Text>
              </View>
            ))}
          </>
        ) : (
          day.schedule.map((item, index) => (
            <View key={`${item.source}-${item.id}`}>
              {index > 0 ? <WalkLine leg={item.travel_from_previous} /> : null}
              <DayCard
                item={item}
                previous={index > 0 ? day.schedule[index - 1] : null}
                onEdit={item.source==='manual'?()=>{const d=campusParts(new Date(item.start_time));setEditing(item.id);setTitle(item.title);setPlace(item.location);setDate(`${d.year}-${d.month}-${d.day}`);setStart(campusClock(item.start_time));setEnd(campusClock(item.end_time));setError('');setAdding(true)}:undefined}
                onRemove={item.source === 'daymap' ? () => void day.remove(item.id) : item.source === 'manual' ? () => void api(`/calendar/commitments/${item.id}`,{method:'DELETE'}).then(day.refresh).catch(e=>setError(String(e))) : undefined}
              />
            </View>
          ))
        )}

        {day.schedule.length === 1 ? (
          <>
            <Pressable onPress={onBrowse} style={styles.slot}>
              <Text style={styles.slotText}>+  Add another event</Text>
            </Pressable>
            <Text style={styles.note}>Once there are two, we'll show the walk between them here.</Text>
          </>
        ) : null}
      </ScrollView>

      {conflicts.length > 0 ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{conflictSummary(conflicts)}{actionable.length===0 ? " · Kept as scheduled" : ""}</Text>
          {actionable.length > 0 ? (
            <Pressable
              style={styles.fix}
              onPress={() => setFixingId(actionable[0]?.id ?? null)}
            >
              <Text style={styles.fixText}>Fix it →</Text>
            </Pressable>
          ) : null}
        </View>
      ) : settled ? (
        <View style={styles.resolved}>
          <Text style={styles.resolvedText}>✓  Everything in your day fits.</Text>
        </View>
      ) : null}

      <FixConflictSheet
        visible={fixing != null}
        eventId={fixing?.id ?? null}
        eventTitle={fixing?.title ?? ''}
        onClose={() => setFixingId(null)}
        onKeep={()=>{if(fixingId!=null)setKept(old=>[...old,signature+':'+fixingId]);setFixingId(null);}}
        onSwapped={() => {
          setFixingId(null);
          setSettled(true);
        }}
      />
    </View>
  );
}

function isConflict(item: ScheduleItem) {
  const spare = item.travel_from_previous?.spare_minutes;
  const warned = item.conflicts.warnings.some((warning) => warning.type === 'time_overlap' || warning.type === 'travel');
  return warned || (spare != null && spare < 0);
}

function conflictSummary(conflicts: ScheduleItem[]) {
  const late = conflicts.find((item) => (item.travel_from_previous?.spare_minutes ?? 0) < 0);
  const count = `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} on your day`;
  if (!late || late.travel_from_previous?.spare_minutes == null) return count;
  const minutes = Math.abs(Math.round(late.travel_from_previous.spare_minutes));
  return `${count} · You'd be ${minutes} min late to ${late.title}`;
}

function WalkLine({ leg }: { leg: TravelLeg | null }) {
  const label = walkLabel(leg);
  return (
    <Text style={[styles.walk, label.tone === 'good' && styles.walkGood, label.tone === 'bad' && styles.walkBad, label.tone === 'unknown' && styles.walkUnknown]}>
      {label.text}
    </Text>
  );
}

function walkLabel(leg: TravelLeg | null) {
  if (!leg || leg.minutes == null) return { text: 'walk time unknown', tone: 'unknown' as const };
  if (leg.spare_minutes != null && leg.spare_minutes < 0) {
    return {
      text: `${leg.minutes} min walk · ${Math.abs(Math.round(leg.spare_minutes))} min short`,
      tone: 'bad' as const,
    };
  }
  if (leg.spare_minutes != null && leg.spare_minutes < 2) {
    return { text: `${leg.minutes} min walk · tight`, tone: 'tight' as const };
  }
  return { text: `${leg.minutes} min walk · fits`, tone: 'good' as const };
}

function DayCard({
  item,
  previous,
  onRemove,
  onEdit,
}: {
  item: ScheduleItem;
  previous: ScheduleItem | null;
  onRemove?: () => void;
  onEdit?: () => void;
}) {
  const overlap = item.conflicts.warnings.find((warning) => warning.type === 'time_overlap');
  const spare = item.travel_from_previous?.spare_minutes;
  const late = spare != null && spare < 0 && item.travel_from_previous?.minutes != null && previous;
  const arrive = late
    ? campusClock(new Date(new Date(previous.end_time).getTime() + item.travel_from_previous!.minutes! * 60000).toISOString())
    : null;

  return (
    <View style={styles.row}>
      <View style={styles.rail}>
        <View style={[styles.dot, (late || overlap) && styles.dotConflict]} />
      </View>
      <View style={[styles.card, (late || overlap) && styles.cardConflict]}>
        <Text style={styles.time}>{campusRange(item.start_time, item.end_time)}</Text>
        <Text style={[styles.cardTitle, (late || overlap) && styles.cardTitleConflict]}>{item.title}</Text>
        {item.location ? <Text style={styles.place}>{item.location}</Text> : null}
        {item.source === 'google' ? <Text style={styles.calendar}>▦  from Google Calendar</Text> : null}
        {overlap?.with && overlap.minutes != null ? (
          <Text style={styles.conflictNote}>Overlaps {overlap.with} by {Math.round(overlap.minutes)} min</Text>
        ) : null}
        {arrive ? <Text style={styles.conflictNote}>Won't make it — you'd arrive at {arrive}</Text> : null}
        {onEdit ? <Pressable onPress={onEdit}><Text style={{color:colors.orange,fontWeight:"600"}}>Edit</Text></Pressable>:null}
        {onRemove ? (
          <Pressable onPress={onRemove}>
            <Text style={styles.remove}>Remove</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 16 },
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 },
  title: { fontSize: 40, color: colors.ink, fontFamily: 'Georgia' },
  wordmark: { fontSize: 11, letterSpacing: 1.2, color: colors.muted, marginBottom: 10 },
  subhead: { marginTop: 16, marginBottom: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  date: { color: colors.ink, fontSize: 15 },
  countPill: { borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: colors.white },
  countText: { color: colors.muted, fontSize: 13 },
  empty: { borderWidth: 1.5, borderColor: colors.ink, borderRadius: 16, backgroundColor: colors.white, padding: 16 },
  emptyTitle: { fontSize: 22, color: colors.ink, fontFamily: 'Georgia' },
  emptyBody: { marginTop: 6, color: colors.muted, lineHeight: 20 },
  browse: { marginTop: 14, backgroundColor: colors.orange, borderRadius: 14, borderWidth: 1.5, borderColor: colors.ink, paddingVertical: 12, alignItems: 'center' },
  browseText: { color: colors.white, fontSize: 16 },
  section: { marginTop: 22, marginBottom: 8, letterSpacing: 0.6, fontSize: 12, color: colors.muted },
  step: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  stepIndex: { width: 22, color: colors.ink, fontSize: 16 },
  stepText: { flex: 1, color: colors.ink, lineHeight: 20 },
  slot: { marginTop: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.ink, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  slotText: { color: colors.ink, fontSize: 16 },
  note: { marginTop: 8, color: colors.muted, fontSize: 13 },
  row: { flexDirection: 'row', gap: 10 },
  rail: { width: 16, alignItems: 'center', paddingTop: 16 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: colors.ink, backgroundColor: colors.bg },
  dotConflict: { backgroundColor: colors.orange, borderColor: colors.orange },
  card: { flex: 1, borderWidth: 1.5, borderColor: colors.ink, borderRadius: 14, backgroundColor: colors.white, padding: 12, marginBottom: 4 },
  cardConflict: { backgroundColor: colors.cardMuted, borderColor: colors.line },
  time: { color: colors.muted, fontSize: 13 },
  cardTitle: { marginTop: 2, fontSize: 18, color: colors.ink, fontFamily: 'Georgia' },
  cardTitleConflict: { color: colors.muted },
  place: { marginTop: 2, color: colors.muted },
  calendar: { marginTop: 8, color: colors.muted, fontSize: 13 },
  conflictNote: { marginTop: 8, color: colors.danger, fontSize: 14 },
  remove: { marginTop: 8, color: colors.ink, textDecorationLine: 'underline' },
  walk: { marginLeft: 26, marginBottom: 8, fontSize: 14, fontStyle: 'italic' },
  walkGood: { color: colors.green },
  walkBad: { color: colors.danger, textDecorationLine: 'underline', textDecorationStyle: 'dashed' },
  walkUnknown: { color: colors.muted },
  banner: {
    marginHorizontal: 20,
    marginBottom: 8,
    backgroundColor: colors.dangerBg,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bannerText: { color: colors.ink, flex: 1 },
  fix: { backgroundColor: colors.black, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 },
  fixText: { color: colors.white },
  resolved: { alignSelf: 'center', marginBottom: 10, backgroundColor: colors.greenBg, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 },
  resolvedText: { color: colors.green },
});

const commitInput={borderWidth:1,borderColor:colors.line,borderRadius:10,padding:12,color:colors.ink};
