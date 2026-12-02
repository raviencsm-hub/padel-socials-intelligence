import json, math, sys, unittest
from fractions import Fraction
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'reference-engine'))
import math_contract as m
V=json.loads((root/'fixtures/test_vectors.json').read_text())
class ContractTests(unittest.TestCase):
    def test_neutral(self): self.assertEqual(m.public_rating(0),1.0)
    def test_team(self): self.assertAlmostEqual(m.game_probability(V['team_ratings']),.5)
    def test_known_scores(self):
        for a,b,p in V['score_probabilities_at_half']: self.assertAlmostEqual(m.score_probability(a,b,.5),p)
    def test_normalization(self):
        for p in [0,.001,.05,.3,.5,.8,.999,1]:
            for h in [0,.25,p,.75,1]: self.assertAlmostEqual(sum(m.score_probability(a,b,p,h) for a,b in m.SCORES),1)
    def test_symmetry(self):
        for p in [.01,.2,.4,.5,.7,.99]: self.assertAlmostEqual(m.set_probability(p)+m.set_probability(1-p),1)
    def test_equal_set(self): self.assertAlmostEqual(m.set_probability(.5),.5)
    def test_invalid_score(self):
        for a,b in [(6,5),(6,6),(8,6),(-1,6),(0,0)]:
            with self.assertRaises(ValueError): m.score_probability(a,b,.5)
    def test_evidence(self): self.assertGreater(6-6*.5,6-10*.5)
    def test_stable_sigmoid(self):
        self.assertEqual(m.sigmoid(-1000),0); self.assertEqual(m.sigmoid(1000),1)
    def test_minutes(self): self.assertEqual(m.expected_minutes(18,3,240),160); self.assertEqual(m.expected_minutes(0,3,240),0)
    def test_starts(self): self.assertEqual(m.expected_starts(18,3),Fraction(2,3)); self.assertEqual(m.expected_starts(18,3)-1,Fraction(-1,3))
    def test_bucket(self): self.assertEqual(m.bucket(.50,.25),m.bucket(.62,.25)); self.assertEqual(m.bucket(-.01,.25),-1)
    def test_fairness(self):
        self.assertGreater(m.basic_fairness(1.25,22,30,2),m.basic_fairness(.5,12,18,2)); self.assertGreater(m.basic_fairness(-.5,-5,1,3,True),m.basic_fairness(1.25,22,30,2))
    def test_sci(self): self.assertAlmostEqual(math.exp(m.sci(math.log(1.2),.4)),V['sci']['expected_challenge_rating']); self.assertAlmostEqual(m.sci(0,2),.3)
    def test_split(self): self.assertTrue(m.split_winners(V['split']['valid'],V['split']['previous_winners'])); self.assertFalse(m.split_winners(V['split']['invalid'],V['split']['previous_winners']))
    def test_competition(self): self.assertGreater(m.competition_key(5,7,0),m.competition_key(4,5,10))
    def test_weights(self): self.assertAlmostEqual(sum(json.loads((root/'reference-engine/parameters.json').read_text())['matchmaking']['quality_weights'].values()),1)
if __name__=='__main__': unittest.main()
