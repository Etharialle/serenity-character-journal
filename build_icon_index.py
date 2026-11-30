"""Build the public filename-only icon lookup from wowdev/wow-listfile's interface CSV."""
import argparse, json, pathlib, re
def build(source):
    result={}
    for line in source.read_text(encoding="utf-8-sig").splitlines():
        match=re.fullmatch(r"(\d+);interface[/\\]icons[/\\]([a-z0-9_-]+)\.blp",line.strip(),re.I)
        if match: result[match[1]]=match[2].lower()
    if not result: raise ValueError("No icon names found in source")
    return result
if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=pathlib.Path)
    args=parser.parse_args()
    dest=pathlib.Path(__file__).resolve().parent/"docs/data/icon-index.json"
    dest.write_text(json.dumps(build(args.source),separators=(",",":")),encoding="utf-8")
    print(f"Wrote {dest}")
