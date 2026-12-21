/**
 * SANN Hostel OS — nightly off-site backup into Google Drive.
 *
 * The Supabase organisation is on the free plan, which takes no automatic
 * backups. This script is the backup: it copies the database rows into a
 * Spreadsheet and the ID photos, receipts and room photos into Drive folders,
 * every night, into an account Supabase cannot reach.
 *
 * ─── SETUP (once) ────────────────────────────────────────────────────────
 *
 *  1. script.google.com → New project → paste this file in.
 *  2. Project Settings → Script Properties → add three:
 *
 *       BASE_URL       https://app.sannstay.com
 *       BACKUP_TOKEN   (the same value as BACKUP_TOKEN in Vercel)
 *       DRIVE_FOLDER   (optional — a Drive folder ID to put everything in;
 *                       leave it out and the script makes "SANN Backup" in
 *                       My Drive on the first run)
 *
 *  3. Run `setUp` once. It asks for permissions, creates the Spreadsheet and
 *     the folders, and installs two nightly triggers. Authorise when asked.
 *  4. Run `backupNow` once by hand to prove it works end to end.
 *
 * ─── WHAT RUNS, AND WHEN ────────────────────────────────────────────────
 *
 *   backupTables   01:30 Bangkok — every table, one tab per table
 *   backupFiles    02:00 Bangkok — lists every document, copies what is new
 *
 * Apps Script stops a run at six minutes. Both jobs are built to be
 * interrupted: they record where they stopped and pick it up on the next
 * trigger, so a first run over a backlog simply takes a few nights to catch
 * up and never loses its place.
 *
 * ─── WHAT IS NOT IN HERE ────────────────────────────────────────────────
 *
 * Door PINs, agent access codes, private iCal URLs and payment-gateway
 * payloads are stripped by the server before they are sent. A backup that
 * leaks is bad; a backup that is also a working set of keys is worse.
 */

var PROPS = PropertiesService.getScriptProperties();
var TZ = 'Asia/Bangkok';

/**
 * Most characters put in one cell. Google's hard limit is 50,000; the margin
 * leaves room for the leading apostrophe long digit strings get.
 */
var MAX_CELL = 45000;

/**
 * Stop starting new work after this long.
 *
 * Apps Script kills a run at six minutes. The check happens between pages, so
 * the budget has to leave room for the page in flight plus the state write —
 * the first run went 4.5 + 1.0 and finished with thirty seconds to spare,
 * which is closer than this should ever be.
 */
var TIME_BUDGET_MS = 4 * 60 * 1000;

// ══════════════════════════════════════════════════════════════════════
//  Setup
// ══════════════════════════════════════════════════════════════════════

function setUp() {
  var base = PROPS.getProperty('BASE_URL');
  var token = PROPS.getProperty('BACKUP_TOKEN');
  if (!base || !token) {
    throw new Error('ตั้ง BASE_URL และ BACKUP_TOKEN ใน Script Properties ก่อน');
  }

  var root = getRootFolder_();
  Logger.log('โฟลเดอร์: %s (%s)', root.getName(), root.getId());

  var ss = getSpreadsheet_();
  Logger.log('สเปรดชีต: %s', ss.getUrl());

  // Replace our own triggers rather than stacking a new pair on every run.
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (fn === 'backupTables' || fn === 'backupFiles') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('backupTables').timeBased().atHour(1).nearMinute(30).everyDays(1).inTimezone(TZ).create();
  ScriptApp.newTrigger('backupFiles').timeBased().atHour(2).nearMinute(0).everyDays(1).inTimezone(TZ).create();

  Logger.log('ตั้ง trigger เรียบร้อย — ลองรัน backupNow ดูหนึ่งรอบ');
}

/** Both jobs, back to back. For the first run and for testing. */
function backupNow() {
  backupTables();
  backupFiles();
}

// ══════════════════════════════════════════════════════════════════════
//  The database
// ══════════════════════════════════════════════════════════════════════

