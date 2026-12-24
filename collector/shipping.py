"""Shipping profit/loss data for the Master Dashboard's "Shipping P/L" tab (read-only).

  python collector/shipping.py fetch   -> data/shipping_pl.json (aggregates only: no names, emails, addresses,
                                          order numbers or tracking numbers, because the page is public)
  python collector/shipping.py inject  -> makes sure index.html + preview/index.html load shipping_tab.js
                                          (the studio PC republishes index.html every hour, so this runs after each publish)

Charged to customers: Shopify orders (shipping lines). Bulk/comp fields come from the cart (final names, Dec 23):
  hh_bulk (yes/no), hh_bulk_weight_g, hh_bulk_charge (0 when comped), hh_bulk_comp (rank5 | free_week), hh_ship_hold (unpaid);
  free week also via order tag hh-free-ship-week.
Label cost: Shippo (SHIPPO_TOKEN secret, not set yet). Pirate Ship labels are not connected, so label cost stays empty
  ("waiting on label data") instead of a guess. Weeks run Sunday-Saturday, Pacific. Store ZIP 83877.
Built by HH Blog & SEO, Dec 24 2026, on Holo's request. Never prints or stores a token.
"""
from __future__ import annotations
import datetime as dt, json, os, re, sys, urllib.request
from collections import defaultdict
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shopify_views import SHOP, _post, token  # same read-only app the sales views use

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "shipping_pl.json")
PAGES = ["index.html", os.path.join("preview", "index.html")]
PT = ZoneInfo("America/Los_Angeles")
TAG = '<script src="shipping_tab.js?v=1" defer></script>'
WEIGHT_BUCKETS = [(0, 100), (100, 250), (250, 500), (500, 1000), (1000, 2000), (2000, 10**9)]
FREEWEEK_TAGS = {"hh-free-ship-week"}
RANK5_TAGS = {"rank-5", "rank5", "hh-rank-5"}  # fallback until HH Website confirms the Rank 5 tag

ORDERS_GQL = """query($c:String,$q:String){orders(first:100,after:$c,query:$q,sortKey:CREATED_AT){
 pageInfo{hasNextPage endCursor}
 nodes{createdAt cancelledAt test tags
  customer{tags}
  customAttributes{key value}
  shippingAddress{countryCodeV2}
  totalShippingPriceSet{shopMoney{amount}}
  lineItems(first:100){nodes{quantity variant{inventoryItem{measurement{weight{value unit}}}}}}
  fulfillments{trackingInfo{number}}
 }}}"""


def _grams(w):
    if not w or w.get("value") in (None, 0):
        return None
    return float(w["value"]) * {"GRAMS": 1, "KILOGRAMS": 1000, "OUNCES": 28.3495, "POUNDS": 453.592}.get(w.get("unit"), 1)


def fetch_orders(tok, since):
    out, cur = [], None
    while True:
        r = _post(f"https://{SHOP}/admin/api/2025-10/graphql.json",
                  {"query": ORDERS_GQL, "variables": {"c": cur, "q": f"created_at:>={since}"}}, {"X-Shopify-Access-Token": tok})
        if r.get("errors"):
            raise RuntimeError(str(r["errors"])[:300])
        o = r["data"]["orders"]
        out += o["nodes"]
        if not o["pageInfo"]["hasNextPage"]:
            return out
        cur = o["pageInfo"]["endCursor"]


def shippo_costs():
    """tracking number -> label cost (voided/refunded labels count $0). Empty until a Shippo key exists."""
    tok = os.environ.get("SHIPPO_TOKEN", "").strip()
    if not tok:
        return None
    costs, url = {}, "https://api.goshippo.com/transactions/?results=100"
    while url:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": f"ShippoToken {tok}"}), timeout=60) as f:
            d = json.load(f)
        for t in d.get("results", []):
            if t.get("status") != "SUCCESS" or not t.get("tracking_number"):
                continue
            refunded = (t.get("refund_status") or "").upper() in ("SUCCESS", "PENDING", "QUEUED")
            costs[t["tracking_number"]] = 0.0 if refunded else float(t.get("rate_amount") or 0)
        url = d.get("next")
    return costs


def blank():
    return {"orders": 0, "charged": 0.0, "cost": 0.0, "labeled": 0, "labeled_charged": 0.0}


