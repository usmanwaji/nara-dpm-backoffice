/**
 * ============================================================
 *  ระบบบริหารยานพาหนะ และ ยืม-คืนอุปกรณ์ราชการ
 *  สำนักงานป้องกันและบรรเทาสาธารณภัยจังหวัดนราธิวาส (ปภ.นราธิวาส)
 *  Google Apps Script + Google Sheet
 *
 *  ติดตั้ง: วางไฟล์นี้ใน Code.gs และ index.html แล้วรันฟังก์ชัน setupSystem
 *  หนึ่งครั้ง จากนั้น Deploy เป็น Web app (ดู README)
 *
 *  ความปลอดภัย:
 *  - ไม่มีรหัสลับใด ๆ ฝังในโค้ด  LINE Token / Group ID เก็บใน Script Properties
 *    ตั้งค่าได้จากหน้า "ตั้งค่าระบบ" (Admin)
 *  - รหัสผ่านเก็บแบบ hash (SHA-256 + salt) ไม่เก็บตัวจริง
 *  - ทุกคำสั่งตรวจสิทธิ์ฝั่งเซิร์ฟเวอร์จาก session token
 * ============================================================
 */

const APP_VERSION = '1.0.0';
const TZ = 'Asia/Bangkok';
const SESSION_HOURS = 6;

// ---------- โครงสร้างตาราง (ชีต) ----------
// n: ชื่อคอลัมน์ที่เป็นตัวเลข (เก็บเป็น number) คอลัมน์อื่นเก็บเป็นข้อความ
// create/edit/del: บทบาทที่ทำได้ (admin, manager, user)
const ALL = ['admin', 'manager', 'user'];
const MGR = ['admin', 'manager'];
const ADM = ['admin'];

const TABLES = {
  vehicles: { sheet: 'รถทั้งหมด', prefix: 'VH', read: ALL, create: ADM, edit: ADM, del: ADM,
    cols: ['รหัส', 'ทะเบียน', 'ยี่ห้อ', 'รุ่น', 'สี', 'ประเภท', 'ปีที่จดทะเบียน(พ.ศ.)', 'เลขไมล์ปัจจุบัน', 'สถานะ', 'หน่วยงาน', 'หมายเหตุ', 'วันที่บันทึก'],
    n: ['ปีที่จดทะเบียน(พ.ศ.)', 'เลขไมล์ปัจจุบัน'] },
  usage: { sheet: 'การใช้รถ', prefix: 'US', read: ALL, create: ALL, edit: MGR, del: ADM,
    cols: ['รหัส', 'ทะเบียน', 'วันที่ออก', 'เวลาออก', 'สถานที่ไป', 'วัตถุประสงค์', 'ไมล์ออก', 'วันที่กลับ', 'เวลากลับ', 'ไมล์กลับ', 'ระยะทาง(กม.)', 'ผู้ขอใช้', 'พนักงานขับรถ', 'จำนวนผู้โดยสาร', 'สถานะ', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'],
    n: ['ไมล์ออก', 'ไมล์กลับ', 'ระยะทาง(กม.)', 'จำนวนผู้โดยสาร'] },
  booking: { sheet: 'จองรถล่วงหน้า', prefix: 'BK', read: ALL, create: ALL, edit: MGR, del: ADM,
    cols: ['รหัส', 'ผู้ขอจอง', 'หน่วยงาน', 'ทะเบียน', 'วันที่ใช้', 'เวลาเริ่ม', 'เวลาสิ้นสุด', 'สถานที่ไป', 'วัตถุประสงค์', 'จำนวนผู้โดยสาร', 'พนักงานขับรถ', 'สถานะ', 'ผู้อนุมัติ', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'],
    n: ['จำนวนผู้โดยสาร'] },
  maintenance: { sheet: 'บำรุงรักษา', prefix: 'MT', read: ALL, create: MGR, edit: MGR, del: ADM,
    cols: ['รหัส', 'ทะเบียน', 'วันที่', 'เลขใบเสร็จ', 'ประเภท', 'รายการ', 'ร้าน/อู่', 'จำนวนเงิน', 'ผู้ดำเนินการ', 'ไมล์ขณะซ่อม', 'ครั้งถัดไป(ไมล์)', 'สถานะ', 'หมายเหตุ', 'วันที่บันทึก'],
    n: ['จำนวนเงิน', 'ไมล์ขณะซ่อม', 'ครั้งถัดไป(ไมล์)'] },
  fuel: { sheet: 'น้ำมัน', prefix: 'FL', read: MGR, create: ADM, edit: ADM, del: ADM,
    cols: ['รหัส', 'ทะเบียน', 'วันที่', 'ชนิดน้ำมัน', 'จำนวนลิตร', 'ราคา/ลิตร', 'จำนวนเงิน', 'ปั๊ม', 'ไมล์ขณะเติม', 'ผู้บันทึก', 'เลขใบเสร็จ', 'หมายเหตุ', 'วันที่บันทึก'],
    n: ['จำนวนลิตร', 'ราคา/ลิตร', 'จำนวนเงิน', 'ไมล์ขณะเติม'] },
  fuelQuota: { sheet: 'โควต้าน้ำมัน', prefix: 'FQ', read: MGR, create: ADM, edit: ADM, del: ADM,
    cols: ['รหัส', 'ทะเบียน', 'เดือน', 'ปี(พ.ศ.)', 'โควต้า(ลิตร)', 'งบประมาณ(บาท)', 'หมายเหตุ'],
    n: ['เดือน', 'ปี(พ.ศ.)', 'โควต้า(ลิตร)', 'งบประมาณ(บาท)'] },
  inspection: { sheet: 'ตรวจสภาพรถ', prefix: 'IN', read: ALL, create: ALL, edit: MGR, del: ADM,
    cols: ['รหัส', 'ทะเบียน', 'วันที่ตรวจ', 'ผู้ตรวจ', 'น้ำมันเครื่อง', 'น้ำหล่อเย็น', 'ผ้าเบรค', 'ยาง', 'ไฟส่องสว่าง', 'แอร์', 'ระบบเบรค', 'แบตเตอรี่', 'ผลตรวจ', 'หมายเหตุ', 'วันที่บันทึก'],
    n: [] },
  equipment: { sheet: 'อุปกรณ์', prefix: 'EQ', read: ALL, create: ADM, edit: ADM, del: ADM,
    cols: ['รหัส', 'รหัสครุภัณฑ์', 'ชื่ออุปกรณ์', 'หมวดหมู่', 'ยี่ห้อ', 'รุ่น', 'Serial', 'จำนวน', 'หน่วยนับ', 'สถานะ', 'ที่เก็บ', 'มูลค่า', 'วันที่จัดซื้อ', 'หมายเหตุ', 'วันที่บันทึก'],
    n: ['จำนวน', 'มูลค่า'] },
  categories: { sheet: 'หมวดอุปกรณ์', prefix: 'CT', read: ALL, create: ADM, edit: ADM, del: ADM,
    cols: ['รหัส', 'ชื่อหมวด', 'คำอธิบาย'], n: [] },
  borrowing: { sheet: 'ยืม-คืน', prefix: 'BR', read: ALL, create: ALL, edit: MGR, del: ADM,
    cols: ['รหัส', 'รหัสอุปกรณ์', 'ชื่ออุปกรณ์', 'จำนวน', 'ผู้ขอยืม', 'หน่วยงาน', 'เบอร์ติดต่อ', 'วัตถุประสงค์', 'วันที่ขอยืม', 'วันที่ต้องการรับ', 'วันที่ครบกำหนด', 'วันที่คืนจริง', 'ผู้รับเรื่อง', 'สถานะ', 'หมายเหตุ', 'ผู้บันทึก', 'วันที่บันทึก'],
    n: ['จำนวน'] },
  drivers: { sheet: 'พนักงานขับรถ', prefix: 'DR', read: ALL, create: ADM, edit: ADM, del: ADM,
    cols: ['รหัส', 'ชื่อ-นามสกุล', 'เลขใบขับขี่', 'ประเภทใบขับขี่', 'วันหมดอายุ', 'เบอร์ติดต่อ', 'หน่วยงาน', 'สถานะ', 'หมายเหตุ', 'วันที่บันทึก'],
    n: [] },
  users: { sheet: 'ผู้ใช้งาน', prefix: 'UR', read: ADM, create: ADM, edit: ADM, del: ADM,
    cols: ['รหัส', 'ชื่อผู้ใช้', 'ชื่อ-นามสกุล', 'ตำแหน่ง', 'หน่วยงาน', 'เบอร์ติดต่อ', 'อีเมล', 'รหัสผ่าน', 'บทบาท', 'สถานะ', 'เข้าระบบล่าสุด', 'วันที่บันทึก'],
    n: [] },
  departments: { sheet: 'หน่วยงาน', prefix: 'DP', read: ALL, create: ADM, edit: ADM, del: ADM,
    cols: ['รหัส', 'ชื่อหน่วยงาน', 'หัวหน้า', 'เบอร์โทร', 'จำนวนเจ้าหน้าที่'],
    n: ['จำนวนเจ้าหน้าที่'] },
  notifications: { sheet: 'ประวัติแจ้งเตือน', prefix: 'NT', read: MGR, create: [], edit: [], del: ADM,
    cols: ['รหัส', 'วันเวลา', 'ประเภท', 'หัวข้อ', 'ข้อความ', 'ช่องทาง', 'สถานะการส่ง', 'หมายเหตุ'], n: [] },
  audit: { sheet: 'ประวัติระบบ', prefix: 'LOG', read: ADM, create: [], edit: [], del: [],
    cols: ['รหัส', 'วันเวลา', 'ผู้ใช้', 'บทบาท', 'การดำเนินการ', 'รายละเอียด'], n: [] },
  settings: { sheet: 'ตั้งค่าระบบ', prefix: 'ST', read: ALL, create: [], edit: [], del: [],
    cols: ['Key', 'Value', 'คำอธิบาย'], n: [] }
};

const BORROW_FLOW = ['รอรับเรื่อง', 'รับเรื่องแล้ว', 'อยู่ระหว่างยืม', 'ครบกำหนดคืน', 'ระหว่างคืน', 'คืนเสร็จสิ้น', 'ยกเลิก'];
const INSPECT_ITEMS = ['น้ำมันเครื่อง', 'น้ำหล่อเย็น', 'ผ้าเบรค', 'ยาง', 'ไฟส่องสว่าง', 'แอร์', 'ระบบเบรค', 'แบตเตอรี่'];

const DEFAULT_SETTINGS = [
  ['SYSTEM_NAME', 'ระบบบริหารยานพาหนะและยืม-คืนอุปกรณ์', 'ชื่อระบบ (แสดงบนหัวเว็บ)'],
  ['ORG_NAME', 'สำนักงานป้องกันและบรรเทาสาธารณภัยจังหวัดนราธิวาส', 'ชื่อหน่วยงาน'],
  ['ORG_SHORT', 'ปภ.นราธิวาส', 'ชื่อย่อหน่วยงาน'],
  ['LINE_NOTIFY_ON', 'true', 'เปิด/ปิดแจ้งเตือน LINE (true/false)'],
  ['BORROW_DAYS_DEFAULT', '7', 'จำนวนวันยืมเริ่มต้น'],
  ['FUEL_QUOTA_DEFAULT', '200', 'โควต้าน้ำมันเริ่มต้น (ลิตร/คัน/เดือน)'],
  ['FUEL_ALERT_PERCENT', '80', 'แจ้งเตือนเมื่อใช้น้ำมันเกิน % ของโควต้า'],
  ['LICENSE_ALERT_DAYS', '30', 'แจ้งเตือนใบขับขี่ใกล้หมดอายุล่วงหน้า (วัน)']
];

// ============== ENTRY ==============
function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle(getSetting_('SYSTEM_NAME') || 'ระบบบริหารยานพาหนะ')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

// ============== SPREADSHEET HELPERS ==============
function ss_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SS_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { /* fall through */ }
  }
  let ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { /* standalone */ }
  if (!ss) ss = SpreadsheetApp.create('ฐานข้อมูล ระบบยานพาหนะ ปภ.นราธิวาส');
  props.setProperty('SS_ID', ss.getId());
  return ss;
}

