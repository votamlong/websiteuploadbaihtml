import React from 'react';
import { Check } from 'lucide-react';

export default function SheetSelector({ sheetGroups, selectedSheets, onChange }) {
  const selectedSet = new Set(selectedSheets);
  const allSheets = sheetGroups.flatMap((g) => g.sheets);

  function toggleOne(sheetName) {
    const next = new Set(selectedSet);
    if (next.has(sheetName)) next.delete(sheetName);
    else next.add(sheetName);
    onChange([...next]);
  }

  function toggleGroup(group) {
    const allInGroupSelected = group.sheets.every((s) => selectedSet.has(s));
    const next = new Set(selectedSet);
    if (allInGroupSelected) {
      group.sheets.forEach((s) => next.delete(s));
    } else {
      group.sheets.forEach((s) => next.add(s));
    }
    onChange([...next]);
  }

  function selectGrade(grade) {
    const gradeSheets = sheetGroups
      .filter((g) => g.grade === grade)
      .flatMap((g) => g.sheets);
    const allSelected = gradeSheets.every((s) => selectedSet.has(s));
    const next = new Set(selectedSet);
    if (allSelected) {
      gradeSheets.forEach((s) => next.delete(s));
    } else {
      gradeSheets.forEach((s) => next.add(s));
    }
    onChange([...next]);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-800">
          Chọn môn / lớp áp dụng{' '}
          <span className="ml-1 inline-flex items-center rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-700">
            {selectedSheets.length} / {allSheets.length} lớp
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[6, 8, 9].map((grade) => {
            const gradeSheets = sheetGroups
              .filter((g) => g.grade === grade)
              .flatMap((g) => g.sheets);
            const active =
              gradeSheets.length > 0 && gradeSheets.every((s) => selectedSet.has(s));
            return (
              <button
                key={grade}
                type="button"
                onClick={() => selectGrade(grade)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Khối {grade}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onChange([...allSheets])}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Chọn tất cả
          </button>
          <button
            type="button"
            onClick={() => onChange([])}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
          >
            Bỏ chọn
          </button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {sheetGroups.map((group) => {
          const selectedCount = group.sheets.filter((s) => selectedSet.has(s)).length;
          const allSelected = selectedCount === group.sheets.length;

          return (
            <div
              key={group.key}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-800">{group.name}</span>
                  <span className="text-xs text-slate-500">
                    ({selectedCount}/{group.sheets.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                >
                  {allSelected ? 'Bỏ cả môn' : 'Chọn cả môn'}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {group.sheets.map((sheetName) => {
                  const checked = selectedSet.has(sheetName);
                  const classMatch = sheetName.match(/(\d+\.\d+)$/);
                  const shortName = classMatch ? `Lớp ${classMatch[1]}` : sheetName;
                  return (
                    <button
                      key={sheetName}
                      type="button"
                      onClick={() => toggleOne(sheetName)}
                      title={sheetName}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        checked
                          ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50/60'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                      <span>{shortName}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
