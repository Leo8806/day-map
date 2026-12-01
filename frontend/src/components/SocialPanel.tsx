import { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, Switch, StyleSheet, Modal, ScrollView, Image, SafeAreaView } from 'react-native';
import { api } from '../api';
import { useAuth } from '../auth';
import { colors } from '../theme';

type Person = {id:number; name:string; discoverable?:boolean; bio?:string; major?:string; avatar_url?:string};
type Relation = {id:number; status:string; incoming:boolean; person:Person};
type Conversation = {id:number; other_user_id:number};
type Message = {id:number; sender_id:number; text:string; created_at?:string};
type Attendance = {going:boolean; visible:boolean; networking:boolean};
function Avatar({person}:{person?:Person}) {return person?.avatar_url ? <Image source={{uri:person.avatar_url}} style={styles.avatar}/> : <View style={styles.avatar}><Text style={{color:colors.green,fontSize:18}}>●</Text></View>;}
function Action({label,run,disabled=false}:{label:string;run:()=>void;disabled?:boolean}) {
  return <Pressable disabled={disabled} onPress={run} style={[styles.button, /Decline|Remove|Cancel/.test(label) && styles.red,disabled && {opacity:.5}]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
}
export function SocialPanel({eventId}:{eventId?:number}) {
  const {user}=useAuth();
  const [profile,setProfile]=useState<Person|null>(null);
  const [people,setPeople]=useState<Person[]>([]);
  const [relations,setRelations]=useState<Relation[]>([]);
  const [conversations,setConversations]=useState<Conversation[]>([]);
  const [selected,setSelected]=useState<Person|null>(null);
  const [chat,setChat]=useState<Conversation|null>(null);
  const [messages,setMessages]=useState<Message[]>([]);
  const [searched,setSearched]=useState(false); const [query,setQuery]=useState(''); const [draft,setDraft]=useState('');
  const [attendance,setAttendance]=useState<Attendance>({going:false,visible:false,networking:false});
  const [count,setCount]=useState(0); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  async function refresh(){
    if(!user)return;
    const [p,r,c]=await Promise.all([api<Person>(`/users/${user.id}/public-profile`),api<Relation[]>('/social/relationships'),api<Conversation[]>('/messages/conversations')]);
    setProfile(p);setRelations(r);setConversations(c);
    if(eventId!==undefined){
      const [a,b]=await Promise.all([api<Attendance>(`/events/${eventId}/my-rsvp`),api<{going_count:number;visible_attendees:Person[]}>(`/events/${eventId}/attendees`)]);
      setAttendance(a);setCount(b.going_count);setPeople(b.visible_attendees.filter(x=>x.id!==user.id));
    }
  }
  async function run(fn:()=>Promise<unknown>){setBusy(true);setError('');try{await fn();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}}
  useEffect(()=>{void run(refresh);},[user?.id,eventId]);
  async function search(){setPeople([]);setSearched(false);if(!query.trim())return;setPeople(await api<Person[]>('/social/people?q='+encodeURIComponent(query.trim())));setSearched(true);}
  useEffect(()=>{if(!chat)return;let active=true;const timer=setInterval(()=>{api<Message[]>(`/messages/conversations/${chat.id}`).then(rows=>{if(active)setMessages(rows)}).catch(()=>{});},2500);return()=>{active=false;clearInterval(timer)};},[chat?.id]);
  async function openChat(c:Conversation){setMessages(await api<Message[]>(`/messages/conversations/${c.id}`));setChat(c);}
  async function rsvp(visible:boolean,networking=false){await api(`/events/${eventId}/rsvp`,{method:'PUT',body:{visible,networking}});await refresh();}
  function personRow(p:Person){const r=relations.find(x=>x.person.id===p.id);return <View key={p.id} style={styles.row}>
    <Avatar person={p}/><Text style={styles.name} onPress={()=>void run(async()=>setSelected(await api<Person>(`/users/${p.id}/public-profile`)))}>{p.name}</Text>
    {r?.status==='accepted'?<Action label="Remove friend" disabled={busy} run={()=>void run(async()=>{await api(`/friends/${p.id}`,{method:'DELETE'});await refresh();})}/>:r?.incoming?<Action label="Accept" disabled={busy} run={()=>void run(async()=>{await api(`/friends/requests/${r.id}/accept`,{method:'POST'});await refresh();})}/>:r?<Action label="Cancel request" disabled={busy} run={()=>void run(async()=>{await api(`/friends/${p.id}`,{method:'DELETE'});await refresh();})}/>:<Action label="Add friend" disabled={busy} run={()=>void run(async()=>{await api(`/friends/requests/${p.id}`,{method:'POST'});await refresh();})}/>}
    {r?.incoming&&r.status==='pending'&&<Action label="Decline" disabled={busy} run={()=>void run(async()=>{await api(`/friends/requests/${r.id}/decline`,{method:'POST'});await refresh();})}/>}
    {(p.discoverable||r?.status==='accepted')&&<Action label="Message" disabled={busy} run={()=>void run(async()=>{await openChat(await api<Conversation>('/messages/conversations',{method:'POST',body:{recipient_id:p.id}}));await refresh();})}/>}
  </View>}
  return <View style={styles.panel}>
    <Text style={styles.title}>{eventId===undefined?'Privacy & social':`Attendees (${count})`}</Text>
    {eventId===undefined?<><View style={styles.row}><Text style={styles.name}>{profile?.discoverable?'Public profile':'Private profile'}</Text><Switch disabled={busy||!profile} value={!!profile?.discoverable} onValueChange={v=>void run(async()=>{setProfile(await api<Person>('/users/me/privacy',{method:'PATCH',body:{discoverable:v}}));await refresh();})}/></View><Text style={styles.note}>Public profiles can be found and messaged by other students. Private profiles are accessible to friends only.</Text>
    <Text style={styles.title}>Friend requests</Text>{relations.filter(r=>r.status==='pending').map(r=>personRow(r.person))}
    <Text style={styles.title}>Your friends</Text>{relations.filter(r=>r.status==='accepted').map(r=>personRow(r.person))}
    <View style={styles.row}><TextInput style={[styles.input,{flex:1}]} value={query} onChangeText={v=>{setQuery(v);setPeople([]);setSearched(false)}} onSubmitEditing={()=>void run(search)} placeholder="Search public profiles"/><Action label="Search" disabled={busy} run={()=>void run(search)}/></View>{searched&&people.filter(p=>!relations.some(r=>r.person.id===p.id&&r.status==='accepted')).length===0&&<Text style={styles.note}>No accounts found.</Text>}</>:<>
    <Action label={attendance.going?'Cancel RSVP':'RSVP'} disabled={busy} run={()=>void run(async()=>{if(attendance.going){await api(`/events/${eventId}/rsvp`,{method:'DELETE'});await refresh();}else await rsvp(false);})}/>
    {attendance.going&&<><View style={styles.row}><Text style={styles.name}>Show me to attendees</Text><Switch disabled={busy||!profile?.discoverable} value={attendance.visible} onValueChange={v=>void run(()=>rsvp(v,v&&attendance.networking))}/></View><View style={styles.row}><Text style={styles.name}>Open to networking</Text><Switch disabled={busy||!profile?.discoverable||!attendance.visible} value={attendance.networking} onValueChange={v=>void run(()=>rsvp(true,v))}/></View></>}
    </>}
    {people.filter(p=>eventId!==undefined||!relations.some(r=>r.person.id===p.id&&r.status==='accepted')).map(personRow)}
    {selected&&<View><Text style={styles.title}>{selected.name}</Text><Text>{selected.major} {selected.bio}</Text><Action label="Close profile" run={()=>setSelected(null)}/></View>}
    {eventId===undefined&&<><Text style={styles.title}>Messages</Text>{conversations.map(c=><Action key={c.id} label={relations.find(r=>r.person.id===c.other_user_id)?.person.name||people.find(p=>p.id===c.other_user_id)?.name||`Conversation with user ${c.other_user_id}`} disabled={busy} run={()=>void run(()=>openChat(c))}/>)}</>}
    {chat&&<Modal visible animationType="slide" onRequestClose={()=>setChat(null)}><SafeAreaView style={styles.chatPage}><View style={styles.chatHeader}><Action label="‹ Back" run={()=>setChat(null)}/><Avatar person={relations.find(r=>r.person.id===chat.other_user_id)?.person||people.find(p=>p.id===chat.other_user_id)}/><Text style={styles.title}>{relations.find(r=>r.person.id===chat.other_user_id)?.person.name||people.find(p=>p.id===chat.other_user_id)?.name||'Conversation'}</Text></View><ScrollView style={{flex:1}} contentContainerStyle={{padding:16,gap:12}}>{messages.map(m=><View key={m.id} style={{alignItems:m.sender_id===user?.id?'flex-end':'flex-start'}}><View style={[styles.bubble,m.sender_id===user?.id&&styles.mine]}><Text style={{color:m.sender_id===user?.id?colors.white:colors.ink}}>{m.text}</Text></View>{m.created_at&&<Text style={styles.note}>{new Date(m.created_at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</Text>}</View>)}</ScrollView>{error?<Text style={{color:colors.danger,padding:10}}>{error}</Text>:null}<View style={styles.composer}><TextInput style={[styles.input,{flex:1,borderRadius:24}]} value={draft} onChangeText={setDraft} placeholder="Message…" maxLength={2000}/><Action label="➤" disabled={busy||!draft.trim()} run={()=>void run(async()=>{await api(`/messages/conversations/${chat.id}`,{method:'POST',body:{text:draft.trim()}});setDraft('');await openChat(chat);})}/></View></SafeAreaView></Modal>}
    <Action label="Refresh" disabled={busy} run={()=>void run(refresh)}/>{error?<Text style={{color:colors.danger}}>{error}</Text>:null}
  </View>;
}
const styles=StyleSheet.create({avatar:{width:38,height:38,borderRadius:19,backgroundColor:colors.greenBg,alignItems:'center',justifyContent:'center'},red:{backgroundColor:colors.danger},chatPage:{flex:1,backgroundColor:colors.bg},chatHeader:{flexDirection:'row',alignItems:'center',gap:12,padding:16,borderBottomWidth:1,borderColor:colors.line},bubble:{maxWidth:'80%',backgroundColor:colors.cardMuted,padding:12,borderRadius:18},mine:{backgroundColor:colors.orange},composer:{flexDirection:'row',alignItems:'center',gap:8,padding:16,borderTopWidth:1,borderColor:colors.line},panel:{marginVertical:16,padding:14,borderWidth:1.5,borderColor:colors.ink,borderRadius:16,backgroundColor:colors.white,gap:10},title:{fontSize:20,color:colors.ink,fontFamily:'Georgia'},row:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},name:{flex:1,color:colors.ink,fontSize:15},note:{color:colors.muted,lineHeight:20},button:{backgroundColor:colors.green,borderRadius:10,padding:10,alignItems:'center'},buttonText:{color:colors.white},input:{borderWidth:1,borderColor:colors.ink,borderRadius:10,padding:10,color:colors.ink}});
