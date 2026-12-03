/* ================= NAVIGATION ================= */
const VIEW_IDS = ['homeView','sectionView','statsView','activityView','exportView','importView','ownerView','pointsView','chatView','bookingsView','reportView','trainingView','scheduleView'];
function pushView(entry){ navStack.push(entry); applyView(); }
function popView(){ if(navStack.length > 1){ navStack.pop(); applyView(); } }
function currentEntry(){ return navStack[navStack.length-1] || {view:'homeView'}; }
/* شاشات المالك بس — إخفاء الزرار لوحده مش كفاية */
const OWNER_ONLY_VIEWS = ['ownerView', 'importView'];
function applyView(){
  let e = currentEntry();
  if(OWNER_ONLY_VIEWS.includes(e.view) && !isOwner()){
    navStack = [{view:'homeView'}];
    e = currentEntry();
    toast('الصفحة دي للمالك بس');
  }
  if(e.view !== 'chatView'){ stopChatPolling(); if(chatRecording) cancelChatRecording(); }
  VIEW_IDS.forEach(id => $(id).style.display = (id === e.view) ? (id === 'chatView' ? 'flex' : 'block') : 'none');
  $('backBtn').style.display = navStack.length > 1 ? 'flex' : 'none';
  $('fabBtn').style.display = (e.view === 'sectionView' || e.view === 'homeView') ? 'flex' : 'none';

  let title = 'المعهد الأوليمبي الدولي لعلوم الرياضة';
  let sub   = 'متابعة المتقدمين للدورات التدريبية';

  if(e.view === 'homeView'){ $('homeView').style.display = 'block'; renderHome(); }
  else if(e.view === 'sectionView'){
    currentSection = e.section;
    const sec = sectionMap[e.section];
    title = sec ? sec.name : 'القسم'; sub = 'قائمة المتقدمين للتواصل';
    renderFilters(); renderLeads();
  }
  else if(e.view === 'statsView'){
    statsScope = e.scope || null;
    if(statsScope){ title = 'إحصائيات: ' + (sectionMap[statsScope]||{}).name; sub = 'نسب الرد والاهتمام والحجز لهذه الدورة'; }
    else { title = 'الإحصائيات العامة'; sub = 'أداء كل الدورات مجمّعاً'; }
    $('periodRow').style.display = statsScope ? 'none' : 'flex';
    $('statsBreakdownWrap').style.display = statsScope ? 'none' : 'block';
    $('statsAgentsWrap').style.display = 'block';
    renderStats();
  }
  else if(e.view === 'activityView'){
    title = 'سجل التواصل'; sub = 'مين تواصل مع مين — وإمتى وبأي طريقة';
    renderActivityFilters(); renderActivity();
  }
  else if(e.view === 'exportView'){
    exportScope = e.scope || null;
    title = 'تصدير أرقام الهواتف'; sub = 'فلترة الأرقام ونسخها أو تنزيلها';
    renderExportFilters(); renderExport();
  }
  else if(e.view === 'importView'){ title = 'استيراد أرقام'; sub = 'إضافة دفعة أرقام لقسم معيّن'; renderImport(); }
  else if(e.view === 'reportView'){
    title = 'تقرير أداء مسؤولي التسجيل';
    sub = 'مكالمات ورسائل وحجوزات وبونص لكل فرد';
    renderReport();
  }
  else if(e.view === 'bookingsView'){
    title = 'الحجوزات';
    sub = 'كل اللي أتمّوا الحجز — الأسماء والأرقام والمبالغ';
    renderBookings();
  }
  else if(e.view === 'chatView'){
    title = 'شات الفريق';
    sub = chatAvailable() ? 'رسايل بتوصل لكل مسؤولي التسجيل' : 'محتاج قاعدة البيانات المشتركة';
    openChat();
  }
  else if(e.view === 'pointsView'){
    title = 'لوحة الترتيب والبونص'; sub = 'نقطة لكل حجز تكمّله مع العميل';
    $('pointsRules').innerHTML =
      'النقاط بتتحسب لمسؤول التسجيل اللي يكمّل مع المتقدم لحد ما يحوّل حالته لـ «تم الحجز».<br>' +
      'كل حجز مكتمل = <b>' + (settings.pointsPerBooking||1) + '</b> نقطة' +
      (settings.pointValue ? ' — النقطة = <b>' + settings.pointValue + '</b> ' + escapeHtml(settings.currency) : '') +
      (settings.pointsResetAt ? '<br><span style="color:var(--gold);font-weight:700;">الدورة الحالية بدأت ' + fmtDateTime(settings.pointsResetAt) + '</span>' : '');
    renderPoints();
  }
  else if(e.view === 'ownerView'){
    title = 'إدارة حسابات فريق المبيعات'; sub = 'الحسابات والربط وإعدادات البونص';
    renderCloudPanel();
    $('setPointsPer').value  = settings.pointsPerBooking || 1;
    $('setPointValue').value = settings.pointValue || 0;
    $('setCurrency').value   = settings.currency || 'جنيه';
    renderResetInfo();
    renderSalesAccounts();
  }

  if(e.view === 'trainingView'){
    title = 'تدريب مسؤولي التسجيل'; sub = 'الأسئلة اللي المتقدمين بيسألوها وإجابتها'; window.scrollTo(0,0);
    renderTrainingFilters(); renderTraining();
  }
  else if(e.view === 'scheduleView'){
    title = 'مواعيد الدورات'; sub = 'الدفعات الجاية — شهر وشهرين قدام'; window.scrollTo(0,0);
    renderScheduleFilters(); renderSchedule();
  }

  $('headerTitle').textContent = title;
  $('headerSub').textContent = sub;
}

