(function () {
  const C = window.NOWN, I = window.I18N;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const icon = (n, cls) => `<svg class="icon ${cls || ''}" aria-hidden="true"><use href="assets/img/icons.svg#i-${n}"/></svg>`;
  const iso = d => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); };
  const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };

  /* Mobile menu: links arrive one by one, 60ms apart, capped at 400ms */
  const root = document.documentElement;
  const menuBtn = document.querySelector('.menu-btn');
  const menu = document.querySelector('.mobile-menu');
  if (menuBtn && menu) {
    menu.querySelectorAll('a').forEach((a, i) => { a.style.transitionDelay = Math.min(i * 60, 400) + 'ms'; });
    const toggle = open => {
      root.classList.toggle('menu-open', open);
      menuBtn.setAttribute('aria-expanded', String(open));
      menuBtn.dataset.i18nAria = open ? 'nav.close' : 'nav.menu';
      menuBtn.setAttribute('aria-label', I.t(menuBtn.dataset.i18nAria));
      menu.toggleAttribute('inert', !open);
      document.body.style.overflow = open ? 'hidden' : '';
    };
    menu.setAttribute('inert', '');
    menuBtn.addEventListener('click', () => toggle(!root.classList.contains('menu-open')));
    menu.addEventListener('click', e => { if (e.target.closest('a')) toggle(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') toggle(false); });
  }

  /* Room cards come from config.js so prices live in one place */
  const roomsEl = document.getElementById('room-list');
  function renderRooms() {
    if (!roomsEl) return;
    roomsEl.innerHTML = C.rooms.map(r => `
      <article class="room reveal in">
        <div class="room-media">
          <img src="assets/img/${r.image}" alt="${I.t('room.' + r.id)}" loading="lazy" width="900" height="675">
        </div>
        <div class="room-body">
          <h3 class="heading-6">${I.t('room.' + r.id)}</h3>
          <p class="body-6 muted">${I.t('room.' + r.id + '.desc')}</p>
          <ul class="room-meta caption-4">
            <li>${icon('bed')}${I.L(r.bed)}</li>
            <li>${icon(r.id === 'private' ? 'door-open' : 'shower')}${I.L(r.bath)}</li>
            <li>${icon('users')}${r.maxGuests === 1 ? I.t('room.upto1') : I.t('room.upto', { n: r.maxGuests })}</li>
            <li>${icon('lockers')}${I.L(r.size)}</li>
          </ul>
          <div class="room-foot">
            <div class="price">
              <span class="caption-5 muted">${I.t('room.from')}</span><br>
              <b>${I.money(r.price)}</b> <span class="caption-2 muted">${r.unitKind === 'bed' ? I.t('room.perbed') : I.t('room.night')}</span>
              ${r.priceConfirmed ? '' : `<br><span class="sample caption-4">${I.t('room.sample')}</span>`}
            </div>
            <a class="btn btn-dark button-sm" href="${bookHref()}" data-book>${I.t('room.book')}${icon('arrow-right')}</a>
          </div>
        </div>
      </article>`).join('');
  }

  /* Tagline reveal (skill B11): each word lights up as it crosses a trigger line */
  const tag = document.getElementById('tagline-text');
  let tagIO;
  function renderTagline() {
    if (!tag) return;
    const words = I.t('tag.text').split(' ');
    tag.innerHTML = words.map((w, i) => `<span class="w">${w}</span>`).join(' ');
    tag.setAttribute('aria-label', I.t('tag.text'));
    const spans = tag.querySelectorAll('.w');
    spans.forEach(s => s.setAttribute('aria-hidden', 'true'));
    if (reduce) { spans.forEach(s => s.classList.add('on')); return; }
    if (tagIO) tagIO.disconnect();
    tagIO = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('on'); tagIO.unobserve(e.target); }
    }), { rootMargin: '0px 0px -40% 0px' });
    spans.forEach(s => tagIO.observe(s));
  }

  /* Section reveals, once each */
  const revealIO = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); }
  }), { threshold: 0.12 });
  document.querySelectorAll('.reveal').forEach(el => reduce ? el.classList.add('in') : revealIO.observe(el));

  /* Current section in the nav */
  const links = [...document.querySelectorAll('.nav-links a[href^="#"]')];
  const navIO = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    links.forEach(a => a.setAttribute('aria-current', String(a.getAttribute('href') === '#' + e.target.id)));
  }), { rootMargin: '-45% 0px -50% 0px' });
  links.forEach(a => { const s = document.querySelector(a.getAttribute('href')); if (s) navIO.observe(s); });

  /* Search forms send the guest to the booking engine */
  document.querySelectorAll('form.search').forEach(f => {
    const ci = f.querySelector('[name=checkin]'), co = f.querySelector('[name=checkout]');
    const err = f.parentElement.querySelector('.form-error');
    const today = iso(new Date());
    ci.min = today; ci.value = ci.value || addDays(today, 1);
    co.min = addDays(ci.value, 1); co.value = co.value || addDays(ci.value, 1);
    ci.addEventListener('change', () => { co.min = addDays(ci.value, 1); if (co.value <= ci.value) co.value = addDays(ci.value, 1); });
    f.addEventListener('submit', e => {
      e.preventDefault();
      let msg = '';
      if (!ci.value || ci.value < today) msg = 'search.err.past';
      else if (!co.value || co.value <= ci.value) msg = 'search.err.dates';
      else if ((new Date(co.value) - new Date(ci.value)) / 864e5 > C.maxNights) msg = 'search.err.long';
      if (msg) { err.querySelector('span').dataset.i18n = msg; err.querySelector('span').textContent = I.t(msg); err.hidden = false; return; }
      err.hidden = true;
      location.href = bookHref({ check_in: ci.value, check_out: co.value, guests: f.querySelector('[name=guests]').value });
    });
  });

  /* Booking links go to the real booking engine (Mounta PMS), in the visitor's language */
  function bookHref(q) {
    const u = new URL(C.bookingUrl);
    Object.entries(q || {}).forEach(([k, v]) => { if (v) u.searchParams.set(k, v); });
    u.searchParams.set('lang', I.lang);
    return u.toString();
  }
  const fillBook = () => document.querySelectorAll('[data-book]').forEach(a => { a.href = bookHref(); });
  fillBook(); document.addEventListener('langchange', fillBook);

  /* Contact details from config */
  const fillCfg = () => document.querySelectorAll('[data-cfg]').forEach(el => { const v = C[el.dataset.cfg]; el.textContent = typeof v === 'object' ? I.L(v) : v; });
  fillCfg(); document.addEventListener('langchange', fillCfg);
  document.querySelectorAll('[data-map]').forEach(a => { a.href = C.mapUrl; });
  document.querySelectorAll('[data-year]').forEach(el => { el.textContent = new Date().getFullYear(); });

  function render() { I.apply(); renderRooms(); renderTagline(); }
  document.addEventListener('langchange', () => { renderRooms(); renderTagline(); });
  render();
})();
