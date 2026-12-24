/* HH Master Dashboard · "Shipping P/L" tab (HH Blog & SEO, Dec 24 2026, Holo's request).
   Data: data/shipping_pl.json, written hourly by collector/shipping.py from Shopify orders (read-only).
   Aggregates only. Label cost and net P/L stay empty ("waiting on label data") until labels are connected
   (Shippo key, or a Pirate Ship export). Never shows made-up numbers. Uses the dashboard's own helpers and styles. */
(function () {
  if (typeof TABS === 'undefined' || typeof F === 'undefined' || typeof render !== 'function') return;
  if (TABS.some(t => t[0] === 'sp')) return;
  const SRC = (location.pathname.indexOf('/preview/') >= 0 ? '../' : '') + 'data/shipping_pl.json';
  let S = null, err = '', per = 'week';
  const TYPES = [['standard', 'Standard', 'Paid shipping ($8 US / $30 intl)', 'cyan'],
                 ['bulk', 'Bulk', '$8 base once per weekly bag + USPS by weight', 'violet'],
                 ['rank5', 'Rank 5 (free bulk)', 'Comp: bulk shipped free', 'gold'],
                 ['freeweek', 'Free shipping week', 'Comp: new email sign-up week', 'emerald']];
  const PER = [['week', 'This week'], ['month', 'This month'], ['year', 'This year']];
  const st2 = document.createElement('style');
  st2.textContent = '@media (min-width:1101px){#tabs{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}}'
    + '.sp-wt{display:grid;grid-template-columns:minmax(0,1.2fr) repeat(4,minmax(0,1fr));gap:6px 12px;font:500 13.5px/1.45 var(--ui);color:var(--mute)}'
    + '.sp-wt b{color:#fff;font-weight:600;text-align:right;font-variant-numeric:tabular-nums}.sp-wt .h{font:700 11px var(--mono);letter-spacing:.1em;text-transform:uppercase;text-align:right}'
    + '.sp-wt .h:first-child{text-align:left}.sp-wait{color:var(--dim);font-weight:500}'
    + '@media (max-width:700px){.sp-wt{grid-template-columns:minmax(0,1fr) repeat(2,minmax(0,1fr))}.sp-wt .x{display:none}}';
  document.head.appendChild(st2);
  TABS.push(['sp', 'Shipping P/L', 'Charged · labels · comps']);
  const WAIT = '<span class="sp-wait">Waiting on label data</span>';
  const nowKey = () => { const p = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })); const z = n => String(n).padStart(2, '0');
    if (per === 'year') return String(p.getFullYear()); if (per === 'month') return p.getFullYear() + '-' + z(p.getMonth() + 1);
    p.setDate(p.getDate() - p.getDay()); return p.getFullYear() + '-' + z(p.getMonth() + 1) + '-' + z(p.getDate()); };
  const cur = () => { const k = nowKey(); return ((S && S[per]) || []).find(x => x.key === k) || { key: k }; };
  const keyLabel = r => !r ? '' : per === 'week' ? 'Week of ' + dl(r.key) : per === 'month' ? dl(r.key) : r.key;
  const g = (r, b) => (r && r[b]) || { orders: 0, charged: 0, labeled: 0, cost: null, pl: null };
  const updated = () => S && S.updated ? new Date(S.updated).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT' : '';
  function pane() {
    if (err || (S && !S.ok)) return sec('01', 'SHIPPING P/L', 'What shipping earns or costs us', '', `<div class="grid g2">${card('gold', `<div class="lab"><i></i>Waiting for data</div><div class="sub" style="margin-top:10px">${esc(err || S.error || 'No data yet.')}</div>`)}</div>`);
    if (!S) return sec('01', 'SHIPPING P/L', 'What shipping earns or costs us', '', '<div class="sub">Loading…</div>');
    const r = cur(), A = g(r, 'all'), lab = S.labels && S.labels.connected;
    const comps = g(r, 'rank5').orders + g(r, 'freeweek').orders;
    const pills = `<div class="pills" id="spp">${PER.map(([k, n]) => `<button type="button" class="${per === k ? 'on' : ''}" data-spp="${k}">${n}</button>`).join('')}</div>`;
    const meta = keyLabel(r) + (r.all ? '' : ' · no orders yet') + ' · Updated ' + esc(updated()) + ' · weeks run Sun–Sat, Pacific';
    let h = `<div style="margin:0 0 18px">${pills}</div>`;
    h += sec('01', 'SHIPPING P/L', 'What shipping earns or costs us', meta, `<div class="grid g4 eq">
      ${card('cyan', `<div class="lab"><i></i>Charged to customers</div><div class="big sm">${fm(A.charged)}</div><div class="sub">${fn(A.orders)} order${A.orders === 1 ? '' : 's'} · from Shopify</div>`)}
      ${card('violet', `<div class="lab"><i></i>Label cost</div><div class="big sm">${A.cost == null ? '—' : fm(A.cost)}</div><div class="sub">${A.cost == null ? WAIT : fn(A.labeled) + ' labels matched'}</div>`)}
      ${card(A.pl == null ? 'violet' : A.pl >= 0 ? 'emerald' : 'red', `<div class="lab"><i></i>Net shipping P/L</div><div class="big sm">${A.pl == null ? '—' : (A.pl >= 0 ? '▲ ' : '▼ ') + fm(Math.abs(A.pl))}</div><div class="sub">${A.pl == null ? WAIT : (A.pl >= 0 ? 'profit' : 'loss') + ' on labeled orders'}</div>`)}
      ${card('gold', `<div class="lab"><i></i>Comps given</div><div class="big sm">${fn(comps)}</div><div class="sub">Rank 5 ${fn(g(r, 'rank5').orders)} · Free week ${fn(g(r, 'freeweek').orders)}</div>`)}
    </div>`);
    const mon = (S.month || []).slice(-12).map(m => ({ x: m.key, charged: g(m, 'all').charged, cost: g(m, 'all').cost || 0 }));
    const keys = [{ k: 'charged', n: 'Charged', type: 'bar', c: '77,245,232', c2: '164,124,255', fmt: v => fm(v, 0) }];
    if (lab) keys.push({ k: 'cost', n: 'Label cost', type: 'bar', c: '255,79,216', c2: '255,207,107', fmt: v => fm(v, 0) });
    const bars = mon.length ? chart(mon, keys, { w: 800, h: 300 }) : '<div class="sub">No orders this year yet.</div>';
    const brk = TYPES.map(([k, n, d]) => { const c = g(r, k); return [`${n}<br><small>${d}</small>`, `${fn(c.orders)} · ${fm(c.charged)}${c.pl == null ? '' : ' · ' + (c.pl >= 0 ? '▲ ' : '▼ ') + fm(Math.abs(c.pl))}`]; });
    h += sec('02', 'BY MONTH & TYPE', 'Where shipping money comes from', 'Monthly bars: last 12 months' + (lab ? '' : ' · label cost bars appear once labels are connected'), `<div class="grid g64">
      <div class="panel"><div class="ph"><h3>Charged${lab ? ' vs label cost' : ''} by month</h3></div>${bars}</div>
      <div class="panel"><div class="ph"><h3>Breakdown</h3><span class="s">${esc(keyLabel(r))}</span></div><div style="display:grid;gap:12px">${rows2(brk)}</div>
      <div class="sub" style="margin-top:14px">Orders · charged${lab ? ' · P/L' : ''}. Comps are $0 charged; their cost is the label.</div></div></div>`);
    const W = S.weights || [];
    const wt = `<div class="sp-wt"><span class="h">Order weight</span><span class="h">Orders</span><span class="h x">Charged</span><span class="h">Label cost</span><span class="h x">Avg label</span>`
      + W.map(w => `<span>${esc(w.range)}</span><b>${fn(w.orders)}</b><b class="x">${fm(w.charged)}</b><b>${w.cost == null ? '—' : fm(w.cost)}</b><b class="x">${w.cost == null || !w.labeled ? '—' : fm(w.cost / w.labeled)}</b>`).join('') + '</div>';
    const wnote = (S.unweighed ? `${fn(S.unweighed)} order${S.unweighed === 1 ? '' : 's'} not counted here: a product in ${S.unweighed === 1 ? 'it' : 'them'} has no weight in Shopify yet (waiting on pack weights). ` : '')
      + (lab ? '' : 'Label cost and average label fill in once labels are connected.');
    h += sec('03', 'COST BY WEIGHT', 'What each weight band costs to ship', `This year · ship-from ZIP ${esc(S.zip || '83877')}`, `<div class="panel">${wt}<div class="sub" style="margin-top:14px">${wnote}</div></div>`);
    if (!lab) h += sec('04', 'MISSING DATA', 'What this tab is still waiting on', '', `<div class="grid g2">${card('gold', `<div class="lab"><i></i>Label costs</div><div class="sub" style="margin-top:10px">Labels are bought in Pirate Ship, which isn't connected. Label cost and P/L show once a Shippo key is added or a Pirate Ship export is loaded.</div>`)}${card('gold', `<div class="lab"><i></i>Pack weights</div><div class="sub" style="margin-top:10px">${S.unweighed ? fn(S.unweighed) + (S.unweighed === 1 ? ' order this year contains a product' : ' orders this year contain products') + ' without a weight in Shopify.' : 'Every order this year has weights.'}</div>`)}</div>`);
    return h;
  }
  F.sp = pane;
  function wire() { document.querySelectorAll('#spp button').forEach(b => b.onclick = () => { per = b.dataset.spp; render(); }); }
    // re-bind pill clicks after each render without touching the dashboard's own code
  new MutationObserver(() => { if (st.tab === 'sp') wire(); }).observe(document.getElementById('panes'), { childList: true });
  if ((location.hash || '').slice(1) === 'sp') st.tab = 'sp';
  fetch(SRC + '?t=' + Date.now(), { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('No shipping data published yet (' + r.status + ').'); return r.json(); })
    .then(d => { S = d; }).catch(e => { err = e.message || String(e); }).finally(() => render());
  render();
})();
