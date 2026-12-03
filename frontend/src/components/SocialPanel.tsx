import { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, Switch, StyleSheet, Modal, ScrollView, Image, SafeAreaView, Linking } from 'react-native';
import { useDay, isOnSchedule } from '../day';
import { api } from '../api';
import { useAuth } from '../auth';
import { colors } from '../theme';
import { hasTimeOverlap, isOverlapError } from '../scheduling';

type Person = {id:number; name:string; discoverable?:boolean; bio?:string; major?:string; avatar_url?:string; can_message?:boolean};
type Relation = {id:number; status:string; incoming:boolean; person:Person};
type Conversation = {id:number; other_user_id:number; person?:Person; unread_count?:number};
type Message = {id:number; sender_id:number; text:string; created_at?:string};

function Avatar({person}:{person?:Person}) {return person?.avatar_url ? <Image source={{uri:person.avatar_url}} style={styles.avatar}/> : <View style={styles.avatar}><Text style={{color:colors.green,fontSize:18}}>{person?.name?.trim().split(/\s+/).slice(0,2).map(n=>n[0].toUpperCase()).join('') || '?'}</Text></View>;}
function Action({label,run,disabled=false}:{label:string;run:()=>void;disabled?:boolean}) {
  return <Pressable disabled={disabled} onPress={run} style={[styles.button, /Decline|Remove|Cancel/.test(label) && styles.red,disabled && {opacity:.5}]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
}
export function SocialPanel({eventId,added,section='all'}:{eventId?:number;added?:boolean;section?:'all'|'friends'|'messages'|'requests'}) {
  const {user}=useAuth();
  const day=useDay();
  const [sharing,setSharing]=useState(false);
  const [newMessage,setNewMessage]=useState(false);
  const [sharedOverlap,setSharedOverlap]=useState<number|null>(null);
  const [shared,setShared]=useState('');
  
  const [people,setPeople]=useState<Person[]>([]);
  const [relations,setRelations]=useState<Relation[]>([]);
  const [friendsLoaded,setFriendsLoaded]=useState(false);
  const friends=relations.filter(r=>r.status==='accepted');
  const [conversations,setConversations]=useState<Conversation[]>([]);
  const [selected,setSelected]=useState<Person|null>(null);
  const [chat,setChat]=useState<Conversation|null>(null);
  const [messages,setMessages]=useState<Message[]>([]);
  const [searched,setSearched]=useState(false); const [query,setQuery]=useState(''); const [draft,setDraft]=useState('');
  const [registrationUrl,setRegistrationUrl]=useState<string|null>(null);
  const [speaker,setSpeaker]=useState<Person|null>(null);
  const [count,setCount]=useState(0); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  async function refresh(){
    if(!user)return;
    await Promise.all([api<Relation[]>('/social/relationships').then(r=>{setRelations(r);setFriendsLoaded(true);}),api<Conversation[]>('/messages/conversations').then(setConversations)]);
    if(eventId!==undefined){
      const b=await api<{going_count:number;visible_attendees:Person[];speaker:Person|null;registration_url:string|null}>(`/events/${eventId}/attendees`);
      setRegistrationUrl(b.registration_url);setCount(b.going_count);setSpeaker(b.speaker);setPeople(b.visible_attendees.filter(x=>x.id!==user.id));
    }
  }
  async function run(fn:()=>Promise<unknown>){setBusy(true);setError('');try{await fn();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}}
  useEffect(()=>{void run(refresh); const timer=setInterval(()=>void refresh().catch(()=>{}),3500); return ()=>clearInterval(timer);},[user?.id,eventId,added]);
  async function search(){setPeople([]);setSearched(false);if(!query.trim())return;setPeople(await api<Person[]>('/social/people?q='+encodeURIComponent(query.trim())));setSearched(true);}
  useEffect(()=>{if(!chat)return;let active=true;const timer=setInterval(()=>{api<Message[]>(`/messages/conversations/${chat.id}`).then(rows=>{if(active)setMessages(rows)}).catch(()=>{});},2500);return()=>{active=false;clearInterval(timer)};},[chat?.id]);
  async function startMessage(person:Person){
    const existing=conversations.find(c=>c.other_user_id===person.id);
    const conversation=existing||await api<Conversation>('/messages/conversations',{method:'POST',body:{recipient_id:person.id}});
    setDraft('');
    setSharedOverlap(null);
    await openChat(conversation);
    setNewMessage(false);
    await refresh();
  }
  async function addShared(id:number, override:boolean){
    setSharedOverlap(null);
    try { await day.add(id,override); }
    catch(e){ if(isOverlapError(e)) setSharedOverlap(id); throw e; }
  }
  async function openChat(c:Conversation){setMessages(await api<Message[]>(`/messages/conversations/${c.id}`));setChat(c);}

  function personRow(p:Person){const r=relations.find(x=>x.person.id===p.id);return <View key={p.id} style={styles.row}>
    <Avatar person={p}/><Text style={styles.name} onPress={()=>void run(async()=>setSelected(await api<Person>(`/users/${p.id}/public-profile`)))}>{p.name}</Text>
    {r?.status==='accepted'?<Action label="Remove friend" disabled={busy} run={()=>void run(async()=>{await api(`/friends/${p.id}`,{method:'DELETE'});await refresh();})}/>:r?.incoming?<Action label="Accept" disabled={busy} run={()=>void run(async()=>{await api(`/friends/requests/${r.id}/accept`,{method:'POST'});await refresh();})}/>:r?<Action label="Cancel request" disabled={busy} run={()=>void run(async()=>{await api(`/friends/${p.id}`,{method:'DELETE'});await refresh();})}/>:<Action label="Add friend" disabled={busy} run={()=>void run(async()=>{await api(`/friends/requests/${p.id}`,{method:'POST'});await refresh();})}/>}
    {r?.incoming&&r.status==='pending'&&<Action label="Decline" disabled={busy} run={()=>void run(async()=>{await api(`/friends/requests/${r.id}/decline`,{method:'POST'});await refresh();})}/>}
    {(r?.status==='accepted'||p.can_message)&&<Action label="Message" disabled={busy} run={()=>void run(async()=>{await openChat(await api<Conversation>('/messages/conversations',{method:'POST',body:{recipient_id:p.id}}));await refresh();})}/>}
  </View>}
  return <View style={styles.panel}>
    {eventId!==undefined&&<><Action label="Share event with a friend" disabled={busy} run={()=>{setShared('');setSharing(!sharing)}}/>{sharing&&<View style={{gap:8}}>{friends.length===0?<Text style={styles.note}>Add friends to share events.</Text>:friends.map(r=><View key={r.id} style={styles.row}><Avatar person={r.person}/><Text style={styles.name}>{r.person.name}</Text><Action label="Send" disabled={busy} run={()=>void run(async()=>{const c=await api<Conversation>('/messages/conversations',{method:'POST',body:{recipient_id:r.person.id}});await api(`/messages/conversations/${c.id}`,{method:'POST',body:{text:`[daymap-event:${eventId}]`}});setShared(`Sent to ${r.person.name}`);setSharing(false);})}/></View>)}</View>}{shared?<Text style={styles.note}>{shared}</Text>:null}</>}
    {eventId!==undefined&&<Text style={styles.title}>{count} people planning to attend</Text>}
    {eventId===undefined?<>{(section==='all'||section==='requests')&&<><Text style={styles.title}>Friend requests</Text>{relations.filter(r=>r.status==='pending').map(r=>personRow(r.person))}{!relations.some(r=>r.status==='pending')&&<Text style={styles.note}>No pending requests.</Text>}</>}{(section==='all'||section==='friends')&&<>
    <Text style={styles.title}>Your friends{friendsLoaded?` (${friends.length})`:''}</Text>
    {!friendsLoaded?<Text style={styles.note}>Loading friends…</Text>:friends.length===0?<Text style={styles.note}>No friends yet. Search for students below and send a friend request.</Text>:friends.map(r=><View key={r.id} style={{paddingVertical:8,borderBottomWidth:1,borderColor:colors.line}}>{personRow(r.person)}</View>)}
    <Text style={[styles.title,{marginTop:12}]}>Find friends</Text>
    <View style={styles.row}><TextInput style={[styles.input,{flex:1}]} value={query} onChangeText={v=>{setQuery(v);setPeople([]);setSearched(false)}} onSubmitEditing={()=>void run(search)} placeholder="Search public profiles"/><Action label="Search" disabled={busy} run={()=>void run(search)}/></View>{searched&&people.filter(p=>!relations.some(r=>r.person.id===p.id&&r.status==='accepted')).length===0&&<Text style={styles.note}>No accounts found.</Text>}</>}</>:<>
    {registrationUrl && /^https?:\/\//i.test(registrationUrl) && <Action label="RSVP on event website ↗" disabled={busy} run={()=>void run(()=>Linking.openURL(registrationUrl))}/>}
    {registrationUrl && <Text style={styles.note}>Adding to My Day does not register you with the organizer.</Text>}
    </>}
    {eventId!==undefined&&<Text style={styles.title}>Friends attending</Text>}
    {eventId!==undefined&&people.length===0&&<Text style={styles.note}>No visible friends attending yet.</Text>}
    {eventId!==undefined&&speaker&&<View><Text style={styles.title}>Event speaker</Text><View style={styles.row}><Avatar person={speaker}/><Text style={styles.name}>{speaker.name}</Text>{speaker.id===user?.id?<Switch value={!!speaker.can_message} onValueChange={v=>void run(async()=>{await api(`/events/${eventId}/speaker-messaging`,{method:'PATCH',body:{enabled:v}});await refresh();})}/>:speaker.can_message&&<Action label="Message" disabled={busy} run={()=>void run(async()=>{await openChat(await api<Conversation>('/messages/conversations',{method:'POST',body:{recipient_id:speaker.id}}));await refresh();})}/>}</View></View>}
    {(eventId!==undefined||section==='all'||section==='friends')&&people.filter(p=>eventId!==undefined||!relations.some(r=>r.person.id===p.id&&r.status==='accepted')).map(personRow)}
    {selected&&<View><Text style={styles.title}>{selected.name}</Text><Text>{selected.major} {selected.bio}</Text><Action label="Close profile" run={()=>setSelected(null)}/></View>}
    {eventId===undefined&&(section==='all'||section==='messages')&&<><View style={styles.row}><Text style={[styles.title,{flex:1}]}>Messages</Text><Action label={newMessage?'Cancel':'+ New message'} disabled={busy} run={()=>setNewMessage(v=>!v)}/></View>{newMessage&&<View style={{gap:8}}><Text style={styles.note}>Choose a friend to message</Text>{!friendsLoaded?<Text style={styles.note}>Loading friends…</Text>:friends.length===0?<Text style={styles.note}>No accepted friends yet.</Text>:friends.map(r=><View key={r.id} style={styles.row}><Avatar person={r.person}/><Text style={styles.name}>{r.person.name}</Text><Action label="Message" disabled={busy} run={()=>void run(()=>startMessage(r.person))}/></View>)}</View>}<View style={styles.inbox}>{conversations.map(c=>{const person=c.person||relations.find(r=>r.person.id===c.other_user_id)?.person||people.find(p=>p.id===c.other_user_id);return <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`Open chat with ${person?.name||'contact'}`} disabled={busy} style={styles.contactTile} onPress={()=>void run(()=>openChat(c))}><View><Avatar person={person}/>{!!c.unread_count&&<Text style={{position:"absolute",right:-7,top:-5,backgroundColor:colors.orange,color:colors.white,borderRadius:12,paddingHorizontal:5}}>{c.unread_count}</Text>}</View><Text numberOfLines={1} style={styles.contactName}>{person?.name||'Contact'}</Text></Pressable>})}</View>{conversations.length===0&&<Text style={styles.note}>No conversations yet.</Text>}</>}
    {chat&&<Modal visible animationType="slide" onRequestClose={()=>setChat(null)}><SafeAreaView style={styles.chatPage}><View style={styles.chatHeader}><Action label="‹ Back" run={()=>setChat(null)}/><Avatar person={chat.person||relations.find(r=>r.person.id===chat.other_user_id)?.person||people.find(p=>p.id===chat.other_user_id)||(speaker?.id===chat.other_user_id?speaker:undefined)}/><Text style={styles.title}>{chat.person?.name||relations.find(r=>r.person.id===chat.other_user_id)?.person.name||people.find(p=>p.id===chat.other_user_id)?.name||'Conversation'}</Text></View><ScrollView style={{flex:1}} contentContainerStyle={{padding:16,gap:12}}>{messages.map(m=><View key={m.id} style={{alignItems:m.sender_id===user?.id?'flex-end':'flex-start'}}><View style={[styles.bubble,m.sender_id===user?.id&&styles.mine]}><Text style={{color:m.sender_id===user?.id?colors.white:colors.ink}}>{/^\[daymap-event:\d+\]$/.test(m.text)?(day.events.find(e=>e.event_id===Number(m.text.match(/\d+/)?.[0]))?.title||'Shared Day Map event'):m.text}</Text>{/^\[daymap-event:\d+\]$/.test(m.text)&&<View style={{marginTop:8,gap:6}}>{(()=>{const id=Number(m.text.match(/\d+/)?.[0]);const event=day.events.find(e=>e.event_id===id);const overlaps=hasTimeOverlap(event)||sharedOverlap===id;return <><Text style={{color:m.sender_id===user?.id?colors.white:colors.ink}}>{event?event.location+' · '+new Date(event.start_time).toLocaleString():'Event may be outside today’s discovery list.'}</Text><Action label={isOnSchedule(day.schedule,id)?'Added to My Day':overlaps?'Add anyway':'Add to My Day'} disabled={busy||isOnSchedule(day.schedule,id)} run={()=>void run(()=>addShared(id,overlaps))}/></>})()}</View>}</View>{m.created_at&&<Text style={styles.note}>{new Date(m.created_at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</Text>}</View>)}</ScrollView>{error?<Text style={{color:colors.danger,padding:10}}>{error}</Text>:null}<View style={styles.composer}><TextInput style={[styles.input,{flex:1,borderRadius:24}]} value={draft} onChangeText={setDraft} placeholder="Message…" maxLength={2000}/><Action label="➤" disabled={busy||!draft.trim()} run={()=>void run(async()=>{await api(`/messages/conversations/${chat.id}`,{method:'POST',body:{text:draft.trim()}});setDraft('');await openChat(chat);})}/></View></SafeAreaView></Modal>}
    {error?<Text style={{color:colors.danger}}>{error}</Text>:null}
  </View>;
}
const styles=StyleSheet.create({inbox:{flexDirection:'row',flexWrap:'wrap',gap:10},contactTile:{width:88,padding:8,alignItems:'center',gap:5,borderRadius:12,borderWidth:1,borderColor:colors.line,backgroundColor:colors.white},contactName:{fontSize:12,color:colors.ink,maxWidth:72,textAlign:'center'},avatar:{width:38,height:38,borderRadius:19,backgroundColor:colors.greenBg,alignItems:'center',justifyContent:'center'},red:{backgroundColor:colors.danger},chatPage:{flex:1,backgroundColor:colors.bg},chatHeader:{flexDirection:'row',alignItems:'center',gap:12,padding:16,borderBottomWidth:1,borderColor:colors.line},bubble:{maxWidth:'80%',backgroundColor:colors.cardMuted,padding:12,borderRadius:18},mine:{backgroundColor:colors.orange},composer:{flexDirection:'row',alignItems:'center',gap:8,padding:16,borderTopWidth:1,borderColor:colors.line},panel:{marginVertical:16,padding:14,borderWidth:1.5,borderColor:colors.ink,borderRadius:16,backgroundColor:colors.white,gap:10},title:{fontSize:20,color:colors.ink,fontFamily:'Georgia'},row:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},name:{flex:1,color:colors.ink,fontSize:15},note:{color:colors.muted,lineHeight:20},button:{backgroundColor:colors.green,borderRadius:10,padding:10,alignItems:'center'},buttonText:{color:colors.white},input:{borderWidth:1,borderColor:colors.ink,borderRadius:10,padding:10,color:colors.ink}});
