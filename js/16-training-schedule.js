/* ================= تدريب مسؤولي التسجيل + مواعيد الدورات =================
   • تدريب مسؤولي التسجيل: أسئلة المتقدمين المتوقعة وإجاباتها — المالك بيكتبها والكل بيقراها
   • مواعيد الدورات: جدول الدفعات الجاية (شهر / شهرين قدام)
   الاتنين محفوظين في نفس جدول البيانات المشترك، وكل عنصر ليه id و updatedAt
   عشان الدمج بين الأجهزة يشتغل زي الدورات بالظبط (الأحدث يكسب، والمحذوف بيفضل محذوف).
================================================================= */
const TRAINING_KEY = 'crm-training-v1';
const SCHEDULE_KEY = 'crm-schedule-v1';
const EXTRA_KEYS = [TRAINING_KEY, SCHEDULE_KEY];

let trainingRecords = [];   /* شامل المحذوف */
let scheduleRecords = [];

function liveTraining(){ return trainingRecords.filter(x=>!x.deleted); }
function liveSchedule(){ return scheduleRecords.filter(x=>!x.deleted); }

async function loadList(key){
  const raw = await Store.get(key);
  try{ const a = raw ? JSON.parse(raw) : []; return Array.isArray(a) ? a : []; }
  catch(e){ return []; }
}
async function loadExtras(){
  trainingRecords = await loadList(TRAINING_KEY);
  scheduleRecords = await loadList(SCHEDULE_KEY);
  await loadSchedImgIndex();
}
/* حفظ مع دمج — نفس طريقة الدورات عشان ما نمسحش تعديلات جهاز تاني */
async function saveList(key, records){
  let merged = records;
  const res = await Store.getChecked(key);
  if(res.value){
    try{ merged = mergeSections(JSON.parse(res.value), records); }catch(e){}
  }
  const ok = await Store.set(key, JSON.stringify(merged));
  return {ok, merged};
}
function extraMergers(m){
  EXTRA_KEYS.forEach(function(k){
    m[k] = function(remoteRaw, localRaw){
      let r = [], l = [];
      try{ r = remoteRaw ? JSON.parse(remoteRaw) : []; }catch(e){}
      try{ l = localRaw  ? JSON.parse(localRaw)  : []; }catch(e){}
      return JSON.stringify(mergeSections(r, l));
    };
  });
  return m;
}

function courseOptionsHtml(selected, withGeneral){
  return (withGeneral ? '<option value="">📌 عام — لكل الدورات</option>' : '') +
    SECTIONS.map(s => '<option value="'+escapeHtml(s.id)+'"'+(s.id===selected?' selected':'')+'>'+escapeHtml(s.name)+'</option>').join('');
}
function courseName(id){ return id && sectionMap[id] ? sectionMap[id].name : (id ? 'دورة محذوفة' : 'عام'); }
function courseColor(id){ return id && sectionMap[id] ? sectionMap[id].color : 'var(--muted)'; }
function courseTag(id){
  return '<span class="ts-tag" style="background:'+courseColor(id)+'">'+escapeHtml(courseName(id))+'</span>';
}

/* ================= تدريب مسؤولي التسجيل ================= */
let trainingFilter = 'all';
let trainingOpen = new Set();
let editingTrainingId = null;

