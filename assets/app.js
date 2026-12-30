(function () {
  var C = window.LO2TA || {};
  var BASE = C.base || '/';
  var KEY = 'lo2ta_saved';

  // ---- saved list ----
  function saved() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
  }
  function save(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {}
    paintCount();
  }
  function paintCount() {
    var n = saved().length;
    document.querySelectorAll('[data-savedcount]').forEach(function (b) {
      b.textContent = n; b.hidden = n === 0;
    });
    document.querySelectorAll('[data-save]').forEach(function (b) {
      var on = saved().indexOf(b.getAttribute('data-save')) >= 0;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function wireSaved() {
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-save]');
      if (!b) return;
      e.preventDefault();
      var asin = b.getAttribute('data-save');
      var list = saved();
      var i = list.indexOf(asin);
      if (i >= 0) list.splice(i, 1); else list.push(asin);
      save(list);
      if (b.hasAttribute('data-cart') && i < 0) {
        b.style.transform = 'scale(.9)';
        setTimeout(function () { b.style.transform = ''; }, 160);
      }
    });
    paintCount();
  }

  // a card's button must describe where it actually goes: the 40 recovered founder
  // entries that open an Amazon search say so, the rest open the product page
  function amzLabel(href) {
    return href && href.indexOf('/s?k=') >= 0 ? 'شوف منتجات مشابهة على أمازون' : 'شوف السعر على أمازون';
  }
  function renderSaved() {
    var box = document.querySelector('[data-savedlist]');
    if (!box) return;
    var list = saved();
    var empty = document.querySelector('[data-savedempty]');
    if (empty) empty.hidden = list.length > 0;
    if (!list.length) return;
    fetch(BASE + 'data/catalog.json').then(function (r) { return r.json(); }).then(function (cat) {
      box.innerHTML = list.map(function (asin) {
        var p = cat.find(function (x) { return x.asin === asin; });
        if (!p) return '';
        return '<article class="pc" data-card="' + p.asin + '"><a class="top" href="' + p.url + '">' +
          (p.img ? '<img src="' + p.img + '" alt="" loading="lazy">' : '') + '</a>' +
          '<h3 class="nm">' + p.t + '</h3>' +
          '<div class="cfoot"><a class="amz" href="' + p.amz + '" target="_blank" rel="nofollow sponsored noopener">' + amzLabel(p.amz) + '</a>' +
          '<button class="cart" type="button" data-save="' + p.asin + '" aria-label="شيل من قائمتي">✕</button></div>' +
          '</article>';
      }).join('');
      paintCount();
    });
  }

  // ---- search ----
  var SYN = {
    'جزم': ['shoes'], 'جزمة': ['shoes'], 'حذاء': ['shoes'], 'احذية': ['shoes'], 'كوتشي': ['shoes'], 'سنيكرز': ['shoes'], 'شوز': ['shoes'],
    'ملابس حريمي': ['women'], 'حريمي': ['women'], 'نسائي': ['women'], 'نساء': ['women'],
    'ملابس رجالي': ['men'], 'رجالي': ['men'], 'رجال': ['men'],
    'ولادي': ['kids'], 'اطفال': ['kids'],
    'فستان': ['dresses'], 'فساتين': ['dresses'], 'درেস': ['dresses'],
    'شنطة': ['bags'], 'شنط': ['bags'], 'حقيبة': ['bags'], 'حقائب': ['bags'],
    'ساعة': ['watches'], 'ساعات': ['watches'],
    'تيشيرت': ['tees'], 'تيشيرتات': ['tees'], 'قميص': ['shirts'], 'قمصان': ['shirts'],
    'عطر': ['fragrance'], 'عطور': ['fragrance'], 'برفان': ['fragrance'], 'بارفان': ['fragrance'],
    'مكياج': ['makeup'], 'بشرة': ['skincare'], 'سكن كير': ['skincare']
  };
  function expand(q) {
    var out = [];
    Object.keys(SYN).forEach(function (k) { if (q.indexOf(norm(k)) >= 0 || norm(k).indexOf(q) >= 0) out = out.concat(SYN[k]); });
    return out;
  }
  function norm(s) {
    return (s || '').replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim().toLowerCase();
  }
  function renderSearch() {
    var box = document.querySelector('[data-results]');
    if (!box) return;
    var q = norm(new URLSearchParams(location.search).get('q'));
    var EN = location.pathname.indexOf('/en/') === 0 || document.documentElement.lang === 'en';
    var raw = (new URLSearchParams(location.search).get('q') || '').trim().toUpperCase();
    // A code is the number a post says out loud ("اطلب بكود ٥٩"). Typed into the search box it
    // has to land on the product - an empty results page loses the visitor the post sent.
    var typed = (new URLSearchParams(location.search).get('q') || '').trim()
      .replace(/[\u0660-\u0669]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x0660 + 48); })
      .replace(/[\u06F0-\u06F9]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x06F0 + 48); })
      .replace(/^0+(?=\d)/, '');
    if (/^\d{1,4}$/.test(typed)) {
      var qtc = document.querySelector('[data-qtext]');
      if (qtc) qtc.textContent = EN ? 'Looking up code ' + typed : 'بندوّر على كود ' + typed;
      fetch(BASE + 'data/codes.json').then(function (r) { return r.json(); }).then(function (m) {
        var asin = (m.byCode || {})[typed];
        if (asin) { location.replace((EN ? '/en/p/' : '/p/') + asin + '.html'); return; }
        var bx = document.querySelector('[data-results]');
        var nr = document.querySelector('[data-noresults]');
        if (bx) bx.innerHTML = '';
        if (nr) {
          nr.hidden = false;
          var b = nr.querySelector('b');
          if (b) b.textContent = EN ? 'This code does not exist' : 'الكود ده مش موجود';
          var p2 = nr.querySelector('p');
          if (p2) p2.innerHTML = (EN ? 'Check the number, or ' : 'اتأكد من الرقم، أو ') +
            '<a href="' + (EN ? '/en/products.html' : '/products.html') + '">' +
            (EN ? 'browse every product' : 'شوف كل المنتجات') + '</a>';
        }
      });
      return;
    }
    if (/^[A-Z0-9]{10}$/.test(raw) && /[0-9]/.test(raw) && /[A-Z]/.test(raw)) {
      location.replace((EN ? '/en/p/' : '/p/') + raw + '.html');
      return;
    }
    var qt = document.querySelector('[data-qtext]');
    if (qt) qt.textContent = q
      ? (EN ? 'Search results for: ' + q : 'بحث عن: ' + q)
      : (EN ? 'Type a word in the search box.' : 'اكتب كلمة في خانة البحث.');
    if (!q) return;
    box.innerHTML = '<div class="skel skelcard"></div><div class="skel skelcard"></div><div class="skel skelcard"></div><div class="skel skelcard"></div>';
    fetch(BASE + 'data/catalog.json').then(function (r) { return r.json(); }).then(function (cat) {
      var keys = expand(q);
      var hits = cat.filter(function (p) {
        var hay = norm(p.t) + ' ' + norm(p.dept) + ' ' + norm(p.type) + ' ' + norm(p.tags || '');
        if (hay.indexOf(q) >= 0) return true;
        return keys.some(function (k) { return norm(p.type) === k || norm(p.dept) === k || hay.indexOf(k) >= 0; });
      });
      var nores = document.querySelector('[data-noresults]');
      if (nores) nores.hidden = hits.length > 0;
      box.innerHTML = hits.map(function (p) {
        var href = EN ? '/en' + p.url : p.url;
        var name = EN ? (p.te || p.t) : p.t;
        return '<article class="pc" data-card="' + p.asin + '"><a class="top" href="' + href + '">' +
          (p.img ? '<img class="pimg" src="' + p.img + '" alt="" width="600" height="600" loading="lazy" decoding="async">' : '') + '</a>' +
          '<a href="' + href + '"><h3 class="nm">' + name + '</h3></a>' +
          '<div class="cfoot"><a class="amz" href="' + p.amz + '" target="_blank" rel="nofollow sponsored noopener">' + (EN ? 'View on Amazon' : amzLabel(p.amz)) + '</a></div></article>';
      }).join('');
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    wireSaved();
    renderSaved();
    renderSearch();
  });
})();