/* ================= OWNER PANEL ================= */
/* ---------- حسابات السحابة (Supabase Auth) ---------- */
let cloudProfiles = [];
async function renderCloudAccounts(){
  const wrap = $('salesAccountsList');
  wrap.innerHTML = '<div style="font-size:12px;color:var(--muted);">جاري تحميل الحسابات...</div>';
  try{
    cloudProfiles = await Store.rest('profiles?select=id,username,role,email&order=created_at.asc') || [];
    cloudProfiles = cloudProfiles.filter(p => p.role !== 'removed');   /* المحذوفين مش بيظهروا */
    await loadPresence();
  }catch(e){
    wrap.innerHTML = '<div style="font-size:12.5px;color:var(--danger);">مقدرناش نحمّل الحسابات: ' + escapeHtml(e.message) + '</div>';
    return;
  }
  if(!cloudProfiles.length){
    wrap.innerHTML = '<div class="empty-state" style="padding:24px 10px;"><p>مفيش حسابات لسه.</p></div>';
    return;
  }
  const onlineNow = cloudProfiles.filter(function(p){
    const e = presenceMap[p.id];
    return e && (Date.now() - (e.at||0)) < PRESENCE_ONLINE_MS;
  });
  wrap.innerHTML =
    '<div class="online-bar">' +
      '<span class="pres-dot" style="background:' + (onlineNow.length ? '#25D366' : '#C3CAD6') + ';"></span>' +
      (onlineNow.length
        ? 'متصل دلوقتي: ' + onlineNow.map(function(x){ return escapeHtml(x.username); }).join(' · ')
        : 'مفيش حد متصل دلوقتي') +
    '</div>';
  cloudProfiles.forEach(p=>{
    const isMe = CloudAuth.profile && p.id === CloudAuth.profile.id;
    const roleLabel = p.role === 'owner' ? '👑 مالك' : (p.role === 'disabled' ? '🚫 موقوف' : '👤 مسؤول تسجيل');
    const row = document.createElement('div');
    row.className = 'account-row';
    row.innerHTML =
      '<div class="account-info">' +
        '<b>' + escapeHtml(p.username) + '</b>' +
        '<div style="font-size:11px;margin-top:2px;" class="ltr">' + escapeHtml(p.email || '') + '</div>' +
        '<div style="font-size:11px;margin-top:2px;">' + roleLabel + (isMe ? ' — أنت' : '') + '</div>' +
        presenceHtml(p.id) +
      '</div>' +
      (isMe || p.role === 'owner' ? '' :
        '<div class="account-actions">' +
          '<button class="account-key" data-act="toggle" title="' +
            (p.role === 'disabled' ? 'إعادة تفعيل' : 'إيقاف الحساب') + '">' +
            (p.role === 'disabled' ? '↺' : '⏸') + '</button>' +
          '<button class="account-del" data-act="remove" title="حذف الحساب نهائياً">🗑</button>' +
        '</div>');
    const bToggle = row.querySelector('[data-act="toggle"]');
    if(bToggle) bToggle.onclick = ()=> toggleAccountDisabled(p);
    const bRemove = row.querySelector('[data-act="remove"]');
    if(bRemove) bRemove.onclick = ()=> deleteTeamMember(p);
    wrap.appendChild(row);
  });
}
async function toggleAccountDisabled(p){
  const disabling = p.role !== 'disabled';
  const msg = disabling
    ? 'إيقاف حساب «' + p.username + '»؟\nمش هيقدر يدخل ولا يشوف أي بيانات.\nسجل تواصله القديم هيفضل محفوظ.'
    : 'إعادة تفعيل حساب «' + p.username + '»؟';
  if(!confirm(msg)) return;
  try{
    await Store.rest('profiles?id=eq.' + encodeURIComponent(p.id), {
      method: 'PATCH',
      headers: {'Prefer': 'return=minimal'},
      body: JSON.stringify({role: disabling ? 'disabled' : 'sales'})
    });
    toast(disabling ? 'اتوقف الحساب' : 'اتفعّل الحساب');
    renderCloudAccounts();
  }catch(e){ alert('فشل التعديل: ' + e.message); }
}
/* رسالة جاهزة للواتساب فيها البيانات وخطوات التثبيت */
function appLink(){
  return location.origin + location.pathname.replace(/[^/]*$/, '');
}
function buildWelcomeMessage(name, email, password){
  return (
'المعهد الأوليمبي الدولي لعلوم الرياضة\n' +
'نظام متابعة المتقدمين\n' +
'━━━━━━━━━━━━━━━\n\n' +
'أهلاً ' + name + ' 👋\n' +
'دي بيانات دخولك:\n\n' +
'🔗 الرابط:\n' + appLink() + '\n\n' +
'📧 البريد: ' + email + '\n' +
'🔑 كلمة المرور: ' + password + '\n\n' +
'━━━━━━━━━━━━━━━\n' +
'📲 عشان تثبته كتطبيق على موبايلك:\n\n' +
'• أندرويد: افتح الرابط من Chrome ← اضغط النقط التلاتة فوق ⋮ ← «تثبيت التطبيق»\n\n' +
'• أيفون: افتح الرابط من Safari ← زرار المشاركة ← «إضافة إلى الشاشة الرئيسية»\n\n' +
'⚠️ أول مرة تسجّل دخول لازم يكون النت شغال. بعد كده التطبيق هيفتح عادي من غير نت.\n\n' +
'💡 يفضّل تغيّر كلمة المرور بعد أول دخول من «إدارة الحسابات».'
  );
}
/* حذف حساب نهائياً — بيتم جوه قاعدة البيانات عن طريق دالة
   بتتأكد إن اللي طالب الحذف مالك فعلاً (مش معتمد على إخفاء الزرار) */
