(function(){
  window.addEventListener('error', function(e){ window.__DASH_ERR = (e.message||String(e)) + ' @' + e.lineno + ':' + e.colno; });
  try {
  const D = window.DASH || {};

  const TABS = [
    ["ov","Overview"],["tr","Traffic"],["fn","Blog → Sale"],["of","Offers & Pop-ups"],
    ["pr","Products"],["yt","YouTube"],["gg","Google Growth"],["sy","System health"]
  ];
  const $ = id => document.getElementById(id);
  const esc = s => String(s??"").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num = (n, d=0) => (n===null||n===undefined||n==="") ? null : Number(n).toLocaleString(undefined,{maximumFractionDigits:d,minimumFractionDigits:d});
  const money = n => (n===null||n===undefined||n==="") ? null : "$" + Number(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
  const pct = (n, d=1) => (n===null||n===undefined||n==="") ? null : (Number(n)*100).toFixed(d).replace(/\.0$/,"") + "%";
  const pageSpot = p => {
    if (p===null||p===undefined||p==="") return null;
    const n = Math.floor((Number(p)-1)/10)+1;
    const ord = n===1?"st":n===2?"nd":n===3?"rd":"th";
    return "page " + n + "  ·  about spot " + Number(p).toFixed(1);
  };
  function infoBtn(key){ return `<button class="info" data-i="${esc(key)}" aria-label="How this is counted">i</button>`; }
  function deltaEl(v){
    if (v===null||v===undefined) return "";
    const up = v>0.005, down = v<-0.005, cls = up?"up":down?"down":"flat";
    const arrow = up?"▲":down?"▼":"•";
    return `<span class="delta ${cls}">${arrow} ${pct(v,0)} vs the 28 days before</span>`;
  }
  function pending(title, need, iKey, tone){
    return `<div class="card pending tone-${tone||'violet'}"><div class="k"><div><div class="label">${esc(title)}</div></div>${infoBtn(iKey)}</div>
      <div class="big">Not tracked yet</div>
      <div class="need">${esc(need||"This card fills itself on the next hourly build once the source is connected.")}</div></div>`;
  }
  function spark(svg, rows, color){
    if (!svg) return;
    const pts = (rows||[]).map(r => Number(r.y??r.sessions??r.sales??0));
    if (!pts.length){ svg.innerHTML=""; return; }
    const w=svg.viewBox.baseVal.width||640, h=svg.viewBox.baseVal.height||46;
    const min=Math.min(...pts), max=Math.max(...pts);
    const span=(max-min)||1;
    const step=w/Math.max(pts.length-1,1);
    const path=pts.map((y,i)=> (i?"L":"M")+ (i*step).toFixed(1)+","+ (h-4-((y-min)/span)*(h-8)).toFixed(1)).join(" ");
    svg.innerHTML = `<path d="${path}" fill="none" stroke="${color||'#5cffd7'}" stroke-width="2.2" stroke-linecap="round"/>`;
  }
  function ring(el, value){
    if (!el) return;
    const v = Math.max(0, Math.min(1, Number(value)||0));
    const C=2*Math.PI*18;
    el.innerHTML = `<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="5"/>
      <circle cx="22" cy="22" r="18" fill="none" stroke="url(#rg)" stroke-width="5" stroke-linecap="round"
        stroke-dasharray="${C}" stroke-dashoffset="${C-C*v}" transform="rotate(-90 22 22)"/>
      <defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#5cffd7"/><stop offset="1" stop-color="#ff5ca8"/></linearGradient></defs></svg>`;
  }
  function countUp(el, target, kind){
    if (target===null||target===undefined) return;
    const t = Number(target);
    const start = performance.now();
    const dur = 900;
    const tick = now => {
      const p = Math.min(1, (now-start)/dur);
      const eased = 1-Math.pow(1-p,3);
      const cur = t*eased;
      el.textContent = kind==="money"?money(cur):kind==="pct"?pct(cur,1):num(kind==="int"?Math.round(cur):cur, kind==="int"?0:2);
      if (p<1) requestAnimationFrame(tick);
      else el.textContent = kind==="money"?money(t):kind==="pct"?pct(t,1):num(t, kind==="int"?0: (Number.isInteger(t)?0:2));
    };
    requestAnimationFrame(tick);
  }

  const I = {
    visitors:["People on the site","Google Analytics (GA4) counts sessions for the last 28 days.","We remove visits from Shopify admin, theme previews, and /admin.","Stored in the dashboard build; refreshed every hour."],
    sales:["Sales","Shopify order totals for the last 28 calendar days.","A $0 here is real when no orders landed in that window — we do not fill it in.","If the daily series is behind, the yellow chip says so."],
    orders:["Orders","Paid (and recorded) Shopify orders in the same 28 days as Sales.","Compared with the 28 days before that, from the same snapshot."],
    conversion:["Buyers out of visitors","Orders divided by Shopify sessions in that same 28-day window.","Example: 0 orders and 1,000 sessions is 0%, not a missing number."],
    yt_views:["YouTube views","Last-28-day views need the YouTube Analytics connection.","Until then we only show the public all-time channel total, clearly labeled.","The moment Atlas adds yt-analytics.readonly, this tile switches to the 28-day number and backfills history."],
    yt_subs:["Subscribers","Public current total from the YouTube Data API.","Gained vs lost in the last 28 days appears once YouTube Analytics is connected."],
    growth:["How visits have been moving","Each point is a real day from the store snapshot or from blog-landing sessions in GA4.","Missing days are not filled with made-up points."],
    news:["Set & TCG news","Pulled from the official Pokémon, One Piece, PokeBeach, and Serebii news pages.","Sorted by the article’s real date. Product indexes and nav junk are hidden.","If the newest item is over 48 hours old while a source has something newer, this banner turns yellow and the radar re-runs."],
    traffic:["Where people come from","Store session sources from the Shopify snapshot, same window as the chart.","Google Analytics (after removing your own visits) is used when that card is present."],
    funnel:["From a blog post to a sale","GA4, last 28 days, only sessions that started on a /blogs/ page.","Steps are view product, add to cart, start checkout, and purchase — when those events exist.","If an event has never fired site-wide, the step says “not tracked yet” and fills in automatically once it appears. A real zero stays a zero."],
    video:["Video plays","GA4 enhanced measurement events (video_start, progress, complete).","YouTube iframes must include enablejsapi=1 for these to fire. That change belongs on a test copy, not the live theme from here."],
    offers:["Offers & pop-ups","The live store loads Klaviyo (company_id WbSaRZ) for email and pop-ups.","Codes and lifetime uses come from Shopify Admin, refreshed each hourly build.","Pop-up views and signups appear once Klaviyo is connected. We do not guess them."],
    products:["Products","Last 28 days uses the daily sales series (it may honestly be empty).","The longer snapshot (FIFO profit) is labeled with its real date range — not mixed into the 28-day view."],
    youtube:["YouTube tab","Public totals (subscribers, all-time views, video count) from the YouTube Data API.","28-day views, watch time, subscribers gained, and embedded views need yt-analytics.readonly. Atlas owns that sign-in."],
    google:["How people find us on Google","Google Search Console, one window: last 28 days.","“New people finding us” means searches that are not our name. “People searching our name” is brand.","Times shown = impressions. % who clicked = clicks ÷ times shown. Our spot is said as a Google page, not jargon."],
    opp:["Search opportunities","We compare the share of people who clicked with what is typical for that Google spot.","Only real Search Console rows. If there is no click data, the card says so."],
    system:["System health","Engine score, self-heal, and source freshness.","This is the only tech tab — the others stay in plain language."]
  };

  let pop;
  function bindInfo(root){
    root.querySelectorAll("[data-i]").forEach(btn=>{
      btn.addEventListener("click", ev=>{
        ev.stopPropagation();
        const key = btn.getAttribute("data-i");
        const lines = I[key] || ["How this is counted","Source, window, and how it is stored live in the build. Nothing here is a sample number."];
        if (pop) pop.remove();
        pop = document.createElement("div");
        pop.className = "pop";
        pop.innerHTML = `<b>${esc(lines[0])}</b>${lines.slice(1).map(x=>`<div>${esc(x)}</div>`).join("")}`;
        document.body.appendChild(pop);
        const r = btn.getBoundingClientRect();
        pop.style.top = (window.scrollY + r.bottom + 8) + "px";
        pop.style.left = Math.min(window.scrollX + r.left - 200, window.scrollX + window.innerWidth - 340) + "px";
      });
    });
  }
  document.addEventListener("click", ()=>{ if(pop){ pop.remove(); pop=null; }});

  // Tabs
  const tabs = $("tabs");
  function showTab(id){
    document.querySelectorAll(".tabs button").forEach((x,i)=>x.classList.toggle("on", TABS[i][0]===id));
    document.querySelectorAll(".panel").forEach(p=>p.classList.toggle("on", p.getAttribute("data-tab")===id));
  }
  TABS.forEach(([id,label])=>{
    const b=document.createElement("button");
    b.textContent=label;
    b.addEventListener("click",()=>showTab(id));
    tabs.appendChild(b);
  });
  showTab(new URLSearchParams(location.search).get("tab") || "ov");

  $("asof").innerHTML = `Updated ${esc(D.generated || "—")}` +
    (D.freshness && D.freshness.stale_count ? `<div class="dim">${D.freshness.stale_count} source${D.freshness.stale_count>1?"s":""} behind — numbers are still real, just not the newest day</div>` : "");

  // Freshness chips
  (D.sources||[]).forEach(s=>{
    const el=document.createElement("span");
    el.className="chip "+(s.status||"");
    el.title = [s.note,s.need,s.as_of].filter(Boolean).join(" · ");
    el.innerHTML = `<i></i>${esc(s.name)}${s.status==="stale"?" · behind":s.status==="ok"?"":" · "+(s.status==="not_tracked"?"not tracked yet":s.status)}`;
    $("fresh").appendChild(el);
  });

  // -------- Overview hero
  const tones = {visitors:"cyan",sales:"pink",orders:"violet",conversion:"gold",yt_views:"orange",yt_subs:"blue"};
  const kinds = {visitors:"int",sales:"money",orders:"int",conversion:"pct",yt_views:"int",yt_subs:"int"};
  const hero = D.hero || {};
  const heroRoot = $("hero");
  ["visitors","sales","orders","conversion","yt_views","yt_subs"].forEach(k=>{
    const t = hero[k] || {};
    const card=document.createElement("div");
    const tone=tones[k];
    if (t.status==="not_tracked" || t.value===null || t.value===undefined){
      card.innerHTML = pending(t.label||k, t.need || t.note, k, tone);
      // pending() already wraps a card; unwrap
      heroRoot.appendChild(card.firstElementChild);
      // still show all-time note for YT views
      if (k==="yt_views" && t.all_time!=null){
        const note=document.createElement("div");
        note.className="line";
        note.style.marginTop="8px";
        note.textContent = "Public all-time channel views: " + num(t.all_time,0) + ". That is a running total, not last 28 days.";
        heroRoot.lastElementChild.appendChild(note);
      }
      return;
    }
    card.className="card tone-"+tone;
    card.innerHTML = `<div class="k"><div><div class="label">${esc(t.label||k)}</div><div class="period">${esc(hero.period_label||"Last 28 days")}</div></div>${infoBtn(k)}</div>
      <div class="big" data-count="${k}">${kinds[k]==="money"?money(0):kinds[k]==="pct"?pct(0):"0"}</div>
      <div class="line">${esc(t.note||"")}</div>
      ${deltaEl(t.delta)}
      <svg class="spark" data-spark="${k}" viewBox="0 0 220 46" preserveAspectRatio="none"></svg>
      ${k==="conversion"||k==="yt_subs"?`<div class="ringwrap" data-ring="${k}"></div>`:""}`;
    heroRoot.appendChild(card);
    const el=card.querySelector("[data-count]");
    countUp(el, t.value, kinds[k]);
    spark(card.querySelector("[data-spark]"), t.spark, {cyan:"#5cffd7",pink:"#ff5ca8",violet:"#b18cff",gold:"#ffd36a",orange:"#ff8a4c",blue:"#6ec8ff"}[tone]);
    if (k==="conversion") ring(card.querySelector("[data-ring]"), t.value);
  });
  // milestone when a 28-day number rose (never toast for missing/untracked)
  const rose = ["visitors","sales","orders"].filter(k => (hero[k]||{}).delta>0 && (hero[k]||{}).status==="ok");
  if (rose.length){
    const toast=$("toast");
    toast.style.display="block";
    toast.textContent = "Up vs the 28 days before: " + rose.map(k=>(hero[k].label||k)).join(", ") + ".";
    setTimeout(()=>toast.style.display="none", 5000);
  }

  // Growth chart — prefer blog-landing daily (GA4); else Shopify sessions. Never invent points.
  const growRows = (D.blog_funnel && D.blog_funnel.trend && D.blog_funnel.trend.length)
      ? D.blog_funnel.trend.map(r=>({x:r.x,y:r.sessions,src:"blog"}))
      : ((D.ranges&&D.ranges["30D"]&&D.ranges["30D"].series)||[]).map(r=>({x:r.x,y:r.sessions,src:"shopify"}));
  $("grow-period").textContent = growRows.length
      ? ((growRows[0].src==="blog")?"Blog & guide landings, last 28 days (GA4, own visits removed)":"Store sessions from the Shopify snapshot") + ` · ${growRows[0].x} to ${growRows[growRows.length-1].x}`
      : "No daily series yet";
  $("grow-note").textContent = growRows.length? `${esc?"":""}`: "";
  (function(){
    const svg=$("growth");
    if(!growRows.length){ svg.innerHTML=""; $("grow-note").textContent="No daily visit series in this build yet. The chart appears automatically once GA4 or the Shopify snapshot includes days."; return; }
    const w=640,h=220, pts=growRows.map(r=>Number(r.y||0));
    const min=0, max=Math.max(...pts,1);
    const step=w/Math.max(pts.length-1,1);
    const path=pts.map((y,i)=>(i?"L":"M")+(i*step).toFixed(1)+","+(h-16-(y/max)*(h-32)).toFixed(1)).join(" ");
    const area=path+" L"+((pts.length-1)*step).toFixed(1)+","+(h-16)+" L0,"+(h-16)+" Z";
    svg.innerHTML = `<defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#5cffd7" stop-opacity=".35"/><stop offset="1" stop-color="#5cffd7" stop-opacity="0"/></linearGradient></defs>
      <path d="${area}" fill="url(#ga)"/><path d="${path}" fill="none" stroke="#5cffd7" stroke-width="2.5"/>`;
    $("grow-note").textContent = "Peak day: " + growRows.reduce((a,b)=>Number(b.y)>Number(a.y)?b:a).x + " · " + num(Math.max(...pts),0) + " visits. Every point is a real day.";
  })();

  // News + google glance
  (function(){
    const news=(D.engine&&(D.engine.release_radar||D.engine.news))||D.news||[];
    const meta=D.news_meta||(D.engine&&D.engine.news_meta)||{};
    const el=$("news-card");
    let html=`<div class="k"><div><div class="label">Latest TCG news</div><div class="period">Sorted by the article’s real date</div></div>${infoBtn("news")}</div>`;
    if(meta.stale) html += `<div class="staleban">News looks behind. Newest stored item is older than 48 hours. The radar will try again on its next run.</div>`;
    if(!news.length) html += `<div class="need">No dated news items in the last few days yet.</div>`;
    else {
      html += `<div class="news">` + news.slice(0,8).map(n=>`
        <div class="row"><div><a href="${esc(n.url||"#")}" target="_blank" rel="noopener">${esc(n.title||"")}</a>
        <div class="dim">${esc(n.source||"")} · ${esc(n.published_label||n.published_at||"date not on the page")}</div></div></div>`).join("") + `</div>`;
    }
    el.innerHTML=html;
  })();
  (function(){
    const g=D.google_growth||{};
    const nb=g.nonbrand||{}, b=g.brand||{}, t=g.totals||{};
    const el=$("glance-google");
    const has = [nb.clicks,b.clicks,t.clicks].some(v=>v!==null&&v!==undefined);
    if(!has){ el.innerHTML = pending("How people find us on Google", "Search Console rows have not landed in this build yet.", "google", "gold"); el.className=""; return; }
    el.innerHTML = `<div class="k"><div><div class="label">New people finding us on Google</div><div class="period">${esc(g.period_label||"Last 28 days")}${g.start?" · "+g.start+" to "+g.end:""}</div></div>${infoBtn("google")}</div>
      <div class="big">${num(nb.clicks??0,0)}</div>
      <div class="line">${num(nb.impressions??0,0)} times shown for searches that are not our name${nb.page_number? " · our average spot is "+pageSpot(nb.position):""}</div>
      <div class="row" style="margin-top:10px"><span>People searching our name</span><b>${num(b.clicks??0,0)} clicks · ${num(b.impressions??0,0)} times shown</b></div>`;
  })();

  // -------- Traffic
  (function(){
    const r=(D.ranges&& (D.ranges["30D"]||D.ranges["28D"]))||{};
    $("tr-period").textContent = (r.label||"Last 30 days") + (r.series&&r.series.length? ` · ${r.series[0].x} to ${r.series[r.series.length-1].x}`:"");
    const ch=r.channels||[];
    const root=$("traffic");
    if(ch.length){
      const tot = ch.reduce((s,c)=>s+Number(c.sessions||0),0);
      root.innerHTML = `<div class="card tone-cyan"><div class="k"><div><div class="label">Visits by source</div><div class="period">${esc(r.label||"")}</div></div>${infoBtn("traffic")}</div>
        ${ch.map(c=>`<div class="row"><span>${esc(c.name)}</span><b>${num(c.sessions,0)} visits${c.orders? " · "+num(c.orders,0)+" orders":""}</b></div>
          <div class="fbar"><span style="width:${tot? (100*Number(c.sessions||0)/tot):0}%"></span></div>`).join("")}
        <div class="dim" style="margin-top:10px">Store sessions from the Shopify snapshot. Direct includes people who typed the address or arrived without a known source.</div></div>`;
    } else {
      root.innerHTML = pending("Visits by source","No source breakdown in the current snapshot.","traffic","cyan");
    }
    // landing pages from blog funnel or profit/ga4
    const posts=(D.blog_funnel&&D.blog_funnel.posts)||[];
    const land = document.createElement("div");
    if(posts.length){
      land.className="card tone-violet";
      land.innerHTML = `<div class="k"><div><div class="label">Blog & guide pages people opened</div><div class="period">Last 28 days · GA4, own visits removed</div></div>${infoBtn("funnel")}</div>` +
        posts.slice(0,10).map(p=>`<div class="row"><span>${esc(p.path||p.title)}</span><b>${num(p.sessions,0)} visits${p.purchases? " · "+num(p.purchases,0)+" orders":""}</b></div>`).join("");
    } else {
      land.innerHTML = pending("Blog & guide pages people opened",(D.blog_funnel&&D.blog_funnel.need)||"No blog-landing rows in this build yet.","funnel","violet");
      if(land.firstElementChild){ const x=land.firstElementChild; land.innerHTML=""; land.appendChild(x); land.className=""; }
    }
    root.appendChild(land);
    const devs=(D.traffic&&D.traffic.devices)||(D.seo&&D.seo.devices)||[];
    if(devs.length){
      const d=document.createElement("div");
      d.className="card tone-gold";
      d.style.gridColumn="1 / -1";
      d.innerHTML = '<div class="k"><div><div class="label">Phone, computer, tablet</div><div class="period">Last 28 days on Google · times shown and clicks</div></div>' +
        (typeof infoBtn==="function" ? infoBtn("traffic") : "") + "</div>" +
        devs.map(function(x){
          var name = String((x.k || x.device || "")).toLowerCase();
          return '<div class="row"><span>'+esc(name)+"</span><b>"+num(x.clicks,0)+" clicks \u00b7 "+num(x.impressions,0)+" times shown</b></div>";
        }).join("");
      root.appendChild(d);
    }
  })();

  // -------- Funnel
  (function(){
    const f=D.blog_funnel||{};
    const root=$("funnel");
    if(f.status!=="ok"){
      root.innerHTML = pending("From a blog post to a sale", f.need||"The GA4 blog funnel has not landed yet. It is checked every hourly build.","funnel","cyan");
      return;
    }
    const steps=f.steps||[];
    const first = (steps[0]&&steps[0].sessions)||f.sessions||0;
    const left=document.createElement("div");
    left.className="card tone-cyan";
    left.innerHTML = `<div class="k"><div><div class="label">The path, last 28 days</div><div class="period">${esc(f.start&&f.end?(f.start+" to "+f.end):f.period_label||"")}</div></div>${infoBtn("funnel")}</div>
      <div class="funnel">` + steps.map(s=>{
        if(s.status==="not_tracked"){
          return `<div class="fstep"><div><b>${esc(s.label)}</b><div class="need">${esc(s.need)}</div></div><span class="badge not_tracked">Not tracked yet</span></div>`;
        }
        const rate = first? (100*((s.sessions||0)/first)):0;
        const moneyBit = (s.key==="purchase" && s.money!=null)? ` · ${money(s.money)}`:"";
        return `<div class="fstep"><div><b>${esc(s.label)}</b><div class="dim">${num(s.sessions,0)} sessions${s.count!=null && s.count!==s.sessions? " · "+num(s.count,0)+" events":""}${moneyBit}</div></div>
          <b>${first?pct((s.sessions||0)/first,1):"—"}</b><div class="fbar"><span data-w="${rate}"></span></div></div>`;
      }).join("") + `</div>
      <div class="line" style="margin-top:12px">${f.prev_sessions!=null? (num(f.sessions,0)+" blog-landing sessions vs "+num(f.prev_sessions,0)+" in the 28 days before."): ""}</div>`;
    root.appendChild(left);
    requestAnimationFrame(()=> left.querySelectorAll(".fbar>span[data-w]").forEach(el=> el.style.width=el.getAttribute("data-w")+"%"));

    const right=document.createElement("div");
    right.className="card tone-pink";
    const posts=f.posts||[];
    right.innerHTML = `<div class="k"><div><div class="label">By blog post</div><div class="period">Same 28 days</div></div>${infoBtn("funnel")}</div>` +
      (posts.length? posts.slice(0,12).map(p=>`<div class="row"><span>${esc(p.path)}</span><b>${num(p.sessions,0)} visits${p.purchases? " · "+num(p.purchases,0)+" bought · "+money(p.revenue): (f.steps||[]).some(s=>s.key==="purchase"&&s.status==="ok")? " · 0 bought":""}</b></div>`).join("")
        : `<div class="need">No /blogs/ landings in this window.</div>`);
    root.appendChild(right);

    const vid=document.createElement("div");
    vid.className="card tone-violet span2";
    const v=f.video||{};
    if(v.status==="ok"){
      const names=Object.keys(v.sitewide||{});
      vid.innerHTML = `<div class="k"><div><div class="label">Video plays</div><div class="period">Last 28 days · GA4</div></div>${infoBtn("video")}</div>` +
        names.map(n=>`<div class="row"><span>${esc(n.replace(/_/g," "))}</span><b>${num((v.sitewide[n]||{}).event_count,0)} events site-wide · ${num(((v.on_blog_landings||{})[n]||{}).event_count||0,0)} after a blog landing</b></div>`).join("");
    } else {
      vid.innerHTML = `<div class="k"><div><div class="label">Video plays</div></div>${infoBtn("video")}</div><div class="big" style="font-size:22px;color:var(--dim)">Not tracked yet</div><div class="need">${esc(v.need||"")}</div>`;
      const req=D.theme_request;
      if(req&&req.changes){
        vid.innerHTML += `<div class="dim" style="margin-top:10px">Asked of Website revisions (test copy only, not applied to the live theme from here):</div><ul class="dim">` +
          req.changes.map(c=>`<li>${esc(c)}</li>`).join("") + `</ul>`;
      }
    }
    vid.style.gridColumn="1/-1";
    root.appendChild(vid);
  })();

  // -------- Offers
  (function(){
    const o=D.offers||{};
    const root=$("offers");
    const app=o.app||{};
    const kl=o.klaviyo||{};
    const appCard=document.createElement("div");
    appCard.className="card tone-pink";
    appCard.innerHTML = `<div class="k"><div><div class="label">The pop-up on the store</div></div>${infoBtn("offers")}</div>
      <div class="big" style="font-size:28px;background:linear-gradient(180deg,#fff,var(--pink));-webkit-background-clip:text;background-clip:text;color:transparent">${esc(app.name||"Not identified yet")}</div>
      <div class="line">${esc(app.detected_how||"")}</div>`;
    if(kl.status==="ok"){
      appCard.innerHTML += `<div class="row"><span>Pop-up views / signups</span><b>Connected</b></div>`;
    } else {
      appCard.innerHTML += `<div class="need">${esc(kl.need||"Pop-up views and signups are not tracked yet.")}</div>`;
    }
    root.appendChild(appCard);

    const codes=o.discounts||[];
    const cc=document.createElement("div");
    if(!codes.length){
      cc.innerHTML = pending("Discount codes", o.need||"No discount list in this build yet.","offers","gold");
      if(cc.firstElementChild){ const x=cc.firstElementChild; cc.innerHTML=""; cc.appendChild(x); }
    } else {
      cc.className="card tone-gold";
      const totalUses=codes.reduce((s,c)=>s+Number(c.uses||0),0);
      cc.innerHTML = `<div class="k"><div><div class="label">Active discount codes</div><div class="period">${codes.length} codes · ${num(totalUses,0)} lifetime uses in Shopify</div></div>${infoBtn("offers")}</div>` +
        codes.sort((a,b)=>(b.uses||0)-(a.uses||0)).map(c=>`<div class="row"><span><b>${esc(c.code||c.title)}</b>${c.looks_email_or_popup?' <span class="badge ok">email / pop-up related</span>':""}<div class="dim">${esc(c.title&&c.title!==c.code?c.title:"")}</div></span><b>${num(c.uses,0)} uses</b></div>`).join("") +
        `<div class="dim" style="margin-top:10px">Lifetime uses from Shopify Admin. First-time-buyer revenue per code is ${((o.first_time_buyers||{}).status==="ok")?"in this build":"not tracked yet — it will backfill once the orders snapshot includes discount codes."}</div>`;
    }
    root.appendChild(cc);
  })();

  // -------- Products
  (function(){
    const heroP=D.hero||{};
    const profit=D.profit||{};
    $("pr-sub").textContent = "Last 28 days is the daily sales series. FIFO profit uses the longer orders snapshot and is labeled with that date range.";
    const root=$("products");
    const last28=document.createElement("div");
    last28.className="card tone-pink";
    last28.innerHTML = `<div class="k"><div><div class="label">Last 28 days</div><div class="period">${esc(heroP.period_label||"")}</div></div>${infoBtn("products")}</div>
      <div class="big">${money(heroP.sales&&heroP.sales.value)}</div>
      <div class="line">${num(heroP.orders&&heroP.orders.value,0)} orders. ${esc((heroP.sales&&heroP.sales.note)||"")}</div>`;
    root.appendChild(last28);
    const snap=document.createElement("div");
    snap.className="card tone-gold";
    const prods=profit.products||[];
    snap.innerHTML = `<div class="k"><div><div class="label">Top sellers in the orders snapshot</div><div class="period">${esc(profit.window||"")}</div></div>${infoBtn("products")}</div>
      <div class="line">Sales ${money(profit.revenue)} · estimated profit ${money(profit.profit)}${profit.coverage!=null? " · cost data on "+pct(profit.coverage,0)+" of sales":""}</div>` +
      (prods.length? prods.slice(0,10).map(p=>`<div class="row"><span>${esc(p.title)}</span><b>${money(p.rev)} · ${num(p.units,0)} sold${p.profit!=null? " · profit "+money(p.profit):" · cost not in yet"}</b></div>`).join("")
        : `<div class="need">No products in the orders snapshot.</div>`);
    root.appendChild(snap);
  })();

  // -------- YouTube
  (function(){
    const yt=D.yt||{};
    const a=D.yt_analytics||{};
    const root=$("youtube");
    const pub=document.createElement("div");
    pub.className="card tone-orange";
    pub.innerHTML = `<div class="k"><div><div class="label">Channel, right now</div><div class="period">${esc(yt.stats_captured||"Public YouTube Data API")}</div></div>${infoBtn("youtube")}</div>
      <div class="row"><span>Subscribers</span><b>${yt.subscribers!=null?num(yt.subscribers,0):"—"}</b></div>
      <div class="row"><span>All-time views (running total)</span><b>${yt.views!=null?num(yt.views,0):"—"}</b></div>
      <div class="row"><span>Videos on the channel</span><b>${yt.videos!=null?num(yt.videos,0):"—"}</b></div>
      <div class="dim" style="margin-top:8px">These are public totals, not last-28-day counts.</div>`;
    root.appendChild(pub);
    function ytTile(title, key, need, tone){
      const el=document.createElement("div");
      if(a.status==="ok" && a[key]!=null){
        el.className="card tone-"+(tone||"violet");
        el.innerHTML=`<div class="k"><div><div class="label">${esc(title)}</div><div class="period">Last 28 days</div></div>${infoBtn("youtube")}</div>
          <div class="big">${num(a[key],0)}</div>`;
      } else {
        el.innerHTML = pending(title, a.need||need, "youtube", tone||"violet");
        if(el.firstElementChild){ const x=el.firstElementChild; el.innerHTML=""; el.appendChild(x); }
      }
      return el;
    }
    root.appendChild(ytTile("Views in the last 28 days","views","Needs YouTube Analytics (yt-analytics.readonly).","orange"));
    root.appendChild(ytTile("Minutes watched","watch_time_minutes","","violet"));
    root.appendChild(ytTile("Subscribers gained","subscribers_gained","","blue"));
    root.appendChild(ytTile("Views from the website player","embedded_views","Embedded views come from YouTube Analytics (playback location). Same connection as 28-day views.","cyan"));
    const req=D.theme_request;
    if(req&&req.changes){
      const n=document.createElement("div");
      n.className="card tone-violet";
      n.style.gridColumn="1/-1";
      n.innerHTML = `<div class="label">Asked of Website revisions (test copy only)</div><ul class="dim">`+req.changes.map(c=>`<li>${esc(c)}</li>`).join("")+`</ul>`;
      root.appendChild(n);
    }
  })();

  // -------- Google Growth
  (function(){
    const g=D.google_growth||{};
    $("gg-period").textContent = (g.period_label||"Last 28 days") + (g.start? ` · ${g.start} to ${g.end}`:"");
    const root=$("google");
    const nb=g.nonbrand||{}, b=g.brand||{}, t=g.totals||{};
    const has=[nb.clicks,b.clicks,t.clicks].some(v=>v!==null&&v!==undefined);
    if(!has){ root.innerHTML = pending("Google search","Search Console rows have not landed in this build yet.","google","gold"); return; }
    function tile(title, obj, tone, iKey, line){
      const el=document.createElement("div");
      el.className="card tone-"+tone+" span2";
      const clicks=obj.clicks, shown=obj.impressions, rate=(clicks!=null&&shown)? clicks/shown : obj.ctr;
      el.innerHTML=`<div class="k"><div><div class="label">${esc(title)}</div><div class="period">Last 28 days</div></div>${infoBtn(iKey)}</div>
        <div class="big">${num(clicks??0,0)}</div>
        <div class="line">${esc(line|| (num(shown??0,0)+" times shown" + (rate!=null? " · "+pct(rate,1)+" who clicked":"") + (obj.position!=null? " · our spot on Google: "+pageSpot(obj.position):"")))}</div>
        <div class="ringwrap"></div>`;
      ring(el.querySelector(".ringwrap"), rate);
      return el;
    }
    root.appendChild(tile("New people finding us on Google", nb, "cyan", "google"));
    root.appendChild(tile("People searching our name", b, "pink", "google"));
    root.appendChild(tile("Everyone who clicked from Google", t, "gold", "google"));

    const opps=document.createElement("div");
    opps.className="card tone-violet span6";
    const pages=(g.pages||[]).filter(p=>p.page);
    opps.innerHTML = `<div class="k"><div><div class="label">Pages worth a look</div><div class="period">Same 28 days · real Search Console rows only</div></div>${infoBtn("opp")}</div>`;
    if(!pages.length){ opps.innerHTML += `<div class="need">No page rows in this Search Console window.</div>`; }
    else {
      opps.innerHTML += `<div class="grid g2">` + pages.slice(0,8).map(p=>{
        const act=p.ctr, exp=p.expected_ctr;
        const badge = p.position!=null ? `<span class="badge ok">${esc(pageSpot(p.position))}</span>` : "";
        return `<div class="opp"><h3>${esc(p.page)}</h3>
          <div class="dim">${badge} · ${num(p.clicks??0,0)} clicks · ${num(p.impressions??0,0)} times shown · ${p.ctr!=null?pct(p.ctr,1)+" who clicked":"click rate not in yet"}</div>
          <div class="gauge">${act!=null?`<div class="act" style="width:${Math.min(100,act*100*3)}%"></div>`:""}${exp!=null?`<div class="exp" style="left:${Math.min(100,exp*100*3)}%"></div>`:""}</div>
          <div class="dim">${exp!=null? "Typical click rate for this Google spot is "+pct(exp,1)+"." : ""}</div>
          <div style="margin-top:6px">${esc(p.action||"")}</div></div>`;
      }).join("") + `</div>`;
    }
    root.appendChild(opps);
  })();

  // -------- System health
  (function(){
    const root=$("system");
    const eng=D.engine||{};
    const heal=D.heal||{};
    const fr=D.freshness||{};
    root.innerHTML = `<div class="card tone-cyan"><div class="k"><div><div class="label">Engine</div></div>${infoBtn("system")}</div>
        <div class="row"><span>Last build</span><b>${esc(D.generated||"—")}</b></div>
        <div class="row"><span>Score</span><b>${esc(eng.score??"—")}</b></div>
        <div class="row"><span>Self-heal</span><b>${esc(heal.headline||heal.generated_label||"—")}</b></div>
        <div class="row"><span>Auto-fixed / watching / needs a person</span><b>${[heal.auto_fixed,heal.watching,heal.manual_needed].map(x=>x??0).join(" · ")}</b></div>
      </div>
      <div class="card tone-gold"><div class="k"><div><div class="label">Source check</div></div>${infoBtn("system")}</div>
        <div class="line">${esc(fr.rule||"")}</div>
        ${(D.sources||[]).map(s=>`<div class="row"><span>${esc(s.name)}</span><b><span class="badge ${esc(s.status)}">${esc(s.status==="not_tracked"?"not tracked yet":s.status)}</span></b></div>
          <div class="dim">${esc([s.as_of,s.note,s.need].filter(Boolean).join(" — "))}</div>`).join("")}
      </div>`;
  })();

  bindInfo(document);
  } catch (e) { window.__DASH_ERR = (e && e.stack) ? e.stack : String(e); var a=document.getElementById('asof'); if(a) a.textContent='JS error: '+window.__DASH_ERR; }
})();
