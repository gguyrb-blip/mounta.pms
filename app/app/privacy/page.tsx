import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: { absolute: 'ประกาศความเป็นส่วนตัว · Privacy Notice — SANN' },
  description: 'ประกาศความเป็นส่วนตัวของ SANN Stay Hatyai และ SANN Thungsao Hostel (PDPA · ตม.30 · ร.ร.4) / Privacy Notice for SANN properties.',
  // The root layout hides the whole app from search. This page is the
  // exception: a privacy notice people are told to go and read.
  robots: { index: true, follow: true },
}

// Static bilingual privacy notice — linked from the /stay check-in flow and the
// marketing site. Legal bases: PDPA B.E. 2562 · Immigration Act B.E. 2522 s.38
// (TM.30) · Hotel Act B.E. 2547 (Ror.Ror.3 / Ror.Ror.4).

const S = {
  h2: { fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-title)', margin: '34px 0 10px', color: 'var(--sann-terracotta)' } as React.CSSProperties,
  h3: { fontSize: 'var(--fs-body)', fontWeight: 700, margin: '22px 0 8px' } as React.CSSProperties,
  p: { fontSize: 'var(--fs-body)', lineHeight: 1.75, margin: '8px 0', color: 'var(--sann-ink)' } as React.CSSProperties,
  li: { fontSize: 'var(--fs-body)', lineHeight: 1.75, margin: '4px 0' } as React.CSSProperties,
  small: { fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 } as React.CSSProperties,
}

