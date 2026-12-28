/* =========================================================================
   Blair's Biltong — boss dashboard
   Talks to /api/boss (stock, batches, supplies, numbers) and /api/orders +
   /api/mark-shipped (dispatch). Same password for all of it.
   ========================================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = c => (c < 0 ? '−$' : '$') + (Math.abs(c) / 100).toFixed(2);
const money0 = c => '$' + Math.round(c / 100).toLocaleString('en-NZ');
const n1 = n => (Math.round(n * 10) / 10).toLocaleString('en-NZ');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const D = s => new Date(s + 'T12:00:00');
const niceDate = s => s ? D(s).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' }) : '—';
const shortDate = s => s ? D(s).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' }) : '—';
const daysUntil = s => Math.round((D(s) - D(state.data?.today || new Date().toISOString().slice(0, 10))) / 864e5);
const ago = iso => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); if (h < 24) return h + ' h ago';
  const d = Math.round(h / 24); return d < 7 ? d + ' d ago' : new Date(iso).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' });
};
const CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
const TITLES = { today: 'Today', orders: 'Orders', stock: 'Stock', batches: 'Batches', safety: 'Safety', numbers: 'Numbers' };
// Two home-screen apps share this script: Dispatch (dispatch.html: today, orders, stock, numbers)
// and Batch & Safety (safety.html: kitchen, batches, safety). A link to a tab that lives in the
// other app opens that app on that tab.
const MODE = window.APP_MODE === 'kitchen' ? 'kitchen' : 'boss';
const APPS = {
  boss: { page: 'dispatch.html', name: 'Dispatch', tabs: ['today', 'orders', 'stock', 'numbers'] },
  kitchen: { page: 'safety.html', name: 'Batch & Safety', tabs: ['today', 'batches', 'safety'] }
};
const APP = APPS[MODE], OTHER = APPS[MODE === 'boss' ? 'kitchen' : 'boss'];
if (MODE === 'kitchen') TITLES.today = 'Kitchen';
const setBadge = (id, n) => { const b = document.getElementById(id); if (b) { b.textContent = n; b.classList.toggle('hide', !n); } };
const ICON = {
  temp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M10 4.5a2 2 0 0 1 4 0v9.3a4 4 0 1 1-4 0z"/><path d="M12 10v6"/></svg>',
  clean: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16"/><path d="M7 20l1.5-7h7L17 20"/><path d="M10 13V5a2 2 0 0 1 4 0v8"/></svg>',
  gauge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4.5 17a8 8 0 1 1 15 0"/><path d="m12 13 3.5-4"/><circle cx="12" cy="13.5" r="1.3"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2 19.5 6v5.6c0 4.4-3.1 8.1-7.5 9.2-4.4-1.1-7.5-4.8-7.5-9.2V6z"/><path d="m8.8 12.2 2.3 2.3 4.3-4.6"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4 21 19.5H3z"/><path d="M12 10v4.5M12 17.2v.1"/></svg>'
};
const STATUS = { marinating: 'Marinating', drying: 'Drying', ready: 'Ready to pack', packed: 'Packed', closed: 'Closed' };
const STEP = { marinating: 0, drying: 1, ready: 2, packed: 3, closed: 3 };
const AUTO_USE = { '': 'Not automatic', 'raw-kg': 'Per kg of raw meat', 'bag-50': 'Each 50 g bag', 'bag-100': 'Each 100 g bag', 'bag-200': 'Each 200 g bag', 'bag-500': 'Each 500 g bag', 'bag-100+': 'Each bag of 100 g or more', 'bag-any': 'Every bag' };

let key = '';
try { key = localStorage.getItem('bb-dispatch') || ''; } catch {}
const state = { tab: 'today', data: null, noDb: false, orders: null, ordersErr: '', stockSeg: 'bags', period: 'd30', loading: false };
try { const t = sessionStorage.getItem('bb-tab-' + MODE); if (APP.tabs.includes(t)) state.tab = t; } catch {}
{ const h = location.hash.slice(1).split('&'), t = h[0];
  if (APP.tabs.includes(t)) { state.tab = t; for (const kv of h.slice(1)) { const [k, v] = kv.split('='); if (k === 'seg') state.stockSeg = v; if (k === 'oseg') state.ordersSeg = v; } }
  if (location.hash) history.replaceState(null, '', location.pathname); }

// Never leaves a button stuck: offline, dropped connection or a hung request all come back as a normal error.
async function api(path, opts = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
  let res;
  try {
    res = await fetch(path, { ...opts, signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-dispatch-key': key, ...(opts.headers || {}) } });
  } catch (e) {
    const error = e.name === 'AbortError'
      ? 'That took too long. It may or may not have saved, so check before trying again.'
      : navigator.onLine === false
        ? 'No internet connection. Nothing was saved. Connect and try again.'
        : 'Couldn’t reach the server. Check your connection and try again.';
    return { status: 0, ok: false, offline: true, data: { error } };
  } finally { clearTimeout(timer); }
  let data = {}; try { data = await res.json(); } catch {}
  return { status: res.status, ok: res.ok, data };
}
const post = body => api('/api/boss', { method: 'POST', body: JSON.stringify(body) });

/* ------------------------------------------------------------------ loading */
async function loadBoss() {
  const r = await api('/api/boss');
  if (r.status === 401) { logout('Wrong password.'); return false; }
  if (r.status === 503 && r.data.error === 'no_db') { state.noDb = true; state.data = null; return true; }
  if (!r.ok) { toast(r.data.error || 'Couldn’t load the dashboard.', true); return true; }
  state.noDb = false; state.data = r.data; return true;
}
// Lara's HQ: what you owe her and what's on her rack (same password works there in Boss mode).
async function loadCrew() {
  const r = await api('/api/crew?summary=1');
  if (r.ok) { state.crew = r.data; if (state.tab === 'today' && MODE === 'boss') render(); }
}
async function settleLara() {
  const ids = (state.crew?.owed || []).map(x => x.id); if (!ids.length) return;
  const r = await api('/api/crew', { method: 'POST', body: JSON.stringify({ action: 'spend-settle', ids }) });
  toast(r.ok ? r.data.msg : (r.data.error || 'Couldn’t save'), !r.ok); loadCrew();
}
function laraCard() {
  const c = state.crew; if (!c) return '';
  return `<div class="sec"><h2>Lara</h2><a href="lara.html">Open Lara’s HQ ›</a></div>
  <div class="card">
    ${c.owedCents ? `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px"><span class="muted">You owe Lara</span>
      <b style="font:600 26px/1 Oswald,sans-serif;color:var(--warn)">${money(c.owedCents)}</b></div>
      <div class="list" style="margin:10px 0">${c.owed.map(x => `<div class="it" style="padding:6px 0"><span class="main"><span class="t">${esc(x.what)}</span><span class="d">${esc(x.supplier || '')}</span></span><span class="end">${money(x.cents)}</span></div>`).join('')}</div>
      <button class="btn sec2 full" data-do="lara-paid">I’ve paid her ${money(c.owedCents)}</button>`
    : `<div class="muted">All square with Lara.</div>`}
    <div class="tiny faint" style="margin-top:10px">${c.openJobs} job${c.openJobs === 1 ? '' : 's'} on her rack · ${c.doneThisWeek} done this week${c.questions ? ` · <b style="color:var(--warn)">${c.questions} question${c.questions > 1 ? 's' : ''} waiting</b>` : ''}</div>
  </div>`;
}
async function loadOrders() {
  const r = await api('/api/orders');
  if (r.status === 401) { logout('Wrong password.'); return; }
  if (!r.ok) { state.ordersErr = r.data.error || 'Couldn’t load orders.'; state.orders = state.orders || []; }
  else { state.ordersErr = ''; state.orders = r.data.orders; }
  setBadge('shipBadge', state.orders.filter(o => !o.shippedAt).length);
  render();
}
async function loadAll(first) {
  if (state.loading) return; state.loading = true;
  $('#refresh').classList.add('spin');
  const okBoss = await loadBoss();
  if (okBoss === false) { state.loading = false; $('#refresh').classList.remove('spin'); return; }
  state.direct = null; state.suppliers = null;
  showApp(); render();
  if (MODE === 'kitchen') { if (state.data) await loadSafety(); render(); $('#refresh').classList.remove('spin'); state.loading = false; return; }
  if (state.data) { loadSafety(); loadCrew(); }
  await loadOrders();
  $('#refresh').classList.remove('spin'); state.loading = false;
  // Catch any paid orders the webhook missed, then refresh if it found some.
  if (first && state.data) {
    const s = await post({ action: 'sync-orders' });
    if (s.ok && s.data.added) toast(`Picked up ${plural(s.data.added, 'order')} from Stripe`);
    if (s.ok && (s.data.added || s.data.money?.added || s.data.money?.updated)) await refreshBoss();
  }
}
async function refreshBoss() { await loadBoss(); render(); }

function showApp() {
  $('#login').classList.add('hide'); $('#view').classList.remove('hide'); $('#tabs').classList.remove('hide');
  $('#refresh').classList.remove('hide'); $('#settingsBtn').classList.toggle('hide', !state.data); $('#switchApp')?.classList.remove('hide');
}

/* ------------------------------------------------------------------ render */
function setTab(t, extra = {}) {
  if (!APP.tabs.includes(t)) {
    if (!OTHER.tabs.includes(t)) return;
    const q = Object.entries(extra).filter(([, v]) => v).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
    location.href = OTHER.page + '#' + t + q; return;
  }
  state.tab = t; try { sessionStorage.setItem('bb-tab-' + MODE, t); } catch {}
  window.scrollTo(0, 0); render();
}
function render() {
  $('#title').textContent = TITLES[state.tab];
  $$('nav.tabs button').forEach(b => b.dataset.tab === state.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const v = $('#view');
  if (state.tab === 'orders') { v.innerHTML = viewOrders(); return; }
  if (state.noDb) { v.innerHTML = setupCard(); return; }
  if (!state.data) { v.innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>'; return; }
  v.innerHTML = { today: MODE === 'kitchen' ? viewKitchen : viewToday, stock: viewStock, batches: viewBatches, safety: viewSafety, numbers: viewNumbers }[state.tab]();
  setBadge('fsBadge', (state.data.safety?.due.length || 0) + (state.data.safety?.openCorrective.length || 0));
}

function setupCard() {
  return `<div class="card"><h2 style="font:600 18px/1.2 Oswald,sans-serif;letter-spacing:.05em;text-transform:uppercase;margin:0 0 8px">Connect the database</h2>
    <p class="muted" style="margin:0 0 12px">Stock, batches and numbers need a small database. In Vercel, open your project, go to <b>Storage</b>, add a <b>Neon</b> Postgres database and connect it to this project. Then push again or redeploy.</p>
    <p class="muted small" style="margin:0">Orders and dispatch work in the meantime.</p>
    <button class="btn sec2 full mt" data-tab-go="orders">Go to orders</button></div>`;
}

/* ================================================================== TODAY */
function viewToday() {
  const d = state.data, n = d.numbers;
  const toShip = state.orders ? state.orders.filter(o => !o.shippedAt).length : null;
  const bags = d.products.reduce((a, p) => a + Math.max(0, p.onHand), 0);
  const inProg = d.batches.filter(b => ['marinating', 'drying', 'ready'].includes(b.status));
  const fc = n.forecast;
  let h = `<div class="hello">${D(d.today).toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' })}</div>${kitchenSummary(inProg)}
  <div class="grid2">
    <button class="stat" data-tab-go="orders"><span class="k">To ship</span><span class="v">${toShip == null ? '…' : toShip}</span><span class="s">${toShip ? 'Posted orders waiting' : 'All caught up'}</span></button>
    <button class="stat" data-tab-go="numbers"><span class="k">Last 7 days</span><span class="v">${money0(n.d7.cents)}</span><span class="s">${plural(n.d7.units, 'bag')} sold</span></button>
    <button class="stat" data-tab-go="stock"><span class="k">Bags on hand</span><span class="v">${bags}</span><span class="s">${d.settings.live ? 'Live on the shop' : 'Not live on shop yet'}</span></button>
    <button class="stat" data-tab-go="numbers"><span class="k">Next batch</span><span class="v ${fc?.overdue ? 'warn-t' : ''}" style="${fc ? 'font-size:21px;padding-top:4px' : ''}">${fc ? (fc.overdue ? 'Start now' : niceDate(fc.startBy)) : '—'}</span><span class="s">${fc ? `Stock lasts ~${fc.daysLeft} days` : 'Needs a few weeks of sales'}</span></button>
  </div>`;

  h += laraCard();

  const shown = d.alerts.filter(a => !a.snoozedUntil), noted = d.alerts.filter(a => a.snoozedUntil);
  if (shown.length || noted.length) {
    h += `<div class="sec"><h2>Needs attention</h2>${noted.length ? `<button class="link" data-do="show-noted">${state.showNoted ? 'Hide' : 'Show'} ${noted.length} noted</button>` : ''}</div>`;
    const list = shown.slice(0, 10).concat(state.showNoted ? noted : []);
    h += list.length ? `<div class="card flush list">${list.map(alertRow).join('')}</div>` : '<div class="card empty">All clear.</div>';
  }

  h += `<div class="sec"><h2>Recent activity</h2></div>` + activityList(d.recent.slice(0, 10));
  return h;
}

/* ---------- Dispatch's window into the kitchen: one card, tap to open Batch & Safety ---------- */
function kitchenSummary(inProg) {
  const sf = state.data.safety || {}, due = sf.due?.length || 0, ca = sf.openCorrective?.length || 0;
  const line = inProg.length ? inProg.map(b => `${esc(b.code)} · ${STATUS[b.status].toLowerCase()}`).join(', ') : 'No batch on the go';
  const flags = [due && `<b style="color:var(--warn)">${plural(due, 'check')} due</b>`, ca && `<b style="color:var(--bad)">${plural(ca, 'open corrective action')}</b>`].filter(Boolean).join(' · ');
  return `<a class="card kitchen-link" href="safety.html"><span class="ql-i" style="color:var(--ok)">${ICON.shield}</span>
    <span class="main"><span style="display:block;font-weight:600">Batch &amp; Safety</span><span class="small muted">${line}${flags ? '<br>' + flags : ''}</span></span>${CHEV}</a>`;
}

function activityList(rows) {
  if (!rows.length) return `<div class="card empty">Nothing recorded yet. Pack a batch or do a stocktake to get started.</div>`;
  return `<div class="card flush list">${rows.map(m => {
    const canUndo = !['online', 'packed'].includes(m.reason);
    const who = m.customer ? esc(m.customer.split(' · ')[0]) : '';
    return `<div class="it"><span class="main"><span class="t">${m.qty > 0 ? '+' : '−'}${Math.abs(m.qty)} ${esc(m.label)}</span>
      <span class="d">${esc(m.reasonLabel)}${m.code ? ' · ' + esc(m.code) : ''}${who ? ' · ' + who : ''}${m.note ? ' · ' + esc(m.note) : ''}</span></span>
      <span class="end"><span class="tiny faint">${ago(m.at)}</span>${canUndo ? `<br><button class="btn quiet sm" style="min-height:26px;padding:0;font-size:12.5px" data-do="undo" data-id="${m.id}">Undo</button>` : ''}</span></div>`;
  }).join('')}</div>`;
}


/* ---------- needs-attention rows: tap to go there, or deal with it in place ---------- */
function alertRow(a) {
  const go = `data-tab-go="${a.tab === 'supplies' ? 'stock' : a.tab}" ${a.tab === 'supplies' ? 'data-seg="supplies"' : ''} ${a.seg ? `data-oseg="${a.seg}"` : ''}`;
  let actions = '';
  if (a.snoozedUntil) actions = `<button class="btn quiet sm al-btn" data-do="alert-unsnooze" data-key="${esc(a.key)}">Show</button>`;
  else if (a.kind === 'reorder') actions = `<button class="btn sec2 sm al-btn" data-do="supply-ordered" data-id="${a.supplyId}">Ordered</button>`;
  else if (a.kind === 'onorder') actions = `<button class="btn sm al-btn" data-do="supply-arrived" data-id="${a.supplyId}">Arrived</button>`;
  else if (!a.fixed) actions = `<button class="btn quiet sm al-btn" data-do="alert-snooze" data-key="${esc(a.key)}">Noted</button>`;
  const sub = a.snoozedUntil ? `<span class="d">Noted · back ${new Date(a.snoozedUntil).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' })} if still true</span>` : '';
  return `<div class="it al ${a.snoozedUntil ? 'al-noted' : ''}"><span class="dot ${a.level}"></span>
    <button class="main al-go" ${go}><span class="d" style="color:var(--ink);font-size:14px">${esc(a.text)}</span>${sub}</button>${actions}</div>`;
}

/* ================================================================== ORDERS */
function viewOrders() {
  const seg = state.ordersSeg || 'board';
  if (seg === 'direct') return ordersSegBar() + viewDirect();
  if (seg === 'rfk') return ordersSegBar() + viewPartner();
  if (seg === 'suppliers') return ordersSegBar() + viewSuppliers();
  if (seg === 'website') return ordersSegBar() + viewWebsite();
  return ordersSegBar() + viewBoard();
}
function viewWebsite() {
  if (!state.orders) return '<div class="skel"></div><div class="skel"></div>';
  const todo = state.orders.filter(o => !o.shippedAt), done = state.orders.filter(o => o.shippedAt);
  return `${state.ordersErr ? `<div class="note" style="margin-bottom:12px">${esc(state.ordersErr)}</div>` : ''}
  <div class="sec" style="margin-top:4px"><h2>To ship</h2><span class="small muted">${todo.length ? plural(todo.length, 'order') : ''}</span></div>
  ${todo.length ? todo.map(orderCard).join('') : '<div class="card empty">Nothing waiting to ship.</div>'}
  <details class="more"><summary>Already shipped (${done.length})</summary>${done.length ? done.map(orderCard).join('') : '<div class="card empty">None yet.</div>'}</details>
  <details class="more"><summary>Email tools</summary><div class="card">
    <div class="muted small">Check the shipped email looks right without needing a real order.</div>
    <button class="btn sec2 mt" data-do="sample">Email me a sample</button><div class="msg" id="sampleMsg"></div></div></details>`;
}
function orderCard(o) {
  const shipped = !!o.shippedAt;
  const when = new Date(o.created * 1000).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' });
  const batches = (o.batches || []).map(b => `<span class="chip plain">${esc(b)}</span>`).join(' ');
  return `<div class="card order ${shipped ? 'shipped' : ''}" data-id="${esc(o.id)}">
    <div class="top"><span class="ref">#${esc(o.ref)}</span><span class="small muted">${when} · ${money(o.total)}</span></div>
    <div class="name">${esc(o.name || o.email)}</div>
    <ul>${o.items.map(i => `<li>${i.qty} × ${esc(i.desc)}</li>`).join('')}</ul>
    <div class="addr">${o.address.map(esc).join('<br>')}</div>
    ${batches ? `<div class="row mt small muted">From batch ${batches}</div>` : ''}
    ${shipped
      ? `<div class="row mt"><span class="chip ok">Shipped ${new Date(o.shippedAt).toLocaleDateString('en-NZ')}</span><span class="small muted">${esc(o.tracking || '')}</span></div>
         ${state.data ? `<div class="row mt postage-row"><span class="small muted">Postage</span>${o.postage != null ? `<b>${money(o.postage)}</b>` : '<span class="chip warn">Not entered</span>'}
           <input class="in post-in" inputmode="decimal" placeholder="${o.postage != null ? (o.postage / 100).toFixed(2) : '6.50'}" style="max-width:100px;min-height:38px;padding:6px 10px;margin-left:auto">
           <button class="btn sec2 sm" data-postage>${o.postage != null ? 'Change' : 'Save'}</button></div>` : ''}`
      : `<label class="f">NZ Post tracking number</label>
         <input class="in trk" placeholder="LY123456789NZ" autocapitalize="characters" autocomplete="off">
         ${state.data ? `<label class="f">Postage you paid ($)</label><input class="in post-in" inputmode="decimal" placeholder="6.50" style="max-width:160px"><p class="hint" style="margin-top:4px">For your profit numbers. Optional.</p>` : ''}
         <label class="f">Personal note (optional)</label>
         <textarea class="in note-in" placeholder="Threw in an extra 50 g, enjoy!"></textarea>
         <div class="btns mt"><button class="btn sec2" data-ship="test">Test to me</button><button class="btn" data-ship="send">Send to customer</button></div>
         <div class="msg"></div>
         <button class="btn quiet" data-ship="mark">Already sent — mark shipped (no email)</button>`}
  </div>`;
}
async function shipAction(btn) {
  const el = btn.closest('.order'), msg = $('.msg', el);
  const tracking = $('.trk', el).value.trim(), note = $('.note-in', el).value.trim(), act = btn.dataset.ship;
  if (act !== 'mark' && !tracking) { msg.className = 'msg bad'; msg.textContent = 'Add the tracking number first.'; return; }
  if ((act === 'send' || act === 'mark') && !arm(btn, act === 'send' ? 'Tap again to send' : 'Tap again to mark shipped (no email)', act === 'send' ? 'btn dark' : null)) return;
  $$('button', el).forEach(b => b.disabled = true);
  msg.className = 'msg'; msg.textContent = 'Sending…';
  const postage = $('.post-in', el)?.value.trim() || '';
  const r = await api('/api/mark-shipped', { method: 'POST', body: JSON.stringify({ sessionId: el.dataset.id, tracking, note, postage: act === 'test' ? '' : postage, test: act === 'test', markOnly: act === 'mark' }) });
  $$('button', el).forEach(b => b.disabled = false);
  if (r.ok) {
    msg.className = 'msg ok';
    msg.textContent = act === 'test' ? `Test sent to ${r.data.sentTo}.` : act === 'mark' ? 'Marked as shipped. No email sent.' : `Sent to ${r.data.sentTo}. Marked as shipped.`;
    if (act !== 'test') setTimeout(loadOrders, 1400);
  } else {
    msg.className = 'msg bad';
    msg.textContent = r.data.error === 'already_shipped' ? 'This order was already marked shipped.' : (r.data.error || 'Something went wrong.');
  }
}

/* Two taps for anything that can't be taken back: the first tap arms it. */
function arm(btn, text, cls) {
  if (btn.dataset.armed) { delete btn.dataset.armed; return true; }
  const was = { cls: btn.className, txt: btn.innerHTML };
  btn.dataset.armed = '1'; btn.textContent = text; if (cls) btn.className = cls + (was.cls.includes('full') ? ' full' : '');
  setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.className = was.cls; btn.innerHTML = was.txt; } }, 4500);
  return false;
}

/* ================================================================== STOCK */
function stateOf(p, live) {
  if (p.hidden) return 'off';
  if (p.onHand <= 0) return 'out';
  if (p.onHand <= p.lowAt) return 'low';
  return '';
}
function viewStock() {
  const d = state.data;
  let h = `<div class="seg" role="group"><button data-seg="bags" aria-pressed="${state.stockSeg === 'bags'}">Bags</button><button data-seg="supplies" aria-pressed="${state.stockSeg === 'supplies'}">Supplies</button></div>`;
  if (state.stockSeg === 'supplies') return h + viewSupplies();
  if (!d.settings.live) h += `<div class="note" style="margin-bottom:12px">The shop is still using the sold-out switches in the code. Once you’ve counted your bags, turn on <b>live stock</b> in Settings and the shop will follow these numbers.</div>`;
  h += `<div class="btns" style="margin-bottom:14px"><button class="btn" data-do="adjust">Record in / out</button><button class="btn sec2" data-do="stocktake">Stocktake</button></div>`;
  for (const f of d.flavours) {
    const ps = d.products.filter(p => p.flavour === f.id);
    const total = ps.reduce((a, p) => a + Math.max(0, p.onHand), 0);
    const allOut = ps.every(p => p.hidden || p.onHand <= 0);
    h += `<div class="card"><div class="flav-head"><h3>${esc(f.label)}</h3>
      <span class="row">${d.waitlist[f.id] ? `<span class="chip gold">${d.waitlist[f.id]} waiting</span>` : ''}<span class="chip ${allOut ? 'bad' : 'ok'}">${allOut ? 'Sold out' : plural(total, 'bag')}</span></span></div>
      <div class="grid3">${ps.map(p => {
        const pace = d.numbers.pace[p.sku];
        const sub = p.hidden ? 'Hidden' : p.reserved ? `${p.reserved} held for orders` : pace?.daysLeft != null && p.onHand > 0 ? (pace.daysLeft < 2 ? 'Last few' : `~${pace.daysLeft} days`) : (d.sizes.find(z => z.grams === p.grams)?.label || '');
        return `<button class="tile ${stateOf(p)}" data-do="sku" data-sku="${p.sku}"><div class="g">${p.grams}G</div><div class="n">${p.onHand}</div><div class="l">${esc(sub)}</div></button>`;
      }).join('')}</div></div>`;
  }
  h += `<div class="card"><div class="between"><span class="muted small">Stock value at shop prices</span><b>${money0(d.numbers.stockValue)}</b></div>
    <div class="between mt"><span class="muted small">Last stocktake</span><b>${d.settings.lastStocktake ? niceDate(d.settings.lastStocktake) : 'Not yet'}</b></div></div>`;
  return h;
}

function viewSupplies() {
  const d = state.data;
  let h = `<button class="btn sec2 full" data-do="supply-new" style="margin-bottom:14px">${PLUS} Add a supply</button>`;
  for (const [cat, label] of [['packaging', 'Packaging'], ['ingredient', 'Ingredients'], ['other', 'Other']]) {
    const rows = d.supplies.filter(s => s.category === cat);
    if (!rows.length) continue;
    h += `<div class="sec"><h2>${label}</h2></div><div class="card flush list">${rows.map(s => {
      const counted = s.on_hand > 0 || s.cost_cents != null || s.reorder_at != null;
      let chip = '', cls = 'ok', pct = 100;
      const onOrd = state.data.settings.onOrder?.[s.id];
      if (onOrd) chip = '<span class="chip gold">On order</span>';
      if (s.on_hand < 0) { chip = '<span class="chip plain">Count needed</span>'; cls = 'bad'; pct = 0; }
      else if (s.reorder_at != null) {
        pct = Math.min(100, s.on_hand / Math.max(1, s.reorder_at * 2) * 100);
        if (s.on_hand <= s.reorder_at) { if (!onOrd) chip = '<span class="chip warn">Reorder</span>'; cls = 'warn'; }
      } else if (!counted) chip = '<span class="chip plain">Not set up</span>';
      return `<button class="it" data-do="supply" data-id="${s.id}"><span class="main"><span class="t">${esc(s.name)}</span>
        <span class="d">${fmtQty(s.on_hand)} ${esc(s.unit)}${s.reorder_at != null ? ` · reorder at ${fmtQty(s.reorder_at)}` : ''}</span>
        ${s.reorder_at != null ? `<div class="bar ${cls}" style="margin-top:7px;max-width:220px"><i style="width:${pct}%"></i></div>` : ''}</span>
        <span class="end">${chip}</span>${CHEV}</button>`;
    }).join('')}</div>`;
  }
  h += `<p class="hint" style="margin:12px 4px">Pouches, labels and recipe ingredients come off automatically when you start and pack batches. Set a reorder level and you’ll get an email when one runs low.</p>`;
  return h;
}
const fmtQty = n => Number.isInteger(n) ? n.toLocaleString('en-NZ') : n1(n);

/* ================================================================== BATCHES */
function batchCard(b) {
  const fl = state.data.flavours.find(f => f.id === b.flavour)?.label || b.flavour;
  const open = ['marinating', 'drying', 'ready'].includes(b.status);
  const step = STEP[b.status];
  let body = '';
  if (open) {
    const released = state.data.safety?.batches?.[b.id]?.released;
    // Once the food safety record is released there's nothing left but counting bags.
    const next = released && b.status !== 'marinating' ? ['Pack bags', 'pack']
      : { marinating: ['Hung to dry', 'drying'], drying: ['Ready to pack', 'ready'], ready: ['Pack bags', 'pack'] }[b.status];
    const since = b.status === 'drying' && b.drying_on ? ` · day ${daysUntil(b.drying_on) * -1 + 1} of drying` : '';
    body = `<div class="steps">${[0, 1, 2, 3].map(i => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div>
      <div class="steps-l">${['Marinate', 'Dry', 'Ready', 'Packed'].map((l, i) => `<span class="${i === step ? 'on' : ''}">${l}</span>`).join('')}</div>
      <div class="small muted mt">${n1(b.raw_kg)} kg raw${b.cut ? ' ' + esc(b.cut.toLowerCase()) : ''} · started ${shortDate(b.started_on)}${since}</div>
      ${batchTimes(b)}
      ${b.status === 'marinating' ? `<button class="btn quiet sm" data-do="recipe" data-id="${b.id}" style="padding:0;min-height:30px;text-decoration:none;color:var(--gold-2);margin-right:14px">Recipe for ${n1(b.raw_kg)} kg ›</button>` : ''}
      ${(() => { const p = state.data.safety?.batches?.[b.id]; return p ? `<button class="btn quiet sm" data-do="fs-batch" data-id="${b.id}" style="padding:0;min-height:30px;text-decoration:none;color:${p.failed.length ? 'var(--bad)' : 'var(--gold-2)'}">Safety record: ${p.failed.length ? 'check failed' : p.done + ' of ' + p.total + ' done'} ›</button>` : ''; })()}
      <div class="btns mt"><button class="btn sec2" data-do="batch" data-id="${b.id}">Details</button>
      <button class="btn" data-do="${next[1] === 'pack' ? 'pack' : 'advance'}" data-id="${b.id}" data-to="${next[1]}">${next[0]}</button></div>`;
  } else {
    const left = b.remainingBags, total = b.packedBags;
    const bbDays = b.best_before ? daysUntil(b.best_before) : null;
    body = `<div class="small muted" style="margin-top:2px">Packed ${shortDate(b.packed_on)}${b.best_before ? ` · best before ${shortDate(b.best_before)}` : ''}${b.yieldPct ? ` · ${b.yieldPct}% yield` : ''}</div>
      <div class="between mt small"><span>${left} of ${total} bags left</span>${bbDays != null && left > 0 && bbDays <= state.data.settings.bestBeforeWarnDays ? `<span class="chip ${bbDays < 0 ? 'bad' : 'warn'}">${bbDays < 0 ? 'Past best-before' : bbDays + ' days to BB'}</span>` : ''}</div>
      <div class="bar" style="margin-top:7px"><i style="width:${total ? left / total * 100 : 0}%"></i></div>`;
  }
  return `<div class="card" ${open ? '' : `data-do="batch" data-id="${b.id}" role="button" tabindex="0" style="cursor:pointer"`}>
    <div class="between"><span class="code">${esc(b.code)}</span><span class="chip ${open ? 'gold' : b.status === 'closed' ? 'plain' : 'ok'}">${STATUS[b.status]}</span></div>
    <div class="btitle">${esc(fl)}</div>${body}</div>`;
}
function viewBatches() {
  const d = state.data;
  const open = d.batches.filter(b => ['marinating', 'drying', 'ready'].includes(b.status));
  const packed = d.batches.filter(b => b.status === 'packed');
  const closed = d.batches.filter(b => b.status === 'closed');
  let h = `<button class="btn full" data-do="start-batch" style="margin-bottom:8px">${PLUS} Start a batch</button>
    <div class="btns" style="margin-bottom:6px"><button class="btn sec2" data-do="recipe">Recipe</button><button class="btn sec2" data-do="labels">Labels</button></div>`;
  h += `<div class="sec"><h2>In progress</h2></div>` + (open.length ? open.map(batchCard).join('') : '<div class="card empty">No batch on the go.</div>');
  h += `<div class="sec"><h2>In stock</h2></div>` + (packed.length ? packed.map(batchCard).join('') : '<div class="card empty">Packed batches show here, with how many bags are left from each.</div>');
  if (closed.length) h += `<details class="more"><summary>Finished batches (${closed.length})</summary>${closed.map(batchCard).join('')}</details>`;
  return h;
}


/* ---------- batch timing: when it went in, when to be back ---------- */
function clockWhen(iso) {
  const d = new Date(iso), now = new Date();
  const t = d.toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' }).replace(' ', '').toLowerCase();
  const day = new Date(d.toDateString()), today = new Date(now.toDateString());
  const diff = Math.round((day - today) / 864e5);
  return diff === 0 ? `${t} today` : diff === 1 ? `${t} tomorrow` : diff === -1 ? `${t} yesterday` : `${d.toLocaleDateString('en-NZ', { weekday: 'short' })} ${t}`;
}
function untilText(iso) {
  const ms = new Date(iso) - Date.now();
  if (ms <= 0) return 'Ready now';
  if (ms > 36 * 36e5) { const dd = Math.floor(ms / 864e5), hh = Math.round((ms % 864e5) / 36e5); return `in ${dd} d${hh ? ' ' + hh + ' h' : ''}`; }
  const mins = Math.ceil(ms / 6e4), h = Math.floor(mins / 60), m = mins % 60;
  return `in ${h ? h + ' h' : ''}${h && m ? ' ' : ''}${m || !h ? m + ' min' : ''}`;
}
function sinceText(iso) {
  const h = (Date.now() - new Date(iso)) / 36e5;
  return h < 1 ? `${Math.round(h * 60)} min so far` : `${Math.floor(h)} h so far · day ${Math.floor(h / 24) + 1}`;
}
function batchTimes(b) {
  const t = state.data.safety?.batches?.[b.id]?.times || {};
  const minH = state.safety?.settings?.limits?.marinateMinH ?? 10;
  const mStart = t.marinate_start || b.marinate_at, dStart = t.drying_start || b.drying_at;
  const row = (label, value, chip) => `<div class="between" style="padding:5px 0"><span class="muted small">${label}</span><span class="row" style="gap:8px"><b class="small">${value}</b>${chip || ''}</span></div>`;
  if (b.status === 'marinating') {
    if (!mStart) return `<div class="timebox"><div class="between" style="padding:5px 0"><span class="muted small">Not in the marinade yet</span>
      <button class="btn quiet sm" data-do="fs-section" data-id="${b.id}" data-section="marinate_start" data-fromrecipe="1" style="padding:0;min-height:26px">Record it going in ›</button></div></div>`;
    const ready = new Date(new Date(mStart).getTime() + minH * 36e5).toISOString();
    return `<div class="timebox">${row('Into the marinade', clockWhen(mStart))}
      ${row(`Out from (${minH} h)`, clockWhen(ready), `<span class="chip ${new Date(ready) <= new Date() ? 'ok' : 'gold'}" data-until="${ready}">${untilText(ready)}</span>`)}</div>`;
  }
  if (b.status === 'drying') {
    if (!dStart) return `<div class="timebox"><button class="btn quiet sm" data-do="batch" data-id="${b.id}" style="padding:0;min-height:26px">Add the time it went on the dryer ›</button></div>`;
    const target = Number(b.drying_target_h) || state.data.settings.dryTargetHours || 96;
    const off = new Date(new Date(dStart).getTime() + target * 36e5).toISOString();
    return `<div class="timebox">${row('On the dryer', clockWhen(dStart))}${row('Drying', `<span data-since="${dStart}">${sinceText(dStart)}</span>`)}
      ${row(`Off around (${target} h)`, clockWhen(off), `<span class="chip ${new Date(off) <= new Date() ? 'bad' : 'gold'}" data-until="${off}" data-late="1">${new Date(off) <= new Date() ? 'Due now' : untilText(off)}</span>`)}</div>`;
  }
  if (b.status === 'ready' && t.drying_end) return `<div class="timebox">${row('Off the dryer', clockWhen(t.drying_end))}</div>`;
  return '';
}
// Keep the countdowns current while the app is open.
setInterval(() => {
  $$('[data-until]').forEach(el => {
    const done = new Date(el.dataset.until) <= new Date();
    el.textContent = done && el.dataset.late ? 'Due now' : untilText(el.dataset.until);
    if (done) el.className = el.dataset.late ? 'chip bad' : 'chip ok';
  });
  $$('[data-since]').forEach(el => { el.textContent = sinceText(el.dataset.since); });
}, 30000);

