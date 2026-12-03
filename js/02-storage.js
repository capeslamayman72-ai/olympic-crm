/* ================= STORAGE LAYER =================
   بيشتغل في 3 حالات:
   1) جوّه Claude artifact  -> window.storage (متزامن بين الأجهزة)
   2) متصفح عادي            -> IndexedDB (محلي على الجهاز)
   3) fallback أخير         -> localStorage
================================================== */
const Store = (function(){
  let mode = 'unknown';
  let dbPromise = null;
  let cloud = null;          /* {url, key} */
  let pendingSync = false;   /* في تعديلات محلية لسه ما اترفعتش */

  function cloudConfig(){
    let cfg = (window.CRM_CONFIG || {});
    /* إعداد محلي على الجهاز بيغلب الملف — مفيد للتجربة قبل الرفع */
    try{
      const ov = localStorage.getItem('crm-cloud');
      if(ov){ const o = JSON.parse(ov); if(o && o.url && o.key) cfg = o; }
    }catch(e){}
    if(cfg && cfg.url && cfg.key){
      return {url: String(cfg.url).replace(/\/+$/,''), key: String(cfg.key)};
    }
    return null;
  }
  let authToken = null;              /* JWT بتاع المستخدم الحالي */
  let authBroken = false;            /* الجلسة باطلة — الكتابة بترفض */
  let onTokenExpired = null;         /* دالة بتحاول تجدد التوكن */

  /* Supabase عندها نوعين مفاتيح:
     • القديم (anon) وهو JWT بيبدأ بـ eyJ
     • الجديد (publishable) وهو مش JWT وبيبدأ بـ sb_publishable_
     المفتاح الجديد لازم يتبعت في apikey بس — لو اتبعت كـ Bearer السيرفر بيرفضه. */
  function cloudHeaders(){
    const h = {'apikey': cloud.key, 'Content-Type': 'application/json'};
    if(authToken) h['Authorization'] = 'Bearer ' + authToken;
    return h;
  }
  /* أي طلب بيرجع 401 معناه التوكن خلص — نجدده ونعيد المحاولة مرة واحدة */
  async function authedFetch(url, opts, retried){
    const r = await fetch(url, opts);
    if(r.status === 401 && !retried && onTokenExpired){
      const ok = await onTokenExpired();
      if(ok){
        opts.headers = Object.assign({}, opts.headers, {'Authorization': 'Bearer ' + authToken});
        return await authedFetch(url, opts, true);
      }
    }
    return r;
  }
  /* فحص إن السيرفر موجود ورادّ — أي رد HTTP كفاية حتى لو 401،
     لأن الرفض من غير تسجيل دخول ده السلوك الصح أمنياً */
  async function cloudPing(){
    const r = await fetch(cloud.url + '/rest/v1/crm_kv?select=key&limit=1', {headers: cloudHeaders()});
    return r.status > 0;
  }
  async function cloudGet(key){
    const r = await authedFetch(cloud.url + '/rest/v1/crm_kv?select=value&key=eq.' + encodeURIComponent(key), {headers: cloudHeaders()});
    if(!r.ok) throw new Error('cloud get ' + r.status);
    const rows = await r.json();
    return rows.length ? rows[0].value : null;
  }
  /* رفض الصلاحيات ≠ انقطاع النت. الأول معناه مش مسجل دخول، التاني بس اللي يخلينا أوفلاين */
  function isAuthError(e){ return /\b(401|403)\b/.test(e && e.message || ''); }
  async function cloudSet(key, value){
    const r = await authedFetch(cloud.url + '/rest/v1/crm_kv', {
      method: 'POST',
      headers: Object.assign(cloudHeaders(), {'Prefer': 'resolution=merge-duplicates,return=minimal'}),
      body: JSON.stringify([{key, value, updated_at: new Date().toISOString()}])
    });
    if(!r.ok) throw new Error('cloud set ' + r.status + ' ' + (await r.text()).slice(0,120));
    return true;
  }

  function hasArtifactStorage(){
    return typeof window !== 'undefined' && window.storage
      && typeof window.storage.get === 'function'
      && typeof window.storage.set === 'function';
  }
  function openDB(){
    if(dbPromise) return dbPromise;
    dbPromise = new Promise((res, rej)=>{
      let req;
      try{ req = indexedDB.open('olympic-crm', 1); }
      catch(e){ rej(e); return; }
      req.onupgradeneeded = ()=>{ req.result.createObjectStore('kv'); };
      req.onsuccess = ()=> res(req.result);
      req.onerror   = ()=> rej(req.error);
    });
    return dbPromise;
  }
  async function idbGet(key){
    const db = await openDB();
    return new Promise((res, rej)=>{
      const tx = db.transaction('kv','readonly');
      const r = tx.objectStore('kv').get(key);
      r.onsuccess = ()=> res(r.result === undefined ? null : r.result);
      r.onerror   = ()=> rej(r.error);
    });
  }
  async function idbSet(key, val){
    const db = await openDB();
    return new Promise((res, rej)=>{
      const tx = db.transaction('kv','readwrite');
      tx.objectStore('kv').put(val, key);
      tx.oncomplete = ()=> res(true);
      tx.onerror    = ()=> rej(tx.error);
    });
  }

  /* التخزين المحلي — بيشتغل دايماً كنسخة احتياطية حتى في وضع السحابة */
  let localMode = 'idb';
  async function localGet(key){
    try{
      if(localMode !== 'idb') return localStorage.getItem(key);
      return await withTimeout(idbGet(key), 5000, null);
    }catch(e){ return null; }
  }
  async function localSet(key, value){
    try{
      if(localMode === 'idb') return await withTimeout(idbSet(key, value).then(()=>true), 5000, false);
      localStorage.setItem(key, value); return true;
    }catch(e){ return false; }
  }

  /* أي عملية تخزين ممكن تعلّق (قاعدة بيانات مقفولة، نت واقف) — نحطّ لها مهلة
     عشان البرنامج يفتح دايماً بدل ما يفضل على شاشة بيضا */
  function withTimeout(p, ms, fallback){
    return Promise.race([
      Promise.resolve(p).catch(()=>fallback),
      new Promise(res => setTimeout(()=>res(fallback), ms))
    ]);
  }

  async function detect(){
    /* 1) قاعدة بيانات مشتركة (Supabase) */
    const cfg = cloudConfig();
    const idbOk = await withTimeout(idbSet('__probe__', 1).then(()=>true), 3000, false);
    localMode = idbOk ? 'idb' : 'ls';
    if(cfg){
      cloud = cfg;
      try{
        const ok = await withTimeout(cloudPing(), 8000, null);
        if(ok === null) throw new Error('timeout');
        mode = 'cloud';
        return mode;
      }catch(e){
        console.warn('cloud unreachable, using local', e);
        cloud = cfg;         /* نحتفظ بالإعداد ونحاول تاني بعدين */
        mode = 'cloud-offline';
        return mode;
      }
    }
    /* 2) داخل Claude artifact */
    if(hasArtifactStorage()){
      try{ await window.storage.get('__probe__', true); mode = 'artifact'; return mode; }
      catch(e){ /* نكمل */ }
    }
    /* 3) محلي */
    mode = localMode;
    return mode;
  }

  async function retryCloud(){
    if(!cloud) return false;
    try{ await cloudPing(); mode = 'cloud'; return true; }
    catch(e){ mode = 'cloud-offline'; return false; }
  }

  return {
    get mode(){ return mode; },
    get pending(){ return pendingSync; },
    get authBroken(){ return authBroken; },
    clearAuthBroken(){ authBroken = false; },
    get cloudUrl(){ return cloud ? cloud.url : null; },
    get anonKey(){ return cloud ? cloud.key : null; },
    get token(){ return authToken; },
    hasCloudConfig(){ return !!cloudConfig(); },
    setAuthToken(t){ authToken = t || null; },
    setTokenRefresher(fn){ onTokenExpired = fn; },
    /* طلب REST عام على أي جدول (profiles / invites) بتوكن المستخدم */
    async rest(path, opts){
      if(!cloud) throw new Error('no cloud');
      const o = Object.assign({}, opts || {});
      o.headers = Object.assign({}, cloudHeaders(), o.headers || {});
      const r = await authedFetch(cloud.url + '/rest/v1/' + path, o);
      const txt = await r.text();
      if(!r.ok) throw new Error(r.status + ' ' + txt.slice(0, 200));
      return txt ? JSON.parse(txt) : null;
    },
    /* طلب على نظام المصادقة نفسه */
    async auth(path, body, method){
      if(!cloud) throw new Error('no cloud');
      const r = await fetch(cloud.url + '/auth/v1/' + path, {
        method: method || 'POST',
        headers: cloudHeaders(),
        body: body ? JSON.stringify(body) : undefined
      });
      const txt = await r.text();
      let j = null;
      try{ j = txt ? JSON.parse(txt) : null; }catch(e){}
      if(!r.ok){
        const msg = (j && (j.error_description || j.msg || j.message || j.error)) || ('HTTP ' + r.status);
        const err = new Error(msg); err.status = r.status; err.body = j;
        throw err;
      }
      return j;
    },
    detect,
    retryCloud,
    async get(key){
      try{
        if(mode === 'cloud'){
          try{
            const v = await cloudGet(key);
            if(v !== null) localSet(key, v);      /* نسخة محلية للأوفلاين */
            return v;
          }catch(e){
            if(isAuthError(e)) authBroken = true;
            else mode = 'cloud-offline';
            return await localGet(key);
          }
        }
        if(mode === 'cloud-offline') return await localGet(key);
        if(mode === 'artifact'){
          const r = await window.storage.get(key, true);
          return r && r.value ? r.value : null;
        }
        return await localGet(key);
      }catch(e){ console.error('store.get', key, e); return null; }
    },
    async set(key, value){
      try{
        if(mode === 'cloud' || mode === 'cloud-offline'){
          await localSet(key, value);             /* الحفظ المحلي الأول دايماً */
          try{
            await cloudSet(key, value);
            mode = 'cloud'; pendingSync = false; authBroken = false;
            return true;
          }catch(e){
            /* ❌ ممنوع نقول إنها اتحفظت وهي اترفضت.
               الجلسة بتبطل لما جهاز تاني يجدّد نفس الحساب. */
            pendingSync = true;
            if(isAuthError(e)){
              authBroken = true;
              console.error('cloud write REJECTED (session invalid)', e.message);
            }else{
              mode = 'cloud-offline';
            }
            return true;   /* البيانات متحفوظة محلياً ومستنية الرفع */
          }
        }
        if(mode === 'artifact'){ await window.storage.set(key, value, true); return true; }
        return await localSet(key, value);
      }catch(e){ console.error('store.set', key, e); return false; }
    },
    /* رفع كل البيانات المحلية للسحابة — بيتنادى لما النت يرجع */
    /* ⚠️ مهم: لازم ندمج مع اللي على السيرفر قبل الرفع.
       الكتابة المباشرة كانت بتمسح شغل الأجهزة التانية. */
    async pushLocal(keys, mergers){
      if(!cloud) return false;
      let ok = true;
      for(const k of keys){
        const localVal = await localGet(k);
        if(localVal == null) continue;
        let finalVal = localVal;
        const merge = mergers && mergers[k];
        if(merge){
          let remoteVal = null;
          try{ remoteVal = await cloudGet(k); }
          catch(e){ ok = false; continue; }   /* مقدرناش نقرأ؟ ما نكتبش أبداً */
          try{ finalVal = merge(remoteVal, localVal); }
          catch(e){ ok = false; continue; }
        }
        try{ await cloudSet(k, finalVal); }catch(e){ ok = false; }
      }
      if(ok){ pendingSync = false; mode = 'cloud'; }
      return ok;
    },
    /* قراءة بتوضّح هل نجحت فعلاً ولا رجعت من النسخة المحلية */
    async getChecked(key){
      try{
        if(mode === 'cloud'){
          try{
            const v = await cloudGet(key);
            if(v !== null) localSet(key, v);
            return {ok:true, fromCloud:true, value:v};
          }catch(e){
            if(isAuthError(e)) authBroken = true;
            else mode = 'cloud-offline';
            return {ok:false, fromCloud:false, value: await localGet(key)};
          }
        }
        if(mode === 'cloud-offline') return {ok:false, fromCloud:false, value: await localGet(key)};
        if(mode === 'artifact'){
          const r = await window.storage.get(key, true);
          return {ok:true, fromCloud:true, value: (r && r.value) ? r.value : null};
        }
        return {ok:true, fromCloud:false, value: await localGet(key)};
      }catch(e){ return {ok:false, fromCloud:false, value:null}; }
    },
    async testCloud(url, key){
      const prev = cloud;
      cloud = {url: String(url).replace(/\/+$/,''), key: String(key)};
      try{
        const r = await fetch(cloud.url + '/rest/v1/crm_kv?select=key&limit=1', {headers: cloudHeaders()});
        const txt = await r.text();
        /* 401/403 = السيرفر شغال والحماية مفعّلة (ده المطلوب) */
        if(r.ok || r.status === 401 || r.status === 403) return {ok:true, secured: !r.ok};
        cloud = prev;
        return {ok:false, error: 'HTTP ' + r.status + ' — ' + txt.slice(0,150)};
      }catch(e){ cloud = prev; return {ok:false, error: e.message}; }
    },
    label(){
      if(mode === 'cloud')         return 'متصل بقاعدة البيانات المشتركة — كل أجهزة الفريق بتشوف نفس البيانات';
      if(mode === 'cloud-offline') return 'مفيش اتصال بالسيرفر دلوقتي — بتشتغل محلياً والتعديلات هترفع أول ما النت يرجع';
      if(mode === 'artifact')      return 'التخزين المشترك مفعّل — البيانات متزامنة بين كل أجهزة الفريق';
      if(mode === 'idb')           return 'تخزين محلي على هذا الجهاز فقط — خُد نسخة احتياطية بانتظام';
      return 'تخزين محلي محدود (localStorage) — الملاحظات الصوتية قد لا تُحفَظ';
    },
    isShared(){ return mode === 'cloud' || mode === 'artifact'; },
    isCloud(){ return mode === 'cloud' || mode === 'cloud-offline'; }
  };
})();

