import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT_DIR, CONFIG } from '../config.js';
import { extractStudentsFromRows } from '../services/csvParser.js';

const TEST_PORT = 3099;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function waitForHealth(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server không phản hồi /api/health trong thời gian chờ.');
}

function testSingleColumnNameParser() {
  const mockRows = [
    ['TRƯỜNG THCS BÌNH TÂN'],
    ['BẢNG ĐIỂM MÔN TIN HỌC'],
    ['STT', 'Mã học sinh', 'Họ và tên', 'Ngày sinh', 'Điểm'],
    ['1', 'HS001', 'Nguyễn Văn An', '01/02/2015', '9.5'],
    ['2', 'HS002', 'Trần Thị Bình', '15/06/2015', '8.0'],
    ['', '', '', '', ''],
    ['', '', 'Tổng cộng', '2', ''],
    ['', '', 'Khá', '1', ''],
  ];
  const { students, meta } = extractStudentsFromRows(mockRows, 'mock_single');
  assert.equal(meta.splitName, false, 'Phải nhận diện được bảng gộp 1 cột họ tên');
  assert.equal(students.length, 2, 'Phải bỏ qua dòng trống và dòng tổng kết');
  assert.equal(students[0].fullName, 'Nguyễn Văn An');
  assert.equal(students[1].fullName, 'Trần Thị Bình');
  console.log('✓ Unit test parser (họ tên 1 cột gộp + bỏ dòng tổng kết): PASS');
}

