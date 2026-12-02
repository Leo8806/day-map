import { View, Text, Pressable, TextInput } from 'react-native';
import { colors } from '../theme';
export type Repeat = {repeat: 'never'|'daily'|'weekly'|'weekdays'|'custom'; repeat_until?: string; repeat_days: number[]};
export const noRepeat: Repeat = {repeat:'never',repeat_days:[]};
export function RepeatFields({value,onChange}:{value:Repeat;onChange:(v:Repeat)=>void}) {
 const chip=(label:string,selected:boolean,action:()=>void)=><Pressable key={label} onPress={action} style={{padding:8,borderRadius:12,backgroundColor:selected?colors.orange:colors.bg}}><Text style={{color:selected?colors.white:colors.ink}}>{label}</Text></Pressable>;
 return <View style={{gap:8}}><Text style={{color:colors.ink,fontWeight:'600'}}>Repeat</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{(['never','daily','weekly','weekdays','custom'] as const).map(r=>chip(r,value.repeat===r,()=>onChange({...value,repeat:r})))}</View>{value.repeat==='custom'&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((d,i)=>chip(d,value.repeat_days.includes(i),()=>onChange({...value,repeat_days:value.repeat_days.includes(i)?value.repeat_days.filter(x=>x!==i):[...value.repeat_days,i]})))}</View>}{value.repeat!=='never'&&<><Text style={{color:colors.ink}}>Repeat until (YYYY-MM-DD)</Text><TextInput accessibilityLabel="Repeat until" placeholder="YYYY-MM-DD" value={value.repeat_until??''} onChangeText={t=>onChange({...value,repeat_until:t})} style={{borderWidth:1,borderColor:'#aaa',borderRadius:8,padding:10,color:colors.ink}}/></>}</View>;
}
