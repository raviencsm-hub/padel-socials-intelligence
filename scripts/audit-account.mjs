// Browser audit of account backups in the built personal app (site/). Supabase is intercepted by a
// stand-in, so no real account or network is used.   npm run audit:account
import { chromium } from '@playwright/test';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const srv=http.createServer((q,r)=>{let f=q.url.split('?')[0].replace('/app/','')||'index.html'; const fp=path.join('site',f); if(!fs.existsSync(fp)){r.statusCode=404;return r.end();} r.setHeader('content-type',f.endsWith('.js')?'text/javascript':f.endsWith('.html')?'text/html':'application/octet-stream'); r.end(fs.readFileSync(fp));}).listen(8830);
const URL='http://localhost:8830/app/';
const db={row:null, missing:true, hits:[]};
const b=await chromium.launch();
async function phone(){ const ctx=await b.newContext({viewport:{width:390,height:844}}); const p=await ctx.newPage();
  await ctx.route('https://*.supabase.co/**', async (route)=>{ const req=route.request(); const u=new globalThis.URL(req.url()); const m=req.method(); db.hits.push(m+' '+u.pathname);
    const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
    const J=(s,o)=>route.fulfill({status:s,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(o)});
    if(m==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const body=req.postData()?JSON.parse(req.postData()):{};
    if(u.pathname==='/auth/v1/token'){ if(body.password && body.password!=='correct horse') return J(400,{error_code:'invalid_credentials',msg:'Invalid login credentials'}); return J(200,{access_token:'acc',refresh_token:'ref',expires_in:3600,user:{id:'uid-1',email:'me@example.com'}}); }
    if(u.pathname.startsWith('/rest/v1/mmc_backups')){ if(db.missing) return J(404,{message:'missing'});
      if(m==='GET') return J(200, db.row?[db.row]:[]);
      if(m==='POST'){ db.row={...body,updated_at:new Date().toISOString()}; return J(201,{}); }
      if(m==='PATCH'){ const dev=decodeURIComponent(u.searchParams.get('device').replace('eq.','')); if(!db.row||db.row.device!==dev) return J(200,[]); db.row={...db.row,...body,updated_at:new Date().toISOString()}; return J(200,[{user_id:'uid-1'}]); } }
    if(u.pathname.startsWith('/rest/v1/mmc_backup_versions')) return J(200, db.row?[{id:1,saved_at:db.row.updated_at,summary:db.row.summary,data:db.row.data}]:[]);
    return J(404,{}); });
  return {ctx,p}; }
const R=[]; const ok=(n,c,d='')=>{R.push(!!c); console.log(c?'PASS':'FAIL',n,d);};
const A=await phone(); const p=A.p; const errs=[]; p.on('pageerror',e=>errs.push(e.message));
const tabOf=(pg,name)=>pg.locator('nav.tabbar').getByRole('link',{name,exact:true});
const toData=async(pg)=>{ await tabOf(pg,'More').click(); await pg.getByRole('link',{name:/Your data/}).click(); };
await p.goto(URL); await p.getByRole('button',{name:'Start my league'}).click(); await p.getByText('No session planned').waitFor();
await tabOf(p,'Players').click(); for(const n of ['Ana','Ben']){ await p.getByPlaceholder('Display name').fill(n); await p.getByRole('button',{name:'Add',exact:true}).click(); await p.getByText(n,{exact:true}).waitFor(); }
ok('no account traffic while signed out', db.hits.length===0, String(db.hits.length));
await toData(p); await p.getByRole('heading',{name:'Back up to your account'}).waitFor();
await p.locator('#acct-email').fill('me@example.com'); await p.locator('#acct-password').fill('wrong one'); await p.getByRole('button',{name:'Sign in',exact:true}).click();
ok('wrong password explained', await p.getByText('Email or password is incorrect.').waitFor({timeout:5000}).then(()=>true,()=>false));
await p.locator('#acct-password').fill('correct horse'); await p.getByRole('button',{name:'Sign in',exact:true}).click();
ok('before the SQL is run: clear message, nothing broken', await p.getByText(/not set up yet/).waitFor({timeout:5000}).then(()=>true,()=>false));
db.missing=false;
await p.getByRole('button',{name:'Sign in',exact:true}).click();
ok('signed in and backed up', await p.locator('.pill', {hasText:'Backed up'}).waitFor({timeout:8000}).then(()=>true,()=>false), db.row?.summary);
ok('phone width', (await p.evaluate(()=>document.documentElement.scrollWidth))<=390);
// a change is uploaded automatically after the pause
await tabOf(p,'Players').click(); await p.getByPlaceholder('Display name').fill('Cy'); await p.getByRole('button',{name:'Add',exact:true}).click(); await p.getByText('Cy',{exact:true}).waitFor();
await p.waitForTimeout(4500);
ok('later change uploaded automatically', db.row.data.players.length===3, db.row.summary);
// new phone restores
const B=await phone(); const q=B.p; await q.goto(URL); await q.getByRole('heading',{name:'Restore from your account'}).waitFor();
await q.locator('#acct-email').fill('me@example.com'); await q.locator('#acct-password').fill('correct horse'); await q.getByRole('button',{name:'Sign in',exact:true}).click();
await q.getByText('No session planned').waitFor({timeout:10000}); await tabOf(q,'Players').click(); await q.getByText('Ana',{exact:true}).waitFor({timeout:8000}).catch(()=>{});
ok('new phone: sign in restores the league', (await q.getByText('Cy',{exact:true}).count())>0 && (await q.getByText('Ana',{exact:true}).count())>0);
// old phone now pauses instead of overwriting
await q.getByPlaceholder('Display name').fill('Dee'); await q.getByRole('button',{name:'Add',exact:true}).click(); await q.getByText('Dee',{exact:true}).waitFor(); await q.waitForTimeout(4500);
await p.getByPlaceholder('Display name').fill('Stale'); await p.getByRole('button',{name:'Add',exact:true}).click(); await p.getByText('Stale',{exact:true}).waitFor(); await p.waitForTimeout(4500);
const names=db.row.data.players.map(x=>x.displayName);
ok('old phone did not overwrite the newer copy', names.includes('Dee') && !names.includes('Stale'), names.join(','));
await toData(p);
ok('old phone explains and offers "Use this device"', await p.getByText(/Another device is now saving/).waitFor({timeout:5000}).then(()=>true,()=>false) && (await p.getByRole('button',{name:'Use this device from now on'}).count())>0);
ok('no page errors', errs.length===0, errs.join('|'));
await b.close(); srv.close();
console.log(`${R.filter(Boolean).length}/${R.length} checks passed`);
process.exit(R.every(Boolean) ? 0 : 1);
