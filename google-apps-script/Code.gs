/**
 * Google Apps Script tùy chọn (gắn trực tiếp vào Google Sheet sổ điểm của giáo viên)
 * Hỗ trợ:
 *  1. doGet: Đọc sheet ngay cả khi Google Sheet để chế độ riêng tư (không cần công khai link).
 *  2. doPost: Ghi ngược điểm số từ website về đúng cột điểm (VD: TX1, TX2, TX3, TX4, ĐĐGgk, ĐĐGck).
 *
 * Cách triển khai:
 *  1. Mở Google Sheet -> Tiện ích mở rộng (Extensions) -> Apps Script.
 *  2. Dán toàn bộ code này vào Code.gs, sửa SECRET_KEY cho trùng với GOOGLE_APPS_SCRIPT_SECRET trong file .env.
 *  3. Bấm Triển khai (Deploy) -> Tùy chọn triển khai mới (New deployment) -> Ứng dụng web (Web app):
 *     - Thực thi với tư cách: Tôi (Me)
 *     - Người có quyền truy cập: Bất kỳ ai (Anyone)
 *  4. Copy URL Web App (dạng https://script.google.com/macros/s/.../exec) dán vào GOOGLE_APPS_SCRIPT_URL trong .env.
 */

var SECRET_KEY = ''; // Đặt giống GOOGLE_APPS_SCRIPT_SECRET trong .env (để trống nếu không dùng)

function jsonOutput(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function normalizeStr(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (SECRET_KEY && params.secret !== SECRET_KEY) {
      return jsonOutput({ error: 'Sai mã bảo mật (secret).' });
    }

    var sheetName = params.sheet;
    if (!sheetName) {
      return jsonOutput({ error: 'Thiếu tham số sheet.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      return jsonOutput({ error: 'Không tìm thấy sheet: ' + sheetName });
    }

    var lastRow = Math.min(sheet.getLastRow(), 250);
    var lastCol = Math.min(Math.max(sheet.getLastColumn(), 12), 20);
    var values =
      lastRow > 0 ? sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues() : [];

    return jsonOutput({ sheet: sheetName, values: values });
  } catch (err) {
    return jsonOutput({ error: String(err) });
  }
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (SECRET_KEY && payload.secret !== SECRET_KEY) {
      return jsonOutput({ error: 'Sai mã bảo mật (secret).' });
    }

    if (payload.action !== 'writeScores') {
      return jsonOutput({ error: 'Action không được hỗ trợ.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(payload.sheetName);
    if (!sheet) {
      return jsonOutput({ error: 'Không tìm thấy sheet: ' + payload.sheetName });
    }

    var targetColName = normalizeStr(payload.targetColumn);
    var lastRow = sheet.getLastRow();
    var lastCol = Math.max(sheet.getLastColumn(), 13);
    var grid = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();

    // Dò dòng tiêu đề chứa tên cột điểm (TX1, TX2, ĐĐGgk, ...) và cột Mã HS / Họ tên
    var targetColIdx = -1;
    var codeColIdx = 1; // Cột B
    var nameColIdx = 2; // Cột C (+ D)

    for (var r = 0; r < Math.min(15, grid.length); r++) {
      for (var c = 0; c < grid[r].length; c++) {
        var norm = normalizeStr(grid[r][c]);
        if (!norm) continue;
        if (norm === targetColName || norm.indexOf(targetColName) !== -1) {
          targetColIdx = c;
        }
        if (norm.indexOf('ma hoc sinh') !== -1) codeColIdx = c;
        if (norm.indexOf('ho va ten') !== -1) nameColIdx = c;
      }
      if (targetColIdx !== -1) break;
    }

    if (targetColIdx === -1) {
      return jsonOutput({
        error: 'Không tìm thấy cột "' + payload.targetColumn + '" trong sheet ' + payload.sheetName,
      });
    }

    var scores = payload.scores || [];
    var updated = 0;

    for (var i = 0; i < scores.length; i++) {
      var item = scores[i];
      var code = String(item.studentCode || '').trim();
      var targetName = normalizeStr(item.fullName);

      for (var rowIdx = 0; rowIdx < grid.length; rowIdx++) {
        var rowCode = String(grid[rowIdx][codeColIdx] || '').trim();
        var rowFullName = normalizeStr(
          (grid[rowIdx][nameColIdx] || '') + ' ' + (grid[rowIdx][nameColIdx + 1] || '')
        );

        var matched = (code && rowCode && rowCode === code) || (targetName && rowFullName === targetName);
        if (matched) {
          sheet.getRange(rowIdx + 1, targetColIdx + 1).setValue(item.score);
          updated++;
          break;
        }
      }
    }

    return jsonOutput({
      ok: true,
      sheetName: payload.sheetName,
      targetColumn: payload.targetColumn,
      updatedCount: updated,
      totalSent: scores.length,
    });
  } catch (err) {
    return jsonOutput({ error: String(err) });
  }
}
