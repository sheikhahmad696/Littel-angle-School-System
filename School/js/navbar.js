/* The Little Angel School — shared navbar behaviour.
   ONE navbar is used on every School page (identical markup in each file).
   This script only: marks the current page's link active, adds a shadow
   once the bar is scrolled, and closes the mobile menu after a tap. */
(function () {
  'use strict';

  function currentPage() {
    var path = (window.location.pathname || '/').split('/').pop() || 'index.html';
    if (path === '' || path === 'school') return 'index.html';
    return path.toLowerCase();
  }

  function markActive() {
    var page = currentPage();
    var links = document.querySelectorAll('.las-nav .nav-link[data-nav]');
    links.forEach(function (a) {
      var target = (a.getAttribute('data-nav') || '').toLowerCase();
      var isActive = target === page ||
        (page === 'single.html' && target === 'blog.html');
      a.classList.toggle('active', isActive);
      if (isActive) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function onScroll() {
    var wrap = document.querySelector('.las-navbar-wrap');
    if (wrap) wrap.classList.toggle('scrolled', window.scrollY > 8);
  }

  function closeMobileMenu() {
    var menu = document.getElementById('lasNavbar');
    if (!menu || !menu.classList.contains('show')) return;
    // Bootstrap 4 collapse: hide via jQuery if present, else class toggle.
    if (window.jQuery) window.jQuery(menu).collapse('hide');
    else menu.classList.remove('show');
    var toggler = document.querySelector('.las-toggler');
    if (toggler) toggler.setAttribute('aria-expanded', 'false');
  }

  document.addEventListener('DOMContentLoaded', function () {
    markActive();
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    document.querySelectorAll('.las-nav .nav-link, .las-nav-actions a').forEach(function (a) {
      a.addEventListener('click', closeMobileMenu);
    });
  });
})();
