/* ChốtMẫu Theme Pre-Init (CSP script-src 'self') */
(function () {
  var theme = 'light';
  try {
    var saved = localStorage.getItem('chotmau_theme');
    if (saved === 'dark' || saved === 'light') {
      theme = saved;
    }
  } catch (e) {}
  document.documentElement.setAttribute('data-theme', theme);
})();