/* ---------- state ---------- */
let data = {};
let accounts = {owner:null, sales:[]};
let currentUser = null;
let authMode = 'login';
let currentSection = null;
let navStack = [];
let statsScope = null;
let exportScope = null;
let periodMode = 'all';
let searchTerm = '';
let statusFilter = 'all';
let editingId = null;
let selectedStatus = 'new';
let autoTimer = null;
let mediaRecorder = null;
let audioChunks = [];
let recording = false;
let recordStartedAt = 0;
let recordTicker = null;
let recordHardStop = null;
let recordCancelled = false;
let currentVoiceNotes = [];

/* activity filters */
let actPeriod = 'today', actAgent = 'all', actMethod = 'all', actSearch = '';
/* export filters */
let expStatuses = new Set(), expSections = new Set(), expDedup = true;
let contactMethodSel = 'call';

const $ = id => document.getElementById(id);

/* ---------- utils ---------- */
function uid(p){ return (p||'l') + Date.now().toString(36) + Math.random().toString(36).slice(2,7); }
function genPassword(len){
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const buf = new Uint32Array(len);
  (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(buf) : buf.forEach((_,i)=>buf[i]=Math.floor(Math.random()*1e9));
  for(let i=0;i<len;i++) out += chars[buf[i] % chars.length];
  return out;
}
function fmtDateTime(ts){
  const d = new Date(ts);
  const dateStr = d.toLocaleDateString('ar-EG', {weekday:'long', year:'numeric', month:'long', day:'numeric'});
  const timeStr = d.toLocaleTimeString('ar-EG', {hour:'2-digit', minute:'2-digit'});
  return dateStr + ' — ' + timeStr;
}
function fmtShort(ts){
  const d = new Date(ts);
  return d.toLocaleDateString('ar-EG',{day:'numeric',month:'short'}) + ' ' +
         d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'});
}
function relTime(ts){
  const diff = Date.now() - ts;
  const m = Math.floor(diff/60000);
  if(m < 1)  return 'دلوقتي';
  if(m < 60) return 'من ' + m + ' دقيقة';
  const h = Math.floor(m/60);
  if(h < 24) return 'من ' + h + ' ساعة';
  const dd = Math.floor(h/24);
  if(dd === 1) return 'من يوم';
  if(dd < 30) return 'من ' + dd + ' يوم';
  const mo = Math.floor(dd/30);
  return 'من ' + mo + ' شهر';
}
function fmtDur(sec){
  const m = Math.floor(sec/60), s = Math.floor(sec%60);
  return m + ':' + String(s).padStart(2,'0');
}
function escapeHtml(str){
  return String(str==null?'':str).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
/* توحيد الحروف العربية والأرقام عشان البحث يشتغل صح */
function normAr(s){
  return String(s||'')
    .replace(/[ً-ْـ]/g,'')
    .replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
    .replace(/\s+/g,' ').trim().toLowerCase();
}
function toEnDigits(s){
  return String(s||'')
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0));
}
function digitsOnly(s){ return toEnDigits(s).replace(/\D/g,''); }
/* المفتاح اللي بنقارن بيه رقمين لو نفس الرقم بصيغ مختلفة */
function phoneKey(phone){
  let p = digitsOnly(phone);
  if(p.startsWith('0020')) p = p.slice(4);
  else if(p.startsWith('20') && p.length > 11) p = p.slice(2);
  if(p.startsWith('0')) p = p.slice(1);
  return p;
}
function normalizeForWhatsapp(phone){
  const k = phoneKey(phone);
  return k ? ('20' + k) : '';
}
function intlPhone(phone){
  const k = phoneKey(phone);
  return k ? ('+20' + k) : '';
}
/* شكل محلي موحّد 01xxxxxxxxx مهما كانت الصيغة المسجلة */
function localPhone(phone){
  const k = phoneKey(phone);
  return k ? ('0' + k) : toEnDigits(phone);
}
function telHref(phone){ return 'tel:' + toEnDigits(phone).replace(/[^\d+]/g,''); }

