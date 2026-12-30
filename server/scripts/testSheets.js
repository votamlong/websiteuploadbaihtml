import { SHEETS } from '../config.js';
import { syncAllSheets } from '../services/googleSheets.js';
import { getStudentsCache } from '../db.js';

async function main() {
  console.log(`Đang kiểm tra đọc và phân tích ${SHEETS.length} sheet từ Google Sheet...`);
  const summary = await syncAllSheets({ concurrency: 6 });
  const cache = await getStudentsCache();

  console.log('\n=== KẾT QUẢ KIỂM TRA 28 SHEET ===');
  for (const s of SHEETS) {
    const entry = cache.sheets[s.sheetName];
    const first = entry?.students?.[0];
    const last = entry?.students?.[entry.students.length - 1];
    console.log(
      `${s.sheetName.padEnd(16)} | ${String(entry?.count ?? 0).padStart(2)} HS | split=${entry?.meta?.splitName} | Đầu: ${first?.fullName || '-'} | Cuối: ${last?.fullName || '-'}${entry?.error ? ' | ERR: ' + entry.error : ''}`
    );
  }
  console.log('=================================');
  console.log(
    `Tổng cộng: ${summary.successCount}/${summary.totalSheets} sheet thành công, ${summary.totalStudents} học sinh.`
  );
  if (summary.errorCount > 0) {
    process.exitCode = 1;
  }
}

main();
