import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs/promises';
import { CONFIG, SHEETS, SHEET_GROUPS, SHEET_MAP, UPLOADS_DIR } from '../config.js';
import { generateId, getDb, getStudentsCache, updateDb } from '../db.js';
import { createAuthToken, requireTeacherAuth, verifyPassword } from '../auth.js';
import {
  getStudentsForSheet,
  pushScoresToGoogleSheet,
  syncAllSheets,
  syncSingleSheet,
} from '../services/googleSheets.js';

const router = express.Router();

const storage = multer.diskStorage({
  destination: async (_req, _file, cb) => {
    try {
      await fs.mkdir(UPLOADS_DIR, { recursive: true });
      cb(null, UPLOADS_DIR);
    } catch (err) {
      cb(err);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.html';
    cb(null, `${generateId('html')}${ext === '.htm' ? '.htm' : '.html'}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 }, // Tối đa 15MB
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isHtml =
      ext === '.html' ||
      ext === '.htm' ||
      file.mimetype === 'text/html' ||
      file.mimetype === 'application/xhtml+xml';
    if (!isHtml) {
      return cb(new Error('Chỉ chấp nhận file định dạng .html hoặc .htm'));
    }
    cb(null, true);
  },
});

function parseTargetSheets(raw) {
  let arr = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      arr = Array.isArray(parsed) ? parsed : [raw];
    } catch {
      arr = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  const uniqueValid = [...new Set(arr.filter((s) => SHEET_MAP.has(s)))];
  return uniqueValid;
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
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 1. Đăng nhập giáo viên
router.post('/login', (req, res) => {
  const { password } = req.body || {};
  if (!verifyPassword(password)) {
    return res.status(401).json({ error: 'Mật khẩu giáo viên không chính xác.' });
  }
  const token = createAuthToken();
  res.json({
    token,
    message: 'Đăng nhập thành công.',
  });
});

// Các route phía dưới đều yêu cầu đăng nhập giáo viên
router.use(requireTeacherAuth);

// 2. Kiểm tra phiên đăng nhập & cấu hình hệ thống
router.get('/me', async (_req, res) => {
  const cache = await getStudentsCache();
  res.json({
    authenticated: true,
    googleSheetId: CONFIG.googleSheetId,
    googleSheetUrl: `https://docs.google.com/spreadsheets/d/${CONFIG.googleSheetId}/edit`,
    hasApiKey: Boolean(CONFIG.googleSheetsApiKey),
    hasAppsScript: Boolean(CONFIG.googleAppsScriptUrl),
    lastSyncedAt: cache.lastSyncedAt,
    sheetGroups: SHEET_GROUPS,
    sheets: SHEETS,
  });
});

// 3. Danh sách 28 sheet kèm trạng thái đồng bộ & số bài tập
router.get('/sheets', async (_req, res) => {
  try {
    const [cache, db] = await Promise.all([getStudentsCache(), getDb()]);
    const sheets = SHEETS.map((s) => {
      const cached = cache.sheets[s.sheetName];
      const assigned = db.assignments.filter((a) =>
        (a.targetSheets || []).includes(s.sheetName)
      );
      const openCount = assigned.filter((a) => a.isOpen).length;
      return {
        ...s,
        studentCount: cached?.count ?? 0,
        syncedAt: cached?.syncedAt ?? null,
        source: cached?.source ?? null,
        error: cached?.error ?? null,
        assignmentCount: assigned.length,
        openAssignmentCount: openCount,
      };
    });

    const totalStudents = sheets.reduce((sum, s) => sum + s.studentCount, 0);

    res.json({
      lastSyncedAt: cache.lastSyncedAt,
      totalSheets: sheets.length,
      totalStudents,
      sheetGroups: SHEET_GROUPS,
      sheets,
    });
  } catch (err) {
    console.error('[admin/sheets]', err);
    res.status(500).json({ error: 'Không thể tải thông tin các lớp.' });
  }
});

// 4. Lấy danh sách học sinh của 1 sheet
router.get('/sheets/:sheetName/students', async (req, res) => {
  try {
    const { sheetName } = req.params;
    if (!SHEET_MAP.has(sheetName)) {
      return res.status(404).json({ error: 'Không tìm thấy sheet này.' });
    }
    const roster = await getStudentsForSheet(sheetName, { autoSyncIfMissing: true });
    res.json({
      sheet: SHEET_MAP.get(sheetName),
      ...roster,
    });
  } catch (err) {
    console.error('[admin/sheet-students]', err);
    res.status(500).json({ error: err.message || 'Không thể tải danh sách học sinh.' });
  }
});

// 5. Đồng bộ lại danh sách từ Google Sheet (tất cả 28 sheet hoặc 1 sheet cụ thể)
router.post('/sync', async (req, res) => {
  try {
    const { sheetName } = req.body || {};
    if (sheetName) {
      if (!SHEET_MAP.has(sheetName)) {
        return res.status(400).json({ error: 'Tên sheet không hợp lệ.' });
      }
      const result = await syncSingleSheet(sheetName);
      return res.json({
        mode: 'single',
        sheetName,
        count: result.students.length,
        syncedAt: result.syncedAt,
        source: result.source,
        message: `Đã đồng bộ ${result.students.length} học sinh từ sheet ${sheetName}.`,
      });
    }

    const summary = await syncAllSheets({ concurrency: 6 });
    res.json({
      mode: 'all',
      ...summary,
      message: `Đã đồng bộ ${summary.successCount}/${summary.totalSheets} lớp (${summary.totalStudents} lượt học sinh).`,
    });
  } catch (err) {
    console.error('[admin/sync]', err);
    res.status(500).json({ error: err.message || 'Đồng bộ Google Sheet thất bại.' });
  }
});

// 6. Danh sách bài tập
router.get('/assignments', async (_req, res) => {
  try {
    const db = await getDb();
    const assignments = [...db.assignments]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((a) => {
        const subs = db.submissions.filter((s) => s.assignmentId === a.id);
        return {
          ...a,
          submissionCount: subs.length,
        };
      });
    res.json({ assignments });
  } catch (err) {
    console.error('[admin/assignments GET]', err);
    res.status(500).json({ error: 'Không thể tải danh sách bài tập.' });
  }
});

// 7. Upload bài tập HTML mới
router.post('/assignments', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Vui lòng chọn file bài tập định dạng .html.' });
    }

    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();
    const targetSheets = parseTargetSheets(req.body.targetSheets);
    const isOpen =
      req.body.isOpen === undefined
        ? true
        : req.body.isOpen === true || req.body.isOpen === 'true';

    if (!title) {
      await fs.unlink(req.file.path).catch(() => {});
      return res.status(400).json({ error: 'Vui lòng nhập tiêu đề bài tập.' });
    }
    if (targetSheets.length === 0) {
      await fs.unlink(req.file.path).catch(() => {});
      return res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 lớp áp dụng.' });
    }

    const originalFileName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');

    const created = await updateDb((db) => {
      const now = new Date().toISOString();
      const item = {
        id: generateId('asg'),
        title,
        description,
        targetSheets,
        isOpen,
        storedFileName: req.file.filename,
        originalFileName,
        fileSize: req.file.size,
        createdAt: now,
        updatedAt: now,
      };
      db.assignments.push(item);
      return item;
    });

    res.status(201).json({
      message: 'Đã tải lên bài tập mới thành công!',
      assignment: { ...created, submissionCount: 0 },
    });
  } catch (err) {
    if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
    console.error('[admin/assignments POST]', err);
    res.status(500).json({ error: err.message || 'Không thể tạo bài tập.' });
  }
});

