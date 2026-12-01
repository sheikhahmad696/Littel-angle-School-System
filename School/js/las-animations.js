/* The Little Angel School — Three.js hero + GSAP entrance animations.
   Guarded everywhere: if Three.js / GSAP / WebGL is unavailable the page
   simply shows its normal gradient hero and content (no errors). */
(function () {
  'use strict';

  /* ---- Three.js animated particle hero ---- */
  function initThree() {
    try {
      var canvas = document.getElementById('lasThree');
      if (!canvas || typeof THREE === 'undefined') return;
      var renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true });
      var scene = new THREE.Scene();
      var camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
      camera.position.z = 9;

      var n = 650, pos = new Float32Array(n * 3);
      for (var i = 0; i < n * 3; i++) pos[i] = (Math.random() - 0.5) * 24;
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      scene.add(new THREE.Points(geo, new THREE.PointsMaterial({
        color: 0xf87171, size: 0.07, transparent: true, opacity: 0.85
      })));
      var shape = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.5, 0),
        new THREE.MeshBasicMaterial({ color: 0x60a5fa, wireframe: true, transparent: true, opacity: 0.4 })
      );
      shape.position.set(4.2, 0.6, -2);
      scene.add(shape);
      var ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.1, 0.03, 8, 60),
        new THREE.MeshBasicMaterial({ color: 0xf5b301, transparent: true, opacity: 0.55 })
      );
      ring.position.set(-4.4, -0.8, -1.5);
      scene.add(ring);

      var mx = 0, my = 0;
      window.addEventListener('mousemove', function (e) {
        mx = e.clientX / window.innerWidth - 0.5;
        my = e.clientY / window.innerHeight - 0.5;
      }, { passive: true });

      function resize() {
        var w = canvas.clientWidth || canvas.parentElement.clientWidth || window.innerWidth;
        var h = canvas.clientHeight || canvas.parentElement.clientHeight || 320;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
      window.addEventListener('resize', resize);
      resize();

      (function tick() {
        requestAnimationFrame(tick);
        scene.rotation.y += 0.0006;
        shape.rotation.x += 0.004; shape.rotation.y += 0.005;
        ring.rotation.x += 0.003; ring.rotation.y += 0.006;
        camera.position.x += (mx * 1.4 - camera.position.x) * 0.03;
        camera.position.y += (-my * 0.9 - camera.position.y) * 0.03;
        renderer.render(scene, camera);
      })();
    } catch (e) { /* decorative only — page works without it */ }
  }

  /* ---- GSAP / IntersectionObserver entrance + card tilt ---- */
  function initReveal() {
    var sections = document.querySelectorAll('.las-hero, .container-fluid.py-5, .container-fluid.pt-5, .container-fluid.pb-3');
    sections.forEach(function (el) {
      if (el.closest('.las-navbar-wrap')) return;
      el.classList.add('las-reveal');
    });
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { en.target.classList.add('las-in'); io.unobserve(en.target); }
        });
      }, { threshold: 0.08 });
      document.querySelectorAll('.las-reveal').forEach(function (el) { io.observe(el); });
    } else {
      document.querySelectorAll('.las-reveal').forEach(function (el) { el.classList.add('las-in'); });
    }
    // GSAP hero headline entrance, when GSAP loaded
    try {
      if (typeof gsap !== 'undefined') {
        gsap.from('.las-hero h1, .las-hero h3, .las-hero h4', { y: 28, opacity: 0, duration: 0.9, stagger: 0.12, ease: 'power3.out', clearProps: 'all' });
      }
    } catch (e) { /* decorative only */ }
    // Gentle tilt on cards (desktop pointer only)
    if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
      document.querySelectorAll('.card').forEach(function (card) {
        card.addEventListener('mousemove', function (e) {
          var r = card.getBoundingClientRect();
          var x = (e.clientX - r.left) / r.width - 0.5;
          var y = (e.clientY - r.top) / r.height - 0.5;
          card.style.transform = 'translateY(-8px) perspective(800px) rotateY(' + (x * 4) + 'deg) rotateX(' + (-y * 4) + 'deg)';
        });
        card.addEventListener('mouseleave', function () { card.style.transform = ''; });
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { initThree(); initReveal(); });
  } else { initThree(); initReveal(); }
})();
