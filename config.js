/* ตั้งค่าการเชื่อมต่อ Supabase
   - เว้นว่างไว้ = โหมดทดลอง (ข้อมูลตัวอย่างเก็บในเบราว์เซอร์ ใช้ดูหน้าตา/ทดลองระบบ)
   - ใส่ค่าจาก Supabase Dashboard → Project Settings → API (Project URL และ anon public key)
     anon key เปิดเผยได้ เพราะสิทธิ์ทั้งหมดถูกบังคับด้วย Row Level Security ในฐานข้อมูล
     ห้ามใส่ service_role key ในไฟล์นี้เด็ดขาด */
window.APP_CONFIG = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  // ผู้ใช้เข้าระบบด้วยชื่อผู้ใช้ ระบบจะแปลงเป็นอีเมล <ชื่อผู้ใช้>@USER_EMAIL_DOMAIN ใน Supabase Auth
  USER_EMAIL_DOMAIN: 'backoffice.local'
};
