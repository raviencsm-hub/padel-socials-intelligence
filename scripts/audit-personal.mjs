// Browser audit of the PUBLISHED personal build (site/): a real league on the real clock,
// reservation expiry, refresh, corrections, backup/restore and two tabs. Run after `npm run build:pages`.
//   npm run audit:personal
import { chromium } from '@playwright/test';
import os from 'node:os';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const types={'.html':'text/html','.js':'text/javascript','.webmanifest':'application/manifest+json','.png':'image/png'};
const srv=http.createServer((q,r)=>{let u=q.url.split('?')[0]; let f=u.replace('/app/','')||'index.html'; const fp=path.join('site',f); if(!u.startsWith('/app/')||!fs.existsSync(fp)){r.statusCode=404;return r.end();} r.setHeader('content-type',types[path.extname(fp)]||'application/octet-stream'); r.end(fs.readFileSync(fp));}).listen(8820);
const URL='http://localhost:8820/app/';
const R=[]; const rec=(name,ok,detail='')=>{R.push({name,ok,detail}); console.log(ok?'PASS':'FAIL', name, detail);};
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:390,height:844}, acceptDownloads:true}); const p=await ctx.newPage();
const errs=[]; p.on('pageerror',e=>errs.push(e.message));
await p.clock.install({ time: new Date() });
const manila = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const toLive=async()=>{ await p.reload(); await p.getByRole('heading',{name:'Courts'}).waitFor({timeout:15000}); };
const wide=async()=> (await p.evaluate(()=>document.documentElement.scrollWidth))<=390;
try {
// A. real league from scratch
await p.goto(URL);
await p.getByRole('button',{name:'Start my league'}).click();
await p.getByRole('heading',{name:'Mondays'}).waitFor({timeout:20000});
rec('A1 start own league (real clock, no demo bar)', !(await p.getByText('DEMO CLOCK').count()));
await p.getByRole('link',{name:'Players'}).click();
for (const n of ['Ana','Ben','Cy','Dee','Eli','Fay','Gus','Hal','Ivy']) { await p.getByPlaceholder('Display name').fill(n); await p.getByRole('button',{name:'Add',exact:true}).click(); await p.getByText(n,{exact:true}).waitFor(); }
rec('A2 add 9 players', true);
await p.getByText('Add several at once').click();
await p.locator('#bulk-names').fill('Jay Cruz\nKay Lim, ana\n\n  Ivy  \nJay Cruz');
const bulkLabel = await p.getByRole('button',{name:/^Add \d+ players?$/}).innerText();
await p.getByRole('button',{name:/^Add \d+ players?$/}).click();
await p.getByText('Kay Lim',{exact:true}).waitFor();
rec('A2b paste a list: new names added, duplicates and blanks skipped', bulkLabel==='Add 2 players' && (await p.getByText('Jay Cruz',{exact:true}).count())===1, bulkLabel);
await p.getByRole('link',{name:'Rules'}).click();
await p.getByRole('button',{name:'Confirm standings rules'}).click(); await p.getByText(/Confirmed\. It freezes/).waitFor();
await p.getByRole('link',{name:'Overview'}).click();
await p.getByRole('button',{name:'+ Add a Monday'}).click();
await p.getByLabel('Label').fill('Monday 1'); await p.locator('input[type=date]').fill(manila);
await p.getByLabel('Start').fill('00:00'); await p.getByLabel('End').fill('23:59');
await p.getByRole('button',{name:'Save draft'}).click();
await p.getByRole('link',{name:'Setup & forecast'}).click();
await p.getByRole('heading',{name:'Court windows'}).waitFor();
for (const c of [1,2]) { await p.getByRole('button',{name:'+ Add window'}).nth(c-1).click(); await p.getByRole('button',{name:`Save Court ${c}`}).click(); await p.getByText(`Court ${c} saved.`).waitFor(); }
const actBefore = await p.getByRole('button',{name:'Activate live session'}).isDisabled();
await p.getByText('I have confirmed this policy with ProSmash').click();
await p.getByRole('button',{name:'Save times and policy'}).click(); await p.getByText('Saved.').waitFor();
await p.waitForTimeout(300);
rec('A3 activation blocked until boundary policy confirmed', actBefore && !(await p.getByRole('button',{name:'Activate live session'}).isDisabled()));
await p.getByRole('button',{name:'Activate live session'}).click();
await p.getByRole('link',{name:'Go to live dashboard'}).click();
await p.getByRole('heading',{name:'Courts'}).waitFor();
await p.getByRole('tab',{name:/Not here/}).click();
for (let i=0;i<9;i++){ await p.getByRole('button',{name:'Check in',exact:true}).first().click(); await p.getByText(/checked in\./).first().waitFor(); await p.waitForTimeout(150); }
await p.getByRole('button',{name:'Reserve Court 1'}).waitFor({timeout:10000});
rec('A4 check-in → explained suggestion', (await p.getByText(/is most behind in ranked opportunities/).count())>0);
rec('A5 only 2 courts, 9 players → 2 suggestions, nobody doubled', (await p.getByRole('button',{name:/^Reserve Court \d$/}).count())===2);
// B. reservation expiry without any further action
await p.getByRole('button',{name:'Reserve Court 1'}).click();
await p.getByRole('button',{name:'▶ Start'}).waitFor();
await p.clock.fastForward('12:00'); await p.waitForTimeout(500); await toLive();
const stillReserved = await p.getByRole('button',{name:'▶ Start'}).count();
const onCourt = await p.getByRole('tab',{name:/On court/}).innerText();
rec('B1 reservation released by itself 12 min later (10-min expiry)', stillReserved===0, `Start button still shown: ${stillReserved>0}; tab "${onCourt.replace(/\n/g,' ')}"`);
if (stillReserved) { const r = await p.getByRole('button',{name:'▶ Start'}).click().then(()=>p.getByText(/expired|Availability changed/).first().waitFor({timeout:5000}).then(()=>'start refused, then released',()=>'no message')); rec('B2 expired reservation cannot be started', r.startsWith('start refused'), r); await toLive(); }
// play a set
await p.getByRole('button',{name:'Reserve Court 1'}).click(); await p.getByRole('button',{name:'▶ Start'}).first().click();
await p.getByRole('button',{name:'Set finished'}).first().waitFor();
await p.clock.fastForward('40:00'); await toLive(); await p.getByRole('button',{name:'Set finished'}).first().waitFor();
rec('C1 refresh mid-set returns to the live screen with the running match', true);
await p.getByRole('button',{name:'Set finished'}).first().click();
await p.locator('.score-grid').first().getByRole('button',{name:'6–3'}).click(); await p.getByRole('button',{name:'Confirm result'}).click();
await p.getByRole('heading',{name:'Finished today'}).waitFor();
rec('C2 phone width never exceeded', await wide());
// F. correction with preview
await p.getByRole('link',{name:'← Season'}).click(); await p.getByRole('link',{name:'Audit & corrections'}).click();
await p.getByLabel('Match').selectOption({index:1});
await p.getByLabel('Games, first team').fill('3'); await p.getByLabel('Games, second team').fill('6'); await p.getByLabel('Reason (required)').fill('wrong team');
await p.getByRole('button',{name:'Preview impact'}).click(); await p.getByText(/Standings that change/).waitFor();
const balUnchanged = (await p.getByText(/Opportunity balances that change \(0\)/).count())>0;
await p.getByRole('button',{name:'Commit correction'}).click(); await p.getByText(/Correction saved/).waitFor();
rec('F1 winner correction: preview, opportunities untouched, committed', balUnchanged);
await p.getByRole('link',{name:'Standings',exact:true}).click(); await p.getByText(/wins = 2 ×/).waitFor();
rec('F2 standings reconcile (2 wins = 2 × 1 set)', (await p.getByText(/2 wins = 2 × 1 validated/).count())>0);
// D. backup, wipe, restore
await p.getByRole('link',{name:'Your data'}).first().click(); await p.getByRole('heading',{name:'Your data'}).waitFor();
const dlP = p.waitForEvent('download',{timeout:8000}).catch(()=>null);
await p.getByRole('button',{name:'Download backup'}).click(); const dl = await dlP;
let backupPath=null; if (dl){ backupPath=path.join(os.tmpdir(),`mmc-backup-${Date.now()}.json`); await dl.saveAs(backupPath); }
rec('D1 backup file downloads', !!dl, dl? `${(fs.statSync(backupPath).size/1024).toFixed(0)} KB`:'no download event');
// E. two tabs, stale overwrite
const p2 = await ctx.newPage(); await p2.goto(URL); await p2.getByRole('link',{name:/Monday Morning Crew/}).first().click(); await p2.getByRole('heading',{name:'Mondays'}).waitFor();
await p.getByRole('link',{name:'← Back'}).click().catch(()=>{}); await p.getByRole('link',{name:/Monday Morning Crew/}).first().click(); await p.getByRole('heading',{name:'Mondays'}).waitFor();
await p.getByRole('link',{name:'Players'}).click(); await p.getByPlaceholder('Display name').fill('TabA-Player'); await p.getByRole('button',{name:'Add',exact:true}).click(); await p.getByText('TabA-Player',{exact:true}).waitFor();
await p2.getByRole('link',{name:'Players'}).click(); await p2.getByPlaceholder('Display name').fill('TabB-Player'); await p2.getByRole('button',{name:'Add',exact:true}).click(); await p2.getByText('TabB-Player',{exact:true}).waitFor();
await p.reload(); await p.getByRole('heading',{name:'Players'}).waitFor(); await p.waitForTimeout(500);
const bToo = await p.getByText('TabB-Player',{exact:true}).count(); rec('E2 second tab\'s change is also there', bToo>0);
const aKept = await p.getByText('TabA-Player',{exact:true}).count();
rec('E1 two tabs open: first tab\'s change survives', aKept>0, aKept? '' : 'TabA-Player was silently overwritten by the other tab');
await p2.close();
// restore
if (backupPath) {
  await p.getByRole('link',{name:'Your data'}).first().click();
  await p.getByRole('button',{name:'Delete this league…'}).click(); await p.getByRole('button',{name:'Yes, delete everything'}).click();
  await p.getByRole('button',{name:'Start my league'}).waitFor({timeout:15000});
  await p.locator('#restore-file').setInputFiles(backupPath);
  await p.getByRole('heading',{name:'Mondays'}).waitFor({timeout:15000});
  const t = await p.locator('body').innerText();
  rec('D2 wipe then restore from backup brings the league back', /Monday 1/.test(t) && /1 completed ranked/.test(t));
}
rec('Z no page errors', errs.length===0, errs.slice(0,3).join(' | '));
} catch(e) { rec('ABORTED', false, String(e).slice(0,400)); }
await b.close(); srv.close();
const failed = R.filter((x) => !x.ok);
console.log(`${R.length - failed.length}/${R.length} checks passed`);
process.exit(failed.length ? 1 : 0);
