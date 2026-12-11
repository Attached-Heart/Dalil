// طبقة التوافق للوحة الإدارة الكاملة (admin.html): POST /api/gas  { a:<action>, t:<token>, ...params }
// بتشتغل على نفس قاعدة D1 — بدون Google Apps Script.
import {DEF_CATS} from './defcats.js';

const enc=new TextEncoder();
const hex=u=>[...u].map(b=>b.toString(16).padStart(2,'0')).join('');
const b64u=u=>btoa(String.fromCharCode(...u)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64u=s=>Uint8Array.from(atob(String(s).replace(/-/g,'+').replace(/_/g,'/')),ch=>ch.charCodeAt(0));
const teq=(a,b)=>{a=String(a);b=String(b);if(a.length!==b.length)return false;let r=0;for(let i=0;i<a.length;i++)r|=a.charCodeAt(i)^b.charCodeAt(i);return r===0};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const RK={mod:1,admin:2,owner:3};
const MIN={all:1,stats:1,upload:1,chpass:1,save:1,resolveLoc:1,linkBranches:1,ver:1,del:1,setSt:1,dirMerge:1,reqDecision:1,revSet:1,repSet:1,fbSet:1,fbReply:1,dupIgn:1,notifyKey:1,
  adSet:2,bcSet:2,bcDel:2,cfgSet:2,catsInit:2,catAdd:2,catRename:2,catDel:2,sumNow:2,sumTrigger:2,
  adminSet:3,adminDel:3,syncGet:3,syncAuto:3,log:3,bkStatus:3,bkRun:3,bkScan:3,bkClean:3,bkTrigger:3,photosMove:3};
const ACT={save:'حفظ اسم',linkBranches:'ربط فروع',ver:'توثيق',del:'حذف اسم',setSt:'تغيير حالة بطاقة',dirMerge:'دمج أسماء',reqDecision:'قرار على طلب',revSet:'تقييم/تعليق',repSet:'بلاغ',fbSet:'رسالة',fbReply:'رد على رسالة',
  adSet:'إعلان',bcSet:'إشعار للمستخدمين',bcDel:'حذف إشعار',cfgSet:'إعدادات التطبيق',catsInit:'إنشاء الأقسام',catAdd:'إضافة قسم',catRename:'تعديل قسم',catDel:'حذف قسم',
  adminSet:'مشرف',adminDel:'حذف مشرف',chpass:'تغيير كلمة السر',bkRun:'نسخة احتياطية',bkClean:'حذف صور غير مستخدمة',photosMove:'نقل صور إلى R2',upload:'رفع ملف',dupIgn:'تجاهل مكرر'};

// ---------- كلمات السر والجلسات ----------
async function pbk(pass,salt){const k=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveBits']);return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:100000},k,256))}
async function hashPass(p){const s=crypto.getRandomValues(new Uint8Array(16));return hex(s)+'$'+hex(await pbk(p,s))}
async function checkPass(p,st){const [s,h]=String(st||'').split('$');if(!s||!h)return false;return teq(hex(await pbk(p,Uint8Array.from(s.match(/../g).map(x=>parseInt(x,16))))),h)}
async function hmac(secret,msg){const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return b64u(new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(msg))))}
async function mkToken(env,u,ph){const pl=u+'|'+(Date.now()+30*864e5)+'|'+String(ph).slice(-8);return b64u(enc.encode(pl))+'.'+await hmac(env.ADMIN_TOKEN,pl)}

// ---------- الجداول الإضافية ----------
let gready=null;
export function gensure(env){
  if(!gready){
    gready=(async()=>{
      const mk=s=>env.DB.prepare(s);
      const [, chk]=await Promise.all([
        env.DB.batch([
          mk('CREATE TABLE IF NOT EXISTS admins(u TEXT PRIMARY KEY,n TEXT,r TEXT,active INTEGER DEFAULT 1,ph TEXT,ts INTEGER)'),
          mk('CREATE TABLE IF NOT EXISTS admin_log(ts INTEGER,u TEXT,a TEXT,x TEXT)'),
          mk('CREATE TABLE IF NOT EXISTS backups(id INTEGER PRIMARY KEY AUTOINCREMENT,ts INTEGER,kind TEXT,by TEXT,log TEXT,size INTEGER,data TEXT)')]),
        mk("SELECT (SELECT COUNT(*) FROM pragma_table_info('reports') WHERE name='status') a,(SELECT COUNT(*) FROM pragma_table_info('feedback') WHERE name='status') b,(SELECT COUNT(*) FROM pragma_table_info('businesses') WHERE name='grp') c,(SELECT COUNT(*) FROM pragma_table_info('businesses') WHERE name='branch') d").first().catch(()=>null)]);
      // أعمدة الحالة تُضاف مرة واحدة فقط لو ناقصة (بدون محاولات فاشلة في كل تشغيل)
      if(chk&&!chk.a)try{await mk("ALTER TABLE reports ADD COLUMN status TEXT DEFAULT ''").run()}catch(e){}
      if(chk&&!chk.b)try{await mk("ALTER TABLE feedback ADD COLUMN status TEXT DEFAULT ''").run()}catch(e){}
      if(chk&&!chk.c)try{await mk("ALTER TABLE businesses ADD COLUMN grp TEXT DEFAULT ''").run()}catch(e){}
      if(chk&&!chk.d)try{await mk("ALTER TABLE businesses ADD COLUMN branch TEXT DEFAULT ''").run()}catch(e){}
    })().catch(e=>{gready=null;throw e});
  }
  return gready;
}

