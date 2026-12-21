/**
 * SANN · ตัวส่งรูปบิลให้หน้า app.sannstay.com/project (Google Apps Script)
 * ------------------------------------------------------------------
 * หน้า /project รู้แค่ "ชื่อไฟล์" ของบิล (คอลัมน์ Source File ในชีต) ส่วนไฟล์จริง
 * อยู่ใน Google Drive ของบัญชีที่บอท LINE ใช้ สคริปต์นี้รันในนามบัญชีนั้น
 * ค้นไฟล์ตามชื่อ แล้วส่งรูป/PDF กลับไปให้เซิร์ฟเวอร์ของเรา — ไฟล์ใน Drive
 * ยังเป็น private เหมือนเดิม คนที่ดูบิลได้คือคนที่ login /project เท่านั้น
 *
 * ⚠️ ต้องเป็น "โปรเจกต์ใหม่แยก" อย่าวางในสคริปต์ของชีต SANN Project Management
 *    เพราะสคริปต์นั้นมี doPost ของบอท LINE อยู่แล้ว ถ้าวางซ้ำบอทจะพัง
 *
 * วิธีติดตั้ง (ทำครั้งเดียว ~5 นาที):
 *   1. login Google ด้วย "บัญชีเดียวกับที่เก็บไฟล์บิล" (บัญชีที่เปิดเจอไฟล์
 *      LINE_xxxx.jpg ใน Drive ได้)
 *   2. เปิด https://script.google.com  →  New project  →  ตั้งชื่อ "SANN Bill Proxy"
 *   3. ลบโค้ดเดิม  →  วางโค้ดนี้ทั้งหมด  →  Save (💾)
 *   4. เลือกฟังก์ชัน createToken ในแถบด้านบน  →  กด Run
 *      ครั้งแรกจะขอ Authorize → อนุญาต (Advanced → Go to SANN Bill Proxy)
 *      เปิด Execution log จะเห็นรหัสยาว ๆ → คัดลอกไว้ (นี่คือ PROJECT_BILL_TOKEN)
 *   5. Deploy → New deployment → ⚙️ เลือก Web app
 *        Execute as:      Me
 *        Who has access:  Anyone
 *      → Deploy → คัดลอก Web app URL (ลงท้าย /exec) (นี่คือ PROJECT_BILL_URL)
 *      ("Anyone" จำเป็นเพราะเซิร์ฟเวอร์ Vercel ไม่ได้ login Google — แต่ทุกคำขอ
 *       ต้องมีรหัสจากข้อ 4 ถ้าไม่มีหรือผิด สคริปต์ตอบปฏิเสธ ไม่ส่งไฟล์)
 *   6. ใส่ 2 ค่าใน Vercel → Settings → Environment Variables แล้ว Redeploy:
 *        PROJECT_BILL_URL   = URL จากข้อ 5
 *        PROJECT_BILL_TOKEN = รหัสจากข้อ 4
 *
 * ถ้าแก้โค้ดนี้ภายหลัง: Deploy → Manage deployments → ✏️ → Version: New version
 * (URL เดิมใช้ต่อได้) ถ้าอยากเปลี่ยนรหัส: Run createToken ใหม่ แล้วแก้ใน Vercel
 *
 * ── อัปเดต 15 พ.ย. 2569: แก้ข้อมูลในชีตจากหน้า /project ได้ ──────────────────
 * สคริปต์นี้แก้แถวในแท็บ 03 Receipt Register ได้แล้ว (action: 'update')
 * ติดตั้งเพิ่ม (ไม่ต้องเปลี่ยน URL หรือรหัส):
 *   1. วางโค้ดทั้งไฟล์นี้ทับของเดิม → Save
 *   2. เลือกฟังก์ชัน authorizeSheets → Run → อนุญาตสิทธิ์ "ดู แก้ไข สร้าง และลบสเปรดชีต"
 *      (ห้ามรัน createToken ซ้ำ ไม่งั้นรหัสใน Vercel จะใช้ไม่ได้)
 *   3. Deploy → Manage deployments → ✏️ → Version: New version → Deploy
 *
 * ── อัปเดต: ดูบิลที่มาจากอีเมลได้ ──────────────────────────────────────
 * แถวที่ Source File เป็น EMAIL_<thread id>_<ชื่อไฟล์> จะดึงไฟล์แนบจากอีเมลนั้น
 * และเก็บสำเนาไว้ในโฟลเดอร์ Drive "SANN Bills (จากอีเมล)"
 *   1. วางโค้ดทั้งไฟล์ทับของเดิม → Save
 *   2. เลือก authorizeGmail → Run → อนุญาตสิทธิ์ Gmail (ห้ามรัน createToken)
 *   3. Deploy → Manage deployments → ✏️ → Version: New version → Deploy
 */

