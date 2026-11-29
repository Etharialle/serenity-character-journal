import copy, json, pathlib, subprocess, unittest
from sync import merge_previous
class CoverageGuardTests(unittest.TestCase):
    def test_recover_empty_teardown(self):
        prior={"characters":[{"name":"Example","realm":"Realm","gear":[{"itemId":1}],"talents":[{"rank":1}],"talentTrees":[],"quests":{"completed":[{"id":2,"title":"Done"}],"active":[{"id":3,"title":"Work","level":49,"objectives":[{"text":"2/3"}]}]},"coverage":{"gearCapturedAt":100,"completedCapturedAt":100,"activeCapturedAt":100}}]}
        new=copy.deepcopy(prior)
        c=new["characters"][0]; c["gear"]=[]; c["quests"]["completed"]=[]; c["quests"]["active"]=[{"id":3,"level":0,"objectives":[]},{"id":4,"objectives":[]}]; c["coverage"]={}
        out=merge_previous(new,prior)["characters"][0]
        self.assertEqual(len(out["gear"]),1);self.assertEqual(out["coverage"]["gear"],"stale")
        self.assertEqual(out["quests"]["completed"][0]["title"],"Done")
        self.assertEqual(out["quests"]["active"][0]["level"],49)
        self.assertEqual(out["quests"]["active"][0]["objectives"][0]["text"],"2/3")
        self.assertTrue(out["quests"]["active"][0]["objectivesStale"])
        self.assertEqual(out["quests"]["active"][1]["objectives"],[])
        self.assertEqual(out["coverage"]["activeCapturedAt"],100)
    def test_good_new_results_win(self):
        c={"name":"A","realm":"B","gear":[{"itemId":1}],"talents":[],"quests":{"completed":[{"id":2}],"active":[{"id":3,"objectives":[{"text":"complete"}]}]},"coverage":{"gear":"ok","completedQuests":"ok","activeQuests":"ok"}}
        prev=copy.deepcopy(c);prev["gear"]=[{"itemId":99}]
        out=merge_previous({"characters":[c]},{"characters":[prev]})["characters"][0]
        self.assertEqual(out["gear"],[{"itemId":1}]);self.assertEqual(out["coverage"]["gear"],"ok")
if __name__=="__main__":unittest.main()
