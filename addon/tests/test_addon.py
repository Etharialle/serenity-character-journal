"""Isolated Lua 5.1 API mocks. Run with python -m pip install lupa, then python test_addon.py."""
from pathlib import Path
from lupa.lua51 import LuaRuntime

ADDON = Path(__file__).resolve().parent.parent / "SerenityCharacterJournal" / "SerenityCharacterJournal.lua"
MOCK = r'''
events={}
timers={}
now=10000
function CreateFrame(kind)
    local f={}
    function f:RegisterEvent(e) events[e]=true end
    function f:SetScript(t,func) handler=func end
    return f
end
function fire(e,...) assert(events[e]); handler(nil,e,...) end
function flush()
    local all=timers; timers={}
    for _,f in ipairs(all) do f() end
end
C_Timer={After=function(_,f) timers[#timers+1]=f end}
SlashCmdList={}
function GetServerTime() return now end
function UnitName() return "Testshaman" end
function GetRealmName() return "Forever Mock" end
function UnitLevel() return 45 end
function UnitStat(unit,index) if index==4 then return 100,250 elseif index==5 then return 80,160 end end
function UnitPowerMax(unit,power) assert(power==0); return 4800 end
function UnitHealthMax() return 3050 end
function UnitArmor() return 1000,1750 end
function UnitDefense() return 225,10 end
function UnitDefenseSkill() return 225 end
function GetDodgeChance() return 7.5 end
function GetParryChance() return 5 end
function GetBlockChance() return 8 end
function GetShieldBlock() return 42 end
function UnitAttackPower() return 200,15,-5 end
function GetSpellBonusHealing() return 521 end
function GetManaRegen() return 18.2,4.6 end
function UnitXP() return 12500 end
function UnitXPMax() return 50000 end
function GetXPExhaustion() return 2200 end
function GetItemCount(id,bank) assert(bank==false); if id==17191 then return 1 else return 0 end end
function UnitRace() return "Troll","Troll" end
function UnitClass() return "Shaman","SHAMAN" end
function UnitFactionGroup() return "Horde" end
function UnitSex() return 2 end
function GetBuildInfo() return "1.16.1","70959","today",16001 end
function GetLocale() return "enUS" end
function InCombatLockdown() return false end
function GetInventorySlotInfo(slot) return 0 end
function GetInventoryItemID(unit,slot) if slot==1 then return 9470 elseif slot==16 then return 7717 end end
function GetInventoryItemLink(unit,slot) if slot==1 then return "|cffa335ee|Hitem:9470:0|h[Test Crown]|h|r" end end
function GetInventoryItemQuality(unit,slot) return 3 end
C_Item={
    GetItemInfo=function(id)
        if id==7717 then return nil end
        return "Test Crown",nil,4,48,42,nil,nil,nil,"INVTYPE_HEAD",1234
    end,
    GetItemInfoInstant=function(id) return id,nil,nil,"INVTYPE_WEAPON",5678 end,
    GetDetailedItemLevelInfo=function(id) if id~=7717 then return 49 end end,
    RequestLoadItemDataByID=function(id) requestedItem=id end
}
C_ClassTalents={GetActiveConfigID=function() return 132 end}
C_Traits={
    GetConfigInfo=function(c) return {treeIDs={100}} end,
    GetGroupDisplayInfoByTreeID=function(t) return {
        {groupID=201,orderIndex=1,displayName="Elemental"},
        {groupID=202,orderIndex=0,displayName="Restoration"}
    } end,
    GetTreeNodes=function() return {301,302,303} end,
    GetNodeInfo=function(c,id)
        local map={
            [301]={groupIDs={201},posX=600,posY=1200,ranksPurchased=3,currentRank=3,maxRanks=5,activeEntry={entryID=401}},
            [302]={groupIDs={201},posX=1200,posY=1200,ranksPurchased=0,currentRank=0,maxRanks=5,entryIDs={402}},
            [303]={groupIDs={202},posX=2400,posY=600,ranksPurchased=1,activeRank=1,maxRanks=1,entryIDs={403}}
        }
        return map[id]
    end,
    GetEntryInfo=function(_,id) return {definitionID=id+100} end,
    GetDefinitionInfo=function(id) return {spellID=id+100} end
}
C_TooltipInfo={GetInventoryItem=function(unit,slot)
    if slot==1 then return {lines={{leftText="Test Crown"},{leftText="Head",rightText="Cloth"},{leftText="+12 Intellect"},{leftText="Equip: Increases healing."}}} end
end}
C_Spell={GetSpellInfo=function(id) return {name="Talent "..id,iconID=999} end,
    GetSpellDescription=function(id) return "Description for "..id end}
LibQuestieDB={Quest={Get=function(id,field) assert(field=="name"); if id==10 then return "DB Quest" end end}}
C_QuestLog={
    GetAllCompletedQuestIDs=function() return {30,10,20,20} end,
    HaveQuestData=function(id) return id==20 end,
    GetTitleForQuestID=function(id) if id==20 then return "Cached Quest" end end,
    GetNumQuestLogEntries=function() return 4,3 end,
    GetInfo=function(i) return ({
        {isHeader=true,title="Desolace"},
        {questID=1001,title="Active A",level=45,frequency=0},
        {questID=1002,title="Active B",level=46,frequency=1,isHidden=true},
        {questID=1003,title="Active C",level=47,frequency=2}
    })[i] end,
    GetQuestObjectives=function(id) return {{text="Parts: 2/5",type="item",finished=false,numFulfilled=2,numRequired=5}} end,
    IsComplete=function(id) return id==1002 end,
    IsFailed=function() return false end,
    RequestLoadQuestByID=function() error("must never request completed quest metadata") end
}
'''

