import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileCode2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  Send,
  UserCheck,
  Users,
} from 'lucide-react';
import { api } from '../api.js';
import {
  SUBJECT_BADGE_CLASSES,
  formatDateTime,
  formatScore,
  matchesSearch,
} from '../utils/vietnamese.js';

function parseQuizPostMessage(data) {
  if (!data || typeof data !== 'object') return null;

  const acceptedTypes = new Set([
    'QUIZ_RESULT',
    'EXERCISE_RESULT',
    'SUBMIT_RESULT',
    'HTML_QUIZ_RESULT',
    'HOMEWORK_RESULT',
  ]);

  const hasAcceptedType =
    typeof data.type === 'string' && acceptedTypes.has(data.type.toUpperCase());
  const hasNumericScore =
    data.score !== undefined &&
    data.score !== null &&
    data.score !== '' &&
    !Number.isNaN(Number(data.score));

  if (!hasAcceptedType && !hasNumericScore) return null;

  const score = hasNumericScore ? Number(Number(data.score).toFixed(2)) : null;
  const maxScore =
    data.maxScore !== undefined &&
    data.maxScore !== null &&
    data.maxScore !== '' &&
    !Number.isNaN(Number(data.maxScore))
      ? Number(Number(data.maxScore).toFixed(2))
      : null;

  const correctCount =
    data.correctCount !== undefined && !Number.isNaN(Number(data.correctCount))
      ? Number(data.correctCount)
      : data.correct !== undefined && !Number.isNaN(Number(data.correct))
      ? Number(data.correct)
      : null;

  const totalQuestions =
    data.totalQuestions !== undefined && !Number.isNaN(Number(data.totalQuestions))
      ? Number(data.totalQuestions)
      : data.total !== undefined && !Number.isNaN(Number(data.total))
      ? Number(data.total)
      : null;

  let details = '';
  if (typeof data.details === 'string' && data.details.trim()) {
    details = data.details.trim();
  } else if (correctCount !== null && totalQuestions !== null) {
    details = `Đúng ${correctCount}/${totalQuestions} câu`;
  }

  return {
    score,
    maxScore,
    correctCount,
    totalQuestions,
    details,
    autoSubmit: Boolean(data.autoSubmit),
    receivedAt: new Date().toISOString(),
  };
}

