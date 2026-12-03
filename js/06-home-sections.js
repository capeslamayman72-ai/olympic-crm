/* ================= HOME ================= */
function sectionBadgeInner(sec){
  if(SECTION_ICONS[sec.id]) return SECTION_ICONS[sec.id];
  if(sec.icon) return '<span style="font-size:21px;line-height:1;">'+sec.icon+'</span>';
  return escapeHtml((sec.name||'؟').trim().charAt(0));
}
function renderHome(){
  $('myPointsN').textContent = myPoints();
  const grid = $('secGrid');
  grid.innerHTML = '';
  SECTIONS.forEach(sec=>{
    const leads = sectionLeads(sec.id);
    const booked = leads.filter(l=>l.status==='booked').length;
    const noContact = leads.filter(l=>!lastContactOf(l)).length;
    const enrolled = sectionLeadsAll(sec.id).filter(l=>l.enrolledAt).length;
    const card = document.createElement('button');
    card.className = 'sec-card';
    card.innerHTML =
      (isOwner() ? '<span class="sec-edit" title="تعديل الدورة">✎</span>' : '') +
      '<div class="badge" style="background:'+sec.color+'">'+sectionBadgeInner(sec)+'</div>' +
      '<div class="sec-name">'+escapeHtml(sec.name)+'</div>' +
      '<div class="sec-count">👤 <b>'+leads.length+'</b>' +
        (booked ? '<span class="sep">·</span><span style="color:var(--green)">✅ <b style="color:var(--green)">'+booked+'</b></span>' : '') +
        (noContact ? '<span class="sep">·</span><span style="color:var(--danger)">⏳ <b style="color:var(--danger)">'+noContact+'</b></span>' : '') +
        (enrolled ? '<span class="sep">·</span><span style="color:#4A47A3">🎓 <b style="color:#4A47A3">'+enrolled+'</b></span>' : '') +
      '</div>';
    card.onclick = ()=> pushView({view:'sectionView', section: sec.id});
    const ed = card.querySelector('.sec-edit');
    if(ed) ed.onclick = (e)=>{ e.stopPropagation(); openSectionSheet(sec.id); };
    grid.appendChild(card);
  });
  if(isOwner()){
    const add = document.createElement('button');
    add.className = 'add-sec-card';
    add.innerHTML = '<span class="plus">＋</span>إضافة دورة جديدة';
    add.onclick = ()=> openSectionSheet(null);
    grid.appendChild(add);
  }
}