function sheet_(key) {
  const t = TABLES[key];
  if (!t) throw new Error('ไม่รู้จักตาราง ' + key);
  const s = ss_().getSheetByName(t.sheet);
  if (!s) throw new Error('ไม่พบชีต "' + t.sheet + '" กรุณารัน setupSystem ก่อน');
  return s;
}

function fmt_(d, p) { return Utilities.formatDate(d, TZ, p); }
function now_() { return fmt_(new Date(), 'yyyy-MM-dd HH:mm:ss'); }
function today_() { return fmt_(new Date(), 'yyyy-MM-dd'); }

function cell_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    if (v.getFullYear() < 1901) return fmt_(v, 'HH:mm');
    const t = fmt_(v, 'HH:mm:ss');
    return t === '00:00:00' ? fmt_(v, 'yyyy-MM-dd') : fmt_(v, 'yyyy-MM-dd HH:mm:ss');
  }
  return v;
}

function rows_(key) {
  const s = sheet_(key);
  const lr = s.getLastRow(), lc = s.getLastColumn();
  if (lr < 2) return [];
  const vals = s.getRange(1, 1, lr, lc).getValues();
  const head = vals[0].map(String);
  const out = [];
  for (let r = 1; r < vals.length; r++) {
    const o = {};
    let empty = true;
    head.forEach((h, i) => { o[h] = cell_(vals[r][i]); if (o[h] !== '') empty = false; });
    if (!empty) { o._row = r + 1; out.push(o); }
  }
  return out;
}

function writeRow_(key, rowNum, rec) {
  const t = TABLES[key];
  const s = sheet_(key);
  const head = s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String);
  const vals = head.map(h => {
    let v = rec[h];
    if (v === undefined || v === null) v = '';
    if (t.n.indexOf(h) >= 0) return v === '' ? '' : (Number(v) || 0);
    return String(v);
  });
  const fmts = head.map(h => t.n.indexOf(h) >= 0 ? 'General' : '@');
  if (!rowNum) rowNum = s.getLastRow() + 1;
  const rg = s.getRange(rowNum, 1, 1, head.length);
  rg.setNumberFormats([fmts]);
  rg.setValues([vals]);
  return rowNum;
}

function findById_(key, id) {
  const idCol = key === 'settings' ? 'Key' : 'รหัส';
  return rows_(key).find(r => String(r[idCol]) === String(id)) || null;
}

function newId_(prefix) {
  return prefix + fmt_(new Date(), 'yyMMddHHmmss') + Math.floor(Math.random() * 90 + 10);
}

function getSetting_(k) {
  try {
    const r = rows_('settings').find(x => x.Key === k);
    return r ? String(r.Value) : '';
  } catch (e) { return ''; }
}

function settingsMap_() {
  const m = {};
  try { rows_('settings').forEach(r => { m[r.Key] = String(r.Value); }); } catch (e) { /* ignore */ }
  return m;
}

// ============== SECURITY ==============
function hash_(pw, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + pw, Utilities.Charset.UTF_8);
  return bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function makePassword_(pw) {
  const salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  return 'sha256$' + salt + '$' + hash_(pw, salt);
}

function checkPassword_(pw, stored) {
  stored = String(stored || '');
  const p = stored.split('$');
  if (p.length !== 3 || p[0] !== 'sha256') return false;
  return hash_(String(pw), p[1]) === p[2];
}

function randomPassword_() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

function session_(token) {
  if (!token) throw new Error('SESSION_EXPIRED');
  const raw = CacheService.getScriptCache().get('S_' + token);
  if (!raw) throw new Error('SESSION_EXPIRED');
  CacheService.getScriptCache().put('S_' + token, raw, SESSION_HOURS * 3600); // ต่ออายุ
  return JSON.parse(raw);
}

function can_(user, key, op) {
  const t = TABLES[key];
  return !!t && (t[op] || []).indexOf(user.role) >= 0;
}

function need_(user, key, op) {
  if (!can_(user, key, op)) throw new Error('คุณไม่มีสิทธิ์ทำรายการนี้');
}

function needRole_(user, roles) {
  if (roles.indexOf(user.role) < 0) throw new Error('คุณไม่มีสิทธิ์ทำรายการนี้');
}

function audit_(user, action, detail) {
  try {
    writeRow_('audit', null, {
      'รหัส': newId_('LOG'), 'วันเวลา': now_(),
      'ผู้ใช้': user ? user.name : 'system', 'บทบาท': user ? user.role : '-',
      'การดำเนินการ': action, 'รายละเอียด': String(detail || '').slice(0, 500)
    });
  } catch (e) { Logger.log('audit error ' + e); }
}

function publicUser_(u) {
  return { id: u['รหัส'], username: u['ชื่อผู้ใช้'], name: u['ชื่อ-นามสกุล'], role: u['บทบาท'],
    dept: u['หน่วยงาน'], phone: u['เบอร์ติดต่อ'], position: u['ตำแหน่ง'] };
}

