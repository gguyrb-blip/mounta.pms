/* Home page: room picker, live availability calendar from Mounta PMS, booking panel. */
(function () {
  const C = window.NOWN, I = window.I18N;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const icon = (n) => `<svg class="icon" aria-hidden="true"><use href="assets/img/icons.svg#i-${n}"/></svg>`;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const nights = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  const today = iso(new Date());
  const locale = () => (I.lang === 'th' ? 'th-TH' : 'en-GB');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);   // room texts are typed by the hotel

  /* ---------- state ---------- */
  const S = {
    type: 0,
    start: mondayOf(today),       // first day shown in the calendar grid
    ci: null, co: null,
    guests: 1,
    ids: null,                    // room type code -> PMS id
    cache: {},                    // from -> { id: { date: {available, price} } }
    offline: false
  };
  function mondayOf(s) { const d = parse(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return iso(d); }
  const room = () => C.rooms[S.type];

  /* ---------- data from Mounta PMS (public API, CORS open) ---------- */
  async function loadIds() {
    if (S.ids || S.offline) return;
    try {
      const r = await fetch(`${C.apiBase}/availability?check_in=${today}&check_out=${addDays(today, 1)}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      S.ids = {}; S.tonight = {};
      (j.rooms || []).forEach((x) => { S.ids[x.code] = x.room_type_id; S.tonight[x.code] = x.available; });
    } catch (e) { S.offline = true; }
  }
  async function loadFrom(from) {
    if (S.offline || S.cache[from]) return;
    try {
      const r = await fetch(`${C.apiBase}/calendar?from=${from}&days=31`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      const map = {};
      (j.rooms || []).forEach((x) => { map[x.room_type_id] = {}; x.nights.forEach((n) => { map[x.room_type_id][n.night] = n; }); });
      S.cache[from] = map;
    } catch (e) { S.offline = true; }
  }
  function nightInfo(date) {
    if (!S.ids) return null;
    const id = S.ids[room().code];
    for (const k in S.cache) { const m = S.cache[k][id]; if (m && m[date]) return m[date]; }
    return null;
  }
  async function refresh() {
    await loadIds();
    const from = S.start < today ? today : S.start;
    await loadFrom(from);
    // The grid shows 35 days and a fetch covers 31: fetch the tail too when it is close.
    if (!S.offline && nights(from, addDays(S.start, 35)) > 31) await loadFrom(addDays(from, 31));
    renderTypes(); renderTonight(); renderCalendar(); renderBook();
  }

  /* ---------- room cards, details window, type picker ---------- */
  const per = (r) => (r.unitKind === 'bed' ? I.t('room.perbed') : I.t('room.night'));
  const sleeps = (r) => (r.maxGuests === 1 ? I.t('h.type.sleeps1') : I.t('h.type.sleeps', { n: r.maxGuests }));
  const pic = [];   // photo shown on each room card
  function renderCards() {
    $('#cards').innerHTML = C.rooms.map((r, i) => { pic[i] = pic[i] || 0; return `
      <article class="card">
        <div class="card-pic"><img src="${esc(r.gallery[pic[i]])}" alt="" loading="lazy" width="900" height="675">
          <button type="button" data-pic="${i}" data-dir="-1" aria-label="${I.t('h.prev')}">${icon('arrow-left')}</button><button type="button" data-pic="${i}" data-dir="1" aria-label="${I.t('h.next')}">${icon('arrow-right')}</button>
          <small>${pic[i] + 1} / ${r.gallery.length}</small></div>
        <div class="card-body">
          <p class="eyebrow">${I.t('h.card.' + r.unitKind)}</p>
          <h3>${esc(I.L(r.name))}</h3>
          <p>${esc(I.L(r.desc))}</p>
          <ul><li>${icon('users')}${sleeps(r)}</li>${I.L(r.bed) ? `<li>${icon('bed')}${esc(I.L(r.bed))}</li>` : ''}${I.L(r.bath) ? `<li>${icon('shower')}${esc(I.L(r.bath))}</li>` : ''}</ul>
          <div><p><b>${I.money(r.price)}</b> ${per(r)}</p><a class="btn btn-line" href="#availability" data-type="${i}">${I.t('h.card.book')}${icon('arrow-right')}</a></div>
        </div>
      </article>`; }).join('');
    const bed = C.rooms.findIndex((r) => r.unitKind === 'bed');
    $('#offer').hidden = bed < 0;
    if (bed >= 0) { $('#offer-name').textContent = I.L(C.rooms[bed].name); $('#offer-price').textContent = I.money(C.rooms[bed].price); $('#offer-go').dataset.type = bed; }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pic]');
    if (b) {
      const i = Number(b.dataset.pic), g = C.rooms[i].gallery, box = b.parentElement;
      pic[i] = (pic[i] + Number(b.dataset.dir) + g.length) % g.length;
      $('img', box).src = g[pic[i]]; $('small', box).textContent = `${pic[i] + 1} / ${g.length}`;
      return;
    }
    const z = e.target.closest('[data-zoom]'), box = $('#zoom');
    if (z) { $('img', box).src = `assets/img/${z.dataset.zoom}.jpg`; $('p', box).textContent = I.t(z.dataset.cap); box.showModal(); return; }
    if (e.target.closest('[data-close]') || e.target === box) box.close();
    const s = e.target.closest('[data-scroll]');
    if (s) { const el = $('#' + s.dataset.scroll); el.scrollBy({ left: Number(s.dataset.dir) * (el.firstElementChild.offsetWidth + 20), behavior: reduce ? 'auto' : 'smooth' }); }
  });
  function renderTypes() {
    $('#types').innerHTML = C.rooms.map((r, i) => {
      const n = S.tonight ? S.tonight[r.code] : null;
      return `<button type="button" role="radio" class="type" aria-checked="${i === S.type}" tabindex="${i === S.type ? 0 : -1}" data-type="${i}">
        ${icon(r.unitKind === 'bed' ? 'bed' : 'door-open')}<span><b>${esc(I.L(r.name))}</b><small>${n == null ? sleeps(r) : I.t('h.type.left', { n, t: r.units })}</small></span></button>`;
    }).join('');
  }
  /** Tonight's free beds and rooms on the hero photo. Not shown when live data is missing. */
  function renderTonight() {
    const el = $('#tonight'); el.hidden = !S.tonight; if (!S.tonight) return;
    const sum = (kind) => C.rooms.filter((r) => r.unitKind === kind).reduce((a, r) => a + Math.max(0, S.tonight[r.code] || 0), 0);
    const beds = sum('bed'), rooms = sum('room');
    $('#tonight-text').textContent = beds + rooms ? I.t('h.tonight.free', { beds, rooms }) : I.t('h.tonight.full');
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]'); if (!b) return;
    S.type = Number(b.dataset.type);
    S.guests = Math.min(S.guests, maxGuests());
    renderTypes(); renderCalendar(); renderBook();
  });
  $('#types') && $('#types').addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    S.type = (S.type + d + C.rooms.length) % C.rooms.length;
    renderTypes(); renderCalendar(); renderBook();
    const b = $(`[data-type="${S.type}"]`); b && b.focus();
  });

  /* ---------- calendar ---------- */
  function fewAt(r) { return r.unitKind === 'bed' ? 3 : 1; }
  function renderCalendar() {
    const grid = $('#cal-grid'); if (!grid) return;
    const r = room();
    const wk = new Intl.DateTimeFormat(locale(), { weekday: 'short' });
    $('#cal-week').innerHTML = [...Array(7)].map((_, i) => `<span>${wk.format(parse(addDays(S.start, i)))}</span>`).join('');
    const mf = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' });
    const a = mf.format(parse(S.start)), b = mf.format(parse(addDays(S.start, 34)));
    $('#cal-title').textContent = a === b ? a : `${a} – ${b}`;
    const df = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
    let html = '';
    for (let i = 0; i < 35; i++) {
      const d = addDays(S.start, i);
      const past = d < today;
      const n = nightInfo(d);
      const state = past ? 'past' : !n ? 'unknown' : n.available <= 0 ? 'full' : n.available <= fewAt(r) ? 'few' : 'open';
      const inRange = S.ci && S.co && d > S.ci && d < S.co;
      const edge = d === S.ci ? ' is-in' : d === S.co ? ' is-out' : '';
      const sub = past || !n ? '' : n.available <= 0 ? I.t('h.cal.none') : n.available <= fewAt(r) ? I.t('h.cal.left', { n: n.available }) : I.money(n.price);
      const label = `${df.format(parse(d))}${sub ? ', ' + sub : ''}`;
      html += `<button type="button" role="gridcell" class="day s-${state}${inRange ? ' in-range' : ''}${edge}" data-day="${d}" ${past ? 'disabled' : ''} aria-label="${label}" aria-pressed="${d === S.ci || d === S.co}">
        <span class="d-num">${parse(d).getDate()}</span><span class="d-sub">${sub}</span></button>`;
    }
    grid.innerHTML = html;
    $('[data-cal="-1"]').disabled = S.start <= mondayOf(today);
    const note = $('#cal-note');
    note.hidden = !S.offline; note.textContent = S.offline ? I.t('h.cal.offline') : '';
  }
  document.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-cal]');
    if (nav) { S.start = addDays(S.start, Number(nav.dataset.cal) * 28); if (S.start < mondayOf(today)) S.start = mondayOf(today); refresh(); return; }
    const day = e.target.closest('[data-day]'); if (!day || day.disabled) return;
    const d = day.dataset.day;
    if (!S.ci || S.co || d <= S.ci) { S.ci = d; S.co = null; }
    else if (nights(S.ci, d) > C.maxNights) { S.ci = d; S.co = null; }
    else S.co = d;
    renderCalendar(); renderBook();
    const again = $(`[data-day="${d}"]`); again && again.focus();
  });

  /* ---------- booking panel ---------- */
  function maxGuests() { const r = room(); return r.units * r.maxGuests; }
  function unitsFor(g) { const r = room(); return Math.ceil(g / r.maxGuests); }
  function renderBook() {
    const r = room();
    $('#b-type').textContent = I.L(r.name);
    $('#b-guests').textContent = S.guests;
    $$('[data-g]').forEach((b) => { b.disabled = (b.dataset.g === '-1' && S.guests <= 1) || (b.dataset.g === '1' && S.guests >= maxGuests()); });
    const df = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' });
    const dates = $('#b-dates');
    const go = $('#b-go');
    if (S.ci && S.co) {
      const n = nights(S.ci, S.co);
      dates.removeAttribute('data-i18n');
      dIn.value = S.ci; dOut.min = addDays(S.ci, 1); dOut.max = addDays(S.ci, C.maxNights); dOut.value = S.co;
      dates.textContent = `${df.format(parse(S.ci))} → ${df.format(parse(S.co))} · ${n === 1 ? I.t('h.book.night1') : I.t('h.book.nights', { n })}`;
      let sum = 0, full = false;
      for (let i = 0; i < n; i++) {
        const info = nightInfo(addDays(S.ci, i));
        sum += info ? Number(info.price) : r.price;
        if (info && info.available < unitsFor(S.guests)) full = true;
      }
      const u = unitsFor(S.guests);
      $('#b-total').innerHTML = `${I.money(sum * u)}<small>${I.t('h.book.units', { n: u, kind: I.t(r.unitKind === 'bed' ? 'h.book.bed' : 'h.book.room') })}</small>`;
      go.href = bookHref({ check_in: S.ci, check_out: S.co, guests: S.guests });
      go.classList.remove('is-idle');
      let warn = $('.book-warn');
      if (full && !warn) { warn = document.createElement('p'); warn.className = 'book-warn'; go.before(warn); }
      if (warn) { warn.hidden = !full; warn.textContent = full ? I.t('h.book.full') : ''; }
    } else {
      dates.dataset.i18n = S.ci ? 'h.book.pickout' : 'h.book.pick';
      dates.textContent = I.t(dates.dataset.i18n);
      $('#b-total').textContent = '-';
      go.href = bookHref({ guests: S.guests });
      go.classList.add('is-idle');
      const warn = $('.book-warn'); if (warn) warn.hidden = true;
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    S.guests = Math.max(1, Math.min(maxGuests(), S.guests + Number(b.dataset.g)));
    renderBook();
  });

  /* ---------- dates on the first screen: they fill the calendar below and open the booking page ---------- */
  const dIn = $('#d-in'), dOut = $('#d-out'), dGuests = $('#d-guests');
  function renderGuests() {
    const v = dGuests.value || '1';
    dGuests.innerHTML = [...Array(12)].map((_, i) => `<option value="${i + 1}">${I.t(i ? 'h.dates.n' : 'h.dates.1', { n: i + 1 })}</option>`).join('');
    dGuests.value = v;
  }
  dIn.min = today; dIn.value = today; dOut.min = dOut.value = addDays(today, 1);
  dOut.max = addDays(today, C.maxNights);
  $('#dates').addEventListener('change', (e) => {
    if (e.target === dGuests || !dIn.value) return;
    dOut.min = addDays(dIn.value, 1); dOut.max = addDays(dIn.value, C.maxNights);
    if (!dOut.value || dOut.value < dOut.min || dOut.value > dOut.max) dOut.value = dOut.min;
    if (dIn.value < today) return;
    S.ci = dIn.value; S.co = dOut.value; S.start = mondayOf(S.ci); refresh();
  });
  $('#dates').addEventListener('submit', (e) => {
    e.preventDefault();
    location.href = bookHref({ check_in: dIn.value, check_out: dOut.value, guests: dGuests.value });
  });

  /* ---------- links to the booking engine, in the visitor's language ---------- */
  function bookHref(q) {
    const u = new URL(C.bookingUrl);
    Object.entries(q || {}).forEach(([k, v]) => { if (v) u.searchParams.set(k, v); });
    u.searchParams.set('lang', I.lang);
    return u.toString();
  }

  /* ---------- nearby, contact, map, year ---------- */
  function renderNearby() {
    $('#near').innerHTML = ['eat', 'see'].flatMap((k) => C.nearby[k].map((p) => `<li><svg aria-hidden="true" preserveAspectRatio="xMidYMid slice"><use href="assets/img/spots.svg#s-${p.art}"/></svg><div><p class="eyebrow">${I.t('h.near.' + k)}</p><h3>${I.L(p)}</h3><p>${I.L(p.note)}</p></div></li>`)).join('');
  }
  const fillCfg = () => $$('[data-cfg]').forEach((el) => { const v = C[el.dataset.cfg]; el.textContent = typeof v === 'object' ? I.L(v) : v; });
  $$('[data-map]').forEach((a) => { a.href = C.mapUrl; });
  $$('[data-tel]').forEach((a) => { a.href = 'tel:+66' + C.phone.replace(/\D/g, '').replace(/^0/, ''); });
  $$('[data-mail]').forEach((a) => { a.href = 'mailto:' + C.email; });
  $$('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });

  /* ---------- header, mobile menu, reveals ---------- */
  const top = $('#top');
  const onScroll = () => top.classList.toggle('is-solid', window.scrollY > 8);
  onScroll(); window.addEventListener('scroll', onScroll, { passive: true });

  const root = document.documentElement, menuBtn = $('.menu-btn'), menu = $('.mobile-menu');
  const toggle = (open) => {
    root.classList.toggle('menu-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', I.t(open ? 'nav.close' : 'nav.menu'));
    menu.toggleAttribute('inert', !open);
    root.style.overflow = open ? 'hidden' : '';
  };
  menu.setAttribute('inert', '');
  menuBtn.addEventListener('click', () => toggle(!root.classList.contains('menu-open')));
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) toggle(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggle(false); });

  /* ---------- moving parts: photo change on the first screen, and a switch that stops everything ---------- */
  const slides = $$('#slides img'); let at = 0;
  const calm = $('#calm');
  const isCalm = () => reduce || root.classList.contains('calm');
  setInterval(() => { if (isCalm() || document.hidden) return; slides[at].classList.remove('on'); at = (at + 1) % slides.length; slides[at].classList.add('on'); }, 5000);
  calm.addEventListener('click', () => { const on = root.classList.toggle('calm'); calm.setAttribute('aria-pressed', String(on)); });

  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.1 });
  $$('.reveal').forEach((el) => (reduce ? el.classList.add('in') : io.observe(el)));

  const links = $$('.links a');
  const nio = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) links.forEach((a) => a.setAttribute('aria-current', String(a.getAttribute('href') === '#' + e.target.id)));
  }), { rootMargin: '-45% 0px -50% 0px' });
  links.forEach((a) => { const s = $(a.getAttribute('href')); if (s) nio.observe(s); });

  /* ---------- language ---------- */
  function renderText() {
    fillCfg(); renderNearby(); renderCards(); renderGuests(); renderTypes(); renderTonight(); renderCalendar(); renderBook();
    $$('[data-book-now]').forEach((a) => { a.href = bookHref(); });
  }
  document.addEventListener('langchange', renderText);
  I.apply(); renderText();
  // The list was not put into the page on the way here: ask Mounta now.
  if (!window.NOWN_LIVE) fetch(C.apiBase).then((r) => r.json()).then((j) => { if (C.useRooms(j.room_types)) { S.type = 0; pic.length = 0; I.apply(); renderText(); } }).catch(() => {});
  refresh();
})();
