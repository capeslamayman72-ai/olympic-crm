const LEADS_KEY = 'crm-leads-v1';
const ACCOUNTS_KEY = 'crm-accounts-v1';
const VOICE_PREFIX = 'voice-notes-';

const SECTIONS_KEY  = 'crm-sections-v1';
const SETTINGS_KEY  = 'crm-settings-v1';

const DEFAULT_SECTIONS = [
  {id:'fitness',   name:'المعد البدني',                     color:'#E3A21A'},
  {id:'football',  name:'دبلومة الكورة',                      color:'#E0563A'},
  {id:'sportmed',  name:'دبلومة الطب الرياضي',                color:'#2E9E6C'},
  {id:'cupping',   name:'الحجامة والتدليك',                    color:'#7C5CFC'},
  {id:'analysis',  name:'تحليل الأداء',                       color:'#2F8FE0'},
  {id:'youth',     name:'تدريب البراعم والناشئين',              color:'#8AA624'},
  {id:'anatomy',   name:'التشريح وعلم الحركة',                 color:'#C94F7B'},
  {id:'coach',     name:'المدرب الشخصي',                       color:'#5B6B7A'},
  {id:'nutrition', name:'التغذية',                             color:'#4A47A3'},
  {id:'rehab',     name:'التأهيل',                             color:'#1FA9A0'},
  {id:'hydro',     name:'العلاج المائي',                       color:'#9C4DCC'},
];
/* الأقسام قابلة للتعديل — المالك يقدر يضيف دورات جديدة */
let SECTIONS = DEFAULT_SECTIONS.slice();
let allSectionRecords = [];          /* شامل المحذوف عشان ما يرجعش بعد المزامنة */
let sectionMap = {};
function rebuildSectionMap(){ sectionMap = Object.fromEntries(SECTIONS.map(s=>[s.id,s])); }
rebuildSectionMap();

const SECTION_PALETTE = ['#E3A21A','#E0563A','#2E9E6C','#7C5CFC','#2F8FE0','#8AA624','#C94F7B','#5B6B7A','#4A47A3','#1FA9A0','#9C4DCC','#D64545','#189950','#14213D'];
const SECTION_EMOJIS  = ['🏋️','⚽','🩺','🌿','📊','🧒','🦴','👤','🥗','♿','🏊','🥊','🏃','🧘','🤸','🎽','🏅','📚'];

const GOVERNORATES = [
  'القاهرة','الجيزة','الإسكندرية','الدقهلية','البحر الأحمر','البحيرة','الفيوم','الغربية',
  'الإسماعيلية','المنوفية','المنيا','القليوبية','الوادي الجديد','السويس','أسوان','أسيوط',
  'بني سويف','بورسعيد','دمياط','الشرقية','جنوب سيناء','كفر الشيخ','مطروح','الأقصر',
  'قنا','شمال سيناء','سوهاج'
];

const STATUSES = [
  {key:'new',            label:'جديد',                color:'#8A93A6'},
  {key:'replied',        label:'رد',                  color:'#2E9E6C'},
  {key:'will_book',      label:'هيحجز',               color:'#2F8FE0'},
  {key:'booked',         label:'تم الحجز',            color:'#189950'},
  {key:'closed',         label:'مغلق',                color:'#5B6B7A'},
  {key:'wrong',          label:'رقم خطأ',             color:'#B23A3A'},
  {key:'no_answer',      label:'مبيجمعش',             color:'#C9822E'},
  {key:'no_reply',       label:'لم يتم الرد',          color:'#8A6D3B'},
  {key:'not_interested', label:'غير مهتم',            color:'#D64545'},
  {key:'call_later',     label:'إعادة اتصال لاحقاً',   color:'#E3A21A'},
  {key:'next_month',     label:'الشهر القادم',         color:'#6C4FB8'},
];
const statusMap = Object.fromEntries(STATUSES.map(s=>[s.key,s]));

const METHOD_LABELS = {
  call:    '📞 اتصال هاتفي',
  sms:     '✉️ رسالة SMS',
  wa:      '🟢 واتساب',
  visit:   '🤝 مقابلة شخصية',
  other:   '💬 وسيلة أخرى',
  created: '🆕 تسجيل متقدم جديد',
  status:  '🔄 تغيير الحالة'
};
/* الطرق اللي بتتحسب "تواصل فعلي" مع العميل */
const CONTACT_METHODS = ['call','sms','wa','visit','other'];
const MANUAL_METHODS = [
  {key:'call',  label:'📞 اتصال'},
  {key:'wa',    label:'🟢 واتساب'},
  {key:'sms',   label:'✉️ SMS'},
  {key:'visit', label:'🤝 مقابلة'},
  {key:'other', label:'💬 أخرى'},
];

