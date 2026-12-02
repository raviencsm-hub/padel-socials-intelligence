import numpy as np, json, math, argparse
from scipy.special import expit
from scipy.optimize import minimize
from scipy.sparse import coo_matrix, diags, kron, eye
from scipy.sparse.linalg import spsolve
from scipy.stats import spearmanr
from functools import lru_cache
from pathlib import Path
@lru_cache(None)
def sp(k):
 p=k/10000
 @lru_cache(None)
 def f(a,b):
  if a==6 and b==6:return p
  if a>=6 and a-b>=2:return 1.
  if b>=6 and b-a>=2:return 0.
  return p*f(a+1,b)+(1-p)*f(a,b+1)
 return f(0,0)
def wp(p):return sp(int(round(float(p)*10000)))
def fit(log,n,T,dyn=True):
 K=T if dyn else 1; rr=[];cc=[];vv=[];a=[];b=[]
 if not log:return np.zeros(n),True
 for j,(w,ids,s,t) in enumerate(log):
  rr.extend([j]*4);cc.extend([(w if dyn else 0)*n+i for i in ids]);vv.extend([1,1,-1,-1]);a.append(s);b.append(t)
 X=coo_matrix((vv,(rr,cc)),shape=(len(log),K*n)).tocsr();a=np.array(a);num=a+np.array(b)
 def obj(x):
  z=X@x;u=x.reshape(K,n);diff=np.diff(u,axis=0)
  val=.35*np.sum(num*np.logaddexp(0,z)-a*z)+.5*np.sum(u[0]**2)/.5**2
  g=(.35*(X.T@(num*expit(z)-a))).reshape(K,n);g[0]+=u[0]/.5**2
  if K>1:val+=.5*np.sum(diff**2)/.05**2;g[:-1]-=diff/.05**2;g[1:]+=diff/.05**2
  return val,g.ravel()
 diag=np.zeros(K);diag[0]=1/.5**2
 if K>1:diag[:-1]+=1/.05**2;diag[1:]+=1/.05**2
 Q=kron(diags([np.full(K-1,-1/.05**2),diag,np.full(K-1,-1/.05**2)],[-1,0,1],shape=(K,K)),eye(n)).tocsr() if K>1 else eye(n)*4
 x=np.zeros(K*n);ok=False
 for it in range(30):
  val,g=obj(x)
  if np.max(abs(g))<1e-5:ok=True;break
  p=expit(X@x);H=Q+X.T@diags(.35*num*p*(1-p))@X;step=spsolve(H.tocsc(),g);alpha=1.
  while alpha>1e-6 and obj(x-alpha*step)[0]>val:alpha*=.5
  x-=alpha*step
 return x.reshape(K,n)[-1],ok
def environment(seed,W,n,scenario):
 rng=np.random.default_rng(seed);truth=np.empty((W,n));truth[0]=rng.normal(0,.45,n);truth[0]-=truth[0].mean()
 for w in range(1,W):
  truth[w]=truth[w-1]+rng.normal(0,.045,n);truth[w,0]+=.025*(w<16);truth[w,1]-=.02*(w<16)
 env=[]
 for w in range(W):
  size,C=(18,3) if scenario=='typical' else [(18,3),(13,3),(20,3),(12,3),(8,2),(24,4),(16,2),(19,3)][w%8]
  ids=rng.choice(np.arange(n if w>=4 else n-2),size,replace=False);s=np.full(n,999.);e=np.full(n,-1.);s[ids]=0;e[ids]=240
  if scenario!='typical':
   for i in ids:
    if rng.random()<.13:s[i]=rng.choice([20,40,60])
    if rng.random()<.13:e[i]=rng.choice([150,180,210])
  cut=[240]*C
  if scenario!='typical' and w%7==5:cut[-1]=150
  env.append((s,e,cut))
 return truth,env
def play(rng,skill,ids):
 p=expit(skill[ids[0]]+skill[ids[1]]-skill[ids[2]]-skill[ids[3]]+rng.normal(0,.45));a=b=0
 while True:
  if rng.random()<p:a+=1
  else:b+=1
  if (max(a,b)>=6 and abs(a-b)>=2) or max(a,b)==7:break
 return a,b,float(np.clip(5+2.6*(a+b)+rng.normal(0,4),12,49))
