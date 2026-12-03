/* ================= DATA: load / merge / save ================= */
function migrate(d){
  Object.keys(d || {}).forEach(sid=>{
    if(!Array.isArray(d[sid])){ d[sid] = []; return; }
    d[sid].forEach(l=>{
      if(!Array.isArray(l.history)) l.history = [];
      l.history.forEach(h=>{ if(!h.id) h.id = uid('h'); });
      if(!Array.isArray(l.noteItems)){
        l.noteItems = [];
        if((l.notes||'').trim()){
          l.noteItems.push({
            id: uid('n'),
            by: l.createdBy || (l.history[0] && l.history[0].by) || 'غير معروف',
            at: l.createdAt || Date.now(),
            text: l.notes
          });
        }
      }
      if(!l.createdBy) l.createdBy = (l.history[0] && l.history[0].by) || '';
      if(typeof l.voiceCount !== 'number') l.voiceCount = 0;
      /* بيانات قديمة: نستنتج مين اللي كمّل الحجز من سجل تغيير الحالة */
      if(l.status === 'booked' && !l.bookedBy){
        const ev = l.history.filter(h=>!h.deleted && h.method==='status' && h.detail==='تم الحجز').slice(-1)[0];
        l.bookedBy = ev ? ev.by : (l.createdBy || '');
        l.bookedAt = ev ? ev.at : (l.updatedAt || l.createdAt);
      }
      if(l.status !== 'booked' && l.bookedBy){ l.bookedBy = null; l.bookedAt = null; }
      if(!l.createdAt) l.createdAt = l.updatedAt || Date.now();
      if(!l.updatedAt) l.updatedAt = l.createdAt;
    });
  });
  return d || {};
}
function mergeById(a, b){
  const m = new Map();
  [...(a||[]), ...(b||[])].forEach(it=>{
    if(!it) return;
    const k = it.id || uid('x');
    const prev = m.get(k);
    /* لو الاتنين موجودين، المحذوف بيغلب عشان الحذف ميرجعش تاني */
    if(prev) m.set(k, {...prev, ...it, deleted: prev.deleted || it.deleted});
    else m.set(k, it);
  });
  return [...m.values()].sort((x,y)=> (x.at||0) - (y.at||0));
}
function mergeLead(a, b){
  const newer = (b.updatedAt||0) >= (a.updatedAt||0) ? b : a;
  const older = newer === b ? a : b;
  const out = {...older, ...newer};
  out.history   = mergeById(a.history,   b.history);
  out.noteItems = mergeById(a.noteItems, b.noteItems);
  out.voiceCount = Math.max(a.voiceCount||0, b.voiceCount||0);
  out.deletedAt = a.deletedAt || b.deletedAt || null;
  return out;
}
/* دمج نسخة السيرفر مع النسخة المحلية عشان تعديلات زميل تاني ماتضيعش */
function mergeData(remote, local){
  const out = {};
  const keys = new Set([...Object.keys(remote||{}), ...Object.keys(local||{})]);
  keys.forEach(sid=>{
    const map = new Map();
    (remote[sid]||[]).forEach(l => map.set(l.id, l));
    (local[sid]||[]).forEach(l=>{
      const ex = map.get(l.id);
      map.set(l.id, ex ? mergeLead(ex, l) : l);
    });
    out[sid] = [...map.values()];
  });
  return out;
}
async function rawLoad(){
  const raw = await Store.get(LEADS_KEY);
  if(!raw) return {};
  try{ return migrate(JSON.parse(raw)); }catch(e){ return {}; }
}
async function loadData(){ return await rawLoad(); }
function countLeads(obj){
  let n = 0;
  Object.keys(obj||{}).forEach(function(k){ n += (obj[k]||[]).length; });
  return n;
}
async function saveData(){
  const res = await Store.getChecked(LEADS_KEY);
  let remote = {};
  if(res.value){ try{ remote = migrate(JSON.parse(res.value)); }catch(e){ remote = {}; } }

  const before = countLeads(remote);
  data = mergeData(remote, data);
  const after = countLeads(data);

  /* شبكة أمان: الدمج المفروض ما يقللش العدد أبداً.
     لو قلّ يبقى في حاجة غلط — نوقف الكتابة بدل ما نمسح بيانات. */
  if(after < before){
    console.error('ABORT save: leads shrank', before, '->', after);
    alert('⚠️ اتوقف الحفظ لحماية البيانات\n\n' +
          'البرنامج لقى إن الحفظ ده هيقلل عدد المتقدمين من ' + before + ' إلى ' + after + '.\n' +
          'ما اتحفظش أي حاجة. اقفل البرنامج وافتحه تاني.');
    return false;
  }

  const ok = await Store.set(LEADS_KEY, JSON.stringify(data));
  if(!ok) toast('⚠️ فشل الحفظ — المساحة ممكن تكون امتلت');
  updateAuthWarn();
  return ok;
}
async function loadAccounts(){
  /* في وضع السحابة الحسابات في Supabase Auth مش في ملف البيانات */
  if(typeof cloudAuthActive === 'function' && cloudAuthActive()) return {owner:null, sales:[]};
  const raw = await Store.get(ACCOUNTS_KEY);
  if(!raw) return {owner:null, sales:[]};
  try{ const a = JSON.parse(raw); if(!a.sales) a.sales = []; return a; }
  catch(e){ return {owner:null, sales:[]}; }
}
async function saveAccounts(){
  if(cloudAuthActive()) return true;
  return await Store.set(ACCOUNTS_KEY, JSON.stringify(accounts));
}

