# SANN Kiosk — Setup Guide

## ขั้นตอนที่ 1 — ติดตั้ง Node.js

ดาวน์โหลดจาก https://nodejs.org (เลือก LTS)
แล้วรัน:
```bash
node --version   # ควรได้ v20.x หรือสูงกว่า
npm --version
```

---

## ขั้นตอนที่ 2 — ติดตั้ง dependencies

```bash
cd "kiosk-app"
npm install
```

---

## ขั้นตอนที่ 3 — สร้าง Supabase project

1. ไปที่ https://supabase.com → **New project**
2. ตั้งชื่อ `sann-hostel`, เลือก Region ที่ใกล้ที่สุด (Singapore)
3. รอ project สร้างเสร็จ (~2 นาที)
4. ไปที่ **Settings → API** → copy:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY`

---

## ขั้นตอนที่ 4 — สร้าง database schema

1. ใน Supabase Dashboard → **SQL Editor**
2. เปิดไฟล์ `supabase/migrations/001_initial_schema.sql`
3. Copy ทั้งหมดวางใน SQL Editor แล้วกด **Run**

จะได้:
- tables: properties, rooms, beds, guests, bookings, lockers, payments
- seed data: SANN Thungsao Hostel + ห้อง + เตียง + locker 14 ตัว
- sample booking: BK-2026-04812 (สำหรับ test)

---

## ขั้นตอนที่ 5 — ตั้งค่า environment variables

```bash
cp .env.local.example .env.local
```

แก้ไขไฟล์ `.env.local`:
```
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

---

## ขั้นตอนที่ 6 — รันแบบ Development

```bash
npm run dev
```

เปิด http://localhost:3000

---

## ขั้นตอนที่ 7 — Deploy ขึ้น Vercel (ฟรี)

### 7a. Push ขึ้น GitHub ก่อน

1. ไปที่ https://github.com → **New repository** → ชื่อ `sann-kiosk`
2. รันใน terminal:
```bash
cd kiosk-app
git init
git add .
git commit -m "Initial kiosk app"
git remote add origin https://github.com/YOUR_USERNAME/sann-kiosk.git
git push -u origin main
```

### 7b. Deploy ไป Vercel

1. ไปที่ https://vercel.com → **Add New Project**
2. เลือก GitHub repo `sann-kiosk`
3. ใส่ Environment Variables (จาก .env.local ทั้ง 3 ตัว)
4. กด **Deploy**

Vercel จะให้ URL เช่น `https://sann-kiosk.vercel.app`

---

## ขั้นตอนที่ 8 — ตั้งค่า Supabase Row Level Security (สำคัญ!)

ใน Supabase → **Authentication → Policies** ให้เพิ่ม policy:

```sql
-- อนุญาตให้ service role เข้าถึงได้ทุกอย่าง (API routes ใช้ service role)
-- anon key อ่านได้แค่ rooms และ beds เท่านั้น

ALTER TABLE properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE beds ENABLE ROW LEVEL SECURITY;

CREATE POLICY "rooms_public_read" ON rooms FOR SELECT TO anon USING (active = true);
CREATE POLICY "beds_public_read" ON beds FOR SELECT TO anon USING (true);
CREATE POLICY "service_all" ON bookings TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_all_guests" ON guests TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_all_lockers" ON lockers TO service_role USING (true) WITH CHECK (true);
```

---

## Flow ของระบบ

```
Welcome (/)
  ├── Self Check-in
  │   ├── /kiosk/checkin/identify   → ค้นหา booking (ID / phone)
  │   ├── /kiosk/checkin/confirm    → ยืนยันข้อมูล
  │   ├── /kiosk/checkin/rules      → กฎบ้าน + ลายเซ็น
  │   └── /kiosk/checkin/locker     → รับรหัสล็อกเกอร์ (auto check-in)
  │
  └── Walk-in Booking
      ├── /kiosk/walkin/stay        → เลือกจำนวนคืน
      ├── /kiosk/walkin/room        → เลือกประเภทห้อง
      ├── /kiosk/walkin/bed         → เลือกเตียง
      ├── /kiosk/walkin/guest       → กรอกข้อมูล + passport
      ├── /kiosk/walkin/payment     → ชำระเงิน (PromptPay / card / cash)
      ├── /kiosk/walkin/rules       → กฎบ้าน + ลายเซ็น
      └── /kiosk/walkin/locker      → รับรหัสล็อกเกอร์
```

---

## Test ระบบ (ก่อน go-live)

1. เปิด http://localhost:3000
2. กด **Check in** → พิมพ์ `BK-2026-04812` → กด Find booking
3. ควรเห็น booking ของ Mira Tanaka
4. กด Continue → ยืนยันข้อมูล → เซ็นชื่อ → รับรหัสล็อกเกอร์

5. กลับ Welcome → กด **Walk-in** → ทำ flow ครบ → check-in

---

## ขั้นตอนถัดไป (Phase 2)

- [ ] Admin dashboard (ดูสถานะห้อง, รายได้)
- [ ] Housekeeping SOP mobile app
- [ ] iCal sync กับ Airbnb / Booking.com
- [ ] Real PromptPay QR (ผ่าน GB Prime Pay หรือ SCB API)
- [ ] LINE OA notification
- [ ] Sann Stay Hatyai property