async function auth(env,H,tk){
  try{
    if(!env.ADMIN_TOKEN||!tk)return null;
    const [p,sig]=String(tk).split('.');if(!p||!sig)return null;
    const pl=new TextDecoder().decode(unb64u(p));
    if(!teq(sig,await hmac(env.ADMIN_TOKEN,pl)))return null;
    const [u,exp,ph]=pl.split('|');if(Date.now()>+exp)return null;
    const r=await H.one(env,'SELECT * FROM admins WHERE u=?',u);
    if(!r||!r.active||String(r.ph).slice(-8)!==ph)return null;
    return {u:r.u,n:r.n,r:r.r};
  }catch(e){return null}
}
export const authToken=(env,H,tk)=>auth(env,H,tk);
// حماية من تخمين كلمات السر: 8 محاولات فاشلة / 15 دقيقة لكل IP، و30 لكل اسم مستخدم
let lfReady=null;
async function lfInit(env,H){if(!lfReady)lfReady=H.run(env,'CREATE TABLE IF NOT EXISTS login_fails(k TEXT,ts INTEGER)').then(()=>H.run(env,'CREATE INDEX IF NOT EXISTS ix_login_fails ON login_fails(k,ts)')).catch(e=>{lfReady=null;throw e});return lfReady}
async function loginBlocked(env,H,ip,u){await lfInit(env,H);const from=Date.now()-9e5;
  if(ip){const a=await H.one(env,'SELECT COUNT(*) AS n FROM login_fails WHERE k=? AND ts>?','i'+ip,from);if(a&&a.n>=8)return true}
  if(u){const b=await H.one(env,'SELECT COUNT(*) AS n FROM login_fails WHERE k=? AND ts>?','u'+u,from);if(b&&b.n>=30)return true}
  return false}
async function loginFail(env,H,ip,u){try{await lfInit(env,H);const now=Date.now();if(ip)await H.run(env,'INSERT INTO login_fails(k,ts) VALUES(?,?)','i'+ip,now);if(u)await H.run(env,'INSERT INTO login_fails(k,ts) VALUES(?,?)','u'+u,now);
  if(Math.random()<.05)await H.run(env,'DELETE FROM login_fails WHERE ts<?',now-36e5)}catch(e){}}
async function login(env,H,b,ip){
  if(!env.ADMIN_TOKEN)return {err:'ADMIN_TOKEN غير مضبوط في الـ Worker (wrangler secret put ADMIN_TOKEN)'};
  if(await loginBlocked(env,H,ip,String(b.u||'').trim().toLowerCase().slice(0,30))){await sleep(700);return {err:'محاولات كثيرة خاطئة. جرّب بعد 15 دقيقة.'}}
  let u=String(b.u||'').trim().toLowerCase();const p=String(b.p||'');
  if(!u&&env.ADMIN_TOKEN&&teq(p,env.ADMIN_TOKEN))u='owner'; // مفتاح الإدارة وحده = دخول المالك
  if(!/^[a-z0-9_.-]{3,30}$/.test(u)||!p){await loginFail(env,H,ip,u);await sleep(400);return {err:'اسم المستخدم أو كلمة السر غير صحيحة'}}
  let r=await H.one(env,'SELECT * FROM admins WHERE u=?',u);
  const cnt=(await H.one(env,'SELECT COUNT(*) AS n FROM admins')).n;
  const master=teq(p,env.ADMIN_TOKEN);
  if(master&&(cnt===0||u==='owner')){
    // أول دخول (أو استرجاع): مفتاح الإدارة ADMIN_TOKEN يعمل كلمة سر للمالك
    const ph=await hashPass(p);
    if(r)await H.run(env,"UPDATE admins SET ph=?,r='owner',active=1 WHERE u=?",ph,u);
    else await H.run(env,"INSERT INTO admins(u,n,r,active,ph,ts) VALUES(?,?,?,?,?,?)",u,u==='owner'?'المالك':u,'owner',1,ph,Date.now());
    r=await H.one(env,'SELECT * FROM admins WHERE u=?',u);
  }else if(!r||!r.active||!(await checkPass(p,r.ph))){await loginFail(env,H,ip,u);await sleep(700);return {err:'اسم المستخدم أو كلمة السر غير صحيحة'}}
  await logA(env,H,{u:r.u},'تسجيل دخول','');
  return {ok:1,token:await mkToken(env,r.u,r.ph)};
}
async function logA(env,H,me,a,x){
  try{
    await H.run(env,'INSERT INTO admin_log(ts,u,a,x) VALUES(?,?,?,?)',Date.now(),me.u,a,String(x||'').slice(0,200));
    if(Math.random()<0.02)await H.run(env,'DELETE FROM admin_log WHERE ts<(SELECT ts FROM admin_log ORDER BY ts DESC LIMIT 1 OFFSET 2000)');
  }catch(e){}
}

