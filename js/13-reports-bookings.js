/* ================= تقرير أداء مسؤولي التسجيل =================
   لكل مسؤول تسجيل: المكالمات والرسايل والواتساب والمقابلات،
   والحجوزات والإيراد والنقاط والبونص — لأي فترة.
==================================================== */
let repPeriod = '30';

function repRange(){
  const now = Date.now(), d = new Date();
  const day0 = new Date(); day0.setHours(0,0,0,0);
  if(repPeriod === 'today') return [day0.getTime(), now];
  if(repPeriod === 'yday')  return [day0.getTime() - 86400000, day0.getTime() - 1];
  if(repPeriod === '7')     return [day0.getTime() - 6*86400000, now];
  if(repPeriod === '30')    return [day0.getTime() - 29*86400000, now];
  if(repPeriod === 'month') return [new Date(d.getFullYear(), d.getMonth(), 1).getTime(), now];
  if(repPeriod === 'prev')  return [new Date(d.getFullYear(), d.getMonth()-1, 1).getTime(),
                                    new Date(d.getFullYear(), d.getMonth(), 1).getTime() - 1];
  if(repPeriod === 'pick'){
    const v = $('repMonth').value;
    if(!v) return [0, now];
    const a = v.split('-').map(Number);
    return [new Date(a[0], a[1]-1, 1).getTime(), new Date(a[0], a[1], 1).getTime() - 1];
  }
  if(repPeriod === 'custom'){
    const f = $('repFrom').value, t = $('repTo').value;
    return [f ? new Date(f+'T00:00:00').getTime() : 0,
            t ? new Date(t+'T23:59:59').getTime() : now];
  }
  return [0, now];
}
function buildAgentReport(from, to){
  const map = {};
  const ensure = function(n){
    if(!map[n]) map[n] = {name:n, call:0, wa:0, sms:0, visit:0, other:0,
                          contacts:0, leads:new Set(), statusChanges:0,
                          bookings:0, revenue:0};
    return map[n];
  };
  agentNames().forEach(ensure);

  allLeads().forEach(function(l){
    (l.history||[]).forEach(function(h){
      if(h.deleted) return;
      const at = h.at || 0;
      if(at < from || at > to) return;
      if(h.method === 'created') return;
      const a = ensure(h.by);
      if(h.method === 'status'){ a.statusChanges++; return; }
      if(!CONTACT_METHODS.includes(h.method)) return;
      a.contacts++;
      a.leads.add(l.id);
      if(a[h.method] !== undefined) a[h.method]++; else a.other++;
    });
    if(l.status === 'booked' && l.bookedBy){
      const at = l.bookedAt || l.updatedAt || 0;
      if(at >= from && at <= to){
        const a = ensure(l.bookedBy);
        a.bookings++;
        a.revenue += Number(l.bookingAmount) || 0;
      }
    }
  });

  const per = settings.pointsPerBooking || 1;
  const val = settings.pointValue || 0;
  return Object.values(map).map(function(a){
    const points = a.bookings * per;
    return Object.assign(a, {
      leadCount: a.leads.size,
      messages: a.wa + a.sms,
      points: points,
      bonus: points * val
    });
  }).sort(function(x,y){
    return y.bookings - x.bookings || y.contacts - x.contacts || y.leadCount - x.leadCount;
  });
}
/* تفصيل يوم بيوم لمسؤول تسجيل معيّن */
function buildDailyBreakdown(name, from, to){
  const days = {};
  const keyOf = function(ts){
    const d = new Date(ts); d.setHours(0,0,0,0); return d.getTime();
  };
  const ensure = function(k){
    if(!days[k]) days[k] = {day:k, call:0, wa:0, sms:0, visit:0, other:0,
                            contacts:0, leads:{}, bookings:0, revenue:0};
    return days[k];
  };
  allLeads().forEach(function(l){
    (l.history||[]).forEach(function(h){
      if(h.deleted || h.by !== name) return;
      if(!CONTACT_METHODS.includes(h.method)) return;
      const at = h.at || 0;
      if(at < from || at > to) return;
      const rec = ensure(keyOf(at));
      rec.contacts++;
      rec.leads[l.id] = 1;
      if(rec[h.method] !== undefined) rec[h.method]++; else rec.other++;
    });
    if(l.status === 'booked' && l.bookedBy === name){
      const at = l.bookedAt || l.updatedAt || 0;
      if(at >= from && at <= to){
        const rec = ensure(keyOf(at));
        rec.bookings++;
        rec.revenue += Number(l.bookingAmount) || 0;
      }
    }
  });
  return Object.values(days)
    .map(function(r){ r.leadCount = Object.keys(r.leads).length; return r; })
    .sort(function(a,b){ return b.day - a.day; });
}
function renderDailyBreakdown(name, from, to){
  const wrap = $('repDaily');
  if(!name){ wrap.innerHTML = ''; return; }
  const rows = buildDailyBreakdown(name, from, to);
  const cur = escapeHtml(settings.currency || 'جنيه');
  const today0 = new Date(); today0.setHours(0,0,0,0);

  if(!rows.length){
    wrap.innerHTML = '<div class="day-wrap"><div style="padding:18px;text-align:center;' +
      'font-size:12.5px;color:var(--muted);">مفيش نشاط لـ «' + escapeHtml(name) + '» في الفترة دي</div></div>';
    return;
  }
  const T = rows.reduce(function(t,r){
    t.call+=r.call; t.wa+=r.wa; t.sms+=r.sms; t.visit+=r.visit;
    t.contacts+=r.contacts; t.bookings+=r.bookings; t.revenue+=r.revenue;
    return t;
  }, {call:0,wa:0,sms:0,visit:0,contacts:0,bookings:0,revenue:0});

  const body = rows.slice(0, 92).map(function(r){
    const d = new Date(r.day);
    const isToday = r.day === today0.getTime();
    const label = d.toLocaleDateString('ar-EG', {weekday:'short', day:'numeric', month:'short'});
    return '<tr' + (isToday ? ' class="day-today"' : '') + '>' +
      '<td class="d-name">' + (isToday ? '⭐ ' : '') + escapeHtml(label) + '</td>' +
      '<td>' + (r.call || '—') + '</td>' +
      '<td>' + (r.wa || '—') + '</td>' +
      '<td>' + (r.sms || '—') + '</td>' +
      '<td>' + (r.visit || '—') + '</td>' +
      '<td class="d-tot">' + r.contacts + '</td>' +
      '<td>' + (r.bookings || '—') + '</td>' +
      '<td>' + (r.revenue ? money(r.revenue) : '—') + '</td>' +
    '</tr>';
  }).join('');

  wrap.innerHTML =
    '<div class="stats-sub-title">📅 تفصيل يومي — ' + escapeHtml(name) + '</div>' +
    '<div class="day-wrap"><div class="day-scroll"><table class="day-tbl">' +
      '<thead><tr>' +
        '<th>اليوم</th><th>📞</th><th>🟢</th><th>✉️</th><th>🤝</th>' +
        '<th>الإجمالي</th><th>✅ حجز</th><th>💰 ' + cur + '</th>' +
      '</tr></thead>' +
      '<tbody>' + body + '</tbody>' +
      '<tfoot><tr>' +
        '<td class="d-name">الإجمالي</td>' +
        '<td>' + T.call + '</td><td>' + T.wa + '</td><td>' + T.sms + '</td><td>' + T.visit + '</td>' +
        '<td>' + T.contacts + '</td><td>' + T.bookings + '</td><td>' + money(T.revenue) + '</td>' +
      '</tr></tfoot>' +
    '</table></div></div>' +
    (rows.length > 92 ? '<div style="font-size:11px;color:var(--muted);text-align:center;margin-bottom:12px;">' +
        'معروض أول 92 يوم من ' + rows.length + '</div>' : '');
}