async function deleteTeamMember(p){
  const warn =
    'حذف حساب «' + p.username + '» نهائياً؟\n\n' +
    '• مش هيقدر يسجّل دخول تاني خالص\n' +
    '• هيختفي من قائمة الحسابات\n\n' +
    '✅ شغله القديم مش هيضيع:\n' +
    '   سجل التواصل والحجوزات والنقاط هتفضل زي ما هي في التقارير.\n\n' +
    'لو عايز توقفه مؤقتاً بس، استخدم زرار ⏸ بدل الحذف.\n\n' +
    'تكمّل؟';
  if(!confirm(warn)) return;
  if(!confirm('تأكيد أخير: حذف «' + p.username + '» نهائياً؟')) return;

  /* الطريقة الأفضل: دالة في قاعدة البيانات بتشيل الحساب من نظام الدخول كمان.
     لو الدالة مش متعملة، بنستخدم طريقة بديلة شغالة على طول. */
  try{
    await Store.rest('rpc/delete_team_member', {
      method: 'POST',
      headers: {'Prefer': 'return=minimal'},
      body: JSON.stringify({target: p.id})
    });
    toast('اتحذف الحساب نهائياً');
    renderCloudAccounts();
    return;
  }catch(e){
    const raw = e.message || '';
    if(!/could not find the function|PGRST202|404/i.test(raw)){
      let msg = raw;
      const j = raw.match(/\{[\s\S]*\}/);
      if(j){ try{ msg = (JSON.parse(j[0]).message) || raw; }catch(err){} }
      alert('مقدرناش نحذف الحساب:\n\n' + msg);
      return;
    }
  }

  /* ---- الطريقة البديلة (من غير SQL) ---- */
  try{
    await Store.rest('profiles?id=eq.' + encodeURIComponent(p.id), {
      method: 'PATCH',
      headers: {'Prefer': 'return=minimal'},
      body: JSON.stringify({role: 'removed'})
    });
    /* نشيل الدعوة كمان */
    if(p.email){
      try{
        await Store.rest('invites?email=eq.' + encodeURIComponent(p.email.toLowerCase()), {
          method: 'DELETE', headers: {'Prefer': 'return=minimal'}
        });
      }catch(err){}
    }
    toast('اتحذف الحساب');
    renderCloudAccounts();
    alert('تم حذف «' + p.username + '» ✅\n\n' +
          'مش هيقدر يدخل تاني، واختفى من القائمة.\n\n' +
          'ملحوظة: لو حبيت تستخدم نفس الإيميل (' + (p.email||'') + ') لحساب جديد،\n' +
          'لازم تمسحه من لوحة Supabase:\n' +
          'Authentication ← Users ← اضغط على المستخدم ← Delete user');
  }catch(e2){
    let msg = e2.message || '';
    const j2 = msg.match(/\{[\s\S]*\}/);
    if(j2){ try{ msg = (JSON.parse(j2[0]).message) || msg; }catch(err){} }
    alert('مقدرناش نحذف الحساب:\n\n' + msg);
  }
}

