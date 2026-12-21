/**
 * SANN · ดึงข้อมูลบัญชีเข้า Google Sheet อัตโนมัติ (Google Apps Script)
 * ------------------------------------------------------------------
 * วิธีติดตั้ง (ทำครั้งเดียว):
 *   1. สร้าง Google Sheet ใหม่ 1 ไฟล์ (ตั้งชื่อเช่น "SANN บัญชี")
 *   2. เมนู Extensions > Apps Script  →  ลบโค้ดเดิม  →  วางโค้ดนี้ทั้งหมด
 *   3. แก้ TOKEN ด้านล่างให้ตรงกับ BACKUP_TOKEN ที่ตั้งไว้ใน Vercel
 *   4. กด Save (💾)  →  กลับมาที่ Sheet  →  refresh หน้าเว็บ 1 ครั้ง
 *   5. จะมีเมนูใหม่ "📊 SANN บัญชี" โผล่บนแถบเมนู — เลือก "ดึงข้อมูลเดือนนี้"
 *      ครั้งแรกจะให้กด Authorize (อนุญาตให้สคริปต์เข้าถึงชีต) — กดอนุญาตได้เลย
 *
 * แชร์ให้สำนักงานบัญชี:  ปุ่ม Share มุมขวาบน  →  ใส่อีเมลบัญชี (สิทธิ์ Viewer ก็พอ)
 *   ลิงก์บิลในแท็บ "ค่าใช้จ่าย" กดเปิดดูรูปบิลได้เลย (ลิงก์ถาวร ไม่หมดอายุ)
 */

// ── ตั้งค่า ─────────────────────────────────────────────────────────
var API_BASE = 'https://app.sannstay.com';       // โดเมนระบบ admin
var TOKEN    = 'ใส่-BACKUP_TOKEN-ตรงนี้';           // ต้องตรงกับ BACKUP_TOKEN ใน Vercel
// (ถ้ามีหลายสาขาและอยากดึงเฉพาะสาขา ใส่ property_id ตรงนี้ เว้นว่าง = รวมทุกสาขา)
var PROPERTY_ID = '';
// ────────────────────────────────────────────────────────────────────

// เมนูบนแถบ Google Sheet
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📊 SANN บัญชี')
    .addItem('ดึงข้อมูลเดือนนี้', 'pullThisMonth')
    .addItem('ดึงข้อมูลเดือนก่อน', 'pullPreviousMonth')
    .addItem('เลือกเดือน…', 'pullChooseMonth')
    .addSeparator()
    .addItem('ตั้งดึงอัตโนมัติทุกต้นเดือน', 'setupMonthlyTrigger')
    .addToUi();
}

function ym(date) {
  return Utilities.formatDate(date, 'Asia/Bangkok', 'yyyy-MM');
}

function pullThisMonth() {
  pull(ym(new Date()));
}

function pullPreviousMonth() {
  var d = new Date();
  d.setMonth(d.getMonth() - 1);
  pull(ym(d));
}

function pullChooseMonth() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('เลือกเดือน', 'พิมพ์เดือนในรูปแบบ YYYY-MM (เช่น 2026-07)', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var month = res.getResponseText().trim();
  if (!/^\d{4}-\d{2}$/.test(month)) { ui.alert('รูปแบบไม่ถูกต้อง — ต้องเป็น YYYY-MM'); return; }
  pull(month);
}

// ดึงข้อมูลของเดือนที่ระบุ แล้วเขียนลงแต่ละแท็บ
function pull(month) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.toast('กำลังดึงข้อมูลเดือน ' + month + ' …', 'SANN บัญชี', 30);

  var url = API_BASE + '/api/accounting-sheets?month=' + encodeURIComponent(month) +
            (PROPERTY_ID ? '&property_id=' + encodeURIComponent(PROPERTY_ID) : '');
  var resp = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: { 'x-backup-token': TOKEN },
    muteHttpExceptions: true,
  });
  if (resp.getResponseCode() !== 200) {
    SpreadsheetApp.getUi().alert('ดึงข้อมูลไม่สำเร็จ (' + resp.getResponseCode() + ')\n' + resp.getContentText().slice(0, 300));
    return;
  }

  var payload = JSON.parse(resp.getContentText());
  var reports = payload.reports || {};
  // ลำดับแท็บให้อ่านง่าย
  var order = ['pnl', 'revenue', 'expenses', 'cashflow', 'receivables', 'director'];

  order.forEach(function (key) {
    var rep = reports[key];
    if (!rep) return;
    writeTab(ss, rep.label || key, rep.rows || [], month);
  });

  ss.toast('เสร็จแล้ว — ข้อมูลเดือน ' + month, 'SANN บัญชี', 5);
}

// เขียนรายงาน 1 ชุดลงแท็บ (ล้างของเดิมแล้วเขียนใหม่)
function writeTab(ss, tabName, rows, month) {
  var sheet = ss.getSheetByName(tabName) || ss.insertSheet(tabName);
  sheet.clear();

  // แถวบนสุด: บอกว่าเป็นข้อมูลเดือนไหน
  sheet.getRange(1, 1).setValue('เดือน ' + month + ' · อัปเดต ' +
    Utilities.formatDate(new Date(), 'Asia/Bangkok', 'd MMM yyyy HH:mm'));
  sheet.getRange(1, 1).setFontColor('#999999').setFontSize(9);

  if (!rows.length) { sheet.getRange(3, 1).setValue('— ไม่มีข้อมูล —'); return; }

  // ทำให้ทุกแถวกว้างเท่ากัน (setValues ต้องเป็นสี่เหลี่ยม)
  var width = rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
  var grid = rows.map(function (r) {
    var out = r.slice();
    while (out.length < width) out.push('');
    return out;
  });

  var startRow = 2;
  sheet.getRange(startRow, 1, grid.length, width).setValues(grid);
  // หัวตาราง (แถวแรกของ report) ให้ตัวหนา + พื้นหลัง
  sheet.getRange(startRow, 1, 1, width).setFontWeight('bold').setBackground('#F3E9DD');
  sheet.setFrozenRows(startRow);

  // หาคอลัมน์ "รูปบิล" (ถ้ามี) เพื่อจัดขนาดให้ =IMAGE โชว์รูปได้ชัด
  var imgCol = 0;
  for (var i = 0; i < grid[0].length; i++) if (String(grid[0][i]).indexOf('รูปบิล') === 0) imgCol = i + 1;

  for (var c = 1; c <= width; c++) {
    if (c === imgCol) sheet.setColumnWidth(c, 130);   // กว้างพอให้เห็นรูป
    else sheet.autoResizeColumn(c);
  }
  if (imgCol && grid.length > 1) {
    sheet.setRowHeights(startRow + 1, grid.length - 1, 100); // สูงพอให้เห็นรูปบิล
  }
}

// ตั้ง trigger ให้ดึง "เดือนก่อน" อัตโนมัติทุกวันที่ 2 ของเดือน
function setupMonthlyTrigger() {
  // ลบ trigger เดิมของฟังก์ชันนี้ก่อน กันซ้ำ
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'pullPreviousMonth') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('pullPreviousMonth')
    .timeBased().onMonthDay(2).atHour(6).create();
  SpreadsheetApp.getUi().alert('ตั้งเรียบร้อย — ระบบจะดึงข้อมูลเดือนก่อนให้อัตโนมัติทุกวันที่ 2 เวลา ~06:00 น.');
}