/* product marquee: pause while a finger or pointer is on it */
(function () {
  var strip = document.querySelector('[data-mq]');
  if (!strip) return;
  var t;
  var pause = function () { clearTimeout(t); strip.classList.add('is-paused'); };
  var resume = function () { clearTimeout(t); t = setTimeout(function () { strip.classList.remove('is-paused'); }, 3500); };
  strip.addEventListener('pointerdown', pause);
  strip.addEventListener('pointerup', resume);
  strip.addEventListener('pointercancel', resume);
  strip.addEventListener('pointerleave', function () { if (strip.classList.contains('is-paused')) resume(); });
  strip.addEventListener('focusin', pause);
  strip.addEventListener('focusout', resume);
})();

/* hero spotlight carousel: quiet arrows + dots inside the hero */
(function(){
  var m=document.querySelector('.montage'); if(!m) return;
  var cuts=[].slice.call(m.querySelectorAll('.cut')); if(cuts.length<2) return;
  var dots=[].slice.call(document.querySelectorAll('[data-hdots] i'));
  var i=0, timer=null;
  function paint(){ cuts.forEach(function(c,n){ c.classList.toggle('on', n===i); });
    dots.forEach(function(d,n){ d.classList.toggle('on', n===i); }); }
  function go(step){ i=(i+step+cuts.length)%cuts.length; paint(); }
  function start(){ stop(); timer=setInterval(function(){ go(1); },4200); }
  function stop(){ if(timer){ clearInterval(timer); timer=null; } }
  var p=document.querySelector('[data-hprev]'), n2=document.querySelector('[data-hnext]');
  if(p) p.addEventListener('click',function(){ go(-1); start(); });
  if(n2) n2.addEventListener('click',function(){ go(1); start(); });
  m.addEventListener('mouseenter',stop); m.addEventListener('mouseleave',start);
  paint(); start();
})();

