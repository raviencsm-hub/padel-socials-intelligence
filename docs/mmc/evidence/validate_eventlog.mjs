import fs from 'node:fs';
import assert from 'node:assert/strict';
const dir=process.argv[2]??'work/v2_smoke';
const log=fs.readFileSync(dir+'/example_events.jsonl','utf8').trim().split('\n').map(JSON.parse);
const rows=fs.readFileSync(dir+'/example_players.csv','utf8').trim().split('\n').map(x=>x.split(','));
const head=rows.shift(),players=rows.map(r=>Object.fromEntries(head.map((h,i)=>[h,Number(r[i])])));
const weekly=JSON.parse(fs.readFileSync(dir+'/example_weekly.json','utf8'));
const active=new Map(),busy=new Map(),coaches=new Map(),stats=new Map(),weeks=new Map();
const player=id=>{if(!stats.has(id))stats.set(id,{m:0,w:0,minutes:0,available:0,weeks:0,partners:new Set()});return stats.get(id)};
const wk=w=>{if(!weeks.has(w))weeks.set(w,{ranked:0,unranked:0,interrupted:0});return weeks.get(w)};
const present=new Map();
for(const e of log){const key=e.week+'-'+e.match,t=e.minute;if(e.type==='check_in'){assert(!present.has(e.week+'-'+e.player));present.set(e.week+'-'+e.player,t);player(e.player).weeks++}
 if(e.type==='start'){assert(!active.has(key));assert(e.players.length===(e.ranked?4:3));assert(t+e.buffer<=e.bookingEnd+.002);assert(!active.has(e.week+'-court'+e.court));if(!e.ranked){assert(!coaches.has(e.week));coaches.set(e.week,key)}for(const id of e.players){assert(present.has(e.week+'-'+id));assert(!busy.has(e.week+'-'+id));busy.set(e.week+'-'+id,key)}active.set(key,e);active.set(e.week+'-court'+e.court,key);for(const team of e.teams??[])for(const id of team)for(const other of team)if(id!==other)player(id).partners.add(other)}
 if(e.type==='complete'||e.type==='interrupted'){const a=active.get(key);assert(a);assert(e.minute>=a.minute-.002);assert(e.minute<=a.bookingEnd+.002);active.delete(key);active.delete(e.week+'-court'+e.court);if(!e.ranked){assert(coaches.get(e.week)===key);coaches.delete(e.week)}for(const id of e.players){assert(busy.get(e.week+'-'+id)===key);busy.delete(e.week+'-'+id);player(id).minutes+=e.minute-a.minute;if(e.type==='complete'&&e.ranked){player(id).m++;if(e.winners.includes(id))player(id).w++}}if(e.type==='interrupted')wk(e.week).interrupted++;else if(e.ranked)wk(e.week).ranked++;else wk(e.week).unranked++}
 if(e.type==='check_out'){assert(!busy.has(e.week+'-'+e.player));const arrival=present.get(e.week+'-'+e.player);assert(arrival!==undefined);player(e.player).available+=t-arrival;present.delete(e.week+'-'+e.player)}
}
assert(active.size===0&&busy.size===0&&coaches.size===0&&present.size===0);
for(const p of players){const s=player(p.id);assert.equal(p.ranked_matches,s.m);assert.equal(p.wins,s.w);assert.equal(p.weeks,s.weeks);assert.equal(p.unique_partners,s.partners.size);assert(Math.abs(p.ranked_and_coach_minutes-s.minutes)<.02);assert(Math.abs(s.available-p.ranked_and_coach_minutes-p.ready_wait_minutes-p.voluntary_rest_minutes)<.02)}
for(const w of weekly)for(const k of ['ranked','unranked','interrupted'])assert.equal(w[k],wk(w.week)[k]);
console.log(JSON.stringify({events:log.length,players:players.length,completedRanked:[...weeks.values()].reduce((s,w)=>s+w.ranked,0),allIndependentChecksPassed:true}));