/* ================================================================== NUMBERS */
function viewNumbers() {
  const d = state.data, n = d.numbers, p = n[state.period];
  const days = { d7: 7, d30: 30, d90: 90 }[state.period];
  let h = `<div class="seg"><button data-period="d7" aria-pressed="${state.period === 'd7'}">7 days</button><button data-period="d30" aria-pressed="${state.period === 'd30'}">30 days</button><button data-period="d90" aria-pressed="${state.period === 'd90'}">90 days</button></div>
  <div class="grid2">
    <div class="stat"><span class="k">Sales</span><span class="v">${money0(p.cents)}</span><span class="s">${money0(p.cents / days)} a day</span></div>
    <div class="stat"><span class="k">Bags sold</span><span class="v">${p.units}</span><span class="s">${n1(p.grams / 1000)} kg of biltong</span></div>
  </div>`;

  const m = p.money;
  if (m && (m.orders || m.offline)) {
    const line = (label, v, opts = {}) => `<div class="between ${opts.cls || ''}" style="padding:7px 0;${opts.top ? 'border-top:1px solid var(--line);margin-top:4px;padding-top:11px' : ''}"><span class="${opts.strong ? '' : 'muted'}">${label}</span><b style="${opts.big ? 'font:600 22px/1 Oswald,sans-serif' : ''}">${v}</b></div>`;
    h += `<div class="sec"><h2>Money</h2><span class="small muted">${plural(m.orders, 'online order')}</span></div><div class="card">
      ${line('Online, what customers paid', money(m.online))}
      ${m.offline ? line('Honesty box, pickups, wholesale', money(m.offline)) : ''}
      ${line('Stripe fees', '−' + money(m.fees) + (m.feesPending ? ` <span class="faint small">(${m.feesPending} pending)</span>` : ''))}
      ${line('Received', money(m.received), { top: true, strong: true })}
      ${line('Postage paid', '−' + money(m.postage))}
      ${m.productCost != null ? line('Cost to make the biltong', '−' + money(m.productCost)) : ''}
      ${m.profit != null ? line('Profit', `${money(m.profit)}${m.margin != null ? ` <span class="muted small">${m.margin}%</span>` : ''}`, { top: true, strong: true, big: true, cls: m.profit < 0 ? 'bad-t' : '' })
        : `<p class="hint">Profit shows once a packed batch has its meat cost entered.</p>`}
      ${m.postageMissing ? `<div class="note" style="margin-top:10px">${plural(m.postageMissing, 'posted order')} without postage entered. <button class="btn quiet sm" data-tab-go="orders" style="padding:0;min-height:24px">Add it on Orders ›</button></div>` : ''}
      <div class="grid2 mt">
        <div class="stat" style="padding:10px 12px"><span class="k">Average order</span><span class="v" style="font-size:19px">${m.avgOrder != null ? money(m.avgOrder) : '—'}</span></div>
        <div class="stat" style="padding:10px 12px"><span class="k">Average postage</span><span class="v" style="font-size:19px">${m.avgPostage != null ? money(m.avgPostage) : '—'}</span></div>
        <div class="stat" style="padding:10px 12px"><span class="k">Shipping charged</span><span class="v" style="font-size:19px">${money(m.shippingIn)}</span><span class="s">${m.postage ? `vs ${money(m.postage)} paid` : ''}</span></div>
        <div class="stat" style="padding:10px 12px"><span class="k">Discounts given</span><span class="v" style="font-size:19px">${money(m.discounts)}</span>${m.refunds ? `<span class="s">Refunds ${money(m.refunds)}</span>` : ''}</div>
      </div>
      <p class="hint">Online figures come straight from Stripe, so they match your Stripe account. Cost to make uses your recent batches’ cost per 100 g.</p></div>`;
  }

  const maxW = Math.max(1, ...n.weeks.map(w => w.cents));
  h += `<div class="sec"><h2>Weekly sales</h2><span class="small muted">last 12 weeks</span></div><div class="card"><div class="chart">${n.weeks.map((w, i) =>
    `<div class="c ${i === n.weeks.length - 1 ? 'now' : ''}" title="${money(w.cents)}"><i style="height:${Math.max(2, w.cents / maxW * 100)}%"></i><span>${i % 3 === 2 || i === n.weeks.length - 1 ? shortDate(w.start).replace(' ', '&nbsp;') : '&nbsp;'}</span></div>`).join('')}</div>
    <div class="between small muted mt"><span>Best week ${money0(maxW)}</span><span>This week ${money0(n.weeks[n.weeks.length - 1].cents)}</span></div></div>`;

  const skus = Object.entries(p.bySku).sort((a, b) => b[1] - a[1]);
  if (skus.length) {
    const top = skus[0][1];
    h += `<div class="sec"><h2>What’s selling</h2></div><div class="card">${skus.map(([sku, u]) => {
      const pr = d.products.find(x => x.sku === sku);
      return `<div class="hbar"><span>${esc(pr?.label || sku)}</span><b>${u}</b><div class="bar"><i style="width:${u / top * 100}%"></i></div></div>`;
    }).join('')}</div>`;
    const ch = Object.entries(p.byReason).sort((a, b) => b[1] - a[1]);
    const topc = ch[0][1];
    h += `<div class="sec"><h2>Where it sold</h2></div><div class="card">${ch.map(([r, u]) =>
      `<div class="hbar"><span>${esc(d.reasons.labels[r] || r)}</span><b>${plural(u, 'bag')}</b><div class="bar"><i style="width:${u / topc * 100}%;background:#8a7356"></i></div></div>`).join('')}
      <p class="hint">Bags by where they went. Honesty box counted at shop price, wholesale at the price you entered.</p></div>`;
  } else {
    h += `<div class="card empty mt">No sales recorded in this period yet.</div>`;
  }

  const fc = n.forecast;
  h += `<div class="sec"><h2>Planning</h2></div><div class="card">`;
  if (fc) {
    h += `<div class="between"><span class="muted">Start the next batch by</span><b class="${fc.overdue ? 'warn-t' : ''}">${fc.overdue ? 'Now' : niceDate(fc.startBy)}</b></div>
      <div class="between mt"><span class="muted">Stock runs out around</span><b>${niceDate(fc.runOut)}</b></div>
      <div class="between mt"><span class="muted">Selling per day</span><b>${fc.gramsPerDay} g</b></div>
      ${fc.rawKgFor14Days ? `<div class="between mt"><span class="muted">Raw meat for two weeks</span><b>${fc.rawKgFor14Days} kg</b></div>` : ''}
      <p class="hint">Based on the last 28 days of sales, your bags on hand and any batch already on the go.</p>`;
  } else h += `<p class="muted small" style="margin:0">Once a few weeks of sales are in, this tells you when to start the next batch and how much meat to buy.</p>`;
  h += `<table class="t mt2"><tr><th>Size</th><th>On hand</th><th>Per week</th><th>Lasts</th></tr>${d.products.filter(x => !x.hidden).map(x => {
    const pc = n.pace[x.sku];
    return `<tr><td>${esc(x.label)}</td><td>${x.onHand}</td><td>${pc.perDay ? n1(pc.perDay * 7) : '—'}</td><td>${pc.daysLeft != null ? pc.daysLeft + ' d' : '—'}</td></tr>`;
  }).join('')}</table></div>`;

  h += costSectionHtml();

  const hist = d.batches.filter(b => b.packedBags).slice(0, 8);
  if (hist.length) {
    h += `<div class="sec"><h2>Batch history</h2></div><div class="card"><table class="t"><tr><th>Batch</th><th>Raw</th><th>Bags</th><th>Loss</th><th>Yield</th></tr>${hist.map(b =>
      `<tr data-do="batch" data-id="${b.id}" style="cursor:pointer"><td><b>${esc(b.code)}</b></td><td>${n1(b.raw_kg)} kg</td><td>${b.packedBags}</td><td>${b.lossPct != null ? b.lossPct + '%' : '—'}</td><td>${b.yieldPct != null ? b.yieldPct + '%' : '—'}</td></tr>`).join('')}</table>
      <p class="hint">Loss is raw to dried weight. Yield is bagged weight out of raw weight.</p></div>`;
  }
  return h;
}

/* ================================================================ MONEY VISUALS */
const PART = {
  meat: ['Meat', '#5b3b22'], ingredients: ['Marinade & spice', '#b9873c'], packaging: ['Pouches & labels', '#dcc497'],
  power: ['Power', '#7d8a6a'], other: ['Extras', '#a3937c'], labour: ['Your time', 'hatch'],
  fees: ['Stripe fee', '#8a7356'], post: ['Postage', '#b8a88f'], profit: ['You keep', '#3d6a37'], loss: ['Loss', '#9a3324']
};
const swatch = k => PART[k][1] === 'hatch' ? 'repeating-linear-gradient(135deg,#c9b48f 0 3px,#efe5d2 3px 6px)' : PART[k][1];
/** One horizontal bar split into coloured parts. parts: [[key, cents]], total = 100% width. */
function stackBar(parts, total, cls = '') {
  const t = total || parts.reduce((a, [, v]) => a + Math.max(0, v), 0) || 1;
  return `<div class="stack ${cls}">${parts.filter(([, v]) => v > 0).map(([k, v]) =>
    `<i style="width:${Math.min(100, v / t * 100)}%;background:${swatch(k)}" title="${esc(PART[k][0])} ${money(v)}"></i>`).join('')}</div>`;
}
const legend = parts => `<div class="legend">${parts.filter(([, v]) => v > 0).map(([k, v]) =>
  `<span><i style="background:${swatch(k)}"></i>${esc(PART[k][0])}<b>${money(v)}</b></span>`).join('')}</div>`;

/** A bag's price split into what it costs and what you keep. */
function bagBar({ label, sub = '', price, cost, labour = 0, fee = 0, post = 0, withTime = true }) {
  const keep = price - cost - fee - post - (withTime ? labour : 0);
  const parts = [['meat', cost], ...(withTime ? [['labour', labour]] : []), ['fees', fee], ['post', post], [keep >= 0 ? 'profit' : 'loss', Math.abs(keep)]];
  const pct = price ? Math.round(keep / price * 100) : 0;
  return `<div class="bagm">
    <div class="between"><span><b>${esc(label)}</b>${sub ? ` <span class="muted small">${sub}</span>` : ''}</span><span class="muted small">sells for ${money(price)}</span></div>
    ${stackBar(parts, Math.max(price, price - keep), 'tall')}
    <div class="between small mt1"><span class="muted">Costs ${money(cost + fee + post + (withTime ? labour : 0))}</span><span class="${keep < 0 ? 'bad-t' : 'ok-t'}"><b>${keep < 0 ? 'Lose ' + money(-keep) : 'Keep ' + money(keep)}</b> · ${pct}%</span></div>
  </div>`;
}
const BAG_KEY = [['meat', 'To make'], ['labour', 'Your time'], ['fees', 'Stripe fee'], ['post', 'Postage'], ['profit', 'You keep']];
const bagKey = (withTime, online) => `<div class="legend">${BAG_KEY.filter(([k]) => (withTime || k !== 'labour') && (online || !['fees', 'post'].includes(k)))
  .map(([k, l]) => `<span><i style="background:${swatch(k)}"></i>${l}</span>`).join('')}</div>`;

/** Takings so far against what the batch cost, with the break-even line. */
function paybackBar(takings, cost) {
  const scale = Math.max(takings, cost, 1);
  const fill = Math.max(0, Math.min(takings, cost)) / scale * 100;
  const over = takings > cost ? (takings - cost) / scale * 100 : 0;
  return `<div class="payback"><i style="width:${fill}%"></i>${over ? `<i class="over" style="width:${over}%"></i>` : ''}<s style="left:${cost / scale * 100}%"></s></div>`;
}

const GAP_TEXT = { meat: 'Meat cost not entered', supplies: 'Some supplies have no price', rate: 'No hourly rate set', hours: 'Hours not entered' };

function batchMoneyHtml(b) {
  const e = b.econ; if (!e) return '';
  const d = state.data, cfg = d.numbers.costing || {};
  const parts = ['meat', 'ingredients', 'packaging', 'power', 'other', 'labour'].map(k => [k, e.parts[k]]);
  let h = `<label class="f">Money</label><div class="card mb0 moneyc">`;
  if (e.missing.length) h += `<div class="note mb">${e.missing.map(m => GAP_TEXT[m] + (m === 'supplies' ? ` (${esc(e.missingSupplies.slice(0, 3).join(', '))}${e.missingSupplies.length > 3 ? '…' : ''})` : '')).join(' · ')}.
    <button class="btn quiet sm" data-do="costs" style="padding:0;min-height:24px">Fill in costs ›</button></div>`;
  h += `<div class="between" style="align-items:flex-end"><div><span class="k">${e.estimate ? 'Expected cost' : 'Cost to make'}</span><span class="big">${money(e.cash)}</span></div>
      <div style="text-align:right">${e.per100g != null ? `<span class="big sm">${money(e.per100g)}</span><span class="k">per 100 g${e.estimate ? ' (est.)' : ''}</span>` : ''}</div></div>
    ${e.parts.labour ? `<div class="small muted">+ ${money(e.parts.labour)} of your time (${n1(e.hours)} h at ${money(cfg.labourCents)}/h)</div>` : ''}
    ${stackBar(parts, 0, 'tall mt')}${legend(parts)}`;

  const sizes = Object.entries(e.perBag).filter(([, p]) => p);
  if (sizes.length) {
    h += `<div class="sub">Per bag${e.estimate ? ', if packed as 100 g' : ''}</div>`;
    h += sizes.map(([g, p]) => bagBar({ label: `${g} g`, sub: e.estimate ? '' : `${e.left[g] || 0} of ${e.bags[g]} left`, price: p.price, cost: p.cash, labour: p.labour })).join('');
    h += bagKey(!!e.parts.labour, false) + `<p class="hint">Before Stripe fees and postage. Pouch and label costs go to the size that used them.</p>`;
  }
  if (!e.estimate) {
    h += `<div class="sub">Paid back</div>${paybackBar(e.takings, e.cash)}
      <div class="between small mt1"><span><b>${money(e.takings)}</b> <span class="muted">back of ${money(e.cash)}</span></span><b class="${e.takings >= e.cash ? 'ok-t' : ''}">${e.paidBack ?? 0}%</b></div>`;
    const ch = Object.entries(e.channels);
    if (ch.length) h += `<div class="grid2 mt">${ch.map(([k, c]) => `<div class="stat mstat"><span class="k">${esc(SALE_CH[k] || k)} · ${plural(c.units, 'bag')}</span>
      <span class="v ${c.profit < 0 ? 'bad-t' : ''}">${money(c.perBag)}</span><span class="s">kept per bag after ${k === 'online' ? 'fees and postage' : 'costs'}</span></div>`).join('')}</div>`;
    h += `<div class="grid2 mt">
      <div class="stat mstat"><span class="k">Profit so far</span><span class="v ${e.profit < 0 ? 'bad-t' : ''}">${money(e.profit)}</span><span class="s">${plural(e.soldUnits, 'bag')} sold${e.parts.labour ? ` · ${money(e.profitFull)} after your time` : ''}</span></div>
      <div class="stat mstat"><span class="k">If the rest sells</span><span class="v ${e.projected < 0 ? 'bad-t' : ''}">${money(e.projected)}</span><span class="s">${plural(e.leftBags, 'bag')} left at shop price${e.parts.labour ? ` · ${money(e.projectedFull)} after your time` : ''}</span></div></div>`;
    if (e.given.units) h += `<p class="hint">${plural(e.given.units, 'bag')} given away, eaten or wasted: ${money(e.given.cost)} of cost.</p>`;
    if (e.flags.includes('postage')) h += `<p class="hint">Some posted orders have no postage entered yet, so profit is a little high.</p>`;
  } else {
    h += `<p class="hint">Expected from ${n1(b.raw_kg)} kg raw at your average yield. Real figures once it’s packed.</p>`;
  }
  return h + `</div>`;
}
const SALE_CH = { online: 'Website', pickup: 'In person', wholesale: 'Wholesale', honesty: 'Honesty box' };

function gapCount(g) {
  const items = [['rate', g.rate], ['hours', g.hours], ...g.supplies.map(s => ['s', 1]), ...g.meat.map(m => ['m', 1])];
  return items.filter(([, v]) => v).length;
}

function costSectionHtml() {
  const d = state.data, n = d.numbers, m = n.margin, g = n.gaps, cfg = n.costing || {};
  const withTime = state.withTime ?? !!cfg.labourCents;
  const online = (state.mchan || 'online') === 'online';
  let h = `<div class="sec"><h2>Cost and margin</h2><button class="link" data-do="costs">My costs ›</button></div>`;
  const left = g ? gapCount(g) : 0;
  if (left) {
    const total = 2 + d.supplies.length + d.batches.filter(b => b.status !== 'closed').length;
    h += `<button class="card full todo" data-do="costs"><div class="between"><b>Finish your costs</b><span class="chip gold">${left} to go</span></div>
      <div class="bar mt1"><i style="width:${Math.max(4, (1 - left / Math.max(total, left)) * 100)}%"></i></div>
      <span class="small muted">${[g.rate && 'your hourly rate', g.hours && 'hours per batch', g.supplies.length && (g.supplies.length === 1 ? '1 supply' : g.supplies.length + ' supplies') + ' without a price', g.meat.length && 'meat cost on ' + g.meat.map(x => x.code).join(', ')].filter(Boolean).join(' · ')}</span></button>`;
  }
  if (!m?.sizes) {
    h += `<div class="card"><p class="muted small" style="margin:0">Once a packed batch has its meat cost entered, you’ll see what each bag costs and what you keep here.</p></div>`;
  } else {
    h += `<div class="card"><div class="seg sm"><button data-mchan="online" aria-pressed="${online}">Website</button><button data-mchan="direct" aria-pressed="${!online}">Direct & wholesale</button></div>
      ${cfg.labourCents ? `<button class="tog ${withTime ? 'on' : ''}" data-withtime><span></span>Count my time</button>` : ''}
      ${m.sizes.map(s => bagBar({ label: `${s.grams} g`, sub: d.sizes.find(z => z.grams === s.grams)?.label || '', price: s.price, cost: s.cash, labour: s.labour,
        fee: online ? s.fee : 0, post: online ? s.post : 0, withTime })).join('')}
      ${bagKey(withTime, online)}
      <p class="hint">Costs from ${m.costedBatches.join(', ')}. ${online ? `Website takes off Stripe (${m.feePct}% so far) and postage beyond what customers pay for shipping (${money(m.netPostOrder)} an order).` : 'Shop price with no fees or postage. Use the planner to try wholesale prices.'}</p>
      <button class="btn sec2 full mt" data-do="planner">Price planner</button></div>`;
  }

  const hist = d.batches.filter(b => b.econ && !b.econ.estimate && b.packedBags).slice(0, 6);
  if (hist.length) {
    const maxC = Math.max(1, ...hist.map(b => b.econ.per100g || 0));
    h += `<div class="sec"><h2>Batches compared</h2><span class="small muted">cost per 100 g</span></div><div class="card flush list">${hist.map(b => {
      const e = b.econ, fl = d.flavours.find(f => f.id === b.flavour)?.label || '';
      return `<button class="it bc" data-do="batch" data-id="${b.id}"><span class="main">
        <span class="t">${esc(b.code)} <span class="muted small">${esc(fl)} · ${b.yieldPct ?? '—'}% yield</span></span>
        <span class="bar"><i style="width:${e.per100g && e.complete ? e.per100g / maxC * 100 : 0}%;background:#5b3b22"></i></span>
        <span class="d">${e.complete ? `${money(e.per100g)} per 100 g · paid back ${e.paidBack}%` : 'Meat cost not entered'}</span></span>
        <span class="end"><b class="${e.projected < 0 ? 'bad-t' : 'ok-t'}">${e.complete ? money(e.projected) : '—'}</b><span class="small muted">profit if all sell</span></span></button>`;
    }).join('')}</div>`;
  }

  const ch = Object.values(m?.channels || {}).filter(c => c.units);
  if (ch.length) {
    const top = Math.max(1, ...ch.map(c => Math.abs(c.perBag)));
    h += `<div class="sec"><h2>Where you make the most</h2></div><div class="card">${ch.sort((a, b) => b.perBag - a.perBag).map(c =>
      `<div class="hbar"><span>${esc(c.label)} <span class="muted small">${plural(c.units, 'bag')} · ${c.pct}%</span></span><b class="${c.perBag < 0 ? 'bad-t' : ''}">${money(c.perBag)} a bag</b>
        <div class="bar"><i style="width:${Math.abs(c.perBag) / top * 100}%;background:${c.perBag < 0 ? 'var(--bad)' : 'var(--ok)'}"></i></div></div>`).join('')}
      <p class="hint">What each sale left you after its own costs, fees and postage, from batches with costs entered.</p></div>`;
  }

  h += `<div class="sec"><h2>Running costs</h2><button class="link" data-do="costs">Edit ›</button></div><div class="card">`;
  if (m?.overheadMonth) {
    const sold = n.d30.units, need = m.breakEvenBags;
    h += `<div class="between" style="align-items:flex-end"><div><span class="k">Every month</span><span class="big">${money0(m.overheadMonth)}</span></div>
      ${need ? `<div style="text-align:right"><span class="big sm">${need}</span><span class="k">bags a month to cover it</span></div>` : ''}</div>
      ${need ? `<div class="payback mt"><i style="width:${Math.min(100, sold / Math.max(need, sold) * 100)}%"></i>${sold > need ? `<i class="over" style="width:${(sold - need) / sold * 100}%"></i>` : ''}<s style="left:${need / Math.max(need, sold) * 100}%"></s></div>
      <div class="between small mt1"><span class="muted">${sold} sold in the last 30 days</span><b class="${sold >= need ? 'ok-t' : ''}">${sold >= need ? 'Covered' : (need - sold) + ' to go'}</b></div>` : ''}
      <p class="hint">${m.overheads.map(o => `${esc(o.name)} ${money(o.cents)}/${o.every}`).join(' · ')}${m.avgProfitBag != null ? `. You keep about ${money(m.avgProfitBag)} a bag.` : ''}</p>`;
  } else h += `<p class="muted small" style="margin:0">Add costs that don’t depend on batches (website, insurance, MPI fees once you register) to see how many bags a month cover them.</p>`;
  return h + `</div>`;
}

/* ---- my costs ---- */
function sheetCosts() {
  const d = state.data, g = d.numbers.gaps, cfg = d.numbers.costing || {};
  const v = c => c != null ? (c / 100).toFixed(2) : '';
  const ohRow = (o = {}) => `<div class="ohr"><input class="in" name="ohName" placeholder="What" value="${esc(o.name || '')}">
    <input class="in" name="ohAmt" inputmode="decimal" placeholder="$" value="${o.cents != null ? v(o.cents) : ''}">
    <select class="in" name="ohEvery">${['week', 'month', 'year'].map(x => `<option value="${x}" ${(o.every || 'month') === x ? 'selected' : ''}>${x}ly</option>`).join('')}</select>
    <button class="icon-btn x" data-ohdel aria-label="Remove">×</button></div>`;
  const perDefault = s => ({ pouches: 250, labels: 500, g: 1000, mL: 1000, kg: 1 }[s.unit] || 1);
  openSheet('My costs', `
    <p class="muted small" style="margin-top:0">Rough numbers are fine. Every batch and the margins update as soon as you save.</p>
    <label class="f">Your time</label><div class="card mb0">
      <div class="packrow" style="margin-top:0"><span>Hourly rate $</span><input class="in" name="labourRate" inputmode="decimal" placeholder="25.00" value="${v(cfg.labourCents)}"></div>
      <div class="packrow"><span>Usual hours per batch</span><input class="in" name="defaultHours" inputmode="decimal" placeholder="6" value="${cfg.defaultHours ?? ''}"></div>
      <p class="hint">Slicing, marinade, hanging, packing and cleaning up. You can change the hours on each batch.</p></div>
    <label class="f">Power</label><div class="card mb0">
      <div class="packrow" style="margin-top:0"><span>Cents per kWh</span><input class="in" name="powerCents" inputmode="decimal" placeholder="Blank for now" value="${cfg.powerCents ?? ''}"></div>
      <div class="packrow"><span>Dryer watts</span><input class="in" name="dryerWatts" inputmode="numeric" placeholder="e.g. 600" value="${cfg.dryerWatts ?? ''}"></div>
      <p class="hint">Leave blank while you’re not paying for power.</p></div>
    <label class="f">Running costs</label><div class="card mb0"><div id="ohList">${(cfg.overheads || []).map(ohRow).join('')}</div>
      <div class="choices mt" id="ohQuick">${['Website & domain', 'Insurance', 'MPI registration', 'Verifier visits', 'Phone', 'Kitchen hire'].filter(x => !(cfg.overheads || []).some(o => o.name.toLowerCase().startsWith(x.toLowerCase().split(' ')[0]))).map(x => `<button type="button" data-ohadd="${x}">+ ${x}</button>`).join('')}</div>
      <button class="btn quiet sm mt" data-ohadd="">+ Something else</button></div>
    <button class="btn full mt" id="saveCosts">Save</button><div class="err"></div>
    ${g.meat.length ? `<label class="f">Meat cost</label><div class="card mb0">${g.meat.map(b => `<div class="pr" data-bid="${b.id}"><span><b>${esc(b.code)}</b> <span class="muted small">${n1(b.rawKg)} kg raw</span></span>
      <input class="in" name="meat" inputmode="decimal" placeholder="$ total"><button class="btn sec2 sm" data-savemeat>Save</button></div>`).join('')}</div>` : ''}
    ${g.supplies.length ? `<label class="f">Supplies without a price</label><div class="card mb0">${g.supplies.map(s => `<div class="pr sp" data-sid="${s.id}">
      <span><b>${esc(s.name)}</b></span>
      <span class="spin"><input class="in" name="price" inputmode="decimal" placeholder="$"><span class="muted small">for</span><input class="in" name="per" inputmode="decimal" value="${perDefault(s)}"><span class="muted small">${esc(s.unit)}</span></span>
      <button class="btn sec2 sm" data-savesup>Save</button></div>`).join('')}
      <p class="hint">Type what you paid and how much you got, e.g. $70.25 for 250 pouches. Batches that already used it get costed too.</p></div>` : ''}
  `, root => {
    root.addEventListener('click', async e => {
      const add = e.target.closest('[data-ohadd]');
      if (add) { $('#ohList', root).insertAdjacentHTML('beforeend', ohRow({ name: add.dataset.ohadd })); if (add.dataset.ohadd) add.remove(); const ins = $$('#ohList .ohr', root).pop(); $(add.dataset.ohadd ? '[name=ohAmt]' : '[name=ohName]', ins).focus(); return; }
      const del = e.target.closest('[data-ohdel]'); if (del) { del.closest('.ohr').remove(); return; }
      const sm = e.target.closest('[data-savemeat]');
      if (sm) { const row = sm.closest('.pr'), val = $('[name=meat]', row).value; if (!val) return $('[name=meat]', row).focus();
        if (await act({ action: 'batch-update', id: +row.dataset.bid, fields: { meatCost: val } }, { close: false, btn: sm })) row.remove(); return; }
      const ss = e.target.closest('[data-savesup]');
      if (ss) { const row = ss.closest('.pr'), price = $('[name=price]', row).value; if (!price) return $('[name=price]', row).focus();
        if (await act({ action: 'supply-cost', id: +row.dataset.sid, price, per: $('[name=per]', row).value }, { close: false, btn: ss })) row.remove(); return; }
    });
    $('#saveCosts', root).onclick = e => act({
      action: 'costing-save', labourRate: $('[name=labourRate]', root).value, defaultHours: $('[name=defaultHours]', root).value,
      powerCents: $('[name=powerCents]', root).value, dryerWatts: $('[name=dryerWatts]', root).value,
      overheads: $$('.ohr', root).map(r => ({ name: $('[name=ohName]', r).value, amount: $('[name=ohAmt]', r).value, every: $('[name=ohEvery]', r).value }))
    }, { btn: e.target, errEl: $('.err', root) });
  });
}

/* ---- price planner ---- */
function sheetPlanner() {
  const d = state.data, m = d.numbers.margin, cfg = d.numbers.costing || {};
  if (!m?.sizes) return;
  let size = 100, chan = 'online', price = m.sizes.find(s => s.grams === 100).price, withTime = !!cfg.labourCents;
  openSheet('Price planner', `
    <label class="f">Bag</label>${choiceHtml('size', m.sizes.map(s => [s.grams, s.grams + ' g']), size)}
    <label class="f">Selling</label>${choiceHtml('chan', [['online', 'On the website'], ['direct', 'Direct or wholesale']], chan)}
    <label class="f">Price</label>
    <div class="pricer"><button type="button" data-p="-50">−</button><input class="in" name="price" inputmode="decimal"><button type="button" data-p="50">+</button></div>
    <div class="choices mt" id="disc">${[0, 10, 20, 30].map(p => `<button type="button" data-disc="${p}">${p ? p + '% off' : 'Shop price'}</button>`).join('')}</div>
    ${cfg.labourCents ? `<button class="tog ${withTime ? 'on' : ''} mt" data-tt><span></span>Count my time</button>` : ''}
    <div class="card mt" id="plan"></div>`, root => {
    const S = () => m.sizes.find(s => s.grams === size);
    const draw = () => {
      if (!$('#plan', root)) return;
      const s = S(), online = chan === 'online';
      const fee = online ? Math.round(price * m.feePct / 100) : 0, post = online ? Math.round(m.netPostOrder * price / Math.max(1, m.goodsPerOrder)) : 0;
      const keep = price - s.cash - fee - post - (withTime ? s.labour : 0);
      const bags100 = keep > 0 ? Math.ceil(10000 / keep) : null;
      $('#plan', root).innerHTML = bagBar({ label: `${size} g at ${money(price)}`, price, cost: s.cash, labour: s.labour, fee, post, withTime }) + bagKey(withTime, online) + `
        <div class="grid2 mt"><div class="stat mstat"><span class="k">You keep a bag</span><span class="v ${keep < 0 ? 'bad-t' : ''}">${money(keep)}</span><span class="s">${price ? Math.round(keep / price * 100) : 0}% of the price</span></div>
        <div class="stat mstat"><span class="k">For $100 profit</span><span class="v">${bags100 ?? '—'}</span><span class="s">${bags100 ? 'bags' : 'not at this price'}</span></div></div>
        ${m.overheadMonth && keep > 0 ? `<p class="hint">At this price, ${Math.ceil(m.overheadMonth / keep)} bags a month cover your running costs.</p>` : ''}
        <p class="hint">Lowest price that still pays you: <b>${money(Math.ceil((s.cash + (withTime ? s.labour : 0) + post) / (1 - (online ? m.feePct / 100 : 0))))}</b>.</p>`;
    };
    const setPrice = p => { price = Math.max(0, Math.round(p)); $('[name=price]', root).value = (price / 100).toFixed(2); draw(); };
    setPrice(price);
    $('[name=price]', root).addEventListener('input', e => { const n = parseFloat(e.target.value.replace(/[$,]/g, '')); if (Number.isFinite(n)) { price = Math.round(n * 100); draw(); } });
    root.addEventListener('click', e => {
      const pb = e.target.closest('[data-p]'); if (pb) return setPrice(price + +pb.dataset.p);
      const dc = e.target.closest('[data-disc]'); if (dc) return setPrice(S().price * (1 - dc.dataset.disc / 100));
      if (e.target.closest('[data-tt]')) { withTime = !withTime; e.target.closest('[data-tt]').classList.toggle('on', withTime); return draw(); }
      if (e.target.closest('.choices[data-name]')) setTimeout(() => {
        const ns = +pick(root, 'size'); chan = pick(root, 'chan');
        if (ns !== size) { size = ns; setPrice(S().price); } else draw();
      });
    });
  });
}

/* ================================================================== SHEETS */
let sheetOnClose = null;
function openSheet(title, html, onMount, back) {
  $('#shTitle').textContent = title; $('#shBody').innerHTML = html; $('#shBody').scrollTop = 0;
  const bk = $('#shBack'); bk.classList.toggle('hide', !back); bk.onclick = back || null;
  $('#scrim').classList.remove('hide'); $('#sheet').classList.remove('hide');
  requestAnimationFrame(() => { $('#scrim').classList.add('on'); $('#sheet').classList.add('on'); });
  document.body.style.overflow = 'hidden';
  if (onMount) onMount($('#shBody'));
}
function closeSheet() {
  $('#scrim').classList.remove('on'); $('#sheet').classList.remove('on');
  document.body.style.overflow = '';
  setTimeout(() => { $('#scrim').classList.add('hide'); $('#sheet').classList.add('hide'); $('#shBody').innerHTML = ''; }, 260);
}

let toastTimer;
function toast(text, bad, action) {
  const t = $('#toast'); $('#toastText').textContent = text; t.classList.toggle('bad', !!bad);
  const a = $('#toastAct');
  if (action) { a.textContent = action.label; a.onclick = () => { t.classList.remove('on'); action.fn(); }; a.classList.remove('hide'); } else a.classList.add('hide');
  t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), action ? 6000 : 3200);
}

/** Send a change, show the result, refresh the numbers. */
async function act(body, { close = true, btn, errEl } = {}) {
  if (btn) btn.disabled = true;
  let r;
  try { r = await post(body); } finally { if (btn) btn.disabled = false; }
  if (!r.ok) { if (errEl) errEl.textContent = r.data.error || 'Couldn’t save that.'; else toast(r.data.error || 'Couldn’t save that.', true); return null; }
  if (close) closeSheet();
  toast(r.data.msg || 'Saved');
  await refreshBoss();
  if (state.safety && String(body.action).startsWith('fs-')) await loadSafety();
  return r.data;
}

