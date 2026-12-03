/* ================= ربط قاعدة البيانات المشتركة ================= */
/* في وضع المصادقة السحابية الحسابات بتتخزن في Supabase Auth نفسه،
   فمابنرفعش ملف الحسابات المحلي (اللي فيه كلمات مرور نصية) للسيرفر */
const ALL_KEYS = ()=> (cloudAuthActive() ? [LEADS_KEY, SECTIONS_KEY, SETTINGS_KEY]
                                         : [LEADS_KEY, ACCOUNTS_KEY, SECTIONS_KEY, SETTINGS_KEY])
  .concat(allLeads().filter(l=>l.voiceCount>0).map(l=>VOICE_PREFIX + l.id)).concat(EXTRA_KEYS).concat(liveSchedImgs().map(x=>SCHEDIMG_PREFIX + x.id));

/* قواعد الدمج وقت الرفع — من غيرها الرفع بيمسح شغل الأجهزة التانية */
function pushMergers(){
  const m = {};
  m[LEADS_KEY] = function(remoteRaw, localRaw){
    let r = {}, l = {};
    try{ r = remoteRaw ? migrate(JSON.parse(remoteRaw)) : {}; }catch(e){}
    try{ l = localRaw  ? migrate(JSON.parse(localRaw))  : {}; }catch(e){}
    return JSON.stringify(mergeData(r, l));
  };
  allLeads().filter(function(x){ return x.voiceCount > 0; }).forEach(function(x){
    m[VOICE_PREFIX + x.id] = function(remoteRaw, localRaw){
      let r = [], l = [];
      try{ r = remoteRaw ? JSON.parse(remoteRaw) : []; }catch(e){}
      try{ l = localRaw  ? JSON.parse(localRaw)  : []; }catch(e){}
      return JSON.stringify(mergeById(r, l));
    };
  });
  return extraMergers(m);
}

function renderCloudPanel(){
  const box = $('cloudStatus');
  const cfgFile = (window.CRM_CONFIG||{});
  let ov = null;
  try{ ov = JSON.parse(localStorage.getItem('crm-cloud')||'null'); }catch(e){}
  const src = ov ? 'محفوظ على الجهاز ده' : ((cfgFile.url||cfgFile.supabaseUrl) ? 'من ملف config.js' : '');

  if(Store.mode === 'cloud'){
    box.style.background = '#EAF7EF'; box.style.color = 'var(--green)';
    box.textContent = '✅ متصل بقاعدة البيانات المشتركة — ' + src;
  }else if(Store.mode === 'cloud-offline'){
    box.style.background = '#FFF4E0'; box.style.color = '#A9700F';
    box.textContent = '⚠️ الإعدادات موجودة بس مفيش اتصال بالسيرفر — بتشتغل محلياً';
  }else{
    box.style.background = '#FBEAEA'; box.style.color = 'var(--danger)';
    box.textContent = '❌ مش متصل — كل جهاز بيحفظ بياناته لوحده';
  }
  $('cloudUrl').value = (ov && ov.url) || cfgFile.url || cfgFile.supabaseUrl || '';
  $('cloudKey').value = (ov && ov.key) || cfgFile.key || cfgFile.supabaseKey || '';
  $('cloudPushBtn').style.display = Store.isCloud() ? 'block' : 'none';
}
async function testAndSaveCloud(){
  const url = $('cloudUrl').value.trim();
  const key = $('cloudKey').value.trim();
  if(!url || !key){ toast('اكتب الـ URL والـ key'); return; }
  if(!/^https:\/\/.+\.supabase\.co\/?$/i.test(url) && !confirm('الـ URL شكله مش زي روابط Supabase المعتادة. تحب تكمّل؟')) return;
  toast('جاري الاختبار...');
  const r = await Store.testCloud(url, key);
  if(!r.ok){
    alert('فشل الاتصال:\n' + r.error + '\n\nراجع:\n• الـ URL والـ key صح\n• جدول crm_kv اتعمل\n• سياسة الوصول (Policy) اتفعّلت');
    return;
  }
  localStorage.setItem('crm-cloud', JSON.stringify({url, key}));
  await Store.detect();
  $('storageNote').textContent = Store.label();
  $('storageDot').className = 'dot' + (Store.isShared() ? '' : ' warn');
  renderCloudPanel();
  if(confirm('الاتصال نجح ✅\n\nتحب ترفع بيانات الجهاز ده للسيرفر دلوقتي؟\n(لو ده أول جهاز، اضغط موافق)')){
    await pushLocalToCloud();
  }else{
    await reloadEverything();
  }
}
/* 🚑 استرجاع: بيدمج نسخة الجهاز (الذاكرة + المحلي) مع السيرفر ويرفع الاتحاد.
   بيضيف بس — مستحيل يمسح. */
