/* ================= تحذير انتهاء الجلسة =================
   لو السيرفر رفض الكتابة، ممنوع نفضل ساكتين — الشغل بيفضل
   محفوظ محلياً وبيترفع أول ما تسجّل دخول تاني.
===================================================== */
let authWarnShown = false;
function updateAuthWarn(){
  const bar = $('authWarn');
  if(!bar) return;
  const broken = Store.authBroken && currentUser;
  bar.style.display = broken ? 'block' : 'none';
  document.body.style.paddingTop = broken ? (bar.offsetHeight + 'px') : '';
  if(broken && !authWarnShown){
    authWarnShown = true;
    try{ if(soundOn) playSuccessJingle(); }catch(e){}
  }
  if(!broken) authWarnShown = false;
}
function openReauth(){
  const email = (CloudAuth.profile && CloudAuth.profile.email) || (currentUser && currentUser.email) || '';
  $('reauthEmail').value = email;
  $('reauthPass').value = '';
  $('reauthErr').style.display = 'none';
  $('reauthOverlay').classList.add('open');
  setTimeout(function(){ $('reauthPass').focus(); }, 200);
}
async function doReauth(){
  const email = $('reauthEmail').value.trim();
  const pass  = $('reauthPass').value;
  if(!pass){ $('reauthErr').textContent = 'اكتب كلمة المرور'; $('reauthErr').style.display='block'; return; }
  const btn = $('reauthBtn');
  btn.disabled = true; btn.textContent = 'جاري الدخول...';
  try{
    const prof = await CloudAuth.signIn(email, pass);
    if(!prof || (prof.role !== 'owner' && prof.role !== 'sales')){
      $('reauthErr').textContent = 'الحساب مالوش صلاحية. كلّم المالك.';
      $('reauthErr').style.display = 'block';
      return;
    }
    Store.clearAuthBroken();
    updateAuthWarn();
    toast('جاري رفع الشغل المحفوظ...');
    const ok = await Store.pushLocal(ALL_KEYS(), pushMergers());
    await refreshNow('after-reauth');
    $('reauthOverlay').classList.remove('open');
    alert(ok ? '✅ اترفع كل الشغل المحفوظ على الجهاز ده.'
             : '⚠️ اترفع جزء من الشغل. اضغط على شريط المزامنة فوق تاني بعد شوية.');
  }catch(e){
    $('reauthErr').textContent = translateAuthError(e);
    $('reauthErr').style.display = 'block';
  }finally{
    btn.disabled = false; btn.textContent = 'دخول ورفع';
  }
}

/* ================= الشات الجماعي =================
   الرسايل في جدول مستقل على السيرفر عشان الإرسال ما يعيدش كتابة كل البيانات،
   ومحتاج قاعدة البيانات المشتركة (مفيش شات بين جهاز وحاله).
================================================== */
const CHAT_SEEN_KEY  = 'crm-chat-seen';
const CHAT_QUEUE_KEY = 'crm-chat-queue';
let chatMessages = [];
let chatLastAt = null;
let chatAttach = null;      /* {id, name, phone, sec} */
let chatTimer = null;
let chatUnread = 0;
let chatFirstLoad = true;

function chatAvailable(){ return Store.isCloud(); }
function chatSeenAt(){
  try{ return Number(localStorage.getItem(CHAT_SEEN_KEY) || 0); }catch(e){ return 0; }
}
function markChatSeen(){
  const last = chatMessages.length ? new Date(chatMessages[chatMessages.length-1].created_at).getTime() : Date.now();
  try{ localStorage.setItem(CHAT_SEEN_KEY, String(last)); }catch(e){}
  chatUnread = 0;
  renderChatBadge();
}
function renderChatBadge(){
  const b = $('chatBadge');
  if(!b) return;
  b.style.display = chatUnread > 0 ? 'flex' : 'none';
  b.textContent = chatUnread > 99 ? '99+' : chatUnread;
}
function queuedMessages(){
  try{ return JSON.parse(localStorage.getItem(CHAT_QUEUE_KEY) || '[]'); }catch(e){ return []; }
}
function saveQueue(q){
  try{ localStorage.setItem(CHAT_QUEUE_KEY, JSON.stringify(q)); }catch(e){}
}

