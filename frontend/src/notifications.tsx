import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {Platform,AppState} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import {api} from './api';
import {useAuth} from './auth';
import {useDay} from './day';
const defaults={enabled:false,events:true,walking:true,conflicts:true,messages:true,friends:true,minutes:15};
type Prefs=typeof defaults;
const Context=createContext({prefs:defaults,update:(_p:Partial<Prefs>)=>{},count:0});
export const useNotifications=()=>useContext(Context);
if(Platform.OS!=='web') Notifications.setNotificationHandler({handleNotification:async()=>({shouldShowBanner:true,shouldShowList:true,shouldPlaySound:true,shouldSetBadge:false})});
export function NotificationProvider({children}:{children:ReactNode}){
 const {user}=useAuth();const day=useDay();const [prefs,setPrefs]=useState(defaults);const [ready,setReady]=useState(false);const [count,setCount]=useState(0);
 const key=`daymap-notifications-${user?.id}`;const prior=useRef<{messages:number;friends:number}|null>(null);const queue=useRef(Promise.resolve());
 useEffect(()=>{let live=true;setReady(false);prior.current=null;const load=async()=>{try{const raw=Platform.OS==='web'?localStorage.getItem(key):await SecureStore.getItemAsync(key);if(live)setPrefs(raw?{...defaults,...JSON.parse(raw)}:defaults);}catch{}finally{if(live)setReady(true);}};void load();return()=>{live=false};},[key]);
 function update(p:Partial<Prefs>){setPrefs(old=>({...old,...p}));}
 useEffect(()=>{if(!ready)return;const raw=JSON.stringify(prefs);if(Platform.OS==='web')localStorage.setItem(key,raw);else void SecureStore.setItemAsync(key,raw).catch(()=>{});},[ready,prefs,key]);
 useEffect(()=>{if(!ready||Platform.OS==='web'||day.loading)return;let live=true;queue.current=queue.current.catch(()=>{}).then(async()=>{
 if(!live)return;const existing=await Notifications.getAllScheduledNotificationsAsync();for(const n of existing)if(n.content.data?.daymap===true)await Notifications.cancelScheduledNotificationAsync(n.identifier);
 if(!prefs.enabled||!live)return;
 if(Platform.OS==='android')await Notifications.setNotificationChannelAsync('daymap',{name:'Day Map',importance:Notifications.AndroidImportance.DEFAULT});
 const permission=await Notifications.requestPermissionsAsync();if(!permission.granted||!live)return;
 const now=Date.now();const jobs:{at:number;title:string;body:string}[]=[];
 for(const item of day.schedule){const start=Date.parse(item.start_time);if(start<=now)continue;const leg=item.travel_from_previous;const conflict=item.conflicts.warnings.some(w=>w.type==='time_overlap'||w.type==='travel')||(leg?.spare_minutes??0)<0;
 if(prefs.events)jobs.push({at:start-prefs.minutes*60000,title:'Upcoming event',body:`${item.title} starts in ${prefs.minutes} minutes${item.location?' at '+item.location:''}.`});
 if(prefs.walking&&leg?.minutes!=null&&leg.minutes>0)jobs.push({at:start-leg.minutes*60000,title:'Time to leave',body:`Allow ${leg.minutes} minutes to walk to ${item.title}.`});
 if(prefs.conflicts&&conflict)jobs.push({at:start-prefs.minutes*60000,title:'Schedule conflict',body:`You may not make it to ${item.title} on time.`});}
 for(const j of jobs.filter(j=>j.at>now).sort((a,b)=>a.at-b.at).slice(0,60)){if(!live)return;await Notifications.scheduleNotificationAsync({content:{title:j.title,body:j.body,data:{daymap:true}},trigger:{type:Notifications.SchedulableTriggerInputTypes.DATE,date:new Date(j.at),channelId:'daymap'}});}
 }).catch(e=>console.warn('Day Map reminders',e));return()=>{live=false};},[ready,prefs,day.schedule,day.loading]);
 useEffect(()=>{if(!ready)return;let live=true;let running=false;async function poll(){if(running||AppState.currentState==='background')return;running=true;try{const [c,r]=await Promise.all([api<{unread_count:number}[]>('/messages/conversations'),api<{incoming:boolean;status:string}[]>('/social/relationships')]);if(!live)return;const next={messages:c.reduce((n,x)=>n+(x.unread_count||0),0),friends:r.filter(x=>x.incoming&&x.status==='pending').length};setCount(next.messages+next.friends);const old=prior.current;prior.current=next;if(old&&prefs.enabled&&Platform.OS!=='web'&&(await Notifications.getPermissionsAsync()).granted){if(prefs.messages&&next.messages>old.messages)await Notifications.scheduleNotificationAsync({content:{title:'New message',body:'You have a new Day Map message.'},trigger:null});if(prefs.friends&&next.friends>old.friends)await Notifications.scheduleNotificationAsync({content:{title:'Friend request',body:'You have a new friend request.'},trigger:null});}}catch{}finally{running=false;}}void poll();const timer=setInterval(poll,3500);return()=>{live=false;clearInterval(timer)};},[ready,prefs]);
 return <Context.Provider value={{prefs,update,count}}>{children}</Context.Provider>;
}
export async function cancelDayMapNotifications(){if(Platform.OS!=='web'){for(const n of await Notifications.getAllScheduledNotificationsAsync())if(n.content.data?.daymap===true)await Notifications.cancelScheduledNotificationAsync(n.identifier);}}
