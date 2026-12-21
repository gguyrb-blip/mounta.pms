/*
  NowN booking engine (front end mockup).
  Layout: date header, room rate grid, room detail dialog with rate plan, cart bar, then details, payment, done.
  Availability is simulated per night from a fixed seed, minus bookings saved in this browser.
  To go live, replace availability()/nightLeft() and the save step with calls to the PMS (Mounta) API.
*/
(function () {
  const C = window.NOWN, I = window.I18N;
  const $ = s => document.querySelector(s);
  const ICON = '../assets/img/icons.svg', IMG = '../assets/img/';
  const icon = (n, cls) => `<svg class="icon ${cls || ''}" aria-hidden="true"><use href="${ICON}#i-${n}"/></svg>`;
  const iso = d => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); };
  const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const nightsOf = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);
  const today = iso(new Date());
  const KEY = 'nown.bookings';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  I.add({
    en: {
      'ibe.chart': 'Availability chart', 'ibe.chart.d': 'Units left each night. Tap a date to search from that night.',
      'ibe.promo': 'Promotion code', 'ibe.promo.ph': 'Enter code', 'ibe.search': 'Search',
      'ibe.promo.bad': 'Code {c} is not valid for these dates.',
      'ibe.show': 'Show', 'ibe.f.all': 'All', 'ibe.f.bed': 'Dorm beds', 'ibe.f.room': 'Private rooms', 'ibe.view': 'View by',
      'ibe.roomrate': 'Room rate', 'ibe.maxp': 'Max {n} person', 'ibe.photos': '{n} photos', 'ibe.selected': '{n} selected',
      'ibe.pernight': '/ {n} night(s)', 'ibe.soldout': 'SOLD OUT', 'ibe.booknow': 'Book now', 'ibe.viewmap': 'View map',
      'ibe.rate.incl1': 'Pay at the hostel, no deposit', 'ibe.rate.incl2': 'Free cancellation up to 48 hours before check in',
      'ibe.rate.incl3': 'Bed linen and wifi included', 'ibe.rate.total': 'Total for {n} night(s)',
      'ibe.add': 'Select', 'ibe.update': 'Update', 'ibe.remove': 'Remove',
      'ibe.am.curtain': 'Privacy curtain', 'ibe.am.locker': 'Personal locker', 'ibe.am.wifi': 'Free wifi', 'ibe.am.ac': 'Air conditioning',
      'ibe.am.shower': 'Hot shower', 'ibe.am.private': 'Private bathroom',
      'ibe.cart.items': '{n} item(s)', 'ibe.week': '{a} to {b}'
    },
    th: {
      'ibe.chart': 'ตารางห้องว่าง', 'ibe.chart.d': 'จำนวนที่เหลือในแต่ละคืน แตะวันที่เพื่อค้นหาตั้งแต่คืนนั้น',
      'ibe.promo': 'โค้ดส่วนลด', 'ibe.promo.ph': 'กรอกโค้ด', 'ibe.search': 'ค้นหา',
      'ibe.promo.bad': 'โค้ด {c} ใช้ไม่ได้กับวันที่เลือก',
      'ibe.show': 'แสดง', 'ibe.f.all': 'ทั้งหมด', 'ibe.f.bed': 'เตียงดอร์ม', 'ibe.f.room': 'ห้องส่วนตัว', 'ibe.view': 'มุมมอง',
      'ibe.roomrate': 'ราคาห้องพัก', 'ibe.maxp': 'สูงสุด {n} คน', 'ibe.photos': '{n} รูป', 'ibe.selected': 'เลือกแล้ว {n}',
      'ibe.pernight': '/ {n} คืน', 'ibe.soldout': 'เต็ม', 'ibe.booknow': 'จองเลย', 'ibe.viewmap': 'ดูแผนที่',
      'ibe.rate.incl1': 'ชำระที่โฮสเทล ไม่ต้องมัดจำ', 'ibe.rate.incl2': 'ยกเลิกฟรีก่อนเช็คอิน 48 ชั่วโมง',
      'ibe.rate.incl3': 'รวมชุดเครื่องนอนและ wifi', 'ibe.rate.total': 'รวม {n} คืน',
      'ibe.add': 'เลือก', 'ibe.update': 'อัปเดต', 'ibe.remove': 'นำออก',
      'ibe.am.curtain': 'ม่านส่วนตัว', 'ibe.am.locker': 'ล็อกเกอร์ส่วนตัว', 'ibe.am.wifi': 'Wifi ฟรี', 'ibe.am.ac': 'เครื่องปรับอากาศ',
      'ibe.am.shower': 'น้ำอุ่น', 'ibe.am.private': 'ห้องน้ำในตัว',
      'ibe.cart.items': '{n} รายการ', 'ibe.week': '{a} ถึง {b}'
    }
  });
  const AMEN_ICON = { curtain: 'moon-stars', locker: 'lock-key', wifi: 'wifi-high', ac: 'snowflake', shower: 'shower', private: 'door-open' };

  /* ---------- state ---------- */
  const q = new URLSearchParams(location.search);
  const startIn = q.get('checkin') && q.get('checkin') >= today ? q.get('checkin') : addDays(today, 1);
  const S = {
    step: 1,
    checkin: startIn,
    checkout: q.get('checkout') && q.get('checkout') > startIn ? q.get('checkout') : addDays(startIn, 1),
    guests: Math.max(1, Math.min(12, parseInt(q.get('guests') || '2', 10) || 2)),
    sel: { bunk: 0, shared: 0, private: 0 },
    avail: null, filter: 'all', view: 'grid', guest: {}, pay: 'hostel', booking: null
  };
  const wanted = q.get('room');

  /* ---------- availability (simulated) ---------- */
  function hash(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; }
  function soldOn(room, date) {
    const d = new Date(date + 'T00:00:00').getDay();
    const weekend = d === 5 || d === 6;
    if (room.units <= 2) return hash(date + room.id) < (weekend ? 0.6 : 0.3) ? Math.min(room.units, 1 + (hash(room.id + date + 'x') > 0.7 ? 1 : 0)) : 0;
    return Math.floor(room.units * Math.min(1, (weekend ? 0.55 : 0.3) + hash(room.id + date) * 0.5));
  }
  function saved() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
  function nightLeft(r, d) {
    let used = soldOn(r, d);
    saved().forEach(b => { if (b.checkin <= d && d < b.checkout) used += (b.sel[r.id] || 0); });
    return Math.max(0, r.units - used);
  }
  function availability(ci, co) {
    const out = {};
    C.rooms.forEach(r => { let m = r.units; for (let d = ci; d < co; d = addDays(d, 1)) m = Math.min(m, nightLeft(r, d)); out[r.id] = m; });
    return out;
  }

  /* ---------- helpers ---------- */
  const nights = () => nightsOf(S.checkin, S.checkout);
  const capacity = () => C.rooms.reduce((a, r) => a + S.sel[r.id] * r.maxGuests, 0);
  const units = () => C.rooms.reduce((a, r) => a + S.sel[r.id], 0);
  const total = () => C.rooms.reduce((a, r) => a + S.sel[r.id] * r.price * nights(), 0);
  const roomName = r => I.t('room.' + r.id);
  const unitWord = (r, n) => r.unitKind === 'bed' ? (n === 1 ? I.t('bk.bed') : I.t('bk.beds')) : (n === 1 ? I.t('bk.room') : I.t('bk.rooms'));
  const loc = () => I.lang === 'th' ? 'th-TH' : 'en-GB';
  const fmtDate = s => new Date(s + 'T00:00:00').toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const canContinue = () => units() > 0 && capacity() >= S.guests;
  const nightsText = n => n === 1 ? I.t('bk.night1') : I.t('bk.nights', { n });
  const guestsText = n => n === 1 ? I.t('bk.guest1') : I.t('bk.guests', { n });
  const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- header search ---------- */
  const ci = $('#b-in'), co = $('#b-out');
  function paintDates() {
    const put = (pfx, s) => {
      const d = new Date(s + 'T00:00:00');
      $('#' + pfx + '-day').textContent = d.getDate();
      $('#' + pfx + '-wd').textContent = d.toLocaleDateString(loc(), { weekday: 'short' }) + ',';
      $('#' + pfx + '-my').textContent = d.toLocaleDateString(loc(), { month: 'short', year: 'numeric' });
    };
    put('in', ci.value); put('out', co.value);
    const n = nightsOf(ci.value, co.value);
    $('#nights-pill').textContent = n > 0 ? nightsText(n) : '—';
    $('#g-count').value = S.guests; $('#g-count').textContent = S.guests;
    document.querySelector('[data-g="-1"]').disabled = S.guests <= 1;
    document.querySelector('[data-g="1"]').disabled = S.guests >= 12;
    $('#mobile-sum-text').textContent = `${fmtShort(S.checkin)} → ${fmtShort(S.checkout)} · ${guestsText(S.guests)}`;
  }
  const fmtShort = s => new Date(s + 'T00:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
  function fillDates() { ci.min = today; ci.value = S.checkin; co.min = addDays(S.checkin, 1); co.value = S.checkout; paintDates(); }
  document.querySelectorAll('.date-block').forEach(b => b.addEventListener('click', () => { const i = b.querySelector('input'); try { i.showPicker(); } catch (e) { i.focus(); } }));
  ci.addEventListener('change', () => { co.min = addDays(ci.value, 1); if (co.value <= ci.value) co.value = addDays(ci.value, 1); paintDates(); });
  co.addEventListener('change', paintDates);
  document.querySelectorAll('[data-g]').forEach(b => b.addEventListener('click', () => { S.guests = Math.max(1, Math.min(12, S.guests + Number(b.dataset.g))); paintDates(); renderCart(); }));
  $('#edit-search').addEventListener('click', () => {
    const f = $('#search'); const open = !f.classList.contains('open');
    f.classList.toggle('open', open); $('#edit-search').setAttribute('aria-expanded', String(open));
  });
  $('#search').addEventListener('submit', e => { e.preventDefault(); search(); });

  function datesError() {
    if (!ci.value || ci.value < today) return I.t('search.err.past');
    if (!co.value || co.value <= ci.value) return I.t('search.err.dates');
    if (nightsOf(ci.value, co.value) > C.maxNights) return I.t('search.err.long');
    const code = $('#promo').value.trim();
    if (code) return I.t('ibe.promo.bad', { c: esc(code.toUpperCase()) });
    return '';
  }
  function search(first) {
    const err = datesError(), box = $('#dates-err');
    if (err) { box.querySelector('span').innerHTML = err; box.hidden = false; return; }
    box.hidden = true;
    S.checkin = ci.value; S.checkout = co.value;
    try { history.replaceState(null, '', `?checkin=${S.checkin}&checkout=${S.checkout}&guests=${S.guests}`); } catch (e) { /* sandboxed frame */ }
    $('#search').classList.remove('open'); $('#edit-search').setAttribute('aria-expanded', 'false');
    paintDates();
    if (S.step !== 1) go(1);
    skeleton();
    setTimeout(() => {
      S.avail = availability(S.checkin, S.checkout);
      C.rooms.forEach(r => { S.sel[r.id] = Math.min(S.sel[r.id], S.avail[r.id]); });
      if (first && wanted && S.avail[wanted] > 0) {
        const r = C.rooms.find(x => x.id === wanted);
        S.sel[wanted] = Math.min(S.avail[wanted], Math.max(1, Math.ceil(S.guests / r.maxGuests)));
      }
      renderGrid(); renderCart();
    }, 600);
  }

  /* ---------- room grid ---------- */
  function skeleton() {
    $('#rgrid').innerHTML = [0, 1, 2].map(() => `<div class="rcard" aria-hidden="true"><div class="sk" style="aspect-ratio:4/3;border-radius:0"></div>
      <div class="rc-body"><div class="sk" style="height:28px;width:70%"></div><div class="sk" style="height:20px;width:85%"></div><div class="sk" style="height:32px;width:45%;margin-top:var(--s-200)"></div></div></div>`).join('');
  }
  function metaList(r) {
    return `<li>${icon('users')}${I.t('ibe.maxp', { n: r.maxGuests })}</li><li>${icon('bed')}${I.L(r.bed)}</li><li>${icon(r.id === 'private' ? 'door-open' : 'shower')}${I.L(r.bath)}</li>`;
  }
  function renderGrid() {
    if (!S.avail) return;
    const grid = $('#rgrid');
    grid.classList.toggle('list', S.view === 'list');
    const rooms = C.rooms.filter(r => S.filter === 'all' || r.unitKind === S.filter);
    if (C.rooms.every(r => S.avail[r.id] === 0)) {
      grid.innerHTML = `<div class="empty fade-in"><div class="ic">${icon('calendar-blank', 'icon-lg')}</div>
        <h3 class="heading-6">${I.t('bk.empty.title')}</h3><p class="body-6">${I.t('bk.empty.d')}</p>
        <button class="btn btn-ghost button-sm" type="button" id="open-chart-2" style="margin-top:var(--s-300)">${icon('calendar-blank')}${I.t('ibe.chart')}</button></div>`;
      $('#open-chart-2').onclick = openChart;
      return;
    }
    grid.innerHTML = rooms.map(r => {
      const a = S.avail[r.id], n = S.sel[r.id], n0 = nights();
      const left = a === 0 ? '' : a <= 2 ? `<span class="badge low caption-4 rc-left">${a === 1 ? I.t('bk.last') : I.t('bk.avail', { n: a }) + ' ' + unitWord(r, a)}</span>`
        : `<span class="badge caption-4 rc-left">${I.t('bk.avail', { n: a })} ${unitWord(r, a)}</span>`;
      return `<div role="button" tabindex="0" class="rcard fade-in ${n ? 'picked' : ''} ${a === 0 ? 'sold' : ''}" data-room="${r.id}" aria-label="${roomName(r)}">
        <div class="rc-img"><img src="${IMG + r.image}" alt="" width="900" height="675" loading="lazy">
          ${n ? `<span class="rc-pick caption-3">${icon('check')}${I.t('ibe.selected', { n })}</span>` : ''}
          <span class="rc-count caption-4">${icon('images')}${I.t('ibe.photos', { n: (r.gallery || [r.image]).length })}</span></div>
        <div class="rc-body">
          <h3 class="heading-6">${roomName(r)}</h3>
          <ul class="rc-meta caption-2">${metaList(r)}</ul>
          ${a === 0 ? `<span class="sold-pill body-5">${I.t('ibe.soldout')}</span>`
            : `<span class="rc-price"><small>THB</small><b>${Number(r.price * n0).toLocaleString('en-US')}</b><span class="caption-2 muted">${I.t('ibe.pernight', { n: n0 })}</span>${left}</span>`}
        </div></div>`;
    }).join('');
  }
  $('#rgrid').addEventListener('click', e => { const c = e.target.closest('.rcard[data-room]'); if (c) openRoom(c.dataset.room); });
  $('#rgrid').addEventListener('keydown', e => { const c = e.target.closest('.rcard[data-room]'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openRoom(c.dataset.room); } });
  $('#filters').addEventListener('click', e => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    S.filter = b.dataset.f; document.querySelectorAll('#filters [data-f]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); renderGrid();
  });
  $('#views').addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    S.view = b.dataset.v; document.querySelectorAll('#views [data-v]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); renderGrid();
  });

  /* ---------- room dialog ---------- */
  const dlg = $('#room-dlg'); let openId = null, draft = 0;
  function openRoom(id) {
    openId = id; const r = C.rooms.find(x => x.id === id);
    draft = S.sel[id] || (S.avail[id] > 0 ? 1 : 0);
    const pics = r.gallery || [r.image];
    $('#rd-main').src = IMG + pics[0]; $('#rd-main').alt = roomName(r);
    $('#rd-thumbs').innerHTML = pics.length > 1 ? pics.map((p, i) => `<button type="button" data-pic="${p}" aria-pressed="${i === 0}" aria-label="Photo ${i + 1}"><img src="${IMG + p}" alt=""></button>`).join('') : '';
    $('#rd-title').textContent = roomName(r);
    $('#rd-meta').innerHTML = metaList(r).replace(/<li>/g, '<li class="caption-4">');
    $('#rd-desc').textContent = I.L(r.desc);
    $('#rd-amen').innerHTML = (r.amenities || []).map(a => `<li>${icon(AMEN_ICON[a])}${I.t('ibe.am.' + a)}</li>`).join('');
    renderRate();
    if (!dlg.open) dlg.showModal();
  }
  function renderRate() {
    const r = C.rooms.find(x => x.id === openId); if (!r) return;
    const a = S.avail[r.id], n0 = nights(), had = S.sel[r.id];
    $('#rd-rate').innerHTML = `<div class="rate-head"><div><p class="title-3">${I.L(C.ratePlan)}</p>
        <p class="caption-2 muted">${I.money(r.price)} ${r.unitKind === 'bed' ? I.t('room.perbed') : I.t('room.night')}</p></div>
        ${a === 0 ? `<span class="sold-pill body-5">${I.t('ibe.soldout')}</span>` : `<span class="badge ${a <= 2 ? 'low' : ''} caption-4">${I.t('bk.avail', { n: a })} ${unitWord(r, a)}</span>`}</div>
      <ul class="caption-2"><li>${icon('check')}${I.t('ibe.rate.incl1')}</li><li>${icon('check')}${I.t('ibe.rate.incl2')}</li><li>${icon('check')}${I.t('ibe.rate.incl3')}</li></ul>
      <div class="rate-foot">
        <div><p class="caption-4 muted">${I.t('ibe.rate.total', { n: n0 })}</p><p class="heading-5" style="color:var(--orange-press)">${I.money(r.price * n0 * Math.max(draft, 1))}</p></div>
        <div style="display:flex;gap:var(--s-100);align-items:center;flex-wrap:wrap">
          <div class="qty" role="group" aria-label="${roomName(r)}">
            <button type="button" data-q="-1" ${draft <= (had ? 0 : 1) || a === 0 ? 'disabled' : ''} aria-label="−">${icon('minus')}</button>
            <output class="body-1" aria-live="polite">${a === 0 ? 0 : draft}</output>
            <button type="button" data-q="1" ${draft >= a ? 'disabled' : ''} aria-label="+">${icon('plus')}</button>
          </div>
          <button type="button" class="btn ${had && draft === 0 ? 'btn-ghost' : 'btn-primary'} button-md" id="rd-apply" ${a === 0 ? 'disabled' : ''}>${had ? (draft === 0 ? I.t('ibe.remove') : I.t('ibe.update')) : I.t('ibe.add')}</button>
        </div></div>`;
  }
  $('#rd-rate').addEventListener('click', e => {
    const q = e.target.closest('[data-q]');
    if (q && !q.disabled) { draft = Math.max(0, Math.min(S.avail[openId], draft + Number(q.dataset.q))); renderRate(); const again = $(`#rd-rate [data-q="${q.dataset.q}"]`); if (again && !again.disabled) again.focus(); return; }
    if (e.target.closest('#rd-apply')) { S.sel[openId] = draft; dlg.close(); renderGrid(); renderCart(); }
  });
  $('#rd-thumbs').addEventListener('click', e => {
    const b = e.target.closest('[data-pic]'); if (!b) return;
    $('#rd-main').src = IMG + b.dataset.pic; document.querySelectorAll('#rd-thumbs button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  document.querySelectorAll('dialog').forEach(d => {
    d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  });

  /* ---------- availability chart ---------- */
  const chart = $('#chart-dlg'); let chStart = null;
  function openChart() { chStart = chStart || S.checkin; drawChart(); chart.showModal(); }
  function drawChart() {
    const days = Array.from({ length: 14 }, (_, i) => addDays(chStart, i));
    const d = s => new Date(s + 'T00:00:00');
    $('#ch-range').textContent = I.t('ibe.week', { a: fmtShort(days[0]), b: fmtShort(days[13]) });
    $('#ch-prev').disabled = chStart <= today;
    $('#chart').innerHTML = `<thead><tr><th></th>${days.map(s => { const w = d(s).getDay(); return `<th class="${w === 5 || w === 6 ? 'we' : ''}">${d(s).toLocaleDateString(loc(), { weekday: 'short' })}<br><b>${d(s).getDate()}</b></th>`; }).join('')}</tr></thead>
      <tbody>${C.rooms.map(r => `<tr><th class="rname" scope="row">${roomName(r)}</th>${days.map(s => { const n = nightLeft(r, s); return `<td><button type="button" class="${n === 0 ? 'out' : n <= 2 ? 'low' : ''}" data-day="${s}" aria-label="${roomName(r)} ${fmtShort(s)}: ${n}">${n}</button></td>`; }).join('')}</tr>`).join('')}</tbody>`;
  }
  $('#open-chart').addEventListener('click', openChart);
  $('#ch-prev').addEventListener('click', () => { chStart = addDays(chStart, -14); if (chStart < today) chStart = today; drawChart(); });
  $('#ch-next').addEventListener('click', () => { chStart = addDays(chStart, 14); drawChart(); });
  $('#chart').addEventListener('click', e => {
    const b = e.target.closest('[data-day]'); if (!b) return;
    const n = nights(); ci.value = b.dataset.day; co.value = addDays(b.dataset.day, Math.max(1, n)); chart.close(); search();
  });

  /* ---------- cart ---------- */
  function renderCart() {
    const cart = $('#cart'), show = units() > 0 && S.step === 1;
    cart.hidden = !show; document.body.classList.toggle('has-cart', show);
    $('#cart-count').textContent = units();
    $('#cart-lines').textContent = C.rooms.filter(r => S.sel[r.id]).map(r => `${S.sel[r.id]} × ${roomName(r)}`).join(', ');
    $('#cart-meta').textContent = `${fmtShort(S.checkin)} → ${fmtShort(S.checkout)} · ${nightsText(nights())} · ${guestsText(S.guests)}`;
    $('#cart-total').textContent = I.money(total());
    const warn = $('#cart-warn'), cap = capacity();
    warn.hidden = !(units() && cap < S.guests);
    warn.innerHTML = icon('warning-circle') + `<span>${I.t('bk.cap', { c: cap, g: S.guests })}</span>`;
    $('#cart-go').disabled = !canContinue();
    document.querySelectorAll('[data-summary]').forEach(el => { el.innerHTML = summaryHTML(); });
  }
  $('#cart-go').addEventListener('click', () => { if (canContinue()) go(2); });

  function summaryHTML() {
    const n = nights();
    const lines = C.rooms.filter(r => S.sel[r.id]).map(r => `<li class="body-6"><span>${S.sel[r.id]} × ${roomName(r)}<br><span class="caption-5 muted">${I.money(r.price)} × ${nightsText(n)}</span></span><span class="body-5">${I.money(S.sel[r.id] * r.price * n)}</span></li>`).join('');
    return `<h2 class="heading-6">${I.t('bk.summary')}</h2>
      <div class="sum-dates">
        <div><span class="caption-4 muted">${I.t('search.in')}</span><br><span class="body-5">${fmtDate(S.checkin)}</span></div>
        <div><span class="caption-4 muted">${I.t('search.out')}</span><br><span class="body-5">${fmtDate(S.checkout)}</span></div>
      </div>
      <p class="caption-2 muted" style="margin-bottom:var(--s-200)">${nightsText(n)} · ${guestsText(S.guests)} · ${I.L(C.ratePlan)}</p>
      <ul class="sum-lines">${lines}</ul>
      <div class="sum-total"><span class="title-3">${I.t('bk.total')}</span><b>${I.money(total())}</b></div>`;
  }

  /* ---------- steps ---------- */
  function go(n) {
    S.step = n;
    document.querySelectorAll('.step').forEach(s => { s.hidden = Number(s.dataset.step) !== n; if (!s.hidden) s.classList.add('fade-in'); });
    document.querySelectorAll('#stepper li').forEach(li => {
      const k = Number(li.dataset.s); li.classList.toggle('done', k < n);
      if (k === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    renderCart();
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    const h = document.querySelector(`.step[data-step="${n}"] h2`);
    if (n > 1 && h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(Number(b.dataset.go))));

  /* details */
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
    el.setAttribute('aria-invalid', msg ? 'true' : 'false'); el.setAttribute('aria-describedby', 'e-' + name);
    out.dataset.key = msg; out.innerHTML = msg ? icon('warning-circle') + I.t(msg) : '';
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
    S.guest = Object.fromEntries(new FormData(gf)); go(3);
  });

  /* payment */
  const pf = $('#pay-form');
  pf.addEventListener('change', () => {
    S.pay = pf.elements.pay.value; $('#qr').hidden = S.pay !== 'promptpay';
    $('#qr-amt').textContent = I.money(total()); if (S.pay === 'promptpay') drawQR();
  });
  function drawQR() {
    let cells = ''; const seed = 'nown' + total() + S.checkin;
    const finder = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7" fill="#222"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="#222"/>`;
    for (let y = 0; y < 29; y++) for (let x = 0; x < 29; x++) {
      const inF = (x < 8 && y < 8) || (x > 20 && y < 8) || (x < 8 && y > 20);
      if (!inF && hash(seed + x + ',' + y) > 0.52) cells += `<rect x="${x}" y="${y}" width="1" height="1" fill="#222"/>`;
    }
    $('#qr-svg').innerHTML = cells + finder(0, 0) + finder(22, 0) + finder(0, 22);
  }
  pf.addEventListener('submit', e => {
    e.preventDefault();
    const btn = $('#confirm-btn'), now = availability(S.checkin, S.checkout);
    const gone = C.rooms.find(r => S.sel[r.id] > now[r.id]);
    if (gone) { const box = $('#pay-err'); box.querySelector('span').textContent = `${roomName(gone)}: ${I.t('bk.soldout')}`; box.hidden = false; return; }
    btn.disabled = true; btn.querySelector('span').textContent = I.t('bk.confirming');
    setTimeout(() => {
      const code = 'NWN' + Math.random().toString(36).slice(2, 8).toUpperCase();
      S.booking = { code, checkin: S.checkin, checkout: S.checkout, guests: S.guests, sel: Object.assign({}, S.sel), total: total(), guest: S.guest, pay: S.pay, createdAt: new Date().toISOString() };
      const all = saved(); all.push(S.booking); try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* storage blocked */ }
      btn.disabled = false; btn.querySelector('span').textContent = I.t('bk.confirm');
      renderDone(); go(4);
    }, 900);
  });

  /* done */
  function renderDone() {
    const b = S.booking; if (!b) return; const n = nightsOf(b.checkin, b.checkout);
    $('#done').innerHTML = `<div class="ic">${icon('check', 'icon-lg')}</div>
      <h2 class="heading-3">${I.t('bk.done.title')}</h2>
      <p class="body-3 muted" style="margin-top:var(--s-100)">${I.t('bk.done.d', { email: esc(b.guest.email) })}</p>
      <div class="code"><span class="caption-3 muted">${I.t('bk.done.code')}</span><b>${b.code}</b></div>
      <div class="lines"><ul class="sum-lines">
        <li class="body-6"><span class="muted">${I.t('search.in')}</span><span class="body-5">${fmtDate(b.checkin)}</span></li>
        <li class="body-6"><span class="muted">${I.t('search.out')}</span><span class="body-5">${fmtDate(b.checkout)}</span></li>
        ${C.rooms.filter(r => b.sel[r.id]).map(r => `<li class="body-6"><span>${b.sel[r.id]} × ${roomName(r)}</span><span class="body-5">${I.money(b.sel[r.id] * r.price * n)}</span></li>`).join('')}
      </ul><div class="sum-total"><span class="title-3">${I.t('bk.total')}</span><b>${I.money(b.total)}</b></div>
      <p class="caption-2 muted" style="margin-top:var(--s-100)">${b.pay === 'promptpay' ? I.t('bk.done.paid', { amt: I.money(b.total) }) : I.t('bk.done.payhostel', { amt: I.money(b.total) })}</p></div>
      <div class="row"><a class="btn btn-dark button-md" href="../index.html">${I.t('bk.done.home')}</a><a class="btn btn-ghost button-md" href="index.html">${I.t('bk.done.new')}</a></div>`;
  }

  /* footer contact from config */
  const fillCfg = () => document.querySelectorAll('[data-cfg]').forEach(el => { const v = C[el.dataset.cfg]; el.textContent = typeof v === 'object' ? I.L(v) : v; });
  document.querySelectorAll('[data-map]').forEach(a => { a.href = C.mapUrl; });

  /* language */
  document.addEventListener('langchange', () => {
    paintDates(); renderGrid(); renderCart(); renderDone(); fillCfg();
    if (dlg.open) openRoom(openId);
    if (chart.open) drawChart();
    document.querySelectorAll('.input .err').forEach(o => { if (o.dataset.key) o.innerHTML = icon('warning-circle') + I.t(o.dataset.key); });
    if (S.step === 3) $('#qr-amt').textContent = I.money(total());
  });

  I.apply(); fillCfg(); fillDates(); go(1); search(true);
})();