async function fetchChat(incremental){
  if(!chatAvailable()) return;
  let q = 'chat_messages?select=id,author_id,author_name,body,lead_ref,attach_type,attach_data,attach_dur,deleted,created_at&order=created_at.asc&limit=300';
  if(incremental && chatLastAt) q += '&created_at=gt.' + encodeURIComponent(chatLastAt);
  const rows = await Store.rest(q);
  if(!rows) return;
  if(incremental && chatLastAt){
    const known = new Set(chatMessages.map(m=>m.id));
    const fresh = rows.filter(m=>!known.has(m.id));
    /* التعديلات (الحذف) بتتحدث في الموجود */
    rows.forEach(r=>{ const ex = chatMessages.find(m=>m.id===r.id); if(ex) Object.assign(ex, r); });
    chatMessages = chatMessages.concat(fresh);
  }else{
    chatMessages = rows;
  }
  if(chatMessages.length) chatLastAt = chatMessages[chatMessages.length-1].created_at;

  const seen = chatSeenAt();
  chatUnread = chatMessages.filter(m =>
    !m.deleted &&
    new Date(m.created_at).getTime() > seen &&
    m.author_name !== (currentUser && currentUser.username)
  ).length;
  renderChatBadge();
}
let flushingChat = false;
async function flushChatQueue(){
  if(flushingChat) return;                 /* منع تشغيلين في نفس الوقت */
  const q = queuedMessages();
  if(!q.length || !chatAvailable()) return;
  flushingChat = true;
  const left = [];
  try{
    for(const m of q){
      try{
        await postChatRow(m);
      }catch(e){ left.push(m); }
    }
    saveQueue(left);
    if(q.length !== left.length) await fetchChat(false);
  }finally{ flushingChat = false; }
}
/* client_id بيخلي إعادة الإرسال آمنة: لو الرسالة وصلت قبل كده والرد ضاع،
   السيرفر بيتجاهل النسخة التانية بدل ما تتكرر */
async function postChatRow(m){
  return await Store.rest('chat_messages', {
    method:'POST',
    headers:{'Prefer':'resolution=ignore-duplicates,return=minimal'},
    body: JSON.stringify([{
      client_id: m.client_id,
      author_id: (CloudAuth.profile && CloudAuth.profile.id) || null,
      author_name: m.author_name,
      body: m.body,
      lead_ref: m.lead_ref || null,
      attach_type: m.attach_type || null,
      attach_data: m.attach_data || null,
      attach_dur: m.attach_dur || null,
      created_at: m.at
    }])
  });
}
/* ---------- إرفاق صورة / تسجيل صوتي في الشات ---------- */
let chatMedia = null;          /* {type:'image'|'audio', data, dur} */
let chatRec = null, chatRecChunks = [], chatRecording = false;
let chatRecStart = 0, chatRecTick = null, chatRecStopTimer = null, chatRecCancelled = false;
const CHAT_MAX_REC_MS = 90000;

/* بنصغّر الصورة قبل الإرسال عشان ما تاكلش مساحة قاعدة البيانات */
function compressImage(file, maxDim, quality){
  return new Promise(function(resolve, reject){
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = function(){
      URL.revokeObjectURL(url);
      let w = img.width, h = img.height;
      const scale = Math.min(1, maxDim / Math.max(w, h));
      w = Math.round(w * scale); h = Math.round(h * scale);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error('صورة غير صالحة')); };
    img.src = url;
  });
}
function showChatPrev(){
  const box = $('chatPrev');
  if(!chatMedia){ box.style.display = 'none'; return; }
  box.style.display = 'flex';
  $('chatPrevBody').innerHTML = chatMedia.type === 'image'
    ? '<div style="display:flex;align-items:center;gap:10px;"><img src="' + chatMedia.data + '"><span>صورة جاهزة للإرسال</span></div>'
    : '🎙️ تسجيل صوتي (' + fmtDur(chatMedia.dur || 0) + ') جاهز للإرسال';
}
function clearChatMedia(){ chatMedia = null; showChatPrev(); }