export default function PrivacyPage() {
  return (
    <div style={{ minHeight: '100dvh', background: 'var(--sann-bg)', color: 'var(--sann-ink)', fontFamily: 'var(--ff-sans)' }}>
      <div style={{ maxWidth: 720, margin: '0 auto', padding: '40px 22px 80px' }}>
        <div style={{ textAlign: 'center', marginBottom: 8 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/logo.png" alt="SANN" style={{ height: 26, width: 'auto', display: 'block', margin: '0 auto' }} />
          <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-micro)', letterSpacing: '.22em', color: 'var(--sann-muted)', marginTop: 8 }}>
            SANN STAY HATYAI · SANN THUNGSAO HOSTEL
          </div>
        </div>

        <h1 style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', textAlign: 'center', margin: '18px 0 4px' }}>
          ประกาศความเป็นส่วนตัว
        </h1>
        <div style={{ textAlign: 'center', ...S.small }}>
          Privacy Notice · <a href="#en" style={{ color: 'var(--sann-terracotta)' }}>English version below ↓</a>
        </div>

        {/* ════════ THAI ════════ */}
        <p style={{ ...S.p, marginTop: 28 }}>
          <b>บริษัท ซานน์ แอสเซนต์ จำกัด</b> ("เรา") ผู้ให้บริการที่พัก SANN Stay Hatyai และ SANN Thungsao Hostel
          เคารพความเป็นส่วนตัวของท่าน ประกาศฉบับนี้อธิบายว่าเราเก็บ ใช้ และเปิดเผยข้อมูลส่วนบุคคลของท่านอย่างไร
          ตามพระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 (PDPA) · ปรับปรุงล่าสุด: กรกฎาคม 2569
        </p>

        <h2 style={S.h2}>1. ข้อมูลที่เราเก็บรวบรวม</h2>
        <ul style={{ paddingLeft: 22 }}>
          <li style={S.li}><b>ข้อมูลระบุตัวตน:</b> ชื่อ-นามสกุล สัญชาติ วันเดือนปีเกิด หมายเลขและภาพถ่ายหนังสือเดินทาง (ชาวต่างชาติ) หรือบัตรประจำตัวประชาชน (คนไทย)</li>
          <li style={S.li}><b>ข้อมูลติดต่อ:</b> หมายเลขโทรศัพท์ อีเมล</li>
          <li style={S.li}><b>ข้อมูลการเข้าพัก:</b> วันเข้า–ออก ห้อง/เตียงที่พัก จำนวนผู้เข้าพัก ลายมือชื่อดิจิทัล</li>
          <li style={S.li}><b>ข้อมูลการชำระเงิน:</b> ยอดชำระและช่องทางชำระ (เราไม่จัดเก็บเลขบัตรเครดิตหรือข้อมูลบัญชีธนาคารของท่าน)</li>
          <li style={S.li}><b>ภาพจากกล้องวงจรปิด (CCTV):</b> บริเวณทางเข้าและพื้นที่ส่วนกลางของ SANN Thungsao Hostel เพื่อความปลอดภัย (ไม่มีกล้องในห้องพักและห้องน้ำ)</li>
        </ul>

        <h2 style={S.h2}>2. วัตถุประสงค์และฐานทางกฎหมาย</h2>
        <ul style={{ paddingLeft: 22 }}>
          <li style={S.li}><b>แจ้งที่พักของคนต่างด้าว (แบบ ตม.30)</b> ต่อสำนักงานตรวจคนเข้าเมือง ภายใน 24 ชั่วโมงนับแต่เข้าพัก ตามพระราชบัญญัติคนเข้าเมือง พ.ศ. 2522 มาตรา 38 — <i>หน้าที่ตามกฎหมาย</i></li>
          <li style={S.li}><b>จัดทำบัตรทะเบียนผู้พัก (ร.ร.3) และทะเบียนผู้พัก (ร.ร.4)</b> รวมถึงเก็บรักษาและนำส่งต่อนายทะเบียนโรงแรม ตามพระราชบัญญัติโรงแรม พ.ศ. 2547 — <i>หน้าที่ตามกฎหมาย</i></li>
          <li style={S.li}>รับจอง เช็คอิน ออกรหัสเข้าห้องพัก รับชำระเงิน ออกใบเสร็จ และให้บริการระหว่างเข้าพัก — <i>การปฏิบัติตามสัญญา</i></li>
          <li style={S.li}>ความปลอดภัยของผู้เข้าพักและทรัพย์สิน รวมถึงกล้องวงจรปิด และการป้องกันการทุจริต — <i>ประโยชน์โดยชอบด้วยกฎหมาย</i></li>
          <li style={S.li}>การจัดทำบัญชีและภาษี — <i>หน้าที่ตามกฎหมาย</i></li>
        </ul>
        <p style={{ ...S.p, fontWeight: 700 }}>
          หากท่านไม่ให้ข้อมูลที่กฎหมายกำหนด เราไม่สามารถให้บริการเข้าพักแก่ท่านได้
        </p>

        <h2 style={S.h2}>3. การเปิดเผยข้อมูล</h2>
        <p style={S.p}>
          เราเปิดเผยข้อมูลของท่านเฉพาะแก่ (1) สำนักงานตรวจคนเข้าเมือง (ตม.30) (2) นายทะเบียนโรงแรมและหน่วยงานราชการตามที่กฎหมายกำหนด
          (3) ผู้ให้บริการระบบชำระเงิน (4) ผู้ให้บริการระบบจัดเก็บข้อมูลบนคลาวด์ที่เราใช้ดำเนินงาน
          ซึ่งเซิร์ฟเวอร์อาจตั้งอยู่ต่างประเทศ โดยเราคัดเลือกผู้ให้บริการที่มีมาตรการคุ้มครองข้อมูลตามมาตรฐานสากล
          — <b>เราไม่ขายหรือให้เช่าข้อมูลของท่านแก่บุคคลใดทั้งสิ้น</b>
        </p>

        <h2 style={S.h2}>4. ระยะเวลาเก็บรักษา</h2>
        <ul style={{ paddingLeft: 22 }}>
          <li style={S.li}>ทะเบียนผู้พัก (ร.ร.3/ร.ร.4): อย่างน้อย 1 ปี ตามพระราชบัญญัติโรงแรมฯ</li>
          <li style={S.li}>เอกสารเกี่ยวกับการชำระเงินและบัญชี: 5 ปี ตามกฎหมายภาษีอากร</li>
          <li style={S.li}>ภาพถ่ายเอกสารประจำตัว: เก็บเท่าที่จำเป็นต่อหน้าที่ตามกฎหมายข้างต้น แล้วลบทำลายอย่างปลอดภัย</li>
          <li style={S.li}>ภาพจากกล้องวงจรปิด: ประมาณ 30 วัน เว้นแต่จำเป็นต่อการสอบสวนเหตุการณ์</li>
        </ul>

        <h2 style={S.h2}>5. สิทธิของท่านตาม PDPA</h2>
        <p style={S.p}>
          ท่านมีสิทธิขอเข้าถึง ขอสำเนา ขอแก้ไข ขอลบ (เท่าที่ไม่ขัดต่อหน้าที่ตามกฎหมายของเรา) ขอคัดค้านการประมวลผลข้อมูลส่วนบุคคลของท่าน
          และมีสิทธิร้องเรียนต่อสำนักงานคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล (สคส.)
        </p>

        <h2 style={S.h2}>6. ติดต่อเรา</h2>
        <p style={S.p}>
          บริษัท ซานน์ แอสเซนต์ จำกัด<br />
          1034/141 หมู่ที่ 3 ถนนเลี่ยงเมือง (สายเอเชีย) ตำบลควนลัง อำเภอหาดใหญ่ จังหวัดสงขลา 90110<br />
          อีเมล: sannascent.co@gmail.com · WhatsApp: +66 65 634 6834
        </p>

        {/* ════════ ENGLISH ════════ */}
        <div id="en" style={{ borderTop: '2px solid var(--sann-line)', marginTop: 48, paddingTop: 36 }}>
          <h1 style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', textAlign: 'center', margin: '0 0 4px' }}>
            Privacy Notice
          </h1>
          <div style={{ textAlign: 'center', ...S.small }}>SANN Stay Hatyai · SANN Thungsao Hostel</div>

          <p style={{ ...S.p, marginTop: 24 }}>
            <b>Sann Ascent Co., Ltd.</b> ("we"), the operator of SANN Stay Hatyai and SANN Thungsao Hostel, respects your privacy.
            This notice explains how we collect, use and disclose your personal data under Thailand&rsquo;s Personal Data
            Protection Act B.E. 2562 (PDPA). Last updated: July 2026.
          </p>

          <h2 style={S.h2}>1. Data we collect</h2>
          <ul style={{ paddingLeft: 22 }}>
            <li style={S.li}><b>Identity data:</b> full name, nationality, date of birth, passport number and photo (foreign guests) or Thai national ID (Thai guests)</li>
            <li style={S.li}><b>Contact data:</b> phone number, email</li>
            <li style={S.li}><b>Stay data:</b> check-in/out dates, room or bed, number of guests, digital signature</li>
            <li style={S.li}><b>Payment data:</b> amounts and payment method (we never store your card or bank details)</li>
            <li style={S.li}><b>CCTV footage:</b> at the entrance and common areas of SANN Thungsao Hostel for security (no cameras in rooms or bathrooms)</li>
          </ul>

          <h2 style={S.h2}>2. Why we collect it (legal bases)</h2>
          <ul style={{ paddingLeft: 22 }}>
            <li style={S.li}><b>Immigration reporting (Form TM.30):</b> the Immigration Act B.E. 2522, Section 38 requires us to report every foreign guest to the Immigration Bureau within 24 hours of check-in — <i>legal obligation</i></li>
            <li style={S.li}><b>Guest registration (Forms Ror.Ror.3 / Ror.Ror.4):</b> the Hotel Act B.E. 2547 requires us to record every guest in the official guest registration card and register, retain it, and submit it to the hotel registrar as prescribed — <i>legal obligation</i></li>
            <li style={S.li}>Managing your booking, check-in, door access codes, payment and receipts — <i>performance of contract</i></li>
            <li style={S.li}>Guest safety, property security (including CCTV) and fraud prevention — <i>legitimate interest</i></li>
            <li style={S.li}>Accounting and tax records — <i>legal obligation</i></li>
          </ul>
          <p style={{ ...S.p, fontWeight: 700 }}>
            If you do not provide the legally required information, we are unable to accommodate you.
          </p>

          <h2 style={S.h2}>3. Who we share it with</h2>
          <p style={S.p}>
            Only with: (1) the Thai Immigration Bureau (TM.30); (2) the hotel registrar and government authorities as required by law;
            (3) our payment processor; (4) the cloud service providers that run our systems, whose servers may be located outside
            Thailand and are selected for international-standard data protection. <b>We never sell or rent your personal data.</b>
          </p>

          <h2 style={S.h2}>4. How long we keep it</h2>
          <ul style={{ paddingLeft: 22 }}>
            <li style={S.li}>Guest registers (Ror.Ror.3/4): at least 1 year (Hotel Act)</li>
            <li style={S.li}>Payment and accounting records: 5 years (tax law)</li>
            <li style={S.li}>ID document photos: only as long as needed for the legal duties above, then securely deleted</li>
            <li style={S.li}>CCTV footage: approximately 30 days, unless needed for an incident investigation</li>
          </ul>

          <h2 style={S.h2}>5. Your rights (PDPA)</h2>
          <p style={S.p}>
            You may request access, a copy, correction, deletion (to the extent it does not conflict with our legal duties),
            or object to processing, and you may lodge a complaint with Thailand&rsquo;s Personal Data Protection Committee (PDPC).
          </p>

          <h2 style={S.h2}>6. Contact us</h2>
          <p style={S.p}>
            Sann Ascent Co., Ltd.<br />
            1034/141 Moo 3, Liang Mueang Road (Asia Highway), Khuan Lang, Hat Yai District, Songkhla 90110, Thailand<br />
            Email: sannascent.co@gmail.com · WhatsApp: +66 65 634 6834
          </p>
        </div>

        <div style={{ ...S.small, textAlign: 'center', marginTop: 44 }}>
          © {new Date().getFullYear()} Sann Ascent Co., Ltd. · sannstay.com
        </div>
      </div>
    </div>
  )
}