/* ===================== v7: motion, mega menu, rail, gallery, lang ========= */
(function () {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* reveal on scroll */
  const rev = [...document.querySelectorAll('[data-reveal], .sect, .lookrail .lr-copy, .pdp .box')];
  if ('IntersectionObserver' in window && !reduce) {
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -10% 0px' });
    rev.forEach((el) => { el.setAttribute('data-reveal', ''); io.observe(el); });
    /* v31: the reveal is decoration, never a gate — anything on screen shows itself */
    let guard = 0;
    const sweep = () => {
      const vh = window.innerHeight || 800;
      rev.forEach((el) => {
        if (el.classList.contains('in')) return;
        const r = el.getBoundingClientRect();
        if (r.top < vh + 120 && r.bottom > -120) el.classList.add('in');
      });
    };
    const tick = () => { sweep(); if (++guard < 40) setTimeout(tick, 400); };
    tick();
    window.addEventListener('scroll', () => { if (!guard || guard < 40) sweep(); }, { passive: true });
  }

  /* mega menu */
  const megaBtn = document.querySelector('[data-mega]');
  const mega = document.getElementById('megamenu');
  if (megaBtn && mega) {
    const set = (open) => {
      mega.hidden = !open;
      megaBtn.setAttribute('aria-expanded', String(open));
      document.body.classList.toggle('mega-open', open);
    };
    megaBtn.addEventListener('click', () => set(mega.hidden));
    document.addEventListener('click', (e) => {
      if (!mega.hidden && !mega.contains(e.target) && !megaBtn.contains(e.target)) set(false);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
  }

  /* on-model rail: crossfade + parallax */
  const stage = document.querySelector('.lr-stage');
  if (stage) {
    const shots = [...stage.querySelectorAll('.lr-shot')];
    const dots = [...document.querySelectorAll('[data-rdots] i')];
    let i = 0, timer = null;
    const show = (n) => {
      i = n % shots.length;
      shots.forEach((s, k) => s.classList.toggle('on', k === i));
      dots.forEach((d, k) => d.classList.toggle('on', k === i));
    };
    const start = () => { stop(); if (!reduce && shots.length > 1) timer = setInterval(() => show(i + 1), 3800); };
    const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
    if (shots.length > 1) {
      start();
      stage.addEventListener('mouseenter', stop);
      stage.addEventListener('mouseleave', start);
      stage.addEventListener('focusin', stop);
      dots.forEach((d, k) => d.addEventListener('click', () => { show(k); start(); }));
    }
  }
  const par = [...document.querySelectorAll('[data-parallax]')];
  if (par.length && !reduce) {
    let raf = 0;
    const run = () => {
      raf = 0;
      const vh = window.innerHeight;
      par.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.bottom < -80 || r.top > vh + 80) return;
        const p = (r.top + r.height / 2 - vh / 2) / vh;
        el.style.transform = 'translate3d(0,' + (-p * parseFloat(el.dataset.parallax) * 100).toFixed(1) + 'px,0)';
      });
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(run); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    run();
  }

  /* product gallery: hover zoom, tap zoom, thumbnails */
  const gal = document.querySelector('[data-gal]');
  if (gal) {
    const main = gal.querySelector('[data-gmain]');
    const img = gal.querySelector('.gimg');
    const zbtn = gal.querySelector('[data-zoomb]');
    const hoverable = window.matchMedia('(hover:hover)').matches;
    const setZoom = (on) => {
      main.classList.toggle('zoom', on);
      if (zbtn) zbtn.setAttribute('aria-pressed', String(on));
    };
    if (main) {
      main.addEventListener('mousemove', (e) => {
        if (main.classList.contains('zoom')) return;
        const r = main.getBoundingClientRect();
        img.style.transformOrigin = ((e.clientX - r.left) / r.width * 100).toFixed(1) + '% ' +
          ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%';
      });
      main.addEventListener('mouseenter', () => { if (hoverable) setZoom(true); });
      main.addEventListener('mouseleave', () => { if (hoverable) setZoom(false); });
      main.addEventListener('click', () => setZoom(!main.classList.contains('zoom')));
    }
    if (zbtn) zbtn.addEventListener('click', (e) => { e.stopPropagation(); setZoom(!main.classList.contains('zoom')); });
    gal.querySelectorAll('[data-gth]').forEach((b) => b.addEventListener('click', () => {
      const src = b.querySelector('img').src;
      if (img && src) img.src = src;
      gal.querySelectorAll('.gth').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    }));
  }

  /* the language switch is now a real link between / and /en/, so this only remembers the choice */
  try { localStorage.setItem('lo2ta-lang', document.documentElement.lang === 'en' ? 'en' : 'ar'); } catch (e) {}
})();

