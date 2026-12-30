import {
  DEFAULT_GOOGLE_SHEET_ID,
  SHEETS,
  SHEET_GROUPS,
  SHEET_MAP,
} from '../../shared/sheets.js';
import { extractStudentsFromRows, parseCsv } from '../../server/services/csvParser.js';

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const KV_ASSIGNMENTS = 'db:assignments';
const KV_SUBMISSIONS = 'db:submissions';
const KV_STUDENTS_CACHE = 'cache:students';
const MAX_HTML_SIZE = 15 * 1024 * 1024; // 15MB (KV hỗ trợ tối đa 25MB/value)

function getConfig(env) {
  return {
    teacherPassword: String(env.TEACHER_PASSWORD || 'giaovien2026'),
    authSecret: String(env.AUTH_SECRET || 'thcs-binh-tan-html-portal-secret-2026'),
    googleSheetId: String(env.GOOGLE_SHEET_ID || DEFAULT_GOOGLE_SHEET_ID),
    googleSheetsApiKey: String(env.GOOGLE_SHEETS_API_KEY || '').trim(),
    googleAppsScriptUrl: String(env.GOOGLE_APPS_SCRIPT_URL || '').trim(),
    googleAppsScriptSecret: String(env.GOOGLE_APPS_SCRIPT_SECRET || '').trim(),
  };
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function generateId(prefix = '') {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return prefix ? `${prefix}_${hex}` : hex;
}

function base64UrlEncode(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecodeToString(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function signHmac(data, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return base64UrlEncode(sig);
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function createAuthToken(secret) {
  const payload = { role: 'teacher', iat: Date.now(), exp: Date.now() + TOKEN_TTL_MS };
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const sig = await signHmac(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

async function verifyAuthToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expected = await signHmac(payloadB64, secret);
  if (!constantTimeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(base64UrlDecodeToString(payloadB64));
    if (payload.role !== 'teacher') return null;
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

async function getTeacherFromRequest(request, url, config) {
  const authHeader = request.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const queryToken = (url.searchParams.get('token') || '').trim();
  const token = bearer || queryToken;
  return verifyAuthToken(token, config.authSecret);
}

function requireKv(env) {
  if (!env.PORTAL_KV) {
    const err = new Error(
      'Chưa gắn Cloudflare KV binding tên "PORTAL_KV". Hãy vào Cloudflare Pages → Settings → Functions → KV namespace bindings và thêm biến PORTAL_KV.'
    );
    err.status = 500;
    throw err;
  }
  return env.PORTAL_KV;
}

async function getAssignments(kv) {
  const data = await kv.get(KV_ASSIGNMENTS, 'json');
  return Array.isArray(data) ? data : [];
}

async function saveAssignments(kv, list) {
  await kv.put(KV_ASSIGNMENTS, JSON.stringify(list));
}

async function getSubmissions(kv) {
  const data = await kv.get(KV_SUBMISSIONS, 'json');
  return Array.isArray(data) ? data : [];
}

async function saveSubmissions(kv, list) {
  await kv.put(KV_SUBMISSIONS, JSON.stringify(list));
}

async function getStudentsCache(kv) {
  const data = await kv.get(KV_STUDENTS_CACHE, 'json');
  if (data && typeof data === 'object' && data.sheets) return data;
  return { lastSyncedAt: null, sheets: {} };
}

async function saveStudentsCache(kv, cache) {
  await kv.put(KV_STUDENTS_CACHE, JSON.stringify(cache));
}

async function fetchSheetStudents(sheetName, config) {
  if (!SHEET_MAP.has(sheetName)) {
    throw new Error(`Tên sheet không hợp lệ: ${sheetName}`);
  }

  const attempts = [];
  if (config.googleSheetsApiKey) {
    attempts.push({
      source: 'api_v4',
      fn: async () => {
        const range = `${sheetName}!A1:L250`;
        const u = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          config.googleSheetId
        )}/values/${encodeURIComponent(range)}?key=${encodeURIComponent(
          config.googleSheetsApiKey
        )}`;
        const r = await fetch(u);
        if (!r.ok) throw new Error(`Sheets API HTTP ${r.status}`);
        const d = await r.json();
        return extractStudentsFromRows(Array.isArray(d.values) ? d.values : [], sheetName);
      },
    });
  }

  attempts.push({
    source: 'csv_public',
    fn: async () => {
      const u = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
        config.googleSheetId
      )}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
      const r = await fetch(u);
      if (!r.ok) throw new Error(`HTTP ${r.status} khi đọc CSV sheet ${sheetName}`);
      const ct = r.headers.get('content-type') || '';
      const txt = await r.text();
      if (ct.includes('text/html') || txt.trim().startsWith('<!DOCTYPE html')) {
        throw new Error(
          `Không thể đọc sheet ${sheetName}. Kiểm tra quyền chia sẻ "Bất kỳ ai có đường liên kết đều có thể xem".`
        );
      }
      return extractStudentsFromRows(parseCsv(txt), sheetName);
    },
  });

  if (config.googleAppsScriptUrl) {
    attempts.push({
      source: 'apps_script',
      fn: async () => {
        const u = new URL(config.googleAppsScriptUrl);
        u.searchParams.set('action', 'getSheet');
        u.searchParams.set('sheet', sheetName);
        if (config.googleAppsScriptSecret) {
          u.searchParams.set('secret', config.googleAppsScriptSecret);
        }
        const r = await fetch(u.toString());
        if (!r.ok) throw new Error(`Apps Script HTTP ${r.status}`);
        const d = await r.json();
        if (d.error) throw new Error(d.error);
        return extractStudentsFromRows(Array.isArray(d.values) ? d.values : [], sheetName);
      },
    });
  }

  let lastErr = null;
  for (const att of attempts) {
    try {
      const parsed = await att.fn();
      return {
        sheetName,
        source: att.source,
        syncedAt: new Date().toISOString(),
        students: parsed.students,
        meta: parsed.meta,
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`Không thể đồng bộ sheet ${sheetName}`);
}

async function syncSingleSheet(kv, sheetName, config) {
  const res = await fetchSheetStudents(sheetName, config);
  const cache = await getStudentsCache(kv);
  cache.sheets[sheetName] = {
    sheetName,
    source: res.source,
    syncedAt: res.syncedAt,
    count: res.students.length,
    error: null,
    meta: res.meta,
    students: res.students,
  };
  cache.lastSyncedAt = res.syncedAt;
  await saveStudentsCache(kv, cache);
  return res;
}

async function syncAllSheets(kv, config) {
  const queue = SHEETS.map((s) => s.sheetName);
  const results = {};
  const errors = [];

  async function worker() {
    while (queue.length > 0) {
      const sheetName = queue.shift();
      if (!sheetName) break;
      try {
        const res = await fetchSheetStudents(sheetName, config);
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

  await Promise.all(Array.from({ length: 6 }, () => worker()));
  const cache = await getStudentsCache(kv);
  const now = new Date().toISOString();
  for (const [sn, entry] of Object.entries(results)) {
    if (entry.error && cache.sheets[sn]?.students?.length > 0) {
      cache.sheets[sn] = { ...cache.sheets[sn], error: entry.error };
    } else {
      cache.sheets[sn] = entry;
    }
  }
  cache.lastSyncedAt = now;
  await saveStudentsCache(kv, cache);

  const totalStudents = Object.values(results).reduce((sum, item) => sum + item.count, 0);
  return {
    lastSyncedAt: now,
    totalSheets: SHEETS.length,
    successCount: SHEETS.length - errors.length,
    errorCount: errors.length,
    totalStudents,
    errors,
  };
}

async function getStudentsForSheet(kv, sheetName, config) {
  if (!SHEET_MAP.has(sheetName)) {
    const err = new Error(`Sheet không hợp lệ: ${sheetName}`);
    err.status = 404;
    throw err;
  }
  const cache = await getStudentsCache(kv);
  const cached = cache.sheets[sheetName];
  if (cached && Array.isArray(cached.students) && cached.students.length > 0) {
    return cached;
  }
  const synced = await syncSingleSheet(kv, sheetName, config);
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

function parseTargetSheets(raw) {
  let arr = [];
  if (Array.isArray(raw)) arr = raw;
  else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      arr = Array.isArray(parsed) ? parsed : [raw];
    } catch {
      arr = raw.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return [...new Set(arr.filter((s) => SHEET_MAP.has(s)))];
}

function formatViDateTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('vi-VN', {
      hour12: false,
      timeZone: 'Asia/Ho_Chi_Minh',
    });
  } catch {
    return iso;
  }
}

function escapeCsvCell(val) {
  const str = String(val ?? '');
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function buildResultsPayload(kv, sheetName, assignmentId, config) {
  const sheetInfo = SHEET_MAP.get(sheetName);
  if (!sheetInfo) {
    const err = new Error('Lớp/sheet không hợp lệ.');
    err.status = 400;
    throw err;
  }

  const [roster, assignments, allSubs] = await Promise.all([
    getStudentsForSheet(kv, sheetName, config),
    getAssignments(kv),
    getSubmissions(kv),
  ]);

  const classAssignments = assignments
    .filter((a) => (a.targetSheets || []).includes(sheetName))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const selectedAssignment = assignmentId
    ? assignments.find((a) => a.id === assignmentId) || null
    : classAssignments[0] || null;

  const submissions = selectedAssignment
    ? allSubs.filter(
        (s) => s.sheetName === sheetName && s.assignmentId === selectedAssignment.id
      )
    : [];

  const subByKey = new Map(submissions.map((s) => [s.studentKey, s]));
  const matchedKeys = new Set();

  const rows = (roster.students || []).map((st) => {
    const sub = subByKey.get(st.studentKey) || null;
    if (sub) matchedKeys.add(st.studentKey);
    return {
      studentKey: st.studentKey,
      stt: st.stt,
      studentCode: st.studentCode,
      fullName: st.fullName,
      dob: st.dob,
      status: sub ? 'submitted' : 'not_submitted',
      submission: sub,
    };
  });

  for (const sub of submissions) {
    if (!matchedKeys.has(sub.studentKey)) {
      rows.push({
        studentKey: sub.studentKey,
        stt: sub.stt ?? '',
        studentCode: sub.studentCode || '',
        fullName: sub.studentName,
        dob: '',
        status: 'submitted',
        submission: sub,
        notInCurrentSheet: true,
      });
    }
  }

  const totalStudents = rows.length;
  const submittedRows = rows.filter((r) => r.status === 'submitted');
  const submittedCount = submittedRows.length;
  const scoredValues = submittedRows
    .map((r) => r.submission?.score)
    .filter((v) => typeof v === 'number' && !Number.isNaN(v));

  return {
    sheet: sheetInfo,
    syncedAt: roster.syncedAt,
    assignments: classAssignments,
    selectedAssignment,
    stats: {
      totalStudents,
      submittedCount,
      notSubmittedCount: totalStudents - submittedCount,
      completionRate: totalStudents > 0 ? Math.round((submittedCount / totalStudents) * 100) : 0,
      scoredCount: scoredValues.length,
      averageScore:
        scoredValues.length > 0
          ? Number((scoredValues.reduce((a, b) => a + b, 0) / scoredValues.length).toFixed(2))
          : null,
    },
    rows,
  };
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const config = getConfig(env);

  try {
    if (pathname === '/api/health' && method === 'GET') {
      return json({
        ok: true,
        runtime: 'cloudflare-pages',
        hasKv: Boolean(env.PORTAL_KV),
        timestamp: new Date().toISOString(),
      });
    }

    // ==================== PUBLIC ROUTES ====================
    if (pathname === '/api/public/classes' && method === 'GET') {
      const kv = requireKv(env);
      const [assignments, cache] = await Promise.all([
        getAssignments(kv),
        getStudentsCache(kv),
      ]);
      const openAssignments = assignments.filter((a) => a.isOpen);
      const openCountBySheet = new Map();
      for (const a of openAssignments) {
        for (const sn of a.targetSheets || []) {
          openCountBySheet.set(sn, (openCountBySheet.get(sn) || 0) + 1);
        }
      }
      const activeSheets = SHEETS.filter((s) => (openCountBySheet.get(s.sheetName) || 0) > 0).map(
        (s) => ({
          ...s,
          openAssignmentCount: openCountBySheet.get(s.sheetName) || 0,
          studentCount: cache.sheets[s.sheetName]?.count ?? null,
        })
      );
      const groups = SHEET_GROUPS.map((g) => ({
        ...g,
        classes: activeSheets.filter((s) => s.subjectKey === g.key),
      })).filter((g) => g.classes.length > 0);

      return json({
        totalOpenAssignments: openAssignments.length,
        totalActiveClasses: activeSheets.length,
        groups,
        classes: activeSheets,
      });
    }

    let match = pathname.match(/^\/api\/public\/sheets\/([^/]+)\/students$/);
    if (match && method === 'GET') {
      const kv = requireKv(env);
      const sheetName = decodeURIComponent(match[1]);
      const sheetInfo = SHEET_MAP.get(sheetName);
      if (!sheetInfo) return json({ error: 'Không tìm thấy lớp học này.' }, 404);

      const [roster, assignments] = await Promise.all([
        getStudentsForSheet(kv, sheetName, config),
        getAssignments(kv),
      ]);

      const openAssignments = assignments
        .filter((a) => a.isOpen && (a.targetSheets || []).includes(sheetName))
        .map((a) => ({
          id: a.id,
          title: a.title,
          description: a.description,
          originalFileName: a.originalFileName,
          createdAt: a.createdAt,
          updatedAt: a.updatedAt,
        }));

      return json({
        sheet: sheetInfo,
        syncedAt: roster.syncedAt,
        students: roster.students || [],
        assignments: openAssignments,
      });
    }

    match = pathname.match(/^\/api\/public\/sheets\/([^/]+)\/assignments$/);
    if (match && method === 'GET') {
      const kv = requireKv(env);
      const sheetName = decodeURIComponent(match[1]);
      if (!SHEET_MAP.has(sheetName)) return json({ error: 'Không tìm thấy lớp học này.' }, 404);
      const studentKey = (url.searchParams.get('studentKey') || '').trim();

      const [assignments, submissions] = await Promise.all([
        getAssignments(kv),
        getSubmissions(kv),
      ]);

      const openAssignments = assignments
        .filter((a) => a.isOpen && (a.targetSheets || []).includes(sheetName))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .map((a) => ({
          id: a.id,
          title: a.title,
          description: a.description,
          originalFileName: a.originalFileName,
          createdAt: a.createdAt,
          updatedAt: a.updatedAt,
          mySubmission: studentKey
            ? submissions.find(
                (s) =>
                  s.assignmentId === a.id &&
                  s.sheetName === sheetName &&
                  s.studentKey === studentKey
              ) || null
            : null,
        }));

      return json({ assignments: openAssignments });
    }

    match = pathname.match(/^\/api\/public\/assignments\/([^/]+)\/file$/);
    if (match && method === 'GET') {
      const kv = requireKv(env);
      const id = decodeURIComponent(match[1]);
      const assignments = await getAssignments(kv);
      const assignment = assignments.find((a) => a.id === id);
      if (!assignment) return new Response('Không tìm thấy bài tập.', { status: 404 });

      if (!assignment.isOpen) {
        const teacher = await getTeacherFromRequest(request, url, config);
        if (!teacher) {
          return new Response(
            '<!doctype html><html lang="vi"><meta charset="utf-8"><body style="font-family:sans-serif;padding:32px;text-align:center;"><h2>Bài tập này hiện đang đóng</h2><p>Vui lòng quay lại sau hoặc liên hệ giáo viên.</p></body></html>',
            { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      }

      const htmlContent = await kv.get(`file:${assignment.storedFileName}`, 'text');
      if (htmlContent === null) {
        return new Response('File HTML bài tập không tồn tại hoặc đã bị xóa.', { status: 404 });
      }

      return new Response(htmlContent, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (pathname === '/api/public/submissions' && method === 'POST') {
      const kv = requireKv(env);
      const body = await request.json();
      const {
        assignmentId,
        sheetName,
        studentKey,
        studentName,
        studentCode,
        stt,
        score,
        maxScore,
        correctCount,
        totalQuestions,
        details,
        submittedVia,
      } = body || {};

      if (!assignmentId || !sheetName || !studentKey || !studentName) {
        return json({ error: 'Thiếu thông tin bắt buộc (bài tập, lớp hoặc họ tên học sinh).' }, 400);
      }
      if (!SHEET_MAP.has(sheetName)) return json({ error: 'Lớp học không hợp lệ.' }, 400);

      const [assignments, submissions] = await Promise.all([
        getAssignments(kv),
        getSubmissions(kv),
      ]);

      const assignment = assignments.find((a) => a.id === assignmentId);
      if (!assignment) return json({ error: 'Không tìm thấy bài tập.' }, 404);
      if (!assignment.isOpen) return json({ error: 'Bài tập này đã đóng, không thể nộp thêm.' }, 403);
      if (!(assignment.targetSheets || []).includes(sheetName)) {
        return json({ error: 'Bài tập này không áp dụng cho lớp đã chọn.' }, 400);
      }

      const normalizedScore =
        score !== undefined && score !== null && score !== '' && !Number.isNaN(Number(score))
          ? Number(Number(score).toFixed(2))
          : null;
      const normalizedMaxScore =
        maxScore !== undefined && maxScore !== null && maxScore !== '' && !Number.isNaN(Number(maxScore))
          ? Number(Number(maxScore).toFixed(2))
          : null;

      const now = new Date().toISOString();
      const existingIndex = submissions.findIndex(
        (s) => s.assignmentId === assignmentId && s.sheetName === sheetName && s.studentKey === studentKey
      );

      let saved;
      if (existingIndex >= 0) {
        const prev = submissions[existingIndex];
        const history = Array.isArray(prev.history) ? [...prev.history] : [];
        history.push({
          score: prev.score,
          maxScore: prev.maxScore,
          submittedAt: prev.submittedAt,
          details: prev.details || '',
        });
        saved = {
          ...prev,
          studentName: String(studentName).trim(),
          studentCode: String(studentCode || prev.studentCode || '').trim(),
          stt: stt ?? prev.stt ?? null,
          score: normalizedScore !== null ? normalizedScore : prev.score,
          maxScore: normalizedMaxScore !== null ? normalizedMaxScore : prev.maxScore,
          correctCount: correctCount ?? prev.correctCount ?? null,
          totalQuestions: totalQuestions ?? prev.totalQuestions ?? null,
          details: details ? String(details).slice(0, 500) : prev.details || '',
          submittedVia: submittedVia || 'manual',
          submittedAt: now,
          attemptCount: (prev.attemptCount || 1) + 1,
          history: history.slice(-10),
        };
        submissions[existingIndex] = saved;
      } else {
        saved = {
          id: generateId('sub'),
          assignmentId,
          sheetName,
          studentKey: String(studentKey).trim(),
          studentName: String(studentName).trim(),
          studentCode: String(studentCode || '').trim(),
          stt: stt ?? null,
          score: normalizedScore,
          maxScore: normalizedMaxScore,
          correctCount: correctCount ?? null,
          totalQuestions: totalQuestions ?? null,
          details: details ? String(details).slice(0, 500) : '',
          submittedVia: submittedVia || 'manual',
          submittedAt: now,
          attemptCount: 1,
          history: [],
        };
        submissions.push(saved);
      }

      await saveSubmissions(kv, submissions);
      return json({ message: 'Đã ghi nhận nộp bài thành công!', submission: saved });
    }

    // ==================== ADMIN LOGIN ====================
    if (pathname === '/api/admin/login' && method === 'POST') {
      const body = await request.json().catch(() => ({}));
      if (!constantTimeEqual(String(body?.password ?? ''), config.teacherPassword)) {
        return json({ error: 'Mật khẩu giáo viên không chính xác.' }, 401);
      }
      const token = await createAuthToken(config.authSecret);
      return json({ token, message: 'Đăng nhập thành công.' });
    }

    // ==================== PROTECTED ADMIN ROUTES ====================
    if (pathname.startsWith('/api/admin/')) {
      const teacher = await getTeacherFromRequest(request, url, config);
      if (!teacher) {
        return json(
          { error: 'Phiên đăng nhập giáo viên không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' },
          401
        );
      }

      const kv = requireKv(env);

      if (pathname === '/api/admin/me' && method === 'GET') {
        const cache = await getStudentsCache(kv);
        return json({
          authenticated: true,
          googleSheetId: config.googleSheetId,
          googleSheetUrl: `https://docs.google.com/spreadsheets/d/${config.googleSheetId}/edit`,
          hasApiKey: Boolean(config.googleSheetsApiKey),
          hasAppsScript: Boolean(config.googleAppsScriptUrl),
          lastSyncedAt: cache.lastSyncedAt,
          sheetGroups: SHEET_GROUPS,
          sheets: SHEETS,
        });
      }

      if (pathname === '/api/admin/sheets' && method === 'GET') {
        const [cache, assignments] = await Promise.all([
          getStudentsCache(kv),
          getAssignments(kv),
        ]);
        const sheets = SHEETS.map((s) => {
          const cached = cache.sheets[s.sheetName];
          const assigned = assignments.filter((a) =>
            (a.targetSheets || []).includes(s.sheetName)
          );
          return {
            ...s,
            studentCount: cached?.count ?? 0,
            syncedAt: cached?.syncedAt ?? null,
            source: cached?.source ?? null,
            error: cached?.error ?? null,
            assignmentCount: assigned.length,
            openAssignmentCount: assigned.filter((a) => a.isOpen).length,
          };
        });
        return json({
          lastSyncedAt: cache.lastSyncedAt,
          totalSheets: sheets.length,
          totalStudents: sheets.reduce((sum, s) => sum + s.studentCount, 0),
          sheetGroups: SHEET_GROUPS,
          sheets,
        });
      }

      match = pathname.match(/^\/api\/admin\/sheets\/([^/]+)\/students$/);
      if (match && method === 'GET') {
        const sheetName = decodeURIComponent(match[1]);
        if (!SHEET_MAP.has(sheetName)) return json({ error: 'Không tìm thấy sheet này.' }, 404);
        const roster = await getStudentsForSheet(kv, sheetName, config);
        return json({ sheet: SHEET_MAP.get(sheetName), ...roster });
      }

      if (pathname === '/api/admin/sync' && method === 'POST') {
        const body = await request.json().catch(() => ({}));
        if (body?.sheetName) {
          if (!SHEET_MAP.has(body.sheetName)) return json({ error: 'Tên sheet không hợp lệ.' }, 400);
          const result = await syncSingleSheet(kv, body.sheetName, config);
          return json({
            mode: 'single',
            sheetName: body.sheetName,
            count: result.students.length,
            syncedAt: result.syncedAt,
            source: result.source,
            message: `Đã đồng bộ ${result.students.length} học sinh từ sheet ${body.sheetName}.`,
          });
        }
        const summary = await syncAllSheets(kv, config);
        return json({
          mode: 'all',
          ...summary,
          message: `Đã đồng bộ ${summary.successCount}/${summary.totalSheets} lớp (${summary.totalStudents} lượt học sinh).`,
        });
      }

      if (pathname === '/api/admin/assignments' && method === 'GET') {
        const [assignments, submissions] = await Promise.all([
          getAssignments(kv),
          getSubmissions(kv),
        ]);
        const sorted = [...assignments]
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
          .map((a) => ({
            ...a,
            submissionCount: submissions.filter((s) => s.assignmentId === a.id).length,
          }));
        return json({ assignments: sorted });
      }

      if (pathname === '/api/admin/assignments' && method === 'POST') {
        const formData = await request.formData();
        const file = formData.get('file');
        const title = String(formData.get('title') || '').trim();
        const description = String(formData.get('description') || '').trim();
        const targetSheets = parseTargetSheets(formData.get('targetSheets'));
        const rawIsOpen = formData.get('isOpen');
        const isOpen = rawIsOpen === null ? true : rawIsOpen === 'true';

        if (!file || typeof file.text !== 'function') {
          return json({ error: 'Vui lòng chọn file bài tập định dạng .html.' }, 400);
        }
        const fileName = file.name || 'bai-tap.html';
        if (!/\.(html|htm)$/i.test(fileName)) {
          return json({ error: 'Chỉ chấp nhận file định dạng .html hoặc .htm' }, 400);
        }
        if (file.size > MAX_HTML_SIZE) {
          return json({ error: 'File HTML vượt quá giới hạn 15MB.' }, 400);
        }
        if (!title) return json({ error: 'Vui lòng nhập tiêu đề bài tập.' }, 400);
        if (targetSheets.length === 0) {
          return json({ error: 'Vui lòng chọn ít nhất 1 lớp áp dụng.' }, 400);
        }

        const htmlText = await file.text();
        const storedFileName = `${generateId('html')}.html`;
        await kv.put(`file:${storedFileName}`, htmlText);

        const now = new Date().toISOString();
        const item = {
          id: generateId('asg'),
          title,
          description,
          targetSheets,
          isOpen,
          storedFileName,
          originalFileName: fileName,
          fileSize: file.size,
          createdAt: now,
          updatedAt: now,
        };

        const assignments = await getAssignments(kv);
        assignments.push(item);
        await saveAssignments(kv, assignments);

        return json(
          {
            message: 'Đã tải lên bài tập mới thành công!',
            assignment: { ...item, submissionCount: 0 },
          },
          201
        );
      }

      match = pathname.match(/^\/api\/admin\/assignments\/([^/]+)$/);
      if (match && method === 'PUT') {
        const id = decodeURIComponent(match[1]);
        const assignments = await getAssignments(kv);
        const idx = assignments.findIndex((a) => a.id === id);
        if (idx === -1) return json({ error: 'Không tìm thấy bài tập cần cập nhật.' }, 404);

        const current = assignments[idx];
        const ct = request.headers.get('content-type') || '';
        let titleVal, descVal, targetsVal, isOpenVal, fileObj;

        if (ct.includes('multipart/form-data')) {
          const fd = await request.formData();
          titleVal = fd.has('title') ? String(fd.get('title')).trim() : current.title;
          descVal = fd.has('description') ? String(fd.get('description')).trim() : current.description;
          targetsVal = fd.has('targetSheets')
            ? parseTargetSheets(fd.get('targetSheets'))
            : current.targetSheets;
          isOpenVal = fd.has('isOpen') ? fd.get('isOpen') === 'true' : current.isOpen;
          const f = fd.get('file');
          if (f && typeof f.text === 'function' && f.size > 0) fileObj = f;
        } else {
          const b = await request.json();
          titleVal = b.title !== undefined ? String(b.title).trim() : current.title;
          descVal = b.description !== undefined ? String(b.description).trim() : current.description;
          targetsVal = b.targetSheets !== undefined ? parseTargetSheets(b.targetSheets) : current.targetSheets;
          isOpenVal = b.isOpen !== undefined ? Boolean(b.isOpen) : current.isOpen;
        }

        if (!titleVal) return json({ error: 'Tiêu đề bài tập không được để trống.' }, 400);
        if (targetsVal.length === 0) return json({ error: 'Vui lòng chọn ít nhất 1 lớp áp dụng.' }, 400);

        const next = {
          ...current,
          title: titleVal,
          description: descVal,
          targetSheets: targetsVal,
          isOpen: isOpenVal,
          updatedAt: new Date().toISOString(),
        };

        if (fileObj) {
          if (!/\.(html|htm)$/i.test(fileObj.name || '')) {
            return json({ error: 'Chỉ chấp nhận file định dạng .html hoặc .htm' }, 400);
          }
          if (fileObj.size > MAX_HTML_SIZE) {
            return json({ error: 'File HTML vượt quá giới hạn 15MB.' }, 400);
          }
          const newStored = `${generateId('html')}.html`;
          await kv.put(`file:${newStored}`, await fileObj.text());
          await kv.delete(`file:${current.storedFileName}`);
          next.storedFileName = newStored;
          next.originalFileName = fileObj.name;
          next.fileSize = fileObj.size;
        }

        assignments[idx] = next;
        await saveAssignments(kv, assignments);
        return json({ message: 'Đã cập nhật bài tập thành công.', assignment: next });
      }

      if (match && method === 'DELETE') {
        const id = decodeURIComponent(match[1]);
        const [assignments, submissions] = await Promise.all([
          getAssignments(kv),
          getSubmissions(kv),
        ]);
        const idx = assignments.findIndex((a) => a.id === id);
        if (idx === -1) return json({ error: 'Không tìm thấy bài tập.' }, 404);
        const removed = assignments[idx];
        assignments.splice(idx, 1);

        await Promise.all([
          saveAssignments(kv, assignments),
          saveSubmissions(kv, submissions.filter((s) => s.assignmentId !== id)),
          kv.delete(`file:${removed.storedFileName}`),
        ]);
        return json({ message: 'Đã xóa bài tập và dữ liệu nộp bài liên quan.' });
      }

      match = pathname.match(/^\/api\/admin\/assignments\/([^/]+)\/toggle$/);
      if (match && method === 'PATCH') {
        const id = decodeURIComponent(match[1]);
        const body = await request.json().catch(() => ({}));
        const assignments = await getAssignments(kv);
        const item = assignments.find((a) => a.id === id);
        if (!item) return json({ error: 'Không tìm thấy bài tập.' }, 404);
        item.isOpen = body?.isOpen !== undefined ? Boolean(body.isOpen) : !item.isOpen;
        item.updatedAt = new Date().toISOString();
        await saveAssignments(kv, assignments);
        return json({
          message: item.isOpen ? 'Đã MỞ bài tập cho học sinh.' : 'Đã ĐÓNG bài tập.',
          assignment: item,
        });
      }

      if (pathname === '/api/admin/results' && method === 'GET') {
        const sheetName = url.searchParams.get('sheetName') || SHEETS[0].sheetName;
        const assignmentId = url.searchParams.get('assignmentId') || '';
        const payload = await buildResultsPayload(kv, sheetName, assignmentId, config);
        return json(payload);
      }

      match = pathname.match(/^\/api\/admin\/submissions\/([^/]+)$/);
      if (match && method === 'DELETE') {
        const id = decodeURIComponent(match[1]);
        const submissions = await getSubmissions(kv);
        const next = submissions.filter((s) => s.id !== id);
        if (next.length === submissions.length) {
          return json({ error: 'Không tìm thấy lượt nộp bài.' }, 404);
        }
        await saveSubmissions(kv, next);
        return json({ message: 'Đã xóa lượt nộp bài.' });
      }

      if (pathname === '/api/admin/export' && method === 'GET') {
        const sheetName = url.searchParams.get('sheetName') || '';
        const assignmentId = url.searchParams.get('assignmentId') || '';
        const format = (url.searchParams.get('format') || 'csv').toLowerCase();
        const payload = await buildResultsPayload(kv, sheetName, assignmentId, config);

        const safeTitle = (payload.selectedAssignment?.title || 'ket-qua')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .slice(0, 40);
        const baseFileName = `ket_qua_${sheetName}_${safeTitle}`;

        const headers = [
          'STT',
          'Mã học sinh',
          'Họ và tên',
          'Ngày sinh',
          'Lớp/Sheet',
          'Bài tập',
          'Trạng thái',
          'Điểm số',
          'Điểm tối đa',
          'Số lần nộp',
          'Thời gian nộp',
          'Chi tiết / Ghi chú',
        ];

        const tableRows = payload.rows.map((r) => [
          r.stt ?? '',
          r.studentCode || '',
          r.fullName,
          r.dob || '',
          sheetName,
          payload.selectedAssignment?.title || '',
          r.status === 'submitted' ? 'Đã nộp' : 'Chưa làm',
          r.submission?.score ?? '',
          r.submission?.maxScore ?? '',
          r.submission?.attemptCount ?? 0,
          formatViDateTime(r.submission?.submittedAt),
          r.submission?.details || '',
        ]);

        if (format === 'xls' || format === 'excel') {
          const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" lang="vi">
<head><meta charset="utf-8" />
<style>
  body { font-family: Arial, sans-serif; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #1e40af; color: #ffffff; font-weight: bold; }
</style></head>
<body>
<h3>KẾT QUẢ BÀI TẬP: ${escapeHtml(payload.selectedAssignment?.title || '(Chưa chọn bài)')} — ${escapeHtml(payload.sheet.label)}</h3>
<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
<tbody>${tableRows
            .map(
              (cols) =>
                `<tr>${cols
                  .map(
                    (val, idx) =>
                      `<td${idx === 1 ? ' style="mso-number-format:\'\\@\'"' : ''}>${escapeHtml(val)}</td>`
                  )
                  .join('')}</tr>`
            )
            .join('\n')}</tbody></table></body></html>`;
          return new Response('\uFEFF' + html, {
            status: 200,
            headers: {
              'Content-Type': 'application/vnd.ms-excel; charset=utf-8',
              'Content-Disposition': `attachment; filename="${baseFileName}.xls"`,
            },
          });
        }

        const csvLines = [
          headers.map(escapeCsvCell).join(','),
          ...tableRows.map((cols) => cols.map(escapeCsvCell).join(',')),
        ];
        return new Response('\uFEFF' + csvLines.join('\r\n'), {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="${baseFileName}.csv"`,
          },
        });
      }

      if (pathname === '/api/admin/push-to-sheet' && method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { sheetName, assignmentId, targetColumn } = body || {};
        if (!sheetName || !assignmentId || !targetColumn) {
          return json(
            { error: 'Vui lòng chọn lớp, bài tập và cột điểm cần ghi trên Google Sheet.' },
            400
          );
        }
        if (!config.googleAppsScriptUrl) {
          return json(
            {
              error:
                'Chưa cấu hình biến môi trường GOOGLE_APPS_SCRIPT_URL trong Cloudflare Pages Settings.',
            },
            400
          );
        }

        const payload = await buildResultsPayload(kv, sheetName, assignmentId, config);
        const scores = payload.rows
          .filter((r) => r.status === 'submitted' && r.submission?.score !== null)
          .map((r) => ({
            stt: r.stt,
            studentCode: r.studentCode,
            fullName: r.fullName,
            score: r.submission.score,
          }));

        if (scores.length === 0) {
          return json({ error: 'Chưa có học sinh nào có điểm số để ghi về Google Sheet.' }, 400);
        }

        const r = await fetch(config.googleAppsScriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'writeScores',
            secret: config.googleAppsScriptSecret,
            sheetName,
            targetColumn: String(targetColumn).trim(),
            assignmentTitle: payload.selectedAssignment?.title || '',
            scores,
          }),
        });
        if (!r.ok) {
          return json({ error: `Apps Script HTTP ${r.status}` }, 500);
        }
        const data = await r.json();
        if (data.error) return json({ error: data.error }, 500);
        return json({
          message: `Đã gửi ${scores.length} điểm về sheet ${sheetName} (cột ${targetColumn}).`,
          result: data,
        });
      }
    }

    return json({ error: 'API endpoint không tồn tại.' }, 404);
  } catch (err) {
    return json({ error: err.message || 'Lỗi xử lý trên Cloudflare Pages Function.' }, err.status || 500);
  }
}