export default function StudentPortal({ onGoTeacher }) {
  const [step, setStep] = useState(1); // 1: Chọn lớp, 2: Chọn HS, 3: Chọn/Làm bài
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Step 1 data
  const [classGroups, setClassGroups] = useState([]);
  const [selectedClass, setSelectedClass] = useState(null);

  // Step 2 data
  const [students, setStudents] = useState([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);

  // Step 3 data
  const [assignments, setAssignments] = useState([]);
  const [activeAssignment, setActiveAssignment] = useState(null);
  const [iframeKey, setIframeKey] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  // postMessage + Submission state
  const [receivedResult, setReceivedResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submissionReceipt, setSubmissionReceipt] = useState(null);
  const [submitNotice, setSubmitNotice] = useState('');

  const iframeRef = useRef(null);
  const autoSubmittedRef = useRef(false);

  const loadOpenClasses = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.getPublicClasses();
      setClassGroups(data.groups || []);
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách lớp.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOpenClasses();
  }, [loadOpenClasses]);

  async function handleSelectClass(cls) {
    setSelectedClass(cls);
    setSelectedStudent(null);
    setActiveAssignment(null);
    setReceivedResult(null);
    setSubmissionReceipt(null);
    setStudentSearch('');
    setLoading(true);
    setError('');
    try {
      const data = await api.getPublicSheetStudents(cls.sheetName);
      setStudents(data.students || []);
      setAssignments(data.assignments || []);
      setStep(2);
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách học sinh.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSelectStudent(student) {
    setSelectedStudent(student);
    setActiveAssignment(null);
    setReceivedResult(null);
    setSubmissionReceipt(null);
    setSubmitNotice('');
    setLoading(true);
    setError('');
    try {
      const data = await api.getPublicSheetAssignments(
        selectedClass.sheetName,
        student.studentKey
      );
      setAssignments(data.assignments || []);
      setStep(3);
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách bài tập của lớp.');
    } finally {
      setLoading(false);
    }
  }

  function handleOpenAssignment(assignment) {
    setActiveAssignment(assignment);
    setReceivedResult(null);
    setSubmissionReceipt(null);
    setSubmitNotice('');
    setFullscreen(false);
    autoSubmittedRef.current = false;
    setIframeKey((k) => k + 1);
  }

  const doSubmit = useCallback(
    async (resultOverride = null, via = 'manual') => {
      if (!activeAssignment || !selectedClass || !selectedStudent) return;
      const result = resultOverride || receivedResult;
      setSubmitting(true);
      setError('');
      try {
        const res = await api.submitHomework({
          assignmentId: activeAssignment.id,
          sheetName: selectedClass.sheetName,
          studentKey: selectedStudent.studentKey,
          studentName: selectedStudent.fullName,
          studentCode: selectedStudent.studentCode,
          stt: selectedStudent.stt,
          score: result?.score ?? null,
          maxScore: result?.maxScore ?? null,
          correctCount: result?.correctCount ?? null,
          totalQuestions: result?.totalQuestions ?? null,
          details: result?.details || '',
          submittedVia: via,
        });

        setSubmissionReceipt(res.submission);
        setSubmitNotice(
          via === 'postMessage_auto'
            ? 'Hệ thống đã tự động ghi nhận điểm và nộp bài thành công!'
            : 'Đã nộp bài thành công!'
        );

        // Cập nhật lại trạng thái trong danh sách bài tập
        setAssignments((prev) =>
          prev.map((a) =>
            a.id === activeAssignment.id ? { ...a, mySubmission: res.submission } : a
          )
        );
      } catch (err) {
        setError(err.message || 'Nộp bài thất bại, vui lòng thử lại.');
      } finally {
        setSubmitting(false);
      }
    },
    [activeAssignment, selectedClass, selectedStudent, receivedResult]
  );

  // Lắng nghe window.postMessage từ iframe bài tập HTML
  useEffect(() => {
    if (!activeAssignment) return;

    function handleMessage(event) {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const parsed = parseQuizPostMessage(event.data);
      if (!parsed) return;

      setReceivedResult(parsed);
      if (parsed.autoSubmit && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        doSubmit(parsed, 'postMessage_auto');
      }
    }

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [activeAssignment, doSubmit]);

  const filteredStudents = useMemo(() => {
    return students.filter((s) =>
      matchesSearch(studentSearch, s.fullName, s.studentCode, String(s.stt), s.dob)
    );
  }, [students, studentSearch]);

  const stepItems = [
    { num: 1, label: 'Chọn Môn / Lớp' },
    { num: 2, label: 'Chọn Họ và tên' },
    { num: 3, label: 'Làm & Nộp bài' },
  ];

  // Nếu đang mở bài tập toàn màn hình hoặc bình thường
  if (step === 3 && activeAssignment) {
    const scoreText = formatScore(receivedResult?.score, receivedResult?.maxScore);
    const savedScoreText = formatScore(
      submissionReceipt?.score,
      submissionReceipt?.maxScore
    );

    return (
      <div
        className={
          fullscreen
            ? 'fixed inset-0 z-50 flex flex-col bg-slate-100'
            : 'mx-auto flex max-w-7xl flex-col gap-3 px-3 py-4 sm:px-6'
        }
      >
        {/* Thanh công cụ bài làm */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white px-4 py-3 shadow-xs ${
            fullscreen ? 'rounded-none border-x-0 border-t-0' : 'rounded-2xl'
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setFullscreen(false);
                setActiveAssignment(null);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Danh sách bài</span>
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg">
                {activeAssignment.title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <span className="font-semibold text-blue-700">
                  {selectedStudent?.fullName}
                </span>
                <span>•</span>
                <span>{selectedClass?.label}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {scoreText && (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-bold text-emerald-700">
                <Award className="h-4 w-4" />
                <span>Điểm bài làm: {scoreText}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setFullscreen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              title={fullscreen ? 'Thu nhỏ' : 'Mở toàn màn hình'}
            >
              {fullscreen ? (
                <>
                  <Minimize2 className="h-4 w-4" />
                  <span className="hidden md:inline">Thu nhỏ</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-4 w-4" />
                  <span className="hidden md:inline">Toàn màn hình</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => doSubmit(null, receivedResult ? 'postMessage_manual' : 'manual')}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>
                {submissionReceipt ? 'Nộp lại / Cập nhật' : 'Nộp bài / Hoàn thành'}
              </span>
            </button>
          </div>
        </div>

        {/* Hướng dẫn ngắn của bài tập (khi không fullscreen) */}
        {!fullscreen && activeAssignment.description && (
          <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-2.5 text-sm text-blue-900">
            <span className="font-semibold">Hướng dẫn: </span>
            {activeAssignment.description}
          </div>
        )}

        {/* Thông báo lỗi */}
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Banner xác nhận đã nộp bài */}
        {submissionReceipt && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <div className="font-bold">
                  {submitNotice || 'Đã ghi nhận hoàn thành bài tập!'}
                </div>
                <div className="text-xs text-emerald-800">
                  Học sinh: <strong>{submissionReceipt.studentName}</strong> • Thời gian:{' '}
                  <strong>{formatDateTime(submissionReceipt.submittedAt)}</strong>
                  {savedScoreText && (
                    <>
                      {' '}
                      • Điểm ghi nhận: <strong>{savedScoreText}</strong>
                    </>
                  )}
                  {submissionReceipt.details && ` (${submissionReceipt.details})`}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFullscreen(false);
                  setActiveAssignment(null);
                }}
                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
              >
                Về danh sách bài tập
              </button>
            </div>
          </div>
        )}

        {/* Khung iframe sandbox chứa bài tập HTML */}
        <div
          className={`relative flex-1 overflow-hidden border border-slate-200 bg-white shadow-sm ${
            fullscreen ? 'rounded-none border-0' : 'min-h-[70vh] rounded-2xl'
          }`}
        >
          <iframe
            key={iframeKey}
            ref={iframeRef}
            title={activeAssignment.title}
            src={api.getAssignmentFileUrl(activeAssignment.id)}
            sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"
            className={fullscreen ? 'h-full w-full border-0' : 'h-[74vh] w-full border-0'}
          />
        </div>

        {/* Nút nộp bài phía dưới (tiện trên điện thoại) */}
        {!fullscreen && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <div className="text-xs text-slate-600 sm:text-sm">
              {receivedResult ? (
                <span className="font-medium text-emerald-700">
                  Đã nhận kết quả tự động từ bài làm
                  {scoreText ? ` (${scoreText})` : ''}. Nhấn nút bên cạnh để xác nhận nộp bài.
                </span>
              ) : (
                <span>
                  Sau khi làm xong bài tập trong khung trên, em hãy bấm{' '}
                  <strong>"Nộp bài / Hoàn thành"</strong> để giáo viên ghi nhận.
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={() => doSubmit(null, receivedResult ? 'postMessage_manual' : 'manual')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60 sm:w-auto cursor-pointer"
            >
              <Send className="h-4 w-4" />
              <span>
                {submissionReceipt ? 'Nộp lại / Cập nhật kết quả' : 'Nộp bài / Hoàn thành'}
              </span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Banner tiêu đề + Thanh tiến trình 3 bước */}
      <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
              Góc Học Sinh — Làm Bài Tập HTML
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Chọn đúng môn/lớp và họ tên của em để bắt đầu làm bài tập giáo viên đã giao.
            </p>
          </div>
          {step === 1 && (
            <button
              type="button"
              onClick={loadOpenClasses}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>
          )}
        </div>

        {/* 3-step stepper */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {stepItems.map((item) => {
            const isCurrent = step === item.num;
            const isCompleted = step > item.num;
            const canClick =
              (item.num === 1 && step > 1) || (item.num === 2 && step > 2 && selectedClass);

            return (
              <button
                key={item.num}
                type="button"
                disabled={!canClick}
                onClick={() => {
                  if (item.num === 1) {
                    setStep(1);
                    setActiveAssignment(null);
                  } else if (item.num === 2 && selectedClass) {
                    setStep(2);
                    setActiveAssignment(null);
                  }
                }}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                  isCurrent
                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                    : isCompleted
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-50 cursor-pointer'
                    : 'border-slate-200 bg-slate-50 text-slate-400'
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    isCurrent
                      ? 'bg-blue-600 text-white'
                      : isCompleted
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {isCompleted ? '✓' : item.num}
                </span>
                <span className="truncate text-xs font-semibold sm:text-sm">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Lỗi nếu có */}
      {error && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* BƯỚC 1: CHỌN MÔN / LỚP */}
      {step === 1 && (
        <div>
          {loading ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 text-slate-500">
              <RefreshCw className="mb-3 h-7 w-7 animate-spin text-blue-600" />
              <p className="text-sm font-medium">Đang tải danh sách môn và lớp học...</p>
            </div>
          ) : classGroups.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-xs">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                <BookOpen className="h-7 w-7" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                Hiện chưa có bài tập nào đang mở
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
                Giáo viên chưa mở bài tập cho các lớp hoặc các bài tập đã đóng. Vui lòng quay
                lại sau nhé!
              </p>
              <button
                type="button"
                onClick={onGoTeacher}
                className="mt-5 inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                <span>Bạn là giáo viên? Đăng nhập giao bài</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {classGroups.map((group) => {
                const badgeCls =
                  SUBJECT_BADGE_CLASSES[group.color] || SUBJECT_BADGE_CLASSES.blue;
                return (
                  <section
                    key={group.key}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                  >
                    <div className="mb-3.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-bold ${badgeCls}`}
                        >
                          Khối {group.grade}
                        </span>
                        <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                          {group.name}
                        </h2>
                      </div>
                      <span className="text-xs font-medium text-slate-500">
                        {group.classes.length} lớp đang mở bài
                      </span>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                      {group.classes.map((cls) => (
                        <button
                          key={cls.sheetName}
                          type="button"
                          onClick={() => handleSelectClass(cls)}
                          className="group flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-blue-500 hover:bg-blue-50/60 hover:shadow-xs cursor-pointer"
                        >
                          <div>
                            <div className="text-base font-bold text-slate-900 group-hover:text-blue-700">
                              Lớp {cls.className}
                            </div>
                            <div className="mt-1 flex items-center gap-2 text-xs text-slate-600">
                              <span className="inline-flex items-center rounded-md bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">
                                {cls.openAssignmentCount} bài mở
                              </span>
                              {cls.studentCount ? <span>{cls.studentCount} HS</span> : null}
                            </div>
                          </div>
                          <ChevronRight className="h-5 w-5 text-slate-400 group-hover:translate-x-0.5 group-hover:text-blue-600 transition" />
                        </button>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* BƯỚC 2: CHỌN HỌ VÀ TÊN */}
      {step === 2 && selectedClass && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Đổi môn / lớp khác</span>
              </button>
              <h2 className="text-lg font-bold text-slate-900">
                Chọn họ và tên — {selectedClass.label}
              </h2>
              <p className="text-xs text-slate-500">
                Tổng cộng {students.length} học sinh • Gõ tên có dấu hoặc không dấu để tìm
                nhanh
              </p>
            </div>
          </div>

          <div className="relative mb-4">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="Tìm tên học sinh (VD: nguyen an, bao tram, hoặc số thứ tự)..."
              autoFocus
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pl-11 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-500">
              <RefreshCw className="mb-2 h-6 w-6 animate-spin text-blue-600" />
              <span className="text-sm">Đang tải danh sách lớp từ Google Sheet...</span>
            </div>
          ) : filteredStudents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-500">
              Không tìm thấy học sinh nào khớp với &ldquo;{studentSearch}&rdquo;.
            </div>
          ) : (
            <div className="grid max-h-[58vh] gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {filteredStudents.map((st) => (
                <button
                  key={st.studentKey}
                  type="button"
                  onClick={() => handleSelectStudent(st)}
                  className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-left transition hover:border-blue-500 hover:bg-blue-50/60 cursor-pointer"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-700 group-hover:bg-blue-600 group-hover:text-white transition">
                    {st.stt}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-slate-900 group-hover:text-blue-700">
                      {st.fullName}
                    </div>
                    <div className="truncate text-xs text-slate-500">
                      {st.dob ? `NS: ${st.dob}` : st.studentCode ? `Mã: ${st.studentCode}` : ''}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 group-hover:text-blue-600" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* BƯỚC 3: CHỌN BÀI TẬP ĐANG MỞ */}
      {step === 3 && selectedClass && selectedStudent && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 px-4 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
                <UserCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="text-base font-bold text-slate-900">
                  {selectedStudent.fullName}
                </div>
                <div className="text-xs text-slate-600">
                  {selectedClass.label} • STT {selectedStudent.stt}
                  {selectedStudent.dob ? ` • Ngày sinh: ${selectedStudent.dob}` : ''}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
              >
                Đổi học sinh
              </button>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Đổi lớp
              </button>
            </div>
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-14 text-slate-500">
              <RefreshCw className="mb-2 h-6 w-6 animate-spin text-blue-600" />
              <span className="text-sm">Đang tải danh sách bài tập...</span>
            </div>
          ) : assignments.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-600">
              Lớp {selectedClass.className} hiện không có bài tập nào đang mở.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {assignments.map((asg) => {
                const sub = asg.mySubmission;
                const scoreText = formatScore(sub?.score, sub?.maxScore);
                return (
                  <div
                    key={asg.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-blue-300 hover:shadow-sm"
                  >
                    <div>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                          <FileCode2 className="h-3.5 w-3.5 text-blue-600" />
                          <span>Bài tập HTML</span>
                        </span>

                        {sub ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              Đã nộp{scoreText ? ` • Điểm ${scoreText}` : ''}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
                            <Clock className="h-3.5 w-3.5" />
                            <span>Chưa làm</span>
                          </span>
                        )}
                      </div>

                      <h3 className="text-lg font-bold text-slate-900">{asg.title}</h3>
                      {asg.description && (
                        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                          {asg.description}
                        </p>
                      )}

                      {sub && (
                        <div className="mt-3 rounded-xl bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
                          Lần nộp gần nhất: <strong>{formatDateTime(sub.submittedAt)}</strong>
                          {sub.details ? ` — ${sub.details}` : ''}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => handleOpenAssignment(asg)}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-blue-700 cursor-pointer"
                      >
                        <span>{sub ? 'Mở làm lại bài tập' : 'Bắt đầu làm bài'}</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