/* ===================== v8: pointer parallax + card tilt ================== */
(function () {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hover = window.matchMedia('(hover:hover) and (pointer:fine)').matches;
  const mont = document.querySelector('[data-montage]');
  if (mont && !reduce && hover) {
    const layers = [...mont.querySelectorAll('[data-depth]')];
    let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
    const tick = () => {
      cx += (tx - cx) * 0.12; cy += (ty - cy) * 0.12;
      layers.forEach((el) => {
        const d = parseFloat(el.dataset.depth) || 1;
        el.style.transform = 'translate3d(' + (cx * d * 10).toFixed(2) + 'px,' + (cy * d * 8).toFixed(2) + 'px,0)';
      });
      if (Math.abs(tx - cx) > 0.001 || Math.abs(ty - cy) > 0.001) raf = requestAnimationFrame(tick);
      else raf = 0;
    };
    const hero = mont.closest('.hero') || mont;
    hero.addEventListener('pointermove', (e) => {
      const r = hero.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
      if (!raf) raf = requestAnimationFrame(tick);
    }, { passive: true });
    hero.addEventListener('pointerleave', () => { tx = 0; ty = 0; if (!raf) raf = requestAnimationFrame(tick); });
  }
  if (!reduce && hover) {
    document.querySelectorAll('.pc').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        card.classList.add('tilt');
        card.style.transform = 'perspective(900px) rotateY(' + (px * 3.2).toFixed(2) + 'deg) rotateX(' + (-py * 3.2).toFixed(2) + 'deg) translateY(-6px)';
      });
      card.addEventListener('pointerleave', () => {
        card.classList.remove('tilt');
        card.style.transform = '';
      });
    });
  }
})();

