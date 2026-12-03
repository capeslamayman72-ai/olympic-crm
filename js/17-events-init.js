/* ================= EVENTS ================= */
/* أول ما يفتح التطبيق تاني نسجّل إنه رجع */
/* متصفح الموبايل بيجمّد المؤقتات لما التطبيق يبقى في الخلفية،
   فلازم نحدّث فوراً أول ما يرجع — ده سبب اختلاف الأرقام بين الأجهزة */
function wakeAndSync(reason){
  if(!currentUser) return;
  if(Store.isCloud() || Store.isShared()) refreshNow(reason);
  if(Store.isCloud()){
    touchPresence(true);
    if(currentEntry().view === 'ownerView') renderCloudAccounts();
  }
}
document.addEventListener('visibilitychange', function(){
  if(!document.hidden) wakeAndSync('visible');
});
window.addEventListener('focus',  function(){ wakeAndSync('focus'); });
window.addEventListener('online', function(){ wakeAndSync('online'); });
window.addEventListener('pageshow', function(e){ if(e.persisted) wakeAndSync('bfcache'); });
$('authWarnBtn').onclick = openReauth;
$('reauthBtn').onclick = doReauth;
$('reauthCancel').onclick = function(){ $('reauthOverlay').classList.remove('open'); };
$('reauthPass').onkeydown = function(e){ if(e.key === 'Enter') doReauth(); };

$('syncBar').onclick = function(){
  if(!currentUser) return;
  if($('leadOverlay').classList.contains('open')){ toast('اقفل الشاشة دي الأول'); return; }
  toast('جاري التحديث...');
  refreshNow('manual');
};

$('authBtn').onclick = handleAuthSubmit;
$('authOwnerLink').onclick = switchToOwnerSetup;

/* ضغطة مطوّلة (3 ثواني) على الشعار بتظهر رابط التجهيز — للطوارئ من الموبايل */
(function(){
  const badge = document.querySelector('.auth-badge');
  if(!badge) return;
  let t = null;
  const start = ()=>{
    clearTimeout(t);
    t = setTimeout(()=>{
      revealSetup = true;
      $('authOwnerLink').style.display = 'block';
      toast('ظهر رابط التجهيز الأولي');
    }, 3000);
  };
  const stop = ()=> clearTimeout(t);
  badge.addEventListener('mousedown', start);
  badge.addEventListener('touchstart', start, {passive:true});
  ['mouseup','mouseleave','touchend','touchcancel'].forEach(e=>badge.addEventListener(e, stop));
})();
$('authPassword').onkeydown = e=>{ if(e.key==='Enter' && (authMode==='login' || authMode==='cloud-login')) handleAuthSubmit(); };
$('changeMyPassBtn').onclick = changeMyPassword;
$('myPassBtn').onclick = ()=>{
  $('passNew').value = ''; $('passNew2').value = '';
  $('passOverlay').classList.add('open');
};
$('passCancelBtn').onclick = ()=> $('passOverlay').classList.remove('open');
$('passOverlay').onclick = e=>{ if(e.target.id==='passOverlay') $('passOverlay').classList.remove('open'); };
$('passSaveBtn').onclick = async ()=>{
  const a = $('passNew').value, b = $('passNew2').value;
  if(a.length < 8){ toast('كلمة المرور لازم 8 حروف/أرقام على الأقل'); return; }
  if(a !== b){ toast('التأكيد مش مطابق'); return; }
  try{
    await CloudAuth.changeMyPassword(a);
    $('passOverlay').classList.remove('open');
    toast('اتغيّرت كلمة المرور ✅');
  }catch(e){ alert('فشل التغيير: ' + translateAuthError(e)); }
};
$('logoutBtn').onclick = logout;
$('ownerPanelBtn').onclick = ()=> pushView({view:'ownerView'});
$('createSalesBtn').onclick = createSalesAccount;

$('backBtn').onclick = popView;
$('statsHomeBtn').onclick = ()=> pushView({view:'statsView', scope:null});
$('statsSectionBtn').onclick = ()=>{ if(currentSection) pushView({view:'statsView', scope: currentSection}); };
$('goExportBtn').onclick = ()=> pushView({view:'exportView', scope: statsScope});
$('goExportHomeBtn').onclick = ()=> pushView({view:'exportView', scope:null});
$('goActivityBtn').onclick = ()=> pushView({view:'activityView'});
$('goImportBtn').onclick = ()=> pushView({view:'importView'});
$('goPointsBtn').onclick = ()=> pushView({view:'pointsView'});
$('goPointsBtn2').onclick = ()=> pushView({view:'pointsView'});
$('goChatBtn').onclick = ()=> pushView({view:'chatView'});
$('goBookingsBtn').onclick = ()=> pushView({view:'bookingsView'});
$('goReportBtn').onclick = ()=> pushView({view:'reportView'});

