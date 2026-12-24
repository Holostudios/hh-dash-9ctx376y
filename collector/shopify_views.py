"""Daily Shopify sales views for the Master Dashboard (read-only).

  python collector/shopify_views.py fetch   -> runs the dashboard's ShopifyQL reports, writes data/shopify_views.json
  python collector/shopify_views.py inject  -> puts data/shopify_views.json into index.html + preview/index.html

Why: the studio PC republishes index.html every hour from its own engine, whose Shopify snapshot
stopped updating on Dec 1. inject runs after every publish so the sales charts stay current.
Read-only on Shopify (shopifyqlQuery, read_reports). Never prints or stores a token.
The view-building code below is copied unchanged from seo_engine modules/12_dashboard_report.py.
"""
from __future__ import annotations
import datetime as dt, json, os, re, sys, urllib.request
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOP = os.environ.get("SHOPIFY_SHOP", "tgt4qa-ai.myshopify.com")
OUT = os.path.join(ROOT, "data", "shopify_views.json")
PAGES = [os.path.join("full", "index.html"), os.path.join("preview", "index.html")]
KEYS = ["ranges", "sales_channels", "last_order", "days_since_order", "monthly", "products30", "platform_visits"]


def now_pt():
    return dt.datetime.now(ZoneInfo("America/Los_Angeles"))


def queries():
    y = now_pt().year
    Q = {
     "sales_daily_90": "FROM sales SHOW total_sales, gross_sales, net_sales, orders, average_order_value TIMESERIES day SINCE -90d UNTIL today WITH TOTALS",
     "sessions_daily_90": "FROM sessions SHOW sessions, conversion_rate, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout TIMESERIES day SINCE -90d UNTIL today WITH TOTALS",
     "sales_by_channel_ref_90": "FROM sales SHOW total_sales, orders, average_order_value GROUP BY sales_channel, order_referrer_source, order_referrer_name SINCE -90d UNTIL today ORDER BY total_sales DESC LIMIT 25",
     "sales_by_channel_ref_30": "FROM sales SHOW total_sales, orders, average_order_value GROUP BY sales_channel, order_referrer_source, order_referrer_name SINCE -30d UNTIL today ORDER BY total_sales DESC LIMIT 20",
     "sales_by_channel_ref_7": "FROM sales SHOW total_sales, orders, average_order_value GROUP BY sales_channel, order_referrer_source, order_referrer_name SINCE -7d UNTIL today ORDER BY total_sales DESC LIMIT 20",
     "products_90": "FROM sales SHOW total_sales, orders, quantity_ordered GROUP BY product_title SINCE -90d UNTIL today ORDER BY total_sales DESC LIMIT 15",
     "products_30": "FROM sales SHOW total_sales, orders, quantity_ordered GROUP BY product_title SINCE -30d UNTIL today ORDER BY total_sales DESC LIMIT 15",
     "products_365": "FROM sales SHOW total_sales, orders, quantity_ordered GROUP BY product_title SINCE -365d UNTIL today ORDER BY total_sales DESC LIMIT 15",
     "sales_monthly_365": "FROM sales SHOW total_sales, net_sales, orders, average_order_value, new_customers, returning_customers TIMESERIES month SINCE -365d UNTIL today WITH TOTALS",
     "sessions_monthly_365": "FROM sessions SHOW sessions, conversion_rate, sessions_that_completed_checkout TIMESERIES month SINCE -365d UNTIL today WITH TOTALS",
     "sessions_ref_utm_30": "FROM sessions SHOW sessions, online_store_visitors, conversion_rate, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout GROUP BY referrer_source, referrer_name, utm_source, utm_medium, utm_campaign SINCE -30d UNTIL today ORDER BY sessions DESC LIMIT 40",
     "sessions_ref_utm_90": "FROM sessions SHOW sessions, online_store_visitors, conversion_rate, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout GROUP BY referrer_source, referrer_name, utm_source, utm_medium, utm_campaign SINCE -90d UNTIL today ORDER BY sessions DESC LIMIT 40",
     "sessions_ref_365": "FROM sessions SHOW sessions, conversion_rate, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout GROUP BY referrer_source, referrer_name SINCE -365d UNTIL today ORDER BY sessions DESC LIMIT 25",
     "sessions_ref_7": "FROM sessions SHOW sessions, conversion_rate, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout GROUP BY referrer_source, referrer_name SINCE -7d UNTIL today ORDER BY sessions DESC LIMIT 25",
     "sessions_ref_ytd": f"FROM sessions SHOW sessions, conversion_rate, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout GROUP BY referrer_source, referrer_name SINCE {y}-01-01 UNTIL today ORDER BY sessions DESC LIMIT 25",
     "sales_ref_365": "FROM sales SHOW total_sales, orders, average_order_value GROUP BY order_referrer_source, order_referrer_name SINCE -365d UNTIL today ORDER BY total_sales DESC LIMIT 25",
     "sales_ref_ytd": f"FROM sales SHOW total_sales, orders, average_order_value GROUP BY order_referrer_source, order_referrer_name SINCE {y}-01-01 UNTIL today ORDER BY total_sales DESC LIMIT 25",
     "landing_sessions_30": "FROM sessions SHOW sessions, conversion_rate, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout GROUP BY landing_page_path SINCE -30d UNTIL today ORDER BY sessions DESC LIMIT 25",
     "landing_sessions_90": "FROM sessions SHOW sessions, conversion_rate, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout GROUP BY landing_page_path SINCE -90d UNTIL today ORDER BY sessions DESC LIMIT 30",
     "landing_sessions_365": "FROM sessions SHOW sessions, conversion_rate, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout GROUP BY landing_page_path SINCE -365d UNTIL today ORDER BY sessions DESC LIMIT 25",
     "landing_sales_90": "FROM sales SHOW total_sales, orders GROUP BY order_landing_page_path SINCE -90d UNTIL today ORDER BY total_sales DESC LIMIT 25",
     "landing_sales_365": "FROM sales SHOW total_sales, orders GROUP BY order_landing_page_path SINCE -365d UNTIL today ORDER BY total_sales DESC LIMIT 30",
     "landing_sales_ytd": f"FROM sales SHOW total_sales, orders GROUP BY order_landing_page_path SINCE {y}-01-01 UNTIL today ORDER BY total_sales DESC LIMIT 30",
    }
    return Q