async function createCloudSalesAccount(){
  const name  = $('newSalesUsername').value.trim();
  const email = $('newSalesEmail').value.trim().toLowerCase();
  if(!name){ toast('اكتب اسم مسؤول التسجيل'); return; }
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){ toast('البريد الإلكتروني مش صحيح'); return; }
  const password = genPassword(10);
  const btn = $('createSalesBtn');
  btn.disabled = true; btn.textContent = 'جاري الإنشاء...';
  try{
    /* 1) دعوة على مستوى قاعدة البيانات — من غيرها التسجيل بيترفض */
    await Store.rest('invites', {
      method: 'POST',
      headers: {'Prefer': 'resolution=merge-duplicates,return=minimal'},
      body: JSON.stringify([{email, username: name, role: 'sales', used: false}])
    });
    /* 2) إنشاء الحساب فعلياً */
    await CloudAuth.createUser(email, password, name);
    const box = $('newAccountResult');
    box.style.display = 'block';
    box.innerHTML = 'اتعمل الحساب بنجاح. ابعت البيانات دي لمسؤول التسجيل:' +
      '<br><span class="ltr">' + escapeHtml(email) + '</span>' +
      '<div class="pass-box ltr">' + escapeHtml(password) + '</div>' +
      '<div style="display:flex;gap:8px;margin-top:10px;">' +
        '<button class="btn btn-ghost btn-sm" id="copyCredsBtn">📋 نسخ الرسالة</button>' +
        '<button class="btn btn-sm" id="waCredsBtn" style="background:#25D366;color:#fff;">🟢 إرسال واتساب</button>' +
      '</div>' +
      '<div style="font-size:11px;color:var(--muted);margin-top:8px;line-height:1.7;">' +
        'الرسالة فيها البيانات وخطوات تثبيت التطبيق على الموبايل.</div>';
    $('copyCredsBtn').onclick = ()=> copyText(buildWelcomeMessage(name, email, password), 'اتنسخت الرسالة ✅');
    $('waCredsBtn').onclick = ()=>
      window.open('https://wa.me/?text=' + encodeURIComponent(buildWelcomeMessage(name, email, password)), '_blank');
    $('newSalesUsername').value = '';
    $('newSalesEmail').value = '';
    renderCloudAccounts();
  }catch(e){
    alert('فشل إنشاء الحساب:\n' + translateAuthError(e));
  }finally{
    btn.disabled = false; btn.textContent = 'توليد كلمة مرور وإنشاء الحساب';
  }
}
async function changeMyPassword(){
  const np = $('myNewPass').value;
  if(np.length < 8){ toast('كلمة المرور لازم 8 حروف/أرقام على الأقل'); return; }
  try{
    await CloudAuth.changeMyPassword(np);
    $('myNewPass').value = '';
    toast('اتغيّرت كلمة المرور ✅ — سجّل دخول تاني من الأجهزة التانية');
  }catch(e){ alert('فشل التغيير: ' + translateAuthError(e)); }
}

