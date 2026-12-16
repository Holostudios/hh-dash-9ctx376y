"""HoloHunterz full-site SEO audit (read-only, stdlib only, no secrets).

Runs locally or in GitHub Actions. Polite: store pages fetched one at a time,
>=1.2 s apart. CDN images and outbound links checked with small concurrency.

usage: python hh_seo_audit.py OUTDIR [--max-pages N] [--skip-external]
"""
import gzip, json, re, sys, time, threading, xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse, parse_qs, urldefrag
from urllib.request import Request, urlopen, HTTPRedirectHandler, build_opener
from urllib.error import HTTPError, URLError

SITE = "https://holohunterz.com"
HOST = "holohunterz.com"
UA = "Mozilla/5.0 (compatible; HHSEOAudit/1.0; +https://holohunterz.com)"
STORE_GAP = 1.25
_last = [0.0]
_lock = threading.Lock()


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


_opener_nr = build_opener(NoRedirect)


def fetch(url, method="GET", store=False, follow=True, timeout=25, maxbytes=6_000_000):
    """Return dict(status, url, headers, body, chain, error)."""
    chain = []
    cur = url
    for _ in range(8):
        if (store or urlparse(cur).netloc.endswith(HOST)) and "/cdn/" not in urlparse(cur).path:
            with _lock:
                wait = STORE_GAP - (time.time() - _last[0])
                if wait > 0:
                    time.sleep(wait)
                _last[0] = time.time()
        req = Request(cur, method=method, headers={"User-Agent": UA, "Accept-Encoding": "gzip", "Accept": "*/*"})
        try:
            r = _opener_nr.open(req, timeout=timeout)
            status, hdrs = r.status, {k.title(): v for k, v in r.headers.items()}
            body = r.read(maxbytes) if method == "GET" else b""
        except HTTPError as e:
            status, hdrs = e.code, {k.title(): v for k, v in (e.headers or {}).items()}
            body = b""
            if status in (301, 302, 303, 307, 308) and follow and hdrs.get("Location"):
                chain.append((status, cur))
                cur = urljoin(cur, hdrs["Location"])
                continue
            if status == 429:
                time.sleep(5)
                continue
            if status in (405, 403) and method == "HEAD":
                return fetch(cur, "GET", store, follow, timeout, 200_000)
            return {"status": status, "url": cur, "headers": hdrs, "body": b"", "chain": chain}
        except (URLError, TimeoutError, OSError, ValueError) as e:
            return {"status": 0, "url": cur, "headers": {}, "body": b"", "chain": chain, "error": str(e)[:120]}
        if hdrs.get("Content-Encoding", "").lower() == "gzip" and body:
            try:
                body = gzip.decompress(body)
            except OSError:
                pass
        return {"status": status, "url": cur, "headers": hdrs, "body": body, "chain": chain}
    return {"status": 0, "url": cur, "headers": {}, "body": b"", "chain": chain, "error": "too many redirects"}


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = None
        self._in_title = False
        self._in_ld = False
        self._ld_buf = []
        self.meta = {}
        self.links = []      # (href, rel, text)
        self.canon = None
        self.hreflang = []
        self.imgs = []
        self.h1 = 0
        self._in_h1 = False
        self.h1_text = []
        self.ld = []
        self._a_stack = []

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "title" and self.title is None:
            self._in_title = True
            self.title = ""
        elif tag == "meta":
            k = (a.get("name") or a.get("property") or "").lower()
            if k:
                self.meta.setdefault(k, a.get("content", ""))
        elif tag == "link":
            rel = a.get("rel", "").lower()
            if rel == "canonical":
                self.canon = a.get("href")
            if rel == "alternate" and a.get("hreflang"):
                self.hreflang.append((a["hreflang"], a.get("href")))
        elif tag == "a" and a.get("href"):
            self.links.append([a["href"], a.get("rel", ""), ""])
            self._a_stack.append(len(self.links) - 1)
        elif tag == "img":
            self.imgs.append({k: a.get(k) for k in ("src", "data-src", "alt", "width", "height", "loading", "srcset", "data-srcset", "sizes")} | {"has_alt": "alt" in a})
        elif tag == "h1":
            self.h1 += 1
            self._in_h1 = True
        elif tag == "script" and a.get("type", "").lower() == "application/ld+json":
            self._in_ld = True
            self._ld_buf = []

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        elif tag == "h1":
            self._in_h1 = False
        elif tag == "a" and self._a_stack:
            self._a_stack.pop()
        elif tag == "script" and self._in_ld:
            self._in_ld = False
            self.ld.append("".join(self._ld_buf))

    def handle_data(self, d):
        if self._in_title:
            self.title += d
        if self._in_ld:
            self._ld_buf.append(d)
        if self._in_h1:
            self.h1_text.append(d.strip())
        if self._a_stack:
            self.links[self._a_stack[-1]][2] += d.strip()[:60]


