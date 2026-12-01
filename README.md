# ระบบบริหารยานพาหนะ + ยืม-คืนอุปกรณ์ (ปภ.นราธิวาส)

เว็บแอปเขียนด้วย HTML/JavaScript ล้วน ใช้ **GitHub Pages** เป็นเว็บโฮสต์ และใช้ **Supabase** (ฟรี) เป็นฐานข้อมูลและระบบล็อกอิน
ใช้ได้ทั้งบนมือถือและคอมพิวเตอร์ หน้าตาใช้ชุดสีเดียวกับ naraflood.com คือพื้นเทาอุ่น การ์ดขาว ปุ่มดำ เมนูที่เลือกเป็นสีเหลือง และใช้ฟอนต์ Anuphan

```
index.html            หน้าเว็บทั้งหมด (16 โมดูล)
config.js             ใส่ URL / anon key ของ Supabase  (เว้นว่าง = โหมดทดลอง)
js/engine.js          ชั้นข้อมูล: เชื่อม Supabase หรือเก็บในเบราว์เซอร์ (โหมดทดลอง)
js/seed.js            ข้อมูลตัวอย่างของโหมดทดลอง
supabase/schema.sql   โครงสร้างฐานข้อมูล + สิทธิ์ (Row Level Security) + trigger + Audit Log
supabase/seed.sql     ข้อมูลตัวอย่าง (ไม่บังคับ)
supabase/functions/   Edge Functions: admin-users, line-notify, daily-check
```

## โหมดทดลอง (ไม่ต้องตั้งค่าอะไร)
ถ้า `config.js` ยังว่าง เว็บจะทำงานแบบโหมดทดลอง ข้อมูลตัวอย่างจะเก็บไว้ในเบราว์เซอร์เครื่องนั้นเครื่องเดียว
เข้าระบบด้วย `admin`, `manager` หรือ `staff` รหัส `demo1234`
ถ้าจะล้างข้อมูลทดลอง ให้ไปที่ ตั้งค่าระบบ → "ล้างข้อมูลทดลอง"

---

## ติดตั้งใช้งานจริง (ประมาณ 20 นาที)

### 1) เปิดเว็บบน GitHub Pages
1. ที่ repo นี้ ไปที่ **Settings → General → Danger Zone → Change visibility → Public**
   (GitHub Pages ฟรีใช้ได้เฉพาะ repo แบบ public ไม่ต้องห่วงเรื่องข้อมูล เพราะข้อมูลอยู่ใน Supabase ไม่ได้อยู่ใน repo)
2. ไปที่ **Settings → Pages → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**
3. รอประมาณ 1 นาที จะได้ลิงก์ `https://<ชื่อบัญชี>.github.io/nara-dpm-backoffice/`

### 2) สร้างฐานข้อมูล Supabase
1. สมัครที่ https://supabase.com (เข้าด้วยบัญชี GitHub ได้) แล้วกด **New project**
   ตั้งชื่อ เช่น `nara-dpm-backoffice` และเลือก Region **Southeast Asia (Singapore)**
2. ไปที่ **SQL Editor → New query** แล้ววางเนื้อหาไฟล์ `supabase/schema.sql` ทั้งไฟล์ → กด **Run**
3. (ไม่บังคับ) ถ้าอยากได้ข้อมูลตัวอย่าง ให้วาง `supabase/seed.sql` → **Run** (ภายหลังลบหรือแก้ได้จากหน้าเว็บ)
4. ไปที่ **Authentication → Sign In / Providers → Email**
   - ปิด **Confirm email**
   - ปิด **Allow new users to sign up** เพื่อไม่ให้คนนอกสมัครเองได้
5. ไปที่ **Authentication → Users → Add user → Create new user**
   - Email: `admin@backoffice.local`
   - ตั้งรหัสผ่าน (อย่างน้อย 8 ตัว) แล้วติ๊ก Auto Confirm
   - ผู้ใช้คนแรกของระบบจะได้สิทธิ์ **admin** อัตโนมัติ และเข้าระบบด้วยชื่อผู้ใช้ `admin`

### 3) ใส่ค่าเชื่อมต่อใน config.js
1. ใน Supabase ไปที่ **Project Settings → API** แล้วคัดลอก **Project URL** และ **anon public key**
2. ใน GitHub เปิดไฟล์ `config.js` → กดรูปดินสอ ✏️ → ใส่ค่าทั้งสอง → **Commit changes**
   ```js
   SUPABASE_URL: 'https://xxxx.supabase.co',
   SUPABASE_ANON_KEY: 'eyJhbGciOi...',
   ```
   anon key เปิดเผยได้ เพราะสิทธิ์ทุกอย่างถูกบังคับไว้ที่ฐานข้อมูล
   ⚠️ **ห้ามใส่ `service_role` key ลงในไฟล์ใดๆ ใน repo เด็ดขาด**
3. รอ Pages อัปเดตประมาณ 1 นาที แล้วเปิดเว็บ → เข้าระบบด้วย `admin` และรหัสผ่านที่ตั้งไว้