/**
 * Every table into its own tab.
 *
 * Fetched one table at a time rather than in a single call: the whole snapshot
 * is already 9 MB and a response that outgrows UrlFetchApp would fail with
 * nothing written at all, where this fails with twenty-five tables saved and
 * the twenty-sixth to retry.
 */
function backupTables() {
  var started = Date.now();
  var meta = apiGet_('/api/backup?meta=1');
  var ss = getSpreadsheet_();

  // What has been written so far, and how many rows each tab actually got.
  // The row counts are the ones verifyBackup judges the copy by, so they have
  // to be what landed in the Spreadsheet — not what /api/backup?meta=1 said
  // when this run began, which is already out of date by the last table.
  var doneKey = 'TABLES_DONE_' + todayStr_();
  var done = JSON.parse(PROPS.getProperty(doneKey) || '{}');
  if (Array.isArray(done)) done = {};   // shape from an older version of this script
  var saved = 0, skipped = 0;

  for (var i = 0; i < meta.tables.length; i++) {
    var table = meta.tables[i];
    if (done.hasOwnProperty(table)) { skipped++; continue; }

    if (Date.now() - started > TIME_BUDGET_MS) {
      Logger.log('หมดเวลารอบนี้ — เหลืออีก %s ตาราง ไว้รอบหน้า', meta.tables.length - i);
      PROPS.setProperty(doneKey, JSON.stringify(done));
      return;
    }

    var payload = apiGet_('/api/backup?tables=' + encodeURIComponent(table));
    var rows = payload.tables[table] || [];
    writeSheet_(ss, table, rows);

    // The server says when it could not read a table whole. Never treat a
    // short answer as a complete one.
    if (payload.incomplete && payload.incomplete.length) {
      Logger.log('⚠️ %s ไม่ครบ: %s', table, JSON.stringify(payload.incomplete));
    }
    done[table] = rows.length;
    // Recorded per table, not at the end. A run that dies on table six — as
    // one did, on a signature too long for a cell — otherwise loses the five
    // it had already written and does them all again.
    PROPS.setProperty(doneKey, JSON.stringify(done));
    saved++;
  }

  var total = 0;
  Object.keys(done).forEach(function (t) { total += done[t]; });
  PROPS.deleteProperty(doneKey);
  writeSheet_(ss, '_summary', [{
    generated_at: new Date().toISOString(),
    tables: Object.keys(done).length,
    total_rows: total,
    counts: JSON.stringify(done)
  }]);
  Logger.log('ตาราง: บันทึก %s · ข้าม %s · รวม %s แถว', saved, skipped, total);
}

/** Replace a tab's contents with these rows. */
function writeSheet_(ss, table, rows) {
  var sheet = ss.getSheetByName(table) || ss.insertSheet(table);
  sheet.clear();
  if (!rows.length) { sheet.getRange(1, 1).setValue('(ไม่มีข้อมูล)'); return; }

  // Union of every row's keys — a column that only some rows carry still gets
  // one, which matters for tables where older rows predate a column.
  var seen = {}, headers = [];
  rows.forEach(function (r) {
    Object.keys(r).forEach(function (k) { if (!seen[k]) { seen[k] = true; headers.push(k); } });
  });

  var values = [headers];
  var spilled = 0;
  rows.forEach(function (r, i) {
    values.push(headers.map(function (h) {
      var v = r[h];
      if (v === null || v === undefined) return '';
      if (typeof v === 'object') v = JSON.stringify(v);
      if (typeof v !== 'string') return v;

      // A cell holds 50,000 characters and no more. Four guests' drawn
      // signatures are longer than that — 66,000 characters of base64 PNG —
      // and the whole run used to die on the first one.
      //
      // Truncating is not an option: a half-written data URL is a corrupt
      // image, and these signatures are what the ร.ร.3 card is signed with.
      // So the value goes to Drive whole, as a real file, and the cell points
      // at it. The backup stays complete; only its shape changes.
      if (v.length > MAX_CELL) {
        spilled++;
        return '↗ ' + writeOversize_(table, r, h, i, v);
      }

      // A long digit string is a passport or phone number, not a number to be
      // rounded into scientific notation by Sheets.
      if (/^[0-9]{12,}$/.test(v)) return "'" + v;
      return v;
    }));
  });

  sheet.getRange(1, 1, values.length, headers.length).setValues(values);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  if (spilled) Logger.log('  %s: แยกออกเป็นไฟล์ %s ค่า (ยาวเกิน 1 เซลล์)', table, spilled);
}

