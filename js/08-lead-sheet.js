/* ================= LEAD SHEET ================= */
function fillGovSelect(selected){
  const sel = $('govInput');
  sel.innerHTML = '<option value="">اختر المحافظة</option>' +
    GOVERNORATES.map(g => '<option value="'+g+'" '+(g===selected?'selected':'')+'>'+g+'</option>').join('');
}
function openAddSheet(){
  editingId = null;
  currentVoiceNotes = [];
  $('sheetTitle').textContent = 'إضافة متقدم جديد';
  $('nameInput').value = '';
  $('phoneInput').value = '';
  $('notesInput').value = '';
  $('notesInput').placeholder = 'اكتب ملاحظة عن المكالمة أو المتقدم...';
  fillGovSelect('');
  $('statusSection').style.display = 'none';
  $('deleteBtn').style.display = 'none';
  $('notesToolbar').style.display = 'none';
  $('historyWrap').style.display = 'none';
  $('shareToChatBtn').style.display = 'none';
  $('leadOverlay').classList.add('open');
}
async function openEditSheet(id){
  const found = findLead(id);
  if(!found) return;
  const l = found.lead;
  currentSection = found.sec;
  editingId = id;
  $('sheetTitle').textContent = 'بيانات المتقدم';
  $('nameInput').value = l.name || '';
  $('phoneInput').value = l.phone || '';
  $('notesInput').value = '';
  $('notesInput').placeholder = 'اكتب ملاحظة جديدة... (هتتسجل باسمك وبتاريخ النهارده)';
  fillGovSelect(l.gov || '');
  $('statusSection').style.display = 'block';
  $('deleteBtn').style.display = 'block';
  $('notesToolbar').style.display = 'block';
  $('historyWrap').style.display = 'block';
  $('shareToChatBtn').style.display = chatAvailable() ? 'block' : 'none';
  $('recLive').style.display = 'none';
  recording = false;
  renderStatusGrid(l.status || 'new');
  renderHistory(l);
  currentVoiceNotes = [];
  $('notesTimeline').innerHTML = '<div style="font-size:12px;color:var(--muted);">جاري تحميل الملاحظات...</div>';
  $('leadOverlay').classList.add('open');

  currentVoiceNotes = await loadVoiceNotes(id);
  /* مزامنة العدّاد لو البيانات قديمة */
  const live = currentVoiceNotes.filter(v=>!v.deleted).length;
  if(l.voiceCount !== live){ l.voiceCount = live; await saveData(); }
  if(editingId === id) renderNotesTimeline();
}
function renderNotesTimeline(){
  const found = editingId ? findLead(editingId) : null;
  if(!found) return;
  const l = found.lead;
  const items = [];
  (l.noteItems||[]).forEach(n=>{ if(!n.deleted) items.push({type:'text', ...n}); });
  (currentVoiceNotes||[]).forEach(v=>{ if(!v.deleted) items.push({type:'voice', ...v}); });
  items.sort((a,b)=> (b.at||0) - (a.at||0));

  const wrap = $('notesTimeline');
  if(!items.length){
    wrap.innerHTML = '<div style="font-size:12px;color:var(--muted);">لسه مفيش ملاحظات على المتقدم ده.</div>';
    return;
  }
  wrap.innerHTML = '';
  items.forEach(it=>{
    const canDelete = isOwner() || it.by === currentUser.username;
    const row = document.createElement('div');
    row.className = 'note-row';
    row.innerHTML =
      '<div class="note-head">' +
        '<div class="note-by">' + (it.type==='voice' ? '🎙️ ' : '📝 ') +
          'بواسطة <b>'+escapeHtml(it.by)+'</b> — '+fmtDateTime(it.at) +
          (it.type==='voice' && it.dur ? ' <span class="ltr">('+fmtDur(it.dur)+')</span>' : '') +
        '</div>' +
        (canDelete ? '<button class="mini-del" title="حذف">✕</button>' : '') +
      '</div>' +
      (it.type==='text'
        ? '<div class="note-text">'+escapeHtml(it.text)+'</div>'
        : '<audio controls preload="none" src="'+it.audio+'"></audio>');
    const del = row.querySelector('.mini-del');
    if(del) del.onclick = ()=> deleteNoteItem(it);
    wrap.appendChild(row);
  });
}
async function addTextNote(){
  if(!editingId){ toast('احفظ المتقدم الأول'); return; }
  const txt = $('notesInput').value.trim();
  if(!txt){ toast('اكتب الملاحظة الأول'); return; }
  const found = findLead(editingId); if(!found) return;
  const l = found.lead;
  if(!l.noteItems) l.noteItems = [];
  l.noteItems.push({id: uid('n'), by: currentUser.username, at: Date.now(), text: txt});
  l.updatedAt = Date.now();
  await saveData();
  $('notesInput').value = '';
  renderNotesTimeline();
  renderLeads();
  toast('اتسجّلت الملاحظة باسمك ✅');
}
async function deleteNoteItem(it){
  if(!confirm('حذف الملاحظة دي؟')) return;
  if(it.type === 'text'){
    const found = findLead(editingId); if(!found) return;
    const n = (found.lead.noteItems||[]).find(x=>x.id===it.id);
    if(n){ n.deleted = true; found.lead.updatedAt = Date.now(); await saveData(); }
  }else{
    const v = currentVoiceNotes.find(x=>x.id===it.id);
    if(v){
      v.deleted = true;
      v.audio = '';   /* نفضّي المساحة */
      await saveVoiceNotes(editingId, currentVoiceNotes);
      const found = findLead(editingId);
      if(found){ found.lead.voiceCount = currentVoiceNotes.filter(x=>!x.deleted).length; found.lead.updatedAt = Date.now(); await saveData(); }
    }
  }
  renderNotesTimeline();
  renderLeads();
}
function renderHistory(lead){
  const wrap = $('historyList');
  const hist = (lead.history||[]).filter(h=>!h.deleted).slice().reverse();
  if(hist.length === 0){
    wrap.innerHTML = '<div style="font-size:12px;color:var(--muted);">لسه مفيش أي تواصل مسجل مع المتقدم ده</div>';
    return;
  }
  wrap.innerHTML = '';
  hist.forEach(h=>{
    const label = h.method === 'status'
      ? '🔄 تغيير الحالة إلى «' + (h.detail||'') + '»'
      : (METHOD_LABELS[h.method] || h.method);
    const row = document.createElement('div');
    row.className = 'history-row';
    row.innerHTML =
      '<div class="history-top">' +
        '<div style="flex:1;min-width:0;">' +
          '<div class="history-method">'+escapeHtml(label)+'</div>' +
          '<div class="history-meta">بواسطة <b>'+escapeHtml(h.by)+'</b><br>🗓️ '+fmtDateTime(h.at)+' <span style="color:var(--muted)">('+relTime(h.at)+')</span></div>' +
          (h.note ? '<div class="history-note">📝 '+escapeHtml(h.note)+'</div>' : '') +
        '</div>' +
        (isOwner() ? '<button class="mini-del" title="حذف السجل">✕</button>' : '') +
      '</div>';
    const del = row.querySelector('.mini-del');
    if(del) del.onclick = async ()=>{
      if(!confirm('حذف سجل التواصل ده؟')) return;
      h.deleted = true;
      lead.updatedAt = Date.now();
      await saveData();
      renderHistory(lead);
      renderLeads();
    };
    wrap.appendChild(row);
  });
}
function renderStatusGrid(current){
  selectedStatus = current;
  const grid = $('statusGrid');
  grid.innerHTML = '';
  STATUSES.forEach(s=>{
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'status-opt' + (selectedStatus===s.key ? ' selected':'');
    btn.style.background = selectedStatus===s.key ? s.color : '';
    btn.textContent = s.label;
    btn.onclick = ()=>{ selectedStatus = s.key; renderStatusGrid(selectedStatus); };
    grid.appendChild(btn);
  });
}
function closeSheet(){
  if(recording) cancelRecording();
  $('leadOverlay').classList.remove('open');
  editingId = null;
  currentVoiceNotes = [];
  /* التحديث بيتوقف وشاشة المتقدم مفتوحة — نلحق بالفات أول ما تتقفل */
  if(currentUser && (Store.isCloud() || Store.isShared())) refreshNow('sheet-closed');
}
async function saveLead(){
  const name = $('nameInput').value.trim();
  const phone = toEnDigits($('phoneInput').value).trim();
  const pendingNote = $('notesInput').value.trim();
  const gov = $('govInput').value;
  if(!name || !phone){ toast('من فضلك اكتب الاسم ورقم الهاتف'); return; }
  if(!data[currentSection]) data[currentSection] = [];
  let justBooked = false;
  let bookedLeadId = null;

  if(editingId){
    const l = data[currentSection].find(x=>x.id===editingId);
    if(l){
      const oldStatus = l.status;
      l.name = name; l.phone = phone; l.gov = gov;
      l.status = selectedStatus; l.updatedAt = Date.now();
      if(pendingNote){
        if(!l.noteItems) l.noteItems = [];
        l.noteItems.push({id: uid('n'), by: currentUser.username, at: Date.now(), text: pendingNote});
      }
      if(oldStatus !== selectedStatus){
        if(!l.history) l.history = [];
        l.history.push({
          id: uid('h'), by: currentUser.username, method:'status',
          detail: (statusMap[selectedStatus]||{}).label || selectedStatus, at: Date.now()
        });
      }
      /* ===== نظام النقاط: نقطة لمين كمّل مع العميل لحد الحجز ===== */
      if(oldStatus !== 'booked' && selectedStatus === 'booked'){
        l.bookedBy = currentUser.username;
        l.bookedAt = Date.now();
        justBooked = true;
        bookedLeadId = l.id;
      }else if(oldStatus === 'booked' && selectedStatus !== 'booked'){
        /* رجع من الحجز — نشيل النقطة والمبلغ */
        l.bookedBy = null; l.bookedAt = null;
        l.bookingAmount = null; l.bookingNote = '';
      }
    }
  }else{
    /* تحذير من التكرار في نفس القسم */
    const dupe = sectionLeadsAll(currentSection).find(x => phoneKey(x.phone) === phoneKey(phone));
    if(dupe && !confirm('الرقم ده مسجل بالفعل في القسم ده باسم «'+dupe.name+'».\nتحب تضيفه تاني برضه؟')) return;
    const now = Date.now();
    data[currentSection].push({
      id: uid(), name, phone, gov,
      status:'new', createdAt: now, updatedAt: now,
      createdBy: currentUser.username,
      voiceCount: 0,
      noteItems: pendingNote ? [{id: uid('n'), by: currentUser.username, at: now, text: pendingNote}] : [],
      history: [{id: uid('h'), by: currentUser.username, method:'created', at: now}]
    });
  }
  await saveData();
  closeSheet();
  renderLeads();
  if(justBooked){
    celebrateBooking(name);
    /* نستنى الاحتفال يخلص وبعدين نطلب المبلغ */
    const sec = currentSection, bid = bookedLeadId;
    setTimeout(function(){ openBookingSheet(sec, bid); }, 1400);
  }
  else toast('اتحفظ ✅');
}
async function deleteLead(){
  if(!editingId) return;
  if(!confirm('متأكد إنك عايز تحذف المتقدم ده؟')) return;
  const l = (data[currentSection]||[]).find(x=>x.id===editingId);
  if(l){ l.deletedAt = Date.now(); l.updatedAt = Date.now(); }
  await saveData();
  closeSheet();
  renderLeads();
}