// ไฟล์ใหญ่กว่านี้ไม่ส่ง (base64 จะโตขึ้นอีก ~1/3)
var MAX_BYTES = 15 * 1024 * 1024;

// ชีต SANN Project Management และแท็บที่แก้ได้
var SHEET_ID = '1gBSqi5cGTM6Hvtmyk7oBMENNsuFkwlP0ZBj609kcpRM';
var REGISTER_TAB = '03 Receipt Register';

// คอลัมน์ที่หน้า /project แก้ได้ — นอกจากนี้ห้ามแตะ (ID, ไฟล์บิล, ข้อมูลที่บอทใช้)
var EDITABLE = ['Document Date', 'Document No.', 'Vendor', 'Vendor Tax ID', 'Project', 'Category',
  'Description', 'Taxable Amount', 'VAT', 'Document Total', 'Paid Amount', 'Paid By',
  'Payment Method', 'Document Status', 'Notes', 'Recipient', 'Accounting Review Note'];
var NUMERIC = ['Taxable Amount', 'VAT', 'Document Total', 'Paid Amount'];

/** รันครั้งเดียวหลังวางโค้ดใหม่ เพื่อให้ Google ขอสิทธิ์แก้สเปรดชีต */
function authorizeSheets() {
  var sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(REGISTER_TAB);
  Logger.log('OK: ' + sh.getName() + ' มี ' + (sh.getLastRow() - 1) + ' แถว');
}

/** สร้างรหัสลับใหม่ เก็บไว้ในสคริปต์ และพิมพ์ออก Execution log ให้คัดลอก */
function createToken() {
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('TOKEN', token);
  Logger.log('PROJECT_BILL_TOKEN = ' + token);
}

/**
 * POST { token, name, kind: 'thumb'|'full', date?: 'yyyy-mm-dd' }
 *  → { ok: true, mime, name, data (base64), matches }
 *  → { ok: false, error }
 *
 * `date` ช่วยเลือกไฟล์ที่ถูกเมื่อมีหลายไฟล์ชื่อเดียวกัน (เช่น tax_invoice.pdf
 * ที่บอทได้รับมาหลายใบ) — เลือกไฟล์ที่สร้างใกล้วันนั้นที่สุด
 */
function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var token = PropertiesService.getScriptProperties().getProperty('TOKEN');
    if (!token) return reply({ ok: false, error: 'ยังไม่ได้รัน createToken' });
    if (!body.token || body.token !== token) return reply({ ok: false, error: 'unauthorized' });
    if (body.action === 'update') return reply(updateRow(body));

    var name = String(body.name || '').trim();
    if (!name || name.length > 300) return reply({ ok: false, error: 'ไม่มีชื่อไฟล์' });

    var found = findFile(name, body.date);
    if (!found.file) return reply({ ok: false, error: 'ไม่พบไฟล์ใน Drive', matches: 0 });

    var file = found.file;
    var blob = null;
    if (body.kind === 'thumb') {
      // Drive ทำรูปย่อให้ทุกชนิดที่มันอ่านได้ — รวม PDF และ HEIC จากไอโฟน
      try { blob = file.getThumbnail(); } catch (err) { blob = null; }
    }
    if (!blob) {
      if (file.getSize() > MAX_BYTES) return reply({ ok: false, error: 'ไฟล์ใหญ่เกิน 15 MB', matches: found.matches });
      blob = file.getBlob();
    }
    return reply({
      ok: true,
      name: file.getName(),
      mime: blob.getContentType() || file.getMimeType(),
      data: Utilities.base64Encode(blob.getBytes()),
      matches: found.matches,
    });
  } catch (err) {
    return reply({ ok: false, error: String(err && err.message || err).slice(0, 200) });
  }
}