// ---------- بناء الاستجابة الكاملة ----------
const bcWhen=(t0,rep,now)=>{const P=rep==='daily'?864e5:rep==='weekly'?6048e5:0;let last=0,next=0;if(t0){if(t0<=now){last=P?t0+Math.floor((now-t0)/P)*P:t0;next=P?last+P:0}else next=t0}return {last,next}};
async function buildAll(env,H,me){
  const {all,c,fmt}=H,now=Date.now();
  const [biz,req,rev,rep,fb,ads,noti,cats,views,adm,ign]=await Promise.all([
    all(env,'SELECT rowid AS _id,* FROM businesses ORDER BY rowid'),
    all(env,'SELECT rowid AS _id,* FROM requests ORDER BY rowid DESC LIMIT 300'),
    all(env,'SELECT rowid AS _id,* FROM reviews ORDER BY rowid DESC LIMIT 1500'),
    all(env,'SELECT rowid AS _id,* FROM reports ORDER BY rowid DESC LIMIT 300'),
    all(env,'SELECT rowid AS _id,* FROM feedback ORDER BY rowid DESC LIMIT 300'),
    all(env,'SELECT * FROM ads ORDER BY n'),
    all(env,'SELECT rowid AS _id,* FROM notifications ORDER BY rowid DESC'),
    all(env,'SELECT * FROM categories ORDER BY rowid'),
        all(env,'SELECT business,cnt FROM views'),
    me.r==='owner'?all(env,'SELECT u,n,r,active FROM admins ORDER BY ts'):Promise.resolve([]),
    H.one(env,"SELECT data FROM sync_state WHERE id='dupign'")]);
  let dupIgn=[];try{dupIgn=JSON.parse((ign&&ign.data)||'[]')}catch(e){}
  const o={me,dir:[],req:[],rev:[],rep:[],fb:[],ads:{},bc:[],cats:[],cfg:await H.cfgRead(env),adm:[],views:{},dupIgn};
  biz.forEach(r=>{if(!c(r.name))return;o.dir.push({row:r._id,code:c(r.code),name:c(r.name),cat:c(r.cat),sub:c(r.sub),prof:c(r.prof),address:c(r.address,300),hours:c(r.hours),
    phone1:c(r.phone1),phone2:c(r.phone2),phone3:c(r.phone3),phone4:c(r.phone4),phone5:c(r.phone5),ph1l:c(r.pl1),ph2l:c(r.pl2),ph3l:c(r.pl3),ph4l:c(r.pl4),ph5l:c(r.pl5),
    details:c(r.details,1500),img:c(r.img,500),imgs:c(r.imgs,2000),loc:c(r.location,300),ver:c(r.verified)==='نعم',st:c(r.status),grp:c(r.grp),branch:c(r.branch)})});
  req.forEach(r=>{const s=c(r.status);o.req.push({r:r._id,c:[fmt(r.ts),c(r.name),c(r.category),c(r.address),c(r.phone1),c(r.details,1500),c(r.photo),c(r.phone2),c(r.hours),c(r.sub),c(r.prof),c(r.phone3),c(r.phone4),c(r.phone5)],
    s:s==='تم'?'تمت الموافقة':s,l:c(r.location),g:c(r.imgs,2000),t1:c(r.pl1),t2:c(r.pl2),t3:c(r.pl3),t4:c(r.pl4),t5:c(r.pl5)})});
  rev.forEach(r=>o.rev.push({r:r._id,c:[fmt(r.ts),c(r.business),String(Number(r.stars)||0),c(r.name),c(r.comment,500),c(r.approved)]}));
  rep.forEach(r=>o.rep.push({r:r._id,c:[fmt(r.ts),c(r.business),c(r.reason),c(r.note,500)],s:c(r.status)}));
  fb.forEach(r=>o.fb.push({r:r._id,c:[fmt(r.ts),c(r.kind),c(r.name),c(r.phone),c(r.message,800)],s:c(r.status),k:(c(r.cid)||c(r.uid))?1:0,x:c(r.reply,800),rt:r.reply_ts?fmt(r.reply_ts):''}));
  ads.forEach(a=>{if(a.n>=1&&a.n<=10&&c(a.url))o.ads[a.n]={u:c(a.url,2000),l:c(a.link,2000),t:c(a.type),d:c(a.dims),s:c(a.start),e:c(a.end)}});
  noti.forEach(r=>{const rp=c(r.repeat),t0=H.cairoToMs(r.send_at),w=bcWhen(t0,rp,now);
    o.bc.push({row:r._id,id:String(r._id),t:c(r.title,150),m:c(r.text,2000),w:c(r.send_at),rep:rp,off:!!c(r.paused),last:w.last?fmt(w.last):'',next:w.next?fmt(w.next):''})});
  cats.forEach(r=>{if(c(r.sec))o.cats.push({code:c(r.code),c:[c(r.sec),c(r.sec_icon),c(r.sub),c(r.sub_icon),c(r.prof),c(r.prof_icon)]})});
  views.forEach(r=>{if(c(r.business)&&r.cnt>0)o.views[r.business]=r.cnt});
  adm.forEach(r=>o.adm.push({u:r.u,n:r.n,r:r.r,on:!!r.active}));
  return o;
}

// ---------- الإحصاءات ----------
async function buildStats(env,H){
  const {all:_all,one:_one,fmt}=H;
  const all=async(e,q)=>{try{return await _all(e,q)}catch(x){return[]}},one=async(e,q)=>{try{return await _one(e,q)}catch(x){return null}},now=Date.now(),DAY=864e5,U={};
  const pr=await all(env,'SELECT theme,fs,sort,favs,installed,last_seen FROM prefs');
  U.users=pr.length;U.withFav=0;U.favTotal=0;U.new1=U.new7=U.new30=U.act1=U.act7=U.act30=U.tracked=0;U.theme={};U.fs={};U.sort={};U.favs={};
  const nuDay={},T0=fmt(now).slice(0,10),D7=fmt(now-6*DAY).slice(0,10),D30=fmt(now-29*DAY).slice(0,10);
  pr.forEach(r=>{
    const th=r.theme||'system',fz=String(r.fs==null?2:r.fs),so=r.sort||'rand';
    U.theme[th]=(U.theme[th]||0)+1;U.fs[fz]=(U.fs[fz]||0)+1;U.sort[so]=(U.sort[so]||0)+1;
    let f=[];try{f=JSON.parse(r.favs||'[]')}catch(e){}
    if(f.length){U.withFav++;U.favTotal+=f.length;f.forEach(n=>{U.favs[n]=(U.favs[n]||0)+1})}
    const ins=Number(r.installed)||0,ls=Number(r.last_seen)||0;
    if(ins){const k=fmt(ins).slice(0,10);if(k===T0)U.new1++;if(k>=D7)U.new7++;if(k>=D30)U.new30++;nuDay[k]=(nuDay[k]||0)+1}
    if(ls){U.tracked++;const k=fmt(ls).slice(0,10);if(k===T0)U.act1++;if(k>=D7)U.act7++;if(k>=D30)U.act30++}
  });
  U.rat={};(await all(env,'SELECT business,SUM(stars) s,COUNT(*) n FROM reviews WHERE stars>0 GROUP BY business')).forEach(r=>{U.rat[r.business]=[r.s,r.n]});
  U.ver={};U.ver7={};U.verTotal=0;
  (await all(env,'SELECT ver,last FROM devices')).forEach(r=>{const v=r.ver||'';if(!v)return;U.verTotal++;U.ver[v]=(U.ver[v]||0)+1;if(r.last&&fmt(Number(r.last)).slice(0,10)>=D7)U.ver7[v]=(U.ver7[v]||0)+1});
  U.tap=(await all(env,'SELECT name n,SUM(c) c,SUM(w) w,SUM(m) m,SUM(s) s,SUM(c+w+m+s) t FROM taps GROUP BY name ORDER BY t DESC LIMIT 40'));
  U.lnko=(await all(env,'SELECT k,type t,SUM(cnt) n FROM link_opens GROUP BY k,type ORDER BY n DESC LIMIT 40'));
  U.catsB=(await all(env,'SELECT cat c,SUM(cnt) n FROM cat_views GROUP BY cat ORDER BY n DESC LIMIT 20'));
  const ob=(await one(env,'SELECT COALESCE(SUM(done),0) done,COALESCE(SUM(skip),0) skip FROM onboarding'))||{};U.onb={done:ob.done||0,skip:ob.skip||0};
  U.ntf=(await all(env,"SELECT nid i,MAX(title) t,SUM(cnt) n FROM notif_opens GROUP BY nid ORDER BY n DESC LIMIT 20"));
  U.ads2=(await all(env,'SELECT n,SUM(views) v,SUM(clicks) c FROM ad_stats GROUP BY n ORDER BY n'));
  U.topq=(await all(env,'SELECT q,cnt n FROM searches ORDER BY cnt DESC LIMIT 10'));
  U.nfq=(await all(env,'SELECT q,cnt n,noresult z FROM searches WHERE noresult>0 ORDER BY noresult DESC LIMIT 10'));
  const sq=(await one(env,'SELECT COALESCE(SUM(cnt),0) t,COALESCE(SUM(noresult),0) z FROM searches'))||{};U.sqTotal=sq.t||0;U.sqZero=sq.z||0;
  // الجلسات
  const ss=await all(env,'SELECT day,hour,dow,nw,ret,mins FROM sessions');
  const d7=D7,d30=D30,hh=Array(24).fill(0),dw=Array(7).fill(0),byDay={};
  let nw7=0,rn7=0,nw30=0,rn30=0,tot=0,mins=0;
  ss.forEach(r=>{const n=Number(r.nw)||0,t=Number(r.ret)||0;tot+=n+t;mins+=Number(r.mins)||0;
    if(r.hour>=0&&r.hour<24)hh[r.hour]+=n+t;if(r.dow>=0&&r.dow<7)dw[r.dow]+=n+t;
    if(r.day>=d7){nw7+=n;rn7+=t}if(r.day>=d30){nw30+=n;rn30+=t}
    const o=byDay[r.day]||(byDay[r.day]={sn:0,sr:0});o.sn+=n;o.sr+=t});
  U.sess=tot?{nw7,rn7,nw30,rn30,avgMin:Math.round(mins/tot*10)/10,tot,hh,dw}:null;
  U.daily=[];
  if(ss.length||Object.keys(nuDay).length){
    for(let i=29;i>=0;i--){const d=fmt(now-i*DAY).slice(0,10),o=byDay[d]||{sn:0,sr:0};U.daily.push({d,sn:o.sn,sr:o.sr,nu:nuDay[d]||0})}
  }
  return U;
}

