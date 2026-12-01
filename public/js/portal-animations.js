/* ==========================================================================
   The Little Angel School System — Shared Portal Animations
   One animation system for every portal page: GSAP entrance + scroll
   reveals, animated stat counters, subtle card tilt, active-link
   highlighting, mobile drawer overlay, scroll progress bar, and a gentle
   parallax on the Three.js hero canvas (login / portal hub already render
   their own Three.js background — this only moves the canvas, it never
   creates a second renderer).
   Fully guarded: if GSAP / Three.js are blocked, pages work normally.
   Never touches data, auth, links or logout — those live in /js/app.js.
   ========================================================================== */
(function () {
  'use strict';

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    var hasGsap = typeof window.gsap !== 'undefined';

    /* ---------- Scroll progress bar ---------- */
    var bar = document.createElement('div');
    bar.id = 'las-scroll-progress';
    document.body.appendChild(bar);
    var onScroll = function () {
      var h = document.documentElement;
      var max = h.scrollHeight - h.clientHeight;
      bar.style.width = (max > 0 ? (h.scrollTop / max) * 100 : 0) + '%';
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    /* ---------- GSAP entrance animations (guarded) ---------- */
    if (hasGsap) {
      try {
        var header = document.querySelector('.page-header');
        if (header) gsap.from(header, { y: -18, opacity: 0, duration: .6, ease: 'power3.out' });
        var cards = document.querySelectorAll('.stat-card');
        if (cards.length) gsap.from(cards, { y: 26, opacity: 0, duration: .55, stagger: .08, ease: 'power3.out', delay: .1, clearProps: 'all' });
        var panels = document.querySelectorAll('.card, .table-container');
        if (panels.length && window.ScrollTrigger === undefined) {
          // Simple reveal-on-scroll without the ScrollTrigger plugin.
          var io = new IntersectionObserver(function (entries) {
            entries.forEach(function (en) {
              if (en.isIntersecting) { gsap.to(en.target, { opacity: 1, y: 0, duration: .55, ease: 'power3.out' }); io.unobserve(en.target); }
            });
          }, { threshold: .08 });
          panels.forEach(function (p) { gsap.set(p, { opacity: 0, y: 22 }); io.observe(p); });
        }
      } catch (e) { /* animations are decorative only */ }
    }

    /* ---------- Animated stat counters ---------- */
    var counters = document.querySelectorAll('.stat-card h3, .stat-card .stat-value, [data-count]');
    var seen = new WeakSet();
    var runCounter = function (el) {
      if (seen.has(el)) return;
      seen.add(el);
      var raw = (el.getAttribute('data-count') || el.textContent || '').replace(/[^0-9.]/g, '');
      var target = parseFloat(raw);
      if (isNaN(target) || target <= 0) return;
      var suffix = (el.textContent || '').replace(/[0-9.,\s]/g, '');
      var start = null, dur = 900;
      var step = function (ts) {
        if (!start) start = ts;
        var p = Math.min((ts - start) / dur, 1);
        var eased = 1 - Math.pow(1 - p, 3);
        el.textContent = Math.round(target * eased).toLocaleString() + suffix;
        if (p < 1) requestAnimationFrame(step);
      };
      if (hasGsap) { requestAnimationFrame(step); }
      else { el.textContent = target.toLocaleString() + suffix; }
    };
    if ('IntersectionObserver' in window) {
      var cio = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { runCounter(en.target); cio.unobserve(en.target); } });
      }, { threshold: .4 });
      counters.forEach(function (c) { cio.observe(c); });
    } else {
      counters.forEach(runCounter);
    }

    /* ---------- Subtle tilt on stat cards (desktop pointers only) ---------- */
    if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
      document.querySelectorAll('.stat-card').forEach(function (card) {
        card.addEventListener('pointermove', function (e) {
          var r = card.getBoundingClientRect();
          var rx = ((e.clientY - r.top) / r.height - .5) * -4;
          var ry = ((e.clientX - r.left) / r.width - .5) * 4;
          card.style.transform = 'translateY(-8px) perspective(700px) rotateX(' + rx + 'deg) rotateY(' + ry + 'deg)';
        });
        card.addEventListener('pointerleave', function () { card.style.transform = ''; });
      });
    }

    /* ---------- Active link highlighting from the current URL ---------- */
    var path = window.location.pathname.replace(/\/$/, '') || '/';
    var markActive = function (a) {
      var href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) !== '/') return false;
      var clean = href.replace(/\/$/, '') || '/';
      if (clean === path) {
        a.classList.add('active');
        var parent = a.closest('.nxl-hasmenu');
        if (parent) parent.classList.add('open');
        return true;
      }
      return false;
    };
    var anyActive = false;
    document.querySelectorAll('.sidebar-menu-item[href], .nxl-link[href]').forEach(function (a) {
      if (markActive(a)) anyActive = true;
    });
    if (!anyActive) {
      // Dashboard pages: highlight the Dashboard item itself.
      var dash = document.querySelector('.sidebar-menu-item[href$="-dashboard.html"]');
      if (dash && /dashboard\.html$/.test(path)) dash.classList.add('active');
    }

    /* ---------- Mobile drawer overlay ---------- */
    var sidebar = document.getElementById('sidebar');
    if (sidebar) {
      var overlay = document.createElement('div');
      overlay.className = 'las-overlay';
      overlay.setAttribute('aria-hidden', 'true');
      document.body.appendChild(overlay);
      var syncOverlay = function () { overlay.classList.toggle('show', sidebar.classList.contains('show')); };
      var toggle = document.getElementById('menuToggle');
      if (toggle) toggle.addEventListener('click', function () { setTimeout(syncOverlay, 0); });
      overlay.addEventListener('click', function () {
        sidebar.classList.remove('show');
        overlay.classList.remove('show');
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { sidebar.classList.remove('show'); overlay.classList.remove('show'); }
      });
      sidebar.querySelectorAll('a[href]').forEach(function (a) {
        a.addEventListener('click', function () {
          if (window.innerWidth <= 992) { sidebar.classList.remove('show'); overlay.classList.remove('show'); }
        });
      });
    }

    /* ---------- Gentle parallax on the existing Three.js hero canvas ---------- */
    var bg = document.getElementById('bg');
    if (bg && window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
      var mx = 0, my = 0, cx = 0, cy = 0;
      window.addEventListener('pointermove', function (e) {
        mx = (e.clientX / window.innerWidth - .5) * 14;
        my = (e.clientY / window.innerHeight - .5) * 10;
      }, { passive: true });
      (function drift() {
        cx += (mx - cx) * .04; cy += (my - cy) * .04;
        bg.style.transform = 'translate(' + cx + 'px,' + cy + 'px) scale(1.04)';
        requestAnimationFrame(drift);
      })();
    }

    /* ---------- Hero glow for login / hub (no canvas needed) ---------- */
    var hero = document.querySelector('main, .hero, .login-card');
    if (hero && !document.querySelector('.las-hero-glow')) {
      var glow = document.createElement('div');
      glow.className = 'las-hero-glow';
      if (hero.parentElement) hero.parentElement.style.position = 'relative';
      hero.parentElement.insertBefore(glow, hero);
    }
  });
})();