def _post(url, body, headers):
    req = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json", **headers})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def token():
    t = os.environ.get("SHOPIFY_TOKEN", "").strip()
    if t:
        return t
    return _post(f"https://{SHOP}/admin/oauth/access_token", {"grant_type": "client_credentials",
                 "client_id": os.environ["SHOPIFY_CLIENT_ID"], "client_secret": os.environ["SHOPIFY_CLIENT_SECRET"]}, {})["access_token"]


GQL = "query($q:String!){shopifyqlQuery(query:$q){tableData{columns{name dataType} rows} parseErrors}}"
TEXT = {"day", "month", "STRING"}


def _num(v):
    if v in ("", None):
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return v


def run_query(tok, q):
    import time
    for attempt in range(6):
        r = _post(f"https://{SHOP}/admin/api/2025-10/graphql.json", {"query": GQL, "variables": {"q": q}}, {"X-Shopify-Access-Token": tok})
        err = r.get("errors") or []
        thr = [e for e in err if (e.get("extensions") or {}).get("code") == "THROTTLED"]
        if not thr:
            break
        time.sleep(min(90, (thr[0]["extensions"].get("retryAfterSeconds") or 20) + 2))
    if r.get("errors"):
        raise RuntimeError(str(r["errors"])[:300])
    d = r["data"]["shopifyqlQuery"]
    if d.get("parseErrors"):
        raise RuntimeError("parse: " + str(d["parseErrors"])[:300])
    cols = {c["name"]: c["dataType"] for c in d["tableData"]["columns"]}
    rows, tot = [], {}
    for raw in d["tableData"]["rows"]:
        row = {}
        for c, v in raw.items():
            if c.endswith("__totals"):
                tot[c[:-8]] = _num(v)
            elif c in ("day", "month") or cols.get(c) == "STRING":
                row[c] = v if v is not None else ""
            else:
                row[c] = _num(v)
        rows.append(row)
    return {"query": q, "rows": rows, "totals": tot}


