/* Service Worker — يخلي البرنامج يفتح من غير نت ويبقى قابل للتثبيت كتطبيق أندرويد */
const CACHE = 'olympic-crm-v6';
const ASSETS = [
  './',
  './index.html',
  './institute-sales-crm-v2.html',
  './config.js',
  './css/app.css',
  './js/01-constants.js',
  './js/02-storage.js',
  './js/03-data.js',
  './js/04-auth.js',
  './js/05-navigation-owner.js',
  './js/06-home-sections.js',
  './js/07-stats-activity.js',
  './js/08-lead-sheet.js',
  './js/09-points-courses.js',
  './js/10-voice-contact.js',
  './js/11-export-import.js',
  './js/12-cloud-presence.js',
  './js/13-reports-bookings.js',
  './js/14-session-chat.js',
  './js/15-backup-refresh.js',
  './js/16-training-schedule.js',
  './js/16b-import-images.js',
  './js/17-events-init.js',
  './logo.png',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png'
];

self.addEventListener('install', e=>{
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.allSettled(ASSETS.map(a => c.add(a))))
      .then(()=> self.skipWaiting())
  );
});

self.addEventListener('activate', e=>{
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(()=> self.clients.claim())
  );
});

/* شبكة الأول وبعدين الكاش — عشان أي تحديث للبرنامج يوصل فوراً */
self.addEventListener('fetch', e=>{
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin !== location.origin) return;   /* الخطوط الخارجية تعدي عادي */

  e.respondWith(
    fetch(req)
      .then(res=>{
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(()=>{});
        return res;
      })
      .catch(()=> caches.match(req).then(r => r || caches.match('./institute-sales-crm-v2.html')))
  );
});