def ld_types(blobs):
    types, errors = Counter(), 0

    def walk(o):
        if isinstance(o, dict):
            t = o.get("@type")
            for x in (t if isinstance(t, list) else [t]):
                if x:
                    types[x] += 1
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    for b in blobs:
        try:
            walk(json.loads(b))
        except Exception:
            errors += 1
    return dict(types), errors


def sitemap_urls():
    out, images = {}, defaultdict(list)
    idx = fetch(SITE + "/sitemap.xml", store=True)
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9", "i": "http://www.google.com/schemas/sitemap-image/1.1"}
    root = ET.fromstring(idx["body"])
    subs = [l.text for l in root.findall(".//s:loc", ns)]
    for sm in subs:
        r = fetch(sm, store=True)
        if r["status"] != 200:
            out[sm] = {"sitemap_error": r["status"]}
            continue
        try:
            rt = ET.fromstring(r["body"])
        except ET.ParseError:
            continue
        kind = re.sub(r"sitemap_|_\d.*|\.xml.*", "", urlparse(sm).path.strip("/"))
        for u in rt.findall("s:url", ns):
            loc = u.find("s:loc", ns).text.strip()
            out[loc] = {"kind": kind}
            for im in u.findall("i:image", ns):
                images[loc].append({"loc": (im.findtext("i:loc", "", ns) or "").strip(), "title": im.findtext("i:title", "", ns), "caption": im.findtext("i:caption", "", ns)})
    return subs, out, images


