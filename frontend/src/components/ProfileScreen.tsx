import { Ionicons } from '@expo/vector-icons';
import { SocialPanel } from './SocialPanel';
import { useNotifications, cancelDayMapNotifications } from '../notifications';
import { api } from '../api';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Switch, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDay } from '../day';
import { useAuth } from '../auth';
import { useCalendar } from '../calendar';
import { colors } from '../theme';
import { ago, timeRange } from '../time';
import { EventSubmissions } from './EventSubmissions';

const UPCOMING_LIMIT = 3;

export function ProfileScreen({ onFilters }: { onFilters:()=>void }) {
  const { user, signOut } = useAuth();
  const calendar = useCalendar();
  const day = useDay();
  const [settings,setSettings]=useState(false);
  const [section,setSection]=useState<'friends'|'requests'|'messages'|'events'|null>(null);
  const [badges,setBadges]=useState({requests:0,messages:0});
  useEffect(()=>{let live=true;async function poll(){try{const [r,c]=await Promise.all([api<{incoming:boolean;status:string}[]>('/social/relationships'),api<{unread_count:number}[]>('/messages/conversations')]);if(live)setBadges({requests:r.filter(x=>x.incoming&&x.status==='pending').length,messages:c.reduce((n,x)=>n+(x.unread_count||0),0)});}catch{}}void poll();const t=setInterval(poll,3500);return()=>{live=false;clearInterval(t)};},[user?.id]);
  const [privacy,setPrivacy]=useState<boolean|null>(null);const [privacyError,setPrivacyError]=useState('');
  const {prefs,update}=useNotifications();
  const [reminderExpanded,setReminderExpanded]=useState(false);
  useEffect(()=>{if(user)void api<{discoverable:boolean}>(`/users/${user.id}/public-profile`).then(p=>setPrivacy(p.discoverable)).catch(()=>{});},[user?.id]);
  const { status, busy } = calendar;

  useEffect(() => {
    void calendar.refresh().catch(() => undefined);
    // Refresh once when the tab opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const now = Date.now();
  const upcoming = calendar.commitments
    .filter((item) => item.source === 'google' && new Date(item.end_time).getTime() > now)
    .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time))
    .slice(0, UPCOMING_LIMIT);

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <Text style={styles.title}>{settings?'Settings':section?({friends:'Friends',requests:'Friend requests',messages:'Messages',events:'Your events'}[section]):'Profile'}</Text>
        <Text style={styles.wordmark}>DAY MAP</Text>
      </View>

      {!settings&&!section&&<View style={styles.card}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials(user?.name ?? '')}</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.name}>{user?.name}</Text>
          <Text style={styles.muted}>{user?.email}</Text>
        </View>
      </View>}

      {!settings&&!section&&<>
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
              <Text style={styles.body}>
                {status.can_write
                  ? 'Events you add in Day Map are copied to your Google Calendar.'
                  : 'Reconnect to let Day Map add your events to Google Calendar too.'}
              </Text>
              {!status.can_write ? (
                <PrimaryButton
                  label="Reconnect Google Calendar"
                  busy={busy === 'connecting'}
                  disabled={busy != null}
                  onPress={calendar.connect}
                />
              ) : null}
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
                Bring your classes into Day Map so it knows what fits in your day. Events you add in Day Map
                are copied to your Google Calendar too.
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
      </>}

      {(settings||section)&&<Pressable style={{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:12}} onPress={()=>{setSettings(false);setSection(null)}}><Ionicons name="arrow-back" size={22} color={colors.ink}/><Text>Back to profile</Text></Pressable>}
      {settings?<>
      <Text style={styles.section}>PRIVACY</Text>
      <View style={styles.card}><Text style={styles.flex}>Public profile</Text><Switch disabled={privacy===null} value={!!privacy} onValueChange={v=>void api<{discoverable:boolean}>('/users/me/privacy',{method:'PATCH',body:{discoverable:v}}).then(p=>setPrivacy(p.discoverable)).catch(e=>setPrivacyError(String(e)))}/></View>
      {privacyError?<Text style={styles.error}>{privacyError}</Text>:null}
      <View style={styles.card}><Text style={styles.flex}>Use live location for walking estimates</Text><Switch value={day.locationEnabled} onValueChange={day.setLocationEnabled}/></View>
      <Text style={styles.section}>NOTIFICATIONS</Text>
      <View style={styles.notificationGroup}>
        <View style={styles.notificationItem}>
          <View style={styles.notificationRow}><Ionicons name="notifications-outline" size={22} color={colors.ink}/><View style={styles.flex}><Text style={styles.notificationLabel}>Allow notifications</Text><Text style={styles.notificationDescription}>Manage all Day Map alerts</Text></View><Switch accessibilityLabel="Allow notifications" value={prefs.enabled} trackColor={{false:colors.line,true:'#ECA58D'}} thumbColor={prefs.enabled?colors.orange:colors.white} onValueChange={v=>{update({enabled:v});setReminderExpanded(false)}}/></View>
        </View>
        <View style={[styles.notificationItem,styles.notificationDivider,!prefs.enabled&&{opacity:0.45}]}>
          {([['events','Upcoming events','calendar-outline'],['walking','Time to leave','walk-outline'],['conflicts','Schedule conflicts','warning-outline'],['messages','New messages','chatbubble-outline'],['friends','Friend requests','person-add-outline']] as const).map(([k,label,icon],i)=><View key={k}>
            {(i===0||i===3)&&<Text style={[styles.notificationDescription,{marginBottom:6,marginTop:i===3?12:0}]}>{i===0?'REMINDERS':'SOCIAL'}</Text>}
            <View style={[styles.notificationRow,{minHeight:44}]}><Ionicons name={icon} size={19} color={colors.muted}/><Text style={[styles.notificationLabel,styles.flex]}>{label}</Text><Switch accessibilityLabel={label} disabled={!prefs.enabled} value={prefs[k]} trackColor={{false:colors.line,true:'#ECA58D'}} thumbColor={prefs[k]?colors.orange:colors.white} onValueChange={v=>{update({[k]:v});if(k==='events')setReminderExpanded(false)}}/></View>
            {k==='events'&&<><Pressable disabled={!prefs.enabled||!prefs.events} accessibilityRole="button" accessibilityState={{expanded:reminderExpanded,disabled:!prefs.enabled||!prefs.events}} onPress={()=>setReminderExpanded(v=>!v)} style={[styles.reminderRow,{marginTop:2,marginBottom:6,padding:9},!prefs.events&&{opacity:0.45}]}><Text style={styles.notificationLabel}>Reminder time</Text><View style={{flexDirection:'row',alignItems:'center',gap:6}}><Text style={{color:colors.orange,fontWeight:'600'}}>{prefs.minutes} minutes</Text><Ionicons name={reminderExpanded?'chevron-up':'chevron-down'} size={16} color={colors.orange}/></View></Pressable>{reminderExpanded&&prefs.enabled&&prefs.events&&<View style={styles.reminderOptions}>{[5,10,15,30,60].map(n=><Pressable accessibilityRole="radio" accessibilityState={{checked:prefs.minutes===n}} key={n} style={styles.reminderOption} onPress={()=>{update({minutes:n});setReminderExpanded(false)}}><Text style={{color:colors.ink}}>{n} minutes</Text>{prefs.minutes===n&&<Ionicons name="checkmark" size={20} color={colors.orange}/>}</Pressable>)}</View>}</>}
          </View>)}
        </View>
      </View>
      <Text style={styles.section}>EVENT PREFERENCES</Text><Pressable style={styles.card} onPress={onFilters}><Text style={styles.cardTitle}>Event filters ›</Text></Pressable>

      </>:section==='events'?<EventSubmissions/>:section?<SocialPanel key={section} section={section}/>:<View style={{marginTop:18,backgroundColor:colors.white,borderRadius:16,paddingHorizontal:16}}>
      {([{key:'friends',label:'Friends',icon:'people-outline',count:0},{key:'requests',label:'Friend requests',icon:'person-add-outline',count:badges.requests},{key:'messages',label:'Messages',icon:'chatbubble-outline',count:badges.messages},{key:'events',label:'Your events',icon:'calendar-outline',count:0},{key:'settings',label:'Settings',icon:'settings-outline',count:0}] as const).map(item=><Pressable key={item.key} onPress={()=>item.key==='settings'?setSettings(true):setSection(item.key)} style={{flexDirection:'row',alignItems:'center',gap:14,paddingVertical:17,borderBottomWidth:item.key==='settings'?0:1,borderColor:colors.line}}><Ionicons name={item.icon} size={23} color={colors.ink}/><Text style={{flex:1,fontSize:16,color:colors.ink}}>{item.label}</Text>{item.count>0&&<Text style={{backgroundColor:colors.orange,color:colors.white,borderRadius:12,paddingHorizontal:7,paddingVertical:2}}>{item.count}</Text>}<Ionicons name="chevron-forward" size={18} color={colors.muted}/></Pressable>)}
      </View>}

      {!section&&!settings&&<Pressable onPress={()=>void cancelDayMapNotifications().catch(()=>{}).then(signOut)} style={styles.signOut}>
        <Text style={styles.signOutText}>Sign out</Text>
      </Pressable>}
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
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  flex: { flex: 1, minWidth: 0 },
  notificationGroup: { backgroundColor: colors.white, borderRadius: 16, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  notificationItem: { padding: 16 },
  notificationDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  notificationRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  notificationLabel: { color: colors.ink, fontSize: 15, fontWeight: '500' },
  notificationDescription: { color: colors.muted, fontSize: 13, marginTop: 4 },
  reminderRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, backgroundColor: colors.bg, borderRadius: 10, padding: 12, marginTop: 12 },
  reminderOptions: { marginTop: 4, backgroundColor: colors.bg, borderRadius: 10, paddingHorizontal: 12 },
  reminderOption: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 },
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 },
  title: { fontSize: 40, color: colors.ink, fontFamily: 'Georgia' },
  wordmark: { fontSize: 11, letterSpacing: 1.2, color: colors.muted, marginBottom: 10 },
  section: { marginTop: 22, marginBottom: 8, letterSpacing: 0.6, fontSize: 12, color: colors.muted },
  card: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.line,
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