/* category filter row: one grid, types narrow it, ?type= picks one on arrival */
(function () {
  const grid = document.querySelector('[data-catgrid]');
  const bar = document.querySelector('[data-chips]');
  if (!grid || !bar) return;
  const cards = [].slice.call(grid.querySelectorAll('.pc'));
  const chips = [].slice.call(bar.querySelectorAll('.chip'));
  function apply(f) {
    cards.forEach(function (c) {
      c.classList.toggle('hid', f !== 'all' && c.getAttribute('data-type') !== f);
    });
    chips.forEach(function (c) {
      const on = c.getAttribute('data-f') === f;
      c.classList.toggle('on', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  chips.forEach(function (c) {
    c.addEventListener('click', function () { apply(c.getAttribute('data-f')); });
  });
  const q = new URLSearchParams(location.search).get('type');
  if (q && chips.some(function (c) { return c.getAttribute('data-f') === q; })) apply(q);
  // sorting: newest first (sheet order) or alphabetical, both client-side
  var sbar = document.querySelector('[data-sortbar]');
  if (sbar && grid) {
    var sortCards = Array.prototype.slice.call(grid.querySelectorAll('.pc'));
    var applySort = function (mode) {
      var sorted = sortCards.slice().sort(function (a, b) {
        if (mode === 'az') return (a.getAttribute('data-name') || '').localeCompare(b.getAttribute('data-name') || '', 'ar');
        return Number(b.getAttribute('data-order') || 0) - Number(a.getAttribute('data-order') || 0);
      });
      sorted.forEach(function (el) { grid.appendChild(el); });
      Array.prototype.forEach.call(sbar.querySelectorAll('[data-sort]'), function (b) {
        var on = b.getAttribute('data-sort') === mode;
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      try { var u2 = new URL(location.href); u2.searchParams.set('sort', mode); history.replaceState(null, '', u2); } catch (e) {}
    };
    Array.prototype.forEach.call(sbar.querySelectorAll('[data-sort]'), function (b) {
      b.addEventListener('click', function () { applySort(b.getAttribute('data-sort')); });
    });
    var sm = new URLSearchParams(location.search).get('sort');
    if (sm === 'az') applySort('az');
  }
})();

/* back to top on long category pages */
(function () {
  var b = document.querySelector('[data-totop]');
  if (!b) return;
  var on = false;
  window.addEventListener('scroll', function () {
    var s = window.scrollY > 600;
    if (s !== on) { on = s; b.classList.toggle('on', s); }
  }, { passive: true });
  b.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
})();

/* hero ring: hold it still while a finger is down so a tap lands on the panel you aimed at */
(function () {
  var m = document.querySelector('[data-montage]');
  var ring = m && m.querySelector('[data-ring]');
  if (!ring) return;
  var t;
  function hold() {
    ring.classList.add('is-held');
    clearTimeout(t);
    t = setTimeout(function () { ring.classList.remove('is-held'); }, 4000);
  }
  m.addEventListener('pointerdown', hold, { passive: true });
  m.addEventListener('touchstart', hold, { passive: true });
})();

/* share: native share sheet where the browser has one, copy-link everywhere else */
(function () {
  var rows = [].slice.call(document.querySelectorAll('[data-share]'));
  if (!rows.length) return;
  function flash(btn, txt) {
    var old = btn.textContent;
    btn.textContent = txt;
    btn.setAttribute('data-done', '1');
    setTimeout(function () { btn.textContent = old; btn.removeAttribute('data-done'); }, 1900);
  }
  function copy(url, btn) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { flash(btn, 'اتنسخ ✓'); },
        function () { flash(btn, url); });
    } else {
      var t = document.createElement('textarea');
      t.value = url; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); flash(btn, 'اتنسخ ✓'); } catch (e) { flash(btn, url); }
      document.body.removeChild(t);
    }
  }
  rows.forEach(function (row) {
    var sb = row.querySelector('[data-sharebtn]');
    var cb = row.querySelector('[data-copybtn]');
    if (sb) sb.addEventListener('click', function () {
      var url = sb.getAttribute('data-share-url');
      var title = sb.getAttribute('data-share-title') || document.title;
      if (navigator.share) {
        navigator.share({ title: title, url: url }).catch(function () { copy(url, sb); });
      } else { copy(url, sb); }
    });
    if (cb) cb.addEventListener('click', function () { copy(cb.getAttribute('data-share-url'), cb); });
  });
})();

/* ===================== v30: the ring always turns, and it takes a throw =====
   The old version stopped the ring from a class toggled by an IntersectionObserver.
   On a phone that class could stick (address bar moving, tab coming back from the
   background) and the ring stayed frozen for good. The ring now decides every
   quarter second from its own position on the page, so nothing can leave it stuck. */
(function () {
  var m = document.querySelector('[data-montage]');
  var ring = m && m.querySelector('[data-ring]');
  if (!ring) return;
  var n = parseInt(getComputedStyle(ring).getPropertyValue('--n'), 10) || 10;
  var narrow = window.matchMedia('(max-width:900px)').matches;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var speed = 360 / (narrow ? n * 9 : n * 5.6);
  if (reduce) speed = speed * 0.45;
  var K = 0.55;
  var ang = 0, vel = 0, dragging = false, startX = 0, startAng = 0, lastX = 0, lastT = 0;
  var moved = 0, suppress = false, hovering = false, resumeAt = 0, prev = 0, tick = 0, onscreen = true;
  ring.style.animation = 'none';
  ring.style.transform = 'rotateY(0deg)';
  function paint() { ring.style.transform = 'rotateY(' + ang.toFixed(2) + 'deg)'; }
  function frame(t) {
    var dt = Math.min(80, t - (prev || t)) / 1000; prev = t;
    if (++tick % 15 === 0) {
      var r = m.getBoundingClientRect();
      onscreen = r.bottom > -180 && r.top < (window.innerHeight || 800) + 180;
    }
    var live = !document.hidden && onscreen;
    if (live && !dragging) {
      if (Math.abs(vel) > 3) {
        ang += vel * dt;
        vel *= Math.pow(0.05, dt);
        if (Math.abs(vel) <= 3) vel = 0;
      } else if (!hovering && Date.now() > resumeAt) {
        ang -= speed * dt;
      }
      paint();
    }
    requestAnimationFrame(frame);
  }
  m.addEventListener('pointerdown', function (e) {
    // Same rule as the drift rows (owner report, 26 Dec 2026): a mouse click is a click,
    // not a drag. Capturing the pointer on mousedown hands the click to the container,
    // so the link inside never opens. Drag stays for touch; the mouse keeps hover, arrows
    // and scroll.
    if (e.pointerType === 'mouse') return;
    if (e.button != null && e.button !== 0) return;
    dragging = true; moved = 0; vel = 0;
    startX = lastX = e.clientX; startAng = ang; lastT = performance.now();
    ring.classList.add('is-dragging');
    try { m.setPointerCapture(e.pointerId); } catch (err) {}
  }, { passive: true });
  m.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    var now = performance.now(), dt = (now - lastT) / 1000, dx = e.clientX - lastX;
    moved = Math.max(moved, Math.abs(e.clientX - startX));
    ang = startAng + (e.clientX - startX) * K;
    if (dt > 0.004) vel = (dx * K) / dt;
    lastX = e.clientX; lastT = now;
    paint();
  }, { passive: true });
  function release() {
    if (!dragging) return;
    dragging = false;
    ring.classList.remove('is-dragging');
    if (moved > 8) { suppress = true; setTimeout(function () { suppress = false; }, 60); }
    if (Math.abs(vel) > 420) vel = vel > 0 ? 420 : -420;
    resumeAt = Date.now() + 900;
  }
  m.addEventListener('pointerup', release, { passive: true });
  m.addEventListener('pointercancel', release, { passive: true });
  m.addEventListener('pointerleave', function () { if (dragging) release(); }, { passive: true });
  m.addEventListener('click', function (e) {
    if (!suppress) return;
    e.preventDefault(); e.stopPropagation(); suppress = false;
  }, true);
  if (window.matchMedia('(hover:hover)').matches) {
    m.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') hovering = true; });
    m.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hovering = false; });
  }
  m.style.touchAction = 'pan-y';
  m.style.cursor = 'grab';
  requestAnimationFrame(frame);
})();

