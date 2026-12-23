// Scoped to this project. A cold visit needs a connection, images load on demand.
const root = new URL('./', self.location);
const prefix = 'cookbook:' + root.pathname + ':';
const version = prefix + '0.3.7-1';
const shell = ['index.html','icon.svg','app.webmanifest','styles.css','pantry.css','offline.js',
  'data/recipes.js','data/staged-recipes.js','data/step-photo-assignments.js','data/nutrition.js',
  'data/portion-rules.js','pantry.js','portions.js','clock.js','app.js','photo.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(version).then(cache => cache.addAll(shell.map(file=>new Request(new URL(file,root),{cache:'reload'})))));
});
self.addEventListener('activate', e => {
  e.waitUntil((async()=>{
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key!==version) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  if (e.request.method!=='GET' || !e.request.url.startsWith(root.href)) return;
  const url = new URL(e.request.url);
  const rel = url.pathname.slice(root.pathname.length) || 'index.html';
  const picture = rel.startsWith('assets/') && e.request.destination==='image';
  if (!picture && !shell.includes(rel)) return;
  const key = new URL(rel,root).href;
  e.respondWith((async()=>{
    const cache = await caches.open(version);
    try {
      const response = await fetch(e.request);
      if (response.ok && !response.redirected) {
        try {
          if (picture) {
            const entries = (await cache.keys()).filter(x=>x.url.startsWith(root.href+'assets/'));
            if (entries.length >= 180) await cache.delete(entries[0]);
          }
          await cache.put(key,response.clone());
        } catch { /* A full cache must not break online use. */ }
      }
      return response;
    } catch (error) {
      const match = await cache.match(key);
      if (match) return match;
      throw error;
    }
  })());
});
