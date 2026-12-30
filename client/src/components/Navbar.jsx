import React from 'react';
import { BookOpen, GraduationCap, ShieldCheck } from 'lucide-react';

export default function Navbar({ route, onNavigate }) {
  const isTeacher = route === 'teacher';

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={() => onNavigate('student')}
          className="flex items-center gap-2.5 text-left group cursor-pointer"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm group-hover:bg-blue-700 transition">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-bold leading-tight text-slate-900 sm:text-lg">
              Cổng Bài Tập HTML
            </div>
            <div className="hidden text-xs text-slate-500 sm:block">
              Giao bài &amp; thực hành tương tác trực tuyến
            </div>
          </div>
        </button>

        <nav className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => onNavigate('student')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition cursor-pointer ${
              !isTeacher
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <GraduationCap className="h-4 w-4" />
            <span>Học sinh</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('teacher')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition cursor-pointer ${
              isTeacher
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Giáo viên</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
