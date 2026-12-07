-- Read-only client API collection. WoW flushes SavedVariables on logout/reload.
local ADDON_VERSION = "1.0.9"
local frame = CreateFrame("Frame")
local pending, entered, loggingOut = false, false, false
local lastDiagnostic = "No capture attempted"
local titleCache = {}
local requestedItems = {}
local slots = {
    {1,"Head"},{2,"Neck"},{3,"Shoulders"},{4,"Shirt"},{5,"Chest"},
    {6,"Waist"},{7,"Legs"},{8,"Feet"},{9,"Wrists"},{10,"Hands"},
    {11,"Finger 1"},{12,"Finger 2"},{13,"Trinket 1"},{14,"Trinket 2"},
    {15,"Back"},{16,"Main Hand"},{17,"Off Hand"},{18,"Ranged"},{19,"Tabard"}
}

local function secret(v)
    if type(issecretvalue) ~= "function" then return false end
    local ok, result = pcall(issecretvalue, v)
    return not ok or result == true
end
local function kind(v,k) return not secret(v) and type(v)==k end
local function str(v) if kind(v,"string") and v~="" then return v end end
local function num(v) if kind(v,"number") and v==v and math.abs(v)<math.huge then return v end end
local function bool(v) if kind(v,"boolean") then return v end end
local function tbl(v) if kind(v,"table") then return v end end
local function tex(v) return num(v) or str(v) end
local function safe(fn,...)
    if type(fn) ~= "function" then return nil end
    local ok,a,b,c,d,e,f,g,h,i,j,k=pcall(fn,...)
    if ok then return a,b,c,d,e,f,g,h,i,j,k end
end
local function now() return num(safe(GetServerTime)) or num(safe(time)) or 0 end

local accessItemIds={16309,277507,17191,11000,13704,12344,7146,6893,12382,18249,11140}
local function accessItems()
    local result={}
    for _,id in ipairs(accessItemIds) do
        local count=num(safe(C_Item and C_Item.GetItemCount,id,false)) or num(safe(GetItemCount,id,false))
        if count and count>=0 then result[id]=count end
    end
    return result
end
-- Read effective character-sheet stats, not item-tooltip estimates.
local function characterStats()
    local stats={}
    local function put(key,v,scale)
        v=num(v)
        if v and v>=0 then stats[key]=v*(scale or 1) end
    end
    local _,strength=safe(UnitStat,"player",1)
    local _,agility=safe(UnitStat,"player",2)
    local _,stamina=safe(UnitStat,"player",3)
    put("strength",strength); put("agility",agility); put("stamina",stamina)
    local maxHealth=num(safe(UnitHealthMax,"player"))
    if maxHealth and maxHealth>0 then put("maxHealth",maxHealth) end
    local _,armor=safe(UnitArmor,"player")
    put("armor",armor)
    local defenseBase,defenseBonus=safe(UnitDefense,"player")
    if num(defenseBase) and num(defenseBonus) then put("defense",defenseBase+defenseBonus) end
    -- Forever exposes the trained base skill separately; do not label it effective defense.
    put("defenseBase",safe(UnitDefenseSkill,"player"))
    put("dodgeChance",safe(GetDodgeChance)); put("parryChance",safe(GetParryChance))
    put("blockChance",safe(GetBlockChance)); put("blockValue",safe(GetShieldBlock))
    local ap,positive,negative=safe(UnitAttackPower,"player")
    if num(ap) and num(positive) and num(negative) then put("attackPower",ap+positive+negative) end
    local _,intellect=safe(UnitStat,"player",4)
    local _,spirit=safe(UnitStat,"player",5)
    put("intellect",intellect); put("spirit",spirit)
    put("healingPower",safe(GetSpellBonusHealing))
    local maxMana=num(safe(UnitPowerMax,"player",0))
    if maxMana and maxMana>0 then put("maxMana",maxMana) end
    local normal,casting=safe(GetManaRegen)
    put("mp5OutOfCasting",normal,5); put("mp5WhileCasting",casting,5)
    if not next(stats) then return nil end
    return stats
