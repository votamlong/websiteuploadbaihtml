export const DEFAULT_GOOGLE_SHEET_ID =
  '11U1A_Kvrs6wfmNT0k3nMLZiNQIyOw7ZQjmB7Hq4va1c';

export const SHEET_GROUPS = [
  {
    key: 'tin_hoc_6',
    name: 'Tin học 6',
    shortName: 'Tin học 6',
    grade: 6,
    color: 'blue',
    sheets: ['tin_hoc_6.3', 'tin_hoc_6.4', 'tin_hoc_6.5', 'tin_hoc_6.6'],
  },
  {
    key: 'ndgdcdp_6',
    name: 'NDGDCDP 6',
    shortName: 'GDĐP 6',
    grade: 6,
    color: 'emerald',
    sheets: ['NDGDCDP6.1', 'NDGDCDP6.2', 'NDGDCDP6.7', 'NDGDCDP6.8'],
  },
  {
    key: 'tu_chon_2_8',
    name: 'Tự chọn 2 (Khối 8)',
    shortName: 'Tự chọn 2 (K8)',
    grade: 8,
    color: 'amber',
    sheets: ['tu_chon_2_8.1', 'tu_chon_2_8.12', 'tu_chon_2_8.13'],
  },
  {
    key: 'ndgdcdp_8',
    name: 'NDGDCDP 8',
    shortName: 'GDĐP 8',
    grade: 8,
    color: 'teal',
    sheets: ['NDGDCDP8.4', 'NDGDCDP8.5', 'NDGDCDP8.6'],
  },
  {
    key: 'tin_hoc_9',
    name: 'Tin học 9',
    shortName: 'Tin học 9',
    grade: 9,
    color: 'indigo',
    sheets: [
      'tin_hoc_9.1',
      'tin_hoc_9.2',
      'tin_hoc_9.11',
      'tin_hoc_9.12',
      'tin_hoc_9.13',
      'tin_hoc_9.14',
      'tin_hoc_9.15',
      'tin_hoc_9.16',
    ],
  },
  {
    key: 'tu_chon_2_9',
    name: 'Tự chọn 2 (Khối 9)',
    shortName: 'Tự chọn 2 (K9)',
    grade: 9,
    color: 'violet',
    sheets: [
      'tu_chon_2_9.5',
      'tu_chon_2_9.6',
      'tu_chon_2_9.7',
      'tu_chon_2_9.8',
      'tu_chon_2_9.9',
      'tu_chon_2_9.10',
    ],
  },
];

function extractClassName(sheetName) {
  const match = sheetName.match(/(\d+\.\d+)$/);
  return match ? match[1] : sheetName;
}

export const SHEETS = SHEET_GROUPS.flatMap((group) =>
  group.sheets.map((sheetName) => {
    const className = extractClassName(sheetName);
    return {
      sheetName,
      className,
      label: `${group.name} — Lớp ${className}`,
      shortLabel: `Lớp ${className}`,
      subjectKey: group.key,
      subjectName: group.name,
      grade: group.grade,
      color: group.color,
    };
  })
);

export const SHEET_MAP = new Map(SHEETS.map((s) => [s.sheetName, s]));