/* تقرير الأداء */
$('repPeriodRow').addEventListener('click', e=>{
  const b = e.target.closest('.chip'); if(!b) return;
  repPeriod = b.dataset.p;
  [...$('repPeriodRow').children].forEach(c=>c.classList.toggle('active', c===b));
  $('repMonth').style.display = repPeriod==='pick' ? 'block' : 'none';
  $('repCustomWrap').style.display = repPeriod==='custom' ? 'block' : 'none';
  if(repPeriod==='pick' && !$('repMonth').value) $('repMonth').value = new Date().toISOString().slice(0,7);
  if(repPeriod==='custom' && !$('repFrom').value){
    const d = new Date(); d.setDate(d.getDate()-29);
    $('repFrom').value = d.toISOString().slice(0,10);
    $('repTo').value = new Date().toISOString().slice(0,10);
  }
  renderReport();
});
$('repMonth').onchange = renderReport;
$('repAgent').onchange = renderReport;
$('repFrom').onchange = renderReport;
$('repTo').onchange = renderReport;
$('repCsvBtn').onclick = exportReportCsv;
$('repCopyBtn').onclick = copyReportSummary;

/* الحجوزات */
$('bookingSaveBtn').onclick = ()=> saveBookingAmount(false);
$('bookingSkipBtn').onclick = ()=> saveBookingAmount(true);
$('bookingOverlay').onclick = e=>{ if(e.target.id==='bookingOverlay') saveBookingAmount(true); };
$('bkTabRow').addEventListener('click', e=>{
  const b = e.target.closest('.chip'); if(!b) return;
  bkTab = b.dataset.t;
  [...$('bkTabRow').children].forEach(c=>c.classList.toggle('active', c===b));
  renderBookings();
});
$('bkPeriodRow').addEventListener('click', e=>{
  const b = e.target.closest('.chip'); if(!b) return;
  bkPeriod = b.dataset.p;
  [...$('bkPeriodRow').children].forEach(c=>c.classList.toggle('active', c===b));
  $('bkMonth').style.display = bkPeriod==='pick' ? 'block' : 'none';
  if(bkPeriod==='pick' && !$('bkMonth').value) $('bkMonth').value = new Date().toISOString().slice(0,7);
  renderBookings();
});
$('bkMonth').onchange = renderBookings;
$('bkSearch').oninput = e=>{ bkSearchTerm = e.target.value; renderBookings(); };
$('bkExportBtn').onclick = exportBookingsCsv;
$('soundBtn').onclick = toggleSound;

/* الشات */
$('chatSendBtn').onclick = sendChatMessage;
$('chatImgBtn').onclick = ()=> $('chatImgInput').click();
$('chatImgInput').onchange = async e=>{ await pickChatImage(e.target.files[0]); e.target.value=''; };
$('chatMicBtn').onclick = ()=> chatRecording ? stopChatRecording() : startChatRecording();
$('chatRecStop').onclick = stopChatRecording;
$('chatRecCancel').onclick = cancelChatRecording;
$('chatPrevClear').onclick = clearChatMedia;
$('imgViewerClose').onclick = ()=> $('imgViewer').classList.remove('open');
$('imgViewer').onclick = e=>{ if(e.target.id==='imgViewer') $('imgViewer').classList.remove('open'); };
$('chatAttachClear').onclick = clearChatAttach;
$('chatInput').addEventListener('input', e=>{
  e.target.style.height = 'auto';
  e.target.style.height = Math.min(e.target.scrollHeight, 110) + 'px';
});
$('chatInput').addEventListener('keydown', e=>{
  /* Enter يبعت، Shift+Enter سطر جديد — وعلى الموبايل Enter بيعمل سطر عادي */
  if(e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700){
    e.preventDefault(); sendChatMessage();
  }
});
$('shareToChatBtn').onclick = shareLeadToChat;

