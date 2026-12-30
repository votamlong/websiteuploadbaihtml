import express from 'express';
import path from 'path';
import fs from 'fs/promises';
import { SHEETS, SHEET_GROUPS, SHEET_MAP, UPLOADS_DIR } from '../config.js';
import { generateId, getDb, getStudentsCache, updateDb } from '../db.js';
import { getStudentsForSheet } from '../services/googleSheets.js';
import { verifyAuthToken } from '../auth.js';

const router = express.Router();

// Danh sách các lớp/môn đang có bài tập mở (cho học sinh ở Bước 1)
router.get('/classes', async (req, res) => {
  try {
    const [db, cache] = await Promise.all([getDb(), getStudentsCache()]);
    const openAssignments = db.assignments.filter((a) => a.isOpen);

    const openCountBySheet = new Map();
    for (const assignment of openAssignments) {
      for (const sheetName of assignment.targetSheets || []) {
        openCountBySheet.set(sheetName, (openCountBySheet.get(sheetName) || 0) + 1);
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

    res.json({
      totalOpenAssignments: openAssignments.length,
      totalActiveClasses: activeSheets.length,
      groups,
      classes: activeSheets,
    });
  } catch (err) {
    console.error('[public/classes]', err);
    res.status(500).json({ error: 'Không thể tải danh sách lớp đang có bài tập.' });
  }
});

// Lấy danh sách học sinh + bài tập mở theo 1 sheet
router.get('/sheets/:sheetName/students', async (req, res) => {
  try {
    const { sheetName } = req.params;
    const sheetInfo = SHEET_MAP.get(sheetName);
    if (!sheetInfo) {
      return res.status(404).json({ error: 'Không tìm thấy lớp học này.' });
    }

    const [roster, db] = await Promise.all([
      getStudentsForSheet(sheetName, { autoSyncIfMissing: true }),
      getDb(),
    ]);

    const openAssignments = db.assignments
      .filter((a) => a.isOpen && (a.targetSheets || []).includes(sheetName))
      .map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description,
        originalFileName: a.originalFileName,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
      }));

    res.json({
      sheet: sheetInfo,
      syncedAt: roster.syncedAt,
      students: roster.students || [],
      assignments: openAssignments,
    });
  } catch (err) {
    console.error('[public/students]', err);
    res.status(500).json({
      error: err.message || 'Không thể tải danh sách học sinh từ Google Sheet.',
    });
  }
});

// Lấy danh sách bài tập mở của lớp kèm trạng thái đã nộp của học sinh đang chọn
router.get('/sheets/:sheetName/assignments', async (req, res) => {
  try {
    const { sheetName } = req.params;
    const studentKey = String(req.query.studentKey || '').trim();
    if (!SHEET_MAP.has(sheetName)) {
      return res.status(404).json({ error: 'Không tìm thấy lớp học này.' });
    }

    const db = await getDb();
    const openAssignments = db.assignments
      .filter((a) => a.isOpen && (a.targetSheets || []).includes(sheetName))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const items = openAssignments.map((a) => {
      const mySubmission = studentKey
        ? db.submissions.find(
            (s) =>
              s.assignmentId === a.id &&
              s.sheetName === sheetName &&
              s.studentKey === studentKey
          ) || null
        : null;

      return {
        id: a.id,
        title: a.title,
        description: a.description,
        originalFileName: a.originalFileName,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
        mySubmission,
      };
    });

    res.json({ assignments: items });
  } catch (err) {
    console.error('[public/assignments]', err);
    res.status(500).json({ error: 'Không thể tải danh sách bài tập.' });
  }
});

// Trả về nội dung file HTML bài tập để nhúng vào iframe sandbox
router.get('/assignments/:id/file', async (req, res) => {
  try {
    const db = await getDb();
    const assignment = db.assignments.find((a) => a.id === req.params.id);
    if (!assignment) {
      return res.status(404).send('Không tìm thấy bài tập.');
    }

    // Cho phép giáo viên xem trước ngay cả khi bài đang đóng
    if (!assignment.isOpen) {
      const authHeader = req.headers.authorization || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
      const isTeacher = Boolean(verifyAuthToken(bearer || queryToken));
      if (!isTeacher) {
        return res
          .status(403)
          .send(
            '<!doctype html><html lang="vi"><meta charset="utf-8"><body style="font-family:sans-serif;padding:32px;text-align:center;"><h2>Bài tập này hiện đang đóng</h2><p>Vui lòng quay lại sau hoặc liên hệ giáo viên.</p></body></html>'
          );
      }
    }

    const filePath = path.join(UPLOADS_DIR, path.basename(assignment.storedFileName));
    const htmlContent = await fs.readFile(filePath, 'utf8');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(htmlContent);
  } catch (err) {
    console.error('[public/assignment-file]', err);
    res.status(404).send('File HTML bài tập không tồn tại hoặc đã bị xóa.');
  }
});

// Học sinh nộp bài / hoàn thành (có thể kèm điểm từ postMessage)
router.post('/submissions', async (req, res) => {
  try {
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
    } = req.body || {};

    if (!assignmentId || !sheetName || !studentKey || !studentName) {
      return res.status(400).json({
        error: 'Thiếu thông tin bắt buộc (bài tập, lớp hoặc họ tên học sinh).',
      });
    }

    if (!SHEET_MAP.has(sheetName)) {
      return res.status(400).json({ error: 'Lớp học không hợp lệ.' });
    }

    const normalizedScore =
      score !== undefined && score !== null && score !== '' && !Number.isNaN(Number(score))
        ? Number(Number(score).toFixed(2))
        : null;

    const normalizedMaxScore =
      maxScore !== undefined &&
      maxScore !== null &&
      maxScore !== '' &&
      !Number.isNaN(Number(maxScore))
        ? Number(Number(maxScore).toFixed(2))
        : null;

    const saved = await updateDb((db) => {
      const assignment = db.assignments.find((a) => a.id === assignmentId);
      if (!assignment) {
        const err = new Error('Không tìm thấy bài tập.');
        err.status = 404;
        throw err;
      }
      if (!assignment.isOpen) {
        const err = new Error('Bài tập này đã đóng, không thể nộp thêm.');
        err.status = 403;
        throw err;
      }
      if (!(assignment.targetSheets || []).includes(sheetName)) {
        const err = new Error('Bài tập này không áp dụng cho lớp đã chọn.');
        err.status = 400;
        throw err;
      }

      const now = new Date().toISOString();
      const existingIndex = db.submissions.findIndex(
        (s) =>
          s.assignmentId === assignmentId &&
          s.sheetName === sheetName &&
          s.studentKey === studentKey
      );

      if (existingIndex >= 0) {
        const prev = db.submissions[existingIndex];
        const history = Array.isArray(prev.history) ? [...prev.history] : [];
        history.push({
          score: prev.score,
          maxScore: prev.maxScore,
          submittedAt: prev.submittedAt,
          details: prev.details || '',
        });

        const updated = {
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
        db.submissions[existingIndex] = updated;
        return updated;
      }

      const created = {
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
      db.submissions.push(created);
      return created;
    });

    res.json({
      message: 'Đã ghi nhận nộp bài thành công!',
      submission: saved,
    });
  } catch (err) {
    console.error('[public/submissions]', err);
    res.status(err.status || 500).json({
      error: err.message || 'Không thể lưu kết quả nộp bài.',
    });
  }
});

export default router;
