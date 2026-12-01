// ส่ง Flex Message เข้ากลุ่ม LINE (เรียกจากหน้าเว็บหลังบันทึกรายการ)
import { admin, caller, cors, json, pushLine, setting } from '../_shared/common.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = admin();
    const me = await caller(req, db);
    if (!me) return json({ error: 'กรุณาเข้าสู่ระบบ' }, 401);
    const { alt, bubble, type, test } = await req.json();
    if (test && me.role !== 'admin') return json({ error: 'คุณไม่มีสิทธิ์ทำรายการนี้' }, 403);
    if (!test && (await setting(db, 'LINE_NOTIFY_ON')) !== 'true') return json({ ok: false, msg: 'ปิดการแจ้งเตือน' });
    if (typeof alt !== 'string' || !alt) return json({ error: 'ข้อมูลไม่ครบ' }, 400);
    if (bubble && JSON.stringify(bubble).length > 20000) return json({ error: 'ข้อความยาวเกินไป' }, 400);
    return json(await pushLine(db, alt, bubble || null, String(type || 'ทั่วไป')));
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
