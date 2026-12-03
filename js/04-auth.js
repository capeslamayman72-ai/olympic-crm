/* ================= المصادقة السحابية (Supabase Auth) =================
   البيانات محمية على مستوى قاعدة البيانات نفسها:
   • مفيش قراءة أو كتابة من غير تسجيل دخول حقيقي
   • محدش يقدر يعمل حساب إلا لو المالك بعتله دعوة
   • دخول أوفلاين ببصمة مشفّرة محفوظة على الجهاز
====================================================================== */
const SESSION_KEY = 'crm-session';
const OFFLINE_AUTH_KEY = 'crm-offline-auth';

async function sha256Hex(str){
  if(!(window.crypto && window.crypto.subtle)) return null;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function randomSalt(){
  const a = new Uint8Array(16);
  (window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(a) : a.forEach((_,i)=>a[i]=Math.floor(Math.random()*256));
  return [...a].map(b=>b.toString(16).padStart(2,'0')).join('');
}

const CloudAuth = {
  session: null,          /* {access_token, refresh_token, expires_at, user} */
  profile: null,          /* {id, username, role, email} */

  loadSession(){
    try{
      const raw = localStorage.getItem(SESSION_KEY);
      this.session = raw ? JSON.parse(raw) : null;
    }catch(e){ this.session = null; }
    if(this.session && this.session.access_token) Store.setAuthToken(this.session.access_token);
    return this.session;
  },
  saveSession(s){
    this.session = s;
    Store.setAuthToken(s ? s.access_token : null);
    try{
      if(s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    }catch(e){}
  },
  _shape(r){
    return {
      access_token: r.access_token,
      refresh_token: r.refresh_token,
      expires_at: Date.now() + ((r.expires_in || 3600) * 1000),
      user: r.user || null
    };
  },

  async signIn(email, password){
    const r = await Store.auth('token?grant_type=password', {email: email.trim().toLowerCase(), password});
    this.saveSession(this._shape(r));
    /* لو مقدرناش نجيب البروفايل يبقى الحساب موقوف أو مالوش صلاحية —
       بنرجّع null والواجهة بتوضّح السبب بدل ما نرمي خطأ غامض */
    try{ await this.fetchProfile(); }
    catch(e){ this.profile = null; }
    if(this.profile && this.profile.role !== 'disabled'){
      await this.cacheOffline(email, password);
    }
    return this.profile;
  },
  /* المالك بيعمل حساب لمسؤول التسجيل — من غير ما يخرج هو من حسابه،
     لأن التوكنات محفوظة عندنا مش في مكتبة خارجية */
  async createUser(email, password, username){
    const myToken = this.session ? this.session.access_token : null;
    Store.setAuthToken(null);                 /* التسجيل بيتم بمفتاح anon */
    try{
      const r = await Store.auth('signup', {
        email: email.trim().toLowerCase(),
        password,
        data: {username}
      });
      return r;
    }finally{
      Store.setAuthToken(myToken);            /* نرجّع جلسة المالك زي ما هي */
    }
  },
  /* بنجدد التوكن قبل ما يخلص بخمس دقايق.
     مهم لأن Postgres بيرجّع قايمة فاضية (مش خطأ) لو الجلسة انتهت،
     فلو استنينا الخطأ مش هييجي والمستخدم هيشوف البرنامج فاضي. */
  async ensureFresh(){
    if(!this.session || !this.session.access_token) return false;
    if(this.session.expires_at && this.session.expires_at - Date.now() > 5*60*1000) return true;
    return await this.refreshSession();
  },
  async refreshSession(){
    if(!this.session || !this.session.refresh_token) return false;
    const rt = this.session.refresh_token;
    Store.setAuthToken(null);
    try{
      const r = await Store.auth('token?grant_type=refresh_token', {refresh_token: rt});
      this.saveSession(this._shape(r));
      return true;
    }catch(e){
      Store.setAuthToken(this.session ? this.session.access_token : null);
      console.error('session refresh failed — جهاز تاني جدّد نفس الحساب', e.message);
      return false;
    }
  },
  /* لازم نجيب صف المستخدم الحالي بالتحديد.
     أي عضو في الفريق بيقدر يقرا كل الحسابات (عشان قوايم الفلاتر)،
     فلو جبنا أول صف من غير فلتر ممكن نرجّع حساب حد تاني وناخد صلاحياته. */
  /* رقم المستخدم من رد تسجيل الدخول، وإلا من داخل التوكن نفسه */
  myUserId(){
    if(this.session && this.session.user && this.session.user.id) return this.session.user.id;
    try{
      const p = JSON.parse(atob(this.session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
      return p.sub || null;
    }catch(e){ return null; }
  },
  async fetchProfile(){
    const uid = this.myUserId();
    if(!uid){ this.profile = null; return null; }
    const rows = await Store.rest(
      'profiles?select=id,username,role,email&id=eq.' + encodeURIComponent(uid) + '&limit=1');
    const row = (rows && rows[0]) || null;
    /* حماية إضافية: لو رجع صف مش بتاعنا نرفضه */
    if(row && row.id !== uid){
      console.error('profile mismatch — rejected');
      this.profile = null;
      return null;
    }
    this.profile = row;
    return this.profile;
  },
  async changeMyPassword(newPass){
    await Store.auth('user', {password: newPass}, 'PUT');
    return true;
  },
  async signOut(){
    try{ await Store.auth('logout', {}); }catch(e){}
    this.saveSession(null);
    this.profile = null;
    try{ localStorage.removeItem(OFFLINE_AUTH_KEY); }catch(e){}
  },

  /* ---- الدخول من غير نت ---- */
  async cacheOffline(email, password){
    if(!this.profile) return;
    const salt = randomSalt();
    const hash = await sha256Hex(salt + ':' + password);
    if(!hash) return;
    try{
      localStorage.setItem(OFFLINE_AUTH_KEY, JSON.stringify({
        email: email.trim().toLowerCase(),
        salt, hash,
        username: this.profile.username,
        role: this.profile.role,
        id: this.profile.id,
        at: Date.now()
      }));
    }catch(e){}
  },
  async offlineSignIn(email, password){
    let c = null;
    try{ c = JSON.parse(localStorage.getItem(OFFLINE_AUTH_KEY) || 'null'); }catch(e){}
    if(!c) return {ok:false, reason:'no-cache'};
    if(c.email !== email.trim().toLowerCase()) return {ok:false, reason:'no-cache'};
    const hash = await sha256Hex(c.salt + ':' + password);
    if(!hash || hash !== c.hash) return {ok:false, reason:'bad-password'};
    this.profile = {id: c.id, username: c.username, role: c.role, email: c.email};
    return {ok:true, profile: this.profile};
  }
};
/* لو التوكن خلص أثناء الاستخدام، نجدده تلقائياً */
Store.setTokenRefresher(()=> CloudAuth.refreshSession());

/* ================= AUTH ================= */
/* في وضع السحابة الدخول بالإيميل عبر Supabase Auth،
   وفي الوضع المحلي بالحسابات المخزنة على الجهاز */
function cloudAuthActive(){ return Store.hasCloudConfig(); }

/* رابط إنشاء حساب المالك بيظهر بس لما تفتح الصفحة بـ ?setup=1
   — أو بالضغط المطوّل على الشعار. عشان مسؤولي التسجيل ما يشوفوش كلام تجهيز
   ملهمش دعوة بيه. */
function setupModeOn(){
  try{ return new URLSearchParams(location.search).has('setup'); }catch(e){ return false; }
}
let revealSetup = false;

function renderAuthScreen(){
  const cloudy = cloudAuthActive();
  $('authUsername').type = cloudy ? 'email' : 'text';
  $('authUsername').placeholder = cloudy ? 'name@example.com' : 'username';
  $('authUserLabel').textContent = cloudy ? 'البريد الإلكتروني' : 'اسم المستخدم';
  $('authOwnerLink').style.display = (cloudy && (setupModeOn() || revealSetup)) ? 'block' : 'none';
  $('authNameWrap').style.display = 'none';
  $('authHint').style.display = cloudy ? 'block' : 'none';

  if(cloudy){
    authMode = 'cloud-login';
    $('authSub').textContent = 'نظام متابعة المتقدمين للدورات التدريبية';
    $('authConfirmWrap').style.display = 'none';
    $('authBtn').textContent = 'دخول';
  }else if(!accounts.owner){
    authMode = 'setup';
    $('authSub').textContent = 'أول مرة تفتح فيها النظام — اعمل حساب المالك بتاعك (اسم مستخدم وكلمة مرور تختارهم انت). من حساب المالك ده تقدر تنشئ حسابات فريق المبيعات.';
    $('authConfirmWrap').style.display = 'block';
    $('authBtn').textContent = 'إنشاء حساب المالك';
  }else{
    authMode = 'login';
    $('authSub').textContent = 'نظام متابعة المتقدمين — سجّل دخولك بحسابك';
    $('authConfirmWrap').style.display = 'none';
    $('authBtn').textContent = 'دخول';
  }
  $('authUsername').value = '';
  $('authPassword').value = '';
  $('authPasswordConfirm').value = '';
  $('authDisplayName').value = '';
  $('authError').style.display = 'none';
}
/* وضع «إنشاء حساب المالك» على سيرفر جديد — بيشتغل مرة واحدة بس */
function switchToOwnerSetup(){
  authMode = 'cloud-setup';
  $('authSub').textContent = 'إنشاء حساب المالك على السيرفر. لازم تكون ضفت إيميلك في جدول الدعوات من لوحة Supabase قبل كده.';
  $('authNameWrap').style.display = 'block';
  $('authConfirmWrap').style.display = 'block';
  $('authBtn').textContent = 'إنشاء حساب المالك';
  $('authOwnerLink').style.display = 'none';
  $('authError').style.display = 'none';
}
function showAuthError(msg){ const el = $('authError'); el.textContent = msg; el.style.display = 'block'; }
function setAuthBusy(on, txt){
  $('authBtn').disabled = on;
  $('authBtn').style.opacity = on ? '0.6' : '1';
  if(on) $('authBtn').textContent = txt || 'لحظة...';
}

async function handleAuthSubmit(){
  const idInput = $('authUsername').value.trim();
  const password = $('authPassword').value;
  if(!idInput || !password){ showAuthError('من فضلك اكمل البيانات'); return; }
  $('authError').style.display = 'none';

  /* ---------- وضع السحابة ---------- */
  if(authMode === 'cloud-setup'){
    const name = $('authDisplayName').value.trim();
    const confirm2 = $('authPasswordConfirm').value;
    if(!name){ showAuthError('اكتب الاسم اللي هيظهر في التقارير'); return; }
    if(password.length < 8){ showAuthError('كلمة المرور لازم تكون 8 حروف/أرقام على الأقل'); return; }
    if(password !== confirm2){ showAuthError('تأكيد كلمة المرور مش مطابق'); return; }
    setAuthBusy(true, 'جاري الإنشاء...');
    try{
      await CloudAuth.createUser(idInput, password, name);
      const prof = await CloudAuth.signIn(idInput, password);
      if(!prof){ showAuthError('الحساب اتعمل بس مفيش صلاحيات. راجع كود SQL في الدليل.'); return; }
      await afterLogin({username: prof.username, role: prof.role, email: prof.email});
    }catch(e){
      showAuthError(translateAuthError(e));
    }finally{ setAuthBusy(false); renderAuthBtnLabel(); }
    return;
  }
  if(authMode === 'cloud-login'){
    setAuthBusy(true, 'جاري الدخول...');
    try{
      const prof = await CloudAuth.signIn(idInput, password);
      if(!prof){
        showAuthError('الحساب موجود لكن مالوش صلاحية على البيانات. كلّم المالك.');
        return;
      }
      if(prof.role !== 'owner' && prof.role !== 'sales'){
        await CloudAuth.signOut();
        showAuthError(prof.role === 'removed'
          ? 'الحساب ده اتحذف. كلّم المالك.'
          : 'الحساب ده متوقف. كلّم المالك.');
        return;
      }
      await afterLogin({username: prof.username, role: prof.role, email: prof.email});
    }catch(e){
      /* مفيش نت؟ نجرب البصمة المحفوظة على الجهاز */
      if(isNetworkError(e)){
        const off = await CloudAuth.offlineSignIn(idInput, password);
        if(off.ok){
          toast('دخلت بدون نت — التعديلات هترفع لما النت يرجع');
          await afterLogin({username: off.profile.username, role: off.profile.role, email: off.profile.email});
          return;
        }
        showAuthError(off.reason === 'no-cache'
          ? 'مفيش نت، ولسه ماسجلتش دخول من الجهاز ده قبل كده. لازم أول دخول يكون والنت شغال.'
          : 'كلمة المرور غلط');
        return;
      }
      showAuthError(translateAuthError(e));
    }finally{ setAuthBusy(false); renderAuthBtnLabel(); }
    return;
  }

  /* ---------- الوضع المحلي (من غير سيرفر) ---------- */
  if(authMode === 'setup'){
    const confirm2 = $('authPasswordConfirm').value;
    if(password.length < 4){ showAuthError('كلمة المرور لازم تكون 4 حروف/أرقام على الأقل'); return; }
    if(password !== confirm2){ showAuthError('تأكيد كلمة المرور مش مطابق'); return; }
    accounts.owner = {username: idInput, password};
    await saveAccounts();
    await afterLogin({username: idInput, role:'owner'});
    return;
  }
  if(accounts.owner && accounts.owner.username === idInput && accounts.owner.password === password){
    await afterLogin({username: idInput, role:'owner'}); return;
  }
  const agent = (accounts.sales||[]).find(a=>a.username===idInput && a.password===password);
  if(agent){ await afterLogin({username: idInput, role:'sales'}); return; }
  showAuthError('اسم المستخدم أو كلمة المرور غلط');
}
function renderAuthBtnLabel(){
  $('authBtn').textContent = (authMode === 'cloud-setup' || authMode === 'setup') ? 'إنشاء حساب المالك' : 'دخول';
}
function isNetworkError(e){
  return e instanceof TypeError || /Failed to fetch|NetworkError|load failed/i.test(e.message || '');
}
function translateAuthError(e){
  const m = (e && e.message) || '';
  if(/Invalid login credentials/i.test(m)) return 'البريد أو كلمة المرور غلط';
  if(/Email not confirmed/i.test(m))       return 'الحساب محتاج تأكيد بالإيميل. من لوحة Supabase اقفل خيار Confirm email.';
  if(/already registered|already been registered/i.test(m)) return 'البريد ده مسجل بالفعل';
  if(/التسجيل مسموح/.test(m))              return 'البريد ده مش مدعو. المالك لازم يضيفه الأول.';
  if(/Password should be/i.test(m))        return 'كلمة المرور ضعيفة — خليها 8 حروف/أرقام على الأقل';
  if(/rate limit|too many/i.test(m))       return 'محاولات كتير في وقت قصير. استنى شوية وجرّب تاني.';
  return 'حصل خطأ: ' + m;
}

async function afterLogin(user){
  currentUser = user;
  $('loginView').style.display = 'none';
  $('appTopbar').style.display = 'block';
  $('userBarText').textContent = (user.role==='owner' ? '👑 المالك' : '👤 مسؤول التسجيل') + ' — ' + user.username;
  $('ownerPanelBtn').style.display = user.role==='owner' ? 'inline-flex' : 'none';
  $('myPassBtn').style.display = cloudAuthActive() ? 'inline-flex' : 'none';
  $('soundBtn').textContent = soundOn ? '🔊' : '🔇';
  /* أسماء الفريق بتيجي من جدول الحسابات عشان الفلاتر والتقارير */
  if(cloudAuthActive() && Store.mode === 'cloud'){
    try{ cloudProfiles = await Store.rest('profiles?select=id,username,role,email') || []; }
    catch(e){ cloudProfiles = []; }
  }
  await loadSections();
  await loadSettings();
  await loadExtras();
  data = await loadData();
  navStack = [{view:'homeView'}];
  applyView();
  startAutoRefresh();
  startPresence();
}
async function logout(){
  stopAutoRefresh();
  stopChatPolling();
  stopPresence();
  if(cloudAuthActive()){
    if(!confirm('هيتم تسجيل الخروج ومسح بيانات الدخول من الجهاز ده.\nهتحتاج نت عشان تدخل تاني. تكمّل؟')) {
      startAutoRefresh(); return;
    }
    await CloudAuth.signOut();
  }
  chatMessages = []; chatLastAt = null; chatUnread = 0; chatAttach = null;
  currentUser = null; currentSection = null; navStack = [];
  ['appTopbar','homeView','sectionView','statsView','activityView','exportView','importView','ownerView','pointsView','chatView','fabBtn']
    .forEach(id => $(id).style.display = 'none');
  $('loginView').style.display = 'flex';
  renderAuthScreen();
}
function isOwner(){ return currentUser && currentUser.role === 'owner'; }

