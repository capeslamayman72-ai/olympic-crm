/* ================= VOICE NOTES (المطلب 2) ================= */
const MAX_RECORD_MS = 120000;
function pickMime(){
  if(!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
  const opts = ['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'];
  for(const m of opts){ if(MediaRecorder.isTypeSupported(m)) return m; }
  return '';
}
async function startRecording(){
  if(!editingId){ toast('احفظ المتقدم الأول قبل تسجيل ملاحظة صوتية'); return; }
  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder){
    toast('المتصفح ده مش بيدعم تسجيل الصوت'); return;
  }
  let stream;
  try{ stream = await navigator.mediaDevices.getUserMedia({audio:true}); }
  catch(err){ toast('مش قادرين نوصل للميكروفون — اسمح بصلاحية الميكروفون'); return; }

  audioChunks = [];
  recordCancelled = false;
  const mime = pickMime();
  try{
    mediaRecorder = new MediaRecorder(stream, mime ? {mimeType: mime, audioBitsPerSecond: 32000} : undefined);
  }catch(e){
    mediaRecorder = new MediaRecorder(stream);
  }
  const leadIdAtStart = editingId;

  mediaRecorder.ondataavailable = e=>{ if(e.data && e.data.size>0) audioChunks.push(e.data); };
  mediaRecorder.onstop = ()=>{
    stream.getTracks().forEach(t=>t.stop());
    clearInterval(recordTicker); clearTimeout(recordHardStop);
    $('recLive').style.display = 'none';
    $('voiceRecordBtn').textContent = '🎙️ ملاحظة صوتية';
    if(recordCancelled){ audioChunks = []; return; }

    const dur = Math.round((Date.now() - recordStartedAt)/1000);
    if(dur < 1){ toast('التسجيل قصير جداً'); return; }
    const blob = new Blob(audioChunks, {type: mediaRecorder.mimeType || 'audio/webm'});
    if(blob.size > 3*1024*1024){ toast('التسجيل كبير جداً — سجّل ملاحظة أقصر'); return; }

    const reader = new FileReader();
    reader.onloadend = async ()=>{
      const notes = await loadVoiceNotes(leadIdAtStart);
      notes.push({id: uid('v'), by: currentUser.username, at: Date.now(), dur, audio: reader.result});
      const ok = await saveVoiceNotes(leadIdAtStart, notes);
      if(!ok){ toast('⚠️ فشل حفظ الملاحظة الصوتية — المساحة ممكن تكون امتلت'); return; }
      const found = findLead(leadIdAtStart);
      if(found){
        found.lead.voiceCount = notes.filter(v=>!v.deleted).length;
        found.lead.updatedAt = Date.now();
        await saveData();
      }
      if(editingId === leadIdAtStart){ currentVoiceNotes = notes; renderNotesTimeline(); }
      renderLeads();
      toast('اتحفظت الملاحظة الصوتية باسمك ✅');
    };
    reader.readAsDataURL(blob);
  };

  mediaRecorder.start();
  recording = true;
  recordStartedAt = Date.now();
  $('recLive').style.display = 'flex';
  $('recTimer').textContent = '0:00';
  $('voiceRecordBtn').textContent = '⏺️ جاري التسجيل...';
  recordTicker = setInterval(()=>{
    $('recTimer').textContent = fmtDur((Date.now()-recordStartedAt)/1000);
  }, 500);
  recordHardStop = setTimeout(()=>{ if(recording) stopRecording(); }, MAX_RECORD_MS);
}
function stopRecording(){
  if(mediaRecorder && recording){ recording = false; mediaRecorder.stop(); }
}
function cancelRecording(){
  if(mediaRecorder && recording){ recordCancelled = true; recording = false; mediaRecorder.stop(); }
}

/* ================= MANUAL CONTACT ================= */
function openContactSheet(){
  if(!editingId){ toast('احفظ المتقدم الأول'); return; }
  contactMethodSel = 'call';
  renderContactMethods();
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  $('contactWhen').value = d.toISOString().slice(0,16);
  $('contactNote').value = '';
  $('contactOverlay').classList.add('open');
}
function renderContactMethods(){
  const grid = $('contactMethodGrid');
  grid.innerHTML = '';
  MANUAL_METHODS.forEach(m=>{
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'status-opt' + (contactMethodSel===m.key ? ' selected':'');
    if(contactMethodSel===m.key) b.style.background = '#14213D';
    b.textContent = m.label;
    b.onclick = ()=>{ contactMethodSel = m.key; renderContactMethods(); };
    grid.appendChild(b);
  });
}
async function saveManualContact(){
  const whenVal = $('contactWhen').value;
  const at = whenVal ? new Date(whenVal).getTime() : Date.now();
  if(isNaN(at)){ toast('التاريخ غير صحيح'); return; }
  if(at > Date.now() + 60000){ toast('مينفعش تسجّل تواصل في المستقبل'); return; }
  await logContact(currentSection, editingId, contactMethodSel, {at, note: $('contactNote').value.trim()});
  $('contactOverlay').classList.remove('open');
  const found = findLead(editingId);
  if(found) renderHistory(found.lead);
  renderLeads();
  toast('اتسجّل التواصل ✅');
}

