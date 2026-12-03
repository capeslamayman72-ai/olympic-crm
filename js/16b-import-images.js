/* ================= إضافة مجموعة أسئلة / مواعيد مرة واحدة + صور الجدول =================
   • لصق من Excel أو Google Sheets (الخلايا بتتنسخ مفصولة بـ Tab)
   • أو رفع ملف Excel (.xlsx / .xls) أو CSV
   • أو للأسئلة: نص عادي فيه «س:» و«ج:»
   قبل الإضافة بنعرض معاينة: إيه اللي هيتضاف وإيه اللي فيه مشكلة.
   صور الجدول: كل صورة في مفتاح لوحدها (crm-schedimg-<id>) والفهرس في crm-schedimg-index-v1
=========================================================================== */
const SCHEDIMG_INDEX_KEY = 'crm-schedimg-index-v1';
const SCHEDIMG_PREFIX = 'crm-schedimg-';
EXTRA_KEYS.push(SCHEDIMG_INDEX_KEY);

let bulkMode = 'training';     /* training | schedule */
let bulkRows = [];             /* نتيجة المعاينة */

/* ---------- قراءة الجداول ---------- */
function parseCsv(text){
  const rows = []; let row = [], cell = '', q = false;
  for(let i = 0; i < text.length; i++){
    const ch = text[i];
    if(q){
      if(ch === '"'){ if(text[i+1] === '"'){ cell += '"'; i++; } else q = false; }
      else cell += ch;
    }else if(ch === '"') q = true;
    else if(ch === ',' || ch === ';' || ch === '\t'){ row.push(cell); cell = ''; }
    else if(ch === '\n'){ row.push(cell); rows.push(row); row = []; cell = ''; }
    else if(ch !== '\r') cell += ch;
  }
  if(cell !== '' || row.length){ row.push(cell); rows.push(row); }
  return rows;
}
function parseTsv(text){
  /* Excel بيحط الخلية اللي فيها سطور جوه علامات تنصيص */
  const rows = []; let row = [], cell = '', q = false;
  for(let i = 0; i < text.length; i++){
    const ch = text[i];
    if(q){
      if(ch === '"'){ if(text[i+1] === '"'){ cell += '"'; i++; } else q = false; }
      else cell += ch;
    }else if(ch === '"' && cell === '') q = true;
    else if(ch === '\t'){ row.push(cell); cell = ''; }
    else if(ch === '\n'){ row.push(cell); rows.push(row); row = []; cell = ''; }
    else if(ch !== '\r') cell += ch;
  }
  if(cell !== '' || row.length){ row.push(cell); rows.push(row); }
  return rows;
}
let xlsxLoading = null;
function loadXlsxLib(){
  if(window.XLSX) return Promise.resolve(window.XLSX);
  if(xlsxLoading) return xlsxLoading;
  xlsxLoading = new Promise((res, rej)=>{
    const s = document.createElement('script');
    s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
    s.onload = ()=> window.XLSX ? res(window.XLSX) : rej(new Error('lib'));
    s.onerror = ()=>{ xlsxLoading = null; rej(new Error('net')); };
    document.head.appendChild(s);
  });
  return xlsxLoading;
}
async function readTableFile(file){
  const name = (file.name || '').toLowerCase();
  if(/\.(csv|txt|tsv)$/.test(name)) return parseCsv(await file.text());
  const XLSX = await loadXlsxLib();
  const wb = XLSX.read(await file.arrayBuffer(), {type:'array', cellDates:true});
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, {header:1, raw:true, defval:''});
}
function cleanRows(rows){
  return (rows||[]).map(r => (r||[]).map(c => c instanceof Date ? c : String(c == null ? '' : c).trim()))
                   .filter(r => r.some(c => c instanceof Date || c !== ''));
}

/* ---------- مطابقة الدورة بالاسم ---------- */
function matchCourse(name){
  const n = normAr(name);
  if(!n) return null;
  let s = SECTIONS.find(x => normAr(x.name) === n);
  if(!s) s = SECTIONS.find(x => normAr(x.name).includes(n) || n.includes(normAr(x.name)));
  return s ? s.id : null;
}
function isGeneralName(name){ const n = normAr(name); return !n || ['عام','عامه','الكل','كل الدورات','general'].includes(n); }