// ============== AUTH (เรียกจากหน้าเว็บ) ==============
function login(username, password) {
  try {
    username = String(username || '').trim();
    const cache = CacheService.getScriptCache();
    const failKey = 'F_' + username.toLowerCase();
    const fails = Number(cache.get(failKey) || 0);
    if (fails >= 5) return { ok: false, msg: 'ใส่รหัสผิดหลายครั้ง กรุณารอ 10 นาทีแล้วลองใหม่' };

    const u = rows_('users').find(x =>
      (String(x['ชื่อผู้ใช้']).toLowerCase() === username.toLowerCase() ||
       (x['อีเมล'] && String(x['อีเมล']).toLowerCase() === username.toLowerCase())));
    if (!u || !checkPassword_(password, u['รหัสผ่าน'])) {
      cache.put(failKey, String(fails + 1), 600);
      audit_({ name: username || '-', role: '-' }, 'เข้าสู่ระบบไม่สำเร็จ', '');
      return { ok: false, msg: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' };
    }
    if (u['สถานะ'] !== 'ใช้งาน') return { ok: false, msg: 'บัญชีนี้ถูกปิดการใช้งาน ติดต่อผู้ดูแลระบบ' };
    cache.remove(failKey);
    const user = publicUser_(u);
    const token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
    cache.put('S_' + token, JSON.stringify(user), SESSION_HOURS * 3600);
    u['เข้าระบบล่าสุด'] = now_();
    writeRow_('users', u._row, u);
    audit_(user, 'เข้าสู่ระบบ', '');
    return { ok: true, token: token, user: user };
  } catch (e) {
    return { ok: false, msg: e.message };
  }
}

/** จุดเรียก API เดียวของหน้าเว็บ ตรวจ session และสิทธิ์ทุกครั้ง */
function api(token, action, p) {
  p = p || {};
  try {
    const user = session_(token);
    const fn = ACTIONS[action];
    if (!fn) throw new Error('ไม่รู้จักคำสั่ง ' + action);
    if (action === 'init' || action === 'logout') return { ok: true, data: fn(user, p, token) };
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try { return { ok: true, data: fn(user, p, token) }; } finally { lock.releaseLock(); }
  } catch (e) {
    return { ok: false, msg: e.message, expired: e.message === 'SESSION_EXPIRED' };
  }
}

const ACTIONS = {
  init: function (user) {
    const data = {};
    Object.keys(TABLES).forEach(k => {
      if (k === 'users') return;
      if (can_(user, k, 'read')) { try { data[k] = rows_(k); } catch (e) { data[k] = []; } }
    });
    if (user.role === 'admin') {
      data.users = rows_('users').map(u => { const c = Object.assign({}, u); c['รหัสผ่าน'] = ''; return c; });
    }
    // รายชื่อผู้ใช้แบบย่อสำหรับ dropdown (ไม่มีข้อมูลลับ)
    data.people = rows_('users').filter(u => u['สถานะ'] === 'ใช้งาน')
      .map(u => ({ name: u['ชื่อ-นามสกุล'], dept: u['หน่วยงาน'], role: u['บทบาท'] }));
    data.settings = (data.settings || []).filter(r => r.Key.indexOf('LINE_TOKEN') < 0);
    return { tables: data, user: user, flow: BORROW_FLOW, inspect: INSPECT_ITEMS, version: APP_VERSION,
      lineReady: !!PropertiesService.getScriptProperties().getProperty('LINE_TOKEN') };
  },

  logout: function (user, p, token) {
    CacheService.getScriptCache().remove('S_' + token);
    audit_(user, 'ออกจากระบบ', '');
    return true;
  },

  save: function (user, p) {
    const key = p.table, t = TABLES[key];
    if (!t) throw new Error('ไม่รู้จักตาราง');
    const rec = Object.assign({}, p.rec || {});
    delete rec._row;
    let old = rec['รหัส'] ? findById_(key, rec['รหัส']) : null;
    if (old) need_(user, key, 'edit'); else need_(user, key, 'create');

    // ค่าที่เซิร์ฟเวอร์กำหนดเอง
    if (!old) rec['รหัส'] = newId_(t.prefix);
    if (t.cols.indexOf('วันที่บันทึก') >= 0) rec['วันที่บันทึก'] = now_();
    if (t.cols.indexOf('ผู้บันทึก') >= 0 && !old) rec['ผู้บันทึก'] = user.name;
    HOOKS.before[key] && HOOKS.before[key](rec, old, user);

    const merged = Object.assign({}, old || {}, rec);
    writeRow_(key, old ? old._row : null, merged);
    audit_(user, (old ? 'แก้ไข ' : 'เพิ่ม ') + t.sheet, merged['รหัส'] + ' ' + summary_(key, merged));
    HOOKS.after[key] && HOOKS.after[key](merged, old, user);
    return { id: merged['รหัส'] };
  },

  remove: function (user, p) {
    const key = p.table;
    need_(user, key, 'del');
    const old = findById_(key, p.id);
    if (!old) throw new Error('ไม่พบรายการ');
    if (key === 'users' && old['รหัส'] === user.id) throw new Error('ลบบัญชีของตัวเองไม่ได้');
    sheet_(key).deleteRow(old._row);
    audit_(user, 'ลบ ' + TABLES[key].sheet, old['รหัส'] + ' ' + summary_(key, old));
    return true;
  },

  /** คืนรถ: บันทึกไมล์กลับ คำนวณระยะทาง อัปเดตเลขไมล์รถ */
  returnVehicle: function (user, p) {
    const u = findById_('usage', p.id);
    if (!u) throw new Error('ไม่พบรายการ');
    if (user.role === 'user' && u['ผู้บันทึก'] !== user.name && u['ผู้ขอใช้'] !== user.name)
      throw new Error('บันทึกคืนรถได้เฉพาะรายการของตัวเอง');
    const mile = Number(p.mile) || 0;
    if (mile < (Number(u['ไมล์ออก']) || 0)) throw new Error('ไมล์กลับต้องไม่น้อยกว่าไมล์ออก');
    u['วันที่กลับ'] = p.date || today_();
    u['เวลากลับ'] = p.time || fmt_(new Date(), 'HH:mm');
    u['ไมล์กลับ'] = mile;
    u['ระยะทาง(กม.)'] = mile - (Number(u['ไมล์ออก']) || 0);
    u['สถานะ'] = 'เสร็จสิ้น';
    if (p.note) u['หมายเหตุ'] = p.note;
    writeRow_('usage', u._row, u);
    setVehicle_(u['ทะเบียน'], { 'สถานะ': 'พร้อมใช้งาน', 'เลขไมล์ปัจจุบัน': mile });
    audit_(user, 'คืนรถ', u['ทะเบียน'] + ' ระยะ ' + u['ระยะทาง(กม.)'] + ' กม.');
    sendLine_('คืนรถ ' + u['ทะเบียน'], flexUsage_(u, true), 'การใช้รถ');
    return true;
  },

  borrowStatus: function (user, p) {
    const b = findById_('borrowing', p.id);
    if (!b) throw new Error('ไม่พบรายการ');
    const st = String(p.status);
    if (BORROW_FLOW.indexOf(st) < 0) throw new Error('สถานะไม่ถูกต้อง');
    const own = b['ผู้บันทึก'] === user.name || b['ผู้ขอยืม'] === user.name;
    const userCancel = st === 'ยกเลิก' && own && b['สถานะ'] === 'รอรับเรื่อง';
    if (!userCancel) needRole_(user, MGR);
    b['สถานะ'] = st;
    if (st === 'รับเรื่องแล้ว' || !b['ผู้รับเรื่อง']) b['ผู้รับเรื่อง'] = b['ผู้รับเรื่อง'] || user.name;
    if (st === 'คืนเสร็จสิ้น') b['วันที่คืนจริง'] = today_();
    if (p.note) b['หมายเหตุ'] = p.note;
    writeRow_('borrowing', b._row, b);
    if (st === 'อยู่ระหว่างยืม') setEquipment_(b['รหัสอุปกรณ์'], 'ถูกยืม');
    if (st === 'คืนเสร็จสิ้น' || st === 'ยกเลิก') setEquipment_(b['รหัสอุปกรณ์'], 'พร้อมใช้งาน', st === 'ยกเลิก');
    audit_(user, 'เปลี่ยนสถานะยืม-คืน', b['รหัส'] + ' → ' + st);
    sendLine_(st + ': ' + b['ชื่ออุปกรณ์'], flexBorrow_(b, st), 'ยืม-คืน');
    return true;
  },

  bookingStatus: function (user, p) {
    needRole_(user, MGR);
    const b = findById_('booking', p.id);
    if (!b) throw new Error('ไม่พบรายการ');
    if (['อนุมัติแล้ว', 'ไม่อนุมัติ', 'ยกเลิก', 'รออนุมัติ'].indexOf(p.status) < 0) throw new Error('สถานะไม่ถูกต้อง');
    b['สถานะ'] = p.status;
    b['ผู้อนุมัติ'] = user.name;
    if (p.note) b['หมายเหตุ'] = p.note;
    writeRow_('booking', b._row, b);
    audit_(user, 'พิจารณาการจองรถ', b['รหัส'] + ' → ' + p.status);
    sendLine_('จองรถ ' + p.status + ' ' + b['ทะเบียน'], flexBooking_(b), 'จองรถ');
    return true;
  },

  changePassword: function (user, p) {
    if (String(p.newPw || '').length < 8) throw new Error('รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร');
    const u = findById_('users', user.id);
    if (!u || !checkPassword_(p.oldPw, u['รหัสผ่าน'])) throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
    u['รหัสผ่าน'] = makePassword_(p.newPw);
    writeRow_('users', u._row, u);
    audit_(user, 'เปลี่ยนรหัสผ่าน', '');
    return true;
  },

  settingsSave: function (user, p) {
    needRole_(user, ADM);
    const list = rows_('settings');
    Object.keys(p.values || {}).forEach(k => {
      const r = list.find(x => x.Key === k);
      if (r) { r.Value = String(p.values[k]); writeRow_('settings', r._row, r); }
    });
    const props = PropertiesService.getScriptProperties();
    if (p.lineToken) props.setProperty('LINE_TOKEN', String(p.lineToken).trim());
    if (p.lineTarget !== undefined) props.setProperty('LINE_TARGET', String(p.lineTarget).trim());
    audit_(user, 'แก้ไขตั้งค่าระบบ', Object.keys(p.values || {}).join(', ') + (p.lineToken ? ' + LINE Token' : ''));
    return true;
  },

  settingsInfo: function (user) {
    needRole_(user, ADM);
    const ss = ss_();
    const props = PropertiesService.getScriptProperties();
    const tok = props.getProperty('LINE_TOKEN') || '';
    return {
      url: ss.getUrl(), name: ss.getName(),
      sheets: ss.getSheets().map(s => ({ name: s.getName(), rows: Math.max(0, s.getLastRow() - 1) })),
      lineToken: tok ? '••••••' + tok.slice(-4) : '',
      lineTarget: props.getProperty('LINE_TARGET') || '',
      triggers: ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction())
    };
  },

  lineTest: function (user) {
    needRole_(user, ADM);
    const r = sendLine_('ทดสอบการเชื่อมต่อ LINE', flexSimple_('ทดสอบการเชื่อมต่อ', 'ระบบส่งข้อความเข้ากลุ่มได้แล้ว', '#15803d'), 'ทดสอบระบบ', true);
    if (!r.ok) throw new Error('ส่งไม่สำเร็จ: ' + r.msg);
    return true;
  },

  installTriggers: function (user) {
    needRole_(user, ADM);
    installTriggers_();
    audit_(user, 'ติดตั้งตัวตั้งเวลาแจ้งเตือนรายวัน', '08:00 น.');
    return true;
  },

  runDailyCheck: function (user) {
    needRole_(user, ADM);
    return dailyCheck_();
  }
};

