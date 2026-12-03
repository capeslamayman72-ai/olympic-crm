/* ================= BACKUP / RESTORE ================= */
async function doBackup(){
  const payload = {version:3, at: Date.now(), accounts, leads: data, sections: allSectionRecords, settings, voice:{}};
  const ids = allLeads().filter(l=>l.voiceCount > 0).map(l=>l.id);
  for(const id of ids){
    const v = await loadVoiceNotes(id);
    if(v && v.length) payload.voice[id] = v;
  }
  const stamp = new Date().toISOString().slice(0,10);
  downloadText('نسخة-احتياطية-CRM-'+stamp+'.json', JSON.stringify(payload), 'application/json');
  toast('اتنزّلت النسخة الاحتياطية ✅');
}
async function doRestore(file){
  const text = await file.text();
  let p;
  try{ p = JSON.parse(text); }catch(e){ toast('الملف مش صالح'); return; }
  if(!p.leads){ toast('الملف مش نسخة احتياطية صحيحة'); return; }
  if(!confirm('هيتم دمج النسخة دي مع البيانات الحالية. تحب تكمّل؟')) return;
  data = mergeData(migrate(p.leads), data);
  /* عبر saveData عشان يدمج مع السيرفر كمان وتشتغل شبكة الأمان */
  await saveData();
  if(p.accounts && p.accounts.owner){
    (p.accounts.sales||[]).forEach(s=>{
      if(!(accounts.sales||[]).some(x=>x.username===s.username)) accounts.sales.push(s);
    });
    await saveAccounts();
  }
  if(Array.isArray(p.sections) && p.sections.length){
    const map = new Map(allSectionRecords.map(s=>[s.id,s]));
    p.sections.forEach(s=>{ if(!map.has(s.id)) map.set(s.id, s); });
    allSectionRecords = [...map.values()];
    SECTIONS = allSectionRecords.filter(s=>!s.deleted);
    rebuildSectionMap();
    await saveSections();
  }
  if(p.settings){ settings = Object.assign(settings, p.settings); await saveSettings(); }
  if(p.voice){
    for(const id of Object.keys(p.voice)){
      const cur = await loadVoiceNotes(id);
      await saveVoiceNotes(id, mergeById(cur, p.voice[id]));
    }
  }
  toast('تم الاسترجاع ✅');
  applyView();
}

/* ================= REFRESH ================= */
async function refresh(){
  /* نجدد الجلسة قبل ما تخلص — من غير كده القراءة بترجع فاضية بصمت */
  if(cloudAuthActive() && CloudAuth.session){
    try{ await CloudAuth.ensureFresh(); }catch(e){}
  }
  /* لو كنا أوفلاين وفي تعديلات مستنية، نحاول نرفعها أول ما النت يرجع */
  if(Store.mode === 'cloud-offline' && navigator.onLine){
    if(await Store.retryCloud() && Store.pending){
      await Store.pushLocal(ALL_KEYS(), pushMergers());
      toast('اترفعت التعديلات المؤجلة ✅');
    }
  }
  const remote = await rawLoad();
  data = mergeData(remote, data);
  const v = currentEntry().view;
  /* عدّاد الرسايل الجديدة بيتحدث حتى لو مش فاتح الشات */
  if(chatAvailable() && v !== 'chatView'){
    try{ await fetchChat(chatMessages.length > 0); await flushChatQueue(); }catch(e){}
  }
  await loadSections();
  await loadSettings();
  await loadExtras();
  if(Store.isCloud()) accounts = await loadAccounts();
  $('storageNote').textContent = Store.label();
  $('storageDot').className = 'dot' + (Store.isShared() ? '' : ' warn');
  if(v === 'statsView') renderStats();
  else if(v === 'pointsView') renderPoints();
  else if(v === 'bookingsView') renderBookings();
  else if(v === 'reportView') renderReport();
  else if(v === 'ownerView' && cloudAuthActive()) renderCloudAccounts();
  else if(v === 'exportView') renderExport();
  else if(v === 'activityView') renderActivity();
  else if(v === 'trainingView'){ renderTrainingFilters(); renderTraining(); }
  else if(v === 'scheduleView') renderSchedule();
  else if(v === 'sectionView') renderLeads();
  else if(v === 'homeView') renderHome();
  lastSyncAt = Date.now();
  renderSyncAge();
  updateAuthWarn();
}
/* ---------- مؤشر آخر مزامنة ---------- */
let lastSyncAt = 0;
let refreshing = false;
let syncAgeTimer = null;

function renderSyncAge(){
  const el = $('syncAge');
  if(!el) return;
  if(!Store.isCloud() && !Store.isShared()){ el.style.display = 'none'; return; }
  el.style.display = 'inline-block';
  if(refreshing){ el.className = 'sync-age syncing'; el.textContent = '🔄 بيحدّث...'; return; }
  if(!lastSyncAt){ el.className = 'sync-age'; el.textContent = '—'; return; }
  const sec = Math.round((Date.now() - lastSyncAt) / 1000);
  const stale = sec > 45;
  el.className = 'sync-age' + (stale ? ' stale' : '');
  el.textContent = (stale ? '⚠️ ' : '✓ ') +
    (sec < 10 ? 'محدّث دلوقتي' : sec < 60 ? ('من ' + sec + ' ثانية') : ('من ' + relTime(lastSyncAt).replace('من ','')));
}

/* تحديث فوري — بيتنادى لما يرجع للتطبيق أو يضغط على الشريط */
async function refreshNow(reason){
  if(refreshing) return;
  if($('leadOverlay').classList.contains('open') || recording) return;
  refreshing = true; renderSyncAge();
  try{ await refresh(); }
  catch(e){ console.warn('refreshNow', reason, e); }
  finally{ refreshing = false; renderSyncAge(); }
}

function startAutoRefresh(){
  stopAutoRefresh();
  if(!Store.isShared() && !Store.isCloud()) return;   /* التخزين المحلي مش محتاج polling */
  autoTimer = setInterval(()=>{
    if(!$('leadOverlay').classList.contains('open') && !recording) refreshNow('timer');
  }, 8000);
  /* عدّاد العرض بس — خفيف */
  if(syncAgeTimer) clearInterval(syncAgeTimer);
  syncAgeTimer = setInterval(renderSyncAge, 5000);
  renderSyncAge();
}
function stopAutoRefresh(){
  if(autoTimer) clearInterval(autoTimer); autoTimer = null;
  if(syncAgeTimer) clearInterval(syncAgeTimer); syncAgeTimer = null;
}

