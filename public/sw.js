const V='sarawa-v4',SHELL=["./config.js",'./','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);
  if(u.pathname.startsWith('/api/')||u.pathname.startsWith('/photo/'))return; // طلبات الـ API والصور مباشرة من الشبكة
  if(u.origin===location.origin){
    // الصفحة: الشبكة أولاً ثم النسخة المحفوظة
    e.respondWith(fetch(r).then(x=>{if(x.ok){const c=x.clone();caches.open(V).then(h=>h.put(r,c))}return x}).catch(()=>caches.match(r).then(m=>m||caches.match('./'))));
    return;
  }
  // مكتبات الخريطة والخطوط: من الكاش أولاً
  if(u.hostname==='cdnjs.cloudflare.com'||u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com'){
    e.respondWith(caches.match(r).then(m=>m||fetch(r).then(x=>{if(x.ok||x.type==='opaque'){const c=x.clone();caches.open(V).then(h=>h.put(r,c))}return x})));
  }
  // باقي الطلبات (الشيت، السكربت، الصور) تمر مباشرة؛ التطبيق يحفظ بياناته بنفسه
});