function renderSalesAccounts(){
  const cloudy = cloudAuthActive();
  $('newSalesEmailWrap').style.display = cloudy ? 'block' : 'none';
  $('myPassWrap').style.display = cloudy ? 'block' : 'none';
  $('newSalesUsername').placeholder = cloudy ? 'مثال: أحمد محمد' : 'مثال: ahmed_sales';
  if(cloudy){ renderCloudAccounts(); return; }

  const wrap = $('salesAccountsList');
  wrap.innerHTML = '';
  const list = accounts.sales || [];
  if(list.length === 0){
    wrap.innerHTML = '<div class="empty-state" style="padding:24px 10px;"><p>لسه معملتش أي حساب مسؤول تسجيل. أضف أول حساب من فوق.</p></div>';
    return;
  }
  list.forEach(a=>{
    const row = document.createElement('div');
    row.className = 'account-row';
    row.innerHTML =
      '<div class="account-info"><b>'+escapeHtml(a.username)+'</b><span class="pass ltr">'+escapeHtml(a.password)+'</span></div>' +
      '<div class="account-actions">' +
        '<button class="account-key" title="كلمة مرور جديدة">🔑</button>' +
        '<button class="account-del" title="حذف">✕</button>' +
      '</div>';
    row.querySelector('.account-key').onclick = async ()=>{
      const np = genPassword(6);
      a.password = np;
      await saveAccounts();
      renderSalesAccounts();
      toast('كلمة المرور الجديدة: ' + np);
    };
    row.querySelector('.account-del').onclick = async ()=>{
      if(!confirm('متأكد إنك عايز تحذف حساب "' + a.username + '"؟\nسجل تواصله القديم هيفضل محفوظ.')) return;
      accounts.sales = accounts.sales.filter(x=>x.username!==a.username);
      await saveAccounts();
      renderSalesAccounts();
    };
    wrap.appendChild(row);
  });
}
async function createSalesAccount(){
  if(cloudAuthActive()) return await createCloudSalesAccount();
  const username = $('newSalesUsername').value.trim();
  if(!username){ toast('اكتب اسم مستخدم لمسؤول التسجيل الجديد'); return; }
  if(accounts.owner && accounts.owner.username === username){ toast('الاسم ده مستخدم لحساب المالك'); return; }
  if((accounts.sales||[]).some(a=>a.username===username)){ toast('اسم المستخدم ده موجود بالفعل'); return; }
  const password = genPassword(6);
  if(!accounts.sales) accounts.sales = [];
  accounts.sales.push({username, password, createdAt: Date.now()});
  await saveAccounts();
  $('newSalesUsername').value = '';
  const box = $('newAccountResult');
  box.style.display = 'block';
  box.innerHTML = 'اتعمل الحساب بنجاح. ابعت البيانات دي لمسؤول التسجيل:<br><span class="ltr">' + escapeHtml(username) + '</span><div class="pass-box ltr">' + escapeHtml(password) + '</div>';
  renderSalesAccounts();
}