/* نقاط وبونص */
$('pointsPeriodRow').addEventListener('click', e=>{
  const b = e.target.closest('.chip'); if(!b) return;
  pointsMode = b.dataset.p;
  [...$('pointsPeriodRow').children].forEach(c=>c.classList.toggle('active', c===b));
  $('pointsMonth').style.display = pointsMode==='pick' ? 'block' : 'none';
  if(pointsMode==='pick' && !$('pointsMonth').value) $('pointsMonth').value = new Date().toISOString().slice(0,7);
  renderPoints();
});
$('pointsMonth').onchange = renderPoints;
$('pointsExportBtn').onclick = exportPointsCsv;
$('resetPointsBtn').onclick = resetPointsCycle;
$('saveSettingsBtn').onclick = async ()=>{
  settings.pointsPerBooking = Math.max(1, parseInt($('setPointsPer').value,10) || 1);
  settings.pointValue = Math.max(0, parseFloat($('setPointValue').value) || 0);
  settings.currency = $('setCurrency').value.trim() || 'جنيه';
  await saveSettings();
  toast('اتحفظت إعدادات البونص ✅');
};

/* إدارة الدورات */
$('secSaveBtn').onclick = saveSection;
$('secDeleteBtn').onclick = deleteSection;
$('secCancelBtn').onclick = ()=> $('sectionOverlay').classList.remove('open');
$('sectionOverlay').onclick = e=>{ if(e.target.id==='sectionOverlay') $('sectionOverlay').classList.remove('open'); };

$('periodRow').addEventListener('click', (e)=>{
  const btn = e.target.closest('.chip'); if(!btn) return;
  periodMode = btn.dataset.period;
  [...$('periodRow').children].forEach(c=>c.classList.toggle('active', c===btn));
  $('periodMonthInput').style.display = periodMode==='month' ? 'block' : 'none';
  $('periodYearInput').style.display  = periodMode==='year'  ? 'block' : 'none';
  if(periodMode==='month' && !$('periodMonthInput').value){ $('periodMonthInput').value = new Date().toISOString().slice(0,7); }
  if(periodMode==='year'  && !$('periodYearInput').value){  $('periodYearInput').value  = new Date().getFullYear(); }
  renderStats();
});
$('periodMonthInput').onchange = renderStats;
$('periodYearInput').oninput = renderStats;

/* activity */
$('actPeriodRow').addEventListener('click', e=>{
  const b = e.target.closest('.chip'); if(!b) return;
  actPeriod = b.dataset.p;
  [...$('actPeriodRow').children].forEach(c=>c.classList.toggle('active', c===b));
  $('actCustomWrap').style.display = actPeriod==='custom' ? 'block' : 'none';
  renderActivity();
});
$('actMethodRow').addEventListener('click', e=>{
  const b = e.target.closest('.chip'); if(!b) return;
  actMethod = b.dataset.m;
  [...$('actMethodRow').children].forEach(c=>c.classList.toggle('active', c===b));
  renderActivity();
});
$('actFrom').onchange = renderActivity;
$('actTo').onchange = renderActivity;
$('actSearch').oninput = e=>{ actSearch = e.target.value; renderActivity(); };
$('actExportBtn').onclick = exportActivityCsv;

/* export */
$('expPresetRow').addEventListener('click', e=>{
  const b = e.target.closest('.chip'); if(!b) return;
  [...$('expPresetRow').children].forEach(c=>c.classList.toggle('active', c===b));
  applyPreset(b.dataset.preset);
});
$('expGov').onchange = renderExport;
$('expAgent').onchange = renderExport;
$('expFrom').onchange = renderExport;
$('expTo').onchange = renderExport;
$('expFormat').onchange = ()=>{};
$('expDedup').onchange = e=>{ expDedup = e.target.checked; renderExport(); };

$('copyNumbersBtn').onclick = ()=>{
  const leads = getExportLeads();
  if(!leads.length){ toast('مفيش أرقام في الفلتر ده'); return; }
  copyText(buildExportText(leads, $('expFormat').value), 'اتنسخ ' + leads.length + ' رقم ✅');
};
$('downloadNumbersBtn').onclick = ()=>{
  const leads = getExportLeads();
  if(!leads.length){ toast('مفيش أرقام في الفلتر ده'); return; }
  const fmt = $('expFormat').value;
  downloadText('ارقام-المتقدمين.txt', buildExportText(leads, fmt === 'csv' ? 'name_phone' : fmt));
  toast('اتنزّل الملف ✅');
};
$('downloadCsvBtn').onclick = ()=>{
  const leads = getExportLeads();
  if(!leads.length){ toast('مفيش أرقام في الفلتر ده'); return; }
  downloadText('المتقدمين.csv', exportCsvText(leads), 'text/csv');
  toast('اتنزّل ملف Excel ✅');
};
$('downloadVcfBtn').onclick = ()=>{
  const leads = getExportLeads();
  if(!leads.length){ toast('مفيش أرقام في الفلتر ده'); return; }
  downloadText('جهات-الاتصال.vcf', buildVcf(leads), 'text/vcard');
  toast('اتنزّل ملف جهات الاتصال ✅');
};

