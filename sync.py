"""Read WoW SavedVariables without executing Lua; export an allowlisted JSON dashboard."""
from __future__ import annotations
import argparse, datetime as dt, json, os, pathlib, re, subprocess, sys, time

ROOT = pathlib.Path(__file__).resolve().parent
DEFAULT_WTF = pathlib.Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "World of Warcraft" / "_forever_" / "WTF"
TOKEN = re.compile(r'\s+|--\[\[.*?\]\]|--[^\r\n]*|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*|[{}\[\]=,;]', re.S)
ESCAPES = {"a":"\a","b":"\b","f":"\f","n":"\n","r":"\r","t":"\t","v":"\v","\\":"\\",'"':'"', "'":"'"}

def lua_string(token):
    def unescape(m):
        part=m.group(1)
        if part.isdigit(): return chr(int(part))
        if part.startswith("x"): return chr(int(part[1:],16))
        return ESCAPES.get(part, part)
    return re.sub(r'\\(\d{1,3}|x[0-9a-fA-F]{2}|.)',unescape,token[1:-1],flags=re.S)

class Parser:
    def __init__(self, source):
        self.tokens=[]; pos=0
        while pos<len(source):
            m=TOKEN.match(source,pos)
            if not m: raise ValueError(f"Unsupported Lua syntax at offset {pos}")
            tok=m.group(); pos=m.end()
            if not tok.isspace() and not tok.startswith("--"): self.tokens.append(tok)
        self.i=0
    def peek(self): return self.tokens[self.i] if self.i<len(self.tokens) else None
    def take(self, expected=None):
        t=self.peek()
        if t is None or (expected is not None and t!=expected): raise ValueError(f"Expected {expected}, found {t}")
        self.i+=1; return t
    def value(self, depth=0):
        if depth>32: raise ValueError("Excessive nesting")
        t=self.take()
        if t=="{":
            result={}; index=1
            while self.peek()!="}":
                if self.peek()=="[":
                    self.take("["); key=self.value(depth+1); self.take("]"); self.take("=")
                elif self.i+1<len(self.tokens) and self.tokens[self.i+1]=="=":
                    key=self.take(); self.take("=")
                else: key=index; index+=1
                if not isinstance(key,(str,int,float,bool)): raise ValueError("Unsupported table key")
                result[key]=self.value(depth+1)
                if self.peek() in (",",";"): self.take()
                elif self.peek()!="}": raise ValueError("Expected table separator")
            self.take("}"); return result
        if t.startswith(('"',"'")): return lua_string(t)
        if t=="true": return True
        if t=="false": return False
        if t=="nil": return None
        if re.fullmatch(r'-?\d+',t): return int(t)
        try: return float(t)
        except ValueError: raise ValueError(f"Unexpected Lua token {t!r}") from None
    def parse(self):
        self.take("SerenityCharacterJournalDB"); self.take("="); result=self.value()
        if self.peek()==";": self.take()
        if self.peek() is not None: raise ValueError("Unexpected trailing Lua code")
        if result is not None and not isinstance(result,dict): raise ValueError("Snapshot is not a table")
        return result

def rows(x):
    if not isinstance(x,dict): return []
    return [v for k,v in sorted(((k,v) for k,v in x.items() if isinstance(k,int) and not isinstance(k,bool)),key=lambda kv:kv[0])]