/* ---------- الأقسام (الدورات) ---------- */
async function loadSections(){
  const raw = await Store.get(SECTIONS_KEY);
  let stored = [];
  try{ stored = raw ? JSON.parse(raw) : []; }catch(e){ stored = []; }
  if(!Array.isArray(stored)) stored = [];
  const map = new Map(stored.map(s=>[s.id, s]));
  /* أي دورة أساسية جديدة في تحديثات البرنامج تتضاف تلقائياً */
  DEFAULT_SECTIONS.forEach(d=>{ if(!map.has(d.id)) map.set(d.id, {...d}); });
  allSectionRecords = [...map.values()];
  SECTIONS = allSectionRecords.filter(s=>!s.deleted);
  rebuildSectionMap();
  return SECTIONS;
}
/* دمج قائمتين دورات: الأحدث يكسب، والمحذوف بيفضل محذوف لو مفيش تعديل أحدث */
function mergeSections(remoteArr, localArr){
  const map = new Map();
  (remoteArr||[]).forEach(function(x){ if(x && x.id) map.set(x.id, x); });
  (localArr||[]).forEach(function(x){
    if(!x || !x.id) return;
    const ex = map.get(x.id);
    if(!ex){ map.set(x.id, x); return; }
    map.set(x.id, (x.updatedAt||0) >= (ex.updatedAt||0) ? x : ex);
  });
  return [...map.values()];
}
async function saveSections(){
  const map = new Map(allSectionRecords.map(s=>[s.id, s]));
  SECTIONS.forEach(function(s){ s.updatedAt = s.updatedAt || Date.now(); map.set(s.id, s); });
  allSectionRecords = [...map.values()];

  /* لازم ندمج مع السيرفر — من غير كده بنمسح دورات أجهزة تانية */
  const res = await Store.getChecked(SECTIONS_KEY);
  if(res.value){
    try{ allSectionRecords = mergeSections(JSON.parse(res.value), allSectionRecords); }
    catch(e){}
  }
  SECTIONS = allSectionRecords.filter(function(x){ return !x.deleted; });
  rebuildSectionMap();
  return await Store.set(SECTIONS_KEY, JSON.stringify(allSectionRecords));
}

