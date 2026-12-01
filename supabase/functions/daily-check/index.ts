// ตรวจรายวัน: อุปกรณ์เลยกำหนดคืน + ใบขับขี่ใกล้หมดอายุ แล้วแจ้ง LINE
// เรียกได้ 2 แบบ: admin กด "ตรวจตอนนี้" ในหน้าตั้งค่า หรือ Supabase Cron ส่ง header x-cron-secret
import { admin, audit, bkkNow, caller, cors, json, pushLine, setting } from '../_shared/common.ts';

const bubble = (title: string, msg: string, color: string) => ({
  type: 'bubble', size: 'mega',
  header: { type: 'box', layout: 'vertical', backgroundColor: color, paddingAll: '18px', contents: [
    { type: 'text', text: title, color: '#ffffff', size: 'lg', weight: 'bold', wrap: true },
    { type: 'text', text: 'แจ้งเตือนอัตโนมัติรายวัน', color: '#ffffffcc', size: 'xs', margin: 'sm' }] },
  body: { type: 'box', layout: 'vertical', paddingAll: '18px', contents: [
    { type: 'box', layout: 'vertical', backgroundColor: '#f1f1ec', cornerRadius: '12px', paddingAll: '14px', contents: [
      { type: 'text', text: msg, size: 'md', weight: 'bold', color: '#171a1f', wrap: true }] }] },
  footer: { type: 'box', layout: 'horizontal', paddingAll: '10px', backgroundColor: '#ffc533', contents: [
    { type: 'text', text: bkkNow().slice(0, 16), size: 'xxs', color: '#171a1f', align: 'end' }] },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = admin();
    const secret = Deno.env.get('CRON_SECRET');
    const fromCron = !!secret && req.headers.get('x-cron-secret') === secret;
    const me = fromCron ? null : await caller(req, db);
    if (!fromCron && (!me || me.role !== 'admin')) return json({ error: 'คุณไม่มีสิทธิ์ทำรายการนี้' }, 403);

    const today = bkkNow().slice(0, 10);
    const lineOn = (await setting(db, 'LINE_NOTIFY_ON')) === 'true';
    let overdue = 0;
    const { data: borrows } = await db.from('records').select('id,data').eq('tbl', 'borrowing');
    for (const b of borrows || []) {
      const d = b.data;
      if (['อยู่ระหว่างยืม', 'ครบกำหนดคืน'].includes(d['สถานะ']) && d['วันที่ครบกำหนด'] && d['วันที่ครบกำหนด'] <= today) {
        if (d['สถานะ'] !== 'ครบกำหนดคืน') await db.from('records').update({ data: { ...d, 'สถานะ': 'ครบกำหนดคืน' } }).eq('id', b.id);
        if (lineOn) await pushLine(db, 'ครบกำหนดคืน: ' + d['ชื่ออุปกรณ์'], bubble('⏰ ครบกำหนดคืนอุปกรณ์', `${d['ชื่ออุปกรณ์']} × ${d['จำนวน'] || 1}\nผู้ยืม ${d['ผู้ขอยืม']} (${d['หน่วยงาน'] || '-'})\nครบกำหนด ${d['วันที่ครบกำหนด']}`, '#be123c'), 'แจ้งเตือนครบกำหนด');
        overdue++;
      }
    }
    const days = Number(await setting(db, 'LICENSE_ALERT_DAYS')) || 30;
    const limit = new Date(Date.now() + 7 * 3600_000 + days * 86400_000).toISOString().slice(0, 10);
    const { data: drivers } = await db.from('records').select('data').eq('tbl', 'drivers');
    let lic = 0;
    for (const r of drivers || []) {
      const d = r.data, exp = String(d['วันหมดอายุ'] || '');
      if (d['สถานะ'] === 'ปฏิบัติงาน' && exp && exp <= limit) {
        if (lineOn) await pushLine(db, 'ใบขับขี่ใกล้หมดอายุ ' + d['ชื่อ-นามสกุล'], bubble(exp < today ? '🪪 ใบขับขี่หมดอายุแล้ว' : '🪪 ใบขับขี่ใกล้หมดอายุ', `${d['ชื่อ-นามสกุล']}\nหมดอายุ ${exp}`, exp < today ? '#be123c' : '#c2410c'), 'ใบขับขี่');
        lic++;
      }
    }
    await audit(db, me, 'ตรวจรายวัน', `ครบกำหนดคืน ${overdue} รายการ, ใบขับขี่ ${lic} คน`);
    return json({ overdue, license: lic });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