function summary_(key, r) {
  return String(r['ทะเบียน'] || r['ชื่ออุปกรณ์'] || r['ชื่อ-นามสกุล'] || r['ชื่อหน่วยงาน'] || r['ชื่อหมวด'] || '');
}

function setVehicle_(plate, patch) {
  const v = rows_('vehicles').find(x => String(x['ทะเบียน']) === String(plate));
  if (!v) return;
  if (patch['เลขไมล์ปัจจุบัน'] !== undefined && Number(patch['เลขไมล์ปัจจุบัน']) < Number(v['เลขไมล์ปัจจุบัน'] || 0)) delete patch['เลขไมล์ปัจจุบัน'];
  writeRow_('vehicles', v._row, Object.assign(v, patch));
}

function setEquipment_(id, status, onlyIfBorrowed) {
  const e = findById_('equipment', id);
  if (!e) return;
  if (onlyIfBorrowed && e['สถานะ'] !== 'ถูกยืม') return;
  e['สถานะ'] = status;
  writeRow_('equipment', e._row, e);
}

// ---------- กฎทางธุรกิจก่อน/หลังบันทึก ----------
const HOOKS = {
  before: {
    usage: function (r, old, user) {
      if (!old) {
        r['สถานะ'] = 'อยู่ระหว่างใช้งาน';
        if (!r['ผู้ขอใช้']) r['ผู้ขอใช้'] = user.name;
        const busy = rows_('usage').find(x => x['ทะเบียน'] === r['ทะเบียน'] && x['สถานะ'] === 'อยู่ระหว่างใช้งาน');
        if (busy) throw new Error('รถ ' + r['ทะเบียน'] + ' ยังไม่ได้บันทึกคืน (ออกเมื่อ ' + busy['วันที่ออก'] + ')');
      }
    },
    booking: function (r, old, user) {
      if (!old) {
        r['สถานะ'] = 'รออนุมัติ';
        r['ผู้อนุมัติ'] = '';
        if (!r['ผู้ขอจอง']) r['ผู้ขอจอง'] = user.name;
        const clash = rows_('booking').find(x => x['ทะเบียน'] === r['ทะเบียน'] && x['วันที่ใช้'] === r['วันที่ใช้'] &&
          ['รออนุมัติ', 'อนุมัติแล้ว'].indexOf(x['สถานะ']) >= 0 &&
          !(String(r['เวลาสิ้นสุด']) <= String(x['เวลาเริ่ม']) || String(r['เวลาเริ่ม']) >= String(x['เวลาสิ้นสุด'])));
        if (clash) throw new Error('ช่วงเวลานี้รถถูกจองแล้ว (' + clash['เวลาเริ่ม'] + '-' + clash['เวลาสิ้นสุด'] + ' โดย ' + clash['ผู้ขอจอง'] + ')');
      }
    },
    fuel: function (r) {
      r['จำนวนเงิน'] = Math.round((Number(r['จำนวนลิตร']) || 0) * (Number(r['ราคา/ลิตร']) || 0) * 100) / 100;
    },
    inspection: function (r, old, user) {
      if (!r['ผู้ตรวจ']) r['ผู้ตรวจ'] = user.name;
      r['ผลตรวจ'] = INSPECT_ITEMS.every(k => (r[k] || 'ปกติ') === 'ปกติ') ? 'ผ่าน' : 'ต้องซ่อม';
    },
    borrowing: function (r, old, user) {
      if (!old) {
        r['สถานะ'] = 'รอรับเรื่อง';
        r['ผู้รับเรื่อง'] = '';
        r['วันที่คืนจริง'] = '';
        r['วันที่ขอยืม'] = today_();
        if (!r['ผู้ขอยืม']) r['ผู้ขอยืม'] = user.name;
        const eq = findById_('equipment', r['รหัสอุปกรณ์']);
        if (!eq) throw new Error('ไม่พบอุปกรณ์ที่เลือก');
        if (eq['สถานะ'] !== 'พร้อมใช้งาน') throw new Error(eq['ชื่ออุปกรณ์'] + ' สถานะ "' + eq['สถานะ'] + '" ยังยืมไม่ได้');
        r['ชื่ออุปกรณ์'] = eq['ชื่ออุปกรณ์'];
        if (Number(r['จำนวน']) > Number(eq['จำนวน'] || 1)) throw new Error('จำนวนที่ขอยืมมากกว่าที่มีในคลัง');
      }
    },
    users: function (r, old) {
      if (r['รหัสผ่าน']) {
        if (String(r['รหัสผ่าน']).length < 8) throw new Error('รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร');
        r['รหัสผ่าน'] = makePassword_(r['รหัสผ่าน']);
      } else if (old) {
        r['รหัสผ่าน'] = old['รหัสผ่าน'];
      } else {
        throw new Error('กรุณากำหนดรหัสผ่าน');
      }
      const dup = rows_('users').find(x => String(x['ชื่อผู้ใช้']).toLowerCase() === String(r['ชื่อผู้ใช้']).toLowerCase() && (!old || x['รหัส'] !== old['รหัส']));
      if (dup) throw new Error('ชื่อผู้ใช้นี้มีอยู่แล้ว');
      if (ALL.indexOf(r['บทบาท']) < 0) r['บทบาท'] = 'user';
      delete r['เข้าระบบล่าสุด'];
    }
  },
  after: {
    usage: function (r, old) {
      if (!old) {
        setVehicle_(r['ทะเบียน'], { 'สถานะ': 'กำลังใช้งาน', 'เลขไมล์ปัจจุบัน': r['ไมล์ออก'] });
        sendLine_('ออกรถ ' + r['ทะเบียน'], flexUsage_(r, false), 'การใช้รถ');
      }
    },
    booking: function (r, old) {
      if (!old) sendLine_('คำขอจองรถ ' + r['ทะเบียน'], flexBooking_(r), 'จองรถ');
    },
    borrowing: function (r, old) {
      if (!old) sendLine_('รอรับเรื่อง: ' + r['ชื่ออุปกรณ์'], flexBorrow_(r, 'รอรับเรื่อง'), 'ยืม-คืน');
    },
    fuel: function (r, old) {
      if (!old) fuelAlert_(r['ทะเบียน'], r['วันที่']);
    },
    maintenance: function (r, old) {
      if (!old && r['ไมล์ขณะซ่อม']) setVehicle_(r['ทะเบียน'], { 'เลขไมล์ปัจจุบัน': r['ไมล์ขณะซ่อม'] });
    }
  }
};

