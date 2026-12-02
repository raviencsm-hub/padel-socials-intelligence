"""Small executable contract, NOT production rating or matchmaking engines."""
from math import comb, exp, floor, log
from fractions import Fraction

SCORES = [(6,b) for b in range(5)] + [(7,5),(7,6)]
SCORES += [(b,a) for a,b in SCORES.copy()]

def sigmoid(d):
    if d >= 0: return 1/(1+exp(-d))
    z = exp(d); return z/(1+z)

def score_probability(a,b,p,h=None):
    if (a,b) not in SCORES: raise ValueError('illegal set')
    if h is None: h=p
    if not 0<=p<=1 or not 0<=h<=1: raise ValueError('invalid probability')
    if a<b: return score_probability(b,a,1-p,1-h)
    q=1-p
    if a==6: return comb(5+b,b)*p**6*q**b
    if b==5: return comb(10,5)*p**7*q**5
    return comb(10,5)*p**5*q**5*2*p*q*h

def set_probability(p,h=None):
    return sum(score_probability(a,b,p,h) for a,b in SCORES if a>b)

def public_rating(x): return exp(x)

def game_probability(ratings):
    a,b,c,d=map(log,ratings); return sigmoid(a+b-c-d)

def sci(opening,delta,alpha=.5,cap=.3):
    return opening+max(-cap,min(cap,alpha*delta))

def expected_minutes(n,c,minutes):
    return Fraction(min(4*c,4*(n//4))*minutes,n) if n else Fraction(0)

def expected_starts(n,k):
    return Fraction(4*k,n) if n else Fraction(0)

def bucket(value,width): return floor(Fraction(str(value))/Fraction(str(width)))

def basic_fairness(match_debt,time_debt,waiting,starts,protected=False):
    return (int(protected),int(starts==0),bucket(match_debt,.25),bucket(time_debt,5),bucket(waiting,5))

def split_winners(pairing,previous_winners):
    return all(frozenset(pair) not in {frozenset(p) for p in previous_winners} for pair in pairing)

def competition_key(wins,played,differential):
    if played<=0: raise ValueError('no ranked sets')
    return wins,Fraction(wins,played),Fraction(differential,played)
