/* Vidhaya: сначала сеть (чтобы обновления приходили сразу), без сети - последняя сохранённая копия.

   Починка офлайна 29.10.2026. Проверка «без сети» показала: после первого входа
   самой страницы в кэше НЕТ. Первый заход идёт мимо служебной части (её ещё
   нет), а кэш наполнялся только со второго открытия. Кто вошёл один раз - или
   нажал «Очистить и войти заново» - и потом остался без сети, видел «не удаётся
   открыть страницу». Теперь:
   1. страница кладётся в кэш сразу при установке служебной части;
   2. запись в кэш дожидается конца (waitUntil): страница весит 3 МБ, и айфон
      мог усыпить служебную часть раньше, чем копия дописалась;
   3. открытие со ссылки с хвостом (?utm=… из Телеграма) находит ту же копию;
   4. слабая сеть (вай-фай в самолёте, метро): если за 4 секунды сервер не
      начал отвечать, показываем сохранённую копию, а свежая докачивается
      в кэш сама и откроется в следующий раз. */
var CACHE = 'vidhaya-app-v1';
var WAIT_MS = 4000;
var SHELL = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
function noop() {}
function pageKey() { return self.registration.scope; }

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (c) {
    var jobs = SHELL.map(function (u) {
      return fetch(new Request(u, { cache: 'reload' })).then(function (r) { if (r.ok) return c.put(u, r); })['catch'](noop);
    });
    jobs.push(fetch(new Request(pageKey(), { cache: 'reload' })).then(function (r) { if (r.ok) return c.put(pageKey(), r); })['catch'](noop));
    return Promise.all(jobs);
  }));
});
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  var fonts = /(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (url.origin !== self.location.origin && !fonts) return;
  /* проверка «есть ли обновление» каждый раз с новым хвостом ?t= - в кэш её не кладём,
     иначе он копит по записи на каждое открытие (найдено 29.10.2026) */
  if (/\/version\.txt$/.test(url.pathname)) return;
  /* Саму страницу всегда тянем мимо кэша браузера: иначе телефон может
     сутки держать старую версию и не узнать про починку. */
  var opts = (req.mode === 'navigate' || /\.(html|js|json|txt)$/.test(url.pathname)) ? { cache: 'reload' } : undefined;
  /* главная страница - одна копия, с каким бы хвостом её ни открыли */
  var isPage = req.mode === 'navigate' && (url.pathname === new URL(pageKey()).pathname || /\/index\.html$/.test(url.pathname));
  var key = isPage ? pageKey() : req;

  var put = null;
  var net = fetch(req, opts).then(function (res) {
    if (res && (res.ok || res.type === 'opaque')) {
      var copy = res.clone();
      put = caches.open(CACHE).then(function (c) { return c.put(key, copy); });
    }
    return res;
  });
  e.waitUntil(net.then(function () { return put; })['catch'](noop));

  function saved() {
    return caches.match(key, { ignoreSearch: req.mode === 'navigate' }).then(function (hit) {
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match(pageKey());
    });
  }
  function orError(r) { return r || Response.error(); }

  if (req.mode !== 'navigate') {
    e.respondWith(net['catch'](function () { return saved().then(orError); }));
    return;
  }
  e.respondWith(saved().then(function (hit) {
    if (!hit) return net['catch'](function () { return Response.error(); });
    return new Promise(function (resolve) {
      var t = setTimeout(function () { resolve(hit); }, WAIT_MS);
      net.then(function (res) {
        clearTimeout(t);
        resolve(res.status >= 500 ? hit : res);
      }, function () { clearTimeout(t); resolve(hit); });
    });
  }));
});

/* ===== Уведомления «Послание дня» =====
   Текст приходит с сервера уже готовым: телефон только показывает его.
   Нажатие открывает приложение, а если оно уже открыто - просто выводит наверх. */
self.addEventListener('push', function (e) {

  /* Красная точка на иконке. Приложение может быть закрыто - значит
     ставить её должна служебная часть, прямо при получении послания. */
  try { if (self.navigator && self.navigator.setAppBadge) self.navigator.setAppBadge(1); } catch (e) {}
  var d = { title: '✨ Послание дня', body: 'Послание дня уже ждёт.', url: 'https://app.vidhaya.ru/' };
  try { if (e.data) d = Object.assign(d, e.data.json()); } catch (err) {
    try { d.body = e.data.text() || d.body; } catch (e2) {}
  }
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body,
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: d.tag || 'vidhaya-day',
    renotify: true,
    data: { url: d.url }
  }));
});

// Сохраняем только ключ перехода, без текста и данных кабинета.
self.addEventListener('notificationclick',function(e){
 e.notification.close()
 var dest=new URL(e.notification.data?.url||'/',self.location.origin)
 var hash=dest.origin===self.location.origin&&/^#(?:book|wish)-rem-[a-z0-9]{15}$/i.test(dest.hash)?dest.hash:''
 var record={hash:hash,stamp:Date.now()}
 var pending=hash?caches.open('vd-reminder-v1').then(c=>c.put(new URL('/.vd-reminder',self.location.origin).href,new Response(JSON.stringify(record)))).catch(noop):Promise.resolve()
 var open=clients.matchAll({type:'window',includeUncontrolled:true}).then(function(list){
  var pages=list.filter(w=>new URL(w.url).origin===self.location.origin&&(!w.frameType||w.frameType==='top-level'||w.frameType==='auxiliary'))
  var win=pages.find(w=>w.focused)||pages.find(w=>w.visibilityState==='visible')||pages[0]
  if(!win)return clients.openWindow(dest.href)
  function deliver(){
   if(hash)try{win.postMessage({vdReminder:hash,stamp:record.stamp})}catch(_){}
  }
  var focused=win.focused?Promise.resolve():Promise.resolve().then(()=>win.focus()).catch(noop)
  return Promise.all([pending,focused]).then(deliver)
 })
 e.waitUntil(Promise.all([pending,open]))
})