/* ================= SECTION LIST ================= */
function renderFilters(){
  const row = $('filterRow');
  const items = [
    {key:'all', label:'الكل'},
    {key:'__nocontact', label:'⏳ متواصلناش'},
    {key:'__contacted', label:'✅ اتواصلنا'},
    ...STATUSES
  ];
  row.innerHTML = '';
  items.forEach(it=>{
    const chip = document.createElement('button');
    chip.className = 'chip' + (statusFilter===it.key ? ' active':'');
    chip.textContent = it.label;
    chip.onclick = ()=>{ statusFilter = it.key; renderFilters(); renderLeads(); };
    row.appendChild(chip);
  });
}
function renderLeads(){
  const list = $('leadsList');
  let leads = sectionLeads(currentSection).slice();

  if(statusFilter === '__nocontact')      leads = leads.filter(l=>!lastContactOf(l));
  else if(statusFilter === '__contacted') leads = leads.filter(l=>!!lastContactOf(l));
  else if(statusFilter !== 'all')         leads = leads.filter(l => (l.status||'new') === statusFilter);

  if(searchTerm.trim()){
    const t = normAr(searchTerm), tp = digitsOnly(searchTerm);
    leads = leads.filter(l => normAr(l.name).includes(t) || (tp && digitsOnly(l.phone).includes(tp)));
  }
  leads.sort((a,b)=> (b.updatedAt||0) - (a.updatedAt||0));
  $('lastSync').textContent = 'آخر تحديث: ' + new Date().toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'}) +
    ' — عدد النتائج: ' + leads.length;

  if(leads.length === 0){
    list.innerHTML = '<div class="empty-state"><div class="big">📋</div><p>لا يوجد متقدمين مطابقين.<br>اضغط على زر (+) عشان تضيف متقدم جديد.</p></div>';
    return;
  }
  list.innerHTML = '';
  leads.forEach(l=>{
    const st = statusMap[l.status] || statusMap.new;
    const initial = (l.name||'؟').trim().charAt(0) || '؟';
    const lc = lastContactOf(l);
    const lastNote = (l.noteItems||[]).filter(n=>!n.deleted).slice(-1)[0];
    const preview = lastNote ? lastNote.text : (l.voiceCount ? '🎙️ ملاحظة صوتية' : '');

    const contactLine = lc
      ? '<div class="lead-contact-line">📌 آخر تواصل: <b>'+escapeHtml(lc.by)+'</b> · '+
        escapeHtml((METHOD_LABELS[lc.method]||lc.method))+' · <b>'+fmtShort(lc.at)+'</b> ('+relTime(lc.at)+')</div>'
      : '<div class="lead-contact-line none">⏳ لسه محدش تواصل مع المتقدم ده</div>';

    const card = document.createElement('div');
    card.className = 'lead-card';
    card.innerHTML =
      '<div class="lead-top">' +
        '<div class="avatar">'+escapeHtml(initial)+'</div>' +
        '<div class="lead-info">' +
          '<div class="lead-name" style="color:'+st.color+'">'+escapeHtml(l.name || 'بدون اسم')+
            (l.voiceCount ? ' <span style="font-size:11px;">🎙️'+l.voiceCount+'</span>' : '')+'</div>' +
          '<div class="lead-phone ltr">'+escapeHtml(l.phone || '')+'</div>' +
          (l.gov ? '<div class="lead-gov">📍 '+escapeHtml(l.gov)+'</div>' : '') +
        '</div>' +
        '<div class="lead-actions">' +
          '<button class="icon-btn call" data-act="call" title="اتصال">'+phoneIcon()+'</button>' +
          '<button class="icon-btn sms" data-act="sms" title="رسالة SMS">'+smsIcon()+'</button>' +
          '<button class="icon-btn wa" data-act="wa" title="واتساب">'+waIcon()+'</button>' +
        '</div>' +
      '</div>' +
      contactLine +
      '<div class="lead-bottom">' +
        '<span class="status-pill" style="background:'+st.color+'">'+st.label+'</span>' +
        '<span class="lead-note-preview">'+escapeHtml(preview)+'</span>' +
      '</div>';

    card.querySelector('[data-act="call"]').onclick = async (e)=>{
      e.stopPropagation();
      await logContact(currentSection, l.id, 'call');
      renderLeads();
      window.location.href = telHref(l.phone);
    };
    card.querySelector('[data-act="sms"]').onclick = async (e)=>{
      e.stopPropagation();
      await logContact(currentSection, l.id, 'sms');
      renderLeads();
      window.location.href = 'sms:' + toEnDigits(l.phone).replace(/[^\d+]/g,'');
    };
    card.querySelector('[data-act="wa"]').onclick = async (e)=>{
      e.stopPropagation();
      await logContact(currentSection, l.id, 'wa');
      renderLeads();
      window.open('https://wa.me/' + normalizeForWhatsapp(l.phone), '_blank');
    };
    card.onclick = ()=> openEditSheet(l.id);
    list.appendChild(card);
  });
}
async function logContact(sectionId, leadId, method, opts){
  const arr = data[sectionId]; if(!arr) return;
  const lead = arr.find(x=>x.id===leadId); if(!lead) return;
  if(!lead.history) lead.history = [];
  lead.history.push({
    id: uid('h'),
    by: currentUser.username,
    method,
    at: (opts && opts.at) || Date.now(),
    note: (opts && opts.note) || ''
  });
  lead.updatedAt = Date.now();
  await saveData();
}