function fuelAlert_(plate, dateStr) {
  const d = String(dateStr || today_());
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
  const used = rows_('fuel').filter(f => f['ทะเบียน'] === plate && String(f['วันที่']).slice(0, 7) === d.slice(0, 7))
    .reduce((s, f) => s + (Number(f['จำนวนลิตร']) || 0), 0);
  const q = rows_('fuelQuota').find(x => x['ทะเบียน'] === plate && Number(x['เดือน']) === m && Number(x['ปี(พ.ศ.)']) === y + 543);
  const quota = q ? Number(q['โควต้า(ลิตร)']) : Number(getSetting_('FUEL_QUOTA_DEFAULT') || 0);
  if (!quota) return;
  const pct = used / quota * 100;
  if (pct >= Number(getSetting_('FUEL_ALERT_PERCENT') || 80)) {
    sendLine_('น้ำมันใกล้หมดโควต้า ' + plate,
      flexSimple_('⛽ ใช้น้ำมันเกิน ' + Math.round(pct) + '% ของโควต้า', plate + ' ใช้ไป ' + used.toFixed(1) + ' / ' + quota + ' ลิตร เดือนนี้', pct >= 100 ? '#be123c' : '#c2410c'), 'น้ำมัน');
  }
}

// ============== LINE Messaging API ==============
function sendLine_(alt, bubble, type, force) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('LINE_TOKEN');
  const target = props.getProperty('LINE_TARGET');
  const log = { 'รหัส': newId_('NT'), 'วันเวลา': now_(), 'ประเภท': type || 'ทั่วไป', 'หัวข้อ': alt, 'ข้อความ': alt, 'ช่องทาง': 'LINE OA (Flex)' };
  if (!force && getSetting_('LINE_NOTIFY_ON') !== 'true') return { ok: false, msg: 'ปิดการแจ้งเตือน' };
  if (!token || !target) {
    log['สถานะการส่ง'] = 'ไม่ได้ส่ง'; log['หมายเหตุ'] = 'ยังไม่ได้ตั้งค่า LINE Token / Group ID';
    try { writeRow_('notifications', null, log); } catch (e) { /* ignore */ }
    return { ok: false, msg: log['หมายเหตุ'] };
  }
  try {
    const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({ to: target, messages: [{ type: 'flex', altText: alt, contents: bubble }] })
    });
    const code = res.getResponseCode();
    log['สถานะการส่ง'] = code === 200 ? 'สำเร็จ' : 'ผิดพลาด ' + code;
    log['หมายเหตุ'] = code === 200 ? '' : res.getContentText().slice(0, 200);
    writeRow_('notifications', null, log);
    return { ok: code === 200, msg: log['หมายเหตุ'] };
  } catch (e) {
    log['สถานะการส่ง'] = 'ผิดพลาด'; log['หมายเหตุ'] = String(e.message).slice(0, 200);
    try { writeRow_('notifications', null, log); } catch (x) { /* ignore */ }
    return { ok: false, msg: e.message };
  }
}

// สีชุดเดียวกับหน้าเว็บ: หมึกเข้ม #171a1f, เหลืองแบรนด์ #ffc533, สีสถานะ เขียว/เหลือง/ส้ม/แดง
const FLEX_STATUS = {
  'รอรับเรื่อง': '#a16207', 'รับเรื่องแล้ว': '#2d6aa3', 'อยู่ระหว่างยืม': '#7b3fa0', 'ครบกำหนดคืน': '#be123c',
  'ระหว่างคืน': '#0f7f73', 'คืนเสร็จสิ้น': '#15803d', 'ยกเลิก': '#5f636a',
  'รออนุมัติ': '#a16207', 'อนุมัติแล้ว': '#15803d', 'ไม่อนุมัติ': '#be123c'
};

function flexRow_(label, value) {
  return { type: 'box', layout: 'baseline', spacing: 'sm', contents: [
    { type: 'text', text: label, size: 'sm', color: '#5f636a', flex: 4 },
    { type: 'text', text: String(value === '' || value === undefined ? '-' : value), size: 'sm', color: '#171a1f', flex: 6, weight: 'bold', wrap: true }
  ] };
}

function flexBubble_(title, subtitle, color, hero, heroLabel, rows) {
  const org = getSetting_('ORG_SHORT') || getSetting_('ORG_NAME');
  return {
    type: 'bubble', size: 'mega',
    header: { type: 'box', layout: 'vertical', backgroundColor: color, paddingAll: '18px', contents: [
      { type: 'text', text: title, color: '#ffffff', size: 'lg', weight: 'bold', wrap: true },
      { type: 'text', text: subtitle, color: '#ffffffcc', size: 'xs', margin: 'sm', wrap: true }
    ] },
    body: { type: 'box', layout: 'vertical', spacing: 'md', paddingAll: '18px', contents: [
      { type: 'box', layout: 'vertical', backgroundColor: '#f1f1ec', cornerRadius: '12px', paddingAll: '14px', contents: [
        { type: 'text', text: heroLabel, size: 'xs', color: '#5f636a' },
        { type: 'text', text: String(hero || '-'), size: 'xl', weight: 'bold', color: '#171a1f', wrap: true }
      ] },
      { type: 'box', layout: 'vertical', spacing: 'sm', margin: 'md', contents: rows }
    ] },
    footer: { type: 'box', layout: 'horizontal', paddingAll: '10px', backgroundColor: '#ffc533', contents: [
      { type: 'text', text: org, size: 'xxs', color: '#171a1f', weight: 'bold', flex: 5 },
      { type: 'text', text: now_().slice(0, 16), size: 'xxs', color: '#171a1f', align: 'end', flex: 4 }
    ] }
  };
}

function flexSimple_(title, msg, color) {
  return flexBubble_(title, 'แจ้งเตือนจากระบบ', color, msg, 'รายละเอียด', []);
}

function flexUsage_(u, isReturn) {
  return flexBubble_(isReturn ? '🅿️ รถกลับเข้าหน่วยงาน' : '🚗 แจ้งออกรถ', isReturn ? 'บันทึกคืนรถเรียบร้อย' : 'มีการนำรถออกใช้งาน',
    isReturn ? '#15803d' : '#171a1f', u['ทะเบียน'], 'ทะเบียนรถ', [
      flexRow_('📍 สถานที่', u['สถานที่ไป']),
      flexRow_('🎯 วัตถุประสงค์', u['วัตถุประสงค์']),
      flexRow_('👤 ผู้ขอใช้', u['ผู้ขอใช้']),
      flexRow_('🧑‍✈️ คนขับ', u['พนักงานขับรถ']),
      isReturn ? flexRow_('🕐 กลับ', u['วันที่กลับ'] + ' ' + u['เวลากลับ']) : flexRow_('🕐 ออก', u['วันที่ออก'] + ' ' + u['เวลาออก']),
      isReturn ? flexRow_('📏 ระยะทาง', u['ระยะทาง(กม.)'] + ' กม.') : flexRow_('📏 ไมล์ออก', u['ไมล์ออก'])
    ]);
}