def obj(x): return x if isinstance(x,dict) else {}
def pick(x,keys): return {k:v for k,v in obj(x).items() if k in keys and isinstance(v,(str,int,float,bool)) and v is not None}
def sanitize(raw):
    if raw.get("schemaVersion")!=1: raise ValueError("Unsupported snapshot schema")
    c=pick(raw.get("character"),"name realm race raceToken class classToken faction level sex xp xpMax restedXP".split())
    if not c.get("name") or not c.get("realm"): raise ValueError("Missing character identity")
    c["className"]=c.pop("class","Unknown")
    allowed_access_items={16309,277507,17191,11000,13704,12344,7146,6893,12382,18249,11140}
    items=obj(obj(raw.get("character")).get("attunementItems"))
    c["attunementItems"]={str(k):v for k,v in items.items() if type(k) is int and k in allowed_access_items and type(v) is int and v>=0}
    def valid_xp(n): return type(n) in (int,float) and n>=0 and n==int(n) and n<=2**53-1
    xp,maximum=c.get("xp"),c.get("xpMax")
    if not (valid_xp(xp) and valid_xp(maximum) and maximum>0 and xp<=maximum):
        for field in ("xp","xpMax","restedXP"): c.pop(field,None)
    elif not valid_xp(c.get("restedXP")): c.pop("restedXP",None)
    stamp=raw.get("exportedAt")
    if not isinstance(stamp,(int,float)) or stamp<=0: raise ValueError("Missing export time")
    c["updatedAt"]=dt.datetime.fromtimestamp(stamp,dt.timezone.utc).isoformat()
    c["gear"]=[pick(g,"slotId slot itemId name link icon quality itemLevel equipLoc".split()) for g in rows(raw.get("gear"))]
    for gear, original in zip(c["gear"], rows(raw.get("gear"))):
        lines=[{k:v[:2000] for k,v in obj(line).items() if k in ("left","right") and isinstance(v,str)} for line in rows(obj(original).get("tooltip"))[:80]]
        lines=[line for line in lines if line]
        if lines: gear["tooltip"]=lines
    c["talents"]=[]
    c["talentTrees"]=[]
    for group in rows(raw.get("talents")):
        group=obj(group)
        tree=pick(group,"treeId groupId name points".split())
        tree["nodes"]=[]
        for n in rows(group.get("nodes")):
            node=pick(n,"nodeId spellId name icon rank maxRank tier column posX posY description".split())
            if "description" in node and not isinstance(node["description"],str): node.pop("description")
            if "description" in node: node["description"]=node["description"][:8000]
            node["tab"]=group.get("name","Talents")
            tree["nodes"].append(node)
            c["talents"].append(node)
        c["talentTrees"].append(tree)
    q=obj(raw.get("quests")); covered=obj(raw.get("coverage"))
    completed={}
    for qid in rows(q.get("completedIds")):
        if isinstance(qid,int) and qid>0: completed[qid]={"id":qid}
    for entry in rows(q.get("completed")):
        entry=pick(entry,("id","title","titleSource"))
        if isinstance(entry.get("id"),int) and entry["id"]>0: completed[entry["id"]]=entry
    active=[]
    for entry in rows(q.get("active")):
        a=pick(entry,"id title zone level isComplete isFailed isDaily isWeekly isHidden objectivesStale".split())
        a["complete"]=a.pop("isComplete",None)
        a["objectives"]=[pick(o,"text finished type numFulfilled numRequired".split()) for o in rows(obj(entry).get("objectives"))]
        active.append(a)
    c["quests"]={"completed":[completed[k] for k in sorted(completed)],"active":active,"completedAvailable":covered.get("completedQuests") in (True,"ok","partial","stale")}
    c["coverage"]=pick(covered,"gear talents completedQuests activeQuests gearDetails completeQuestTitles talentDetails equippedCount talentSource completedSource completedNamed activeExpected gearCapturedAt talentsCapturedAt completedCapturedAt activeCapturedAt stats statsCapturedAt".split())
    stats=obj(raw.get("stats"))
    valid_stats={k:v for k,v in stats.items()
                 if k in ("healingPower","maxMana","intellect","spirit","mp5OutOfCasting","mp5WhileCasting","maxHealth","armor","stamina","strength","agility","defense","defenseBase","dodgeChance","parryChance","blockChance","blockValue","attackPower")
                 and type(v) in (int,float) and 0<=v<=2**53-1 and (k not in ("maxMana","maxHealth") or v>0) and (not k.endswith("Chance") or v<=100)}
    if valid_stats: c["stats"]=valid_stats
    c["client"]=pick(raw,"addonVersion clientVersion clientBuild interfaceVersion locale reason".split())
    return c

