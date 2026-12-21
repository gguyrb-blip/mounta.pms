/*
  NowN booking engine (front end mockup).
  Availability is simulated per night from a fixed seed, minus bookings saved in this browser.
  To go live, replace availability() and saveBooking() with calls to the PMS / channel manager API.
*/
(function () {
  const C = window.NOWN, I = window.I18N;
  const $ = s => document.querySelector(s);
  const ICON = '../assets/img/icons.svg';
  const icon = (n, cls) => `<svg class="icon ${cls || ''}" aria-hidden="true"><use href="${ICON}#i-${n}"/></svg>`;
  const iso = d => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); };
  const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const nightsOf = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);
  const today = iso(new Date());
  const KEY = 'nown.bookings';

  /* ---------- state ---------- */
  const q = new URLSearchParams(location.search);
  const S = {
    step: 1,
    checkin: q.get('checkin') || addDays(today, 1),
    checkout: q.get('checkout') || addDays(q.get('checkin') || addDays(today, 1), 1),
    guests: Math.max(1, Math.min(8, parseInt(q.get('guests') || '1', 10) || 1)),
    sel: { bunk: 0, shared: 0, private: 0 },
    avail: null,
    guest: {},
    pay: 'hostel',
    booking: null
  };
  const wanted = q.get('room');

  /* ---------- availability (simulated) ---------- */
  function hash(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; }
  function soldOn(room, date) {
    const d = new Date(date + 'T00:00:00').getDay();
    const weekend = d === 5 || d === 6;
    const base = weekend ? 0.55 : 0.3;
    const occ = Math.min(1, base + hash(room.id + date) * 0.5);
    let sold = Math.floor(room.units * occ);
    if (room.units <= 2) sold = hash(date + room.id) < (weekend ? 0.6 : 0.3) ? Math.min(room.units, 1 + (hash(room.id + date + 'x') > 0.7 ? 1 : 0)) : 0;
    return sold;
  }
  function saved() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
  function availability(ci, co) {
    const out = {};
    C.rooms.forEach(r => {
      let min = r.units;
      for (let d = ci; d < co; d = addDays(d, 1)) {
        let used = soldOn(r, d);
        saved().forEach(b => { if (b.checkin <= d && d < b.checkout) used += (b.sel[r.id] || 0); });
        min = Math.min(min, Math.max(0, r.units - used));
      }
      out[r.id] = min;
    });
    return out;
  }

  /* ---------- totals ---------- */
  const nights = () => nightsOf(S.checkin, S.checkout);
  const capacity = () => C.rooms.reduce((a, r) => a + S.sel[r.id] * r.maxGuests, 0);
  const units = () => C.rooms.reduce((a, r) => a + S.sel[r.id], 0);
  const total = () => C.rooms.reduce((a, r) => a + S.sel[r.id] * r.price * nights(), 0);
  const roomName = r => I.t('room.' + r.id);
  const unitWord = (r, n) => r.unitKind === 'bed' ? (n === 1 ? I.t('bk.bed') : I.t('bk.beds')) : (n === 1 ? I.t('bk.room') : I.t('bk.rooms'));
  const fmtDate = s => new Date(s + 'T00:00:00').toLocaleDateString(I.lang === 'th' ? 'th-TH' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const canContinue = () => units() > 0 && capacity() >= S.guests;

  /* ---------- step 1: dates ---------- */
  const ci = $('#b-in'), co = $('#b-out'), gs = $('#b-g');
  function fillDates() {
    ci.min = today; ci.value = S.checkin; co.min = addDays(S.checkin, 1); co.value = S.checkout; gs.value = String(S.guests);
  }
  ci.addEventListener('change', () => { co.min = addDays(ci.value, 1); if (co.value <= ci.value) co.value = addDays(ci.value, 1); });
  $('#dates').addEventListener('submit', e => { e.preventDefault(); search(); });

  function datesError() {
    if (!ci.value || ci.value < today) return 'search.err.past';
    if (!co.value || co.value <= ci.value) return 'search.err.dates';
    if (nightsOf(ci.value, co.value) > C.maxNights) return 'search.err.long';
    return '';
  }
  function search(first) {
    const err = datesError(), box = $('#dates-err');
    if (err) { box.querySelector('span').textContent = I.t(err); box.hidden = false; return; }
    box.hidden = true;
    S.checkin = ci.value; S.checkout = co.value; S.guests = parseInt(gs.value, 10);
    history.replaceState(null, '', `?checkin=${S.checkin}&checkout=${S.checkout}&guests=${S.guests}`);
    skeleton();
    setTimeout(() => {
      S.avail = availability(S.checkin, S.checkout);
      C.rooms.forEach(r => { S.sel[r.id] = Math.min(S.sel[r.id], S.avail[r.id]); });
      if (first && wanted && S.avail[wanted] > 0 && units() === 0) {
        const r = C.rooms.find(x => x.id === wanted);
        S.sel[wanted] = Math.min(S.avail[wanted], Math.max(1, Math.ceil(S.guests / r.maxGuests)));
      }
      renderRooms(); renderSummary();
    }, 650);
  }

  function skeleton() {
    $('#rlist').innerHTML = [0, 1, 2].map(() => `
      <div class="rrow" aria-hidden="true"><div class="sk" style="aspect-ratio:4/3"></div>
      <div class="info"><div class="sk" style="height:28px;width:60%"></div><div class="sk" style="height:20px;width:90%"></div><div class="sk" style="height:20px;width:40%"></div>
      <div class="line"><div class="sk" style="height:32px;width:120px"></div><div class="sk" style="height:40px;width:120px"></div></div></div></div>`).join('');
  }

  function renderRooms() {
    if (!S.avail) return;
    const list = $('#rlist');
    if (C.rooms.every(r => S.avail[r.id] === 0)) {
      list.innerHTML = `<div class="empty fade-in"><div class="ic">${icon('calendar-blank', 'icon-lg')}</div>
        <h3 class="heading-6">${I.t('bk.empty.title')}</h3><p class="body-6">${I.t('bk.empty.d')}</p>
        <button class="btn btn-ghost button-sm" type="button" id="shift" style="margin-top:var(--s-300)">+1 ${I.t('bk.night1').replace('1 ', '')}</button></div>`;
      $('#shift').onclick = () => { ci.value = addDays(S.checkin, 1); co.value = addDays(S.checkout, 1); search(); };
      return;
    }
    list.innerHTML = C.rooms.map(r => {
      const a = S.avail[r.id], n = S.sel[r.id];
      const badge = a === 0 ? `<span class="badge out caption-4">${I.t('bk.soldout')}</span>`
        : a === 1 ? `<span class="badge low caption-4">${icon('clock')}${I.t('bk.last')}</span>`
        : `<span class="badge ${a <= 2 ? 'low' : ''} caption-4">${icon('check')}${I.t('bk.avail', { n: a })} ${unitWord(r, a)}</span>`;
      return `<article class="rrow fade-in ${n ? 'picked' : ''} ${a === 0 ? 'sold' : ''}">
        <div class="ph"><img src="../assets/img/${r.image}" alt="${roomName(r)}" width="800" height="600"><span class="mock-tag caption-4">Mockup</span></div>
        <div class="info">
          <div style="display:flex;justify-content:space-between;gap:var(--s-100);flex-wrap:wrap;align-items:center"><h3 class="heading-6">${roomName(r)}</h3>${badge}</div>
          <ul class="room-meta caption-4">
            <li>${icon('bed')}${I.L(r.bed)}</li>
            <li>${icon(r.id === 'private' ? 'door-open' : 'shower')}${I.L(r.bath)}</li>
            <li>${icon('users')}${r.maxGuests === 1 ? I.t('room.upto1') : I.t('room.upto', { n: r.maxGuests })}</li>
          </ul>
          <div class="line">
            <div class="price"><b>${I.money(r.price)}</b> <span class="caption-2 muted">${r.unitKind === 'bed' ? I.t('room.perbed') : I.t('room.night')}</span>
              ${r.priceConfirmed ? '' : `<span class="sample caption-4">${I.t('room.sample')}</span>`}</div>
            <div class="qty" role="group" aria-label="${roomName(r)}">
              <button type="button" data-d="-1" data-r="${r.id}" ${n === 0 ? 'disabled' : ''} aria-label="−">${icon('minus')}</button>
              <output class="body-1" aria-live="polite">${n}</output>
              <button type="button" data-d="1" data-r="${r.id}" ${n >= a ? 'disabled' : ''} aria-label="+">${icon('plus')}</button>
            </div>
          </div>
        </div></article>`;
    }).join('');
  }
  $('#rlist').addEventListener('click', e => {
    const b = e.target.closest('.qty button'); if (!b || b.disabled) return;
    const id = b.dataset.r;
    S.sel[id] = Math.max(0, Math.min(S.avail[id], S.sel[id] + parseInt(b.dataset.d, 10)));
    renderRooms(); renderSummary();
    const again = document.querySelector(`.qty button[data-r="${id}"][data-d="${b.dataset.d}"]`);
    if (again && !again.disabled) again.focus();
  });

  /* ---------- summary ---------- */
  function summaryHTML(withButton) {
    const n = nights();
    const lines = C.rooms.filter(r => S.sel[r.id]).map(r => `<li class="body-6"><span>${S.sel[r.id]} × ${roomName(r)}<br><span class="caption-5 muted">${I.money(r.price)} × ${n === 1 ? I.t('bk.night1') : I.t('bk.nights', { n })}</span></span><span class="body-5">${I.money(S.sel[r.id] * r.price * n)}</span></li>`).join('');
    const cap = capacity();
    return `<h2 class="heading-6">${I.t('bk.summary')}</h2>
      <div class="sum-dates">
        <div><span class="caption-4 muted">${I.t('search.in')}</span><br><span class="body-5">${fmtDate(S.checkin)}</span></div>
        <div><span class="caption-4 muted">${I.t('search.out')}</span><br><span class="body-5">${fmtDate(S.checkout)}</span></div>
      </div>
      <p class="caption-2 muted" style="margin-bottom:var(--s-200)">${n === 1 ? I.t('bk.night1') : I.t('bk.nights', { n })} · ${S.guests === 1 ? I.t('bk.guest1') : I.t('bk.guests', { n: S.guests })}</p>
      ${lines ? `<ul class="sum-lines">${lines}</ul>` : `<p class="body-6 muted">${I.t('bk.nothing')}</p>`}
      <div class="sum-total"><span class="title-3">${I.t('bk.total')}</span><b>${I.money(total())}</b></div>
      <p class="warn caption-2" ${units() && cap < S.guests ? '' : 'hidden'}>${icon('warning-circle')}<span>${I.t('bk.cap', { c: cap, g: S.guests })}</span></p>
      ${withButton ? `<button class="btn btn-primary button-md" type="button" data-next ${canContinue() ? '' : 'disabled'}>${I.t('bk.continue')}${icon('arrow-right')}</button>` : ''}`;
  }
  function renderSummary() {
    $('#summary').innerHTML = summaryHTML(true);
    document.querySelectorAll('[data-summary-copy]').forEach(el => { el.innerHTML = summaryHTML(false); });
    $('#mb-total').textContent = I.money(total());
    const bar = $('#mobile-bar');
    bar.hidden = S.step !== 1;
    $('#mb-go').disabled = !canContinue();
  }
  document.addEventListener('click', e => { if (e.target.closest('[data-next]') && canContinue()) go(2); });
  $('#mb-go').addEventListener('click', () => { if (canContinue()) go(2); });

  /* ---------- navigation between steps ---------- */
  function go(n) {
    S.step = n;
    document.querySelectorAll('.step').forEach(s => { s.hidden = Number(s.dataset.step) !== n; if (!s.hidden) s.classList.add('fade-in'); });
    document.querySelectorAll('#stepper li').forEach(li => {
      const k = Number(li.dataset.s);
      li.classList.toggle('done', k < n);
      if (k === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    renderSummary();
    window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const h = document.querySelector(`.step[data-step="${n}"] h2, .step[data-step="${n}"] input`);
    if (n > 1 && h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(Number(b.dataset.go))));

  /* ---------- step 2: guest details, validated on the client ---------- */
  const gf = $('#guest-form');
  const rules = {
    first: v => v.trim() ? '' : 'bk.err.req',
    last: v => v.trim() ? '' : 'bk.err.req',
    email: v => !v.trim() ? 'bk.err.req' : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? '' : 'bk.err.email',
    phone: v => !v.trim() ? 'bk.err.req' : (v.replace(/\D/g, '').length >= 9 ? '' : 'bk.err.phone'),
    country: v => v ? '' : 'bk.err.req',
    agree: (v, el) => el.checked ? '' : 'bk.err.agree'
  };
  function check(name) {
    const el = gf.elements[name], msg = rules[name](el.value, el), out = $('#e-' + name);
    el.setAttribute('aria-invalid', msg ? 'true' : 'false');
    el.setAttribute('aria-describedby', 'e-' + name);
    out.dataset.key = msg;
    out.innerHTML = msg ? icon('warning-circle') + I.t(msg) : '';
    return !msg;
  }
  Object.keys(rules).forEach(n => {
    const el = gf.elements[n];
    el.addEventListener(n === 'agree' || n === 'country' ? 'change' : 'blur', () => check(n));
    el.addEventListener('input', () => { if (el.getAttribute('aria-invalid') === 'true') check(n); });
  });
  gf.addEventListener('submit', e => {
    e.preventDefault();
    const bad = Object.keys(rules).filter(n => !check(n));
    if (bad.length) { gf.elements[bad[0]].focus(); return; }
    S.guest = Object.fromEntries(new FormData(gf));
    go(3);
  });

  /* ---------- step 3: payment ---------- */
  const pf = $('#pay-form');
  pf.addEventListener('change', () => {
    S.pay = pf.elements.pay.value;
    $('#qr').hidden = S.pay !== 'promptpay';
    $('#qr-amt').textContent = I.money(total());
    if (S.pay === 'promptpay') drawQR();
  });
  function drawQR() {
    const svg = $('#qr-svg'); let cells = '';
    const seed = 'nown' + total() + S.checkin;
    const finder = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7" fill="#222"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="#222"/>`;
    for (let y = 0; y < 29; y++) for (let x = 0; x < 29; x++) {
      const inF = (x < 8 && y < 8) || (x > 20 && y < 8) || (x < 8 && y > 20);
      if (!inF && hash(seed + x + ',' + y) > 0.52) cells += `<rect x="${x}" y="${y}" width="1" height="1" fill="#222"/>`;
    }
    svg.innerHTML = cells + finder(0, 0) + finder(22, 0) + finder(0, 22);
  }
  pf.addEventListener('submit', e => {
    e.preventDefault();
    const btn = $('#confirm-btn');
    // Re-check availability right before confirming, as a real engine would
    const now = availability(S.checkin, S.checkout);
    const gone = C.rooms.find(r => S.sel[r.id] > now[r.id]);
    if (gone) {
      const box = $('#pay-err'); box.querySelector('span').textContent = `${roomName(gone)}: ${I.t('bk.soldout')}`; box.hidden = false; return;
    }
    btn.disabled = true; btn.querySelector('span').textContent = I.t('bk.confirming');
    setTimeout(() => {
      const code = 'NWN' + Math.random().toString(36).slice(2, 8).toUpperCase();
      S.booking = { code, checkin: S.checkin, checkout: S.checkout, guests: S.guests, sel: Object.assign({}, S.sel), total: total(), guest: S.guest, pay: S.pay, createdAt: new Date().toISOString() };
      const all = saved(); all.push(S.booking); localStorage.setItem(KEY, JSON.stringify(all));
      btn.disabled = false; btn.querySelector('span').textContent = I.t('bk.confirm');
      renderDone(); go(4);
    }, 900);
  });

  /* ---------- step 4: done ---------- */
  function renderDone() {
    const b = S.booking; if (!b) return;
    const n = nightsOf(b.checkin, b.checkout);
    $('#done').innerHTML = `<div class="ic">${icon('check', 'icon-lg')}</div>
      <h2 class="heading-3">${I.t('bk.done.title')}</h2>
      <p class="body-3 muted" style="margin-top:var(--s-100)">${I.t('bk.done.d', { email: escapeHTML(b.guest.email) })}</p>
      <div class="code"><span class="caption-3 muted">${I.t('bk.done.code')}</span><b>${b.code}</b></div>
      <div class="lines"><ul class="sum-lines">
        <li class="body-6"><span class="muted">${I.t('search.in')}</span><span class="body-5">${fmtDate(b.checkin)}</span></li>
        <li class="body-6"><span class="muted">${I.t('search.out')}</span><span class="body-5">${fmtDate(b.checkout)}</span></li>
        ${C.rooms.filter(r => b.sel[r.id]).map(r => `<li class="body-6"><span>${b.sel[r.id]} × ${roomName(r)}</span><span class="body-5">${I.money(b.sel[r.id] * r.price * n)}</span></li>`).join('')}
      </ul><div class="sum-total"><span class="title-3">${I.t('bk.total')}</span><b>${I.money(b.total)}</b></div>
      <p class="caption-2 muted" style="margin-top:var(--s-100)">${b.pay === 'promptpay' ? I.t('bk.done.paid', { amt: I.money(b.total) }) : I.t('bk.done.payhostel', { amt: I.money(b.total) })}</p></div>
      <div class="row"><a class="btn btn-dark button-md" href="../">${I.t('bk.done.home')}</a><a class="btn btn-ghost button-md" href="?">${I.t('bk.done.new')}</a></div>`;
  }
  function escapeHTML(s) { return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  /* ---------- language ---------- */
  document.addEventListener('langchange', () => {
    renderRooms(); renderSummary(); renderDone();
    document.querySelectorAll('.input .err').forEach(o => { if (o.dataset.key) o.innerHTML = icon('warning-circle') + I.t(o.dataset.key); });
    if (S.step === 3) $('#qr-amt').textContent = I.money(total());
  });

  I.apply();
  fillDates();
  go(1);
  search(true);
})();
