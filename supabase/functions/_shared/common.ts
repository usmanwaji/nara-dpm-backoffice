// ใช้ร่วมกันระหว่าง Edge Functions
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export const admin = (): SupabaseClient =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

export type Profile = { id: string; username: string; full_name: string; role: string; status: string; dept: string };

/** ตรวจ JWT ของผู้เรียก แล้วคืนโปรไฟล์ (ต้องเป็นบัญชีที่เปิดใช้งาน) */
export async function caller(req: Request, db: SupabaseClient): Promise<Profile | null> {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  if (!data?.user) return null;
  const { data: p } = await db.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
  return p && p.status === 'ใช้งาน' ? (p as Profile) : null;
}

export const bkkNow = () => new Date(Date.now() + 7 * 3600_000).toISOString().replace('T', ' ').slice(0, 19);
export const newId = (p: string) => p + bkkNow().replace(/\D/g, '').slice(2) + Math.floor(Math.random() * 900 + 100);

export async function audit(db: SupabaseClient, who: Profile | null, action: string, detail: string) {
  await db.from('records').insert({ id: newId('LOG'), tbl: 'audit', data: {
    'วันเวลา': bkkNow(), 'ผู้ใช้': who ? who.full_name : 'system', 'บทบาท': who ? who.role : '-', 'การดำเนินการ': action, 'รายละเอียด': detail.slice(0, 500) } });
}

export async function setting(db: SupabaseClient, key: string): Promise<string> {
  const { data } = await db.from('records').select('data').eq('id', key).eq('tbl', 'settings').maybeSingle();
  return data ? String(data.data.Value ?? '') : '';
}

/** ส่ง Flex Message เข้า LINE แล้วบันทึกลงประวัติแจ้งเตือน */
export async function pushLine(db: SupabaseClient, alt: string, bubble: unknown, type: string) {
  const token = Deno.env.get('LINE_TOKEN'), to = Deno.env.get('LINE_TARGET');
  const log: Record<string, string> = { 'วันเวลา': bkkNow(), 'ประเภท': type || 'ทั่วไป', 'หัวข้อ': alt, 'ข้อความ': alt, 'ช่องทาง': 'LINE OA (Flex)' };
  let ok = false, msg = '';
  if (!token || !to) { msg = 'ยังไม่ได้ตั้งค่า LINE_TOKEN / LINE_TARGET'; log['สถานะการส่ง'] = 'ไม่ได้ส่ง'; }
  else {
    const message = bubble ? { type: 'flex', altText: alt.slice(0, 400), contents: bubble } : { type: 'text', text: alt.slice(0, 2000) };
    const r = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ to, messages: [message] }),
    });
    ok = r.ok; msg = ok ? '' : (await r.text()).slice(0, 200);
    log['สถานะการส่ง'] = ok ? 'สำเร็จ' : 'ผิดพลาด ' + r.status;
  }
  log['หมายเหตุ'] = msg;
  await db.from('records').insert({ id: newId('NT'), tbl: 'notifications', data: log });
  return { ok, msg };
}
