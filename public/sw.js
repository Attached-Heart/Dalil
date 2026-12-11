// صراوة بلدنا — Service Worker (يشتغل أوفلاين دايمًا: الصفحة والبيانات والصور والخريطة تتحفظ على الجهاز وتتحدّث بالخلفية لما يكون فيه نت)
const V='sarawa-v6',RT='sarawa-rt',KEEP=[V,RT];
const SHELL=['./','./index.html','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./qr.5a1aed69.js','./api/sheet.csv','./api/'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>Promise.all(SHELL.map(u=>c.add(new Request(u,{cache:'reload'})).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>KEEP.indexOf(x)<0).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
const SCOPE=self.registration.scope; // مثال: https://example.com/
const HOME=SCOPE+'index.html';
const TILE_HOSTS=['tile.openstreetmap.org','server.arcgisonline.com'];
// المتصفح يرفض (ERR_FAILED) أي ردّ redirected على طلب تنقّل، فنعيد تغليف الردّ بدون علامة التحويل
function clean(r){return r&&r.redirected?new Response(r.body,{status:r.status,statusText:r.statusText,headers:r.headers}):r}
// يعلّم الرد القادم من الكاش (عشان التطبيق يعرف إن البيانات قديمة ويعرض تنبيه «غير متصل» مع وقت آخر تحديث)
function stale(m){if(!m)return m;const h=new Headers(m.headers);h.set('X-From-Cache','1');return new Response(m.body,{status:m.status,statusText:m.statusText,headers:h})}
// مفتاح الكاش: بدون بارامترات كسر الكاش (fresh / t)
function nk(u){const k=new URL(u.href);k.searchParams.delete('fresh');k.searchParams.delete('t');k.hash='';return k.href}
function trim(name,max){if(Math.random()>0.05)return;caches.open(name).then(c=>c.keys().then(k=>{if(k.length>max)return Promise.all(k.slice(0,k.length-max).map(x=>c.delete(x)))})).catch(()=>{})}
// stale-while-revalidate: رجّع النسخة المحفوظة فورًا (لو موجودة) وحدّثها من الشبكة بالخلفية
function swr(e,key,fallbackKey){
  const upd=fetch(key,{cache:'no-cache'}).then(r=>{r=clean(r);if(r&&r.ok){const c=r.clone();caches.open(V).then(h=>h.put(key,c))}return r}).catch(()=>null);
  e.waitUntil(upd);
  return caches.match(key).then(hit=>hit||(fallbackKey&&caches.match(fallbackKey))||upd.then(r=>r||new Response('offline',{status:503,headers:{'Content-Type':'text/plain'}})));
}
// الشبكة أولًا (عشان البيانات تكون جديدة)، ولو مفيش نت أو فشل السيرفر → آخر نسخة محفوظة
function netFirst(r,key,cacheName,maxItems){
  return fetch(r).then(x=>{
    if(x&&x.ok){const c=x.clone();caches.open(cacheName).then(h=>h.put(key,c));if(maxItems)trim(cacheName,maxItems);return x}
    return caches.match(key).then(m=>m?stale(m):x)
  }).catch(()=>caches.match(key).then(m=>m?stale(m):new Response('',{status:503})));
}
// الكاش أولًا (للخريطة)، ولو مش موجود نجيبه من الشبكة ونحفظه
function cacheFirst(r,cacheName,maxItems){
  return caches.match(r).then(m=>m||fetch(r).then(x=>{if(x&&(x.ok||x.type==='opaque')){const c=x.clone();caches.open(cacheName).then(h=>h.put(r,c));if(maxItems)trim(cacheName,maxItems)}return x}).catch(()=>Response.error()));
}
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);
  if(u.origin===location.origin){
    // بيانات الدليل (الشيت + التقييمات/الإعدادات): من الشبكة، وعند انقطاع النت من آخر نسخة
    if(u.pathname==='/api/sheet.csv'||u.pathname==='/api/'||u.pathname==='/api'){if(r.headers.has('Authorization'))return;e.respondWith(netFirst(r,nk(u),V));return}
    if(u.pathname.startsWith('/api/'))return;
    // صور الأنشطة: من الشبكة ومحفوظة للأوفلاين
    if(u.pathname.startsWith('/photo/')){e.respondWith(netFirst(r,u.href,RT,300));return}
    // تحديث يدوي (?fresh=...): من الشبكة مباشرة، ونحفظ النتيجة تحت الرابط الأساسي، ولو مفيش نت نرجع النسخة المحفوظة
    if(u.searchParams.has('fresh')){const k=nk(u);e.respondWith(fetch(r).then(x=>{if(x&&x.ok){const c=x.clone();caches.open(V).then(h=>h.put(k,c))}return x}).catch(()=>caches.match(k).then(m=>m?stale(m):Response.error())));return}
    // الصفحة الرئيسية (حتى لو فيها ?i= أو ?s= من روابط المشاركة): نفس الملف المحفوظ
    if(r.mode==='navigate'&&(u.pathname==='/'||u.pathname==='/index.html')){e.respondWith(swr(e,SCOPE,HOME));return}
    // sw.js نفسه يتحدّث من المتصفح، ولوحة الإدارة والمعاينة دائمًا من الشبكة
    if(u.pathname==='/sw.js'||/^\/admin/.test(u.pathname)||/^\/open(\.html)?\/?$/.test(u.pathname))return;
    // ملفات الصور وQR بأسماء فيها بصمة (ثابتة للأبد): كاش أولًا بدون إعادة تحقق
    if(/^\/(img\/|qr\.)/.test(u.pathname)){e.respondWith(caches.match(r).then(m=>m||fetch(r).then(x=>{if(x.ok){const c=x.clone();caches.open(V).then(h=>h.put(r,c))}return x})));return}
    // أي تنقّل تاني: لو مفيش نت نفتح الدليل المحفوظ بدل صفحة الخطأ
    e.respondWith(swr(e,r.url.split('#')[0],r.mode==='navigate'?SCOPE:null));
    return;
  }
  // الخطوط ومكتبات الخريطة: من الكاش أولًا
  if(u.hostname==='cdnjs.cloudflare.com'||u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com'){
    e.respondWith(cacheFirst(r,RT,0));return;
  }
  // مربعات الخريطة (شارع/قمر صناعي): تتحفظ كل ما تتشاف وتظهر أوفلاين
  if(TILE_HOSTS.indexOf(u.hostname)>=0){e.respondWith(cacheFirst(r,RT,600))}
});
