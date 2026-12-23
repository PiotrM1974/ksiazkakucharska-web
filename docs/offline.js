if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', {scope:'./',updateViaCache:'none'})
      .catch(() => console.warn('Tryb offline jest niedostępny w tej przeglądarce.'));
  });
}