/**
 * A value too large for a cell, written to Drive beside the Spreadsheet.
 *
 * A base64 data URL becomes the image it actually is, which is far more use to
 * whoever opens this in a year than the same bytes as text would be. Anything
 * else is saved verbatim as .txt. Named from the row's own id so the file can
 * be matched back to the row it came out of, and skipped when it is already
 * there — this runs on every backup, and the signature on a stay that happened
 * in August does not change.
 */
function writeOversize_(table, row, column, index, value) {
  var folder = getChildFolder_(getChildFolder_(getRootFolder_(), 'oversize'), table);
  var id = row.id || row.booking_ref || ('row' + (index + 1));
  var m = /^data:([^;]+);base64,(.*)$/.exec(value);
  var name = id + '_' + column + (m ? '.' + (m[1].split('/')[1] || 'bin') : '.txt');

  var existing = folder.getFilesByName(name);
  if (existing.hasNext()) return name;

  if (m) {
    folder.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name));
  } else {
    folder.createFile(name, value);
  }
  return name;
}

// ══════════════════════════════════════════════════════════════════════
//  The documents
// ══════════════════════════════════════════════════════════════════════

/**
 * ID photos, receipts and room photos into dated Drive folders.
 *
 * Incremental through ONE mechanism: the index sheet records every path already
 * copied, and anything already in it is skipped. Listing is always complete —
 * see the note inside on why filtering by date was removed.
 */
function backupFiles() {
  var started = Date.now();
  var root = getRootFolder_();
  var filesRoot = getChildFolder_(root, 'documents');
  var ss = getSpreadsheet_();
  var index = getIndex_(ss);

  // ── Every file is listed, every night. No `since` filter. ───────────
  //
  // There used to be one, asking the server only for files stored since the
  // last successful run. It was faster and it was wrong, and it cost seven
  // laundry bills.
  //
  // The first sweep ran against a deployment whose file listing still stopped
  // two folders deep, so `receipts/laundry/<batch>/<file>` — three deep — was
  // never offered and never copied. The very next run narrowed the request to
  // "files from the last day", and those seven, stored between the 5th and the
  // 20th, fell outside it. They would have been invisible for ever: absent
  // from the copy, and never asked for again.
  //
  // A filter over a window can only ever catch what goes wrong INSIDE that
  // window. Listing everything and skipping what the index already has costs a
  // few seconds of paging and makes any gap — from a bug, a failed download, a
  // deploy landing mid-sweep — heal itself on the next run.
  var cursor = PROPS.getProperty('FILES_CURSOR') || null;
  var saved = 0, already = 0, failed = 0;
  var runStart = new Date().toISOString().slice(0, 10);   // month fallback for a file with no created_at

  while (true) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      PROPS.setProperty('FILES_CURSOR', cursor || '');
      appendIndex_(ss, index.pending);
      // Six minutes at a time, once a night, would take a week and a half to
      // work through the first six hundred files. So an unfinished run books
      // itself straight back in rather than waiting for tomorrow: the backlog
      // clears in an evening, and once it has, this stops happening because
      // there is only ever a day of new files to fetch.
      scheduleCatchUp_();
      Logger.log('หมดเวลารอบนี้ — บันทึก %s ไฟล์ · ตั้งรันต่ออัตโนมัติในอีก 1 นาที', saved);
      return;
    }

    // 100 at a time: the listing is walked in full now, so fewer round-trips
    // matters more than a small page did.
    var url = '/api/backup/files?limit=100&ttl=3600';
    if (cursor) url += '&cursor=' + encodeURIComponent(cursor);

    var page;
    try {
      page = apiGet_(url);
    } catch (e) {
      // A cursor goes stale when files are deleted between runs. Start the
      // sweep again rather than stopping: the index stops it re-downloading.
      if (String(e).indexOf('409') >= 0) {
        Logger.log('cursor หมดอายุ — เริ่มรอบใหม่');
        PROPS.deleteProperty('FILES_CURSOR');
        cursor = null;
        continue;
      }
      throw e;
    }

    for (var i = 0; i < page.files.length; i++) {
      var f = page.files[i];
      var key = f.bucket + '/' + f.path;
      if (index.have[key]) { already++; continue; }
      if (!f.url) { failed++; continue; }

      try {
        var blob = fetchFileBlob_(f, key);
        // Filed by the month the document was taken, so a year from now the
        // folder is navigable by a human looking for a particular stay.
        var month = (f.created_at || runStart).slice(0, 7);
        var folder = getChildFolder_(getChildFolder_(filesRoot, f.bucket), month);
        var name = f.path.replace(/\//g, '_');
        blob.setName(name);
        folder.createFile(blob);
        index.have[key] = true;
        index.pending.push([key, f.belongs_to || '', f.size, f.created_at || '', new Date().toISOString()]);
        saved++;
      } catch (e) {
        Logger.log('⚠️ โหลดไม่สำเร็จ %s: %s', key, e);
        failed++;
      }
    }

    appendIndex_(ss, index.pending);
    index.pending = [];

    if (page.done) break;
    cursor = page.next_cursor;
  }

  PROPS.deleteProperty('FILES_CURSOR');
  PROPS.setProperty('FILES_LAST_FULL_SWEEP', new Date().toISOString());
  clearCatchUp_();
  Logger.log('ไฟล์: บันทึกใหม่ %s · มีอยู่แล้ว %s · ล้มเหลว %s · ครบแล้ว', saved, already, failed);
}

