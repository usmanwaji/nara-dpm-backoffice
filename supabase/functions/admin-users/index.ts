// จัดการบัญชีผู้ใช้ (เพิ่ม/แก้ไข/ตั้งรหัสผ่าน/ลบ) เฉพาะ admin
import { admin, audit, caller, cors, json } from '../_shared/common.ts';

const DOMAIN = Deno.env.get('USER_EMAIL_DOMAIN') || 'backoffice.local';
const ROLES = ['admin', 'manager', 'user'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = admin();
    const me = await caller(req, db);
    if (!me || me.role !== 'admin') return json({ error: 'คุณไม่มีสิทธิ์ทำรายการนี้' }, 403);
    const body = await req.json();

    if (body.action === 'delete') {
      if (body.id === me.id) return json({ error: 'ลบบัญชีของตัวเองไม่ได้' }, 400);
      const { data: p } = await db.from('profiles').select('username').eq('id', body.id).maybeSingle();
      const { error } = await db.auth.admin.deleteUser(body.id);
      if (error) return json({ error: error.message }, 400);
      await audit(db, me, 'ลบ ผู้ใช้งาน', p?.username || body.id);
      return json({ ok: true });
    }

    if (body.action === 'save') {
      const u = body.user || {};
      const username = String(u.username || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,}$/.test(username)) return json({ error: 'ชื่อผู้ใช้ต้องเป็นภาษาอังกฤษ/ตัวเลข อย่างน้อย 3 ตัว' }, 400);
      if (u.password && String(u.password).length < 8) return json({ error: 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร' }, 400);
      const { data: dup } = await db.from('profiles').select('id').eq('username', username).maybeSingle();
      if (dup && dup.id !== u.id) return json({ error: 'ชื่อผู้ใช้นี้มีอยู่แล้ว' }, 400);
      const role = ROLES.includes(u.role) ? u.role : 'user';
      if (u.id === me.id && role !== 'admin') return json({ error: 'ลดสิทธิ์บัญชีของตัวเองไม่ได้' }, 400);

      let id = u.id as string | undefined;
      const email = `${username}@${DOMAIN}`;
      if (!id) {
        if (!u.password) return json({ error: 'กรุณากำหนดรหัสผ่าน' }, 400);
        const { data, error } = await db.auth.admin.createUser({ email, password: u.password, email_confirm: true });
        if (error) return json({ error: error.message }, 400);
        id = data.user.id;
      } else {
        const patch: Record<string, unknown> = { email, email_confirm: true };
        if (u.password) patch.password = u.password;
        const { error } = await db.auth.admin.updateUserById(id, patch);
        if (error) return json({ error: error.message }, 400);
      }
      const { error } = await db.from('profiles').upsert({
        id, username, full_name: u.full_name || username, position: u.position || '', dept: u.dept || '',
        phone: u.phone || '', email: u.email || '', role, status: u.status === 'ปิดใช้งาน' ? 'ปิดใช้งาน' : 'ใช้งาน',
      });
      if (error) return json({ error: error.message }, 400);
      await audit(db, me, (u.id ? 'แก้ไข' : 'เพิ่ม') + ' ผู้ใช้งาน', username + (u.password ? ' (ตั้งรหัสผ่าน)' : ''));
      return json({ ok: true, id });
    }
    return json({ error: 'ไม่รู้จักคำสั่ง' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