async function rescueMissingData(){
  if(!Store.isCloud()){ toast('الاسترجاع بيشتغل في وضع السحابة بس'); return; }
  toast('جاري الفحص...');
  try{
    const res = await Store.getChecked(LEADS_KEY);
    if(!res.ok){
      alert('مقدرناش نقرأ من السيرفر دلوقتي.\n\nاتأكد إن النت شغال وجرّب تاني.');
      return;
    }
    let server = {};
    if(res.value){ try{ server = migrate(JSON.parse(res.value)); }catch(e){} }

    const union = mergeData(server, data);
    const nServer = countLeads(server);
    const nUnion  = countLeads(union);
    const added   = nUnion - nServer;

    if(added <= 0){
      alert('الجهاز ده مفيهوش أي متقدمين زيادة عن السيرفر.\n\n' +
            'على السيرفر: ' + nServer + ' متقدم\n' +
            'على الجهاز ده: ' + countLeads(data) + '\n\n' +
            'جرّب من جهاز تاني لسه شايف الأسماء الناقصة.');
      return;
    }

    /* نعرض أسماء اللي هيترجعوا */
    const serverIds = {};
    Object.keys(server).forEach(function(k){ (server[k]||[]).forEach(function(l){ serverIds[l.id]=1; }); });
    const names = [];
    Object.keys(union).forEach(function(k){
      (union[k]||[]).forEach(function(l){ if(!serverIds[l.id] && !l.deletedAt) names.push(l.name || l.phone || '—'); });
    });

    if(!confirm('🚑 لقينا ' + added + ' متقدم على الجهاز ده مش موجودين على السيرفر:\n\n' +
                names.slice(0,25).join('\n') + (names.length > 25 ? '\n... و' + (names.length-25) + ' غيرهم' : '') +
                '\n\nنرجّعهم للسيرفر؟ (مفيش حاجة هتتمسح)')) return;

    data = union;
    const ok = await Store.set(LEADS_KEY, JSON.stringify(data));
    if(!ok){ alert('فشل الرفع. جرّب تاني.'); return; }
    renderHome();
    alert('✅ اترجّع ' + added + ' متقدم للسيرفر.\n\n' +
          'الإجمالي دلوقتي: ' + countLeads(data) + '\n\n' +
          'قول لباقي الفريق يقفلوا التطبيق ويفتحوه تاني.');
  }catch(e){
    alert('حصل خطأ أثناء الاسترجاع:\n' + (e.message||e));
  }
}

/* 🔍 فحص شامل: بيدوّر على أي أثر لمتقدمين مش موجودين في البيانات الحالية
   — من رسايل الشات، ومن مفاتيح الملاحظات الصوتية اليتيمة. */
