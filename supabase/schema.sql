-- =====================================================================
--  ระบบบริหารยานพาหนะ + ยืม-คืนอุปกรณ์ ปภ.นราธิวาส : โครงสร้างฐานข้อมูล Supabase
--  วิธีใช้: Supabase Dashboard → SQL Editor → New query → วางทั้งไฟล์ → Run
--  (รันซ้ำได้ ไม่ลบข้อมูลเดิม)
--
--  แนวคิด
--  - ข้อมูลทุกโมดูลอยู่ในตาราง records (tbl = ชื่อโมดูล, data = jsonb คอลัมน์ภาษาไทย)
--  - profiles เก็บบทบาทผู้ใช้ (admin / manager / user) ผูกกับ Supabase Auth
--  - สิทธิ์ทั้งหมดบังคับที่ฐานข้อมูลด้วย Row Level Security
--  - trigger ใส่ค่าที่ระบบกำหนด (รหัส ผู้บันทึก สถานะเริ่มต้น) อัปเดตสถานะรถ/อุปกรณ์
--    และเขียน Audit Log ทุกครั้งที่เพิ่ม แก้ไข ลบ
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- ตาราง ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique not null,
  full_name text not null default '',
  position text not null default '',
  dept text not null default '',
  phone text not null default '',
  email text not null default '',
  role text not null default 'user' check (role in ('admin', 'manager', 'user')),
  status text not null default 'ใช้งาน',
  last_login timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.records (
  id text primary key,
  tbl text not null,
  data jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists records_tbl_idx on public.records (tbl);
create index if not exists records_plate_idx on public.records ((data ->> 'ทะเบียน')) where tbl in ('vehicles', 'usage', 'booking');

-- ---------- ฟังก์ชันช่วย ----------
create or replace function public.bkk_now() returns text language sql stable as $$
  select to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI:SS')
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and status = 'ใช้งาน'
$$;

create or replace function public.my_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select full_name from public.profiles where id = auth.uid()), 'system')
$$;

-- ใครทำอะไรได้กับโมดูลไหน (ต้องตรงกับ TABLES ใน js/engine.js)
create or replace function public.perm(t text, op text) returns text[]
language sql immutable as $$
  select case
    when t in ('vehicles', 'equipment', 'categories', 'drivers', 'departments', 'fuel', 'fuelQuota') then
      case op when 'read' then case when t in ('fuel', 'fuelQuota') then array['admin', 'manager'] else array['admin', 'manager', 'user'] end
              else array['admin'] end
    when t in ('usage', 'booking', 'inspection', 'borrowing') then
      case op when 'read' then array['admin', 'manager', 'user'] when 'create' then array['admin', 'manager', 'user']
              when 'edit' then array['admin', 'manager'] else array['admin'] end
    when t = 'maintenance' then
      case op when 'read' then array['admin', 'manager', 'user'] when 'del' then array['admin'] else array['admin', 'manager'] end
    when t = 'notifications' then case op when 'read' then array['admin', 'manager'] when 'del' then array['admin'] else array[]::text[] end
    when t = 'audit' then case op when 'read' then array['admin'] else array[]::text[] end
    when t = 'settings' then case op when 'read' then array['admin', 'manager', 'user'] when 'edit' then array['admin'] else array[]::text[] end
    else array[]::text[]
  end
$$;

