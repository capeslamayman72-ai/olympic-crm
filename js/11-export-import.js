/* ================= EXPORT (المطلب 3) ================= */
function renderExportFilters(){
  /* الحالات */
  const sr = $('expStatusRow');
  sr.innerHTML = '';
  STATUSES.forEach(s=>{
    const b = document.createElement('button');
    b.className = 'chip' + (expStatuses.has(s.key) ? ' on':'');
    b.textContent = s.label;
    b.onclick = ()=>{
      expStatuses.has(s.key) ? expStatuses.delete(s.key) : expStatuses.add(s.key);
      clearPreset(); renderExportFilters(); renderExport();
    };
    sr.appendChild(b);
  });
  /* الأقسام */
  const secR = $('expSectionRow');
  secR.innerHTML = '';
  SECTIONS.forEach(s=>{
    const b = document.createElement('button');
    b.className = 'chip' + (expSections.has(s.id) ? ' on':'');
    b.textContent = s.name;
    b.onclick = ()=>{
      expSections.has(s.id) ? expSections.delete(s.id) : expSections.add(s.id);
      renderExportFilters(); renderExport();
    };
    secR.appendChild(b);
  });
  /* المحافظة */
  if($('expGov').options.length === 0){
    $('expGov').innerHTML = '<option value="">كل المحافظات</option>' +
      GOVERNORATES.map(g=>'<option value="'+g+'">'+g+'</option>').join('');
  }
  /* مسؤول التسجيل */
  const cur = $('expAgent').value;
  $('expAgent').innerHTML = '<option value="">كل مسؤولي التسجيل</option>' +
    agentNames().map(n=>'<option value="'+escapeHtml(n)+'">تواصل معاه: '+escapeHtml(n)+'</option>').join('');
  if(cur) $('expAgent').value = cur;
}
function clearPreset(){
  [...$('expPresetRow').children].forEach(c=>c.classList.remove('active'));
}
function applyPreset(p){
  expStatuses = new Set();
  if(p === 'replied')        expStatuses.add('replied');
  else if(p === 'booked')    expStatuses.add('booked');
  else if(p === 'interested'){ expStatuses.add('replied'); expStatuses.add('will_book'); }
  renderExportFilters();
  renderExport();
}
function currentPreset(){
  const active = [...$('expPresetRow').children].find(c=>c.classList.contains('active'));
  return active ? active.dataset.preset : null;
}
function getExportLeads(){
  let leads = exportScope ? sectionLeads(exportScope).map(l=>({...l,_sec:exportScope})) : allLeads();
  leads = leads.filter(l => !l.enrolledAt);   /* الملتحقين بقوا دارسين مش عملاء */
  if(expSections.size) leads = leads.filter(l => expSections.has(l._sec));

  const preset = currentPreset();
  if(preset === 'not_booked')      leads = leads.filter(l => l.status !== 'booked');
  else if(preset === 'no_contact') leads = leads.filter(l => !lastContactOf(l));

  if(expStatuses.size) leads = leads.filter(l => expStatuses.has(l.status || 'new'));

  const gov = $('expGov').value;
  if(gov) leads = leads.filter(l => l.gov === gov);

  const agent = $('expAgent').value;
  if(agent) leads = leads.filter(l => (l.history||[]).some(h => !h.deleted && h.by === agent && CONTACT_METHODS.includes(h.method)));

  const f = $('expFrom').value, t = $('expTo').value;
  if(f){ const from = new Date(f+'T00:00:00').getTime(); leads = leads.filter(l => (l.createdAt||0) >= from); }
  if(t){ const to = new Date(t+'T23:59:59').getTime();  leads = leads.filter(l => (l.createdAt||0) <= to); }

  leads = leads.filter(l => phoneKey(l.phone));

  if(expDedup){
    const seen = new Set();
    leads = leads.filter(l=>{
      const k = phoneKey(l.phone);
      if(seen.has(k)) return false;
      seen.add(k); return true;
    });
  }
  leads.sort((a,b)=> (b.updatedAt||0)-(a.updatedAt||0));
  return leads;
}
function buildExportText(leads, format){
  if(format === 'phone') return leads.map(l=>localPhone(l.phone)).join('\n');
  if(format === 'intl')  return leads.map(l=>intlPhone(l.phone)).join('\n');
  if(format === 'csv')   return exportCsvText(leads);
  return leads.map(l => (l.name||'') + ' - ' + localPhone(l.phone)).join('\n');
}
function exportCsvText(leads){
  const head = ['الاسم','رقم الهاتف','الرقم الدولي','القسم','الحالة','المحافظة','تاريخ التسجيل','آخر تواصل','مسؤول التسجيل اللي تواصل','طريقة آخر تواصل','عدد التواصلات','آخر ملاحظة'];
  const rows = leads.map(l=>{
    const lc = lastContactOf(l);
    const nCon = (l.history||[]).filter(h=>!h.deleted && CONTACT_METHODS.includes(h.method)).length;
    const lastNote = (l.noteItems||[]).filter(n=>!n.deleted).slice(-1)[0];
    return [
      l.name||'', localPhone(l.phone), intlPhone(l.phone),
      (sectionMap[l._sec]||{}).name||'',
      (statusMap[l.status]||statusMap.new).label,
      l.gov||'',
      l.createdAt ? new Date(l.createdAt).toLocaleDateString('ar-EG') : '',
      lc ? fmtDateTime(lc.at) : 'لم يتم التواصل',
      lc ? lc.by : '',
      lc ? (METHOD_LABELS[lc.method]||lc.method) : '',
      nCon,
      lastNote ? lastNote.text : ''
    ];
  });
  return toCsv([head, ...rows]);
}
function buildVcf(leads){
  return leads.map(l=>
    'BEGIN:VCARD\r\nVERSION:3.0\r\n' +
    'FN:' + (l.name||'متقدم') + '\r\n' +
    'N:' + (l.name||'متقدم') + ';;;;\r\n' +
    'TEL;TYPE=CELL:' + intlPhone(l.phone) + '\r\n' +
    'NOTE:' + ((sectionMap[l._sec]||{}).name||'') + ' - ' + (statusMap[l.status]||statusMap.new).label + '\r\n' +
    'END:VCARD'
  ).join('\r\n');
}
function renderExport(){
  const leads = getExportLeads();
  $('exportTotal').innerHTML = 'عدد الأرقام في الفلتر ده: <b>' + leads.length + '</b>' +
    (expDedup ? ' <span style="font-weight:500;color:var(--muted);font-size:12px;">(بدون تكرار)</span>' : '');
  const wrap = $('exportList');
  wrap.innerHTML = '';
  if(leads.length === 0){
    wrap.innerHTML = '<div class="empty-state" style="padding:24px 10px;"><p>لا يوجد أرقام مطابقة للفلاتر دي.</p></div>';
    return;
  }
  leads.slice(0,300).forEach(l=>{
    const st = statusMap[l.status] || statusMap.new;
    const row = document.createElement('div');
    row.className = 'export-row';
    row.innerHTML =
      '<span class="en">'+escapeHtml(l.name||'')+'</span>' +
      '<span class="status-pill" style="background:'+st.color+';font-size:10px;">'+st.label+'</span>' +
      '<span class="ph ltr">'+escapeHtml(localPhone(l.phone))+'</span>';
    wrap.appendChild(row);
  });
  if(leads.length > 300){
    const more = document.createElement('div');
    more.style.cssText = 'text-align:center;font-size:12px;color:var(--muted);padding:10px;';
    more.textContent = 'معروض أول 300 — التصدير والنسخ بياخدوا الـ ' + leads.length + ' كلهم.';
    wrap.appendChild(more);
  }
}

