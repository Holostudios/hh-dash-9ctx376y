"""HoloHunterz dashboard data collector. Runs in GitHub Actions (public repo, free).

Writes AGGREGATE data only to data/*.json (this repo is public: never order-level,
customer names, emails, IPs or any personal data).

usage: python collector/collect.py health|ga4|gsc|bing|crux|shopify|audit ...
Each source records its own success/error in data/status.json so the dashboard
can show what is fresh and what needs a sign-in.
"""
import json, os, sys, time, re, urllib.request, urllib.parse, urllib.error
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
DATA.mkdir(exist_ok=True)
SITE = "https://holohunterz.com"
SHOP = "tgt4qa-ai.myshopify.com"
GA4_PROPERTY = "566489984"
GSC_SITE = "sc-domain:holohunterz.com"
UA = "Mozilla/5.0 (compatible; HHDashboard/1.0; +https://holohunterz.com)"
NOW = datetime.now(timezone.utc)


def http(url, data=None, headers=None, method=None, timeout=30):
    h = {"User-Agent": UA} | (headers or {})
    if isinstance(data, dict):
        if h.get("Content-Type") == "application/json":
            data = json.dumps(data).encode()
        else:
            data = urllib.parse.urlencode(data).encode()
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read() or b"{}")


def save(name, obj):
    obj = {"updated_utc": NOW.strftime("%Y-%m-%dT%H:%M:%SZ")} | obj
    (DATA / f"{name}.json").write_text(json.dumps(obj, indent=1, ensure_ascii=False), encoding="utf-8")


def status(source, ok, note=""):
    p = DATA / "status.json"
    s = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    prev = s.get(source, {})
    s[source] = {"ok": ok, "note": note[:200], "checked_utc": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"),
                 "last_ok_utc": NOW.strftime("%Y-%m-%dT%H:%M:%SZ") if ok else prev.get("last_ok_utc")}
    p.write_text(json.dumps(s, indent=1), encoding="utf-8")


# ---------------------------------------------------------------- Google auth
def google_token():
    at = os.environ.get("GOOGLE_ACCESS_TOKEN")
    if at:  # keyless: GitHub OIDC -> Workload Identity Federation -> read-only service account
        return at
    sa = os.environ.get("GOOGLE_SA_JSON")
    if sa:  # service account (never expires) preferred when present
        import base64, subprocess
        info = json.loads(sa)
        hdr = base64.urlsafe_b64encode(json.dumps({"alg": "RS256", "typ": "JWT"}).encode()).rstrip(b"=")
        iat = int(time.time())
        claim = {"iss": info["client_email"], "scope": "https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly",
                 "aud": "https://oauth2.googleapis.com/token", "iat": iat, "exp": iat + 3600}
        body = base64.urlsafe_b64encode(json.dumps(claim).encode()).rstrip(b"=")
        msg = hdr + b"." + body
        keyf = Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "sa.pem"
        keyf.write_text(info["private_key"]); os.chmod(keyf, 0o600)
        sig = subprocess.run(["openssl", "dgst", "-sha256", "-sign", str(keyf)], input=msg, capture_output=True, check=True).stdout
        keyf.unlink()
        jwt = msg + b"." + base64.urlsafe_b64encode(sig).rstrip(b"=")
        return http("https://oauth2.googleapis.com/token", {"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": jwt.decode()})["access_token"]
    cid, sec, rt = (os.environ.get(k) for k in ("GOOGLE_SEO_CLIENT_ID", "GOOGLE_SEO_CLIENT_SECRET", "GOOGLE_SEO_REFRESH_TOKEN"))
    if not (cid and sec and rt):
        raise RuntimeError("no Google credentials set")
    try:
        return http("https://oauth2.googleapis.com/token", {"grant_type": "refresh_token", "client_id": cid, "client_secret": sec, "refresh_token": rt})["access_token"]
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Google sign-in expired (HTTP {e.code}); needs re-consent or service account")


