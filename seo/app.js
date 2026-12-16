/* HoloHunterz SEO & tracking dashboard (static). Reads ../data/*.json, re-polls every 5 min. No libraries. */
(function () {
  "use strict";
  var FILES = ["status", "health", "ga4", "gsc", "bing", "crux", "sales_attribution", "seo_audit"];
  var POLL_MS = 5 * 60 * 1000;
  // Expected refresh cadence per feed (minutes): green within 2.2x, amber within 4.5x, else red.
  var CADENCE = { site_health: 30, ga4: 30, shopify: 30, gsc: 360, bing: 360, crux: 360, seo_audit: 360 };
  var LABEL = { site_health: "Site health", ga4: "GA4", shopify: "Shopify sales", gsc: "Search Console", bing: "Bing", crux: "Core Web Vitals", seo_audit: "SEO audit" };
  var D = {};
  var ui = { tab: "overview", sev: "all", kind: "all", q: "" };

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var nf = new Intl.NumberFormat("en-US");
  var nf1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
  var money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  var money2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  var pct = function (x) { return (x * 100).toFixed(1) + "%"; };
  var pt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  function n(x) { return nf.format(Math.round(+x || 0)); }
  function ago(iso) {
    if (!iso) return "never";
    var m = (Date.now() - Date.parse(iso)) / 60000;
    if (m < 1) return "just now";
    if (m < 60) return Math.round(m) + " min ago";
    if (m < 48 * 60) return nf1.format(m / 60) + " h ago";
    return Math.round(m / 1440) + " d ago";
  }
  function shortUrl(u) { return String(u || "").replace(/^https?:\/\/(www\.)?holohunterz\.com/, "") || "/"; }
  function link(u, label) {
    var s = String(u || "");
    if (!/^https?:\/\//.test(s)) return esc(label || s);
    return '<a href="' + esc(s) + '" target="_blank" rel="noopener noreferrer">' + esc(label || shortUrl(s)) + "</a>";
  }
  function sum(a, k) { return (a || []).reduce(function (t, r) { return t + (+r[k] || 0); }, 0); }
  function card(title, note, body, cls) {
    return '<article class="card ' + (cls || "") + '"><h3>' + title + "</h3>" + (note ? '<p class="note">' + note + "</p>" : "") + body + "</article>";
  }
  function kpi(v, label, sub, cls) {
    return '<div class="kpi ' + (cls || "") + '"><b>' + v + "</b><span>" + esc(label) + "</span>" + (sub ? "<em>" + sub + "</em>" : "") + "</div>";
  }
  function empty(msg) { return '<p class="empty">' + esc(msg) + "</p>"; }
  function bars(rows, labelFn, valFn, fmt, cls, max) {
    if (!rows || !rows.length) return empty("No rows in this feed yet.");
    var top = Math.max.apply(null, rows.map(valFn).concat([1]));
    return '<div class="bars">' + rows.slice(0, max || 10).map(function (r) {
      var v = valFn(r);
      return '<div class="bar ' + (cls || "") + '"><span class="bar__l" title="' + esc(labelFn(r, true)) + '">' + labelFn(r) + '</span><span class="bar__t"><span class="bar__f" style="width:' + Math.max(1.5, (v / top) * 100).toFixed(1) + '%;display:block"></span></span><span class="bar__v">' + (fmt ? fmt(v, r) : n(v)) + "</span></div>";
    }).join("") + "</div>";
  }
  function table(cols, rows, max) {
    if (!rows || !rows.length) return empty("No rows in this feed yet.");
    var h = "<thead><tr>" + cols.map(function (c) { return '<th class="' + (c.n ? "n" : "") + '">' + esc(c.h) + "</th>"; }).join("") + "</tr></thead>";
    var b = "<tbody>" + rows.slice(0, max || 25).map(function (r) {
      return "<tr>" + cols.map(function (c) { return '<td class="' + (c.n ? "n" : "") + (c.u ? " u" : "") + '">' + c.f(r) + "</td>"; }).join("") + "</tr>";
    }).join("") + "</tbody>";
    return '<div class="tbl-wrap"><table>' + h + b + "</table></div>";
  }
  // Line chart: series = [{vals:[], cls:"ln"}]; labels = x labels
  function spark(labels, series, aria) {
    var W = 600, H = 120, P = 18;
    var all = []; series.forEach(function (s) { all = all.concat(s.vals); });
    var max = Math.max.apply(null, all.concat([1]));
    var nPts = labels.length;
    if (nPts < 2) return empty("Not enough days yet to draw a trend.");
    function xy(i, v) { return [(P + (i * (W - 2 * P)) / (nPts - 1)).toFixed(1), (H - P - (v / max) * (H - 2 * P)).toFixed(1)]; }
    var paths = series.map(function (s, si) {
      var d = s.vals.map(function (v, i) { var p = xy(i, v); return (i ? "L" : "M") + p[0] + " " + p[1]; }).join("");
      var area = si === 0 ? '<path class="ar" d="' + d + "L" + xy(nPts - 1, 0)[0] + " " + (H - P) + "L" + P + " " + (H - P) + 'Z"/>' : "";
      return area + '<path class="' + s.cls + '" d="' + d + '"/>';
    }).join("");
    return '<svg class="spark" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(aria) + '"><defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3dffb4" stop-opacity=".28"/><stop offset="1" stop-color="#3dffb4" stop-opacity="0"/></linearGradient></defs>' +
      paths + '<text x="' + P + '" y="' + (H - 3) + '">' + esc(labels[0]) + '</text><text x="' + (W - P) + '" y="' + (H - 3) + '" text-anchor="end">' + esc(labels[nPts - 1]) + '</text><text x="' + P + '" y="12">max ' + n(max) + "</text></svg>";
  }
  function ymd(s) { s = String(s); return s.length === 8 ? s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6) : s; }
  function md(s) { s = ymd(s); return s.slice(5); }

  // ---------- data loading ----------
  function load() {
    var t = Date.now();
    return Promise.all(FILES.map(function (f) {
      return fetch("../data/" + f + ".json?t=" + t, { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (j) { D[f] = j; D["_err_" + f] = null; })
        .catch(function (e) { D["_err_" + f] = e.message; });
    })).then(function () {
      document.querySelector("#lastLoad").textContent = "Page read " + pt.format(new Date()) + " PT";
      renderAll();
    });
  }

  // ---------- data health strip ----------
  function renderHealth() {
    var st = D.status || {};
    var el = document.getElementById("healthStrip");
    if (!D.status) { el.innerHTML = '<div class="err">Could not read data/status.json (' + esc(D._err_status) + ").</div>"; return; }
    var keys = Object.keys(LABEL);
    Object.keys(st).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
    el.innerHTML = keys.map(function (k) {
      var s = st[k]; if (!s) return "";
      var age = (Date.now() - Date.parse(s.last_ok_utc || s.checked_utc || 0)) / 60000;
      var cad = CADENCE[k] || 60, cls = "g", word = "OK";
      if (!s.ok) { cls = "r"; word = "Failing"; }
      else if (age > cad * 4.5) { cls = "r"; word = "Stale"; }
      else if (age > cad * 2.2) { cls = "a"; word = "Late"; }
      return '<div class="feed feed--' + cls + '" title="Checked ' + esc(s.checked_utc) + '"><b>' + esc(LABEL[k] || k) + " · " + word + "</b><span>Updated " + ago(s.last_ok_utc) + "</span>" + (s.note ? "<small>" + esc(s.note) + "</small>" : "") + "</div>";
    }).join("");
  }

  // ---------- tabs ----------
  function overview() {
    var a = D.seo_audit || {}, g = D.gsc || {}, ga = D.ga4 || {}, s = D.sales_attribution || {}, h = D.health || {}, cx = D.crux || {};
    var score = +a.score || 0, sc = score >= 80 ? "good" : score >= 60 ? "warn" : "bad";
    var gClicks = sum(g.daily, "clicks"), gImp = sum(g.daily, "impressions");
    var sess = sum(ga.daily, "sessions");
    var th = ga.tracking_health || {};
    var orders = s.orders_counted || 0;
    var ic = a.issue_counts || {};
    var high = (a.issues || []).filter(function (i) { return i.severity === "high"; }).length;
    var bad = (h.checks || []).filter(function (c) { return c.status !== 200; });
    var gaDays = (ga.daily || []).length;
    var html = '<div class="kpis">' +
      kpi('<span class="' + sc + '">' + nf1.format(score) + "</span>", "SEO audit score", "out of 100 · " + n(a.pages) + " pages crawled", "kpi--score") +
      kpi(n(gClicks), "Google clicks", n(gImp) + " impressions · " + esc((g.range || []).join(" → "))) +
      kpi(n(sess), "Sessions (GA4)", "last " + gaDays + " days") +
      kpi(money.format(sum(s.by_source, "revenue")), "Store revenue", n(orders) + " orders · " + (s.range_days || 60) + " days") +
      kpi('<span class="' + (high ? "bad" : "good") + '">' + n(high) + "</span>", "High-severity issues", n(ic.broken_link || 0) + " broken links · " + n(ic.meta_desc_missing || 0) + " missing descriptions") +
      kpi('<span class="' + (bad.length ? "bad" : "good") + '">' + ((h.checks || []).length - bad.length) + "/" + (h.checks || []).length + "</span>", "Key URLs up", bad.length ? "Down: " + bad.map(function (c) { return esc(c.path); }).join(", ") : "all returning 200") +
      "</div>";

    // tracking gap callout
    var gaPurch = +th.purchase || 0;
    if (orders && gaPurch < orders * 0.6) {
      html += '<p class="callout"><b>Tracking gap:</b> GA4 recorded ' + n(gaPurch) + " purchase events over " + gaDays + " days, while Shopify shows " + n(orders) + " orders over " + (s.range_days || 60) + " days. The windows differ, but a gap this size usually means the purchase event is not firing on every checkout.</p>";
    }
    html += '<div class="grid g2">';
    var gd = g.daily || [];
    html += card("Is Google search traffic growing?", "Daily clicks (green) and impressions ÷ 10 (gold dashes) from Search Console.",
      spark(gd.map(function (r) { return md(r.date); }), [{ vals: gd.map(function (r) { return r.clicks; }), cls: "ln" }, { vals: gd.map(function (r) { return r.impressions / 10; }), cls: "ln2" }], "Google clicks and impressions per day") +
      '<div class="legend"><span><i></i>Clicks</span><span><i class="g"></i>Impressions ÷ 10</span></div>');
    var dd = ga.daily || [];
    html += card("How many people visit each day?", "GA4 sessions per day, with purchases shown under the trend.",
      spark(dd.map(function (r) { return md(r.date); }), [{ vals: dd.map(function (r) { return r.sessions; }), cls: "ln" }], "GA4 sessions per day") +
      '<div class="legend"><span><i></i>Sessions</span><span>Purchases in GA4: ' + n(sum(dd, "ecommercePurchases")) + "</span></div>");
    html += "</div>";

    html += '<div class="grid g3">';
    html += card("Key URLs", "Live status and response time.", table([
      { h: "Path", f: function (c) { return link("https://holohunterz.com" + c.path, c.path); } },
      { h: "Status", n: 1, f: function (c) { return '<span class="' + (c.status === 200 ? "good" : "bad") + '">' + esc(c.status) + "</span>"; } },
      { h: "Time", n: 1, f: function (c) { return nf1.format(c.seconds) + "s"; } }
    ], h.checks));
    html += card("Sitemaps", "Search Console's last read of each sitemap.", table([
      { h: "Sitemap", f: function (r) { return link(r.path); } },
      { h: "Read", n: 1, f: function (r) { return ago(r.lastDownloaded); } },
      { h: "Errors", n: 1, f: function (r) { return '<span class="' + (+r.errors ? "bad" : "good") + '">' + esc(r.errors) + "</span>"; } }
    ], g.sitemaps) + '<p class="note" style="margin-top:10px">Image sitemap: <b>' + n(((a.endpoints || {})["/image-sitemap.xml"] || {}).image_count) + "</b> images · listed in robots.txt: <b>" + (((h.checks || []).filter(function (c) { return c.path === "/robots.txt"; })[0] || {}).lists_image_sitemap ? "yes" : "no") + "</b></p>");
    html += card("Core Web Vitals", "Real-user speed from Google's Chrome report.",
      cx.phone_note || cx.desktop_note ? '<p class="empty">Phone: ' + esc(cx.phone_note || "data available") + "<br>Desktop: " + esc(cx.desktop_note || "data available") + "</p><p class=\"note\" style=\"margin-top:10px\">Google publishes these once enough Chrome users visit. This fills in by itself.</p>" : empty("No Core Web Vitals data yet."));
    html += "</div>";
    return html;
  }

  function search() {
    var g = D.gsc || {}, b = D.bing || {};
    var bs = g.brand_split || {}, br = bs.brand || {}, nb = bs.non_brand || {};
    var tot = (br.impressions || 0) + (nb.impressions || 0) || 1;
    var html = "";
    html += '<div class="grid g2">';
    html += card("How much search comes from people who already know us?", "Brand = searches containing HoloHunterz / holo hunter. Non-brand is the growth target.",
      '<div class="split" role="img" aria-label="Brand vs non-brand impressions"><div style="width:' + ((br.impressions || 0) / tot * 100).toFixed(1) + '%;background:var(--cyan)">Brand ' + pct((br.impressions || 0) / tot) + '</div><div style="width:' + ((nb.impressions || 0) / tot * 100).toFixed(1) + '%;background:var(--gold)">Non-brand ' + pct((nb.impressions || 0) / tot) + "</div></div>" +
      table([{ h: "", f: function (r) { return r.k; } }, { h: "Clicks", n: 1, f: function (r) { return n(r.c); } }, { h: "Impr.", n: 1, f: function (r) { return n(r.i); } }, { h: "CTR", n: 1, f: function (r) { return r.i ? pct(r.c / r.i) : "–"; } }],
        [{ k: "Brand", c: br.clicks, i: br.impressions }, { k: "Non-brand", c: nb.clicks, i: nb.impressions }]));
    html += card("Striking distance: keywords close to page 1", "Ranking 4–20. A better title, internal links or a section on the page can move these up.",
      table([{ h: "Query", f: function (r) { return esc(r.query); } }, { h: "Pos.", n: 1, f: function (r) { return nf1.format(r.position); } }, { h: "Impr.", n: 1, f: function (r) { return n(r.impressions); } }, { h: "Clicks", n: 1, f: function (r) { return n(r.clicks); } }], g.striking_distance, 20));
    html += "</div>";

    html += '<div class="grid g2">';
    html += card("Top Google queries", "Last 28 days · " + esc((g.range || []).join(" → ")), table([
      { h: "Query", f: function (r) { return esc(r.query); } }, { h: "Clicks", n: 1, f: function (r) { return n(r.clicks); } }, { h: "Impr.", n: 1, f: function (r) { return n(r.impressions); } }, { h: "CTR", n: 1, f: function (r) { return pct(r.ctr); } }, { h: "Pos.", n: 1, f: function (r) { return nf1.format(r.position); } }
    ], (g.queries || []).slice().sort(function (a, b) { return b.clicks - a.clicks || b.impressions - a.impressions; }), 20));
    html += card("Top Google pages", "Which pages earn the clicks.", table([
      { h: "Page", u: 1, f: function (r) { return link(r.page); } }, { h: "Clicks", n: 1, f: function (r) { return n(r.clicks); } }, { h: "Impr.", n: 1, f: function (r) { return n(r.impressions); } }, { h: "Pos.", n: 1, f: function (r) { return nf1.format(r.position); } }
    ], (g.pages || []).slice().sort(function (a, b) { return b.clicks - a.clicks || b.impressions - a.impressions; }), 20));
    html += "</div>";

    html += '<div class="grid g2">';
    html += card("Devices", "Google impressions by device.", bars(g.devices, function (r) { return esc(r.device.toLowerCase()); }, function (r) { return r.impressions; }, function (v, r) { return n(v) + " · " + n(r.clicks) + " clk"; }));
    html += card("Countries", "Top countries by Google impressions.", bars((g.countries || []).slice().sort(function (a, b) { return b.impressions - a.impressions; }), function (r) { return esc(r.country.toUpperCase()); }, function (r) { return r.impressions; }, function (v, r) { return n(v) + " · " + n(r.clicks) + " clk"; }, "bar--gold", 8));
    html += "</div>";

    // Bing — rows are weekly per query; aggregate.
    function agg(rows) {
      var m = {};
      (rows || []).forEach(function (r) { var k = r.Query; m[k] = m[k] || { q: k, c: 0, i: 0, p: 0, w: 0 }; m[k].c += +r.Clicks || 0; m[k].i += +r.Impressions || 0; if (r.AvgImpressionPosition > 0) { m[k].p += r.AvgImpressionPosition * (r.Impressions || 1); m[k].w += r.Impressions || 1; } });
      return Object.keys(m).map(function (k) { var x = m[k]; x.pos = x.w ? x.p / x.w : null; return x; }).sort(function (a, b) { return b.c - a.c || b.i - a.i; });
    }
    var tr = (b.traffic || []).slice(-60);
    var cr = (b.crawl || []).slice(-1)[0] || {};
    html += '<div class="grid g2">';
    html += card("Bing: daily clicks and impressions ÷ 10", "Last " + tr.length + " days from Bing Webmaster Tools.",
      spark(tr.map(function (r) { return String(r.Date).slice(5, 10); }), [{ vals: tr.map(function (r) { return r.Clicks; }), cls: "ln" }, { vals: tr.map(function (r) { return r.Impressions / 10; }), cls: "ln2" }], "Bing clicks and impressions per day") +
      '<div class="kpis" style="margin-top:12px">' + kpi(n(cr.InIndex), "Pages in Bing index") + kpi(n(cr.CrawledPages), "Crawled pages") + kpi('<span class="' + (cr.CrawlErrors ? "warn" : "good") + '">' + n(cr.CrawlErrors) + "</span>", "Crawl errors", n(cr.Code4xx) + " × 4xx · " + n(cr.Code5xx) + " × 5xx") + "</div>");
    html += card("Bing: top queries", "All weeks combined.", table([
      { h: "Query", f: function (r) { return esc(r.q); } }, { h: "Clicks", n: 1, f: function (r) { return n(r.c); } }, { h: "Impr.", n: 1, f: function (r) { return n(r.i); } }, { h: "Pos.", n: 1, f: function (r) { return r.pos ? nf1.format(r.pos) : "–"; } }
    ], agg(b.queries), 15) + '<h3 style="margin-top:16px">Bing: top pages</h3>' + table([
      { h: "Page", u: 1, f: function (r) { return link(r.q); } }, { h: "Clicks", n: 1, f: function (r) { return n(r.c); } }, { h: "Impr.", n: 1, f: function (r) { return n(r.i); } }
    ], agg(b.pages), 10));
    html += "</div>";
    return html;
  }

  function traffic() {
    var ga = D.ga4 || {};
    var th = ga.tracking_health || {};
    var steps = [["page_view", "Page views"], ["view_item", "Viewed product"], ["add_to_cart", "Added to cart"], ["begin_checkout", "Started checkout"], ["purchase", "Purchased"]];
    var top = +th.page_view || 1;
    var funnel = '<div class="funnel">' + steps.map(function (s, i) {
      var v = +th[s[0]] || 0, prev = i ? (+th[steps[i - 1][0]] || 0) : 0;
      return '<div class="fstep"><span>' + s[1] + '</span><span class="bar__t"><span class="bar__f" style="width:' + Math.max(4, Math.sqrt(v / top) * 100).toFixed(1) + '%">' + n(v) + "</span></span><small>" + (i ? (prev ? pct(v / prev) : "–") : "") + "</small></div>";
    }).join("") + '</div><p class="note" style="margin-top:8px">Bar widths use a square-root scale so small steps stay visible. Right column = share of the step above.</p>';
    var html = '<div class="grid g2">';
    html += card("Where do visitors come from?", "GA4 sessions by channel. Right value: sessions · purchases.", bars(ga.channels, function (r) { return esc(r.sessionDefaultChannelGroup); }, function (r) { return r.sessions; }, function (v, r) { return n(v) + " · " + n(r.ecommercePurchases); }));
    html += card("Is the shopping funnel tracked end to end?", "Event counts from GA4 for each step.", funnel);
    html += "</div>";
    html += '<div class="grid g2">';
    html += card("Campaigns &amp; UTM tags", "Every tagged link (utm_campaign) with its source / medium.", table([
      { h: "Campaign", f: function (r) { return esc(r.sessionCampaignName); } }, { h: "Source / medium", f: function (r) { return esc(r.sessionSourceMedium); } }, { h: "Sessions", n: 1, f: function (r) { return n(r.sessions); } }, { h: "Buys", n: 1, f: function (r) { return n(r.ecommercePurchases); } }, { h: "Revenue", n: 1, f: function (r) { return money2.format(r.purchaseRevenue || 0); } }
    ], ga.campaigns, 25));
    html += card("Source / medium", "Raw referrer pairs from GA4.", table([
      { h: "Source / medium", f: function (r) { return esc(r.sessionSourceMedium); } }, { h: "Sessions", n: 1, f: function (r) { return n(r.sessions); } }, { h: "Engaged", n: 1, f: function (r) { return r.sessions ? pct(r.engagedSessions / r.sessions) : "–"; } }, { h: "Buys", n: 1, f: function (r) { return n(r.ecommercePurchases); } }
    ], ga.source_medium, 25));
    html += "</div>";
    html += '<div class="grid g2">';
    html += card("Landing pages", "First page of each session.", table([
      { h: "Landing page", u: 1, f: function (r) { var p = r.landingPagePlusQueryString; return /^\//.test(p) ? link("https://holohunterz.com" + p, p) : esc(p); } }, { h: "Sessions", n: 1, f: function (r) { return n(r.sessions); } }, { h: "Engaged", n: 1, f: function (r) { return r.sessions ? pct(r.engagedSessions / r.sessions) : "–"; } }, { h: "Buys", n: 1, f: function (r) { return n(r.ecommercePurchases); } }
    ], ga.landing_pages, 30));
    html += card("All tracked events", "Every GA4 event name and how often it fired.", bars(ga.events, function (r) { return esc(r.eventName); }, function (r) { return r.eventCount; }, null, "bar--pink", 25));
    html += "</div>";
    return html;
  }

  function sales() {
    var s = D.sales_attribution || {};
    var st = s.by_sale_type || [];
    var tot = sum(st, "revenue") || 1;
    var colors = ["var(--cyan)", "var(--gold)", "var(--sky)", "var(--holo-a)"];
    var html = '<div class="kpis">' + kpi(n(s.orders_counted), "Orders", "last " + (s.range_days || 60) + " days") + kpi(money.format(sum(s.by_source, "revenue")), "Revenue") +
      st.map(function (r) { return kpi(money.format(r.revenue), r.key, n(r.orders) + " orders · " + pct(r.revenue / tot) + " of revenue"); }).join("") + "</div>";
    html += '<div class="grid g2">';
    html += card("Live rip / break vs sealed sales", "Share of revenue by sale type (from Shopify order lines).",
      '<div class="split" role="img" aria-label="Revenue by sale type">' + st.map(function (r, i) { return '<div style="width:' + (r.revenue / tot * 100).toFixed(1) + "%;background:" + colors[i % 4] + '">' + esc(r.key) + " " + pct(r.revenue / tot) + "</div>"; }).join("") + "</div>" +
      bars(s.by_day, function (r) { return esc(r.key); }, function (r) { return r.revenue; }, function (v, r) { return money.format(v) + " · " + r.orders; }, "bar--gold", 14).replace('<div class="bars">', '<p class="note" style="margin:12px 0 6px">Revenue by day</p><div class="bars">'));
    html += card("Which source brought the sale?", "Order referrer (last click) vs first touch.",
      bars(s.by_source, function (r) { return esc(r.key); }, function (r) { return r.revenue; }, function (v, r) { return money.format(v) + " · " + r.orders; }) +
      '<p class="note" style="margin:14px 0 6px">First touch</p>' +
      bars(s.by_first_touch, function (r) { return esc(r.key); }, function (r) { return r.revenue; }, function (v, r) { return money.format(v) + " · " + r.orders; }, "bar--pink"));
    html += "</div>";
    html += '<div class="grid g3">';
    html += card("UTM-tagged orders", "Orders whose landing URL carried utm_ tags.", (s.by_utm || []).length ? bars(s.by_utm, function (r) { return esc(r.key); }, function (r) { return r.revenue; }, function (v, r) { return money.format(v) + " · " + r.orders; }) : empty("No orders carried UTM tags in this window. Tag stream, YouTube and social links with utm_source / utm_medium / utm_campaign so sales show up here."));
    html += card("Landing page of the order", "", bars(s.by_landing, function (r) { return esc(r.key); }, function (r) { return r.revenue; }, function (v, r) { return money.format(v) + " · " + r.orders; }, "bar--gold"));
    html += card("Sales channel", "", bars(s.by_channel, function (r) { return esc(r.key); }, function (r) { return r.revenue; }, function (v, r) { return money.format(v) + " · " + r.orders; }));
    html += "</div>";
    var prods = s.by_product || [];
    var hasRev = prods.some(function (r) { return +r.revenue > 0; });
    var pcols = [{ h: "Product", f: function (r) { return esc(String(r.key).replace(/\s*\[[^\]]*\]$/, "")); } }, { h: "Orders", n: 1, f: function (r) { return n(r.orders); } }];
    if (hasRev) pcols.push({ h: "Revenue", n: 1, f: function (r) { return money2.format(r.revenue); } });
    html += card("Top products", hasRev ? "Revenue by product in the window." : "Orders containing each product. Per-product revenue is not in the feed yet.", table(pcols,
      prods.slice().sort(function (a, b) { return b.revenue - a.revenue || b.orders - a.orders; }), 25), "card--wide");
    return html;
  }

  var KIND_LABEL = { broken_link: "Broken link", redirected_link: "Redirected link", meta_desc_missing: "Missing meta description", meta_desc_short: "Meta description short", meta_desc_long: "Meta description long", title_short: "Title short", title_long: "Title long", h1_count: "H1 count", img_alt_missing: "Images missing alt" };
  function links() {
    var a = D.seo_audit || {};
    var issues = a.issues || [];
    var ic = a.issue_counts || {};
    var sevCount = { high: 0, med: 0, low: 0 };
    issues.forEach(function (i) { sevCount[i.severity] = (sevCount[i.severity] || 0) + 1; });
    var html = '<div class="kpis">' + kpi(n(a.pages), "Pages audited", Object.keys(a.pages_by_kind || {}).map(function (k) { return a.pages_by_kind[k] + " " + k; }).join(" · ")) +
      kpi(n(a.links_checked), "Links checked", "bot-blocked sites (403/429) not counted as broken") +
      kpi('<span class="bad">' + n(sevCount.high) + "</span>", "High") + kpi('<span class="warn">' + n(sevCount.med) + "</span>", "Medium") + kpi('<span style="color:var(--sky)">' + n(sevCount.low) + "</span>", "Low") + "</div>";
    html += '<div class="grid g2">';
    html += card("Issues by type", "Audit run " + ago(a.audit_generated_utc) + ".", bars(Object.keys(ic).map(function (k) { return { k: k, v: ic[k] }; }).sort(function (x, y) { return y.v - x.v; }), function (r) { return esc(KIND_LABEL[r.k] || r.k); }, function (r) { return r.v; }, null, "bar--gold", 20));
    var sch = a.schema_by_kind || {};
    var schRows = Object.keys(sch).map(function (k) { return { k: k, types: Object.keys(sch[k]).map(function (t) { return t + " " + sch[k][t]; }).join(" · ") }; });
    html += card("Structured data found", "Schema.org types per page kind (rich-result eligibility).", table([{ h: "Kind", f: function (r) { return esc(r.k); } }, { h: "Types · count", f: function (r) { return '<span class="muted">' + esc(r.types) + "</span>"; } }], schRows));
    html += "</div>";

    var kinds = Object.keys(ic);
    html += '<article class="card"><h3>All issues</h3><p class="note">Filter by severity or type, or search a URL.</p><div class="filters" id="issueFilters">' +
      ["all", "high", "med", "low"].map(function (s) { return '<button class="chip" data-sev="' + s + '" aria-pressed="' + (ui.sev === s) + '">' + (s === "all" ? "All" : s) + "</button>"; }).join("") +
      '<select id="kindSel" aria-label="Issue type"><option value="all">All types</option>' + kinds.map(function (k) { return '<option value="' + esc(k) + '"' + (ui.kind === k ? " selected" : "") + ">" + esc(KIND_LABEL[k] || k) + " (" + ic[k] + ")</option>"; }).join("") + "</select>" +
      '<input type="search" id="issueQ" placeholder="Search URL or detail" value="' + esc(ui.q) + '" aria-label="Search issues"></div><div id="issueTable"></div></article>';
    return html;
  }
  function drawIssues() {
    var box = document.getElementById("issueTable"); if (!box) return;
    var sevRank = { high: 0, med: 1, low: 2 };
    var q = ui.q.toLowerCase();
    var rows = ((D.seo_audit || {}).issues || []).filter(function (i) {
      return (ui.sev === "all" || i.severity === ui.sev) && (ui.kind === "all" || i.kind === ui.kind) && (!q || (i.url + " " + i.detail).toLowerCase().indexOf(q) >= 0);
    }).sort(function (a, b) { return sevRank[a.severity] - sevRank[b.severity]; });
    box.innerHTML = '<p class="note">' + n(rows.length) + " shown" + (rows.length > 300 ? " (first 300)" : "") + "</p>" + table([
      { h: "Sev.", f: function (r) { return '<span class="sev sev--' + esc(r.severity) + '">' + esc(r.severity) + "</span>"; } },
      { h: "Type", f: function (r) { return esc(KIND_LABEL[r.kind] || r.kind); } },
      { h: "URL", u: 1, f: function (r) { return link(r.url, /holohunterz\.com/.test(r.url) ? shortUrl(r.url) : r.url); } },
      { h: "Detail", u: 1, f: function (r) { return '<span class="muted">' + esc(r.detail) + "</span>"; } }
    ], rows, 300);
  }

  function images() {
    var a = D.seo_audit || {}, t = a.totals || {}, g = D.gsc || {}, ep = (a.endpoints || {})["/image-sitemap.xml"] || {};
    var withAlt = (t.img_total || 0) - (t.img_no_alt || 0);
    var altPct = t.img_total ? withAlt / t.img_total : 0;
    var html = '<div class="kpis">' +
      kpi('<span class="' + (altPct > 0.95 ? "good" : altPct > 0.8 ? "warn" : "bad") + '">' + pct(altPct) + "</span>", "Images with alt text", n(withAlt) + " of " + n(t.img_total) + " image tags") +
      kpi('<span class="' + (t.img_no_alt ? "warn" : "good") + '">' + n(t.img_no_alt) + "</span>", "Missing alt", "across all audited pages") +
      kpi('<span class="' + (t.img_no_dimensions ? "warn" : "good") + '">' + n(t.img_no_dimensions) + "</span>", "No width/height", "causes layout shift") +
      kpi(n(ep.image_count), "Images in image sitemap", n(ep.url_count) + " URLs · in robots.txt: " + (ep.in_robots ? "yes" : "no")) +
      kpi(n(a.images_checked), "Image files checked") + "</div>";
    var alt = (a.issues || []).filter(function (i) { return i.kind === "img_alt_missing"; }).map(function (i) { var m = /(\d+) of (\d+)/.exec(i.detail) || [0, 0, 0]; return { url: i.url, miss: +m[1], tot: +m[2] }; }).sort(function (x, y) { return y.miss - x.miss; });
    html += '<div class="grid g2">';
    html += card("Pages with the most images missing alt", "Fix these first. Right value: missing / total on page.", bars(alt, function (r, full) { return full ? r.url : esc(shortUrl(r.url)); }, function (r) { return r.miss; }, function (v, r) { return v + " / " + r.tot; }, "bar--gold", 15));
    html += card("Google Image search: queries", "Image-search queries that showed our pictures.", table([
      { h: "Query", f: function (r) { return esc(r.query); } }, { h: "Clicks", n: 1, f: function (r) { return n(r.clicks); } }, { h: "Impr.", n: 1, f: function (r) { return n(r.impressions); } }, { h: "Pos.", n: 1, f: function (r) { return nf1.format(r.position); } }
    ], (g.image_queries || []).slice().sort(function (a, b) { return b.impressions - a.impressions; }), 20));
    html += "</div>";
    html += card("Google Image search: pages", "Pages whose images appear in Google Images.", table([
      { h: "Page", u: 1, f: function (r) { return link(r.page); } }, { h: "Clicks", n: 1, f: function (r) { return n(r.clicks); } }, { h: "Impr.", n: 1, f: function (r) { return n(r.impressions); } }, { h: "CTR", n: 1, f: function (r) { return pct(r.ctr); } }, { h: "Pos.", n: 1, f: function (r) { return nf1.format(r.position); } }
    ], (g.image_pages || []).slice().sort(function (a, b) { return b.impressions - a.impressions; }), 25), "card--wide");
    return html;
  }

  var RENDER = { overview: overview, search: search, traffic: traffic, sales: sales, links: links, images: images };
  var FEEDS = { overview: ["seo_audit", "gsc", "ga4", "health"], search: ["gsc", "bing"], traffic: ["ga4"], sales: ["sales_attribution"], links: ["seo_audit"], images: ["seo_audit", "gsc"] };
  function renderTab(id) {
    var el = document.getElementById("tab-" + id);
    var errs = FEEDS[id].filter(function (f) { return D["_err_" + f]; });
    var pre = errs.length ? '<div class="err" style="margin-bottom:12px">Could not read: ' + errs.map(function (f) { return esc(f) + ".json (" + esc(D["_err_" + f]) + ")"; }).join(", ") + ". Showing what loaded.</div>" : "";
    try { el.innerHTML = pre + RENDER[id](); }
    catch (e) { el.innerHTML = pre + '<div class="err">This tab hit an error: ' + esc(e.message) + "</div>"; if (window.console) console.warn(e); }
    if (id === "links") { wireIssues(); drawIssues(); }
  }
  function renderAll() {
    renderHealth();
    var ga = D.ga4 || {};
    document.querySelector("#liveUsers b").textContent = ga.realtime_active_users != null ? n(ga.realtime_active_users) : "–";
    Object.keys(RENDER).forEach(renderTab);
  }
  function wireIssues() {
    var f = document.getElementById("issueFilters"); if (!f) return;
    f.querySelectorAll(".chip").forEach(function (b) { b.onclick = function () { ui.sev = b.dataset.sev; f.querySelectorAll(".chip").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); drawIssues(); }; });
    document.getElementById("kindSel").onchange = function (e) { ui.kind = e.target.value; drawIssues(); };
    document.getElementById("issueQ").oninput = function (e) { ui.q = e.target.value; drawIssues(); };
  }
  function show(id) {
    ui.tab = id;
    document.querySelectorAll(".tabs button").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.tab === id); });
    Object.keys(RENDER).forEach(function (k) { document.getElementById("tab-" + k).hidden = k !== id; });
    if (location.hash !== "#" + id) history.replaceState(null, "", "#" + id);
  }
  document.querySelectorAll(".tabs button").forEach(function (b) { b.onclick = function () { show(b.dataset.tab); }; });
  var start = (location.hash || "").slice(1);
  show(RENDER[start] ? start : "overview");
  load();
  setInterval(function () { if (!document.hidden) load(); }, POLL_MS);
  var lastLoad = Date.now();
  document.addEventListener("visibilitychange", function () { if (!document.hidden && Date.now() - lastLoad > 60000) { lastLoad = Date.now(); load(); } });
})();