/* v30: the strip under the ring — a drifting row of pieces you can grab, throw and pull back */
(function () {
  var rail = document.querySelector('[data-rail]');
  if (!rail) return;
  var track = rail.querySelector('.rr-track');
  if (!track) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SPEED = reduce ? 0 : 24;
  var x = 0, half = 0, vel = 0, dragging = false, lastX = 0, lastT = 0;
  var downX = 0, moved = 0, suppress = false, resumeAt = 0, prev = 0, tick = 0, onscreen = true;
  function measure() {
    var items = track.children, n = Math.floor(items.length / 3), w = 0;
    if (n && items[n]) w = Math.abs(items[n].offsetLeft - items[0].offsetLeft);
    if (!(w > 1)) w = (track.scrollWidth || 0) / 3;
    half = w > 1 ? w : 0;   // a zero or negative half would make the wrap loop forever
  }
  function paint() { track.style.transform = 'translate3d(' + x.toFixed(1) + 'px,0,0)'; }
  function wrap() {
    if (!(half > 1)) { if (x < 0) x = 0; return; }
    if (x <= -half) x = -((-x) % half);
    if (x > 0) x = -(half - (x % half));
  }
  function frame(t) {
    var dt = Math.min(80, t - (prev || t)) / 1000; prev = t;
    if (++tick % 20 === 0) {
      var r = rail.getBoundingClientRect();
      onscreen = r.bottom > -200 && r.top < (window.innerHeight || 800) + 200;
    }
    if (!document.hidden && onscreen && !dragging) {
      if (Math.abs(vel) > 10) {
        x += vel * dt;
        vel *= Math.pow(0.02, dt);
        if (Math.abs(vel) <= 10) vel = 0;
      } else if (Date.now() > resumeAt) {
        x -= SPEED * dt;
      }
      wrap(); paint();
    }
    requestAnimationFrame(frame);
  }
  rail.addEventListener('pointerdown', function (e) {
    // Same rule as the drift rows (owner report, 26 Dec 2026): a mouse click is a click,
    // not a drag. Capturing the pointer on mousedown hands the click to the container,
    // so the link inside never opens. Drag stays for touch; the mouse keeps hover, arrows
    // and scroll.
    if (e.pointerType === 'mouse') return;
    if (e.button != null && e.button !== 0) return;
    dragging = true; moved = 0; vel = 0;
    downX = lastX = e.clientX; lastT = performance.now();
    rail.classList.add('is-dragging');
    try { rail.setPointerCapture(e.pointerId); } catch (err) {}
  }, { passive: true });
  rail.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    var now = performance.now(), dt = (now - lastT) / 1000, dx = e.clientX - lastX;
    moved = Math.max(moved, Math.abs(e.clientX - downX));
    x += dx;
    if (dt > 0.004) vel = dx / dt;
    lastX = e.clientX; lastT = now;
    wrap(); paint();
  }, { passive: true });
  function release() {
    if (!dragging) return;
    dragging = false;
    rail.classList.remove('is-dragging');
    if (moved > 8) { suppress = true; setTimeout(function () { suppress = false; }, 80); }
    if (Math.abs(vel) > 1400) vel = vel > 0 ? 1400 : -1400;
    resumeAt = Date.now() + 1100;
  }
  rail.addEventListener('pointerup', release, { passive: true });
  rail.addEventListener('pointercancel', release, { passive: true });
  rail.addEventListener('pointerleave', function () { if (dragging) release(); }, { passive: true });
  rail.addEventListener('click', function (e) {
    if (!suppress) return;
    e.preventDefault(); e.stopPropagation(); suppress = false;
  }, true);
  rail.style.touchAction = 'pan-y';
  rail.style.cursor = 'grab';
  measure();
  window.addEventListener('resize', measure);
  window.addEventListener('load', measure);
  requestAnimationFrame(frame);
})();

/* v30: the marquee only runs while it is on screen (same self-correcting check as the ring) */
(function () {
  var track = document.querySelector('[data-mq] .mq-track');
  if (!track) return;
  var onscreen = true, prev = 0, tick = 0;
  function frame(t) {
    if (++tick % 20 === 0) {
      var r = track.getBoundingClientRect();
      var now = r.bottom > -160 && r.top < (window.innerHeight || 800) + 160;
      if (now !== onscreen) { onscreen = now; track.classList.toggle('is-off', !onscreen || document.hidden); }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', function () {
    track.classList.toggle('is-off', document.hidden || !onscreen);
  });
})();

/* v57: the gold sweep runs while a product image frame is on screen: catalogue
   cards, the home pick row, the gallery and its thumbs. The row filler clones
   cards after this runs, so it can hand the copies over to be watched too. */
