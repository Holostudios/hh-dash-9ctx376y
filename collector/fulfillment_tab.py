"""Keeps index.html + preview/index.html loading fulfillment_tab.js (the "Fulfillment" tab).
The studio PC republishes index.html every hour, so save.sh runs this after each publish.
Built by Order Printer for HH Fulfillment, Dec 24 2026, on Holo's request. No tokens, no data."""
import os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TAG = '<script src="fulfillment_tab.js?v=2" defer></script>'

n = 0
for rel in ("index.html", os.path.join("preview", "index.html")):
    p = os.path.join(ROOT, rel)
    if not os.path.exists(p):
        continue
    h = open(p, encoding="utf-8").read()
    want = TAG.replace('src="', 'src="../') if rel.startswith("preview") else TAG
    h2 = re.sub(r'<script src="(\.\./)?fulfillment_tab\.js[^"]*"[^>]*></script>', "", h)
    if "</body>" not in h2:
        continue
    h2 = h2.replace("</body>", want + "</body>", 1)
    if h2 != h:
        open(p, "w", encoding="utf-8", newline="").write(h2); n += 1
print("fulfillment tab tag set on", n, "page(s)")
