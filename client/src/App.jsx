import React, { useEffect, useState } from 'react';
import Navbar from './components/Navbar.jsx';
import StudentPortal from './pages/StudentPortal.jsx';
import TeacherLogin from './pages/TeacherLogin.jsx';
import TeacherDashboard from './pages/TeacherDashboard.jsx';
import { getTeacherToken } from './api.js';

function getRouteFromPath() {
  const path = window.location.pathname.toLowerCase();
  if (path.startsWith('/giao-vien') || path.startsWith('/admin')) {
    return 'teacher';
  }
  return 'student';
}

export default function App() {
  const [route, setRoute] = useState(getRouteFromPath);
  const [isTeacherAuthed, setIsTeacherAuthed] = useState(() => Boolean(getTeacherToken()));

  useEffect(() => {
    function handlePopState() {
      setRoute(getRouteFromPath());
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function navigate(nextRoute) {
    const targetPath = nextRoute === 'teacher' ? '/giao-vien' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <Navbar route={route} onNavigate={navigate} />

      <div className="flex-1">
        {route === 'teacher' ? (
          isTeacherAuthed ? (
            <TeacherDashboard onLogout={() => setIsTeacherAuthed(false)} />
          ) : (
            <TeacherLogin
              onSuccess={() => setIsTeacherAuthed(true)}
              onBackStudent={() => navigate('student')}
            />
          )
        ) : (
          <StudentPortal onGoTeacher={() => navigate('teacher')} />
        )}
      </div>

      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        Cổng Bài Tập HTML • Đồng bộ trực tiếp danh sách 28 lớp từ Google Sheet
      </footer>
    </div>
  );
}
