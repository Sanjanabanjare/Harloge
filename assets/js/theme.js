/* Apply a saved color mode before the main stylesheet paints the page. */
(() => {
  try {
    const saved = localStorage.getItem('horloge-color-mode');
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.dataset.theme = saved;
    }
  } catch {}
})();