create or replace function public.audit(action text, detail text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.records (id, tbl, data, created_by) values (
    'LOG' || to_char(clock_timestamp(), 'YYMMDDHH24MISSUS') || floor(random() * 90 + 10)::text, 'audit',
    jsonb_build_object('วันเวลา', public.bkk_now(), 'ผู้ใช้', public.my_name(), 'บทบาท', coalesce(public.my_role(), '-'),
      'การดำเนินการ', action, 'รายละเอียด', left(coalesce(detail, ''), 500)),
    auth.uid());
end $$;

-- เรียกจากหน้าเว็บตอนเข้า/ออกระบบ
create or replace function public.log_event(action text, detail text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is null then raise exception 'บัญชีนี้ถูกปิดการใช้งาน'; end if;
  if action not in ('เข้าสู่ระบบ', 'ออกจากระบบ', 'เปลี่ยนรหัสผ่าน') then raise exception 'ไม่อนุญาต'; end if;
  if action = 'เข้าสู่ระบบ' then update public.profiles set last_login = now() where id = auth.uid(); end if;
  perform public.audit(action, detail);
end $$;

-- รายชื่อผู้ใช้แบบย่อสำหรับ dropdown (ไม่มีข้อมูลลับ)
create or replace function public.people() returns table (name text, dept text, role text)
language sql stable security definer set search_path = public as $$
  select full_name, dept, role from public.profiles where status = 'ใช้งาน' and public.my_role() is not null order by full_name
$$;

-- ---------- อัปเดตรถ/อุปกรณ์ (ผลข้างเคียงของการบันทึก) ----------
create or replace function public.set_vehicle(plate text, st text, mile numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.records set
    data = data
      || case when st is null then '{}'::jsonb else jsonb_build_object('สถานะ', st) end
      || case when mile is null or mile < coalesce(nullif(data ->> 'เลขไมล์ปัจจุบัน', '')::numeric, 0) then '{}'::jsonb
              else jsonb_build_object('เลขไมล์ปัจจุบัน', mile) end,
    updated_at = now()
  where tbl = 'vehicles' and data ->> 'ทะเบียน' = plate;
end $$;

create or replace function public.set_equipment(eid text, st text, only_if_borrowed boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.records set data = data || jsonb_build_object('สถานะ', st), updated_at = now()
  where tbl = 'equipment' and id = eid and (not only_if_borrowed or data ->> 'สถานะ' = 'ถูกยืม');
end $$;

create or replace function public.num(j jsonb, k text) returns numeric language sql immutable as $$
  select case when coalesce(j ->> k, '') ~ '^-?[0-9]+(\.[0-9]+)?$' then (j ->> k)::numeric else null end
$$;

-- ---------- trigger ก่อนบันทึก: ค่าที่ระบบกำหนด + ตรวจสิทธิ์ละเอียด ----------
create or replace function public.records_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := public.my_role(); items text[] := array['น้ำมันเครื่อง','น้ำหล่อเย็น','ผ้าเบรค','ยาง','ไฟส่องสว่าง','แอร์','ระบบเบรค','แบตเตอรี่'];
  k text; ok boolean := true;
begin
  new.updated_at := now();
  if new.tbl in ('audit', 'notifications') then return new; end if;
  if new.tbl = 'settings' then new.data := new.data || jsonb_build_object('Key', new.id); return new; end if;
  new.data := new.data || jsonb_build_object('รหัส', new.id);
  if new.tbl not in ('categories', 'departments', 'fuelQuota') then
    new.data := new.data || jsonb_build_object('วันที่บันทึก', public.bkk_now());
  end if;

  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    if new.tbl in ('usage', 'booking', 'borrowing', 'fuel') then new.data := new.data || jsonb_build_object('ผู้บันทึก', public.my_name()); end if;
    if new.tbl = 'usage' then new.data := new.data || '{"สถานะ":"อยู่ระหว่างใช้งาน","วันที่กลับ":"","เวลากลับ":"","ไมล์กลับ":"","ระยะทาง(กม.)":""}'::jsonb; end if;
    if new.tbl = 'booking' then new.data := new.data || '{"สถานะ":"รออนุมัติ","ผู้อนุมัติ":""}'::jsonb; end if;
    if new.tbl = 'borrowing' then
      new.data := new.data || jsonb_build_object('สถานะ', 'รอรับเรื่อง', 'ผู้รับเรื่อง', '', 'วันที่คืนจริง', '',
        'วันที่ขอยืม', to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD'));
    end if;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if new.tbl in ('usage', 'booking', 'borrowing', 'fuel') then new.data := new.data || jsonb_build_object('ผู้บันทึก', coalesce(old.data ->> 'ผู้บันทึก', '')); end if;
    -- ผู้ใช้ทั่วไปแก้ได้เฉพาะ: คืนรถของตัวเอง / ยกเลิกคำขอยืมของตัวเองที่ยังรอรับเรื่อง
    if r = 'user' then
      if new.tbl = 'usage' then
        ok := old.data ->> 'สถานะ' = 'อยู่ระหว่างใช้งาน' and new.data ->> 'สถานะ' = 'เสร็จสิ้น'
          and (old.data - array['วันที่กลับ','เวลากลับ','ไมล์กลับ','ระยะทาง(กม.)','สถานะ','หมายเหตุ','วันที่บันทึก']) = (new.data - array['วันที่กลับ','เวลากลับ','ไมล์กลับ','ระยะทาง(กม.)','สถานะ','หมายเหตุ','วันที่บันทึก']);
      elsif new.tbl = 'borrowing' then
        ok := old.data ->> 'สถานะ' = 'รอรับเรื่อง' and new.data ->> 'สถานะ' = 'ยกเลิก'
          and (old.data - array['สถานะ','หมายเหตุ','วันที่บันทึก','ผู้รับเรื่อง']) = (new.data - array['สถานะ','หมายเหตุ','วันที่บันทึก','ผู้รับเรื่อง']);
      end if;
      if not ok then raise exception 'คุณไม่มีสิทธิ์แก้ไขรายการนี้'; end if;
    end if;
  end if;

  if new.tbl = 'usage' and public.num(new.data, 'ไมล์กลับ') is not null then
    if public.num(new.data, 'ไมล์กลับ') < coalesce(public.num(new.data, 'ไมล์ออก'), 0) then raise exception 'ไมล์กลับต้องไม่น้อยกว่าไมล์ออก'; end if;
    new.data := new.data || jsonb_build_object('ระยะทาง(กม.)', public.num(new.data, 'ไมล์กลับ') - coalesce(public.num(new.data, 'ไมล์ออก'), 0));
  end if;
  if new.tbl = 'fuel' then
    new.data := new.data || jsonb_build_object('จำนวนเงิน', round(coalesce(public.num(new.data, 'จำนวนลิตร'), 0) * coalesce(public.num(new.data, 'ราคา/ลิตร'), 0), 2));
  end if;
  if new.tbl = 'inspection' then
    new.data := new.data || jsonb_build_object('ผลตรวจ', case when exists (select 1 from unnest(items) i where coalesce(nullif(new.data ->> i, ''), 'ปกติ') <> 'ปกติ') then 'ต้องซ่อม' else 'ผ่าน' end);
  end if;
  return new;
end $$;

-- ---------- trigger หลังบันทึก: อัปเดตรถ/อุปกรณ์ + Audit Log ----------
create or replace function public.records_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare names jsonb := '{"vehicles":"รถทั้งหมด","usage":"การใช้รถ","booking":"จองรถล่วงหน้า","maintenance":"บำรุงรักษา","fuel":"น้ำมัน","fuelQuota":"โควต้าน้ำมัน","inspection":"ตรวจสภาพรถ","equipment":"อุปกรณ์","categories":"หมวดอุปกรณ์","borrowing":"ยืม-คืน","drivers":"พนักงานขับรถ","departments":"หน่วยงาน","settings":"ตั้งค่าระบบ","notifications":"ประวัติแจ้งเตือน"}';
  rec public.records; label text; st text; ost text;
begin
  rec := case when tg_op = 'DELETE' then old else new end;
  if rec.tbl = 'audit' or (rec.tbl = 'notifications' and tg_op = 'INSERT') then return null; end if;
  label := coalesce(rec.data ->> 'ทะเบียน', rec.data ->> 'ชื่ออุปกรณ์', rec.data ->> 'ชื่อ-นามสกุล', rec.data ->> 'ชื่อหน่วยงาน', rec.data ->> 'ชื่อหมวด', '');

  if tg_op = 'INSERT' and rec.tbl = 'usage' then
    perform public.set_vehicle(rec.data ->> 'ทะเบียน', 'กำลังใช้งาน', public.num(rec.data, 'ไมล์ออก'));
  elsif tg_op = 'UPDATE' and rec.tbl = 'usage' and old.data ->> 'สถานะ' = 'อยู่ระหว่างใช้งาน' and new.data ->> 'สถานะ' = 'เสร็จสิ้น' then
    perform public.set_vehicle(rec.data ->> 'ทะเบียน', 'พร้อมใช้งาน', public.num(rec.data, 'ไมล์กลับ'));
  elsif tg_op = 'INSERT' and rec.tbl = 'maintenance' then
    perform public.set_vehicle(rec.data ->> 'ทะเบียน', null, public.num(rec.data, 'ไมล์ขณะซ่อม'));
  elsif tg_op = 'UPDATE' and rec.tbl = 'borrowing' then
    st := new.data ->> 'สถานะ'; ost := old.data ->> 'สถานะ';
    if st is distinct from ost then
      if st = 'อยู่ระหว่างยืม' then perform public.set_equipment(rec.data ->> 'รหัสอุปกรณ์', 'ถูกยืม', false);
      elsif st = 'คืนเสร็จสิ้น' then perform public.set_equipment(rec.data ->> 'รหัสอุปกรณ์', 'พร้อมใช้งาน', false);
      elsif st = 'ยกเลิก' then perform public.set_equipment(rec.data ->> 'รหัสอุปกรณ์', 'พร้อมใช้งาน', true);
      end if;
      perform public.audit('เปลี่ยนสถานะยืม-คืน', rec.id || ' → ' || st);
      return null;
    end if;
  end if;

  perform public.audit(
    case tg_op when 'INSERT' then 'เพิ่ม ' when 'UPDATE' then 'แก้ไข ' else 'ลบ ' end || coalesce(names ->> rec.tbl, rec.tbl),
    rec.id || ' ' || label);
  return null;
end $$;

drop trigger if exists records_before on public.records;
create trigger records_before before insert or update on public.records for each row execute function public.records_before();
drop trigger if exists records_after on public.records;
create trigger records_after after insert or update or delete on public.records for each row execute function public.records_after();

-- ---------- สร้างโปรไฟล์อัตโนมัติเมื่อมีผู้ใช้ใหม่ใน Auth ----------
-- ผู้ใช้คนแรกของระบบได้บทบาท admin อัตโนมัติ
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- คนอื่นที่สมัครเองจะถูกปิดใช้งานไว้ก่อน (admin เพิ่มผู้ใช้ผ่านหน้า "ผู้ใช้งานระบบ" ซึ่งเปิดใช้งานให้เอง)
  insert into public.profiles (id, username, full_name, email, role, status)
  values (new.id, split_part(new.email, '@', 1), split_part(new.email, '@', 1), new.email,
          case when exists (select 1 from public.profiles) then 'user' else 'admin' end,
          case when exists (select 1 from public.profiles) then 'ปิดใช้งาน' else 'ใช้งาน' end)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- Row Level Security ----------
alter table public.records enable row level security;
alter table public.profiles enable row level security;

drop policy if exists rec_select on public.records;
create policy rec_select on public.records for select to authenticated using (public.my_role() = any (public.perm(tbl, 'read')));
drop policy if exists rec_insert on public.records;
create policy rec_insert on public.records for insert to authenticated with check (public.my_role() = any (public.perm(tbl, 'create')));
drop policy if exists rec_update on public.records;
create policy rec_update on public.records for update to authenticated
  using (public.my_role() = any (public.perm(tbl, 'edit'))
         or (public.my_role() = 'user' and created_by = auth.uid() and tbl in ('usage', 'borrowing'))
         or (public.my_role() = 'user' and tbl = 'usage' and data ->> 'ผู้ขอใช้' = public.my_name())
         or (public.my_role() = 'user' and tbl = 'borrowing' and data ->> 'ผู้ขอยืม' = public.my_name()))
  with check (public.my_role() is not null);
drop policy if exists rec_delete on public.records;
create policy rec_delete on public.records for delete to authenticated using (public.my_role() = any (public.perm(tbl, 'del')));

drop policy if exists prof_select on public.profiles;
create policy prof_select on public.profiles for select to authenticated using (id = auth.uid() or public.my_role() = 'admin');
drop policy if exists prof_update on public.profiles;
create policy prof_update on public.profiles for update to authenticated using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
-- การเพิ่ม/ลบผู้ใช้ทำผ่าน Edge Function admin-users เท่านั้น

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.records to authenticated;
grant select, update on public.profiles to authenticated;
grant execute on function public.log_event(text, text), public.people(), public.my_role() to authenticated;
revoke execute on function public.audit(text, text), public.set_vehicle(text, text, numeric), public.set_equipment(text, text, boolean) from public, anon, authenticated;

-- ---------- ค่าระบบเริ่มต้น ----------
insert into public.records (id, tbl, data) values
  ('SYSTEM_NAME', 'settings', '{"Key":"SYSTEM_NAME","Value":"ระบบบริหารยานพาหนะและยืม-คืนอุปกรณ์","คำอธิบาย":"ชื่อระบบ (แสดงบนหัวเว็บ)"}'),
  ('ORG_NAME', 'settings', '{"Key":"ORG_NAME","Value":"สำนักงานป้องกันและบรรเทาสาธารณภัยจังหวัดนราธิวาส","คำอธิบาย":"ชื่อหน่วยงาน"}'),
  ('ORG_SHORT', 'settings', '{"Key":"ORG_SHORT","Value":"ปภ.นราธิวาส","คำอธิบาย":"ชื่อย่อหน่วยงาน"}'),
  ('LINE_NOTIFY_ON', 'settings', '{"Key":"LINE_NOTIFY_ON","Value":"true","คำอธิบาย":"เปิด/ปิดแจ้งเตือน LINE (true/false)"}'),
  ('BORROW_DAYS_DEFAULT', 'settings', '{"Key":"BORROW_DAYS_DEFAULT","Value":"7","คำอธิบาย":"จำนวนวันยืมเริ่มต้น"}'),
  ('FUEL_QUOTA_DEFAULT', 'settings', '{"Key":"FUEL_QUOTA_DEFAULT","Value":"200","คำอธิบาย":"โควต้าน้ำมันเริ่มต้น (ลิตร/คัน/เดือน)"}'),
  ('FUEL_ALERT_PERCENT', 'settings', '{"Key":"FUEL_ALERT_PERCENT","Value":"80","คำอธิบาย":"แจ้งเตือนเมื่อใช้น้ำมันเกิน % ของโควต้า"}'),
  ('LICENSE_ALERT_DAYS', 'settings', '{"Key":"LICENSE_ALERT_DAYS","Value":"30","คำอธิบาย":"แจ้งเตือนใบขับขี่ใกล้หมดอายุล่วงหน้า (วัน)"}')
on conflict (id) do nothing;
