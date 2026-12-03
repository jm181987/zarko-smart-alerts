export const rules={new_client:120,unanswered_message:300,escalate:600,reassign:900};
export function normalize(e,source='metabase'){if(!e?.event_type||!e.client_id)throw Error('Missing event_type/client_id');const time=new Date(e.occurred_at??Date.now());if(Number.isNaN(time.getTime()))throw Error('Invalid date');return {event_id:String(e.event_id??source+':'+e.event_type+':'+e.client_id+':'+time.toISOString()),event_type:e.event_type,client_id:String(e.client_id),agent_id:String(e.agent_id??''),occurred_at:time.toISOString(),actor_type:String(e.actor_type??'').trim().toLowerCase(),source};}
// Keep the oldest unanswered obligation; unrelated activity never clears it.
export function alerts(events,now=Date.now(),settings=rules){
 const states=new Map();
 const ordered=events.filter(e=>Number.isFinite(Date.parse(e.occurred_at))&&Date.parse(e.occurred_at)<=now).sort((a,b)=>Date.parse(a.occurred_at)-Date.parse(b.occurred_at)||String(a.event_id).localeCompare(String(b.event_id)));
 for(const e of ordered){
  const s=states.get(e.client_id)||{assigned:null,received:null,agent_id:''};
  if(e.event_type==='client.assigned'){s.agent_id=e.agent_id||s.agent_id;s.assigned??=e;}
  else if(!s.agent_id&&e.agent_id)s.agent_id=e.agent_id;
  if(e.event_type==='message.received')s.received??=e;
  const human=e.event_type==='message.sent'&&e.actor_type==='human';
  if(human){for(const k of ['assigned','received'])if(s[k]&&Date.parse(e.occurred_at)>Date.parse(s[k].occurred_at))s[k]=null;}
  states.set(e.client_id,s);
 }
 return [...states.values()].flatMap(s=>{const candidates=[['assigned',settings.new_client],['received',settings.unanswered_message]].flatMap(([k,threshold])=>{const e=s[k];if(!e)return [];const age=Math.floor((now-Date.parse(e.occurred_at))/1000);return age>=threshold?[{id:e.event_id,client_id:e.client_id,agent_id:s.agent_id,age_seconds:age,severity:age>=settings.escalate?'critical':'high',reassign_candidate:age>=settings.reassign}]:[];});return candidates.sort((a,b)=>b.age_seconds-a.age_seconds).slice(0,1);}).sort((a,b)=>b.age_seconds-a.age_seconds);
}