def session(w,skill,env,r,rng,policy,opening):
 s,e,cut=env;n=len(skill);C=len(cut);t=0.;active={};lp=np.full(n,-1);lw=np.zeros(n,bool);played=np.zeros(n);mins=np.zeros(n);em=np.zeros(n);et=np.zeros(n);wait=np.zeros(n);skip=np.zeros(n,int);form=np.zeros(n);pairs={};log=[];waits=[];split=den=close=balanced=starts=viol=maxskip=0;used=0.;initial=np.zeros(n)
 while t<=240+1e-8:
  for c,(end,ids,a,b) in list(active.items()):
   if end<=t+1e-8:
    del active[c]
    if a>=0:
     log.append((w,ids,a,b));p=expit(r[ids[0]]+r[ids[1]]-r[ids[2]]-r[ids[3]]);d=a/(a+b)-p
     for j,i in enumerate(ids):lp[i]=ids[j^1];lw[i]=(a>b) if j<2 else (b>a);form[i]+=d if j<2 else -d
  if t>=240-1e-8:break
  avail=(s<=t+1e-8)&(e>t+1e-8);busy={i for _,ids,_,_ in active.values() for i in ids};free=[c for c in range(C) if c not in active and cut[c]-t>=38];elig=[int(i) for i in np.flatnonzero(avail) if i not in busy and e[i]-t>=38];k=min(len(free),len(elig)//4)
  if k:
   debt=em-played;td=et-mins
   if policy=='random':order=sorted(elig,key=lambda i:rng.random())
   elif policy=='winner_first':order=sorted(elig,key=lambda i:(-int(lw[i]),-wait[i],rng.random()))
   else:order=sorted(elig,key=lambda i:(-int(skip[i]>=2),-int(skip[i]) if policy=='adaptive_joint' and skip[i]>=2 else 0,-int(played[i]==0),-math.floor(debt[i]/.25),-math.floor(td[i]/5),-math.floor(wait[i]/5),-int(lw[i]),opening[i],rng.random()))
   sel=order[:4*k]
   for i in set(elig)-set(sel):skip[i]+=1;maxskip=max(maxskip,int(skip[i]))
   for i in sel:skip[i]=0
   if policy in ('adaptive','adaptive_joint'):
    ch=r+.35*np.tanh(form);sel=sorted(sel,key=lambda i:ch[i]);
    if starts%8==0 and len(sel)>=8:sel[2],sel[4]=sel[4],sel[2]
   elif policy=='fair_random':rng.shuffle(sel)
   # Joint local search: all chosen players keep entitlement. Swap across courts within the already-selected set. Winning-pair separation dominates.
   if policy=='adaptive_joint':
    def pairscore(ids):
     rep=sum(lp[ids[x]]==ids[x+1] and lw[ids[x]] for x in [0,2]);loserep=sum(lp[ids[x]]==ids[x+1] and not lw[ids[x]] for x in [0,2]);cnt=sum(pairs.get(tuple(sorted(ids[x:x+2])),0) for x in [0,2]);z=r[ids[0]]+r[ids[1]]-r[ids[2]]-r[ids[3]];return 100*rep+0.1*loserep+2.5*abs(z)+.025*cnt
    def groupcost(g):
     a,b,d,f=g;return min(pairscore(ids) for ids in [(a,b,d,f),(a,d,b,f),(a,f,b,d)])+.6*float(np.ptp(ch[g]))
    def total(v):return sum(groupcost(v[j:j+4]) for j in range(0,len(v),4))
    value=total(sel)
    for _ in range(4):
     best=value;choice=None
     for x in range(len(sel)):
      for y in range(x+1,len(sel)):
       if x//4==y//4:continue
       a=sel.copy();a[x],a[y]=a[y],a[x];v=total(a)
       if v<best-1e-8:best=v;choice=a
     if choice is None:break
     sel=choice;value=best
   for j,c in enumerate(free[:k]):
    a,b,d,f=sel[4*j:4*j+4];opts=[(a,b,d,f),(a,d,b,f),(a,f,b,d)]
    def cost(ids):
     repeat=sum(lp[ids[x]]==ids[x+1] and lw[ids[x]] for x in [0,2]);cnt=sum(pairs.get(tuple(sorted(ids[x:x+2])),0) for x in [0,2]);z=r[ids[0]]+r[ids[1]]-r[ids[2]]-r[ids[3]]
     return 10*repeat+(abs(z) if policy=='adaptive' else 0)+.12*cnt
    ids=min(opts,key=cost) if policy in ('adaptive','adaptive_joint','fair_random') else opts[int(rng.integers(3))]
    for j2,i in enumerate(ids):
     if lw[i] and lp[i]>=0:den+=1;split+=int(lp[i]!=ids[j2^1])
    for x in [0,2]:key=tuple(sorted(ids[x:x+2]));pairs[key]=pairs.get(key,0)+1
    a,b,dur=play(rng,skill,ids);actual=min(dur,cut[c]-t,min(e[list(ids)])-t);complete=dur<=actual+1e-9;active[c]=(t+actual,ids,a if complete else -1,b if complete else -1)
    em[avail]+=4/avail.sum();played[list(ids)]+=1
    for i in ids:waits.append(wait[i]);wait[i]=0
    if t<1e-8:initial[list(ids)]=1
    starts+=1;used+=actual;close+=int(complete and min(a,b)>=4);balanced+=int(abs(wp(expit(skill[ids[0]]+skill[ids[1]]-skill[ids[2]]-skill[ids[3]]))-.5)<=.15);viol+=int(len(set(ids))!=4 or any(i in busy for i in ids));busy.update(ids)
  nt=min([240]+[f for f,*_ in active.values() if f>t+1e-8]+[float(x) for x in np.r_[s,e,cut] if t+1e-8<x<=240]);dt=nt-t;cap=min(4*sum(x>t for x in cut),4*(int(avail.sum())//4))
  if avail.sum():et[avail]+=dt*cap/avail.sum()
  for i in np.flatnonzero(avail):
   if i in busy:mins[i]+=dt
   else:wait[i]+=dt
  t=nt
 present=s<999;full=(s==0)&(e==240)
 return log,dict(util=used/sum(cut),close=close/max(1,len(log)),true_balanced=balanced/max(1,starts),matches=len(log),incomplete=starts-len(log),mae_time=float(np.mean(abs((mins-et)[present]))),mae_matches=float(np.mean(abs((played-em)[present]))),spread_full=float(np.ptp(played[full])) if full.any() else 0,max_wait=max(waits+list(wait[present])),max_skip=maxskip,split=split/max(1,den),violations=viol,zero_play=int(np.sum(present&(played==0))),avg_wait=float(np.mean(waits)) if waits else 0),initial

def evaluate(log,truth,n,W):
 hist=[];r={k:np.zeros(n) for k in ['elo','score_elo','static','dynamic']};rec=[];conv=[]
 for w in range(W):
  games=[x for x in log if x[0]==w];loss={}
  for k,v in r.items():
   if games:
    q=np.clip([wp(expit(v[i[0]]+v[i[1]]-v[i[2]]-v[i[3]])) for _,i,a,b in games],1e-8,1-1e-8);y=np.array([a>b for _,i,a,b in games]);loss[k]=float(np.mean(-(y.astype(float))*np.log(q)-(~y)*np.log(1-q)))
  for _,ids,a,b in games:
   for k in ['elo','score_elo']:
    v=r[k];p=expit(v[ids[0]]+v[ids[1]]-v[ids[2]]-v[ids[3]]);d=(.06 if k=='elo' else .1)*((float(a>b)-wp(p)) if k=='elo' else (a/(a+b)-p));v[list(ids[:2])]+=d;v[list(ids[2:])]-=d
  hist+=games
  for k in ['static','dynamic']:r[k],ok=fit(hist,n,w+1,k=='dynamic');conv.append(ok)
  count=np.bincount([i for _,ids,a,b in hist for i in ids],minlength=n);mask=count>=3;rec.append(dict(week=w+1,loss=loss,rho={k:float(spearmanr(v[mask],truth[w][mask]).statistic) for k,v in r.items()},games=len(games)))
 return rec,conv

def main(seeds,W):
 n=26;runs=[]
 for seed in range(seeds):
  for scenario in ['typical','mixed']:
   truth,env=environment(100+seed,W,n,scenario)
   for policy in ['random','winner_first','fair_random','adaptive','adaptive_joint']:
    log=[];r=np.zeros(n);opening=np.zeros(n);stats=[];rng=np.random.default_rng(500+seed);conv=[]
    for w in range(W):
     l,s,opening=session(w,truth[w],env[w],r,rng,policy,opening);log+=l;stats.append(s)
     if policy in ('adaptive','adaptive_joint'):r,ok=fit(log,n,w+1,True);conv.append(ok)
    rec,cc=evaluate(log,truth,n,W) if policy in ('adaptive','adaptive_joint') else ([],[]);runs.append(dict(seed=seed,scenario=scenario,policy=policy,stats=stats,rating=rec,convergence=conv+cc))
  print('seed',seed,'done',flush=True)
 result={}
 for h in [4,12,52]:
  if h>W:continue
  result[str(h)]={}
  for s in ['typical','mixed']:
   result[str(h)][s]={}
   for p in ['random','winner_first','fair_random','adaptive','adaptive_joint']:
    rr=[r for r in runs if r['scenario']==s and r['policy']==p];ss=[x for r in rr for x in r['stats'][:h]];agg={k:float(np.mean([x[k] for x in ss])) for k in ss[0]};agg.update(worst_wait=max(x['max_wait'] for x in ss),worst_skip=max(x['max_skip'] for x in ss),total_violations=sum(x['violations'] for x in ss),total_zero_play=sum(x['zero_play'] for x in ss),sessions=len(ss))
    if p in ('adaptive','adaptive_joint'):
     agg['rho']={k:float(np.mean([r['rating'][h-1]['rho'][k] for r in rr])) for k in rr[0]['rating'][h-1]['rho']};agg['loss']={k:float(np.average([v['loss'][k] for r in rr for v in r['rating'][:h]],weights=[v['games'] for r in rr for v in r['rating'][:h]])) for k in agg['rho']};agg['fit_failures']=sum(not x for r in rr for x in r['convergence'])
    result[str(h)][s][p]=agg
 p=Path(__file__).parent;(p/'raw_results.json').write_text(json.dumps(runs,indent=2));(p/'summary.json').write_text(json.dumps(result,indent=2));print('completed')
if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('--seeds',type=int,default=4);a.add_argument('--weeks',type=int,default=52);x=a.parse_args();main(x.seeds,x.weeks)
