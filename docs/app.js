"use strict";
const byId = id => document.getElementById(id);
const array = value => Array.isArray(value) ? value : (value && typeof value === "object" ? Object.values(value) : []);
const value = (v, fallback = "") => v === null || v === undefined || v === "" ? fallback : String(v);
const num = v => Number.isFinite(Number(v)) && v !== "" && v !== null && v !== undefined ? Number(v) : null;
const count = n => n === null ? "—" : Number(n).toLocaleString();
const bool = v => v === true || v === 1 || v === "1" || v === "true";
const element = (tag, className, content) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
};
const placeholder = (parent, content) => parent.replaceChildren(element("div", "placeholder", content));
const slots = [
  [1,"Head"],[2,"Neck"],[3,"Shoulders"],[15,"Back"],[5,"Chest"],[4,"Shirt"],[19,"Tabard"],[9,"Wrists"],
  [10,"Hands"],[6,"Waist"],[7,"Legs"],[8,"Feet"],[11,"Finger 1"],[12,"Finger 2"],[13,"Trinket 1"],[14,"Trinket 2"],
  [16,"Main hand"],[17,"Off hand"],[18,"Ranged / Relic"]
];
const shortSlot = {Head:"HD",Neck:"NK",Shoulders:"SH",Back:"BK",Chest:"CH",Shirt:"ST",Tabard:"TB",Wrists:"WR",Hands:"HN",Waist:"WT",Legs:"LG",Feet:"FT","Finger 1":"F1","Finger 2":"F2","Trinket 1":"T1","Trinket 2":"T2","Main hand":"MH","Off hand":"OH","Ranged / Relic":"RG"};
let data = [], current = null, completed = [], filtered = [], page = 0;
let iconIndex = Object.create(null);
let attunementCatalog=null;
const PAGE_SIZE = 35;
function key(c) { return value(c.name,"Unknown") + "@" + value(c.realm,""); }
function qualityColor(n) {return num(n) === null ? "" : String(n);}
function coverage(c,k){return c.coverage?.[k]||"unreported"}
function coverageNote(c,k){const v=coverage(c,k),field={gear:"gearCapturedAt",talents:"talentsCapturedAt",completedQuests:"completedCapturedAt",activeQuests:"activeCapturedAt"}[k];const when=field&&c.coverage?.[field];return v==="stale"?" (older snapshot"+(when?" · "+timestamp(when):"")+")":v==="partial"?" (partial)":v==="unavailable"?" (unavailable)":"";}
function spentPoints(c){const trees=array(c.talentTrees);return trees.length&&trees.every(t=>num(t.points)!==null)?trees.reduce((n,t)=>n+num(t.points),0):talents(c).reduce((n,t)=>n+(num(t.rank)||0),0);}
function icon(parent, fallback, raw) {
  // Resolve game FileDataIDs to icon filenames. Never load arbitrary external URLs from exports.
  parent.textContent=fallback;
  const key=value(raw);
  const local=/^(?:\.\/assets\/|assets\/)/i.test(key)?key:null;
  let candidates=[];
  if(local){
    try{
      const src=new URL(local,location.href);
      if(src.origin===location.origin&&src.pathname.startsWith(new URL("./assets/",location.href).pathname))candidates.push(src.href);
    }catch(_){}
  }else{
    const mapped=/^\d+$/.test(key)?iconIndex[key]:key.match(/^interface[\\/]icons[\\/]([a-z0-9_-]+)(?:\.blp)?$/i)?.[1];
    if(typeof mapped==="string"&&/^[a-z0-9_-]+$/i.test(mapped)){
      const filename=mapped.toLowerCase()+".jpg";
      candidates=["https://render.worldofwarcraft.com/us/icons/56/"+filename,"https://wow.zamimg.com/images/wow/icons/large/"+filename];
    }
  }
  if(!candidates.length)return;
  const img=element("img");img.alt="";img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";
  let index=0;
  img.addEventListener("error",()=>{
    if(++index<candidates.length)img.src=candidates[index];
    else parent.replaceChildren(document.createTextNode(fallback));
  });
  img.src=candidates[0];parent.replaceChildren(img);
}
function reference(kind,id,label,cls) {
  const n=num(id); if(n===null || n<=0 || !Number.isInteger(n))return element("span",cls,label);
  const a=element("a",cls,label);a.href="https://www.wowhead.com/forever/"+kind+"="+n;a.target="_blank";a.rel="noopener noreferrer";return a;
}
function metric(label, n) {
  const box=element("div","metric");box.append(element("strong","",typeof n === "number" ? count(n) : n),element("span","",label));return box;
}
function normalizedGear(c) {
  const input=array(c.gear).filter(x=>x && typeof x==="object");
  // Prefer canonical slot IDs, but include unexpected export-specific slots without loss.
  if (!input.length) return [];
  const remaining=[...input], result=[];
  for (const [id,label] of slots) {
    const i=remaining.findIndex(x=>num(x.slotId)===id || value(x.slot).toLowerCase()===label.toLowerCase());
    if (i>=0) result.push({...remaining.splice(i,1)[0],slot:label,slotId:id});
    else result.push({slot:label,slotId:id,empty:true});
  }
  return result.concat(remaining);
}
function equipped(g) { return !g.empty && !!(g.name || g.itemId || g.link); }
// Keep all exported tooltip text inert; strip the game's visual escape codes.
const plain = s => value(s).replace(/\|c(?:[a-f0-9]{8}|n[A-Za-z0-9_]+:)/gi,"").replace(/\|r/g,"").replace(/\|H[^|]*\|h(.*?)\|h/g,"$1").replace(/\|[TA][^|]*\|[ta]/g,"").replace(/\|n/g,"\n");
const tip = element("div","wow-tooltip");
tip.id="wow-tooltip";tip.setAttribute("role","tooltip");tip.hidden=true;document.body.append(tip);
let tipAnchor=null, tipPinned=false;
function hideTip(){if(tipAnchor)tipAnchor.removeAttribute("aria-describedby");tip.hidden=true;tipAnchor=null;tipPinned=false;}
function placeTip(){
  if(!tipAnchor||tip.hidden)return;
  const r=tipAnchor.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight;
  let x=Math.min(Math.max(8,r.left),Math.max(8,innerWidth-w-8));
  let y=r.bottom+8;
  if(y+h>innerHeight-8)y=r.top-h-8;
  y=Math.max(8,Math.min(y,innerHeight-h-8));
  tip.style.left=x+"px";tip.style.top=y+"px";
}
function showTip(anchor,build,pin=false){
  if(tipAnchor&&tipAnchor!==anchor)tipAnchor.removeAttribute("aria-describedby");
  tipAnchor=anchor;tipPinned=pin;tip.replaceChildren(...build());tip.hidden=false;
  anchor.setAttribute("aria-describedby",tip.id);placeTip();
}
function bindTip(anchor,build,button=anchor){
  anchor.classList.add("has-tooltip");
  anchor.addEventListener("pointerenter",e=>{if(e.pointerType!=="touch"&&!tipPinned)showTip(anchor,build);});
  anchor.addEventListener("pointerleave",()=>{if(tipAnchor===anchor&&!tipPinned&&!anchor.contains(document.activeElement))hideTip();});
  anchor.addEventListener("focusin",()=>{if(!tipPinned)showTip(anchor,build);});
  anchor.addEventListener("focusout",e=>{if(tipAnchor===anchor&&!tipPinned&&!anchor.contains(e.relatedTarget))hideTip();});
  button.addEventListener("click",e=>{e.stopPropagation();if(tipAnchor===anchor&&tipPinned)hideTip();else showTip(anchor,build,true);});
}
document.addEventListener("pointerdown",e=>{if(tipAnchor&&!tipAnchor.contains(e.target)&&!tip.contains(e.target))hideTip();});
document.addEventListener("keydown",e=>{if(e.key==="Escape")hideTip();});
window.addEventListener("resize",()=>{if(tipPinned)placeTip();else hideTip();});
window.addEventListener("scroll",()=>{if(tipPinned)placeTip();else hideTip();},{passive:true,capture:true});
function gearTip(g,name){
  const heading=element("strong","item-name",name);heading.dataset.quality=qualityColor(g.quality);
  const nodes=[heading],lines=array(g.tooltip).filter(line=>line&&typeof line==="object");
  if(num(g.itemLevel)>0)nodes.push(element("div","tip-muted","Item level "+g.itemLevel));
  if(lines.length){
    for(const [i,line] of lines.entries()){
      const left=plain(line.left),right=plain(line.right);
      if(i===0&&left===name&&!right)continue;
      const row=element("div","tip-line");
      if(left.startsWith("Equip:")||left.startsWith("Chance on hit:")||left.startsWith("Use:")||left.startsWith("+"))row.classList.add("tip-stat");
      row.append(element("span","",left));if(right)row.append(element("span","",right));nodes.push(row);
    }
  }else nodes.push(element("div","tip-muted","Detailed stats not yet captured from the game. Reload the updated addon to populate them."));
  return nodes;
}
function talentTip(t,name){
  const rank=num(t.rank),max=num(t.maxRank);
  const nodes=[element("strong","tip-title",name),element("div","tip-muted","Rank "+(rank??"—")+(max===null?"":"/"+max))];
  if(t.description)nodes.push(element("div","tip-description",plain(t.description)));
  else nodes.push(element("div","tip-muted","Description not yet captured from the game. Reload the updated addon to populate it."));
  return nodes;
}
function renderGear(c) {
  const target=byId("gear"),gear=normalizedGear(c);
  const filled=gear.filter(equipped);
  byId("gear-summary").textContent=gear.length ? count(filled.length)+" equipped"+coverageNote(c,"gear") : "Data not recorded";
  if (!gear.length) {placeholder(target,"Equipment data is not available in this snapshot."); return;}
  const nodes=gear.map(g=>{
    const row=element("article","gear-row");
    const slot=value(g.slot, "Slot "+value(g.slotId,"?"));
    const square=element("div","item-icon"); icon(square,shortSlot[slot]||slot.slice(0,2).toUpperCase(),g.icon);
    square.dataset.quality=qualityColor(g.quality);
    const label=element("div");
    const itemName=value(g.name, g.itemId ? "Item #"+g.itemId : (g.link?.match(/\[([^\]]+)\]/)?.[1] || (g.link ? "Equipped item" : "Empty")));
    const name=reference("item",g.itemId,itemName,"item-name");name.dataset.quality=qualityColor(g.quality);
    label.append(element("div","slot",slot),name);
    if(g.itemId)label.append(element("div","item-id","#"+g.itemId));
    const lvl=num(g.itemLevel);
    row.append(square,label,element("span","ilvl",lvl!==null && lvl>0 ? "iLvl "+lvl : ""));
    if(equipped(g)){
      const info=element("button","tip-trigger","i");info.type="button";info.setAttribute("aria-label","Show stats for "+itemName);
      const right=row.lastElementChild;right.append(info);
      bindTip(row,()=>gearTip(g,itemName),info);
    }
    return row;
  });
  target.replaceChildren(...nodes);
}
function talents(c) {
  const source=array(c.talents).filter(x=>x&&typeof x==="object");
  return source.flatMap(t=>Array.isArray(t.talents) ? t.talents.map(item=>({...item,tab:t.name||t.tab})) : [t]);
}
function renderTalents(c) {
  const target=byId("talent-trees"),list=talents(c),spent=spentPoints(c);
  byId("talent-summary").textContent=list.length ? count(spent)+" points recorded"+coverageNote(c,"talents") : "Data not recorded";
  if (!list.length) {placeholder(target,"No talent information was recorded. The client may not expose this information until the character finishes loading.");return;}
  const groups=new Map();
  for (const t of list) {
    const name=value(t.tabName || t.treeName || t.tab || t.tree,"Talents");
    if(!groups.has(name))groups.set(name,[]);
    groups.get(name).push(t);
  }
  target.replaceChildren(...Array.from(groups,([name,items])=>{
    const tree=element("article","tree"),header=element("div","tree-header");
    const treePoints=num(array(c.talentTrees).find(t=>t.name===name)?.points); header.append(element("strong","",name),element("span","",(treePoints??items.reduce((sum,t)=>sum+(num(t.rank)||0),0))+" pts"));tree.append(header);
    items.sort((a,b)=>(num(a.tier)||0)-(num(b.tier)||0)||(num(a.column)||0)-(num(b.column)||0)||value(a.name).localeCompare(value(b.name)));
    const positioned=items.filter(t=>Number.isInteger(num(t.tier))&&num(t.tier)>0&&num(t.tier)<=24&&Number.isInteger(num(t.column))&&num(t.column)>0&&num(t.column)<=16);
    if(positioned.length>1) {
      const grid=element("div","talent-position-grid");grid.setAttribute("role","group");grid.setAttribute("aria-label",name+" tree positions");
      const columns=Math.max(4,...positioned.map(t=>num(t.column)));
      grid.style.gridTemplateColumns="repeat("+columns+", minmax(35px, 1fr))";
      for (const t of positioned) {
        const rank=num(t.rank),max=num(t.maxRank);
        const cell=element("div","talent-position"+(rank>0?" spent":""));
        cell.style.gridRow=String(num(t.tier));cell.style.gridColumn=String(num(t.column));
        const label=value(t.name,"Unnamed talent")+" "+(rank===null?"—":max===null?String(rank):rank+"/"+max);
        cell.tabIndex=0;cell.setAttribute("role","button");cell.setAttribute("aria-label",label);
        bindTip(cell,()=>talentTip(t,value(t.name,"Unnamed talent")));
        cell.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();cell.click();}});
        const square=element("div","talent-icon");icon(square,value(t.name,"?").slice(0,2).toUpperCase(),t.icon);
        cell.append(square,element("span","talent-rank",rank===null?"—":max===null?String(rank):rank+"/"+max));
        grid.append(cell);
      }
      tree.append(grid);
    }
    for(const t of items) {
      const rank=num(t.rank),max=num(t.maxRank),row=element("div","talent-row"+(rank===0?" unspent":""));
      const square=element("div","talent-icon");icon(square,t.name?String(t.name).slice(0,1).toUpperCase():"?",t.icon);
      const title=element("span","talent-title",value(t.name,"Unnamed talent"));
      const rankText=rank===null?"—":max===null?String(rank):rank+"/"+max;
      row.tabIndex=0;row.setAttribute("role","button");row.setAttribute("aria-label",value(t.name,"Unnamed talent")+" "+rankText);
      bindTip(row,()=>talentTip(t,value(t.name,"Unnamed talent")));
      row.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();row.click();}});
      row.append(square,title,element("span","talent-rank",rankText));tree.append(row);
    }
    return tree;
  }));
}
function activeQuests(c) {
  return array(c.quests?.active ?? c.activeQuests).filter(q=>q && typeof q==="object");
}
function renderActive(c) {
  const target=byId("active-quests"),list=activeQuests(c);
  byId("active-summary").textContent=count(list.length)+" captured"+coverageNote(c,"activeQuests");
  if(!list.length) {placeholder(target,(c.quests?.activeAvailable===false||coverage(c,"activeQuests")==="unavailable")?"Active quest log data is unavailable in this snapshot.":"No active quests were recorded.");return;}
  const nodes=list.map(q=>{
    const article=element("article","quest"),header=element("div","quest-header"),details=element("div");
    const title=value(q.title||q.name,q.id?"Quest #"+q.id:"Unknown quest");
    const heading=element("h3","quest-title");heading.append(reference("quest",q.id,title,"quest-ref"));details.append(heading,element("div","quest-context",[q.id?"#"+q.id:null,num(q.level)>0?"Level "+q.level:null,q.zone||q.header,q.isDaily?"Daily":null,q.isWeekly?"Weekly":null].filter(Boolean).join(" · ")));
    const finished=bool(q.complete)||bool(q.completed)||bool(q.isComplete)||bool(q.readyForTurnIn);
    const failed=q.complete===-1||bool(q.failed)||bool(q.isFailed);
    const badge=element("span","badge "+(finished?"done":failed?"":"progress"),failed?"Failed":finished?"Ready to turn in":q.complete===null||q.complete===undefined?"Status unknown":"In progress");
    header.append(details,badge);article.append(header);
    const objectiveList=array(q.objectives),ul=element("ul","objectives");
    if(!objectiveList.length) {ul.append(element("li","", "No objective details available."));}
    for(const o of objectiveList) {
      const obj=typeof o==="object"&&o?o:{text:o};
      const done=bool(obj.finished)||bool(obj.complete)||bool(obj.completed);
      const item=element("li",done?"done":"");
      item.append(element("span","objective-symbol",done?"✓":"○"),element("span","",value(obj.text??obj.description,"Objective")));ul.append(item);
    }
    article.append(ul);return article;
  });target.replaceChildren(...nodes);
}
function completedQuests(c) {
  const raw=c.quests?.completed??c.completedQuests; const map=new Map();
  const records=Array.isArray(raw)?raw:raw&&typeof raw==="object"?Object.entries(raw).map(([id,t])=>t&&typeof t==="object"?{id,...t}:typeof t==="string"?{id,title:t}:bool(t)?{id}:null):[];
  for(const q of records) {
    if(q===null||q===undefined)continue;
    const obj=typeof q==="object"?q:{id:q};
    const id=num(obj.id??obj.questId??obj.questID);
    if(id===null||id<=0||!Number.isInteger(id))continue;
    const title=value(obj.title??obj.name);
    if(!map.has(id)||title)map.set(id,{id,title});
  }
  return [...map.values()];
}
function renderCompleted(c) {
  completed=completedQuests(c);
  const available=coverage(c,"completedQuests")==="partial"?false:c.quests?.completedAvailable;
  byId("completed-summary").textContent=(available===false?count(completed.length)+" locally captured":count(completed.length)+" completed captured")+coverageNote(c,"completedQuests");
  byId("coverage").textContent=coverage(c,"completedQuests")==="stale"?"Showing the last successful completed-quest snapshot, not the most recent session. "+(c.coverage?.completedCapturedAt?"Captured "+timestamp(c.coverage.completedCapturedAt)+". ":"")+"Earlier captured IDs have been preserved; new completions may be missing.":available===false
    ? "Completed-quest coverage is incomplete or unavailable. Showing the IDs captured in the snapshot; the list is not guaranteed to include earlier quests."
    : available===true
      ? "Complete set of quest IDs returned by the game at capture time. Quest names are shown when the exporter could resolve them; repeatable or resettable quests may follow game-specific completion rules."
      : "Completion coverage was not reported by the exporter. Quest IDs are shown as captured; no total game-wide completion percentage is assumed.";
  page=0;byId("quest-search").value="";filterCompleted();
}
function filterCompleted() {
  const q=byId("quest-search").value.trim().toLocaleLowerCase(),mode=byId("quest-sort").value;
  filtered=completed.filter(x=>String(x.id).includes(q)||x.title.toLocaleLowerCase().includes(q));
  filtered.sort(mode==="title"?(a,b)=>(a.title?"0":"1").localeCompare(b.title?"0":"1")||a.title.localeCompare(b.title)||a.id-b.id:(a,b)=>a.id-b.id);
  page=0;drawCompletedPage();
}
function drawCompletedPage() {
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));
  page=Math.max(0,Math.min(page,pages-1));
  const start=page*PAGE_SIZE, rows=filtered.slice(start,start+PAGE_SIZE).map(q=>{
    const tr=element("tr"),idCell=element("td");idCell.append(reference("quest",q.id,"#"+q.id,"quest-ref"));tr.append(idCell,element("td","",q.title||"Name not exported"),element("td","","✓ Complete"));return tr;
  });
  if(!rows.length) {
    const tr=element("tr"),td=element("td","",completed.length?"No matching quests.":"No completed quest IDs were captured.");td.colSpan=3;tr.append(td);rows.push(tr);
  }
  byId("completed-quests").replaceChildren(...rows);
  byId("matches").textContent=count(filtered.length)+" match"+(filtered.length===1?"":"es");
  byId("page-label").textContent=filtered.length?count(start+1)+"–"+count(Math.min(start+PAGE_SIZE,filtered.length))+" of "+count(filtered.length):"0 results";
  byId("prev").disabled=page===0;byId("next").disabled=page>=pages-1;
}
function timestamp(v) {
  if(v===null||v===undefined||v==="")return "Export time unavailable";
  const n=typeof v==="number" ? (v<1e12?v*1000:v) : typeof v==="string"&&/^\d+$/.test(v)?(Number(v)<1e12?Number(v)*1000:Number(v)):v;
  const d=new Date(n);
  return Number.isNaN(d.valueOf())?value(v):d.toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
}
function roster() {
  const target=byId("roster");
  if(!data.length){target.replaceChildren(element("p","muted","Awaiting first export"));return;}
  target.replaceChildren(...data.map(c=>{
    const btn=element("button");btn.type="button";btn.setAttribute("aria-current",String(c===current));
    const mark=element("span","character-letter",value(c.name,"?").slice(0,1).toUpperCase());
    const name=element("span");name.append(element("strong","",value(c.name,"Unknown")),element("small","",["Lv "+value(c.level,"?"),value(c.className||c.class),c.realm].filter(Boolean).join(" · ")));
    btn.append(mark,name);btn.addEventListener("click",()=>select(c));return btn;
  }));
}
function renderAttunements(c){
  const target=byId("attunement-groups"),summary=byId("attunement-summary"),note=byId("attunement-coverage");
  if(!attunementCatalog||!Array.isArray(attunementCatalog.chains)){placeholder(target,"Attunement catalog unavailable.");summary.textContent="";return;}
  const done=new Set(completedQuests(c).map(q=>q.id)),active=new Map(activeQuests(c).map(q=>[num(q.id),q]));
  const completeCoverage=c.quests?.completedAvailable===true&&coverage(c,"completedQuests")==="ok";
  const activeCoverage=coverage(c,"activeQuests")==="ok";
  const faction=value(c.faction).toLowerCase(),level=num(c.level);
  const entries=attunementCatalog.chains.filter(a=>a.faction==="Both"||value(a.faction).toLowerCase()===faction);
  const ids=s=>Array.isArray(s.ids)?s.ids:[s.id];
  const isDone=s=>ids(s).some(id=>done.has(id)),isActive=s=>ids(s).some(id=>active.has(id));
  const stepsOf=a=>array(a.steps);
  const state=a=>{
    const steps=stepsOf(a),completed=steps.filter(isDone).length;
    const goal=([a.goalId,...array(a.goalIds)].filter(Number.isInteger)).some(i=>done.has(i));
    const keyKnown=!!a.itemId&&Object.prototype.hasOwnProperty.call(c.attunementItems||{},String(a.itemId));
    const carried=keyKnown?c.attunementItems[String(a.itemId)]:null;
    const todo=steps.find(s=>!isDone(s)&&isActive(s))||steps.find(s=>!isDone(s)&&(!s.requires||s.requires.every(id=>done.has(id))));
    return {steps,completed,goal,keyKnown,carried,todo};
  };
  const progress=entries.filter(a=>a.category==="raid"||a.category==="dungeon").filter(a=>stepsOf(a).length);
  summary.textContent=progress.filter(a=>state(a).goal).length+" / "+progress.length+" quest chains complete";
  note.textContent=(completeCoverage&&activeCoverage?"Based on the exported character quest log. ":"Quest coverage is incomplete or older; unrecorded steps may already be complete. ")+"Quest completion and carrying a key are tracked separately. Legacy raids are not confirmed for Forever.";
  const groups=[["raid","Raid attunements"],["dungeon","Dungeon keys & shortcuts"],["item","Looted keys"],["legacy","Legacy raids — not announced"]];
  const out=[];
  for(const [category,title] of groups){
    const list=entries.filter(a=>a.category===category);if(!list.length)continue;
    const group=element("section","attunement-group");group.append(element("h3","attunement-group-title",title));
    const grid=element("div","attunement-grid");
    for(const a of list){
      const {steps,completed,goal,keyKnown,carried,todo}=state(a),full=goal||steps.length>0&&completed===steps.length;
      const card=element("details","attunement-card");card.dataset.attunement=a.id;
      if(a.category==="raid"&&steps.length)card.open=true;
      const head=element("summary","attunement-card-head"),main=element("div","attunement-card-name");
      main.append(element("strong","",a.name),element("span","muted",a.itemName||(!a.noChain?"Quest unlock":"Raid entry")));
      let status="Not started",tone="";
      if(a.noChain)status="No chain announced";
      else if(steps.length){
        if(full){status=completed===steps.length?"Chain complete":"Final quest complete";tone="done";}
        else if(steps.some(isActive)){status="In progress";tone="progress";} else if(a.breadcrumb?.ids.some(id=>active.has(id))){status="Intro active";tone="progress";}
        else if(level!==null&&num(a.level)!==null&&level<a.level)status="Starts at level "+a.level;
        else if(completed>0){status="In progress";tone="progress";}
        else if(!completeCoverage)status="Not recorded";
      }else if(keyKnown){status=carried>0?"Carried":"Not carried";tone=carried>0?"done":"";}
      else status="Key count unavailable";
      head.append(main,element("span","badge "+tone,status));card.append(head);
      if(steps.length){
        const info=element("div","attunement-progress-info");info.append(element("span","",completed+" / "+steps.length+" steps completed"),element("span","",Math.round(100*completed/steps.length)+"%"));
        const bar=element("div","attunement-meter"),fill=element("span","");fill.style.width=(100*completed/steps.length)+"%";bar.append(fill);bar.setAttribute("role","progressbar");bar.setAttribute("aria-label",a.name+" quest steps");bar.setAttribute("aria-valuemin","0");bar.setAttribute("aria-valuemax",String(steps.length));bar.setAttribute("aria-valuenow",String(completed));
        const progressBox=element("div","attunement-progress");progressBox.append(info,bar);head.append(progressBox);
      }
      const body=element("div","attunement-body");
      if(a.hint)body.append(element("p","attunement-hint",a.hint));
      if(a.itemId){
        const keyrow=element("div","attunement-key");keyrow.append(reference("item",a.itemId,a.itemName,"quest-ref"),element("span",carried>0?"key-owned":"muted",keyKnown?(carried>0?"Carried ("+carried+")":"Not carried in captured inventory"):"Carried count not exported yet"));body.append(keyrow);
      }
      if(a.breadcrumb){
        const b=a.breadcrumb,hasDone=b.ids.some(id=>done.has(id)),activeId=b.ids.find(id=>active.has(id));
        const line=element("p","attunement-hint");
        line.append(element("strong","", "Optional introduction: "),reference("quest",activeId||b.ids.find(id=>done.has(id))||b.ids[0],b.name,"quest-ref"),element("span","",hasDone?" — complete":activeId?" — active":" — not required"));body.append(line);
      }
      if(todo&&!full){
        const next=element("p","attunement-next");next.append(element("strong","",isActive(todo)?"Current: ":"Next: "),reference("quest",ids(todo)[0],todo.name,"quest-ref"));if(level!==null&&todo.level>level)next.append(element("span","muted"," (level "+todo.level+" required)"));body.append(next);
      }
      if(steps.length){
        const ol=element("ol","attunement-steps");
        for(const s of steps){
          const qid=ids(s).find(i=>done.has(i))||ids(s).find(i=>active.has(i))||ids(s)[0],q=active.get(qid);
          let statusText=isDone(s)?"Complete":q?(q.complete===true||q.complete===1?"Ready to turn in":"Active"):level!==null&&s.level>level?"Lvl "+s.level:!completeCoverage?"Not recorded":s.requires?.some(i=>!done.has(i))?"Prerequisite":"Remaining";
          const row=element("li","attunement-step"+(isDone(s)?" done":q?" active":""));row.append(element("span","step-mark",isDone(s)?"✓":q?"●":"○"),reference("quest",qid,s.name,"quest-ref"),element("span","step-status",statusText));
          if(q&&array(q.objectives).length){const obj=element("ul","attunement-objectives");for(const o of array(q.objectives))obj.append(element("li",o.finished?"done":"",value(o.text??o.description)));row.append(obj);}
          ol.append(row);
        }
        body.append(ol);
      }
      card.append(body);grid.append(card);
    }
    group.append(grid);out.push(group);
  }
  const sources=element("p","attunement-sources");sources.append(document.createTextNode("Sources: "));
  for(const [i,[name,url]] of Object.entries(attunementCatalog.sources||{}).entries()){
    if(i)sources.append(document.createTextNode(" · "));
    const link=element("a","",name==="blizzard"?"Blizzard raid overview":name==="questIds"?"Get Ready / QuestieDB":"Dungeon Journal");if(/^https:\/\//.test(url)){link.href=url;link.target="_blank";link.rel="noopener noreferrer";sources.append(link);}
  }
  target.replaceChildren(...out,sources);
}
const statProfileOverrides=new Map();
function autoStatProfile(c){
  const cls=String(c.classToken||c.className||c.class||"").toUpperCase();
  const trees=array(c.talentTrees).map(t=>({name:String(t.name||"").toLowerCase(),points:Number(t.points)||0}));
  const protection=trees.find(t=>t.name==="protection")?.points||0;
  if (["WARRIOR","PALADIN"].includes(cls)&&protection>0&&trees.every(t=>t.points<=protection))return "tank";
  if(cls==="WARRIOR"&&!trees.some(t=>t.points>0))return "tank";
  return "healer";
}
function renderCharacterStats(c){
  const selector=byId("stat-profile"), storageKey="serenity.stats."+key(c);
  let mode=statProfileOverrides.get(storageKey)||"auto";
  try{const stored=localStorage.getItem(storageKey);if(["auto","healer","tank"].includes(stored)&&!statProfileOverrides.has(storageKey))mode=stored;}catch(_){}
  selector.value=mode;
  selector.onchange=()=>{statProfileOverrides.set(storageKey,selector.value);try{localStorage.setItem(storageKey,selector.value);}catch(_){}renderCharacterStats(c);};
  const tank=(mode==="auto"?autoStatProfile(c):mode)==="tank";
  byId("stat-profile-heading").textContent=tank?"Character sheet — Tank":"Character sheet — Healing";
  byId("stat-caveat").textContent=tank?"Effective stats at capture, including talents and active buffs. Avoidance is shown as percentages; base defense excludes gear and talent bonuses.":"Effective stats at capture, including talents and any active buffs. MP5 is mana regeneration per five seconds.";
  const s=c.stats||{}, fields=tank?[["Maximum health","maxHealth"],["Armor","armor"],["Stamina","stamina"],(typeof s.defense==="number"?["Defense skill","defense"]:["Base defense skill","defenseBase"]),["Dodge","dodgeChance","%"],["Parry","parryChance","%"],["Block chance","blockChance","%"],["Block value","blockValue"],["Strength","strength"],["Agility","agility"],["Attack power","attackPower"]]:[["Healing power","healingPower"],["Maximum mana","maxMana"],["Intellect","intellect"],["Spirit","spirit"],["MP5 (casting)","mp5WhileCasting"],["MP5 (outside casting)","mp5OutOfCasting"]];
  const fmt=(v,suffix="")=>typeof v==="number"&&Number.isFinite(v)&&v>=0?Number(v.toFixed(1)).toLocaleString()+suffix:"Not captured";
  byId("character-stats").replaceChildren(...fields.map(([label,k,suffix])=>metric(label,fmt(s[k],suffix))));
  const when=c.coverage?.statsCapturedAt, state=c.coverage?.stats, partial=fields.some(([,k])=>typeof s[k]!=="number");
  byId("stat-capture").textContent=state==="stale"?"Last known"+(when?" — "+timestamp(when):"")+(partial?" · Partial":""):when?"Captured "+timestamp(when)+(partial?" · Partial":""):"Awaiting stat export";
  const gear=array(c.gear), complete=gear.length>0&&gear.every(g=>array(g.tooltip).length>0)&&c.client?.locale==="enUS";
  const patterns=tank?{armor:/^(\d+) Armor$/,stamina:/^\+(\d+) Stamina$/,strength:/^\+(\d+) Strength$/,agility:/^\+(\d+) Agility$/,defense:/^(?:Equip: )?(?:Increases defense(?: skill)? by (\d+)|\+(\d+) Defense(?: Skill)?)\.?$/i,blockValue:/^(\d+) Block$/i}:{intellect:/^\+(\d+) Intellect$/,spirit:/^\+(\d+) Spirit$/,healingPower:/Increases (?:healing done by up to (\d+)|damage and healing done by magical spells and effects by up to (\d+))/i,mp5:/Restores (\d+) Mana per 5 sec\./i};
  const b=Object.fromEntries(Object.keys(patterns).map(k=>[k,0]));
  if(complete)for(const item of gear)for(const line of array(item.tooltip)){
    const text=plain(line.left);
    for(const [k,re] of Object.entries(patterns)){const m=text.match(re);if(m)b[k]+=Number(m[1]??m[2]);}
  }
  const bonuses=tank?[["Armor (gear)","armor"],["Stamina","stamina"],["Strength","strength"],["Agility","agility"],["Defense skill","defense"],["Block value","blockValue"]]:[["Healing power","healingPower"],["Intellect","intellect"],["Spirit","spirit"],["MP5 (gear)","mp5"]];
  byId("gear-bonuses").replaceChildren(...bonuses.map(([label,k])=>metric(label,complete?"+"+count(b[k]):"Not captured")));
  byId("gear-bonus-capture").textContent=complete?(coverage(c,"gear")==="stale"?"Last known gear":"Equipped items"):"Incomplete or non-English tooltips";
}
function renderXP(c){
  const xp=num(c.xp),max=num(c.xpMax),rested=num(c.restedXP),level=num(c.level);
  const track=byId("xp-track"),fill=byId("xp-fill"),rest=byId("xp-rested");
  const available=xp!==null&&max!==null&&max>0&&xp>=0&&xp<=max;
  byId("xp-label").textContent=level!==null?"Level "+level+" experience":"Experience";
  if(!available){
    byId("xp-values").textContent="Awaiting XP export";byId("xp-percent").textContent="XP not captured yet";
    byId("xp-rested-label").textContent="";fill.style.width="0%";rest.style.width="0%";
    track.removeAttribute("aria-valuenow");track.setAttribute("aria-valuetext","Experience unavailable");track.classList.add("unknown");
    return;
  }
  const percent=xp/max*100,restPercent=rested!==null&&rested>=0?Math.min(100,(xp+rested)/max*100):percent;
  track.classList.remove("unknown");track.setAttribute("aria-valuenow",String(percent));
  track.setAttribute("aria-valuetext",count(xp)+" of "+count(max)+" XP ("+percent.toFixed(1)+"%)");
  byId("xp-values").textContent=count(xp)+" / "+count(max)+" XP";
  byId("xp-percent").textContent=percent.toFixed(1)+"% • "+count(max-xp)+" XP to level "+(level!==null?level+1:"up");
  byId("xp-rested-label").textContent=rested!==null&&rested>=0?"Rested bonus: "+count(rested)+" XP":"";
  fill.style.width=percent+"%";rest.style.width=restPercent+"%";
}
function select(c) {
  hideTip();current=c;roster();byId("empty").hidden=true;byId("record").hidden=false;byId("journal-nav").hidden=false;
  byId("character-name").textContent=value(c.name,"Unknown character");
  byId("character-realm").textContent=value(c.realm,"Realm unavailable").toUpperCase();
  byId("character-emblem").textContent=value(c.name,"?").slice(0,1).toUpperCase();
  byId("character-details").textContent=[c.level?"Level "+c.level:null,c.race,c.className||c.class,c.faction].filter(Boolean).join(" · ")||"Character details unavailable";
  const gear=normalizedGear(c).filter(equipped),tl=talents(c),cq=completedQuests(c),aq=activeQuests(c);
  byId("stats").replaceChildren(metric(coverage(c,"gear")==="stale"?"Equipment (older)":"Equipped items",gear.length||(!array(c.gear).length?null:0)),metric(coverage(c,"talents")==="stale"?"Talent points (older)":"Talent points",tl.length?spentPoints(c):null),metric(coverage(c,"activeQuests")==="stale"?"Active quests (older)":"Active quests",c.quests?.activeAvailable===false||coverage(c,"activeQuests")==="unavailable"?null:aq.length),metric(coverage(c,"completedQuests")==="stale"?"Completions (older)":c.quests?.completedAvailable===false||coverage(c,"completedQuests")==="partial"?"Locally captured quests":"Completed captured",cq.length||((c.quests?.completedAvailable===false||c.quests?.completed===undefined)?null:0)));
  byId("snapshot-time").textContent="Snapshot: "+timestamp(c.updatedAt??c.exportedAt??c.timestamp);
  renderCharacterStats(c);renderXP(c);renderGear(c);renderTalents(c);renderAttunements(c);renderActive(c);renderCompleted(c);
  // Keep selection bookmarkable across refreshes without leaking data in a query string.
  try { localStorage.setItem("serenity.character",key(c)); } catch(_) {}
}
async function load() {
  const status=byId("status");status.className="status";status.textContent="Checking for the latest saved snapshot…";byId("refresh").disabled=true;byId("retry").disabled=true;
  try {
    if(!attunementCatalog){
      try{const response=await fetch("./data/attunements.json",{cache:"no-cache"});if(response.ok)attunementCatalog=await response.json();}catch(_){}
    }
    if(!Object.keys(iconIndex).length){
      try{
        const icons=await fetch("./data/icon-index.json");
        if(icons.ok){const index=await icons.json();if(index&&typeof index==="object"&&!Array.isArray(index))iconIndex=index;}
      }catch(_){/* optional; the journal still works with letter placeholders */}
    }
    let res=await fetch("./data/characters.json",{cache:"no-store"});
    if(res.status===404) res=await fetch("./data/characters.example.json",{cache:"no-store"});
    if(!res.ok)throw new Error("HTTP "+res.status);
    const doc=await res.json();
    if(!doc||doc.schemaVersion!==1||!Array.isArray(doc.characters))throw new Error("Unsupported snapshot format");
    const prev=current?key(current):null; let last; try{last=localStorage.getItem("serenity.character")}catch(_){}
    data=doc.characters.filter(c=>c&&typeof c==="object");
    if(!data.length) {
      current=null;roster();byId("record").hidden=true;byId("journal-nav").hidden=true;byId("empty").hidden=false;
      status.textContent="Connected to the journal data file.";
    } else {
      select(data.find(c=>key(c)===(prev||last))||data[0]);status.textContent=count(data.length)+" character"+(data.length===1?"":"s")+" in the journal";
    }
  } catch(error) {
    status.className="status error";status.textContent="Unable to load the latest snapshot ("+value(error.message,"unknown error")+"). "+(current?"The previous snapshot remains visible.":"If viewing locally, start the static web server instead of opening index.html directly.");
    if(!current){roster();byId("empty").hidden=false;byId("record").hidden=true;byId("journal-nav").hidden=true;}
  } finally{byId("refresh").disabled=false;byId("retry").disabled=false;}
}
byId("quest-search").addEventListener("input",filterCompleted);
byId("quest-sort").addEventListener("change",filterCompleted);
byId("prev").addEventListener("click",()=>{page--;drawCompletedPage();});
byId("next").addEventListener("click",()=>{page++;drawCompletedPage();});
byId("refresh").addEventListener("click",load);byId("retry").addEventListener("click",load);
load();