window.__sweepWatch = function (more) {
  var els = more ? [].slice.call(more)
    : [].slice.call(document.querySelectorAll('.pc, .dpick, .gmain, .gth, .tile, .mqcard'));
  if (!els.length) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!('IntersectionObserver' in window)) {
    for (var k = 0; k < els.length; k++) els[k].classList.add('is-live');
    return;
  }
  if (!window.__sweepIO) {
    window.__sweepIO = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        entries[i].target.classList.toggle('is-live', entries[i].isIntersecting);
      }
    }, { rootMargin: '120px' });
  }
  for (var i = 0; i < els.length; i++) window.__sweepIO.observe(els[i]);
};
window.__sweepWatch();

/* v57: the two home rows drift at one shared speed, looping over exactly one
   measured copy so the wrap is seamless. A touch holds the row still, a drag
   moves it either way, and it starts again on its own a few seconds after he
   lets go, from the point he left it at. Each row also carries a pause control
   that holds it for as long as he wants. */
(function () {
  var rows = [].slice.call(document.querySelectorAll('[data-drift]'));
  if (!rows.length) return;
  var SPEED = 48;       /* px per second, the same on both rows */
  var RESUME_MS = 3500; /* how long a held row waits after a touch */
  var TAP_SLOP = 6;     /* px of movement that turns a touch into a drag */

  function fill(row) {
    var track = row.querySelector('.dtrack');
    if (!track) return;
    var kids = [].slice.call(track.children);
    if (kids.length < 2) return;
    var half = +row.getAttribute('data-copy') || Math.round(kids.length / 2);
    row.setAttribute('data-copy', half);
    var originals = kids.slice(0, half);
    for (var i = track.children.length - 1; i >= half; i--) track.removeChild(track.children[i]);

    function addCopy() {
      for (var j = 0; j < originals.length; j++) {
        var c = originals[j].cloneNode(true);
        c.setAttribute('aria-hidden', 'true');
        var link = c.tagName === 'A' ? c : c.querySelector('a');
        if (link) link.setAttribute('tabindex', '-1');
        track.appendChild(c);
        if (window.__sweepWatch) window.__sweepWatch([c]);
      }
    }

    var shift = 0;
    for (var guard = 0; guard < 16; guard++) {
      if (!track.children[half]) addCopy();
      shift = track.children[half].offsetLeft - track.children[0].offsetLeft;
      if (shift <= 0) return;
      if (track.scrollWidth - shift >= window.innerWidth + 40) break;
      addCopy();
    }
    track.style.setProperty('--shift', shift + 'px');
    track.style.setProperty('--dur', (shift / SPEED).toFixed(2) + 's');
  }

  function wrap(x, shift) {
    if (!shift) return 0;
    var v = x % shift;
    if (v > 0) v -= shift;
    return v;
  }

  function xOf(track) {
    var t = getComputedStyle(track).transform;
    if (!t || t === 'none') return 0;
    return new DOMMatrixReadOnly(t).m41;
  }

  function phaseOf(x, shift, rev) {
    if (!shift) return 0;
    var f = rev ? (x + shift) / shift : -x / shift;
    return Math.min(1, Math.max(0, f));
  }

  function wire(row) {
    var track = row.querySelector('.dtrack');
    if (!track) return;
    var rev = row.classList.contains('rev');
    var btn = document.querySelector('[data-dplay="' + row.getAttribute('data-drift') + '"]');
    var holding = false, dragging = false, startX = 0, startTx = 0, timer = null, stopped = false;

    function shift() { return parseFloat(track.style.getPropertyValue('--shift')) || 0; }
    function dur() { return parseFloat(track.style.getPropertyValue('--dur')) || 1; }

    function hold() {
      clearTimeout(timer);
      var x = wrap(xOf(track), shift());
      track.style.animation = 'none';
      track.style.transform = 'translate3d(' + x + 'px,0,0)';
      startTx = x;
      row.classList.add('is-held');
    }

    function run(wait) {
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (holding || stopped) return;
        var sh = shift();
        var x = wrap(xOf(track), sh);
        var f = phaseOf(x, sh, rev);
        track.style.transform = '';
        track.style.animation = '';
        track.style.animationDelay = (-f * dur()).toFixed(3) + 's';
        track.style.animationPlayState = 'running';
        row.classList.remove('is-held');
      }, wait);
    }

    function release() {
      if (!holding) return;
      holding = false;
      row.classList.remove('is-held');
      if (dragging) {
        dragging = false;
        var kill = function (ev) { ev.preventDefault(); ev.stopPropagation(); };
        row.addEventListener('click', kill, true);
        setTimeout(function () { row.removeEventListener('click', kill, true); }, 400);
      }
      if (!stopped) run(RESUME_MS);
    }

    row.addEventListener('pointerdown', function (e) {
      // Owner bug report, 26 Dec 2026: on a desktop mouse this row captured the pointer and
      // the release killed the click for 400ms, so «عرض المنتج» never opened a product page.
      // A mouse click is a click, not a drag: the drag path is for touch only, and the pause
      // button is what stops the row for a mouse user.
      if (e.pointerType === 'mouse') return;
      if (e.button && e.button !== 0) return;
      holding = true;
      dragging = false;
      startX = e.clientX;
      hold();
      if (row.setPointerCapture) { try { row.setPointerCapture(e.pointerId); } catch (err) {} }
    });
    row.addEventListener('pointermove', function (e) {
      if (!holding) return;
      var dx = e.clientX - startX;
      if (!dragging && Math.abs(dx) > TAP_SLOP) dragging = true;
      if (!dragging) return;
      if (e.cancelable) e.preventDefault();
      track.style.transform = 'translate3d(' + wrap(startTx + dx, shift()) + 'px,0,0)';
    });
    row.addEventListener('pointerup', release);
    row.addEventListener('pointercancel', release);
    row.addEventListener('pointerleave', function () { if (holding && !dragging) release(); });

    if (btn) {
      btn.addEventListener('click', function () {
        stopped = !stopped;
        btn.setAttribute('aria-pressed', stopped ? 'true' : 'false');
        btn.innerHTML = stopped ? btn.getAttribute('data-play') : btn.getAttribute('data-pause');
        if (stopped) { hold(); row.classList.add('is-stopped'); }
        else { row.classList.remove('is-stopped'); run(0); }
      });
      btn.setAttribute('data-pause', btn.innerHTML);
      btn.setAttribute('data-play', '<svg class="ic" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1.4v9.2a.6.6 0 0 0 .92.5l7.1-4.6a.6.6 0 0 0 0-1L2.92.9A.6.6 0 0 0 2 1.4Z" fill="currentColor"/></svg>');
    }
  }

  rows.forEach(fill);
  rows.forEach(wire);
  var t;
  window.addEventListener('resize', function () {
    clearTimeout(t);
    t = setTimeout(function () {
      rows.forEach(function (row) {
        var track = row.querySelector('.dtrack');
        if (track) { track.style.animation = ''; track.style.transform = ''; track.style.animationDelay = ''; }
        fill(row);
      });
    }, 200);
  });

  if (!('IntersectionObserver' in window)) return;
  var io = new IntersectionObserver(function (es) {
    for (var i = 0; i < es.length; i++) {
      es[i].target.classList.toggle('is-off', !es[i].isIntersecting);
    }
  }, { rootMargin: '160px' });
  rows.forEach(function (row) { io.observe(row); });
})();