// 8. Cập nhật thông tin bài tập hoặc thay thế file HTML
router.put('/assignments/:id', upload.single('file'), async (req, res) => {
  try {
    const { id } = req.params;
    let oldFileToDelete = null;

    const updated = await updateDb((db) => {
      const idx = db.assignments.findIndex((a) => a.id === id);
      if (idx === -1) {
        const err = new Error('Không tìm thấy bài tập cần cập nhật.');
        err.status = 404;
        throw err;
      }

      const current = db.assignments[idx];
      const nextTitle =
        req.body.title !== undefined ? String(req.body.title).trim() : current.title;
      const nextDesc =
        req.body.description !== undefined
          ? String(req.body.description).trim()
          : current.description;
      const nextTargets =
        req.body.targetSheets !== undefined
          ? parseTargetSheets(req.body.targetSheets)
          : current.targetSheets;
      const nextIsOpen =
        req.body.isOpen !== undefined
          ? req.body.isOpen === true || req.body.isOpen === 'true'
          : current.isOpen;

      if (!nextTitle) {
        const err = new Error('Tiêu đề bài tập không được để trống.');
        err.status = 400;
        throw err;
      }
      if (nextTargets.length === 0) {
        const err = new Error('Vui lòng chọn ít nhất 1 lớp áp dụng.');
        err.status = 400;
        throw err;
      }

      const next = {
        ...current,
        title: nextTitle,
        description: nextDesc,
        targetSheets: nextTargets,
        isOpen: nextIsOpen,
        updatedAt: new Date().toISOString(),
      };

      if (req.file) {
        oldFileToDelete = current.storedFileName;
        next.storedFileName = req.file.filename;
        next.originalFileName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
        next.fileSize = req.file.size;
      }

      db.assignments[idx] = next;
      return next;
    });

    if (oldFileToDelete) {
      await fs.unlink(path.join(UPLOADS_DIR, path.basename(oldFileToDelete))).catch(() => {});
    }

    res.json({
      message: 'Đã cập nhật bài tập thành công.',
      assignment: updated,
    });
  } catch (err) {
    if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
    console.error('[admin/assignments PUT]', err);
    res.status(err.status || 500).json({ error: err.message || 'Không thể cập nhật bài tập.' });
  }
});