/* ---------- قراءة التواريخ ---------- */
function ymd(d){ return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
function parseAnyDate(v){
  if(v instanceof Date && !isNaN(v)) return ymd(new Date(v.getFullYear(), v.getMonth(), v.getDate()));
  let s = toEnDigits(String(v||'')).trim();
  if(!s) return '';
  if(/^\d{5}(\.\d+)?$/.test(s)){                      /* رقم تاريخ Excel */
    const d = new Date(Math.round((parseFloat(s) - 25569) * 86400000));
    return ymd(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if(m) return ymd(new Date(+m[1], +m[2]-1, +m[3]));
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/);   /* يوم/شهر/سنة */
  if(m){ let y = +m[3]; if(y < 100) y += 2000; return ymd(new Date(y, +m[2]-1, +m[1])); }
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})$/);                    /* يوم/شهر من غير سنة → أقرب ميعاد جاي */
  if(m){
    const t = todayStart();
    let d = new Date(t.getFullYear(), +m[2]-1, +m[1]);
    if(d < t) d = new Date(t.getFullYear()+1, +m[2]-1, +m[1]);
    return ymd(d);
  }
  /* «15 يناير 2027» */
  const mi = AR_MONTHS.findIndex(x => s.includes(x));
  m = s.match(/(\d{1,2})\D+(\d{4})?/);
  if(mi >= 0 && m){
    const t = todayStart();
    let y = m[2] ? +m[2] : t.getFullYear();
    let d = new Date(y, mi, +m[1]);
    if(!m[2] && d < t) d = new Date(y+1, mi, +m[1]);
    return ymd(d);
  }
  return null;
}

/* ---------- تحويل الصفوف ---------- */
const TR_HEADERS = {q:['السؤال','سؤال','question'], a:['الاجابه','الإجابة','اجابه','الرد','answer'], sec:['الدوره','الدورة','دوره','course']};
const SC_HEADERS = {
  sec:['الدوره','الدورة','دوره','course','اسم الدوره'], start:['البدايه','تاريخ البدايه','بدايه','يبدا','من','start'],
  end:['النهايه','تاريخ النهايه','نهايه','الي','لحد','end'], days:['الايام','ايام','days'],
  time:['المعاد','الميعاد','الوقت','الساعه','time'], place:['المكان','مكان','الفرع','place'],
  price:['السعر','سعر','التكلفه','price'], notes:['ملاحظات','ملاحظه','notes']
};
function headerMap(row, defs){
  const map = {}; let hits = 0;
  row.forEach((c, i)=>{
    if(c instanceof Date) return;
    const n = normAr(c);
    Object.keys(defs).forEach(k=>{
      if(map[k] === undefined && defs[k].some(h => n === normAr(h) || (normAr(h).length >= 4 && n.startsWith(normAr(h))))){ map[k] = i; hits++; }
    });
  });
  return hits >= 2 ? map : null;
}
function rowsToItems(rows){
  rows = cleanRows(rows);
  const defs = bulkMode === 'training' ? TR_HEADERS : SC_HEADERS;
  const order = Object.keys(defs);
  let map = rows.length ? headerMap(rows[0], defs) : null;
  if(map) rows = rows.slice(1);
  else{ map = {}; order.forEach((k, i)=> map[k] = i); }
  return rows.map(r=>{
    const o = {};
    order.forEach(k=>{ o[k] = map[k] !== undefined ? r[map[k]] : ''; });
    return o;
  });
}
/* نص عادي: «س: ...» و «ج: ...» — الإجابة ممكن تبقى أكتر من سطر */
function parseQaText(text){
  const items = []; let cur = null, field = null;
  const qRe = /^\s*(?:\d+\s*[-.)]\s*)?(س|سؤال|السؤال|Q)\s*[:：\-–]\s*/i;
  const aRe = /^\s*(ج|جواب|الجواب|اجابه|إجابة|الإجابة|الاجابه|الرد|A)\s*[:：\-–]\s*/i;
  text.split(/\r?\n/).forEach(line=>{
    if(qRe.test(line)){ cur = {q: line.replace(qRe,''), a:'', sec:''}; items.push(cur); field = 'q'; }
    else if(aRe.test(line) && cur){ cur.a = line.replace(aRe,''); field = 'a'; }
    else if(cur && field){ cur[field] += (cur[field] ? '\n' : '') + line; }
  });
  items.forEach(x=>{ x.q = x.q.trim(); x.a = x.a.trim(); });
  return items;
}

