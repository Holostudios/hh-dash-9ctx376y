/* HH Master Dashboard · Fulfillment & Shipping tab (rev52, Order Printer for HH Fulfillment, Dec 24 2026).
   Data: data/fulfillment.json, written hourly by collector/collect.py "fulfillment" from the HH Fulfillment app
   (/api/metrics.json, read-only token). Aggregates only: no usernames, names, emails, addresses or order numbers.
   Pending and cost-not-on-file orders are never counted as profit. Uses the dashboard's own helpers and styles. */
(function () {
  if (typeof TABS === 'undefined' || typeof F === 'undefined' || typeof render !== 'function') return;
  if (TABS.some(t => t[0] === 'ff')) return;
  const SRC = (location.pathname.indexOf('/preview/') >= 0 ? '../' : '') + 'data/fulfillment.json';
  const APP = 'https://printer.holohunterz.com';
  let FF = null, err = '', ps = { p: 'week', from: '', to: '' };
  TABS.push(['ff', 'Fulfillment', 'Shipping profit · bags · gifts']);
  { const c = document.createElement('style'); c.textContent = '@media (min-width:1101px){html body #tabs{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}}'; document.head.appendChild(c); }
  const PL = [['week', 'This week'], ['lastweek', 'Last week'], ['month', 'This month'], ['lastmonth', 'Last month'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom']];
  const pl$ = v => v == null ? '—' : (v >= 0 ? '▲ ' : '▼ ') + fm(Math.abs(v)) + (v >= 0 ? ' profit' : ' loss');
  const link = (path, label) => `<a class="chip mu" href="${APP + path}" target="_blank" rel="noopener">${label} ↗</a>`;
  function customShip() {
    const W = ((FF.series || {}).shipByWeek || []).filter(w => (!ps.from || w.week >= sunday(ps.from)) && (!ps.to || w.week <= ps.to));
    const s = W.reduce((a, w) => { for (const k of ['charged', 'cost', 'pl', 'orders', 'atLoss', 'pending', 'pendingCharged', 'noCost', 'noCostCharged']) a[k] = (a[k] || 0) + (+w[k] || 0); return a; }, {});
    for (const k of ['charged', 'cost', 'pl', 'pendingCharged', 'noCostCharged']) s[k] = Math.round((s[k] || 0) * 100) / 100;
    s.avg = s.orders ? Math.round(s.pl / s.orders * 100) / 100 : 0; s.weeks = W.length; return s;
  }
  function sunday(d) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - x.getUTCDay()); return x.toISOString().slice(0, 10); }
  function pane() {
    if (err) return sec('01', 'FULFILLMENT', 'Fulfillment', '', `<div class="grid g2">${card('gold', `<div class="lab"><i></i>Waiting for data</div><div class="sub">${esc(err)}</div><div style="margin-top:12px">${link('/admin/ff', 'Open Fulfillment center')}</div>`)}</div>`);
    if (!FF) return sec('01', 'FULFILLMENT', 'Fulfillment', '', '<div class="sub">Loading…</div>');
    const P = FF.periods || {}, cur = ps.p === 'custom' ? null : P[ps.p], S = cur ? cur.ship : customShip(), O = cur ? cur.ops : null;
    const lbl = cur ? `${esc(cur.label)}${cur.from ? ' · ' + dl(cur.from) + ' – ' + dl(cur.to) : ''}` : `Custom · ${S.weeks} week${S.weeks === 1 ? '' : 's'} (whole Sunday weeks)`;
    const pills = `<div class="pills" id="ffp">${PL.map(([k, n]) => `<button type="button" class="${ps.p === k ? 'on' : ''}" data-ffp="${k}">${n}</button>`).join('')}</div>`
      + (ps.p === 'custom' ? `<div class="pills" style="margin-top:10px"><input type="date" id="ffFrom" value="${esc(ps.from)}"> <input type="date" id="ffTo" value="${esc(ps.to)}"> <button type="button" id="ffGo">Apply</button></div>` : '');
    const fresh = `Updated ${esc(new Date(FF.generatedAt || FF.updated_utc || Date.now()).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} PT` + (FF.sample ? ' · sample data' : '');
    const plc = S.pl == null ? 'violet' : S.pl >= 0 ? 'emerald' : 'red';
    const say = S.orders ? `We charged <b>${fm(S.charged)}</b> for shipping and paid <b>${fm(S.cost)}</b> for labels, so shipping ${S.pl >= 0 ? 'made' : 'lost'} <b>${fm(Math.abs(S.pl))}</b>.` : 'No shipped orders with a label cost in this period yet.';
    const left = [S.noCost ? `${fn(S.noCost)} order${S.noCost === 1 ? '' : 's'} with no label cost on file` : '', S.pending ? `${fn(S.pending)} pending order${S.pending === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
    let h = `<div style="margin:0 0 18px">${pills}</div>`;
    h += sec('01', 'SHIPPING P/L', 'What shipping earns or costs us', lbl + ' · ' + fresh, `<div class="sub" style="font-size:16px;margin:0 0 16px">${say}${left ? ` Not counted: ${left}.` : ''}</div><div class="grid g4 eq">
      ${card('cyan', `<div class="lab"><i></i>Charged for shipping</div><div class="big">${fm(S.charged)}</div><div class="sub">from ${fn(S.orders)} orders</div>`)}
      ${card('violet', `<div class="lab"><i></i>Label cost</div><div class="big">${fm(S.cost)}</div><div class="sub">what Shippo charged us</div>`)}
      ${card(plc, `<div class="lab"><i></i>Shipping P/L</div><div class="big">${pl$(S.pl)}</div><div class="sub">${fn(S.atLoss)} order${S.atLoss === 1 ? '' : 's'} lost money on shipping</div>`)}
      ${card('gold', `<div class="lab"><i></i>Not counted yet</div><div class="big">${fn((S.noCost || 0) + (S.pending || 0))}</div><div class="sub">${fn(S.noCost)} with no label cost · ${fn(S.pending)} pending</div>`)}
    </div>` + (((FF.series || {}).shipByWeek || []).length ? `<div style="margin-top:20px">${card('sky', `<div class="lab"><i></i>Shipping profit or loss, last 12 weeks</div>` + chart(FF.series.shipByWeek.slice(0, 12).reverse().map(w => ({ x: w.week, pl: w.pl, cost: w.cost })), [{ k: 'cost', n: 'Label cost', c: '164,124,255', type: 'bar', fmt: v => fm(v) }, { k: 'pl', n: 'P/L', c: '93,255,176', fmt: v => fm(v) }], { h: 220, ticks: 6 }))}</div>` : '')
      + `<div style="margin-top:14px">${link('/admin/ff?shippl=1', 'See each order')}${TABS.some(t => t[0] === 'sp') ? ' <a class="chip mu" href="#sp" data-goto="sp">Charged by shipping type &amp; weight →</a>' : ''}</div>`);
    if (O) h += sec('02', 'ORDERS & BAGS', 'Orders, bags and customers', lbl, `<div class="grid g4 eq">
      ${card('cyan', `<div class="lab"><i></i>Orders</div><div class="big">${fn(O.orders)}</div><div class="sub">${fm(O.revenue)} · avg ${fm(O.avgOrder)}</div>`)}
      ${card('magenta', `<div class="lab"><i></i>Bags</div><div class="big">${fn(O.bags)}</div><div class="sub"><b>${O.bagsPerCustomer ?? '—'}</b> per customer on average</div>`)}
      ${card('violet', `<div class="lab"><i></i>Customers</div><div class="big">${fn(O.customers)}</div><div class="sub"><b>${O.ordersPerCustomer ?? '—'}</b> orders per customer · ${fn(O.items)} items</div>`)}
      ${card('emerald', `<div class="lab"><i></i>Packed</div><div class="big">${fn(O.packed)}</div><div class="sub"><b>${fn(O.toPack)}</b> still to pack</div>`)}
    </div>` + (((FF.series || {}).byWeek || []).length ? `<div style="margin-top:20px">${card('sky', `<div class="lab"><i></i>Orders per week</div>` + chart(FF.series.byWeek.slice(0, 12).reverse().map(w => ({ x: w.period, orders: w.orders, customers: w.customers })), [{ k: 'orders', n: 'Orders', c: '77,245,232', type: 'bar' }, { k: 'customers', n: 'Customers', c: '255,79,216' }], { h: 220, ticks: 6 }))}</div>` : ''));
    else h += sec('02', 'ORDERS & BAGS', 'Orders, bags and customers', '', `<div class="sub">Pick a fixed period above to see orders, bags and customers.</div>`);
    const G = FF.gifts || {}, gk = { week: 'week', month: 'month', year: 'year' }[ps.p], g = gk && G[gk], L = FF.giveawayLedger || {}, lg = L[{ week: 'week', month: 'month', year: 'year', all: 'all' }[ps.p]];
    h += sec('03', 'GIVEAWAYS & GIFTS', 'What we gave back', lbl, `<div class="grid g4 eq">
      ${card('gold', `<div class="lab"><i></i>Giveaways</div><div class="big">${O ? fn(O.giveaways) : '—'}</div><div class="sub">${O ? 'items given away' : 'pick a fixed period'}</div>`)}
      ${card('rose', `<div class="lab"><i></i>Donations</div><div class="big">${O ? fn(O.donations) : '—'}</div><div class="sub">donated items</div>`)}
      ${card('orange', `<div class="lab"><i></i>Giveaway ledger</div><div class="big">${lg ? fm(lg.value) : '—'}</div><div class="sub">${lg ? fn(lg.n) + ' prizes won' : 'week, month, year or all time'}</div>`)}
      ${card('magenta', `<div class="lab"><i></i>Gifts</div><div class="big">${g ? fn(g.hhCount + g.custCount) : '—'}</div><div class="sub">${g ? `HoloHunterz ${fm(g.hhValue)} · customer ${fm(g.custValue)}` : 'this week, month or year'}</div>`)}
    </div><div style="margin-top:14px">${link('/admin/awards', 'Open giveaways')}</div>`);
    const H = FF.held || {}, R2 = FF.rips || {}, B = FF.bulk || {}, X = FF.shippo || {};
    const mode = { live: ['ok', 'Live'], test: ['warn', 'Test mode'], off: ['bad', 'Not connected'] }[X.mode] || ['mu', '—'];
    h += sec('04', 'RIGHT NOW', 'What needs us now', fresh, `<div class="grid g4 eq">
      ${card('sky', `<div class="lab"><i></i>Held bags</div><div class="big">${fn(H.bags)}</div><div class="sub">bags we're holding to ship later</div>`)}
      ${card('red', `<div class="lab"><i></i>Needs attention</div><div class="big">${fn(H.attention)}</div><div class="sub">customers with a problem to fix${R2.missed ? ` · ${fn(R2.missed)} not opened on stream` : ''}</div>`)}
      ${card('violet', `<div class="lab"><i></i>Bulk</div><div class="big">${fn(B.bags)}</div><div class="sub">bulk bags waiting</div>`)}
      ${card('emerald', `<div class="lab"><i></i>Shippo</div><div class="big"><span class="chip ${mode[0]}">${mode[1]}</span></div><div class="sub">${X.mode === 'live' ? `${fn(X.labels)} labels bought · ${fn(X.delivered)} delivered` : 'real labels unlock when the live key is added'}</div>`)}
    </div><div style="margin-top:14px">${link('/admin/ff', 'Open Fulfillment center')}</div>`);
    return h;
  }
  F.ff = pane;
  function wire() {
    document.querySelectorAll('[data-ffp]').forEach(b => b.onclick = () => { ps.p = b.dataset.ffp; if (ps.p === 'custom' && !ps.from) { const t = new Date(); ps.to = t.toISOString().slice(0, 10); t.setDate(t.getDate() - 56); ps.from = t.toISOString().slice(0, 10); } render(); });
    document.querySelectorAll('[data-goto]').forEach(a => a.onclick = e => { e.preventDefault(); st.tab = a.dataset.goto; render(); scrollTo(0, 0); });
    const go = document.getElementById('ffGo'); if (go) go.onclick = () => { const f = document.getElementById('ffFrom').value, t = document.getElementById('ffTo').value; if (!f || !t || f > t) { if (typeof toast === 'function') toast('Pick a valid start and end date'); return; } ps.from = f; ps.to = t; render(); };
  }
  const base = window.render; window.render = function () { base(); if (st.tab === 'ff') wire(); };
  if (location.hash === '#ff') st.tab = 'ff';
  render();
  fetch(SRC + '?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(new Error('no data file yet')))
    .then(j => { if (!j || j.waiting || !j.periods) err = (j && j.note) || 'The first hourly sync from the Fulfillment app has not run yet.'; else FF = j; })
    .catch(e => { err = 'The first hourly sync from the Fulfillment app has not run yet.'; })
    .finally(() => { if (st.tab === 'ff') render(); });
})();