// 9. Bật/tắt nhanh trạng thái Mở / Đóng
router.patch('/assignments/:id/toggle', async (req, res) => {
  try {
    const { id } = req.params;
    const updated = await updateDb((db) => {
      const item = db.assignments.find((a) => a.id === id);
      if (!item) {
        const err = new Error('Không tìm thấy bài tập.');
        err.status = 404;
        throw err;
      }
      item.isOpen =
        req.body?.isOpen !== undefined ? Boolean(req.body.isOpen) : !item.isOpen;
      item.updatedAt = new Date().toISOString();
      return item;
    });
    res.json({
      message: updated.isOpen ? 'Đã MỞ bài tập cho học sinh.' : 'Đã ĐÓNG bài tập.',
      assignment: updated,
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// 10. Xóa bài tập
router.delete('/assignments/:id', async (req, res) => {
  try {
    const { id } = req.params;
    let fileToDelete = null;

    await updateDb((db) => {
      const idx = db.assignments.findIndex((a) => a.id === id);
      if (idx === -1) {
        const err = new Error('Không tìm thấy bài tập.');
        err.status = 404;
        throw err;
      }
      fileToDelete = db.assignments[idx].storedFileName;
      db.assignments.splice(idx, 1);
      db.submissions = db.submissions.filter((s) => s.assignmentId !== id);
    });

    if (fileToDelete) {
      await fs.unlink(path.join(UPLOADS_DIR, path.basename(fileToDelete))).catch(() => {});
    }

    res.json({ message: 'Đã xóa bài tập và dữ liệu nộp bài liên quan.' });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Helper tổng hợp bảng kết quả cho 1 lớp & 1 bài tập
async function buildResultsPayload(sheetName, assignmentId) {
  const sheetInfo = SHEET_MAP.get(sheetName);
  if (!sheetInfo) {
    const err = new Error('Lớp/sheet không hợp lệ.');
    err.status = 400;
    throw err;
  }

  const [roster, db] = await Promise.all([
    getStudentsForSheet(sheetName, { autoSyncIfMissing: true }),
    getDb(),
  ]);

  const classAssignments = db.assignments
    .filter((a) => (a.targetSheets || []).includes(sheetName))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const selectedAssignment = assignmentId
    ? db.assignments.find((a) => a.id === assignmentId) || null
    : classAssignments[0] || null;

  const submissions = selectedAssignment
    ? db.submissions.filter(
        (s) => s.sheetName === sheetName && s.assignmentId === selectedAssignment.id
      )
    : [];

  const subByKey = new Map(submissions.map((s) => [s.studentKey, s]));
  const matchedKeys = new Set();

  const rows = (roster.students || []).map((student) => {
    const sub = subByKey.get(student.studentKey) || null;
    if (sub) matchedKeys.add(student.studentKey);
    return {
      studentKey: student.studentKey,
      stt: student.stt,
      studentCode: student.studentCode,
      fullName: student.fullName,
      dob: student.dob,
      status: sub ? 'submitted' : 'not_submitted',
      submission: sub,
    };
  });

  // Giữ lại các lượt nộp của học sinh nếu học sinh bị xóa khỏi Google Sheet sau khi nộp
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
  const notSubmittedCount = totalStudents - submittedCount;
  const scoredValues = submittedRows
    .map((r) => r.submission?.score)
    .filter((v) => typeof v === 'number' && !Number.isNaN(v));
  const averageScore =
    scoredValues.length > 0
      ? Number((scoredValues.reduce((a, b) => a + b, 0) / scoredValues.length).toFixed(2))
      : null;

  return {
    sheet: sheetInfo,
    syncedAt: roster.syncedAt,
    assignments: classAssignments,
    selectedAssignment,
    stats: {
      totalStudents,
      submittedCount,
      notSubmittedCount,
      completionRate:
        totalStudents > 0 ? Math.round((submittedCount / totalStudents) * 100) : 0,
      scoredCount: scoredValues.length,
      averageScore,
    },
    rows,
  };
}

// 11. Xem kết quả theo lớp và bài tập
router.get('/results', async (req, res) => {
  try {
    const sheetName = String(req.query.sheetName || SHEETS[0].sheetName);
    const assignmentId = req.query.assignmentId ? String(req.query.assignmentId) : '';
    const payload = await buildResultsPayload(sheetName, assignmentId);
    res.json(payload);
  } catch (err) {
    console.error('[admin/results]', err);
    res.status(err.status || 500).json({ error: err.message || 'Không thể tải kết quả.' });
  }
});

// 12. Xóa 1 lượt nộp bài (nếu học sinh nộp nhầm tên)
router.delete('/submissions/:id', async (req, res) => {
  try {
    await updateDb((db) => {
      const before = db.submissions.length;
      db.submissions = db.submissions.filter((s) => s.id !== req.params.id);
      if (db.submissions.length === before) {
        const err = new Error('Không tìm thấy lượt nộp bài.');
        err.status = 404;
        throw err;
      }
    });
    res.json({ message: 'Đã xóa lượt nộp bài.' });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// 13. Xuất kết quả CSV hoặc Excel (.xls)
router.get('/export', async (req, res) => {
  try {
    const sheetName = String(req.query.sheetName || '');
    const assignmentId = String(req.query.assignmentId || '');
    const format = String(req.query.format || 'csv').toLowerCase();

    const payload = await buildResultsPayload(sheetName, assignmentId);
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
<head>
<meta charset="utf-8" />
<style>
  body { font-family: Arial, sans-serif; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #1e40af; color: #ffffff; font-weight: bold; }
  .done { color: #047857; font-weight: bold; }
  .todo { color: #b91c1c; }
</style>
</head>
<body>
<h3>KẾT QUẢ BÀI TẬP: ${escapeHtml(payload.selectedAssignment?.title || '(Chưa chọn bài)')} — ${escapeHtml(payload.sheet.label)}</h3>
<p>Sĩ số: ${payload.stats.totalStudents} | Đã nộp: ${payload.stats.submittedCount} | Chưa làm: ${payload.stats.notSubmittedCount} | Điểm TB: ${payload.stats.averageScore ?? '-'}</p>
<table>
  <thead>
    <tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>
  </thead>
  <tbody>
    ${tableRows
      .map(
        (cols) =>
          `<tr>${cols
            .map((val, idx) => {
              const cls =
                idx === 6 ? (val === 'Đã nộp' ? ' class="done"' : ' class="todo"') : '';
              const msoText = idx === 1 ? ' style="mso-number-format:\'\\@\'"' : '';
              return `<td${cls}${msoText}>${escapeHtml(val)}</td>`;
            })
            .join('')}</tr>`
      )
      .join('\n')}
  </tbody>
</table>
</body>
</html>`;
      res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${baseFileName}.xls"`);
      return res.send('\uFEFF' + html);
    }

    // Mặc định CSV UTF-8 BOM (mở đúng tiếng Việt trong Excel)
    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...tableRows.map((cols) => cols.map(escapeCsvCell).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${baseFileName}.csv"`);
    res.send('\uFEFF' + csvLines.join('\r\n'));
  } catch (err) {
    console.error('[admin/export]', err);
    res.status(err.status || 500).json({ error: err.message || 'Không thể xuất file.' });
  }
});

// 14. Hook tùy chọn: Ghi ngược điểm về Google Sheet qua Google Apps Script
router.post('/push-to-sheet', async (req, res) => {
  try {
    const { sheetName, assignmentId, targetColumn } = req.body || {};
    if (!sheetName || !assignmentId || !targetColumn) {
      return res.status(400).json({
        error: 'Vui lòng chọn lớp, bài tập và cột điểm cần ghi trên Google Sheet (VD: TX1, TX2...).',
      });
    }

    const payload = await buildResultsPayload(sheetName, assignmentId);
    const scores = payload.rows
      .filter((r) => r.status === 'submitted' && r.submission?.score !== null)
      .map((r) => ({
        stt: r.stt,
        studentCode: r.studentCode,
        fullName: r.fullName,
        score: r.submission.score,
      }));

    if (scores.length === 0) {
      return res.status(400).json({
        error: 'Chưa có học sinh nào có điểm số để ghi về Google Sheet.',
      });
    }

    const result = await pushScoresToGoogleSheet({
      sheetName,
      targetColumn: String(targetColumn).trim(),
      assignmentTitle: payload.selectedAssignment?.title || '',
      scores,
    });

    res.json({
      message: `Đã gửi ${scores.length} điểm về sheet ${sheetName} (cột ${targetColumn}).`,
      result,
    });
  } catch (err) {
    console.error('[admin/push-to-sheet]', err);
    const status = err.code === 'APPS_SCRIPT_NOT_CONFIGURED' ? 400 : 500;
    res.status(status).json({ error: err.message });
  }
});

export default router;
