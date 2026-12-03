/* ================= نظام النقاط والبونص ================= */
function pointsRange(mode, monthVal){
  const now = Date.now();
  const d = new Date();
  if(mode === 'month'){
    const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    return [start, now];
  }
  if(mode === 'prev'){
    const start = new Date(d.getFullYear(), d.getMonth()-1, 1).getTime();
    const end   = new Date(d.getFullYear(), d.getMonth(), 1).getTime() - 1;
    return [start, end];
  }
  if(mode === 'pick' && monthVal){
    const [y,m] = monthVal.split('-').map(Number);
    const start = new Date(y, m-1, 1).getTime();
    const end   = new Date(y, m, 1).getTime() - 1;
    return [start, end];
  }
  return [0, now];
}
function computeScores(range){
  /* أي حاجة قبل آخر تصفير مش بتتحسب */
  const cut = settings.pointsResetAt || 0;
  const from = Math.max(range[0], cut);
  const to = range[1];
  const map = {};
  const ensure = n => (map[n] = map[n] || {name:n, points:0, bookings:0, contacts:0, leads:new Set()});
  agentNames().forEach(ensure);
  allLeads().forEach(l=>{
    (l.history||[]).forEach(h=>{
      if(h.deleted || !CONTACT_METHODS.includes(h.method)) return;
      const at = h.at || 0;
      if(at < from || at > to) return;
      const a = ensure(h.by); a.contacts++; a.leads.add(l.id);
    });
    if(l.status === 'booked' && l.bookedBy){
      const at = l.bookedAt || l.updatedAt || 0;
      if(at >= from && at <= to){
        const a = ensure(l.bookedBy);
        a.bookings++;
        a.points += (settings.pointsPerBooking || 1);
      }
    }
  });
  return Object.values(map)
    .map(a=>({...a, leadCount:a.leads.size, bonus: a.points * (settings.pointValue || 0)}))
    .sort((x,y)=> y.points - x.points || y.bookings - x.bookings || y.contacts - x.contacts);
}
let pointsMode = 'month';
function renderPoints(){
  const range = pointsRange(pointsMode, $('pointsMonth').value);
  const rows = computeScores(range);
  const totalPts = rows.reduce((s,r)=>s+r.points,0);
  const totalBonus = rows.reduce((s,r)=>s+r.bonus,0);

  $('pointsTotal').innerHTML =
    'إجمالي النقاط في الفترة: <b>' + totalPts + '</b>' +
    (settings.pointValue ? ' — إجمالي البونص: <b>' + totalBonus.toLocaleString('ar-EG') + '</b> ' + escapeHtml(settings.currency) : '');

  const wrap = $('pointsList');
  const scored = rows.filter(r => r.points > 0 || r.contacts > 0);
  if(!scored.length){
    wrap.innerHTML = '<div class="empty-state"><div class="big">🏆</div><p>لسه مفيش نشاط في الفترة دي.</p></div>';
    return;
  }
  const medals = ['🥇','🥈','🥉'];
  wrap.innerHTML = scored.map((r,i)=>{
    const isMe = currentUser && r.name === currentUser.username;
    const rank = r.points > 0 ? (medals[i] || ('#' + (i+1))) : '—';
    return '<div class="rank-row'+(isMe?' me':'')+'">' +
      '<div class="rank-badge">'+rank+'</div>' +
      '<div class="rank-info">' +
        '<div class="rank-name">'+escapeHtml(r.name)+(isMe?' <span style="font-size:10.5px;color:var(--gold)">(أنت)</span>':'')+'</div>' +
        '<div class="rank-sub">حجوزات <b>'+r.bookings+'</b> · تواصلات <b>'+r.contacts+'</b> · عملاء <b>'+r.leadCount+'</b></div>' +
      '</div>' +
      '<div class="rank-pts">' +
        '<div class="rank-pts-n">'+r.points+'</div>' +
        '<div class="rank-pts-l">نقطة</div>' +
        (settings.pointValue ? '<div class="rank-bonus">'+r.bonus.toLocaleString('ar-EG')+' '+escapeHtml(settings.currency)+'</div>' : '') +
      '</div>' +
    '</div>';
  }).join('');
}
function exportPointsCsv(){
  const rows = computeScores(pointsRange(pointsMode, $('pointsMonth').value));
  const head = ['الترتيب','مسؤول التسجيل','النقاط','الحجوزات','التواصلات','عدد العملاء','البونص ('+settings.currency+')'];
  const body = rows.map((r,i)=>[i+1, r.name, r.points, r.bookings, r.contacts, r.leadCount, r.bonus]);
  downloadText('نقاط-البونص.csv', toCsv([head, ...body]), 'text/csv');
  toast('اتنزّل الملف ✅');
}
function myPoints(){
  if(!currentUser) return 0;
  const r = computeScores(pointsRange('month')).find(x=>x.name === currentUser.username);
  return r ? r.points : 0;
}