def fetch():
    tok = token()
    shop = {k: run_query(tok, q) for k, q in queries().items()}
    V = build_shopify_views({"shopify": shop})
    daily = shop["sales_daily_90"]["rows"]
    out = {k: V[k] for k in KEYS}
    out["shopify_snapshot"] = now_pt().strftime("%Y-%m-%d %I:%M %p PT")
    out["fetched_utc"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    out["through_day"] = daily[-1]["day"] if daily else None
    s = json.dumps(out, ensure_ascii=False, indent=0, default=str)
    for bad in ("shpat_", "shpca_", "access_token", "client_secret"):
        assert bad not in s, "secret-like text in output"
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(s)
    r7 = V["ranges"].get("7D", {}).get("totals", {}); r30 = V["ranges"].get("30D", {}).get("totals", {})
    print(f"shopify views ok: through {out['through_day']} | 7D ${r7.get('total')} / {r7.get('orders')} orders | "
          f"30D ${r30.get('total')} / {r30.get('orders')} orders")


def inject():
    if not os.path.exists(OUT):
        print("no data/shopify_views.json yet"); return
    V = json.load(open(OUT, encoding="utf-8"))
    changed = 0
    for rel in PAGES:
        p = os.path.join(ROOT, rel)
        if not os.path.exists(p):
            continue
        h = open(p, encoding="utf-8").read()
        m = re.search(r"const D=", h)
        if not m:
            print(rel, ": no data block, skipped"); continue
        D, end = json.JSONDecoder().raw_decode(h, m.end())
        if D.get("shopify_snapshot") == V["shopify_snapshot"]:
            continue
        for k in KEYS + ["shopify_snapshot"]:
            D[k] = V[k]
        blob = json.dumps(D, ensure_ascii=False).replace("</", "<\\/")
        h = h[:m.end()] + blob + h[end:]
        with open(p, "w", encoding="utf-8", newline="") as f:
            f.write(h)
        changed += 1
        print(rel, ": sales views set to", V["shopify_snapshot"])
    print("pages changed:", changed)


ORDER = ["YouTube", "Direct", "Own Site (internal)", "Organic Search", "Shop App", "Social", "Email", "Referral / Other"]


def chan(src, name):
    src = (src or "").lower(); name = (name or "").lower()
    if name == "youtube":
        return "YouTube"
    if src == "search" or name in ("google", "bing", "duckduckgo", "yahoo!", "ecosia"):
        return "Organic Search"
    if src == "social" or name in ("facebook", "instagram"):
        return "Social"
    if src == "email" or name == "gmail":
        return "Email"
    if name == "holohunterz":
        return "Own Site (internal)"
    if name in ("shopify", "shop", "shop_app"):
        return "Shop App"
    if src == "direct" or (src == "" and name == ""):
        return "Direct"
    return "Referral / Other"


def _channels(sales_rows, sess_rows):
    c = {n: dict(name=n, rev=0, orders=0, sessions=0, carts=0, checkouts=0, completed=0) for n in ORDER}
    for r in sales_rows or []:
        n = chan(r.get("order_referrer_source"), r.get("order_referrer_name"))
        c[n]["rev"] += r.get("total_sales") or 0; c[n]["orders"] += r.get("orders") or 0
    for r in sess_rows or []:
        if (r.get("utm_source") or "") == "hh_qa":
            continue
        n = chan(r.get("referrer_source"), r.get("referrer_name"))
        for a, b in [("sessions", "sessions"), ("carts", "sessions_with_cart_additions"),
                     ("checkouts", "sessions_that_reached_checkout"), ("completed", "sessions_that_completed_checkout")]:
            c[n][a] += r.get(b) or 0
    out = []
    for n in ORDER:
        x = c[n]; x["rev"] = round(x["rev"], 2)
        x["conv"] = round(x["completed"] / x["sessions"], 4) if x["sessions"] else None
        x["rps"] = round(x["rev"] / x["sessions"], 2) if x["sessions"] else None
        if x["sessions"] or x["rev"]:
            out.append(x)
    return out


def _agg_sess(rs):
    t = dict(sessions=0, carts=0, checkouts=0, completed=0)
    for r in rs or []:
        if (r.get("utm_source") or "") == "hh_qa":
            continue
        t["sessions"] += r.get("sessions") or 0
        t["carts"] += r.get("sessions_with_cart_additions") or 0
        t["checkouts"] += r.get("sessions_that_reached_checkout") or 0
        t["completed"] += r.get("sessions_that_completed_checkout") or 0
    return t


def _totals(ser):
    s = sum(p["sales"] for p in ser); o = sum(p["orders"] for p in ser)
    return dict(total=round(s, 2), orders=o, aov=round(s / o, 2) if o else None, sessions=sum(p["sessions"] for p in ser))


def _content(lsales, lsess, avgconv):
    rev = {r.get("order_landing_page_path"): r for r in (lsales or [])}
    ses = {r.get("landing_page_path"): r for r in (lsess or [])}
    keys = [k for k in set(rev) | set(ses) if k and not str(k).startswith("/checkout")
            and k not in ("/password", "/products_preview", "/collections/b..")]
    out = []
    for k in keys:
        a = rev.get(k, {}); b = ses.get(k, {})
        t = ("Homepage" if k == "/" else "Blog Post" if k.startswith("/blogs") else "Product Page" if k.startswith("/products")
             else "Collection" if k.startswith("/collections") else "Cart" if k == "/cart" else "Page")
        x = dict(path=k, type=t, rev=round(a.get("total_sales") or 0, 2), orders=int(a.get("orders") or 0),
                 sessions=(int(b.get("sessions") or 0) if b else None), carts=int(b.get("sessions_with_cart_additions") or 0),
                 checkouts=int(b.get("sessions_that_reached_checkout") or 0),
                 completed=int(b.get("sessions_that_completed_checkout") or 0), conv=b.get("conversion_rate"))
        x["rps"] = round(x["rev"] / x["sessions"], 2) if x["sessions"] else None
        x["atc"] = round(x["carts"] / x["sessions"], 4) if x["sessions"] else None
        out.append(x)
    out.sort(key=lambda x: (-x["rev"], -x["completed"], -(x["sessions"] or 0)))
    toprev = max([o["rev"] for o in out] or [0])
    toprps = max([(o["rps"] or 0) for o in out if (o["sessions"] or 0) >= 20] or [0])
    for o in out:
        tags = []; S = o["sessions"] or 0
        if o["rev"] and o["rev"] == toprev: tags.append("Revenue leader")
        if o["conv"] and avgconv and S >= 20 and o["conv"] >= 1.5 * avgconv: tags.append(f"{o['conv'] / avgconv:.1f}× avg conv")
        if o["rps"] and S >= 20 and o["rps"] == toprps: tags.append("Top $ per visit")
        if o["atc"] and S >= 20 and o["atc"] >= 0.15: tags.append(f"{o['atc'] * 100:.0f}% add-to-cart")
        if S >= 100 and (o["conv"] or 0) == 0 and o["rev"] == 0: tags.append("Traffic, no sales yet")
        if not tags and o["orders"]: tags.append(f"{o['orders']} orders")
        if not tags and S: tags.append("Low volume")
        o["why"] = tags[:2]
    return out


def build_shopify_views(S: dict) -> dict:
    sh = S.get("shopify") or {}

    def rows(k):
        return (sh.get(k) or {}).get("rows") or []

    def products(k):
        return [dict(title=r.get("product_title") or "(custom / deleted item)", rev=round(r.get("total_sales") or 0, 2),
                     orders=int(r.get("orders") or 0), qty=int(r.get("quantity_ordered") or 0)) for r in rows(k)]

    def utm_rows(k):
        out = []
        for r in rows(k):
            if not r.get("utm_source"):
                continue
            out.append(dict(src=r["utm_source"], med=r.get("utm_medium", ""), camp=r.get("utm_campaign", ""),
                            ref=r.get("referrer_name") or r.get("referrer_source"), sessions=int(r.get("sessions") or 0),
                            carts=int(r.get("sessions_with_cart_additions") or 0),
                            completed=int(r.get("sessions_that_completed_checkout") or 0),
                            conv=r.get("conversion_rate"), qa=r["utm_source"] == "hh_qa"))
        return out

    daily = rows("sales_daily_90"); sd = {r["day"]: r for r in rows("sessions_daily_90")}
    series_d = [dict(x=r["day"], sales=round(r.get("total_sales") or 0, 2), orders=int(r.get("orders") or 0),
                     sessions=int(sd.get(r["day"], {}).get("sessions") or 0),
                     carts=int(sd.get(r["day"], {}).get("sessions_with_cart_additions") or 0),
                     done=int(sd.get(r["day"], {}).get("sessions_that_completed_checkout") or 0)) for r in daily]
    sm = {r["month"]: r for r in rows("sessions_monthly_365")}
    series_m = [dict(x=r["month"][:7], sales=round(r.get("total_sales") or 0, 2), orders=int(r.get("orders") or 0),
                     sessions=int(sm.get(r["month"], {}).get("sessions") or 0), newc=int(r.get("new_customers") or 0),
                     retc=int(r.get("returning_customers") or 0)) for r in rows("sales_monthly_365")]
    R = {}

    def mk(key, label, ser, gran, sales_rows, sess_rows, lsales, lsess, prods, pnote, cnote, anote, utm, prev=None):
        f = _agg_sess(sess_rows)
        avg = f["completed"] / f["sessions"] if f["sessions"] else None
        R[key] = dict(label=label, gran=gran, series=ser, totals=_totals(ser), prev=prev, channels=_channels(sales_rows, sess_rows),
                      funnel=f, avgconv=avg, content=_content(lsales, lsess, avg), products=products(prods) if prods else [],
                      pnote=pnote, cnote=cnote, anote=anote, utm=utm_rows(utm) if utm else [])

    p7 = _totals(series_d[-14:-7]); p30 = _totals(series_d[-60:-30])
    mk("7D", "Last 7 days", series_d[-7:], "day", rows("sales_by_channel_ref_7"), rows("sessions_ref_7"), [], None, None,
       "No orders in window", "Sessions by page: 30D (7D not pulled)", "", None, p7)
    mk("30D", "Last 30 days", series_d[-30:], "day", rows("sales_by_channel_ref_30"), rows("sessions_ref_utm_30"), [],
       rows("landing_sessions_30"), "products_30", "No orders in window", "", "", "sessions_ref_utm_30", p30)
    R["7D"]["content"] = _content([], rows("landing_sessions_30"), R["30D"]["avgconv"])
    mk("90D", "Last 90 days", series_d, "day", rows("sales_by_channel_ref_90"), rows("sessions_ref_utm_90"),
       rows("landing_sales_90"), rows("landing_sessions_90"), "products_90", "", "", "", "sessions_ref_utm_90")
    year = str(now_pt().year)
    ytd = [p for p in series_m if p["x"] >= f"{year}-01"]
    mk("YTD", f"Year to date ({year})", ytd, "month", rows("sales_ref_ytd"), rows("sessions_ref_ytd"), rows("landing_sales_ytd"),
       rows("landing_sessions_365"), "products_365", "Products: last 12 months", "Sessions by page: last 12 months", "", None)
    mk("1Y", "Last 12 months", series_m, "month", rows("sales_ref_365"), rows("sessions_ref_365"), rows("landing_sales_365"),
       rows("landing_sessions_365"), "products_365", "", "", "", None)
    sc = {}
    for r in rows("sales_by_channel_ref_90"):
        sc.setdefault(r.get("sales_channel"), [0, 0]); sc[r.get("sales_channel")][0] += r.get("total_sales") or 0
        sc[r.get("sales_channel")][1] += r.get("orders") or 0
    PV = {}
    for r in rows("sessions_ref_365"):
        nm = (r.get("referrer_name") or "").lower()
        key = {"instagram": "Instagram", "tiktok": "TikTok", "twitter": "X", "x": "X", "t.co": "X", "twitch": "Twitch",
               "discord": "Discord", "reddit": "Reddit"}.get(nm)
        if key:
            PV.setdefault(key, {"sessions": 0, "completed": 0})
            PV[key]["sessions"] += int(r.get("sessions") or 0); PV[key]["completed"] += int(r.get("sessions_that_completed_checkout") or 0)
    with_orders = [p["x"] for p in series_d if p["orders"] > 0]
    last_order = max(with_orders) if with_orders else None
    return dict(ranges=R, sales_channels=[dict(name=k, rev=round(v[0], 2), orders=int(v[1])) for k, v in sc.items()],
                last_order=last_order,
                days_since_order=(now_pt().date() - dt.date.fromisoformat(last_order)).days if last_order else None,
                monthly=series_m, products30=products("products_30"), platform_visits=PV)


if __name__ == "__main__":
    {"fetch": fetch, "inject": inject}[(sys.argv[1:] or ["inject"])[0]]()