// ---------- الصور / النسخ الاحتياطي ----------
const PHOTO_RE=/\/photo\/([0-9a-f]{32})/g;
async function usedPhotoIds(env,H){
  const used=new Set(),add=s=>{String(s||'').replace(PHOTO_RE,(m,id)=>{used.add(id);return m})};
  for(const [t,cols] of [['businesses',['img','imgs']],['requests',['photo','imgs']],['ads',['url','link']],['settings',['value']]])
    (await H.all(env,`SELECT ${cols.join(',')} FROM ${t}`)).forEach(r=>cols.forEach(k=>add(r[k])));
  return used;
}
async function r2List(env){
  const out=[];let cursor;
  do{const l=await env.MEDIA.list({prefix:'photo/',cursor,limit:1000});l.objects.forEach(o=>out.push({id:o.key.slice(6),ts:o.uploaded.getTime()}));cursor=l.truncated?l.cursor:undefined}while(cursor);
  return out;
}
async function gzipB64(text){
  const cs=new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')));
  const buf=new Uint8Array(await cs.arrayBuffer());let s='';for(let i=0;i<buf.length;i+=8192)s+=String.fromCharCode(...buf.subarray(i,i+8192));return btoa(s);
}
export async function runBackup(env,H,kind,by){
  await gensure(env);
  const tabs=['businesses','categories','ads','settings','updates','notifications','views','requests','reviews','reports','feedback'],snap={},log=[];
  for(const t of tabs){const rows=await H.all(env,`SELECT * FROM ${t}`);snap[t]=rows;log.push(t+': '+rows.length)}
  let data=await gzipB64(JSON.stringify({ts:Date.now(),tables:snap}));
  if(data.length>1900000){delete snap.reviews;delete snap.feedback;delete snap.requests;delete snap.reports;log.push('تم استبعاد الطلبات والتقييمات والرسائل لكبر الحجم');data=await gzipB64(JSON.stringify({ts:Date.now(),tables:snap}))}
  if(data.length>1900000)throw new Error('حجم النسخة أكبر من حد قاعدة البيانات');
  await H.run(env,'INSERT INTO backups(ts,kind,by,log,size,data) VALUES(?,?,?,?,?,?)',Date.now(),kind,by,JSON.stringify(log),data.length,data);
  await H.run(env,'DELETE FROM backups WHERE id NOT IN (SELECT id FROM backups ORDER BY id DESC LIMIT 14)');
  return {ok:1};
}

// ---------- أدوات الدليل ----------
const PH=['phone1','phone2','phone3','phone4','phone5'],PL=['ph1l','ph2l','ph3l','ph4l','ph5l'];
function bizVals(H,d){
  const c=H.c,v=[c(d.name,80),c(d.cat,60),c(d.sub,60),c(d.prof,60),c(d.address,200),c(d.hours,120)];
  PH.forEach(k=>v.push(c(d[k],30)));PL.forEach(k=>v.push(c(d[k],20)));
  v.push(c(d.details,1000),c(d.img,500),c(String(d.imgs||'').split(/[\s|]+/).filter(Boolean).slice(0,10).join('|'),2000),c(d.loc,200),d.ver?'نعم':'',['pin','ad'].includes(d.st)?d.st:'',c(d.grp,80),c(d.branch,80));
  return v;
}
const BCOLS='name,cat,sub,prof,address,hours,phone1,phone2,phone3,phone4,phone5,pl1,pl2,pl3,pl4,pl5,details,img,imgs,location,verified,status,grp,branch'.split(',');
async function moveName(env,H,from,to){
  if(!from||from===to)return;
  await H.run(env,'UPDATE reviews SET business=? WHERE business=?',to,from);
  await H.run(env,'UPDATE reports SET business=? WHERE business=?',to,from);
  const o=await H.one(env,'SELECT cnt FROM views WHERE business=?',from);
  if(o){const n=await H.one(env,'SELECT cnt FROM views WHERE business=?',to);
    if(n){await H.run(env,'UPDATE views SET cnt=cnt+? WHERE business=?',o.cnt,to);await H.run(env,'DELETE FROM views WHERE business=?',from)}
    else await H.run(env,'UPDATE views SET business=? WHERE business=?',to,from)}
}
async function saveBiz(env,H,row,old,d){
  const vals=bizVals(H,d);if(!vals[0])throw new Error('اكتب الاسم أولًا');
  if(row>0){
    const ex=await H.one(env,'SELECT rowid FROM businesses WHERE rowid=?',row);if(!ex)throw new Error('الاسم غير موجود (ربما حُذف)');
    await H.run(env,`UPDATE businesses SET ${BCOLS.map(k=>k+'=?').join(',')} WHERE rowid=?`,...vals,row);
    await moveName(env,H,H.c(old,100),vals[0]);return row;
  }
  const r=await H.run(env,`INSERT INTO businesses(code,${BCOLS.join(',')}) VALUES(${['?',...BCOLS.map(()=>'?')].join(',')})`,H.genCode(),...vals);
  return r.meta&&r.meta.last_row_id;
}
async function batchChunks(env,st){for(let i=0;i<st.length;i+=50)await env.DB.batch(st.slice(i,i+50))}
const newCode=(used,H)=>{let s;do{s=H.genCode()}while(used.has(s));used.add(s);return s};

