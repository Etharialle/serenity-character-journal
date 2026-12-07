"""Run against the actual addon via Lua mocks and parse SavedVariables-shaped text."""
import sys, pathlib, json, tempfile
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
sys.path.insert(0,str(ROOT/"addon/tests"))
from test_addon import runtime
from sync import collect,write_json
def lua_literal(v):
    if isinstance(v,bool):return str(v).lower()
    if isinstance(v,(int,float)):return str(v)
    if isinstance(v,str):return json.dumps(v,ensure_ascii=False)
    return "{"+",".join("["+lua_literal(k)+"]="+lua_literal(x) for k,x in v.items())+"}"
lua=runtime()
lua.execute('fire("PLAYER_LOGIN"); fire("PLAYER_ENTERING_WORLD"); flush(); fire("PLAYER_LOGOUT")')
with tempfile.TemporaryDirectory() as temp:
    base=pathlib.Path(temp)
    file=base/"Account"/"PrivateAccount"/"Server"/"Character"/"SavedVariables"/"SerenityCharacterJournal.lua"
    file.parent.mkdir(parents=True)
    file.write_text("SerenityCharacterJournalDB = "+lua_literal(lua.globals().SerenityCharacterJournalDB),encoding="utf-8")
    result=collect(base)
    char=result["characters"][0]
    assert char["name"]=="Testshaman" and char["className"]=="Shaman"
    assert (char["xp"],char["xpMax"],char["restedXP"])==(12500,50000,2200)
    assert char["client"]["addonVersion"]=="1.0.9"
    assert char["stats"]["healingPower"]==521 and char["stats"]["maxMana"]==4800
    assert abs(char["stats"]["mp5WhileCasting"]-23)<0.001
    assert char["stats"]["maxHealth"]==3050 and char["stats"]["armor"]==1750 and char["stats"]["defense"]==235
    assert char["coverage"]["stats"]=="stale" and char["coverage"]["statsCapturedAt"]==10000
    assert char["attunementItems"]["17191"]==1 and char["attunementItems"]["16309"]==0
    assert len(char["gear"])==2 and len(char["talents"])==3
    assert char["gear"][0]["tooltip"][2]["left"]=="+12 Intellect"
    assert any(t.get("description")=="Description for 601" for t in char["talents"])
    assert len(char["quests"]["completed"])==3 and char["quests"]["completedAvailable"]
    assert char["quests"]["completed"][0]["title"]=="DB Quest"
    assert len(char["quests"]["active"])==3 and char["quests"]["active"][1]["isHidden"]
    assert char["coverage"]["completedCapturedAt"]==10000
    assert "PrivateAccount" not in json.dumps(result)
    path=base/"docs/data/characters.json"
    assert write_json(result,path) and json.loads(path.read_text(encoding="utf-8"))==result
print("PASS: actual mocked addon -> SavedVariables -> sanitized JSON dashboard contract")
