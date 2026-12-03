/* ================= STATS ================= */
function leadMatchesPeriod(l){
  if(periodMode === 'all') return true;
  const ts = l.updatedAt || l.createdAt || 0;
  const d = new Date(ts);
  if(periodMode === 'month'){
    const val = $('periodMonthInput').value;
    if(!val) return true;
    const [y,m] = val.split('-').map(Number);
    return d.getFullYear() === y && (d.getMonth()+1) === m;
  }
  if(periodMode === 'year'){
    const y = parseInt($('periodYearInput').value, 10);
    if(!y) return true;
    return d.getFullYear() === y;
  }
  return true;
}
function renderStats(){
  let leads = statsScope ? sectionLeadsAll(statsScope).slice() : allLeads().filter(leadMatchesPeriod);
  const total = leads.length;
  const contacted = leads.filter(l=>lastContactOf(l)).length;
  $('statsTotal').innerHTML =
    'إجمالي المتقدمين: <b>' + total + '</b> — اتواصلنا مع <b>' + contacted + '</b>' +
    (total ? ' <span style="font-weight:500;color:var(--muted);font-size:12px;">('+Math.round(contacted/total*100)+'%)</span>' : '');

  const counts = {};
  STATUSES.forEach(s => counts[s.key] = 0);
  leads.forEach(l => { const k = l.status || 'new'; counts[k] = (counts[k]||0) + 1; });
  const rowsWrap = $('statsRows');
  rowsWrap.innerHTML = '';
  STATUSES.forEach(s=>{
    const count = counts[s.key] || 0;
    const pct = total ? Math.round((count/total)*100) : 0;
    const row = document.createElement('div');
    row.className = 'stat-row';
    row.innerHTML =
      '<div class="stat-row-top"><div class="stat-label"><span class="stat-dot" style="background:'+s.color+'"></span>'+s.label+'</div>' +
      '<div class="stat-figures"><b>'+count+'</b> · '+pct+'%</div></div>' +
      '<div class="stat-bar-track"><div class="stat-bar-fill" style="width:'+pct+'%;background:'+s.color+'"></div></div>';
    rowsWrap.appendChild(row);
  });

  renderAgentStats(leads);
  if(!statsScope) renderBreakdown();
}
function renderAgentStats(leads){
  const wrap = $('statsAgents');
  const map = {};
  leads.forEach(l=>{
    const seen = new Set();
    (l.history||[]).forEach(h=>{
      if(h.deleted || !CONTACT_METHODS.includes(h.method)) return;
      if(!map[h.by]) map[h.by] = {contacts:0, leads:new Set(), booked:new Set()};
      map[h.by].contacts++;
      map[h.by].leads.add(l.id);
      seen.add(h.by);
    });
    if(l.status === 'booked'){
      seen.forEach(by=>{ if(map[by]) map[by].booked.add(l.id); });
    }
  });
  const rows = Object.entries(map).sort((a,b)=> b[1].contacts - a[1].contacts);
  if(!rows.length){
    wrap.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:6px 4px;">لسه مفيش أي تواصل مسجل.</div>';
    return;
  }
  wrap.innerHTML = rows.map(([name,v])=>
    '<div class="agent-row"><div class="agent-name">👤 '+escapeHtml(name)+'</div>' +
    '<div class="agent-figs">' +
      '<span>تواصلات <b>'+v.contacts+'</b></span>' +
      '<span>عملاء <b>'+v.leads.size+'</b></span>' +
      '<span style="color:var(--green)">حجوزات <b style="color:var(--green)">'+v.booked.size+'</b></span>' +
    '</div></div>'
  ).join('');
}
function renderBreakdown(){
  const wrap = $('statsBreakdown');
  wrap.innerHTML = '';
  SECTIONS.forEach(sec=>{
    const leads = sectionLeadsAll(sec.id).filter(leadMatchesPeriod);
    const total = leads.length;
    const booked = leads.filter(l=>l.status==='booked').length;
    const notInterested = leads.filter(l=>l.status==='not_interested').length;
    const row = document.createElement('div');
    row.className = 'breakdown-row';
    row.innerHTML = '<div class="breakdown-name">'+sec.name+'</div><div class="breakdown-figs">' +
      '<span style="color:var(--green)">حجز <b>'+booked+'</b></span>' +
      '<span style="color:#D64545">مش مهتم <b>'+notInterested+'</b></span>' +
      '<span>الإجمالي <b>'+total+'</b></span></div>';
    wrap.appendChild(row);
  });
}