function renderTrainingFilters(){
  const row = $('trainingFilterRow');
  const used = new Set(liveTraining().map(x=>x.sec||''));
  const chips = [{k:'all', label:'الكل'}];
  if(used.has('')) chips.push({k:'', label:'📌 عام'});
  SECTIONS.forEach(s=>{ if(used.has(s.id)) chips.push({k:s.id, label:s.name}); });
  if(!chips.some(c=>c.k===trainingFilter)) trainingFilter = 'all';
  row.innerHTML = '';
  chips.forEach(c=>{
    const b = document.createElement('button');
    b.className = 'chip' + (c.k===trainingFilter ? ' active' : '');
    b.textContent = c.label;
    b.onclick = ()=>{ trainingFilter = c.k; renderTrainingFilters(); renderTraining(); };
    row.appendChild(b);
  });
}
function renderTraining(){
  $('trainingAddBtn').style.display = isOwner() ? 'block' : 'none';
  $('trainingBulkBtn').style.display = isOwner() ? 'block' : 'none';
  const q = normAr($('trainingSearch').value || '');
  let items = liveTraining();
  if(trainingFilter !== 'all') items = items.filter(x => (x.sec||'') === trainingFilter);
  if(q) items = items.filter(x => normAr((x.q||'') + ' ' + (x.a||'')).includes(q));
  items.sort((a,b)=> (a.order||a.createdAt||0) - (b.order||b.createdAt||0));

  $('trainingCount').innerHTML = 'عدد الأسئلة: <b>' + items.length + '</b>';
  const wrap = $('trainingList');
  if(!items.length){
    wrap.innerHTML = '<div class="empty-state"><div class="big">🎓</div><p>' +
      (liveTraining().length ? 'مفيش أسئلة مطابقة للبحث'
        : (isOwner() ? 'لسه مفيش أسئلة.<br>اضغط «＋ إضافة سؤال» واكتب الأسئلة اللي المتقدمين بيسألوها وإجابتها.'
                     : 'لسه مفيش أسئلة تدريب — المدير هيضيفها قريب')) +
      '</p></div>';
    return;
  }
  wrap.innerHTML = '';
  items.forEach((x, i)=>{
    const open = trainingOpen.has(x.id) || !!q;
    const card = document.createElement('div');
    card.className = 'lead-card ts-card' + (open ? ' open' : '');
    card.innerHTML =
      '<button class="ts-q">' +
        '<span class="ts-num">' + (i+1) + '</span>' +
        '<span class="ts-qtext">' + escapeHtml(x.q) + '</span>' +
        '<span class="ts-arrow">' + (open ? '▲' : '▼') + '</span>' +
      '</button>' +
      (open ?
        '<div class="ts-a">' + escapeHtml(x.a).replace(/\n/g,'<br>') + '</div>' +
        '<div class="ts-foot">' + courseTag(x.sec) +
          '<span style="flex:1"></span>' +
          '<button class="btn btn-ghost btn-sm ts-mini" data-act="copy">📋 نسخ الإجابة</button>' +
          (isOwner() ? '<button class="btn btn-ghost btn-sm ts-mini" data-act="edit">✎ تعديل</button>' : '') +
        '</div>'
      : '');
    card.querySelector('.ts-q').onclick = ()=>{
      if(trainingOpen.has(x.id)) trainingOpen.delete(x.id); else trainingOpen.add(x.id);
      renderTraining();
    };
    const c = card.querySelector('[data-act="copy"]');
    if(c) c.onclick = ()=> copyText(x.a, 'اتنسخت الإجابة ✅');
    const ed = card.querySelector('[data-act="edit"]');
    if(ed) ed.onclick = ()=> openTrainingSheet(x.id);
    wrap.appendChild(card);
  });
}
function openTrainingSheet(id){
  if(!isOwner()) return;
  editingTrainingId = id || null;
  const x = id ? trainingRecords.find(r=>r.id===id) : null;
  $('trSheetTitle').textContent = x ? 'تعديل السؤال' : 'إضافة سؤال جديد';
  $('trQInput').value = x ? x.q : '';
  $('trAInput').value = x ? x.a : '';
  $('trSecInput').innerHTML = courseOptionsHtml(x ? (x.sec||'') : (trainingFilter !== 'all' ? trainingFilter : ''), true);
  $('trDeleteBtn').style.display = x ? 'block' : 'none';
  $('trainingOverlay').classList.add('open');
  setTimeout(()=> $('trQInput').focus(), 50);
}
function closeTrainingSheet(){ $('trainingOverlay').classList.remove('open'); }
async function saveTrainingItem(){
  const q = $('trQInput').value.trim();
  const a = $('trAInput').value.trim();
  if(!q){ toast('اكتب السؤال'); return; }
  if(!a){ toast('اكتب الإجابة'); return; }
  const now = Date.now();
  const sec = $('trSecInput').value || '';
  if(editingTrainingId){
    const x = trainingRecords.find(r=>r.id===editingTrainingId);
    if(x) Object.assign(x, {q, a, sec, updatedAt: now, updatedBy: currentUser.username});
  }else{
    const id = uid('tq');
    trainingRecords.push({id, q, a, sec, createdAt: now, updatedAt: now, by: currentUser.username});
    trainingOpen.add(id);
  }
  await persistTraining();
  closeTrainingSheet();
  toast('اتحفظ السؤال ✅');
}
async function deleteTrainingItem(){
  if(!editingTrainingId) return;
  if(!confirm('حذف السؤال ده؟')) return;
  const x = trainingRecords.find(r=>r.id===editingTrainingId);
  if(x){ x.deleted = true; x.updatedAt = Date.now(); }
  await persistTraining();
  closeTrainingSheet();
  toast('اتحذف السؤال');
}
async function persistTraining(){
  const r = await saveList(TRAINING_KEY, trainingRecords);
  trainingRecords = r.merged;
  if(!r.ok) toast('⚠️ فشل الحفظ');
  renderTrainingFilters(); renderTraining();
}