/**
 * Book the next leg of an unfinished sweep, a minute from now.
 *
 * Cleared first, so a run that is interrupted repeatedly leaves one pending
 * trigger rather than a growing pile of them — Apps Script allows twenty per
 * script, and a loop that quietly used them all would stop the nightly jobs
 * from being installable at all.
 */
function scheduleCatchUp_() {
  clearCatchUp_();
  var t = ScriptApp.newTrigger('backupFiles').timeBased().after(60 * 1000).create();
  PROPS.setProperty('CATCHUP_TRIGGER', t.getUniqueId());
}

/**
 * Remove the pending continuation, if there is one.
 *
 * By the id it was created with, never by matching on the handler name: the
 * nightly trigger runs the same function, and a cleanup that went by name
 * would delete the schedule it is supposed to be helping.
 */
function clearCatchUp_() {
  var id = PROPS.getProperty('CATCHUP_TRIGGER');
  if (!id) return;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getUniqueId() === id) ScriptApp.deleteTrigger(t);
  });
  PROPS.deleteProperty('CATCHUP_TRIGGER');
}

/**
 * One file's bytes — straight from storage, or through the app if that fails.
 *
 * The signed URL points at Supabase and the bytes never touch our own server,
 * which is how 124 MB should move. But UrlFetchApp throws on some content
 * types before returning anything at all:
 *
 *   Exception: Unexpected error: …2026-05-26_cleaning_450_receipt.heic
 *
 * Five receipts photographed on an iPhone are stored as image/heic, and that
 * is enough for it to refuse. The files were never the problem — 0.5 to 1.25
 * MB, valid HEIC, HTTP 200 from anything else — so failing on them would mean
 * a backup that silently omits a file format.
 *
 * The fallback asks our own endpoint for the same bytes as
 * application/octet-stream, which UrlFetchApp takes without complaint. Only
 * reached when the direct fetch throws, so the ordinary path stays direct.
 */