async function forensicScan(){
  const box = $('forensicOut');
  box.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:8px;">جاري الفحص...</div>';
  const report = [];
  const add = (t)=> report.push(t);

  try{
    /* ---- 1) الوضع الحالي ---- */
    const res = await Store.getChecked(LEADS_KEY);
    if(!res.ok){
      box.innerHTML = '<div style="color:var(--danger);font-size:12.5px;padding:8px;">مقدرناش نقرا من السيرفر. اتأكد من النت وجرّب تاني.</div>';
      return;
    }
    let srv = {};
    if(res.value){ try{ srv = migrate(JSON.parse(res.value)); }catch(e){} }

    const known = {};
    let total=0, active=0, enrolled=0, deleted=0;
    Object.keys(srv).forEach(function(sid){
      (srv[sid]||[]).forEach(function(l){
        known[l.id] = l; total++;
        if(l.deletedAt) deleted++;
        else if(l.enrolledAt) enrolled++;
        else active++;
      });
    });
    add('📊 الموجود على السيرفر دلوقتي:');
    add('   الإجمالي: ' + total);
    add('   نشطين: ' + active + ' | ملتحقين: ' + enrolled + ' | محذوفين: ' + deleted);

    if(deleted || enrolled){
      add('');
      add('💡 في ' + (deleted+enrolled) + ' متقدم مخفيين (محذوفين/ملتحقين).');
      add('   دول موجودين وممكن نرجّعهم للقوايم لو ده اللي ناقص.');
    }

    /* ---- 2) آثار في رسايل الشات ---- */
    const found = {};
    try{
      const msgs = await Store.rest('chat_messages?select=lead_ref,created_at,author_name&limit=1000') || [];
      msgs.forEach(function(m){
        const r = m.lead_ref;
        if(r && r.id && !known[r.id] && !found[r.id]){
          found[r.id] = {id:r.id, name:r.name, phone:r.phone, sec:r.sec, src:'الشات'};
        }
      });
      add('');
      add('💬 رسايل الشات: اتفحص ' + msgs.length + ' رسالة');
    }catch(e){ add(''); add('💬 مقدرناش نقرا الشات: ' + (e.message||'').slice(0,60)); }

    /* ---- 3) مفاتيح ملاحظات صوتية يتيمة ---- */
    let orphanVoice = [];
    try{
      const keys = await Store.rest('crm_kv?select=key&limit=5000') || [];
      keys.forEach(function(row){
        const k = row.key || '';
        if(k.indexOf(VOICE_PREFIX) === 0){
          const id = k.slice(VOICE_PREFIX.length);
          if(!known[id]) orphanVoice.push(id);
        }
      });
      add('🎙️ مفاتيح التخزين: ' + keys.length + ' | ملاحظات صوتية ليتامى: ' + orphanVoice.length);
    }catch(e){ add('🎙️ مقدرناش نقرا قائمة المفاتيح: ' + (e.message||'').slice(0,60)); }

    const cands = Object.values(found);
    add('');
    if(cands.length){
      add('✅ لقينا ' + cands.length + ' متقدم ممكن نرجّعهم (بالاسم والرقم):');
      cands.slice(0,20).forEach(function(c){ add('   • ' + (c.name||'—') + ' — ' + (c.phone||'—')); });
      if(cands.length>20) add('   ... و' + (cands.length-20) + ' غيرهم');
    }else{
      add('❌ مفيش أي أثر لمتقدمين ناقصين في الشات.');
    }
    if(orphanVoice.length){
      add('');
      add('⚠️ في ' + orphanVoice.length + ' متقدم كان عندهم ملاحظات صوتية واتمسحوا.');
      add('   الصوت لسه موجود بس الاسم والرقم راحوا.');
    }

    box.innerHTML =
      '<div style="background:var(--card);border:1px solid var(--line);border-radius:12px;padding:11px;' +
      'font-size:11.5px;line-height:1.9;white-space:pre-wrap;direction:rtl;">' +
      escapeHtml(report.join('\n')) + '</div>' +
      '<div style="display:flex;gap:8px;margin-top:8px;">' +
        '<button class="btn btn-ghost btn-sm" id="forensicCopy">📋 نسخ التقرير</button>' +
        (cands.length ? '<button class="btn btn-primary btn-sm" id="forensicRestore">↩️ استرجاع الـ' + cands.length + '</button>' : '') +
        ((deleted+enrolled) ? '<button class="btn btn-ghost btn-sm" id="forensicUnhide">👁️ إظهار المخفيين</button>' : '') +
      '</div>';

    $('forensicCopy').onclick = ()=> copyText(report.join('\n'), 'اتنسخ التقرير ✅');

    if(cands.length) $('forensicRestore').onclick = async function(){
      if(!confirm('نرجّع ' + cands.length + ' متقدم من رسايل الشات؟\n\nهيترجعوا بالاسم والرقم — سجل التواصل القديم بتاعهم راح.')) return;
      const now = Date.now();
      cands.forEach(function(c){
        const sid = (c.sec && sectionMap[c.sec]) ? c.sec : SECTIONS[0].id;
        if(!data[sid]) data[sid] = [];
        if(data[sid].some(function(x){ return x.id === c.id; })) return;
        data[sid].push({
          id: c.id, name: c.name || 'متقدم مسترجع', phone: c.phone || '',
          gov:'', status:'new', createdAt: now, updatedAt: now,
          createdBy: currentUser.username, voiceCount: 0,
          noteItems: [{id: uid('n'), by: currentUser.username, at: now,
                       text: 'اترجّع تلقائياً من رسايل الشات بعد فقدان بيانات'}],
          history: [{id: uid('h'), by: currentUser.username, method:'created', at: now}]
        });
      });
      await saveData();
      renderHome();
      alert('✅ اترجّع ' + cands.length + ' متقدم.\nراجعهم في الأقسام وصحّح أي بيانات ناقصة.');
      forensicScan();
    };

    if(deleted+enrolled) $('forensicUnhide').onclick = async function(){
      if(!confirm('إظهار كل المتقدمين المخفيين (' + (deleted+enrolled) + ')؟\n\n' +
                  'هيرجعوا لقوايم الأقسام. تقدر تخفيهم تاني بعدين.')) return;
      let n = 0;
      Object.keys(data).forEach(function(sid){
        (data[sid]||[]).forEach(function(l){
          if(l.deletedAt || l.enrolledAt){ l.deletedAt = null; l.enrolledAt = null; l.updatedAt = Date.now(); n++; }
        });
      });
      await saveData();
      renderHome();
      alert('✅ رجع ' + n + ' متقدم للقوايم.');
      forensicScan();
    };

  }catch(e){
    box.innerHTML = '<div style="color:var(--danger);font-size:12.5px;padding:8px;">خطأ في الفحص: ' +
      escapeHtml(e.message||String(e)) + '</div>';
  }
}