/* ================= مواعيد الدورات ================= */
let scheduleRange = 'two';      /* month | next | two | all | past */
let scheduleSec = '';
let editingScheduleId = null;
const AR_MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const AR_DAYS = ['الأحد','الاتنين','التلات','الأربع','الخميس','الجمعة','السبت'];

function parseDay(s){ /* 'YYYY-MM-DD' -> Date محلي */
  if(!s) return null;
  const p = s.split('-').map(Number);
  return p.length === 3 ? new Date(p[0], p[1]-1, p[2]) : null;
}
function fmtDay(s){
  const d = parseDay(s);
  return d ? AR_DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + AR_MONTHS[d.getMonth()] : '';
}
function todayStart(){ const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); }
function scheduleWindow(){
  const t = todayStart();
  const m0 = new Date(t.getFullYear(), t.getMonth(), 1);
  const m1 = new Date(t.getFullYear(), t.getMonth()+1, 1);
  const m2 = new Date(t.getFullYear(), t.getMonth()+2, 1);
  const m3 = new Date(t.getFullYear(), t.getMonth()+3, 1);
  if(scheduleRange === 'month') return [t, m1];
  if(scheduleRange === 'next')  return [m1, m2];
  if(scheduleRange === 'two')   return [t, m3];      /* الشهر ده + الشهرين الجايين */
  if(scheduleRange === 'past')  return [new Date(2000,0,1), t];
  return [t, new Date(2100,0,1)];
}
function renderScheduleFilters(){
  $('schedChips').querySelectorAll('.chip').forEach(b=>{
    b.classList.toggle('active', b.dataset.r === scheduleRange);
  });
  const sel = $('schedSecFilter');
  sel.innerHTML = '<option value="">كل الدورات</option>' + courseOptionsHtml(scheduleSec, false);
  sel.value = scheduleSec;
}
function scheduleMessage(x){
  return 'المعهد الأوليمبي الدولي لعلوم الرياضة\n' +
    '📚 ' + courseName(x.sec) + '\n' +
    '📅 البداية: ' + fmtDay(x.start) + (x.end ? '\n🏁 النهاية: ' + fmtDay(x.end) : '') +
    (x.days ? '\n🗓️ الأيام: ' + x.days : '') +
    (x.time ? '\n⏰ المعاد: ' + x.time : '') +
    (x.place ? '\n📍 المكان: ' + x.place : '') +
    (x.price ? '\n💰 السعر: ' + x.price : '') +
    (x.notes ? '\n📝 ' + x.notes : '');
}
function renderSchedule(){
  $('schedAddBtn').style.display = isOwner() ? 'block' : 'none';
  $('schedBulkBtn').style.display = isOwner() ? 'block' : 'none';
  renderScheduleImages();
  const [from, to] = scheduleWindow();
  const past = scheduleRange === 'past';
  let items = liveSchedule().filter(x=>{
    const d = parseDay(x.start);
    if(!d) return false;
    if(scheduleSec && x.sec !== scheduleSec) return false;
    return past ? d < to : (d >= from && d < to);
  });
  items.sort((a,b)=> past ? (b.start||'').localeCompare(a.start||'') : (a.start||'').localeCompare(b.start||''));

  $('schedCount').innerHTML = 'عدد الدفعات: <b>' + items.length + '</b>';
  const wrap = $('schedList');
  if(!items.length){
    wrap.innerHTML = '<div class="empty-state"><div class="big">📅</div><p>' +
      (isOwner() ? 'مفيش مواعيد في الفترة دي.<br>اضغط «＋ إضافة ميعاد» وحط الدفعات الجاية.'
                 : 'مفيش مواعيد في الفترة دي') + '</p></div>';
    return;
  }
  wrap.innerHTML = '';
  const t = todayStart();
  let lastMonth = '';
  items.forEach(x=>{
    const d = parseDay(x.start);
    const mk = d.getFullYear() + '-' + d.getMonth();
    if(mk !== lastMonth){
      lastMonth = mk;
      const h = document.createElement('div');
      h.className = 'ts-month';
      h.textContent = AR_MONTHS[d.getMonth()] + ' ' + d.getFullYear();
      wrap.appendChild(h);
    }
    const diff = Math.round((d - t) / 86400000);
    const when = diff === 0 ? 'النهارده' : diff === 1 ? 'بكرة'
               : diff > 1 ? 'بعد ' + diff + ' يوم' : 'من ' + (-diff) + ' يوم';
    const card = document.createElement('div');
    card.className = 'lead-card ts-sched';
    card.style.borderInlineStart = '5px solid ' + courseColor(x.sec);
    card.innerHTML =
      '<div class="ts-row1"><span class="ts-course">' + escapeHtml(courseName(x.sec)) + '</span>' +
        '<span class="ts-when' + (diff >= 0 && diff <= 7 ? ' soon' : '') + '">' + when + '</span></div>' +
      '<div class="ts-date">📅 ' + fmtDay(x.start) + (x.end ? ' ← ' + fmtDay(x.end) : '') + '</div>' +
      '<div class="ts-meta">' +
        (x.days  ? '<span>🗓️ ' + escapeHtml(x.days)  + '</span>' : '') +
        (x.time  ? '<span>⏰ ' + escapeHtml(x.time)  + '</span>' : '') +
        (x.place ? '<span>📍 ' + escapeHtml(x.place) + '</span>' : '') +
        (x.price ? '<span>💰 ' + escapeHtml(x.price) + '</span>' : '') +
      '</div>' +
      (x.notes ? '<div class="ts-notes">' + escapeHtml(x.notes).replace(/\n/g,'<br>') + '</div>' : '') +
      '<div class="ts-foot"><span style="flex:1"></span>' +
        '<button class="btn btn-ghost btn-sm ts-mini" data-act="copy">📋 نسخ للمتقدم</button>' +
        (isOwner() ? '<button class="btn btn-ghost btn-sm ts-mini" data-act="edit">✎ تعديل</button>' : '') +
      '</div>';
    card.querySelector('[data-act="copy"]').onclick = ()=> copyText(scheduleMessage(x), 'اتنسخ الميعاد — ابعته للمتقدم ✅');
    const ed = card.querySelector('[data-act="edit"]');
    if(ed) ed.onclick = ()=> openScheduleSheet(x.id);
    wrap.appendChild(card);
  });
}
function openScheduleSheet(id){
  if(!isOwner()) return;
  editingScheduleId = id || null;
  const x = id ? scheduleRecords.find(r=>r.id===id) : null;
  $('scSheetTitle').textContent = x ? 'تعديل الميعاد' : 'إضافة ميعاد دفعة جديدة';
  $('scSecInput').innerHTML = courseOptionsHtml(x ? x.sec : (scheduleSec || (SECTIONS[0]||{}).id), false);
  $('scStartInput').value = x ? (x.start||'') : '';
  $('scEndInput').value   = x ? (x.end||'') : '';
  $('scDaysInput').value  = x ? (x.days||'') : '';
  $('scTimeInput').value  = x ? (x.time||'') : '';
  $('scPlaceInput').value = x ? (x.place||'') : '';
  $('scPriceInput').value = x ? (x.price||'') : '';
  $('scNotesInput').value = x ? (x.notes||'') : '';
  $('scDeleteBtn').style.display = x ? 'block' : 'none';
  $('scheduleOverlay').classList.add('open');
}
function closeScheduleSheet(){ $('scheduleOverlay').classList.remove('open'); }
async function saveScheduleItem(){
  const sec = $('scSecInput').value;
  const start = $('scStartInput').value;
  const end = $('scEndInput').value;
  if(!sec){ toast('اختار الدورة'); return; }
  if(!start){ toast('حدد تاريخ البداية'); return; }
  if(end && end < start){ toast('تاريخ النهاية قبل البداية'); return; }
  const now = Date.now();
  const fields = {
    sec, start, end,
    days:  $('scDaysInput').value.trim(),
    time:  $('scTimeInput').value.trim(),
    place: $('scPlaceInput').value.trim(),
    price: $('scPriceInput').value.trim(),
    notes: $('scNotesInput').value.trim(),
    updatedAt: now
  };
  if(editingScheduleId){
    const x = scheduleRecords.find(r=>r.id===editingScheduleId);
    if(x) Object.assign(x, fields, {updatedBy: currentUser.username});
  }else{
    scheduleRecords.push(Object.assign({id: uid('sc'), createdAt: now, by: currentUser.username}, fields));
  }
  await persistSchedule();
  closeScheduleSheet();
  toast('اتحفظ الميعاد ✅');
}
async function deleteScheduleItem(){
  if(!editingScheduleId) return;
  if(!confirm('حذف الميعاد ده؟')) return;
  const x = scheduleRecords.find(r=>r.id===editingScheduleId);
  if(x){ x.deleted = true; x.updatedAt = Date.now(); }
  await persistSchedule();
  closeScheduleSheet();
  toast('اتحذف الميعاد');
}
async function persistSchedule(){
  const r = await saveList(SCHEDULE_KEY, scheduleRecords);
  scheduleRecords = r.merged;
  if(!r.ok) toast('⚠️ فشل الحفظ');
  renderScheduleFilters(); renderSchedule();
}