/* import */
$('impRunBtn').onclick = runImport;
$('impFile').onchange = async e=>{
  const f = e.target.files[0]; if(!f) return;
  $('impText').value = await f.text();
  toast('اتقرأ الملف — راجع الأرقام واضغط استيراد');
};

/* backup */
$('cloudTestBtn').onclick = testAndSaveCloud;
$('cloudClearBtn').onclick = clearCloud;
$('cloudPushBtn').onclick = pushLocalToCloud;
$('rescueBtn').onclick = rescueMissingData;
$('forensicBtn').onclick = forensicScan;

$('backupBtn').onclick = doBackup;
$('restoreBtn').onclick = ()=> $('restoreFile').click();
$('restoreFile').onchange = e=>{ const f = e.target.files[0]; if(f) doRestore(f); e.target.value=''; };

/* lead sheet */
$('voiceRecordBtn').onclick = ()=>{ recording ? stopRecording() : startRecording(); };
$('recStopBtn').onclick = stopRecording;
$('recCancelBtn').onclick = cancelRecording;
$('addNoteBtn').onclick = addTextNote;
$('addContactBtn').onclick = openContactSheet;
$('contactCancelBtn').onclick = ()=> $('contactOverlay').classList.remove('open');
$('contactSaveBtn').onclick = saveManualContact;
$('contactOverlay').onclick = e=>{ if(e.target.id==='contactOverlay') $('contactOverlay').classList.remove('open'); };

$('fabBtn').onclick = ()=>{
  if(currentEntry().view === 'homeView'){
    if(isOwner()) openSectionSheet(null);
    else toast('اختر الدورة الأول عشان تضيف متقدم');
    return;
  }
  if(currentEntry().view !== 'sectionView' || !currentSection){ toast('اختر القسم الأول من الصفحة الرئيسية'); return; }
  openAddSheet();
};
$('cancelBtn').onclick = closeSheet;
$('saveBtn').onclick = saveLead;
$('deleteBtn').onclick = deleteLead;
$('leadOverlay').onclick = (e)=>{ if(e.target.id==='leadOverlay') closeSheet(); };
$('refreshBtn').onclick = refresh;
$('searchInput').oninput = (e)=>{ searchTerm = e.target.value; renderLeads(); };

/* ================= INIT ================= */
/* تسجيل الـ Service Worker — بيخلي البرنامج يشتغل أوفلاين وقابل للتثبيت كتطبيق */
if('serviceWorker' in navigator && location.protocol.startsWith('http')){
  window.addEventListener('load', ()=>{
    navigator.serviceWorker.register('sw.js').catch(e=>console.log('SW skipped', e));
  });
}
(async function init(){
  try{
    await Store.detect();
    /* في وضع السحابة مابنقراش أي بيانات قبل تسجيل الدخول — قاعدة البيانات هترفض وده صح */
    if(!cloudAuthActive()){
      await loadSections();
      await loadSettings();
      await loadExtras();
    }
  }catch(e){
    console.error('init failed', e);
    /* حتى لو التخزين فشل، لازم شاشة الدخول تظهر */
  }
  $('storageNote').textContent = Store.label();
  $('storageDot').className = 'dot' + (Store.isShared() ? '' : ' warn');
  accounts = await loadAccounts();
  renderAuthScreen();

  /* لو في جلسة محفوظة وسارية، ندخل على طول من غير ما نسأل تاني */
  if(cloudAuthActive()){
    const s = CloudAuth.loadSession();
    if(s && s.access_token){
      try{
        await CloudAuth.ensureFresh();
        const prof = await CloudAuth.fetchProfile();
        if(prof && prof.role !== 'disabled'){
          await afterLogin({username: prof.username, role: prof.role, email: prof.email});
          return;
        }
        if(prof && prof.role === 'disabled') await CloudAuth.signOut();
      }catch(e){
        /* الجلسة مش صالحة أو مفيش نت — يكمّل على شاشة الدخول */
        console.log('session restore skipped', e.message);
      }
    }
  }
})();