/* ring cards: a card fades once it has turned past the front of the ring, so a nearly
   edge-on card never shows up as a dark sliver. 65deg keeps two or three cards in view at
   every moment of the turn; a tighter angle left some frames with a single card. */
(function(){
  var ring = document.querySelector('.ring');
  if (!ring || typeof DOMMatrixReadOnly === 'undefined') return;
  var panels = [].slice.call(ring.querySelectorAll('.panel'));
  if (!panels.length) return;
  var step = 360 / panels.length, last = 0;
  function angleOf(el){
    var t = getComputedStyle(el).transform;
    if (!t || t === 'none') return 0;
    var m = new DOMMatrixReadOnly(t);
    return Math.atan2(-m.m13, m.m11) * 180 / Math.PI;
  }
  function tick(ts){
    if (ts - last > 120){
      last = ts;
      var base = angleOf(ring);
      for (var i = 0; i < panels.length; i++){
        var a = (base + i * step) % 360;
        if (a > 180) a -= 360; if (a < -180) a += 360;
        panels[i].classList.toggle('cap-off', Math.abs(a) > 68);
      }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();


/* ===================== v62: the desktop stage steps, it does not spin =========
   Three cards rest square-on for four seconds, then the strip slides one card
   over about a second, then it rests again. Nothing is edge-on while it rests.
   The phone keeps the turning ring, so this only runs above 900px. */
(function(){
  var box = document.querySelector('[data-carousel]');
  if (!box) return;
  var track = box.querySelector('[data-track]');
  if (!track) return;
  var cards = [].slice.call(track.children);
  if (cards.length < 4) return;
  var i = 0, timer = null;
  var wide = window.matchMedia('(min-width: 901px)');
  function step(){
    var w = cards[0].getBoundingClientRect().width;
    var g = parseFloat(getComputedStyle(track).columnGap || getComputedStyle(track).gap) || 0;
    track.style.transform = 'translateX(' + (-i * (w + g)) + 'px)';
  }
  function advance(){
    i = (i + 1) % (cards.length - 2);
    step();
  }
  function start(){ stop(); if (wide.matches) timer = setInterval(advance, 5000); }
  function stop(){ if (timer) { clearInterval(timer); timer = null; } }
  if (wide.addEventListener) wide.addEventListener('change', function(){ i = 0; step(); start(); });
  window.addEventListener('resize', step);
  box.addEventListener('pointerenter', stop);
  box.addEventListener('pointerleave', start);
  step(); start();
})();