function buildPreview(items){
  const existing = new Set(liveTraining().map(x => normAr(x.q)));
  const seen = new Set();
  bulkRows = items.map(it=>{
    const r = {item:null, label:'', err:''};
    if(bulkMode === 'training'){
      const q = String(it.q||'').trim(), a = String(it.a||'').trim();
      r.label = q || '(سؤال فاضي)';
      if(!q) r.err = 'السؤال فاضي';
      else if(!a) r.err = 'مفيش إجابة';
      else if(existing.has(normAr(q)) || seen.has(normAr(q))) r.err = 'موجود قبل كده';
      let sec = '';
      if(!r.err && !isGeneralName(it.sec)){
        sec = matchCourse(it.sec);
        if(!sec) r.err = 'الدورة «' + it.sec + '» مش موجودة';
      }
      if(!r.err){ seen.add(normAr(q)); r.item = {q, a, sec}; }
    }else{
      const sec = matchCourse(it.sec);
      const start = parseAnyDate(it.start);
      const end = it.end ? parseAnyDate(it.end) : '';
      r.label = (it.sec || '(من غير دورة)') + (start ? ' — ' + fmtDay(start) : '');
      if(!String(it.sec||'').trim()) r.err = 'اسم الدورة فاضي';
      else if(!sec) r.err = 'الدورة «' + it.sec + '» مش موجودة';
      else if(!start) r.err = start === '' ? 'مفيش تاريخ بداية' : 'تاريخ البداية مش مفهوم: ' + it.start;
      else if(end === null) r.err = 'تاريخ النهاية مش مفهوم: ' + it.end;
      else if(end && end < start) r.err = 'النهاية قبل البداية';
      else if(liveSchedule().some(x => x.sec === sec && x.start === start)) r.err = 'الميعاد ده موجود قبل كده';
      if(!r.err){
        const s = v => (v instanceof Date ? ymd(v) : String(v||'').trim());
        r.item = {sec, start, end: end || '', days:s(it.days), time:s(it.time), place:s(it.place), price:s(it.price), notes:s(it.notes)};
      }
    }
    return r;
  });
  renderBulkPreview();
}
function renderBulkPreview(){
  const ok = bulkRows.filter(r=>r.item).length;
  const bad = bulkRows.length - ok;
  const box = $('bulkPreview');
  if(!bulkRows.length){ box.innerHTML = ''; $('bulkSaveBtn').textContent = 'إضافة'; $('bulkSaveBtn').disabled = true; return; }
  box.innerHTML =
    '<div class="bulk-sum">✅ هيتضاف <b>' + ok + '</b>' + (bad ? ' — ⚠️ فيه مشكلة <b>' + bad + '</b> (مش هيتضافوا)' : '') + '</div>' +
    bulkRows.map(r =>
      '<div class="bulk-row' + (r.item ? '' : ' bad') + '">' + (r.item ? '✅ ' : '⚠️ ') + escapeHtml(r.label) +
      (r.err ? '<span class="bulk-err">' + escapeHtml(r.err) + '</span>' : '') + '</div>'
    ).join('');
  $('bulkSaveBtn').textContent = ok ? 'إضافة ' + ok : 'إضافة';
  $('bulkSaveBtn').disabled = !ok;
}
function previewFromText(){
  const text = $('bulkText').value;
  if(!text.trim()){ bulkRows = []; renderBulkPreview(); return; }
  if(bulkMode === 'training' && !text.includes('\t')){
    buildPreview(parseQaText(text));
  }else{
    buildPreview(rowsToItems(text.includes('\t') ? parseTsv(text) : parseCsv(text)));
  }
}
async function previewFromFile(file){
  if(!file) return;
  $('bulkFileName').textContent = '⏳ جاري قراءة ' + file.name + '...';
  try{
    const rows = await readTableFile(file);
    $('bulkText').value = '';
    buildPreview(rowsToItems(rows));
    $('bulkFileName').textContent = '📄 ' + file.name;
  }catch(e){
    $('bulkFileName').textContent = '';
    toast(e.message === 'net' ? 'محتاج نت أول مرة عشان نقرأ ملفات Excel — أو احفظه CSV' : 'مقدرناش نقرأ الملف');
  }
}

