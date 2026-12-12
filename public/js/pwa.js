// Install support: registers the service worker and shows an "Install app" button when the browser offers it
(() => {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* the site works without it */ });
  }
  let offer = null;
  const btn = document.querySelector('#installBtn');
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; if (btn) btn.hidden = false; });
  window.addEventListener('appinstalled', () => { if (btn) btn.hidden = true; });
  if (btn) btn.onclick = async () => { if (!offer) return; offer.prompt(); await offer.userChoice; offer = null; btn.hidden = true; };
})();