def fetch():
    now = dt.datetime.now(PT)
    since = f"{now.year}-01-01"
    res = {"updated": now.isoformat(timespec="seconds"), "since": since, "zip": "83877", "ok": False, "error": None,
           "labels": {"source": None, "connected": False}, "orders": 0}
    try:
        orders = fetch_orders(token(), since)
    except Exception as e:  # honest empty state on the page; never a guess
        res["error"] = "Shopify orders could not be read: " + str(e)[:160]
        json.dump(res, open(OUT, "w", encoding="utf-8"), indent=1)
        print(res["error"]); return
    costs = None
    try:
        costs = shippo_costs()
    except Exception as e:
        res["labels"]["error"] = "Shippo read failed: " + str(e)[:120]
    if costs is not None:
        res["labels"] = {"source": "Shippo", "connected": True}
    P = {p: defaultdict(lambda: defaultdict(blank)) for p in ("week", "month", "year")}
    wb = [{"range": f"{a}–{b}g" if b < 10**9 else f"{a}g+", "orders": 0, "charged": 0.0, "cost": 0.0, "labeled": 0} for a, b in WEIGHT_BUCKETS]
    unweighed = 0
    for o in orders:
        if o.get("cancelledAt") or o.get("test"):
            continue
        a = {x["key"]: (x.get("value") or "") for x in o.get("customAttributes") or []}
        tags = {t.lower() for t in (o.get("tags") or []) + ((o.get("customer") or {}).get("tags") or [])}
        comp = a.get("hh_bulk_comp", "").lower()
        bulk = a.get("hh_bulk", "").lower() == "yes"
        hold = a.get("hh_ship_hold", "").lower() == "unpaid"
        freeweek = (comp == "free_week" or bool(tags & FREEWEEK_TAGS)) and not hold
        rank5 = comp == "rank5" or (bulk and bool(tags & RANK5_TAGS) and float(a.get("hh_bulk_charge") or 0) == 0)
        ship = float(o["totalShippingPriceSet"]["shopMoney"]["amount"] or 0)
        bulk_ch = float(a.get("hh_bulk_charge") or 0) if bulk else 0.0
        trk = [t["number"] for f in o.get("fulfillments") or [] for t in f.get("trackingInfo") or [] if t.get("number")]
        cost = None
        if costs is not None and trk and any(t in costs for t in trk):
            cost = sum(costs.get(t, 0.0) for t in set(trk))
        rows = []
        if freeweek:
            rows.append(("freeweek", 0.0))
        else:
            rows.append(("standard", max(ship - bulk_ch, 0.0)))
            if bulk:
                rows.append(("rank5" if rank5 else "bulk", 0.0 if rank5 else bulk_ch))
        d = dt.datetime.fromisoformat(o["createdAt"].replace("Z", "+00:00")).astimezone(PT)
        sun = (d - dt.timedelta(days=(d.weekday() + 1) % 7)).date()
        keys = {"week": sun.isoformat(), "month": d.strftime("%Y-%m"), "year": d.strftime("%Y")}
        total = sum(ch for _, ch in rows)
        for p, k in keys.items():
            c = P[p][k]["all"]
            c["orders"] += 1; c["charged"] += total
            if cost is not None:
                c["labeled"] += 1; c["cost"] += cost; c["labeled_charged"] += total
            for i, (b, ch) in enumerate(rows):
                c = P[p][k][b]
                c["orders"] += 1; c["charged"] += ch
                if cost is not None and i == 0:  # one bag = one label: its cost sits on the order's main type
                    c["labeled"] += 1; c["cost"] += cost; c["labeled_charged"] += total
        res["orders"] += 1
        grams, miss = 0.0, False
        for li in o["lineItems"]["nodes"]:
            g = _grams((((li.get("variant") or {}).get("inventoryItem") or {}).get("measurement") or {}).get("weight"))
            if g is None:
                miss = True; break
            grams += g * li["quantity"]
        if miss or not grams:
            unweighed += 1
        else:
            for i, (lo, hi) in enumerate(WEIGHT_BUCKETS):
                if lo <= grams < hi:
                    x = wb[i]; x["orders"] += 1; x["charged"] += sum(ch for _, ch in rows)
                    if cost is not None:
                        x["labeled"] += 1; x["cost"] += cost
    def fin(tbl):
        out = []
        for k in sorted(tbl):
            row = {"key": k}
            for b, c in tbl[k].items():
                row[b] = {"orders": c["orders"], "charged": round(c["charged"], 2), "labeled": c["labeled"],
                          "cost": round(c["cost"], 2) if c["labeled"] else None,
                          "pl": round(c["labeled_charged"] - c["cost"], 2) if c["labeled"] else None}
            out.append(row)
        return out
    res.update(ok=True, week=fin(P["week"]), month=fin(P["month"]), year=fin(P["year"]),
               weights=[dict(x, charged=round(x["charged"], 2), cost=round(x["cost"], 2) if x["labeled"] else None) for x in wb],
               unweighed=unweighed)
    json.dump(res, open(OUT, "w", encoding="utf-8"), indent=1)
    print("shipping orders:", res["orders"], "labels:", res["labels"]["source"], "unweighed:", unweighed)


def inject():
    n = 0
    for rel in PAGES:
        p = os.path.join(ROOT, rel)
        if not os.path.exists(p):
            continue
        h = open(p, encoding="utf-8").read()
        want = TAG.replace('src="', 'src="../') if rel.startswith("preview") else TAG
        h2 = re.sub(r'<script src="(\.\./)?shipping_tab\.js[^"]*"[^>]*></script>', "", h)
        if "</body>" not in h2:
            continue
        h2 = h2.replace("</body>", want + "</body>", 1)
        if h2 != h:
            open(p, "w", encoding="utf-8", newline="").write(h2); n += 1
    print("shipping tab tag set on", n, "page(s)")


if __name__ == "__main__":
    {"fetch": fetch, "inject": inject}[sys.argv[1] if len(sys.argv) > 1 else "fetch"]()