async function pickChatImage(file){
  if(!file) return;
  if(!/^image\//.test(file.type)){ toast('لازم تختار صورة'); return; }
  toast('جاري تجهيز الصورة...');
  try{
    let data = await compressImage(file, 1000, 0.6);
    if(data.length > 700000) data = await compressImage(file, 750, 0.5);
    if(data.length > 900000){ toast('الصورة كبيرة جداً — جرّب صورة أصغر'); return; }
    chatMedia = {type:'image', data: data};
    showChatPrev();
  }catch(e){ toast('مقدرناش نقرأ الصورة'); }
}
async function startChatRecording(){
  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder){
    toast('المتصفح ده مش بيدعم التسجيل'); return;
  }
  let stream;
  try{ stream = await navigator.mediaDevices.getUserMedia({audio:true}); }
  catch(e){ toast('اسمح بصلاحية الميكروفون الأول'); return; }

  chatRecChunks = []; chatRecCancelled = false;
  const mime = pickMime();
  try{ chatRec = new MediaRecorder(stream, mime ? {mimeType:mime, audioBitsPerSecond:32000} : undefined); }
  catch(e){ chatRec = new MediaRecorder(stream); }

  chatRec.ondataavailable = function(e){ if(e.data && e.data.size > 0) chatRecChunks.push(e.data); };
  chatRec.onstop = function(){
    stream.getTracks().forEach(function(t){ t.stop(); });
    clearInterval(chatRecTick); clearTimeout(chatRecStopTimer);
    $('chatRecBar').style.display = 'none';
    $('chatMicBtn').classList.remove('rec');
    if(chatRecCancelled){ chatRecChunks = []; return; }
    const dur = Math.round((Date.now() - chatRecStart) / 1000);
    if(dur < 1){ toast('التسجيل قصير جداً'); return; }
    const blob = new Blob(chatRecChunks, {type: chatRec.mimeType || 'audio/webm'});
    if(blob.size > 2 * 1024 * 1024){ toast('التسجيل كبير — سجّل رسالة أقصر'); return; }
    const fr = new FileReader();
    fr.onloadend = function(){
      chatMedia = {type:'audio', data: fr.result, dur: dur};
      showChatPrev();
    };
    fr.readAsDataURL(blob);
  };

  chatRec.start();
  chatRecording = true;
  chatRecStart = Date.now();
  $('chatRecBar').style.display = 'flex';
  $('chatRecTimer').textContent = '0:00';
  $('chatMicBtn').classList.add('rec');
  chatRecTick = setInterval(function(){
    $('chatRecTimer').textContent = fmtDur((Date.now() - chatRecStart) / 1000);
  }, 500);
  chatRecStopTimer = setTimeout(function(){ if(chatRecording) stopChatRecording(); }, CHAT_MAX_REC_MS);
}
function stopChatRecording(){ if(chatRec && chatRecording){ chatRecording = false; chatRec.stop(); } }
function cancelChatRecording(){ if(chatRec && chatRecording){ chatRecCancelled = true; chatRecording = false; chatRec.stop(); } }

function openImgViewer(src){
  $('imgViewerImg').src = src;
  $('imgViewer').classList.add('open');
}

