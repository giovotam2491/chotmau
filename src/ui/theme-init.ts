// Runs before the first paint so a saved dark theme does not flash light.
try {
  document.documentElement.dataset.theme = localStorage.getItem('chotmau_theme') === 'dark' ? 'dark' : 'light';
} catch {
  document.documentElement.dataset.theme = 'light';
}
