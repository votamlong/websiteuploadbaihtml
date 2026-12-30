import { CONFIG, SHEETS, SHEET_MAP } from '../config.js';
import { getStudentsCache, updateStudentsCache } from '../db.js';
import { extractStudentsFromRows, parseCsv } from './csvParser.js';

async function fetchSheetViaCsv(sheetName) {
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    CONFIG.googleSheetId
  )}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;

  const response = await fetch(url, {
    headers: {
      'User-Agent': 'HTML-Homework-Portal/1.0',
    },
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} khi đọc CSV sheet ${sheetName}`);
  }

  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();

  // Nếu Google chuyển hướng về trang đăng nhập HTML thay vì CSV
  if (contentType.includes('text/html') || text.trim().startsWith('<!DOCTYPE html')) {
    throw new Error(
      `Không thể đọc sheet ${sheetName} (Google Sheet có thể chưa bật quyền "Bất kỳ ai có đường liên kết đều có thể xem").`
    );
  }

  const rows = parseCsv(text);
  return extractStudentsFromRows(rows, sheetName);
}

async function fetchSheetViaApiV4(sheetName) {
  const range = `${sheetName}!A1:L250`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    CONFIG.googleSheetId
  )}/values/${encodeURIComponent(range)}?key=${encodeURIComponent(
    CONFIG.googleSheetsApiKey
  )}`;

  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Google Sheets API HTTP ${response.status}: ${body.slice(0, 150)}`);
  }

  const data = await response.json();
  const rows = Array.isArray(data.values) ? data.values : [];
  return extractStudentsFromRows(rows, sheetName);
}

async function fetchSheetViaAppsScript(sheetName) {
  const url = new URL(CONFIG.googleAppsScriptUrl);
  url.searchParams.set('action', 'getSheet');
  url.searchParams.set('sheet', sheetName);
  if (CONFIG.googleAppsScriptSecret) {
    url.searchParams.set('secret', CONFIG.googleAppsScriptSecret);
  }

  const response = await fetch(url.toString(), { signal: AbortSignal.timeout(20000) });
  if (!response.ok) {
    throw new Error(`Apps Script HTTP ${response.status} khi đọc sheet ${sheetName}`);
  }
  const data = await response.json();
  if (data.error) throw new Error(data.error);
  const rows = Array.isArray(data.values) ? data.values : [];
  return extractStudentsFromRows(rows, sheetName);
}

export async function fetchSheetStudents(sheetName) {
  if (!SHEET_MAP.has(sheetName)) {
    throw new Error(`Tên sheet không nằm trong danh sách 28 lớp: ${sheetName}`);
  }

  // Ưu tiên API Key -> CSV công khai -> Apps Script fallback
  const attempts = [];
  if (CONFIG.googleSheetsApiKey) {
    attempts.push({ source: 'api_v4', fn: () => fetchSheetViaApiV4(sheetName) });
  }
  attempts.push({ source: 'csv_public', fn: () => fetchSheetViaCsv(sheetName) });
  if (CONFIG.googleAppsScriptUrl) {
    attempts.push({ source: 'apps_script', fn: () => fetchSheetViaAppsScript(sheetName) });
  }

  let lastError = null;
  for (const attempt of attempts) {
    try {
      const parsed = await attempt.fn();
      return {
        sheetName,
        source: attempt.source,
        syncedAt: new Date().toISOString(),
        students: parsed.students,
        meta: parsed.meta,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error(`Không thể đồng bộ sheet ${sheetName}`);
}

export async function syncSingleSheet(sheetName) {
  const result = await fetchSheetStudents(sheetName);
  await updateStudentsCache((cache) => {
    cache.sheets[sheetName] = {
      sheetName,
      source: result.source,
      syncedAt: result.syncedAt,
      count: result.students.length,
      error: null,
      meta: result.meta,
      students: result.students,
    };
    cache.lastSyncedAt = result.syncedAt;
  });
  return result;
}

export async function syncAllSheets({ concurrency = 6 } = {}) {
  const queue = [...SHEETS.map((s) => s.sheetName)];
  const results = {};
  const errors = [];

  async function worker() {
    while (queue.length > 0) {
      const sheetName = queue.shift();
      if (!sheetName) break;
      try {
        const res = await fetchSheetStudents(sheetName);
        results[sheetName] = {
          sheetName,
          source: res.source,
          syncedAt: res.syncedAt,
          count: res.students.length,
          error: null,
          meta: res.meta,
          students: res.students,
        };
      } catch (err) {
        errors.push({ sheetName, message: err.message });
        results[sheetName] = {
          sheetName,
          source: null,
          syncedAt: new Date().toISOString(),
          count: 0,
          error: err.message,
          students: [],
        };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, SHEETS.length) }, () => worker()));

  const now = new Date().toISOString();
  await updateStudentsCache((cache) => {
    for (const [sheetName, entry] of Object.entries(results)) {
      // Giữ lại danh sách cũ nếu lần đồng bộ này lỗi nhưng trước đó có dữ liệu
      if (entry.error && cache.sheets[sheetName]?.students?.length > 0) {
        cache.sheets[sheetName] = {
          ...cache.sheets[sheetName],
          error: entry.error,
        };
      } else {
        cache.sheets[sheetName] = entry;
      }
    }
    cache.lastSyncedAt = now;
  });

  const totalStudents = Object.values(results).reduce((sum, item) => sum + item.count, 0);
  const successCount = SHEETS.length - errors.length;

  return {
    lastSyncedAt: now,
    totalSheets: SHEETS.length,
    successCount,
    errorCount: errors.length,
    totalStudents,
    errors,
  };
}

export async function getStudentsForSheet(sheetName, { autoSyncIfMissing = true } = {}) {
  if (!SHEET_MAP.has(sheetName)) {
    throw new Error(`Sheet không hợp lệ: ${sheetName}`);
  }
  const cache = await getStudentsCache();
  const cached = cache.sheets[sheetName];
  if (cached && Array.isArray(cached.students) && cached.students.length > 0) {
    return cached;
  }
  if (autoSyncIfMissing) {
    const synced = await syncSingleSheet(sheetName);
    return {
      sheetName,
      source: synced.source,
      syncedAt: synced.syncedAt,
      count: synced.students.length,
      error: null,
      meta: synced.meta,
      students: synced.students,
    };
  }
  return {
    sheetName,
    source: null,
    syncedAt: null,
    count: 0,
    error: null,
    students: [],
  };
}

export async function pushScoresToGoogleSheet({
  sheetName,
  targetColumn,
  assignmentTitle,
  scores,
}) {
  if (!CONFIG.googleAppsScriptUrl) {
    const err = new Error(
      'Chưa cấu hình GOOGLE_APPS_SCRIPT_URL trong file .env. Hãy triển khai file google-apps-script/Code.gs và dán URL Web App vào .env.'
    );
    err.code = 'APPS_SCRIPT_NOT_CONFIGURED';
    throw err;
  }

  const response = await fetch(CONFIG.googleAppsScriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'writeScores',
      secret: CONFIG.googleAppsScriptSecret,
      sheetName,
      targetColumn,
      assignmentTitle,
      scores,
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!response.ok) {
    const txt = await response.text();
    throw new Error(`Apps Script trả về lỗi HTTP ${response.status}: ${txt.slice(0, 200)}`);
  }

  const data = await response.json();
  if (data.error) {
    throw new Error(`Apps Script báo lỗi: ${data.error}`);
  }
  return data;
}