function flexBooking_(b) {
  return flexBubble_('📅 จองรถ: ' + b['สถานะ'], 'วันที่ใช้ ' + b['วันที่ใช้'] + ' ' + b['เวลาเริ่ม'] + '-' + b['เวลาสิ้นสุด'],
    FLEX_STATUS[b['สถานะ']] || '#171a1f', b['ทะเบียน'], 'ทะเบียนรถ', [
      flexRow_('👤 ผู้ขอจอง', b['ผู้ขอจอง']),
      flexRow_('🏢 หน่วยงาน', b['หน่วยงาน']),
      flexRow_('📍 สถานที่', b['สถานที่ไป']),
      flexRow_('🎯 วัตถุประสงค์', b['วัตถุประสงค์']),
      flexRow_('✅ ผู้อนุมัติ', b['ผู้อนุมัติ'])
    ]);
}

function flexBorrow_(b, st) {
  return flexBubble_('📦 ' + st, 'ระบบยืม-คืนอุปกรณ์', FLEX_STATUS[st] || '#171a1f', b['ชื่ออุปกรณ์'] + ' × ' + (b['จำนวน'] || 1), 'อุปกรณ์', [
    flexRow_('🆔 เลขคำขอ', b['รหัส']),
    flexRow_('👤 ผู้ขอยืม', b['ผู้ขอยืม']),
    flexRow_('🏢 หน่วยงาน', b['หน่วยงาน']),
    flexRow_('🎯 วัตถุประสงค์', b['วัตถุประสงค์']),
    flexRow_('📅 ครบกำหนดคืน', b['วันที่ครบกำหนด']),
    flexRow_('🙋 ผู้รับเรื่อง', b['ผู้รับเรื่อง'])
  ]);
}

// ============== งานรายวัน (ตั้งเวลา 08:00) ==============
/** ฟังก์ชันที่ห้ามคนทั่วไปเรียกผ่านหน้าเว็บ: อนุญาตเฉพาะเจ้าของสคริปต์ (รันจาก editor) */
function ownerOnly_() {
  let active = '', eff = '';
  try { active = Session.getActiveUser().getEmail(); eff = Session.getEffectiveUser().getEmail(); } catch (e) { /* ignore */ }
  if (!active || active !== eff) throw new Error('ฟังก์ชันนี้รันได้จากหน้า Apps Script editor โดยเจ้าของเท่านั้น');
}

function installTriggers() { ownerOnly_(); installTriggers_(); }

function installTriggers_() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'dailyCheck') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dailyCheck').timeBased().everyDays(1).atHour(8).inTimezone(TZ).create();
}

/** ตัวตั้งเวลาเรียกฟังก์ชันนี้ทุกวัน (กันการเรียกถี่: เว้นอย่างน้อย 10 นาที) */
function dailyCheck() {
  const c = CacheService.getScriptCache();
  if (c.get('DAILY_RUN')) return { overdue: 0, license: 0, skipped: true };
  return dailyCheck_();
}

function dailyCheck_() {
  CacheService.getScriptCache().put('DAILY_RUN', '1', 600);
  const today = today_();
  let overdue = 0, lic = 0;
  rows_('borrowing').forEach(b => {
    if (['อยู่ระหว่างยืม', 'ครบกำหนดคืน'].indexOf(b['สถานะ']) >= 0 && b['วันที่ครบกำหนด'] && String(b['วันที่ครบกำหนด']) <= today) {
      if (b['สถานะ'] !== 'ครบกำหนดคืน') { b['สถานะ'] = 'ครบกำหนดคืน'; writeRow_('borrowing', b._row, b); }
      sendLine_('ครบกำหนดคืน: ' + b['ชื่ออุปกรณ์'], flexBorrow_(b, 'ครบกำหนดคืน'), 'แจ้งเตือนครบกำหนด');
      overdue++;
    }
  });
  const days = Number(getSetting_('LICENSE_ALERT_DAYS') || 30);
  const limit = fmt_(new Date(Date.now() + days * 86400000), 'yyyy-MM-dd');
  rows_('drivers').forEach(d => {
    const exp = String(d['วันหมดอายุ'] || '');
    if (d['สถานะ'] === 'ปฏิบัติงาน' && exp && exp <= limit) {
      sendLine_('ใบขับขี่ใกล้หมดอายุ ' + d['ชื่อ-นามสกุล'],
        flexSimple_(exp < today ? '🪪 ใบขับขี่หมดอายุแล้ว' : '🪪 ใบขับขี่ใกล้หมดอายุ', d['ชื่อ-นามสกุล'] + ' หมดอายุ ' + exp, exp < today ? '#be123c' : '#c2410c'), 'ใบขับขี่');
      lic++;
    }
  });
  audit_(null, 'ตรวจรายวัน', 'ครบกำหนดคืน ' + overdue + ' รายการ, ใบขับขี่ ' + lic + ' คน');
  return { overdue: overdue, license: lic };
}

// ============== SETUP (รันครั้งเดียวจากหน้า Apps Script) ==============
/**
 * สร้างชีตทั้งหมดพร้อมข้อมูลตัวอย่าง และบัญชีผู้ใช้เริ่มต้น
 * รหัสผ่านเริ่มต้นจะแสดงใน "บันทึกการดำเนินการ" (Execution log) เพียงครั้งเดียว
 * คำเตือน: ถ้ารันซ้ำ ชีตที่มีอยู่จะถูกล้างและสร้างใหม่
 */