// ---------- نقطة الدخول ----------
export async function handleGas(env,req,H){
  const url=new URL(req.url),{all,one,run,c,fmt,nz}=H,CORS=H.CORS;
  const J=o=>new Response(JSON.stringify(o),{headers:{...CORS,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
  if(req.method==='GET'){
    const me=await auth(env,H,url.searchParams.get('tk'));
    if(!me||me.r!=='owner')return new Response('forbidden',{status:403});
    const r=await one(env,'SELECT ts,data FROM backups WHERE id=?',+url.searchParams.get('dl')||0);
    if(!r)return new Response('not found',{status:404});
    return new Response(Uint8Array.from(atob(r.data),ch=>ch.charCodeAt(0)),{headers:{'Content-Type':'application/gzip','Content-Disposition':'attachment; filename="backup-'+fmt(r.ts).slice(0,10)+'.json.gz"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  let b;try{b=JSON.parse(await req.text())}catch(e){return J({err:'طلب غير صالح'})}
  const a=String(b.a||'');
  try{
    if(a==='login')return J(await login(env,H,b,req.headers.get('CF-Connecting-IP')||''));
    const me=await auth(env,H,b.t);if(!me)return J({err:'auth'});
    if(!(a in MIN))return J({err:'إجراء غير معروف'});
    if((RK[me.r]||0)<MIN[a])return J({err:'ليست لديك صلاحية لهذا الإجراء'});
    const origin=url.origin,ALL=()=>buildAll(env,H,me),done=async x=>{if(ACT[a])await logA(env,H,me,ACT[a],x);return J(await ALL())};
    switch(a){
      case 'all':return J(await ALL());
      case 'stats':return J(await buildStats(env,H));
      case 'notifyKey':return J({key:''});
      case 'sumNow':case 'sumTrigger':case 'bkTrigger':return J({ok:1});
      case 'syncGet':{const r=await one(env,"SELECT data FROM sync_state WHERE id='autosync'");return J({auto:!(r&&r.data==='off')})}
      case 'syncAuto':await run(env,"INSERT INTO sync_state(id,ts,data) VALUES('autosync',?,?) ON CONFLICT(id) DO UPDATE SET ts=excluded.ts,data=excluded.data",Date.now(),b.on?'on':'off');await logA(env,H,me,'المزامنة التلقائية',b.on?'تشغيل':'إيقاف');return J({auto:!!b.on});
      case 'log':return J({log:(await all(env,'SELECT ts,u,a,x FROM admin_log ORDER BY ts DESC LIMIT 100')).map(r=>({u:r.u,a:r.a,x:r.x,t:fmt(r.ts)}))});
      case 'upload':{
        const mime=String(b.mime||''),data=String(b.data||'');
        if(!/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm))$/.test(mime))throw new Error('نوع الملف غير مدعوم');
        if(!data||data.length>(env.MEDIA?20000000:1900000))throw new Error(env.MEDIA?'الملف أكبر من الحد المسموح (حوالي 14 ميجا).':'الملف أكبر من الحد المسموح (حوالي 1.4 ميجا). صغّره أو استخدم رابطًا مباشرًا.');
        const id=crypto.randomUUID().replace(/-/g,'');
        if(env.MEDIA){
          await env.MEDIA.put('photo/'+id,Uint8Array.from(atob(data),ch=>ch.charCodeAt(0)),{httpMetadata:{contentType:mime}});
          await logA(env,H,me,'رفع ملف',mime);
          return J({ok:1,url:origin+'/photo/'+id});
        }
        await run(env,'INSERT INTO photos(id,ts,data) VALUES(?,?,?)',id,Date.now(),(mime==='image/jpeg'?'':mime+'|')+data);
        await logA(env,H,me,'رفع ملف',mime);
        return J({ok:1,url:origin+'/photo/'+id});
      }
      case 'chpass':{
        const r=await one(env,'SELECT * FROM admins WHERE u=?',me.u),np=String(b.pass||'');
        if(!r||!(await checkPass(String(b.old||''),r.ph)))throw new Error('كلمة السر الحالية غير صحيحة');
        if(np.length<6)throw new Error('كلمة السر الجديدة لازم ٦ أحرف على الأقل');
        const ph=await hashPass(np);await run(env,'UPDATE admins SET ph=? WHERE u=?',ph,me.u);await logA(env,H,me,'تغيير كلمة السر','');
        return J({ok:1,token:await mkToken(env,me.u,ph)});
      }
      // ----- تحويل رابط جوجل ماب (حتى المختصر) إلى إحداثيات -----
      case 'resolveLoc':{
        // يدعم الروابط الطويلة والمختصرة (maps.app.goo.gl / goo.gl/maps) حتى لو الرابط النهائي ما فيهوش إحداثيات صريحة (بيتقرأ من صفحة المكان)
        const okHost=h=>/^(maps\.app\.goo\.gl|goo\.gl|g\.co|([a-z0-9-]+\.)*google\.[a-z.]+)$/i.test(h);
        const R_URL=[/!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/,/@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/,/[?&](?:q|ll|sll|query|destination|daddr|center|markers)=(?:loc:)?(-?\d{1,3}\.\d+)(?:,|\+|%2C)\s*(-?\d{1,3}\.\d+)/i,/\/(?:place|search|dir)\/(-?\d{1,3}\.\d+),\+?(-?\d{1,3}\.\d+)/];
        const R_BODY=[/[?&;](?:center|markers)=(?:[a-z:]+\|)?(-?\d{1,3}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i,...R_URL,/\[null,null,(-?\d{1,3}\.\d{4,}),(-?\d{1,3}\.\d{4,})\]/];
        const pick=(t,R)=>{t=String(t||'').replace(/&amp;/g,'&').replace(/\\u003d/gi,'=').replace(/\\u0026/gi,'&').replace(/\\x3d/gi,'=').replace(/\\x26/gi,'&');
          let d=t;try{d=decodeURIComponent(t)}catch(e){}
          for(const x of[t,d])for(const re of R){const m=x.match(re);if(m){const la=+m[1],lo=+m[2];if(Math.abs(la)<=90&&Math.abs(lo)<=180)return la+', '+lo}}
          return''};
        let u=String(b.url||'').trim();const um=u.match(/https?:\/\/[^\s]+/i);if(um)u=um[0];u=u.slice(0,600);if(!/^https?:\/\//i.test(u))u='https://'+u;
        const HDR={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36','Accept':'text/html,application/xhtml+xml','Accept-Language':'ar,en;q=0.8','Cookie':'CONSENT=YES+cb; SOCS=CAI'};
        let found=pick(u,R_URL);
        for(let i=0;i<8&&!found;i++){
          let h;try{h=new URL(u).hostname}catch(e){throw new Error('رابط غير صالح')}
          if(!okHost(h))throw new Error('الرابط ليس من خرائط جوجل');
          const r=await fetch(u,{redirect:'manual',headers:HDR,signal:AbortSignal.timeout(8000)});
          const lc=r.headers.get('Location');
          if(lc){let nx=new URL(lc,u);
            if(/^consent\./i.test(nx.hostname)&&nx.searchParams.get('continue'))nx=new URL(nx.searchParams.get('continue'));
            u=nx.href;found=pick(u,R_URL);continue}
          const txt=(await r.text()).slice(0,500000);
          found=pick(txt,R_BODY);
          if(!found){const mr=txt.match(/http-equiv=["']refresh["'][^>]*url=([^"'>\s]+)/i)||txt.match(/href=["'](https?:\/\/(?:www\.)?google\.[a-z.]+\/maps[^"']+)/i);
            if(mr){u=new URL(mr[1].replace(/&amp;/g,'&'),u).href;found=pick(u,R_URL);continue}}
          break;
        }
        if(!found)throw new Error('تعذر استخراج الإحداثيات من الرابط — افتحه في المتصفح وانسخ الرابط الطويل، أو حدد الموقع على الخريطة');
        return J({ok:1,loc:found});
      }
      // ----- الدليل -----
      case 'save':await saveBiz(env,H,+b.row||0,b.old,b.d||{});return done(c(b.d&&b.d.name));
      case 'ver':await run(env,"UPDATE businesses SET verified=? WHERE rowid=?",b.v?'نعم':'',+b.row);return done(c(b.old)+(b.v?' (توثيق)':' (إلغاء توثيق)'));
      case 'setSt':await run(env,'UPDATE businesses SET status=? WHERE rowid=?',['pin','ad'].includes(b.v)?b.v:'',+b.row);return done(c(b.old));
      case 'del':await run(env,'DELETE FROM businesses WHERE rowid=?',+b.row);return done(c(b.old));
      case 'dirMerge':{
        const d=b.d||{};await saveBiz(env,H,+b.row,b.old,d);const nm=c(d.name,80);
        for(const x of (Array.isArray(b.del)?b.del:[])){await moveName(env,H,c(x.old,100),nm);if(+x.row)await run(env,'DELETE FROM businesses WHERE rowid=?',+x.row)}
        return done(nm);
      }
      case 'linkBranches':{
        // ربط عدة أنشطة كفروع لمجموعة واحدة (أو فك الربط لو المجموعة فاضية)
        const ids=(Array.isArray(b.rows)?b.rows:[]).map(Number).filter(x=>x>0).slice(0,60),grp=c(b.grp,80),lb=b.labels&&typeof b.labels==='object'?b.labels:{};
        if(ids.length<1)throw new Error('اختر نشاطًا واحدًا على الأقل');
        const st=ids.map(id=>{const l=c(lb[id],80);return l?env.DB.prepare('UPDATE businesses SET grp=?,branch=? WHERE rowid=?').bind(grp,l,id):env.DB.prepare('UPDATE businesses SET grp=? WHERE rowid=?').bind(grp,id)});
        await batchChunks(env,st);return done(grp?grp+' ('+ids.length+')':'فك ربط ('+ids.length+')');
      }
      case 'dupIgn':{
        const r=await one(env,"SELECT data FROM sync_state WHERE id='dupign'");let l=[];try{l=JSON.parse((r&&r.data)||'[]')}catch(e){}
        const k=String(b.key||'').slice(0,300);l=l.filter(x=>x!==k);if(b.on)l.push(k);
        await run(env,"INSERT INTO sync_state(id,ts,data) VALUES('dupign',?,?) ON CONFLICT(id) DO UPDATE SET ts=excluded.ts,data=excluded.data",Date.now(),JSON.stringify(l.slice(-3000)));
        return done('');
      }
      // ----- الوارد -----
      case 'reqDecision':{
        const r=await one(env,'SELECT * FROM requests WHERE rowid=?',+b.row);if(!r)throw new Error('الطلب غير موجود');
        if(b.act==='approve'){await saveBiz(env,H,0,'',b.d||{});await run(env,"UPDATE requests SET status='تمت الموافقة' WHERE rowid=?",+b.row)}
        else await run(env,"UPDATE requests SET status='مرفوض' WHERE rowid=?",+b.row);
        return done(c(b.chk)+(b.act==='approve'?' (قبول)':' (رفض)'));
      }
      case 'revSet':
        if(b.act==='delete')await run(env,'DELETE FROM reviews WHERE rowid=?',+b.row);
        else await run(env,'UPDATE reviews SET approved=? WHERE rowid=?',b.act==='approve'?'نعم':'',+b.row);
        return done(c(b.chk)+' — '+b.act);
      case 'repSet':
        if(b.act==='delete')await run(env,'DELETE FROM reports WHERE rowid=?',+b.row);
        else await run(env,'UPDATE reports SET status=? WHERE rowid=?',b.act==='done'?'تمت':'',+b.row);
        return done(c(b.chk)+' — '+b.act);
      case 'fbSet':
        if(b.act==='delete')await run(env,'DELETE FROM feedback WHERE rowid=?',+b.row);
        else await run(env,'UPDATE feedback SET status=? WHERE rowid=?',b.act==='done'?'مقروء':'',+b.row);
        return done(b.act);
      case 'fbReply':{
        const t=c(b.text,500);await run(env,"UPDATE feedback SET reply=?,reply_ts=?,status=? WHERE rowid=?",t,t?Date.now():0,t?'مقروء':'',+b.row);
        return done(t?'رد':'حذف رد');
      }
      // ----- الإعلانات / الإشعارات / التحديثات -----
      case 'adSet':{
        const n=Math.round(+b.n);if(!(n>=1&&n<=10))throw new Error('رقم إعلان غير صحيح');
        await run(env,'DELETE FROM ads WHERE n=?',n);
        if(c(b.url,2000)){
          if(!/^(https:\/\/|\/photo\/)/i.test(c(b.url,2000))&&!/^https?:\/\//i.test(c(b.url,2000)))throw new Error('رابط الإعلان لازم يبدأ بـ https://');
          await run(env,'INSERT INTO ads(n,url,link,type,dims,start,end) VALUES(?,?,?,?,?,?,?)',n,c(b.url,2000),c(b.link,2000),c(b.type,20),c(b.dims,20),c(b.s,20).replace('T',' '),c(b.e,20).replace('T',' '));
        }
        return done('إعلان '+n);
      }
      case 'bcSet':{
        const title=c(b.title,150);if(!title)throw new Error('اكتب عنوان الإشعار');
        const rep=['daily','weekly'].includes(b.rep)?b.rep:'',when=b.now?fmt(Date.now()):c(String(b.time||'').replace('T',' '),16);
        if(!b.now&&!H.cairoToMs(when))throw new Error('التاريخ والوقت غير صحيح');
        const paused=b.off?'نعم':'';
        if(+b.row>0)await run(env,'UPDATE notifications SET title=?,text=?,send_at=?,repeat=?,paused=? WHERE rowid=?',title,c(b.text,2000),when,rep,paused,+b.row);
        else await run(env,'INSERT INTO notifications(title,text,send_at,repeat,paused) VALUES(?,?,?,?,?)',title,c(b.text,2000),when,rep,paused);
        return done(title);
      }
      case 'bcDel':await run(env,'DELETE FROM notifications WHERE rowid=?',+b.row);return done('');
      case 'cfgSet':{
        const it=b.items||{},st=[];
        for(const [k0,v0] of Object.entries(it)){const k=c(k0,60);if(!/^[a-z0-9_]+$/i.test(k))continue;const v=c(v0,2000);
          st.push(v===''?env.DB.prepare('DELETE FROM settings WHERE key=?').bind(k):env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(k,v))}
        await batchChunks(env,st);return done(Object.keys(it).length+' إعداد');
      }
      // ----- الأقسام -----
      case 'catsInit':{
        if(!(await one(env,'SELECT COUNT(*) AS n FROM categories')).n){
          const used=new Set(),st=[],ins=(x,y,z,w,p,q)=>env.DB.prepare('INSERT INTO categories(sec,sec_icon,sub,sub_icon,prof,prof_icon,code) VALUES(?,?,?,?,?,?,?)').bind(x,y,z,w,p,q,newCode(used,H));
          DEF_CATS.forEach(([s,si,subs])=>{st.push(ins(s,si,'','','',''));(subs||[]).forEach(([sb,sbi,pr])=>{st.push(ins(s,si,sb,sbi,'',''));(pr||[]).forEach(x=>st.push(ins(s,si,sb,sbi,x,'')))})});
          await batchChunks(env,st);
        }
        return done('');
      }
      case 'catAdd':{
        const v=(Array.isArray(b.vals)?b.vals:[]).map(x=>c(x,60));while(v.length<6)v.push('');if(!v[0])throw new Error('اكتب اسم القسم');
        const used=new Set((await all(env,'SELECT code FROM categories')).map(r=>r.code));
        await run(env,'INSERT INTO categories(sec,sec_icon,sub,sub_icon,prof,prof_icon,code) VALUES(?,?,?,?,?,?,?)',...v,newCode(used,H));
        return done(v[0]);
      }
      case 'catRename':{
        const lv=+b.level,from=c(b.from,60),to=c(b.to,60),icon=c(b.icon,20),cat=c(b.cat,60),sub=c(b.sub,60);
        if(!to)throw new Error('اكتب الاسم');
        const eq=(x,y)=>nz(x)===nz(y),rows=await all(env,'SELECT rowid AS _id,* FROM categories'),st=[];
        const cs=env.DB.prepare.bind(env.DB);
        rows.forEach(r=>{
          if(lv===1&&eq(r.sec,from))st.push(cs('UPDATE categories SET sec=?,sec_icon=? WHERE rowid=?').bind(to,icon,r._id));
          else if(lv===2&&eq(r.sec,cat)&&eq(r.sub,from))st.push(cs('UPDATE categories SET sub=?,sub_icon=? WHERE rowid=?').bind(to,icon,r._id));
          else if(lv===3&&eq(r.sec,cat)&&eq(r.sub,sub)&&eq(r.prof,from))st.push(cs('UPDATE categories SET prof=?,prof_icon=? WHERE rowid=?').bind(to,icon,r._id));
        });
        if(b.dir){
          (await all(env,'SELECT rowid AS _id,cat,sub,prof FROM businesses')).forEach(r=>{
            if(lv===1&&eq(r.cat,from))st.push(cs('UPDATE businesses SET cat=? WHERE rowid=?').bind(to,r._id));
            else if(lv===2&&eq(r.cat,cat)&&eq(r.sub,from))st.push(cs('UPDATE businesses SET sub=? WHERE rowid=?').bind(to,r._id));
            else if(lv===3&&eq(r.cat,cat)&&(!sub||eq(r.sub,sub))&&eq(r.prof,from))st.push(cs('UPDATE businesses SET prof=? WHERE rowid=?').bind(to,r._id));
          });
        }
        await batchChunks(env,st);return done(from+' ← '+to);
      }
      case 'catDel':{
        const codes=(Array.isArray(b.codes)?b.codes:[]).map(x=>String(x)),st=codes.map(k=>env.DB.prepare('DELETE FROM categories WHERE code=?').bind(k));
        await batchChunks(env,st);
        const keep=Array.isArray(b.keep)?b.keep:null;
        if(keep&&c(keep[0])&&!(await all(env,'SELECT sec FROM categories')).some(r=>nz(r.sec)===nz(keep[0]))){
          const used=new Set((await all(env,'SELECT code FROM categories')).map(r=>r.code));
          await run(env,"INSERT INTO categories(sec,sec_icon,sub,sub_icon,prof,prof_icon,code) VALUES(?,?,'','','','',?)",c(keep[0],60),c(keep[1],20),newCode(used,H));
        }
        return done(codes.length+' صف');
      }
      // ----- المشرفون -----
      case 'adminSet':{
        const u=String(b.user||'').trim().toLowerCase(),role=['mod','admin','owner'].includes(b.role)?b.role:'mod',nm=c(b.name,40)||u,pass=String(b.pass||'');
        const ex=await one(env,'SELECT * FROM admins WHERE u=?',u),active=b.off?0:1;
        if(b.isNew){
          if(!/^[a-z0-9_.-]{3,30}$/.test(u))throw new Error('اسم المستخدم: حروف إنجليزية وأرقام فقط (٣ أحرف على الأقل)');
          if(ex)throw new Error('اسم المستخدم مستخدم بالفعل');
          if(pass.length<6)throw new Error('كلمة السر لازم ٦ أحرف على الأقل');
          await run(env,'INSERT INTO admins(u,n,r,active,ph,ts) VALUES(?,?,?,?,?,?)',u,nm,role,1,await hashPass(pass),Date.now());
        }else{
          if(!ex)throw new Error('المشرف غير موجود');
          if(u===me.u&&(role!=='owner'||!active))throw new Error('لا يمكنك تغيير صلاحيتك أو إيقاف حسابك');
          if(ex.r==='owner'&&(role!=='owner'||!active)&&(await one(env,"SELECT COUNT(*) AS n FROM admins WHERE r='owner' AND active=1 AND u<>?",u)).n===0)throw new Error('لازم يفضل مالك واحد مفعّل على الأقل');
          await run(env,'UPDATE admins SET n=?,r=?,active=? WHERE u=?',nm,role,active,u);
          if(pass){if(pass.length<6)throw new Error('كلمة السر لازم ٦ أحرف على الأقل');await run(env,'UPDATE admins SET ph=? WHERE u=?',await hashPass(pass),u)}
        }
        return done('@'+u);
      }
      case 'adminDel':{
        const u=String(b.user||'').toLowerCase();if(u===me.u)throw new Error('لا يمكنك حذف حسابك');
        const ex=await one(env,'SELECT r FROM admins WHERE u=?',u);if(!ex)throw new Error('المشرف غير موجود');
        if(ex.r==='owner'&&(await one(env,"SELECT COUNT(*) AS n FROM admins WHERE r='owner' AND active=1 AND u<>?",u)).n===0)throw new Error('لازم يفضل مالك واحد مفعّل على الأقل');
        await run(env,'DELETE FROM admins WHERE u=?',u);return done('@'+u);
      }
      // ----- النسخ الاحتياطي -----
      case 'bkStatus':{
        const fl=await all(env,'SELECT id,ts,kind,by,log,size FROM backups ORDER BY id DESC LIMIT 14'),l=fl[0];
        let lg=[];try{lg=l?JSON.parse(l.log||'[]'):[]}catch(e){}
        return J({last:l?{ts:fmt(l.ts),kind:l.kind,by:l.by,log:lg}:null,trigger:true,photos:(await one(env,'SELECT COUNT(*) AS n FROM photos')).n+(env.MEDIA?(await r2List(env)).length:0),r2:!!env.MEDIA,d1:(await one(env,'SELECT COUNT(*) AS n FROM photos')).n,
          files:fl.map(f=>({n:'نسخة '+fmt(f.ts),d:Math.round((f.size||0)*0.75/1024)+' KB • '+(f.kind||''),u:origin+'/api/gas?dl='+f.id+'&tk='+encodeURIComponent(b.t)}))});
      }
      case 'photosMove':{
        if(!env.MEDIA)throw new Error('الـ bucket غير مربوط (binding MEDIA)');
        const rows=await all(env,'SELECT id,ts,data FROM photos ORDER BY ts LIMIT 5');let moved=0;
        for(const r of rows){
          let pd=String(r.data||''),mime='image/jpeg';const bi=pd.indexOf('|');if(bi>0&&bi<30){mime=pd.slice(0,bi);pd=pd.slice(bi+1)}
          await env.MEDIA.put('photo/'+r.id,Uint8Array.from(atob(pd),ch=>ch.charCodeAt(0)),{httpMetadata:{contentType:mime}});
          if(!(await env.MEDIA.head('photo/'+r.id)))throw new Error('فشل التحقق من الصورة '+r.id.slice(0,8));
          await run(env,'DELETE FROM photos WHERE id=?',r.id);moved++;
        }
        const left=(await one(env,'SELECT COUNT(*) AS n FROM photos')).n;
        if(moved&&!left)await logA(env,H,me,ACT.photosMove,'اكتمل');
        return J({ok:1,moved,remaining:left});
      }
      case 'bkRun':await runBackup(env,H,'يدوي',me.u);await logA(env,H,me,ACT.bkRun,'');return J({ok:1});
      case 'bkScan':case 'bkClean':{
        const used=await usedPhotoIds(env,H),old=Date.now()-7*864e5;
        const rows=await all(env,'SELECT id,ts FROM photos'),r2=env.MEDIA?await r2List(env):[];
        const unused=[...rows.map(r=>({...r,r2:0})),...r2.map(r=>({...r,r2:1}))].filter(r=>!used.has(r.id)&&r.ts<old);
        if(a==='bkClean'){const du=unused.filter(r=>!r.r2),ru=unused.filter(r=>r.r2);
          for(let i=0;i<du.length;i+=50)await env.DB.batch(du.slice(i,i+50).map(r=>env.DB.prepare('DELETE FROM photos WHERE id=?').bind(r.id)));
          for(let i=0;i<ru.length;i+=500)await env.MEDIA.delete(ru.slice(i,i+500).map(r=>'photo/'+r.id));await logA(env,H,me,ACT.bkClean,unused.length+' صورة')}
        return J({res:{found:rows.length+r2.length,deleted:unused.length,remaining:0,names:unused.slice(0,20).map(r=>r.id.slice(0,8)+'… ('+fmt(r.ts).slice(0,10)+')')}});
      }
    }
    return J({err:'إجراء غير معروف'});
  }catch(e){return J({err:String(e&&e.message||e)})}
}
