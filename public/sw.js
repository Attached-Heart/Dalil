// صراوة بلدنا — Service Worker (سرعة الفتح: الصفحة تُعرض فورًا من الجهاز وتتحدّث بالخلفية)
const V='sarawa-v5',SHELL=['./','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./qr.5a1aed69.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>Promise.all(SHELL.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
const SCOPE=self.registration.scope; // مثال: https://example.com/
// المتصفح يرفض (ERR_FAILED) أي ردّ redirected على طلب تنقّل، فنعيد تغليف الردّ بدون علامة التحويل
function clean(r){return r&&r.redirected?new Response(r.body,{status:r.status,statusText:r.statusText,headers:r.headers}):r}
// stale-while-revalidate: رجّع النسخة المحفوظة فورًا (لو موجودة) وحدّثها من الشبكة بالخلفية
function swr(e,key,fallbackKey){
  const upd=fetch(key,{cache:'no-cache'}).then(r=>{r=clean(r);if(r&&r.ok){const c=r.clone();caches.open(V).then(h=>h.put(key,c))}return r}).catch(()=>null);
  e.waitUntil(upd);
  return caches.match(key).then(hit=>hit||(fallbackKey&&caches.match(fallbackKey))||upd.then(r=>r||new Response('offline',{status:503,headers:{'Content-Type':'text/plain'}})));
}
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);
  if(u.origin===location.origin){
    if(u.pathname.startsWith('/api/')||u.pathname.startsWith('/photo/'))return;
    // تحديث يدوي (?fresh=...): من الشبكة مباشرة، ونحفظ النتيجة تحت الرابط الأساسي (بدل تراكم نسخة كاش لكل طلب)
    if(u.searchParams.has('fresh')){e.respondWith(fetch(r).then(x=>{if(x&&x.ok){const c=x.clone(),k=new URL(u.href);k.searchParams.delete('fresh');caches.open(V).then(h=>h.put(k.href,c))}return x}));return} // API والصور من الشبكة مباشرة (الصور لها كاش المتصفح)
    // الصفحة الرئيسية (حتى لو فيها ?i= أو ?s= من روابط المشاركة): نفس الملف المحفوظ
    if(r.mode==='navigate'&&(u.pathname==='/'||u.pathname==='/index.html')){e.respondWith(swr(e,SCOPE));return}
    // sw.js نفسه يتحدّث من المتصفح، ولوحة الإدارة دائمًا من الشبكة (عشان تتوافق مع آخر نسخة من الـ Worker)
    if(u.pathname==='/sw.js'||/^\/admin/.test(u.pathname)||/^\/open(\.html)?\/?$/.test(u.pathname))return;
    // ملفات الصور وQR بأسماء فيها بصمة (ثابتة للأبد): كاش أولًا بدون إعادة تحقق
    if(/^\/(img\/|qr\.)/.test(u.pathname)){e.respondWith(caches.match(r).then(m=>m||fetch(r).then(x=>{if(x.ok){const c=x.clone();caches.open(V).then(h=>h.put(r,c))}return x})));return}
    e.respondWith(swr(e,r.url.split('#')[0]));
    return;
  }
  // الخطوط ومكتبات الخريطة: من الكاش أولًا
  if(u.hostname==='cdnjs.cloudflare.com'||u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com'){
    e.respondWith(caches.match(r).then(m=>m||fetch(r).then(x=>{if(x.ok||x.type==='opaque'){const c=x.clone();caches.open(V).then(h=>h.put(r,c))}return x})));
  }
});