def collect(wtf):
    accounts=wtf/"Account"; snapshots={}; errors=[]
    if not accounts.is_dir(): raise ValueError(f"WoW account directory missing: {accounts}")
    for path in accounts.glob("**/SavedVariables/SerenityCharacterJournal.lua"):
        try:
            first=path.stat()
            if first.st_size>32*1024*1024: raise ValueError("Snapshot exceeds 32 MiB")
            data=path.read_text(encoding="utf-8-sig")
            second=path.stat()
            if (first.st_size,first.st_mtime_ns)!=(second.st_size,second.st_mtime_ns): raise ValueError("File still being written")
            raw=Parser(data).parse()
            if raw is None: continue # WoW writes nil when addon has not captured yet
            if not raw.get("character") and raw.get("localDiagnostic"):
                errors.append("Addon diagnostic: "+str(raw["localDiagnostic"])); continue
            c=sanitize(raw); key=(c["name"],c["realm"])
            if key not in snapshots or c["updatedAt"]>snapshots[key]["updatedAt"]: snapshots[key]=c
        except (OSError,ValueError,OverflowError,UnicodeError) as e: errors.append(str(e))
    if errors: raise ValueError("One or more exports were unreadable; previous JSON preserved. "+ "; ".join(errors))
    return {"schemaVersion":1,"characters":sorted(snapshots.values(),key=lambda c:(c["realm"],c["name"]))}

def merge_previous(data, previous):
    """Protect against client teardown returning empty successful API results."""
    older={(c.get("name"),c.get("realm")):c for c in previous.get("characters",[])}
    for char in data.get("characters",[]):
        old=older.get((char.get("name"),char.get("realm")))
        if not old: continue
        cov=char.setdefault("coverage",{}); old_cov=old.get("coverage",{})
        if not char.get("stats") and old.get("stats"):
            char["stats"]=old["stats"]
            cov["stats"]="stale"; cov["statsCapturedAt"]=old_cov.get("statsCapturedAt")
        q=char["quests"]; oq=old["quests"]
        if not char["gear"] and old.get("gear"):
            char["gear"]=old["gear"]
            cov["gear"]="stale"; cov["gearCapturedAt"]=old_cov.get("gearCapturedAt")
            cov["equippedCount"]=len(char["gear"])
        if not char["talents"] and old.get("talents"):
            char["talents"]=old["talents"]; char["talentTrees"]=old.get("talentTrees",[])
            cov["talents"]="stale"; cov["talentsCapturedAt"]=old_cov.get("talentsCapturedAt")
            cov["talentSource"]=old_cov.get("talentSource")
        if not q["completed"] and oq.get("completed"):
            q["completed"]=oq["completed"]; q["completedAvailable"]=True
            cov["completedQuests"]="stale"; cov["completedCapturedAt"]=old_cov.get("completedCapturedAt")
            cov["completedNamed"]=sum(bool(x.get("title")) for x in q["completed"])
            cov["completedSource"]=old_cov.get("completedSource")
        if not q["active"] and oq.get("active") and cov.get("activeQuests") in ("stale","unavailable","partial"):
            q["active"]=oq["active"]; cov["activeQuests"]="stale"; cov["activeCapturedAt"]=old_cov.get("activeCapturedAt")
        elif q["active"] and not any(a.get("objectives") for a in q["active"]) and any(a.get("objectives") for a in oq.get("active", [])):
            index={a["id"]:a for a in oq["active"]}
            restored=False
            for a in q["active"]:
                prior=index.get(a.get("id"))
                if not prior: continue
                for field in ("level","title","zone"):
                    if not a.get(field) and prior.get(field): a[field]=prior[field]
                if prior.get("objectives"):
                    a["objectives"]=prior["objectives"]; a["objectivesStale"]=True; restored=True
            if restored:
                cov["activeQuests"]="stale";cov["activeCapturedAt"]=old_cov.get("activeCapturedAt")
    return data