/**
 * แก้แถวเดียวในแท็บ 03 ตาม ID
 * body: { id: 'R111', set: { 'Paid By': '…', … }, expect: { 'Paid By': '<ค่าที่หน้าเว็บเห็นก่อนแก้>', … } }
 *
 * - ID ต้องเจอแถวเดียว (ถ้าซ้ำ ไม่แก้ เพราะไม่รู้ว่าแถวไหน)
 * - แก้ได้เฉพาะคอลัมน์ใน EDITABLE
 * - ถ้าค่าปัจจุบันในชีตไม่ตรงกับ expect แปลว่ามีคน/บอทแก้ไปก่อน → ไม่ทับ ให้รีเฟรชก่อน
 */
function updateRow(body) {
  var id = String(body.id || '').trim();
  if (!/^R\d+$/.test(id)) return { ok: false, error: 'เลขรายการไม่ถูกต้อง' };
  var set = body.set || {}, expect = body.expect || {};
  var fields = Object.keys(set);
  if (!fields.length) return { ok: false, error: 'ไม่มีอะไรให้แก้' };
  for (var i = 0; i < fields.length; i++) if (EDITABLE.indexOf(fields[i]) < 0) return { ok: false, error: 'แก้คอลัมน์ ' + fields[i] + ' ไม่ได้' };

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'ชีตกำลังถูกแก้อยู่ ลองใหม่อีกครั้ง' };
  try {
    var sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(REGISTER_TAB);
    if (!sh) return { ok: false, error: 'ไม่พบแท็บ ' + REGISTER_TAB };
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
    var ids = sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 1).getDisplayValues();
    var rows = [];
    for (var r = 0; r < ids.length; r++) if (String(ids[r][0]).trim() === id) rows.push(r + 2);
    if (rows.length === 0) return { ok: false, error: 'ไม่พบ ' + id + ' ในชีต' };
    if (rows.length > 1) return { ok: false, error: id + ' ซ้ำ ' + rows.length + ' แถวในชีต แก้เลขให้ไม่ซ้ำก่อน' };
    var row = rows[0];

    var cols = {};
    for (var f = 0; f < fields.length; f++) {
      var c = head.indexOf(fields[f]);
      if (c < 0) return { ok: false, error: 'ไม่พบคอลัมน์ ' + fields[f] };
      cols[fields[f]] = c + 1;
    }
    // กันทับงานคนอื่น: เทียบค่าปัจจุบันกับที่หน้าเว็บเห็น
    for (var k in expect) {
      if (!cols[k]) continue;
      var now = sh.getRange(row, cols[k]).getDisplayValue();
      if (!same(now, expect[k], NUMERIC.indexOf(k) >= 0)) {
        return { ok: false, conflict: true, error: k + ' ในชีตถูกแก้ไปแล้วเป็น "' + now + '" — รีเฟรชหน้าแล้วลองใหม่' };
      }
    }
    var before = {};
    for (var g = 0; g < fields.length; g++) {
      var name = fields[g], cell = sh.getRange(row, cols[name]);
      before[name] = cell.getDisplayValue();
      var v = set[name];
      if (NUMERIC.indexOf(name) >= 0 && v !== '' && v !== null) {
        var n = Number(String(v).replace(/[฿,\s]/g, ''));
        if (!isFinite(n)) return { ok: false, error: name + ' ต้องเป็นตัวเลข' };
        cell.setValue(n);
      } else {
        cell.setValue(v === null ? '' : String(v));
      }
    }
    SpreadsheetApp.flush();
    var after = {};
    for (var h = 0; h < fields.length; h++) after[fields[h]] = sh.getRange(row, cols[fields[h]]).getDisplayValue();
    return { ok: true, row: row, before: before, after: after };
  } finally {
    lock.releaseLock();
  }
}

function same(a, b, numeric) {
  a = String(a == null ? '' : a).trim(); b = String(b == null ? '' : b).trim();
  if (numeric) {
    var x = a.replace(/[฿,\s]/g, ''), y = b.replace(/[฿,\s]/g, '');
    if (x === '' || y === '') return x === y;
    return Math.abs(Number(x) - Number(y)) < 0.005;
  }
  return a === b;
}