function openBulkSheet(mode){
  if(!isOwner()) return;
  bulkMode = mode; bulkRows = [];
  const tr = mode === 'training';
  $('bulkTitle').textContent = tr ? '📥 إضافة مجموعة أسئلة' : '📥 استيراد جدول المواعيد';
  $('bulkHint').innerHTML = tr
    ? 'انسخ الجدول من Excel والصقه هنا (عمود السؤال، عمود الإجابة، وعمود الدورة اختياري).<br>' +
      'أو اكتب نص عادي بالشكل ده:<br><span class="ltr-ok">س: الشهادة معتمدة؟<br>ج: أيوه ...</span>'
    : 'انسخ الجدول من Excel والصقه هنا، أو ارفع الملف.<br>الأعمدة بالترتيب: <b>الدورة · البداية · النهاية · الأيام · المعاد · المكان · السعر · ملاحظات</b><br>' +
      'التاريخ ينفع يكون <span dir="ltr">15/1/2027</span> أو <span dir="ltr">2027-01-15</span>. اسم الدورة لازم يكون زي اسمها في البرنامج.';
  $('bulkText').value = '';
  $('bulkText').placeholder = tr ? 'س: ...\nج: ...\n\nس: ...\nج: ...' : 'الصق الجدول هنا...';
  $('bulkFileName').textContent = '';
  $('bulkFile').value = '';
  renderBulkPreview();
  $('bulkOverlay').classList.add('open');
}
function closeBulkSheet(){ $('bulkOverlay').classList.remove('open'); }
function downloadBulkTemplate(){
  const cell = v => '"' + String(v).replace(/"/g,'""') + '"';
  const line = arr => arr.map(cell).join(',');
  const first = (SECTIONS[0]||{}).name || 'اسم الدورة';
  if(bulkMode === 'training'){
    downloadText('نموذج-أسئلة-التدريب.csv', [
      line(['السؤال','الإجابة','الدورة']),
      line(['الشهادة معتمدة؟','اكتب الإجابة هنا','عام']),
      line(['الدورة كام يوم؟','اكتب الإجابة هنا', first])
    ].join('\r\n'), 'text/csv');
  }else{
    downloadText('نموذج-مواعيد-الدورات.csv', [
      line(['الدورة','البداية','النهاية','الأيام','المعاد','المكان','السعر','ملاحظات']),
      line([first,'15/1/2027','15/3/2027','السبت والتلات','6 - 9 م','مدينة نصر','3500 جنيه','']),
    ].join('\r\n'), 'text/csv');
  }
}
async function saveBulk(){
  const items = bulkRows.filter(r=>r.item).map(r=>r.item);
  if(!items.length) return;
  const now = Date.now();
  $('bulkSaveBtn').disabled = true;
  if(bulkMode === 'training'){
    items.forEach((it, i)=> trainingRecords.push(Object.assign({id: uid('tq'), createdAt: now + i, updatedAt: now, by: currentUser.username}, it)));
    await persistTraining();
  }else{
    items.forEach(it=> scheduleRecords.push(Object.assign({id: uid('sc'), createdAt: now, updatedAt: now, by: currentUser.username}, it)));
    await persistSchedule();
  }
  closeBulkSheet();
  toast('اتضاف ' + items.length + ' ✅');
}

/* ================= صور الجدول ================= */
let schedImgIndex = [];
const schedImgCache = {};
function liveSchedImgs(){ return schedImgIndex.filter(x=>!x.deleted).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)); }
async function loadSchedImgIndex(){ schedImgIndex = await loadList(SCHEDIMG_INDEX_KEY); }
async function getSchedImg(id){
  if(schedImgCache[id]) return schedImgCache[id];
  const v = await Store.get(SCHEDIMG_PREFIX + id);
  if(v) schedImgCache[id] = v;
  return v;
}
async function renderScheduleImages(){
  const wrap = $('schedImgs');
  const imgs = liveSchedImgs();
  $('schedImgAddBtn').style.display = isOwner() ? 'inline-flex' : 'none';
  $('schedImgsBox').style.display = (imgs.length || isOwner()) ? 'block' : 'none';
  if(!imgs.length){
    wrap.innerHTML = '<div class="si-empty">' + (isOwner() ? 'ارفع صورة الجدول وهتظهر لكل مسؤولي التسجيل' : '') + '</div>';
    return;
  }
  wrap.innerHTML = '';
  for(const x of imgs){
    const card = document.createElement('div');
    card.className = 'si-card';
    card.innerHTML =
      '<button class="si-thumb"><span class="si-load">⏳</span></button>' +
      '<div class="si-title">' + escapeHtml(x.title || 'جدول المواعيد') + '</div>' +
      '<div class="si-acts">' +
        '<button class="btn btn-ghost btn-sm ts-mini" data-act="dl">⬇️ تنزيل</button>' +
        (isOwner() ? '<button class="btn btn-danger btn-sm ts-mini" data-act="del">🗑</button>' : '') +
      '</div>';
    wrap.appendChild(card);
    card.querySelector('[data-act="dl"]').onclick = async ()=>{
      const src = await getSchedImg(x.id);
      if(!src){ toast('الصورة لسه بتتحمل'); return; }
      const a = document.createElement('a');
      a.href = src; a.download = (x.title || 'جدول-المواعيد').replace(/[\\/:*?"<>|]/g,'-') + '.jpg';
      document.body.appendChild(a); a.click(); a.remove();
    };
    const del = card.querySelector('[data-act="del"]');
    if(del) del.onclick = ()=> deleteSchedImg(x.id);
    getSchedImg(x.id).then(src=>{
      const t = card.querySelector('.si-thumb');
      if(!src){ t.innerHTML = '<span class="si-load">⚠️</span>'; return; }
      t.innerHTML = '<img alt="" src="' + src + '">';
      t.onclick = ()=> openImgViewer(src);
    });
  }
}
async function uploadSchedImg(file){
  if(!file) return;
  if(!/^image\//.test(file.type)){ toast('لازم تختار صورة'); return; }
  const title = prompt('اسم الصورة (اختياري):', 'جدول ' + AR_MONTHS[new Date().getMonth()]);
  if(title === null) return;
  toast('جاري رفع الصورة...');
  let data;
  try{
    data = await compressImage(file, 2000, 0.82);           /* جودة عالية عشان الكلام يتقري */
    if(data.length > 1400000) data = await compressImage(file, 1600, 0.7);
    if(data.length > 2000000){ toast('الصورة كبيرة جداً — جرّب صورة أصغر'); return; }
  }catch(e){ toast('مقدرناش نقرأ الصورة'); return; }
  const id = uid('si');
  const ok = await Store.set(SCHEDIMG_PREFIX + id, data);
  if(!ok){ toast('⚠️ فشل رفع الصورة'); return; }
  schedImgCache[id] = data;
  const now = Date.now();
  schedImgIndex.push({id, title: title.trim(), createdAt: now, updatedAt: now, by: currentUser.username});
  const r = await saveList(SCHEDIMG_INDEX_KEY, schedImgIndex);
  schedImgIndex = r.merged;
  toast(r.ok ? 'اترفعت الصورة ✅' : '⚠️ فشل الحفظ');
  renderScheduleImages();
}
async function deleteSchedImg(id){
  if(!confirm('حذف الصورة دي؟')) return;
  const x = schedImgIndex.find(r=>r.id===id);
  if(x){ x.deleted = true; x.updatedAt = Date.now(); }
  const r = await saveList(SCHEDIMG_INDEX_KEY, schedImgIndex);
  schedImgIndex = r.merged;
  Store.set(SCHEDIMG_PREFIX + id, '');                   /* نفضّي المساحة */
  delete schedImgCache[id];
  toast('اتحذفت الصورة');
  renderScheduleImages();
}

/* ---------- ربط الأزرار ---------- */
$('trainingBulkBtn').onclick = ()=> openBulkSheet('training');
$('schedBulkBtn').onclick = ()=> openBulkSheet('schedule');
$('bulkText').oninput = previewFromText;
$('bulkFileBtn').onclick = ()=> $('bulkFile').click();
$('bulkFile').onchange = e=> previewFromFile(e.target.files[0]);
$('bulkTplBtn').onclick = downloadBulkTemplate;
$('bulkCancelBtn').onclick = closeBulkSheet;
$('bulkSaveBtn').onclick = saveBulk;
$('bulkOverlay').onclick = e=>{ if(e.target.id === 'bulkOverlay') closeBulkSheet(); };
$('schedImgAddBtn').onclick = ()=> $('schedImgFile').click();
$('schedImgFile').onchange = e=>{ uploadSchedImg(e.target.files[0]); e.target.value = ''; };