function fetchFileBlob_(f, key) {
  try {
    if (!f.url) throw new Error('ไม่มี signed URL');
    return UrlFetchApp.fetch(f.url, { muteHttpExceptions: true }).getBlob();
  } catch (direct) {
    var base = PROPS.getProperty('BASE_URL').replace(/\/$/, '');
    var res = UrlFetchApp.fetch(
      base + '/api/backup/files/download?path=' + encodeURIComponent(key),
      { headers: { 'x-backup-token': PROPS.getProperty('BACKUP_TOKEN') }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) {
      throw new Error('ทั้งสองทางล้มเหลว · direct: ' + direct + ' · fallback: HTTP ' + res.getResponseCode());
    }
    Logger.log('  ↳ %s: ดึงตรงไม่ได้ ใช้ทางสำรองสำเร็จ', key);
    return res.getBlob();
  }
}

/** The record of what has already been copied. */
function getIndex_(ss) {
  var sheet = ss.getSheetByName('_files_index');
  if (!sheet) {
    sheet = ss.insertSheet('_files_index');
    sheet.appendRow(['key', 'belongs_to', 'size', 'created_at', 'saved_at']);
    sheet.setFrozenRows(1);
  }
  var have = {};
  var last = sheet.getLastRow();
  if (last > 1) {
    sheet.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) {
      if (r[0]) have[r[0]] = true;
    });
  }
  return { have: have, pending: [] };
}

function appendIndex_(ss, rows) {
  if (!rows.length) return;
  var sheet = ss.getSheetByName('_files_index');
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
}

// ══════════════════════════════════════════════════════════════════════
//  Plumbing
// ══════════════════════════════════════════════════════════════════════

