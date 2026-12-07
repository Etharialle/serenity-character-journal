import pathlib, tempfile, unittest, sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
from sync import Parser,sanitize,collect,write_json,merge_previous
SAMPLE=r'''SerenityCharacterJournalDB = {
 ["schemaVersion"]=1, ["exportedAt"]=1795900000,
 ["character"]={["name"]="Example", ["realm"]="Sample", ["class"]="Shaman", ["level"]=45, ["xp"]=1000, ["xpMax"]=12000, ["restedXP"]=500, ["secret"]="omit"},
 ["gear"]={{["slotId"]=16,["name"]="Test Wand",["itemId"]=123,["tooltip"]={{["left"]="+12 Intellect",["private"]="omit"},{["left"]="Head",["right"]="Cloth"}}}},
 ["talents"]={{["name"]="Restoration",["nodes"]={{["name"]="Heal",["rank"]=3,["maxRank"]=5,["description"]="Improves healing."}}}},
 ["quests"]={["completedIds"]={42,15,42},["completed"]={{["id"]=42,["title"]="A quest"}},["active"]={{["id"]=91,["title"]="Active",["isComplete"]=false,["objectives"]={{["text"]="Collect 2/3",["finished"]=false}}}}},
 ["coverage"]={["completedQuests"]=true}
}'''
class SyncTests(unittest.TestCase):
 def test_contract(self):
    c=sanitize(Parser(SAMPLE).parse())
    self.assertEqual(c['className'],'Shaman'); self.assertNotIn('secret',c)
    self.assertEqual((c['xp'],c['xpMax'],c['restedXP']),(1000,12000,500))
    self.assertEqual(c['gear'][0]['itemId'],123)
    self.assertEqual(c['gear'][0]['tooltip'],[{'left':'+12 Intellect'},{'left':'Head','right':'Cloth'}])
    self.assertEqual(c['talents'][0]['description'],'Improves healing.')
    self.assertEqual(c['talents'][0]['tab'],'Restoration')
    self.assertEqual(c['quests']['completed'],[{'id':15},{'id':42,'title':'A quest'}])
    self.assertEqual(c['quests']['active'][0]['objectives'][0]['text'],'Collect 2/3')
    self.assertTrue(c['quests']['completedAvailable'])
 def test_stats(self):
    raw=Parser(SAMPLE).parse()
    raw["stats"]={"healingPower":365,"maxMana":4900,"intellect":250,"spirit":150,"mp5WhileCasting":23.5,"mp5OutOfCasting":90,"maxHealth":3000,"armor":1550,"defense":235,"blockChance":7.25,"dodgeChance":101,"private":99}
    raw["coverage"].update(stats="ok",statsCapturedAt=1795900000)
    current=sanitize(raw)
    self.assertEqual(current["stats"]["healingPower"],365)
    self.assertEqual(current["stats"]["mp5WhileCasting"],23.5)
    self.assertNotIn("private",current["stats"])
    self.assertEqual(current["stats"]["defense"],235)
    self.assertEqual(current["stats"]["maxHealth"],3000)
    self.assertEqual(current["stats"]["blockChance"],7.25)
    self.assertNotIn("dodgeChance",current["stats"])
    raw["stats"]={"maxMana":0,"healingPower":True,"spirit":-1,"intellect":float("inf")}
    missing=sanitize(raw)
    self.assertNotIn("stats",missing)
    merged=merge_previous({"characters":[missing]},{"characters":[current]})
    self.assertEqual(missing["stats"],current["stats"])
    self.assertEqual(missing["coverage"]["stats"],"stale")
 def test_refuses_code(self):
    for s in ('SerenityCharacterJournalDB = os.execute("oops")', SAMPLE+' print("oops")'):
      with self.assertRaises(ValueError): Parser(s).parse()
 def test_paths_and_atomic_export(self):
    with tempfile.TemporaryDirectory() as t:
      base=pathlib.Path(t); path=base/'Account'/'account'/'realm'/'character'/'SavedVariables'/'SerenityCharacterJournal.lua'
      path.parent.mkdir(parents=True); path.write_text(SAMPLE,encoding='utf-8')
      data=collect(base); self.assertEqual(len(data['characters']),1)
      dest=base/'data'/'characters.json'; self.assertTrue(write_json(data,dest)); self.assertFalse(write_json(data,dest))
      path.write_text('corrupt',encoding='utf-8')
      with self.assertRaises(ValueError):collect(base)
      self.assertIn('Example',dest.read_text(encoding='utf-8'))
 def test_comments_and_arrays(self):
    a=Parser('SerenityCharacterJournalDB = { [1]=true, -- comment\n [2]="foo\\nbar", [3]=nil, }').parse()
    self.assertEqual(a,{1:True,2:'foo\nbar',3:None})
if __name__=='__main__':unittest.main()
