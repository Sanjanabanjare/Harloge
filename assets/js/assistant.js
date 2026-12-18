/* HORLOGE Shopping Assistant — rule-based, uses ONLY real catalog data.
   Never invents product names, prices, or availability. */
const Assistant = (() => {
  const MOVEMENT_INFO = {
    'manual': 'A manual (hand-wound) movement needs daily winding by turning the crown. It\'s thinner, more traditional, and connects you to the watch — but stop wearing it without winding and it stops.',
    'automatic': 'An automatic movement winds itself from your wrist motion via a rotor. Wear it daily and it keeps running; leave it for 2-3 days and it needs rewinding. Our automatics have 60-72 hour power reserves.',
    'chronograph': 'A chronograph is a stopwatch built into the watch — subdials measure elapsed seconds, minutes and hours. Ours use the automatic Calibre H-72.',
    'moonphase': 'A moonphase complication displays the lunar cycle on the dial. It\'s a poetic, haute-horlogerie feature — ours is accurate to one day in 122 years.',
    'minute repeater': 'A minute repeater chimes the time on demand using tiny hammers and gongs — one of watchmaking\'s grand complications. Ours has 200+ hand-finished components.',
  };
  const OCCASION_MAP = {
    office: ['office','work','formal','business','meeting'],
    wedding: ['wedding','marriage','shaadi'],
    gift: ['gift','present','birthday','anniversary'],
    sport: ['sport','gym','running','active','adventure'],
    daily: ['daily','everyday','casual'],
    party: ['party','evening','dinner'],
  };
  const parseBudget = (text) => {
    const t = text.toLowerCase().replace(/,/g,'');
    let m = t.match(/(?:under|below|less than|max|budget|upto|up to)\s*(?:rs\.?|₹|inr)?\s*(\d+(?:\.\d+)?)\s*(lakh|lac|l)?/);
    if (m) { let v = parseFloat(m[1]); if (m[2] && m[2].startsWith('l')) v *= 100000; return v; }
    m = t.match(/(?:rs\.?|₹)\s*(\d+(?:\.\d+)?)\s*(lakh|lac|l)?/);
    if (m) { let v = parseFloat(m[1]); if (m[2] && m[2].startsWith('l')) v *= 100000; return v; }
    return null;
  };
  const detectOccasion = (text) => {
    const t = text.toLowerCase();
    for (const [occ, words] of Object.entries(OCCASION_MAP))
      if (words.some(w => t.includes(w))) return occ;
    return null;
  };
  const card = (p) => `
    <a class="asst-card" href="product.html?id=${p.id}">
      <img src="${p.img}" alt="${esc(p.name)}" loading="lazy">
      <div><b>${esc(p.name)}</b><span>${inr(p.price)} · ${p.specs.Diameter||''}</span></div>
    </a>`;

  function reply(text) {
    const t = text.toLowerCase().trim();
    const products = allProducts();
    // greeting
    if (/^(hi|hello|hey|namaste)\b/.test(t))
      return { html: `Hello! I'm your HORLOGE shopping assistant. Tell me your <b>budget</b> and <b>occasion</b> — for example, <i>"luxury watch under ₹8 lakh for office wear"</i> — and I'll recommend from our real collection.` };
    // movement explanations
    for (const [k, info] of Object.entries(MOVEMENT_INFO))
      if (t.includes(k) && /what|explain|mean|how|difference/.test(t))
        return { html: `<b>${k.charAt(0).toUpperCase()+k.slice(1)} movements:</b><br>${info}` };
    // compare intent
    if (/compar|vs\.?|versus|difference between/.test(t)) {
      const names = products.filter(p => t.includes(p.name.toLowerCase().split(' ')[0]) || t.includes(p.id.replace(/-/g,' ')));
      if (names.length >= 2)
        return { html: `I found <b>${esc(names[0].name)}</b> (${inr(names[0].price)}) and <b>${esc(names[1].name)}</b> (${inr(names[1].price)}). <a href="compare.html" style="color:var(--gold-2)">Open the comparison tool →</a> for a full side-by-side with plain-language differences.` };
      return { html: `To compare, add any two watches to the compare tray (⇄ on any product card), then <a href="compare.html" style="color:var(--gold-2)">open the comparison page →</a>.` };
    }
    // spec question about a specific watch
    const named = products.find(p => t.includes(p.name.toLowerCase()) || t.includes(p.id.replace(/-/g,' ')));
    if (named && /spec|detail|size|water|warranty|movement|diameter|price/.test(t)) {
      const s = named.specs;
      return { html: `<b>${esc(named.name)}</b> — ${inr(named.price)}<br>
        Movement: ${esc(s.Movement||'—')}<br>Case: ${esc(s.Case||'—')}, ${esc(s.Diameter||'')}<br>
        Water: ${esc(s.Water||'—')} · Warranty: ${esc(s.Warranty||'—')}<br>
        <a href="product.html?id=${named.id}" style="color:var(--gold-2)">View full details →</a>` };
    }
    // gift intent
    if (/gift/.test(t)) {
      const budget = parseBudget(t);
      let list = products.filter(p => (p.occasions||[]).includes('gifting'));
      if (budget) list = list.filter(p => p.price <= budget);
      list = list.slice(0, 3);
      if (!list.length) return { html: `I couldn't find gift picks in that budget. Our gift range starts at ${inr(Math.min(...products.map(p=>p.price)))}. <a href="gift.html" style="color:var(--gold-2)">Try the Gift Concierge →</a>` };
      return { html: `Here are my gift picks${budget?` under ${inr(budget)}`:''}:<div class="asst-cards">${list.map(card).join('')}</div>
        <a href="gift.html" style="color:var(--gold-2)">Open Gift Concierge for a guided quiz →</a>` };
    }
    // recommendation (budget + occasion)
    const budget = parseBudget(t), occasion = detectOccasion(t);
    if (budget || occasion || /recommend|suggest|show|find|need|looking|want/.test(t)) {
      let list = [...products];
      if (budget) list = list.filter(p => p.price <= budget);
      if (occasion) {
        const occKey = { office:'office', wedding:'wedding', gift:'gifting', sport:'sport', daily:'daily', party:'formal' }[occasion];
        const byOcc = list.filter(p => (p.occasions||[]).includes(occKey));
        if (byOcc.length) list = byOcc;
      }
      list = list.sort((a,b) => (b.rating||0)-(a.rating||0)).slice(0,3);
      if (!list.length)
        return { html: `Nothing in our collection matches ${budget?`under ${inr(budget)}`:''}${occasion?` for ${occasion} wear`:''}. Our range starts at ${inr(Math.min(...products.map(p=>p.price)))}. Try a higher budget?` };
      const ctx = `${budget?`under ${inr(budget)}`:''}${occasion?` for ${occasion} wear`:''}`;
      return { html: `Based on our actual collection${ctx ? ` ${ctx}` : ''}, I'd suggest:<div class="asst-cards">${list.map(card).join('')}</div>
        <a href="discover.html" style="color:var(--gold-2)">Get a personalized match score →</a>` };
    }
    // fallback
    return { html: `I can help you <b>find a watch by budget or occasion</b>, <b>compare models</b>, <b>explain movements</b>, or <b>pick a gift</b>. Try: <i>"automatic watch under ₹10 lakh for daily wear"</i>` };
  }

  function mount() {
    if (document.getElementById('asstFab')) return;
    const fab = document.createElement('button');
    fab.id = 'asstFab'; fab.setAttribute('aria-label','Open shopping assistant');
    fab.innerHTML = '✦';
    const panel = document.createElement('div');
    panel.id = 'asstPanel'; panel.hidden = true;
    panel.innerHTML = `
      <div class="asst-head"><div><b>HORLOGE Assistant</b><span>Real catalog · no invented products</span></div>
        <button id="asstClose" aria-label="Close">×</button></div>
      <div class="asst-msgs" id="asstMsgs"></div>
      <div class="asst-input"><input id="asstText" placeholder="Ask: watch under ₹8L for office…" aria-label="Ask the assistant">
        <button id="asstSend" aria-label="Send">→</button></div>`;
    document.body.append(fab, panel);
    const msgs = panel.querySelector('#asstMsgs');
    const push = (html, me) => {
      const d = document.createElement('div');
      d.className = 'asst-msg ' + (me ? 'me' : 'bot');
      d.innerHTML = html; msgs.append(d); msgs.scrollTop = msgs.scrollHeight;
    };
    const send = () => {
      const inp = panel.querySelector('#asstText');
      const v = inp.value.trim(); if (!v) return;
      push(esc(v), true); inp.value = '';
      setTimeout(() => push(reply(v).html, false), 350);
    };
    fab.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden && !msgs.children.length)
        push(reply('hello').html, false);
    });
    panel.querySelector('#asstClose').addEventListener('click', () => panel.hidden = true);
    panel.querySelector('#asstSend').addEventListener('click', send);
    panel.querySelector('#asstText').addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  }
  return { mount, reply };
})();
window.Assistant = Assistant;