async function run() {
  testSingleColumnNameParser();

  const serverProc = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(TEST_PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrLog = '';
  serverProc.stderr.on('data', (chunk) => {
    stderrLog += chunk.toString();
  });

  try {
    await waitForHealth();
    console.log('✓ Server khởi động và phản hồi /api/health: PASS');

    // 1. Kiểm tra frontend production build
    const homeRes = await fetch(`${BASE_URL}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /Cổng Bài Tập HTML/);

    const teacherPageRes = await fetch(`${BASE_URL}/giao-vien`);
    assert.equal(teacherPageRes.status, 200);
    console.log('✓ Phục vụ giao diện React production (/ và /giao-vien): PASS');

    // 2. Kiểm tra đăng nhập sai & đúng
    const badLogin = await fetch(`${BASE_URL}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'sai-mat-khau' }),
    });
    assert.equal(badLogin.status, 401);

    const okLogin = await fetch(`${BASE_URL}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: CONFIG.teacherPassword }),
    });
    assert.equal(okLogin.status, 200);
    const { token } = await okLogin.json();
    assert.ok(token);
    console.log('✓ Đăng nhập giáo viên & bảo mật token: PASS');

    // 3. Kiểm tra upload file bài tập mẫu .html
    const samplePath = path.join(ROOT_DIR, 'samples', 'bai-tap-mau-tin-hoc-6.html');
    const sampleBuffer = await fs.readFile(samplePath);
    const formData = new FormData();
    formData.append('title', 'Bài tập kiểm thử Tin học 6');
    formData.append('description', 'Làm 5 câu trắc nghiệm và bấm Chấm điểm rồi Nộp bài.');
    formData.append(
      'targetSheets',
      JSON.stringify(['tin_hoc_6.3', 'tin_hoc_6.4', 'tin_hoc_6.5', 'tin_hoc_6.6'])
    );
    formData.append('isOpen', 'true');
    formData.append(
      'file',
      new Blob([sampleBuffer], { type: 'text/html' }),
      'bai-tap-mau-tin-hoc-6.html'
    );

    const uploadRes = await fetch(`${BASE_URL}/api/admin/assignments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    assert.equal(uploadRes.status, 201);
    const { assignment } = await uploadRes.json();
    assert.equal(assignment.targetSheets.length, 4);
    console.log(`✓ Upload file .html mẫu (id=${assignment.id}): PASS`);

    // 4. Học sinh: kiểm tra danh sách lớp có bài mở
    const classesRes = await fetch(`${BASE_URL}/api/public/classes`);
    assert.equal(classesRes.status, 200);
    const classesData = await classesRes.json();
    assert.equal(classesData.totalActiveClasses, 4);
    console.log('✓ Trang học sinh Bước 1 (lọc đúng 4 lớp có bài mở): PASS');

    // 5. Học sinh: tải danh sách học sinh từ sheet tin_hoc_6.3
    const stRes = await fetch(`${BASE_URL}/api/public/sheets/tin_hoc_6.3/students`);
    assert.equal(stRes.status, 200);
    const stData = await stRes.json();
    assert.ok(stData.students.length >= 35, `Expected >= 35 students, got ${stData.students.length}`);
    const firstStudent = stData.students[0];
    assert.equal(firstStudent.fullName, 'Đinh Nguyễn Linh An');
    console.log(
      `✓ Trang học sinh Bước 2 (đọc sheet tin_hoc_6.3: ${stData.students.length} HS, đầu tiên: ${firstStudent.fullName}): PASS`
    );

    // 6. Học sinh: đọc nội dung file HTML cho iframe
    const fileRes = await fetch(`${BASE_URL}/api/public/assignments/${assignment.id}/file`);
    assert.equal(fileRes.status, 200);
    const servedHtml = await fileRes.text();
    assert.match(servedHtml, /QUIZ_RESULT/);
    console.log('✓ Phục vụ file HTML cho iframe sandbox: PASS');

    // 7. Học sinh: nộp bài kèm điểm postMessage
    const subRes = await fetch(`${BASE_URL}/api/public/submissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assignmentId: assignment.id,
        sheetName: 'tin_hoc_6.3',
        studentKey: firstStudent.studentKey,
        studentName: firstStudent.fullName,
        studentCode: firstStudent.studentCode,
        stt: firstStudent.stt,
        score: 10,
        maxScore: 10,
        correctCount: 5,
        totalQuestions: 5,
        details: 'Đúng 5/5 câu',
        submittedVia: 'postMessage_manual',
      }),
    });
    assert.equal(subRes.status, 200);
    console.log('✓ Học sinh nộp bài kèm điểm từ postMessage: PASS');

    // 8. Giáo viên: kiểm tra bảng kết quả & thống kê
    const resQuery = await fetch(
      `${BASE_URL}/api/admin/results?sheetName=tin_hoc_6.3&assignmentId=${assignment.id}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(resQuery.status, 200);
    const resData = await resQuery.json();
    assert.equal(resData.stats.submittedCount, 1);
    assert.equal(resData.stats.averageScore, 10);
    console.log(
      `✓ Trang giáo viên theo dõi kết quả (${resData.stats.submittedCount}/${resData.stats.totalStudents} đã nộp, ĐTB=${resData.stats.averageScore}): PASS`
    );

    // 9. Giáo viên: xuất CSV & Excel (.xls)
    const csvRes = await fetch(
      `${BASE_URL}/api/admin/export?sheetName=tin_hoc_6.3&assignmentId=${assignment.id}&format=csv`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(csvRes.status, 200);
    const csvBuf = new Uint8Array(await csvRes.arrayBuffer());
    assert.equal(csvBuf[0], 0xef, 'CSV phải có UTF-8 BOM (byte 0)');
    assert.equal(csvBuf[1], 0xbb, 'CSV phải có UTF-8 BOM (byte 1)');
    assert.equal(csvBuf[2], 0xbf, 'CSV phải có UTF-8 BOM (byte 2)');
    const csvText = new TextDecoder('utf-8').decode(csvBuf);
    assert.match(csvText, /Đinh Nguyễn Linh An/);
    assert.match(csvText, /Đã nộp/);

    const xlsRes = await fetch(
      `${BASE_URL}/api/admin/export?sheetName=tin_hoc_6.3&assignmentId=${assignment.id}&format=xls`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(xlsRes.status, 200);
    const xlsText = await xlsRes.text();
    assert.match(xlsText, /Đinh Nguyễn Linh An/);
    console.log('✓ Xuất báo cáo CSV (UTF-8 BOM) và Excel (.xls): PASS');

    // 10. Đóng bài tập -> học sinh không xem được, giáo viên vẫn preview được
    const toggleRes = await fetch(`${BASE_URL}/api/admin/assignments/${assignment.id}/toggle`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ isOpen: false }),
    });
    assert.equal(toggleRes.status, 200);

    const closedStudentFile = await fetch(
      `${BASE_URL}/api/public/assignments/${assignment.id}/file`
    );
    assert.equal(closedStudentFile.status, 403);

    const closedTeacherPreview = await fetch(
      `${BASE_URL}/api/public/assignments/${assignment.id}/file?token=${encodeURIComponent(token)}`
    );
    assert.equal(closedTeacherPreview.status, 200);
    console.log('✓ Đóng bài tập (chặn học sinh 403, giáo viên vẫn xem trước 200): PASS');

    // 11. Dọn dữ liệu kiểm thử
    const delRes = await fetch(`${BASE_URL}/api/admin/assignments/${assignment.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(delRes.status, 200);
    console.log('✓ Xóa bài kiểm thử & dọn dẹp sạch dữ liệu: PASS');

    console.log('\n🎉 TẤT CẢ 12 KIỂM THỬ ĐỀU THÀNH CÔNG!');
  } finally {
    serverProc.kill();
    if (stderrLog.trim()) {
      console.error('Server stderr:', stderrLog);
    }
  }
}

run().catch((err) => {
  console.error('❌ SMOKE TEST THẤT BẠI:', err);
  process.exit(1);
});