const choiceHtml = (name, opts, sel) => `<div class="choices" data-name="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${esc(v)}" aria-pressed="${String(v) === String(sel)}">${esc(l)}</button>`).join('')}</div>`;
const stepper = (name, val = 0, min = 0) => `<div class="stepper"><button type="button" data-step="-1" aria-label="Less">−</button><input name="${name}" inputmode="numeric" pattern="[0-9]*" value="${val}" data-min="${min}"><button type="button" data-step="1" aria-label="More">+</button></div>`;
const pick = (root, name) => $(`.choices[data-name="${name}"] [aria-pressed="true"]`, root)?.dataset.v ?? '';

/* ---- record in / out ---- */
function sheetAdjust(pre = {}) {
  const d = state.data;
  const skuOpts = d.products.map(p => [p.sku, p.label]);
  const outR = d.reasons.out.filter(r => r !== 'online').map(r => [r, d.reasons.labels[r]]);
  const inR = d.reasons.in.filter(r => r !== 'packed').map(r => [r, d.reasons.labels[r]]);
  openSheet('Record in / out', `
    <label class="f">Bag</label>${choiceHtml('sku', skuOpts, pre.sku || d.products.find(p => p.onHand > 0)?.sku || skuOpts[0][0])}
    <label class="f">Direction</label><div class="seg mb0" id="dirSeg"><button type="button" data-dir="out" aria-pressed="${pre.dir !== 'in'}">Out of stock</button><button type="button" data-dir="in" aria-pressed="${pre.dir === 'in'}">Into stock</button></div>
    <label class="f">How many bags</label>${stepper('qty', 1, 1)}
    <label class="f">Reason</label><div id="reasonBox"></div>
    <div id="wsBox" class="hide"><label class="f">Wholesale price per bag ($)</label><input class="in" name="unit" inputmode="decimal" placeholder="10.50"></div>
    <label class="f">Note (optional)</label><input class="in" name="note" placeholder="${pre.dir === 'in' ? 'Customer brought back' : 'Queenstown Gym, invoice 12'}">
    <p class="hint">Online orders come off automatically. Bags come out of the oldest batch first.</p>
    <div class="err"></div>
    <button class="btn full mt" id="save">Save</button>`, root => {
    const dir = () => $('#dirSeg [aria-pressed="true"]', root).dataset.dir;
    const drawReasons = () => {
      $('#reasonBox', root).innerHTML = choiceHtml('reason', dir() === 'out' ? outR : inR, dir() === 'out' ? (pre.reason || 'honesty') : 'return');
      $('#wsBox', root).classList.toggle('hide', pick(root, 'reason') !== 'wholesale');
    };
    drawReasons();
    $('#dirSeg', root).addEventListener('click', e => { const b = e.target.closest('[data-dir]'); if (!b) return; $$('#dirSeg button', root).forEach(x => x.setAttribute('aria-pressed', x === b)); drawReasons(); });
    root.addEventListener('click', e => { if (e.target.closest('.choices[data-name="reason"]')) setTimeout(() => $('#wsBox', root).classList.toggle('hide', pick(root, 'reason') !== 'wholesale')); });
    $('#save', root).onclick = e => {
      const unit = $('[name=unit]', root).value.trim();
      act({ action: 'adjust', sku: pick(root, 'sku'), dir: dir(), qty: +$('[name=qty]', root).value, reason: pick(root, 'reason'),
        note: $('[name=note]', root).value, unitCents: unit ? Math.round(parseFloat(unit) * 100) : null }, { btn: e.target, errEl: $('.err', root) });
    };
  });
}

/* ---- stocktake ---- */
function sheetStocktake() {
  const d = state.data;
  openSheet('Stocktake', `
    <p class="muted small" style="margin:0 0 6px">Count what’s actually there. Leave a row blank to skip it. Anything missing is logged with the reason below; anything extra is logged as a correction.</p>
    ${d.flavours.map(f => `<label class="f">${esc(f.label)}</label>${d.products.filter(p => p.flavour === f.id).map(p =>
      `<div class="packrow" style="margin-top:6px"><div><b>${p.grams} g</b> <span class="small muted">· records say ${p.onHand}</span></div><input class="in" style="text-align:center" inputmode="numeric" pattern="[0-9]*" name="c-${p.sku}" placeholder="${p.onHand}"></div>`).join('')}`).join('')}
    <label class="f">Missing bags were mostly</label>${choiceHtml('reason', [['honesty', 'Honesty box sales'], ['staff', 'Eaten / staff'], ['sample', 'Samples'], ['waste', 'Wastage'], ['correction', 'Just correcting']], 'honesty')}
    <p class="hint">Honesty-box sales count as revenue at shop price.</p>
    <div class="err"></div>
    <button class="btn full mt" id="save">Save count</button>`, root => {
    $('#save', root).onclick = e => {
      const counts = {};
      $$('input[name^="c-"]', root).forEach(i => { if (i.value.trim() !== '') counts[i.name.slice(2)] = i.value.trim(); });
      if (!Object.keys(counts).length) { $('.err', root).textContent = 'Enter at least one count.'; return; }
      act({ action: 'stocktake', counts, reason: pick(root, 'reason') }, { btn: e.target, errEl: $('.err', root) });
    };
  });
}

/* ---- one bag size ---- */
async function sheetSku(sku) {
  const p = state.data.products.find(x => x.sku === sku);
  const pace = state.data.numbers.pace[sku];
  openSheet(p.label, `
    <div class="between"><div><div class="big">${p.onHand}</div><div class="small muted">bags on hand${pace?.perDay ? ` · selling ${n1(pace.perDay * 7)} a week` : ''}</div></div>
    <span class="chip ${({ out: 'bad', low: 'warn', off: 'plain' })[stateOf(p)] || 'ok'}">${({ out: 'Sold out', low: 'Low', off: 'Hidden' })[stateOf(p)] || 'In stock'}</span></div>
    <div class="btns mt"><button class="btn sec2" data-do="adjust" data-sku="${sku}" data-dir="out">Take out</button><button class="btn sec2" data-do="adjust" data-sku="${sku}" data-dir="in">Put in</button></div>
    <label class="f">By batch</label>
    <div class="card flush list mb0">${p.lots.length ? p.lots.map(l => {
      const dd = l.bestBefore ? daysUntil(l.bestBefore) : null;
      return `<div class="it"><span class="main"><span class="t">${l.code ? esc(l.code) : 'No batch'}</span><span class="d">${l.bestBefore ? `Best before ${niceDate(l.bestBefore)}` : 'Counted before batches were tracked'}</span></span>
      <span class="end"><b>${l.qty}</b>${dd != null && dd <= state.data.settings.bestBeforeWarnDays ? `<br><span class="chip ${dd < 0 ? 'bad' : 'warn'}">${dd < 0 ? 'Past BB' : dd + ' d'}</span>` : ''}</span></div>`;
    }).join('') : '<div class="empty">None in stock.</div>'}</div>
    <label class="f">Settings</label>
    <div class="card mb0"><div class="packrow" style="margin:0"><div><b>Low stock at</b><div class="small muted">Alert when it drops to this</div></div>${stepper('lowAt', p.lowAt)}</div>
      <div class="switch mt" style="padding-bottom:0"><div><b>Hide from shop</b><div class="small muted">Shows sold out, whatever the count</div></div><input type="checkbox" name="hidden" ${p.hidden ? 'checked' : ''}></div>
      <button class="btn sec2 full mt" id="saveP">Save settings</button><div class="err"></div></div>
    <label class="f">History</label><div id="hist"><div class="skel" style="height:120px"></div></div>`, async root => {
    $('#saveP', root).onclick = e => act({ action: 'product-save', sku, lowAt: +$('[name=lowAt]', root).value, hidden: $('[name=hidden]', root).checked }, { btn: e.target, errEl: $('.err', root) });
    const r = await api('/api/boss?sku=' + encodeURIComponent(sku));
    const box = $('#hist', root); if (!box) return;
    box.innerHTML = r.ok && r.data.moves.length ? `<div class="card flush list mb0">${r.data.moves.map(m =>
      `<div class="it"><span class="main"><span class="t">${m.qty > 0 ? '+' : '−'}${Math.abs(m.qty)} · ${esc(m.reasonLabel)}</span><span class="d">${m.code ? esc(m.code) + ' · ' : ''}${m.customer ? esc(m.customer) + ' · ' : ''}${m.note ? esc(m.note) + ' · ' : ''}${ago(m.at)}</span></span></div>`).join('')}</div>`
      : '<div class="card empty mb0">No history yet.</div>';
  });
}

/* ---- batches ---- */
function sheetStartBatch() {
  const d = state.data;
  ensureSafety();
  openSheet('Start a batch', `
    <label class="f">Flavour</label>${choiceHtml('flavour', d.flavours.map(f => [f.id, f.label]), d.flavours[0].id)}
    <label class="f">Meat received (kg)</label><input class="in" name="rawKg" inputmode="decimal" placeholder="6.2">
    <p class="hint">Weight as it arrived, before trimming. Enter the trimmed weight in the batch record (2. Trimming and slicing): the marinade amounts are worked out from that, and the batch updates to it.</p>
    <label class="f">Cut</label>${choiceHtml('cut', [['Topside', 'Topside'], ['Silverside', 'Silverside'], ['Mixed', 'Mixed']], 'Topside')}
    <label class="f">Started</label><input class="in" type="date" name="startedOn" value="${d.today}">
    <label class="f">Paid for the meat ($, optional)</label><input class="in" name="meatCost" inputmode="decimal" placeholder="285.00">
    <p class="hint">The total on the invoice for this meat. It’s what makes cost per bag work.</p>
    <label class="f">Notes (optional)</label><textarea class="in" name="notes" placeholder="Kaan’s delivery, Silver Fern Farms topside"></textarea>
    <label class="check"><input type="checkbox" name="useSupplies" checked><span>Take salt, vinegar, Lea &amp; Perrins and spices off supplies (recipe amounts per kg)</span></label>
    <div class="err"></div>
    <button class="btn full mt" id="save">Start batch</button>`, root => {
    $('#save', root).onclick = e => act({ action: 'batch-start', flavour: pick(root, 'flavour'), rawKg: $('[name=rawKg]', root).value, cut: pick(root, 'cut'),
      startedOn: $('[name=startedOn]', root).value, meatCost: $('[name=meatCost]', root).value, notes: $('[name=notes]', root).value,
      useSupplies: $('[name=useSupplies]', root).checked }, { btn: e.target, errEl: $('.err', root) });
  });
}

function sheetPack(id) {
  const d = state.data, b = d.batches.find(x => x.id === id);
  const months = d.settings.shelfLifeMonths || 3;
  const bbFrom = s => { const x = new Date(s + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + months); return x.toISOString().slice(0, 10); };
  openSheet(`Pack ${b.code}`, `
    <p class="muted small" style="margin:0">${n1(b.raw_kg)} kg raw · ${esc(d.flavours.find(f => f.id === b.flavour)?.label)}</p>
    ${(() => { const p = d.safety?.batches?.[b.id]; return p && !p.released ? `<div class="note" style="margin-top:10px">Its food safety record isn’t released yet (${p.done} of ${p.total} done). Bags go into stock, but finish the record before selling them. <button type="button" class="btn sm dark" data-do="fs-batch" data-id="${b.id}" style="margin-top:8px">Open record</button></div>` : ''; })()}
    <label class="f">Bags packed</label>
    ${d.sizes.map(z => `<div class="packrow"><div><b>${z.grams} g</b> <span class="muted small">${esc(z.label)}</span></div>${stepper('bag' + z.grams, 0)}</div>`).join('')}
    <div class="note info mt" id="packSum">Enter your bag counts.</div>
    <label class="f">Dried weight before bagging (kg, optional)</label><input class="in" name="driedKg" inputmode="decimal" placeholder="5.2">
    <label class="f">Packed on</label><input class="in" type="date" name="packedOn" value="${d.today}">
    <label class="f">Best before</label><input class="in" type="date" name="bestBefore" value="${bbFrom(d.today)}">
    <p class="hint">Set to ${months} months from packing. Change it in Settings.</p>
    <label class="check"><input type="checkbox" name="useSupplies" checked><span>Take pouches and labels off supplies</span></label>
    <div class="err"></div>
    <button class="btn full mt" id="save">Put bags into stock</button>`, root => {
    const sum = () => {
      const bags = Object.fromEntries(d.sizes.map(z => [z.grams, +$(`[name=bag${z.grams}]`, root).value || 0]));
      const n = Object.values(bags).reduce((a, x) => a + x, 0), g = Object.entries(bags).reduce((a, [k, x]) => a + k * x, 0);
      const dk = parseFloat($('[name=driedKg]', root).value);
      $('#packSum', root).innerHTML = n ? `<b>${plural(n, 'bag')}</b> · ${n1(g / 1000)} kg bagged · yield <b>${Math.round(g / (b.raw_kg * 10))}%</b>${dk ? ` · weight loss ${n1((1 - dk / b.raw_kg) * 100)}%` : ''}` : 'Enter your bag counts.';
      return bags;
    };
    root.addEventListener('input', sum); root.addEventListener('click', () => setTimeout(sum));
    $('[name=packedOn]', root).addEventListener('change', e => { $('[name=bestBefore]', root).value = bbFrom(e.target.value); });
    $('#save', root).onclick = e => act({ action: 'batch-pack', id, bags: sum(), driedKg: $('[name=driedKg]', root).value, packedOn: $('[name=packedOn]', root).value,
      bestBefore: $('[name=bestBefore]', root).value, useSupplies: $('[name=useSupplies]', root).checked }, { btn: e.target, errEl: $('.err', root) })
      .then(r => { if (r) toast(r.msg || 'Packed', false, { label: 'Make labels', fn: () => sheetLabels({ batchId: id }) }); });
  });
}

async function sheetBatch(id) {
  const d = state.data, b = d.batches.find(x => x.id === id);
  if (!b) return;
  const fl = d.flavours.find(f => f.id === b.flavour)?.label;
  openSheet(`${b.code} · ${fl}`, `<div class="skel" style="height:220px"></div>`);
  const r = await api('/api/boss?batch=' + id);
  if (!r.ok || r.data.error) { $('#shBody').innerHTML = `<div class="err">${esc(r.data.error || 'Couldn’t load the batch.')}</div>`; return; }
  const { moves, used, cost } = r.data;
  const sales = moves.filter(m => m.qty < 0);
  const online = sales.filter(m => m.reason === 'online');
  const other = {};
  sales.filter(m => m.reason !== 'online').forEach(m => { other[m.reasonLabel] = (other[m.reasonLabel] || 0) + -m.qty; });
  const open = ['marinating', 'drying', 'ready'].includes(b.status);
  const fact = (k, v) => `<div class="stat" style="padding:11px 12px"><span class="k">${k}</span><span class="v" style="font-size:20px">${v}</span></div>`;
  const dateRow = (label, name, val) => `<div class="packrow" style="margin-top:8px"><span class="muted">${label}</span><input class="in" type="date" name="${name}" value="${val || ''}"></div>`;

  $('#shBody').innerHTML = `
    <div class="between"><span class="chip ${open ? 'gold' : b.status === 'closed' ? 'plain' : 'ok'}">${STATUS[b.status]}</span><span class="small muted">${b.cut ? esc(b.cut) + ' · ' : ''}started ${niceDate(b.started_on)}</span></div>
    <div class="grid3 mt">${fact('Raw', n1(b.raw_kg) + ' kg')}${fact('Dried', b.dried_kg ? n1(b.dried_kg) + ' kg' : '—')}${fact('Loss', b.lossPct != null ? b.lossPct + '%' : '—')}
      ${fact('Bags', b.packedBags || '—')}${fact('Left', b.packedBags ? b.remainingBags : '—')}${fact('Yield', b.yieldPct != null ? b.yieldPct + '%' : '—')}</div>
    ${(() => { const p = d.safety?.batches?.[b.id]; return p ? `<button class="btn sec2 full mt" data-do="fs-batch" data-id="${b.id}" style="justify-content:space-between;text-transform:none;letter-spacing:0;font:600 15px/1 Barlow,sans-serif"><span>Food safety record</span><span class="chip ${p.released ? 'ok' : p.failed.length ? 'bad' : 'gold'}">${p.released ? 'Released' : p.failed.length ? 'Check failed' : p.done + ' of ' + p.total}</span></button>
      <button class="btn sec2 full mt" data-do="fs-paper" data-id="${b.id}">View as paper record</button>` : ''; })()}
    ${['ready', 'packed'].includes(b.status) ? `<button class="btn sec2 full mt" data-do="labels" data-id="${b.id}">Make labels for ${esc(b.code)}</button>` : ''}
    ${open ? `<div class="btns mt">${b.status !== 'ready' ? `<button class="btn sec2" data-do="advance" data-id="${b.id}" data-to="${b.status === 'marinating' ? 'drying' : 'ready'}">${b.status === 'marinating' ? 'Hung to dry' : 'Ready to pack'}</button>` : ''}<button class="btn" data-do="pack" data-id="${b.id}">Pack bags</button></div>` : ''}

    ${b.packedBags ? `<label class="f">Packed</label><div class="card mb0">${Object.entries(b.packed).map(([g, n]) =>
      `<div class="between" style="padding:3px 0"><span>${g} g</span><span><b>${(b.remaining[g] ?? 0)}</b> <span class="muted small">left of ${n}</span></span></div>`).join('')}
      ${b.best_before ? `<div class="between mt small"><span class="muted">Best before</span><b>${niceDate(b.best_before)}</b></div>` : ''}</div>` : ''}

    ${b.packedBags ? `<label class="f">Where it went</label><div class="card flush list mb0">
      ${online.map(m => `<div class="it"><span class="main"><span class="t">${esc(m.customer || 'Online order')}</span><span class="d">${-m.qty} × ${esc(m.label)} · ${niceDate(m.at.slice(0, 10))}${m.ref ? ' · #' + esc(m.ref.slice(-8).toUpperCase()) : ''}</span></span></div>`).join('')}
      ${Object.entries(other).map(([k, n]) => `<div class="it"><span class="main"><span class="t">${esc(k)}</span></span><span class="end"><b>${plural(n, 'bag')}</b></span></div>`).join('')}
      ${!sales.length ? '<div class="empty">Nothing sold from this batch yet.</div>' : ''}</div>
      <p class="hint">If you ever need to recall this batch, this is who has it.</p>` : ''}

    ${batchMoneyHtml(b)}

    <label class="f">Details</label><div class="card mb0" id="editBox">
      <div class="packrow" style="margin-top:0"><span class="muted">Raw kg</span><input class="in" name="rawKg" inputmode="decimal" value="${b.raw_kg}"></div>
      <div class="packrow" style="margin-top:8px"><span class="muted">Dried kg</span><input class="in" name="driedKg" inputmode="decimal" value="${b.dried_kg ?? ''}"></div>
      <div class="packrow" style="margin-top:8px"><span class="muted">Meat cost $</span><input class="in" name="meatCost" inputmode="decimal" value="${b.meat_cost_cents != null ? (b.meat_cost_cents / 100).toFixed(2) : ''}"></div>
      <div class="packrow" style="margin-top:8px"><span class="muted">Your hours</span><input class="in" name="labourH" inputmode="decimal" value="${b.labour_h ?? ''}" placeholder="${d.numbers.costing?.defaultHours ?? 'e.g. 6'}"></div>
      <div class="packrow" style="margin-top:8px"><span class="muted">Extra costs $</span><input class="in" name="extraCost" inputmode="decimal" value="${b.extra_cents != null ? (b.extra_cents / 100).toFixed(2) : ''}" placeholder="0.00"></div>
      <div class="packrow" style="margin-top:8px"><span class="muted">What the extras were</span><input class="in" name="extraNote" value="${esc(b.extra_note || '')}" placeholder="Gloves, ice, fuel…"></div>
      ${dateRow('Started', 'startedOn', b.started_on)}
      <div class="packrow" style="margin-top:8px"><span class="muted">Into marinade at</span><input class="in" type="datetime-local" name="marinateAt" value="${b.marinate_at ? toLocalInput(b.marinate_at) : ''}"></div>
      ${dateRow('Hung to dry', 'dryingOn', b.drying_on)}
      <div class="packrow" style="margin-top:8px"><span class="muted">On the dryer at</span><input class="in" type="datetime-local" name="dryingAt" value="${b.drying_at ? toLocalInput(b.drying_at) : ''}"></div>
      <div class="packrow" style="margin-top:8px"><span class="muted">Drying target (hours)</span><input class="in" name="dryingTargetH" inputmode="decimal" value="${b.drying_target_h ?? ''}" placeholder="${state.data.settings.dryTargetHours || 96}"></div>
      ${dateRow('Ready', 'readyOn', b.ready_on)}
      ${b.packed_on ? dateRow('Packed', 'packedOn', b.packed_on) + dateRow('Best before', 'bestBefore', b.best_before) : ''}
      <label class="f">Notes</label><textarea class="in" name="notes">${esc(b.notes || '')}</textarea>
      <button class="btn sec2 full mt" id="saveB">Save details</button><div class="err"></div>
    </div>

    ${used.length ? `<details class="more"><summary>Supplies used</summary><div class="card flush list">${used.map(u => `<div class="it"><span class="main"><span class="t">${esc(u.name)}</span></span><span class="end">${fmtQty(-u.qty)} ${esc(u.unit)}</span></div>`).join('')}</div></details>` : ''}

    <div class="mt2">
      ${b.status === 'packed' ? `<button class="btn sec2 full" data-do="close-batch" data-id="${b.id}">Mark batch finished</button>` : ''}
      ${b.status === 'closed' ? `<button class="btn sec2 full" data-do="reopen-batch" data-id="${b.id}">Reopen batch</button>` : ''}
      ${b.packedBags && b.packedBags === b.remainingBags ? `<button class="btn quiet full" data-do="unpack" data-id="${b.id}">Undo packing (typed the wrong numbers)</button>` : ''}
      ${!b.packedBags ? `<button class="btn quiet full" data-do="delete-batch" data-id="${b.id}" style="color:var(--bad)">Delete this batch</button>` : ''}
    </div>`;
  const root = $('#shBody');
  $('#saveB', root).onclick = e => {
    const fields = {};
    for (const n of ['rawKg', 'driedKg', 'meatCost', 'labourH', 'extraCost', 'extraNote', 'startedOn', 'dryingOn', 'readyOn', 'packedOn', 'bestBefore', 'notes', 'dryingTargetH']) { const i = $(`[name=${n}]`, root); if (i) fields[n] = i.value; }
    for (const n of ['marinateAt', 'dryingAt']) { const i = $(`[name=${n}]`, root); if (i) fields[n] = i.value ? new Date(i.value).toISOString() : ''; }
    act({ action: 'batch-update', id, fields }, { btn: e.target, errEl: $('#editBox .err', root) });
  };
}

/* ---- supplies ---- */
async function sheetSupply(id) {
  const s = state.data.supplies.find(x => x.id === id);
  openSheet(s.name, `
    <div class="between"><div><div class="big">${fmtQty(s.on_hand)}</div><div class="small muted">${esc(s.unit)} on hand${s.cost_cents != null ? ` · ${costTxt(s.cost_cents)} per ${esc(singular(s.unit))}` : ''}</div></div>
      ${state.data.settings.onOrder?.[s.id] ? '<span class="chip gold">On order</span>' : s.reorder_at != null && s.on_hand <= s.reorder_at ? '<span class="chip warn">Reorder</span>' : ''}</div>
    ${state.data.settings.onOrder?.[s.id]
      ? `<div class="note mt">On order since ${new Date(state.data.settings.onOrder[s.id]).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' })}. When it arrives, log it below as Received.</div>`
      : `<button class="btn sec2 full mt" data-do="supply-ordered" data-id="${s.id}">I’ve ordered more</button>`}
    <div class="seg mt" id="mvSeg"><button type="button" data-mv="received" aria-pressed="true">Received</button><button type="button" data-mv="used" aria-pressed="false">Used</button><button type="button" data-mv="count" aria-pressed="false">Count</button></div>
    <div id="mvBox"></div>
    <div class="err" id="mvErr"></div>
    <button class="btn full" id="mvSave">Save</button>

    <details class="more"><summary>Settings</summary><div class="card" id="setBox">${supplyForm(s)}<button class="btn sec2 full mt" id="saveS">Save settings</button><div class="err"></div>
      <button class="btn quiet full" data-do="archive-supply" data-id="${s.id}" style="color:var(--bad)">Remove this supply</button></div></details>
    <label class="f">History</label><div id="hist"><div class="skel" style="height:100px"></div></div>`, async root => {
    const mv = () => $('#mvSeg [aria-pressed="true"]', root).dataset.mv;
    const draw = () => {
      const m = mv();
      $('#mvBox', root).innerHTML = m === 'received'
        ? `<label class="f">Amount received (${esc(s.unit)})</label><input class="in" name="qty" inputmode="decimal" placeholder="${s.reorder_qty || ''}">
           <label class="f">Total paid ($, optional)</label><input class="in" name="totalCost" inputmode="decimal" placeholder="45.00"><p class="hint">Updates the cost per ${esc(singular(s.unit))} used for batch costs.</p>`
        : m === 'used' ? `<label class="f">Amount used (${esc(s.unit)})</label><input class="in" name="qty" inputmode="decimal"><p class="hint">Only for use outside batches. Batches take their own.</p>`
        : `<label class="f">Actual amount on hand (${esc(s.unit)})</label><input class="in" name="qty" inputmode="decimal" placeholder="${fmtQty(s.on_hand)}">`;
    };
    draw();
    $('#mvSeg', root).addEventListener('click', e => { const b = e.target.closest('[data-mv]'); if (!b) return; $$('#mvSeg button', root).forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); });
    $('#mvSave', root).onclick = e => act({ action: 'supply-move', id, reason: mv(), qty: $('#mvBox [name=qty]', root).value, totalCost: $('#mvBox [name=totalCost]', root)?.value || null }, { btn: e.target, errEl: $('#mvErr', root) });
    $('#saveS', root).onclick = e => act({ action: 'supply-save', id, ...readSupplyForm(root) }, { btn: e.target, errEl: $('#setBox .err', root) });
    const r = await api('/api/boss?supply=' + id);
    const box = $('#hist', root); if (!box) return;
    const lbl = { received: 'Received', used: 'Used', batch: 'Batch', packed: 'Packing', correction: 'Correction' };
    box.innerHTML = r.ok && r.data.moves.length ? `<div class="card flush list mb0">${r.data.moves.map(m =>
      `<div class="it"><span class="main"><span class="t">${m.qty > 0 ? '+' : '−'}${fmtQty(Math.abs(m.qty))} ${esc(s.unit)} · ${lbl[m.reason] || m.reason}</span><span class="d">${m.code ? esc(m.code) + ' · ' : ''}${m.note ? esc(m.note) + ' · ' : ''}${ago(m.at)}</span></span></div>`).join('')}</div>`
      : '<div class="card empty mb0">No history yet.</div>';
  });
}
const singular = u => ({ pouches: 'pouch', labels: 'label' }[u] || u);
const costTxt = c => c >= 100 ? money(c) : (c < 1 ? (c).toFixed(2) + '¢' : Math.round(c * 10) / 10 + '¢');
function supplyForm(s = {}) {
  return `<label class="f">Name</label><input class="in" name="name" value="${esc(s.name || '')}" placeholder="Pouches 100 g">
    <div class="grid2"><div><label class="f">Type</label><select class="in" name="category">${[['packaging', 'Packaging'], ['ingredient', 'Ingredient'], ['other', 'Other']].map(([v, l]) => `<option value="${v}" ${s.category === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div><label class="f">Unit</label><input class="in" name="unit" value="${esc(s.unit || '')}" placeholder="pouches, g, mL"></div></div>
    <div class="grid2"><div><label class="f">Reorder at</label><input class="in" name="reorderAt" inputmode="decimal" value="${s.reorder_at ?? ''}" placeholder="100"></div>
      <div><label class="f">Usual order</label><input class="in" name="reorderQty" inputmode="decimal" value="${s.reorder_qty ?? ''}" placeholder="500"></div></div>
    <label class="f">Cost per unit ($)</label><input class="in" name="unitCost" inputmode="decimal" value="${s.cost_cents != null ? +(s.cost_cents / 100).toFixed(4) : ''}" placeholder="0.32">
    <label class="f">Supplier</label><input class="in" name="supplier" value="${esc(s.supplier || '')}" placeholder="Pack Fresh">
    <label class="f">Comes off automatically</label><select class="in" name="autoUse">${Object.entries(AUTO_USE).map(([v, l]) => `<option value="${v}" ${(s.auto_use || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <label class="f">Amount each time</label><input class="in" name="usePer" inputmode="decimal" value="${s.use_per ?? 1}">
    <p class="hint">For example 40 (g of salt) per kg of raw meat, or 1 pouch per 100 g bag.</p>`;
}
const readSupplyForm = root => Object.fromEntries(['name', 'category', 'unit', 'reorderAt', 'reorderQty', 'unitCost', 'supplier', 'autoUse', 'usePer'].map(n => [n, $(`[name=${n}]`, root).value]));
function sheetSupplyNew() {
  openSheet('Add a supply', supplyForm({ category: 'packaging', use_per: 1 }) + `<div class="err"></div><button class="btn full mt" id="save">Add supply</button>`, root => {
    $('#save', root).onclick = e => act({ action: 'supply-save', ...readSupplyForm(root) }, { btn: e.target, errEl: $('.err', root) });
  });
}

/* ---- settings ---- */
function sheetSettings() {
  const d = state.data, s = d.settings;
  const wl = d.flavours.map(f => [f, d.waitlist[f.id] || 0]);
  openSheet('Settings', `
    <div class="card">
      <div class="switch"><div><b>Live stock on the shop</b><div class="small muted">The shop shows sold out, “only 3 left”, and stops checkout going over what you have.</div></div><input type="checkbox" name="live" ${s.live ? 'checked' : ''}></div>
      ${!s.live ? '<div class="note" style="margin-top:6px">Do a stocktake first, so the shop starts from the right numbers.</div>' : ''}
      <div class="switch"><div><b>Morning email</b><div class="small muted">About 6:30 am: batches to deal with, checks and orders due today</div></div><input type="checkbox" name="dailyEmail" ${s.dailyEmail !== false ? 'checked' : ''}></div>
      <div class="switch"><div><b>Email alerts</b><div class="small muted">Low stock and supplies to reorder${d.mailReady ? '' : ' (needs the email settings in Vercel)'}</div></div><input type="checkbox" name="emailAlerts" ${s.emailAlerts ? 'checked' : ''}></div>
    </div>
    <div class="card">
      <div class="packrow" style="margin:0"><div><b>Show “only N left”</b><div class="small muted">At or below</div></div>${stepper('showLeftUnder', s.showLeftUnder)}</div>
      <div class="packrow"><div><b>Shelf life</b><div class="small muted">Months, for best-before</div></div>${stepper('shelfLifeMonths', s.shelfLifeMonths, 1)}</div>
      <div class="packrow"><div><b>Best-before warning</b><div class="small muted">Days ahead</div></div>${stepper('bestBeforeWarnDays', s.bestBeforeWarnDays)}</div>
      <div class="packrow"><div><b>Batch takes</b><div class="small muted">Days, slicing to packed</div></div>${stepper('batchLeadDays', s.batchLeadDays, 1)}</div>
      <div class="packrow"><div><b>Drying time</b><div class="small muted">Hours on the dryer, for the countdown</div></div>${stepper('dryTargetHours', s.dryTargetHours || 96, 6)}</div>
    </div>
    <div class="err"></div>
    <button class="btn full" id="save">Save settings</button>
    ${d.mailReady ? '<button class="btn sec2 full mt" data-do="test-alert">Send me a test alert</button>' : ''}

    <div class="sec"><h2>Back-in-stock list</h2></div>
    <div class="card flush list">${wl.map(([f, n]) => `<div class="it"><span class="main"><span class="t">${esc(f.label)}</span><span class="d">${n ? plural(n, 'person') + ' waiting' : 'Nobody waiting'}</span></span>
      ${n ? `<button class="btn sm" data-do="waitlist-send" data-flavour="${f.id}">Email them</button>` : ''}</div>`).join('')}</div>
    <p class="hint" style="margin:0 4px 0">People sign up on sold-out flavours on the shop. When you’ve restocked, tap Email them and each person gets one “it’s back” email.</p>
    <button class="btn sec2 full mt" data-do="waitlist-view">See the list</button>

    <button class="btn quiet full mt2" data-do="logout">Log out on this phone</button>`, root => {
    $('#save', root).onclick = e => {
      const live = $('[name=live]', root).checked;
      if (live && !s.live && !arm(e.target, 'Tap again to go live')) return;
      act({ action: 'settings-save', live, emailAlerts: $('[name=emailAlerts]', root).checked, dailyEmail: $('[name=dailyEmail]', root).checked,
        ...Object.fromEntries(['showLeftUnder', 'shelfLifeMonths', 'bestBeforeWarnDays', 'batchLeadDays', 'dryTargetHours'].map(k => [k, +$(`[name=${k}]`, root).value])) },
        { btn: e.target, errEl: $('.err', root) });
    };
  });
}
async function sheetWaitlist() {
  openSheet('Back-in-stock list', '<div class="skel" style="height:160px"></div>');
  const r = await post({ action: 'waitlist-list' });
  const fl = id => state.data.flavours.find(f => f.id === id)?.label || id;
  $('#shBody').innerHTML = r.ok && r.data.rows.length ? `<div class="card flush list">${r.data.rows.map(w =>
    `<div class="it"><span class="main"><span class="t" style="word-break:break-all">${esc(w.email)}</span><span class="d">${esc(fl(w.flavour))} · ${w.notified_at ? 'emailed ' + ago(w.notified_at) : 'waiting since ' + ago(w.created_at)}</span></span>
     <button class="btn quiet sm" data-do="waitlist-remove" data-id="${w.id}">Remove</button></div>`).join('')}</div>` : '<div class="card empty">Nobody on the list yet.</div>';
}

/* ================================================================== SAFETY
   Food safety records: batch record (11 sections), fridge temps, cleaning,
   calibration, corrective actions, in-app reminders, verifier printout.
   The checks against your limits are done on the server; the colours you see
   while typing are just a preview. */
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>';
const KIND_LABEL = { chiller: 'Fridge temperature', cleaning: 'Cleaning', calibration: 'Calibration', corrective: 'Corrective action', validation: 'Water activity validation', skip: 'Not done', batch: 'Batch record' };
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

async function loadSafety() {
  const r = await api('/api/boss?safety=1');
  if (r.ok) { state.safety = r.data; if (state.tab === 'safety' || (MODE === 'kitchen' && state.tab === 'today')) render(); }
  return r.ok;
}
async function ensureSafety() { if (!state.safety) await loadSafety(); return state.safety; }
const FS = () => state.safety?.settings || { limits: {}, units: ['Chiller'], reminders: [] };
const timeNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const toLocalInput = iso => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const when = iso => new Date(iso).toLocaleString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const resultChip = r => r.kind === 'corrective' ? `<span class="chip ${r.data?.closed ? 'ok' : 'warn'}">${r.data?.closed ? 'Closed' : 'Open'}</span>`
  : r.kind === 'skip' ? '<span class="chip plain">Not done</span>'
  : r.pass === true ? '<span class="chip ok">Pass</span>' : r.pass === false ? '<span class="chip bad">Fail</span>' : '<span class="chip warn">Part done</span>';

/* ---------- due reminders (Today + Safety) ---------- */
function dueCard() {
  const due = state.data?.safety?.due || [];
  if (!due.length) return '';
  return `<div class="card due">${due.map(d => `<div class="due-it"><div class="main"><div class="t">${esc(d.title)}</div>
      <div class="d">${d.late < 60 ? 'Due now' : 'Due since ' + when(d.since)}</div></div>
      <button class="btn sm" data-do="fs-log" data-kind="${d.kind}">Log</button>
      <button class="btn quiet sm" data-do="fs-skip" data-id="${esc(d.id)}">Not done</button></div>`).join('')}</div>`;
}

/* ---------- quick-log buttons (Safety tab + Kitchen home) ---------- */
function quickLog() {
  const sv = state.safety, openCA = state.data.safety?.openCorrective.length || 0;
  const lastOf = k => sv?.records.find(r => r.kind === k && !r.void);
  const lc = lastOf('chiller'), lcl = lastOf('cleaning'), lca = lastOf('calibration');
  return `<div class="grid2">
    <button class="qlog" data-do="fs-log" data-kind="chiller"><span class="ql-i">${ICON.temp}</span><span class="ql-t">Fridge temp</span><span class="ql-s">${lc ? `${esc(lc.data.readingC)} °C · ${ago(lc.at)}` : 'Not logged yet'}</span></button>
    <button class="qlog" data-do="fs-log" data-kind="cleaning"><span class="ql-i">${ICON.clean}</span><span class="ql-t">Cleaning</span><span class="ql-s">${lcl ? ago(lcl.at) : 'Not logged yet'}</span></button>
    <button class="qlog" data-do="fs-log" data-kind="calibration"><span class="ql-i">${ICON.gauge}</span><span class="ql-t">Calibration</span><span class="ql-s">${lca ? ago(lca.at) : 'Not logged yet'}</span></button>
    <button class="qlog ${openCA ? 'warnb' : ''}" data-do="fs-log" data-kind="corrective"><span class="ql-i">${ICON.alert}</span><span class="ql-t">Corrective action</span><span class="ql-s">${openCA ? plural(openCA, 'open record') : 'When something goes wrong'}</span></button>
  </div>`;
}

/* ---------- Kitchen home (Batch & Safety app) ---------- */
function viewKitchen() {
  const d = state.data, sv = state.safety;
  const inProg = d.batches.filter(b => ['marinating', 'drying', 'ready'].includes(b.status));
  let h = `<div class="hello">${D(d.today).toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' })}</div>`;
  if (sv && !sv.settings.initials) h += `<div class="note" style="margin-bottom:12px">Add your initials in <b>Safety settings</b> first. They sign every record. <button class="btn sm dark" data-do="fs-settings" style="margin-top:8px">Add initials</button></div>`;
  const due = dueCard();
  if (due) h += `<div class="sec" style="margin-top:2px"><h2>Due now</h2></div>${due}`;
  h += `<div class="sec"${due ? '' : ' style="margin-top:2px"'}><h2>On the go</h2></div>`;
  h += inProg.length ? inProg.map(batchCard).join('')
    : `<div class="card empty">No batch on the go.</div><button class="btn full" data-do="start-batch" style="margin-top:8px">${PLUS} Start a batch</button>`;
  h += `<div class="sec"><h2>Log a check</h2></div>${sv ? quickLog() : '<div class="skel"></div>'}`;
  if (sv) {
    const recent = sv.records.filter(r => !r.void).slice(0, 5);
    h += `<div class="sec"><h2>Last logged</h2><button class="link" data-tab-go="safety">Log book ›</button></div>`
      + (recent.length ? `<div class="card flush list">${recent.map(logRow).join('')}</div>` : '<div class="card empty">Nothing logged yet.</div>');
  }
  return h;
}

/* ---------- Safety tab ---------- */
function viewSafety() {
  const d = state.data, sv = state.safety;
  if (!sv) { loadSafety(); return '<div class="skel"></div><div class="skel"></div><div class="skel"></div>'; }
  const s = sv.settings;
  let h = '';
  if (!s.initials) h += `<div class="note" style="margin-bottom:12px">Add your initials in <b>Safety settings</b> first. They sign every record, like on paper. <button class="btn sm dark" data-do="fs-settings" style="margin-top:8px">Add initials</button></div>`;
  const due = dueCard();
  if (due) h += `<div class="sec" style="margin-top:2px"><h2>Due now</h2></div>${due}`;

  const lastOf = k => sv.records.find(r => r.kind === k && !r.void);
  const openCA = d.safety.openCorrective.length;
  h += `<div class="sec"${due ? '' : ' style="margin-top:2px"'}><h2>Log a check</h2></div>${quickLog()}`;
  h += `  ${(() => { const lv = lastOf('validation'); const thr = s.limits.releaseLossPct;
    return `<div class="card flush list mt"><button class="it" data-do="${lv ? 'fs-record' : 'fs-log'}" ${lv ? `data-id="${lv.id}"` : 'data-kind="validation"'}><span class="main"><span class="t">Water activity validation</span>
      <span class="d">${lv ? `${esc(lv.data.batchCode || 'Setup run')} · ${when(lv.at)}` : 'Setup run: 15 slices, 5 to the lab'} · ${thr != null ? 'threshold ' + thr + '%' : 'no threshold yet'}</span></span>${lv ? resultChip(lv) : ''}${CHEV}</button>
      ${lv ? `<button class="it" data-do="fs-log" data-kind="validation"><span class="main"><span class="t">Start a new validation run</span><span class="d">Annual, or after any change to recipe, thickness, dryer or load</span></span>${CHEV}</button>` : ''}</div>`; })()}`;

  if (sv.chillerTrend.length > 1) h += `<div class="sec"><h2>Fridge temperatures</h2><span class="small muted">last ${sv.chillerTrend.length}</span></div><div class="card">${spark(sv.chillerTrend, s.limits.chillerMax)}</div>`;

  const open = d.batches.filter(b => b.status !== 'closed').slice(0, 8);
  h += `<div class="sec"><h2>Batch records</h2></div>`;
  h += open.length ? `<div class="card flush list">${open.map(b => {
    const p = d.safety.batches[b.id] || { done: 0, total: 11, failed: [] };
    const chip = p.released ? '<span class="chip ok">Released</span>' : p.failed.length ? '<span class="chip bad">Check failed</span>' : `<span class="chip gold">${p.total - p.done} to go</span>`;
    return `<button class="it" data-do="fs-batch" data-id="${b.id}"><span class="main"><span class="t">${esc(b.code)} · ${esc(flavourLabel(b.flavour))}</span>
      <span class="d">${STATUS[b.status]} · ${p.done} of ${p.total} sections</span><div class="bar ${p.failed.length ? 'bad' : p.released ? 'ok' : ''}" style="margin-top:7px"><i style="width:${p.done / p.total * 100}%"></i></div></span>
      <span class="end">${chip}</span>${CHEV}</button>`;
  }).join('')}</div>` : '<div class="card empty">Start a batch in Batches and its record shows up here.</div>';

  if (openCA) h += `<div class="sec"><h2>Open corrective actions</h2></div><div class="card flush list">${d.safety.openCorrective.map(c =>
    `<button class="it" data-do="fs-record" data-id="${c.id}"><span class="dot bad"></span><span class="main"><span class="t">${esc(String(c.what || '').slice(0, 80))}</span><span class="d">${when(c.at)}</span></span>${CHEV}</button>`).join('')}</div>`;

  const f = state.fsFilter || 'all';
  const list = sv.records.filter(r => f === 'all' || r.kind === f).slice(0, 40);
  h += `<div class="sec"><h2>Log book</h2></div>
    <div class="choices" style="margin-bottom:10px">${[['all', 'All'], ['chiller', 'Fridge'], ['cleaning', 'Cleaning'], ['calibration', 'Calibration'], ['corrective', 'Corrective'], ['validation', 'Validation'], ['skip', 'Not done']].map(([k, l]) =>
      `<button data-fsfilter="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}</div>`;
  h += list.length ? `<div class="card flush list">${list.map(logRow).join('')}</div>` : '<div class="card empty">Nothing logged yet.</div>';

  h += `<div class="sec"><h2>Records and settings</h2></div><div class="card flush list">
    <button class="it" data-do="fs-print"><span class="main"><span class="t">Records for your verifier</span><span class="d">Print or save as PDF, any date range</span></span>${CHEV}</button>
    <button class="it" data-do="fs-reminders"><span class="main"><span class="t">Reminders</span><span class="d">${s.remindersOn ? plural(s.reminders.filter(r => r.enabled).length, 'reminder') + ' on' : 'Turned off'}</span></span>${CHEV}</button>
    <button class="it" data-do="fs-settings"><span class="main"><span class="t">Safety settings</span><span class="d">Initials ${esc(s.initials || 'not set')} · fridges · limits</span></span>${CHEV}</button>
    <button class="it" data-do="fs-backup"><span class="main"><span class="t">Back up everything</span><span class="d">Download all records as a file to keep</span></span>${CHEV}</button>
  </div>`;
  return h;
}
const flavourLabel = id => state.data.flavours.find(f => f.id === id)?.label || id;

function logRow(r) {
  let t = KIND_LABEL[r.kind], d = '';
  if (r.kind === 'chiller') { t = `${r.data.readingC} °C · ${esc(r.data.unit || 'Fridge')}`; d = r.data.fromBatch ? `From batch ${esc(r.data.fromBatch.code)}, ${esc(r.data.fromBatch.step.toLowerCase())}` : r.data.action ? 'Action: ' + esc(r.data.action) : ''; }
  if (r.kind === 'cleaning') d = (r.data.fromBatch ? `Batch ${esc(r.data.fromBatch.code)} · ` : '') + Object.keys(r.data.areas || {}).filter(k => r.data.areas[k]?.cleaned || r.data.areas[k]?.sanitised).map(esc).join(', ');
  if (r.kind === 'calibration') { const e = state.safety.schema.calibration.find(c => c.id === r.data.equipment); t = e ? e.label : 'Calibration'; d = e ? `${esc(e.check)} · ${r.data.reading} vs ${r.data.reference} ${e.unit}` : ''; }
  if (r.kind === 'corrective') { t = esc(String(r.data.what || '').slice(0, 70)); d = r.code ? 'Batch ' + esc(r.code) : ''; }
  if (r.kind === 'skip') { t = esc(r.data.title); d = 'Reason: ' + esc(r.data.reason); }
  if (r.kind === 'validation') { const v = r.result?.derived?.validation; t = 'Validation · ' + esc(r.data.batchCode || 'setup run'); d = v?.threshold != null ? `Threshold ${v.threshold}%` : `${v?.done ?? 0} of 15 slices done`; }
  return `<button class="it" data-do="fs-record" data-id="${r.id}"><span class="main"><span class="t">${t}</span><span class="d">${d ? d + ' · ' : ''}${when(r.at)} · ${esc(r.initials || '')}${r.replaces ? ' · corrected' : ''}</span></span>
    <span class="end">${resultChip(r)}</span></button>`;
}

function spark(pts, limit) {
  const W = 320, H = 86, pad = 8;
  const vals = pts.map(p => p.c);
  const lo = Math.min(0, ...vals) - 0.5, hi = Math.max(limit + 1.5, ...vals) + 0.5;
  const x = i => pad + i * (W - 2 * pad) / Math.max(1, pts.length - 1);
  const y = v => H - pad - (v - lo) / (hi - lo) * (H - 2 * pad);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.c).toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" class="spark" role="img" aria-label="Recent fridge temperatures">
    <rect x="0" y="0" width="${W}" height="${y(limit).toFixed(1)}" fill="rgba(154,51,36,.06)"/>
    <line x1="0" x2="${W}" y1="${y(limit).toFixed(1)}" y2="${y(limit).toFixed(1)}" stroke="#9a3324" stroke-dasharray="4 4" stroke-width="1"/>
    <text x="${W - 4}" y="${(y(limit) - 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#9a3324">${limit} °C limit</text>
    <path d="${path}" fill="none" stroke="#b9873c" stroke-width="2" stroke-linejoin="round"/>
    ${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.c).toFixed(1)}" r="${i === pts.length - 1 ? 4 : 2.6}" fill="${p.c > limit ? '#9a3324' : '#3d6a37'}"/>`).join('')}
  </svg><div class="between small muted"><span>Latest ${last.c} °C · ${ago(last.at)}</span><span>${vals.filter(v => v > limit).length ? `<b class="bad-t">${vals.filter(v => v > limit).length} over</b>` : 'All within limit'}</span></div>`;
}

/* ---------- generic form, driven by the schema from the server ---------- */
function limitFor(f) {
  if (!f.limit) return null;
  const L = FS().limits; const k = f.limit.max ?? f.limit.min; const v = L[k];
  return v == null ? null : { max: f.limit.max ? v : null, min: f.limit.min ? v : null, strict: !!f.limit.strict };
}
// Same rule as shownFields() in api/_lib/safety.js: a saved record shows what was asked at the time.
const shownFields = (fields, data) => fields.filter(f =>
  f.retired ? data?.[f.k] != null && data[f.k] !== '' : f.added ? !data || f.k in data : true);
function optionsFor(f, v) {
  if (f.options === 'units') return FS().units.map(u => [u, u]);
  if (f.options === 'calibration') return state.safety.schema.calibration.filter(c => !c.retired || c.id === v).map(c => [c.id, `${c.label}: ${c.check}`]);
  return f.options.map(o => [o, o]);
}
function fieldHtml(f, v) {
  const h = fieldInner(f, v);
  return f.alsoLog ? h + `<p class="hint" style="margin:4px 2px 0">↳ Also goes in your ${f.alsoLog === 'chiller' ? 'fridge temperature' : 'cleaning'} log, no need to enter it twice.</p>` : h;
}
function fieldInner(f, v) {
  const id = 'f-' + f.k;
  switch (f.type) {
    case 'text': return `<label class="f" for="${id}">${esc(f.label)}</label><input class="in" id="${id}" data-k="${f.k}" value="${esc(v ?? '')}" placeholder="${esc(f.placeholder || '')}">`;
    case 'area': return `<div class="${f.failOnly ? 'fail-only hide' : ''}" data-wrap="${f.k}"><label class="f" for="${id}">${esc(f.label)}</label><textarea class="in" id="${id}" data-k="${f.k}" placeholder="${esc(f.placeholder || '')}">${esc(v ?? '')}</textarea></div>`;
    case 'time': return `<label class="f" for="${id}">${esc(f.label)}</label><input class="in" type="time" id="${id}" data-k="${f.k}" value="${esc(v ?? '')}">`;
    case 'datetime': return `<label class="f" for="${id}">${esc(f.label)}</label><input class="in" type="datetime-local" id="${id}" data-k="${f.k}" value="${esc(v ?? '')}">`;
    case 'date': return `<label class="f" for="${id}">${esc(f.label)}</label><input class="in" type="date" id="${id}" data-k="${f.k}" value="${esc(v ?? '')}">`;
    case 'info': return `<div class="info-row"><span class="muted">${esc(f.label)}</span><b data-info="${f.k}">—</b></div>`;
    case 'choice': {
      const opts = optionsFor(f, v);
      return `<label class="f">${esc(f.label)}</label><div class="choices" data-k="${f.k}" data-choice>${opts.map(([val, l]) => `<button type="button" data-v="${esc(val)}" aria-pressed="${String(v) === String(val)}">${esc(l)}</button>`).join('')}</div>`;
    }
    case 'tick': return `<button type="button" class="tick ${v === true ? 'on' : ''}" data-k="${f.k}" data-tick aria-pressed="${v === true}"><span class="box">${TICK}</span><span class="lbl">${esc(f.label)}${f.critical ? ' <span class="crit">Critical</span>' : ''}</span></button>`;
    case 'num': {
      const L = limitFor(f);
      const lim = L ? `${L.max != null ? (L.strict ? 'below ' : '≤ ') + L.max : '≥ ' + L.min}${f.unit && f.unit !== '°C' ? ' ' + f.unit : f.unit ? ' °C' : ''}` : '';
      if (f.big) return `<label class="f">${esc(f.label)}${lim ? ` <span class="lim">limit ${lim}</span>` : ''}</label>
        <div class="bignum" data-numwrap="${f.k}"><button type="button" data-nudge="${f.unit === '°C' ? -0.1 : -0.5}" aria-label="Lower">−</button>
        <input data-k="${f.k}" inputmode="decimal" value="${esc(v ?? '')}" placeholder="0.0"><span class="u">${esc(f.unit || '')}</span>${f.unit === '°C' ? '<button type="button" class="pm pm-big" data-flipsign aria-label="Switch between above and below zero">±</button>' : ''}
        <button type="button" data-nudge="${f.unit === '°C' ? 0.1 : 0.5}" aria-label="Higher">+</button></div><div class="live" data-live="${f.k}"></div>`;
      return `<label class="f" for="${id}">${esc(f.label)}${lim ? ` <span class="lim">limit ${lim}</span>` : ''}</label>
        <div class="numrow" data-numwrap="${f.k}">${f.unit === '°C' ? '<button type="button" class="pm" data-flipsign aria-label="Switch between above and below zero">±</button>' : ''}<input class="in" id="${id}" data-k="${f.k}" inputmode="${f.dec ? 'decimal' : 'numeric'}" value="${esc(v ?? '')}">${f.unit ? `<span class="u">${esc(f.unit)}</span>` : ''}<span class="live" data-live="${f.k}"></span></div>`;
    }
    case 'checklist': {
      const val = v || {};
      return `<label class="f">${esc(f.label)}</label><div class="clist" data-k="${f.k}" data-checklist>
        <div class="cl-head"><span></span>${f.cols.map(c => `<span>${esc(c)}</span>`).join('')}</div>
        ${f.options.map(o => `<div class="cl-row" data-area="${esc(o)}"><span class="cl-l">${esc(o)}</span>
          <button type="button" class="mini ${val[o]?.cleaned ? 'on' : ''}" data-col="cleaned" aria-label="Cleaned">${TICK}</button>
          <button type="button" class="mini ${val[o]?.sanitised ? 'on' : ''}" data-col="sanitised" aria-label="Sanitised">${TICK}</button></div>`).join('')}
        <button type="button" class="btn quiet sm" data-allclean style="margin-top:4px">Tick both for everything</button></div>`;
    }
    case 'slices': {
      const rows = (v && v.length ? v : []).concat(Array.from({ length: Math.max(0, 10 - (v?.length || 0)) }, () => ({})));
      return `<label class="f">${esc(f.label)} <span class="lim">${FS().limits.releaseLossPct != null ? 'release at ≥ ' + FS().limits.releaseLossPct + '% loss' : 'no release threshold set yet'}</span></label>
        <div class="slices" data-k="${f.k}" data-slices><div class="sl-h"><span>#</span><span>Thick mm</span><span>Raw g</span><span>Dry g</span><span>Loss</span></div>
        ${rows.map((r, i) => sliceRow(r, i)).join('')}</div>
        <button type="button" class="btn quiet sm" data-addslice>Add a slice (validation batch)</button>`;
    }
    case 'vslices': {
      const rows = (v && v.length ? v : []).concat(Array.from({ length: Math.max(0, 15 - (v?.length || 0)) }, () => ({})));
      return `<label class="f">${esc(f.label)} <span class="lim">raw weight at slicing, before marinating</span></label>
        <div class="slices vsl" data-k="${f.k}" data-vslices><div class="sl-h"><span>#</span><span>Position</span><span>mm</span><span>Raw g</span><span>Dry g</span><span>Loss</span><span>Rk</span><span>Lab aw</span></div>
        ${rows.map((r, i) => vsliceRow(r, i)).join('')}</div>
        <button type="button" class="btn quiet sm" data-addvslice>Add a slice</button>
        <p class="hint">Loss % and rank fill in as you type. The 5 lowest-loss slices are highlighted: they go to the lab, and their aw results go in the last column.</p>
        <div class="valbox" id="valInfo"></div>`;
    }
  }
  return '';
}
const sliceRow = (r, i) => `<div class="sl-r"><span class="n">${i + 1}</span><input inputmode="decimal" data-s="thick" value="${esc(r.thick ?? '')}"><input inputmode="decimal" data-s="raw" value="${esc(r.raw ?? '')}"><input inputmode="decimal" data-s="dry" value="${esc(r.dry ?? '')}"><span class="loss">—</span></div>`;

const vsliceRow = (r, i) => `<div class="sl-r"><span class="n">${i + 1}</span><input class="pos" data-s="pos" value="${esc(r.pos ?? '')}" placeholder="top L"><input inputmode="decimal" data-s="thick" value="${esc(r.thick ?? '')}"><input inputmode="decimal" data-s="raw" value="${esc(r.raw ?? '')}"><input inputmode="decimal" data-s="dry" value="${esc(r.dry ?? '')}"><span class="loss">—</span><span class="rk"></span><input class="aw" inputmode="decimal" data-s="aw" value="${esc(r.aw ?? '')}"></div>`;

/** Same maths as validationResults() on the server, for live feedback. */
function valCalc(rows, awMax) {
  const n = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v)), r1 = x => Math.round(x * 10) / 10;
  const all = rows.map((r, i) => { const raw = n(r.raw), dry = n(r.dry); return { no: i + 1, thick: n(r.thick), loss: raw > 0 && dry != null ? r1((raw - dry) / raw * 100) : null, aw: n(r.aw) }; });
  const done = all.filter(r => r.loss != null).sort((a, b) => a.loss - b.loss || (b.thick ?? 0) - (a.thick ?? 0));
  done.forEach((r, i) => { r.rank = i + 1; });
  const sel = done.length >= 5 ? done.slice(0, 5) : [];
  const labDone = sel.length === 5 && sel.every(r => r.aw != null);
  const failed = sel.filter(r => r.aw != null && r.aw >= awMax);
  const thr = labDone && !failed.length ? Math.min(...sel.map(r => r.loss)) : null;
  const th = sel.map(r => r.thick).filter(t => t != null);
  return { all, done: done.length, sel, labDone, failed, thr, mm: th.length ? Math.max(...th) : null };
}

function readForm(root, fields) {
  const data = {};
  for (const f of fields) {
    if (f.type === 'info') continue;
    if (f.type === 'tick') data[f.k] = $(`[data-tick][data-k="${f.k}"]`, root)?.classList.contains('on') || false;
    else if (f.type === 'choice') data[f.k] = $(`[data-choice][data-k="${f.k}"] [aria-pressed="true"]`, root)?.dataset.v ?? '';
    else if (f.type === 'checklist') {
      const out = {};
      $$('.cl-row', root).forEach(r => { const c = $('[data-col=cleaned]', r).classList.contains('on'), s = $('[data-col=sanitised]', r).classList.contains('on'); if (c || s) out[r.dataset.area] = { cleaned: c, sanitised: s }; });
      data[f.k] = out;
    } else if (f.type === 'vslices') {
      data[f.k] = $$('.sl-r', $('[data-vslices]', root)).map(r => ({ pos: $('[data-s=pos]', r).value.trim(), thick: $('[data-s=thick]', r).value.trim(), raw: $('[data-s=raw]', r).value.trim(), dry: $('[data-s=dry]', r).value.trim(), aw: $('[data-s=aw]', r).value.trim() }))
        .filter(r => r.pos || r.thick || r.raw || r.dry || r.aw).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === 'pos' ? v : v === '' ? null : Number(v.replace(',', '.'))])));
    } else if (f.type === 'slices') {
      data[f.k] = $$('.sl-r', root).map(r => ({ thick: $('[data-s=thick]', r).value.trim(), raw: $('[data-s=raw]', r).value.trim(), dry: $('[data-s=dry]', r).value.trim() }))
        .filter(r => r.thick || r.raw || r.dry).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === '' ? null : Number(v)])));
    } else {
      const el = $(`[data-k="${f.k}"]`, root); if (!el) continue;
      const v = el.value.trim();
      data[f.k] = f.type === 'num' ? (v === '' ? null : Number(v.replace(',', '.').replace(/[−–]/g, '-'))) : v;
    }
  }
  return data;
}

/** Live colours and worked-out values while filling in. Server re-checks on save. */
function liveCheck(root, fields, ctx = {}) {
  const data = readForm(root, fields);
  let anyFail = false;
  for (const f of fields.filter(f => f.type === 'num' && f.limit)) {
    const L = limitFor(f), v = data[f.k], out = $(`[data-live="${f.k}"]`, root), wrap = $(`[data-numwrap="${f.k}"]`, root);
    if (!out || !L) continue;
    let st = '';
    if (v != null && !Number.isNaN(v)) st = (L.max != null && (L.strict ? v >= L.max : v > L.max)) || (L.min != null && v < L.min) ? 'bad' : 'ok';
    if (st === 'bad') anyFail = true;
    out.className = 'live ' + st; out.textContent = st === 'ok' ? 'Within limit' : st === 'bad' ? 'Over the limit' : '';
    wrap?.classList.toggle('bad', st === 'bad'); wrap?.classList.toggle('ok', st === 'ok');
  }
  // Calibration: tolerance check.
  if (ctx.kind === 'calibration') {
    const e = state.safety.schema.calibration.find(c => c.id === data.equipment);
    const box = $('#calInfo', root);
    if (e && box) {
      const tol = e.tol.pct ? Math.abs(data.reference || 0) * e.tol.pct / 100 : e.tol.abs;
      const has = data.reading != null && data.reference != null;
      const bad = has && Math.abs(data.reading - data.reference) > tol + 1e-9;
      anyFail = anyFail || bad;
      box.innerHTML = `${esc(e.freq)} · tolerance ± ${Math.round(tol * 10) / 10} ${esc(e.unit)}${has ? ` · <b class="${bad ? 'bad-t' : 'ok-t'}">${bad ? 'Out of tolerance' : 'In tolerance'}</b>` : ''}`;
    }
  }
  const S = ctx.sections || {};
  const kg = Number(S.slicing?.data?.trimmedKg) || ctx.rawKg || null;
  const R = recipeNow();
  const at = $('[data-at]', root)?.value;
  const set = (k, t) => { const el = $(`[data-info="${k}"]`, root); if (el) el.innerHTML = t; };
  if (ctx.section === 'marinate_start') {
    if (kg) set('targets', recipeShort(kg, ctx.flavour));
    const out = $('[data-live="saltG"]', root);
    if (kg && data.saltG != null && out) {
      const pk = Math.round(data.saltG / kg * 10) / 10, bad = pk < FS().limits.saltMinPerKg;
      anyFail = anyFail || bad;
      out.className = 'live ' + (bad ? 'bad' : 'ok'); out.textContent = `${pk} g/kg${bad ? ' · below ' + FS().limits.saltMinPerKg : ''}`;
    }
  }
  const hrs = (fromKey) => S[fromKey]?.at && at ? Math.round((new Date(at) - new Date(S[fromKey].at)) / 36e5 * 10) / 10 : null;
  if (ctx.section === 'marinate_end') { const h = hrs('marinate_start'); if (h != null) { const bad = h < FS().limits.marinateMinH; anyFail = anyFail || bad; set('hours', `<span class="${bad ? 'bad-t' : 'ok-t'}">${h} hours</span>`); } else set('hours', 'Save the start first'); }
  if (ctx.section === 'drying_end') { const h = hrs('drying_start'); set('hours', h != null ? `${h} hours` : '—'); }
  if (ctx.section === 'spice' && data.madeG != null && data.leftoverG != null) {
    const net = data.madeG - data.leftoverG - (data.fallOff || 0), spare = data.leftoverG + (data.fallOff || 0);
    set('perKg', kg ? `${Math.round(net)} g · ${Math.round(net / kg * 10) / 10} g/kg <span class="muted">(target ${R.spiceOnMeat ?? Math.round(((R.coriander || 0) + (R.pepper || 0) + (ctx.flavour === 'dryheat' ? R.chilli || 0 : 0)) * 10) / 10} g/kg)</span>` : `${Math.round(net)} g`);
    if (data.madeG > 0) set('spare', `${Math.round(spare)} g <span class="muted">(${Math.round(spare / data.madeG * 100)}% of the mix)</span>`);
  }
  if (ctx.section === 'post' && kg && data.finalKg) set('yield', `${Math.round(data.finalKg / kg * 1000) / 10}%`);
  if (ctx.section === 'slices') {
    const thr = FS().limits.releaseLossPct;
    $$('.sl-r', root).forEach(r => {
      const raw = parseFloat($('[data-s=raw]', r).value), dry = parseFloat($('[data-s=dry]', r).value), o = $('.loss', r);
      if (raw > 0 && !Number.isNaN(dry)) { const l = Math.round((raw - dry) / raw * 1000) / 10; const bad = thr != null && l < thr; anyFail = anyFail || bad; o.textContent = l + '%'; o.className = 'loss ' + (thr == null ? '' : bad ? 'bad' : 'ok'); }
      else { o.textContent = '—'; o.className = 'loss'; }
    });
  }
  if (ctx.kind === 'validation') {
    const box = $('[data-vslices]', root), awMax = FS().limits.awMax ?? 0.85;
    const rowsEl = $$('.sl-r', box);
    const raw = rowsEl.map(r => ({ thick: $('[data-s=thick]', r).value, raw: $('[data-s=raw]', r).value, dry: $('[data-s=dry]', r).value, aw: $('[data-s=aw]', r).value }));
    const v = valCalc(raw, awMax);
    rowsEl.forEach((r, i) => {
      const x = v.all[i], o = $('.loss', r);
      o.textContent = x.loss != null ? x.loss + '%' : '—'; o.className = 'loss';
      $('.rk', r).textContent = x.rank ?? '';
      const lab = v.sel.some(s => s.no === x.no); r.classList.toggle('lab', lab);
      const aw = $('[data-s=aw]', r); aw.disabled = !lab && !aw.value; aw.classList.toggle('bad', x.aw != null && x.aw >= awMax);
      const th = parseFloat($('[data-s=thick]', r).value); $('[data-s=thick]', r).style.color = th > FS().limits.thickMax ? 'var(--bad)' : '';
    });
    if (v.failed.length) anyFail = true;
    const sr = data.scaleRead, scaleBad = sr != null && Math.abs(sr - 500) > 5; if (scaleBad) anyFail = true;
    const out = $('#valInfo', root);
    if (out) out.innerHTML = `${scaleBad ? `<div class="bad-t" style="margin-bottom:6px"><b>Scale out of tolerance</b> (500 g ± 5 g)</div>` : ''}
      <div class="between"><span class="muted">Slices complete</span><b>${v.done} of 15</b></div>
      <div class="between"><span class="muted">Send to lab</span><b>${v.sel.length ? 'Slices ' + v.sel.map(s => s.no).join(', ') : 'Needs 5 slices with dry weights'}</b></div>
      ${v.failed.length ? `<div class="bad-t" style="margin-top:6px"><b>Slice ${v.failed.map(f => f.no).join(', ')} at or above ${awMax} aw.</b> No threshold. Dry longer and repeat the setup run.</div>`
        : v.thr != null ? `<div style="margin-top:8px"><span class="muted">Release threshold</span><br><b class="big ok-t">${v.thr}% weight loss</b> <span class="muted">for slices up to ${v.mm ?? '—'} mm</span></div>`
        : `<div class="muted small" style="margin-top:6px">${v.sel.length ? 'Threshold appears when all 5 lab results are in and below ' + awMax + '.' : ''}</div>`}`;
  }
  $$('.fail-only', root).forEach(el => el.classList.toggle('hide', !anyFail && !$('textarea', el).value));
  return anyFail;
}

/**
 * Open a record form. opts: { kind, section, batchId, existing, prefill, back }
 */
async function sheetFsForm(opts) {
  const sv = await ensureSafety(); if (!sv) { toast('Couldn’t load the records', true); return; }
  const { kind, section, batchId, existing } = opts;
  let fields, title, note = '', ctx = { kind, section };
  if (kind === 'batch') {
    const sec = sv.schema.batch.find(s => s.key === section);
    fields = sec.fields; title = `${sec.no}. ${sec.title}`;
    note = [sec.ccp ? `<span class="chip bad">${esc(sec.ccp)}</span>` : '', sec.note ? `<span class="small muted">${esc(sec.note)}</span>` : ''].filter(Boolean).join(' ');
    ctx.sections = opts.sections || {}; const bb = state.data.batches.find(b => b.id === batchId); ctx.rawKg = bb?.raw_kg; ctx.flavour = bb?.flavour;
    if (section === 'marinate_start' || section === 'spice') {
      const kgR = Number(ctx.sections.slicing?.data?.trimmedKg) || ctx.rawKg;
      note += ` <button type="button" class="btn quiet sm" data-do="recipe" data-id="${batchId}" data-kg="${kgR}" style="padding:0;min-height:28px">Full recipe for ${n1(kgR)} kg ›</button>`;
    }
  } else { fields = sv.schema.logs[kind].fields; title = sv.schema.logs[kind].title; }
  // Retired fields only come up when correcting a record that used them, so the value isn’t lost.
  fields = fields.filter(f => !f.retired || (existing?.data?.[f.k] != null && existing.data[f.k] !== ''));
  const remember = sv.remember[section || kind] || {};
  const base = existing ? existing.data : { ...Object.fromEntries(fields.filter(f => f.remember && remember[f.k]).map(f => [f.k, remember[f.k]])), ...(opts.prefill || {}) };
  if (kind === 'chiller' && !base.unit) base.unit = FS().units[0];
  if (kind === 'batch' && section === 'receiving' && !existing && base.weightKg == null && ctx.rawKg && !ctx.sections.slicing) base.weightKg = Number(ctx.rawKg);
  const needInitials = !FS().initials;
  const bcode = batchId ? state.data.batches.find(b => b.id === batchId)?.code : null;

  openSheet(title, `
    ${bcode ? `<div class="between" style="margin-bottom:4px"><span class="code">${esc(bcode)}</span>${note}</div>` : note ? `<div style="margin-bottom:4px">${note}</div>` : ''}
    ${existing ? `<div class="note info" style="margin:6px 0 4px">${kind === 'validation' ? 'Adding to a saved validation run. Each update is kept in the history.' : 'You’re correcting a saved record. The original is kept, with your reason.'}</div>` : ''}
    ${needInitials ? `<label class="f">Your initials</label><input class="in" data-initials maxlength="8" placeholder="MB" style="text-transform:uppercase"><p class="hint">Signs every record, like on paper. Saved for next time.</p>` : ''}
    ${kind === 'calibration' ? '' : ''}
    ${fields.map(f => fieldHtml(f, base[f.k])).join('')}
    ${kind === 'calibration' ? `<div class="hint" id="calInfo"></div>` : ''}
    ${kind === 'corrective' ? `<label class="f">Batch (if a batch is affected)</label><select class="in" data-batch><option value="">No batch</option>${state.data.batches.map(b => `<option value="${b.id}" ${String(b.id) === String(batchId || existing?.batch_id || '') ? 'selected' : ''}>${esc(b.code)} · ${esc(flavourLabel(b.flavour))}</option>`).join('')}</select>` : ''}
    <label class="f">When</label><input class="in" type="datetime-local" data-at value="${existing ? toLocalInput(existing.at) : timeNow()}">
    ${existing ? `<label class="f">What changed and why</label><input class="in" data-reason placeholder="Typed 35 instead of 3.5" value="${kind === 'validation' ? 'Results added (dry weights / lab aw)' : ''}">` : ''}
    <div class="err"></div>
    <div class="sh-f"><button class="btn full" data-save>${existing ? 'Save correction' : 'Save'}${FS().initials ? ` · ${esc(FS().initials)}` : ''}</button></div>`, root => {
    const update = () => liveCheck(root, fields, ctx);
    // Calibration: fill in the reference for the chosen check.
    if (kind === 'calibration') root.addEventListener('click', e => {
      const b = e.target.closest('[data-choice][data-k="equipment"] button'); if (!b) return;
      setTimeout(() => { const eq = sv.schema.calibration.find(c => c.id === b.dataset.v); const ref = $('[data-k="reference"]', root); if (eq && eq.reference != null && !existing) ref.value = eq.reference; update(); });
    });
    root.addEventListener('input', update); root.addEventListener('click', () => setTimeout(update));
    update();
    const btn = $('[data-save]', root);
    btn.onclick = async () => {
      const err = $('.err', root); err.textContent = '';
      const data = readForm(root, fields);
      // Unticked boxes: confirm before saving them as "not done".
      const unticked = fields.filter(f => f.type === 'tick' && !f.optional && !data[f.k]);
      if (unticked.length && !btn.dataset.armed) {
        const crit = unticked.filter(f => f.critical).length;
        err.textContent = crit ? `${plural(crit, 'critical check')} not ticked. That will record a failed limit.` : `${plural(unticked.length, 'box')} not ticked. They’ll be saved as not done.`;
        arm(btn, 'Tap again to save anyway', 'btn danger full'); return;
      }
      if (btn.dataset.armed) delete btn.dataset.armed;
      if (needInitials) {
        const ini = $('[data-initials]', root).value.trim();
        if (!ini) { err.textContent = 'Add your initials first.'; return; }
        const r = await post({ action: 'fs-settings', initials: ini });
        if (!r.ok) { err.textContent = r.data.error; return; }
        state.safety.settings.initials = ini.toUpperCase();
      }
      const body = { action: 'fs-save', kind, section, batchId: kind === 'corrective' ? ($('[data-batch]', root).value || null) : batchId, data,
        at: new Date($('[data-at]', root).value).toISOString(), replaces: existing?.id, reason: $('[data-reason]', root)?.value };
      btn.disabled = true; const label = btn.innerHTML; btn.textContent = 'Saving…';
      const r = await post(body);
      btn.disabled = false; btn.innerHTML = label;
      if (!r.ok) { err.textContent = r.data.error || 'Couldn’t save that.'; return; }
      const rec = r.data.record;
      // Move on straight away; the rest of the app refreshes in the background.
      Promise.all([loadSafety(), loadBoss()]).then(render);
      if (rec.pass === false && kind !== 'corrective' && !(data.action || '').trim()) {
        toast('Saved. A limit wasn’t met.', true);
        // Straight into the corrective action, filled in with what failed.
        closeSheet();
        setTimeout(() => sheetFsForm({ kind: 'corrective', batchId: kind === 'batch' ? batchId : null,
          prefill: { what: rec.fails.join('; '), limit: kind === 'batch' ? title : KIND_LABEL[kind], found: 'Routine check' } }), 280);
        return;
      }
      toast(r.data.msg || 'Saved', rec.pass === false);
      if (opts.back) opts.back(); else closeSheet();
    };
  }, opts.back);
}

function valRecordHtml(r) {
  const v = r.result?.derived?.validation; if (!v) return '';
  const cur = FS().limits.releaseLossPct;
  return `<div class="card mt" style="overflow-x:auto"><table class="t pp-t"><tr><th>#</th><th>Pos</th><th>mm</th><th>Raw</th><th>Dry</th><th>Loss %</th><th>Rk</th><th>aw</th></tr>${v.rows.map(x =>
    `<tr${x.lab ? ' style="background:#f6ecd9;font-weight:600"' : ''}><td>${x.no}</td><td>${esc(x.pos || '')}</td><td>${x.thick ?? ''}</td><td>${x.raw ?? ''}</td><td>${x.dry ?? ''}</td><td>${x.loss ?? ''}</td><td>${x.rank ?? ''}</td><td>${x.aw ?? ''}</td></tr>`).join('')}</table>
    <p class="small muted" style="margin:8px 0 0">Highlighted: the 5 lowest-loss slices sent to the lab.</p></div>
    ${v.threshold != null ? `<div class="valbox"><span class="muted">Release threshold</span><br><b class="big ok-t">${v.threshold}% weight loss</b> <span class="muted">for slices up to ${v.appliesToMm ?? '—'} mm</span>
      ${cur === v.threshold ? `<p class="small ok-t" style="margin:6px 0 0">This is your current release threshold.</p>` : `<button class="btn full mt" data-do="fs-use-threshold" data-v="${v.threshold}">Use ${v.threshold}% as the release threshold</button>`}</div>` : ''}`;
}

/* ---------- one batch's record ---------- */
async function sheetFsBatch(batchId) {
  openSheet('Batch record', '<div class="skel" style="height:300px"></div>');
  await ensureSafety();
  const r = await api('/api/boss?record=' + batchId);
  if (!r.ok) { $('#shBody').innerHTML = `<div class="err">${esc(r.data.error || 'Couldn’t load it.')}</div>`; return; }
  const { sections: S, release, progress, corrective, history } = r.data;
  const b = state.data.batches.find(x => x.id === batchId);
  const days = [...new Set(state.safety.schema.batch.map(s => s.day))];
  const icon = (s) => { const x = S[s.key]; if (!x) return `<span class="sdot">${s.no}</span>`; if (x.pass === false) return '<span class="sdot bad">!</span>'; if (x.pass === null) return '<span class="sdot part">…</span>'; return `<span class="sdot ok">${TICK}</span>`; };
  const back = () => sheetFsBatch(batchId);
  $('#shTitle').textContent = `${b.code} · Batch record`;
  $('#shBody').innerHTML = `
    <div class="between"><span class="btitle" style="margin:0">${esc(flavourLabel(b.flavour))} · ${n1(b.raw_kg)} kg</span>${progress.released ? '<span class="chip ok">Released</span>' : progress.failed.length ? '<span class="chip bad">Check failed</span>' : `<span class="chip gold">${progress.done} of ${progress.total}</span>`}</div>
    <div class="bar ${progress.failed.length ? 'bad' : progress.released ? 'ok' : ''}" style="margin:10px 0 4px"><i style="width:${progress.done / progress.total * 100}%"></i></div>
    <button class="btn sec2 full mt" data-do="fs-paper" data-id="${batchId}">View as paper record</button>
    ${days.map(day => `<label class="f">${esc(day)}</label><div class="card flush list mb0">${state.safety.schema.batch.filter(s => s.day === day && s.key !== 'release').map(s => {
      const x = S[s.key];
      const sub = x ? `${when(x.at)} · ${esc(x.initials || '')}${x.result?.fails?.length ? ' · <b class="bad-t">' + esc(x.result.fails[0]) + '</b>' : x.result?.missing?.length ? ' · ' + esc(x.result.missing[0]) : ''}` : (s.ccp ? esc(s.ccp) : 'Not done yet');
      return `<button class="it" data-do="fs-section" data-id="${batchId}" data-section="${s.key}">${icon(s)}<span class="main"><span class="t">${esc(s.title)}</span><span class="d">${sub}</span></span>${CHEV}</button>`;
    }).join('')}</div>`).join('')}
    <label class="f">Release for sale</label>
    <div class="card mb0">${S.release ? `<div class="row"><span class="sdot ok">${TICK}</span><div><b>Released</b><div class="small muted">${when(S.release.at)} · ${esc(S.release.initials)}</div></div></div>
       ${b.packedBags ? `<p class="small muted" style="margin:10px 0 0">${plural(b.packedBags, 'bag')} in stock from this batch.</p>` : `<button class="btn full mt" data-do="pack" data-id="${batchId}">Count bags into stock</button>`}` :
      `${release.map(c => `<div class="rel ${c.ok ? 'ok' : ''}"><span class="mini ${c.ok ? 'on' : ''}">${TICK}</span><span>${esc(c.label)}</span></div>`).join('')}
       <button class="btn full mt" data-do="fs-release" data-id="${batchId}" ${release.every(c => c.ok) ? '' : 'disabled'}>Release batch for sale · ${esc(FS().initials || '')}</button>
       ${release.every(c => c.ok) ? '' : '<p class="hint">Everything above needs a tick first.</p>'}`}</div>
    <label class="f">Corrective actions</label>
    <div class="card flush list mb0">${corrective.length ? corrective.map(c => `<button class="it" data-do="fs-record" data-id="${c.id}"><span class="main"><span class="t">${esc(String(c.data.what || '').slice(0, 80))}</span><span class="d">${when(c.at)}</span></span>${resultChip(c)}</button>`).join('') : '<div class="empty">None for this batch.</div>'}</div>
    <button class="btn sec2 full mt" data-do="fs-log" data-kind="corrective" data-batch="${batchId}">Log a corrective action</button>
    ${history.length ? `<p class="hint mt">${plural(history.length, 'earlier version')} kept for this batch. They show on the verifier printout.</p>` : ''}`;
  state.fsBatchCtx = { batchId, sections: S, back };
}


/* ---------- the batch record laid out like the paper form, to copy across ---------- */
async function sheetPaper(batchId) {
  openSheet('Copy to paper', '<div class="skel" style="height:320px"></div>', null, () => sheetFsBatch(batchId));
  await ensureSafety();
  const r = await api('/api/boss?record=' + batchId);
  if (!r.ok) { $('#shBody').innerHTML = `<div class="err">${esc(r.data.error || 'Couldn’t load it.')}</div>`; return; }
  const S = r.data.sections, b = state.data.batches.find(x => x.id === batchId);
  const schema = state.safety.schema.batch;
  const dt = iso => iso ? new Date(iso).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' }) : '';
  const tm = iso => iso ? new Date(iso).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' }).replace(' ', '').toLowerCase() : '';
  const blank = '<span class="pp-blank">—</span>';
  const val = (f, v) => {
    if (v === undefined || v === null || v === '') return blank;
    if (f.type === 'tick') return v ? '<b class="pp-y">Y</b>' : '<b class="pp-n">N</b>';
    return `<b>${esc(v)}${f.unit ? ' ' + esc(f.unit) : ''}</b>`;
  };
  const row = (label, v, pass) => `<div class="pp-row"><span>${label}</span><span>${v}${pass === true ? ' <span class="pp-ok">✓</span>' : pass === false ? ' <span class="pp-bad">✗</span>' : ''}</span></div>`;
  const L = FS().limits;
  const within = (v, max) => v == null || v === '' ? null : Number(v) <= max;
  const signed = x => x ? `<span class="pp-sig">${esc(x.initials || '')} · ${dt(x.at)} ${tm(x.at)}</span>` : '<span class="pp-sig">Not done yet</span>';
  const head = (no, title, x, ccp) => `<div class="pp-h"><span>${no}&nbsp;&nbsp;${esc(title)}${ccp ? ` <span class="crit">${ccp}</span>` : ''}</span>${signed(x)}</div>`;
  const fieldsOf = k => schema.find(x => x.key === k).fields;
  const plain = (k, skip = []) => { const x = S[k]; return shownFields(fieldsOf(k), x?.data).filter(f => !['info', 'slices'].includes(f.type) && !skip.includes(f.k)).map(f => {
    const v = x?.data?.[f.k]; const lim = f.limit ? L[f.limit.max] : null;
    return row(esc(f.label), val(f, v), lim != null && f.type === 'num' ? within(v, lim) : f.type === 'tick' && x ? v === true : undefined);
  }).join(''); };
  const d = k => S[k]?.result?.derived || {};

  // §3 marinating: start + finish together, like the paper.
  const ms = S.marinate_start, me = S.marinate_end;
  const sl = d('slices').slices || [];
  const packed = b.packed || {};

  $('#shBody').innerHTML = `
    <p class="hint" style="margin:0 0 10px">Laid out in the same order as the paper form. Blanks are steps not recorded yet.</p>
    <div class="pp">
      <div class="pp-top"><div><span class="muted small">Batch no.</span><b>${esc(b.code)}</b></div><div><span class="muted small">Date started</span><b>${dt(b.started_on + 'T12:00')}</b></div>
        <div><span class="muted small">Product</span><b>${esc(flavourLabel(b.flavour))}</b></div><div><span class="muted small">Pack</span><b>${Object.keys(packed).length ? Object.keys(packed).map(g => g + ' g').join(', ') : '—'}</b></div></div>

      ${head(1, 'Receiving', S.receiving)}${plain('receiving')}
      ${head(2, 'Trimming and slicing', S.slicing)}${plain('slicing')}${S.slicing ? row('Time done', `<b>${tm(S.slicing.at)}</b>`) : ''}

      ${head(3, 'Marinating', ms || me, 'CCP 1')}
      ${ms?.result?.derived?.targets ? `<div class="pp-note">Targets: ${esc(ms.result.derived.targets)}</div>` : ''}
      ${row('Salt, actual weighed', val({ unit: 'g' }, ms?.data?.saltG), ms ? (ms.result?.derived?.saltPerKg ?? 99) >= L.saltMinPerKg : undefined)}
      ${ms?.result?.derived?.saltPerKg != null ? row('Salt per kg', `<b>${ms.result.derived.saltPerKg} g/kg</b>`) : ''}
      ${row('Malt vinegar, actual weighed', val({ unit: 'g' }, ms?.data?.vinegarG))}
      ${row('Lea &amp; Perrins, actual', val({ unit: 'mL' }, ms?.data?.worcMl))}
      ${row('Meat fully submerged at start', val({ type: 'tick' }, ms?.data?.submerged), ms ? ms.data.submerged === true : undefined)}
      ${row('Start: date / time', ms ? `<b>${dt(ms.at)} · ${tm(ms.at)}</b>` : blank)}
      ${row('Start: chiller', val({ unit: '°C' }, ms?.data?.chillerC), ms ? within(ms.data.chillerC, L.chillerMax) : undefined)}
      ${row('Finish: date / time', me ? `<b>${dt(me.at)} · ${tm(me.at)}</b>` : blank)}
      ${row('Finish: chiller', val({ unit: '°C' }, me?.data?.chillerC), me ? within(me.data.chillerC, L.chillerMax) : undefined)}
      ${row('Total marinating time', me?.result?.derived?.hours ? `<b>${esc(me.result.derived.hours)}</b>` : blank, me ? me.pass !== false : undefined)}
      ${row('Meat still fully submerged at finish', val({ type: 'tick' }, me?.data?.stillSubmerged), me ? me.data.stillSubmerged === true : undefined)}

      ${head(4, 'Spice application', S.spice)}${plain('spice')}
      ${d('spice').perKg ? row('Spice on meat', `<b>${esc(d('spice').perKg)}</b>`) : ''}
      ${d('spice').spare ? row('Mix not used', `<b>${esc(d('spice').spare)}</b>`) : ''}

      ${head(5, 'Drying', S.drying_start || S.drying_end, 'CCP 2')}${plain('drying_start')}
      ${row('Start: date / time', S.drying_start ? `<b>${dt(S.drying_start.at)} · ${tm(S.drying_start.at)}</b>` : blank)}
      ${S.drying_end && 'midC' in S.drying_end.data ? row('Mid-cycle air temperature', val({ unit: '°C' }, S.drying_end.data.midC)) : ''}
      ${row('Mid-cycle check', S.drying_end?.data?.midCheck ? `<b>${esc(S.drying_end.data.midCheck)}</b>` : blank)}
      ${row('Finish: date / time', S.drying_end ? `<b>${dt(S.drying_end.at)} · ${tm(S.drying_end.at)}</b>` : blank)}
      ${row('Total drying time', d('drying_end').hours ? `<b>${esc(d('drying_end').hours)}</b>` : blank)}

      ${head(6, 'Sample slices and water activity', S.slices, 'CCP 2')}
      ${row('Release threshold', L.releaseLossPct != null ? `<b>${L.releaseLossPct}% weight loss</b>` : blank)}
      ${sl.length ? `<table class="t pp-t"><tr><th>#</th><th>mm</th><th>Raw g</th><th>Dry g</th><th>Loss</th><th></th></tr>${sl.map(x => `<tr><td>${x.no}</td><td>${x.thick ?? ''}</td><td>${x.raw ?? ''}</td><td>${x.dry ?? ''}</td><td>${x.loss != null ? x.loss + '%' : ''}</td><td>${x.pass == null ? '' : x.pass ? '<span class="pp-ok">✓</span>' : '<span class="pp-bad">✗</span>'}</td></tr>`).join('')}</table>` : row('Slices', blank)}
      ${row('Method', val({}, S.slices?.data?.method))}
      ${row('Result', S.slices?.data?.aw != null ? `<b>${S.slices.data.aw} aw</b>` : S.slices?.data?.method === 'Weight loss' && S.slices.pass === true ? '<b>All slices at or above threshold</b>' : blank, S.slices ? S.slices.pass === true ? true : S.slices.pass === false ? false : undefined : undefined)}

      ${head(7, 'Post-drying assessment', S.post)}${plain('post')}${d('post').yield ? row('Yield vs trimmed weight', `<b>${esc(d('post').yield)}</b>`) : ''}

      ${head(8, 'Packaging and labelling', S.packing)}${plain('packing')}
      ${row('Best before', b.best_before ? `<b>${dt(b.best_before + 'T12:00')}</b>` : blank)}
      ${(state.data.sizes || []).map(z => z.grams).map(g => row(`${g} g packs`, packed[g] ? `<b>${packed[g]}</b>` : blank)).join('')}
      ${row('Packed date', b.packed_on ? `<b>${dt(b.packed_on + 'T12:00')}</b>` : blank)}

      ${head(9, 'Release', S.release)}
      ${(r.data.release || []).map(c => row(esc(c.label), c.ok ? '<span class="pp-ok">✓</span>' : blank)).join('')}
      ${row('Released for sale', S.release ? `<b>${esc(S.release.initials)} · ${dt(S.release.at)}</b>` : blank)}

      ${head(10, 'Notes and corrective actions', null).replace('Not done yet', '')}
      ${b.notes ? `<div class="pp-note">${esc(b.notes)}</div>` : ''}
      ${(r.data.corrective || []).map(c => `<div class="pp-note"><b>${dt(c.at)}:</b> ${esc(c.data.what || '')}${c.data.immediate ? ' · Action: ' + esc(c.data.immediate) : ''}${c.data.decision ? ' · ' + esc(c.data.decision) : ''}</div>`).join('') || (!b.notes ? row('Notes', blank) : '')}
    </div>`;
}

/* ---------- one saved record ---------- */
async function sheetFsRecord(id) {
  await ensureSafety();
  let r = state.safety.records.find(x => x.id === id);
  if (!r) { await loadSafety(); r = state.safety.records.find(x => x.id === id); }
  if (!r) { toast('Couldn’t find that record', true); return; }
  const fields = r.kind === 'skip' ? [] : shownFields(state.safety.schema.logs[r.kind].fields, r.data);
  const val = (f) => {
    const v = r.data[f.k];
    if (f.type === 'tick') return v ? '<b class="ok-t">Yes</b>' : '<b class="bad-t">No</b>';
    if (f.type === 'checklist') return Object.entries(v || {}).map(([k, x]) => `${esc(k)}: ${x.cleaned ? 'cleaned' : ''}${x.cleaned && x.sanitised ? ' + ' : ''}${x.sanitised ? 'sanitised' : ''}`).join('<br>') || '—';
    if (f.type === 'choice' && f.options === 'calibration') { const e = state.safety.schema.calibration.find(c => c.id === v); return e ? esc(`${e.label}: ${e.check}`) : '—'; }
    if (f.type === 'vslices') { const vr = r.result?.derived?.validation; return vr ? `${vr.done} of 15 complete` : '—'; }
    if ((f.type === 'datetime' || f.type === 'date') && v) { const [d, t] = String(v).split('T'); return esc(`${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}${t ? ' ' + t.slice(0, 5) : ''}`); }
    return v == null || v === '' ? '<span class="faint">—</span>' : esc(v) + (f.unit ? ' ' + esc(f.unit) : '');
  };
  openSheet(KIND_LABEL[r.kind], `
    <div class="between"><span class="small muted">${when(r.at)} · ${esc(r.initials || '')}${r.code ? ' · ' + esc(r.code) : ''}</span>${resultChip(r)}</div>
    ${(r.result?.fails || []).map(f => `<div class="note" style="margin-top:10px;background:var(--bad-soft);color:var(--bad)"><b>${esc(f)}</b></div>`).join('')}
    <div class="card mt">${r.kind === 'skip' ? `<b>${esc(r.data.title)}</b><p class="muted" style="margin:6px 0 0">Not done: ${esc(r.data.reason)}</p>` :
      fields.map(f => `<div class="kv"><span class="muted">${esc(f.label)}</span><span>${val(f)}</span></div>`).join('')}</div>
    ${r.kind === 'validation' ? valRecordHtml(r) : ''}
    ${r.replaces ? `<p class="hint">This ${r.kind === 'validation' ? 'updates' : 'corrects'} an earlier entry: ${esc(r.reason || '')}</p>` : ''}
    ${r.kind !== 'skip' ? `<button class="btn sec2 full mt" data-do="fs-correct" data-id="${r.id}">${r.kind === 'corrective' && !r.data.closed ? 'Update or close' : r.kind === 'validation' ? 'Add dry weights or lab results' : 'Correct this record'}</button>` : ''}
    <label class="f">Not valid?</label>
    <div class="row"><input class="in" data-void-reason placeholder="Entered twice by mistake" style="flex:1"><button class="btn danger sm" style="min-height:46px" data-do="fs-void" data-id="${r.id}">Remove</button></div>
    <p class="hint">Removed records are kept and marked “not valid” on the printout, the same as one line through on paper.</p>`);
}

/* ---------- reminders ---------- */
function sheetFsReminders() {
  const s = FS();
  const list = JSON.parse(JSON.stringify(s.reminders));
  const sched = r => r.freq === '12weeks' ? 'Every 12 weeks, from the last check' : r.freq === 'monthly' ? `Monthly on the ${r.monthDay}${['st', 'nd', 'rd'][((r.monthDay + 90) % 100 - 10) % 10 - 1] || 'th'} · ${r.time}`
    : `${r.days.length === 7 ? 'Every day' : r.days.map(d => DAYS[d - 1]).join(', ')} · ${r.time}`;
  const draw = () => {
    $('#shBody').innerHTML = `
      <div class="card"><div class="switch"><div><b>Show reminders in the app</b><div class="small muted">Due checks show on Today and Safety until you log them or mark them not done.</div></div><input type="checkbox" data-master ${s.remindersOn ? 'checked' : ''}></div></div>
      <div class="card flush list">${list.map((r, i) => `<div class="it"><span class="main" data-edit="${i}" style="cursor:pointer"><span class="t">${esc(r.title)}</span><span class="d">${esc(KIND_LABEL[r.kind])} · ${esc(sched(r))}</span></span>
        <label class="switch" style="border:0;padding:0"><input type="checkbox" data-en="${i}" ${r.enabled ? 'checked' : ''} aria-label="On or off"></label></div>`).join('')}</div>
      <button class="btn sec2 full" data-add>${PLUS} Add a reminder</button>
      <div class="err"></div>
      <div class="sh-f"><button class="btn full" data-savereminders>Save reminders</button></div>`;
    const root = $('#shBody');
    $$('[data-en]', root).forEach(c => c.onchange = () => { list[+c.dataset.en].enabled = c.checked; });
    $('[data-master]', root).onchange = e => { s.remindersOn = e.target.checked; };
    $$('[data-edit]', root).forEach(el => el.onclick = () => edit(+el.dataset.edit));
    $('[data-add]', root).onclick = () => { list.push({ id: 'r' + Date.now(), title: 'Fridge temperature check', kind: 'chiller', freq: 'daily', days: [1, 2, 3, 4, 5, 6, 7], time: '12:00', monthDay: 1, enabled: true }); edit(list.length - 1); };
    $('[data-savereminders]', root).onclick = e => act({ action: 'fs-settings', remindersOn: s.remindersOn, reminders: list }, { btn: e.target, errEl: $('.err', root) }).then(x => x && loadSafety());
  };
  const edit = i => {
    const r = list[i];
    $('#shBody').innerHTML = `
      <label class="f">Name</label><input class="in" data-t value="${esc(r.title)}">
      <label class="f">What to log</label>${choiceHtml('kind', [['chiller', 'Fridge temp'], ['cleaning', 'Cleaning'], ['calibration', 'Calibration']], r.kind)}
      <label class="f">How often</label>${choiceHtml('freq', [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['12weeks', 'Every 12 weeks']], r.freq)}
      <div data-daysbox><label class="f">On these days</label><div class="choices days">${DAYS.map((d, k) => `<button type="button" data-day="${k + 1}" aria-pressed="${r.days.includes(k + 1)}">${d}</button>`).join('')}</div></div>
      <div data-mdbox><label class="f">Day of the month</label>${stepper('monthDay', r.monthDay || 1, 1)}</div>
      <label class="f">Time</label><input class="in" type="time" data-time value="${esc(r.time)}">
      <div class="btns mt2"><button class="btn sec2" data-back>Back</button><button class="btn" data-ok>Done</button></div>
      <button class="btn quiet full" data-del style="color:var(--bad)">Delete this reminder</button>`;
    const root = $('#shBody');
    const sync = () => { const f = pick(root, 'freq'); $('[data-daysbox]', root).classList.toggle('hide', f === 'monthly' || f === '12weeks'); $('[data-mdbox]', root).classList.toggle('hide', f !== 'monthly'); };
    root.addEventListener('click', e => { const d = e.target.closest('[data-day]'); if (d) d.setAttribute('aria-pressed', d.getAttribute('aria-pressed') !== 'true'); setTimeout(sync); });
    sync();
    $('[data-back]', root).onclick = draw;
    $('[data-del]', root).onclick = () => { list.splice(i, 1); draw(); };
    $('[data-ok]', root).onclick = () => {
      Object.assign(r, { title: $('[data-t]', root).value.trim() || 'Check', kind: pick(root, 'kind'), freq: pick(root, 'freq'),
        days: $$('[data-day][aria-pressed="true"]', root).map(b => +b.dataset.day), monthDay: +$('[name=monthDay]', root).value || 1, time: $('[data-time]', root).value || '09:00' });
      if (['daily', 'weekly'].includes(r.freq) && !r.days.length) r.days = [1, 2, 3, 4, 5, 6, 7];
      draw();
    };
  };
  openSheet('Reminders', ''); draw();
}

/* ---------- safety settings ---------- */
function sheetFsSettings() {
  const s = FS(), L = s.limits;
  const lim = (k, label, hint, dec) => `<div class="packrow"><div><b>${label}</b><div class="small muted">${hint}</div></div><input class="in" style="text-align:center" inputmode="${dec ? 'decimal' : 'numeric'}" data-lim="${k}" value="${L[k] ?? ''}"></div>`;
  openSheet('Safety settings', `
    <label class="f">Your initials</label><input class="in" data-ini value="${esc(s.initials)}" maxlength="8" placeholder="MB" style="text-transform:uppercase">
    <p class="hint">Signs every record.</p>
    <label class="f">Fridges and chillers you log</label><input class="in" data-units value="${esc(s.units.join(', '))}" placeholder="Biltong chiller, Walk-in">
    <p class="hint">Separate with commas. These become the buttons on the fridge temp form.</p>
    <label class="f">Limits from your food control plan</label>
    <div class="card mb0">
      ${lim('chillerMax', 'Chiller', '°C, at or below', true)}
      ${lim('saltMinPerKg', 'Salt (CCP 1)', 'g per kg, at least')}
      ${lim('marinateMinH', 'Marinating (CCP 1)', 'hours, at least', true)}
      ${lim('thickMax', 'Thickest slice', 'mm, at most', true)}
      ${lim('awMax', 'Water activity (CCP 2)', 'below', true)}
      ${lim('releaseLossPct', 'Release threshold', '% weight loss, from validation', true)}
    </div>
    <p class="hint">Leave the release threshold empty until your lab validation gives you the number. Change limits only when your plan changes.</p>
    <div class="err"></div>
    <div class="sh-f"><button class="btn full" data-savefs>Save</button></div>`, root => {
    $('[data-savefs]', root).onclick = e => act({ action: 'fs-settings', initials: $('[data-ini]', root).value, units: $('[data-units]', root).value.split(','),
      limits: Object.fromEntries($$('[data-lim]', root).map(i => [i.dataset.lim, i.value.trim()])) }, { btn: e.target, errEl: $('.err', root) }).then(x => x && loadSafety());
  });
}

/* ---------- verifier printout / backup ---------- */
function sheetFsPrint() {
  const today = state.data.today;
  const from = new Date(D(today).getTime() - 30 * 864e5).toISOString().slice(0, 10);
  openSheet('Records for your verifier', `
    <p class="muted small" style="margin:0">Opens a clean, printable copy in Safari: batch records, fridge, cleaning and calibration logs, corrective actions, and any corrections with their reasons. Use Share → Print, or save it as a PDF.</p>
    <div class="grid2"><div><label class="f">From</label><input class="in" type="date" data-from value="${from}"></div><div><label class="f">To</label><input class="in" type="date" data-to value="${today}"></div></div>
    <div class="choices mt">${[[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last year']].map(([n, l]) => `<button type="button" data-range="${n}">${l}</button>`).join('')}</div>
    <div class="err"></div>
    <button class="btn full mt2" data-open>Open printable records</button>
    <p class="hint">The link works for 15 minutes.</p>`, root => {
    root.addEventListener('click', e => { const b = e.target.closest('[data-range]'); if (b) $('[data-from]', root).value = new Date(D(today).getTime() - b.dataset.range * 864e5).toISOString().slice(0, 10); });
    $('[data-open]', root).onclick = async e => {
      const w = window.open('', '_blank');
      const r = await post({ action: 'fs-print-link', from: $('[data-from]', root).value, to: $('[data-to]', root).value });
      if (!r.ok) { if (w) w.close(); $('.err', root).textContent = r.data.error || 'Couldn’t make the link.'; return; }
      if (w) w.location = r.data.url; else location.href = r.data.url;
    };
  });
}
async function fsBackup() {
  const w = window.open('', '_blank');
  const r = await post({ action: 'fs-export-link' });
  if (!r.ok) { if (w) w.close(); toast(r.data.error || 'Couldn’t make the backup', true); return; }
  if (w) w.location = r.data.url; else location.href = r.data.url;
}

function sheetFsSkip(id) {
  const rem = FS().reminders.find(r => r.id === id) || state.data.safety.due.find(d => d.id === id);
  openSheet('Not done', `<p class="muted" style="margin:0 0 4px">${esc(rem?.title || 'Check')}. A gap with a reason is a record. A blank isn’t.</p>
    <label class="f">Why</label>${choiceHtml('why', [['No production today', 'No production today'], ['Day off', 'Day off'], ['Fridge empty', 'Fridge empty'], ['Other', 'Other']], 'No production today')}
    <input class="in mt" data-other placeholder="Add detail (optional)">
    <div class="err"></div><button class="btn full mt" data-ok>Save</button>`, root => {
    $('[data-ok]', root).onclick = e => { const why = pick(root, 'why'), extra = $('[data-other]', root).value.trim();
      act({ action: 'fs-skip', reminderId: id, reason: extra ? `${why}: ${extra}` : why }, { btn: e.target, errEl: $('.err', root) }).then(x => x && loadSafety()); };
  });
}


/* ================================================================== RECIPE CALCULATOR
   Trimmed weight in → everything to weigh out for the marinade and spice mix. */
const RECIPE_DEFAULT = { salt: 40, vinegar: 100, worcestershire: 60, coriander: 40, pepper: 26.7, chilli: null, spiceOnMeat: 50 };
const recipeNow = () => ({ ...RECIPE_DEFAULT, ...(state.safety?.settings?.recipe || {}) });
function recipeLines(kg, flavour) {
  const R = recipeNow(), x = v => Math.round(kg * v);
  const marinade = [['salt', 'Salt (iodised)', x(R.salt), 'g'], ['vinegar', 'Malt vinegar', x(R.vinegar), 'g'], ['worcestershire', 'Lea & Perrins', x(R.worcestershire), 'mL']];
  const spice = [['coriander', 'Coriander seed', x(R.coriander), 'g'], ['pepper', 'Black pepper', x(R.pepper), 'g']];
  if (flavour === 'dryheat') spice.push(['chilli', 'Chilli', R.chilli ? x(R.chilli) : null, 'g']);
  return { marinade, spice, spiceTotal: spice.reduce((a, l) => a + (l[2] || 0), 0), R };
}
const recipeShort = (kg, flavour) => { const r = recipeLines(kg, flavour); return `Salt ${r.marinade[0][2]} g · vinegar ${r.marinade[1][2]} g · L&amp;P ${r.marinade[2][2]} mL · spice ${r.spiceTotal} g`; };

async function sheetRecipe(pre = {}) {
  await ensureSafety();
  const fl = pre.flavour || (state.data.flavours.find(f => f.id === 'original') || state.data.flavours[0]).id;
  openSheet('Recipe', `
    <label class="f">Trimmed weight</label>
    <div class="bignum" style="height:76px"><button type="button" data-nudge="-0.5" aria-label="Less">−</button>
      <input data-kg inputmode="decimal" value="${pre.kg ?? ''}" placeholder="0.0"><span class="u">kg</span>
      <button type="button" data-nudge="0.5" aria-label="More">+</button></div>
    <div class="mt">${choiceHtml('rflav', state.data.flavours.map(f => [f.id, f.label]), fl)}</div>
    <div id="recipeOut"></div>
    <details class="more"><summary>Edit the recipe</summary><div class="card" id="recipeEdit"></div></details>`, root => {
    const draw = () => {
      const inp = $('[data-kg]', root); if (!inp) return;
      const kg = parseFloat(inp.value.replace(',', '.')), flavour = pick(root, 'rflav');
      const out = $('#recipeOut', root);
      if (!(kg > 0)) { out.innerHTML = '<div class="card empty mt">Type the trimmed weight to see what to weigh out.</div>'; return; }
      const r = recipeLines(kg, flavour);
      const ticked = new Set($$('.tick.on', out).map(t => t.dataset.k));
      const row = ([k, label, amt, unit]) => amt == null
        ? `<div class="tick" style="cursor:default;opacity:.75"><span class="box"></span><span class="lbl">${esc(label)}<br><span class="small muted">No amount set yet. Add it under Edit the recipe.</span></span></div>`
        : `<button type="button" class="tick ${ticked.has(k) ? 'on' : ''}" data-tick data-k="${k}"><span class="box">${TICK}</span><span class="lbl" style="flex:1">${esc(label)}</span><b class="amt">${amt.toLocaleString('en-NZ')} ${unit}</b></button>`;
      out.innerHTML = `
        <label class="f">Marinade <span class="lim">meat fully submerged</span></label>${r.marinade.map(row).join('')}
        <label class="f">Spice mix <span class="lim">${r.spiceTotal.toLocaleString('en-NZ')} g blend · applied the next morning</span></label>${r.spice.map(row).join('')}
        ${r.R.spiceOnMeat ? `<div class="info-row"><span class="muted">Aim to leave on the meat</span><b>${Math.round(kg * r.R.spiceOnMeat).toLocaleString('en-NZ')} g <span class="muted small">(${r.R.spiceOnMeat} g/kg)</span></b></div>` : ''}
        <p class="hint">Per kg: salt ${r.R.salt} g · vinegar ${r.R.vinegar} g · Lea &amp; Perrins ${r.R.worcestershire} mL · coriander ${r.R.coriander} g · pepper ${r.R.pepper} g${flavour === 'dryheat' ? ` · chilli ${r.R.chilli ?? 'not set'}${r.R.chilli ? ' g' : ''}` : ''}. Salt critical limit ${FS().limits.saltMinPerKg ?? 30} g/kg.</p>
        ${pre.batchId ? `<button class="btn sec2 full mt" data-do="fs-section" data-id="${pre.batchId}" data-section="marinate_start" data-fromrecipe="1">Record it in the batch record</button>` : ''}`;
    };
    const R = recipeNow();
    const ed = (k, label, unit) => `<div class="packrow"><div><b>${label}</b><div class="small muted">${unit} per kg</div></div><input class="in" style="text-align:center" inputmode="decimal" data-rk="${k}" value="${R[k] ?? ''}"></div>`;
    $('#recipeEdit', root).innerHTML = `${ed('salt', 'Salt', 'g')}${ed('vinegar', 'Malt vinegar', 'g')}${ed('worcestershire', 'Lea & Perrins', 'mL')}${ed('coriander', 'Coriander seed', 'g')}${ed('pepper', 'Black pepper', 'g')}${ed('chilli', 'Chilli (Dry Heat)', 'g')}${ed('spiceOnMeat', 'Spice left on the meat', 'g target')}
      <p class="hint">Change these only when your recipe and food control plan change. Salt can’t go below the ${FS().limits.saltMinPerKg ?? 30} g/kg critical limit.</p>
      <div class="err"></div><button class="btn sec2 full mt" data-saverecipe>Save recipe</button>`;
    $('[data-saverecipe]', root).onclick = async e => {
      const recipe = Object.fromEntries($$('[data-rk]', root).map(i => [i.dataset.rk, i.value.trim()]));
      if (Number(recipe.salt) < (FS().limits.saltMinPerKg ?? 30)) { $('#recipeEdit .err', root).textContent = 'Salt is below your critical limit.'; return; }
      const r = await post({ action: 'fs-settings', recipe });
      if (!r.ok) { $('#recipeEdit .err', root).textContent = r.data.error; return; }
      await loadSafety(); toast('Recipe saved'); draw();
    };
    $('[data-kg]', root).addEventListener('input', draw);
    root.addEventListener('click', e => { if (e.target.closest('[data-nudge],.choices[data-name="rflav"]')) setTimeout(draw); });
    draw();
  });
}

/* ================================================================== LABEL MAKER
   Back-of-pack labels drawn at the printer's own resolution (crisp on a thermal
   printer), then saved as one PDF (a page per label) or as one image per bag
   size, ready to share straight to the printer app. */
const LABEL_FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const LABEL_PRESETS = [[50, 80], [70, 100], [70, 50], [50, 70], [40, 60]];

/** Split "Beef, **Barley**" into runs of plain and bold text. */
function richRuns(text) {
  const runs = [];
  String(text).split(/(\*\*[^*]+\*\*)/).forEach(part => {
    if (!part) return;
    const bold = part.startsWith('**') && part.endsWith('**');
    runs.push({ t: bold ? part.slice(2, -2) : part, b: bold });
  });
  return runs;
}

/**
 * Lay out (and optionally draw) wrapped rich text. Returns the height used.
 * All sizes in px. `runs` = [{t, b}].
 */
function richText(ctx, runs, x, y, width, size, leading, draw) {
  const words = [];
  runs.forEach(r => r.t.split(/(\s+)/).forEach(w => { if (w) words.push({ t: w, b: r.b }); }));
  const font = b => `${b ? 'bold ' : ''}${size}px ${LABEL_FONT}`;
  let line = [], lw = 0, yy = y, lines = 0;
  const flush = () => {
    while (line.length && /^\s+$/.test(line[line.length - 1].t)) { lw -= line[line.length - 1].w; line.pop(); }
    if (draw) { let xx = x; for (const p of line) { ctx.font = font(p.b); ctx.fillText(p.t, xx, yy); xx += p.w; } }
    yy += leading; lines++; line = []; lw = 0;
  };
  for (const w of words) {
    ctx.font = font(w.b);
    const ww = ctx.measureText(w.t).width;
    if (/^\s+$/.test(w.t)) { if (line.length) { line.push({ ...w, w: ww }); lw += ww; } continue; }
    if (lw + ww > width && line.length) flush();
    line.push({ ...w, w: ww }); lw += ww;
  }
  if (line.length) flush();
  return lines * leading;
}

/**
 * Draw one back label onto a canvas.
 * o = { w, h (mm), dpmm, copy (label wording), flavour, grams, batch, bb }
 * Text shrinks automatically until everything fits.
 */
function drawLabel(o) {
  const { w, h, dpmm } = o;
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * dpmm); cv.height = Math.round(h * dpmm);
  const ctx = cv.getContext('2d');
  const mm = v => v * dpmm, pt = v => v * 0.3528 * dpmm;
  const C = o.copy, F = C.flavours[o.flavour] || Object.values(C.flavours)[0];
  const servings = Math.max(1, Math.round(o.grams / (C.serveG || 50)));
  const portrait = h >= w;

  const attempt = (S, draw) => {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#000'; ctx.strokeStyle = '#000'; ctx.textBaseline = 'alphabetic';
    const m = mm(2.0 * Math.min(S, 1.3));
    const W = cv.width, H = cv.height;
    const line = (x1, y1, x2, y2, lw) => { ctx.lineWidth = Math.max(1, mm(lw)); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
    const txt = (s, x, y, size, bold, align = 'left') => { ctx.font = `${bold ? 'bold ' : ''}${pt(size)}px ${LABEL_FONT}`; ctx.textAlign = align; ctx.fillText(s, x, y); ctx.textAlign = 'left'; };

    // Header
    let y = m + pt(8.5 * S);
    txt(C.brand, m, y, 8.5 * S, true);
    txt(F.name, W - m, y, 6.8 * S, true, 'right');
    y += pt(6.2 * S);
    txt(C.description, m, y, 5.3 * S, false);
    txt(C.version, W - m, y, 3.4 * S, false, 'right');
    y += mm(1.6 * S); line(m, y, W - m, y, 0.22);

    // Footer (from the bottom up)
    const footH = pt(9 * S) + mm(3.4 * S);
    const fy = H - m;
    const footTop = fy - footH;
    const netSize = 9 * S;
    // Text blocks
    const bodySize = pt(5.5 * S), lead = bodySize * 1.16, gap = mm(1.1 * S);
    const ing = [{ t: 'Ingredients: ', b: true }, ...richRuns(F.ingredients)];
    const contains = [{ t: `Contains: ${F.contains}.`, b: true }];
    const store = [{ t: C.storage, b: false }], made = [{ t: C.madeBy, b: false }];

    let nipTop, nipBottom = footTop - mm(1.4 * S), nipX0 = m, nipX1 = W - m;
    if (portrait) {
      const tw = W - 2 * m;
      y += mm(1.4 * S) + bodySize * 0.82;
      y += richText(ctx, ing, m, y, tw, bodySize, lead, draw) + gap;
      y += richText(ctx, contains, m, y, tw, bodySize, lead, draw);
      const ry = y - bodySize * 0.55; if (draw) line(m, ry, W - m, ry, 0.14);
      y += gap + mm(0.6 * S);
      y += richText(ctx, store, m, y, tw, bodySize, lead, draw) + gap;
      y += richText(ctx, made, m, y, tw, bodySize, lead, draw);
      nipTop = y - bodySize * 0.4;
    } else {
      // Wide label: words on the left, nutrition panel on the right.
      const split = W * 0.53, tw = split - m - mm(1.6 * S);
      let ly = y + mm(1.4 * S) + bodySize * 0.82;
      ly += richText(ctx, ing, m, ly, tw, bodySize, lead, draw) + gap;
      ly += richText(ctx, contains, m, ly, tw, bodySize, lead, draw);
      const ry = ly - bodySize * 0.55; if (draw) line(m, ry, m + tw, ry, 0.14);
      ly += gap + mm(0.6 * S);
      ly += richText(ctx, store, m, ly, tw, bodySize, lead, draw) + gap;
      ly += richText(ctx, made, m, ly, tw, bodySize, lead, draw);
      if (ly - lead * 0.6 > footTop) return false;            // words don't fit
      nipTop = y + mm(1.4 * S); nipX0 = split;
    }

    // Nutrition panel, stretched to fill the space it has
    const fs = 5.2 * S, rows = 4 + F.nip.length;               // title, servings, size, heads + rows
    const rh = (nipBottom - nipTop - mm(1.4 * S)) / rows;
    if (rh < pt(fs) * 1.18) return false;                      // too tight: shrink and try again
    if (draw) {
      ctx.lineWidth = Math.max(1, mm(0.22)); ctx.strokeRect(nipX0, nipTop, nipX1 - nipX0, nipBottom - nipTop);
      const pad = mm(1.2 * S), cB = nipX1 - pad;
      ctx.font = `bold ${pt(fs - 0.2)}px ${LABEL_FONT}`;
      const colW = Math.max(ctx.measureText('Per 100 g').width, ...F.nip.map(r => { ctx.font = `${pt(fs)}px ${LABEL_FONT}`; return ctx.measureText(r[2]).width; }));
      const cA = cB - colW - mm(2.4 * S);
      const base = i => nipTop + mm(0.7 * S) + rh * i + rh / 2 + pt(fs) * 0.35;
      txt('NUTRITION INFORMATION', nipX0 + pad, base(0), 5.7 * S, true);
      txt(`Servings per package: ${servings}`, nipX0 + pad, base(1), fs, false);
      txt(`Serving size: ${C.serveG} g`, nipX0 + pad, base(2), fs, false);
      line(nipX0, nipTop + mm(0.7 * S) + rh * 3, nipX1, nipTop + mm(0.7 * S) + rh * 3, 0.22);
      txt('Per serve', cA, base(3), fs - 0.2, true, 'right');
      txt('Per 100 g', cB, base(3), fs - 0.2, true, 'right');
      line(nipX0 + pad, nipTop + mm(0.7 * S) + rh * 4 - mm(0.2), nipX1 - pad, nipTop + mm(0.7 * S) + rh * 4 - mm(0.2), 0.1);
      F.nip.forEach((r, i) => {
        const yy = base(4 + i), b = /^(Energy|Protein)/.test(r[0]);
        txt(r[0], nipX0 + pad, yy, fs, b);
        txt(r[1], cA, yy, fs, false, 'right');
        txt(r[2], cB, yy, fs, false, 'right');
      });

      // Footer
      line(m, footTop, W - m, footTop, 0.22);
      txt(`NET ${o.grams} g`, m, fy - mm(0.6 * S), netSize, true);
      ctx.font = `bold ${pt(netSize)}px ${LABEL_FONT}`;
      const bx = Math.max(m + ctx.measureText(`NET ${o.grams} g`).width + mm(3 * S), W * 0.42);
      const vx = bx + mm(11.5 * S * Math.min(1, W / mm(50) * 0.9 + 0.1));
      const rows2 = [['Best Before:', o.bb, fy - pt(5.6 * S) - mm(0.9 * S)], ['Batch:', o.batch, fy - mm(0.6 * S)]];
      for (const [lab, val, yy] of rows2) {
        txt(lab, bx, yy, 5.3 * S, false);
        if (val) txt(val, vx, yy, 6 * S, true);
        else { ctx.setLineDash([mm(0.6), mm(0.8)]); line(vx, yy + mm(0.3), W - m, yy + mm(0.3), 0.14); ctx.setLineDash([]); }
      }
    }
    return true;
  };

  // Biggest text that still fits (base design is 50 mm wide).
  let S = Math.min((portrait ? w : w * 0.53 * 1.9) / 50, (portrait ? h / 70 : h / 50)) * 1.08;
  for (let i = 0; i < 40 && !attempt(S, false); i++) S *= 0.96;
  attempt(S, true);
  return toThermal(cv, o.bolder);
}

/** Pure black and white, optionally a touch bolder, for a thermal printer. */
function toThermal(cv, bolder) {
  const ctx = cv.getContext('2d'), { width: W, height: H } = cv;
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  const bw = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) bw[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) < (bolder ? 185 : 150) ? 1 : 0;
  let out = bw;
  if (bolder) {                     // grow strokes by one pixel to the right and down
    out = new Uint8Array(bw);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (bw[y * W + x]) { if (x + 1 < W) out[y * W + x + 1] = 1; }
  }
  for (let i = 0; i < W * H; i++) { const v = out[i] ? 0 : 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  cv._bits = out;                   // 1 = black, kept for the PDF
  return cv;
}

/* ---- a small PDF writer: one 1-bit image per label size, one page per label ---- */
async function deflate(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new CompressionStream('deflate');
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer();
  return new Uint8Array(buf);
}
async function buildPdf(groups, title) {
  // groups: [{ canvas, wMm, hMm, copies }]
  const enc = new TextEncoder(), parts = [], offsets = [];
  let len = 0;
  const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const objs = [];                            // filled in order; index+1 = object number
  const obj = () => objs.push(null);
  const imgs = [];
  for (const g of groups) {
    const cv = g.canvas, W = cv.width, H = cv.height, rowBytes = Math.ceil(W / 8);
    const raw = new Uint8Array(rowBytes * H).fill(0xff);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (cv._bits[y * W + x]) raw[y * rowBytes + (x >> 3)] &= ~(0x80 >> (x & 7));
    const z = await deflate(raw);
    imgs.push({ W, H, data: z || raw, flate: !!z, g });
  }
  // Object layout: 1 catalog, 2 pages, then per image: image obj; then per page: page + content
  const pagesList = [];
  let n = 3;
  imgs.forEach(im => { im.obj = n++; });
  const content = [];
  imgs.forEach(im => {
    const wpt = im.g.wMm * 72 / 25.4, hpt = im.g.hMm * 72 / 25.4;
    const stream = `q ${wpt.toFixed(2)} 0 0 ${hpt.toFixed(2)} 0 0 cm /Im${im.obj} Do Q`;
    im.content = n++;
    content.push({ n: im.content, stream });
    for (let i = 0; i < im.g.copies; i++) pagesList.push({ n: n++, im, wpt, hpt });
  });
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'.replace(/[^\x00-\x7f]/g, '*'));
  const start = k => { offsets[k] = len; push(`${k} 0 obj\n`); };
  start(1); push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  start(2); push(`<< /Type /Pages /Count ${pagesList.length} /Kids [${pagesList.map(p => p.n + ' 0 R').join(' ')}] >>\nendobj\n`);
  for (const im of imgs) {
    start(im.obj);
    push(`<< /Type /XObject /Subtype /Image /Width ${im.W} /Height ${im.H} /ColorSpace /DeviceGray /BitsPerComponent 1 ${im.flate ? '/Filter /FlateDecode ' : ''}/Length ${im.data.length} >>\nstream\n`);
    push(im.data); push('\nendstream\nendobj\n');
  }
  for (const c of content) { start(c.n); push(`<< /Length ${c.stream.length} >>\nstream\n${c.stream}\nendstream\nendobj\n`); }
  for (const p of pagesList) {
    start(p.n);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.wpt.toFixed(2)} ${p.hpt.toFixed(2)}] /Resources << /XObject << /Im${p.im.obj} ${p.im.obj} 0 R >> >> /Contents ${p.im.content} 0 R >>\nendobj\n`);
  }
  const total = n;
  const xref = len;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let k = 1; k < total; k++) x += String(offsets[k] || 0).padStart(10, '0') + ' 00000 n \n';
  push(x + `trailer\n<< /Size ${total} /Root 1 0 R /Info << /Title (${String(title).replace(/[()\\]/g, '')}) >> >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

/** Share to the printer app (share sheet), or download if sharing isn't possible. */
async function shareFiles(files, title) {
  try {
    if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, title }); return 'shared'; }
  } catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  for (const f of files) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return 'downloaded';
}

const bbFormat = ymd => ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(2, 4)}` : '';

function sheetLabels(pre = {}) {
  const d = state.data, L = JSON.parse(JSON.stringify(d.labels));
  const sizes = d.sizes.map(z => z.grams);
  const batches = d.batches.filter(b => b.status !== 'closed');
  const b0 = pre.batchId ? d.batches.find(b => b.id === pre.batchId) : batches.find(b => b.status === 'ready' || b.status === 'packed') || null;
  const months = d.settings.shelfLifeMonths || 3;
  const bbAuto = () => { const x = new Date(d.today + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + months); return x.toISOString().slice(0, 10); };
  const st = { batchId: b0?.id ?? '', flavour: b0?.flavour || 'original', format: 'pdf', counts: {} };
  for (const g of sizes) st.counts[g] = b0?.packed?.[g] || 0;

  openSheet('Labels', `
    <label class="f">Batch</label>
    <select class="in" data-lb-batch><option value="">No batch: blank lines to write on</option>${batches.map(b => `<option value="${b.id}" ${b.id === st.batchId ? 'selected' : ''}>${esc(b.code)} · ${esc(flavourLabel(b.flavour))} · ${STATUS[b.status]}</option>`).join('')}</select>
    <div class="grid2">
      <div><label class="f">Batch no. on label</label><input class="in" data-lb-code value="${esc(b0?.code || '')}" placeholder="Blank"></div>
      <div><label class="f">Best before</label><input class="in" type="date" data-lb-bb value="${b0?.best_before || (b0 ? bbAuto() : '')}"></div>
    </div>
    <label class="f">Flavour</label>${choiceHtml('lbflav', d.flavours.map(f => [f.id, f.label]), st.flavour)}
    <div class="note hide" data-lb-warn style="margin-top:10px;background:var(--bad-soft);color:var(--bad)"></div>

    <label class="f">Dried biltong to bag (kg, optional)</label><input class="in" data-lb-kg inputmode="decimal" placeholder="${b0?.dried_kg || '5.2'}" value="${b0?.dried_kg || ''}">
    <label class="f">Bags <span class="lim" data-lb-use></span></label>
    ${sizes.map(g => `<div class="packrow"><div><b>${g} g</b> <span class="small muted" data-lb-size="${g}"></span></div>${stepper('lb' + g, st.counts[g])}</div>`).join('')}

    <label class="f">Label sizes</label>
    <div class="card mb0">${sizes.map(g => `<div style="padding:6px 0"><div class="small muted" style="margin-bottom:6px">${g} g bags</div>
      <div class="choices" data-lb-preset="${g}">${LABEL_PRESETS.map(([w, h]) => `<button type="button" data-v="${w}x${h}" aria-pressed="${L.sizes[g].w === w && L.sizes[g].h === h}">${w}×${h}</button>`).join('')}
      <button type="button" data-v="custom" aria-pressed="${!LABEL_PRESETS.some(([w, h]) => L.sizes[g].w === w && L.sizes[g].h === h)}">Custom</button></div>
      <div class="row mt hide" data-lb-custom="${g}"><input class="in" inputmode="decimal" data-lb-w="${g}" value="${L.sizes[g].w}" style="max-width:90px"> <span class="muted">×</span> <input class="in" inputmode="decimal" data-lb-h="${g}" value="${L.sizes[g].h}" style="max-width:90px"> <span class="muted small">mm, width × height</span></div></div>`).join('')}</div>

    <label class="f">Save as</label>
    <div class="seg mb0" data-lb-format><button type="button" data-fmt="pdf" aria-pressed="true">PDF, every label</button><button type="button" data-fmt="png" aria-pressed="false">Images, one per size</button></div>
    <div class="card mt mb0">
      <div class="packrow" style="margin:0"><div><b>Printer resolution</b></div>${choiceHtml('lbdpi', [['203', '203 dpi'], ['300', '300 dpi']], String(L.dpi))}</div>
      <div class="switch mt" style="padding-bottom:0"><div><b>Bolder text</b><div class="small muted">Helps on thermal printers</div></div><input type="checkbox" data-lb-bold ${L.bolder ? 'checked' : ''}></div>
      <div class="packrow"><div><b>Spare labels</b><div class="small muted">Extra per size, for misprints</div></div>${stepper('lbspare', L.spares)}</div>
    </div>

    <label class="f">Preview</label><div class="lb-prev" data-lb-prev></div>
    <div class="err"></div>
    <div class="sh-f"><button class="btn full" data-lb-make>Make labels</button></div>
    <details class="more"><summary>Label wording</summary><div class="card" data-lb-copy></div></details>`, root => {
    const pickBatch = () => {
      const id = +$('[data-lb-batch]', root).value || null, b = id ? d.batches.find(x => x.id === id) : null;
      $('[data-lb-code]', root).value = b?.code || '';
      $('[data-lb-bb]', root).value = b ? (b.best_before || bbAuto()) : '';
      if (b) {
        $$('.choices[data-name="lbflav"] button', root).forEach(x => x.setAttribute('aria-pressed', x.dataset.v === b.flavour));
        for (const g of sizes) $(`[name=lb${g}]`, root).value = b.packed?.[g] || 0;
        if (b.dried_kg) $('[data-lb-kg]', root).value = b.dried_kg;
      }
      update();
    };
    $('[data-lb-batch]', root).addEventListener('change', pickBatch);
    const readSizes = () => Object.fromEntries(sizes.map(g => {
      const v = $(`.choices[data-lb-preset="${g}"] [aria-pressed="true"]`, root)?.dataset.v || 'custom';
      $(`[data-lb-custom="${g}"]`, root).classList.toggle('hide', v !== 'custom');
      if (v === 'custom') return [g, { w: parseFloat($(`[data-lb-w="${g}"]`, root).value) || 50, h: parseFloat($(`[data-lb-h="${g}"]`, root).value) || 80 }];
      const [w, h] = v.split('x').map(Number); $(`[data-lb-w="${g}"]`, root).value = w; $(`[data-lb-h="${g}"]`, root).value = h; return [g, { w, h }];
    }));
    const read = () => ({
      flavour: pick(root, 'lbflav'), batch: $('[data-lb-code]', root).value.trim(), bb: bbFormat($('[data-lb-bb]', root).value),
      counts: Object.fromEntries(sizes.map(g => [g, Math.max(0, parseInt($(`[name=lb${g}]`, root).value, 10) || 0)])),
      sizes: readSizes(), dpi: +pick(root, 'lbdpi') || 203, bolder: $('[data-lb-bold]', root).checked,
      spares: Math.max(0, parseInt($('[name=lbspare]', root).value, 10) || 0), format: $('[data-lb-format] [aria-pressed="true"]', root).dataset.fmt
    });
    let timer;
    const update = () => {
      if (!$('[data-lb-use]', root)) return;   // sheet already closed
      const o = read();
      const used = sizes.reduce((a, g) => a + g * o.counts[g], 0), kg = parseFloat(($('[data-lb-kg]', root).value || '').replace(',', '.'));
      $('[data-lb-use]', root).innerHTML = kg > 0 ? `uses ${n1(used / 1000)} of ${n1(kg)} kg · <b class="${used > kg * 1000 ? 'bad-t' : ''}">${used > kg * 1000 ? n1(used / 1000 - kg) + ' kg short' : n1(kg - used / 1000) + ' kg left'}</b>` : `${n1(used / 1000)} kg of biltong`;
      for (const g of sizes) { const s = o.sizes[g]; $(`[data-lb-size="${g}"]`, root).textContent = `${s.w}×${s.h} mm label`; }
      const F = L.flavours[o.flavour];
      const warn = $('[data-lb-warn]', root);
      warn.classList.toggle('hide', !!F?.approved);
      if (F && !F.approved) warn.innerHTML = `<b>${esc(flavourLabel(o.flavour))} label wording isn’t confirmed yet.</b> Check the ingredients and nutrition panel under Label wording before printing.`;
      clearTimeout(timer); timer = setTimeout(() => preview(o), 150);
    };
    const preview = o => {
      const box = $('[data-lb-prev]', root); if (!box) return;
      box.innerHTML = '';
      const seen = new Set();
      for (const g of sizes) {
        const s = o.sizes[g], key = `${s.w}x${s.h}:${g}`;
        if (!o.counts[g] && sizes.some(x => o.counts[x])) continue;
        if (seen.has(key)) continue; seen.add(key);
        const cv = drawLabel({ w: s.w, h: s.h, dpmm: o.dpi / 25.4, copy: L, flavour: o.flavour, grams: g, batch: o.batch, bb: o.bb, bolder: o.bolder });
        const wrap = document.createElement('div'); wrap.className = 'lb-item';
        wrap.innerHTML = `<div class="small muted">${g} g · ${s.w}×${s.h} mm${o.counts[g] ? ` · ${o.counts[g] + o.spares} labels` : ''}</div>`;
        cv.className = 'lb-cv'; wrap.appendChild(cv); box.appendChild(wrap);
      }
    };
    root.addEventListener('input', update);
    root.addEventListener('change', update);
    root.addEventListener('click', e => {
      const f = e.target.closest('[data-fmt]');
      if (f) { $$('[data-lb-format] button', root).forEach(x => x.setAttribute('aria-pressed', x === f)); }
      if (e.target.closest('button')) setTimeout(update);
    });
    update();

    $('[data-lb-make]', root).onclick = async e => {
      const btn = e.currentTarget, err = $('.err', root); err.textContent = '';
      const o = read();
      const todo = sizes.filter(g => o.counts[g] > 0);
      if (!todo.length) { err.textContent = 'Enter how many bags of at least one size.'; return; }
      const F = L.flavours[o.flavour];
      if (F && !F.approved && !arm(btn, 'Wording not confirmed. Tap again to make anyway', 'btn danger full')) return;
      btn.disabled = true; btn.textContent = 'Making labels…';
      try {
        const name = `${o.batch || 'Labels'}-${flavourLabel(o.flavour).replace(/\s+/g, '')}`;
        let files;
        const groups = todo.map(g => ({ g, canvas: drawLabel({ w: o.sizes[g].w, h: o.sizes[g].h, dpmm: o.dpi / 25.4, copy: L, flavour: o.flavour, grams: g, batch: o.batch, bb: o.bb, bolder: o.bolder }), wMm: o.sizes[g].w, hMm: o.sizes[g].h, copies: o.counts[g] + o.spares }));
        if (o.format === 'pdf') {
          const blob = await buildPdf(groups, `Blair's Biltong labels ${o.batch}`);
          files = [new File([blob], `${name}-back-labels.pdf`, { type: 'application/pdf' })];
        } else {
          files = await Promise.all(groups.map(gr => new Promise(res => gr.canvas.toBlob(b => res(new File([b], `${name}-${gr.g}g-${gr.wMm}x${gr.hMm}.png`, { type: 'image/png' })), 'image/png'))));
        }
        const how = await shareFiles(files, `Labels ${o.batch}`);
        const total = groups.reduce((a, x) => a + x.copies, 0);
        if (how !== 'cancelled') toast(o.format === 'pdf' ? `${total} labels ready` : `${files.length} image${files.length > 1 ? 's' : ''} ready. Set the copies in the printer app.`);
        // Remember the sizes and printer settings for next time.
        post({ action: 'labels-save', sizes: o.sizes, dpi: o.dpi, bolder: o.bolder, spares: o.spares }).then(r => { if (r.ok) Object.assign(d.labels, { sizes: o.sizes, dpi: o.dpi, bolder: o.bolder, spares: o.spares }); });
      } catch (ex) { err.textContent = 'Couldn’t make the labels: ' + ex.message; }
      btn.disabled = false; btn.textContent = 'Make labels';
    };

    // Wording editor (legal text — careful)
    const copyBox = $('[data-lb-copy]', root);
    const drawCopy = () => {
      const fl = pick(root, 'lbflav'), F = L.flavours[fl];
      copyBox.innerHTML = `<p class="hint" style="margin-top:0">This is your approved label text (back_label ${esc(L.version)}). Change it only when the label copy changes, and update the website’s ingredients panel too. Put allergens in **double stars** to print them bold.</p>
        <label class="f">${esc(flavourLabel(fl))}: name on label</label><input class="in" data-c="name" value="${esc(F.name)}">
        <label class="f">Ingredients</label><textarea class="in" data-c="ingredients" rows="4">${esc(F.ingredients)}</textarea>
        <label class="f">Contains</label><input class="in" data-c="contains" value="${esc(F.contains)}">
        <label class="f">Nutrition per 50 g serve and per 100 g</label>
        ${F.nip.map((r, i) => `<div class="grid3" style="margin-top:6px"><input class="in" data-nip="${i}:0" value="${esc(r[0])}"><input class="in" data-nip="${i}:1" value="${esc(r[1])}"><input class="in" data-nip="${i}:2" value="${esc(r[2])}"></div>`).join('')}
        <label class="check"><input type="checkbox" data-c="approved" ${F.approved ? 'checked' : ''}><span>This wording is checked and approved for ${esc(flavourLabel(fl))}</span></label>
        <label class="f">Description (all flavours)</label><input class="in" data-g="description" value="${esc(L.description)}">
        <label class="f">Storage</label><textarea class="in" data-g="storage" rows="2">${esc(L.storage)}</textarea>
        <label class="f">Made by</label><textarea class="in" data-g="madeBy" rows="2">${esc(L.madeBy)}</textarea>
        <label class="f">Label version</label><input class="in" data-g="version" value="${esc(L.version)}" style="max-width:120px">
        <div class="err" data-copy-err></div><button class="btn sec2 full mt" data-copy-save>Save wording</button>`;
      $('[data-copy-save]', copyBox).onclick = async ev => {
        const nip = F.nip.map((_, i) => [0, 1, 2].map(j => $(`[data-nip="${i}:${j}"]`, copyBox).value));
        const body = { action: 'labels-save', flavours: { [fl]: { name: $('[data-c=name]', copyBox).value, ingredients: $('[data-c=ingredients]', copyBox).value, contains: $('[data-c=contains]', copyBox).value, approved: $('[data-c=approved]', copyBox).checked, nip } } };
        for (const k of ['description', 'storage', 'madeBy', 'version']) body[k] = $(`[data-g=${k}]`, copyBox).value;
        if (!arm(ev.currentTarget, 'Tap again to save label wording')) return;
        const r = await post(body);
        if (!r.ok) { $('[data-copy-err]', copyBox).textContent = r.data.error; return; }
        Object.assign(F, body.flavours[fl]); for (const k of ['description', 'storage', 'madeBy', 'version']) L[k] = body[k];
        d.labels = JSON.parse(JSON.stringify(L));
        toast('Label wording saved'); update();
      };
    };
    drawCopy();
    root.addEventListener('click', e => { if (e.target.closest('.choices[data-name="lbflav"]')) setTimeout(drawCopy); });
  });
}

/* ================================================================== ORDER TRACKER
   Orders tab: Website (Stripe, as before) · Direct (everything else) · Suppliers. */
const CHANNELS = [['text', 'Text / call'], ['in person', 'In person'], ['wholesale', 'Wholesale'], ['market', 'Market'], ['other', 'Other']];
// Colour per channel, used on the overview board, the weekly bar and RFK charts.
const CH = {
  online: ['Website', '#b9873c'], direct: ['Direct', '#4b5f73'], wholesale: ['Wholesale', '#8a6aa8'], rfk: ['RFK', '#3d6a37']
};
const chOf = o => o.channel === 'rfk' ? 'rfk' : o.channel === 'wholesale' ? 'wholesale' : 'direct';
const partnerName = () => state.data?.trade?.partner?.name || state.partner?.partner?.name || 'Real Food Kitchen';
const ORDER_STATUS = { new: 'New', ready: 'Packed', done: 'Delivered', cancelled: 'Cancelled' };

async function loadTrade(which) {
  const r = await api('/api/boss?trade=' + which);
  if (r.ok) { state[which] = r.data; if (state.tab === 'orders') render(); }
  return r.ok;
}
function ordersSegBar() {
  const seg = state.ordersSeg || 'board';
  const t = state.data?.trade, toShip = state.orders ? state.orders.filter(o => !o.shippedAt).length : 0;
  const b = (k, l) => `<button data-oseg="${k}" aria-pressed="${seg === k}">${l}</button>`;
  return `<div class="seg scroll" role="group">${b('board', 'Overview')}${b('website', `Website${toShip ? ` · ${toShip}` : ''}`)}${b('direct', `Direct${t?.open ? ` · ${t.open}` : ''}`)}
    ${b('rfk', `RFK${t?.partner?.open ? ` · ${t.partner.open}` : ''}`)}${b('suppliers', `Suppliers${t?.poOrdered ? ` · ${t.poOrdered}` : ''}`)}</div>`;
}

/* ---------------- Direct ---------------- */
function viewDirect() {
  if (!state.data) return '<div class="card empty">Connect the database to track direct orders.</div>';
  const v = state.direct;
  if (!v) { loadTrade('direct'); return '<div class="skel"></div><div class="skel"></div>'; }
  const t = state.data.trade;
  const open = v.orders.filter(o => ['new', 'ready'].includes(o.status));
  const unpaid = v.orders.filter(o => o.status === 'done' && !o.paid);
  const recent = v.orders.filter(o => (o.status === 'done' && o.paid) || o.status === 'cancelled');
  let h = `<button class="btn full" data-do="order-new">${PLUS} New order</button>
    <div class="grid2 mt">
      <div class="stat"><span class="k">Open orders</span><span class="v">${t.open}</span><span class="s">${Object.values(t.preorders).reduce((a, n) => a + n, 0) ? plural(Object.values(t.preorders).reduce((a, n) => a + n, 0), 'bag') + ' pre-ordered' : 'Packed or waiting'}</span></div>
      <div class="stat"><span class="k">Owed to you</span><span class="v ${t.owed ? 'warn-t' : ''}">${money0(t.owed)}</span><span class="s">${t.owed ? 'Not paid yet' : 'All paid'}</span></div>
    </div>`;
  h += `<div class="sec"><h2>Open</h2></div>` + (open.length ? open.map(directCard).join('') : '<div class="card empty">No open orders.</div>');
  if (unpaid.length) h += `<div class="sec"><h2>Delivered, not paid</h2></div>` + unpaid.map(directCard).join('');
  if (recent.length) h += `<details class="more"><summary>Finished (${recent.length})</summary>${recent.map(directCard).join('')}</details>`;

  h += `<div class="sec"><h2>Customers</h2><button class="link" data-do="customer-new">Add</button></div>`;
  h += v.customers.length ? `<div class="card flush list">${v.customers.map(c => `<button class="it" data-do="customer" data-id="${c.id}"><span class="main"><span class="t">${esc(c.name)}${c.kind === 'wholesale' ? ' <span class="chip plain">Wholesale</span>' : ''}</span>
      <span class="d">${plural(c.orders, 'order')} · ${money0(c.spent)}${c.last_order ? ' · last ' + ago(c.last_order) : ''}${c.phone ? ' · ' + esc(c.phone) : ''}</span></span>${CHEV}</button>`).join('')}</div>` : '<div class="card empty">Customers you add to orders show here.</div>';
  if (v.regulars.length) h += `<div class="sec"><h2>Website regulars</h2></div><div class="card flush list">${v.regulars.map(r => `<div class="it"><span class="main"><span class="t">${esc(r.customer.split(' · ')[0])}</span><span class="d">${esc(r.customer.split(' · ')[1] || '')}</span></span><span class="end"><b>${r.orders} orders</b><br><span class="small muted">${money0(r.spent)}</span></span></div>`).join('')}</div>`;
  return h;
}

function directCard(o) {
  const items = o.items.map(i => `<li>${i.qty} × ${esc(skuLabelClient(i.sku))} <span class="muted">@ ${money(i.unit_cents)}</span></li>`).join('');
  const st = o.status;
  const late = o.due_on && st !== 'done' && st !== 'cancelled' && o.due_on <= state.data.today;
  const next = { new: ['ready', 'Packed'], ready: ['done', 'Delivered'] }[st];
  return `<div class="card dorder ${st === 'cancelled' ? 'shipped' : ''}">
    <div class="between"><span class="row" style="gap:6px;flex-wrap:wrap"><b style="font:600 18px/1.2 Oswald,sans-serif">${esc(o.channel === 'rfk' ? partnerName() : o.name || 'No name')}</b>
      <span class="chip plain">${o.channel === 'rfk' ? 'RFK' : esc((CHANNELS.find(c => c[0] === o.channel) || [, o.channel])[1])}</span>${o.preorder ? '<span class="chip gold">Pre-order</span>' : ''}</span>
      <span class="chip ${st === 'done' ? 'ok' : st === 'ready' ? 'gold' : st === 'cancelled' ? 'plain' : 'info'}">${ORDER_STATUS[st]}</span></div>
    <ul style="margin:8px 0;padding-left:18px">${items}</ul>
    <div class="between small"><span class="${late ? 'bad-t' : 'muted'}">${o.due_on ? (late ? 'Due ' : 'Due ') + niceDate(o.due_on) : 'Ordered ' + ago(o.created_at)}</span><b>${money(o.total_cents)}</b></div>
    ${o.notes ? `<div class="small muted mt">${esc(o.notes)}</div>` : ''}
    ${o.preorder && st === 'new' ? '<div class="small muted mt">Waiting on the next batch. Not holding current stock.</div>' : ''}
    ${o.channel === 'rfk' && st === 'done' ? `<div class="small mt">${o.invoice_id ? `<span class="chip ${o.paid ? 'ok' : 'gold'}">${esc(o.invoice_no || 'Invoice')} · ${o.paid ? 'paid' : o.invoice_status === 'draft' ? 'not sent' : 'sent'}</span>` : '<span class="chip info">To invoice</span>'}</div>` : ''}
    ${st !== 'cancelled' && !(o.channel === 'rfk' && st === 'done') ? `<div class="btns mt">
      ${o.channel === 'rfk' ? '' : `<button class="btn ${o.paid ? 'sec2' : 'dark'}" data-do="order-paid" data-id="${o.id}" data-paid="${o.paid ? '' : '1'}">${o.paid ? `Paid${o.pay_method ? ' · ' + esc(o.pay_method) : ''}` : 'Mark paid'}</button>`}
      ${next ? `<button class="btn" data-do="order-step" data-id="${o.id}" data-to="${next[0]}">${next[1]}</button>` : ''}</div>
      <div class="row" style="justify-content:flex-end;gap:14px;margin-top:4px">
        ${st === 'new' ? `<button class="btn quiet sm" data-do="order-edit" data-id="${o.id}">Edit</button>` : `<button class="btn quiet sm" data-do="order-step" data-id="${o.id}" data-to="new">Back to new</button>`}
        ${st !== 'done' ? `<button class="btn quiet sm" data-do="order-step" data-id="${o.id}" data-to="cancelled" style="color:var(--bad)">Cancel</button>` : ''}</div>` : ''}
  </div>`;
}
const skuLabelClient = sku => state.data.products.find(p => p.sku === sku)?.label || sku;

function sheetOrder(existing, opts = {}) {
  const d = state.data, v = state.direct;
  const P = opts.partner || existing?.channel === 'rfk' ? state.partner?.partner : null;
  const o = existing || { channel: P ? 'rfk' : 'text', items: [], paid: false, customer_id: P?.customerId };
  const qtyOf = sku => o.items.find(i => i.sku === sku)?.qty || 0;
  const priceOf = sku => (o.items.find(i => i.sku === sku)?.unit_cents ?? (P ? P.prices[sku.split('-')[1]] : null) ?? d.products.find(p => p.sku === sku).price) / 100;
  openSheet(existing ? 'Edit order' : P ? `${esc(P.name)} order` : 'New order', `
    ${P ? `<input type="hidden" data-cust value="${P.customerId}"><div class="note" style="margin-bottom:6px">Priced at your ${esc(P.name)} prices. It goes on the next invoice once it’s delivered.</div>` : `
    <label class="f">Customer</label>
    <select class="in" data-cust><option value="">New customer…</option>${(v?.customers || []).map(c => `<option value="${c.id}" ${c.id === o.customer_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <div data-newcust class="${o.customer_id ? 'hide' : ''}"><div class="grid2"><div><label class="f">Name</label><input class="in" data-nc-name placeholder="Queenstown Gym"></div><div><label class="f">Phone</label><input class="in" data-nc-phone inputmode="tel" placeholder="021 …"></div></div>
      <label class="check"><input type="checkbox" data-nc-ws><span>Wholesale customer</span></label></div>
    <label class="f">How they ordered</label>${choiceHtml('chan', CHANNELS, o.channel)}`}
    <label class="f">Bags <span class="lim">price per bag</span></label>
    ${d.products.filter(p => !p.hidden || qtyOf(p.sku)).map(p => `<div class="packrow" style="grid-template-columns:1fr 120px 84px"><div><b>${esc(p.label)}</b><div class="small muted">${Math.max(0, p.onHand - (p.reserved || 0))} available</div></div>${stepper('q-' + p.sku, qtyOf(p.sku))}<input class="in" data-price="${p.sku}" inputmode="decimal" value="${priceOf(p.sku).toFixed(2)}" style="text-align:center;padding:6px"></div>`).join('')}
    <div class="info-row"><span class="muted">Total</span><b data-total>$0.00</b></div>
    <label class="check"><input type="checkbox" data-pre ${o.preorder ? 'checked' : ''}><span>Pre-order: waiting on the next batch (doesn’t hold current stock)</span></label>
    <label class="f">Due (optional)</label><input class="in" type="date" data-due value="${o.due_on || ''}">
    <label class="check ${P ? 'hide' : ''}"><input type="checkbox" data-paid ${o.paid ? 'checked' : ''}><span>Already paid</span></label>
    <div data-paybox class="${o.paid ? '' : 'hide'}">${choiceHtml('pay', [['Cash', 'Cash'], ['Bank transfer', 'Bank transfer'], ['Card', 'Card'], ['Honesty box', 'Honesty box']], o.pay_method || 'Cash')}</div>
    <label class="f">Notes</label><input class="in" data-notes value="${esc(o.notes || '')}" placeholder="Drop at the front desk Friday">
    <div class="err"></div>
    <div class="sh-f"><button class="btn full" data-save>${existing ? 'Save order' : 'Add order'}</button></div>`, root => {
    const read = () => d.products.map(p => ({ sku: p.sku, qty: +$(`[name="q-${p.sku}"]`, root)?.value || 0, unit_cents: Math.round(parseFloat($(`[data-price="${p.sku}"]`, root)?.value || 0) * 100) })).filter(i => i.qty > 0);
    const upd = () => {
      if (!$('[data-total]', root)) return;   // sheet already closed
      $('[data-total]', root).textContent = money(read().reduce((a, i) => a + i.qty * i.unit_cents, 0));
      $('[data-newcust]', root)?.classList.toggle('hide', !!$('[data-cust]', root).value);
      $('[data-paybox]', root).classList.toggle('hide', !$('[data-paid]', root).checked);
    };
    root.addEventListener('input', upd); root.addEventListener('change', upd); root.addEventListener('click', () => setTimeout(upd)); upd();
    // Wholesale customer → suggest wholesale channel
    if (!P) $('[data-cust]', root).addEventListener('change', e => { const c = v?.customers.find(x => x.id === +e.target.value); if (c?.kind === 'wholesale') $$('.choices[data-name="chan"] button', root).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === 'wholesale')); });
    $('[data-save]', root).onclick = e => {
      const cust = $('[data-cust]', root).value;
      const body = { action: 'order-save', id: existing?.id, customerId: cust ? +cust : null, channel: P ? 'rfk' : pick(root, 'chan'), items: read(),
        preorder: $('[data-pre]', root).checked, dueOn: $('[data-due]', root).value, paid: $('[data-paid]', root).checked,
        payMethod: $('[data-paid]', root).checked ? pick(root, 'pay') : null, notes: $('[data-notes]', root).value };
      if (!cust) {
        const name = $('[data-nc-name]', root).value.trim();
        if (!name) { $('.err', root).textContent = 'Pick a customer or type a name.'; return; }
        body.newCustomer = { name, phone: $('[data-nc-phone]', root).value, kind: $('[data-nc-ws]', root).checked ? 'wholesale' : 'retail' };
      }
      act(body, { btn: e.target, errEl: $('.err', root) }).then(r => r && (P ? loadTrade('partner') : loadTrade('direct')));
    };
  });
}

function sheetCustomer(c) {
  c = c || { kind: 'retail' };
  const orders = c.id ? state.direct.orders.filter(o => o.customer_id === c.id) : [];
  openSheet(c.id ? c.name : 'New customer', `
    <label class="f">Name</label><input class="in" data-n value="${esc(c.name || '')}">
    <div class="grid2"><div><label class="f">Phone</label><input class="in" data-p inputmode="tel" value="${esc(c.phone || '')}"></div><div><label class="f">Email</label><input class="in" data-e inputmode="email" value="${esc(c.email || '')}"></div></div>
    <label class="check"><input type="checkbox" data-w ${c.kind === 'wholesale' ? 'checked' : ''}><span>Wholesale customer (gym, café, shop)</span></label>
    <label class="f">Notes</label><textarea class="in" data-no placeholder="Usual order, wholesale price, delivery day">${esc(c.notes || '')}</textarea>
    <div class="err"></div><button class="btn full mt" data-save>Save</button>
    ${c.phone ? `<div class="btns mt"><a class="btn sec2" href="tel:${esc(c.phone.replace(/\s/g, ''))}">Call</a><a class="btn sec2" href="sms:${esc(c.phone.replace(/\s/g, ''))}">Text</a></div>` : ''}
    ${orders.length ? `<label class="f">Orders</label><div class="card flush list mb0">${orders.map(o => `<div class="it"><span class="main"><span class="t">${esc(o.label)}</span><span class="d">${ago(o.created_at)} · ${ORDER_STATUS[o.status]}${o.paid ? ' · paid' : ' · not paid'}</span></span><b>${money(o.total_cents)}</b></div>`).join('')}</div>` : ''}`, root => {
    $('[data-save]', root).onclick = e => act({ action: 'customer-save', id: c.id, name: $('[data-n]', root).value, phone: $('[data-p]', root).value, email: $('[data-e]', root).value,
      kind: $('[data-w]', root).checked ? 'wholesale' : 'retail', notes: $('[data-no]', root).value }, { btn: e.target, errEl: $('.err', root) }).then(r => r && loadTrade('direct'));
  });
}

/* ---------------- shared ---------------- */
const findOrder = id => state.direct?.orders.find(o => o.id === id) || state.partner?.orders?.find(o => o.id === id);
function reloadTrade() {
  const jobs = [];
  if (state.direct) jobs.push(loadTrade('direct'));
  if (state.partner) jobs.push(loadTrade('partner'));
  if (!jobs.length) jobs.push(loadTrade('direct'));
  return Promise.all(jobs);
}
/* An order card in a sheet, so it can be moved along from the overview. */
function sheetOrderCard(id) {
  const o = findOrder(id); if (!o) return;
  openSheet(o.channel === 'rfk' ? partnerName() : (o.name || 'Order'), directCard(o));
}
const chDot = k => `<i class="chdot" style="background:${CH[k][1]}"></i>`;

/* ---------------- Overview board ---------------- */
function boardItems() {
  const out = [];
  for (const o of state.orders || []) {
    out.push({ ch: 'online', key: 'w' + o.id, name: o.name || o.email || 'Website order', what: o.items.map(i => `${i.qty} × ${i.desc.replace(/^Blair['’]s Biltong — /, '')}`).join(', '),
      cents: o.total, stage: o.shippedAt ? 'done' : 'pack', at: new Date(o.created * 1000).toISOString(), doneAt: o.shippedAt, tap: `data-do="web-open" data-sid="${esc(o.id)}"`,
      bags: o.items.reduce((a, i) => a + i.qty, 0), sub: o.shippedAt ? 'Shipped' : 'Paid · to post' });
  }
  for (const o of [...(state.direct?.orders || []), ...(state.partner?.orders || [])]) {
    if (o.status === 'cancelled') continue;
    const rfk = o.channel === 'rfk';
    let stage = o.status === 'new' ? (o.preorder ? 'pre' : 'pack') : o.status === 'ready' ? 'packed' : !o.paid ? 'money' : 'done';
    const sub = stage === 'money' ? (rfk ? (o.invoice_id ? `On ${o.invoice_no || 'invoice'}` : 'To invoice') : 'Not paid')
      : stage === 'pre' ? 'Pre-order' : stage === 'packed' ? 'Packed' : stage === 'done' ? 'Paid' : o.due_on ? 'Due ' + shortDate(o.due_on) : 'New';
    out.push({ ch: chOf(o), key: 'd' + o.id, name: rfk ? partnerName() : (o.name || 'Order'), what: o.label || o.items.map(i => `${i.qty} × ${skuLabelClient(i.sku)}`).join(', '),
      cents: o.total_cents, stage, at: o.created_at, doneAt: o.paid_at || o.done_at, due: o.due_on, tap: `data-do="order-open" data-id="${o.id}"`,
      bags: o.items.reduce((a, i) => a + i.qty, 0), sub, late: o.due_on && ['pack', 'packed'].includes(stage) && o.due_on <= state.data.today });
  }
  return out;
}
function boardCard(x) {
  return `<button class="oc" ${x.tap} style="--c:${CH[x.ch][1]}"><span class="oc-main"><span class="oc-t">${esc(x.name)}</span><span class="oc-d">${esc(x.what)}</span></span>
    <span class="oc-end"><b>${money0(x.cents)}</b><span class="${x.late ? 'bad-t' : ''}">${esc(x.sub)}</span></span></button>`;
}
function viewBoard() {
  if (!state.data) return viewWebsite();
  if (!state.direct) loadTrade('direct');
  if (!state.partner && state.data.trade?.partner?.setUp) loadTrade('partner');
  if (!state.orders || !state.direct) return '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  const d = state.data, items = boardItems();
  const weekStart = d.numbers.thisWeek?.start || d.today;
  const lane = k => items.filter(x => x.stage === k).sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : new Date(a.at) - new Date(b.at));
  const pack = lane('pack'), pre = lane('pre'), packed = lane('packed'), moneyL = lane('money');
  const doneWeek = items.filter(x => x.stage === 'done' && x.doneAt && x.doneAt.slice(0, 10) >= weekStart);
  let h = weekCard();

  // The flow: where every order is right now.
  const stage = (label, list, val, tone) => {
    const by = Object.keys(CH).map(k => [k, list.filter(x => x.ch === k).length]).filter(([, n]) => n);
    return `<div class="flow-s ${tone || ''}"><span class="k">${label}</span><span class="v">${val}</span>
      <span class="flow-bar">${by.map(([k, n]) => `<i style="flex:${n};background:${CH[k][1]}"></i>`).join('') || '<i style="flex:1;background:#e6dece"></i>'}</span></div>`;
  };
  const owed = moneyL.reduce((a, x) => a + x.cents, 0);
  h += `<div class="flow">${stage('To pack', pack, pack.length, pack.some(x => x.late) ? 'warn' : '')}<span class="flow-a">›</span>${stage('Packed', packed, packed.length)}<span class="flow-a">›</span>${stage('Waiting on $', moneyL, money0(owed), owed ? 'gold' : '')}<span class="flow-a">›</span>${stage('Done this wk', doneWeek, doneWeek.length, 'ok')}</div>
    <div class="legend" style="margin:6px 2px 0">${Object.keys(CH).map(k => `<span><i style="background:${CH[k][1]}"></i>${CH[k][0]}</span>`).join('')}</div>`;

  h += `<div class="sec"><h2>To pack</h2><span class="small muted">${pack.length ? plural(pack.reduce((a, x) => a + x.bags, 0), 'bag') : ''}</span></div>`;
  h += pack.length ? `<div class="card flush">${pack.map(boardCard).join('')}</div>` : '<div class="card empty">Nothing waiting to be packed.</div>';
  if (packed.length) h += `<div class="sec"><h2>Packed, not out yet</h2></div><div class="card flush">${packed.map(boardCard).join('')}</div>`;
  if (moneyL.length) h += `<div class="sec"><h2>Out the door, waiting on money</h2><span class="small muted">${money0(owed)}</span></div><div class="card flush">${moneyL.map(boardCard).join('')}</div>`;
  if (pre.length) h += `<div class="sec"><h2>Pre-orders</h2><span class="small muted">waiting on a batch</span></div><div class="card flush">${pre.map(boardCard).join('')}</div>`;

  h += demandCard();
  h += `<div class="btns mt"><button class="btn sec2" data-do="order-new">${PLUS} Direct order</button>${d.trade?.partner?.setUp ? `<button class="btn sec2" data-do="rfk-order">${PLUS} RFK order</button>` : ''}</div>`;
  if (doneWeek.length) h += `<details class="more"><summary>Done this week (${doneWeek.length})</summary><div class="card flush">${doneWeek.map(boardCard).join('')}</div></details>`;
  return h;
}

/* This week's money, by channel. */
function weekCard() {
  const w = state.data.numbers.thisWeek; if (!w) return '';
  const groups = { online: ['online'], direct: ['pickup', 'honesty'], wholesale: ['wholesale'], rfk: ['rfk'] };
  const parts = Object.entries(groups).map(([k, rs]) => [k, rs.reduce((a, r) => a + (w.byReason[r]?.cents || 0), 0), rs.reduce((a, r) => a + (w.byReason[r]?.units || 0), 0)]).filter(([, c, u]) => c || u);
  const total = parts.reduce((a, [, c]) => a + c, 0);
  return `<div class="card week"><div class="between"><span class="muted small">This week so far · from ${shortDate(w.start)}</span><span class="small muted">${plural(w.units, 'bag')}</span></div>
    <div class="week-v">${money0(w.cents)}</div>
    <div class="stack tall">${parts.length ? parts.map(([k, c, u]) => `<i style="width:${total ? c / total * 100 : 100 / parts.length}%;background:${CH[k][1]}"></i>`).join('') : ''}</div>
    <div class="legend">${parts.length ? parts.map(([k, c, u]) => `<span><i style="background:${CH[k][1]}"></i>${CH[k][0]}<b>${money0(c)}</b><span class="faint">· ${u}</span></span>`).join('') : '<span>No sales yet this week.</span>'}</div></div>`;
}

/* Bags promised against bags on the shelf, per size, so a shortfall shows before it happens. */
function demandCard() {
  const d = state.data;
  const rows = d.products.filter(p => !p.hidden || p.reserved || p.preordered).map(p => ({ p, need: (p.reserved || 0) + (p.preordered || 0), have: Math.max(0, p.onHand) }))
    .filter(r => r.need || r.have);
  if (!rows.length) return '';
  const top = Math.max(1, ...rows.map(r => Math.max(r.need, r.have)));
  const inProg = d.batches.filter(b => ['marinating', 'drying', 'ready'].includes(b.status));
  const ay = d.numbers.avgYield;
  return `<div class="sec"><h2>Bags promised vs on the shelf</h2></div><div class="card">${rows.map(({ p, need, have }) => {
    const short = need - have;
    return `<div class="dem"><div class="between small"><b>${esc(p.label)}</b><span class="${short > 0 ? 'bad-t' : 'muted'}">${short > 0 ? `Short ${short}` : need ? `${have - need} spare` : `${have} on hand`}</span></div>
      <div class="dem-b"><i class="have" style="width:${have / top * 100}%"></i><i class="need ${short > 0 ? 'over' : ''}" style="width:${need / top * 100}%"></i></div>
      <div class="tiny faint">${need ? `${need} promised${p.preordered ? ` (${p.preordered} pre-order)` : ''} · ` : ''}${have} on the shelf</div></div>`;
  }).join('')}
    <div class="legend"><span><i style="background:#dcc497"></i>On the shelf</span><span><i style="background:var(--ink)"></i>Promised to open orders</span></div>
    ${inProg.length ? `<p class="hint">Coming: ${inProg.map(b => `${esc(b.code)} (${STATUS[b.status].toLowerCase()}${ay ? `, about ${Math.round(b.raw_kg * ay / 100) * 100 >= 1000 ? n1(b.raw_kg * ay / 1000) + ' kg' : Math.round(b.raw_kg * ay) + ' g'} bagged` : ''})`).join(', ')}.</p>` : ''}</div>`;
}

/* ---------------- RFK (partner) ---------------- */
function viewPartner() {
  if (!state.data) return '<div class="card empty">Connect the database first.</div>';
  const v = state.partner;
  if (!v) { loadTrade('partner'); return '<div class="skel"></div><div class="skel"></div>'; }
  if (!v.setUp) return `<div class="card"><h3 class="ctitle">Real Food Kitchen as a partner</h3>
    <p class="muted small" style="margin:6px 0 12px">Track the bags RFK takes in their own place, separate from your other orders. Log each RFK order, and once a week make one invoice for everything delivered. Paying the invoice marks the orders paid, and Numbers shows RFK as its own channel.</p>
    <button class="btn full" data-do="partner-setup">Set up Real Food Kitchen</button>
    <button class="btn sec2 full mt" data-do="rfk-price">Work out what to charge them</button></div>`;
  const P = v.partner, ti = v.toInvoice;
  const sent = v.invoices.filter(i => i.status === 'sent'), drafts = v.invoices.filter(i => i.status === 'draft');
  const owed = sent.reduce((a, i) => a + i.total_cents, 0);
  const overdue = sent.some(i => i.due_on && i.due_on < v.today);
  const open = v.orders.filter(o => ['new', 'ready'].includes(o.status));
  let h = `<div class="grid2">
    <button class="stat" data-do="${ti.orders ? 'invoice-new' : 'rfk-order'}"><span class="k">To invoice</span><span class="v">${money0(ti.cents)}</span><span class="s">${ti.orders ? `${plural(ti.bags, 'bag')} · since ${shortDate(ti.from)}` : 'All invoiced'}</span></button>
    <div class="stat"><span class="k">${P.name === 'Real Food Kitchen' ? 'RFK' : esc(P.name)} owes you</span><span class="v ${overdue ? 'bad-t' : owed ? 'warn-t' : ''}">${money0(owed)}</span><span class="s">${sent.length ? `${plural(sent.length, 'invoice')}${overdue ? ' · overdue' : sent[0].due_on ? ' · due ' + shortDate(sent.map(i => i.due_on).sort()[0]) : ''}` : 'Nothing outstanding'}</span></div></div>
    <div class="btns mt"><button class="btn" data-do="rfk-order">${PLUS} RFK order</button><button class="btn sec2" data-do="invoice-new" ${ti.orders ? '' : 'disabled'}>Make invoice</button></div>`;

  // Ten weeks of bags and dollars, coloured by how far through invoicing they are.
  const wk = v.weeks, topC = Math.max(1, ...wk.map(w => w.cents));
  h += `<div class="sec"><h2>Week by week</h2><span class="small muted">${v.last4.bags ? `~${n1(v.last4.perWeek)} bags a week lately` : ''}</span></div>
  <div class="card"><div class="wkchart">${wk.map(w => `<div class="wk"><span class="wk-n">${w.bags || ''}</span><div class="wk-b" title="${money(w.cents)}">
      <i style="height:${w.paid / topC * 100}%;background:var(--ok)"></i><i style="height:${w.invoiced / topC * 100}%;background:var(--gold)"></i><i style="height:${w.open / topC * 100}%;background:#cfdcc9"></i></div>
      <span class="wk-d">${D(w.start).getDate()}/${D(w.start).getMonth() + 1}</span></div>`).join('')}</div>
    <div class="legend"><span><i style="background:var(--ok)"></i>Paid</span><span><i style="background:var(--gold)"></i>Invoiced</span><span><i style="background:#cfdcc9"></i>To invoice</span><span class="faint">Numbers = bags, weeks start Monday</span></div></div>`;

  if (open.length) h += `<div class="sec"><h2>Open orders</h2></div>` + open.map(directCard).join('');
  const toInv = v.orders.filter(o => o.status === 'done' && !o.invoice_id);
  if (toInv.length) h += `<div class="sec"><h2>Delivered, to invoice</h2><span class="small muted">${money(ti.cents)}</span></div><div class="card flush list">${toInv.map(o =>
    `<button class="it" data-do="order-open" data-id="${o.id}"><span class="main"><span class="t">${esc(o.label)}</span><span class="d">Delivered ${shortDate(o.done_day)}</span></span><b>${money(o.total_cents)}</b>${CHEV}</button>`).join('')}</div>`;

  h += `<div class="sec"><h2>Invoices</h2></div>` + (v.invoices.length ? `<div class="card flush list">${v.invoices.map(i => {
    const late = i.status === 'sent' && i.due_on && i.due_on < v.today;
    const chip = { draft: '<span class="chip info">Not sent</span>', sent: `<span class="chip ${late ? 'bad' : 'gold'}">${late ? 'Overdue' : 'Sent'}</span>`, paid: '<span class="chip ok">Paid</span>', void: '<span class="chip plain">Void</span>' }[i.status];
    return `<button class="it" data-do="invoice" data-id="${i.id}"><span class="main"><span class="t">${esc(i.number)} · ${money(i.total_cents)}</span><span class="d">${shortDate(i.period_from)}${i.period_to !== i.period_from ? '–' + shortDate(i.period_to) : ''} · ${plural(i.lines.reduce((a, l) => a + l.qty, 0), 'bag')}${i.status === 'sent' && i.due_on ? ' · due ' + shortDate(i.due_on) : ''}</span></span>${chip}${CHEV}</button>`;
  }).join('')}</div>` : '<div class="card empty">Invoices you make show here.</div>');
  if (drafts.length) h += `<p class="hint" style="margin:6px 4px">${plural(drafts.length, 'invoice')} made but not marked sent yet.</p>`;

  // What you charge them, and what each bag leaves you.
  const m = state.data.numbers.margin, sizes = Object.keys(P.prices).map(Number).sort((a, b) => a - b);
  h += `<div class="sec"><h2>Your ${P.name === 'Real Food Kitchen' ? 'RFK' : esc(P.name)} prices</h2><button class="link" data-do="rfk-price">Work it out ›</button></div><div class="card">`;
  h += sizes.length ? sizes.map(g => {
    const shop = state.data.products.find(p => p.grams === g)?.price, cost = m?.sizes?.find(s => s.grams === g);
    const price = P.prices[g];
    return cost ? rfkBar({ label: `${g} g`, price, shop, cost: cost.cash, labour: cost.labour, withTime: !!state.data.numbers.costing?.labourCents })
      : `<div class="between" style="padding:6px 0"><b>${g} g</b><span>${money(price)} <span class="muted small">· shop ${money(shop)}</span></span></div>`;
  }).join('') + (m?.sizes ? rfkKey() : '<p class="hint">Enter your costs in Numbers to see what each bag leaves you.</p>')
    : `<p class="muted small" style="margin:0">No prices set yet. Work out a price, or set them in the account details.</p>`;
  h += `</div><button class="btn quiet full" data-do="partner-setup">Account and invoice details</button>`;
  return h;
}

/* A bag sold through RFK: shop price split into what it costs you, your time, what you keep, and RFK's cut. */
PART.rfk = ['RFK keeps', '#6f8fa6'];
function rfkBar({ label, price, shop, cost, labour = 0, withTime = true }) {
  const keep = price - cost - (withTime ? labour : 0), theirs = Math.max(0, shop - price);
  const parts = [['meat', Math.min(cost, price)], ...(withTime ? [['labour', Math.max(0, Math.min(labour, price - cost))]] : []), [keep >= 0 ? 'profit' : 'loss', Math.abs(keep)], ['rfk', theirs]];
  return `<div class="bagm"><div class="between"><span><b>${esc(label)}</b> <span class="muted small">you charge ${money(price)}</span></span><span class="muted small">shop ${money(shop)}</span></div>
    ${stackBar(parts, Math.max(shop, price + (keep < 0 ? -keep : 0)), 'tall')}
    <div class="between small mt1"><span class="${keep < 0 ? 'bad-t' : 'ok-t'}"><b>You keep ${money(keep)}</b></span><span style="color:#4f6f86"><b>RFK keeps ${money(theirs)}</b> if sold at shop price</span></div></div>`;
}
const rfkKey = () => `<div class="legend">${[['meat', 'To make'], ['labour', 'Your time'], ['profit', 'You keep'], ['rfk', 'RFK keeps']].map(([k, l]) => `<span><i style="background:${swatch(k)}"></i>${l}</span>`).join('')}</div>`;

function sheetPartner() {
  const P = state.partner?.partner || { name: 'Real Food Kitchen', contact: 'Chris', address: '793 Malaghans Road, Queenstown', prices: {}, terms: 7, gst: false };
  const sizes = state.data.sizes || [{ grams: 50 }, { grams: 100 }, { grams: 200 }, { grams: 500 }];
  openSheet(P.customerId ? 'Account and invoice details' : 'Set up Real Food Kitchen', `
    <label class="f">Business name</label><input class="in" data-f="name" value="${esc(P.name || '')}">
    <div class="grid2"><div><label class="f">Contact</label><input class="in" data-f="contact" value="${esc(P.contact || '')}"></div><div><label class="f">Email for invoices</label><input class="in" data-f="email" inputmode="email" value="${esc(P.email || '')}"></div></div>
    <label class="f">Address on the invoice</label><input class="in" data-f="address" value="${esc(P.address || '')}">
    <label class="f">What you charge them a bag <span class="lim">any flavour</span></label>
    <div class="grid3">${sizes.map(s => `<div><span class="small muted">${s.grams} g</span><input class="in" data-price="${s.grams}" inputmode="decimal" placeholder="$" value="${P.prices[s.grams] != null ? (P.prices[s.grams] / 100).toFixed(2) : ''}"></div>`).join('')}</div>
    <p class="hint">Not sure yet? Leave them blank and use “Work out what to charge them”. You can change prices any time; orders already made keep their price.</p>
    <label class="f">Days to pay</label><input class="in" data-f="terms" inputmode="numeric" value="${P.terms ?? 7}" style="max-width:110px">
    <label class="f">How to pay you <span class="lim">shown on the invoice</span></label><textarea class="in" data-f="payDetails" placeholder="Bank transfer to [your account]. Please use the invoice number as the reference.">${esc(P.payDetails || '')}</textarea>
    <label class="check"><input type="checkbox" data-gst ${P.gst ? 'checked' : ''}><span>I’m GST registered (prices above are before GST; 15% is added)</span></label>
    <div data-gstbox class="${P.gst ? '' : 'hide'}"><label class="f">GST number</label><input class="in" data-f="gstNo" value="${esc(P.gstNo || '')}"></div>
    <div class="err"></div><button class="btn full mt" data-save>${P.customerId ? 'Save' : 'Set up'}</button>`, root => {
    $('[data-gst]', root).onchange = e => $('[data-gstbox]', root).classList.toggle('hide', !e.target.checked);
    $('[data-save]', root).onclick = e => act({ action: 'partner-save', gst: $('[data-gst]', root).checked,
      prices: Object.fromEntries($$('[data-price]', root).map(i => [i.dataset.price, i.value.trim()])),
      ...Object.fromEntries($$('[data-f]', root).map(i => [i.dataset.f, i.value])) }, { btn: e.target, errEl: $('.err', root) })
      .then(r => r && Promise.all([loadTrade('partner'), refreshBoss()]));
  });
}

function sheetMakeInvoice() {
  const v = state.partner, ti = v.toInvoice;
  const orders = v.orders.filter(o => o.status === 'done' && !o.invoice_id);
  const lines = {};
  for (const o of orders) for (const i of o.items) { const k = i.sku + '@' + i.unit_cents; (lines[k] ||= { sku: i.sku, qty: 0, unit: i.unit_cents }).qty += i.qty; }
  const gst = v.partner.gst ? Math.round(ti.cents * 0.15) : 0;
  openSheet('Make an invoice', `
    <p class="muted small" style="margin:0 0 10px">Everything delivered to ${esc(v.partner.name)} and not invoiced yet goes on one invoice.</p>
    <div class="card flush list mb0">${Object.values(lines).map(l => `<div class="it"><span class="main"><span class="t">${l.qty} × ${esc(skuLabelClient(l.sku))}</span><span class="d">${money(l.unit)} each</span></span><b>${money(l.qty * l.unit)}</b></div>`).join('')}</div>
    ${gst ? `<div class="info-row"><span class="muted">GST 15%</span><b>${money(gst)}</b></div>` : ''}
    <div class="info-row"><span class="muted">Total · ${orders.length} deliver${orders.length === 1 ? 'y' : 'ies'}</span><b style="font-size:20px">${money(ti.cents + gst)}</b></div>
    <label class="f">Note on the invoice (optional)</label><input class="in" data-notes placeholder="Thanks Chris!">
    <div class="err"></div><button class="btn full mt" data-go>Make invoice</button>`, root => {
    $('[data-go]', root).onclick = async e => {
      const r = await act({ action: 'invoice-make', notes: $('[data-notes]', root).value }, { btn: e.target, errEl: $('.err', root) });
      if (r) { await loadTrade('partner'); refreshBoss(); setTimeout(() => sheetInvoice(r.id), 280); }
    };
  });
}

function sheetInvoice(id) {
  const v = state.partner, i = v.invoices.find(x => x.id === id); if (!i) return;
  const orders = v.orders.filter(o => o.invoice_id === id);
  const st = { draft: 'Not sent yet', sent: 'Sent' + (i.sent_at ? ' ' + ago(i.sent_at) : ''), paid: 'Paid ' + (i.paid_at ? ago(i.paid_at) : ''), void: 'Void' }[i.status];
  openSheet(i.number, `
    <div class="between"><span class="chip ${i.status === 'paid' ? 'ok' : i.status === 'sent' ? 'gold' : i.status === 'void' ? 'plain' : 'info'}">${esc(st)}</span><span class="small muted">${shortDate(i.period_from)}${i.period_to !== i.period_from ? ' – ' + shortDate(i.period_to) : ''}${i.due_on && i.status !== 'paid' ? ' · due ' + shortDate(i.due_on) : ''}</span></div>
    <div class="card flush list mt">${i.lines.map(l => `<div class="it"><span class="main"><span class="t">${l.qty} × ${esc(l.label)}</span><span class="d">${money(l.unit_cents)} each</span></span><b>${money(l.cents)}</b></div>`).join('')}
      ${i.gst_cents ? `<div class="it"><span class="main"><span class="t">GST 15%</span></span><b>${money(i.gst_cents)}</b></div>` : ''}
      <div class="it"><span class="main"><span class="t"><b>Total</b></span></span><b style="font-size:19px">${money(i.total_cents)}</b></div></div>
    ${orders.length ? `<p class="hint">Covers ${orders.map(o => `${shortDate(o.done_day)} (${o.bags} bags)`).join(', ')}.</p>` : ''}
    <button class="btn full" data-do="invoice-open" data-id="${i.id}">Open invoice to print or save as PDF</button>
    <p class="hint">Save it as a PDF from the Share button, then email it to ${esc(v.partner.contact || v.partner.name)}${v.partner.email ? ` at ${esc(v.partner.email)}` : ''}.</p>
    <div class="btns mt">
      ${i.status === 'draft' ? `<button class="btn sec2" data-do="invoice-step" data-id="${i.id}" data-to="sent">Mark sent</button>` : ''}
      ${['draft', 'sent'].includes(i.status) ? `<button class="btn" data-do="invoice-step" data-id="${i.id}" data-to="paid">Mark paid</button>` : ''}
      ${i.status === 'paid' ? `<button class="btn sec2" data-do="invoice-step" data-id="${i.id}" data-to="unpaid">Mark not paid</button>` : ''}</div>
    ${['draft', 'sent'].includes(i.status) ? `<button class="btn quiet sm" data-do="invoice-step" data-id="${i.id}" data-to="void" style="color:var(--bad);padding:0;margin-top:6px">Void this invoice</button><p class="hint" style="margin-top:0">Voiding puts its orders back on the “to invoice” list.</p>` : ''}`);
}
async function openInvoice(id, btn) {
  const w = window.open('', '_blank');
  btn.disabled = true;
  const r = await post({ action: 'invoice-link', id });
  btn.disabled = false;
  if (!r.ok) { if (w) w.close(); toast(r.data.error || 'Couldn’t open it', true); return; }
  if (w) w.location = r.data.url; else location.href = r.data.url;
}

/* ---------------- What to charge RFK ----------------
   Three ways to land on a number, all against your real cost per bag:
   - Discount: a set % off the shop price (how most stockists are priced).
   - Cost plus: your cost per bag plus a markup.
   - Profit split: RFK sells at shop price; the profit after your costs is split. */
function sheetRfkPrice() {
  const d = state.data, m = d.numbers.margin, cfg = d.numbers.costing || {}, v = state.partner;
  const P = v?.partner || {};
  const plan = { method: 'disc', disc: 35, markup: 60, split: 60, bags: Math.max(5, Math.round(v?.last4?.perWeek || 20)), kitchen: '', withTime: !!cfg.labourCents, ...(P.plan || {}) };
  const sizes = (m?.sizes || d.products.filter(p => p.flavour === 'original').map(p => ({ grams: p.grams, price: p.price }))).map(s => ({ ...s, shop: d.products.find(p => p.grams === s.grams)?.price ?? s.price }));
  const hasCost = !!m?.sizes;
  if (!hasCost && plan.method !== 'disc') plan.method = 'disc';
  const mix = (() => { const by = v?.last4?.bySku || {}, n = {}; for (const [sku, q] of Object.entries(by)) { const g = +sku.split('-')[1]; n[g] = (n[g] || 0) + q; } const t = Object.values(n).reduce((a, x) => a + x, 0); return t ? Object.fromEntries(Object.entries(n).map(([g, q]) => [g, q / t])) : { 100: 1 }; })();
  const r10 = c => Math.round(c / 10) * 10;
  openSheet('What to charge RFK', `
    <p class="muted small" style="margin:0 0 4px">Try a way of pricing and see what each bag leaves you and what RFK makes selling it at your shop price.</p>
    <label class="f">How to price it</label>${choiceHtml('method', [['disc', 'Off shop price'], ...(hasCost ? [['markup', 'Cost plus'], ['split', 'Split profit']] : [])], plan.method)}
    <div class="slide"><input type="range" data-range min="0" max="100" step="1"><b data-rlabel></b></div>
    <p class="hint" data-mhint></p>
    ${cfg.labourCents ? `<button class="tog ${plan.withTime ? 'on' : ''}" data-tt><span></span>Count my time as a cost</button>` : ''}
    <div class="card mt" data-out></div>
    <div class="grid2"><div><label class="f">Bags a week to RFK</label><input class="in" data-bags inputmode="numeric" value="${plan.bags}"></div>
      <div><label class="f">Kitchen, power, salt <span class="lim">$/wk</span></label><input class="in" data-kitchen inputmode="decimal" placeholder="optional" value="${esc(plan.kitchen)}"></div></div>
    <div class="card mt" data-week></div>
    <details class="more"><summary>How to land on a fair number</summary><div class="card small">
      <p style="margin-top:0"><b>Start with your floor.</b> The price can’t go below what a bag costs you to make, plus your time if you count it. ${hasCost ? 'The green part of each bar is what you keep above that.' : 'Enter your costs in Numbers to see it.'}</p>
      <p><b>Compare with the website.</b> An RFK bag has no Stripe fee, no postage and no packing a parcel, so you can charge less than shop price and still keep about the same as a website sale.</p>
      <p><b>Leave RFK a reason to sell it.</b> Shops usually want 30 to 40% of the shelf price. If RFK sells to its subscribers at your shop price, the blue part is what they make.</p>
      <p style="margin-bottom:0"><b>Count what RFK gives you.</b> Free use of the kitchen, power and salt is worth real money. Put a weekly figure in to see both sides of the deal together.</p></div></details>
    <div class="err"></div>
    ${v?.setUp ? `<button class="btn full mt" data-use>Use these as my RFK prices</button>` : `<p class="hint">Set up RFK on the RFK tab to save these as your prices.</p>`}`, root => {
    const R = { disc: [10, 60, '% off shop price', 'Most stockists pay 30 to 40% off the shelf price.'], markup: [0, 200, '% on top of your cost', 'Cost per bag, plus this much on top.'], split: [30, 90, '% of the profit to you', 'RFK sells at shop price; you take this share of what’s left after your costs.'] };
    const priceFor = s => {
      const cost = (s.cash || 0) + (plan.withTime ? (s.labour || 0) : 0);
      if (plan.method === 'markup') return r10(cost * (1 + plan.markup / 100));
      if (plan.method === 'split') return r10(cost + (s.shop - cost) * plan.split / 100);
      return r10(s.shop * (1 - plan.disc / 100));
    };
    const draw = () => {
      if (!$('[data-out]', root)) return;
      const [lo, hi, unit, hint] = R[plan.method], rg = $('[data-range]', root);
      rg.min = lo; rg.max = hi; rg.value = plan[plan.method];
      $('[data-rlabel]', root).textContent = plan[plan.method] + unit.split(' ')[0];
      $('[data-mhint]', root).textContent = `${plan[plan.method]}${unit}. ${hint}`;
      $('[data-out]', root).innerHTML = sizes.map(s => {
        const price = priceFor(s);
        if (!hasCost) return `<div class="between" style="padding:7px 0"><b>${s.grams} g</b><span><b>${money(price)}</b> <span class="muted small">· RFK keeps ${money(s.shop - price)}</span></span></div>`;
        const web = s.online - (plan.withTime ? s.labour : 0), keep = price - s.cash - (plan.withTime ? s.labour : 0);
        return rfkBar({ label: `${s.grams} g`, price, shop: s.shop, cost: s.cash, labour: s.labour, withTime: plan.withTime })
          + `<div class="tiny faint" style="margin:-4px 0 10px">Same bag on the website leaves you ${money(web)} after Stripe and postage · ${keep >= web ? '<span class="ok-t">RFK is as good or better</span>' : `RFK is ${money(web - keep)} less a bag`}</div>`;
      }).join('') + (hasCost ? rfkKey() : '<p class="hint">Enter your costs in Numbers to see what you keep and compare other ways of pricing.</p>');
      // A week at this rate, using the size mix RFK has actually taken lately.
      const bags = Math.max(0, parseInt($('[data-bags]', root).value, 10) || 0), kitchen = Math.round((parseFloat(($('[data-kitchen]', root).value || '').replace(/[$,]/g, '')) || 0) * 100);
      let inv = 0, you = 0, them = 0, web = 0;
      for (const s of sizes) {
        const n = bags * (mix[s.grams] || 0); if (!n) continue;
        const price = priceFor(s);
        inv += n * price; them += n * (s.shop - price);
        if (hasCost) { you += n * (price - s.cash - (plan.withTime ? s.labour : 0)); web += n * (s.online - (plan.withTime ? s.labour : 0)); }
      }
      $('[data-week]', root).innerHTML = `<div class="small muted">A week at ${plural(bags, 'bag')}${Object.keys(mix).length > 1 || !mix[100] ? ', in the sizes RFK has been taking' : ' of 100 g'}</div>
        <div class="grid2 mt1"><div class="stat mstat"><span class="k">You invoice RFK</span><span class="v">${money0(inv)}</span><span class="s">${money0(inv * 52 / 12)} a month</span></div>
        ${hasCost ? `<div class="stat mstat"><span class="k">You keep</span><span class="v ${you < 0 ? 'bad-t' : ''}">${money0(you)}</span><span class="s">website would leave ${money0(web)}</span></div>` : ''}
        <div class="stat mstat"><span class="k">RFK makes</span><span class="v" style="color:#4f6f86">${money0(them)}</span><span class="s">selling at shop price</span></div>
        ${kitchen ? `<div class="stat mstat"><span class="k">Kitchen, power, salt</span><span class="v">${money0(kitchen)}</span><span class="s">what RFK gives you</span></div>` : ''}</div>
        ${kitchen && hasCost ? `<p class="hint" style="margin-bottom:0">All in, your side is worth ${money0(you + kitchen)} a week and RFK’s is ${money0(them)}. ${you + kitchen > them * 1.5 ? 'That leans your way, so there’s room to give RFK a better price.' : them > (you + kitchen) * 1.5 ? 'That leans RFK’s way, so there’s room to charge a bit more.' : 'That’s a fairly even split.'}</p>` : ''}`;
    };
    draw();
    $('[data-range]', root).addEventListener('input', e => { plan[plan.method] = +e.target.value; draw(); });
    root.addEventListener('input', e => { if (e.target.matches('[data-bags],[data-kitchen]')) draw(); });
    root.addEventListener('click', e => {
      if (e.target.closest('[data-tt]')) { plan.withTime = !plan.withTime; e.target.closest('[data-tt]').classList.toggle('on', plan.withTime); return draw(); }
      if (e.target.closest('.choices[data-name="method"]')) setTimeout(() => { plan.method = pick(root, 'method'); draw(); });
    });
    $('[data-use]', root)?.addEventListener('click', e => {
      plan.bags = parseInt($('[data-bags]', root).value, 10) || plan.bags; plan.kitchen = $('[data-kitchen]', root).value;
      act({ action: 'partner-save', prices: Object.fromEntries(sizes.map(s => [s.grams, (priceFor(s) / 100).toFixed(2)])), plan },
        { btn: e.target, errEl: $('.err', root) }).then(r => r && loadTrade('partner'));
    });
  });
}

/* ---------------- Suppliers ---------------- */
function viewSuppliers() {
  if (!state.data) return '<div class="card empty">Connect the database to track supplier orders.</div>';
  const v = state.suppliers;
  if (!v) { loadTrade('suppliers'); return '<div class="skel"></div><div class="skel"></div>'; }
  const drafts = v.pos.filter(p => p.status === 'draft'), ordered = v.pos.filter(p => p.status === 'ordered'), done = v.pos.filter(p => ['received', 'cancelled'].includes(p.status));
  let h = '';
  const sl = v.shopping.list;
  h += `<div class="sec" style="margin-top:4px"><h2>Shopping list</h2><span class="small muted">next batch ${n1(v.shopping.batchKg)} kg</span></div>`;
  h += sl.length ? `<div class="card flush list">${sl.map(x => `<div class="it"><span class="main"><span class="t">${esc(x.name)}</span><span class="d">${esc(x.why)} · ${fmtQty(x.onHand)} ${esc(x.unit)} on hand</span></span>
      <button class="btn sec2 sm" data-do="po-add-supply" data-id="${x.supplyId}">Add</button></div>`).join('')}</div>` : '<div class="card empty">Nothing to buy right now.</div>';

  if (drafts.length) h += `<div class="sec"><h2>To order</h2></div>` + drafts.map(poCard).join('');
  if (ordered.length) h += `<div class="sec"><h2>On the way</h2></div>` + ordered.map(poCard).join('');
  if (done.length) h += `<details class="more"><summary>Received (${done.length})</summary>${done.map(poCard).join('')}</details>`;

  h += `<div class="sec"><h2>Suppliers</h2><button class="link" data-do="supplier-new">Add</button></div><div class="card flush list">${v.suppliers.map(s => {
    const n = v.items.filter(i => i.supplier_id === s.id).length;
    return `<button class="it" data-do="supplier" data-id="${s.id}"><span class="main"><span class="t">${esc(s.name)}</span><span class="d">${plural(n, 'item')}${s.contact ? ' · ' + esc(s.contact) : ''}${s.add_gst ? ' · prices + GST' : ''}</span></span>${CHEV}</button>`;
  }).join('')}</div>
  <p class="hint" style="margin:10px 4px">Save each thing you buy as a supplier item with its exact spec and pack size. Reordering then picks the right thing, and receiving puts the true cost per unit (freight and GST included) into your supplies.</p>`;
  return h;
}

function poCard(p) {
  const lines = p.lines.map(l => `<div class="it" style="padding:10px 0"><span class="main"><span class="t">${esc(l.name)}</span><span class="d">${fmtQty(l.packs)} × ${l.pack_units > 1 ? fmtQty(l.pack_units) + ' units' : 'pack'}${l.pack_price_cents != null ? ' · ' + money(l.pack_price_cents) + ' each' : ' · no price'}${l.supply_id ? '' : ' · not linked to a supply'}</span></span>
    ${p.status === 'draft' ? `<span class="row" style="gap:6px"><button class="mini-btn" data-do="po-line" data-id="${l.id}" data-d="-1" aria-label="Less">−</button><button class="mini-btn" data-do="po-line" data-id="${l.id}" data-d="1" aria-label="More">+</button></span>` : ''}</div>`).join('');
  return `<div class="card">
    <div class="between"><b style="font:600 17px/1.2 Oswald,sans-serif">${esc(p.supplier)}</b><span class="chip ${p.status === 'ordered' ? 'gold' : p.status === 'received' ? 'ok' : p.status === 'cancelled' ? 'plain' : 'info'}">${{ draft: 'To order', ordered: 'Ordered', received: 'Received', cancelled: 'Cancelled' }[p.status]}</span></div>
    <div class="list" style="margin-top:4px">${lines || '<div class="empty">Nothing on it yet.</div>'}</div>
    <div class="between small mt"><span class="muted">${p.status === 'ordered' ? `Ordered ${ago(p.ordered_at)}${p.expected_on ? ' · expected ' + niceDate(p.expected_on) : ''}` : p.status === 'received' ? 'Received ' + ago(p.received_at) : `${p.freight_cents ? 'Freight ' + money(p.freight_cents) + ' · ' : ''}${p.add_gst ? '+ GST' : ''}`}${p.invoice_ref ? ' · #' + esc(p.invoice_ref) : ''}</span><b>${money(p.total)}</b></div>
    ${p.status === 'draft' ? `<div class="btns mt"><button class="btn sec2" data-do="po-copy" data-id="${p.id}">Copy message</button><button class="btn" data-do="po-ordered" data-id="${p.id}">Ordered</button></div>
      <button class="btn quiet sm" data-do="po-add-item" data-id="${p.supplier_id}" style="padding:0">+ Add something else</button>` : ''}
    ${p.status === 'ordered' ? `<div class="btns mt"><button class="btn" data-do="po-receive" data-id="${p.id}">Arrived</button></div><button class="btn quiet sm" data-do="po-cancel" data-id="${p.id}" style="padding:0;color:var(--bad)">Cancel order</button>` : ''}
  </div>`;
}

/** Add a shopping-list supply: use its supplier item if there is one, else ask. */
async function addSupplyToOrder(supplyId) {
  const v = state.suppliers, x = v.shopping.list.find(s => s.supplyId === supplyId);
  const items = v.items.filter(i => i.supply_id === supplyId);
  if (items.length === 1) {
    const it = items[0], packs = Math.max(1, Math.ceil((x?.suggest || it.pack_units) / it.pack_units));
    const r = await post({ action: 'po-add', itemId: it.id, packs });
    toast(r.data.msg || r.data.error, !r.ok); if (r.ok) { await loadTrade('suppliers'); refreshBoss(); }
    return;
  }
  sheetAddLine({ supplyId, name: x?.name, suggest: x?.suggest, unit: x?.unit, items });
}

function sheetAddLine(pre = {}) {
  const v = state.suppliers, sup = state.data.supplies;
  openSheet('Add to an order', `
    ${pre.items?.length ? `<label class="f">From your supplier items</label><div class="card flush list mb0">${pre.items.map(i => `<button class="it" data-pick="${i.id}"><span class="main"><span class="t">${esc(i.name)}</span><span class="d">${esc(v.suppliers.find(s => s.id === i.supplier_id)?.name || '')} · ${fmtQty(i.pack_units)} per pack${i.pack_price_cents != null ? ' · ' + money(i.pack_price_cents) : ''}</span></span>${CHEV}</button>`).join('')}</div><p class="hint">Or add a one-off below.</p>` : ''}
    <label class="f">Supplier</label><select class="in" data-s>${v.suppliers.map(s => `<option value="${s.id}" ${s.id === pre.supplierId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
    <label class="f">What</label><input class="in" data-n value="${esc(pre.name || '')}" placeholder="Coriander seed 1 kg bag">
    <label class="f">For which supply (optional)</label><select class="in" data-sup><option value="">Not tracked</option>${sup.map(s => `<option value="${s.id}" ${s.id === pre.supplyId ? 'selected' : ''}>${esc(s.name)} (${esc(s.unit)})</option>`).join('')}</select>
    <div class="grid3"><div><label class="f">How many</label><input class="in" data-k inputmode="decimal" value="1"></div><div><label class="f">Units each</label><input class="in" data-u inputmode="decimal" placeholder="1000"></div><div><label class="f">Price each $</label><input class="in" data-p inputmode="decimal" placeholder="18.50"></div></div>
    <p class="hint">${pre.suggest ? `You need about <b>${fmtQty(pre.suggest)} ${esc(pre.unit || '')}</b>. ` : ''}"Units each" is in the supply’s unit, for example 1000 for a 1 kg bag of coriander counted in grams.</p>
    <label class="check"><input type="checkbox" data-save-item checked><span>Save it as a supplier item for next time</span></label>
    <div class="err"></div><button class="btn full mt" data-go>Add to order</button>`, root => {
    $$('[data-pick]', root).forEach(b => b.onclick = async () => {
      const it = pre.items.find(i => i.id === +b.dataset.pick);
      const r = await post({ action: 'po-add', itemId: it.id, packs: Math.max(1, Math.ceil((pre.suggest || it.pack_units) / it.pack_units)) });
      if (r.ok) { closeSheet(); toast(r.data.msg); await loadTrade('suppliers'); refreshBoss(); } else $('.err', root).textContent = r.data.error;
    });
    $('[data-go]', root).onclick = async e => {
      const body = { supplierId: +$('[data-s]', root).value, name: $('[data-n]', root).value, supplyId: +$('[data-sup]', root).value || null,
        packs: $('[data-k]', root).value, packUnits: $('[data-u]', root).value, packPrice: $('[data-p]', root).value };
      if ($('[data-save-item]', root).checked) {
        const r1 = await post({ action: 'supplier-item-save', ...body });
        if (!r1.ok) { $('.err', root).textContent = r1.data.error; return; }
      }
      act({ action: 'po-add', ...body }, { btn: e.target, errEl: $('.err', root) }).then(r => r && loadTrade('suppliers'));
    };
  });
}

function sheetSupplier(s) {
  const v = state.suppliers; s = s || { add_gst: false };
  const items = s.id ? v.items.filter(i => i.supplier_id === s.id) : [];
  openSheet(s.id ? s.name : 'New supplier', `
    <label class="f">Name</label><input class="in" data-f="name" value="${esc(s.name || '')}">
    <div class="grid2"><div><label class="f">Contact</label><input class="in" data-f="contact" value="${esc(s.contact || '')}"></div><div><label class="f">Phone</label><input class="in" data-f="phone" value="${esc(s.phone || '')}"></div></div>
    <label class="f">Email</label><input class="in" data-f="email" value="${esc(s.email || '')}">
    <label class="f">Website</label><input class="in" data-f="website" value="${esc(s.website || '')}">
    <label class="f">Notes</label><textarea class="in" data-f="notes">${esc(s.notes || '')}</textarea>
    <label class="check"><input type="checkbox" data-gst ${s.add_gst ? 'checked' : ''}><span>Their prices are before GST (adds 15% when working out your cost)</span></label>
    <div class="err"></div><button class="btn full mt" data-save>Save supplier</button>
    ${s.email ? `<a class="btn sec2 full mt" href="mailto:${esc(s.email)}">Email ${esc(s.contact || s.name)}</a>` : ''}
    ${s.id ? `<label class="f">What you buy from them</label>${items.length ? `<div class="card flush list mb0">${items.map(i => `<div class="it"><span class="main"><span class="t">${esc(i.name)}</span><span class="d">${esc(i.spec || '')}${i.spec ? '<br>' : ''}${fmtQty(i.pack_units)} ${esc(i.supply_unit || 'units')} per pack${i.pack_price_cents != null ? ' · ' + money(i.pack_price_cents) : ''}${i.supply_name ? ' · → ' + esc(i.supply_name) : ' · <span class="warn-t">not linked to a supply</span>'}</span></span>
        <span class="end"><button class="btn quiet sm" data-edit-item="${i.id}">Edit</button><br><button class="btn sec2 sm" data-order-item="${i.id}">Order</button></span></div>`).join('')}</div>` : '<div class="card empty mb0">No items yet.</div>'}
      <button class="btn sec2 full mt" data-new-item>${PLUS} Add an item</button>` : ''}`, root => {
    $('[data-save]', root).onclick = e => act({ action: 'supplier-save', id: s.id, addGst: $('[data-gst]', root).checked, ...Object.fromEntries($$('[data-f]', root).map(i => [i.dataset.f, i.value])) },
      { btn: e.target, errEl: $('.err', root) }).then(r => r && loadTrade('suppliers'));
    $$('[data-edit-item]', root).forEach(b => b.onclick = () => sheetItem(v.items.find(i => i.id === +b.dataset.editItem), s));
    $$('[data-order-item]', root).forEach(b => b.onclick = async () => { const r = await post({ action: 'po-add', itemId: +b.dataset.orderItem, packs: 1 }); toast(r.data.msg || r.data.error, !r.ok); if (r.ok) { closeSheet(); await loadTrade('suppliers'); refreshBoss(); } });
    $('[data-new-item]', root)?.addEventListener('click', () => sheetItem(null, s));
  }, s.id ? null : null);
}

function sheetItem(it, s) {
  it = it || { supplier_id: s.id, pack_units: 1 };
  const sup = state.data.supplies;
  openSheet(it.id ? 'Edit item' : 'New item', `
    <label class="f">Name</label><input class="in" data-n value="${esc(it.name || '')}" placeholder="SU1C/BNP clear-front pouch">
    <label class="f">Exact spec</label><textarea class="in" data-sp placeholder="Clear front / kraft back, zip, 110 × 170 mm, sold in 250s">${esc(it.spec || '')}</textarea>
    <p class="hint">Be exact: size, window, colour, code. It’s what you’ll copy into the order.</p>
    <label class="f">Goes into supply</label><select class="in" data-sup><option value="">Not tracked</option>${sup.map(x => `<option value="${x.id}" ${x.id === it.supply_id ? 'selected' : ''}>${esc(x.name)} (${esc(x.unit)})</option>`).join('')}</select>
    <div class="grid2"><div><label class="f">Units per pack</label><input class="in" data-u inputmode="decimal" value="${it.pack_units}"></div><div><label class="f">Price per pack $</label><input class="in" data-p inputmode="decimal" value="${it.pack_price_cents != null ? (it.pack_price_cents / 100).toFixed(2) : ''}"></div></div>
    <div class="err"></div><button class="btn full mt" data-save>Save item</button>`, root => {
    $('[data-save]', root).onclick = e => act({ action: 'supplier-item-save', id: it.id, supplierId: it.supplier_id, name: $('[data-n]', root).value, spec: $('[data-sp]', root).value,
      supplyId: +$('[data-sup]', root).value || null, packUnits: $('[data-u]', root).value, packPrice: $('[data-p]', root).value }, { btn: e.target, errEl: $('.err', root) })
      .then(r => r && loadTrade('suppliers'));
  }, () => sheetSupplier(s));
}

function sheetPoOrdered(p) {
  openSheet('Mark as ordered', `
    <p class="muted small" style="margin:0">${esc(p.supplier)} · ${money(p.total)}</p>
    <label class="f">Expected to arrive</label><input class="in" type="date" data-exp>
    <label class="f">Their order / invoice number (optional)</label><input class="in" data-ref value="${esc(p.invoice_ref || '')}" placeholder="25793">
    <p class="hint">The supplies on this order show “On order” until it arrives.</p>
    <div class="err"></div><button class="btn full mt" data-go>Mark ordered</button>`, root => {
    $('[data-go]', root).onclick = e => act({ action: 'po-ordered', id: p.id, expectedOn: $('[data-exp]', root).value, invoiceRef: $('[data-ref]', root).value }, { btn: e.target, errEl: $('.err', root) }).then(r => r && loadTrade('suppliers'));
  });
}

function sheetPoReceive(p) {
  openSheet('It’s arrived', `
    <p class="muted small" style="margin:0 0 6px">Check what came and what it cost. Linked lines go straight into your supplies at the real cost per unit${p.add_gst ? ', with GST added' : ''}.</p>
    ${p.lines.map(l => `<div class="card" style="margin:10px 0 0;padding:12px"><b>${esc(l.name)}</b><div class="small muted">${l.supply_id ? fmtQty(l.pack_units) + ' units per pack' : 'Not linked to a supply, so it won’t change stock'}</div>
      <div class="grid2"><div><label class="f">Packs received</label><input class="in" data-pk="${l.id}" inputmode="decimal" value="${l.packs}"></div><div><label class="f">Price per pack $</label><input class="in" data-pp="${l.id}" inputmode="decimal" value="${l.pack_price_cents != null ? (l.pack_price_cents / 100).toFixed(2) : ''}"></div></div></div>`).join('')}
    <div class="grid2"><div><label class="f">Freight $</label><input class="in" data-fr inputmode="decimal" value="${(p.freight_cents / 100).toFixed(2)}"></div><div><label class="f">Invoice no.</label><input class="in" data-ref value="${esc(p.invoice_ref || '')}"></div></div>
    <div class="err"></div><div class="sh-f"><button class="btn full" data-go>Receive into stock</button></div>`, root => {
    $('[data-go]', root).onclick = e => act({ action: 'po-receive', id: p.id, freight: $('[data-fr]', root).value, invoiceRef: $('[data-ref]', root).value,
      lines: p.lines.map(l => ({ id: l.id, packs: $(`[data-pk="${l.id}"]`, root).value, packPrice: $(`[data-pp="${l.id}"]`, root).value })) }, { btn: e.target, errEl: $('.err', root) })
      .then(r => r && loadTrade('suppliers'));
  });
}

/** A ready-to-send order message for email or text. */
function poMessage(p) {
  const s = state.suppliers.suppliers.find(x => x.id === p.supplier_id);
  const it = id => state.suppliers.items.find(i => i.id === id);
  return `Hi ${s?.contact || 'there'},\n\nCould I please order:\n${p.lines.map(l => `- ${fmtQty(l.packs)} × ${l.name}${it(l.supplier_item_id)?.spec ? ' (' + it(l.supplier_item_id).spec + ')' : ''}`).join('\n')}\n\nDeliver to: 793 Malaghans Road, Speargrass Flat, Queenstown 9371.\n\nThanks,\nMason\nBlair's Biltong`;
}

/* ================================================================== EVENTS */
document.addEventListener('click', async e => {
  const t = e.target;
  const tab = t.closest('nav.tabs button'); if (tab) { setTab(tab.dataset.tab); if (tab.dataset.tab === 'orders' && !state.loading) loadOrders(); return; }
  const go = t.closest('[data-tab-go]'); if (go) { if (go.dataset.seg) state.stockSeg = go.dataset.seg; if (go.dataset.oseg) state.ordersSeg = go.dataset.oseg; setTab(go.dataset.tabGo, { seg: go.dataset.seg, oseg: go.dataset.oseg }); return; }
  const os = t.closest('[data-oseg]'); if (os) { state.ordersSeg = os.dataset.oseg; render(); return; }
  const seg = t.closest('[data-seg]'); if (seg && seg.closest('#view')) { state.stockSeg = seg.dataset.seg; render(); return; }
  const per = t.closest('[data-period]'); if (per) { state.period = per.dataset.period; render(); return; }
  const mc = t.closest('[data-mchan]'); if (mc) { state.mchan = mc.dataset.mchan; render(); return; }
  const wt = t.closest('[data-withtime]'); if (wt) { state.withTime = !(state.withTime ?? !!state.data.numbers.costing?.labourCents); render(); return; }
  const ship = t.closest('[data-ship]'); if (ship) { shipAction(ship); return; }
  const pst = t.closest('[data-postage]'); if (pst) {
    const card = pst.closest('.order'), v = $('.post-in', card).value.trim();
    if (!v) { $('.post-in', card).focus(); return; }
    pst.disabled = true;
    const r = await post({ action: 'postage-set', sessionId: card.dataset.id, postage: v });
    pst.disabled = false;
    toast(r.data.msg || r.data.error, !r.ok);
    if (r.ok) { await loadOrders(); refreshBoss(); }
    return;
  }
  const flt = t.closest('[data-fsfilter]'); if (flt) { state.fsFilter = flt.dataset.fsfilter; render(); return; }
  const tk = t.closest('[data-tick]'); if (tk) { tk.classList.toggle('on'); tk.setAttribute('aria-pressed', tk.classList.contains('on')); return; }
  const mini = t.closest('button.mini'); if (mini) { mini.classList.toggle('on'); return; }
  const allc = t.closest('[data-allclean]'); if (allc) { const on = !$$('.clist .mini', allc.parentElement).every(m => m.classList.contains('on')); $$('.clist .mini', allc.closest('.clist')).forEach(m => m.classList.toggle('on', on)); return; }
  const addv = t.closest('[data-addvslice]'); if (addv) { const box = $('[data-vslices]', addv.parentElement); if ($$('.sl-r', box).length < 25) box.insertAdjacentHTML('beforeend', vsliceRow({}, $$('.sl-r', box).length)); return; }
  const adds = t.closest('[data-addslice]'); if (adds) { const box = $('[data-slices]', adds.parentElement); if ($$('.sl-r', box).length < 20) box.insertAdjacentHTML('beforeend', sliceRow({}, $$('.sl-r', box).length)); return; }
  const flip = t.closest('[data-flipsign]'); if (flip) { const i = $('input', flip.parentElement); const v = i.value.trim().replace(/^[−–]/, '-'); i.value = v.startsWith('-') ? v.slice(1) : '-' + (v || ''); i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); return; }
  const ndg = t.closest('[data-nudge]'); if (ndg) { const i = $('input', ndg.parentElement); const v = parseFloat(i.value || '4') + +ndg.dataset.nudge; i.value = Math.round(v * 10) / 10; i.dispatchEvent(new Event('input', { bubbles: true })); return; }
  const ch = t.closest('.choices button'); if (ch && !ch.closest('.days')) { $$('button', ch.parentElement).forEach(b => b.setAttribute('aria-pressed', b === ch)); return; }
  const st = t.closest('.stepper button'); if (st) {
    const i = $('input', st.parentElement); const min = +i.dataset.min || 0;
    i.value = Math.max(min, (parseInt(i.value, 10) || 0) + +st.dataset.step); i.dispatchEvent(new Event('input', { bubbles: true })); return;
  }
  if (t.closest('#scrim')) { closeSheet(); return; }
  const el = t.closest('[data-do]'); if (!el) return;
  const id = el.dataset.id ? +el.dataset.id : null;
  switch (el.dataset.do) {
    case 'close': closeSheet(); break;
    case 'lara-paid': await settleLara(); break;
    case 'adjust': {
      const pre = { sku: el.dataset.sku, dir: el.dataset.dir };
      if ($('#sheet').classList.contains('on')) { closeSheet(); setTimeout(() => sheetAdjust(pre), 270); } else sheetAdjust(pre);
      break;
    }
    case 'stocktake': sheetStocktake(); break;
    case 'sku': sheetSku(el.dataset.sku); break;
    case 'start-batch': sheetStartBatch(); break;
    case 'batch': sheetBatch(id); break;
    case 'costs': if ($('#sheet').classList.contains('on')) { closeSheet(); setTimeout(sheetCosts, 270); } else sheetCosts(); break;
    case 'planner': sheetPlanner(); break;
    case 'pack': if ($('#sheet').classList.contains('on')) { closeSheet(); setTimeout(() => sheetPack(id), 270); } else sheetPack(id); break;
    case 'advance': await act({ action: 'batch-status', id, status: el.dataset.to }, { close: $('#sheet').classList.contains('on') }); break;
    case 'close-batch': await act({ action: 'batch-status', id, status: 'closed' }); break;
    case 'reopen-batch': await act({ action: 'batch-status', id, status: 'packed' }); break;
    case 'unpack': if (arm(el, 'Tap again to undo packing')) await act({ action: 'batch-unpack', id }); break;
    case 'delete-batch': if (arm(el, 'Tap again to delete')) await act({ action: 'batch-delete', id }); break;
    case 'undo': if (arm(el, 'Sure?')) await act({ action: 'undo', id }, { close: false }); break;
    case 'supply': sheetSupply(id); break;
    case 'supply-new': sheetSupplyNew(); break;
    case 'archive-supply': if (arm(el, 'Tap again to remove')) await act({ action: 'supply-archive', id }); break;
    case 'test-alert': { el.disabled = true; const r = await post({ action: 'test-alert' }); el.disabled = false; toast(r.data.msg || r.data.error, !r.ok); break; }
    case 'waitlist-send': if (arm(el, 'Tap to send')) await act({ action: 'waitlist-send', flavour: el.dataset.flavour }); break;
    case 'waitlist-view': closeSheet(); setTimeout(sheetWaitlist, 270); break;
    case 'waitlist-remove': { const r = await post({ action: 'waitlist-remove', id }); if (r.ok) el.closest('.it').remove(); break; }
    case 'sample': {
      const m = $('#sampleMsg'); m.className = 'msg'; m.textContent = 'Sending…';
      const r = await api('/api/mark-shipped', { method: 'POST', body: JSON.stringify({ sample: true }) });
      m.className = 'msg ' + (r.ok ? 'ok' : 'bad');
      m.textContent = r.ok ? `Sample sent to ${r.data.sentTo}. Check your inbox (and spam, the first time).` : (r.data.error || 'Something went wrong.');
      break;
    }
    case 'logout': closeSheet(); logout(''); break;
    case 'fs-log': {
      const open = () => sheetFsForm({ kind: el.dataset.kind, batchId: el.dataset.batch ? +el.dataset.batch : null });
      if ($('#sheet').classList.contains('on')) { closeSheet(); setTimeout(open, 270); } else open();
      break;
    }
    case 'fs-skip': sheetFsSkip(el.dataset.id); break;
    case 'fs-batch': if ($('#sheet').classList.contains('on')) { closeSheet(); setTimeout(() => sheetFsBatch(id), 270); } else sheetFsBatch(id); break;
    case 'fs-section': {
      if (el.dataset.fromrecipe || state.fsBatchCtx?.batchId !== id) {
        closeSheet(); await new Promise(r => setTimeout(r, 270)); await sheetFsBatch(id);
      }
      const c = state.fsBatchCtx, ex = c.sections[el.dataset.section];
      // A finished section opens as a correction; a part-done one just carries on.
      sheetFsForm({ kind: 'batch', section: el.dataset.section, batchId: id, sections: c.sections, back: c.back,
        existing: ex && ex.pass !== null ? ex : null, prefill: ex && ex.pass === null ? ex.data : null, });
      break;
    }
    case 'fs-release': {
      if (!arm(el, 'Tap again to release')) break;
      el.disabled = true;
      const r = await post({ action: 'fs-save', kind: 'batch', section: 'release', batchId: id, data: {} });
      el.disabled = false;
      if (!r.ok) { toast(r.data.error, true); break; }
      toast('Batch released for sale'); await Promise.all([loadSafety(), loadBoss()]); render();
      // Released but no bags in stock yet: ask for the counts straight away.
      const rb = state.data.batches.find(x => x.id === id);
      if (rb && !rb.packedBags) { closeSheet(); setTimeout(() => sheetPack(id), 270); } else sheetFsBatch(id);
      break;
    }
    case 'fs-record': if ($('#sheet').classList.contains('on')) { closeSheet(); setTimeout(() => sheetFsRecord(id), 270); } else sheetFsRecord(id); break;
    case 'fs-correct': { const r = state.safety.records.find(x => x.id === id); closeSheet(); setTimeout(() => sheetFsForm({ kind: r.kind, existing: r, batchId: r.batch_id }), 270); break; }
    case 'fs-use-threshold': {
      if (!arm(el, 'Tap again to set it')) break;
      const v = Number(el.dataset.v);
      if (await act({ action: 'fs-settings', limits: { releaseLossPct: v } })) { toast(`Release threshold set to ${v}%`); render(); }
      break;
    }
    case 'fs-void': {
      const reason = $('[data-void-reason]').value.trim();
      if (!reason) { $('[data-void-reason]').focus(); toast('Say why it’s not valid first', true); break; }
      if (!arm(el, 'Sure?')) break;
      if (await act({ action: 'fs-void', id, reason })) loadSafety();
      break;
    }
    case 'recipe': {
      const b = id ? state.data.batches.find(x => x.id === id) : null;
      const pre = { batchId: b?.id, flavour: b?.flavour, kg: el.dataset.kg ? +el.dataset.kg : b?.raw_kg };
      if ($('#sheet').classList.contains('on')) { closeSheet(); setTimeout(() => sheetRecipe(pre), 270); } else sheetRecipe(pre);
      break;
    }
    case 'fs-paper': sheetPaper(id); break;
    case 'order-new': if (!state.direct) await loadTrade('direct'); sheetOrder(); break;
    case 'rfk-order': if (!state.partner) await loadTrade('partner'); sheetOrder(null, { partner: true }); break;
    case 'order-edit': sheetOrder(findOrder(id)); break;
    case 'order-open': sheetOrderCard(id); break;
    case 'order-step': {
      if (['cancelled', 'new'].includes(el.dataset.to) && !arm(el, el.dataset.to === 'cancelled' ? 'Tap again to cancel' : 'Tap again')) break;
      if (await act({ action: 'order-status', id, status: el.dataset.to }, { close: false })) { reloadTrade(); refreshBoss(); }
      break;
    }
    case 'order-paid': if (await act({ action: 'order-paid', id, paid: !!el.dataset.paid }, { close: false })) { reloadTrade(); refreshBoss(); } break;
    case 'web-open': state.ordersSeg = 'website'; render(); setTimeout(() => document.querySelector(`.order[data-id="${CSS.escape(el.dataset.sid)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); break;
    case 'partner-setup': sheetPartner(); break;
    case 'rfk-price': sheetRfkPrice(); break;
    case 'invoice-new': sheetMakeInvoice(); break;
    case 'invoice': sheetInvoice(id); break;
    case 'invoice-open': openInvoice(id, el); break;
    case 'invoice-step': {
      const to = el.dataset.to;
      if (['void', 'unpaid'].includes(to) && !arm(el, to === 'void' ? 'Tap again to void' : 'Tap again')) break;
      if (await act({ action: 'invoice-status', id, status: to })) { await loadTrade('partner'); refreshBoss(); }
      break;
    }
    case 'customer-new': sheetCustomer(); break;
    case 'customer': sheetCustomer(state.direct.customers.find(c => c.id === id)); break;
    case 'po-add-supply': addSupplyToOrder(id); break;
    case 'po-add-item': sheetAddLine({ supplierId: id }); break;
    case 'po-line': {
      const l = state.suppliers.pos.flatMap(p => p.lines).find(x => x.id === id);
      const packs = Number(l.packs) + Number(el.dataset.d);
      const r = await post(packs <= 0 ? { action: 'po-line', id, remove: true } : { action: 'po-line', id, packs });
      if (r.ok) await loadTrade('suppliers'); else toast(r.data.error, true);
      break;
    }
    case 'po-copy': {
      const p = state.suppliers.pos.find(x => x.id === id), msg = poMessage(p);
      try { await navigator.clipboard.writeText(msg); toast('Order message copied. Paste it into an email or text.'); }
      catch { openSheet('Order message', `<textarea class="in" rows="12" readonly>${esc(msg)}</textarea><p class="hint">Select all and copy.</p>`); }
      break;
    }
    case 'po-ordered': sheetPoOrdered(state.suppliers.pos.find(x => x.id === id)); break;
    case 'po-receive': sheetPoReceive(state.suppliers.pos.find(x => x.id === id)); break;
    case 'po-cancel': if (arm(el, 'Tap again to cancel')) { if (await act({ action: 'po-update', id, cancel: true }, { close: false })) await loadTrade('suppliers'); } break;
    case 'supplier-new': sheetSupplier(); break;
    case 'supplier': sheetSupplier(state.suppliers.suppliers.find(x => x.id === id)); break;
    case 'labels': if ($('#sheet').classList.contains('on')) { closeSheet(); setTimeout(() => sheetLabels({ batchId: id }), 270); } else sheetLabels({ batchId: id }); break;
    case 'show-noted': state.showNoted = !state.showNoted; render(); break;
    case 'alert-snooze': {
      el.disabled = true;
      const key = el.dataset.key;
      const r = await post({ action: 'alert-snooze', key, days: 3 });
      if (!r.ok) { el.disabled = false; toast(r.data.error, true); break; }
      await refreshBoss();
      toast('Hidden for 3 days', false, { label: 'A week', fn: async () => { await post({ action: 'alert-snooze', key, days: 7 }); toast('Hidden for a week'); refreshBoss(); } });
      break;
    }
    case 'alert-unsnooze': await act({ action: 'alert-snooze', key: el.dataset.key, undo: true }, { close: false }); break;
    case 'supply-ordered': {
      el.disabled = true;
      const r = await post({ action: 'supply-ordered', id });
      if (!r.ok) { el.disabled = false; toast(r.data.error, true); break; }
      if ($('#sheet').classList.contains('on')) closeSheet();
      await refreshBoss();
      toast(r.data.msg + '. You’ll get a reminder to log it.', false, { label: 'Undo', fn: async () => { await post({ action: 'supply-ordered', id, cancel: true }); refreshBoss(); } });
      break;
    }
    case 'supply-arrived': sheetSupply(id); break;
    case 'fs-reminders': sheetFsReminders(); break;
    case 'fs-settings': sheetFsSettings(); break;
    case 'fs-print': sheetFsPrint(); break;
    case 'fs-backup': fsBackup(); break;
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#sheet').classList.contains('on')) closeSheet();
  if (e.key === 'Enter' && e.target.matches('[role=button][data-do]')) e.target.click();
});

function logout(text) {
  key = ''; try { localStorage.removeItem('bb-dispatch'); } catch {}
  state.data = null; state.orders = null;
  $('#view').classList.add('hide'); $('#tabs').classList.add('hide'); $('#login').classList.remove('hide');
  $('#refresh').classList.add('hide'); $('#settingsBtn').classList.add('hide');
  $('#title').textContent = APP.name; $('#loginMsg').textContent = text || ''; $('#switchApp')?.classList.add('hide');
}
$('#go').onclick = () => { key = $('#pw').value; try { localStorage.setItem('bb-dispatch', key); } catch {} loadAll(true); };
$('#pw').addEventListener('keydown', e => { if (e.key === 'Enter') $('#go').click(); });
$('#refresh').onclick = () => loadAll(false);
$('#settingsBtn').onclick = async () => { if (!state.data) return; if (MODE === 'kitchen') { await ensureSafety(); sheetFsSettings(); } else sheetSettings(); };
// Coming back to the app after a while: pull fresh numbers.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && key && state.data) loadAll(false); });
if (key) loadAll(true);