async function pushLocalToCloud(){
  toast('جاري الرفع...');
  const ok = await Store.pushLocal(ALL_KEYS(), pushMergers());
  toast(ok ? 'اترفعت البيانات ✅' : '⚠️ بعض البيانات مارفعتش — جرّب تاني');
  renderCloudPanel();
}
async function clearCloud(){
  if(!confirm('هيتم فصل الجهاز ده عن قاعدة البيانات المشتركة.\nالبيانات المحفوظة محلياً هتفضل موجودة. تكمّل؟')) return;
  localStorage.removeItem('crm-cloud');
  toast('اتفصل — اقفل البرنامج وافتحه تاني');
  renderCloudPanel();
}
async function reloadEverything(){
  accounts = await loadAccounts();
  await loadSections();
  await loadSettings();
  await loadExtras();
  data = await loadData();
  applyView();
}

/* ================= حالة الاتصال وآخر ظهور =================
   بنسجّل نبضة كل دقيقة في نفس جدول البيانات المشترك —
   من غير أي تعديل على قاعدة البيانات.
========================================================= */
const PRESENCE_KEY = 'crm-presence-v1';
const PRESENCE_BEAT_MS   = 60000;    /* نبضة كل دقيقة */
const PRESENCE_ONLINE_MS = 180000;   /* أقل من 3 دقايق = متصل دلوقتي */
const PRESENCE_IDLE_MS   = 900000;   /* أقل من 15 دقيقة = من شوية */
let presenceMap = {};
let presenceTimer = null;
let sessionStartedAt = 0;

