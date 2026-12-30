# Cổng Bài Tập HTML — Giao & Làm Bài Trực Tuyến

Website tiếng Việt, giao diện sáng, responsive cho cả máy tính phòng máy và điện thoại, phục vụ việc **giáo viên tải lên/giao bài tập dạng file `.html`** và **học sinh làm bài trực tiếp trong trình duyệt**, đồng bộ danh sách **28 lớp** từ Google Sheet.

## Tính năng chính
- **Đồng bộ tự động 28 sheet từ Google Sheet**:
  - Tự động xử lý các ô gộp (merged cells) phần đầu sổ điểm, nhận diện cả trường hợp họ đệm & tên tách 2 cột (C–D) hoặc gộp 1 cột, bỏ qua dòng trống và dòng tổng kết (`Tốt`, `Khá`, `Đạt`, `Chưa Đạt`...).
  - Có nút **"Đồng bộ lại danh sách"** trong trang Giáo viên (đồng bộ cả 28 lớp hoặc từng lớp riêng).
- **Trang Giáo viên (`/giao-vien`)**:
  - Đăng nhập bằng mật khẩu giáo viên (cấu hình trong `.env`).
  - Upload file `.html`, đặt tiêu đề & hướng dẫn, chọn lớp áp dụng (từng lớp, cả môn, cả khối 6/8/9, hoặc tất cả 28 lớp), xem trước ngay trên trình duyệt, bật/tắt **Mở / Đóng**, sửa thông tin/thay thế file `.html` hoặc xóa bài.
  - Theo dõi danh sách học sinh đã nộp / chưa làm, thời gian nộp, điểm số tự động qua `postMessage`, xuất kết quả **CSV (UTF-8)** hoặc **Excel (`.xls`)**, và nút tùy chọn **Ghi ngược điểm về Google Sheet** qua Google Apps Script.
- **Trang Học sinh (`/`)**:
  - 3 bước đơn giản: Chọn Môn/Lớp (chỉ hiển thị lớp có bài đang mở) → Tìm & chọn Họ tên (hỗ trợ gõ không dấu/có dấu) → Làm bài trong khung `iframe` sandbox an toàn (có nút Toàn màn hình) và bấm **Nộp bài / Hoàn thành**.

## 1. Cấu hình quyền Google Sheet (để đọc đủ cả 28 sheet)
Website hỗ trợ 3 cách đọc Google Sheet (mặc định dùng Cách A — đơn giản nhất và hiện đã hoạt động sẵn với link sheet của thầy/cô):

- **Cách A (Khuyên dùng — Không cần API key):**
  1. Mở Google Sheet → bấm **Chia sẻ (Share)**.
  2. Ở mục **Quyền truy cập chung**, chọn **Bất kỳ ai có đường liên kết** → quyền **Người xem (Viewer)**.
  3. Kiểm tra `GOOGLE_SHEET_ID` trong file `.env` khớp với ID trên URL sheet (`11U1A_Kvrs6wfmNT0k3nMLZiNQIyOw7ZQjmB7Hq4va1c`).
- **Cách B (Dùng Google Sheets API Key):**
  Điền `GOOGLE_SHEETS_API_KEY=...` trong file `.env` (Sheet vẫn cần bật quyền Người xem).
- **Cách C (Sheet để riêng tư hoặc muốn ghi ngược điểm về Google Sheet):**
  1. Mở Google Sheet → **Tiện ích mở rộng (Extensions) → Apps Script**.
  2. Dán mã nguồn từ file `google-apps-script/Code.gs`, sau đó **Triển khai (Deploy) → Ứng dụng web (Web app)** (chọn *Thực thi với tư cách: Tôi*, *Người có quyền truy cập: Bất kỳ ai*).
  3. Dán URL Web App vào biến `GOOGLE_APPS_SCRIPT_URL` trong file `.env`.

## 2. Cài đặt & Chạy website

```bash
# Cài đặt thư viện (trên PowerShell Windows nếu bị chặn script npm.ps1 thì dùng npm.cmd)
npm install

# Build giao diện frontend
npm run build

# Khởi động website (mặc định cổng 3000)
npm start
```

- **Trang Học sinh:** `http://localhost:3000/`
- **Trang Giáo viên:** `http://localhost:3000/giao-vien`
- *(Chế độ phát triển hot-reload: `npm run dev` → mở `http://localhost:5173/`)*

## 2b. Deploy lên Cloudflare Pages (Miễn phí, đầy đủ Backend + Frontend)
Dự án đã tích hợp sẵn **Cloudflare Pages Functions** tại `functions/api/[[path]].js` dùng **Cloudflare KV** (không cần thuê server Node.js riêng):

1. Đẩy mã nguồn lên GitHub.
2. Vào **Cloudflare Dashboard → Storage & Databases → KV** → tạo 1 namespace mới (VD: `PORTAL_KV`).
3. Vào **Workers & Pages → Create → Pages → Connect to Git** → chọn repository GitHub vừa đẩy:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Sau khi tạo project, vào **Settings → Functions → KV namespace bindings → Add**:
   - **Variable name:** `PORTAL_KV`
   - **KV namespace:** chọn namespace vừa tạo.
5. Vào **Settings → Environment variables**, thêm các biến (cho cả Production & Preview):
   - `TEACHER_PASSWORD`: mật khẩu giáo viên của bạn
   - `AUTH_SECRET`: chuỗi bí mật ngẫu nhiên dài
   - `GOOGLE_SHEET_ID`: `11U1A_Kvrs6wfmNT0k3nMLZiNQIyOw7ZQjmB7Hq4va1c`
6. Bấm **Retry deployment** (hoặc push commit mới) để áp dụng KV & biến môi trường.

## 3. Đổi mật khẩu giáo viên
Mở file `.env` tại thư mục gốc dự án và sửa dòng:
```env
TEACHER_PASSWORD=mat_khau_moi_cua_ban
```
Sau đó khởi động lại server (`npm start`).

## 4. Định dạng `postMessage` mẫu cho file `.html` tự chấm điểm
Trong file `.html` bài tập, khi học sinh bấm chấm điểm hoặc hoàn thành bài, gọi đoạn JavaScript sau:

```js
window.parent.postMessage(
  {
    type: "QUIZ_RESULT",
    score: 9.5,            // Điểm số (số thực hoặc số nguyên)
    maxScore: 10,          // Thang điểm tối đa
    correctCount: 19,      // (Tùy chọn) Số câu đúng
    totalQuestions: 20,    // (Tùy chọn) Tổng số câu
    details: "Đúng 19/20 câu", // (Tùy chọn) Ghi chú hiển thị ở bảng kết quả
    autoSubmit: false      // true = tự động nộp ngay; false = hiện điểm để HS bấm Nộp bài
  },
  "*"
);
```

Xem ví dụ hoàn chỉnh tại file `samples/bai-tap-mau-tin-hoc-6.html`.
