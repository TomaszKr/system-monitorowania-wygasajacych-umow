// Runs synchronously in <head>, before first paint, so a dark theme never flashes light.
// Must be an external file: the CSP (nginx) does not allow inline scripts.
// Logic mirrors src/theme.ts (key 'theme': 'light' | 'dark'; missing = follow the system).
(function () {
  var pref = null;
  try { pref = localStorage.getItem('theme'); } catch (e) { /* storage blocked */ }
  var dark = pref === 'dark' || (pref !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  var root = document.documentElement;
  if (dark) root.classList.add('dark');
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
