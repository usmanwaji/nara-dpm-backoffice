/* =====================================================================
   engine.js : ชั้นข้อมูลของระบบ
   - โหมด Supabase (ใช้งานจริง): เมื่อใส่ SUPABASE_URL และ SUPABASE_ANON_KEY ใน config.js
   - โหมดทดลอง (demo): ไม่ได้ตั้งค่า → เก็บข้อมูลตัวอย่างไว้ในเบราว์เซอร์เครื่องนี้
   หน้าเว็บเรียกผ่าน API.login(u,p) / API.call(action, payload) เท่านั้น
   ===================================================================== */
(function () {
  const CFG = window.APP_CONFIG || {};
  const ALL = ['admin', 'manager', 'user'], MGR = ['admin', 'manager'], ADM = ['admin'];
  // ต้องตรงกับ public.perm() ใน supabase/schema.sql
  const TABLES = {
    vehicles: { p: 'VH', read: ALL, create: ADM, edit: ADM, del: ADM, name: 'รถทั้งหมด' },
    usage: { p: 'US', read: ALL, create: ALL, edit: MGR, del: ADM, name: 'การใช้รถ' },
    booking: { p: 'BK', read: ALL, create: ALL, edit: MGR, del: ADM, name: 'จองรถล่วงหน้า' },
    maintenance: { p: 'MT', read: ALL, create: MGR, edit: MGR, del: ADM, name: 'บำรุงรักษา' },
    fuel: { p: 'FL', read: MGR, create: ADM, edit: ADM, del: ADM, name: 'น้ำมัน' },
    fuelQuota: { p: 'FQ', read: MGR, create: ADM, edit: ADM, del: ADM, name: 'โควต้าน้ำมัน' },
    inspection: { p: 'IN', read: ALL, create: ALL, edit: MGR, del: ADM, name: 'ตรวจสภาพรถ' },
    equipment: { p: 'EQ', read: ALL, create: ADM, edit: ADM, del: ADM, name: 'อุปกรณ์' },
    categories: { p: 'CT', read: ALL, create: ADM, edit: ADM, del: ADM, name: 'หมวดอุปกรณ์' },
    borrowing: { p: 'BR', read: ALL, create: ALL, edit: MGR, del: ADM, name: 'ยืม-คืน' },
    drivers: { p: 'DR', read: ALL, create: ADM, edit: ADM, del: ADM, name: 'พนักงานขับรถ' },
    departments: { p: 'DP', read: ALL, create: ADM, edit: ADM, del: ADM, name: 'หน่วยงาน' },
    notifications: { p: 'NT', read: MGR, create: [], edit: [], del: ADM, name: 'ประวัติแจ้งเตือน' },
    audit: { p: 'LOG', read: ADM, create: [], edit: [], del: [], name: 'ประวัติระบบ' },
    settings: { p: 'ST', read: ALL, create: [], edit: ADM, del: [], name: 'ตั้งค่าระบบ' },
    users: { p: 'UR', read: ADM, create: ADM, edit: ADM, del: ADM, name: 'ผู้ใช้งาน' }
  };
  const FLOW = ['รอรับเรื่อง', 'รับเรื่องแล้ว', 'อยู่ระหว่างยืม', 'ครบกำหนดคืน', 'ระหว่างคืน', 'คืนเสร็จสิ้น', 'ยกเลิก'];
  const INSPECT = ['น้ำมันเครื่อง', 'น้ำหล่อเย็น', 'ผ้าเบรค', 'ยาง', 'ไฟส่องสว่าง', 'แอร์', 'ระบบเบรค', 'แบตเตอรี่'];
  const NUMS = ['ปีที่จดทะเบียน(พ.ศ.)', 'เลขไมล์ปัจจุบัน', 'ไมล์ออก', 'ไมล์กลับ', 'ระยะทาง(กม.)', 'จำนวนผู้โดยสาร', 'จำนวนเงิน', 'ไมล์ขณะซ่อม', 'ครั้งถัดไป(ไมล์)',
    'จำนวนลิตร', 'ราคา/ลิตร', 'ไมล์ขณะเติม', 'เดือน', 'ปี(พ.ศ.)', 'โควต้า(ลิตร)', 'งบประมาณ(บาท)', 'จำนวน', 'มูลค่า', 'จำนวนเจ้าหน้าที่'];

  const pad = n => String(n).padStart(2, '0');
  const bkk = () => new Date(Date.now() + (7 * 60 + new Date().getTimezoneOffset()) * 60000);
  const nowStr = () => { const d = bkk(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); };
  const todayStr = () => nowStr().slice(0, 10);
  const newId = p => p + nowStr().replace(/\D/g, '').slice(2) + Math.floor(Math.random() * 900 + 100);
  const N = v => Number(v) || 0;
  const err = (m, extra) => Object.assign(new Error(m), extra || {});
  const can = (u, t, op) => !!TABLES[t] && TABLES[t][op].includes(u.role);
  const need = (u, t, op) => { if (!can(u, t, op)) throw err('คุณไม่มีสิทธิ์ทำรายการนี้'); };
  const needRole = (u, roles) => { if (!roles.includes(u.role)) throw err('คุณไม่มีสิทธิ์ทำรายการนี้'); };
  const clean = rec => { const r = {}; Object.keys(rec).forEach(k => { if (k === '_row') return; let v = rec[k]; if (NUMS.includes(k) && v !== '' && v !== null && v !== undefined && !isNaN(Number(v))) v = Number(v); r[k] = v === undefined || v === null ? '' : v; }); return r; };
  const label = r => String(r['ทะเบียน'] || r['ชื่ออุปกรณ์'] || r['ชื่อ-นามสกุล'] || r['ชื่อหน่วยงาน'] || r['ชื่อหมวด'] || '');
  const profileToRow = p => ({ 'รหัส': p.id, 'ชื่อผู้ใช้': p.username, 'ชื่อ-นามสกุล': p.full_name, 'ตำแหน่ง': p.position, 'หน่วยงาน': p.dept, 'เบอร์ติดต่อ': p.phone,
    'อีเมล': p.email, 'รหัสผ่าน': '', 'บทบาท': p.role, 'สถานะ': p.status, 'เข้าระบบล่าสุด': p.last_login ? String(p.last_login).replace('T', ' ').slice(0, 19) : '', 'วันที่บันทึก': p.created_at || '' });
  const rowToProfile = r => ({ id: r['รหัส'] || undefined, username: String(r['ชื่อผู้ใช้'] || '').trim().toLowerCase(), full_name: r['ชื่อ-นามสกุล'] || '', position: r['ตำแหน่ง'] || '', dept: r['หน่วยงาน'] || '',
    phone: r['เบอร์ติดต่อ'] || '', email: r['อีเมล'] || '', role: ALL.includes(r['บทบาท']) ? r['บทบาท'] : 'user', status: r['สถานะ'] || 'ใช้งาน', password: r['รหัสผ่าน'] || '' });
  const publicUser = p => ({ id: p.id, username: p.username, name: p.full_name, role: p.role, dept: p.dept, phone: p.phone, position: p.position });

  // ---------- กฎเดียวกับ trigger ใน schema.sql (โหมดทดลองใช้ ส่วน Supabase ฐานข้อมูลทำเอง) ----------
  function before(t, rec, old, user) {
    const r = clean(rec);
    if (t === 'settings') return r;
    if (!['categories', 'departments', 'fuelQuota'].includes(t)) r['วันที่บันทึก'] = nowStr();
    if (!old) {
      if (['usage', 'booking', 'borrowing', 'fuel'].includes(t)) r['ผู้บันทึก'] = user.name;
      if (t === 'usage') Object.assign(r, { 'สถานะ': 'อยู่ระหว่างใช้งาน', 'วันที่กลับ': '', 'เวลากลับ': '', 'ไมล์กลับ': '', 'ระยะทาง(กม.)': '' });
      if (t === 'booking') Object.assign(r, { 'สถานะ': 'รออนุมัติ', 'ผู้อนุมัติ': '' });
      if (t === 'borrowing') Object.assign(r, { 'สถานะ': 'รอรับเรื่อง', 'ผู้รับเรื่อง': '', 'วันที่คืนจริง': '', 'วันที่ขอยืม': todayStr() });
    } else if (['usage', 'booking', 'borrowing', 'fuel'].includes(t)) r['ผู้บันทึก'] = old['ผู้บันทึก'] || '';
    if (t === 'usage' && r['ไมล์กลับ'] !== '') {
      if (N(r['ไมล์กลับ']) < N(r['ไมล์ออก'])) throw err('ไมล์กลับต้องไม่น้อยกว่าไมล์ออก');
      r['ระยะทาง(กม.)'] = N(r['ไมล์กลับ']) - N(r['ไมล์ออก']);
    }
    if (t === 'fuel') r['จำนวนเงิน'] = Math.round(N(r['จำนวนลิตร']) * N(r['ราคา/ลิตร']) * 100) / 100;
    if (t === 'inspection') r['ผลตรวจ'] = INSPECT.every(k => (r[k] || 'ปกติ') === 'ปกติ') ? 'ผ่าน' : 'ต้องซ่อม';
    return r;
  }

  /* =================== โหมดทดลอง (เก็บในเบราว์เซอร์) =================== */
  function LocalDriver() {
    const KEY = 'nara_backoffice_demo_v1';
    let db;
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* ignore */ } };
    const seed = () => {
      const s = JSON.parse(JSON.stringify(window.SEED || {}));
      const t = nowStr();
      s.users = [
        { id: 'UR01', username: 'admin', full_name: 'ผู้ดูแลระบบ', position: 'ผู้ดูแลระบบ', dept: 'ฝ่ายบริหารทั่วไป', phone: '', email: '', role: 'admin', status: 'ใช้งาน', pw: 'demo1234', created_at: t },
        { id: 'UR02', username: 'manager', full_name: 'หัวหน้าฝ่าย (ตัวอย่าง)', position: 'หัวหน้าฝ่าย', dept: 'ฝ่ายบริหารทั่วไป', phone: '', email: '', role: 'manager', status: 'ใช้งาน', pw: 'demo1234', created_at: t },
        { id: 'UR03', username: 'staff', full_name: 'เจ้าหน้าที่ (ตัวอย่าง)', position: 'เจ้าพนักงานป้องกันฯ', dept: 'ฝ่ายป้องกันและบรรเทาสาธารณภัย', phone: '', email: '', role: 'user', status: 'ใช้งาน', pw: 'demo1234', created_at: t }];
      s.audit = []; s.notifications = [];
      (s.settings || []).forEach(x => { if (x.Key === 'LINE_NOTIFY_ON') x.Value = 'false'; });
      return s;
    };
    try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { db = null; }
    if (!db || !db.vehicles) { db = seed(); save(); }
    let me = null;
    try { const id = sessionStorage.getItem(KEY + '_me'); me = db.users.find(u => u.id === id && u.status === 'ใช้งาน') || null; } catch (e) { /* ignore */ }
    const idOf = (t, r) => t === 'settings' ? r.Key : r['รหัส'];
    const audit = (action, detail) => { db.audit.push({ 'รหัส': newId('LOG'), 'วันเวลา': nowStr(), 'ผู้ใช้': me ? me.full_name : 'system', 'บทบาท': me ? me.role : '-', 'การดำเนินการ': action, 'รายละเอียด': String(detail || '').slice(0, 500) }); };
    const setVehicle = (plate, st, mile) => { const v = db.vehicles.find(x => x['ทะเบียน'] === plate); if (!v) return; if (st) v['สถานะ'] = st; if (mile !== '' && mile !== undefined && N(mile) >= N(v['เลขไมล์ปัจจุบัน'])) v['เลขไมล์ปัจจุบัน'] = N(mile); };
    const setEquip = (id, st, onlyBorrowed) => { const e = db.equipment.find(x => x['รหัส'] === id); if (e && (!onlyBorrowed || e['สถานะ'] === 'ถูกยืม')) e['สถานะ'] = st; };
    const after = (t, r, old, op) => {
      if (op === 'insert' && t === 'usage') setVehicle(r['ทะเบียน'], 'กำลังใช้งาน', r['ไมล์ออก']);
      if (op === 'update' && t === 'usage' && old['สถานะ'] === 'อยู่ระหว่างใช้งาน' && r['สถานะ'] === 'เสร็จสิ้น') setVehicle(r['ทะเบียน'], 'พร้อมใช้งาน', r['ไมล์กลับ']);
      if (op === 'insert' && t === 'maintenance') setVehicle(r['ทะเบียน'], null, r['ไมล์ขณะซ่อม']);
      if (op === 'update' && t === 'borrowing' && r['สถานะ'] !== old['สถานะ']) {
        if (r['สถานะ'] === 'อยู่ระหว่างยืม') setEquip(r['รหัสอุปกรณ์'], 'ถูกยืม');
        if (r['สถานะ'] === 'คืนเสร็จสิ้น') setEquip(r['รหัสอุปกรณ์'], 'พร้อมใช้งาน');
        if (r['สถานะ'] === 'ยกเลิก') setEquip(r['รหัสอุปกรณ์'], 'พร้อมใช้งาน', true);
        audit('เปลี่ยนสถานะยืม-คืน', r['รหัส'] + ' → ' + r['สถานะ']); return;
      }
      audit((op === 'insert' ? 'เพิ่ม ' : op === 'update' ? 'แก้ไข ' : 'ลบ ') + TABLES[t].name, idOf(t, r) + ' ' + label(r));
    };
    return {
      mode: 'demo',
      async restore() { return me ? publicUser(me) : null; },
      async login(u, p) {
        u = String(u || '').trim().toLowerCase();
        const x = db.users.find(y => y.username === u || (y.email && y.email.toLowerCase() === u));
        if (!x || x.pw !== p) throw err('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
        if (x.status !== 'ใช้งาน') throw err('บัญชีนี้ถูกปิดการใช้งาน ติดต่อผู้ดูแลระบบ');
        me = x; x.last_login = nowStr(); try { sessionStorage.setItem(KEY + '_me', x.id); } catch (e) { /* ignore */ }
        audit('เข้าสู่ระบบ', 'โหมดทดลอง'); save();
        return publicUser(x);
      },
      async logout() { audit('ออกจากระบบ', ''); save(); me = null; try { sessionStorage.removeItem(KEY + '_me'); } catch (e) { /* ignore */ } },
      user() { if (!me) throw err('SESSION_EXPIRED', { expired: true }); return publicUser(me); },
      async listAll(user) {
        const out = {};
        Object.keys(TABLES).forEach(t => { if (t !== 'users' && can(user, t, 'read')) out[t] = JSON.parse(JSON.stringify(db[t] || [])); });
        return out;
      },
      async people() { return db.users.filter(u => u.status === 'ใช้งาน').map(u => ({ name: u.full_name, dept: u.dept, role: u.role })); },
      async find(t, id) { const r = (db[t] || []).find(x => idOf(t, x) === id); return r ? JSON.parse(JSON.stringify(r)) : null; },
      async insert(t, rec, user) {
        const r = before(t, rec, null, user); r['รหัส'] = newId(TABLES[t].p);
        db[t].push(r); after(t, r, null, 'insert'); save(); return r;
      },
      async update(t, id, rec, user) {
        const i = db[t].findIndex(x => idOf(t, x) === id); if (i < 0) throw err('ไม่พบรายการ');
        const old = db[t][i]; const r = before(t, Object.assign({}, old, rec), old, user);
        if (t !== 'settings') r['รหัส'] = id;
        db[t][i] = r; after(t, r, old, 'update'); save(); return r;
      },
      async remove(t, id) {
        const i = db[t].findIndex(x => idOf(t, x) === id); if (i < 0) throw err('ไม่พบรายการ');
        const [old] = db[t].splice(i, 1); after(t, old, old, 'delete'); save();
      },
      async usersList() { return db.users.map(u => profileToRow(Object.assign({}, u, { last_login: u.last_login }))); },
      async userSave(row) {
        const p = rowToProfile(row);
        if (!/^[a-z0-9._-]{3,}$/.test(p.username)) throw err('ชื่อผู้ใช้ต้องเป็นภาษาอังกฤษ/ตัวเลข อย่างน้อย 3 ตัว');
        if (db.users.some(u => u.username === p.username && u.id !== p.id)) throw err('ชื่อผู้ใช้นี้มีอยู่แล้ว');
        if (p.password && p.password.length < 8) throw err('รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร');
        let u = p.id && db.users.find(x => x.id === p.id);
        if (!u) { if (!p.password) throw err('กรุณากำหนดรหัสผ่าน'); u = { id: newId('UR'), created_at: nowStr() }; db.users.push(u); }
        const pw = p.password || u.pw; delete p.password; Object.assign(u, p, { id: u.id, pw });
        audit((row['รหัส'] ? 'แก้ไข ' : 'เพิ่ม ') + 'ผู้ใช้งาน', u.username); save();
      },
      async userRemove(id) { const i = db.users.findIndex(u => u.id === id); if (i >= 0) { audit('ลบ ผู้ใช้งาน', db.users[i].username); db.users.splice(i, 1); save(); } },
      async changePassword(oldPw, newPw) { if (me.pw !== oldPw) throw err('รหัสผ่านเดิมไม่ถูกต้อง'); me.pw = newPw; audit('เปลี่ยนรหัสผ่าน', ''); save(); },
      async sendLine(alt, bubble, type) {
        db.notifications.push({ 'รหัส': newId('NT'), 'วันเวลา': nowStr(), 'ประเภท': type || 'ทั่วไป', 'หัวข้อ': alt, 'ข้อความ': alt, 'ช่องทาง': 'LINE OA (Flex)', 'สถานะการส่ง': 'ไม่ได้ส่ง', 'หมายเหตุ': 'โหมดทดลองไม่ส่ง LINE จริง' });
        save(); return { ok: false, msg: 'โหมดทดลองไม่ส่ง LINE จริง' };
      },
      async dailyCheck() { return runDailyLocal(this); },
      async info() { return { mode: 'demo', name: 'ข้อมูลทดลองในเบราว์เซอร์นี้', sheets: Object.keys(TABLES).map(t => ({ name: TABLES[t].name, rows: (db[t] || []).length })) }; },
      async reset() { db = seed(); save(); }
    };
  }
  async function runDailyLocal(drv) {
    const user = drv.user(); const today = todayStr(); let overdue = 0;
    const all = await drv.listAll(Object.assign({}, user, { role: 'admin' }));
    for (const b of all.borrowing) {
      if (['อยู่ระหว่างยืม', 'ครบกำหนดคืน'].includes(b['สถานะ']) && b['วันที่ครบกำหนด'] && b['วันที่ครบกำหนด'] <= today) {
        if (b['สถานะ'] !== 'ครบกำหนดคืน') await drv.update('borrowing', b['รหัส'], { 'สถานะ': 'ครบกำหนดคืน' }, user);
        await drv.sendLine('ครบกำหนดคืน: ' + b['ชื่ออุปกรณ์'], null, 'แจ้งเตือนครบกำหนด'); overdue++;
      }
    }
    const limit = new Date(Date.now() + N((all.settings.find(s => s.Key === 'LICENSE_ALERT_DAYS') || {}).Value || 30) * 86400000).toISOString().slice(0, 10);
    const lic = all.drivers.filter(d => d['สถานะ'] === 'ปฏิบัติงาน' && d['วันหมดอายุ'] && d['วันหมดอายุ'] <= limit);
    for (const d of lic) await drv.sendLine('ใบขับขี่ใกล้หมดอายุ ' + d['ชื่อ-นามสกุล'], null, 'ใบขับขี่');
    return { overdue, license: lic.length };
  }

  /* =================== โหมด Supabase (ใช้งานจริง) =================== */
  function SupabaseDriver() {
    const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, storageKey: 'nara-backoffice-auth' } });
    let me = null;
    const chk = (res, msg) => {
      if (res.error) {
        const m = res.error.message || String(res.error);
        if (/JWT|session|not authenticated/i.test(m)) throw err('SESSION_EXPIRED', { expired: true });
        if (/row-level security|permission denied/i.test(m)) throw err('คุณไม่มีสิทธิ์ทำรายการนี้');
        throw err(msg ? msg + ': ' + m : m);
      }
      return res.data;
    };
    const loadMe = async () => {
      const { data } = await sb.auth.getUser();
      if (!data || !data.user) return null;
      const p = chk(await sb.from('profiles').select('*').eq('id', data.user.id).maybeSingle());
      if (!p) return null;
      if (p.status !== 'ใช้งาน') { await sb.auth.signOut(); throw err('บัญชีนี้ถูกปิดการใช้งาน ติดต่อผู้ดูแลระบบ'); }
      me = publicUser(p); return me;
    };
    const fn = async (name, body) => {
      const r = await sb.functions.invoke(name, { body });
      if (r.error) {
        let m = r.error.message;
        try { const j = await r.error.context.json(); if (j && j.error) m = j.error; } catch (e) { /* ignore */ }
        throw err(m);
      }
      return r.data;
    };
    const dom = CFG.USER_EMAIL_DOMAIN || 'backoffice.local';
    return {
      mode: 'supabase',
      async restore() { try { return await loadMe(); } catch (e) { return null; } },
      async login(u, p) {
        u = String(u || '').trim().toLowerCase();
        const email = u.includes('@') ? u : u + '@' + dom;
        const r = await sb.auth.signInWithPassword({ email, password: p });
        if (r.error) throw err(/Invalid login/i.test(r.error.message) ? 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' : r.error.message);
        const user = await loadMe();
        if (!user) { await sb.auth.signOut(); throw err('ไม่พบโปรไฟล์ผู้ใช้ ติดต่อผู้ดูแลระบบ'); }
        await sb.rpc('log_event', { action: 'เข้าสู่ระบบ', detail: '' });
        return user;
      },
      async logout() { try { await sb.rpc('log_event', { action: 'ออกจากระบบ', detail: '' }); } catch (e) { /* ignore */ } await sb.auth.signOut(); me = null; },
      user() { if (!me) throw err('SESSION_EXPIRED', { expired: true }); return me; },
      async listAll() {
        const out = {}; let from = 0; const size = 1000;
        for (;;) {
          const rows = chk(await sb.from('records').select('id,tbl,data').order('created_at', { ascending: true }).range(from, from + size - 1));
          rows.forEach(r => { const d = r.data || {}; if (r.tbl !== 'settings') d['รหัส'] = r.id; (out[r.tbl] = out[r.tbl] || []).push(d); });
          if (rows.length < size) break; from += size;
        }
        Object.keys(TABLES).forEach(t => { if (t !== 'users' && can(me, t, 'read')) out[t] = out[t] || []; });
        return out;
      },
      async people() { return chk(await sb.rpc('people')) || []; },
      async find(t, id) { const r = chk(await sb.from('records').select('id,data').eq('id', id).maybeSingle()); if (!r) return null; if (t !== 'settings') r.data['รหัส'] = r.id; return r.data; },
      async insert(t, rec) {
        const id = newId(TABLES[t].p); const data = clean(rec); delete data['รหัส'];
        const r = chk(await sb.from('records').insert({ id, tbl: t, data }).select('id,data').single());
        r.data['รหัส'] = r.id; return r.data;
      },
      async update(t, id, rec) {
        const cur = chk(await sb.from('records').select('data').eq('id', id).maybeSingle());
        if (!cur) throw err('ไม่พบรายการ');
        const data = clean(Object.assign({}, cur.data, rec));
        const rows = chk(await sb.from('records').update({ data }).eq('id', id).select('id,data'));
        if (!rows.length) throw err('คุณไม่มีสิทธิ์แก้ไขรายการนี้');
        return rows[0].data;
      },
      async remove(t, id) { const rows = chk(await sb.from('records').delete().eq('id', id).select('id')); if (!rows.length) throw err('คุณไม่มีสิทธิ์ลบรายการนี้'); },
      async usersList() { return (chk(await sb.from('profiles').select('*').order('created_at')) || []).map(profileToRow); },
      async userSave(row) { const p = rowToProfile(row); return fn('admin-users', { action: 'save', user: p }); },
      async userRemove(id) { return fn('admin-users', { action: 'delete', id }); },
      async changePassword(oldPw, newPw) {
        const { data } = await sb.auth.getUser();
        const r = await sb.auth.signInWithPassword({ email: data.user.email, password: oldPw });
        if (r.error) throw err('รหัสผ่านเดิมไม่ถูกต้อง');
        chk(await sb.auth.updateUser({ password: newPw }));
        await sb.rpc('log_event', { action: 'เปลี่ยนรหัสผ่าน', detail: '' });
      },
      async sendLine(alt, bubble, type, test) {
        try { const r = await fn('line-notify', { alt, bubble, type, test: !!test }); return r || { ok: true }; }
        catch (e) { return { ok: false, msg: e.message }; }
      },
      async dailyCheck() { return fn('daily-check', {}); },
      async info() {
        const all = await this.listAll();
        return { mode: 'supabase', url: CFG.SUPABASE_URL, name: 'Supabase · ' + CFG.SUPABASE_URL.replace(/^https?:\/\//, ''),
          sheets: Object.keys(TABLES).filter(t => all[t]).map(t => ({ name: TABLES[t].name, rows: all[t].length })) };
      }
    };
  }

  /* =================== LINE Flex (สีชุดเดียวกับหน้าเว็บ) =================== */
  const FLEX_STATUS = { 'รอรับเรื่อง': '#a16207', 'รับเรื่องแล้ว': '#2d6aa3', 'อยู่ระหว่างยืม': '#7b3fa0', 'ครบกำหนดคืน': '#be123c', 'ระหว่างคืน': '#0f7f73', 'คืนเสร็จสิ้น': '#15803d', 'ยกเลิก': '#5f636a', 'รออนุมัติ': '#a16207', 'อนุมัติแล้ว': '#15803d', 'ไม่อนุมัติ': '#be123c' };
  let ORG = '';
  const fRow = (l, v) => ({ type: 'box', layout: 'baseline', spacing: 'sm', contents: [{ type: 'text', text: l, size: 'sm', color: '#5f636a', flex: 4 }, { type: 'text', text: String(v === '' || v === undefined || v === null ? '-' : v), size: 'sm', color: '#171a1f', flex: 6, weight: 'bold', wrap: true }] });
  const bubble = (title, sub, color, hero, heroL, rows) => ({ type: 'bubble', size: 'mega',
    header: { type: 'box', layout: 'vertical', backgroundColor: color, paddingAll: '18px', contents: [{ type: 'text', text: title, color: '#ffffff', size: 'lg', weight: 'bold', wrap: true }, { type: 'text', text: sub, color: '#ffffffcc', size: 'xs', margin: 'sm', wrap: true }] },
    body: { type: 'box', layout: 'vertical', spacing: 'md', paddingAll: '18px', contents: [{ type: 'box', layout: 'vertical', backgroundColor: '#f1f1ec', cornerRadius: '12px', paddingAll: '14px', contents: [{ type: 'text', text: heroL, size: 'xs', color: '#5f636a' }, { type: 'text', text: String(hero || '-'), size: 'xl', weight: 'bold', color: '#171a1f', wrap: true }] }].concat(rows.length ? [{ type: 'box', layout: 'vertical', spacing: 'sm', margin: 'md', contents: rows }] : []) },
    footer: { type: 'box', layout: 'horizontal', paddingAll: '10px', backgroundColor: '#ffc533', contents: [{ type: 'text', text: ORG || ' ', size: 'xxs', color: '#171a1f', weight: 'bold', flex: 5 }, { type: 'text', text: nowStr().slice(0, 16), size: 'xxs', color: '#171a1f', align: 'end', flex: 4 }] } });
  const flexSimple = (t, m, c) => bubble(t, 'แจ้งเตือนจากระบบ', c, m, 'รายละเอียด', []);
  const flexUsage = (u, back) => bubble(back ? '🅿️ รถกลับเข้าหน่วยงาน' : '🚗 แจ้งออกรถ', back ? 'บันทึกคืนรถเรียบร้อย' : 'มีการนำรถออกใช้งาน', back ? '#15803d' : '#171a1f', u['ทะเบียน'], 'ทะเบียนรถ', [
    fRow('📍 สถานที่', u['สถานที่ไป']), fRow('🎯 วัตถุประสงค์', u['วัตถุประสงค์']), fRow('👤 ผู้ขอใช้', u['ผู้ขอใช้']), fRow('🧑‍✈️ คนขับ', u['พนักงานขับรถ']),
    back ? fRow('🕐 กลับ', u['วันที่กลับ'] + ' ' + u['เวลากลับ']) : fRow('🕐 ออก', u['วันที่ออก'] + ' ' + u['เวลาออก']),
    back ? fRow('📏 ระยะทาง', u['ระยะทาง(กม.)'] + ' กม.') : fRow('📏 ไมล์ออก', u['ไมล์ออก'])]);
  const flexBooking = b => bubble('📅 จองรถ: ' + b['สถานะ'], 'วันที่ใช้ ' + b['วันที่ใช้'] + ' ' + b['เวลาเริ่ม'] + '-' + b['เวลาสิ้นสุด'], FLEX_STATUS[b['สถานะ']] || '#171a1f', b['ทะเบียน'], 'ทะเบียนรถ', [
    fRow('👤 ผู้ขอจอง', b['ผู้ขอจอง']), fRow('🏢 หน่วยงาน', b['หน่วยงาน']), fRow('📍 สถานที่', b['สถานที่ไป']), fRow('🎯 วัตถุประสงค์', b['วัตถุประสงค์']), fRow('✅ ผู้อนุมัติ', b['ผู้อนุมัติ'])]);
  const flexBorrow = (b, st) => bubble('📦 ' + st, 'ระบบยืม-คืนอุปกรณ์', FLEX_STATUS[st] || '#171a1f', b['ชื่ออุปกรณ์'] + ' × ' + (b['จำนวน'] || 1), 'อุปกรณ์', [
    fRow('🆔 เลขคำขอ', b['รหัส']), fRow('👤 ผู้ขอยืม', b['ผู้ขอยืม']), fRow('🏢 หน่วยงาน', b['หน่วยงาน']), fRow('🎯 วัตถุประสงค์', b['วัตถุประสงค์']), fRow('📅 ครบกำหนดคืน', b['วันที่ครบกำหนด']), fRow('🙋 ผู้รับเรื่อง', b['ผู้รับเรื่อง'])]);

  /* =================== คำสั่งที่หน้าเว็บเรียก =================== */
  const configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);
  const D = configured ? SupabaseDriver() : LocalDriver();
  let SETTINGS = {};
  const line = (alt, b, type, force) => { if (!force && SETTINGS.LINE_NOTIFY_ON !== 'true') return Promise.resolve({ ok: false }); return D.sendLine(alt, b, type, force); };

  const A = {
    async init(u) {
      const [tables, people] = await Promise.all([D.listAll(u), D.people()]);
      if (u.role === 'admin') tables.users = await D.usersList();
      tables.people = people;
      SETTINGS = {}; (tables.settings || []).forEach(s => { SETTINGS[s.Key] = String(s.Value); });
      ORG = SETTINGS.ORG_SHORT || SETTINGS.ORG_NAME || '';
      return { tables, user: u, flow: FLOW, inspect: INSPECT, mode: D.mode };
    },
    async logout() { await D.logout(); return true; },
    async save(u, p) {
      const t = p.table; if (!TABLES[t]) throw err('ไม่รู้จักตาราง');
      const rec = Object.assign({}, p.rec || {}); delete rec._row;
      if (t === 'users') { need(u, 'users', rec['รหัส'] ? 'edit' : 'create'); await D.userSave(rec); return {}; }
      const old = rec['รหัส'] ? await D.find(t, rec['รหัส']) : null;
      need(u, t, old ? 'edit' : 'create');
      if (!old) {
        delete rec['รหัส'];
        if (t === 'usage') {
          if (!rec['ผู้ขอใช้']) rec['ผู้ขอใช้'] = u.name;
          const all = (await D.listAll(u)).usage || [];
          const busy = all.find(x => x['ทะเบียน'] === rec['ทะเบียน'] && x['สถานะ'] === 'อยู่ระหว่างใช้งาน');
          if (busy) throw err('รถ ' + rec['ทะเบียน'] + ' ยังไม่ได้บันทึกคืน (ออกเมื่อ ' + busy['วันที่ออก'] + ')');
        }
        if (t === 'booking') {
          if (!rec['ผู้ขอจอง']) rec['ผู้ขอจอง'] = u.name;
          const all = (await D.listAll(u)).booking || [];
          const c = all.find(x => x['ทะเบียน'] === rec['ทะเบียน'] && x['วันที่ใช้'] === rec['วันที่ใช้'] && ['รออนุมัติ', 'อนุมัติแล้ว'].includes(x['สถานะ']) && !(String(rec['เวลาสิ้นสุด']) <= String(x['เวลาเริ่ม']) || String(rec['เวลาเริ่ม']) >= String(x['เวลาสิ้นสุด'])));
          if (c) throw err('ช่วงเวลานี้รถถูกจองแล้ว (' + c['เวลาเริ่ม'] + '-' + c['เวลาสิ้นสุด'] + ' โดย ' + c['ผู้ขอจอง'] + ')');
        }
        if (t === 'inspection' && !rec['ผู้ตรวจ']) rec['ผู้ตรวจ'] = u.name;
        if (t === 'borrowing') {
          if (!rec['ผู้ขอยืม']) rec['ผู้ขอยืม'] = u.name;
          const eq = await D.find('equipment', rec['รหัสอุปกรณ์']);
          if (!eq) throw err('ไม่พบอุปกรณ์ที่เลือก');
          if (eq['สถานะ'] !== 'พร้อมใช้งาน') throw err(eq['ชื่ออุปกรณ์'] + ' สถานะ "' + eq['สถานะ'] + '" ยังยืมไม่ได้');
          if (N(rec['จำนวน']) > N(eq['จำนวน'] || 1)) throw err('จำนวนที่ขอยืมมากกว่าที่มีในคลัง');
          rec['ชื่ออุปกรณ์'] = eq['ชื่ออุปกรณ์'];
        }
      }
      const r = old ? await D.update(t, rec['รหัส'], rec, u) : await D.insert(t, rec, u);
      if (!old) {
        if (t === 'usage') line('ออกรถ ' + r['ทะเบียน'], flexUsage(r, false), 'การใช้รถ');
        if (t === 'booking') line('คำขอจองรถ ' + r['ทะเบียน'], flexBooking(r), 'จองรถ');
        if (t === 'borrowing') line('รอรับเรื่อง: ' + r['ชื่ออุปกรณ์'], flexBorrow(r, 'รอรับเรื่อง'), 'ยืม-คืน');
        if (t === 'fuel') fuelAlert(u, r);
      }
      return { id: r['รหัส'] };
    },
    async remove(u, p) {
      need(u, p.table, 'del');
      if (p.table === 'users') { if (p.id === u.id) throw err('ลบบัญชีของตัวเองไม่ได้'); await D.userRemove(p.id); return true; }
      await D.remove(p.table, p.id); return true;
    },
    async returnVehicle(u, p) {
      const r = await D.find('usage', p.id); if (!r) throw err('ไม่พบรายการ');
      if (u.role === 'user' && r['ผู้บันทึก'] !== u.name && r['ผู้ขอใช้'] !== u.name) throw err('บันทึกคืนรถได้เฉพาะรายการของตัวเอง');
      if (N(p.mile) < N(r['ไมล์ออก'])) throw err('ไมล์กลับต้องไม่น้อยกว่าไมล์ออก');
      const patch = { 'วันที่กลับ': p.date || todayStr(), 'เวลากลับ': p.time || nowStr().slice(11, 16), 'ไมล์กลับ': N(p.mile), 'สถานะ': 'เสร็จสิ้น' };
      if (p.note) patch['หมายเหตุ'] = p.note;
      const done = await D.update('usage', p.id, patch, u);
      line('คืนรถ ' + done['ทะเบียน'], flexUsage(done, true), 'การใช้รถ');
      return true;
    },
    async borrowStatus(u, p) {
      const b = await D.find('borrowing', p.id); if (!b) throw err('ไม่พบรายการ');
      const st = String(p.status); if (!FLOW.includes(st)) throw err('สถานะไม่ถูกต้อง');
      const own = b['ผู้บันทึก'] === u.name || b['ผู้ขอยืม'] === u.name;
      if (!(st === 'ยกเลิก' && own && b['สถานะ'] === 'รอรับเรื่อง')) needRole(u, MGR);
      const patch = { 'สถานะ': st };
      if (u.role !== 'user' && !b['ผู้รับเรื่อง']) patch['ผู้รับเรื่อง'] = u.name;
      if (st === 'คืนเสร็จสิ้น') patch['วันที่คืนจริง'] = todayStr();
      if (p.note) patch['หมายเหตุ'] = p.note;
      const r = await D.update('borrowing', p.id, patch, u);
      line(st + ': ' + r['ชื่ออุปกรณ์'], flexBorrow(r, st), 'ยืม-คืน');
      return true;
    },
    async bookingStatus(u, p) {
      needRole(u, MGR);
      if (!['อนุมัติแล้ว', 'ไม่อนุมัติ', 'ยกเลิก', 'รออนุมัติ'].includes(p.status)) throw err('สถานะไม่ถูกต้อง');
      const patch = { 'สถานะ': p.status, 'ผู้อนุมัติ': u.name }; if (p.note) patch['หมายเหตุ'] = p.note;
      const r = await D.update('booking', p.id, patch, u);
      line('จองรถ ' + p.status + ' ' + r['ทะเบียน'], flexBooking(r), 'จองรถ');
      return true;
    },
    async changePassword(u, p) {
      if (String(p.newPw || '').length < 8) throw err('รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร');
      await D.changePassword(p.oldPw, p.newPw); return true;
    },
    async settingsSave(u, p) {
      needRole(u, ADM);
      for (const k of Object.keys(p.values || {})) await D.update('settings', k, { Value: String(p.values[k]) }, u);
      return true;
    },
    async settingsInfo(u) { needRole(u, ADM); return D.info(); },
    async lineTest(u) {
      needRole(u, ADM);
      const r = await line('ทดสอบการเชื่อมต่อ LINE', flexSimple('ทดสอบการเชื่อมต่อ', 'ระบบส่งข้อความเข้ากลุ่มได้แล้ว', '#15803d'), 'ทดสอบระบบ', true);
      if (!r.ok) throw err('ส่งไม่สำเร็จ: ' + (r.msg || ''));
      return true;
    },
    async runDailyCheck(u) { needRole(u, ADM); return D.dailyCheck(); },
    async resetDemo(u) { needRole(u, ADM); if (D.reset) await D.reset(); return true; }
  };

  async function fuelAlert(u, f) {
    try {
      const all = await D.listAll(u); const ym = String(f['วันที่'] || todayStr()).slice(0, 7);
      const used = (all.fuel || []).filter(x => x['ทะเบียน'] === f['ทะเบียน'] && String(x['วันที่']).slice(0, 7) === ym).reduce((s, x) => s + N(x['จำนวนลิตร']), 0);
      const q = (all.fuelQuota || []).find(x => x['ทะเบียน'] === f['ทะเบียน'] && N(x['เดือน']) === N(ym.slice(5)) && N(x['ปี(พ.ศ.)']) === N(ym.slice(0, 4)) + 543);
      const quota = q ? N(q['โควต้า(ลิตร)']) : N(SETTINGS.FUEL_QUOTA_DEFAULT);
      if (!quota) return;
      const pct = used / quota * 100;
      if (pct >= N(SETTINGS.FUEL_ALERT_PERCENT || 80)) line('น้ำมันใกล้หมดโควต้า ' + f['ทะเบียน'], flexSimple('⛽ ใช้น้ำมันเกิน ' + Math.round(pct) + '% ของโควต้า', f['ทะเบียน'] + ' ใช้ไป ' + used.toFixed(1) + ' / ' + quota + ' ลิตร เดือนนี้', pct >= 100 ? '#be123c' : '#c2410c'), 'น้ำมัน');
    } catch (e) { /* ไม่ขัดการบันทึก */ }
  }

  window.API = {
    mode: D.mode,
    async restore() { return D.restore(); },
    async login(u, p) { return D.login(u, p); },
    async call(action, p) {
      const fnc = A[action]; if (!fnc) throw err('ไม่รู้จักคำสั่ง ' + action);
      const u = D.user();
      return fnc(u, p || {});
    }
  };
})();
