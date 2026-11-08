#!/usr/bin/env node
// Dependency-free, event-driven four-week Monte Carlo model. Node 18+.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const cli=Object.fromEntries(process.argv.slice(2).flatMap((s,i,a)=>s.startsWith('--')?[[s.slice(2),a[i+1]]]:[]));
const RUNS=Number(cli.runs??500), SEED=Number(cli.seed??20261110), OUT=path.resolve(cli.out??'work/prosmash_v2_results');
fs.mkdirSync(OUT,{recursive:true});
function rng(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function mix(...a){let h=2166136261;for(const x of a)for(const c of String(x)){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0}
function norm(r){return Math.sqrt(-2*Math.log(Math.max(r(),1e-12)))*Math.cos(2*Math.PI*r())}
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
function pct(a,p){a=a.filter(Number.isFinite).sort((a,b)=>a-b);if(!a.length)return null;const i=(a.length-1)*p,l=Math.floor(i);return a[l]+(a[Math.ceil(i)]-a[l])*(i-l)}
function gini(a){a=a.filter(Number.isFinite).sort((a,b)=>a-b);const s=a.reduce((s,x)=>s+x,0);return s?a.reduce((s,x,i)=>s+(2*i+1-a.length)*x,0)/(a.length*s):0}
function ranks(a){const s=a.map((v,i)=>[v,i]).sort((a,b)=>b[0]-a[0]),o=[];for(let i=0;i<s.length;){let j=i;while(j+1<s.length&&s[j+1][0]===s[i][0])j++;for(let k=i;k<=j;k++)o[s[k][1]]=(i+j)/2+1;i=j+1}return o}
function corr(a,b){if(a.length<3)return null;const x=ranks(a),y=ranks(b),mx=avg(x),my=avg(y);let c=0,dx=0,dy=0;for(let i=0;i<x.length;i++){c+=(x[i]-mx)*(y[i]-my);dx+=(x[i]-mx)**2;dy+=(y[i]-my)**2}return dx&&dy?c/Math.sqrt(dx*dy):null}
const sig=x=>1/(1+Math.exp(-x));
const csv=rows=>rows.map(r=>r.map(x=>{const s=String(x??'');return /[",\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s}).join(',')).join('\n')+'\n';
const writeCSV=(file,rows)=>fs.writeFileSync(path.join(OUT,file),csv(rows));
const full=n=>Array.from({length:n},()=>[[0,240]]);
const scenarios=[];
function add(id,n,c,extra={}){scenarios.push({id,n,c,policy:'credit',buffer:65,late:.20,rest:.15,early:.10,coach:true,...extra})}
for(const n of [12,15,20,25,30])for(const c of [3,4,5])add(`N${n}_C${c}`,n,c,{ideal:true});
for(const n of [20,25])for(const c of [3,4,5])add(`LIVE_N${n}_C${c}`,n,c);
add('LIVE_N20_C5_NO_COACH',20,5,{coach:false});
add('LIVE_N20_C4_NO_COACH',20,4,{coach:false});
add('MIXED_COURTS',25,3,{mixed:true});
add('BOOKING_WINDOWS',25,5,{windows:[[[0,240]],[[0,240]],[[0,240]],[[60,180]],[[0,120],[180,240]]]});
add('SURPRISE_LOSS',25,5,{loss:true});
add('LATE_CLUSTER',25,4,{late:.65,lateMax:90});
add('HIGH_REST',25,4,{rest:.55});
add('LONG_SETS',25,4,{long:true});
add('LONG_SETS_CALIBRATED',25,4,{long:true,plannerLong:true,buffer:110});
add('DEVELOPMENT_COURT',25,4,{development:true});
add('BUFFER45',25,4,{buffer:45});
add('BUFFER75',25,4,{buffer:75});
add('PROGRESSION_FIRST',25,4,{policy:'progression'});
add('ELAPSED_TIME_FAIRNESS',25,4,{policy:'time'});
add('FLEXIBLE_FAIRNESS',25,4,{policy:'flex'});
add('FLEXIBLE_HOLD8',25,4,{policy:'flex',hold:8});
add('FLEX_N12_C3',12,3,{policy:'flex',ideal:true});
add('FLEX_HOLD8_N12_C3',12,3,{policy:'flex',hold:8,ideal:true});
add('MIXED_FLEX',25,3,{mixed:true,policy:'flex'});
add('COACH_OFF',15,4,{coach:false,ideal:true});
add('BELOW_GUARANTEE',10,2,{ideal:true});
if(cli.only){const ids=cli.only.split(',');for(let i=scenarios.length-1;i>=0;i--)if(!ids.includes(scenarios[i].id))scenarios.splice(i,1)}

function plans(sc,rep){const N=sc.mixed?30:sc.n;const players=Array.from({length:N},(_,id)=>{const r=rng(mix(SEED,rep,'player',id));return {id,skill:norm(r),attendance:.6+.35*r(),m:0,w:0,minutes:0,ready:0,rest:0,eligible:0,credit:0,weeks:0,weekly:Array.from({length:4},()=>({w:0,m:0,first3:0})),partners:new Map(),opponents:new Map(),repeatPartners:0,coMatches:0,lastBand:0,lastPartner:-1}});
 const weeks=[];for(let w=0;w<4;w++){const r=rng(mix(SEED,rep,'plans',w)),target=sc.mixed?[15,20,25,18][w]:sc.n;
 const attended=players.map(p=>({p,key:r()**(1/p.attendance)})).sort((a,b)=>b.key-a.key).slice(0,target).map(x=>x.p.id);
 const pp=attended.map(id=>{const q=rng(mix(SEED,rep,'availability',w,id));return {id,arrival:!sc.ideal&&q()<sc.late?10+(sc.lateMax??45)*q():0,leave:!sc.ideal&&q()<sc.early?240-(15+30*q()):240}});
 let windows=sc.windows??full(sc.mixed?[3,4,5,3][w]:sc.c);windows=windows.map(x=>x.map(y=>[...y]));
 weeks.push({pp,windows,loss:sc.loss?{at:80+r()*60,removed:[3,4]}:null});}return {players,weeks}}
function score(p,model,k){const rate=p.m?p.w/p.m:0,adj=(p.w+.5*k)/(p.m+k);switch(model){case'wins_rate':return p.w+rate*.001;case'wins_shared':return p.w;case'raw':return rate;case'adjusted':return adj;case'fixed_k4':return(p.w+2)/(p.m+4);case'capacity_wins':return p.capacityWins??0;case'first3':return p.weekly.reduce((s,x)=>s+x.first3,0);case'weekly':return p.weekly.reduce((s,x)=>s+(x.m?(x.w+.5)/(x.m+1):0),0)/4;case'hybrid':return .85*adj+.15*p.weeks/4;default:throw Error(model)}}
const models=['wins_rate','wins_shared','raw','adjusted','fixed_k4','capacity_wins','first3','weekly','hybrid'];

// Forecast independent future trajectories using RSVP availability, court windows,
// duration assumptions and rest probabilities. Actual match lengths/results never enter.
function predictWeek(sc,wp,seed){const r=rng(seed),estimates=[],gross=[];for(let z=0;z<16;z++){
 let grossCount=0;for(let ci=0;ci<wp.windows.length;ci++){if(sc.development&&ci===wp.windows.length-1)continue;for(const [a,b]of wp.windows[ci]){let tm=a;while(b-tm>=sc.buffer){const d=42*Math.exp((sc.plannerLong?.55:.32)*norm(r))*(sc.plannerLong?1.3:1);if(tm+d<=b)grossCount++;tm+=d}}}gross.push(grossCount);
 const ps=wp.pp.map(p=>({...p,busy:null,restEnd:0})),cs=wp.windows.map((win,id)=>({win,id,m:null})),ev=[];let coach=null,completed=0;
 for(const p of ps){ev.push(p.arrival,p.leave)}for(const c of cs)for(const [a,b]of c.win)ev.push(a,b);ev.push(240);let t=0;
 while(t<240){for(const c of cs)if(c.m&&c.m.end<=t+1e-8){const m=c.m;c.m=null;if(!m.rank)coach=null;if(m.rank&&m.full)completed++;for(const p of m.ps){p.busy=null;if(!sc.ideal&&r()<sc.rest){p.restEnd=t+10+20*r();ev.push(p.restEnd)}}}
 for(const c of cs){if(c.m)continue;const win=c.win.find(([a,b])=>t>=a&&t<b);if(!win||win[1]-t<sc.buffer)continue;const a=ps.filter(p=>p.arrival<=t&&p.leave-t>=sc.buffer&&!p.busy&&p.restEnd<=t);let count=4,rank=true;if(sc.development&&c.id===cs.length-1){if(coach||a.length<3)continue;count=3;rank=false}else if(a.length<4){if(!sc.coach||coach||a.length!==3)continue;count=3;rank=false}const chosen=a.slice(0,count),d=42*Math.exp((sc.plannerLong?.55:.32)*norm(r))*(sc.plannerLong?1.3:1),end=Math.min(t+d,win[1],...chosen.map(p=>p.leave));const m={ps:chosen,end,rank,full:end>=t+d-1e-8};c.m=m;if(!rank)coach=m;for(const p of chosen)p.busy=m;ev.push(end)}
 const next=Math.min(240,...ev.filter(x=>x>t+1e-8));if(next===240){t=240;for(const c of cs)if(c.m&&c.m.end<=240+1e-8&&c.m.rank&&c.m.full)completed++;break}t=next;
 }estimates.push(completed);
 }return{forecast:avg(estimates),grossForecast:avg(gross),forecastLow:pct(estimates,.05),forecastHigh:pct(estimates,.95)}}

function season(sc,rep,log=false){const {players:P,weeks}=plans(sc,rep),logs=[],matches=[],waitSpells=[],weekly=[];let coachMinutes=0,truncated=0,sets=0,unranked=0,repeated=0,sameBand=0,assignments=0,rankCourtMinutes=0,usedMinutes=0,closingIdle=0,zeroPlayers=0;let priorTime=0;
 for(let w=0;w<4;w++){
 const wp=weeks[w];for(const p of P){p.present=false;p.busy=null;p.restEnd=0;p.waitStart=null;p.sessionM=0;p.sessionMinutes=0;p.sessionReady=0;p.sessionRest=0;p.sessionElig=0;p.sessionCoach=0;p.sessionAvailable=0;p.lastBand=0;p.lastPartner=-1;p.capBefore=p.capacityWins??0}
 for(const plan of wp.pp){const p=P[plan.id];p.arrival=plan.arrival;p.leave=plan.leave;p.weeks++;p.lastWeek=w}
 const courts=wp.windows.map((windows,id)=>({id,windows,dead:false,match:null,attempt:0,holdUntil:0,holdUsed:false}));const events=[];let serial=0;
 function ev(t,type,obj,priority){events.push({t,type,obj,priority,serial:serial++})}
 const pushLog=(t,type,x={})=>{if(log)logs.push({week:w+1,minute:+t.toFixed(3),type,...x})};
 for(const plan of wp.pp){ev(plan.arrival,'arrive',P[plan.id],3);ev(plan.leave,'leave',P[plan.id],2)}
 for(const c of courts)for(const [a,b]of c.windows){ev(a,'window',c,3);if(b-a>=sc.buffer)ev(b-sc.buffer,'cutoff',c,3);ev(b,'close',c,1)}
 if(wp.loss)ev(wp.loss.at,'loss',wp.loss.removed,0);ev(240,'end',null,9);
 let coachBusy=null,last=0,t=0,weekRanked=0,weekUnranked=0,weekInterrupted=0,weekMin=0,forecast=0;
 const isOpen=(c,x)=>!c.dead&&c.windows.some(([a,b])=>x>=a&&x<b);
 const deadline=(c,x)=>c.windows.find(([a,b])=>x>=a&&x<b)?.[1]??x;
 const ready=p=>p.present&&!p.busy&&p.restEnd<=t&&p.leave>t;
 function closeWait(p){if(p.waitStart!==null){waitSpells.push(t-p.waitStart);p.waitStart=null}}
 function advance(to){const dt=to-last;if(dt<1e-9)return;const eligible=P.filter(p=>p.present&&p.restEnd<=last&&(!p.busy||p.busy.ranked));const rankOpen=courts.filter(c=>isOpen(c,last)&&!(sc.development&&c.id===courts.length-1)).length;
 const usableCourts=courts.filter(c=>isOpen(c,last)&&!(sc.development&&c.id===courts.length-1)&&(!c.match||c.match.ranked)&&(c.match||deadline(c,last)-last>sc.buffer)).length;
 const creditCourts=Math.min(usableCourts,Math.floor(eligible.length/4));
 rankCourtMinutes+=dt*rankOpen;weekMin+=dt*rankOpen;
 for(const p of eligible){p.credit+=dt*4*creditCourts/(44.2*Math.max(1,eligible.length));p.eligible+=dt;p.sessionElig+=dt}
 for(const p of P.filter(p=>p.present)){p.sessionAvailable+=dt;if(p.busy){p.sessionMinutes+=dt;if(!p.busy.ranked)p.sessionCoach+=dt}else if(p.restEnd>last){p.rest+=dt;p.sessionRest+=dt}else {p.ready+=dt;p.sessionReady+=dt}}
 last=to;
 }
 function release(m,complete,reason){if(!m.active)return;m.active=false;m.court.match=null;if(!m.ranked)coachBusy=null;usedMinutes+=t-m.start;
 if(complete){if(m.ranked){sets++;weekRanked++;for(const p of m.ps){p.m++;p.sessionM++;p.weekly[w].m++;if(m.winners.includes(p.id)){p.w++;p.weekly[w].w++;if(p.weekly[w].m<=3)p.weekly[w].first3++;p.lastBand=1}else p.lastBand=-1} }else {unranked++;weekUnranked++}}
 else{truncated++;weekInterrupted++}
 for(const p of m.ps){p.minutes+=t-m.start;p.busy=null;if(p.present&&p.leave>t){const rr=rng(mix(SEED,rep,w,p.id,'rest',p.m,p.coMatches));if(!sc.ideal&&rr()<sc.rest){p.restEnd=t+10+20*rr();ev(p.restEnd,'rest_end',p,3)}else{p.restEnd=t;p.waitStart=t}}}
 pushLog(t,complete?'complete':'interrupted',{match:m.id,court:m.court.id+1,ranked:m.ranked,reason,players:m.ps.map(p=>p.id+1),winners:complete&&m.ranked?m.winners.map(x=>x+1):[]});
 m.actualEnd=t;m.completed=complete;m.interruption=reason;
 }
 function dispatch(){for(const c of courts){if(!isOpen(c,t)||c.match||c.holdUntil>t)continue;const until=deadline(c,t);if(until-t<sc.buffer)continue;
 let a=P.filter(ready).filter(p=>p.leave-t>=sc.buffer);let ranked=true,chosen;
 if(sc.development&&c.id===courts.length-1){if(!coachBusy&&a.length>=3){ranked=false;chosen=a.slice().sort((a,b)=>(a.coMatches-b.coMatches)||(a.waitStart-b.waitStart)).slice(0,3)}else continue}
 else if(a.length>=4){a.sort((x,y)=>{const xx=sc.policy==='time'?x.m/Math.max(x.eligible,1):(x.m-x.credit),yy=sc.policy==='time'?y.m/Math.max(y.eligible,1):(y.m-y.credit);if(sc.policy==='progression')return (y.lastBand-x.lastBand)||(x.waitStart-y.waitStart)||(x.id-y.id);return(xx-yy)||(x.waitStart-y.waitStart)||(x.id-y.id)});chosen=a.slice(0,4);
 if(sc.policy==='flex'){const anchor=a[0],pool=a.slice(1).filter(p=>p.m-p.credit<=anchor.m-anchor.credit+1).slice(0,9);let best=null;for(let i=0;i<pool.length;i++)for(let j=i+1;j<pool.length;j++)for(let k=j+1;k<pool.length;k++){const q=[anchor,pool[i],pool[j],pool[k]],same=q.every(p=>p.lastBand!==0&&p.lastBand===anchor.lastBand),partitions=[[[q[0],q[1]],[q[2],q[3]]],[[q[0],q[2]],[q[1],q[3]]],[[q[0],q[3]],[q[1],q[2]]]],repeats=Math.min(...partitions.map(x=>x.reduce((s,[a,b])=>s+(a.partners.get(b.id)??0),0)));const key=[same?0:1,repeats,-q.reduce((s,p)=>s+(t-p.waitStart),0)];if(!best||key[0]<best.key[0]||(key[0]===best.key[0]&&(key[1]<best.key[1]||(key[1]===best.key[1]&&key[2]<best.key[2]))))best={q,key}}if(best)chosen=best.q;
 const same=chosen.every(p=>p.lastBand!==0&&p.lastBand===chosen[0].lastBand);if(sc.hold&&!same&&!c.holdUsed&&chosen.some(p=>p.lastBand!==0)&&courts.some(q=>q!==c&&q.match)&&until-t>=sc.buffer+sc.hold){c.holdUsed=true;c.holdUntil=t+sc.hold;ev(c.holdUntil,'hold_end',c,3);continue}
 }}
 else if(sc.coach&&a.length===3&&!coachBusy){ranked=false;chosen=a}else continue;
 for(const p of chosen){assert(ready(p),'assigned busy/resting player');assert(p.leave-t>=sc.buffer,'planned departure ignored');closeWait(p)}
 let teams=[],winners=[];if(ranked){const [a,b,d,e]=chosen;const options=[[[a,b],[d,e]],[[a,d],[b,e]],[[a,e],[b,d]]];const costs=options.map(pair=>{const immediate=pair.reduce((s,[x,y])=>s+(x.lastPartner===y.id?1:0),0),repeats=pair.reduce((s,[x,y])=>s+(x.partners.get(y.id)??0),0);let opponents=0;for(const x of pair[0])for(const y of pair[1])opponents+=(x.opponents.get(y.id)??0);const band=pair.reduce((s,[x,y])=>s+Math.abs(x.lastBand-y.lastBand),0),form=p=>(p.w+.5)/(p.m+1),balance=Math.abs(pair[0].reduce((s,p)=>s+form(p),0)-pair[1].reduce((s,p)=>s+form(p),0));return {pair,key:[immediate,repeats,opponents,band,balance]}}).sort((a,b)=>{for(let i=0;i<a.key.length;i++)if(a.key[i]!==b.key[i])return a.key[i]-b.key[i];return 0});teams=costs[0].pair;for(const [x,y]of teams){if(x.partners.has(y.id))repeated++;x.partners.set(y.id,(x.partners.get(y.id)??0)+1);y.partners.set(x.id,(y.partners.get(x.id)??0)+1);x.lastPartner=y.id;y.lastPartner=x.id}for(const x of teams[0])for(const y of teams[1]){x.opponents.set(y.id,(x.opponents.get(y.id)??0)+1);y.opponents.set(x.id,(y.opponents.get(x.id)??0)+1)}if(chosen.every(p=>p.lastBand!==0)&&chosen.every(p=>p.lastBand===chosen[0].lastBand))sameBand++;assignments++;
 const rr=rng(mix(SEED,rep,w,c.id,c.attempt,'outcome'));const pwin=sig((teams[0][0].skill+teams[0][1].skill-teams[1][0].skill-teams[1][1].skill)/1.5);winners=teams[rr()<pwin?0:1].map(p=>p.id);
 }
 const dr=rng(mix(SEED,rep,w,c.id,c.attempt++,'duration'));const duration=42*Math.exp((sc.long?.55:.32)*norm(dr))*(sc.long?1.30:1); // hidden until after dispatch
 const m={id:`W${w+1}C${c.id+1}M${c.attempt}`,court:c,ps:chosen,start:t,plannedEnd:until,end:t+duration,duration,ranked,winners,teams:teams.map(q=>q.map(p=>p.id+1)),active:true};c.match=m;c.holdUsed=false;if(!ranked){coachBusy=m;for(const p of chosen)p.coMatches++}for(const p of chosen)p.busy=m;matches.push(m);ev(m.end,'finish',m,0);pushLog(t,'start',{match:m.id,court:c.id+1,ranked,players:chosen.map(p=>p.id+1),teams:m.teams,buffer:sc.buffer,bookingEnd:until});
 }}
 // Capacity forecast has only confirmed windows and the assumed duration model.
 // It cannot know actual duration, surprise losses or unannounced availability.
 const prediction=predictWeek(sc,wp,mix(SEED,rep,w,'forecast'));forecast=prediction.forecast;
 while(events.length){events.sort((a,b)=>a.t-b.t||a.priority-b.priority||a.serial-b.serial);const first=events.shift();if(first.t>240)break;t=first.t;advance(t);let batch=[first];while(events.length&&Math.abs(events[0].t-t)<1e-8)batch.push(events.shift());batch.sort((a,b)=>a.priority-b.priority||a.serial-b.serial);
 for(const evn of batch){const x=evn.obj;switch(evn.type){case'arrive':x.present=true;x.waitStart=t;pushLog(t,'check_in',{player:x.id+1});break;case'leave':if(x.busy)release(x.busy,false,'player departure');closeWait(x);x.present=false;pushLog(t,'check_out',{player:x.id+1});break;case'rest_end':if(x.present&&!x.busy){x.restEnd=t;x.waitStart=t}break;case'finish':if(x.active)release(x,true,'full set');break;case'close':if(x.match)release(x.match,false,'booking/session boundary');break;case'loss':for(const id of x){const c=courts[id];if(c){c.dead=true;if(c.match)release(c.match,false,'unannounced court loss')}}pushLog(t,'court_loss',{courts:x.map(y=>y+1)});break;case'end':for(const p of P)if(p.present)closeWait(p);break}}
 if(t<240)dispatch();
 }
 const fullPlayers=wp.pp.filter(p=>p.arrival===0&&p.leave===240).map(x=>P[x.id]).filter(p=>p.sessionRest===0&&p.sessionCoach===0);
 const gap=fullPlayers.length>=2?Math.max(...fullPlayers.map(p=>p.sessionM))-Math.min(...fullPlayers.map(p=>p.sessionM)):null;
 const minuteGap=fullPlayers.length>=2?Math.max(...fullPlayers.map(p=>p.sessionMinutes))-Math.min(...fullPlayers.map(p=>p.sessionMinutes)):null;
 for(const p of P.filter(p=>p.sessionAvailable>0)){p.capacityWeight=1/(forecast*4/wp.pp.length);p.capacityWins=(p.capacityWins??0)+p.weekly[w].w*p.capacityWeight;if(p.sessionM===0)zeroPlayers++}
 weekly.push({week:w+1,headcount:wp.pp.length,confirmedCourtMinutes:wp.windows.flat().reduce((s,[a,b])=>s+b-a,0),ranked:weekRanked,unranked:weekUnranked,interrupted:weekInterrupted,...prediction,forecastCovered:weekRanked>=prediction.forecastLow&&weekRanked<=prediction.forecastHigh,forecastError:forecast-weekRanked,fullCohort:fullPlayers.length,gap,minuteGap,zero:wp.pp.filter(x=>P[x.id].sessionM===0).length,meanMatches:4*weekRanked/wp.pp.length});
 }
 const active=P.filter(p=>p.weeks),k=.25*weekly.reduce((s,w)=>s+4*w.ranked/w.headcount,0),rk={};
 for(const model of models){const vals=active.map(p=>score(p,model,k)),rr=ranks(vals),skill=active.map(p=>p.skill);let lossWorse=0,winBetter=0;for(let i=0;i<active.length;i++){const p=active[i],q={...p,m:p.m+1,weekly:p.weekly.map(x=>({...x}))},v=vals.slice(),ww=q.weekly[p.lastWeek];ww.m++;v[i]=score(q,model,k);if(ranks(v)[i]>rr[i])lossWorse++;q.w=p.w+1;ww.w++;if(ww.m<=3)ww.first3++;q.capacityWins=(p.capacityWins??0)+(p.capacityWeight??0);v[i]=score(q,model,k);if(ranks(v)[i]<rr[i])winBetter++}
 const top=active.map((p,i)=>({p,i,v:vals[i]})).sort((a,b)=>b.v-a.v||a.p.id-b.p.id);const bestSkill=active.slice().sort((a,b)=>b.skill-a.skill).slice(0,5).map(p=>p.id);const sharedTop=active.filter((p,i)=>vals[i]===Math.max(...vals));rk[model]={skillCorrelation:corr(vals,skill),attendanceCorrelation:corr(vals,active.map(p=>p.weeks)),top5SkillOverlap:top.slice(0,5).filter(x=>bestSkill.includes(x.p.id)).length/5,lossRankWorse:lossWorse/active.length,winRankBetter:winBetter/active.length,champion:top[0].p.id+1,championTies:sharedTop.length};
 }
 const errors=[];
 assert.equal(P.reduce((s,p)=>s+p.w,0),2*sets,'wins reconciliation');assert.equal(P.reduce((s,p)=>s+p.m,0),4*sets,'appearances reconciliation');
 const byPlayer=new Map(),byCourt=new Map(),coachInt=[];for(const m of matches){assert(m.actualEnd<=240+1e-8);assert(m.start>=0);const courtKey=m.id.slice(0,4);const bucket=byCourt.get(courtKey)??[];for(const prev of bucket)assert(!(m.start<prev.actualEnd-1e-8&&m.actualEnd>prev.start+1e-8),'overlapping court');bucket.push(m);byCourt.set(courtKey,bucket);for(const p of m.ps){const pk=m.id.slice(0,2)+'-'+p.id,ints=byPlayer.get(pk)??[];for(const prev of ints)assert(!(m.start<prev.actualEnd-1e-8&&m.actualEnd>prev.start+1e-8),'overlapping player');ints.push(m);byPlayer.set(pk,ints)}if(!m.ranked){const wk=m.id.slice(0,2);for(const prev of coachInt.filter(x=>x.id.startsWith(wk)))assert(!(m.start<prev.actualEnd-1e-8&&m.actualEnd>prev.start+1e-8),'coach used twice');coachInt.push(m)} }
 const pairRate=repeated/Math.max(1,assignments*2),ratio=P.filter(p=>p.eligible>0).map(p=>p.m/(p.eligible/60));
 const full=P.filter(p=>p.weeks===4&&p.rest===0&&p.eligible>=959.999&&p.coMatches===0);const seasonGap=full.length>=2?Math.max(...full.map(p=>p.m))-Math.min(...full.map(p=>p.m)):null;
 const base={id:sc.id,rep,ranked:sets,unranked,interrupted:truncated,attempts:matches.length,interruptedRate:truncated/Math.max(1,matches.length),rankedPerWeek:sets/4,matchRateGini:gini(ratio),seasonFullGap:seasonGap,sessionGap:avg(weekly.map(x=>x.gap).filter(Number.isFinite)),sessionMinuteGap:avg(weekly.map(x=>x.minuteGap).filter(Number.isFinite)),waitP90:pct(waitSpells,.9),waitMax:Math.max(...waitSpells),repeatPartnerRate:pairRate,progressionRate:sameBand/Math.max(1,assignments),rankedUtilization:matches.filter(m=>m.ranked).reduce((s,m)=>s+m.actualEnd-m.start,0)/rankCourtMinutes,forecastMAE:avg(weekly.map(x=>Math.abs(x.forecastError))),grossForecastMAE:avg(weekly.map(x=>Math.abs(x.grossForecast-x.ranked))),forecastCoverage:avg(weekly.map(x=>Number(x.forecastCovered))),forecastBias:avg(weekly.map(x=>x.forecastError)),zeroAttendanceRate:zeroPlayers/weekly.reduce((s,x)=>s+x.headcount,0),meanFullSeasonMatches:weekly.reduce((s,x)=>s+x.meanMatches,0),k,rankings:rk};
 if(log){fs.writeFileSync(path.join(OUT,'example_events.jsonl'),logs.map(x=>JSON.stringify(x)).join('\n')+'\n');writeCSV('example_players.csv',[['id','weeks','ranked_matches','wins','raw_rate','adjusted_rate','ranked_and_coach_minutes','ready_wait_minutes','voluntary_rest_minutes','eligible_rank_minutes','credit','unique_partners'],...active.map(p=>[p.id+1,p.weeks,p.m,p.w,p.m?p.w/p.m:null,(p.w+.5*k)/(p.m+k),p.minutes,p.ready,p.rest,p.eligible,p.credit,p.partners.size])]);fs.writeFileSync(path.join(OUT,'example_weekly.json'),JSON.stringify(weekly,null,2));fs.writeFileSync(path.join(OUT,'example_rankings.json'),JSON.stringify(rk,null,2));}
 return base;
}

const results=[];for(const sc of scenarios){for(let rep=0;rep<RUNS;rep++)results.push(season(sc,rep,sc.id==='BOOKING_WINDOWS'&&rep===0));console.log(`Completed ${sc.id} (${RUNS} seasons)`)}
const metrics=Object.keys(results[0]).filter(k=>!['id','rep','rankings'].includes(k));
const summary=[];for(const sc of scenarios){const data=results.filter(r=>r.id===sc.id);for(const metric of metrics){const values=data.map(r=>r[metric]).filter(Number.isFinite);summary.push({scenario:sc.id,metric,n:values.length,mean:avg(values),p05:pct(values,.05),median:pct(values,.5),p95:pct(values,.95),mcse:values.length?Math.sqrt(avg(values.map(x=>(x-avg(values))**2))/values.length):null})}}
const ranking=[];for(const sc of scenarios)for(const model of models){const xs=results.filter(x=>x.id===sc.id).map(x=>x.rankings[model]);ranking.push({scenario:sc.id,model,...Object.fromEntries(Object.keys(xs[0]).filter(k=>k!=='champion').map(k=>[k,avg(xs.map(x=>x[k]).filter(Number.isFinite))]))})}
const controlled=[];for(const n of [12,15,20,25,30])for(const c of [4,5]){const a=results.filter(x=>x.id===`N${n}_C3`),b=results.filter(x=>x.id===`N${n}_C${c}`);for(const metric of ['ranked','waitP90','seasonFullGap']){const delta=b.flatMap((x,i)=>Number.isFinite(x[metric])&&Number.isFinite(a[i][metric])?[x[metric]-a[i][metric]]:[]);controlled.push({players:n,comparison:`${c} vs 3 courts`,metric,nPairs:delta.length,mean:avg(delta),p05:pct(delta,.05),p95:pct(delta,.95)})}}
const scenariosObj={seed:SEED,runsPerScenario:RUNS,totalSeasons:results.length,scenarioDefinitions:scenarios,notes:['All actual durations sampled only AFTER a match is dispatched.','Known boundaries interrupt unfinished sets with no ranked result. This exposes the necessary full-set/booking-boundary policy choice.','Player arrival/leave plans and latent skills are identical by replicate across compatible scenarios. Court-specific duration/outcome streams use common random numbers; schedules may consume them differently.','No unavailable true player skill is used by matchmaking.','Wait includes terminal waiting and excludes play and voluntary rest.','Primary policy uses past-only opportunity credit accrued at 4*usable ranked courts/(44.2*rank-eligible players) per minute. Supply excludes coach occupancy and final buffer idle, and is capped at floor(eligible players/4). Playing ranked participants accrue; coach participants and voluntary rests do not.','No attendance behavior is modeled. Attendance and skill correlation are diagnostic only.','Live court removal interrupts ongoing sets in this stress test; actual operational remedy requires advance notice or an explicit finish/relocation agreement.','Forecast uses 16 independent attendance-aware trajectories per week, plus a deliberately naive court-only benchmark. It assumes stated arrival/departure windows are known and cannot anticipate surprise court loss. Forecast does not model the optional 8-minute holding rule.']};
fs.writeFileSync(path.join(OUT,'scenario_summary.json'),JSON.stringify(summary,null,2));fs.writeFileSync(path.join(OUT,'ranking_summary.json'),JSON.stringify(ranking,null,2));fs.writeFileSync(path.join(OUT,'config.json'),JSON.stringify(scenariosObj,null,2));fs.writeFileSync(path.join(OUT,'paired_comparisons.json'),JSON.stringify(controlled,null,2));
writeCSV('scenario_summary.csv',[Object.keys(summary[0]),...summary.map(r=>Object.values(r))]);writeCSV('ranking_summary.csv',[Object.keys(ranking[0]),...ranking.map(r=>Object.values(r))]);writeCSV('season_metrics.csv',[['scenario','replicate',...metrics],...results.map(r=>[r.id,r.rep,...metrics.map(k=>r[k])])]);
// Equal-strength additional-set experiment: different opportunity counts alone.
const opportunity=[];for(const [ma,mb]of [[8,8],[8,9],[8,12],[8,14]]){let winsA=0,rateA=0,adjA=0,total=30000;for(let j=0;j<total;j++){const r=rng(mix(SEED,'opportunity',ma,mb,j));let a=0,b=0;for(let k=0;k<ma;k++)a+=r()<.5;for(let k=0;k<mb;k++)b+=r()<.5;winsA+=(b>a?1:b===a?.5:0);const wa=a+a/ma*.001,wb=b+b/mb*.001;rateA+=wb>wa?1:wb===wa?.5:0;const va=(a+1.5)/(ma+3),vb=(b+1.5)/(mb+3);adjA+=vb>va?1:vb===va?.5:0}opportunity.push({fewerMatches:ma,moreMatches:mb,winsSharedHalfTieProbability:winsA/total,winsRateOutrankHalfTieProbability:rateA/total,adjustedOutrankHalfTieProbability:adjA/total})}fs.writeFileSync(path.join(OUT,'opportunity_experiment.json'),JSON.stringify(opportunity,null,2));
console.log(JSON.stringify({seasons:results.length,seed:SEED,out:OUT,allInvariantsPassed:true}));