# ---------------------------------------------------------------- sources
def ga4():
    tok = google_token()
    H = {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
    base = f"https://analyticsdata.googleapis.com/v1beta/properties/{GA4_PROPERTY}"

    def rep(dims, mets, days=28, limit=50, filt=None):
        body = {"dateRanges": [{"startDate": f"{days}daysAgo", "endDate": "today"}],
                "dimensions": [{"name": d} for d in dims], "metrics": [{"name": m} for m in mets], "limit": limit,
                "orderBys": [{"metric": {"metricName": mets[0]}, "desc": True}]}
        if filt:
            body["dimensionFilter"] = filt
        r = http(base + ":runReport", body, H)
        return [dict(zip(dims + mets, [v["value"] for v in row["dimensionValues"]] + [float(v["value"]) for v in row["metricValues"]])) for row in r.get("rows", [])]
    out = {
        "channels": rep(["sessionDefaultChannelGroup"], ["sessions", "engagedSessions", "ecommercePurchases", "purchaseRevenue"]),
        "source_medium": rep(["sessionSourceMedium"], ["sessions", "engagedSessions", "ecommercePurchases", "purchaseRevenue"], limit=40),
        "campaigns": rep(["sessionCampaignName", "sessionSourceMedium"], ["sessions", "ecommercePurchases", "purchaseRevenue"], limit=40),
        "landing_pages": rep(["landingPagePlusQueryString"], ["sessions", "engagedSessions", "ecommercePurchases"], limit=60),
        "daily": rep(["date"], ["sessions", "totalUsers", "ecommercePurchases", "purchaseRevenue"], days=90, limit=100),
        "events": rep(["eventName"], ["eventCount"], limit=40),
    }
    out["daily"].sort(key=lambda r: r["date"])
    try:
        rt = http(base + ":runRealtimeReport", {"metrics": [{"name": "activeUsers"}]}, H)
        out["realtime_active_users"] = int(rt.get("rows", [{}])[0].get("metricValues", [{"value": 0}])[0]["value"]) if rt.get("rows") else 0
    except Exception:
        out["realtime_active_users"] = None
    ev = {r["eventName"]: r["eventCount"] for r in out["events"]}
    out["tracking_health"] = {k: ev.get(k, 0) for k in ("page_view", "view_item", "add_to_cart", "begin_checkout", "purchase")}
    save("ga4", out)
    note = "" if out["tracking_health"]["purchase"] else "GA4 sees 0 purchase events in 28 days (checkout tracking gap)"
    status("ga4", True, note)


def gsc():
    tok = google_token()
    H = {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
    url = f"https://www.googleapis.com/webmasters/v3/sites/{urllib.parse.quote(GSC_SITE, safe='')}/searchAnalytics/query"
    end = (NOW - timedelta(days=2)).date().isoformat()
    start = (NOW - timedelta(days=30)).date().isoformat()

    def q(dims, typ="web", limit=250, s=start):
        r = http(url, {"startDate": s, "endDate": end, "dimensions": dims, "rowLimit": limit, "type": typ}, H)
        return [dict(zip(dims, row["keys"])) | {k: row[k] for k in ("clicks", "impressions", "ctr", "position")} for row in r.get("rows", [])]
    out = {"range": [start, end],
           "queries": q(["query"]), "pages": q(["page"]),
           "image_queries": q(["query"], "image", 200), "image_pages": q(["page"], "image", 100),
           "daily": q(["date"], limit=100, s=(NOW - timedelta(days=92)).date().isoformat()),
           "countries": q(["country"], limit=20), "devices": q(["device"], limit=5)}
    brand = re.compile(r"holo\s*hunter", re.I)
    out["brand_split"] = {k: {"clicks": sum(r["clicks"] for r in out["queries"] if bool(brand.search(r["query"])) == (k == "brand")),
                              "impressions": sum(r["impressions"] for r in out["queries"] if bool(brand.search(r["query"])) == (k == "brand"))}
                          for k in ("brand", "non_brand")}
    out["striking_distance"] = sorted([r for r in out["queries"] if 4 <= r["position"] <= 20 and r["impressions"] >= 10], key=lambda r: -r["impressions"])[:40]
    try:
        sm = http(f"https://www.googleapis.com/webmasters/v3/sites/{urllib.parse.quote(GSC_SITE, safe='')}/sitemaps", headers={"Authorization": f"Bearer {tok}"})
        out["sitemaps"] = [{k: s.get(k) for k in ("path", "lastDownloaded", "isPending", "errors", "warnings")} for s in sm.get("sitemap", [])]
    except Exception as e:
        out["sitemaps_error"] = str(e)[:100]
    save("gsc", out)
    status("gsc", True)


def bing():
    key = os.environ.get("BING_WEBMASTER_API_KEY")
    if not key:
        raise RuntimeError("no Bing key")
    base = "https://ssl.bing.com/webmaster/api.svc/json/"
    site = urllib.parse.quote(SITE + "/", safe="")
    out = {}
    for name, ep in (("queries", "GetQueryStats"), ("pages", "GetPageStats"), ("traffic", "GetRankAndTrafficStats"), ("crawl", "GetCrawlStats")):
        try:
            d = http(f"{base}{ep}?siteUrl={site}&apikey={key}").get("d", [])
            for r in d:
                for k, v in list(r.items()):
                    if isinstance(v, str) and v.startswith("/Date("):
                        r[k] = datetime.fromtimestamp(int(re.findall(r"-?\d+", v)[0]) / 1000, timezone.utc).date().isoformat()
            out[name] = d[-120:] if name in ("traffic", "crawl") else sorted(d, key=lambda r: -r.get("Impressions", 0))[:150]
        except Exception as e:
            out[name + "_error"] = str(e)[:100]
    save("bing", out)
    status("bing", not all(k.endswith("_error") for k in out), "; ".join(v for k, v in out.items() if k.endswith("_error")))


def crux():
    key = os.environ.get("CRUX_API_KEY") or os.environ.get("GOOGLE_CLOUD_API_KEY")
    out = {}
    for ff in ("PHONE", "DESKTOP"):
        try:
            r = http(f"https://chromeuxreport.googleapis.com/v1/records:queryRecord?key={key}", {"origin": SITE, "formFactor": ff}, {"Content-Type": "application/json"})
            out[ff.lower()] = {m: v.get("percentiles", {}).get("p75") for m, v in r["record"]["metrics"].items()}
        except urllib.error.HTTPError as e:
            out[ff.lower() + "_note"] = "Not enough real Chrome visits yet for Google's Core Web Vitals report" if e.code == 404 else f"HTTP {e.code}"
    save("crux", out)
    status("crux", True, out.get("phone_note", ""))


def shopify():
    tok = http(f"https://{SHOP}/admin/oauth/access_token", {"grant_type": "client_credentials", "client_id": os.environ["SHOPIFY_CLIENT_ID"], "client_secret": os.environ["SHOPIFY_CLIENT_SECRET"]})["access_token"]
    H = {"X-Shopify-Access-Token": tok, "Content-Type": "application/json"}
    since = (NOW - timedelta(days=60)).date().isoformat()
    q = """query($c:String,$q:String){orders(first:100,after:$c,query:$q,sortKey:CREATED_AT,reverse:true){pageInfo{hasNextPage endCursor}
      nodes{createdAt sourceName test cancelledAt totalPriceSet{shopMoney{amount}} channelInformation{channelDefinition{handle channelName}}
      customerJourneySummary{daysToConversion momentsCount{count} firstVisit{source sourceType referrerUrl landingPage utmParameters{source medium campaign}}
        lastVisit{source sourceType referrerUrl landingPage utmParameters{source medium campaign}}}
      lineItems(first:10){nodes{title quantity discountedTotalSet{shopMoney{amount}} product{handle productType}}}}}}"""
    orders, cur = [], None
    for _ in range(20):
        r = http(f"https://{SHOP}/admin/api/2025-10/graphql.json", {"query": q, "variables": {"c": cur, "q": f"created_at:>={since}"}}, H)
        if r.get("errors"):
            raise RuntimeError(str(r["errors"])[:150])
        o = r["data"]["orders"]
        orders += o["nodes"]
        if not o["pageInfo"]["hasNextPage"]:
            break
        cur = o["pageInfo"]["endCursor"]
    agg = {k: defaultdict(lambda: {"orders": 0, "revenue": 0.0}) for k in ("by_source", "by_utm", "by_landing", "by_channel", "by_sale_type", "by_day", "by_first_touch", "by_product")}

    def add(k, key, amt):
        agg[k][key]["orders"] += 1; agg[k][key]["revenue"] += amt
    for o in orders:
        if o.get("test") or o.get("cancelledAt"):
            continue
        amt = float(o["totalPriceSet"]["shopMoney"]["amount"])
        j = o.get("customerJourneySummary") or {}
        lv, fv = j.get("lastVisit") or {}, j.get("firstVisit") or {}
        src = (lv.get("source") or "direct / unknown").lower()
        add("by_source", f'{src} ({(lv.get("sourceType") or "-").lower()})', amt)
        u = lv.get("utmParameters") or {}
        if u.get("source") or u.get("campaign"):
            add("by_utm", f'{u.get("source") or "-"} / {u.get("medium") or "-"} / {u.get("campaign") or "-"}', amt)
        lp = urllib.parse.urlparse(lv.get("landingPage") or "").path or "(unknown)"
        add("by_landing", lp, amt)
        add("by_first_touch", (fv.get("source") or "direct / unknown").lower(), amt)
        ch = ((o.get("channelInformation") or {}).get("channelDefinition") or {}).get("channelName") or o.get("sourceName") or "unknown"
        add("by_channel", ch, amt)
        hs = " ".join(((li.get("product") or {}).get("handle") or "") + " " + ((li.get("product") or {}).get("productType") or "").lower() for li in o["lineItems"]["nodes"])
        stype = "live rip / break" if re.search(r"live|ripz|break|bounty|stack|duck-race|hit-box|vault", hs) else "sealed / other"
        add("by_sale_type", stype, amt)
        add("by_day", o["createdAt"][:10], amt)
        for li in o["lineItems"]["nodes"]:
            pr = li.get("product") or {}
            add("by_product", f'{li["title"][:60]} [{pr.get("productType") or "-"} | {pr.get("handle") or "-"}]', float(((li.get("discountedTotalSet") or {}).get("shopMoney") or {}).get("amount") or 0))
    out = {"range_days": 60, "range_start": since, "orders_counted": sum(v["orders"] for v in agg["by_day"].values())}
    for k, d in agg.items():
        rows = [{"key": kk} | {"orders": v["orders"], "revenue": round(v["revenue"], 2)} for kk, v in d.items()]
        out[k] = sorted(rows, key=lambda r: r["key"]) if k == "by_day" else sorted(rows, key=lambda r: -r["revenue"])[:40]
    save("sales_attribution", out)
    status("shopify", True)


def health():
    def get(path):
        t = time.time()
        try:
            req = urllib.request.Request(SITE + path, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=25) as r:
                body = r.read(3_000_000)
                return r.status, round(time.time() - t, 2), r.url, body
        except urllib.error.HTTPError as e:
            return e.code, round(time.time() - t, 2), path, b""
        except Exception:
            return 0, None, path, b""
    rows = []
    for p in ("/", "/sitemap.xml", "/robots.txt", "/image-sitemap.xml", "/llms.txt", "/blogs/news", "/blogs/pokemon", "/blogs/one-piece", "/collections/all"):
        st, sec, final, body = get(p)
        row = {"path": p, "status": st, "seconds": sec}
        if p == "/image-sitemap.xml":
            row["images"] = body.count(b"<image:image>")
        if p == "/robots.txt":
            row["lists_image_sitemap"] = b"image-sitemap" in body
        rows.append(row)
        time.sleep(1.3)
    ok = all(r["status"] == 200 for r in rows)
    save("health", {"checks": rows})
    status("site_health", ok, "" if ok else "some key URLs not 200: " + ", ".join(r["path"] for r in rows if r["status"] != 200))


def audit():
    """Summarise a full audit.json (from hh_seo_audit.py) into a small public file."""
    src = Path(sys.argv[2])
    r = json.loads(src.read_text(encoding="utf-8"))
    P = {u: p for u, p in r["pages"].items() if p.get("kind") != "agentic_discovery"}
    ok = {u: p for u, p in P.items() if p.get("status") == 200 and "title" in p}
    issues = []

    def flag(kind, sev, url, detail):
        issues.append({"kind": kind, "severity": sev, "url": url, "detail": detail})
    for u, p in P.items():
        if p.get("status") != 200:
            flag("page_error", "high", u, f'HTTP {p.get("status")}')
    for u, p in ok.items():
        if p["title_len"] < 30: flag("title_short", "med", u, f'{p["title_len"]} chars: {p["title"]}')
        if p["title_len"] > 65: flag("title_long", "low", u, f'{p["title_len"]} chars')
        if p["desc_len"] == 0: flag("meta_desc_missing", "high", u, "no meta description")
        elif p["desc_len"] < 70: flag("meta_desc_short", "low", u, f'{p["desc_len"]} chars')
        elif p["desc_len"] > 165: flag("meta_desc_long", "low", u, f'{p["desc_len"]} chars')
        if not p["canonical_ok"]: flag("canonical", "high", u, str(p["canonical"]))
        if p["noindex"]: flag("noindex", "high", u, p["robots"])
        if p["h1"] != 1: flag("h1_count", "med", u, f'{p["h1"]} H1 tags')
        if p["img_no_alt"]: flag("img_alt_missing", "med", u, f'{p["img_no_alt"]} of {p["img_total"]} images have no alt text')
        if p["utm_on_internal"]: flag("utm_internal_link", "med", u, "internal links carry UTM tags (breaks attribution)")
        if p["ld_errors"]: flag("schema_error", "high", u, f'{p["ld_errors"]} broken JSON-LD blocks')
    for u, l in r.get("links", {}).items():
        if "customer_authentication" in u:
            continue
        if l["status"] in (401, 403, 405, 406, 429, 999) and not l["internal"]:
            # sites like Bulbapedia/Reddit/Instagram refuse cloud servers; not a real 404 for visitors
            flag("link_unverified", "low", u, f'HTTP {l["status"]} to our checker (site blocks bots) on {l["found_on_count"]} page(s)')
        elif l["status"] >= 400 or (l["status"] == 0 and l["internal"]):
            flag("broken_link", "high", u, f'HTTP {l["status"]} on {l["found_on_count"]} page(s), e.g. {l["found_on"][:1]}')
        elif l["redirects"] and not l["internal"]:
            flag("redirected_link", "low", u, f'redirects to {l["final"][:90]}')
    for u, im in r.get("images", {}).items():
        if im["status"] != 200: flag("broken_image", "high", u, f'HTTP {im["status"]}')
        elif im.get("bytes", 0) > 500_000 and "width=" not in u:
            flag("image_not_resized", "med", u, f'{im["bytes"] // 1024} KB full-size file on {im.get("pages", 1)} page(s); add &width= so the CDN resizes it')
    for t, us in r.get("dup_titles", {}).items():
        flag("duplicate_title", "med", us[0], f'same title on {len(us)} pages: {t[:60]}')
    for d, us in r.get("dup_descs", {}).items():
        flag("duplicate_meta_desc", "low", us[0], f'same description on {len(us)} pages')
    for u, p in ok.items():
        if not p.get("og_image"): flag("og_image_missing", "med", u, "no og:image (bad social/Discover previews)")
        if p["kind"] == "articles":
            if p.get("main_internal_links", 99) < 2:
                flag("article_few_internal_links", "med", u, f'{p.get("main_internal_links")} links to products/collections/guides in the post body')
            if not p["title"].rstrip().endswith("| HoloHunterz"):
                flag("title_brand_suffix", "low", u, f'title does not end with "| HoloHunterz": {p["title"][-40:]}')
    # URLs Google already shows in search that now return 404 (lost rankings until redirected)
    gp = Path(__file__).resolve().parent.parent / "data" / "gsc.json"
    if gp.exists():
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k):
                return None
        op = urllib.request.build_opener(NoRedir)
        for row in json.loads(gp.read_text(encoding="utf-8")).get("pages", []):
            pu = row.get("page", "")
            if not pu.startswith(SITE):
                continue
            try:
                op.open(urllib.request.Request(pu, method="HEAD", headers={"User-Agent": "Mozilla/5.0 HH-SEO-audit"}), timeout=20)
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    flag("dead_ranked_url", "high", pu, f'404 but Google showed it {row.get("impressions", 0)} times in 28 days; 301 it to the live page')
            except Exception:
                pass
            time.sleep(1.2)
    kinds = Counter(p["kind"] for p in P.values())
    schema = defaultdict(Counter)
    for p in ok.values():
        schema[p["kind"]].update(p["ld_types"].keys())
    out = {"audit_generated_utc": r["generated_utc"], "pages": len(P), "pages_by_kind": kinds,
           "links_checked": len(r.get("links", {})), "images_checked": len(r.get("images", {})),
           "totals": {"img_total": sum(p["img_total"] for p in ok.values()), "img_no_alt": sum(p["img_no_alt"] for p in ok.values()),
                      "img_no_dimensions": sum(p["img_no_wh"] for p in ok.values())},
           "endpoints": r.get("endpoints", {}), "schema_by_kind": {k: dict(v) for k, v in schema.items()},
           "issue_counts": Counter(i["kind"] for i in issues), "issues": issues[:600],
           "score": max(0, 100 - sum({"high": 5, "med": 1, "low": 0.2}[i["severity"]] for i in issues) // 10)}
    save("seo_audit", out)
    status("seo_audit", True, f'{len(issues)} issues')


def fulfillment():
    """HH Fulfillment app -> data/fulfillment.json for the "Fulfillment" tab (Shipping P/L from real Shippo label costs,
    orders/bags per period, giveaways, gifts, held bags). Read-only METRICS_TOKEN; aggregates only. On any failure the
    last good file stays. Pending and no-label-cost orders are never counted as profit (the app already leaves them out)."""
    tok = os.environ.get("METRICS_TOKEN", "")
    if not tok:
        raise RuntimeError("METRICS_TOKEN secret not set")
    j = http("https://printer.holohunterz.com/api/metrics.json", headers={"Authorization": "Bearer " + tok}, timeout=40)
    if not j.get("ok") or not j.get("periods"):
        raise RuntimeError("feed not ok: " + str(j.get("message") or j.get("error") or "")[:120])
    keep = {k: j[k] for k in ("generatedAt", "tz", "note", "sample", "periods", "series", "gifts", "giveawayLedger",
                              "rips", "bulk", "held", "shippo") if k in j}
    blob = json.dumps(keep, ensure_ascii=False)
    if "@" in blob or re.search(r"insur", blob, re.I):  # public page: never an email/username or insurance wording
        raise RuntimeError("feed had text that must not be public; kept the last file")
    save("fulfillment", keep)
    w = (keep["periods"].get("week") or {}).get("ship") or {}
    status("fulfillment", True, f'week P/L {w.get("pl")} from {w.get("orders", 0)} labels')


if __name__ == "__main__":
    for job in sys.argv[1:2]:
        try:
            {"health": health, "ga4": ga4, "gsc": gsc, "bing": bing, "crux": crux, "shopify": shopify, "audit": audit, "fulfillment": fulfillment}[job]()
        except Exception as e:
            status({"shopify": "shopify", "audit": "seo_audit", "health": "site_health"}.get(job, job), False, str(e))
            print(f"{job} failed: {e}", file=sys.stderr)