### 4) ติดตั้ง Edge Functions (สำหรับจัดการผู้ใช้ และแจ้งเตือน LINE)
ต้องติดตั้ง [Supabase CLI](https://supabase.com/docs/guides/cli) ในคอมพิวเตอร์ แล้วรันในโฟลเดอร์ repo นี้
```bash
supabase login
supabase link --project-ref <project-ref>        # ดูได้จาก Project URL: https://<project-ref>.supabase.co
supabase functions deploy admin-users
supabase functions deploy line-notify
supabase functions deploy daily-check --no-verify-jwt
```
ถ้าไม่ได้ติดตั้ง `admin-users` หน้า "ผู้ใช้งานระบบ" จะเพิ่มผู้ใช้ไม่ได้ ระหว่างนั้นให้เพิ่มผู้ใช้ที่ Supabase → Authentication → Add user แทน (ใช้อีเมลรูปแบบ `<ชื่อผู้ใช้>@backoffice.local`) แล้วให้ admin เปิดใช้งานและกำหนดบทบาทในหน้าเว็บ

### 5) แจ้งเตือน LINE (Flex Card เข้ากลุ่ม)
ระบบนี้ใช้ LINE Messaging API เพราะ LINE Notify ปิดบริการไปแล้ว
1. สร้าง LINE Official Account และเปิดใช้ Messaging API ที่ https://developers.line.biz/console/
2. กด Issue **Channel access token (long-lived)**
3. เปิดตั้งค่า "Allow bot to join group chats" แล้วเชิญบอทเข้ากลุ่ม LINE ของหน่วยงาน
4. หา **Group ID** (ขึ้นต้นด้วย `C`) ถ้าจะทดสอบส่งหาตัวเองก่อน ใช้ Your user ID (ขึ้นต้นด้วย `U`)
5. ใส่เป็น Secret ของ Supabase ทำได้ 2 ทาง: Dashboard → **Edge Functions → Secrets** หรือรันคำสั่ง
   ```bash
   supabase secrets set LINE_TOKEN=<channel access token> LINE_TARGET=<group id>
   ```
6. ในเว็บ เข้าด้วย admin → **ตั้งค่าระบบ** → กด **ส่งข้อความทดสอบ**

### 6) แจ้งเตือนอัตโนมัติทุกเช้า (ไม่บังคับ)
1. ตั้งรหัสลับสำหรับ cron: `supabase secrets set CRON_SECRET=<สุ่มข้อความยาวๆ>`
2. Supabase → **Integrations → Cron → Create job**
   - Schedule: `0 1 * * *` (01:00 UTC = 08:00 น. เวลาไทย)
   - Type: **HTTP Request** → POST `https://<project-ref>.supabase.co/functions/v1/daily-check`
   - Header: `x-cron-secret: <รหัสลับข้อ 1>`

---

## สิทธิ์ผู้ใช้ 3 ระดับ (บังคับที่ฐานข้อมูลด้วย Row Level Security)

| ทำอะไรได้ | User | Manager | Admin |
|---|:-:|:-:|:-:|
| บันทึกออกรถ-คืนรถ (เฉพาะของตัวเอง), จองรถ, ขอยืมอุปกรณ์/ยกเลิกคำขอของตัวเอง, ตรวจสภาพรถ | ✅ | ✅ | ✅ |
| อนุมัติจองรถ, รับเรื่อง/ส่งมอบ/รับคืนอุปกรณ์, บันทึกซ่อมบำรุง, ดูน้ำมัน/รายงาน/ประวัติแจ้งเตือน | | ✅ | ✅ |
| จัดการรถ น้ำมัน/โควต้า คลังอุปกรณ์ คนขับ หน่วยงาน ผู้ใช้ ตั้งค่า ลบข้อมูล ดู Audit Log | | | ✅ |

ฐานข้อมูลจะใส่ค่าบางอย่างเองโดยไม่เชื่อค่าที่ส่งมาจากหน้าเว็บ ได้แก่ รหัส ผู้บันทึก วันที่บันทึก สถานะเริ่มต้น ระยะทาง จำนวนเงินค่าน้ำมัน และผลตรวจสภาพ
นอกจากนี้ยังอัปเดตสถานะและเลขไมล์รถ อัปเดตสถานะอุปกรณ์ และเขียน Audit Log ทุกครั้งที่มีการเพิ่ม แก้ไข หรือลบข้อมูล

## 16 โมดูล
1. แดชบอร์ดรวม: กราฟค่าใช้จ่าย 6 เดือน และสัดส่วนการใช้รถแต่ละคัน
2. ข้อมูลรถทั้งหมด
3. บันทึกการใช้รถ: ดูแยกตามทะเบียน มีปุ่มออกรถและคืนรถ
4. จองรถล่วงหน้า: ตาราง 7 วัน กันการจองเวลาซ้อน และมีขั้นตอนอนุมัติ
5. บำรุงรักษา: มีสถิติ และเตือนเมื่อใกล้ถึงระยะเช็ค
6. การใช้น้ำมัน: โควต้าลิตรต่อเดือน พร้อมแถบแสดงที่เหลือ
7. ตรวจสภาพรถ: checklist 8 รายการ
8. คลังอุปกรณ์: รหัสครุภัณฑ์ มูลค่า หมวดหมู่
9. ยืม-คืนอุปกรณ์: workflow 7 สถานะ
10. พนักงานขับรถ: เตือนใบขับขี่ใกล้หมดอายุ
11. ผู้ใช้งานระบบ: 3 ระดับ
12. หน่วยงาน
13. รายงานสรุป: เลือกดูรายวัน รายเดือน หรือรายปี และสั่งพิมพ์ได้
14. ประวัติการแจ้งเตือน
15. ประวัติระบบ (Audit Log)
16. ตั้งค่าระบบ

ทุกตารางส่งออกเป็น Excel / CSV ได้

## ลืมรหัส admin
ถ้ายังมี admin คนอื่นเหลืออยู่ ให้คนนั้นไปที่หน้า "ผู้ใช้งานระบบ" แล้วตั้งรหัสผ่านใหม่ให้
ถ้าไม่มีเลย ให้ไปที่ Supabase → Authentication → Add user แล้วสร้างผู้ใช้ใหม่ เช่น `admin2@backoffice.local`
จากนั้นไปที่ Table Editor → `profiles` → แถวของผู้ใช้นั้น → ตั้ง `role` = `admin` และ `status` = `ใช้งาน`