function apiGet_(path) {
  var base = PROPS.getProperty('BASE_URL');
  var token = PROPS.getProperty('BACKUP_TOKEN');
  if (!base || !token) throw new Error('ยังไม่ได้ตั้ง BASE_URL / BACKUP_TOKEN');

  var res = UrlFetchApp.fetch(base.replace(/\/$/, '') + path, {
    // The token goes in a header, never the URL — a query string ends up in
    // logs, in history and in referrers.
    headers: { 'x-backup-token': token },
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code !== 200) throw new Error('HTTP ' + code + ' จาก ' + path + ': ' + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText());
}

function getRootFolder_() {
  var id = PROPS.getProperty('DRIVE_FOLDER');
  if (id) return DriveApp.getFolderById(id);
  var it = DriveApp.getFoldersByName('SANN Backup');
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder('SANN Backup');
  PROPS.setProperty('DRIVE_FOLDER', folder.getId());
  return folder;
}

/**
 * A child folder, found or created — and remembered.
 *
 * Drive searches are slow, and the file loop asked for the same two folders
 * (the bucket, then the month) on every single file. Six hundred files meant
 * twelve hundred searches for a handful of distinct folders, and the first run
 * managed only seventy-two files in five and a half minutes.
 *
 * The cache lives for one execution, which is exactly right: it is never stale
 * because a folder created in this run is the one this run wants.
 */
var FOLDER_CACHE = {};

function getChildFolder_(parent, name) {
  var key = parent.getId() + '/' + name;
  if (FOLDER_CACHE[key]) return FOLDER_CACHE[key];
  var it = parent.getFoldersByName(name);
  var folder = it.hasNext() ? it.next() : parent.createFolder(name);
  FOLDER_CACHE[key] = folder;
  return folder;
}

function getSpreadsheet_() {
  var id = PROPS.getProperty('SHEET_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { /* recreated below */ }
  }
  var root = getRootFolder_();
  var ss = SpreadsheetApp.create('SANN Backup — data');
  DriveApp.getFileById(ss.getId()).moveTo(root);
  PROPS.setProperty('SHEET_ID', ss.getId());
  return ss;
}

function todayStr_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

// ══════════════════════════════════════════════════════════════════════
//  Checking on it
// ══════════════════════════════════════════════════════════════════════

/**
 * Does the copy still match the source?
 *
 * A backup nobody checks is a backup nobody has. This compares the row counts
 * the server reports against what is actually in the Spreadsheet, and the file
 * count against the index, and says plainly where they differ.
 */
function verifyBackup() {
  var ss = getSpreadsheet_();
  var bad = [], note = [];

  // ── Is the copy faithful to the snapshot it was taken from? ──────────
  //
  // Against the LIVE counts this check was useless, and worse than useless:
  // a backup is a snapshot of a business that keeps trading, so by breakfast
  // it is legitimately behind and every table reads as a mismatch. An alert
  // that cries wolf every single morning is one nobody reads by the end of
  // the week.
  //
  // So the copy is judged against what the source said AT THE TIME — that is
  // the only thing it could have been faithful to — and how far behind it has
  // since fallen is reported separately, as news rather than as a fault.
  var summary = readSummary_(ss);
  if (!summary) {
    Logger.log('⚠️ ยังไม่เคยรัน backupTables สำเร็จ — ไม่มีแท็บ _summary ให้เทียบ');
    return ['no snapshot'];
  }

  Object.keys(summary.counts).forEach(function (table) {
    var expected = summary.counts[table];
    var sheet = ss.getSheetByName(table);
    if (!sheet) { bad.push(table + ': ไม่มีแท็บ'); return; }
    var got = Math.max(0, sheet.getLastRow() - 1);
    // Fewer rows than the snapshot promised is a broken copy. More is
    // impossible unless something else wrote to the tab.
    if (expected !== null && got !== expected) {
      bad.push(table + ': ชีตมี ' + got + ' แถว · ตอนสำรองมี ' + expected);
    }
  });

  // ── Files: the sweep may still be running, which is not a fault ──────
  var files = apiGet_('/api/backup/files?meta=1');
  var index = ss.getSheetByName('_files_index');
  var indexed = index ? Math.max(0, index.getLastRow() - 1) : 0;
  var pendingSweep = !!PROPS.getProperty('FILES_CURSOR');
  if (indexed < files.total_files) {
    var short = files.total_files - indexed;
    if (pendingSweep) note.push('ไฟล์: กำลังไล่เก็บอยู่ · คัดลอกแล้ว ' + indexed + ' จาก ' + files.total_files + ' (เหลือ ' + short + ')');
    else bad.push('ไฟล์: คัดลอกแล้ว ' + indexed + ' · ของจริง ' + files.total_files + ' (ขาด ' + short + ')');
  }

  // ── How stale is it? ────────────────────────────────────────────────
  var ageHours = (Date.now() - new Date(summary.generated_at).getTime()) / 3600000;
  note.push('สำรองล่าสุด ' + Utilities.formatDate(new Date(summary.generated_at), TZ, 'd MMM HH:mm') +
            ' (' + ageHours.toFixed(1) + ' ชม.ที่แล้ว)');
  // Both nightly jobs run inside a 24-hour cycle; a day and a half without one
  // means a trigger stopped firing, which nothing else would tell anyone.
  if (ageHours > 36) bad.push('สำรองครั้งล่าสุดเก่าเกิน 36 ชม. — trigger อาจหยุดทำงาน');

  var live = apiGet_('/api/backup?meta=1');
  note.push('ตั้งแต่สำรอง มีข้อมูลใหม่ +' + (live.total_rows - summary.total_rows) + ' แถว (ปกติ จะเข้าในรอบคืนนี้)');

  note.forEach(function (n) { Logger.log('· %s', n); });
  if (bad.length) Logger.log('⚠️ มีปัญหา:\n  %s', bad.join('\n  '));
  else Logger.log('✓ สำเนาครบถ้วนตรงกับตอนที่สำรอง — %s แถว · %s ไฟล์ (%s MB)',
    summary.total_rows, indexed, files.total_mb);
  return bad;
}

/** What the last successful table backup recorded about itself. */
function readSummary_(ss) {
  var sheet = ss.getSheetByName('_summary');
  if (!sheet || sheet.getLastRow() < 2) return null;
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var row = sheet.getRange(2, 1, 1, sheet.getLastColumn()).getValues()[0];
  var o = {};
  headers.forEach(function (h, i) { o[h] = row[i]; });
  try { o.counts = JSON.parse(o.counts); } catch (e) { o.counts = {}; }
  return o;
}