/* ---------- ربط الأزرار ---------- */
$('goTrainingBtn').onclick = ()=> pushView({view:'trainingView'});
$('goScheduleBtn').onclick = ()=> pushView({view:'scheduleView'});
$('trainingSearch').oninput = renderTraining;
$('trainingAddBtn').onclick = ()=> openTrainingSheet(null);
$('trCancelBtn').onclick = closeTrainingSheet;
$('trSaveBtn').onclick = saveTrainingItem;
$('trDeleteBtn').onclick = deleteTrainingItem;
$('trainingOverlay').onclick = e=>{ if(e.target.id === 'trainingOverlay') closeTrainingSheet(); };

$('schedChips').querySelectorAll('.chip').forEach(b=>{
  b.onclick = ()=>{ scheduleRange = b.dataset.r; renderScheduleFilters(); renderSchedule(); };
});
$('schedSecFilter').onchange = ()=>{ scheduleSec = $('schedSecFilter').value; renderSchedule(); };
$('schedAddBtn').onclick = ()=> openScheduleSheet(null);
$('scCancelBtn').onclick = closeScheduleSheet;
$('scSaveBtn').onclick = saveScheduleItem;
$('scDeleteBtn').onclick = deleteScheduleItem;
$('scheduleOverlay').onclick = e=>{ if(e.target.id === 'scheduleOverlay') closeScheduleSheet(); };