def main():
    outdir = Path(sys.argv[1]); outdir.mkdir(parents=True, exist_ok=True)
    maxp = int(sys.argv[sys.argv.index("--max-pages") + 1]) if "--max-pages" in sys.argv else 10_000
    skip_ext = "--skip-external" in sys.argv
    t0 = time.time()
    subs, sm, smimg = sitemap_urls()
    pages = [u for u in sm if "kind" in sm[u]][:maxp]
    # agentic discovery sitemap is not pages for humans; keep but tag
    report = {"generated_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "site": SITE, "sitemaps": subs, "pages": {}}

    # robots + extra endpoints
    extras = {}
    for p in ("/robots.txt", "/image-sitemap.xml", "/llms.txt", "/sitemap.xml"):
        r = fetch(SITE + p, store=True)
        extras[p] = {"status": r["status"], "final": r["url"], "chain": r["chain"], "bytes": len(r["body"])}
        if p == "/image-sitemap.xml" and r["status"] == 200:
            body = r["body"].decode("utf-8", "replace")
            extras[p]["image_count"] = body.count("<image:image>")
            extras[p]["url_count"] = body.count("<url>")
            extras[p]["in_robots"] = "image-sitemap" in fetch(SITE + "/robots.txt", store=True)["body"].decode("utf-8", "replace")
    report["endpoints"] = extras

    all_links = defaultdict(set)      # url -> pages
    all_imgs = defaultdict(set)
    titles, descs = defaultdict(list), defaultdict(list)
    for i, url in enumerate(pages):
        r = fetch(url, store=True)
        rec = {"kind": sm[url]["kind"], "status": r["status"], "final": r["url"], "redirects": len(r["chain"])}
        if r["status"] == 200 and r["body"]:
            html = r["body"].decode("utf-8", "replace")
            p = PageParser()
            try:
                p.feed(html)
            except Exception as e:
                rec["parse_error"] = str(e)[:80]
            title = (p.title or "").strip()
            desc = p.meta.get("description", "").strip()
            types, lderr = ld_types(p.ld)
            imgs = []
            for im in p.imgs:
                src = im.get("src") or im.get("data-src") or ""
                if not src or src.startswith("data:"):
                    continue
                full = urljoin(url, src)
                imgs.append({"src": full, "alt": (im.get("alt") or "").strip(), "has_alt": im["has_alt"], "wh": bool(im.get("width") and im.get("height")), "srcset": bool(im.get("srcset") or im.get("data-srcset")), "lazy": im.get("loading") == "lazy"})
                all_imgs[full].add(url)
            links_int, links_ext, utm_internal = 0, 0, []
            for href, rel, text in p.links:
                href = href.strip()
                if href.startswith(("mailto:", "tel:", "javascript:", "#", "sms:")):
                    continue
                full = urldefrag(urljoin(url, href))[0]
                pu = urlparse(full)
                if pu.scheme not in ("http", "https"):
                    continue
                if pu.netloc.endswith(HOST) or pu.netloc.endswith("myshopify.com"):
                    links_int += 1
                    if "utm_" in pu.query:
                        utm_internal.append(full)
                else:
                    links_ext += 1
                all_links[full].add(url)
            main = html.split("<main", 1)[-1].split("</main>", 1)[0]
            mhrefs = {urldefrag(urljoin(url, h))[0].split("?")[0].rstrip("/") for h in re.findall(r'href="([^"#][^"]*)"', main)}
            main_int = [h for h in mhrefs if urlparse(h).netloc.endswith(HOST) and re.search(r"/(products|collections|blogs)/", h) and h != url.rstrip("/")]
            rec.update({
                "main_internal_links": len(main_int),
                "title": title, "title_len": len(title), "desc": desc, "desc_len": len(desc),
                "canonical": p.canon, "canonical_ok": bool(p.canon) and p.canon.rstrip("/") == url.rstrip("/"),
                "robots": p.meta.get("robots", ""), "noindex": "noindex" in p.meta.get("robots", "").lower(),
                "h1": p.h1, "h1_text": " ".join(t for t in p.h1_text if t)[:120],
                "og_title": bool(p.meta.get("og:title")), "og_image": bool(p.meta.get("og:image")), "og_desc": bool(p.meta.get("og:description")),
                "twitter_card": p.meta.get("twitter:card", ""),
                "ld_types": types, "ld_errors": lderr, "hreflang": p.hreflang,
                "img_total": len(imgs), "img_no_alt": sum(1 for x in imgs if not x["alt"]),
                "img_missing_alt_attr": sum(1 for x in imgs if not x["has_alt"]),
                "img_no_wh": sum(1 for x in imgs if not x["wh"]), "img_no_srcset": sum(1 for x in imgs if not x["srcset"] and "cdn" in x["src"]),
                "img_no_alt_list": [x["src"] for x in imgs if not x["alt"]][:40],
                "links_internal": links_int, "links_external": links_ext, "utm_on_internal": utm_internal[:10],
                "html_kb": round(len(r["body"]) / 1024),
                "sitemap_images": len(smimg.get(url, [])),
                "sitemap_images_no_title": sum(1 for x in smimg.get(url, []) if not (x["title"] or "").strip()),
            })
            titles[title].append(url); descs[desc].append(url)
        report["pages"][url] = rec
        if i % 25 == 0:
            print(f"[{i+1}/{len(pages)}] {time.time()-t0:.0f}s", flush=True)

    # link checks: internal links not already crawled
    crawled = {u.rstrip("/") for u in report["pages"]}
    internal = [u for u in all_links if urlparse(u).netloc.endswith(HOST) and u.rstrip("/") not in crawled]
    external = [u for u in all_links if not urlparse(u).netloc.endswith(HOST)]
    link_res = {}
    for u in internal:
        if "/cart" in u or "/account" in u or "/checkout" in u or "/search" in urlparse(u).path:
            continue
        r = fetch(u, "HEAD", store=True)
        link_res[u] = {"status": r["status"], "final": r["url"], "redirects": len(r["chain"]), "internal": True}
    if not skip_ext:
        def chk(u):
            r = fetch(u, "HEAD", timeout=15)
            return u, {"status": r["status"], "final": r["url"], "redirects": len(r["chain"]), "internal": False, "error": r.get("error")}
        with ThreadPoolExecutor(6) as ex:
            for u, res in ex.map(chk, external):
                link_res[u] = res
    report["links"] = {u: v | {"found_on": sorted(all_links[u])[:5], "found_on_count": len(all_links[u])} for u, v in link_res.items()}

    # images: size check (cdn) with concurrency
    def img(u):
        q = u if "?" in u else u
        r = fetch(q, "HEAD", timeout=15)
        size = int(r["headers"].get("Content-Length") or 0)
        return u, {"status": r["status"], "bytes": size, "type": r["headers"].get("Content-Type", "")}
    imres = {}
    with ThreadPoolExecutor(8) as ex:
        for u, res in ex.map(img, list(all_imgs)):
            imres[u] = res | {"pages": len(all_imgs[u])}
    report["images"] = imres
    report["dup_titles"] = {t: us for t, us in titles.items() if len(us) > 1}
    report["dup_descs"] = {d: us for d, us in descs.items() if len(us) > 1 and d}
    report["elapsed_s"] = round(time.time() - t0)
    (outdir / "audit.json").write_text(json.dumps(report, indent=1, ensure_ascii=False), encoding="utf-8")
    print("done", report["elapsed_s"], "s", len(report["pages"]), "pages", len(link_res), "links", len(imres), "images")


if __name__ == "__main__":
    main()
