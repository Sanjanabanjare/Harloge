/* HORLOGE page controllers. Runs after core.js (UI mounted). */
'use strict';

const EMI_RATE_PA = 12;
function emiQuote(principal, months, annualRate = EMI_RATE_PA){
  const amount = Math.max(0, Number(principal) || 0);
  const term = Math.max(1, Number(months) || 1);
  const monthlyRate = annualRate / 1200;
  const exact = monthlyRate ? amount * monthlyRate * (1 + monthlyRate) ** term / ((1 + monthlyRate) ** term - 1) : amount / term;
  const monthly = Math.round(exact);
  const total = monthly * term;
  return { monthly, total, interest: Math.max(0, total - amount) };
}

const Pages = {
  init(){
    const page = document.body.dataset.page;
    if(!page) return;
    const fn = this[page];
    if(fn) fn.call(this);
    UI.reveal(); UI.accordions(); UI.syncHearts();
  },

  /* ---------- HOME ---------- */
  async index(){
    // marquee
    const items = ['Swiss Made','Genève · Est. 1962','Hand-Finished Calibres','1,000 Hours Tested','Complimentary Insured Shipping','5–8 Year Warranty'];
    const half = items.map(t=>`<span><b>✦</b>&nbsp;&nbsp;${t}</span>`).join('');
    $('#mqTrack').innerHTML = half + half;
    // collections editorial
    const layout = ['wide','','tall','','','wide'];
    $('#homeColls').innerHTML = COLLECTIONS.map((c,i)=>`
      <a class="coll-card ${layout[i]} reveal" href="collection.html?id=${c.id}">
        <img src="${c.img}" alt="${esc(c.name)}" loading="lazy">
        <div class="coll-meta"><div class="k">${esc(c.tag)}</div><h3>${esc(c.name)}</h3><p>${esc(c.desc)}</p><span class="go">Explore <span class="arr">→</span></span></div>
      </a>`).join('');
    // featured
    const markedFeatured = allProducts().filter(p=>p.featured);
    const feat = (markedFeatured.length ? markedFeatured : ['chrono-corsa','royale-souveraine','automatique-ciel','edition-minuit-or'].map(getProduct).filter(Boolean)).slice(0,4);
    $('#featuredGrid').innerHTML = feat.map((p,i)=>UI.productCard(p,i)).join('');
    UI.bindCardEvents($('#featuredGrid')); UI.bindCardEvents($('#homeColls'));
    // new arrivals — tabbed (New In / Best Sellers / All), like premium watch retailers
    const renderNA = (tab) => {
      const grid = $('#newGrid');
      if (!grid) return;
      let list;
      if (tab === 'best') {
        const sold = {};
        Store.orders.filter(o=>o.status!=='Cancelled').forEach(o=>o.items.forEach(i=>{ sold[i.id]=(sold[i.id]||0)+i.qty; }));
        list = allProducts().slice().sort((a,b)=>{
          const d=(sold[b.id]||0)-(sold[a.id]||0);
          return d!==0?d:((b.rating||0)-(a.rating||0));
        }).slice(0,4);
      } else if (tab === 'all') {
        list = allProducts().slice(0,4);
      } else {
        const fresh = allProducts().filter(p=>p.newArrival||p.badge==='New');
        list = [...fresh, ...allProducts().filter(p=>!p.newArrival&&p.badge!=='New')].slice(0,4);
      }
      grid.innerHTML = list.map((p,i)=>UI.productCard(p,i)).join('');
      UI.bindCardEvents(grid);
    };
    document.querySelectorAll('.na-tab').forEach(t => t.addEventListener('click', () => {
      document.querySelectorAll('.na-tab').forEach(x => { x.classList.remove('on'); x.setAttribute('aria-selected','false'); });
      t.classList.add('on'); t.setAttribute('aria-selected','true');
      renderNA(t.dataset.na);
    }));
    renderNA('new');
    // personalized recommendations from the shopper's wishlist, recent views and orders
    (() => {
      const score = {};
      const wishIds = Store.wishlist.slice();
      const recentIds = DB.read('recent', []).slice(0, 6);
      const boughtIds = [];
      Store.orders.filter(o => o.status !== 'Cancelled').forEach(o => o.items.forEach(i => boughtIds.push(i.id)));
      wishIds.forEach(id => { score[id] = (score[id] || 0) + 3; });
      recentIds.forEach(id => { score[id] = (score[id] || 0) + 2; });
      boughtIds.forEach(id => { score[id] = (score[id] || 0) + 1; });
      const relatedCollections = new Set([...wishIds, ...recentIds, ...boughtIds]
        .map(id => getProduct(id)?.coll).filter(Boolean));
      allProducts().forEach(p => { if (relatedCollections.has(p.coll) && !score[p.id]) score[p.id] = 1; });
      const ranked = Object.entries(score).sort((a, b) => b[1] - a[1])
        .map(([id]) => getProduct(id)).filter(p => p && !boughtIds.includes(p.id)).slice(0, 4);
      if (ranked.length >= 2) {
        const sec = $('#recSection'), grid = $('#recGrid');
        sec.hidden = false;
        const reasons = [];
        if (wishIds.length) reasons.push('your wishlist');
        if (recentIds.length) reasons.push('recently viewed');
        if (boughtIds.length) reasons.push('your purchases');
        $('#recSub').textContent = 'Based on ' + (reasons.join(', ') || 'your browsing') + '.';
        grid.innerHTML = ranked.map((p, i) => UI.productCard(p, i)).join('');
        UI.bindCardEvents(grid);
      }
    })();
    // best sellers — ranked by units sold across all orders (fallback: rating)
    const sold = {};
    Store.orders.filter(o=>o.status!=='Cancelled').forEach(o=>o.items.forEach(i=>{ sold[i.id]=(sold[i.id]||0)+i.qty; }));
    const best = allProducts().slice().sort((a,b)=>{
      const d=(sold[b.id]||0)-(sold[a.id]||0);
      return d!==0?d:((b.rating||0)-(a.rating||0));
    }).slice(0,4);
    $('#bestGrid').innerHTML = best.map((p,i)=>UI.productCard(p,i)).join('');
    UI.bindCardEvents($('#bestGrid'));
    // recently viewed
    const recent = Recent.list().slice(0,4);
    if (recent.length) {
      $('#recentSection').hidden = false;
      $('#recentGrid').innerHTML = recent.map((p,i)=>UI.productCard(p,i)).join('');
      UI.bindCardEvents($('#recentGrid'));
    }
    // promotional banners — driven by live coupons + maison campaigns
    const promos = Store.coupons.slice(0,2).map(c=>({
      code: c.code,
      title: c.type==='pct' ? `${c.value}% Off` : `₹${Number(c.value).toLocaleString('en-IN')} Off`,
      sub: [c.campaign,c.brand?`For ${c.brand} watches`:null,c.expires_at?`Ends ${new Date(c.expires_at).toLocaleDateString('en-IN')}`:null,c.desc].filter(Boolean).join(' · '),
      cta: 'Shop the collection',
      href: 'watches.html',
    }));
    const midnight = getProduct('edition-minuit-or');
    if (midnight) promos.push({
      code: null, title: '1 of 99', sub: 'Édition Minuit Or — numbered pieces, now reserving.',
      cta: 'Reserve yours', href: 'product.html?id=edition-minuit-or',
    });
    $('#promoGrid').innerHTML = promos.map((b,i)=>`
      <div class="promo-card reveal" style="animation-delay:${i*70}ms">
        ${b.code?`<div class="promo-code">${esc(b.code)}</div>`:`<div class="promo-code ghost">Atelier</div>`}
        <h3>${esc(b.title)}</h3><p>${esc(b.sub)}</p>
        <a class="link-u" href="${b.href}">${esc(b.cta)} →</a>
      </div>`).join('');
    // homepage reviews — REAL approved owner reviews only, never invented
    try {
      let hrevs = [];
      await Api.ready; // wait for the non-blocking backend probe above
      if (Api.on) { try { const j = await Api.get('/shop/reviews/recent?limit=3'); hrevs = j.reviews || []; } catch(e){} }
      else hrevs = DB.read('reviews', []).filter(r=>r.status==='approved')
        .sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,3)
        .map(r=>({ ...r, product_name:(getProduct(r.product_id)||{}).name||'' }));
      if (hrevs.length) {
        $('#homeRevSection').hidden = false;
        $('#homeRevGrid').innerHTML = hrevs.map(r=>`
          <div class="rev-card reveal"><div class="rev-head">${this._stars(r.rating)}
            <b>${esc(r.name)}</b><span class="rev-badge">Verified owner</span></div>
            ${r.title?`<div class="rev-title">${esc(r.title)}</div>`:''}
            <div class="rev-body">${esc(r.body)}</div>
            <div style="margin-top:12px"><a class="link-u" href="product.html?id=${r.product_id}" style="font-size:11px">On the ${esc(r.product_name||'timepiece')} →</a></div>
          </div>`).join('');
      }
    } catch(e){}
    UI.reveal();
  },

  /* ---------- CATALOGUE ---------- */
  watches(){
    const state = { coll:'all', q:'', mat:'', mov:'', brand:'', color:'', type:'', price:'', sort:'featured', view:'grid', shown:8 };
    const PAGE = 8;
    // collection chips
    $('#collChips').innerHTML = [`<button class="chip active" data-c="all">All</button>`,
      ...COLLECTIONS.map(c=>`<button class="chip" data-c="${c.id}">${esc(c.name.replace('The ','').replace(' Collection',''))}</button>`)].join('');
    $$('#collChips .chip').forEach(ch=>ch.addEventListener('click',()=>{
      $$('#collChips .chip').forEach(x=>x.classList.remove('active')); ch.classList.add('active');
      state.coll = ch.dataset.c; const cs=$('#fCollM'); if(cs) cs.value=state.coll;
      state.shown = PAGE; this._renderCat(state);
    }));
    $('#catSearch').addEventListener('input',e=>{ state.q=e.target.value.trim().toLowerCase(); state.shown=PAGE; this._renderCat(state); });
    $('#fMaterial').addEventListener('change',e=>{ state.mat=e.target.value.toLowerCase(); state.shown=PAGE; this._renderCat(state); });
    $('#fMovement').addEventListener('change',e=>{ state.mov=e.target.value.toLowerCase(); state.shown=PAGE; this._renderCat(state); });
    const brands=[...new Set(allProducts().map(p=>p.brand||'HORLOGE'))].sort();
    $('#fBrand').innerHTML='<option value="">All brands</option>'+brands.map(v=>`<option value="${esc(v.toLowerCase())}">${esc(v)}</option>`).join('');
    const colors=[...new Set(allProducts().map(p=>p.dialColor||p.variants?.dials?.[0]?.n||'').filter(Boolean))].sort();
    $('#fColor').innerHTML='<option value="">All colors</option>'+colors.map(v=>`<option value="${esc(v.toLowerCase())}">${esc(v)}</option>`).join('');
    $('#fBrand').addEventListener('change',e=>{state.brand=e.target.value;state.shown=PAGE;this._renderCat(state);});
    $('#fColor').addEventListener('change',e=>{state.color=e.target.value;state.shown=PAGE;this._renderCat(state);});
    $('#fType').addEventListener('change',e=>{state.type=e.target.value.toLowerCase();state.shown=PAGE;this._renderCat(state);});
    $('#fPriceMax').addEventListener('input',e=>{ state.priceMax=Number(e.target.value); $('#fPriceMaxLbl').textContent=inr(state.priceMax); state.shown=PAGE; this._renderCat(state); });
    $('#sortSel').addEventListener('change',e=>{ state.sort=e.target.value; this._renderCat(state); });
    $('#viewGrid').addEventListener('click',()=>{ state.view='grid'; $('#viewGrid').classList.add('active'); $('#viewEdit').classList.remove('active'); this._renderCat(state); });
    $('#viewEdit').addEventListener('click',()=>{ state.view='editorial'; $('#viewEdit').classList.add('active'); $('#viewGrid').classList.remove('active'); this._renderCat(state); });
    $('#loadMore').addEventListener('click',()=>{ state.shown+=PAGE; this._renderCat(state); });
    // infinite scroll — sentinel loads the next page when it enters view
    const sentinel=document.createElement('div'); sentinel.id='catSentinel'; sentinel.style.cssText='height:2px';
    $('#loadMore').closest('.load-more').after(sentinel);
    let io=null;
    if('IntersectionObserver' in window){
      io=new IntersectionObserver(es=>{ es.forEach(e=>{ if(e.isIntersecting && !$('#loadMore').hidden){ state.shown+=PAGE; this._renderCat(state); } }); },{rootMargin:'600px'});
      io.observe(sentinel);
    }
    // mobile filter drawer — the real selects move into the drawer on small screens
    const drawer=$('#filterDrawer'), scrim=$('#filterScrim');
    const slots={ material:$('#fMaterial'), movement:$('#fMovement'), price:$('#fPriceMax'), brand:$('#fBrand'), color:$('#fColor'), type:$('#fType') };
    const toolRight=$('#sortSel').parentNode, sortSel=$('#sortSel');
    const collSlot=document.querySelector('[data-slot="collection"]');
    const collSel=document.createElement('select'); collSel.className='select-dark'; collSel.id='fCollM'; collSel.setAttribute('aria-label','Filter by collection');
    collSel.innerHTML=`<option value="all">All collections</option>`+COLLECTIONS.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('');
    collSlot.appendChild(collSel);
    collSel.addEventListener('change',()=>{ const v=collSel.value;
      $$('#collChips .chip').forEach(x=>x.classList.toggle('active',x.dataset.c===v));
      state.coll=v; state.shown=PAGE; this._renderCat(state); });
    const mq=window.matchMedia('(max-width:860px)');
    const placeFilters=()=>{ const mobile=mq.matches;
      Object.entries(slots).forEach(([k,el])=>{
        const slot=document.querySelector(`[data-slot="${k}"]`);
        if(mobile) slot.appendChild(el); else toolRight.insertBefore(el, sortSel);
      });
      document.body.classList.toggle('has-drawer',mobile);
    };
    mq.addEventListener?mq.addEventListener('change',placeFilters):mq.addListener(placeFilters);
    placeFilters();
    const openD=()=>{ drawer.classList.add('open'); scrim.classList.add('show'); drawer.setAttribute('aria-hidden','false'); };
    const closeD=()=>{ drawer.classList.remove('open'); scrim.classList.remove('show'); drawer.setAttribute('aria-hidden','true'); };
    $('#filterBtn').addEventListener('click',openD);
    $('#filterClose').addEventListener('click',closeD);
    scrim.addEventListener('click',closeD);
    $('#filterApply').addEventListener('click',()=>{ state.shown=PAGE; this._renderCat(state); closeD(); });
    // deep link ?coll=
    const pre = new URLSearchParams(location.search).get('coll');
    if(pre && (pre==='all' || COLLECTIONS.find(c=>c.id===pre))){
      state.coll=pre;
      $$('#collChips .chip').forEach(x=>x.classList.toggle('active', x.dataset.c===pre));
    }
    // Filter By Function pills (movement-based)
    state.func = '';
    const funcPills = $$('#funcPills .func-pill');
    let pendingFunc = '';
    funcPills.forEach(p => p.addEventListener('click', () => {
      const was = p.classList.contains('on');
      funcPills.forEach(x => x.classList.remove('on'));
      pendingFunc = was ? '' : p.dataset.func;
      if (!was) p.classList.add('on');
      $('#funcClear').hidden = !pendingFunc;
    }));
    $('#funcApply').addEventListener('click', () => {
      state.func = pendingFunc; state.shown = PAGE; this._renderCat(state);
    });
    $('#funcClear').addEventListener('click', () => {
      pendingFunc = ''; state.func = '';
      funcPills.forEach(x => x.classList.remove('on'));
      $('#funcClear').hidden = true;
      state.shown = PAGE; this._renderCat(state);
    });
    // Delivery speed toggle (listing page) — sets preference used at checkout
    $$('.del-opt').forEach(b => b.addEventListener('click', () => {
      $$('.del-opt').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      const express = b.dataset.del === 'express';
      try { localStorage.setItem('horloge:delivery', b.dataset.del); } catch {}
      toast(express
        ? 'Express delivery selected — priority insured courier (₹4,900) at checkout.'
        : 'Standard delivery selected — complimentary insured shipping on orders above ₹5,00,000.');
    }));
    // restore saved preference
    try {
      const saved = localStorage.getItem('horloge:delivery');
      if (saved === 'express') $$('.del-opt').forEach(x => x.classList.toggle('on', x.dataset.del === 'express'));
    } catch {}
    // Location availability checker (listing page)
    const locBtn = $('#locCheck');
    if (locBtn) locBtn.addEventListener('click', () => {
      const pin = prompt('Enter your 6-digit PIN code to check delivery availability:');
      const out = $('#locResult');
      if (!pin) return;
      const v = pin.trim();
      if (!/^\d{6}$/.test(v)) { out.innerHTML = '<span style="color:#e08a8a">Enter a valid 6-digit PIN code.</span>'; return; }
      const metro = ['400','110','560','600','700','500'].some(pre => v.startsWith(pre));
      out.innerHTML = `Delivering to <b>${esc(v)}</b> — all 12 references available, estimated <b>${metro?'2–3':'4–6'} business days</b>.`;
      try { localStorage.setItem('horloge:pin', v); } catch {}
    });
    // restore saved PIN
    try {
      const savedPin = localStorage.getItem('horloge:pin');
      if (savedPin && $('#locResult')) $('#locResult').innerHTML = `Delivering to <b>${esc(savedPin)}</b>`;
    } catch {}
    this._renderCat(state);
  },
  _renderCat(s){
    let list = allProducts();
    if(s.coll!=='all') list = list.filter(p=>p.coll===s.coll);
    if(s.q) list = list.filter(p=>(p.name+' '+(p.brand||'HORLOGE')+' '+collName(p.coll)+' '+(p.tag||'')+' '+(p.specs&&p.specs.Movement||'')+' '+(p.dialColor||'')+' '+(p.strapColor||'')+' '+(p.watchType||'')).toLowerCase().includes(s.q));
    if(s.mat) list = list.filter(p=>(p.specs.Case||'').toLowerCase().includes(s.mat));
    if(s.mov) list = list.filter(p=>{ const m=(p.specs.Movement||'').toLowerCase();
      if(s.mov==='chronograph') return m.includes('chronograph');
      if(s.mov==='automatic') return m.includes('automatic');
      if(s.mov==='manual') return m.includes('manual')||m.includes('repeater');
      return true; });
    if(s.brand) list=list.filter(p=>(p.brand||'HORLOGE').toLowerCase()===s.brand);
    if(s.color) list=list.filter(p=>(p.dialColor||p.variants?.dials?.[0]?.n||'').toLowerCase()===s.color);
    if(s.type) list=list.filter(p=>{
      const type=p.watchType||((p.cfg?.chrono||(p.specs?.Movement||'').toLowerCase().includes('chronograph'))?'Chronograph':'Analog');
      return type.toLowerCase()===s.type;
    });
    // Filter By Function pills
    if(s.func) list = list.filter(p=>{ const m=(p.specs.Movement||'').toLowerCase();
      if(s.func==='automatic') return m.includes('automatic');
      if(s.func==='manual') return m.includes('manual');
      if(s.func==='chronograph') return m.includes('chronograph');
      if(s.func==='moonphase') return m.includes('moonphase');
      if(s.func==='repeater') return m.includes('repeater');
      return true; });
    if(s.priceMax && s.priceMax<2500000){ list=list.filter(p=>p.price<=s.priceMax); }
    if(s.sort==='price-asc') list=[...list].sort((a,b)=>a.price-b.price);
    if(s.sort==='price-desc') list=[...list].sort((a,b)=>b.price-a.price);
    if(s.sort==='rated') list=[...list].sort((a,b)=>(b.rating||0)-(a.rating||0));
    if(s.sort==='newest') list=[...list].sort((a,b)=>((b.badge==='New')-(a.badge==='New'))||(PRODUCTS.findIndex(p=>p.id===b.id)-PRODUCTS.findIndex(p=>p.id===a.id)));
    if(s.sort==='best'){ const sold=Store.unitsSold(); list=[...list].sort((a,b)=>{ const d=(sold[b.id]||0)-(sold[a.id]||0); return d||((b.rating||0)-(a.rating||0)); }); }
    const total=list.length, slice=list.slice(0,s.shown);
    $('#catCount').textContent = total?`Showing ${slice.length} of ${total} timepieces`:'';
    // active filter chips + clear-all
    const chips=[];
    if(s.coll!=='all') chips.push({k:'coll',t:collName(s.coll)});
    if(s.q) chips.push({k:'q',t:`“${s.q}”`});
    if(s.mat) chips.push({k:'mat',t:s.mat[0].toUpperCase()+s.mat.slice(1)});
    if(s.mov) chips.push({k:'mov',t:s.mov[0].toUpperCase()+s.mov.slice(1)});
    if(s.brand) chips.push({k:'brand',t:s.brand});
    if(s.color) chips.push({k:'color',t:s.color});
    if(s.type) chips.push({k:'type',t:s.type});
    if(s.priceMax && s.priceMax<2500000) chips.push({k:'price',t:'Under '+inr(s.priceMax)});
    $('#activeChips').innerHTML = chips.map(c=>`<button class="fchip" data-k="${c.k}">${esc(c.t)} <span>×</span></button>`).join('') +
      (chips.length?`<button class="fchip clear" data-k="__all">Clear all</button>`:'');
    $$('#activeChips .fchip').forEach(b=>b.addEventListener('click',()=>{ this._clearFilter(s,b.dataset.k); }));
    // filter count badge on the mobile Filters button
    const fc=$('#filterCount');
    if(fc){ fc.hidden=!chips.length; fc.textContent=chips.length; }
    const grid=$('#catGrid');
    grid.className='p-grid'+(s.view==='editorial'?' editorial':'');
    grid.innerHTML = slice.map((p,i)=>UI.productCard(p,i)).join('') ||
      `<div class="empty-state" style="grid-column:1/-1"><div class="big">◌</div><h3>No timepieces match.</h3><p>Try broadening your filters.</p></div>`;
    UI.bindCardEvents(grid); UI.syncHearts();
    $('#loadMore').hidden = s.shown>=total;
  },
  _clearFilter(s,k){
    const set=(id,v)=>{ const el=$(id); if(el){ el.value=v; el.dispatchEvent(new Event('change')); } };
    if(k==='coll'||k==='__all'){ $$('#collChips .chip').forEach(x=>x.classList.toggle('active',x.dataset.c==='all')); s.coll='all'; const cs=$('#fCollM'); if(cs) cs.value='all'; }
    if(k==='q'||k==='__all'){ const el=$('#catSearch'); if(el){ el.value=''; } s.q=''; }
    if(k==='mat'||k==='__all') set('#fMaterial','');
    if(k==='mov'||k==='__all') set('#fMovement','');
    if(k==='brand'||k==='__all') set('#fBrand','');
    if(k==='color'||k==='__all') set('#fColor','');
    if(k==='type'||k==='__all') set('#fType','');
    if(k==='price'||k==='__all'){ const pr=$('#fPriceMax'); if(pr){ pr.value=2500000; $('#fPriceMaxLbl').textContent=inr(2500000); } s.priceMax=2500000; }
    s.shown=8; this._renderCat(s);
  },

  finder(){
    const form=$('#finderForm'), results=$('#finderResults'), msg=$('#finderMessage');
    if(!form || !results || !msg) return;
    form.addEventListener('submit',e=>{
      e.preventDefault();
      const budget=form.elements.namedItem('budget').value;
      const style=form.elements.namedItem('style').value;
      const movement=form.elements.namedItem('movement').value;
      const occasion=form.elements.namedItem('occasion').value;
      const max=budget==='under-5'?500000:budget==='5-10'?1000000:budget==='10-20'?2000000:Infinity;
      let candidates=allProducts().filter(p=>p.price<=max&&p.stock>0);
      if(movement!=='any') candidates=candidates.filter(p=>String(p.specs.Movement||'').toLowerCase().includes(movement));
      if(style==='sport') candidates=candidates.filter(p=>Number(String(p.specs.Water||'').match(/\d+/)?.[0]||0)>=10||/chrono/i.test(p.specs.Movement||''));
      if(style==='dress') candidates=candidates.filter(p=>['heritage','royal','minimalist'].includes(p.coll));
      if(style==='heritage') candidates=candidates.filter(p=>['heritage','limited'].includes(p.coll));
      if(style==='everyday') candidates=candidates.filter(p=>['automatic','minimalist'].includes(p.coll));
      const ranked=candidates.map(p=>{let score=0;if(p.coll===style)score+=2;if(occasion==='gift'&&p.badge)score++;if(p.badge==='New')score++;return {p,score};})
        .sort((a,b)=>b.score-a.score||a.p.price-b.p.price).slice(0,4);
      msg.textContent=ranked.length?`${ranked.length} available timepiece${ranked.length===1?'':'s'} selected from the current collection.`:'No in-stock pieces fit every answer. Try a broader budget or movement.';
      results.innerHTML=ranked.map(({p},i)=>UI.productCard(p,i)).join('');
      UI.bindCardEvents(results);UI.syncHearts();
      if(ranked.length) results.scrollIntoView({behavior:'smooth',block:'start'});
    });
  },

  /* ---------- PRODUCT ---------- */
  product(){
    const id = new URLSearchParams(location.search).get('id');
    const p = getProduct(id);
    if(!p){ location.href='watches.html'; return; }
    $('#crumbName').textContent=p.name;
    $('#pdTitle').textContent=`${p.name} | HORLOGE — Beyond Time`;
    $('#pdDesc').setAttribute('content', p.desc);
    $('#pdColl').textContent=collName(p.coll);
    $('#pdName').textContent=p.name;
    $('#pdTag').textContent=p.tag||'';
    $('#pdSku').textContent=p.sku?('REF. '+p.sku):'';
    $('#pdPrice').innerHTML=(p.mrp?`<s>${inr(p.mrp)}</s>`:'')+inr(p.price);
    const productEmi = emiQuote(p.price, 12);
    $('#emiEstimate').innerHTML = `<b>Illustrative EMI from ${inr(productEmi.monthly)}/month</b> for 12 months
      <small>Example at 12% p.a. on a reducing balance. Final lender terms may differ; financing is simulated in test mode.</small>`;
    $('#pdDescText').textContent=p.desc;
    // stock
    const st=$('#pdStock'), stx=$('#pdStockTxt');
    if(p.stock<=0){ st.classList.add('out'); stx.textContent='Currently unavailable — enquire with concierge'; $('#pdAdd').disabled=true; $('#pdBuy').disabled=true; }
    else if(p.stock<=5){ st.classList.add('low'); stx.textContent=`Only ${p.stock} remaining`; }
    else { stx.textContent='In stock — ships within 48 hours'; }
    // variants
    let dial = (p.variants&&p.variants.dials&&p.variants.dials[0])||{n:p.cfg.dialName,c:'#'+new Number(p.cfg.dial).toString(16).padStart(6,'0')};
    let strap = (p.variants&&p.variants.straps&&p.variants.straps[0])||{n:p.cfg.strapName,c:'#'+new Number(p.cfg.strap).toString(16).padStart(6,'0')};
    const hex = h => parseInt(String(h).replace('#',''),16);
    $('#dialName').textContent=dial.n;
    $('#dialSw').innerHTML=(p.variants?p.variants.dials:[dial]).map((d,i)=>`<button class="swatch${i===0?' active':''}" style="background:${d.c}" data-d="${i}" aria-label="${esc(d.n)}" title="${esc(d.n)}"></button>`).join('');
    $('#strapName').textContent=strap.n;
    $('#strapOpts').innerHTML=(p.variants?p.variants.straps:[strap]).map((s2,i)=>`<button class="strap-opt${i===0?' active':''}" data-s="${i}">${esc(s2.n)}</button>`).join('');
    let viewerApi=null;
    const applyVariant=()=>{ if(viewerApi&&viewerApi.setVariant) viewerApi.setVariant({dial:hex(dial.c), strap:hex(strap.c)}); };
    $$('#dialSw .swatch').forEach(b=>b.addEventListener('click',()=>{
      $$('#dialSw .swatch').forEach(x=>x.classList.remove('active')); b.classList.add('active');
      dial=p.variants.dials[Number(b.dataset.d)]; $('#dialName').textContent=dial.n; applyVariant();
    }));
    $$('#strapOpts .strap-opt').forEach(b=>b.addEventListener('click',()=>{
      $$('#strapOpts .strap-opt').forEach(x=>x.classList.remove('active')); b.classList.add('active');
      strap=p.variants.straps[Number(b.dataset.s)]; $('#strapName').textContent=strap.n; applyVariant();
    }));
    // qty
    let qty=1;
    $('#qMinus').addEventListener('click',()=>{ qty=Math.max(1,qty-1); $('#qVal').textContent=qty; });
    $('#qPlus').addEventListener('click',()=>{ qty=Math.min(p.stock||99,qty+1); $('#qVal').textContent=qty; });
    const variantLabel=()=>`${dial.n} / ${strap.n}`;
    $('#pdAdd').addEventListener('click',()=>{ Cart.add(p.id,qty,variantLabel()); UI.openCart(); });
    $('#pdBuy').addEventListener('click',()=>{ Cart.add(p.id,qty,variantLabel()); location.href='checkout.html'; });
    const wbtn=$('#pdWish');
    const syncW=()=>{ wbtn.innerHTML=(Wish.has(p.id)?'♥':'♡')+' Wishlist'; };
    wbtn.addEventListener('click',()=>{ Wish.toggle(p.id); syncW(); }); syncW();
    const cbtn=$('#pdCompare');
    const syncC=()=>{ cbtn.innerHTML=(Compare.has(p.id)?'✓ In compare':'⇄ Compare'); };
    cbtn.addEventListener('click',()=>{ Compare.toggle(p.id); syncC(); }); syncC();
    // size & fit guide (real spec data)
    $('#sizeGuideBtn').addEventListener('click',()=>this._sizeGuide(p));
    // accordions
    const specRows=Object.entries(p.specs).map(([k,v])=>`<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
    $('#pdAcc').innerHTML=`
      <div class="acc-item"><button class="acc-head">The Story <span class="pm">+</span></button><div class="acc-body"><div class="in">${esc(p.story)}</div></div></div>
      <div class="acc-item"><button class="acc-head">Technical Specifications <span class="pm">+</span></button><div class="acc-body"><div class="in"><table class="spec-table">${specRows}</table></div></div></div>
      <div class="acc-item"><button class="acc-head">Shipping & Returns <span class="pm">+</span></button><div class="acc-body"><div class="in">Dispatched within 48 hours, fully insured. 14-day complimentary returns on unworn pieces. See <a href="shipping.html" style="color:var(--gold-2)">Shipping & Returns</a>.</div></div></div>
      <div class="acc-item"><button class="acc-head">Warranty <span class="pm">+</span></button><div class="acc-body"><div class="in">${esc(p.specs.Warranty||'5 years international')}. Includes one complimentary full service in the first five years, and lifetime servicing at our Mumbai and Geneva ateliers.</div></div></div>
      <div class="acc-item"><button class="acc-head">🛡 Trust Passport <span class="pm">+</span></button><div class="acc-body"><div class="in">
        <table class="spec-table">
          <tr><th>Reference</th><td>${esc(p.sku||p.id.toUpperCase())}</td></tr>
          <tr><th>Authenticity</th><td>Ships with a signed certificate of authenticity and individually engraved serial number.</td></tr>
          <tr><th>Warranty</th><td>${esc(p.specs.Warranty||'5 years, international')}</td></tr>
          <tr><th>Movement</th><td>${esc(p.specs.Movement||'—')}</td></tr>
          <tr><th>Service</th><td>Lifetime servicing at our Mumbai and Geneva ateliers. One complimentary full service within five years.</td></tr>
          <tr><th>Returns</th><td>14-day complimentary returns on unworn pieces, fully insured both ways.</td></tr>
        </table>
        <p style="margin-top:12px;font-size:12px;color:var(--muted)">Every HORLOGE timepiece is assembled by hand and tested for 1,000 hours before it leaves the atelier.</p>
      </div></div></div>
      <div class="acc-item"><button class="acc-head">📈 Price History <span class="pm">+</span></button><div class="acc-body"><div class="in" id="priceHistBox"><p style="color:var(--muted);font-size:13px">Loading price history…</p></div></div></div>`;
    UI.accordions();
    // price history chart
    (async ()=>{
      const box = $('#priceHistBox'); if(!box) return;
      try {
        if (!Api.on) { box.innerHTML = '<p style="color:var(--muted);font-size:13px">Price history is available when connected to the server.</p>'; return; }
        const j = await Api.get('/shop/price-history/'+p.id);
        const h = j.history||[];
        if (h.length < 2) { box.innerHTML = '<p style="color:var(--muted);font-size:13px">No price changes recorded yet. The current price is the launch price.</p>'; return; }
        const prices = h.map(x=>x.price);
        const min = Math.min(...prices), max = Math.max(...prices);
        const w = 560, hh = 140, pad = 20;
        const pts = h.map((x,i)=>{
          const px = pad + (i/(h.length-1))*(w-2*pad);
          const py = hh-pad - ((x.price-min)/((max-min)||1))*(hh-2*pad);
          return `${px.toFixed(1)},${py.toFixed(1)}`;
        }).join(' ');
        const first = h[0], last = h[h.length-1];
        const trend = last.price < first.price ? 'down' : last.price > first.price ? 'up' : 'flat';
        const trendTxt = trend==='down' ? `📉 Down ${Math.round((1-last.price/first.price)*100)}% since tracking began — a genuine discount.`
          : trend==='up' ? `📈 Up ${Math.round((last.price/first.price-1)*100)}% since tracking began.`
          : '➡ Price unchanged since tracking began.';
        box.innerHTML = `
          <svg viewBox="0 0 ${w} ${hh}" width="100%" style="max-width:560px" role="img" aria-label="Price history chart">
            <polyline points="${pts}" fill="none" stroke="var(--gold-2)" stroke-width="2"/>
            ${h.map((x,i)=>{ const [px,py] = pts.split(' ')[i].split(','); return `<circle cx="${px}" cy="${py}" r="3" fill="var(--gold-2)"><title>${inr(x.price)} — ${x.created_at.split(' ')[0]}</title></circle>`; }).join('')}
          </svg>
          <p style="margin-top:12px;font-size:13px">${trendTxt}</p>
          <p style="font-size:12px;color:var(--muted)">${h.length} recorded prices · ${first.created_at.split(' ')[0]} → ${last.created_at.split(' ')[0]}</p>`;
      } catch(e){ box.innerHTML = '<p style="color:var(--muted);font-size:13px">Could not load price history.</p>'; }
    })();
    // recently viewed
    Recent.push(p.id);
    // ---- delivery PIN checker with transparent date estimates ----
    const pinGo = ()=>{
      const v = ($('#pinInput').value||'').trim();
      const out = $('#pinResult');
      if(!/^\d{6}$/.test(v)){ out.innerHTML='<span style="color:#e08a8a">Enter a valid 6-digit PIN code.</span>'; return; }
      const metro = ['400','110','560','600','700','500'].some(pre=>v.startsWith(pre));
      const addBiz = (d, n)=>{ const x=new Date(d); let c=0; while(c<n){ x.setDate(x.getDate()+1); if(x.getDay()!==0&&x.getDay()!==6) c++; } return x; };
      const fmt = d=>d.toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
      const today = new Date();
      const std1 = addBiz(today, metro?2:4), std2 = addBiz(today, metro?3:6);
      const exp1 = addBiz(today, 1), exp2 = addBiz(today, 2);
      out.innerHTML=`Delivering to <b>${esc(v)}</b>, fully insured:<br>
        <span style="font-size:13px">🚚 Standard (free over ₹5L): <b>${fmt(std1)} – ${fmt(std2)}</b><br>
        ⚡ Express (₹4,900): <b>${fmt(exp1)} – ${fmt(exp2)}</b></span><br>
        <span style="font-size:12px;color:var(--muted)">Business days, dispatched within 48h. Final timeline confirmed at checkout.</span>`;
    };
    $('#pinBtn').addEventListener('click', pinGo);
    $('#pinInput').addEventListener('keydown', e=>{ if(e.key==='Enter'){ e.preventDefault(); pinGo(); } });
    // ---- owner reviews ----
    this._reviews(p.id);
    // related
    const rel=allProducts().filter(x=>x.id!==p.id&&x.coll===p.coll)
      .concat(allProducts().filter(x=>x.id!==p.id&&x.coll!==p.coll)).slice(0,4);
    $('#relatedGrid').innerHTML=rel.map((r,i)=>UI.productCard(r,i)).join('');
    UI.bindCardEvents($('#relatedGrid')); UI.syncHearts();
    const alt=allProducts().filter(x=>x.id!==p.id&&Math.abs(x.price-p.price)/p.price<=0.35&&Math.abs(x.price-p.price)>0)
      .sort((a,b)=>Math.abs(a.price-p.price)-Math.abs(b.price-p.price)).slice(0,4);
    if(alt.length>=2){const sec=$('#altPriceSec'),grid=$('#altPriceGrid');if(sec&&grid){sec.hidden=false;grid.innerHTML=alt.map((r,i)=>UI.productCard(r,i)).join('');UI.bindCardEvents(grid);}}
    const ownedColls=new Set();
    Store.orders.filter(o=>o.status!=='Cancelled').forEach(o=>o.items.forEach(i=>{const pp=getProduct(i.id);if(pp)ownedColls.add(pp.coll);}));
    const comp=allProducts().filter(x=>x.id!==p.id&&x.coll!==p.coll&&!ownedColls.has(x.coll))
      .sort((a,b)=>(b.rating||0)-(a.rating||0)).slice(0,4);
    if(comp.length>=2){const sec=$('#collSec'),grid=$('#collGrid');if(sec&&grid){sec.hidden=false;grid.innerHTML=comp.map((r,i)=>UI.productCard(r,i)).join('');UI.bindCardEvents(grid);}}
    // back-in-stock notifications when unavailable
    if(p.stock<=0){
      const box=document.createElement('div');
      box.className='notify-box';
      box.innerHTML=`<p>Currently unavailable. Leave your email — we'll write the moment it's back.</p>
        <div class="pin-row"><input id="ntEmail" type="email" placeholder="Email address" aria-label="Email for back-in-stock notification"><button class="btn btn-gold btn-sm" id="ntBtn">Notify Me</button></div>
        <div class="form-msg" id="ntMsg" aria-live="polite" style="margin-top:10px"></div>`;
      const pa=$('.pd-actions'); if(pa) pa.after(box);
      $('#ntBtn').addEventListener('click', async ()=>{
        const em=$('#ntEmail').value.trim();
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)){ UI.say($('#ntMsg'),'Enter a valid email address.',false); return; }
        try{
          if(Api.on) await Api.post('/shop/notify',{product_id:p.id,email:em});
          else { const n=DB.read('notify',[]); if(!n.find(x=>x.product_id===p.id&&x.email===em)){ n.push({id:'n'+Date.now().toString(36),product_id:p.id,email:em,created_at:new Date().toISOString()}); DB.write('notify',n); } }
          UI.say($('#ntMsg'),"You're on the list — we'll email you first.",true); $('#ntEmail').value='';
        }catch(e){ UI.say($('#ntMsg'),e.message,false); }
      });
    }
    const priceAlert=document.createElement('div');
    priceAlert.className='notify-box';
    priceAlert.innerHTML=`<p>Want to know if the price falls? We’ll send one alert if it does.</p>
      <div class="pin-row"><input id="priceAlertEmail" type="email" placeholder="Email address" aria-label="Email for price-drop alert" value="${esc(Store.user?.email||'')}"><button class="btn btn-ghost btn-sm" id="priceAlertBtn">Track price</button></div>
      <div class="form-msg" id="priceAlertMsg" aria-live="polite" style="margin-top:10px"></div>`;
    const priceAnchor=$('.pd-actions'); if(priceAnchor) priceAnchor.after(priceAlert);
    $('#priceAlertBtn').addEventListener('click',async()=>{
      const email=$('#priceAlertEmail').value.trim();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)){ UI.say($('#priceAlertMsg'),'Enter a valid email address.',false); return; }
      try{
        if(Api.on) await Api.post('/shop/price-alert',{product_id:p.id,email});
        else { const list=DB.read('priceAlerts',[]); if(!list.some(x=>x.product_id===p.id&&x.email.toLowerCase()===email.toLowerCase())) list.push({product_id:p.id,email}); DB.write('priceAlerts',list); }
        UI.say($('#priceAlertMsg'),'Price alert saved. We’ll let you know after a price reduction.',true);
      }catch(err){ UI.say($('#priceAlertMsg'),err.message,false); }
    });
    // frequently bought together — from real order co-occurrence
    const co={};
    Store.orders.filter(o=>o.status!=='Cancelled').forEach(o=>{
      const ids=o.items.map(i=>i.id);
      if(ids.includes(p.id)) ids.forEach(id=>{ if(id!==p.id) co[id]=(co[id]||0)+1; });
    });
    const fbt=Object.entries(co).sort((a,b)=>b[1]-a[1]).slice(0,2).map(([id])=>getProduct(id)).filter(Boolean);
    if(fbt.length){
      const sec=document.createElement('section');
      sec.className='related';
      sec.innerHTML=`<div class="eyebrow">Complete the Set</div>
        <h2 class="sec-title" style="font-size:36px">Frequently bought <em>together.</em></h2>
        <div class="fbt">
          <div class="fbt-card"><img src="${p.img}" alt="${esc(p.name)}"><b>${esc(p.name)}</b><div class="pr">${inr(p.price)}</div><div style="font-size:11px;color:var(--faint);margin-top:6px">This piece</div></div>
          ${fbt.map(x=>`<span class="fbt-plus">+</span><div class="fbt-card"><a href="product.html?id=${x.id}"><img src="${x.img}" alt="${esc(x.name)}"></a><b>${esc(x.name)}</b><div class="pr">${inr(x.price)}</div><button class="btn btn-ghost btn-sm" data-fbt="${x.id}" style="margin-top:10px">Add to Bag</button></div>`).join('')}
        </div>
        <div style="margin-top:22px"><button class="btn btn-gold btn-sm" id="fbtAll">Add All to Bag <span class="arr">→</span></button></div>`;
      const relSec=$('#relatedGrid').closest('section'); if(relSec) relSec.after(sec);
      $$('[data-fbt]',sec).forEach(b=>b.addEventListener('click',()=>Cart.add(b.dataset.fbt,1)));
      $('#fbtAll',sec).addEventListener('click',()=>{ fbt.forEach(x=>Cart.add(x.id,1)); UI.openCart(); });
    }
    // JSON-LD
    $('#pdJsonLd').textContent=JSON.stringify({"@context":"https://schema.org","@type":"Product",name:p.name,description:p.desc,brand:{ "@type":"Brand",name:"HORLOGE" },offers:{ "@type":"Offer",priceCurrency:"INR",price:p.price,availability:p.stock>0?"https://schema.org/InStock":"https://schema.org/OutOfStock" }});
    $('#pdCrumbLd').textContent=JSON.stringify({"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:[
      {"@type":"ListItem",position:1,name:"Home",item:"https://horloge.in/index.html"},
      {"@type":"ListItem",position:2,name:"Watches",item:"https://horloge.in/watches.html"},
      {"@type":"ListItem",position:3,name:p.name,item:"https://horloge.in/product.html?id="+p.id}]});
    // 3D viewer
    const liveBtn=$('#liveTimeBtn');
    $$('#viewerBar button[data-view]').forEach(b=>b.addEventListener('click',()=>{
      $$('#viewerBar button[data-view]').forEach(x=>x.classList.remove('active')); b.classList.add('active');
      if(viewerApi&&viewerApi.goView) viewerApi.goView(b.dataset.view);
      const cap=$('#explodeCaption');
      if(b.dataset.view==='exploded'){ if(cap) { cap.hidden=false; cap.textContent='Tap a numbered point to inspect each component.'; } }
      else if(cap) cap.hidden=true;
    }));
    liveBtn?.addEventListener('click',()=>{
      const on=liveBtn.getAttribute('aria-pressed')!=='true';
      liveBtn.setAttribute('aria-pressed',String(on)); liveBtn.classList.toggle('active',on);
      if(viewerApi?.setLiveTime) viewerApi.setLiveTime(on);
      const n=$('#viewerNote'); if(n) n.textContent=on?'Live time — the hands show your actual time':'Drag to rotate · Scroll to zoom · Live 3D render of this reference';
    });
    // viewer extras: night view, lighting presets, save image, working chronograph
    const nightBtn=$('#nightBtn'), lightBtn=$('#lightBtn'), snapBtn=$('#snapBtn'), chronoBtn=$('#chronoBtn'), chronoRst=$('#chronoResetBtn'), chronoLine=$('#chronoLine');
    const setTimeBtn=$('#setTimeBtn');
    setTimeBtn?.addEventListener('click',()=>{
      const on=setTimeBtn.getAttribute('aria-pressed')!=='true';
      setTimeBtn.setAttribute('aria-pressed',String(on)); setTimeBtn.classList.toggle('active',on);
      viewerApi?.setTimeMode?.(on);
      const n=$('#viewerNote'); if(n) n.textContent=on?'Crown pulled — drag left or right on the watch to set the time (seconds hand stops)':'Drag to rotate · Scroll to zoom · Live 3D render of this reference';
    });
    nightBtn?.addEventListener('click',()=>{
      const on=nightBtn.getAttribute('aria-pressed')!=='true';
      nightBtn.setAttribute('aria-pressed',String(on)); nightBtn.classList.toggle('active',on);
      viewerApi?.setNight?.(on);
      const n=$('#viewerNote'); if(n) n.textContent=on?'Night view — the lume on the hands and indices glows':'Drag to rotate · Scroll to zoom · Live 3D render of this reference';
    });
    lightBtn?.addEventListener('click',()=>{ const nm=viewerApi?.cycleLighting?.(); if(nm) lightBtn.textContent='Light: '+nm.charAt(0).toUpperCase()+nm.slice(1); });
    snapBtn?.addEventListener('click',()=>{ viewerApi?.snapshot?.(); });
    const chronoFmt=t=>{ const m=Math.floor(t/60), s=t-m*60; return String(m).padStart(2,'0')+':'+s.toFixed(1).padStart(4,'0'); };
    const chronoSync=()=>{
      const c=viewerApi?.chrono; if(!c||!chronoBtn) return;
      const st=c.state(); chronoBtn.textContent=st===1?'Stop chrono':(st===2?'Resume chrono':'Start chrono');
      if(chronoLine) chronoLine.textContent='Chronograph '+chronoFmt(c.time())+(st===1?' · running':(st===2?' · stopped':''));
    };
    chronoBtn?.addEventListener('click',()=>{ viewerApi?.chrono?.toggle(); chronoSync(); });
    chronoRst?.addEventListener('click',()=>{ viewerApi?.chrono?.reset(); chronoSync(); });
    if(window.__initViewer){
      window.__initViewer($('#viewerCanvas'), p, {
        onView(name){ const cap=$('#explodeCaption'); if(name!=='exploded'&&cap) cap.hidden=true; }
      }).then(api=>{
        viewerApi=api; applyVariant();
        if(p.cfg?.chrono&&api?.chrono?.available&&chronoBtn){
          chronoBtn.hidden=false; chronoRst.hidden=false; if(chronoLine) chronoLine.hidden=false; chronoSync();
          setInterval(chronoSync,100);
        }
        if(!api) [nightBtn,lightBtn,snapBtn,setTimeBtn].forEach(b=>b&&(b.hidden=true));
        const sp=p.specs||{}, parts=[
          {n:'Sapphire Crystal',d:sp.Glass||'Scratch-resistant clarity.'},
          {n:'Bezel Ring',d:'A refined finish, polished to a mirror shine.'},
          {n:'Signature Dial',d:sp.Dial||'A bold identity with timeless details.'},
          {n:'Dauphine Hands',d:'Precision, elegance and perfect balance.'},
          {n:'Calibre Movement',d:sp.Movement||'High-precision mechanical movement.'},
          {n:'Premium Case',d:sp.Case||'Built with high-grade materials.'},
          {n:'Sealed Caseback',d:'Engineered for durability and water resistance.'},
          {n:'Crown & Pushers',d:'Seamless control with a premium grip.'},
          {n:'Signature Strap',d:sp.Strap||'Crafted for comfort and a refined look.'}
        ];
        const wrap=$('#pdHotspots');
        if(wrap&&api?.setHotspots){
          wrap.innerHTML=parts.map((pt,i)=>`<button class="hotspot" data-h="${i}" style="display:none" aria-label="${esc(pt.n)}">${i+1}</button>`).join('');
          const spots=$$('.hotspot',wrap), cap=$('#explodeCaption');
          spots.forEach(b=>b.addEventListener('click',()=>{
            spots.forEach(x=>x.classList.remove('active')); b.classList.add('active');
            const pt=parts[Number(b.dataset.h)]; if(cap){cap.hidden=false;cap.innerHTML=`<b>${esc(pt.n)}</b> — ${esc(pt.d)}`;}
          }));
          api.setHotspots(spots);
        }
        if(p.cfg?.moon&&api?.moonInfo){const ph=api.moonInfo(),ml=$('#moonLine');if(ml){ml.hidden=false;ml.textContent=`Moon phase: ${ph.name} · ${Math.round(ph.illum*100)}% illuminated.`;}}
      }).catch(()=>{});
    } else {
      const n=$('#viewerNote'); if(n) n.textContent='3D unavailable — showing photography.';
    }
    // ---- media gallery: 3D / photo 1 / photo 2, with hover zoom on photos ----
    const canvas=$('#viewerCanvas'), photo=$('#galPhoto'), gimg=$('#galImg'), vbar=$('#viewerBar'), vnote=$('#viewerNote');
    const photos=[...new Set([p.img,...(p.imageGallery||[]),p.img2].filter(Boolean))].slice(0,12);
    const galBar=$('.gal-bar');
    galBar.innerHTML=`<button data-gal="3d" class="active">3D View</button>${photos.map((_,i)=>`<button data-gal="p${i+1}">Photo ${i+1}</button>`).join('')}`;
    const galBtns=$$('.gal-bar [data-gal]');
    const setGal=k=>{
      galBtns.forEach(b=>b.classList.toggle('active',b.dataset.gal===k));
      const is3d=k==='3d';
      const canvasWrap=$('#pdCanvasWrap');
      if(canvasWrap) canvasWrap.style.display=is3d?'':'none'; else canvas.style.display=is3d?'':'none';
      vbar.style.display=is3d?'':'none';
      photo.hidden=is3d;
      if(!is3d){ const src=photos[Math.max(0,Number(k.slice(1))-1)]; gimg.src=src; const ss=srcset(src); if(ss){ gimg.srcset=ss; gimg.sizes='(max-width:640px) 94vw, 46vw'; } gimg.alt=`${p.name} — photograph ${k.slice(1)}`; }
      if(vnote) vnote.textContent=is3d?'Drag to rotate · Scroll to zoom · Live 3D render of this reference':'Hover to magnify · Photography of this reference';
    };
    galBtns.forEach(b=>b.addEventListener('click',()=>setGal(b.dataset.gal)));
    // magnifier: image scales around the cursor
    photo.addEventListener('mousemove',e=>{
      const r=photo.getBoundingClientRect();
      const x=((e.clientX-r.left)/r.width*100).toFixed(1), y=((e.clientY-r.top)/r.height*100).toFixed(1);
      gimg.style.transformOrigin=`${x}% ${y}%`; gimg.classList.add('zoom');
    });
    photo.addEventListener('mouseleave',()=>gimg.classList.remove('zoom'));
  },

  /* ---------- REVIEWS (product page) ---------- */
  _stars(n, max){
    max = max || 5;
    let s = '';
    for (let i = 1; i <= max; i++) s += `<span class="${i <= Math.round(n) ? '' : 'off'}">★</span>`;
    return `<span class="rev-stars" aria-label="${n} out of 5 stars">${s}</span>`;
  },
  async _reviews(pid){
    const listEl = $('#revList'), formEl = $('#revForm');
    if(!listEl) return;
    const escName = n => esc(n);
    // local demo-mode store for reviews
    const localAll = ()=> DB.read('reviews', []);
    const renderList = (reviews)=>{
      if(!reviews.length){
        listEl.innerHTML = `<p style="color:var(--faint);font-size:13.5px">No owner reviews yet — yours could be the first.</p>`;
        return;
      }
      const avg = reviews.reduce((s,r)=>s+r.rating,0)/reviews.length;
      listEl.innerHTML = `<div class="rev-summary"><div class="rev-avg">${avg.toFixed(1)}</div>
        <div><div style="margin-bottom:6px">${this._stars(avg)}</div>
        <div style="font-size:12px;color:var(--faint)">${reviews.length} verified owner review${reviews.length>1?'s':''}</div></div></div>` +
        reviews.map(r=>`<div class="rev-card"><div class="rev-head">${this._stars(r.rating)}
          <b>${escName(r.name)}</b><span class="rev-badge">Verified owner</span>
          <span class="rev-date">${new Date(r.created_at||r.createdAt).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})}</span></div>
          ${r.title?`<div class="rev-title">${esc(r.title)}</div>`:''}
          <div class="rev-body">${esc(r.body)}</div>
          ${(r.images||[]).length?`<div class="rev-imgs">${r.images.map(u=>`<img src="${esc(u)}" alt="Owner photo" loading="lazy">`).join('')}</div>`:''}
          ${r.helpful!=null?`<button class="link-u" data-helpful="${esc(r.id)}" style="font-size:12px;margin-top:8px">Helpful (${r.helpful})</button>`:''}</div>`).join('');
    };
    if(!listEl.dataset.voteBound){
      listEl.dataset.voteBound='1';
      listEl.addEventListener('click', async e=>{
        const b=e.target.closest('[data-helpful]'); if(!b) return;
        if(!Api.on){ toast('Sign in to vote.'); return; }
        try{ const j=await Api.post('/shop/reviews/'+encodeURIComponent(b.dataset.helpful)+'/vote');
          b.textContent=`Helpful (${j.helpful})`; }catch(err){ toast(err.message); }
      });
    }
    const load = async ()=>{
      if (Api.on) {
        try { const j = await Api.get('/shop/reviews/'+encodeURIComponent(pid)); renderList(j.reviews||[]); return; }
        catch(e){ /* fall through to empty */ }
      }
      renderList(localAll().filter(r=>r.product_id===pid && r.status==='approved'));
    };
    await load();
    // review form — signed-in verified buyers only
    const u = Store.user;
    const canReview = ()=>{
      if(!u) return {ok:false, why:'<a href="account.html" style="color:var(--gold-2)">Sign in</a> to write a review.'};
      const bought = Store.orders.some(o=>o.email===u.email && o.status!=='Cancelled' && o.items.some(i=>i.id===pid));
      if(!bought) return {ok:false, why:'Only verified owners can review — this timepiece is not in your order history yet.'};
      return {ok:true};
    };
    let myReview=null;
    if(Api.on){ try{ myReview=(await Api.get('/shop/reviews/'+encodeURIComponent(pid)+'/mine')).review; }catch(e){} }
    else myReview=localAll().find(r=>r.product_id===pid&&r.email===u?.email)||null;
    const gate = canReview();
    if(!gate.ok&&!myReview){
      formEl.innerHTML = `<p style="font-size:12.5px;color:var(--faint);border-top:1px solid rgba(242,236,223,.08);padding-top:22px">${gate.why}</p>`;
      return;
    }
    let rating = myReview?.rating||5;
    formEl.innerHTML = `<div class="panel-box" style="margin-top:8px"><h4>${myReview?'Edit your review':'Share your verdict'}</h4>
      <form id="revFormEl" novalidate>
        <div class="field"><label>Your rating</label><div class="star-input" id="starInput" role="radiogroup" aria-label="Rating">
          ${[1,2,3,4,5].map(i=>`<span data-s="${i}" class="${i<=rating?'lit':''}" role="radio" aria-label="${i} star${i>1?'s':''}">★</span>`).join('')}
        </div></div>
        <div class="field"><label for="revTitle">Headline</label><input id="revTitle" maxlength="120" value="${esc(myReview?.title||'')}" placeholder="e.g. A lifetime piece"></div>
        <div class="field"><label for="revBody">Your review</label><textarea id="revBody" data-req="text" style="min-height:90px" maxlength="2000" placeholder="How does it wear? How is the finishing?">${esc(myReview?.body||'')}</textarea><div class="err-msg">Please write a few words.</div></div>
        <div class="field"><label for="revImgs">Photos <span style="color:var(--faint);font-weight:400">(optional, up to 4)</span></label>
          <input type="file" id="revImgs" accept="image/jpeg,image/png,image/webp,image/gif" multiple>
          <div id="revImgPrev" style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">${(myReview?.images||[]).map(u=>`<img src="${esc(u)}" alt="Your review photo" style="width:54px;height:54px;object-fit:cover;border-radius:4px">`).join('')}</div></div>
        <div class="form-msg" id="revMsg" aria-live="polite"></div>
        <button class="btn btn-gold btn-sm" type="submit">${myReview?'Save Changes':'Submit Review'}</button>
        ${myReview?'<button class="btn btn-ghost btn-sm" type="button" id="revDelete" style="margin-left:8px">Delete Review</button>':''}
        <p style="font-size:11px;color:var(--faint);margin-top:12px">Reviews are published after a short moderation check.</p>
      </form></div>`;
    $('#revDelete')?.addEventListener('click',async()=>{
      if(!confirm('Delete your review?')) return;
      try{
        if(Api.on) await Api.del('/shop/reviews/'+encodeURIComponent(myReview.id));
        else DB.write('reviews',localAll().filter(r=>r.id!==myReview.id));
        myReview=null; toast('Your review was deleted.'); await this._reviews(pid);
      }catch(err){ toast(err.message); }
    });
    $('#starInput').addEventListener('click', e=>{
      const s = e.target.dataset && e.target.dataset.s; if(!s) return;
      rating = Number(s);
      $$('#starInput span').forEach(x=>x.classList.toggle('lit', Number(x.dataset.s) <= rating));
    });
    $('#revFormEl').addEventListener('submit', async e=>{
      e.preventDefault();
      if(!validateForm(e.target)) return;
      const msg = $('#revMsg');
      // upload photos first (backend mode)
      let images=(myReview?.images||[]).slice(0,4);
      if (Api.on) {
        const files=[...$('#revImgs').files].slice(0,Math.max(0,4-images.length));
        for(const f of files){
          const fd=new FormData(); fd.append('image',f);
          try{ const r=await fetch('/api/account/upload',{method:'POST',body:fd,credentials:'include'});
            const j=await r.json(); if(j.ok) images.push(j.url); }catch(x){}
        }
      }
      const payload = { product_id: pid, rating, title: $('#revTitle').value.trim(), body: $('#revBody').value.trim(), images };
      if (Api.on) {
        try {
          await Api.post('/shop/reviews', payload);
          myReview={...(myReview||{}),...payload,status:'pending'};
          UI.say(msg, 'Thank you — your review is awaiting moderation.', true);
          e.target.reset();
        } catch(err){ UI.say(msg, err.message, false); }
        return;
      }
      // demo mode: store locally, auto-approve (single-device demo)
      const all = localAll();
      const rec = { id:'r'+Date.now().toString(36), product_id: pid, rating, title: payload.title,
        body: payload.body, images:payload.images, name: u.name, email: u.email, status:'approved', created_at:new Date().toISOString() };
      const ix = all.findIndex(r=>r.product_id===pid && r.email===u.email);
      if(ix>=0) all[ix]=rec; else all.push(rec);
      DB.write('reviews', all);
      UI.say(msg, 'Thank you — your review is live.', true);
      e.target.reset(); load();
    });
  },

  /* ---------- COLLECTIONS ---------- */
  collections(){
    const layout=['wide','','tall','','','wide'];
    $('#collsGrid').innerHTML=COLLECTIONS.map((c,i)=>{
      const n=allProducts().filter(p=>p.coll===c.id).length;
      return `<a class="coll-card ${layout[i]} reveal" href="collection.html?id=${c.id}">
        <img src="${c.img}" alt="${esc(c.name)}" loading="lazy">
        <div class="coll-meta"><div class="k">${esc(c.tag)} · ${n} references</div><h3>${esc(c.name)}</h3><p>${esc(c.desc)}</p><span class="go">Explore <span class="arr">→</span></span></div>
      </a>`; }).join('');
    UI.bindCardEvents($('#collsGrid')); UI.reveal();
  },
  collection(){
    const id=new URLSearchParams(location.search).get('id');
    const c=COLLECTIONS.find(x=>x.id===id);
    if(!c){ location.href='collections.html'; return; }
    $('#ccTitle').textContent=`${c.name} | HORLOGE`;
    $('#ccDesc').setAttribute('content',c.desc);
    $('#ccHero').style.backgroundImage=`url('${c.img}')`;
    $('#ccTag').textContent=c.tag;
    $('#ccName').textContent=c.name;
    $('#ccText').textContent=c.desc;
    $('#ccCrumb').textContent=c.name;
    const list=allProducts().filter(p=>p.coll===c.id);
    $('#ccGrid').innerHTML=list.map((p,i)=>UI.productCard(p,i)).join('');
    UI.bindCardEvents($('#ccGrid')); UI.syncHearts();
  },

  /* ---------- CRAFT ---------- */
  craft(){
    $('#craftSteps').innerHTML=CRAFT_STEPS.map((s,i)=>`
      <div class="craft-step reveal" style="transition-delay:${i*60}ms"><div class="n">${s.n}</div><h4>${esc(s.t)}</h4><p>${esc(s.d)}</p></div>`).join('');
    // hotspots
    const wrap=$('#hotspots');
    wrap.innerHTML=EXPLODE_PARTS.map((pt,i)=>`<button class="hotspot" data-h="${i}" style="display:none" aria-label="${esc(pt.n)}">${i+1}</button>`).join('');
    const spots=$$('.hotspot',wrap);
    const nameEl=$('#explodeName'), descEl=$('#explodeDesc');
    spots.forEach(b=>b.addEventListener('click',()=>{
      spots.forEach(x=>x.classList.remove('active')); b.classList.add('active');
      const pt=EXPLODE_PARTS[Number(b.dataset.h)];
      nameEl.textContent=pt.n; descEl.textContent=pt.d;
    }));
    if(window.__initExploded){
      window.__initExploded($('#explodeCanvas'), $('#explodeRange'), spots).catch(()=>{});
    }
    UI.reveal();
  },

  /* ---------- STORY ---------- */ story(){},

  /* ---------- WISHLIST ---------- */
  wishlist(){
    const render=()=>{
      const ids=Store.wishlist.map(getProduct).filter(Boolean);
      $('#wishGrid').innerHTML=ids.map((p,i)=>UI.productCard(p,i)).join('');
      $('#wishEmpty').innerHTML=ids.length?'':`<div class="empty-state"><div class="big">♡</div><h3>Nothing saved yet.</h3><p>Tap the heart on any timepiece to keep it here.</p><a class="btn btn-ghost btn-sm" href="watches.html">Explore Watches</a></div>`;
      UI.bindCardEvents($('#wishGrid')); UI.syncHearts();
    };
    render();
    // re-render when wishlist changes from cards on this page
    const orig=Store.__w;
    setInterval(()=>{ if(Store.wishlist.length!==($('#wishGrid').children.length)) render(); },800);
  },

  /* ---------- COMPARE PAGE ---------- */
  compare(){
    const wrap=$('#compareWrap');
    const ids=Compare.ids.map(id=>getProduct(id)).filter(Boolean);
    if(!ids.length){
      wrap.innerHTML=`<div class="empty-state"><div class="big">⇄</div><h3>Nothing to compare yet.</h3>
        <p>Add watches from any product card or product page.</p>
        <div style="margin-top:22px"><a class="btn btn-gold btn-sm" href="watches.html">Browse watches</a></div></div>`;
      return;
    }
    const rows=[
      ['Price', p=>inr(p.price)],
      ['Rating', p=>`${(p.rating||0).toFixed(1)} / 5`],
      ['Availability', p=>{ const s=p.stock==null?99:p.stock; return s<=0?'Unavailable':(s<=5?`Only ${s} left`:'In stock'); }],
      ['Movement', p=>p.specs.Movement||'—'],
      ['Case', p=>p.specs.Case||'—'],
      ['Diameter', p=>p.specs.Diameter||'—'],
      ['Thickness', p=>p.specs.Thickness||'—'],
      ['Power reserve', p=>p.specs.PowerReserve||'—'],
      ['Water resistance', p=>p.specs.Water||'—'],
      ['Warranty', p=>p.specs.Warranty||'—'],
    ];
    // Intelligent summary — practical differences in plain language
    const summary = this._compareSummary(ids);
    wrap.innerHTML=`
      ${summary?`<div class="cmp-summary"><h3>In plain language</h3><ul>${summary.map(s=>`<li>${s}</li>`).join('')}</ul></div>`:''}
      <div class="cmp-table-wrap"><table class="cmp-table">
        <tr><th></th>${ids.map(p=>`<td class="cmp-head">
          <button class="cmp-x" data-rm="${p.id}" aria-label="Remove ${esc(p.name)}">×</button>
          <a href="product.html?id=${p.id}"><img src="${p.img}" alt="${esc(p.name)}"></a>
          <div class="coll">${esc(collName(p.coll))}</div>
          <h3><a href="product.html?id=${p.id}">${esc(p.name)}</a></h3>
          <div class="cmp-actions"><button class="btn btn-gold btn-sm" data-add="${p.id}" ${p.stock<=0?'disabled':''}>Add to Bag</button></div>
        </td>`).join('')}</tr>
        ${rows.map(([label,fn])=>{ const vals=ids.map(p=>String(fn(p))); const diff=new Set(vals).size>1;
          return `<tr class="${diff?'diff-row':''}"><th>${label}${diff?' <span class="diff-dot" title="Differs"></span>':''}</th>${vals.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`; }).join('')}
      </table></div>
      <div style="margin-top:26px;display:flex;gap:14px;align-items:center">
        <button class="link-u" id="cmpClear" style="background:none;border:0;cursor:pointer">Clear comparison</button>
        <a class="link-u" href="watches.html">← Continue browsing</a>
      </div>`;
    wrap.querySelectorAll('[data-rm]').forEach(b=>b.addEventListener('click',()=>{ Compare.toggle(b.dataset.rm); this.compare(); }));
    wrap.querySelectorAll('[data-add]').forEach(b=>b.addEventListener('click',()=>{ Cart.add(b.dataset.add,1); UI.openCart(); }));
    wrap.querySelector('#cmpClear').addEventListener('click',()=>{ Compare.clear(); this.compare(); });
  },

  /* Plain-language comparison summary — explains practical differences simply */
  _compareSummary(ids){
    if (ids.length < 2) return [];
    const out = [];
    const dia = p => parseFloat((p.specs.Diameter||'').replace(/[^\d.]/g,'')) || 0;
    const pr = p => parseInt((p.specs.PowerReserve||'').replace(/[^\d]/g,'')) || 0;
    // price
    const byPrice = [...ids].sort((a,b)=>a.price-b.price);
    if (byPrice[0].price !== byPrice[byPrice.length-1].price) {
      const diff = byPrice[byPrice.length-1].price - byPrice[0].price;
      out.push(`<b>${esc(byPrice[0].name)}</b> costs ${inr(diff)} less than <b>${esc(byPrice[byPrice.length-1].name)}</b> — you're paying for ${byPrice[byPrice.length-1].coll==='limited'?'exclusivity and rarity':byPrice[byPrice.length-1].coll==='royal'?'precious materials and haute complications':'refinement and finishing'}.`);
    }
    // size
    const byDia = [...ids].sort((a,b)=>dia(a)-dia(b));
    if (dia(byDia[0]) !== dia(byDia[byDia.length-1])) {
      out.push(`<b>${esc(byDia[0].name)}</b> (${byDia[0].specs.Diameter}) wears noticeably smaller than <b>${esc(byDia[byDia.length-1].name)}</b> (${byDia[byDia.length-1].specs.Diameter}) — ${dia(byDia[0])<=38?'better for slender wrists or dress wear':'better for larger wrists or wrist presence'}.`);
    }
    // movement
    const movs = [...new Set(ids.map(p=>(p.specs.Movement||'').split('·')[0].trim()))];
    if (movs.length > 1) {
      const hasManual = ids.some(p=>/manual/i.test(p.specs.Movement||''));
      const hasAuto = ids.some(p=>/automatic/i.test(p.specs.Movement||''));
      if (hasManual && hasAuto) out.push(`Manual-winding movements need daily winding but are thinner and more traditional; automatics wind themselves as you wear them — more convenient for daily use.`);
      else out.push(`Different movements: ${movs.map(m=>esc(m)).join(' vs ')} — this affects thickness, maintenance, and character.`);
    }
    // power reserve
    const byPr = [...ids].sort((a,b)=>pr(a)-pr(b));
    if (pr(byPr[0]) !== pr(byPr[byPr.length-1]) && pr(byPr[0]) > 0) {
      out.push(`<b>${esc(byPr[byPr.length-1].name)}</b> runs ${pr(byPr[byPr.length-1])} hours off the wrist vs ${pr(byPr[0])} hours for <b>${esc(byPr[0].name)}</b> — handy if you rotate watches.`);
    }
    // water
    const waters = [...new Set(ids.map(p=>p.specs.Water||''))];
    if (waters.length > 1) out.push(`Water resistance differs (${waters.map(w=>esc(w)).join(' vs ')}) — higher ratings mean safer around water, though none are dive watches.`);
    return out;
  },

  /* size & fit guide — real spec data, general wrist guidance */
  _sizeGuide(p){
    $('.modal')?.remove();
    const dia=p.specs.Diameter||'—', thick=p.specs.Thickness||'—';
    document.body.insertAdjacentHTML('beforeend',`
    <div class="modal" id="sgModal" role="dialog" aria-label="Size and fit guide">
      <div class="modal-card" style="grid-template-columns:1fr;max-width:520px">
        <button class="modal-x" id="sgX" aria-label="Close">×</button>
        <div style="padding:44px 40px">
          <div class="eyebrow">Size & Fit</div>
          <h2 style="font-family:var(--serif);font-size:32px;font-weight:500;margin:12px 0 6px">How the ${esc(p.name)} wears.</h2>
          <table class="spec-table" style="margin:22px 0">
            <tr><td>Case diameter</td><td>${esc(dia)}</td></tr>
            <tr><td>Thickness</td><td>${esc(thick)}</td></tr>
            <tr><td>Case</td><td>${esc(p.specs.Case||'—')}</td></tr>
          </table>
          <p style="color:var(--muted);font-size:13.5px;line-height:1.7">As a rule of thumb, a ${esc(dia)} case suits wrists from roughly 15&nbsp;cm up; slimmer wrists tend to prefer under 40&nbsp;mm, larger wrists 41&nbsp;mm and above. Thickness matters as much as diameter — under 10&nbsp;mm slips easily under a cuff.</p>
          <p style="color:var(--faint);font-size:12.5px;line-height:1.7;margin-top:14px">Between sizes? Our concierge will advise honestly — <a href="contact.html" style="color:var(--gold-2)">ask us</a> with your wrist measurement.</p>
        </div>
      </div>
    </div>`);
    const m=$('#sgModal');
    requestAnimationFrame(()=>m.classList.add('open'));
    document.body.style.overflow='hidden';
    const close=()=>{m.classList.remove('open');document.body.style.overflow='';setTimeout(()=>m.remove(),300);};
    $('#sgX').addEventListener('click',close);
    m.addEventListener('click',e=>{ if(e.target===m) close(); });
  },

  /* ---------- CART PAGE ---------- */
  cart(){
    const render=()=>{
      const el=$('#cartPage'), cart=Store.cart, sub=Cart.subtotal();
      const saved=Store.saved;
      const taxRate=Settings.taxRate();
      const tax=Math.round(sub*taxRate/100);
      const savedHtml = saved.length ? `<div class="panel-box" style="margin-top:34px"><h4>Saved for Later</h4>
        ${saved.map(s=>{ const p=getProduct(s.id); if(!p) return '';
          return `<div class="saved-row"><a href="product.html?id=${p.id}"><img src="${p.img}" alt="${esc(p.name)}"></a>
          <div class="grow"><b style="font-family:var(--serif);font-size:17px">${esc(p.name)}</b><br>
          <span style="color:var(--faint);font-size:12px">${esc(s.variant||p.tag||'')}</span><div style="color:var(--gold-2);font-weight:600;margin-top:4px">${inr(p.price)}</div></div>
          <div style="display:grid;gap:8px"><button class="btn btn-gold btn-sm" data-smove="${esc(s.key)}">Move to Bag</button>
          <button class="icon-action danger" data-sdel="${esc(s.key)}">Remove</button></div></div>`; }).join('')}</div>` : '';
      if(!cart.length){
        el.innerHTML=`<div class="empty-state"><div class="big">◌</div><h3>Your bag is empty.</h3><p>Time, waiting to be chosen.</p><a class="btn btn-gold" href="watches.html">Explore the Collection <span class="arr">→</span></a></div>`+savedHtml;
        $$('#cartPage [data-smove]').forEach(b=>b.addEventListener('click',()=>{ const s=Store.saved.find(x=>x.key===b.dataset.smove); if(s){ Cart.add(s.id,1,s.variant); Store.saved=Store.saved.filter(x=>x.key!==s.key); render(); } }));
        $$('#cartPage [data-sdel]').forEach(b=>b.addEventListener('click',()=>{ Store.saved=Store.saved.filter(x=>x.key!==b.dataset.sdel); render(); }));
        return;
      }
      el.innerHTML=`<div class="co-layout"><div>
        <table class="data-table"><thead><tr><th></th><th>Timepiece</th><th>Qty</th><th style="text-align:right">Price</th><th></th></tr></thead><tbody>
        ${cart.map(x=>{ const p=getProduct(x.id); if(!p) return '';
          return `<tr><td><a href="product.html?id=${p.id}"><img src="${p.img}" alt="${esc(p.name)}"></a></td>
          <td><b style="font-family:var(--serif);font-size:18px;font-weight:500">${esc(p.name)}</b><br><span style="color:var(--faint);font-size:12px">${esc(x.variant||p.tag||'')}</span>${p.variants?`<br><button class="line-edit" data-edit="${esc(x.key)}">Change variant</button>`:''}</td>
          <td><div class="qty-ctl"><button data-cq="-1" data-key="${esc(x.key)}">−</button><span>${x.qty}</span><button data-cq="1" data-key="${esc(x.key)}">+</button></div></td>
          <td style="text-align:right;color:var(--gold-2);font-weight:600">${inr(p.price*x.qty)}</td>
          <td style="white-space:nowrap"><button class="icon-action" data-save="${esc(x.key)}">Save for later</button><button class="line-rm" data-rm="${esc(x.key)}" aria-label="Remove">×</button></td></tr>`; }).join('')}
        </tbody></table></div>
        <aside class="summary-card"><h4>Summary</h4>
          <div class="sum-tot">
            <div class="r"><span>Subtotal</span><span>${inr(sub)}</span></div>
            ${tax?`<div class="r"><span>Taxes (${taxRate}%)</span><span>${inr(tax)}</span></div>`:''}
            <div class="r"><span>Shipping</span><span>${sub>=FREE_SHIP?'Complimentary':'Calculated at checkout'}</span></div>
            <div class="r grand"><span>Total</span><strong>${inr(sub+tax)}</strong></div>
          </div>
          <div style="margin-top:22px;display:grid;gap:12px">
            <a class="btn btn-gold btn-block" href="checkout.html">Proceed to Checkout <span class="arr">→</span></a>
            <a class="btn btn-ghost btn-block" href="watches.html">Continue Shopping</a>
          </div>
        </aside></div>`+savedHtml;
      $$('#cartPage [data-cq]').forEach(b=>b.addEventListener('click',()=>{ Cart.setQty(b.dataset.key,(Store.cart.find(x=>x.key===b.dataset.key)||{qty:0}).qty+Number(b.dataset.cq)); render(); }));
      $$('#cartPage [data-rm]').forEach(b=>b.addEventListener('click',()=>{ Cart.remove(b.dataset.rm); render(); }));
      $$('#cartPage [data-edit]').forEach(b=>b.addEventListener('click',()=>{ UI.variantPicker(b.dataset.edit, render); }));
      $$('#cartPage [data-save]').forEach(b=>b.addEventListener('click',()=>{
        const line=Store.cart.find(x=>x.key===b.dataset.save); if(!line) return;
        const sv=Store.saved; if(!sv.find(x=>x.key===line.key)) sv.push({key:line.key,id:line.id,variant:line.variant});
        Store.saved=sv; Cart.remove(line.key); toast('Saved for later.'); render();
      }));
      $$('#cartPage [data-smove]').forEach(b=>b.addEventListener('click',()=>{ const s=Store.saved.find(x=>x.key===b.dataset.smove); if(s){ Cart.add(s.id,1,s.variant); Store.saved=Store.saved.filter(x=>x.key!==s.key); render(); } }));
      $$('#cartPage [data-sdel]').forEach(b=>b.addEventListener('click',()=>{ Store.saved=Store.saved.filter(x=>x.key!==b.dataset.sdel); render(); }));
    };
    // settings may still be loading (probe) — re-render once known
    Settings.get().then(()=>render()); render();
  },

  /* ---------- CHECKOUT ---------- */
  checkout(){
    if(!Store.cart.length && !sessionStorage.getItem('horloge:justOrdered')){
      $('#coSummary').innerHTML=`<div class="empty-state"><div class="big">◌</div><h3>Your bag is empty.</h3><a class="btn btn-gold btn-sm" href="watches.html">Explore Watches</a></div>`;
      $$('.co-panel').forEach(p=>p.classList.remove('active'));
      return;
    }
    let coupon=null, shipMethod=0, delivery='standard', expressFee=4900, giftWrap=false, selectedPay='upi', emiMonths=6;
    const info={}, ship={};
    // express fee + tax rate come from store settings (backend or local)
    Settings.get().then(s=>{ expressFee=4900; renderSummary(); });
    const go=n=>{
      $$('#coSteps .step').forEach(s=>{ const sn=Number(s.dataset.s);
        s.classList.toggle('active',sn===n); s.classList.toggle('done',sn<n); });
      $$('.co-panel').forEach(p=>p.classList.remove('active'));
      $('#panel'+n).classList.add('active');
      try{ window.scrollTo({top:0,behavior:'smooth'}); }catch(e){}
    };
    const totals=()=>{
      const sub=Cart.subtotal();
      let disc=0;
      const eligibleSub=coupon?.brand?Store.cart.reduce((sum,item)=>{ const p=getProduct(item.id); return (p?.brand||'HORLOGE').toLowerCase()===coupon.brand.toLowerCase()?sum+p.price*item.qty:sum; },0):sub;
      if(coupon){ disc = coupon.type==='pct' ? Math.round(eligibleSub*coupon.value/100) : coupon.value; disc=Math.min(disc,eligibleSub); }
      const exp = delivery==='express' ? expressFee : 0;
      const shipCost = exp + ((sub-disc)>=FREE_SHIP ? 0 : shipMethod);
      const tax = Math.round((sub-disc)*Settings.taxRate()/100);
      const gift = giftWrap ? 1900 : 0;
      return { sub, disc, ship:shipCost, tax, gift, grand: sub-disc+shipCost+tax+gift };
    };
    const renderSummary=()=>{
      const t=totals();
      const taxRate=Settings.taxRate();
      $('#coSummary').innerHTML=`<h4>Order Summary</h4>
        ${Store.cart.map(x=>{ const p=getProduct(x.id); return `<div class="sum-line"><img src="${p.img}" alt=""><div><b style="font-weight:600">${esc(p.name)}</b><div class="q">Qty ${x.qty}${x.variant?' · '+esc(x.variant):''}</div></div><span class="pr">${inr(p.price*x.qty)}</span></div>`; }).join('')}
        <div class="coupon-row"><input id="cpnInput" placeholder="Discount code" aria-label="Discount code" value="${coupon?esc(coupon.code):''}"><button class="btn btn-ghost btn-sm" id="cpnBtn">Apply</button></div>
        <div class="form-msg" id="cpnMsg" aria-live="polite"></div>
        <div class="sum-tot">
          <div class="r"><span>Subtotal</span><span>${inr(t.sub)}</span></div>
          ${t.disc?`<div class="r"><span>Discount (${esc(coupon.code)})</span><span style="color:var(--ok)">− ${inr(t.disc)}</span></div>`:''}
          <div class="r"><span>Shipping${delivery==='express'?' · Express':''}</span><span>${t.ship?inr(t.ship):'Complimentary'}</span></div>
          ${taxRate?`<div class="r"><span>Taxes (${taxRate}%)</span><span>${inr(t.tax)}</span></div>`:`<div class="r"><span>Duties & GST</span><span>Included</span></div>`}
          ${t.gift?`<div class="r"><span>Gift wrapping</span><span>${inr(t.gift)}</span></div>`:''}
          <div class="r grand"><span>Total</span><strong>${inr(t.grand)}</strong></div>
          ${selectedPay==='emi'?(()=>{const q=emiQuote(t.grand,emiMonths);return `<div class="r"><span>Illustrative EMI interest</span><span>${inr(q.interest)}</span></div><div class="r grand"><span>Estimated repayment</span><strong>${inr(q.total)}</strong></div>`;})():''}
        </div>`;
      $('#cpnBtn').addEventListener('click',async ()=>{
        const code=$('#cpnInput').value.trim().toUpperCase();
        const msg=$('#cpnMsg');
        if (Api.on) {
          try {
            const j=await Api.post('/shop/coupons/validate',{code,subtotal:Cart.subtotal(),product_ids:Store.cart.map(x=>x.id)});
            coupon={code:j.coupon.code,type:j.coupon.type,value:j.coupon.value,min:j.coupon.min,desc:j.coupon.description,brand:j.coupon.brand,campaign:j.coupon.campaign,expires_at:j.coupon.expires_at};
            UI.say(msg,`${coupon.desc} — applied.`,true);
          } catch(err){ coupon=null; UI.say(msg,err.message,false); }
          renderSummary(); return;
        }
        const c=Store.coupons.find(x=>x.code===code);
        if(!c){ UI.say(msg,'This code is not valid.',false); return; }
        if(Cart.subtotal()<c.min){ UI.say(msg,`Requires a minimum order of ${inr(c.min)}.`,false); return; }
        if(c.expires_at&&new Date(c.expires_at)<=new Date()){ UI.say(msg,'This offer has expired.',false); return; }
        if(c.brand&&!Store.cart.some(x=>(getProduct(x.id)?.brand||'HORLOGE').toLowerCase()===c.brand.toLowerCase())){ UI.say(msg,`This offer applies to ${c.brand} watches only.`,false); return; }
        coupon=c; UI.say(msg,`${c.desc} — applied.`,true); renderSummary();
      });
    };
    renderSummary();
    $('#formInfo').addEventListener('submit',e=>{
      e.preventDefault();
      if(!validateForm(e.target)) return;
      info.name=$('#ciName').value.trim(); info.phone=$('#ciPhone').value.trim(); info.email=$('#ciEmail').value.trim();
      if(Store.user && !Store.user.name) { /* keep */ }
      go(2);
    });
    $('#back2').addEventListener('click',()=>go(1));
    $('#giftWrap').addEventListener('change',e=>{ giftWrap=e.target.checked; $('#giftMsgWrap').hidden=!giftWrap; renderSummary(); });
    $('#shMethod').addEventListener('change',e=>{
      const v=e.target.value;
      delivery = v==='express' ? 'express' : 'standard';
      shipMethod = v==='express' ? 0 : Number(v);
      renderSummary();
    });
    $('#formShip').addEventListener('submit',e=>{
      e.preventDefault();
      if(!validateForm(e.target)) return;
      ship.addr=$('#shAddr').value.trim(); ship.city=$('#shCity').value.trim();
      ship.pin=$('#shPin').value.trim(); ship.state=$('#shState').value.trim();
      go(3);
    });
    $('#back3').addEventListener('click',()=>go(2));
    const renderEmiQuote=()=>{
      const q=emiQuote(totals().grand,emiMonths);
      $('#emiCalc').innerHTML=`<b>${emiMonths} monthly payments of ${inr(q.monthly)}</b><span>Estimated interest ${inr(q.interest)} · Total repayment ${inr(q.total)}</span>`;
    };
    const payButtonLabel=()=>selectedPay==='emi'?'Place EMI Test Order':'Pay Securely';
    const selectPay=o=>{
      $$('#payOpts .pay-opt').forEach(x=>{x.classList.remove('active');x.setAttribute('aria-checked','false')});
      o.classList.add('active'); o.setAttribute('aria-checked','true');
      selectedPay=o.dataset.pay;
      $('#emiPanel').hidden=selectedPay!=='emi';
      $('#payNow').innerHTML=payButtonLabel()+' <span class="arr">→</span>';
      if(selectedPay==='emi'){ renderEmiQuote(); renderSummary(); }
    };
    $('#emiMonths').addEventListener('change',e=>{emiMonths=Number(e.target.value);renderEmiQuote();renderSummary();});
    $$('#payOpts .pay-opt').forEach(o=>{
      o.addEventListener('click',()=>selectPay(o));
      o.addEventListener('keydown',e=>{ if(e.key===' '||e.key==='Enter'){ e.preventDefault(); selectPay(o); } });
    });
    $('#payNow').addEventListener('click',async ()=>{
      const btn=$('#payNow');
      btn.disabled=true; btn.innerHTML=selectedPay==='emi'?'Calculating EMI…':'Processing…';
      const pay=$('#payOpts .pay-opt.active').dataset.pay;
      // Idempotency key: one per pay attempt. Retries / double-clicks with the
      // same key return the original order instead of charging twice.
      const idemKey=(window.crypto&&crypto.randomUUID?crypto.randomUUID():'idem-'+Date.now()+'-'+Math.random().toString(36).slice(2));
      const confirmOrder=(orderId,orderEmail)=>{
        $('#orderId').textContent='Order '+orderId;
        $('#confEmail').textContent=orderEmail;
        if(selectedPay==='emi'){
          const q=emiQuote(totals().grand,emiMonths);
          $('#emiConfirm').hidden=false;
          $('#emiConfirm').textContent=`Illustrative plan: ${emiMonths} monthly payments of ${inr(q.monthly)} · estimated repayment ${inr(q.total)} at 12% p.a. Final lender terms may vary.`;
        } else $('#emiConfirm').hidden=true;
        go(4);
      };
      // ---- backend mode: server validates prices, coupon, stock; requires sign-in ----
      if (Api.on) {
        if (!Api.user) {
          btn.disabled=false; btn.innerHTML=payButtonLabel();
          UI.say($('#cpnMsg'),'',false);
          if(confirm('Please sign in or create an account to complete your order. Go to your account now?')) location.href='account.html';
          return;
        }
        try {
          const cartBeforeOrder=Store.cart.map(x=>({...x}));
          const items=Store.cart.map(x=>{ const p=getProduct(x.id);
            return {id:x.id,name:p.name,qty:x.qty,price:p.price,variant:x.variant||''}; });
          const j=await Api.post('/account/orders',{
            name:info.name, phone:info.phone, email:info.email,
            address:`${ship.addr}, ${ship.city} ${ship.pin}, ${ship.state}`,
            items, coupon:coupon?coupon.code:'', pay, emi_months:pay==='emi'?emiMonths:undefined, ship:shipMethod, delivery, idemKey,
            gift_wrap:giftWrap, gift_msg:$('#giftMsg').value.trim() });
          Store.cart=[]; Sync.quiet=true; try{ DB.write('cart',[]); }finally{ Sync.quiet=false; }
          await Sync.pullOverrides();
          const sj=await Api.get('/account/state').catch(()=>null);
          if (sj) { Sync.quiet=true; try{ DB.write('orders',sj.orders); }finally{ Sync.quiet=false; } }
          sessionStorage.setItem('horloge:justOrdered','1');
          if(pay==='razorpay'){
            const cancelAndRestore=async()=>{
              await Api.post(`/account/orders/${encodeURIComponent(j.order.id)}/cancel`,{}).catch(()=>{});
              Store.cart=cartBeforeOrder;
              await Sync.pull().catch(()=>{});
              sessionStorage.removeItem('horloge:justOrdered');
              btn.disabled=false; btn.innerHTML=payButtonLabel();
            };
            let gateway;
            try { gateway=await Api.post(`/account/orders/${encodeURIComponent(j.order.id)}/pay`,{}); }
            catch(err){ await cancelAndRestore(); throw err; }
            if(!gateway.test_mode){
              try {
                if(!window.Razorpay) await new Promise((resolve,reject)=>{
                  const script=document.createElement('script');
                  script.src='https://checkout.razorpay.com/v1/checkout.js';
                  script.onload=resolve; script.onerror=()=>reject(new Error('Secure payment window could not be loaded.'));
                  document.head.appendChild(script);
                });
                const checkout=new Razorpay({
                  key:gateway.key_id, amount:gateway.amount, currency:gateway.currency,
                  name:'HORLOGE', description:`Order ${j.order.id}`, order_id:gateway.razorpay_order_id,
                  theme:{color:'#c9a86a'},
                  handler:async response=>{
                    try {
                      await Api.post(`/account/orders/${encodeURIComponent(j.order.id)}/pay/verify`,response);
                      const fresh=await Api.get('/account/state').catch(()=>null);
                      if(fresh){Sync.quiet=true;try{DB.write('orders',fresh.orders);}finally{Sync.quiet=false;}}
                      confirmOrder(j.order.id,j.order.email);
                    } catch(err){ await cancelAndRestore(); toast(err.message); }
                  },
                  modal:{ondismiss:cancelAndRestore}
                });
                checkout.on('payment.failed',()=>cancelAndRestore());
                checkout.open();
                return;
              } catch(err){ await cancelAndRestore(); throw err; }
            }
          }
          confirmOrder(j.order.id, j.order.email);
        } catch(err){
          btn.disabled=false; btn.innerHTML=payButtonLabel();
          if (err.code==='UNVERIFIED') {
            if(confirm('Please verify your email address before checkout. Open your account to resend the link?')) location.href='account.html';
          } else toast(err.message);
        }
        return;
      }
      // ---- demo mode (unchanged) ----
      // demo-mode idempotency: guard against double-click replays
      const seen=JSON.parse(sessionStorage.getItem('horloge:idem')||'[]');
      if(seen.includes(idemKey)){ btn.disabled=false; btn.innerHTML=payButtonLabel(); return; }
      seen.push(idemKey); sessionStorage.setItem('horloge:idem',JSON.stringify(seen.slice(-20)));
      setTimeout(()=>{
        const t=totals();
        const order={
          id:'HG-'+Date.now().toString(36).toUpperCase().slice(-6),
          txn_id:'TXN-'+Date.now().toString(36).toUpperCase(),
          date:new Date().toISOString(), email:info.email, name:info.name, phone:info.phone,
          address:`${ship.addr}, ${ship.city} ${ship.pin}, ${ship.state}`,
          items:Store.cart.map(x=>{ const p=getProduct(x.id); return {id:x.id,name:p.name,qty:x.qty,price:p.price,variant:x.variant||''}; }),
          sub:t.sub, disc:t.disc, ship:t.ship, tax:t.tax, gift:t.gift, grand:t.grand, coupon:coupon?coupon.code:'',
          emi_months:pay==='emi'?emiMonths:null,
          emi_monthly:pay==='emi'?emiQuote(t.grand,emiMonths).monthly:null,
          emi_total:pay==='emi'?emiQuote(t.grand,emiMonths).total:null,
          pay, status:'Confirmed', delivery,
          gift_wrap:giftWrap, gift_msg:$('#giftMsg').value.trim()
        };
        // decrement stock
        const ov=Store.productOverrides;
        order.items.forEach(it=>{ const p=getProduct(it.id); ov[it.id]={...(ov[it.id]||{}), stock:Math.max(0,(p?p.stock:0)-it.qty)}; });
        Store.productOverrides=ov;
        const orders=Store.orders; orders.unshift(order); Store.orders=orders;
        if(Store.user){ const ad=Store.addresses;
          if(!ad.find(a=>a.addr===ship.addr)){ ad.push({name:info.name,phone:info.phone,addr:ship.addr,city:ship.city,pin:ship.pin,state:ship.state}); Store.addresses=ad; } }
        sessionStorage.setItem('horloge:justOrdered','1');
        Cart.clear();
        confirmOrder(order.id, order.email);
      },1400);
    });
  },

  /* ---------- ACCOUNT ---------- */
  async account(){
    const gate=$('#authGate'), dash=$('#acctDash');
    await Api.ready; // know whether the backend is present before wiring auth
    const params=new URLSearchParams(location.search);

    const show=()=>{
      const u=Store.user;
      gate.hidden=!!u; dash.hidden=!u;
      if(u){ $('#acctTitle').innerHTML=`Welcome, <em>${esc(u.name.split(' ')[0])}.</em>`; this._acctDash(u); }
    };
    const showForm=id=>{
      ['loginForm','regForm','forgotForm','resetForm'].forEach(f=>$('#'+f).hidden=f!==id);
      $('#tabLogin').classList.toggle('active',id==='loginForm');
      $('#tabReg').classList.toggle('active',id==='regForm');
    };
    // tabs
    const tabs={tabLogin:'loginForm',tabReg:'regForm'};
    Object.keys(tabs).forEach(t=>$('#'+t).addEventListener('click',()=>showForm(tabs[t])));
    $('#forgotLink').addEventListener('click',e=>{e.preventDefault();showForm('forgotForm');});
    $('#backLogin').addEventListener('click',e=>{e.preventDefault();showForm('loginForm');});

    // ---- email verification link (?verify=TOKEN) ----
    if (params.get('verify')) {
      if (Api.on) {
        try { const j=await Api.post('/auth/verify/confirm',{token:params.get('verify')});
          await Sync.pull().catch(()=>{}); // refresh session (verified flag) from DB
          if (!Store.user) Store.user={name:j.user.name,email:j.user.email,role:j.user.role,email_verified:true,viaBackend:true};
          toast('Email verified. Welcome to the maison.'); history.replaceState(null,'','account.html');
        } catch(e){ UI.say($('#loginMsg'),'This verification link is invalid or has expired.',false); }
      }
    }
    // ---- password reset link (?reset=TOKEN) ----
    if (params.get('reset')) {
      gate.hidden=false; dash.hidden=true; showForm('resetForm');
      $('#resetForm').dataset.token=params.get('reset');
      history.replaceState(null,'','account.html');
    }

    $('#loginForm').addEventListener('submit',async e=>{
      e.preventDefault(); if(!validateForm(e.target)) return;
      const email=$('#liEmail').value.trim(), pw=$('#liPw').value;
      if (Api.on) {
        try {
          const j=await Api.post('/auth/login',{email,password:pw});
          if (j.user.role==='admin') { toast('Signed in as administrator.'); location.href='admin.html'; return; }
          await Sync.pull();
          toast(`Welcome back, <b>${esc(j.user.name.split(' ')[0])}</b>.`); show();
        } catch(err){ UI.say($('#loginMsg'),err.message,false); }
        return;
      }
      const r=Auth.login(email,pw);
      if(r.err){ UI.say($('#loginMsg'),r.err,false); return; }
      if(r.admin){ location.href='admin.html'; return; }
      toast(`Welcome back, <b>${esc(Store.user.name.split(' ')[0])}</b>.`); show();
    });

    $('#regForm').addEventListener('submit',async e=>{
      e.preventDefault(); if(!validateForm(e.target)) return;
      const name=$('#rgName').value.trim(), email=$('#rgEmail').value.trim(), pw=$('#rgPw').value;
      const showOnboarding = () => {
        if (localStorage.getItem('horloge:onboarded')) return;
        const ov = document.createElement('div');
        ov.className = 'modal'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Welcome to HORLOGE');
        ov.innerHTML = `<div class="modal-card" style="grid-template-columns:1fr;max-width:520px;text-align:center;padding:48px 40px">
          <h2 style="font-family:var(--serif);font-size:32px;margin-bottom:12px">Welcome to the Maison</h2>
          <p style="color:var(--muted);margin-bottom:28px">Your account is ready. Here's how to begin your journey.</p>
          <div style="text-align:left;display:grid;gap:16px;margin-bottom:32px">
            <div><b style="color:var(--gold-2)">01 — Explore the Collection</b><br><span style="color:var(--muted);font-size:14px">Browse twelve references across six collections, each with a 3D viewer.</span></div>
            <div><b style="color:var(--gold-2)">02 — Curate Your Wishlist</b><br><span style="color:var(--muted);font-size:14px">Save pieces you're considering. We'll notify you when they're back in stock.</span></div>
            <div><b style="color:var(--gold-2)">03 — White-Glove Delivery</b><br><span style="color:var(--muted);font-size:14px">Complimentary insured delivery on orders above ₹5,00,000, anywhere in India.</span></div>
          </div>
          <div style="display:flex;gap:12px;justify-content:center">
            <button class="btn btn-gold" id="obStart">Begin Exploring</button>
            <button class="btn btn-ghost" id="obSkip">Skip</button>
          </div></div>`;
        document.body.appendChild(ov);
        const done = () => { localStorage.setItem('horloge:onboarded', '1'); ov.remove(); };
        ov.querySelector('#obStart').addEventListener('click', done);
        ov.querySelector('#obSkip').addEventListener('click', done);
        ov.addEventListener('click', ev => { if (ev.target === ov) done(); });
      };
      if (Api.on) {
        try {
          const j=await Api.post('/auth/register',{name,email,password:pw});
          await Sync.pull();
          toast(`Welcome to the maison, <b>${esc(j.user.name.split(' ')[0])}</b>.`);
          if (j.devVerificationUrl) UI.say($('#regMsg'),'Demo mode: verification link → '+j.devVerificationUrl,true);
          show(); showOnboarding();
        } catch(err){ UI.say($('#regMsg'),err.message,false); }
        return;
      }
      const r=Auth.register(name,email,pw);
      if(r.err){ UI.say($('#regMsg'),r.err,false); return; }
      toast(`Welcome to the maison, <b>${esc(Store.user.name.split(' ')[0])}</b>.`); show(); showOnboarding();
    });

    $('#forgotForm').addEventListener('submit',async e=>{
      e.preventDefault(); if(!validateForm(e.target)) return;
      const email=$('#fgEmail').value.trim();
      if (Api.on) {
        try {
          const j=await Api.post('/auth/password/request',{email});
          UI.say($('#fgMsg'), j.devResetUrl
            ? 'Demo mode: reset link → '+j.devResetUrl
            : 'If an account exists for this email, a reset link is on its way.', true);
        } catch(err){ UI.say($('#fgMsg'),err.message,false); }
        return;
      }
      const r=Auth.requestReset(email);
      if(r.err){ UI.say($('#fgMsg'),r.err,false); return; }
      UI.say($('#fgMsg'),`Reset token noted (demo): ${r.token} — in production this arrives by email.`,true);
    });

    $('#resetForm').addEventListener('submit',async e=>{
      e.preventDefault(); if(!validateForm(e.target)) return;
      if (!Api.on) { UI.say($('#rsMsg'),'Password reset needs the backend running.',false); return; }
      try {
        await Api.post('/auth/password/reset',{token:e.target.dataset.token,password:$('#rsPw').value});
        UI.say($('#rsMsg'),'Password updated. Please sign in.',true);
        setTimeout(()=>showForm('loginForm'),1200);
      } catch(err){ UI.say($('#rsMsg'),err.message,false); }
    });

    show();
  },
  _acctDash(u){
    $$('.acct-nav [data-ap]').forEach(b=>b.addEventListener('click',()=>{
      $$('.acct-nav [data-ap]').forEach(x=>x.classList.remove('active')); b.classList.add('active');
      $$('.acct-panel').forEach(p=>p.classList.remove('active'));
      $('#ap-'+b.dataset.ap).classList.add('active');
      if(b.dataset.ap==='notif') renderNotif();
    }));
    const renderNotif=async ()=>{
      const items=[];
      const mine=Store.orders.filter(o=>o.email===u.email).slice(0,5);
      mine.forEach(o=>items.push({t:`Order ${o.id} — ${o.status}`, d:new Date(o.date||o.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short'}), k:'order'}));
      if (Api.on) { try { const j = await Api.get('/account/notifications');
        (j.notifications||[]).forEach(n=>items.push({t:n.title+': '+n.body, d:new Date(n.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short'}), k:'alert'})); } catch {} }
      const notifies=DB.read('notify',[]);
      notifies.forEach(n=>{ const p=getProduct(n.pid); if(!p) return;
        const inStock=(p.stock||0)>0;
        items.push({t:`${p.name} — ${inStock?'back in stock':'still out of stock, we\'ll alert you'}`, d:'', k:'stock'}); });
      $('#acctNotif').innerHTML=items.length?items.map(i=>`
        <div class="order-card" style="display:flex;gap:14px;align-items:center">
          <div style="font-size:20px">${i.k==='order'?'◷':i.k==='alert'?'⚡':'◉'}</div>
          <div><b style="font-size:13.5px">${esc(i.t)}</b>${i.d?`<div style="font-size:12px;color:var(--faint)">${i.d}</div>`:''}</div>
        </div>`).join('')
        :'<div class="empty-state"><div class="big">◌</div><h3>No notifications.</h3><p>Order updates, price drops and back-in-stock alerts appear here.</p></div>';
    };
    /* My Collection + Care reminders */
    const renderCollection=()=>{
      const coll=DB.read('mycollection',[]); const box=$('#acctCollection'); if(!box) return;
      const opts=allProducts().map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
      box.innerHTML=`
        <div style="display:flex;gap:10px;margin-bottom:20px;flex-wrap:wrap">
          <select id="collAdd" style="flex:1;min-width:200px;background:#0e0e10;border:1px solid var(--line);border-radius:8px;color:var(--ivory);padding:11px 14px">${opts}</select>
          <input id="collDate" type="date" aria-label="Purchase date" style="background:#0e0e10;border:1px solid var(--line);border-radius:8px;color:var(--ivory);padding:11px 14px">
          <button class="btn btn-gold btn-sm" id="collAddBtn">Add to Collection</button>
        </div>
        <div class="p-grid" style="grid-template-columns:repeat(3,1fr)">
        ${coll.length?coll.map((c,i)=>{ const p=getProduct(c.id); if(!p) return '';
          const bought=c.date?new Date(c.date).toLocaleDateString('en-IN',{month:'short',year:'numeric'}):'';
          return `<article class="p-card"><div class="p-media" data-goto="product.html?id=${p.id}">
            <img src="${p.img}" alt="${esc(p.name)}" loading="lazy"></div>
            <div class="p-info"><div class="coll">${esc(p.name)}</div>
            <div style="font-size:12px;color:var(--muted)">${bought?'Acquired '+bought:''}</div>
            <button class="link-u" data-collrm="${i}" style="font-size:12px;margin-top:8px">Remove</button></div></article>`; }).join('')
        :'<div class="empty-state" style="grid-column:1/-1"><div class="big">⌚</div><h3>No watches yet.</h3><p>Add timepieces you own to track their care.</p></div>'}
        </div>`;
      $('#collAddBtn').addEventListener('click',()=>{
        const id=$('#collAdd').value, date=$('#collDate').value; if(!id) return;
        const cur=DB.read('mycollection',[]);
        if(cur.some(c=>c.id===id)){ toast('Already in your collection'); return; }
        cur.push({id,date}); DB.write('mycollection',cur);
        toast('Added to your collection'); renderCollection(); renderCare();
      });
      box.querySelectorAll('[data-collrm]').forEach(b=>b.addEventListener('click',()=>{
        const cur=DB.read('mycollection',[]); cur.splice(+b.dataset.collrm,1);
        DB.write('mycollection',cur); renderCollection(); renderCare();
      }));
      UI.bindCardEvents(box);
    };
    const renderCare=()=>{
      const coll=DB.read('mycollection',[]); const box=$('#acctCare'); if(!box) return;
      if(!coll.length){ box.innerHTML='<div class="empty-state"><div class="big">🔧</div><h3>Nothing to maintain.</h3><p>Add watches to My Collection to see service reminders.</p></div>'; return; }
      box.innerHTML=coll.map(c=>{ const p=getProduct(c.id); if(!p) return '';
        const bought=c.date?new Date(c.date):new Date();
        const nextService=new Date(bought); nextService.setFullYear(nextService.getFullYear()+5);
        const daysLeft=Math.ceil((nextService-new Date())/864e5);
        const status=daysLeft<0?`<span style="color:#e08a8a">Overdue by ${-daysLeft} days — book a service</span>`
          :daysLeft<180?`<span style="color:var(--gold-2)">Due in ${Math.round(daysLeft/30)} months</span>`
          :`<span style="color:var(--muted)">Next service: ${nextService.toLocaleDateString('en-IN',{month:'short',year:'numeric'})}</span>`;
        const isManual=/manual/i.test(p.specs.Movement||'');
        return `<div class="order-card" style="display:flex;gap:16px;align-items:center;margin-bottom:12px">
          <img src="${p.img}" alt="" style="width:56px;height:56px;object-fit:cover;border-radius:8px">
          <div style="flex:1"><b>${esc(p.name)}</b>
            <div style="font-size:12px;margin-top:4px">${status}</div>
            ${isManual?'<div style="font-size:12px;color:var(--muted)">Manual-wind: wind daily at the same time.</div>':''}
          </div>
          <a class="btn btn-ghost btn-sm" href="stores.html">Book Service</a>
        </div>`; }).join('')+
        `<p style="font-size:12px;color:var(--muted);margin-top:16px">Mechanical watches benefit from a full service every 5 years.</p>`;
    };
    renderCollection(); renderCare();
    $('#logoutBtn').addEventListener('click',async ()=>{
      if (Api.on) { try { await Api.post('/auth/logout'); } catch(e){} }
      else Auth.logout();
      Store.user=null; toast('Signed out.'); location.reload();
    });
    // email verification banner (backend accounts only)
    if (u.viaBackend && !u.email_verified) {
      $('#acctDash').insertAdjacentHTML('afterbegin',
        `<div class="notice" style="margin-bottom:22px"><b>Verify your email</b> — checkout unlocks once your address is confirmed.
         <button class="btn btn-ghost btn-sm" id="resendV" style="margin-left:12px">Resend link</button></div>`);
      $('#resendV').addEventListener('click',async ()=>{
        try { const j=await Api.post('/auth/verify/request');
          toast(j.already?'Already verified.':(j.devVerificationUrl?'Demo mode: verification link → '+j.devVerificationUrl:'Verification link sent.'));
        } catch(e){ toast(e.message); }
      });
    }
    // orders (+ tracking timeline)
    const TRACK_STEPS=['Confirmed','Preparing','Packed','Shipped','Out for Delivery','Delivered'];
    const PAY_LABEL={upi:'UPI',card:'Credit/Debit Card',emi:'Credit Card EMI (illustrative)',netbanking:'Net Banking',wallet:'Wallet',cod:'Cash on Delivery',razorpay:'Razorpay',stripe:'Stripe',concierge:'Concierge'};
    const trackHtml=(o)=>{
      if(o.status==='Cancelled') return `<p style="font-size:12.5px;color:var(--faint)">This order was cancelled. ${o.delivery==='express'?'Express delivery was refunded in full.':''}</p>`;
      if(o.status==='Refunded') return `<p style="font-size:12.5px;color:var(--faint)">This order was refunded in full. The amount returns to your original payment method within 5–7 business days.</p>`;
      const ix=TRACK_STEPS.indexOf(o.status);
      const cur=ix<0?0:ix;
      return `<div class="track">${TRACK_STEPS.map((s,i)=>{
        const cls=i<cur?'done':(i===cur?'done now':'');
        const note=i===0?`Order ${esc(o.id)} received`:
          i===1?'Atelier preparing your timepiece':
          i===2?'Sealed & insured for transit':
          i===3?(o.delivery==='express'?'Express priority courier':'Insured courier')+' · in transit':
          i===4?'Courier is nearby — signature required':'Delivered · signature captured';
        return `<div class="track-step ${cls}"><b>${s}</b><small>${note}</small></div>`; }).join('')}</div>
        <p style="font-size:11.5px;color:var(--faint)">Delivery: ${o.delivery==='express'?'Express priority (1–2 days)':'Insured courier (3–5 days)'} · ${esc(o.address||'')}</p>
        <p style="font-size:11.5px;color:var(--faint)">Paid via ${esc(PAY_LABEL[o.pay]||o.pay||'—')}${o.txn_id?` · Transaction <b style="color:var(--gold-2)">${esc(o.txn_id)}</b>`:''}</p>
        ${o.pay==='emi'&&o.emi_monthly?`<p style="font-size:11.5px;color:var(--faint)">Illustrative plan: ${o.emi_months} × ${inr(o.emi_monthly)} · total repayment ${inr(o.emi_total)} at 12% p.a.</p>`:''}
        ${o.tracking_id?`<p style="font-size:12.5px;color:var(--gold-2)">Tracking: <b>${esc(o.tracking_id)}</b>${o.courier?` · ${esc(o.courier)}`:''}</p>`:''}
        ${o.gift_wrap?`<p style="font-size:12.5px;color:var(--gold-2)">🎁 Signature gift wrapping${o.gift_msg?` — “${esc(o.gift_msg)}”`:''}</p>`:''}`;
    };
    const cancellable=o=>['Confirmed','Preparing'].includes(o.status);
    const returnable=o=>o.status==='Delivered';
    const mine=Store.orders.filter(o=>o.email===u.email);
    $('#acctOrders').innerHTML=mine.length?mine.map((o,oi)=>`
      <div class="order-card"><div class="order-head"><b>${esc(o.id)}</b><span>${new Date(o.date||o.created_at).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})}</span><span class="pill ${o.status==='Delivered'?'ok':(o.status==='Cancelled'||o.status==='Refunded')?'':'gold'}">${esc(o.status)}</span><b style="color:var(--gold-2)">${inr(o.grand)}</b></div>
      <div class="order-items">${o.items.map(i=>`${esc(i.name)} × ${i.qty}`).join('<br>')}</div>
      <div style="display:flex;gap:18px;margin-top:10px;flex-wrap:wrap">
        <button class="link-u" data-track="${oi}" style="font-size:12px">Track order →</button>
        ${cancellable(o)?`<button class="link-u danger" data-cancel="${esc(o.id)}" style="font-size:12px">Cancel order</button>`:''}
        ${returnable(o)?`<button class="link-u" data-return="${esc(o.id)}" style="font-size:12px">Request return</button>`:''}
        <button class="link-u" data-reorder="${esc(o.id)}" style="font-size:12px">Reorder</button>
        <a class="link-u" href="${Api.on ? `/api/account/orders/${encodeURIComponent(o.id)}/invoice` : `invoice.html?id=${encodeURIComponent(o.id)}`}" target="_blank" style="font-size:12px">Invoice</a>
      </div>
      <div id="track-${oi}" hidden style="margin-top:6px">${trackHtml(o)}</div></div>`).join('')
      :`<div class="empty-state"><div class="big">◌</div><h3>No orders yet.</h3><p>Your HORLOGE story starts with the first one.</p><a class="btn btn-ghost btn-sm" href="watches.html">Explore Watches</a></div>`;
    // returns list
    const renderReturns=async()=>{
      let rets=[];
      if(Api.on){ try{ const j=await Api.get('/account/returns'); rets=j.returns||[]; }catch(e){} }
      if(rets.length) $('#acctReturns').innerHTML=`<h3 style="font-family:var(--serif);font-size:22px;margin:30px 0 14px">Returns</h3>`+rets.map(r=>`
        <div class="order-card"><div class="order-head"><b>${esc(r.id)}</b><span>Order ${esc(r.order_id)}</span><span class="pill gold">${esc(r.status)}</span></div>
        <div class="order-items">${r.items.map(i=>`${esc(i.name)} × ${i.qty}`).join('<br>')}</div>
        <p style="font-size:12px;color:var(--faint);margin-top:8px">${esc(r.reason||'')}</p></div>`).join('');
    };
    renderReturns();
    $$('#acctOrders [data-track]').forEach(b=>b.addEventListener('click',()=>{
      const t=$('#track-'+b.dataset.track); const open=t.hidden;
      t.hidden=!open; b.textContent=open?'Hide tracking ↑':'Track order →';
    }));
    $$('#acctOrders [data-return]').forEach(b=>b.addEventListener('click',()=>{
      const o=mine.find(x=>x.id===b.dataset.return); if(!o) return;
      $('.modal')?.remove();
      document.body.insertAdjacentHTML('beforeend',`
      <div class="modal" id="retModal" role="dialog" aria-label="Request return">
        <div class="modal-card"><button class="modal-x" id="retX" aria-label="Close">×</button>
          <h3 style="font-family:var(--serif);font-size:24px;margin-bottom:6px">Request a return</h3>
          <p style="font-size:12.5px;color:var(--faint);margin-bottom:18px">Order ${esc(o.id)} · 14-day return window</p>
          <form id="retForm" novalidate>
            ${o.items.map((it,i)=>`<label style="display:flex;gap:10px;align-items:center;margin-bottom:10px;font-size:13.5px">
              <input type="checkbox" data-ret-item="${i}" checked>
              <span style="flex:1">${esc(it.name)} × ${it.qty}</span>
              <input type="number" data-ret-qty="${i}" value="${it.qty}" min="1" max="${it.qty}" style="width:60px">
            </label>`).join('')}
            <div class="field" style="margin-top:14px"><label>Reason</label>
              <textarea id="retReason" rows="3" placeholder="Why are you returning this?"></textarea></div>
            <button class="btn btn-gold btn-sm" type="submit">Submit return request</button>
          </form>
        </div></div>`);
      const m=$('#retModal'); requestAnimationFrame(()=>m.classList.add('open')); document.body.style.overflow='hidden';
      const close=()=>{m.classList.remove('open');document.body.style.overflow='';setTimeout(()=>m.remove(),300);};
      $('#retX').addEventListener('click',close);
      m.addEventListener('click',e=>{ if(e.target===m) close(); });
      m.addEventListener('keydown',e=>{ if(e.key==='Escape') close(); });
      $('#retX').focus();
      $('#retForm').addEventListener('submit',async e=>{
        e.preventDefault();
        const items=o.items.map((it,i)=>{
          const c=e.target.querySelector(`[data-ret-item="${i}"]`);
          const q=Number(e.target.querySelector(`[data-ret-qty="${i}"]`).value);
          return c&&c.checked?{id:it.id,qty:q}:null;
        }).filter(Boolean);
        if(!items.length){ toast('Select at least one item.'); return; }
        if(!Api.on){ toast('Returns need the backend connected.'); return; }
        try{
          const j=await Api.post('/account/returns',{order_id:o.id,items,reason:$('#retReason').value.trim()});
          close(); toast('Return '+j.return_id+' requested.'); renderReturns();
        }catch(err){ toast(err.message); }
      });
    }));
    $$('#acctOrders [data-reorder]').forEach(b=>b.addEventListener('click',()=>{
      const o=mine.find(x=>x.id===b.dataset.reorder); if(!o) return;
      let n=0;
      o.items.forEach(it=>{ const p=getProduct(it.id); if(p&&(p.stock||0)>0){ Cart.add(it.id,Math.min(it.qty,p.stock),it.variant||''); n++; } });
      toast(n?`Added ${n} item${n>1?'s':''} to your bag.`:'Those references are out of stock.');
      if(n) UI.openCart();
    }));
    $$('#acctOrders [data-cancel]').forEach(b=>b.addEventListener('click',async ()=>{
      if(!confirm('Cancel this order? Your payment will be refunded in full.')) return;
      const id=b.dataset.cancel;
      try{
        if(Api.on){ await Api.post(`/account/orders/${id}/cancel`); }
        else { const os=Store.orders; const o=os.find(x=>x.id===id);
          if(o&&cancellable(o)){ o.status='Cancelled';
            const ov=Store.productOverrides;
            o.items.forEach(it=>{ const p=getProduct(it.id); ov[it.id]={...(ov[it.id]||{}), stock:(p?p.stock:0)+it.qty}; });
            Store.productOverrides=ov; Store.orders=os; } }
        toast('Order cancelled — refund initiated.');
        const sj=Api.on?await Api.get('/account/state').catch(()=>null):null;
        if(sj){ Sync.quiet=true; try{ DB.write('orders',sj.orders); }finally{ Sync.quiet=false; } }
        Pages.account();
      }catch(e){ toast(e.message); }
    }));
    // profile
    const created=(Store.users.find(x=>x.email===u.email)||{}).created;
    $('#acctProfile').innerHTML=`<div class="panel-box"><h4>Profile</h4>
      <form id="profForm" novalidate><div class="field"><label>Full name</label><input id="pfName" data-req="text" value="${esc(u.name)}"><div class="err-msg">Required.</div></div>
      <div class="field"><label>Email</label><input value="${esc(u.email)}" disabled style="opacity:.6"></div>
      <p style="font-size:12px;color:var(--faint);margin-bottom:18px">Client since ${created?new Date(created).toLocaleDateString('en-IN',{month:'long',year:'numeric'}):'recently'}</p>
      <button class="btn btn-gold btn-sm" type="submit">Save Changes</button></form></div>`;
    $('#profForm').addEventListener('submit',async e=>{e.preventDefault();if(!validateForm(e.target))return;
      const name=$('#pfName').value.trim();
      if (Api.on) {
        try { const j=await Api.put('/account/profile',{name}); Store.user={...u,name:j.user.name}; toast('Profile updated.'); }
        catch(err){ toast(err.message); }
        return;
      }
      const users=Store.users;const rec=users.find(x=>x.email===u.email);if(rec){rec.name=name;Store.users=users;}
      Store.user={...u,name};toast('Profile updated.');});
    // addresses
    const renderAddr=()=>{
      const ad=Store.addresses;
      $('#acctAddr').innerHTML=(ad.length?ad.map((a,i)=>`<div class="addr-card"><div><b>${esc(a.name)}</b><p>${esc(a.addr)}, ${esc(a.city)} ${esc(a.pin)}, ${esc(a.state)}<br>${esc(a.phone)}</p></div><button class="icon-action danger" data-adel="${a.id||i}">Remove</button></div>`).join(''):'<p style="color:var(--faint)">No saved addresses yet.</p>')
      +`<div class="panel-box" style="margin-top:20px"><h4>Add Address</h4><form id="addrForm" novalidate>
        <div class="form-row"><div class="field"><label>Name</label><input id="adN" data-req="text"><div class="err-msg">Required.</div></div>
        <div class="field"><label>Phone</label><input id="adP" data-req="phone"><div class="err-msg">Invalid phone.</div></div></div>
        <div class="field"><label>Street address</label><input id="adA" data-req="text"><div class="err-msg">Required.</div></div>
        <div class="form-row"><div class="field"><label>City</label><input id="adC" data-req="text"><div class="err-msg">Required.</div></div>
        <div class="field"><label>PIN</label><input id="adZ" data-req="pin" maxlength="6"><div class="err-msg">6-digit PIN.</div></div></div>
        <div class="field"><label>State</label><input id="adS" data-req="text"><div class="err-msg">Required.</div></div>
        <button class="btn btn-gold btn-sm" type="submit">Save Address</button></form></div>`;
      $$('#acctAddr [data-adel]').forEach(b=>b.addEventListener('click',async ()=>{
        const key=b.dataset.adel;
        if (Api.on) { try { await Api.del('/account/addresses/'+encodeURIComponent(key)); const j=await Api.get('/account/addresses'); Store.addresses=j.addresses; } catch(e){ toast(e.message); return; } }
        else { const a2=Store.addresses; a2.splice(Number(key),1); Store.addresses=a2; }
        renderAddr();
      }));
      $('#addrForm').addEventListener('submit',async e=>{e.preventDefault();if(!validateForm(e.target))return;
        const rec={name:$('#adN').value.trim(),phone:$('#adP').value.trim(),addr:$('#adA').value.trim(),city:$('#adC').value.trim(),pin:$('#adZ').value.trim(),state:$('#adS').value.trim()};
        if (Api.on) {
          try { await Api.post('/account/addresses',rec); const j=await Api.get('/account/addresses'); Store.addresses=j.addresses; toast('Address saved.'); }
          catch(err){ toast(err.message); return; }
        } else { const a2=Store.addresses; a2.push(rec); Store.addresses=a2; toast('Address saved.'); }
        renderAddr();});
    };
    renderAddr();
    // wishlist
    const w=Store.wishlist.map(getProduct).filter(Boolean);
    $('#acctWish').innerHTML=w.map((p,i)=>UI.productCard(p,i)).join('')||'<p style="color:var(--faint)">Your wishlist is empty.</p>';
    UI.bindCardEvents($('#acctWish')); UI.syncHearts();
    // settings
    const backendMode = Api.on && u.viaBackend;
    $('#acctSettings').innerHTML=`<div class="panel-box"><h4>Change Password</h4>
      <form id="pwForm" novalidate><div class="field"><label>Current password</label><input id="pwC" type="password" data-req="min6" autocomplete="current-password"><div class="err-msg">Minimum 6 characters.</div></div>
      <div class="field"><label>New password</label><input id="pwN" type="password" data-req="min8" autocomplete="new-password"><div class="err-msg">Minimum 8 characters.</div></div>
      <button class="btn btn-gold btn-sm" type="submit">Update Password</button></form></div>
      <div class="panel-box"><h4>Data</h4><p style="color:var(--muted);font-size:13px;margin-bottom:18px">${backendMode?'Your account data is stored securely on our server and syncs across your devices.':'This demonstration stores your data locally in this browser. Clearing it signs you out everywhere on this device.'}</p>
      <button class="icon-action danger" id="wipeBtn">Erase local data</button></div>
      <div class="panel-box" style="border-color:#7a2e2e"><h4 style="color:#e08a8a">Delete Account</h4>
      <p style="color:var(--muted);font-size:13px;margin-bottom:18px">Permanently delete your account and personal data. Orders are kept as anonymized records for legal purposes. This cannot be undone.</p>
      <button class="icon-action danger" id="delAcctBtn">Delete my account</button></div>`;
    $('#pwForm').addEventListener('submit',async e=>{e.preventDefault();if(!validateForm(e.target))return;
      if (backendMode) {
        try { await Api.post('/auth/password/change',{currentPassword:$('#pwC').value,newPassword:$('#pwN').value});
          e.target.reset(); toast('Password updated.');
        } catch(err){ toast(err.message); }
        return;
      }
      const users=Store.users;const rec=users.find(x=>x.email===u.email);
      if(!rec||rec.pw!==hashPw($('#pwC').value)){toast('Current password is incorrect.');return;}
      rec.pw=hashPw($('#pwN').value);Store.users=users;e.target.reset();toast('Password updated.');});
    $('#wipeBtn').addEventListener('click',()=>{ if(confirm('Erase all local HORLOGE data on this device?')){ Object.keys(localStorage).filter(k=>k.startsWith('horloge:')).forEach(k=>localStorage.removeItem(k)); location.reload(); } });
    $('#delAcctBtn').addEventListener('click', async ()=>{
      if (!backendMode) { toast('Account deletion is available when connected to the server.'); return; }
      const pw = prompt('This permanently deletes your account and personal data.\n\nEnter your password to confirm:');
      if (!pw) return;
      if (!confirm('Are you absolutely sure? This cannot be undone.')) return;
      try {
        await Api.del('/account', { password: pw });
        Object.keys(localStorage).filter(k=>k.startsWith('horloge:')).forEach(k=>localStorage.removeItem(k));
        location.href = 'index.html';
      } catch(err){ toast(err.message); }
    });
  },

  /* ---------- CONTACT ---------- */
  contact(){
    $('#contactForm').addEventListener('submit',async e=>{
      e.preventDefault();
      if(!validateForm(e.target)) return;
      const rec={name:$('#cName').value.trim(),email:$('#cEmail').value.trim(),topic:$('#cTopic').value,message:$('#cMsg').value.trim()};
      try {
        if (Api.on) await Api.post('/shop/contact',rec);
        else { const box=DB.read('messages',[]); box.push({...rec,msg:rec.message,date:new Date().toISOString()}); DB.write('messages',box); }
        UI.say($('#cMsgOut'),'Thank you — your message is with our concierge. Expect a reply within 24 hours.',true);
        e.target.reset(); toast('Message sent to the <b>concierge</b>.');
      } catch(err){ UI.say($('#cMsgOut'),err.message,false); }
    });
  },

  /* ---------- FAQ ---------- */
  faq(){
    $('#faqList').innerHTML=FAQS.map(f=>`
      <div class="acc-item"><button class="acc-head">${esc(f.q)} <span class="pm">+</span></button><div class="acc-body"><div class="in">${esc(f.a)}</div></div></div>`).join('');
    UI.accordions();
  },

  /* ---------- ADMIN ---------- */
  async admin(){
    const gate=$('#adminGate'), app=$('#adminApp');
    await Api.ready;
    const enter=async ()=>{
      let isAdmin=false;
      if (Api.on) {
        try {
          const j=await Api.get('/auth/me'); Api.user=j.user;
          isAdmin=!!(j.user && j.user.role==='admin');
          if (isAdmin) {
            await Sync.pullAdmin().catch(()=>{});
            Store.user={name:j.user.name,email:j.user.email,role:'admin',viaBackend:true};
          }
        } catch(e){}
      } else {
        const u=Store.user; isAdmin=!!(u&&u.role==='admin');
      }
      gate.hidden=isAdmin; app.hidden=!isAdmin;
      if(isAdmin) this._adminApp();
    };
    $('#adminLoginForm').addEventListener('submit',async e=>{
      e.preventDefault(); if(!validateForm(e.target)) return;
      const email=$('#adEmail').value.trim(), pw=$('#adPw').value;
      if (Api.on) {
        try {
          const j=await Api.post('/auth/login',{email,password:pw});
          if (!['admin','manager'].includes(j.user.role)) {
            try { await Api.post('/auth/logout'); } catch(x){}
            UI.say($('#adMsg'),'This area requires a staff account.',false); return;
          }
          enter();
        } catch(err){ UI.say($('#adMsg'),err.message,false); }
        return;
      }
      const r=Auth.login(email,pw);
      if(r.err||!r.admin){ UI.say($('#adMsg'),r.err||'This area requires an administrator account.',false); return; }
      enter();
    });
    enter();
  },
  async _adminApp(){
    // RBAC: managers don't see Settings (backend enforces it too)
    let role='admin';
    if(Api.on){ try{ const me=await Api.get('/auth/me'); role=me.user?.role||'admin'; Api.user=me.user; }catch(e){} }
    if(role!=='admin'){ document.querySelector('.admin-nav [data-av="settings"]')?.remove(); }
    const show=v=>{
      $$('.admin-nav [data-av]').forEach(b=>b.classList.toggle('active',b.dataset.av===v));
      ['dash','products','inventory','orders','customers','coupons','reviews','payments','reports','returns','audit','settings'].forEach(k=>$('#av-'+k).hidden=k!==v);
      if(v==='dash') this._adDash();
      if(v==='products') this._adProducts();
      if(v==='inventory') this._adInventory();
      if(v==='orders') this._adOrders();
      if(v==='customers') this._adCustomers();
      if(v==='coupons') this._adCoupons();
      if(v==='reviews') this._adReviews();
      if(v==='payments') this._adPayments();
      if(v==='reports') this._adReports();
      if(v==='returns') this._adReturns();
      if(v==='audit') this._adAudit();
      if(v==='settings') this._adSettings();
    };
    $$('.admin-nav [data-av]').forEach(b=>b.addEventListener('click',()=>show(b.dataset.av)));
    $('#adminOut').addEventListener('click',async ()=>{
      if (Api.on) { try { await Api.post('/auth/logout'); } catch(e){} Api.user=null; }
      else Auth.logout();
      Store.user=null; location.reload();
    });
    show('dash'); this._adBadges();
  },
  /* nav badges: pending reviews + low stock (refreshed on each tab switch) */
  async _adBadges(){
    let pend=0, low=0;
    if(Api.on){
      try{ const j=await Api.get('/admin/reviews'); pend=(j.reviews||[]).filter(r=>r.status==='pending').length; }catch(e){}
      try{ const j=await Api.get('/admin/stats'); low=(j.lowStock||[]).length; }catch(e){}
    } else {
      pend=DB.read('reviews',[]).filter(r=>r.status==='pending').length;
      low=allProducts().filter(p=>p.stock<=5).length;
    }
    const set=(k,n)=>{ const b=$(`.admin-nav [data-av="${k}"]`); if(!b) return;
      b.querySelector('.nav-badge')?.remove();
      if(n>0) b.insertAdjacentHTML('beforeend',`<span class="nav-badge">${n}</span>`); };
    set('reviews',pend); set('inventory',low);
    if(Api.on){ try{ const j=await Api.get('/admin/returns'); set('returns',(j.returns||[]).filter(r=>r.status==='Requested').length); }catch(e){} }
    // refresh badges whenever the admin switches tabs
    $$('.admin-nav [data-av]').forEach(b=>{ if(b._bdg) return; b._bdg=1;
      b.addEventListener('click',()=>setTimeout(()=>this._adBadges(),400)); });
  },
  _adDash(){
    const orders=Store.orders, users=Store.users;
    const rev=orders.filter(o=>o.status!=='Cancelled').reduce((s,o)=>s+o.grand,0);
    const low=allProducts().filter(p=>p.stock<=5);
    // revenue by collection
    const byColl={};
    orders.filter(o=>o.status!=='Cancelled').forEach(o=>o.items.forEach(i=>{ const p=getProduct(i.id); const c=p?collName(p.coll):'—'; byColl[c]=(byColl[c]||0)+i.price*i.qty; }));
    const entries=Object.entries(byColl).sort((a,b)=>b[1]-a[1]).slice(0,6);
    const max=entries.length?entries[0][1]:1;
    $('#av-dash').innerHTML=`
      <h2>Dashboard</h2><p class="admin-sub">Maison overview · ${new Date().toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'})}</p>
      <div class="stat-grid">
        <div class="stat-card"><div class="k">Total Revenue</div><div class="v">${inr(rev)}</div><div class="d">${orders.length} orders</div></div>
        <div class="stat-card"><div class="k">Orders</div><div class="v">${orders.length}</div><div class="d">${orders.filter(o=>o.status==='Confirmed').length} awaiting fulfilment</div></div>
        <div class="stat-card"><div class="k">Customers</div><div class="v">${users.length}</div><div class="d">registered accounts</div></div>
        <div class="stat-card"><div class="k">Avg. Order</div><div class="v">${orders.length?inr(Math.round(rev/orders.length)):'₹0'}</div><div class="d">per confirmed order</div></div>
      </div>
      <div class="panel-box"><h4>Revenue by Collection</h4>
        ${entries.length?`<div class="bar-chart">${entries.map(([c,v])=>`<div class="bar"><span class="fill" style="height:${Math.max(4,v/max*100)}%"></span><span class="bl">${esc(c.replace('The ','').replace(' Collection',''))}</span></div>`).join('')}</div>`
        :'<p style="color:var(--faint)">No sales yet — revenue appears here once orders arrive.</p>'}
      </div>
      <div class="panel-box"><h4>Low Stock — needs attention</h4>
        ${low.length?`<table class="data-table"><tbody>${low.map(p=>`<tr><td><img src="${p.img}" alt=""></td><td>${esc(p.name)}</td><td style="color:var(--gold-2)">${p.stock} left</td></tr>`).join('')}</tbody></table>`:'<p style="color:var(--faint)">All references healthy.</p>'}
      </div>`;
  },
  _adProducts(){
    const el=$('#av-products');
    const render=()=>{
      el.innerHTML=`<h2>Products</h2><p class="admin-sub">${allProducts().length} references</p>
      <div style="margin-bottom:24px"><button class="btn btn-gold btn-sm" id="pAdd">+ Add Product</button></div>
      <div id="pFormWrap"></div>
      <div class="panel-box" style="padding:0;overflow:auto"><table class="data-table"><thead><tr><th></th><th>Name / Brand</th><th>Collection</th><th>Price</th><th>SKU / Stock</th><th>Flags</th><th></th></tr></thead><tbody>
      ${allProducts().map(p=>`<tr><td><img src="${esc(p.img||'')}" alt=""></td><td><b>${esc(p.name)}</b><br><span style="color:var(--faint);font-size:11px">${esc(p.brand||'HORLOGE')} · ${esc(p.id)}</span></td><td>${esc(collName(p.coll))}</td><td style="color:var(--gold-2)">${inr(p.price)}${p.mrp>p.price?`<br><small style="color:var(--faint)">MRP ${inr(p.mrp)}</small>`:''}</td><td>${esc(p.sku||'—')}<br>${p.stock} in stock</td><td>${p.featured?'<span class="pill gold">Featured</span> ':''}${p.newArrival?'<span class="pill">New</span>':''}</td>
      <td style="white-space:nowrap"><button class="icon-action" data-pedit="${p.id}">Edit</button><button class="icon-action danger" data-pdel="${p.id}">Delete</button></td></tr>`).join('')}
      </tbody></table></div>`;
      $('#pAdd').addEventListener('click',()=>this._adProductForm(el,null,render));
      $$('[data-pedit]',el).forEach(b=>b.addEventListener('click',()=>this._adProductForm(el,getProduct(b.dataset.pedit),render)));
      $$('[data-pdel]',el).forEach(b=>b.addEventListener('click',async ()=>{
        if(!confirm(`Archive ${b.dataset.pdel}? It will disappear from the boutique.`)) return;
        const id=b.dataset.pdel;
        if (Api.on) {
          try { await Api.del('/admin/products/'+encodeURIComponent(id)); await Sync.pullAdmin(); }
          catch(e){ toast(e.message); return; }
        } else { const ov=Store.productOverrides; ov[id]={...(ov[id]||{}),archived:true}; Store.productOverrides=ov; }
        render();
      }));
    };
    render();
  },
  _adProductForm(el,p,render){
    const w=$('#pFormWrap');
    const isNew=!p; p=p||{name:'',brand:'HORLOGE',coll:'heritage',price:100000,mrp:0,stock:5,badge:'',tag:'',desc:'',img:'',imageGallery:[],sizes:[]};
    const dials=(p.variants&&p.variants.dials||[{n:'Noir',c:'#141416'}]).map(d=>({...d}));
    const straps=(p.variants&&p.variants.straps||[{n:'Black leather',c:'#1b1b1e'}]).map(s=>({...s}));
    w.innerHTML=`<div class="panel-box"><h4>${isNew?'Add Product':'Edit — '+esc(p.name)}</h4>
      <form id="pForm" novalidate><div class="form-row">
      <div class="field"><label>Name</label><input id="pf_name" data-req="text" value="${esc(p.name)}"><div class="err-msg">Required.</div></div>
      <div class="field"><label>Collection</label><select id="pf_coll">${COLLECTIONS.map(c=>`<option value="${c.id}"${c.id===p.coll?' selected':''}>${esc(c.name)}</option>`).join('')}</select></div></div>
      <div class="form-row"><div class="field"><label>Brand</label><input id="pf_brand" value="${esc(p.brand||'HORLOGE')}" placeholder="Rolex, Casio, Titan, Fossil…"></div>
      <div class="field"><label>SKU</label><input id="pf_sku"${isNew?' data-req="text"':''} value="${esc(p.sku||'')}" placeholder="e.g. HR-CHR-001"><div class="err-msg">Required for new watches.</div></div></div>
      <div class="form-row">
      <div class="field"><label>Selling / discounted price (INR)</label><input id="pf_price" data-req="text" inputmode="numeric" value="${p.price}"><div class="err-msg">Required.</div></div>
      <div class="field"><label>List price / MRP (0 = none)</label><input id="pf_mrp" inputmode="numeric" value="${p.mrp||0}"></div></div>
      <div class="form-row">
      <div class="field"><label>Stock</label><input id="pf_stock" data-req="text" inputmode="numeric" value="${p.stock}"><div class="err-msg">Required.</div></div>
      <div class="field"><label>Badge</label><input id="pf_badge" value="${esc(p.badge||'')}"></div></div>
      <div class="form-row"><div class="field"><label>Gender</label><select id="pf_gender"><option value="">Choose…</option>${['Men','Women','Unisex'].map(x=>`<option${p.gender===x?' selected':''}>${x}</option>`).join('')}</select></div>
      <div class="field"><label>Watch type</label><select id="pf_type"><option value="">Choose…</option>${['Analog','Digital','Smartwatch','Chronograph'].map(x=>`<option${p.watchType===x?' selected':''}>${x}</option>`).join('')}</select></div></div>
      <div class="form-row"><div class="field"><label>Movement</label><select id="pf_movement"><option value="">Choose…</option>${['Quartz','Automatic','Mechanical'].map(x=>`<option${p.movementType===x?' selected':''}>${x}</option>`).join('')}</select></div>
      <div class="field"><label>Strap material</label><select id="pf_material"><option value="">Choose…</option>${['Leather','Stainless Steel','Silicone'].map(x=>`<option${p.strapMaterial===x?' selected':''}>${x}</option>`).join('')}</select></div></div>
      <div class="form-row"><div class="field"><label>Dial shape</label><input id="pf_shape" value="${esc(p.dialShape||'')}" placeholder="Round, square…"></div>
      <div class="field"><label>Water resistance</label><input id="pf_water" value="${esc(p.waterResistance||'')}" placeholder="e.g. 100 m / 10 ATM"></div></div>
      <div class="form-row"><div class="field"><label>Dial color</label><input id="pf_dialcolor" value="${esc(p.dialColor||'')}" placeholder="Midnight blue"></div>
      <div class="field"><label>Strap color</label><input id="pf_strapcolor" value="${esc(p.strapColor||'')}" placeholder="Black"></div></div>
      <div class="field"><label>Tagline</label><input id="pf_tag" value="${esc(p.tag||'')}"></div>
      <div class="field"><label>Description</label><textarea id="pf_desc" style="min-height:80px">${esc(p.desc||'')}</textarea></div>
      <div class="field"><label>Product image</label>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <img id="pf_preview" src="${esc(p.img||'')}" alt="" style="width:64px;height:64px;object-fit:cover;border-radius:6px;${p.img?'':'display:none'}">
          <input type="file" id="pf_file" accept="image/jpeg,image/png,image/webp,image/gif" style="font-size:12px">
          <input id="pf_img" placeholder="…or paste an image URL" value="${esc(p.img||'')}" style="flex:1;min-width:200px">
        </div>
        <div class="form-msg" id="pf_upmsg" style="margin-top:6px"></div>
      </div>
      <div class="field"><label>Gallery image URLs (one per line, up to 12)</label><textarea id="pf_gallery" placeholder="https://images.unsplash.com/…">${esc((p.imageGallery||[]).join('\n'))}</textarea></div>
      <div class="field"><label>Available sizes (comma separated)</label><input id="pf_sizes" value="${esc((p.sizes||[]).join(', '))}" placeholder="36 mm, 40 mm, 42 mm"></div>
      <div class="form-row"><label><input type="checkbox" id="pf_featured"${p.featured?' checked':''}> Featured product</label>
      <label><input type="checkbox" id="pf_new"${p.newArrival?' checked':''}> New arrival</label></div>
      <div class="form-row">
        <div class="field"><label>Dial variants (name + colour)</label><div id="pf_dials"></div>
          <button type="button" class="btn btn-ghost btn-sm" id="pf_addDial" style="margin-top:8px">+ Add dial</button></div>
        <div class="field"><label>Strap variants</label><div id="pf_straps"></div>
          <button type="button" class="btn btn-ghost btn-sm" id="pf_addStrap" style="margin-top:8px">+ Add strap</button></div>
      </div>
      <div style="display:flex;gap:12px;margin-top:8px"><button class="btn btn-gold btn-sm" type="submit">Save</button><button class="btn btn-ghost btn-sm" type="button" id="pfCancel">Cancel</button></div>
      </form></div>`;
    // variant editors
    const vRow=(v,i,kind)=>`<div class="vrow" data-kind="${kind}" data-i="${i}">
      <input value="${esc(v.n)}" data-vn placeholder="Name" aria-label="Variant name">
      <input type="color" value="${/^#[0-9a-f]{6}$/i.test(v.c)?v.c:'#141416'}" data-vc aria-label="Variant colour">
      <button type="button" data-vdel aria-label="Remove">×</button></div>`;
    const drawV=()=>{
      $('#pf_dials').innerHTML=dials.map((d,i)=>vRow(d,i,'d')).join('');
      $('#pf_straps').innerHTML=straps.map((s,i)=>vRow(s,i,'s')).join('');
      $$('#pFormWrap [data-vdel]').forEach(b=>b.addEventListener('click',()=>{
        const r=b.closest('.vrow'); const arr=r.dataset.kind==='d'?dials:straps;
        arr.splice(Number(r.dataset.i),1); drawV();
      }));
      $$('#pFormWrap [data-vn]').forEach(inp=>inp.addEventListener('input',()=>{
        const r=inp.closest('.vrow'); (r.dataset.kind==='d'?dials:straps)[Number(r.dataset.i)].n=inp.value;
      }));
      $$('#pFormWrap [data-vc]').forEach(inp=>inp.addEventListener('input',()=>{
        const r=inp.closest('.vrow'); (r.dataset.kind==='d'?dials:straps)[Number(r.dataset.i)].c=inp.value;
      }));
    };
    drawV();
    $('#pf_addDial').addEventListener('click',()=>{ dials.push({n:'New dial',c:'#141416'}); drawV(); });
    $('#pf_addStrap').addEventListener('click',()=>{ straps.push({n:'New strap',c:'#1b1b1e'}); drawV(); });
    // image upload
    $('#pf_file').addEventListener('change',async e=>{
      const f=e.target.files[0]; if(!f) return;
      const msg=$('#pf_upmsg'); msg.textContent='Uploading…';
      try{
        let url='';
        if(Api.on){
          const fd=new FormData(); fd.append('image',f);
          const r=await fetch('/api/admin/upload',{method:'POST',body:fd,credentials:'same-origin'});
          const j=await r.json(); if(!j.ok) throw new Error(j.error);
          url=j.url;
        } else {
          // demo mode: store as data URL (local only)
          url=await new Promise((res,rej)=>{ const fr=new FileReader();
            fr.onload=()=>res(fr.result); fr.onerror=rej; fr.readAsDataURL(f); });
        }
        $('#pf_img').value=url;
        const pv=$('#pf_preview'); pv.src=url; pv.style.display='';
        msg.textContent='Image ready.';
      }catch(err){ msg.textContent='Upload failed: '+err.message; }
    });
    $('#pf_img').addEventListener('input',e=>{ const pv=$('#pf_preview');
      pv.src=e.target.value; pv.style.display=e.target.value?'':'none'; });
    $('#pfCancel').addEventListener('click',()=>w.innerHTML='');
    $('#pForm').addEventListener('submit',async e=>{
      e.preventDefault(); if(!validateForm(e.target)) return;
      const data={name:$('#pf_name').value.trim(),coll:$('#pf_coll').value,price:Number($('#pf_price').value)||0,mrp:Number($('#pf_mrp').value)||0,
        stock:Number($('#pf_stock').value)||0,badge:$('#pf_badge').value.trim(),tag:$('#pf_tag').value.trim(),desc:$('#pf_desc').value.trim(),
        brand:$('#pf_brand').value.trim(),sku:$('#pf_sku').value.trim(),gender:$('#pf_gender').value,watchType:$('#pf_type').value,
        movementType:$('#pf_movement').value,strapMaterial:$('#pf_material').value,dialShape:$('#pf_shape').value.trim(),
        waterResistance:$('#pf_water').value.trim(),dialColor:$('#pf_dialcolor').value.trim(),strapColor:$('#pf_strapcolor').value.trim(),
        imageGallery:$('#pf_gallery').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(0,12),
        sizes:$('#pf_sizes').value.split(',').map(x=>x.trim()).filter(Boolean).slice(0,30),featured:$('#pf_featured').checked,newArrival:$('#pf_new').checked,
        img:$('#pf_img').value.trim()||p.img,
        variants:{dials:dials.filter(d=>d.n.trim()).map(d=>({n:d.n.trim(),c:d.c})),straps:straps.filter(s=>s.n.trim()).map(s=>({n:s.n.trim(),c:s.c}))}};
      if (Api.on) {
        try {
          const id=isNew?'custom-'+Date.now().toString(36):p.id;
          const payload=isNew
            ? {...data,img2:data.img,rating:4.5,
               specs:{Movement:data.movementType||'Automatic',Case:'316L stainless steel',Warranty:'5 years, international',
                 'Water resistance':data.waterResistance||'', 'Dial shape':data.dialShape||'', 'Strap material':data.strapMaterial||''},
               cfg:{case:0xd7d9de,dial:0x141416,strap:0x1b1b1e,hands:'steel',chrono:false}}
            : {...data,specs:{...(p.specs||{}),Movement:data.movementType||p.specs?.Movement||'',
                'Water resistance':data.waterResistance||'', 'Dial shape':data.dialShape||'', 'Strap material':data.strapMaterial||''}};
          await Api.put('/admin/products/'+encodeURIComponent(id),payload);
          await Sync.pullAdmin(); toast('Product saved.'); render();
        } catch(err){ toast(err.message); }
        return;
      }
      const ov=Store.productOverrides;
      if(isNew){ const id='custom-'+Date.now().toString(36);
        ov[id]={...data,id,img2:data.img,specs:{Movement:data.movementType||'Automatic',Case:'316L stainless steel',Warranty:'5 years, international',
          'Water resistance':data.waterResistance||'', 'Dial shape':data.dialShape||'', 'Strap material':data.strapMaterial||''},cfg:{case:0xd7d9de,dial:0x141416,strap:0x1b1b1e,hands:'steel',chrono:false},stock:data.stock,rating:4.5};
      } else { ov[p.id]={...(ov[p.id]||{}),...data}; }
      Store.productOverrides=ov; toast('Product saved.'); render();
    });
    if(w.scrollIntoView) w.scrollIntoView({behavior:'smooth',block:'center'});
  },
  _adOrders(){
    const el=$('#av-orders');
    const render=(q='')=>{
      let orders=Store.orders;
      if(q){ const l=q.toLowerCase(); orders=orders.filter(o=>(o.id+' '+(o.name||'')+' '+(o.email||'')).toLowerCase().includes(l)); }
      el.innerHTML=`<h2>Orders</h2><p class="admin-sub">${orders.length} orders</p>
      <div style="margin-bottom:16px"><input class="input-dark" id="ordSearch" placeholder="Search by order ID, name or email…" value="${esc(q)}" style="max-width:340px"></div>
      ${orders.length?`<div class="panel-box" style="padding:0;overflow:auto"><table class="data-table"><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th><th>Tracking</th><th></th></tr></thead><tbody>
      ${orders.map(o=>`<tr><td><b>${esc(o.id)}</b><br><span style="color:var(--faint);font-size:11px">${new Date(o.date).toLocaleDateString('en-IN')}</span></td>
      <td>${esc(o.name)}<br><span style="color:var(--faint);font-size:11px">${esc(o.email)}</span></td>
      <td style="font-size:12px">${o.items.map(i=>`${esc(i.name)} ×${i.qty}`).join('<br>')}${o.gift_wrap?'<br><span style="color:var(--gold-2)">🎁 gift wrap</span>':''}</td>
      <td style="color:var(--gold-2)">${inr(o.grand)}</td>
      <td><select class="select-dark" data-ostatus="${o.id}">${['Confirmed','Preparing','Packed','Shipped','Out for Delivery','Delivered','Cancelled','Refunded'].map(s=>`<option${s===o.status?' selected':''}>${s}</option>`).join('')}</select></td>
      <td>${Api.on?`<div style="display:flex;gap:4px"><input class="input-dark" style="width:110px;font-size:11px;padding:6px 8px" placeholder="Tracking ID" value="${esc(o.tracking_id||'')}" data-trk="${o.id}"><input class="input-dark" style="width:80px;font-size:11px;padding:6px 8px" placeholder="Courier" value="${esc(o.courier||'')}" data-cour="${o.id}"><button class="btn btn-ghost btn-sm" data-trksave="${o.id}" style="padding:6px 10px">✓</button></div>`:'<span style="color:var(--faint);font-size:11px">backend only</span>'}</td>
      <td><a class="link-u" href="${Api.on ? `/api/account/orders/${encodeURIComponent(o.id)}/invoice` : `invoice.html?id=${encodeURIComponent(o.id)}`}" target="_blank" style="font-size:11px">Invoice</a></td></tr>`).join('')}
      </tbody></table></div>`:'<div class="empty-state"><div class="big">◌</div><h3>No orders yet.</h3><p>Orders placed through checkout appear here.</p></div>'}`;
      $('#ordSearch')?.addEventListener('input',e=>{
        const v=e.target.value, pos=e.target.selectionStart;
        render(v);
        const inp=$('#ordSearch'); inp.focus(); inp.setSelectionRange(pos,pos);
      });
      $$('[data-ostatus]',el).forEach(s=>s.addEventListener('change',async ()=>{
        const id=s.dataset.ostatus, st=s.value;
        if (Api.on) {
          try { await Api.put('/admin/orders/'+encodeURIComponent(id)+'/status',{status:st});
            const j=await Api.get('/admin/orders');
            Sync.quiet=true; try{ DB.write('orders',j.orders); }finally{ Sync.quiet=false; }
          } catch(e){ toast(e.message); return; }
        } else { const os=Store.orders; const o=os.find(x=>x.id===id); if(o){o.status=st;Store.orders=os;} }
        toast(`Order <b>${id}</b> → ${st}.`);
      }));
      $$('[data-trksave]',el).forEach(b=>b.addEventListener('click',async ()=>{
        const id=b.dataset.trksave;
        const tid=el.querySelector(`[data-trk="${id}"]`).value.trim();
        const cour=el.querySelector(`[data-cour="${id}"]`).value.trim();
        try{ await Api.put('/admin/orders/'+encodeURIComponent(id)+'/tracking',{tracking_id:tid||null,courier:cour||null});
          const j=await Api.get('/admin/orders');
          Sync.quiet=true; try{ DB.write('orders',j.orders); }finally{ Sync.quiet=false; }
          toast('Tracking saved.');
        }catch(e){ toast(e.message); }
      }));
    };
    render();
  },
  async _adCustomers(){
    let users=Store.users, guestEmails=[];
    if(Api.on){
      try{ const j=await Api.get('/admin/customers'); users=j.users||[]; }
      catch(e){ $('#av-customers').innerHTML='<p>Failed to load.</p>'; return; }
    } else {
      guestEmails=[...new Set(Store.orders.map(o=>o.email).filter(e=>!users.find(u=>u.email===e)))];
    }
    const isAdmin=!Api.on||(Api.user&&Api.user.role==='admin');
    $('#av-customers').innerHTML=`<h2>Customers</h2><p class="admin-sub">${users.length} registered${guestEmails.length?` · ${guestEmails.length} guest buyers`:''}</p>
    <div class="panel-box" style="padding:0;overflow:auto"><table class="data-table"><thead><tr><th>Name</th><th>Email</th><th>Type</th><th>Role</th><th>Orders</th><th style="text-align:right">Lifetime spend</th></tr></thead><tbody>
    ${users.map(u=>{ const uo=Store.orders.filter(o=>o.email===u.email&&o.status!=='Cancelled'); const spend=uo.reduce((s,o)=>s+o.grand,0);
      return `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td><span class="pill gold">Registered</span></td>
      <td>${isAdmin&&Api.on&&u.role!=='admin'
        ?`<select class="select-dark" data-role="${u.id}">${['customer','manager'].map(r=>`<option${r===u.role?' selected':''}>${r}</option>`).join('')}</select>`
        :`<span class="pill">${esc(u.role||'customer')}</span>`}</td>
      <td>${uo.length}</td><td style="text-align:right;color:var(--gold-2)">${inr(spend)}</td></tr>`; }).join('')}
    ${guestEmails.map(e=>{ const go=Store.orders.filter(o=>o.email===e&&o.status!=='Cancelled'); const gs=go.reduce((s,o)=>s+o.grand,0);
      return `<tr><td style="color:var(--faint)">—</td><td>${esc(e)}</td><td><span class="pill">Guest</span></td><td>—</td><td>${go.length}</td><td style="text-align:right;color:var(--gold-2)">${inr(gs)}</td></tr>`; }).join('')}
    </tbody></table></div>
    ${isAdmin&&Api.on?'<p style="font-size:12px;color:var(--faint);margin-top:14px">Managers run day-to-day operations but cannot change store settings.</p>':''}`;
    $$('#av-customers [data-role]').forEach(s=>s.addEventListener('change',async ()=>{
      try{ await Api.put('/admin/users/'+encodeURIComponent(s.dataset.role)+'/role',{role:s.value}); toast('Role updated.'); }
      catch(e){ toast(e.message); }
    }));
  },
  _adCoupons(){
    const el=$('#av-coupons');
    const render=()=>{
      const cs=Store.coupons;
      el.innerHTML=`<h2>Coupons</h2><p class="admin-sub">${cs.length} active codes</p>
      <div class="panel-box"><h4>New Coupon</h4><form id="cpnForm" novalidate><div class="form-row">
      <div class="field"><label>Code</label><input id="nc_code" data-req="text" style="text-transform:uppercase" placeholder="FESTIVE15"><div class="err-msg">Required.</div></div>
      <div class="field"><label>Type</label><select id="nc_type"><option value="pct">Percent %</option><option value="flat">Flat ₹</option></select></div></div>
      <div class="form-row">
      <div class="field"><label>Value</label><input id="nc_val" data-req="text" inputmode="numeric"><div class="err-msg">Required.</div></div>
      <div class="field"><label>Min. order (₹)</label><input id="nc_min" inputmode="numeric" value="0"></div></div>
      <div class="form-row"><div class="field"><label>Brand restriction (optional)</label><input id="nc_brand" placeholder="HORLOGE"></div>
      <div class="field"><label>Campaign / festival (optional)</label><input id="nc_campaign" placeholder="Diwali 2026"></div></div>
      <div class="field"><label>Expires at (optional)</label><input id="nc_expiry" type="datetime-local"></div>
      <div class="field"><label>Description</label><input id="nc_desc" data-req="text"><div class="err-msg">Required.</div></div>
      <button class="btn btn-gold btn-sm" type="submit">Create Coupon</button></form></div>
      <div class="panel-box" style="padding:0;overflow:auto"><table class="data-table"><thead><tr><th>Code</th><th>Offer</th><th>Minimum</th><th>Audience / End date</th><th></th></tr></thead><tbody>
      ${cs.map((c,i)=>`<tr><td><b style="letter-spacing:.1em">${esc(c.code)}</b></td><td>${c.type==='pct'?c.value+'% off':inr(c.value)+' off'}<br><span style="color:var(--faint);font-size:11px">${esc(c.desc)}${c.campaign?' · '+esc(c.campaign):''}</span></td><td>${inr(c.min)}</td><td>${c.brand?esc(c.brand):'All brands'}<br><small>${c.expires_at?new Date(c.expires_at).toLocaleString('en-IN'):'No expiry'}</small></td><td><button class="icon-action danger" data-cdel="${i}">Delete</button></td></tr>`).join('')}
      </tbody></table></div>`;
      $('#cpnForm').addEventListener('submit',async e=>{e.preventDefault();if(!validateForm(e.target))return;
        const expiry=$('#nc_expiry').value;
        const rec={code:$('#nc_code').value.trim().toUpperCase(),type:$('#nc_type').value,value:Number($('#nc_val').value)||0,min:Number($('#nc_min').value)||0,description:$('#nc_desc').value.trim(),brand:$('#nc_brand').value.trim(),campaign:$('#nc_campaign').value.trim(),...(expiry?{expires_at:new Date(expiry).toISOString()}:{})};
        if (Api.on) {
          try { await Api.post('/admin/coupons',rec); const j=await Api.get('/admin/coupons');
            Sync.quiet=true; try{ DB.write('coupons',j.coupons.map(c=>({code:c.code,type:c.type,value:c.value,min:c.min,desc:c.description,expires_at:c.expires_at,brand:c.brand,campaign:c.campaign}))); }finally{Sync.quiet=false;}
            toast(`Coupon <b>${esc(rec.code)}</b> created.`); render();
          } catch(err){ toast(err.message); }
          return;
        }
        const c2=Store.coupons;const code=rec.code;
        if(c2.find(x=>x.code===code)){toast('That code already exists.');return;}
        c2.push({code,type:rec.type,value:rec.value,min:rec.min,desc:rec.description,expires_at:rec.expires_at,brand:rec.brand,campaign:rec.campaign});
        Store.coupons=c2;toast(`Coupon <b>${esc(code)}</b> created.`);render();});
      $$('[data-cdel]',el).forEach(b=>b.addEventListener('click',async ()=>{
        const idx=Number(b.dataset.cdel), code=Store.coupons[idx]&&Store.coupons[idx].code;
        if (Api.on && code) {
          try { await Api.del('/admin/coupons/'+encodeURIComponent(code)); const j=await Api.get('/admin/coupons');
            Sync.quiet=true; try{ DB.write('coupons',j.coupons.map(c=>({code:c.code,type:c.type,value:c.value,min:c.min,desc:c.description,expires_at:c.expires_at,brand:c.brand,campaign:c.campaign}))); }finally{Sync.quiet=false;}
            render();
          } catch(err){ toast(err.message); }
          return;
        }
        const c2=Store.coupons;c2.splice(idx,1);Store.coupons=c2;render();}));
    };
    render();
  },

  /* ---------- ADMIN: inventory ---------- */
  _adInventory(){
    const el=$('#av-inventory');
    const render=(q)=>{
      q=(q||'').toLowerCase();
      const list=allProducts().filter(p=>!q||(p.name+' '+p.id+' '+(p.sku||'')).toLowerCase().includes(q));
      const low=list.filter(p=>p.stock<=5);
      el.innerHTML=`<h2>Inventory</h2><p class="admin-sub">${list.length} references · ${low.length} low-stock</p>
      <div class="panel-box"><div class="field" style="max-width:320px;margin:0"><input id="invQ" placeholder="Search references…" value="${esc(q||'')}" aria-label="Search inventory"></div></div>
      <div class="panel-box" style="padding:0;overflow:auto"><table class="data-table"><thead><tr><th></th><th>Reference</th><th>SKU</th><th>Status</th><th>Stock</th><th>Adjust</th></tr></thead><tbody>
      ${list.map(p=>`<tr><td><img src="${p.img}" alt=""></td><td><b>${esc(p.name)}</b></td><td style="color:var(--faint);font-size:11px">${esc(p.id)}</td>
        <td>${p.stock<=0?'<span class="pill">Out of stock</span>':p.stock<=5?'<span class="pill gold">Low</span>':'<span class="pill ok">Healthy</span>'}</td>
        <td style="color:var(--gold-2);font-weight:600">${p.stock}</td>
        <td><div class="inv-qty"><button class="icon-action" data-adj="-1" data-id="${p.id}">−</button><button class="icon-action" data-adj="1" data-id="${p.id}">+</button>
        <button class="icon-action" data-set="${p.id}">Set…</button></div></td></tr>`).join('')}
      </tbody></table></div>
      <div id="notifyWrap" style="margin-top:8px"></div>`;
      $('#invQ').addEventListener('input',e=>render(e.target.value));
      const bump=async(id,d)=>{
        const p=getProduct(id); if(!p) return;
        const ns=Math.max(0,p.stock+d);
        if(Api.on){ try{ await Api.put('/admin/products/'+encodeURIComponent(id),{stock:ns}); await Sync.pullAdmin(); }catch(e){ toast(e.message); return; } }
        else { const ov=Store.productOverrides; ov[id]={...(ov[id]||{}),stock:ns}; Store.productOverrides=ov; }
        render($('#invQ').value);
      };
      $$('[data-adj]',el).forEach(b=>b.addEventListener('click',()=>bump(b.dataset.id,Number(b.dataset.adj))));
      $$('[data-set]',el).forEach(b=>b.addEventListener('click',async ()=>{
        const p=getProduct(b.dataset.set);
        const v=prompt(`Set stock for ${p.name}:`, p.stock);
        if(v===null) return; const ns=Math.max(0,Math.round(Number(v)||0));
        if(Api.on){ try{ await Api.put('/admin/products/'+encodeURIComponent(p.id),{stock:ns}); await Sync.pullAdmin(); }catch(e){ toast(e.message); return; } }
        else { const ov=Store.productOverrides; ov[p.id]={...(ov[p.id]||{}),stock:ns}; Store.productOverrides=ov; }
        toast(`<b>${esc(p.name)}</b> stock → ${ns}.`); render($('#invQ').value);
      }));
      this._adNotifyList($('#notifyWrap', el));
    };
    render('');
  },

  /* back-in-stock requests (inside Inventory) */
  async _adNotifyList(wrap){
    if(!wrap) return;
    let reqs=[];
    if(Api.on){ try{ const j=await Api.get('/admin/notify'); reqs=j.requests||[]; }catch(e){} }
    else reqs=DB.read('notify',[]).map(r=>({...r,product_name:(getProduct(r.product_id)||{}).name||r.product_id}));
    wrap.innerHTML=`<div class="panel-box"><h4>Back-in-Stock Requests ${reqs.length?`(${reqs.length})`:''}</h4>
      ${reqs.length?`<table class="data-table"><thead><tr><th>Timepiece</th><th>Email</th><th>Requested</th><th></th></tr></thead><tbody>
      ${reqs.map(r=>`<tr><td><b>${esc(r.product_name||r.product_id)}</b></td><td>${esc(r.email)}</td>
        <td style="color:var(--faint);font-size:11px">${new Date(r.created_at).toLocaleDateString('en-IN')}</td>
        <td><button class="icon-action danger" data-ndel="${r.id}">Done</button></td></tr>`).join('')}
      </tbody></table>`:'<p style="color:var(--faint)">No pending requests.</p>'}</div>`;
    $$('[data-ndel]',wrap).forEach(b=>b.addEventListener('click',async ()=>{
      if(Api.on){ try{ await Api.del('/admin/notify/'+encodeURIComponent(b.dataset.ndel)); }catch(e){ toast(e.message); return; } }
      else DB.write('notify',DB.read('notify',[]).filter(x=>String(x.id)!==String(b.dataset.ndel)));
      this._adNotifyList(wrap); this._adBadges();
    }));
  },

  /* ---------- ADMIN: reviews moderation ---------- */
  _adReviews(){
    const el=$('#av-reviews');
    const render=async()=>{
      let revs=[];
      if(Api.on){
        try{ const j=await Api.get('/admin/reviews'); revs=j.reviews||[]; }
        catch(e){ el.innerHTML=`<h2>Reviews</h2><p style="color:var(--faint)">${esc(e.message)}</p>`; return; }
      } else {
        revs=DB.read('reviews',[]).map(r=>({...r,product_name:(getProduct(r.product_id)||{}).name||r.product_id,user_email:r.email}));
      }
      const pend=revs.filter(r=>r.status==='pending');
      el.innerHTML=`<h2>Reviews</h2><p class="admin-sub">${revs.length} total · ${pend.length} awaiting moderation</p>
      ${revs.length?`<div class="panel-box" style="padding:0;overflow:auto"><table class="data-table"><thead><tr><th>Product</th><th>Review</th><th>Status</th><th></th></tr></thead><tbody>
      ${revs.map(r=>`<tr${r.status==='pending'?' style="background:rgba(201,168,106,.05)"':''}>
        <td><b>${esc(r.product_name||r.product_id)}</b><br><span style="color:var(--faint);font-size:11px">${esc(r.user_email||'')}</span></td>
        <td><span class="rev-stars" style="font-size:13px">${'★'.repeat(r.rating)}${'☆'.repeat(5-r.rating)}</span><br>
          <b style="font-size:13px">${esc(r.title||'')}</b><br><span style="color:var(--muted);font-size:12px">${esc(r.body||'')}</span></td>
        <td><span class="pill ${r.status==='approved'?'ok':r.status==='rejected'?'':'gold'}">${esc(r.status)}</span></td>
        <td><div class="mod-actions">
          ${r.status!=='approved'?`<button class="icon-action" data-mod="approved" data-id="${r.id}">Approve</button>`:''}
          ${r.status!=='rejected'?`<button class="icon-action" data-mod="rejected" data-id="${r.id}">Reject</button>`:''}
          <button class="icon-action danger" data-rdel="${r.id}">Delete</button></div></td></tr>`).join('')}
      </tbody></table></div>`
      :'<div class="empty-state"><div class="big">◌</div><h3>No reviews yet.</h3><p>Verified-owner reviews appear here for moderation.</p></div>'}`;
      $$('[data-mod]',el).forEach(b=>b.addEventListener('click',async ()=>{
        if(Api.on){ try{ await Api.put('/admin/reviews/'+encodeURIComponent(b.dataset.id),{status:b.dataset.mod}); }catch(e){ toast(e.message); return; } }
        else { const all=DB.read('reviews',[]); const r=all.find(x=>String(x.id)===String(b.dataset.id)); if(r) r.status=b.dataset.mod; DB.write('reviews',all); }
        toast('Review '+b.dataset.mod+'.'); render();
      }));
      $$('[data-rdel]',el).forEach(b=>b.addEventListener('click',async ()=>{
        if(!confirm('Delete this review permanently?')) return;
        if(Api.on){ try{ await Api.del('/admin/reviews/'+encodeURIComponent(b.dataset.rdel)); }catch(e){ toast(e.message); return; } }
        else DB.write('reviews',DB.read('reviews',[]).filter(x=>String(x.id)!==String(b.dataset.rdel)));
        render();
      }));
    };
    render();
  },

  /* ---------- ADMIN: payments ---------- */
  _adPayments(){
    const orders=Store.orders;
    const paid=orders.filter(o=>o.status!=='Cancelled');
    const byPay={}; paid.forEach(o=>{ byPay[o.pay||'—']=(byPay[o.pay||'—']||0)+o.grand; });
    $('#av-payments').innerHTML=`<h2>Payments</h2><p class="admin-sub">Test mode — no real money moves. Connect production keys to go live (see README).</p>
      <div class="stat-grid">
        ${Object.entries(byPay).map(([k,v])=>`<div class="stat-card"><div class="k">${esc(k)}</div><div class="v">${inr(v)}</div></div>`).join('')||'<div class="stat-card"><div class="k">No payments</div><div class="v">₹0</div></div>'}
      </div>
      <div class="panel-box" style="padding:0;overflow:auto"><table class="data-table"><thead><tr><th>Order</th><th>Date</th><th>Method</th><th>Amount</th><th>Order status</th></tr></thead><tbody>
      ${orders.map(o=>`<tr><td><b>${esc(o.id)}</b></td><td style="color:var(--faint);font-size:11px">${new Date(o.date).toLocaleDateString('en-IN')}</td>
        <td>${esc(o.pay||'—')}</td><td style="color:var(--gold-2);font-weight:600">${inr(o.grand)}</td>
        <td><span class="pill ${o.status==='Delivered'?'ok':o.status==='Cancelled'?'':'gold'}">${esc(o.status)}</span></td></tr>`).join('')||'<tr><td colspan="5" style="color:var(--faint)">No payments yet.</td></tr>'}
      </tbody></table></div>`;
  },

  /* ---------- admin: sales reports ---------- */
  async _adReports(){
    const el=$('#av-reports');
    el.innerHTML=`<h2>Sales Reports</h2><p class="admin-sub">Revenue, orders and top references.</p>
      <div style="display:flex;gap:12px;margin-bottom:22px;align-items:center;flex-wrap:wrap">
        <select class="select-dark" id="repDays"><option value="7">Last 7 days</option><option value="30" selected>Last 30 days</option><option value="90">Last 90 days</option></select>
        <button class="btn btn-ghost btn-sm" id="repCsv">Export CSV</button>
      </div><div id="repBody"><p style="color:var(--faint)">Loading…</p></div>`;
    const load=async()=>{
      const days=$('#repDays').value;
      let r;
      if(Api.on){ try{ r=await Api.get('/admin/reports?days='+days); }catch(e){ el.querySelector('#repBody').innerHTML='<p>Failed to load.</p>'; return; } }
      else {
        const since=Date.now()-days*864e5;
        const os=Store.orders.filter(o=>!['Cancelled','Refunded'].includes(o.status)&&new Date(o.date||o.created_at).getTime()>=since);
        const byDay={}; os.forEach(o=>{ const d=(o.date||o.created_at||'').slice(0,10); const e=byDay[d]||(byDay[d]={d,orders:0,revenue:0}); e.orders++; e.revenue+=o.grand; });
        const bp={}; os.forEach(o=>o.items.forEach(it=>{ const e=bp[it.id]||(bp[it.id]={id:it.id,name:it.name,qty:0,revenue:0}); e.qty+=it.qty; e.revenue+=it.qty*it.price; }));
        r={byDay:Object.values(byDay).sort((a,b)=>a.d<b.d?-1:1),
           topProducts:Object.values(bp).sort((a,b)=>b.revenue-a.revenue).slice(0,10),
           total:os.reduce((s,o)=>({orders:s.orders+1,revenue:s.revenue+o.grand}),{orders:0,revenue:0})};
      }
      const maxR=Math.max(1,...r.byDay.map(d=>d.revenue));
      $('#repBody').innerHTML=`
        <div class="stat-grid" style="margin-bottom:26px">
          <div class="stat-card"><b>${inr(r.total.revenue)}</b><span>Revenue</span></div>
          <div class="stat-card"><b>${r.total.orders}</b><span>Orders</span></div>
          <div class="stat-card"><b>${r.total.orders?inr(Math.round(r.total.revenue/r.total.orders)):inr(0)}</b><span>Avg. order</span></div>
        </div>
        <div class="panel-box"><h4>Revenue by day</h4>
          <div class="bars">${r.byDay.map(d=>`<div class="bar-row"><span>${d.d.slice(5)}</span><div class="bar-track"><span class="fill" style="width:${Math.round(d.revenue/maxR*100)}%"></span></div><b>${inr(d.revenue)}</b></div>`).join('')||'<p style="color:var(--faint)">No sales in this period.</p>'}</div>
        </div>
        <div class="panel-box" style="margin-top:22px"><h4>Top references</h4>
          <table class="data-table"><thead><tr><th>Watch</th><th>Units</th><th style="text-align:right">Revenue</th></tr></thead><tbody>
          ${r.topProducts.map(t=>`<tr><td>${esc(t.name)}</td><td>${t.qty}</td><td style="text-align:right;color:var(--gold-2)">${inr(t.revenue)}</td></tr>`).join('')||'<tr><td colspan="3" style="color:var(--faint)">No sales yet.</td></tr>'}
          </tbody></table></div>`;
      $('#repCsv').onclick=()=>{
        const rows=[['Date','Orders','Revenue'],...r.byDay.map(d=>[d.d,d.orders,d.revenue]),
          [],['Top product','Units','Revenue'],...r.topProducts.map(t=>[t.name,t.qty,t.revenue])];
        const csv=rows.map(x=>x.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
        a.download=`horloge-sales-${days}d.csv`; a.click();
      };
    };
    $('#repDays').addEventListener('change',load);
    load();
  },

  /* ---------- admin: returns management ---------- */
  async _adReturns(){
    const el=$('#av-returns');
    el.innerHTML=`<h2>Returns</h2><p class="admin-sub">Customer return requests.</p><div id="retBody"><p style="color:var(--faint)">Loading…</p></div>`;
    const STATUSES=['Requested','Approved','Rejected','Received','Refunded'];
    const load=async()=>{
      let rets=[];
      if(Api.on){ try{ const j=await Api.get('/admin/returns'); rets=j.returns||[]; }catch(e){ $('#retBody').innerHTML='<p>Failed to load.</p>'; return; } }
      $('#retBody').innerHTML=rets.length?`<div class="panel-box" style="padding:0;overflow:auto"><table class="data-table"><thead><tr><th>ID</th><th>Order</th><th>Items</th><th>Reason</th><th>Status</th></tr></thead><tbody>
        ${rets.map(r=>`<tr><td style="font-size:12px">${esc(r.id)}</td><td style="font-size:12px">${esc(r.order_id)}</td>
          <td style="font-size:12px">${r.items.map(i=>esc(i.name)+' × '+i.qty).join('<br>')}</td>
          <td style="font-size:12px;color:var(--faint)">${esc(r.reason||'—')}</td>
          <td><select class="select-dark" data-ret="${esc(r.id)}">${STATUSES.map(s=>`<option${s===r.status?' selected':''}>${s}</option>`).join('')}</select></td></tr>`).join('')}
        </tbody></table></div>
        <p style="font-size:12px;color:var(--faint);margin-top:12px">Marking a return "Refunded" restores stock and marks the order refunded.</p>`
        :'<div class="empty-state"><div class="big">◌</div><h3>No return requests.</h3></div>';
      $$('#retBody [data-ret]').forEach(s=>s.addEventListener('change',async ()=>{
        try{ await Api.put('/admin/returns/'+encodeURIComponent(s.dataset.ret),{status:s.value}); toast('Return '+s.value.toLowerCase()+'.'); load(); }
        catch(e){ toast(e.message); }
      }));
    };
    load();
  },
  /* ---------- admin: audit log ---------- */
  async _adAudit(){
    const el=$('#av-audit');
    el.innerHTML=`<h2>Audit Log</h2><p class="admin-sub">Who did what, when. Newest first.</p><div id="auditBody"><p style="color:var(--faint)">Loading…</p></div>`;
    if(Api.on){
      try{
        const j=await Api.get('/admin/audit?limit=100');
        $('#auditBody').innerHTML=j.logs.length?`<div class="panel-box" style="padding:0;overflow:auto"><table class="data-table"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead><tbody>
          ${j.logs.map(l=>`<tr><td style="white-space:nowrap;font-size:12px">${esc(l.created_at)}</td><td style="font-size:12px">${esc(l.actor_email||'—')}</td><td><span class="pill gold">${esc(l.action)}</span></td><td style="font-size:12px">${esc(l.target||'—')}</td><td style="font-size:12px;color:var(--faint)">${esc(l.detail||'')}</td></tr>`).join('')}
          </tbody></table></div>`:'<div class="empty-state"><div class="big">◌</div><h3>No audit entries yet.</h3><p>Admin actions will appear here.</p></div>';
      }catch(e){ $('#auditBody').innerHTML='<p>Failed to load.</p>'; }
    } else {
      $('#auditBody').innerHTML='<div class="empty-state"><div class="big">◌</div><h3>Available with the backend.</h3><p>Connect the server to record the audit trail.</p></div>';
    }
  },
  /* ---------- WATCH FINDER QUIZ ---------- */
  quiz(){
    const box=$('#quizBox');
    const QS=[
      {q:'What is your budget?', opts:[
        ['b1','Under ₹5,00,000'],['b2','₹5–8 lakh'],['b3','₹8–12 lakh'],['b4','Above ₹12 lakh']]},
      {q:'Which style speaks to you?', opts:[
        ['s_dress','Dress & classic'],['s_sport','Sporty & dynamic'],['s_bold','Bold statement'],['s_min','Understated minimal']]},
      {q:'Preferred movement?', opts:[
        ['m_manual','Manual winding'],['m_auto','Automatic'],['m_quartz','Quartz'],['m_any','No preference']]},
      {q:'Dial colour?', opts:[
        ['d_light','Light (ivory / champagne)'],['d_dark','Dark (black / onyx)'],['d_blue','Blue'],['d_any','No preference']]},
      {q:'Strap material?', opts:[
        ['t_leather','Leather'],['t_metal','Metal bracelet'],['t_any','No preference']]},
      {q:'Complications?', opts:[
        ['c_chrono','Chronograph'],['c_simple','Time-only simplicity'],['c_any','No preference']]},
    ];
    let step=0; const ans={};
    const STYLE_MAP={heritage:'s_dress',minimalist:'s_min',chronograph:'s_sport',royal:'s_bold',automatic:'s_sport',limited:'s_bold'};
    const dialOf=p=>{ const d=(p.specs.Dial||'').toLowerCase();
      if(/blue|bleu|ciel/.test(d)) return 'd_blue';
      if(/noir|black|onyx|nuit|dark/.test(d)) return 'd_dark';
      return 'd_light'; };
    const strapOf=p=>{ const s=(p.specs.Strap||'').toLowerCase();
      if(/steel|titanium|bracelet|gold/.test(s)&&/bracelet|steel|titanium/.test(s)) return 't_metal';
      return 't_leather'; };
    const moveOf=p=>{ const m=(p.specs.Movement||'').toLowerCase();
      if(/manual/.test(m)) return 'm_manual';
      if(/automatic/.test(m)) return 'm_auto';
      if(/quartz/.test(m)) return 'm_quartz';
      return 'm_any'; };
    const score=p=>{
      let s=0, max=0;
      const B={b1:[0,500000],b2:[500000,800000],b3:[800000,1200000],b4:[1200000,1e12]}[ans[0]];
      max+=3; if(p.price>=B[0]&&p.price<B[1]) s+=3; else if(Math.abs(p.price-(B[0]+B[1])/2)<300000) s+=1;
      max+=2; if((STYLE_MAP[p.coll]||'')===ans[1]) s+=2;
      max+=2; if(ans[2]==='m_any'||moveOf(p)===ans[2]) s+=2;
      max+=1; if(ans[3]==='d_any'||dialOf(p)===ans[3]) s+=1;
      max+=1; if(ans[4]==='t_any'||strapOf(p)===ans[4]) s+=1;
      max+=2; if(ans[5]==='c_any') s+=2;
      else if(ans[5]==='c_chrono'&&(p.coll==='chronograph'||p.cfg.chrono)) s+=2;
      else if(ans[5]==='c_simple'&&p.coll!=='chronograph') s+=2;
      return Math.round(s/max*100);
    };
    const render=()=>{
      if(step<QS.length){
        const Q=QS[step];
        box.innerHTML=`<div class="panel-box" style="text-align:center">
          <p style="font-size:12px;color:var(--faint);letter-spacing:.18em">QUESTION ${step+1} OF ${QS.length}</p>
          <h2 style="font-family:var(--serif);font-size:32px;font-weight:500;margin:14px 0 26px">${Q.q}</h2>
          <div style="display:grid;gap:10px;max-width:420px;margin:0 auto">
            ${Q.opts.map(([v,l])=>`<button class="btn btn-ghost" data-qa="${v}" style="justify-content:center;padding:14px">${l}</button>`).join('')}
          </div>
          ${step>0?'<button class="link-u" id="qBack" style="margin-top:22px;font-size:12px">← Back</button>':''}
        </div>`;
        $$('#quizBox [data-qa]').forEach(b=>b.addEventListener('click',()=>{ ans[step]=b.dataset.qa; step++; render(); }));
        $('#qBack')?.addEventListener('click',()=>{ step--; render(); });
      } else {
        const ranked=allProducts().map(p=>({p,s:score(p)})).sort((a,b)=>b.s-a.s).slice(0,3);
        box.innerHTML=`<div style="text-align:center;margin-bottom:34px">
          <p style="font-size:12px;color:var(--faint);letter-spacing:.18em">YOUR MATCHES</p>
          <h2 style="font-family:var(--serif);font-size:34px;font-weight:500;margin:12px 0">Chosen for you.</h2>
          <p style="color:var(--muted);font-size:13.5px">Scored against our twelve references — real prices, real specifications.</p></div>
        <div style="display:grid;gap:18px">${ranked.map(({p,s},i)=>`
          <div class="panel-box" style="display:flex;gap:20px;align-items:center;flex-wrap:wrap">
            <div style="font-family:var(--serif);font-size:44px;color:var(--gold-2);min-width:60px">${['I','II','III'][i]}</div>
            <img src="${p.img}" alt="${esc(p.name)}" loading="lazy" style="width:110px;height:110px;object-fit:cover;border-radius:4px">
            <div style="flex:1;min-width:200px">
              <div style="font-size:11px;letter-spacing:.16em;color:var(--faint)">${esc(collName(p.coll)).toUpperCase()} · ${s}% MATCH</div>
              <h3 style="font-family:var(--serif);font-size:24px;margin:6px 0">${esc(p.name)}</h3>
              <div style="color:var(--gold-2);font-weight:600">${inr(p.price)}</div>
            </div>
            <div style="display:flex;gap:10px"><a class="btn btn-ghost btn-sm" href="product.html?id=${p.id}">View</a>
            <button class="btn btn-gold btn-sm" data-qadd="${p.id}">Add to Bag</button></div>
          </div>`).join('')}</div>
        <div style="text-align:center;margin-top:28px"><button class="link-u" id="qRetry" style="font-size:13px">↺ Retake the quiz</button></div>`;
        $$('#quizBox [data-qadd]').forEach(b=>b.addEventListener('click',()=>{ Cart.add(b.dataset.qadd,1); UI.openCart(); }));
        $('#qRetry').addEventListener('click',()=>{ step=0; for(const k in ans) delete ans[k]; render(); });
      }
    };
    render();
  },
  /* ---------- ADMIN: store settings ---------- */
  _adSettings(){    const el=$('#av-settings');
    const FIELDS=[
      ['announcement_enabled','Announcement bar','select:1=Shown|0=Hidden'],
      ['announcement_text','Announcement text','text'],
      ['announcement_link','Announcement link','text'],
      ['announcement_ends_at','Countdown ends (YYYY-MM-DD, empty = none)','text'],
      ['tax_rate','Tax rate (%) — 0 = included in price','number'],
      ['store_name','Store name','text'],
      ['support_email','Support email','text'],
      ['support_phone','Support phone','text'],
    ];
    const render=async(vals)=>{
      el.innerHTML=`<h2>Settings</h2><p class="admin-sub">Storefront behaviour — changes apply immediately.</p>
      <div class="panel-box"><form id="setForm" novalidate><div class="set-grid">
      ${FIELDS.map(([k,label,type])=>{
        const v=vals[k]??'';
        const input=type.startsWith('select')
          ? `<select id="sf_${k}">${type.slice(7).split('|').map(o=>{const [ov,ol]=o.split('=');return `<option value="${ov}"${String(v)===ov?' selected':''}>${ol}</option>`;}).join('')}</select>`
          : `<input id="sf_${k}" ${type==='number'?'inputmode="decimal"':''} value="${esc(v)}">`;
        return `<div class="field" style="margin:0"><label>${label}</label>${input}</div>`; }).join('')}
      </div><div class="form-msg" id="setMsg" aria-live="polite" style="margin-top:16px"></div>
      <button class="btn btn-gold btn-sm" type="submit" style="margin-top:8px">Save Settings</button></form></div>
      <div class="panel-box" style="margin-top:22px"><h4>Change Admin Password</h4>
      <form id="pwForm" novalidate><div class="set-grid">
        <div class="field" style="margin:0"><label>Current password</label><input id="pwCur" type="password" data-req="min8" autocomplete="current-password"><div class="err-msg">Minimum 8 characters.</div></div>
        <div class="field" style="margin:0"><label>New password</label><input id="pwNew" type="password" data-req="min8" autocomplete="new-password"><div class="err-msg">Minimum 8 characters.</div></div>
      </div><div class="form-msg" id="pwMsg" aria-live="polite" style="margin-top:16px"></div>
      <button class="btn btn-ghost btn-sm" type="submit" style="margin-top:8px">Update Password</button></form></div>`;
      $('#setForm').addEventListener('submit',async e=>{
        e.preventDefault();
        const msg=$('#setMsg');
        const data={}; FIELDS.forEach(([k])=>data[k]=$('#sf_'+k).value.trim());
        if(Api.on){
          try{
            for(const [k,v] of Object.entries(data)) await Api.put('/admin/settings',{key:k,value:v});
            Settings.invalidate(); UI.say(msg,'Settings saved — storefront updated.',true);
          }catch(err){ UI.say(msg,err.message,false); }
          return;
        }
        const cur=DB.read('settings',{}); DB.write('settings',{...cur,...data});
        Settings.invalidate(); UI.say(msg,'Settings saved — storefront updated.',true);
      });
      $('#pwForm').addEventListener('submit',async e=>{
        e.preventDefault(); if(!validateForm(e.target)) return;
        const msg=$('#pwMsg');
        if(!Api.on){ UI.say(msg,'Password change needs the backend running.',false); return; }
        try{
          await Api.post('/auth/password/change',{currentPassword:$('#pwCur').value,newPassword:$('#pwNew').value});
          UI.say(msg,'Password updated.',true); e.target.reset();
        }catch(err){ UI.say(msg,err.message,false); }
      });
    };
    (async()=>{
      if(Api.on){ try{ const j=await Api.get('/admin/settings'); render(j.settings||{}); return; }catch(e){} }
      render({...DEFAULT_SETTINGS,...DB.read('settings',{})});
    })();
  },
};

document.addEventListener('DOMContentLoaded',()=>Pages.init());
