"""Focused tests of the research prototype, not production application tests."""
from simulate import fit, wp
import numpy as np,json
from pathlib import Path
checks={}
def check(name,cond,detail):
 checks[name]={'pass':bool(cond),'detail':detail}
base,ok=fit([],8,1);check('equal_baseline',np.all(np.exp(base)==1),'Every unseen skill is zero, rating exp(0)=1.')
lo,_=fit([(0,(0,1,2,3),6,4)],8,1);hi,_=fit([(0,(0,1,2,3),6,0)],8,1)
check('margin',hi[0]>lo[0]>0 and hi[2]<lo[2]<0,{'6-0':np.exp(hi[:4]).tolist(),'6-4':np.exp(lo[:4]).tolist()})
rot=[(0,(0,1,2,3),6,2),(0,(0,2,1,3),6,1),(0,(0,3,1,2),6,3)]
r,_=fit(rot,8,1);check('partnership_split',np.argmax(r)==0,{'ratings':np.exp(r[:4]).tolist()})
old,_=fit(rot,8,2);new,ok=fit(rot+[(1,(2,4,5,6),6,0),(1,(2,5,4,7),6,1),(1,(2,6,5,7),6,2)],8,2)
check('indirect_movement',abs(new[0]-old[0])>1e-5,{'absent_A_before':float(np.exp(old[0])),'absent_A_after':float(np.exp(new[0]))})
check('inactivity_without_new_evidence',np.allclose(r,old,atol=1e-5),'Extra inactive week does not change point estimate.')
repeat,ok=fit(rot,8,1);check('deterministic_replay',np.allclose(r,repeat,atol=1e-10),'Same log and configuration.')
fixed,_=fit([(0,(0,1,2,3),2,6)]+rot[1:],8,1);check('score_correction',not np.allclose(fixed,r),'Replacing one result changes estimates; rebuilding original reproduces original.')
check('disconnected_unplayed_players',np.allclose(r[4:],0),'Unconnected, unplayed players remain at 1.')
check('set_probability_symmetry',abs(wp(.4)+wp(.6)-1)<1e-8 and abs(wp(.5)-.5)<1e-8,'Simplified independent-game prediction.')
print(json.dumps(checks,indent=2));Path(__file__).with_name('checks.json').write_text(json.dumps(checks,indent=2));assert all(c['pass'] for c in checks.values())
