export const rules={new_client:120,unanswered_message:300,escalate:600,reassign:900};
export function normalize(e,source='metabase'){if(!e?.event_type||!e.client_id)throw Error('Missing event_type/client_id');const time=new Date(e.occurred_at??Date.now());if(Number.isNaN(time.getTime()))throw Error('Invalid date');return {event_id:String(e.event_id??source+':'+e.event_type+':'+e.client_id+':'+time.toISOString()),event_type:e.event_type,client_id:String(e.client_id),agent_id:String(e.agent_id??''),occurred_at:time.toISOString(),source};}
// Uruguay currently uses UTC-03:00. Calendar days are local civil days.
export function validCalendar(c){return !!c&&typeof c.enabled==='boolean'&&Array.isArray(c.days)&&c.days.length===7&&c.days.every(d=>Array.isArray(d)&&d.length<=4&&d.every((p,i)=>Array.isArray(p)&&p.length===2&&p.every(Number.isInteger)&&p[0]>=0&&p[1]<=1440&&p[0]<p[1]&&(!i||d[i-1][1]<=p[0])))&&Array.isArray(c.holidays)&&c.holidays.length<=366&&c.holidays.every(d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d);}
export function workingSeconds(start,end,c){if(!c?.enabled)return Math.max(0,Math.floor((end-start)/1000));const day=86400000,offset=10800000,first=Math.floor((start-offset)/day)*day,last=Math.floor((end-offset)/day)*day,holidays=new Set(c.holidays);let total=0;for(let d=first;d<=last;d+=day){const date=new Date(d);if(holidays.has(date.toISOString().slice(0,10)))continue;for(const [a,b] of c.days[date.getUTCDay()])total+=Math.max(0,Math.min(end,d+offset+b*60000)-Math.max(start,d+offset+a*60000));}return Math.floor(total/1000);}
// Keep the oldest unanswered obligation; unrelated activity never clears it.
export function alerts(events,now=Date.now(),settings=rules){
 const states=new Map();
 const ordered=events.filter(e=>Number.isFinite(Date.parse(e.occurred_at))&&Date.parse(e.occurred_at)<=now).sort((a,b)=>Date.parse(a.occurred_at)-Date.parse(b.occurred_at)||String(a.event_id).localeCompare(String(b.event_id)));
 for(const e of ordered){
  const s=states.get(e.client_id)||{assigned:null,received:null,agent_id:''};
  if(e.event_type==='client.assigned'){s.agent_id=e.agent_id||s.agent_id;s.assigned??=e;}
  else if(!s.agent_id&&e.agent_id)s.agent_id=e.agent_id;
  if(e.event_type==='message.received')s.received??=e;
  const human=e.event_type==='message.sent';
  if(human){for(const k of ['assigned','received'])if(s[k]&&Date.parse(e.occurred_at)>Date.parse(s[k].occurred_at))s[k]=null;}
  states.set(e.client_id,s);
 }
 return [...states.values()].flatMap(s=>{const candidates=[['assigned',settings.new_client],['received',settings.unanswered_message]].flatMap(([k,threshold])=>{const e=s[k];if(!e)return [];const age=workingSeconds(Date.parse(e.occurred_at),now,settings.calendars?.[s.agent_id]??settings.calendar);return age>=threshold?[{id:e.event_id,client_id:e.client_id,agent_id:s.agent_id,age_seconds:age,severity:age>=settings.escalate?'critical':'high',reassign_candidate:age>=settings.reassign}]:[];});return candidates.sort((a,b)=>b.age_seconds-a.age_seconds).slice(0,1);}).sort((a,b)=>b.age_seconds-a.age_seconds);
}