function renderReport(){
  const r = repRange(), from = r[0], to = r[1];
  /* قائمة مسؤولي التسجيل في الفلتر */
  const sel = $('repAgent');
  const keep = sel.value;
  const names = agentNames();
  sel.innerHTML = '<option value="">👥 كل الفريق</option>' +
    names.map(function(n){ return '<option value="' + escapeHtml(n) + '">👤 ' + escapeHtml(n) + '</option>'; }).join('');
  if(keep && names.includes(keep)) sel.value = keep;
  const only = sel.value;

  const rows = buildAgentReport(from, to);
  let active = rows.filter(function(a){ return a.contacts > 0 || a.bookings > 0 || a.statusChanges > 0; });
  if(only) active = rows.filter(function(a){ return a.name === only; });
  const cur = escapeHtml(settings.currency || 'جنيه');

  $('repRange').innerHTML = 'الفترة: <b>' +
    (from ? new Date(from).toLocaleDateString('ar-EG') : 'البداية') + '</b> ← <b>' +
    new Date(to).toLocaleDateString('ar-EG') + '</b>';

  const T = active.reduce(function(t,a){
    t.call+=a.call; t.wa+=a.wa; t.sms+=a.sms; t.visit+=a.visit;
    t.contacts+=a.contacts; t.bookings+=a.bookings; t.revenue+=a.revenue; t.bonus+=a.bonus;
    return t;
  }, {call:0,wa:0,sms:0,visit:0,contacts:0,bookings:0,revenue:0,bonus:0});

  $('repSummary').innerHTML =
    '<div style="font-size:13px;font-weight:800;">' +
      (only ? 'ملخص: ' + escapeHtml(only) : 'ملخص الفريق (' + active.length + ' مسؤول تسجيل)') + '</div>' +
    '<div class="rep-sum-grid">' +
      '<div class="rep-sum-cell"><div class="rep-sum-n">' + T.contacts + '</div><div class="rep-sum-l">إجمالي التواصلات</div></div>' +
      '<div class="rep-sum-cell"><div class="rep-sum-n">' + T.bookings + '</div><div class="rep-sum-l">الحجوزات</div></div>' +
      '<div class="rep-sum-cell"><div class="rep-sum-n">' + money(T.revenue) + '</div><div class="rep-sum-l">إيراد الحجوزات (' + cur + ')</div></div>' +
      '<div class="rep-sum-cell"><div class="rep-sum-n">' + money(T.bonus) + '</div><div class="rep-sum-l">إجمالي البونص (' + cur + ')</div></div>' +
    '</div>' +
    '<div style="font-size:11px;color:#C8D0E0;margin-top:10px;line-height:1.7;">' +
      '📞 ' + T.call + ' مكالمة · 🟢 ' + T.wa + ' واتساب · ✉️ ' + T.sms + ' رسالة · 🤝 ' + T.visit + ' مقابلة</div>';

  renderDailyBreakdown(only, from, to);

  const wrap = $('repList');
  if(!active.length){
    wrap.innerHTML = only
      ? ''
      : '<div class="empty-state"><div class="big">📈</div><p>مفيش نشاط في الفترة دي.</p></div>';
    return;
  }
  wrap.innerHTML = active.map(function(a, i){
    const medal = ['🥇','🥈','🥉'][i] || ('#' + (i+1));
    return '<div class="rep-card">' +
      '<div class="rep-head">' +
        '<div class="rep-name">' + medal + ' ' + escapeHtml(a.name) + '</div>' +
        '<div style="font-size:11px;color:var(--muted);">' + a.leadCount + ' عميل</div>' +
      '</div>' +
      '<div class="rep-grid">' +
        '<div class="rep-cell"><div class="rep-num" style="color:#2F8FE0">' + a.call + '</div><div class="rep-lab">📞 مكالمة</div></div>' +
        '<div class="rep-cell"><div class="rep-num" style="color:#25D366">' + a.wa + '</div><div class="rep-lab">🟢 واتساب</div></div>' +
        '<div class="rep-cell"><div class="rep-num" style="color:#7C5CFC">' + a.sms + '</div><div class="rep-lab">✉️ رسالة</div></div>' +
        '<div class="rep-cell"><div class="rep-num">' + a.visit + '</div><div class="rep-lab">🤝 مقابلة</div></div>' +
        '<div class="rep-cell"><div class="rep-num">' + a.contacts + '</div><div class="rep-lab">إجمالي التواصل</div></div>' +
        '<div class="rep-cell"><div class="rep-num" style="color:var(--green)">' + a.bookings + '</div><div class="rep-lab">✅ حجوزات</div></div>' +
      '</div>' +
      '<div class="rep-money">' +
        '<span>💰 إيراد: <b>' + money(a.revenue) + '</b> ' + cur + '</span>' +
        '<span>🏆 <b>' + a.points + '</b> نقطة' +
          (settings.pointValue ? ' · بونص <b>' + money(a.bonus) + '</b> ' + cur : '') + '</span>' +
      '</div>' +
    '</div>';
  }).join('');
}
function exportReportCsv(){
  const r = repRange();
  const rows = buildAgentReport(r[0], r[1]).filter(function(a){ return a.contacts>0 || a.bookings>0; });
  if(!rows.length){ toast('مفيش بيانات في الفترة دي'); return; }
  const cur = settings.currency || 'جنيه';
  const head = ['مسؤول التسجيل','مكالمات','واتساب','رسائل SMS','مقابلات','إجمالي التواصلات',
                'عدد العملاء','تغييرات الحالة','الحجوزات','إيراد الحجوزات ('+cur+')','النقاط','البونص ('+cur+')'];
  const body = rows.map(function(a){
    return [a.name, a.call, a.wa, a.sms, a.visit, a.contacts,
            a.leadCount, a.statusChanges, a.bookings, a.revenue, a.points, a.bonus];
  });
  const T = rows.reduce(function(t,a){
    return [t[0]+a.call, t[1]+a.wa, t[2]+a.sms, t[3]+a.visit, t[4]+a.contacts,
            t[5]+a.leadCount, t[6]+a.statusChanges, t[7]+a.bookings, t[8]+a.revenue, t[9]+a.points, t[10]+a.bonus];
  }, [0,0,0,0,0,0,0,0,0,0,0]);
  body.push([]);
  body.push(['الإجمالي'].concat(T));
  const from = r[0] ? new Date(r[0]).toLocaleDateString('ar-EG') : 'البداية';
  const to = new Date(r[1]).toLocaleDateString('ar-EG');
  body.push([]);
  body.push(['الفترة', from + ' إلى ' + to]);
  const only = $('repAgent').value;
  if(only){
    const daily = buildDailyBreakdown(only, r[0], r[1]);
    body.push([]);
    body.push(['تفصيل يومي — ' + only]);
    body.push(['اليوم','مكالمات','واتساب','رسائل','مقابلات','إجمالي التواصل','حجوزات','الإيراد (' + cur + ')']);
    daily.forEach(function(x){
      const d = new Date(x.day);
      body.push([
        d.toLocaleDateString('ar-EG', {weekday:'long', day:'numeric', month:'long', year:'numeric'}),
        x.call, x.wa, x.sms, x.visit, x.contacts, x.bookings, x.revenue
      ]);
    });
  }
  downloadText(only ? ('تقرير-' + only + '.csv') : 'تقرير-اداء-مسؤولي-التسجيل.csv',
               toCsv([head].concat(body)), 'text/csv');
  toast('اتنزّل التقرير ✅');
}
function copyReportSummary(){
  const r = repRange();
  const onlyC = $('repAgent').value;
  let rows = buildAgentReport(r[0], r[1]).filter(function(a){ return a.contacts>0 || a.bookings>0; });
  if(onlyC) rows = rows.filter(function(a){ return a.name === onlyC; });
  if(!rows.length){ toast('مفيش بيانات في الفترة دي'); return; }
  const cur = settings.currency || 'جنيه';
  const from = r[0] ? new Date(r[0]).toLocaleDateString('ar-EG') : 'البداية';
  const to = new Date(r[1]).toLocaleDateString('ar-EG');
  let t = 'تقرير أداء فريق المبيعات\n' + from + ' ← ' + to + '\n';
  t += '━━━━━━━━━━━━━━━\n\n';
  rows.forEach(function(a, i){
    t += (i+1) + '. ' + a.name + '\n';
    t += '   📞 ' + a.call + ' | 🟢 ' + a.wa + ' | ✉️ ' + a.sms + ' | 🤝 ' + a.visit + '\n';
    t += '   إجمالي تواصل: ' + a.contacts + ' مع ' + a.leadCount + ' عميل\n';
    t += '   ✅ حجوزات: ' + a.bookings + ' — إيراد: ' + money(a.revenue) + ' ' + cur + '\n';
    if(settings.pointValue) t += '   🏆 بونص: ' + money(a.bonus) + ' ' + cur + '\n';
    t += '\n';
  });
  const T = rows.reduce(function(x,a){
    return {c:x.c+a.contacts, b:x.b+a.bookings, r:x.r+a.revenue, bo:x.bo+a.bonus};
  }, {c:0,b:0,r:0,bo:0});
  t += '━━━━━━━━━━━━━━━\n';
  t += 'الإجمالي: ' + T.c + ' تواصل · ' + T.b + ' حجز · ' + money(T.r) + ' ' + cur;
  if(settings.pointValue) t += '\nإجمالي البونص: ' + money(T.bo) + ' ' + cur;
  copyText(t, 'اتنسخ التقرير ✅');
}