/* ---------- إعدادات البونص ---------- */
let settings = {pointsPerBooking:1, pointValue:0, currency:'جنيه', pointsResetAt:0, resetHistory:[]};
async function loadSettings(){
  const raw = await Store.get(SETTINGS_KEY);
  try{ if(raw) settings = Object.assign(settings, JSON.parse(raw)); }catch(e){}
  return settings;
}
/* الإعدادات: الأحدث يكسب، وكشوف التصفير بتتجمع من الطرفين */
function mergeSettings(remote, local){
  const r = remote || {}, l = local || {};
  const base = (l.updatedAt || 0) >= (r.updatedAt || 0) ? Object.assign({}, r, l) : Object.assign({}, l, r);
  const hist = new Map();
  (r.resetHistory || []).forEach(function(h){ if(h && h.at) hist.set(h.at, h); });
  (l.resetHistory || []).forEach(function(h){ if(h && h.at) hist.set(h.at, h); });
  base.resetHistory = [...hist.values()].sort(function(a,b){ return a.at - b.at; });
  base.pointsResetAt = Math.max(r.pointsResetAt || 0, l.pointsResetAt || 0);
  return base;
}
async function saveSettings(){
  settings.updatedAt = Date.now();
  const res = await Store.getChecked(SETTINGS_KEY);
  if(res.value){
    try{ settings = mergeSettings(JSON.parse(res.value), settings); }catch(e){}
  }
  return await Store.set(SETTINGS_KEY, JSON.stringify(settings));
}
async function loadVoiceNotes(leadId){
  const raw = await Store.get(VOICE_PREFIX + leadId);
  if(!raw) return [];
  try{ const arr = JSON.parse(raw); return Array.isArray(arr) ? arr : []; }
  catch(e){ return []; }
}
async function saveVoiceNotes(leadId, arr){
  /* ملاحظة من جهاز تاني ممكن تكون اتضافت في نفس اللحظة */
  const res = await Store.getChecked(VOICE_PREFIX + leadId);
  let merged = arr || [];
  if(res.value){
    try{ merged = mergeById(JSON.parse(res.value), merged); }catch(e){}
  }
  return await Store.set(VOICE_PREFIX + leadId, JSON.stringify(merged));
}

/* كل الليدز غير المحذوفة */
function allLeads(){
  const out = [];
  Object.keys(data).forEach(sid=>{
    (data[sid]||[]).forEach(l=>{ if(!l.deletedAt) out.push({...l, _sec: sid}); });
  });
  return out;
}
/* النشطين فقط — اللي التحق بالمعهد بيخرج من دورة الشغل */
function sectionLeads(sid){ return (data[sid]||[]).filter(l=>!l.deletedAt && !l.enrolledAt); }
/* كل اللي في القسم شامل الملتحقين — للإحصائيات ومنع تكرار الأرقام */
function sectionLeadsAll(sid){ return (data[sid]||[]).filter(l=>!l.deletedAt); }
function enrolledLeads(){
  return allLeads().filter(l=>l.enrolledAt)
    .sort((a,b)=>(b.enrolledAt||0)-(a.enrolledAt||0));
}
function findLead(id){
  for(const sid of Object.keys(data)){
    const l = (data[sid]||[]).find(x=>x.id===id);
    if(l) return {lead:l, sec:sid};
  }
  return null;
}
function lastContactOf(lead){
  const hist = (lead.history||[]).filter(h=>!h.deleted && CONTACT_METHODS.includes(h.method));
  if(!hist.length) return null;
  return hist.reduce((a,b)=> (b.at||0) > (a.at||0) ? b : a);
}
function agentNames(){
  const set = new Set();
  if(cloudAuthActive()){
    (cloudProfiles||[]).forEach(p=>{ if(p.username) set.add(p.username); });
    if(currentUser) set.add(currentUser.username);
  }else{
    if(accounts.owner) set.add(accounts.owner.username);
    (accounts.sales||[]).forEach(a=>set.add(a.username));
  }
  allLeads().forEach(l=>{ (l.history||[]).forEach(h=>{ if(h.by) set.add(h.by); }); });
  return [...set];
}