/* ---------- تصفير دورة البونص ---------- */
function renderResetInfo(){
  const box = $('resetInfo');
  if(!box) return;
  box.innerHTML = settings.pointsResetAt
    ? 'الدورة الحالية بدأت من: <b>' + fmtDateTime(settings.pointsResetAt) + '</b>'
    : 'لسه مفيش تصفير — النقاط محسوبة من أول يوم.';

  const hist = (settings.resetHistory || []).slice().reverse();
  const wrap = $('resetHistoryBox');
  if(!wrap) return;
  if(!hist.length){ wrap.innerHTML = ''; return; }
  wrap.innerHTML = '<div class="filter-block-title">كشوف الدورات السابقة</div>' +
    hist.map(function(h, i){
      const rows = (h.totals || []).map(function(t){
        return '<div style="display:flex;justify-content:space-between;font-size:11.5px;padding:3px 0;">' +
               '<span>' + escapeHtml(t.name) + '</span>' +
               '<span><b>' + t.points + '</b> نقطة' +
               (t.bonus ? ' · ' + money(t.bonus) + ' ' + escapeHtml(h.currency || 'جنيه') : '') + '</span></div>';
      }).join('') || '<div style="font-size:11.5px;color:var(--muted);">مفيش نقاط في الدورة دي</div>';
      return '<div class="account-row" style="display:block;">' +
        '<div style="font-size:11.5px;font-weight:700;margin-bottom:6px;">دورة اتقفلت ' + fmtDateTime(h.at) +
        ' <span style="color:var(--muted);font-weight:500;">— بواسطة ' + escapeHtml(h.by || '—') + '</span></div>' +
        rows +
        '<button class="btn btn-ghost btn-sm" style="width:100%;margin-top:8px;" data-cycle="' + i + '">⬇️ تنزيل الكشف</button>' +
        '</div>';
    }).join('');

  wrap.querySelectorAll('[data-cycle]').forEach(function(btn){
    btn.onclick = function(){
      const h = hist[Number(btn.dataset.cycle)];
      const head = ['مسؤول التسجيل','النقاط','الحجوزات','البونص (' + (h.currency||'جنيه') + ')'];
      const rows = (h.totals||[]).map(t => [t.name, t.points, t.bookings || 0, t.bonus || 0]);
      const stamp = new Date(h.at).toISOString().slice(0,10);
      downloadText('كشف-بونص-' + stamp + '.csv', toCsv([head].concat(rows)), 'text/csv');
      toast('اتنزّل الكشف ✅');
    };
  });
}
async function resetPointsCycle(){
  const rows = computeScores(pointsRange('all')).filter(r => r.points > 0);
  const totalPts = rows.reduce((a,r)=>a+r.points, 0);
  const totalBonus = rows.reduce((a,r)=>a+r.bonus, 0);

  let msg = 'هيتم تصفير نقاط كل الفريق والبدء من جديد.\n\n';
  if(rows.length){
    msg += 'الدورة الحالية:\n';
    rows.forEach(r => { msg += '• ' + r.name + ': ' + r.points + ' نقطة'
      + (settings.pointValue ? ' (' + money(r.bonus) + ' ' + (settings.currency||'جنيه') + ')' : '') + '\n'; });
    msg += '\nالإجمالي: ' + totalPts + ' نقطة'
      + (settings.pointValue ? ' — ' + money(totalBonus) + ' ' + (settings.currency||'جنيه') : '') + '\n\n';
  }else{
    msg += 'مفيش نقاط في الدورة الحالية.\n\n';
  }
  msg += 'الكشف ده هيتحفظ وتقدر تنزّله بعدين.\nالحجوزات والبيانات مش هتتأثر.\n\nتكمّل؟';

  if(!confirm(msg)) return;

  if(!Array.isArray(settings.resetHistory)) settings.resetHistory = [];
  settings.resetHistory.push({
    at: Date.now(),
    by: currentUser.username,
    currency: settings.currency || 'جنيه',
    totals: rows.map(r => ({name: r.name, points: r.points, bookings: r.bookings, bonus: r.bonus}))
  });
  if(settings.resetHistory.length > 24) settings.resetHistory = settings.resetHistory.slice(-24);
  settings.pointsResetAt = Date.now();
  await saveSettings();
  renderResetInfo();
  toast('اتصفّرت النقاط — دورة جديدة بدأت ✅');
}

