"""Pull the few stream/YouTube totals the home page needs out of the studio PC snapshot.
usage: python collector/studio_extract.py <snapshot.html>  -> data/studio.json (aggregates only)"""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
t = open(sys.argv[1], encoding="utf-8").read()
d, _ = json.JSONDecoder().raw_decode(t[t.index("const D=") + 8:])
s, y = d["stream"]["summary"], d["yt"]
out = {
    "generated": d.get("generated"),
    "stream": {k: s.get(k) for k in ("nights", "avg_gross", "avg_per_hour", "avg_gross_profit", "stream_share", "first_order", "last_order")},
    "youtube": {"subscribers": y.get("subscribers"), "views": y.get("views"), "videos": y.get("videos"),
                "captured": y.get("stats_captured"),
                "last_upload": max((u["published"] for u in y.get("recent_uploads", [])), default=None)},
}
json.dump(out, open(os.path.join(ROOT, "data", "studio.json"), "w", encoding="utf-8"), indent=1)
print("studio.json", out["generated"])