function myPresenceId(){
  if(CloudAuth.profile && CloudAuth.profile.id) return CloudAuth.profile.id;
  return currentUser ? ('u:' + currentUser.username) : null;
}
function deviceKind(){
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ? 'موبايل' : 'كمبيوتر';
}
async function loadPresence(){
  try{
    const raw = await Store.get(PRESENCE_KEY);
    presenceMap = raw ? (JSON.parse(raw) || {}) : {};
  }catch(e){ presenceMap = {}; }
  return presenceMap;
}
/* الدمج مهم: أكتر من واحد بيكتبوا نفس المفتاح في نفس الوقت */
async function touchPresence(force){
  if(!Store.isCloud() || !currentUser) return;
  const id = myPresenceId();
  if(!id) return;
  const now = Date.now();
  const mine = presenceMap[id];
  if(!force && mine && (now - (mine.at || 0)) < PRESENCE_BEAT_MS - 5000) return;

  let remote = {};
  try{
    const raw = await Store.get(PRESENCE_KEY);
    remote = raw ? (JSON.parse(raw) || {}) : {};
  }catch(e){ remote = {}; }

  /* نحافظ على نبضات الباقيين ونحدّث بتاعتنا بس */
  Object.keys(presenceMap).forEach(function(k){
    const a = presenceMap[k], b = remote[k];
    if(!b || (a && (a.at||0) > (b.at||0))) remote[k] = a;
  });
  if(!sessionStartedAt) sessionStartedAt = now;
  const prev = remote[id] || {};
  remote[id] = {
    name: currentUser.username,
    at: now,
    since: sessionStartedAt,
    /* أول مرة اتسجل فيها دخول من أي جهاز */
    first: prev.first || sessionStartedAt,
    dev: deviceKind()
  };
  presenceMap = remote;
  try{ await Store.set(PRESENCE_KEY, JSON.stringify(remote)); }catch(e){}
}
function startPresence(){
  stopPresence();
  if(!Store.isCloud()) return;
  sessionStartedAt = Date.now();
  touchPresence(true);
  presenceTimer = setInterval(function(){ touchPresence(false); }, PRESENCE_BEAT_MS);
}
function stopPresence(){ if(presenceTimer) clearInterval(presenceTimer); presenceTimer = null; }

/* مدة الجلسة بشكل مقروء */
function fmtSpan(ms){
  const m = Math.floor(ms / 60000);
  if(m < 1) return 'أقل من دقيقة';
  if(m < 60) return m + ' دقيقة';
  const h = Math.floor(m / 60), r = m % 60;
  if(h < 24) return h + ' ساعة' + (r ? ' و' + r + ' دقيقة' : '');
  const d = Math.floor(h / 24);
  return d + ' يوم';
}
function presenceState(entry){
  if(!entry || !entry.at) return {cls:'off', label:'لسه مدخلش', sub:''};
  const diff = Date.now() - entry.at;
  if(diff < PRESENCE_ONLINE_MS) return {cls:'on',   label:'متصل دلوقتي', sub:''};
  if(diff < PRESENCE_IDLE_MS)   return {cls:'idle', label:'كان هنا ' + relTime(entry.at), sub:''};
  return {cls:'off', label:'مش متصل', sub:''};
}
function presenceHtml(id){
  const e = presenceMap[id];
  const st = presenceState(e);
  let html = '<div class="pres ' + st.cls + '"><span class="pres-dot"></span>' + escapeHtml(st.label) + '</div>';

  if(!e || !e.at){
    html += '<div class="pres-sub">مفتحش البرنامج ولا مرة</div>';
    return html;
  }

  const online = (Date.now() - e.at) < PRESENCE_ONLINE_MS;
  let lines = '';

  /* آخر دخول = بداية آخر جلسة */
  if(e.since){
    lines += '🔑 آخر دخول: <b>' + fmtDateTime(e.since) + '</b>' +
             ' <span class="ago">(' + relTime(e.since) + ')</span><br>';
  }
  /* آخر ظهور = آخر لحظة كان فيها فاتح البرنامج */
  lines += '👁️ آخر ظهور: <b>' + (online ? 'دلوقتي' : fmtDateTime(e.at)) + '</b>';
  if(!online) lines += ' <span class="ago">(' + relTime(e.at) + ')</span>';

  /* مدة الجلسة */
  if(e.since && e.at >= e.since){
    lines += '<br>⏱️ ' + (online ? 'فاتح البرنامج من: ' : 'مدة آخر جلسة: ') +
             '<b>' + fmtSpan((online ? Date.now() : e.at) - e.since) + '</b>';
  }
  if(e.dev) lines += '<br>📱 الجهاز: <b>' + escapeHtml(e.dev) + '</b>';

  html += '<div class="pres-lines">' + lines + '</div>';
  return html;
}