def write_json(data, dest):
    dest.parent.mkdir(parents=True,exist_ok=True)
    body=json.dumps(data,ensure_ascii=False,indent=2,allow_nan=False)+"\n"
    if dest.exists() and dest.read_text(encoding="utf-8")==body: return False
    tmp=dest.with_suffix(".tmp")
    tmp.write_text(body,encoding="utf-8"); os.replace(tmp,dest)
    return True

def git(*args, capture=False, check=True):
    return subprocess.run(["git","-C",str(ROOT),*args],check=check,text=True,stdout=subprocess.PIPE if capture else None,stderr=subprocess.PIPE if capture else None,timeout=90,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),env={**os.environ,"GIT_TERMINAL_PROMPT":"0","GH_PROMPT_DISABLED":"1"})

def publish(dest, remote):
    # Explicit confirmation is captured via --publish and --remote, never default.
    if dest.resolve()!=(ROOT/"docs/data/characters.json").resolve(): raise ValueError("Publishing requires the designated dashboard data path")
    actual=git("remote","get-url","origin",capture=True).stdout.strip()
    if actual!=remote: raise ValueError("Configured origin does not match explicitly approved remote")
    if not re.fullmatch(r"https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?",actual): raise ValueError("Origin must be a plain GitHub HTTPS URL, never embedded credentials")
    if git("branch","--show-current",capture=True).stdout.strip()!="main": raise ValueError("Expected main branch")
    staged=git("diff","--cached","--name-only",capture=True).stdout.splitlines()
    if any(p!="docs/data/characters.json" for p in staged): raise ValueError("Unrelated staged changes; refusing to commit")
    git("add","-f","--","docs/data/characters.json")
    if git("diff","--cached","--quiet",check=False).returncode==1:
        git("commit","-m","Refresh WoW Forever character snapshot","--","docs/data/characters.json")
    # Push only this branch; no force. Retry if previous commit was not uploaded.
    git("push","origin","main")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--wtf",type=pathlib.Path,default=DEFAULT_WTF)
    p.add_argument("--output",type=pathlib.Path,default=ROOT/"docs/data/characters.json")
    p.add_argument("--watch",action="store_true"); p.add_argument("--interval",type=float,default=5)
    p.add_argument("--publish",action="store_true"); p.add_argument("--remote")
    p.add_argument("--log-dir",type=pathlib.Path)
    a=p.parse_args()
    if a.publish and not a.remote: p.error("--publish requires --remote")
    if a.log_dir:
        a.log_dir.mkdir(parents=True,exist_ok=True)
        sys.stdout=open(a.log_dir/"sync.log","a",encoding="utf-8",buffering=1)
        sys.stderr=open(a.log_dir/"sync-error.log","a",encoding="utf-8",buffering=1)
    if a.interval<2: p.error("--interval must be at least 2 seconds")
    last_published=None; next_publish=0.0; last_error=None
    while True:
        try:
            data=collect(a.wtf); last_error=None
            if data["characters"]:
                if a.output.exists():
                    previous=json.loads(a.output.read_text(encoding="utf-8-sig"))
                    data=merge_previous(data,previous)
                changed=write_json(data,a.output)
                if changed: print(f"Exported {len(data['characters'])} character(s).",flush=True)
                signature=json.dumps(data,sort_keys=True)
                if a.publish and signature!=last_published and time.monotonic()>=next_publish:
                    next_publish=time.monotonic()+60
                    publish(a.output,a.remote)
                    last_published=signature
            elif not a.watch: print("No exported characters yet. Log in with the addon and /reload or log out.")
        except (ValueError,OSError,subprocess.SubprocessError) as e:
            if str(e)!=last_error:
                print(f"Sync skipped: {e}",file=sys.stderr,flush=True)
                last_error=str(e)
            if not a.watch: return 1
        if not a.watch: return 0
        time.sleep(a.interval)

if __name__=="__main__": raise SystemExit(main())