/* ================= إدارة الدورات ================= */
let editingSectionId = null;
function openSectionSheet(id){
  editingSectionId = id || null;
  const s = id ? sectionMap[id] : null;
  $('secSheetTitle').textContent = id ? 'تعديل الدورة' : 'إضافة دورة جديدة';
  $('secNameInput').value = s ? s.name : '';
  $('secColorSel').value  = s ? s.color : SECTION_PALETTE[SECTIONS.length % SECTION_PALETTE.length];
  $('secDeleteBtn').style.display = id ? 'block' : 'none';
  renderSecColors();
  renderSecEmojis(s ? s.icon : '');
  $('sectionOverlay').classList.add('open');
}
function renderSecColors(){
  const wrap = $('secColorGrid');
  const cur = $('secColorSel').value;
  wrap.innerHTML = '';
  SECTION_PALETTE.forEach(c=>{
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'color-dot' + (c === cur ? ' sel' : '');
    b.style.background = c;
    b.onclick = ()=>{ $('secColorSel').value = c; renderSecColors(); };
    wrap.appendChild(b);
  });
}
function renderSecEmojis(cur){
  const wrap = $('secEmojiGrid');
  $('secEmojiSel').value = cur || '';
  wrap.innerHTML = '';
  SECTION_EMOJIS.forEach(e=>{
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emoji-opt' + (e === cur ? ' sel' : '');
    b.textContent = e;
    b.onclick = ()=>{ renderSecEmojis(e); };
    wrap.appendChild(b);
  });
}
async function saveSection(){
  const name = $('secNameInput').value.trim();
  if(!name){ toast('اكتب اسم الدورة'); return; }
  const color = $('secColorSel').value;
  const icon  = $('secEmojiSel').value;
  if(editingSectionId){
    const s = sectionMap[editingSectionId];
    if(s){ s.name = name; s.color = color; s.icon = icon; s.updatedAt = Date.now(); }
  }else{
    const dupe = SECTIONS.find(s => normAr(s.name) === normAr(name));
    if(dupe){ toast('فيه دورة بنفس الاسم بالفعل'); return; }
    const id = 'sec' + Date.now().toString(36) + Math.random().toString(36).slice(2,5);
    SECTIONS.push({id, name, color, icon: icon || '🏅', custom:true, updatedAt: Date.now()});
    if(!data[id]) data[id] = [];
  }
  await saveSections();
  await saveData();
  $('sectionOverlay').classList.remove('open');
  renderHome();
  toast(editingSectionId ? 'اتعدّلت الدورة ✅' : 'اتضافت الدورة ✅');
}
async function deleteSection(){
  if(!editingSectionId) return;
  const n = sectionLeadsAll(editingSectionId).length;
  if(n > 0){
    alert('مش ممكن تحذف الدورة دي وفيها ' + n + ' متقدم.\nانقل أو احذف المتقدمين الأول.');
    return;
  }
  if(!confirm('متأكد إنك عايز تحذف دورة «' + sectionMap[editingSectionId].name + '»؟')) return;
  const rec = allSectionRecords.find(s=>s.id === editingSectionId) || sectionMap[editingSectionId];
  if(rec){ rec.deleted = true; rec.updatedAt = Date.now(); }
  SECTIONS = SECTIONS.filter(s=>s.id !== editingSectionId);
  await saveSections();
  $('sectionOverlay').classList.remove('open');
  renderHome();
  toast('اتحذفت الدورة');
}

