"""Fulfillment tab is ON HOLD (Holo, Dec 24 2026 05:45 PT). This now only REMOVES any fulfillment_tab.js
script tag from index.html + preview/index.html, so an hourly republish can't bring the tab back.
Original version and restore notes: D:\\HH_MASTER_COPY_2026-11-06\\OpenMausBot_Bots\\Order Printer\\ON_HOLD_2026-12-24_fulfillment_tab"""
import os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
n = 0
for rel in (os.path.join("full", "index.html"), os.path.join("preview", "index.html")):
    p = os.path.join(ROOT, rel)
    if not os.path.exists(p):
        continue
    h = open(p, encoding="utf-8").read()
    h2 = re.sub(r'<script src="(\.\./)?fulfillment_tab\.js[^"]*"[^>]*></script>', "", h)
    if h2 != h:
        open(p, "w", encoding="utf-8", newline="").write(h2); n += 1
print("fulfillment tab tag removed from", n, "page(s)")