function setupSystem() {
  ownerOnly_();
  const ss = ss_();
  const y = new Date().getFullYear(), be = y + 543;
  const d = (off) => fmt_(new Date(Date.now() + off * 86400000), 'yyyy-MM-dd');
  const ym = (mBack, day) => { const t = new Date(); t.setDate(1); t.setMonth(t.getMonth() - mBack); t.setDate(day); return fmt_(t, 'yyyy-MM-dd'); };
  const ts = now_();

  // ---- ข้อมูลตัวอย่าง (ชื่อบุคคลเป็นชื่อสมมติ แก้ไข/ลบได้) ----
  const depts = [
    ['DP01', 'ฝ่ายบริหารทั่วไป', 'นางสาวสุนิสา ตัวอย่าง', '073-000-001', 8],
    ['DP02', 'ฝ่ายยุทธศาสตร์และแผนงาน', 'นายอดิศักดิ์ ตัวอย่าง', '073-000-002', 6],
    ['DP03', 'ฝ่ายป้องกันและบรรเทาสาธารณภัย', 'นายมะรอนิง ตัวอย่าง', '073-000-003', 12],
    ['DP04', 'ฝ่ายกู้ภัยและฟื้นฟู', 'นายสมชาย ตัวอย่าง', '073-000-004', 15],
    ['DP05', 'ศูนย์ ปภ. เขต 12 สงขลา (ประสานงาน)', 'ผู้ประสานงาน', '074-000-000', 0]
  ];
  const vehicles = [
    ['VH01', 'กข 1234 นราธิวาส', 'Toyota', 'Hilux Revo', 'ขาว', 'รถกระบะ 4 ประตู', be - 4, 85230, 'พร้อมใช้งาน', 'ฝ่ายบริหารทั่วไป', '', ts],
    ['VH02', 'กค 5678 นราธิวาส', 'Isuzu', 'D-Max', 'ขาว', 'รถกระบะ', be - 6, 132400, 'พร้อมใช้งาน', 'ฝ่ายป้องกันและบรรเทาสาธารณภัย', '', ts],
    ['VH03', '81-1111 นราธิวาส', 'Hino', 'FC9J', 'เหลือง', 'รถบรรทุกน้ำ 6,000 ลิตร', be - 9, 64210, 'พร้อมใช้งาน', 'ฝ่ายกู้ภัยและฟื้นฟู', 'ใช้ช่วงภัยแล้ง/ไฟป่า', ts],
    ['VH04', '81-2222 นราธิวาส', 'Isuzu', 'FTR', 'เหลือง', 'รถบรรทุกเครื่องสูบน้ำ', be - 7, 48900, 'ซ่อมบำรุง', 'ฝ่ายกู้ภัยและฟื้นฟู', '', ts],
    ['VH05', 'นข 9012 นราธิวาส', 'Toyota', 'Commuter', 'เทา', 'รถตู้', be - 3, 41500, 'พร้อมใช้งาน', 'ฝ่ายบริหารทั่วไป', '', ts],
    ['VH06', 'กง 3456 นราธิวาส', 'Toyota', 'Hilux Revo 4x4', 'ส้ม', 'รถกู้ภัยเคลื่อนที่เร็ว', be - 2, 22800, 'พร้อมใช้งาน', 'ฝ่ายกู้ภัยและฟื้นฟู', '', ts]
  ];
  const usage = [
    ['US01', 'กข 1234 นราธิวาส', ym(0, 2), '08:30', 'ที่ว่าการอำเภอตากใบ', 'ประชุมเตรียมความพร้อมรับมืออุทกภัย', 85010, ym(0, 2), '16:00', 85230, 220, 'นางสาวสุนิสา ตัวอย่าง', 'นายอับดุลเลาะ ตัวอย่าง', 3, 'เสร็จสิ้น', '', 'ผู้ดูแลระบบ', ts],
    ['US02', 'กค 5678 นราธิวาส', ym(1, 12), '07:00', 'อ.สุไหงโก-ลก', 'สำรวจพื้นที่น้ำท่วม', 131900, ym(1, 12), '18:30', 132400, 500, 'นายมะรอนิง ตัวอย่าง', 'นายสมศักดิ์ ตัวอย่าง', 4, 'เสร็จสิ้น', '', 'ผู้ดูแลระบบ', ts],
    ['US03', '81-1111 นราธิวาส', ym(2, 20), '09:00', 'อ.รือเสาะ', 'แจกจ่ายน้ำอุปโภคบริโภค', 64000, ym(2, 20), '15:00', 64210, 210, 'นายสมชาย ตัวอย่าง', 'นายอับดุลเลาะ ตัวอย่าง', 2, 'เสร็จสิ้น', '', 'ผู้ดูแลระบบ', ts],
    ['US04', 'นข 9012 นราธิวาส', ym(3, 8), '06:00', 'ศาลากลางจังหวัดสงขลา', 'ประชุม ปภ. เขต 12', 41100, ym(3, 8), '19:00', 41500, 400, 'นายอดิศักดิ์ ตัวอย่าง', 'นายสมศักดิ์ ตัวอย่าง', 8, 'เสร็จสิ้น', '', 'ผู้ดูแลระบบ', ts]
  ];
  const maint = [
    ['MT01', '81-2222 นราธิวาส', ym(0, 5), 'INV-0001', 'ซ่อมแซม', 'เปลี่ยนชุดคลัตช์', 'อู่ตัวอย่างการช่าง', 12500, 'นายสมชาย ตัวอย่าง', 48900, 58900, 'กำลังซ่อม', '', ts],
    ['MT02', 'กข 1234 นราธิวาส', ym(1, 15), 'INV-0002', 'บำรุงรักษาตามระยะ', 'เปลี่ยนถ่ายน้ำมันเครื่อง + กรอง', 'ศูนย์บริการ (ตัวอย่าง)', 2800, 'นางสาวสุนิสา ตัวอย่าง', 80000, 90000, 'เสร็จสิ้น', '', ts],
    ['MT03', 'กค 5678 นราธิวาส', ym(2, 10), 'INV-0003', 'เปลี่ยนยาง', 'ยาง 4 เส้น', 'ร้านยางตัวอย่าง', 14800, 'นายมะรอนิง ตัวอย่าง', 128000, '', 'เสร็จสิ้น', '', ts],
    ['MT04', '81-1111 นราธิวาส', ym(4, 3), 'INV-0004', 'ซ่อมแซม', 'ซ่อมปั๊มน้ำ', 'อู่ตัวอย่างการช่าง', 6500, 'นายสมชาย ตัวอย่าง', 63000, '', 'เสร็จสิ้น', '', ts],
    ['MT05', 'นข 9012 นราธิวาส', ym(5, 18), 'INV-0005', 'บำรุงรักษาตามระยะ', 'เช็คระยะ 40,000 กม.', 'ศูนย์บริการ (ตัวอย่าง)', 4200, 'นายอดิศักดิ์ ตัวอย่าง', 40000, 50000, 'เสร็จสิ้น', '', ts]
  ];
  const fuel = [];
  const plates = vehicles.map(v => v[1]);
  for (let m = 0; m < 6; m++) {
    plates.slice(0, 4).forEach((p, i) => {
      const lit = 35 + ((m * 7 + i * 13) % 30);
      const price = 30.5 + (m % 3) * 0.4;
      fuel.push([newIdSeed_('FL', m, i), p, ym(m, 3 + i * 5), i === 2 || i === 3 ? 'ดีเซล B7' : 'ดีเซล B7', lit, price, Math.round(lit * price * 100) / 100, 'ปั๊มตัวอย่าง', '', 'ผู้ดูแลระบบ', 'F' + m + i, '', ts]);
    });
  }
  const mo = new Date().getMonth() + 1;
  const quota = plates.map((p, i) => ['FQ0' + (i + 1), p, mo, be, i === 2 || i === 3 ? 300 : 200, i === 2 || i === 3 ? 9500 : 6500, '']);
  const insp = [
    ['IN01', 'กข 1234 นราธิวาส', d(-3), 'นายอับดุลเลาะ ตัวอย่าง', 'ปกติ', 'ปกติ', 'ปกติ', 'ปกติ', 'ปกติ', 'ปกติ', 'ปกติ', 'ปกติ', 'ผ่าน', '', ts],
    ['IN02', '81-2222 นราธิวาส', d(-6), 'นายสมศักดิ์ ตัวอย่าง', 'ปกติ', 'ปกติ', 'ต้องแก้ไข', 'ปกติ', 'ปกติ', 'ต้องแก้ไข', 'ปกติ', 'ปกติ', 'ต้องซ่อม', 'ส่งซ่อมแล้ว', ts]
  ];
  const cats = [
    ['CT01', 'เครื่องสูบน้ำ/ระบายน้ำ', 'เครื่องสูบน้ำ ท่อ สายส่ง'],
    ['CT02', 'เรือและอุปกรณ์ทางน้ำ', 'เรือท้องแบน เสื้อชูชีพ ห่วงยาง'],
    ['CT03', 'ไฟฟ้าและแสงสว่าง', 'เครื่องกำเนิดไฟฟ้า สปอตไลท์'],
    ['CT04', 'สื่อสาร', 'วิทยุสื่อสาร โทรโข่ง'],
    ['CT05', 'ที่พักพิง', 'เต็นท์ เปลสนาม'],
    ['CT06', 'สำนักงาน/ไอที', 'โน้ตบุ๊ก โปรเจคเตอร์ โดรน']
  ];
  const equip = [
    ['EQ01', 'ปภ.นธ.4320-001-0001', 'เครื่องสูบน้ำ 8 นิ้ว', 'เครื่องสูบน้ำ/ระบายน้ำ', 'Kubota', 'RT140', 'SN-A1001', 1, 'เครื่อง', 'พร้อมใช้งาน', 'โกดัง 1', 85000, d(-900), '', ts],
    ['EQ02', 'ปภ.นธ.4320-001-0002', 'เครื่องสูบน้ำ 4 นิ้ว', 'เครื่องสูบน้ำ/ระบายน้ำ', 'Honda', 'WB30', 'SN-A1002', 1, 'เครื่อง', 'ถูกยืม', 'โกดัง 1', 28000, d(-700), '', ts],
    ['EQ03', 'ปภ.นธ.2010-002-0001', 'เรือท้องแบนพร้อมเครื่องยนต์', 'เรือและอุปกรณ์ทางน้ำ', '-', 'อลูมิเนียม 5 ม.', 'SN-B2001', 1, 'ลำ', 'พร้อมใช้งาน', 'โรงเก็บเรือ', 180000, d(-1200), '', ts],
    ['EQ04', 'ปภ.นธ.2010-002-0002', 'เสื้อชูชีพ', 'เรือและอุปกรณ์ทางน้ำ', '-', '-', '-', 50, 'ตัว', 'พร้อมใช้งาน', 'โกดัง 2', 25000, d(-400), '', ts],
    ['EQ05', 'ปภ.นธ.6130-003-0001', 'เครื่องกำเนิดไฟฟ้า 5 kVA', 'ไฟฟ้าและแสงสว่าง', 'Honda', 'EG5500', 'SN-C3001', 1, 'เครื่อง', 'พร้อมใช้งาน', 'โกดัง 1', 45000, d(-600), '', ts],
    ['EQ06', 'ปภ.นธ.5820-004-0001', 'วิทยุสื่อสาร VHF', 'สื่อสาร', 'Motorola', 'XiR', '-', 10, 'เครื่อง', 'พร้อมใช้งาน', 'ห้องวิทยุ', 120000, d(-800), '', ts],
    ['EQ07', 'ปภ.นธ.8340-005-0001', 'เต็นท์ที่พักชั่วคราว 3x3 ม.', 'ที่พักพิง', '-', '-', '-', 20, 'หลัง', 'พร้อมใช้งาน', 'โกดัง 2', 60000, d(-500), '', ts],
    ['EQ08', 'ปภ.นธ.6720-006-0001', 'โดรนสำรวจพื้นที่', 'สำนักงาน/ไอที', 'DJI', 'Mavic 3E', 'SN-D4001', 1, 'ลำ', 'ชำรุด', 'ห้องไอที', 95000, d(-300), 'ใบพัดหัก รอซ่อม', ts]
  ];
  const borrow = [
    ['BR01', 'EQ02', 'เครื่องสูบน้ำ 4 นิ้ว', 1, 'นายสมชาย ตัวอย่าง', 'ฝ่ายกู้ภัยและฟื้นฟู', '080-000-0001', 'สนับสนุน อบต. ระบายน้ำ', d(-5), d(-4), d(2), '', 'ผู้ดูแลระบบ', 'อยู่ระหว่างยืม', '', 'ผู้ดูแลระบบ', ts],
    ['BR02', 'EQ07', 'เต็นท์ที่พักชั่วคราว 3x3 ม.', 5, 'นายมะรอนิง ตัวอย่าง', 'ฝ่ายป้องกันและบรรเทาสาธารณภัย', '080-000-0002', 'ฝึกซ้อมแผนอพยพ', d(-1), d(3), d(6), '', '', 'รอรับเรื่อง', '', 'ผู้ดูแลระบบ', ts],
    ['BR03', 'EQ06', 'วิทยุสื่อสาร VHF', 4, 'นายอดิศักดิ์ ตัวอย่าง', 'ฝ่ายยุทธศาสตร์และแผนงาน', '080-000-0003', 'ซ้อมแผน', d(-20), d(-19), d(-12), d(-12), 'ผู้ดูแลระบบ', 'คืนเสร็จสิ้น', '', 'ผู้ดูแลระบบ', ts]
  ];
  const drivers = [
    ['DR01', 'นายอับดุลเลาะ ตัวอย่าง', '00000001', 'ท.2 (ทุกประเภท)', d(400), '081-000-0001', 'ฝ่ายบริหารทั่วไป', 'ปฏิบัติงาน', '', ts],
    ['DR02', 'นายสมศักดิ์ ตัวอย่าง', '00000002', 'ท.3 (รถบรรทุก)', d(20), '081-000-0002', 'ฝ่ายกู้ภัยและฟื้นฟู', 'ปฏิบัติงาน', 'ใกล้หมดอายุ', ts],
    ['DR03', 'นายอิบรอเฮง ตัวอย่าง', '00000003', 'ส่วนบุคคล 5 ปี', d(-10), '081-000-0003', 'ฝ่ายกู้ภัยและฟื้นฟู', 'ปฏิบัติงาน', 'หมดอายุแล้ว (ตัวอย่าง)', ts]
  ];
  const booking = [
    ['BK01', 'นายอดิศักดิ์ ตัวอย่าง', 'ฝ่ายยุทธศาสตร์และแผนงาน', 'นข 9012 นราธิวาส', d(2), '08:00', '17:00', 'อ.แว้ง', 'ติดตามโครงการ', 5, 'นายอับดุลเลาะ ตัวอย่าง', 'รออนุมัติ', '', '', 'ผู้ดูแลระบบ', ts],
    ['BK02', 'นายมะรอนิง ตัวอย่าง', 'ฝ่ายป้องกันและบรรเทาสาธารณภัย', 'กค 5678 นราธิวาส', d(4), '07:30', '12:00', 'อ.บาเจาะ', 'ตรวจพื้นที่เสี่ยงดินสไลด์', 3, 'นายสมศักดิ์ ตัวอย่าง', 'อนุมัติแล้ว', 'ผู้ดูแลระบบ', '', 'ผู้ดูแลระบบ', ts]
  ];

  // ---- บัญชีเริ่มต้น ----
  const pwAdmin = randomPassword_(), pwMgr = randomPassword_(), pwUser = randomPassword_();
  const users = [
    ['UR01', 'admin', 'ผู้ดูแลระบบ', 'ผู้ดูแลระบบ', 'ฝ่ายบริหารทั่วไป', '', '', makePassword_(pwAdmin), 'admin', 'ใช้งาน', '', ts],
    ['UR02', 'manager', 'หัวหน้าฝ่าย (ตัวอย่าง)', 'หัวหน้าฝ่าย', 'ฝ่ายบริหารทั่วไป', '', '', makePassword_(pwMgr), 'manager', 'ใช้งาน', '', ts],
    ['UR03', 'staff', 'เจ้าหน้าที่ (ตัวอย่าง)', 'เจ้าพนักงานป้องกันฯ', 'ฝ่ายป้องกันและบรรเทาสาธารณภัย', '', '', makePassword_(pwUser), 'user', 'ใช้งาน', '', ts]
  ];

  const seed = {
    vehicles: vehicles, usage: usage, booking: booking, maintenance: maint, fuel: fuel, fuelQuota: quota,
    inspection: insp, equipment: equip, categories: cats, borrowing: borrow, drivers: drivers, users: users,
    departments: depts, notifications: [], audit: [], settings: DEFAULT_SETTINGS
  };

  Object.keys(TABLES).forEach(key => {
    const t = TABLES[key];
    let s = ss.getSheetByName(t.sheet);
    if (s) s.clear(); else s = ss.insertSheet(t.sheet);
    s.getRange(1, 1, 1, t.cols.length).setValues([t.cols])
      .setBackground('#171a1f').setFontColor('#ffc533').setFontWeight('bold').setHorizontalAlignment('center');
    s.setFrozenRows(1);
    const fmts = t.cols.map(c => t.n.indexOf(c) >= 0 ? 'General' : '@');
    s.getRange(2, 1, 999, t.cols.length).setNumberFormats(Array(999).fill(fmts));
    const data = seed[key] || [];
    if (data.length) s.getRange(2, 1, data.length, t.cols.length).setValues(data.map(r => r.map((v, i) => t.n.indexOf(t.cols[i]) >= 0 ? (v === '' ? '' : Number(v)) : String(v))));
    s.autoResizeColumns(1, t.cols.length);
  });
  // ลบชีตเปล่าตั้งต้น
  ['Sheet1', 'แผ่น1', 'ชีต1'].forEach(n => { const s = ss.getSheetByName(n); if (s && ss.getSheets().length > 1) ss.deleteSheet(s); });

  audit_(null, 'ติดตั้งระบบ', 'สร้างชีตและข้อมูลตัวอย่าง v' + APP_VERSION);
  const msg = [
    '✅ ติดตั้งระบบเรียบร้อย',
    'ไฟล์ฐานข้อมูล: ' + ss.getUrl(),
    '',
    '🔐 บัญชีเริ่มต้น (จดไว้ แล้วเปลี่ยนรหัสผ่านหลังเข้าระบบ):',
    '  admin    / ' + pwAdmin + '   (ผู้ดูแลระบบ)',
    '  manager  / ' + pwMgr + '   (หัวหน้า)',
    '  staff    / ' + pwUser + '   (ผู้ใช้ทั่วไป)'
  ].join('\n');
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* รันจาก editor แบบ standalone */ }
  return msg;
}

function newIdSeed_(p, a, b) { return p + String(a) + String(b) + String(Math.floor(Math.random() * 900 + 100)); }

/** ลืมรหัส admin: รันฟังก์ชันนี้จาก editor เพื่อตั้งรหัสใหม่ (ดูใน Execution log) */
function resetAdminPassword() {
  ownerOnly_();
  const u = rows_('users').find(x => x['ชื่อผู้ใช้'] === 'admin');
  const pw = randomPassword_();
  if (u) {
    u['รหัสผ่าน'] = makePassword_(pw); u['สถานะ'] = 'ใช้งาน'; u['บทบาท'] = 'admin';
    writeRow_('users', u._row, u);
  } else {
    writeRow_('users', null, { 'รหัส': newId_('UR'), 'ชื่อผู้ใช้': 'admin', 'ชื่อ-นามสกุล': 'ผู้ดูแลระบบ', 'รหัสผ่าน': makePassword_(pw), 'บทบาท': 'admin', 'สถานะ': 'ใช้งาน', 'วันที่บันทึก': now_() });
  }
  audit_(null, 'รีเซ็ตรหัส admin', 'จาก Apps Script editor');
  Logger.log('รหัสผ่านใหม่ของ admin: ' + pw);
  return pw;
}