/* ================= الحجوزات =================
   أول ما المتقدم يتحول لـ «تم الحجز» بينتقل هنا تلقائياً
   بالاسم والرقم ومبلغ الحجز.
============================================== */
let pendingBooking = null;   /* الحجز المستني إدخال مبلغه */
let bkPeriod = 'all';
let bkSearchTerm = '';

function money(n){
  const v = Number(n) || 0;
  return v.toLocaleString('ar-EG', {maximumFractionDigits: 2});
}
let bkTab = 'active';
function bookedLeads(){
  return allLeads()
    .filter(l => l.status === 'booked' && !l.enrolledAt)
    .sort((a,b) => (b.bookedAt || b.updatedAt || 0) - (a.bookedAt || a.updatedAt || 0));
}
/* التحق بالمعهد: بيخرج من دورة الشغل، وحق مسؤول التسجيل في النقاط والبونص بيفضل محفوظ */
async function markEnrolled(id){
  const f = findLead(id); if(!f) return;
  const l = f.lead;
  if(!confirm('تأكيد التحاق «' + (l.name||'') + '» بالمعهد؟\n\n' +
              'هيختفي من قوايم الشغل والتصدير،\n' +
              'ونقطة مسؤول التسجيل والمبلغ هيفضلوا في التقارير والبونص.')) return;
  l.enrolledAt = Date.now();
  l.enrolledBy = currentUser.username;
  l.updatedAt = Date.now();
  if(!l.history) l.history = [];
  l.history.push({id: uid('h'), by: currentUser.username, method:'status',
                  detail:'التحق بالمعهد', at: Date.now()});
  await saveData();
  renderBookings();
  renderHome();
  toast('🎓 اتنقل للملتحقين');
}
async function undoEnrolled(id){
  const f = findLead(id); if(!f) return;
  if(!confirm('ترجيع «' + (f.lead.name||'') + '» لقايمة الحجوزات؟')) return;
  f.lead.enrolledAt = null;
  f.lead.enrolledBy = null;
  f.lead.updatedAt = Date.now();
  await saveData();
  renderBookings();
  renderHome();
  toast('رجع للحجوزات');
}
/* حذف نهائي — بيمسح النقطة والمبلغ من التقارير كمان */
async function deleteBookingForever(id){
  const f = findLead(id); if(!f) return;
  const l = f.lead;
  const warn = 'حذف «' + (l.name||'') + '» نهائياً من النظام؟\n\n' +
    '⚠️ ده هيمسح كمان:\n' +
    '• نقطة مسؤول التسجيل (' + (l.bookedBy||'—') + ') من البونص\n' +
    (l.bookingAmount != null ? '• مبلغ ' + money(l.bookingAmount) + ' من تقرير الإيراد\n' : '') +
    '• كل سجل التواصل والملاحظات\n\n' +
    'لو الشخص التحق بالمعهد فعلاً، استخدم «🎓 التحق بالمعهد» بدل الحذف.\n\nتكمّل؟';
  if(!confirm(warn)) return;
  l.deletedAt = Date.now();
  l.updatedAt = Date.now();
  await saveData();
  renderBookings();
  renderHome();
  toast('اتحذف نهائياً');
}
function bkRange(){
  const now = Date.now(), d = new Date();
  if(bkPeriod === 'month') return [new Date(d.getFullYear(), d.getMonth(), 1).getTime(), now];
  if(bkPeriod === 'prev')  return [new Date(d.getFullYear(), d.getMonth()-1, 1).getTime(),
                                   new Date(d.getFullYear(), d.getMonth(), 1).getTime() - 1];
  if(bkPeriod === 'pick'){
    const v = $('bkMonth').value;
    if(!v) return [0, now];
    const parts = v.split('-').map(Number);
    return [new Date(parts[0], parts[1]-1, 1).getTime(), new Date(parts[0], parts[1], 1).getTime() - 1];
  }
  return [0, now];
}
function filteredBookings(){
  const r = bkRange(), from = r[0], to = r[1];
  const base = (bkTab === 'enrolled') ? enrolledLeads() : bookedLeads();
  let list = base.filter(function(l){
    const at = (bkTab === 'enrolled') ? (l.enrolledAt || 0) : (l.bookedAt || l.updatedAt || 0);
    return at >= from && at <= to;
  });
  if(bkSearchTerm.trim()){
    const t = normAr(bkSearchTerm), tp = digitsOnly(bkSearchTerm);
    list = list.filter(l => normAr(l.name).includes(t) || (tp && digitsOnly(l.phone).includes(tp)));
  }
  return list;
}
function openBookingSheet(sec, id){
  const f = findLead(id);
  if(!f) return;
  pendingBooking = {sec: sec, id: id};
  const l = f.lead;
  $('bookingWho').innerHTML =
    '<div style="font-weight:700;font-size:14px;">' + escapeHtml(l.name || '') + '</div>' +
    '<div class="ltr" style="font-size:12.5px;color:var(--ink-soft);margin-top:2px;">' + escapeHtml(localPhone(l.phone)) + '</div>' +
    '<div style="font-size:11.5px;color:var(--muted);margin-top:3px;">' + escapeHtml((sectionMap[sec]||{}).name || '') + '</div>';
  $('bookingAmount').value = (l.bookingAmount != null) ? l.bookingAmount : '';
  $('bookingNote').value = l.bookingNote || '';
  $('bookingOverlay').classList.add('open');
  setTimeout(function(){ $('bookingAmount').focus(); }, 200);
}
async function saveBookingAmount(skip){
  if(!pendingBooking) return;
  const f = findLead(pendingBooking.id);
  if(f){
    if(!skip){
      const v = parseFloat($('bookingAmount').value);
      f.lead.bookingAmount = isNaN(v) ? null : v;
      f.lead.bookingNote = $('bookingNote').value.trim();
    }
    f.lead.updatedAt = Date.now();
    await saveData();
  }
  $('bookingOverlay').classList.remove('open');
  pendingBooking = null;
  renderLeads();
  if(currentEntry().view === 'bookingsView') renderBookings();
}
function renderBookings(){
  const list = filteredBookings();
  const total = list.reduce(function(sum,l){ return sum + (Number(l.bookingAmount) || 0); }, 0);
  const missing = list.filter(l => l.bookingAmount == null).length;
  const cur = escapeHtml(settings.currency || 'جنيه');

  $('bkTotal').innerHTML =
    (bkTab === 'enrolled' ? 'عدد الملتحقين: <b>' : 'عدد الحجوزات: <b>') + list.length + '</b>' +
    ' — الإجمالي: <b>' + money(total) + '</b> ' + cur +
    (missing ? '<div style="font-size:11.5px;color:var(--danger);font-weight:600;margin-top:6px;">' +
               missing + ' حجز من غير مبلغ — اضغط عليه وحدّد المبلغ</div>' : '');

  const wrap = $('bkList');
  if(!list.length){
    wrap.innerHTML = bkTab === 'enrolled'
      ? '<div class="empty-state"><div class="big">🎓</div><p>مفيش حد التحق بالمعهد في الفترة دي.</p></div>'
      : '<div class="empty-state"><div class="big">🧾</div><p>مفيش حجوزات في الفترة دي.<br>أول ما تحوّل متقدم لـ «تم الحجز» هيظهر هنا.</p></div>';
    return;
  }
  wrap.innerHTML = '';
  list.forEach(function(l){
    const sec = sectionMap[l._sec] || {name:'—', color:'#8A93A6'};
    const row = document.createElement('div');
    row.className = 'lead-card';
    row.innerHTML =
      '<div class="lead-top">' +
        '<div class="avatar" style="background:#EAF7EF;color:var(--green);border-color:#BFE6CC;">✓</div>' +
        '<div class="lead-info">' +
          '<div class="lead-name">' + escapeHtml(l.name || 'بدون اسم') + '</div>' +
          '<div class="lead-phone ltr">' + escapeHtml(localPhone(l.phone)) + '</div>' +
          '<div class="lead-gov"><span style="color:' + sec.color + '">◆</span> ' + escapeHtml(sec.name) + '</div>' +
        '</div>' +
        '<div class="lead-actions">' +
          '<button class="icon-btn call" data-act="call" title="اتصال">' + phoneIcon() + '</button>' +
          '<button class="icon-btn wa" data-act="wa" title="واتساب">' + waIcon() + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="lead-contact-line" style="background:#EAF7EF;">' +
        '💰 المبلغ: <b style="font-size:14px;color:var(--green);">' +
          (l.bookingAmount != null ? money(l.bookingAmount) + ' ' + cur : 'لسه متحددش') +
        '</b>' +
        '<span style="margin-inline-start:auto;">✍️ ' + escapeHtml(l.bookedBy || '—') + '</span>' +
      '</div>' +
      (l.bookingNote ? '<div class="history-note" style="margin-top:6px;">📝 ' + escapeHtml(l.bookingNote) + '</div>' : '') +
      '<div style="font-size:11px;color:var(--muted);margin-top:6px;">🗓️ حجز: ' +
        (l.bookedAt ? fmtDateTime(l.bookedAt) : '—') + '</div>' +
      (l.enrolledAt
        ? '<div style="font-size:11px;color:#4A47A3;font-weight:700;margin-top:3px;">🎓 التحق: ' +
            fmtDateTime(l.enrolledAt) + ' — بواسطة ' + escapeHtml(l.enrolledBy||'—') + '</div>'
        : '') +
      '<div style="display:flex;gap:8px;margin-top:10px;">' +
        (l.enrolledAt
          ? '<button class="btn btn-ghost btn-sm" data-act="undo">↩️ رجّعه للحجوزات</button>'
          : '<button class="btn btn-sm" data-act="enroll" style="background:#4A47A3;color:#fff;">🎓 التحق بالمعهد</button>') +
        (isOwner() ? '<button class="btn btn-danger btn-sm" data-act="del" style="flex:0 0 auto;padding-inline:14px;">🗑</button>' : '') +
      '</div>';

    row.querySelector('[data-act="call"]').onclick = async function(e){
      e.stopPropagation();
      await logContact(l._sec, l.id, 'call');
      window.location.href = telHref(l.phone);
    };
    row.querySelector('[data-act="wa"]').onclick = async function(e){
      e.stopPropagation();
      await logContact(l._sec, l.id, 'wa');
      window.open('https://wa.me/' + normalizeForWhatsapp(l.phone), '_blank');
    };
    const bEnroll = row.querySelector('[data-act="enroll"]');
    if(bEnroll) bEnroll.onclick = function(e){ e.stopPropagation(); markEnrolled(l.id); };
    const bUndo = row.querySelector('[data-act="undo"]');
    if(bUndo) bUndo.onclick = function(e){ e.stopPropagation(); undoEnrolled(l.id); };
    const bDel = row.querySelector('[data-act="del"]');
    if(bDel) bDel.onclick = function(e){ e.stopPropagation(); deleteBookingForever(l.id); };
    row.onclick = function(){ openBookingSheet(l._sec, l.id); };
    wrap.appendChild(row);
  });
}
function exportBookingsCsv(){
  const list = filteredBookings();
  if(!list.length){ toast('مفيش حجوزات للتصدير'); return; }
  const cur = settings.currency || 'جنيه';
  const head = ['الاسم','رقم الهاتف','الدورة','المبلغ (' + cur + ')','مسؤول التسجيل','تاريخ الحجز','اليوم','المحافظة','ملاحظة']
    .concat(bkTab === 'enrolled' ? ['تاريخ الالتحاق'] : []);
  const rows = list.map(function(l){
    const d = l.bookedAt ? new Date(l.bookedAt) : null;
    return [
      l.name||'', localPhone(l.phone), (sectionMap[l._sec]||{}).name||'',
      (l.bookingAmount != null ? l.bookingAmount : ''),
      l.bookedBy||'',
      d ? d.toLocaleDateString('ar-EG') : '',
      d ? d.toLocaleDateString('ar-EG',{weekday:'long'}) : '',
      l.gov||'', l.bookingNote||''
    ].concat(bkTab === 'enrolled'
      ? [l.enrolledAt ? new Date(l.enrolledAt).toLocaleDateString('ar-EG') : '']
      : []);
  });
  const total = list.reduce(function(sum,l){ return sum + (Number(l.bookingAmount)||0); }, 0);
  rows.push(['','','','','','','','','']);
  rows.push(['الإجمالي','','', total, '','','','','']);
  downloadText(bkTab === 'enrolled' ? 'كشف-الملتحقين.csv' : 'كشف-الحجوزات.csv', toCsv([head].concat(rows)), 'text/csv');
  toast('اتنزّل الملف ✅');
}