/* ================= صوت الإنجاز + الاحتفال ================= */
let soundOn = true;
let audioCtx = null;
try{ soundOn = localStorage.getItem('crm-sound') !== 'off'; }catch(e){}

function getCtx(){
  if(!audioCtx){
    const AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return null;
    audioCtx = new AC();
  }
  if(audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
/* نغمة إنجاز 8-bit مولّدة برمجياً (مفيش ملفات صوت خارجية) */
function playSuccessJingle(){
  if(!soundOn) return;
  const ctx = getCtx();
  if(!ctx) return;
  const t0 = ctx.currentTime + 0.02;
  const master = ctx.createGain();
  master.gain.value = 0.22;
  master.connect(ctx.destination);

  const blip = (freq, start, dur, type, vol)=>{
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, t0 + start);
    g.gain.setValueAtTime(0.0001, t0 + start);
    g.gain.exponentialRampToValueAtTime(vol || 1, t0 + start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0 + start);
    osc.stop(t0 + start + dur + 0.02);
  };

  /* سلّم صاعد سريع ثم ثلاثية ختامية */
  const climb = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98];
  climb.forEach((f,i)=> blip(f, i*0.075, 0.13));
  blip(2093.00, 0.47, 0.10);
  blip(1567.98, 0.60, 0.10);
  blip(2093.00, 0.72, 0.46);
  blip(1046.50, 0.72, 0.46, 'square', 0.55);   /* طبقة أوطى للعمق */
  blip(130.81,  0.72, 0.40, 'triangle', 0.7);  /* باص */
}
function celebrateBooking(leadName){
  playSuccessJingle();
  const pts = settings.pointsPerBooking || 1;
  const el = $('celebrate');
  $('celebrateName').textContent = leadName || '';
  $('celebratePts').textContent = '+' + pts + (pts === 1 ? ' نقطة' : ' نقاط');
  el.style.display = 'flex';
  clearTimeout(el._t);
  el._t = setTimeout(()=>{ el.style.display = 'none'; }, 2600);
}
function toggleSound(){
  soundOn = !soundOn;
  try{ localStorage.setItem('crm-sound', soundOn ? 'on' : 'off'); }catch(e){}
  $('soundBtn').textContent = soundOn ? '🔊' : '🔇';
  if(soundOn) playSuccessJingle();
}