end
local function character()
    local fullName,fullRealm=safe(UnitFullName,"player")
    local name,realm,level=str(safe(UnitName,"player")) or str(fullName),str(safe(GetRealmName)) or str(fullRealm) or str(safe(GetNormalizedRealmName)),num(safe(UnitLevel,"player"))
    if not (name and realm and level and level>0) then error("Identity unavailable: name="..tostring(name~=nil)..", realm="..tostring(realm~=nil)..", level="..tostring(level~=nil)) end
    local race,raceToken=safe(UnitRace,"player")
    local class,classToken=safe(UnitClass,"player")
    local xp,xpMax=num(safe(UnitXP,"player")),num(safe(UnitXPMax,"player"))
    local restedXP=num(safe(GetXPExhaustion))
    if not xp or xp<0 or not xpMax or xpMax<=0 or xp>xpMax then xp,xpMax,restedXP=nil,nil,nil end
    if restedXP and restedXP<0 then restedXP=nil end
    return {name=name,realm=realm,level=level,race=str(race),raceToken=str(raceToken),
        class=str(class),classToken=str(classToken),faction=str(safe(UnitFactionGroup,"player")),
        sex=num(safe(UnitSex,"player")),xp=xp,xpMax=xpMax,restedXP=restedXP,attunementItems=accessItems()}
end