/* ================= ACTIVITY LOG (المطلب 1) ================= */
function startOfDay(d){ const x = new Date(d); x.setHours(0,0,0,0); return x.getTime(); }
function actRange(){
  const now = Date.now();
  const today0 = startOfDay(now);
  switch(actPeriod){
    case 'today':     return [today0, now];
    case 'yesterday': return [today0 - 86400000, today0];
    case 'week':      return [today0 - 6*86400000, now];
    case 'month':     return [today0 - 29*86400000, now];
    case 'custom': {
      const f = $('actFrom').value, t = $('actTo').value;
      const from = f ? new Date(f+'T00:00:00').getTime() : 0;
      const to   = t ? new Date(t+'T23:59:59').getTime() : now;
      return [from, to];
    }
    default: return [0, now];
  }
}
function renderActivityFilters(){
  const row = $('actAgentRow');
  const names = agentNames();
  row.innerHTML = '';
  const mk = (key, label)=>{
    const b = document.createElement('button');
    b.className = 'chip' + (actAgent===key ? ' active':'');
    b.textContent = label;
    b.onclick = ()=>{ actAgent = key; renderActivityFilters(); renderActivity(); };
    row.appendChild(b);
  };
  mk('all','الكل');
  names.forEach(n => mk(n, n));
}
function collectActivity(){
  const [from, to] = actRange();
  const out = [];
  const q = normAr(actSearch), qp = digitsOnly(actSearch);
  allLeads().forEach(l=>{
    (l.history||[]).forEach(h=>{
      if(h.deleted) return;
      if(h.method === 'created') return;
      if(actMethod !== 'all' && h.method !== actMethod) return;
      if(actMethod === 'all' && h.method === 'status') { /* مسموح في "الكل" */ }
      if(actAgent !== 'all' && h.by !== actAgent) return;
      const at = h.at || 0;
      if(at < from || at > to) return;
      if(actSearch.trim()){
        const okName = normAr(l.name).includes(q);
        const okPhone = qp && digitsOnly(l.phone).includes(qp);
        if(!okName && !okPhone) return;
      }
      out.push({h, lead:l});
    });
  });
  out.sort((a,b)=> (b.h.at||0) - (a.h.at||0));
  return out;
}
function renderActivity(){
  const items = collectActivity();
  const realContacts = items.filter(i => CONTACT_METHODS.includes(i.h.method));
  const uniqueLeads = new Set(realContacts.map(i=>i.lead.id));
  $('actTotal').innerHTML =
    'عدد التواصلات: <b>' + realContacts.length + '</b> — مع <b>' + uniqueLeads.size + '</b> متقدم' +
    (items.length !== realContacts.length ? ' <span style="font-weight:500;color:var(--muted);font-size:12px;">(+'+(items.length-realContacts.length)+' تغيير حالة)</span>' : '');

  /* ملخص لكل مسؤول تسجيل */
  const per = {};
  realContacts.forEach(i=>{
    if(!per[i.h.by]) per[i.h.by] = {n:0, leads:new Set(), m:{}};
    per[i.h.by].n++;
    per[i.h.by].leads.add(i.lead.id);
    per[i.h.by].m[i.h.method] = (per[i.h.by].m[i.h.method]||0)+1;
  });
  const perRows = Object.entries(per).sort((a,b)=>b[1].n-a[1].n);
  $('actAgentSummary').innerHTML = perRows.length
    ? perRows.map(([name,v])=>
        '<div class="agent-row"><div class="agent-name">👤 '+escapeHtml(name)+'</div><div class="agent-figs">' +
        '<span>تواصلات <b>'+v.n+'</b></span><span>عملاء <b>'+v.leads.size+'</b></span>' +
        (v.m.call ? '<span>📞 <b>'+v.m.call+'</b></span>' : '') +
        (v.m.wa   ? '<span>🟢 <b>'+v.m.wa+'</b></span>'   : '') +
        (v.m.sms  ? '<span>✉️ <b>'+v.m.sms+'</b></span>'  : '') +
        (v.m.visit? '<span>🤝 <b>'+v.m.visit+'</b></span>': '') +
        '</div></div>').join('')
    : '';

  const wrap = $('actList');
  if(!items.length){
    wrap.innerHTML = '<div class="empty-state"><div class="big">🗂️</div><p>مفيش تواصل مسجل في الفترة دي.<br>جرّب توسّع الفترة الزمنية.</p></div>';
    return;
  }
  wrap.innerHTML = '';
  items.slice(0, 400).forEach(({h, lead})=>{
    const sec = sectionMap[lead._sec] || {name:'—', color:'#8A93A6'};
    const label = h.method === 'status'
      ? '🔄 غيّر الحالة إلى «' + (h.detail||'') + '»'
      : (METHOD_LABELS[h.method] || h.method);
    const row = document.createElement('div');
    row.className = 'act-row';
    row.innerHTML =
      '<div class="act-head">' +
        '<div><div class="act-name">'+escapeHtml(lead.name||'بدون اسم')+'</div>' +
        '<div class="act-phone ltr">'+escapeHtml(lead.phone||'')+'</div></div>' +
        '<span class="who-pill">'+escapeHtml(h.by)+'</span>' +
      '</div>' +
      '<div class="act-body">' +
        escapeHtml(label) + '<br>' +
        '🗓️ <b>'+fmtDateTime(h.at)+'</b> <span style="color:var(--muted)">('+relTime(h.at)+')</span><br>' +
        '<span style="color:'+sec.color+'">◆</span> '+escapeHtml(sec.name) +
        (h.note ? '<div class="history-note">📝 '+escapeHtml(h.note)+'</div>' : '') +
      '</div>';
    row.onclick = ()=>{
      pushView({view:'sectionView', section: lead._sec});
      openEditSheet(lead.id);
    };
    wrap.appendChild(row);
  });
  if(items.length > 400){
    const more = document.createElement('div');
    more.style.cssText = 'text-align:center;font-size:12px;color:var(--muted);padding:10px;';
    more.textContent = 'معروض أول 400 سجل من إجمالي ' + items.length + ' — ضيّق الفلتر لعرض الباقي.';
    wrap.appendChild(more);
  }
}
function exportActivityCsv(){
  const items = collectActivity();
  if(!items.length){ toast('مفيش سجلات للتصدير'); return; }
  const head = ['اسم المتقدم','رقم الهاتف','القسم','مسؤول التسجيل','طريقة التواصل','التاريخ','اليوم','الوقت','ملاحظة'];
  const rows = items.map(({h, lead})=>{
    const d = new Date(h.at);
    return [
      lead.name||'', lead.phone||'',
      (sectionMap[lead._sec]||{}).name||'',
      h.by||'',
      h.method==='status' ? ('تغيير الحالة إلى '+(h.detail||'')) : (METHOD_LABELS[h.method]||h.method),
      d.toLocaleDateString('ar-EG'),
      d.toLocaleDateString('ar-EG',{weekday:'long'}),
      d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'}),
      h.note||''
    ];
  });
  downloadText('سجل-التواصل.csv', toCsv([head, ...rows]), 'text/csv');
  toast('اتنزّل الملف ✅');
}
function toCsv(rows){
  return rows.map(r => r.map(c => '"' + String(c==null?'':c).replace(/"/g,'""') + '"').join(',')).join('\r\n');
}