const SECTION_ICONS = {
  fitness: '<svg viewBox="0 0 24 24" width="22" height="22"><rect x="4.3" y="8.3" width="3" height="7.4" rx="1" fill="#fff"/><rect x="16.7" y="8.3" width="3" height="7.4" rx="1" fill="#fff"/><rect x="7" y="11" width="10" height="2" rx="1" fill="#fff"/><rect x="2" y="10" width="2" height="4" rx="1" fill="#fff"/><rect x="20" y="10" width="2" height="4" rx="1" fill="#fff"/></svg>',
  football: '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="8.6" fill="none" stroke="#fff" stroke-width="1.8"/><path d="M12 7.2l3.1 2.2-1.2 3.6h-3.8l-1.2-3.6z" fill="#fff"/><path d="M12 7.2V4.4M15.1 9.4l2.9-1.7M13.9 13l1.7 3.1M10.1 13l-1.7 3.1M8.9 9.4 6 7.7" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/></svg>',
  sportmed: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M3.5 12.5h4l1.6-4.4 3 8 1.6-4.4H20.5" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cupping: '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="8" cy="9" r="3.3" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="16" cy="9" r="3.3" fill="none" stroke="#fff" stroke-width="1.8"/><path d="M5.8 15.5c1.6 2 4 3.2 6.2 3.2s4.6-1.2 6.2-3.2" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>',
  analysis: '<svg viewBox="0 0 24 24" width="22" height="22"><rect x="4" y="13.5" width="3.2" height="6.5" rx="0.8" fill="#fff"/><rect x="10.4" y="8.5" width="3.2" height="11.5" rx="0.8" fill="#fff"/><rect x="16.8" y="4.5" width="3.2" height="15.5" rx="0.8" fill="#fff"/></svg>',
  youth: '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="5.6" r="2.2" fill="#fff"/><path d="M12 7.8v4.6M12 12.4l-3.8 5.8M12 12.4l3.8 5.8M8.4 10.6l-2.9 1.9M15.6 10.6l2.9 1.9" stroke="#fff" stroke-width="1.9" stroke-linecap="round" fill="none"/></svg>',
  anatomy: '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="5.2" r="2.2" fill="none" stroke="#fff" stroke-width="1.6"/><path d="M12 7.4v9.6M8.2 10.2h7.6M9 20l3-3.8 3 3.8" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  coach: '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="11" cy="6" r="2.4" fill="#fff"/><path d="M5.5 19.5c0-3.3 2.5-5.7 5.5-5.7s5.5 2.4 5.5 5.7" stroke="#fff" stroke-width="1.9" fill="none" stroke-linecap="round"/><circle cx="18.3" cy="7.4" r="1.6" fill="none" stroke="#fff" stroke-width="1.4"/><path d="M16.9 7.4h-1.4" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>',
  nutrition: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 8.8c-3 0-5.3 2.5-5.3 5.9 0 3.1 2 6 3.9 6 .8 0 1-.4 1.4-.4s.6.4 1.4.4c1.9 0 3.9-2.9 3.9-6 0-3.4-2.3-5.9-5.3-5.9z" fill="#fff"/><path d="M12.4 8.8c0-1.5.9-2.6 2.1-3" stroke="#fff" stroke-width="1.4" stroke-linecap="round" fill="none"/></svg>',
  rehab: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M9 3.5v17M6.3 3.5h5.4M6.6 7.6h4.8" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/><circle cx="16.3" cy="15.5" r="2.9" fill="none" stroke="#fff" stroke-width="1.7"/></svg>',
  hydro: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 3.2c2.8 3.8 4.7 6.5 4.7 9.3a4.7 4.7 0 1 1-9.4 0c0-2.8 1.9-5.5 4.7-9.3z" fill="#fff"/><path d="M3 19c1.4.9 2.9.9 4.3 0s2.9-.9 4.3 0 2.9.9 4.3 0 2.9-.9 4.3 0" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round"/></svg>',
};