function toast(msg){
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(()=> el.classList.remove('show'), 2200);
}
function copyText(text, okMsg){
  const done = ()=> toast(okMsg || 'اتنسخ ✅');
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(done).catch(()=>fallbackCopy(text, done));
  }else{ fallbackCopy(text, done); }
}
function fallbackCopy(text, done){
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position='fixed'; ta.style.opacity='0';
  document.body.appendChild(ta); ta.select();
  try{ document.execCommand('copy'); done(); }
  catch(e){ toast('مقدرتش أنسخ تلقائي — انسخ يدوي من القائمة'); }
  document.body.removeChild(ta);
}
function downloadText(filename, text, mime){
  const blob = new Blob(['﻿' + text], {type:(mime||'text/plain')+';charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
}
function phoneIcon(){ return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.9 21 3 13.1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.5.1.4 0 .8-.2 1L6.6 10.8z" fill="currentColor"/></svg>'; }
function smsIcon(){ return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H8l-4.6 3.5A0.5 0.5 0 0 1 2.6 20V5a1 1 0 0 1 1-1z" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round"/><path d="M7 9h10M7 12.5h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'; }
function waIcon(){ return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 2C6.5 2 2 6.5 2 12c0 1.8.5 3.5 1.3 5L2 22l5.2-1.4c1.4.8 3.1 1.2 4.8 1.2 5.5 0 10-4.5 10-10S17.5 2 12 2zm5.9 14.3c-.2.7-1.4 1.4-2 1.4-.5.1-1.1.1-1.8-.1-.4-.1-1-.3-1.7-.6-3-1.3-4.9-4.3-5.1-4.5-.1-.2-1.2-1.6-1.2-3.1s.8-2.2 1.1-2.5c.3-.3.6-.4.8-.4h.6c.2 0 .5 0 .7.5.3.7.9 2.2 1 2.4.1.2.1.4 0 .6-.1.2-.2.3-.3.5-.2.2-.3.3-.5.5-.2.2-.3.4-.1.7.2.3.9 1.5 1.9 2.4 1.3 1.2 2.4 1.5 2.8 1.7.3.1.5.1.7-.1.2-.2.8-.9 1-1.2.2-.3.4-.2.7-.1.3.1 1.8.9 2.1 1 .3.2.5.2.6.4.1.2.1.9-.1 1.6z" fill="currentColor"/></svg>'; }

