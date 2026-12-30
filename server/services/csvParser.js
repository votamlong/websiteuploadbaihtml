/**
 * Bộ phân tích CSV chuẩn RFC-4180 (hỗ trợ xuống dòng bên trong ô trích dẫn)
 * và tự động trích xuất danh sách học sinh từ sổ điểm có ô gộp (merged cells).
 */

export function normalizeText(str = '') {
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanCell(val = '') {
  return String(val ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse RFC-4180 CSV text into 2D array of strings.
 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  // Remove UTF-8 BOM if present
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (next === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

const SUMMARY_EXACT_KEYWORDS = new Set([
  'tot',
  'kha',
  'dat',
  'chua dat',
  'gioi',
  'trung binh',
  'yeu',
  'kem',
  'tong',
  'tong cong',
  'cong',
  'si so',
  'ghi chu',
  'thong ke',
  'ti le',
  'ty le',
  'xep loai',
  'ho va ten',
  'ho ten',
  'ho dem',
  'ten',
]);

const SUMMARY_PREFIX_REGEX =
  /^(tong\b|tong cong|si so|thong ke|ghi chu|giao vien|nguoi lap|ky ten|hieu truong|duyet|ti le|ty le|xep loai|bang diem|uy ban|truong thcs|cong hoa)/;

function isSummaryOrHeaderName(normName) {
  if (!normName || normName.length < 2) return true;
  if (SUMMARY_EXACT_KEYWORDS.has(normName)) return true;
  if (SUMMARY_PREFIX_REGEX.test(normName)) return true;
  // Pure numbers or percentages or punctuation
  if (/^[\d.,%:/\-\s]+$/.test(normName)) return true;
  return false;
}

function looksLikeDate(val) {
  return /^\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}$/.test(val.trim());
}

function looksLikeScoreOrGrade(val) {
  const t = val.trim();
  if (!t) return false;
  if (/^\d+([.,]\d+)?%?$/.test(t)) return true;
  const n = normalizeText(t);
  return ['d', 'cd', 'dat', 'chua dat', 'tot', 'kha', 'gioi', 'tb'].includes(n);
}

/**
 * Tự động dò dòng tiêu đề và cột họ tên (1 cột gộp hoặc 2 cột tách Họ đệm + Tên)
 * từ mảng 2 chiều đọc được của một sheet.
 */
export function extractStudentsFromRows(rows, sheetName) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { students: [], meta: { headerRowIndex: -1, splitName: false } };
  }

  let headerRowIndex = -1;
  let sttCol = -1;
  let codeCol = -1;
  let nameCol = -1;
  let firstNameCol = -1;
  let dobCol = -1;

  const scanLimit = Math.min(rows.length, 25);

  for (let r = 0; r < scanLimit; r++) {
    const cells = rows[r].slice(0, 15).map((c) => normalizeText(cleanCell(c)));
    let foundName = -1;
    let foundFirst = -1;
    let foundStt = -1;
    let foundCode = -1;
    let foundDob = -1;

    for (let c = 0; c < cells.length; c++) {
      const cell = cells[c];
      if (!cell) continue;

      if (
        foundStt === -1 &&
        (cell === 'stt' || /\bstt$/.test(cell) || cell === 'tt' || cell === 'so thu tu')
      ) {
        foundStt = c;
      }

      if (
        foundCode === -1 &&
        (cell.includes('ma hoc sinh') ||
          cell === 'ma hs' ||
          cell === 'mahs' ||
          cell === 'mshs' ||
          cell.includes('ma dinh danh'))
      ) {
        foundCode = c;
      }

      if (
        foundName === -1 &&
        (cell.includes('ho va ten') ||
          cell.includes('ho ten') ||
          cell.includes('ho dem') ||
          cell === 'ho' ||
          cell.includes('ho va ten dem'))
      ) {
        foundName = c;
      } else if (
        foundName !== -1 &&
        foundFirst === -1 &&
        (cell === 'ten' || cell === 'ten hoc sinh' || cell === 'ten hs')
      ) {
        foundFirst = c;
      }

      if (
        foundDob === -1 &&
        (cell.includes('ngay sinh') || cell.includes('nam sinh') || cell === 'dob')
      ) {
        foundDob = c;
      }
    }

    if (foundName !== -1) {
      headerRowIndex = r;
      sttCol = foundStt;
      codeCol = foundCode;
      nameCol = foundName;
      firstNameCol = foundFirst;
      dobCol = foundDob;
      break;
    }
  }

  // Fallback nếu không tìm thấy tiêu đề chuẩn (giả định cột A=STT, B=Mã HS, C=Họ đệm, D=Tên)
  if (headerRowIndex === -1) {
    headerRowIndex = 0;
    sttCol = 0;
    codeCol = 1;
    nameCol = 2;
  }

  // Tự động kiểm tra xem họ tên có tách thành 2 cột (nameCol và nameCol + 1) không
  let splitName = firstNameCol !== -1;
  if (!splitName && nameCol >= 0) {
    const nextCol = nameCol + 1;
    const headerRow = rows[headerRowIndex] || [];
    const nextHeader = normalizeText(cleanCell(headerRow[nextCol] || ''));
    const nextIsNotOtherField =
      nextCol !== dobCol &&
      nextCol !== codeCol &&
      (nextHeader === '' || nextHeader === 'ten' || nextHeader.includes('ten'));

    if (nextIsNotOtherField) {
      // Kiểm tra các dòng dữ liệu đầu tiên sau tiêu đề
      let inspected = 0;
      let looksSplitCount = 0;
      for (let r = headerRowIndex + 1; r < Math.min(rows.length, headerRowIndex + 15); r++) {
        const row = rows[r] || [];
        const c1 = cleanCell(row[nameCol]);
        const c2 = cleanCell(row[nextCol]);
        if (!c1 && !c2) continue;
        inspected++;
        if (
          c1 &&
          c2 &&
          !looksLikeDate(c2) &&
          !looksLikeScoreOrGrade(c2) &&
          c2.split(/\s+/).length <= 2 &&
          !/\d/.test(c2)
        ) {
          looksSplitCount++;
        }
      }
      if (inspected > 0 && looksSplitCount >= Math.ceil(inspected * 0.6)) {
        splitName = true;
        firstNameCol = nextCol;
      }
    }
  }

  const students = [];
  const seenKeys = new Set();

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const rawStt = sttCol >= 0 ? cleanCell(row[sttCol]) : '';
    const rawCode = codeCol >= 0 ? cleanCell(row[codeCol]) : '';
    const part1 = nameCol >= 0 ? cleanCell(row[nameCol]) : '';
    const part2 = splitName && firstNameCol >= 0 ? cleanCell(row[firstNameCol]) : '';
    const dob = dobCol >= 0 ? cleanCell(row[dobCol]) : '';

    // Bỏ qua các dòng tiêu đề phụ (ví dụ "TX1", "TX2", "Họ đệm", "Tên")
    const normP1 = normalizeText(part1);
    const normP2 = normalizeText(part2);
    if (
      (normP1 === 'ho dem' || normP1 === 'ho va ten' || normP1 === 'ho') &&
      (normP2 === 'ten' || normP2 === '')
    ) {
      continue;
    }

    // Nếu có cột STT mà dòng hiện tại không có STT lẫn Mã HS -> rất có thể là dòng tổng kết cuối bảng
    const parsedStt = /^\d+$/.test(rawStt) ? parseInt(rawStt, 10) : null;
    if (sttCol >= 0 && parsedStt === null && !rawCode) {
      // Nếu phần tên chỉ có 1 bên trống (như ["", "", "", "Khá"]) -> chắc chắn là dòng tổng kết
      if (!part1 || !part2) continue;
    }

    const fullName = [part1, part2].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    const normFull = normalizeText(fullName);

    if (isSummaryOrHeaderName(normFull)) continue;

    // Nếu là bảng có STT, dòng tổng kết thường không có STT số và chỉ có 1 từ
    if (parsedStt === null && !rawCode && fullName.split(/\s+/).length < 2) {
      continue;
    }

    const stt = parsedStt ?? students.length + 1;
    let baseKey = rawCode
      ? `${sheetName}::${rawCode}`
      : `${sheetName}::${stt}::${normFull}`;
    let studentKey = baseKey;
    let dup = 1;
    while (seenKeys.has(studentKey)) {
      dup++;
      studentKey = `${baseKey}#${dup}`;
    }
    seenKeys.add(studentKey);

    students.push({
      studentKey,
      sheetName,
      stt,
      studentCode: rawCode,
      lastName: splitName ? part1 : fullName.split(' ').slice(0, -1).join(' '),
      firstName: splitName ? part2 : fullName.split(' ').slice(-1).join(' '),
      fullName,
      dob,
    });
  }

  return {
    students,
    meta: {
      headerRowIndex,
      sttCol,
      codeCol,
      nameCol,
      firstNameCol: splitName ? firstNameCol : -1,
      dobCol,
      splitName,
    },
  };
}