/* ================= IMPORT ================= */
function renderImport(){
  const cur = $('impSection').value;
  $('impSection').innerHTML = SECTIONS.map(s=>'<option value="'+s.id+'">'+escapeHtml(s.name)+'</option>').join('');
  if(cur && sectionMap[cur]) $('impSection').value = cur;
  if($('impGov').options.length === 0){
    $('impGov').innerHTML = '<option value="">بدون محافظة</option>' + GOVERNORATES.map(g=>'<option value="'+g+'">'+g+'</option>').join('');
  }
  $('impResult').innerHTML = '';
}
function parseImportLines(text){
  const out = [];
  String(text||'').split(/\r?\n/).forEach(line=>{
    const raw = line.trim();
    if(!raw) return;
    let name = '', phone = '';
    const parts = raw.split(/[,;\t]/);
    if(parts.length >= 2){
      const a = parts[0].trim(), b = parts.slice(1).join(' ').trim();
      if(digitsOnly(b).length >= 8){ name = a; phone = b; }
      else if(digitsOnly(a).length >= 8){ phone = a; name = b; }
      else return;
    }else{
      phone = raw;
    }
    const k = phoneKey(phone);
    if(k.length < 8) return;
    out.push({name: name.trim(), phone: toEnDigits(phone).replace(/[^\d+]/g,'')});
  });
  return out;
}
async function runImport(){
  const sid = $('impSection').value;
  const gov = $('impGov').value;
  const parsed = parseImportLines($('impText').value);
  if(!parsed.length){ toast('مفيش أرقام صالحة في النص'); return; }
  if(!data[sid]) data[sid] = [];
  const existing = new Set(sectionLeadsAll(sid).map(l=>phoneKey(l.phone)));
  let added = 0, skipped = 0;
  const now = Date.now();
  parsed.forEach((p, i)=>{
    const k = phoneKey(p.phone);
    if(existing.has(k)){ skipped++; return; }
    existing.add(k);
    data[sid].push({
      id: uid(),
      name: p.name || ('متقدم — ' + k.slice(-4)),
      phone: p.phone, gov,
      status:'new', createdAt: now + i, updatedAt: now + i,
      createdBy: currentUser.username, voiceCount: 0, noteItems: [],
      history: [{id: uid('h'), by: currentUser.username, method:'created', at: now + i}]
    });
    added++;
  });
  await saveData();
  $('impResult').innerHTML =
    '<div class="new-account-result">تمت الإضافة ✅<br>اتضاف: <b>'+added+'</b> رقم — اتجاهل (مكرر): <b>'+skipped+'</b></div>';
  $('impText').value = '';
  toast('اتضاف ' + added + ' رقم');
}