/** ชื่อตรงตัวก่อน ถ้าไม่เจอค่อยค้นแบบ "มีคำนี้" (ชื่อในชีตบางทีมี prefix WEB_…) */
function findFile(name, dateHint) {
  var cache = CacheService.getScriptCache();
  var key = 'id:' + Utilities.base64EncodeWebSafe(name + '|' + (dateHint || '')).slice(0, 240);
  var id = cache.get(key);
  if (id) {
    try { return { file: DriveApp.getFileById(id), matches: Number(cache.get(key + ':n') || 1) }; } catch (err) { /* ถูกลบไปแล้ว ค้นใหม่ */ }
  }

  var files = collect(DriveApp.getFilesByName(name));
  // บิลที่มาจากอีเมล: Source File = EMAIL_<thread id>_<ชื่อไฟล์แนบ>
  // ไม่ค้นด้วยชื่อ (tax_invoice.pdf มีเป็นสิบไฟล์) — ไปเอาจากเธรดนั้นตรง ๆ
  // แล้วเก็บสำเนาไว้ใน Drive ครั้งต่อไปเจอใน Drive เลย
  var em = name.match(/^EMAIL_([0-9a-f]{16})_(.*)$/);
  if (em) {
    if (!files.length) {
      var copy = copyFromGmail(em[1], em[2], name);
      if (copy) files = [copy];
    }
    if (!files.length) return { file: null, matches: 0 };
    cache.put(key, files[0].getId(), 21600);
    return { file: files[0], matches: 1 };
  }
  if (!files.length) {
    var stem = name.replace(/\.[A-Za-z0-9]+$/, '').replace(/^WEB_\d{8}_\d{6}_/, '').replace(/["\\]/g, '');
    if (stem.length >= 6) files = collect(DriveApp.searchFiles('title contains "' + stem + '" and trashed = false'));
  }
  if (!files.length) return { file: null, matches: 0 };

  var pick = files[0];
  if (files.length > 1 && dateHint) {
    var t = new Date(dateHint + 'T12:00:00+07:00').getTime();
    files.sort(function (a, b) {
      return Math.abs(a.getDateCreated().getTime() - t) - Math.abs(b.getDateCreated().getTime() - t);
    });
    pick = files[0];
  }
  cache.put(key, pick.getId(), 21600);
  cache.put(key + ':n', String(files.length), 21600);
  return { file: pick, matches: files.length };
}

/** เอาไฟล์แนบจากเธรดอีเมล เก็บลงโฟลเดอร์ "SANN Bills (จากอีเมล)" ใช้ชื่อ saveAs */
function copyFromGmail(threadId, attName, saveAs) {
  var thread;
  try { thread = GmailApp.getThreadById(threadId); } catch (err) { return null; }
  if (!thread) return null;
  var atts = [];
  thread.getMessages().forEach(function (m) { atts = atts.concat(m.getAttachments({ includeInlineImages: false })); });
  if (!atts.length) return null;
  // "@2_tax_invoice.pdf" = ไฟล์แนบลำดับที่ 2 — ใช้เมื่ออีเมลเดียวมีหลายไฟล์ชื่อซ้ำกัน
  var nth = String(attName || '').match(/^@(\d+)_(.*)$/);
  if (nth) {
    var a = atts[Number(nth[1]) - 1];
    if (!a) return null;
    var folders1 = DriveApp.getFoldersByName('SANN Bills (จากอีเมล)');
    var folder1 = folders1.hasNext() ? folders1.next() : DriveApp.createFolder('SANN Bills (จากอีเมล)');
    return folder1.createFile(a.copyBlob().setName(saveAs));
  }
  var stem = String(attName || '').replace(/\.[A-Za-z0-9]+$/, '');
  var pick = atts.filter(function (a) { return a.getName() === attName; })[0]
    || (stem ? atts.filter(function (a) { return a.getName().indexOf(stem) >= 0; })[0] : null)
    || atts.filter(function (a) { return /pdf/i.test(a.getContentType()); })[0]
    || atts[0];
  var folders = DriveApp.getFoldersByName('SANN Bills (จากอีเมล)');
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder('SANN Bills (จากอีเมล)');
  return folder.createFile(pick.copyBlob().setName(saveAs));
}

/** รันครั้งเดียวหลังวางโค้ดใหม่ เพื่อให้ Google ขอสิทธิ์อ่าน Gmail */
function authorizeGmail() {
  Logger.log('OK: Gmail อ่านได้ (' + GmailApp.getInboxUnreadCount() + ' ฉบับยังไม่อ่าน)');
}

function collect(it) {
  var out = [];
  while (it.hasNext() && out.length < 50) {
    var f = it.next();
    if (!f.isTrashed()) out.push(f);
  }
  return out;
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
