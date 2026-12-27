// التبديل بين الوضع الليلي (الأساسي) والنهاري
(() => {
  const root = document.documentElement;
  const btn = document.getElementById('theme');
  const meta = document.querySelector('meta[name=theme-color]');
  const isLight = () => root.dataset.theme === 'light';

  function apply(light) {
    root.dataset.theme = light ? 'light' : 'dark';
    meta.content = light ? '#ffffff' : '#07202a';
    btn.setAttribute('aria-label', light ? 'التبديل إلى الوضع الليلي' : 'التبديل إلى الوضع النهاري');
    try { localStorage.setItem('theme', root.dataset.theme); } catch (e) {}
  }
  apply(isLight());

  btn.addEventListener('click', () => {
    const light = !isLight();
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || calm) return apply(light);

    const r = btn.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

    root.classList.add('theming');
    const vt = document.startViewTransition(() => apply(light));
    vt.finished.finally(() => root.classList.remove('theming'));
    vt.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
        { duration: 650, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' }
      );
    }).catch(() => {});
  });
})();