def runtime():
    lua = LuaRuntime(unpack_returned_tuples=True)
    lua.execute(MOCK)
    lua.execute(ADDON.read_text(encoding="utf-8-sig"))
    return lua

def run():
    lua = runtime()
    lua.execute('fire("PLAYER_LOGIN"); fire("PLAYER_ENTERING_WORLD"); flush()')
    lua.execute('''
        local s=SerenityCharacterJournalDB
        assert(s.schemaVersion==1 and s.character.name=="Testshaman" and s.character.classToken=="SHAMAN")
        assert(s.character.xp==12500 and s.character.xpMax==50000 and s.character.restedXP==2200)
        assert(s.addonVersion=="1.0.9")
        assert(s.stats.maxHealth==3050 and s.stats.armor==1750 and s.stats.defense==235 and s.stats.defenseBase==225 and s.stats.dodgeChance==7.5 and s.stats.parryChance==5 and s.stats.blockChance==8 and s.stats.blockValue==42 and s.stats.attackPower==210)
        assert(s.stats.healingPower==521 and s.stats.maxMana==4800 and s.stats.intellect==250 and s.stats.spirit==160)
        assert(math.abs(s.stats.mp5OutOfCasting-91)<0.001 and math.abs(s.stats.mp5WhileCasting-23)<0.001)
        assert(s.coverage.stats=="ok" and s.coverage.statsCapturedAt==10000)
        assert(s.character.attunementItems[17191]==1 and s.character.attunementItems[16309]==0)
        assert(s.interfaceVersion==16001 and s.clientBuild=="70959" and s.exportedAt==10000)
        assert(#s.gear==2 and s.gear[1].itemId==9470 and s.gear[1].itemLevel==49)
        assert(s.gear[1].tooltip[3].left=="+12 Intellect" and s.gear[1].tooltip[2].right=="Cloth")
        assert(s.talents[2].nodes[1].description=="Description for 601")
        assert(s.gear[2].itemId==7717 and s.coverage.gear=="partial" and requestedItem==7717)
        assert(#s.talents==2 and s.talents[1].name=="Restoration" and s.talents[1].points==1)
        assert(s.talents[2].name=="Elemental" and s.talents[2].points==3)
        assert(s.talents[2].nodes[1].rank==3 and s.talents[2].nodes[2].rank==0 and s.talents[2].nodes[2].column==2)
        assert(s.coverage.talents=="ok")
        assert(#s.quests.completedIds==3 and s.quests.completedIds[1]==10 and s.quests.completedIds[3]==30)
        assert(s.quests.completed[1].title=="DB Quest" and s.quests.completed[1].titleSource=="QuestieDB")
        assert(s.quests.completed[2].title=="Cached Quest" and s.quests.completed[3].title==nil)
        assert(s.coverage.completedQuests=="ok" and s.coverage.completedNamed==2)
        assert(#s.quests.active==3 and s.quests.active[2].isHidden==true and s.quests.active[2].isComplete==true)
        assert(s.quests.active[1].isDaily==false and s.quests.active[2].isDaily==true and s.quests.active[3].isWeekly==true)
        assert(s.quests.active[1].zone=="Desolace" and s.quests.active[1].objectives[1].numFulfilled==2)
    ''')
    # Omitted/collapsed log rows: supplement via direct IDs only when game confirms.
    lua.execute('''
        C_QuestLog.GetNumQuestLogEntries=function() return 2,2 end
        C_QuestLog.GetAllQuestIDs=function() return {1001,1003,9999} end
        C_QuestLog.IsOnQuest=function(id) return id==1003 end
        fire("QUEST_LOG_UPDATE"); flush()
        local s=SerenityCharacterJournalDB
        assert(#s.quests.active==2 and s.quests.active[2].id==1003)
        assert(s.coverage.activeQuests=="partial")
    ''')
    # A clean exit/reload captures synchronously even when queued updates exist.
    lua.execute('''
        now=10123
        C_QuestLog.GetAllCompletedQuestIDs=function() return {10,20,30,40} end
        fire("QUEST_TURNED_IN",40)
        fire("PLAYER_LOGOUT")
        local s=SerenityCharacterJournalDB
        assert(s.reason=="logout" and s.exportedAt==10123 and #s.quests.completedIds==4)
        assert(s.coverage.completedCapturedAt==10123 and s.coverage.stats=="stale" and s.coverage.statsCapturedAt==10000)
        flush()
        assert(SerenityCharacterJournalDB.reason=="logout")
    ''')
    # Preserve last known data when game API tears down before PLAYER_LOGOUT.
    lua = runtime()
    lua.execute('''
        fire("PLAYER_LOGIN"); fire("PLAYER_ENTERING_WORLD"); flush()
        now=11000
        C_Traits=nil; C_QuestLog=nil; GetInventoryItemID=nil
        fire("PLAYER_LOGOUT")
        local s=SerenityCharacterJournalDB
        assert(s.reason=="logout" and s.exportedAt==11000)
        assert(s.coverage.gear=="stale" and s.coverage.talents=="stale")
        assert(s.coverage.completedQuests=="stale" and s.coverage.activeQuests=="stale")
        assert(s.coverage.completedCapturedAt==10000 and s.coverage.activeCapturedAt==10000)
        assert(#s.gear==2 and #s.talents==2 and #s.quests.completedIds==3 and #s.quests.active==3)
    ''')
    # Missing data at initial login must not appear as completed zero.
    lua = runtime()
    lua.execute('''
        C_QuestLog=nil; C_Traits=nil; GetInventoryItemID=nil
        fire("PLAYER_LOGIN"); fire("PLAYER_ENTERING_WORLD"); flush()
        local s=SerenityCharacterJournalDB
        assert(s.coverage.completedQuests=="unavailable" and s.coverage.activeQuests=="unavailable")
        assert(s.coverage.gear=="unavailable" and s.coverage.talents=="unavailable")
        assert(s.coverage.completedCapturedAt==nil)
    ''')
    print("PASS: Lua 5.1 addon mocks: 4 scenarios (gear, trait groups, quest IDs/titles/objectives, partial active log, clean logout, stale fallback, unavailable data).")

if __name__ == "__main__":
    run()
