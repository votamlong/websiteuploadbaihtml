import express from 'express';
import fs from 'fs';
import path from 'path';
import { CONFIG, DIST_DIR } from './config.js';
import { ensureDirs, getStudentsCache } from './db.js';
import { syncAllSheets } from './services/googleSheets.js';
import publicRoutes from './routes/public.js';
import adminRoutes from './routes/admin.js';

const app = express();

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// API routes
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});
app.use('/api/public', publicRoutes);
app.use('/api/admin', adminRoutes);

// Xử lý lỗi upload multer
app.use((err, _req, res, _next) => {
  if (err) {
    return res.status(400).json({ error: err.message || 'Lỗi xử lý yêu cầu.' });
  }
});

// Phục vụ giao diện React đã build (nếu đã chạy npm run build)
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API endpoint không tồn tại.' });
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .send(
        'Backend đang chạy. Hãy chạy "npm run build" để tạo giao diện production hoặc "npm run dev" để chạy chế độ phát triển.'
      );
  });
}

async function start() {
  await ensureDirs();

  app.listen(CONFIG.port, () => {
    console.log('====================================================');
    console.log(`  Cổng Bài Tập HTML đang chạy tại: http://localhost:${CONFIG.port}`);
    console.log(`  - Trang Học sinh : http://localhost:${CONFIG.port}/`);
    console.log(`  - Trang Giáo viên: http://localhost:${CONFIG.port}/giao-vien`);
    console.log('====================================================');
  });

  // Tự động đồng bộ cache lần đầu ở chế độ nền nếu chưa từng đồng bộ
  const cache = await getStudentsCache();
  const cachedCount = Object.keys(cache.sheets || {}).length;
  if (cachedCount === 0) {
    console.log('[GoogleSheets] Chưa có cache học sinh -> bắt đầu đồng bộ nền 28 sheet...');
    syncAllSheets({ concurrency: 6 })
      .then((res) => {
        console.log(
          `[GoogleSheets] Đồng bộ hoàn tất: ${res.successCount}/${res.totalSheets} lớp (${res.totalStudents} lượt học sinh).`
        );
      })
      .catch((err) => {
        console.error('[GoogleSheets] Lỗi đồng bộ ban đầu:', err.message);
      });
  }
}

start().catch((err) => {
  console.error('Lỗi khởi động server:', err);
  process.exit(1);
});