-- Capture the actual equipped item tooltip, including enchantments and random bonuses.
local function tooltipLines(data)
    local lines={}
    for _,line in ipairs(tbl(data and data.lines) or {}) do
        local left,right=str(line.leftText),str(line.rightText)
        if left or right then
            lines[#lines+1]={left=left,right=right}
        end
    end
    if #lines>1 then return lines end
end
-- Some client builds provide only classic GameTooltip access rather than C_TooltipInfo.
local scanTooltip
local function hiddenLines(method,...)
    if not scanTooltip then
        scanTooltip=safe(CreateFrame,"GameTooltip","SerenityCharacterJournalScanTooltip",UIParent,"GameTooltipTemplate")
    end
    if not scanTooltip or not scanTooltip.SetOwner or not scanTooltip[method] then return nil end
    scanTooltip:SetOwner(UIParent,"ANCHOR_NONE")
    scanTooltip:ClearLines()
    scanTooltip[method](scanTooltip,...)
    local lines={}
    local count=num(safe(scanTooltip.NumLines,scanTooltip)) or 0
    for i=1,math.min(count,80) do
        local l=_G["SerenityCharacterJournalScanTooltipTextLeft"..i]
        local r=_G["SerenityCharacterJournalScanTooltipTextRight"..i]
        local left=l and str(safe(l.GetText,l))
        local right=r and str(safe(r.GetText,r))
        if left or right then lines[#lines+1]={left=left,right=right} end
    end
    scanTooltip:Hide()
    if #lines>1 then return lines end
end
local function itemTooltip(slotId,link)
    local api=C_TooltipInfo
    local lines=api and (tooltipLines(tbl(safe(api.GetInventoryItem,"player",slotId)))
        or (link and tooltipLines(tbl(safe(api.GetHyperlink,link)))))
    return lines or safe(hiddenLines,"SetInventoryItem","player",slotId)
        or (link and safe(hiddenLines,"SetHyperlink",link))
end
local function spellDescription(id)
    if not id then return nil end
    local description=str(safe(C_Spell and C_Spell.GetSpellDescription,id)) or str(safe(GetSpellDescription,id))
    if description then return description end
    local lines=C_TooltipInfo and tooltipLines(tbl(safe(C_TooltipInfo.GetSpellByID,id)))
        or safe(hiddenLines,"SetSpellByID",id)
    if lines then
        local text={}
        for i=2,#lines do
            local line=lines[i]
            text[#text+1]=(line.left or "")..(line.right and ("  "..line.right) or "")
        end
        return str(table.concat(text,"\n"))
    end
end
local function gear()
    local out,missing,occupied={},0,0
    if not GetInventoryItemID then return out,"unavailable",0 end
    local info=C_Item and C_Item.GetItemInfo or GetItemInfo
    local instant=C_Item and C_Item.GetItemInfoInstant or GetItemInfoInstant
    local detailed=C_Item and C_Item.GetDetailedItemLevelInfo or GetDetailedItemLevelInfo
    local function scan(slotId,slot)
        local ok,raw=pcall(GetInventoryItemID,"player",slotId)
        if not ok or secret(raw) then missing=missing+1; return end
        local id=num(raw)
        if not id or id<=0 then return end
        occupied=occupied+1
        local link=str(safe(GetInventoryItemLink,"player",slotId))
        local name,_,quality,ilvl,_,_,_,_,loc,icon=safe(info,link or id)
        local _,_,_,instantLoc,instantIcon=safe(instant,id)
        name=str(name) or (link and link:match("|h%[(.-)%]|h"))
        ilvl=num(safe(detailed,link or id)) or num(ilvl)
        quality=num(quality) or num(safe(GetInventoryItemQuality,"player",slotId))
        if not name or not quality or not ilvl then
            missing=missing+1
            if C_Item and C_Item.RequestLoadItemDataByID and not requestedItems[id] and not loggingOut then
                requestedItems[id]=true
                safe(C_Item.RequestLoadItemDataByID,id)
            end
        end
        out[#out+1]={slotId=slotId,slot=slot,itemId=id,name=name,link=link,quality=quality,
            itemLevel=ilvl,equipLoc=str(loc) or str(instantLoc),tooltip=safe(itemTooltip,slotId,link),
            icon=tex(icon) or tex(instantIcon) or tex(safe(GetInventoryItemTexture,"player",slotId))}
    end
    if num(safe(GetInventorySlotInfo,"AmmoSlot"))==0 then scan(0,"Ammo") end
    for _,s in ipairs(slots) do scan(s[1],s[2]) end
    return out,missing>0 and "partial" or "ok",occupied
end

local function spellDetails(id)
    if not id then return nil,nil end
    local data=tbl(safe(C_Spell and C_Spell.GetSpellInfo,id))
    if data then return str(data.name),tex(data.iconID) or tex(data.originalIconID) end
    local name,_,icon=safe(GetSpellInfo,id)
    return str(name),tex(icon)
end
local function grid(nodes,key)
    local values,seen={},{}
    for _,n in ipairs(nodes) do
        local v=n[key]
        if v and not seen[v] then seen[v]=true; values[#values+1]=v end
    end
    table.sort(values)
    local step
    for i=2,#values do
        local gap=values[i]-values[i-1]
        if gap>0.5 and (not step or gap<step) then step=gap end
    end
    return values[1] or 0,step or 1
end
local function traitTalents()
    local T=C_Traits
    if not T or not T.GetConfigInfo or not T.GetTreeNodes or not T.GetNodeInfo then return nil end
    local configId=num(safe(C_ClassTalents and C_ClassTalents.GetActiveConfigID))
    if not configId and C_SpecializationInfo then
        local spec=num(safe(C_SpecializationInfo.GetActiveSpecGroup))
        if spec then configId=num(safe(C_SpecializationInfo.GetCombatConfigIDForSpecGroup,spec)) end
    end
    if not configId then return nil end
    local config=tbl(safe(T.GetConfigInfo,configId))
    local treeIds=config and tbl(config.treeIDs)
    if not treeIds or #treeIds==0 then return nil end
    local trees,partial,nodeCount={},false,0
    for _,rawTree in ipairs(treeIds) do
        local treeId=num(rawTree)
        if treeId then
            local groups,byId={},{}
            for _,d in ipairs(tbl(safe(T.GetGroupDisplayInfoByTreeID,treeId)) or {}) do
                if tbl(d) and num(d.groupID) then
                    local g={treeId=treeId,groupId=num(d.groupID),name=str(d.displayName),
                        order=num(d.orderIndex) or #groups+1,points=0,nodes={}}
                    groups[#groups+1]=g; byId[g.groupId]=g
                end
            end
            table.sort(groups,function(a,b) return a.order<b.order end)
            local fallback
            local function groupFor(info)
                for _,id in ipairs(tbl(info.groupIDs) or {}) do
                    if num(id) and byId[id] then return byId[id] end
                end
                if #groups==1 and not fallback then return groups[1] end
                if not fallback then
                    partial=true
                    fallback={treeId=treeId,name="Tree "..treeId,points=0,nodes={}}
                    groups[#groups+1]=fallback
                end
                return fallback
            end
            local ids=tbl(safe(T.GetTreeNodes,treeId))
            if not ids then partial=true end
            for _,rawNode in ipairs(ids or {}) do
                local id=num(rawNode)
                local info=id and tbl(safe(T.GetNodeInfo,configId,id))
                if not info then partial=true
                elseif bool(info.isVisible)~=false then
                    local group=groupFor(info)
                    local ae=tbl(info.activeEntry)
                    local entryId=(ae and num(ae.entryID)) or num(info.activeEntry)
                    local entries=tbl(info.entryIDs)
                    entryId=entryId or (entries and num(entries[1]))
                    local entry=entryId and tbl(safe(T.GetEntryInfo,configId,entryId))
                    local definitionId=entry and num(entry.definitionID)
                    local def=definitionId and tbl(safe(T.GetDefinitionInfo,definitionId))
                    local sid=def and (num(def.spellID) or num(def.overriddenSpellID))
                    local name,icon=spellDetails(sid)
                    local purchased=num(info.ranksPurchased)
                    local rank=num(info.currentRank) or num(info.activeRank) or purchased
                    local node={nodeId=id,spellId=sid,name=(def and str(def.overrideName)) or name,
                        icon=(def and tex(def.overrideIcon)) or icon,rank=rank,purchasedRank=purchased,
                        description=(def and str(def.overrideDescription)) or spellDescription(sid),
                        maxRank=num(info.maxRanks) or (entry and num(entry.maxRanks)),
                        posX=num(info.posX),posY=num(info.posY)}
                    if not node.name or not rank or not node.posX or not node.posY then partial=true end
                    group.points=group.points+(purchased or rank or 0)
                    group.nodes[#group.nodes+1]=node; nodeCount=nodeCount+1
                end
            end
            for _,g in ipairs(groups) do
                if #g.nodes>0 then
                    local x,dx=grid(g.nodes,"posX")
                    local y,dy=grid(g.nodes,"posY")
                    for _,n in ipairs(g.nodes) do
                        if n.posX then n.column=math.floor((n.posX-x)/dx+0.5)+1 end
                        if n.posY then n.tier=math.floor((n.posY-y)/dy+0.5)+1 end
                    end
                    table.sort(g.nodes,function(a,b)
                        if (a.tier or 9999)~=(b.tier or 9999) then return (a.tier or 9999)<(b.tier or 9999) end
                        if (a.column or 9999)~=(b.column or 9999) then return (a.column or 9999)<(b.column or 9999) end
                        return a.nodeId<b.nodeId
                    end)
                    g.order=nil; g.name=g.name or "Tree "..treeId
                    trees[#trees+1]=g
                end
            end
        end
    end
    if nodeCount==0 then return nil end
    return trees,partial and "partial" or "ok","C_Traits"
end
local function legacyTalents()
    local count=num(safe(GetNumTalentTabs))
    if not count or count<1 or not GetNumTalents or not GetTalentInfo then return nil end
    local trees,partial={},false
    for tab=1,count do
        local a,b=safe(GetTalentTabInfo,tab)
        local n=num(safe(GetNumTalents,tab))
        local tree={treeId=tab,name=str(a) or str(b) or "Tree "..tab,points=0,nodes={}}
        if not n then partial=true end
        for i=1,n or 0 do
            local title,icon,tier,column,rank,maxRank=safe(GetTalentInfo,tab,i)
            if num(rank) and str(title) then
                tree.points=tree.points+rank
                tree.nodes[#tree.nodes+1]={nodeId=i,name=title,icon=tex(icon),
                    rank=rank,maxRank=num(maxRank),tier=num(tier),column=num(column),
                    description=(function()
                        local link=str(safe(GetTalentLink,tab,i))
                        local sid=link and tonumber(link:match("spell:(%d+)"))
                        return spellDescription(sid)
                    end)()}
            else partial=true end
        end
        trees[#trees+1]=tree
    end
    return trees,partial and "partial" or "ok","legacy"
end
local function talents()
    local ok,trees,coverage,source=pcall(traitTalents)
    if ok and trees then return trees,coverage,source end
    ok,trees,coverage,source=pcall(legacyTalents)
    if ok and trees then return trees,coverage,source end
    return {},"unavailable","none"
end

local function rememberTitle(id,title,source)
    if title then titleCache[id]={title=title,source=source}; return title,source end
end
local function cachedTitle(id)
    local record=titleCache[id]
    if record then return record.title,record.source end
    -- Only read the game's cache; never request all completed quests from server.
    local Q=C_QuestLog
    if Q and Q.GetTitleForQuestID and
        (not Q.HaveQuestData or bool(safe(Q.HaveQuestData,id))==true) then
        local title=str(safe(Q.GetTitleForQuestID,id))
        if title then return rememberTitle(id,title,"client") end
    end
    -- Verified installed QuestieDB public API. No bundled database or network call.
    local api=LibQuestieDB and LibQuestieDB.Quest
    local title=str(safe(api and api.Get,id,"name"))
    if title then return rememberTitle(id,title,"QuestieDB") end
end
local function completedQuests()
    local ids,records,seen,named,source={}, {}, {},0,"none"
    local invalid=false
    local values=tbl(safe(C_QuestLog and C_QuestLog.GetAllCompletedQuestIDs))
    local function add(id)
        id=num(id)
        if id and id>0 then
            if not seen[id] then seen[id]=true; ids[#ids+1]=id end
        else invalid=true end
    end
    if values then
        source="C_QuestLog.GetAllCompletedQuestIDs"
        for _,id in ipairs(values) do add(id) end
    else
        values=tbl(safe(GetQuestsCompleted))
        if values then
            source="GetQuestsCompleted"
            for id,done in pairs(values) do if done==true then add(id) end end
        end
    end
    if not values then return ids,records,"unavailable",named,source end
    table.sort(ids)
    for _,id in ipairs(ids) do
        local title,titleSource=cachedTitle(id)
        if title then named=named+1 end
        records[#records+1]={id=id,title=title,titleSource=titleSource}
    end
    return ids,records,invalid and "partial" or "ok",named,source
end
local function objectives(id)
    local list=tbl(safe(C_QuestLog and C_QuestLog.GetQuestObjectives,id))
    local result={}
    if not list then return result,false end
    local good=true
    for _,o in ipairs(list) do
        if tbl(o) then
            result[#result+1]={text=str(o.text),type=str(o.type),finished=bool(o.finished),
                numFulfilled=num(o.numFulfilled),numRequired=num(o.numRequired)}
            if not str(o.text) then good=false end
        else good=false end
    end
    return result,good
end
local function activeQuests()
    local Q=C_QuestLog
    if not Q or not Q.GetNumQuestLogEntries or not Q.GetInfo then return {},"unavailable" end
    local entries,count=safe(Q.GetNumQuestLogEntries)
    entries,count=num(entries),num(count)
    if not entries then return {},"unavailable" end
    local result,zone,partial,seen={},nil,false,{}
    local function append(info,zoneName)
        local id=info and num(info.questID)
        if not id or id<=0 then partial=true; return end
        if seen[id] then return end
        seen[id]=true
        local title=str(info.title)
        if title then rememberTitle(id,title,"client") else title=cachedTitle(id) end
        local obs,good=objectives(id)
        local complete=bool(safe(Q.IsComplete,id))
        local daily,weekly=bool(info.isDaily),bool(info.isWeekly)
        local frequency=num(info.frequency)
        if daily==nil and frequency~=nil then daily=frequency==1 end
        if weekly==nil and frequency~=nil then weekly=frequency==2 end
        if not title or not good or complete==nil then partial=true end
        result[#result+1]={id=id,title=title,zone=zoneName,level=num(info.level),
            isComplete=complete,isFailed=bool(safe(Q.IsFailed,id)),isHidden=bool(info.isHidden),
            isDaily=daily,isWeekly=weekly,objectives=obs}
    end
    for index=1,entries do
        local info=tbl(safe(Q.GetInfo,index))
        if not info then partial=true
        elseif bool(info.isHeader)==true then zone=str(info.title)
        else append(info,zone) end
    end
    -- Optional direct ID API on clients that expose it. Only add IDs verified
    -- still in this character's quest log. Do not mutate collapsed headers.
    if count and #result<count then
        local ids=tbl(safe(Q.GetAllQuestIDs))
        local previous=tbl(SerenityCharacterJournalDB)
        local earlier=previous and tbl(previous.quests)
        local candidates={}
        for _,id in ipairs(ids or {}) do if num(id) then candidates[#candidates+1]=id end end
        for _,q in ipairs(earlier and tbl(earlier.active) or {}) do
            if tbl(q) and num(q.id) then candidates[#candidates+1]=q.id end
        end
        for _,id in ipairs(candidates) do
            if not seen[id] then
                local index=num(safe(Q.GetLogIndexForQuestID,id))
                local info=index and index>0 and tbl(safe(Q.GetInfo,index))
                if info and not bool(info.isHeader) and num(info.questID)==id then
                    append(info,nil)
                elseif bool(safe(Q.IsOnQuest,id))==true then
                    append({questID=id},nil)
                    partial=true -- some zone/level/frequency metadata may be absent
                end
            end
        end
        if #result<count then partial=true end
    end
    return result,partial and "partial" or "ok",count
end
local function snapshot(reason)
    local char=character()
    if not char then return nil end
    local version,build,_,interface=safe(GetBuildInfo)
    local diagnostics={}
    local function section(label,fn,...)
        local ok,a,b,c,d,e=pcall(fn)
        if ok then return a,b,c,d,e end
        diagnostics[#diagnostics+1]=label..": "..tostring(a)
        return ...
    end
    local items,gearCoverage,equippedCount=section("gear",gear,{},"unavailable",0)
    local trees,talentCoverage,talentSource=section("talents",talents,{},"unavailable","none")
    local active,activeCoverage,expected=section("active quests",activeQuests,{},"unavailable")
    local completedIds,completed,completedCoverage,named,completedSource=section("completed quests",completedQuests,{},{},"unavailable",0,"none")
    lastDiagnostic=#diagnostics>0 and table.concat(diagnostics,"; ") or "Capture successful"
    local stamp=now()
    local stats=reason~="logout" and characterStats() or nil
    local statsAt=stats and stamp or nil
    local statsCoverage=stats and "partial" or "unavailable"
    if stats then
        local healer=stats.healingPower and stats.maxMana and stats.intellect and stats.spirit and stats.mp5OutOfCasting and stats.mp5WhileCasting
        local tank=stats.maxHealth and stats.armor and stats.stamina and stats.dodgeChance and stats.parryChance and stats.blockChance and stats.blockValue and stats.defense
        if healer or tank then statsCoverage="ok" end
    end
    local gearAt=gearCoverage~="unavailable" and stamp or nil
    local talentAt=talentCoverage~="unavailable" and stamp or nil
    local completedAt=completedCoverage~="unavailable" and stamp or nil
    local activeAt=activeCoverage~="unavailable" and stamp or nil
    -- Teardown may make an API unavailable. Do not erase earlier known data:
    -- carry that section forward with its original timestamp and stale flag.
    local prev=tbl(SerenityCharacterJournalDB)
    local prevChar=prev and tbl(prev.character)
    local prevCov=prev and tbl(prev.coverage)
    local prevQ=prev and tbl(prev.quests)
    if prevChar and prevCov and prevChar.name==char.name and prevChar.realm==char.realm then
        local function known(status) return status=="ok" or status=="partial" or status=="stale" end
        -- Logout tears down stat and power APIs, sometimes returning zeros.
        if not stats and tbl(prev.stats) then
            stats=prev.stats; statsAt=prevCov.statsCapturedAt or prev.exportedAt; statsCoverage="stale"
        end
        -- During PLAYER_LOGOUT and early world entry, some APIs return a
        -- successful but empty result rather than reporting unavailable.
        -- Preserve real prior snapshots instead of interpreting teardown as
        -- unequipping all gear or resetting lifetime quest progression.
        if #items==0 and tbl(prev.gear) and #prev.gear>0 then gearCoverage="unavailable" end
        if #completedIds==0 and prevQ and tbl(prevQ.completedIds) and #prevQ.completedIds>0 then completedCoverage="unavailable" end
        local function objectiveCount(quests)
            local n=0
            for _,q in ipairs(quests or {}) do n=n+#(tbl(q.objectives) or {}) end
            return n
        end
        if prevQ and tbl(prevQ.active) and #prevQ.active>0 then
            if #active==0 and reason=="logout" then activeCoverage="unavailable"
            elseif #active>0 and objectiveCount(active)==0 and objectiveCount(prevQ.active)>0 then
                local priorByID={}
                for _,q in ipairs(prevQ.active) do priorByID[q.id]=q end
                local restored=false
                for _,q in ipairs(active) do
                    local old=priorByID[q.id]
                    if old then
                        if not q.level or q.level<=0 then q.level=old.level end
                        if not q.zone then q.zone=old.zone end
                        if not q.title then q.title=old.title end
                        if tbl(old.objectives) and #old.objectives>0 then
                            q.objectives=old.objectives; q.objectivesStale=true; restored=true
                        end
                    end
                end
                if restored then activeCoverage="stale"; activeAt=prevCov.activeCapturedAt or prev.exportedAt end
            end
        end
        if gearCoverage=="unavailable" and known(prevCov.gear) and tbl(prev.gear) then
            items=prev.gear; gearCoverage="stale"; equippedCount=prevCov.equippedCount
            gearAt=prevCov.gearCapturedAt or prev.exportedAt
        end
        if talentCoverage=="unavailable" and known(prevCov.talents) and tbl(prev.talents) then
            trees=prev.talents; talentCoverage="stale"; talentSource=prevCov.talentSource
            talentAt=prevCov.talentsCapturedAt or prev.exportedAt
        end
        if completedCoverage=="unavailable" and known(prevCov.completedQuests) and prevQ and tbl(prevQ.completedIds) then
            completedIds=prevQ.completedIds; completed=tbl(prevQ.completed) or {}
            completedCoverage="stale"; named=prevCov.completedNamed; completedSource=prevCov.completedSource
            completedAt=prevCov.completedCapturedAt or prev.exportedAt
        end
        if activeCoverage=="unavailable" and known(prevCov.activeQuests) and prevQ and tbl(prevQ.active) then
            active=prevQ.active; activeCoverage="stale"; expected=prevCov.activeExpected
            activeAt=prevCov.activeCapturedAt or prev.exportedAt
        end
    end
    return {schemaVersion=1,addonVersion=ADDON_VERSION,exportedAt=stamp,reason=reason,localDiagnostic=lastDiagnostic,
        clientVersion=str(version),clientBuild=str(build) or num(build),interfaceVersion=num(interface),
        locale=str(safe(GetLocale)),character=char,gear=items,talents=trees,stats=stats,
        quests={completedIds=completedIds,completed=completed,active=active},
        coverage={stats=statsCoverage,statsCapturedAt=statsAt,gear=gearCoverage,equippedCount=equippedCount,talents=talentCoverage,
            talentSource=talentSource,completedQuests=completedCoverage,completedSource=completedSource,
            completedNamed=named,activeQuests=activeCoverage,activeExpected=expected,
            gearCapturedAt=gearAt,talentsCapturedAt=talentAt,completedCapturedAt=completedAt,activeCapturedAt=activeAt}}
end
local function update(reason)
    if not entered and reason~="logout" then return false end
    if reason~="logout" and bool(safe(InCombatLockdown))==true then return false end
    local ok,snap=pcall(snapshot,reason)
    if ok and snap then SerenityCharacterJournalDB=snap; return true end
    lastDiagnostic=ok and "Character data not ready" or tostring(snap)
    if not tbl(SerenityCharacterJournalDB) then SerenityCharacterJournalDB={schemaVersion=1,localDiagnostic=lastDiagnostic} else SerenityCharacterJournalDB.localDiagnostic=lastDiagnostic end
    return false
end
local function schedule(reason,delay)
    if pending or loggingOut then return end
    if C_Timer and C_Timer.After then
        pending=true
        C_Timer.After(delay or 4,function()
            pending=false
            if not loggingOut then update(reason) end
        end)
    else update(reason) end
end
local function restoreTitles()
    local previous=tbl(SerenityCharacterJournalDB)
    local quests=previous and tbl(previous.quests)
    if not quests then return end
    for _,list in ipairs({tbl(quests.completed) or {},tbl(quests.active) or {}}) do
        for _,q in ipairs(list) do
            if tbl(q) and num(q.id) and str(q.title) then
                rememberTitle(q.id,q.title,str(q.titleSource) or "previous")
            end
        end
    end
end
for _,event in ipairs({
    "PLAYER_LOGIN","PLAYER_ENTERING_WORLD","PLAYER_LOGOUT","PLAYER_EQUIPMENT_CHANGED","GET_ITEM_INFO_RECEIVED",
    "PLAYER_TALENT_UPDATE","TRAIT_CONFIG_UPDATED","ACTIVE_TALENT_GROUP_CHANGED","CHARACTER_POINTS_CHANGED",
    "BAG_UPDATE_DELAYED","SPELLS_CHANGED","PLAYER_LEVEL_UP","PLAYER_XP_UPDATE","UPDATE_EXHAUSTION","QUEST_LOG_UPDATE","QUEST_ACCEPTED","QUEST_REMOVED","QUEST_TURNED_IN",
    "QUEST_QUERY_COMPLETE","QUEST_DATA_LOAD_RESULT","PLAYER_REGEN_ENABLED","UNIT_STATS","UNIT_MAXHEALTH","UNIT_RESISTANCES","UNIT_ATTACK_POWER","UNIT_MAXPOWER","UNIT_AURA","COMBAT_RATING_UPDATE","UNIT_SPELL_HASTE"
}) do pcall(frame.RegisterEvent,frame,event) end
frame:SetScript("OnEvent",function(_,event,...)
    if event=="PLAYER_LOGIN" then restoreTitles()
    elseif event=="PLAYER_ENTERING_WORLD" then
        entered=true; schedule("entering-world",2)
        if C_Timer and C_Timer.After then
            C_Timer.After(12,function() if not loggingOut then update("initial-ready") end end)
        end
    elseif event=="PLAYER_LOGOUT" then
        loggingOut=true
        -- PLAYER_LOGOUT also fires for /reload; capture synchronously, no timer.
        update("logout")
    elseif event=="QUEST_TURNED_IN" then
        local id=num(...)
        if id then cachedTitle(id) end
        schedule("quest-change")
    elseif event=="UNIT_STATS" or event=="UNIT_MAXHEALTH" or event=="UNIT_RESISTANCES" or event=="UNIT_ATTACK_POWER" or event=="UNIT_MAXPOWER" or event=="UNIT_AURA" or event=="UNIT_SPELL_HASTE" then
        if ...=="player" then schedule(event:lower()) end
    else schedule(event:lower()) end
end)
SLASH_SERENITYCHARACTERJOURNAL1="/scj"
SlashCmdList.SERENITYCHARACTERJOURNAL=function(msg)
    if str(msg)=="status" then
        print("Serenity Character Journal addon v"..ADDON_VERSION)
        local s=SerenityCharacterJournalDB
        if tbl(s) and tbl(s.coverage) and tbl(s.quests) and tbl(s.gear) and tbl(s.talents) then
            print("Serenity Character Journal: "..#s.gear.." gear items, "..#s.talents..
                " talent groups, "..#s.quests.completedIds.." completed, "..#s.quests.active.." active quests.")
            local gearDetails,talentDetails=0,0
            for _,g in ipairs(s.gear) do if tbl(g.tooltip) and #g.tooltip>0 then gearDetails=gearDetails+1 end end
            for _,tree in ipairs(s.talents) do for _,t in ipairs(tree.nodes or {}) do if str(t.description) then talentDetails=talentDetails+1 end end end
            local c=s.character
            if c.xp and c.xpMax then print("XP: "..c.xp.."/"..c.xpMax.."; rested: "..tostring(c.restedXP or "unavailable")) end
            print("Tooltip data: "..gearDetails.." gear items, "..talentDetails.." talent descriptions.")
            print("Coverage: gear "..s.coverage.gear.."; talents "..s.coverage.talents..
                "; completed quests "..s.coverage.completedQuests.."; active quests "..s.coverage.activeQuests)
        else print("Serenity Character Journal: waiting for character data.") end
        print("SCJ diagnostic: "..lastDiagnostic)
    elseif update("manual") then
        print("Serenity Character Journal: captured. /reload or log out to flush to disk.")
    else print("Serenity Character Journal: snapshot not ready; "..lastDiagnostic) end
end


