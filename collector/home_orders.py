"""Daily store totals for the home page -> data/home.json. Aggregates only: no names, emails, order numbers or codes.
Env: same Shopify app as shopify_views.py (or SHOPIFY_TOKEN). HOME_DAYS = days to re-read (default 55; the app
may only see 60 days of orders, so older days already in home.json are kept).
profit = product sales after discounts and returns, minus Shopify unit cost. Excludes shipping and payment fees."""
import datetime as dt, json, os, sys
from collections import defaultdict
from zoneinfo import ZoneInfo
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shopify_views import SHOP, _post, token, run_query

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "home.json")
PT = ZoneInfo("America/Los_Angeles")
Q = """query($q:String!,$c:String){orders(first:40,after:$c,query:$q,sortKey:CREATED_AT){pageInfo{hasNextPage endCursor} nodes{
 createdAt cancelledAt test totalShippingPriceSet{shopMoney{amount}} displayFinancialStatus displayFulfillmentStatus fulfillments{createdAt status}
 customerJourneySummary{%s lastVisit{source utmParameters{source medium}}}
 lineItems(first:60){nodes{currentQuantity requiresShipping customAttributes{key} discountedUnitPriceAfterAllDiscountsSet{shopMoney{amount}}
  variant{inventoryItem{unitCost{amount}}}}}}}}""" % ("" if os.environ.get("GITHUB_ACTIONS") else "customerOrderIndex")
PC_KEYS = ("new_cust", "first", "repeat")  # only the PC's token can read customers


def gql(tok, q, v=None):
    r = _post(f"https://{SHOP}/admin/api/2026-10/graphql.json", {"query": q, "variables": v or {}}, {"X-Shopify-Access-Token": tok})
    if r.get("errors"):
        raise RuntimeError(str(r["errors"])[:300])
    return r["data"]


def pday(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(PT).date().isoformat()


def main():
    tok, now = token(), dt.datetime.now(PT)
    n = int(os.environ.get("HOME_DAYS", "55"))
    start = (now.date() - dt.timedelta(days=n)).isoformat()
    old = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    keep = (now.date() - dt.timedelta(days=100)).isoformat()
    days = {d: x for d, x in old.get("days", {}).items() if keep <= d < start}
    new = defaultdict(lambda: defaultdict(float))
    to_ship, cur = 0, None
    while True:
        pg = gql(tok, Q, {"q": f"created_at:>={start}", "c": cur})["orders"]
        for o in pg["nodes"]:
            if o["test"]:
                continue
            for f in o["fulfillments"]:
                if f["status"] == "SUCCESS":
                    new[pday(f["createdAt"])]["shipped"] += 1
                    break
            if o["cancelledAt"]:
                continue
            x = new[pday(o["createdAt"])]
            ship = any(l["requiresShipping"] and l["currentQuantity"] for l in o["lineItems"]["nodes"])
            if ship and o["displayFulfillmentStatus"] in ("UNFULFILLED", "PARTIALLY_FULFILLED") and o["displayFinancialStatus"] in ("PAID", "PARTIALLY_REFUNDED"):
                to_ship += 1; x["open"] += 1
            x["ship_rev"] += float(o["totalShippingPriceSet"]["shopMoney"]["amount"])
            ix = (o.get("customerJourneySummary") or {}).get("customerOrderIndex")
            if ix: x["first" if ix == 1 else "repeat"] += 1
            lv = (o.get("customerJourneySummary") or {}).get("lastVisit") or {}
            u = lv.get("utmParameters") or {}
            src = " ".join(str(z or "") for z in (lv.get("source"), u.get("source"), u.get("medium"))).lower()
            mail, offer, tot = any(w in src for w in ("email", "klaviyo", "newsletter")), False, 0.0
            for l in o["lineItems"]["nodes"]:
                q = l["currentQuantity"]
                rev = q * float(l["discountedUnitPriceAfterAllDiscountsSet"]["shopMoney"]["amount"])
                uc = ((l.get("variant") or {}).get("inventoryItem") or {}).get("unitCost")
                x["rev"] += rev; tot += rev
                if uc:
                    x["cost"] += q * float(uc["amount"]); x["rev_costed"] += rev
                if q and any(a["key"] == "_hh_offer" for a in l["customAttributes"]):
                    offer = True; x["up_rev"] += rev; x["up_n"] += 1
                    if uc: x["up_cost"] += q * float(uc["amount"]); x["up_rev_costed"] += rev
            x["orders"] += 1; x["paid_orders"] += tot > 0
            if mail: x["mail_rev"] += tot; x["mail_n"] += 1
        if not pg["pageInfo"]["hasNextPage"]:
            break
        cur = pg["pageInfo"]["endCursor"]
    pc = not os.environ.get("GITHUB_ACTIONS")
    cur = None
    while pc:  # new customer accounts per day, counts only
        cp = gql(tok, "query($q:String!,$c:String){customers(first:250,after:$c,query:$q){pageInfo{hasNextPage endCursor} nodes{createdAt}}}", {"q": f"created_at:>={start}", "c": cur})["customers"]
        for c in cp["nodes"]:
            if pday(c["createdAt"]) >= start: new[pday(c["createdAt"])]["new_cust"] += 1
        if not cp["pageInfo"]["hasNextPage"]:
            break
        cur = cp["pageInfo"]["endCursor"]
    for i in range(n + 1):
        d = (now.date() - dt.timedelta(days=i)).isoformat()
        days[d] = {k: round(v, 2) for k, v in new.get(d, {}).items()}
    if os.environ.get("GITHUB_ACTIONS") and old:  # this app sees only 60 days of orders: keep the full counts from push_home.py
        to_ship = old.get("to_ship", to_ship)
        for d, x in old.get("days", {}).items():
            if d in days and x.get("shipped", 0) > days[d].get("shipped", 0):
                days[d]["shipped"] = x["shipped"]
            if d in days:
                days[d].update({k: x[k] for k in PC_KEYS if k in x})
    out = {"updated_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "to_ship": to_ship,
           "days": dict(sorted(days.items())), "customers": old.get("customers"),
           "customers_utc": old.get("customers_utc"), "blog": old.get("blog")}
    try:
        f = lambda a: (now - dt.timedelta(days=a)).strftime("%Y-%m-%d")
        c = gql(tok, "{t:customersCount(limit:null){count} " + " ".join(f'd{a}:customersCount(limit:null,query:"created_at:>={f(a)}"){{count}}' for a in (7, 30, 90)) + "}")
        out["customers"] = {k.lstrip("t") or "total": v["count"] for k, v in c.items()}
        if pc: out["customers_utc"] = out["updated_utc"]
    except Exception as e:
        print("customers kept from last run:", str(e)[:120])
    try:
        r = run_query(tok, "FROM sessions SHOW sessions WHERE landing_page_path STARTS WITH '/blogs' TIMESERIES day SINCE -90d UNTIL today")
        out["blog"] = {x["day"][:10]: x["sessions"] or 0 for x in r["rows"]}
    except Exception as e:
        print("blog visits kept from last run:", str(e)[:120])
    json.dump(out, open(OUT, "w", encoding="utf-8"), indent=1)
    print("home.json", len(days), "days, to ship", to_ship)


if __name__ == "__main__":
    main()