async function sendChatMessage(){
  const box = $('chatInput');
  const body = box.value.trim();
  if(!body && !chatAttach && !chatMedia) return;
  if(!chatAvailable()){ toast('الشات محتاج قاعدة البيانات المشتركة'); return; }

  const msg = {
    client_id: uid('c') + Math.random().toString(36).slice(2,8),
    author_name: currentUser.username,
    body: body || (chatMedia ? '' : '👆'),
    lead_ref: chatAttach,
    attach_type: chatMedia ? chatMedia.type : null,
    attach_data: chatMedia ? chatMedia.data : null,
    attach_dur: chatMedia && chatMedia.dur ? chatMedia.dur : null,
    at: new Date().toISOString()
  };
  box.value = ''; box.style.height = 'auto';
  clearChatAttach();
  clearChatMedia();

  /* بنعرضها فوراً وبعدين نبعتها — عشان الشات يحس سريع */
  const temp = {id:'tmp_'+uid('m'), author_name: msg.author_name, body: msg.body,
                lead_ref: msg.lead_ref, attach_type: msg.attach_type, attach_data: msg.attach_data,
                attach_dur: msg.attach_dur, created_at: msg.at, _pending:true};
  chatMessages.push(temp);
  renderChat(true);

  try{
    await postChatRow(msg);
    chatMessages = chatMessages.filter(m=>m.id !== temp.id);
    await fetchChat(true);
    renderChat(true);
    markChatSeen();
  }catch(e){
    /* مفيش نت — نحطها في الطابور وتتبعت لوحدها بعدين */
    const q = queuedMessages(); q.push(msg); saveQueue(q);
    temp._queued = true; temp._pending = false;
    renderChat(true);
    toast('مفيش نت — الرسالة هتتبعت لما النت يرجع');
  }
}
async function deleteChatMessage(m){
  if(!confirm('حذف الرسالة دي للكل؟')) return;
  try{
    await Store.rest('chat_messages?id=eq.' + encodeURIComponent(m.id), {
      method:'PATCH', headers:{'Prefer':'return=minimal'},
      body: JSON.stringify({deleted: true, body: '', attach_data: null, attach_type: null})
    });
    m.deleted = true; m.body = ''; m.attach_data = null; m.attach_type = null;
    renderChat(false);
  }catch(e){ alert('فشل الحذف: ' + e.message); }
}
function dayLabel(ts){
  const d = new Date(ts), t = new Date();
  const same = (a,b)=> a.toDateString() === b.toDateString();
  if(same(d,t)) return 'النهارده';
  const y = new Date(t.getTime() - 86400000);
  if(same(d,y)) return 'امبارح';
  return d.toLocaleDateString('ar-EG', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
}
function renderChat(scrollToEnd){
  const wrap = $('chatScroll');
  if(!chatAvailable()){
    wrap.innerHTML = '<div class="empty-state"><div class="big">💬</div>' +
      '<p>الشات الجماعي محتاج قاعدة البيانات المشتركة.<br>' +
      'اربط البرنامج بـ Supabase الأول من «إدارة الحسابات».</p></div>';
    return;
  }
  const list = chatMessages.slice().sort((a,b)=> new Date(a.created_at) - new Date(b.created_at));
  if(!list.length){
    wrap.innerHTML = '<div class="empty-state"><div class="big">💬</div>' +
      '<p>مفيش رسايل لسه.<br>ابعت أول رسالة للفريق 👇</p></div>';
    return;
  }
  const nearBottom = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 140;
  wrap.innerHTML = '';
  let lastDay = '';
  list.forEach(m=>{
    const day = dayLabel(m.created_at);
    if(day !== lastDay){
      lastDay = day;
      const d = document.createElement('div');
      d.className = 'chat-day'; d.textContent = day;
      wrap.appendChild(d);
    }
    const mine = m.author_name === (currentUser && currentUser.username);
    const el = document.createElement('div');
    el.className = 'msg ' + (mine ? 'mine' : 'theirs') + (m._pending ? ' msg-pending' : '');

    let inner = '';
    if(!mine) inner += '<div class="msg-who" style="color:var(--ink-soft)">'+escapeHtml(m.author_name)+'</div>';
    if(m.deleted){
      inner += '<div class="msg-bubble msg-deleted">🚫 الرسالة اتمسحت</div>';
    }else{
      let bubble = '';
      if(m.attach_type === 'image' && m.attach_data){
        bubble += '<img class="chat-img" src="' + m.attach_data + '" alt="صورة" loading="lazy">';
      }else if(m.attach_type === 'audio' && m.attach_data){
        bubble += '<audio controls preload="none" src="' + m.attach_data + '" style="margin:0 0 6px;"></audio>' +
                  (m.attach_dur ? '<div style="font-size:10.5px;opacity:.75;margin-bottom:4px;" class="ltr">' + fmtDur(m.attach_dur) + '</div>' : '');
      }
      if(m.lead_ref && m.lead_ref.id){
        bubble += '<div class="msg-lead" data-lead="'+escapeHtml(m.lead_ref.id)+'" data-sec="'+escapeHtml(m.lead_ref.sec||'')+'">' +
                  '👤 <b>'+escapeHtml(m.lead_ref.name||'متقدم')+'</b> · <span class="ltr">'+escapeHtml(m.lead_ref.phone||'')+'</span></div>';
      }
      bubble += escapeHtml(m.body);
      inner += '<div class="msg-bubble">'+bubble+'</div>';
    }
    const t = new Date(m.created_at).toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'});
    inner += '<div class="msg-time">' + t +
             (m._pending ? ' · بيتبعت...' : (m._queued ? ' · في الانتظار' : '')) + '</div>';
    if(!m.deleted && !m._pending && (mine || isOwner()) && !String(m.id).startsWith('tmp_')){
      inner += '<button class="msg-del">حذف</button>';
    }
    el.innerHTML = inner;

    const del = el.querySelector('.msg-del');
    if(del) del.onclick = ()=> deleteChatMessage(m);
    const im = el.querySelector('.chat-img');
    if(im) im.onclick = function(){ openImgViewer(m.attach_data); };
    const lead = el.querySelector('.msg-lead');
    if(lead) lead.onclick = ()=>{
      const sec = lead.dataset.sec, id = lead.dataset.lead;
      if(sec && sectionMap[sec]){ pushView({view:'sectionView', section: sec}); openEditSheet(id); }
      else toast('المتقدم ده مش موجود');
    };
    wrap.appendChild(el);
  });
  if(scrollToEnd || nearBottom || chatFirstLoad){
    wrap.scrollTop = wrap.scrollHeight;
    chatFirstLoad = false;
  }
}
async function openChat(){
  chatFirstLoad = true;
  renderChat(false);
  try{
    await fetchChat(false);
    await flushChatQueue();
    /* الرسايل اللي لسه في الطابور تظهر كمان */
    queuedMessages().forEach(q=>{
      if(!chatMessages.some(m=>m.created_at === q.at && m.body === q.body)){
        chatMessages.push({id:'q_'+q.at, author_name:q.author_name, body:q.body,
                           lead_ref:q.lead_ref, created_at:q.at, _queued:true});
      }
    });
    renderChat(true);
    markChatSeen();
  }catch(e){
    if(!chatMessages.length){
      $('chatScroll').innerHTML = '<div class="empty-state"><div class="big">📡</div><p>مقدرناش نحمّل الرسايل.<br>' + escapeHtml(e.message) + '</p></div>';
    }
  }
  startChatPolling();
}
function startChatPolling(){
  stopChatPolling();
  if(!chatAvailable()) return;
  chatTimer = setInterval(async ()=>{
    if(currentEntry().view !== 'chatView'){ stopChatPolling(); return; }
    try{ await fetchChat(true); renderChat(false); markChatSeen(); }catch(e){}
  }, 4000);
}
function stopChatPolling(){ if(chatTimer) clearInterval(chatTimer); chatTimer = null; }

function setChatAttach(lead, sec){
  chatAttach = {id: lead.id, name: lead.name, phone: lead.phone, sec: sec};
  $('chatAttachBar').style.display = 'block';
  $('chatAttachTxt').textContent = '📎 مرفق: ' + (lead.name || 'متقدم');
}
function clearChatAttach(){
  chatAttach = null;
  $('chatAttachBar').style.display = 'none';
}
function shareLeadToChat(){
  if(!editingId){ toast('احفظ المتقدم الأول'); return; }
  if(!chatAvailable()){ toast('الشات محتاج قاعدة البيانات المشتركة'); return; }
  const f = findLead(editingId);
  if(!f) return;
  closeSheet();
  setChatAttach(f.lead, f.sec);
  pushView({view:'chatView'});
  setTimeout(()=> $('chatInput').focus(), 150);
}

