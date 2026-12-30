import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FolderUp,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api, setTeacherToken } from '../api.js';
import HtmlPreviewModal from '../components/HtmlPreviewModal.jsx';
import SheetSelector from '../components/SheetSelector.jsx';
import {
  formatDateTime,
  formatFileSize,
  formatScore,
  matchesSearch,
} from '../utils/vietnamese.js';

const POST_MESSAGE_SNIPPET = `// Gắn đoạn code này vào file .html bài tập khi học sinh bấm Chấm điểm / Nộp bài:
window.parent.postMessage({
  type: "QUIZ_RESULT",
  score: 9.5,            // Điểm số (số thực)
  maxScore: 10,          // Thang điểm tối đa
  correctCount: 19,      // (Tùy chọn) Số câu đúng
  totalQuestions: 20,    // (Tùy chọn) Tổng số câu
  details: "Đúng 19/20 câu", // (Tùy chọn) Ghi chú
  autoSubmit: false      // true = tự nộp ngay; false = hiện điểm để HS bấm Nộp bài
}, "*");`;

export default function TeacherDashboard({ onLogout }) {
  const [activeTab, setActiveTab] = useState('assignments'); // assignments | results | sheets
  const [meta, setMeta] = useState(null);
  const [sheetsInfo, setSheetsInfo] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loadingInit, setLoadingInit] = useState(true);

  // Toast / alerts
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', text }
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingSheet, setSyncingSheet] = useState('');

  // Form tạo/sửa bài tập
  const [showForm, setShowForm] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [targetSheets, setTargetSheets] = useState([]);
  const [isOpen, setIsOpen] = useState(true);
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedFileText, setSelectedFileText] = useState('');
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [showSnippet, setShowSnippet] = useState(false);

  // Preview Modal
  const [previewModal, setPreviewModal] = useState(null); // { title, subtitle, src?, srcDoc? }

  // Tab Kết quả
  const [resultSheet, setResultSheet] = useState('tin_hoc_6.3');
  const [resultAssignmentId, setResultAssignmentId] = useState('');
  const [resultsData, setResultsData] = useState(null);
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultStatusFilter, setResultStatusFilter] = useState('all'); // all | submitted | not_submitted
  const [resultSearch, setResultSearch] = useState('');
  const [pushColumn, setPushColumn] = useState('TX1');
  const [pushingSheet, setPushingSheet] = useState(false);

  // Modal xem danh sách học sinh của 1 sheet (Tab 3)
  const [rosterModal, setRosterModal] = useState(null); // { sheet, students, syncedAt }
  const [rosterSearch, setRosterSearch] = useState('');

  function showToast(text, type = 'success') {
    setToast({ text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }

  const loadAllBase = useCallback(async () => {
    setLoadingInit(true);
    try {
      const [meData, sheetsData, asgData] = await Promise.all([
        api.getMe(),
        api.getAdminSheets(),
        api.getAssignments(),
      ]);
      setMeta(meData);
      setSheetsInfo(sheetsData.sheets || []);
      setAssignments(asgData.assignments || []);
      if (sheetsData.sheets?.length > 0 && !resultSheet) {
        setResultSheet(sheetsData.sheets[0].sheetName);
      }
    } catch (err) {
      if (err.status === 401) {
        onLogout();
        return;
      }
      showToast(err.message || 'Không thể tải dữ liệu quản trị.', 'error');
    } finally {
      setLoadingInit(false);
    }
  }, [onLogout, resultSheet]);

  useEffect(() => {
    loadAllBase();
  }, [loadAllBase]);

  const loadResults = useCallback(
    async (sheetName, assignmentId = '') => {
      if (!sheetName) return;
      setLoadingResults(true);
      try {
        const data = await api.getResults(sheetName, assignmentId);
        setResultsData(data);
        if (data.selectedAssignment && data.selectedAssignment.id !== assignmentId) {
          setResultAssignmentId(data.selectedAssignment.id);
        } else if (!data.selectedAssignment) {
          setResultAssignmentId('');
        }
      } catch (err) {
        if (err.status === 401) {
          onLogout();
          return;
        }
        showToast(err.message || 'Không thể tải kết quả học sinh.', 'error');
      } finally {
        setLoadingResults(false);
      }
    },
    [onLogout]
  );

  useEffect(() => {
    if (activeTab === 'results' && resultSheet) {
      loadResults(resultSheet, resultAssignmentId);
    }
  }, [activeTab, resultSheet, resultAssignmentId, loadResults]);

  async function handleSyncAll() {
    setSyncingAll(true);
    try {
      const res = await api.syncSheets();
      showToast(res.message || 'Đồng bộ 28 lớp thành công!', 'success');
      const [meData, sheetsData] = await Promise.all([api.getMe(), api.getAdminSheets()]);
      setMeta(meData);
      setSheetsInfo(sheetsData.sheets || []);
      if (activeTab === 'results') {
        loadResults(resultSheet, resultAssignmentId);
      }
    } catch (err) {
      showToast(err.message || 'Đồng bộ thất bại.', 'error');
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleSyncOne(sheetName) {
    setSyncingSheet(sheetName);
    try {
      const res = await api.syncSheets(sheetName);
      showToast(res.message, 'success');
      const sheetsData = await api.getAdminSheets();
      setSheetsInfo(sheetsData.sheets || []);
    } catch (err) {
      showToast(err.message || `Lỗi đồng bộ sheet ${sheetName}.`, 'error');
    } finally {
      setSyncingSheet('');
    }
  }

  function resetForm() {
    setEditingAssignment(null);
    setTitle('');
    setDescription('');
    setTargetSheets([]);
    setIsOpen(true);
    setSelectedFile(null);
    setSelectedFileText('');
    setShowForm(false);
  }

  function openCreateForm() {
    resetForm();
    setShowForm(true);
  }

  function openEditForm(asg) {
    setEditingAssignment(asg);
    setTitle(asg.title);
    setDescription(asg.description || '');
    setTargetSheets([...(asg.targetSheets || [])]);
    setIsOpen(Boolean(asg.isOpen));
    setSelectedFile(null);
    setSelectedFileText('');
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleFileChange(file) {
    if (!file) {
      setSelectedFile(null);
      setSelectedFileText('');
      return;
    }
    setSelectedFile(file);
    if (!title.trim()) {
      const guessed = file.name.replace(/\.(html|htm)$/i, '').replace(/[-_]+/g, ' ');
      setTitle(guessed);
    }
    const reader = new FileReader();
    reader.onload = () => {
      setSelectedFileText(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.readAsText(file, 'utf-8');
  }

  async function handleSaveAssignment(e) {
    e.preventDefault();
    if (!title.trim()) {
      showToast('Vui lòng nhập tiêu đề bài tập.', 'error');
      return;
    }
    if (targetSheets.length === 0) {
      showToast('Vui lòng chọn ít nhất 1 môn/lớp áp dụng.', 'error');
      return;
    }
    if (!editingAssignment && !selectedFile) {
      showToast('Vui lòng chọn file .html bài tập.', 'error');
      return;
    }

    setSavingAssignment(true);
    try {
      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('description', description.trim());
      formData.append('targetSheets', JSON.stringify(targetSheets));
      formData.append('isOpen', String(isOpen));
      if (selectedFile) {
        formData.append('file', selectedFile);
      }

      if (editingAssignment) {
        const res = await api.updateAssignment(editingAssignment.id, formData);
        showToast(res.message || 'Đã cập nhật bài tập.');
      } else {
        const res = await api.createAssignment(formData);
        showToast(res.message || 'Đã tải lên bài tập mới.');
      }

      resetForm();
      const [asgData, sheetsData] = await Promise.all([
        api.getAssignments(),
        api.getAdminSheets(),
      ]);
      setAssignments(asgData.assignments || []);
      setSheetsInfo(sheetsData.sheets || []);
    } catch (err) {
      showToast(err.message || 'Không thể lưu bài tập.', 'error');
    } finally {
      setSavingAssignment(false);
    }
  }

  async function handleToggleOpen(asg) {
    try {
      const res = await api.toggleAssignment(asg.id, !asg.isOpen);
      setAssignments((prev) =>
        prev.map((item) =>
          item.id === asg.id ? { ...item, isOpen: res.assignment.isOpen } : item
        )
      );
      showToast(res.message);
    } catch (err) {
      showToast(err.message || 'Không thể đổi trạng thái bài tập.', 'error');
    }
  }

  async function handleDeleteAssignment(asg) {
    if (
      !window.confirm(
        `Bạn có chắc chắn muốn xóa bài tập "${asg.title}"?\nToàn bộ kết quả nộp bài của bài tập này cũng sẽ bị xóa.`
      )
    ) {
      return;
    }
    try {
      await api.deleteAssignment(asg.id);
      setAssignments((prev) => prev.filter((item) => item.id !== asg.id));
      showToast('Đã xóa bài tập.');
    } catch (err) {
      showToast(err.message || 'Không thể xóa bài tập.', 'error');
    }
  }

  async function handleDeleteSubmission(row) {
    if (!row.submission) return;
    if (
      !window.confirm(
        `Xóa lượt nộp bài của học sinh "${row.fullName}" để học sinh làm lại?`
      )
    ) {
      return;
    }
    try {
      await api.deleteSubmission(row.submission.id);
      showToast(`Đã xóa lượt nộp của ${row.fullName}.`);
      loadResults(resultSheet, resultAssignmentId);
    } catch (err) {
      showToast(err.message || 'Không thể xóa lượt nộp.', 'error');
    }
  }

  async function handlePushToSheet() {
    if (!resultsData?.selectedAssignment) {
      showToast('Vui lòng chọn một bài tập trước khi đẩy điểm.', 'error');
      return;
    }
    setPushingSheet(true);
    try {
      const res = await api.pushToSheet({
        sheetName: resultSheet,
        assignmentId: resultsData.selectedAssignment.id,
        targetColumn: pushColumn,
      });
      showToast(res.message || 'Đã ghi điểm về Google Sheet thành công!');
    } catch (err) {
      showToast(err.message || 'Không thể ghi ngược về Google Sheet.', 'error');
    } finally {
      setPushingSheet(false);
    }
  }

  async function handleOpenRoster(sheetItem) {
    setRosterSearch('');
    try {
      const data = await api.getAdminSheetStudents(sheetItem.sheetName);
      setRosterModal(data);
    } catch (err) {
      showToast(err.message || 'Không thể đọc danh sách học sinh.', 'error');
    }
  }

  function handleLogoutClick() {
    setTeacherToken('');
    onLogout();
  }

  const totalStudentsCount = useMemo(
    () => sheetsInfo.reduce((sum, s) => sum + (s.studentCount || 0), 0),
    [sheetsInfo]
  );

  const sheetMap = useMemo(
    () => new Map(sheetsInfo.map((s) => [s.sheetName, s])),
    [sheetsInfo]
  );

  const filteredResultRows = useMemo(() => {
    const rows = resultsData?.rows || [];
    return rows.filter((r) => {
      if (resultStatusFilter === 'submitted' && r.status !== 'submitted') return false;
      if (resultStatusFilter === 'not_submitted' && r.status === 'submitted') return false;
      return matchesSearch(resultSearch, r.fullName, r.studentCode, String(r.stt));
    });
  }, [resultsData, resultStatusFilter, resultSearch]);

  if (loadingInit) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center text-slate-500">
        <RefreshCw className="mb-3 h-7 w-7 animate-spin text-blue-600" />
        <p className="text-sm font-medium">Đang tải bảng điều khiển giáo viên...</p>
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {/* Toast thông báo */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex max-w-md items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
            toast.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span className="flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-current opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Header quản trị */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Trang Quản Trị Giáo Viên
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span>
              Đã đồng bộ: <strong className="text-slate-700">28 lớp</strong> (
              <strong className="text-slate-700">{totalStudentsCount}</strong> học sinh)
            </span>
            <span>•</span>
            <span>
              Cập nhật gần nhất:{' '}
              <strong className="text-slate-700">{formatDateTime(meta?.lastSyncedAt)}</strong>
            </span>
            {meta?.googleSheetUrl && (
              <>
                <span>•</span>
                <a
                  href={meta.googleSheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                >
                  <span>Mở Google Sheet</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingAll}
            onClick={handleSyncAll}
            className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${syncingAll ? 'animate-spin' : ''}`} />
            <span>{syncingAll ? 'Đang đồng bộ 28 lớp...' : 'Đồng bộ lại danh sách'}</span>
          </button>

          <button
            type="button"
            onClick={handleLogoutClick}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>

      {/* Tabs điều hướng */}
      <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          {
            id: 'assignments',
            label: `Bài tập HTML (${assignments.length})`,
            icon: FileCode2,
          },
          { id: 'results', label: 'Theo dõi & Kết quả', icon: BarChart3 },
          { id: 'sheets', label: 'Danh sách 28 lớp', icon: Users },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 1: QUẢN LÝ BÀI TẬP HTML ==================== */}
      {activeTab === 'assignments' && (
        <div className="space-y-6">
          {/* Thanh nút tạo bài + hướng dẫn postMessage */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => (showForm ? resetForm() : openCreateForm())}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-blue-700 cursor-pointer"
            >
              {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              <span>{showForm ? 'Đóng biểu mẫu' : 'Tải lên bài tập .html mới'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSnippet((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Code2 className="h-4 w-4 text-blue-600" />
              <span>Mã mẫu postMessage gửi điểm tự động</span>
            </button>
          </div>

          {showSnippet && (
            <div className="rounded-2xl border border-slate-200 bg-slate-900 p-4 text-slate-100">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-300">
                  Nhúng đoạn JavaScript sau vào file .html để tự động gửi điểm về hệ thống
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(POST_MESSAGE_SNIPPET);
                    showToast('Đã sao chép đoạn mã postMessage!');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Sao chép</span>
                </button>
              </div>
              <pre className="overflow-x-auto text-xs leading-relaxed text-emerald-300">
                <code>{POST_MESSAGE_SNIPPET}</code>
              </pre>
            </div>
          )}

          {/* Form tải lên / chỉnh sửa bài tập */}
          {showForm && (
            <form
              onSubmit={handleSaveAssignment}
              className="space-y-5 rounded-2xl border border-blue-200 bg-white p-5 shadow-sm sm:p-6"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-lg font-bold text-slate-900">
                  {editingAssignment
                    ? `Chỉnh sửa bài tập: ${editingAssignment.title}`
                    : 'Tải lên bài tập dạng file .html'}
                </h2>
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Tiêu đề bài tập <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="VD: Bài tập trắc nghiệm Chủ đề 1 — Thông tin và dữ liệu"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    File bài tập (.html){' '}
                    {!editingAssignment && <span className="text-rose-600">*</span>}
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-blue-400 bg-blue-50/50 px-3.5 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-50">
                      <FolderUp className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        {selectedFile
                          ? `${selectedFile.name} (${formatFileSize(selectedFile.size)})`
                          : editingAssignment
                          ? `Giữ nguyên: ${editingAssignment.originalFileName} (hoặc bấm để thay)`
                          : 'Chọn file .html từ máy tính...'}
                      </span>
                      <input
                        type="file"
                        accept=".html,.htm,text/html"
                        className="hidden"
                        onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                      />
                    </label>

                    {selectedFileText && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewModal({
                            title: title || selectedFile?.name || 'Xem trước file',
                            subtitle: 'Xem trước file vừa chọn (chưa tải lên)',
                            srcDoc: selectedFileText,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="h-4 w-4" />
                        <span>Xem trước</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Mô tả / Hướng dẫn ngắn cho học sinh
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="VD: Các em làm hết 10 câu trắc nghiệm, bấm Kiểm tra điểm rồi nhấn Nộp bài / Hoàn thành."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <SheetSelector
                sheetGroups={meta?.sheetGroups || []}
                selectedSheets={targetSheets}
                onChange={setTargetSheets}
              />

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
                <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={isOpen}
                    onChange={(e) => setIsOpen(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Mở bài tập ngay cho học sinh làm</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={savingAssignment}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    {savingAssignment && <RefreshCw className="h-4 w-4 animate-spin" />}
                    <span>{editingAssignment ? 'Lưu thay đổi' : 'Tải lên & Giao bài'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Danh sách bài tập */}
          {assignments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
              <FileCode2 className="mx-auto mb-3 h-10 w-10 text-slate-400" />
              <h3 className="text-base font-bold text-slate-800">
                Chưa có bài tập HTML nào được tải lên
              </h3>
              <p className="mt-1 text-sm text-slate-500">
                Bấm nút &ldquo;Tải lên bài tập .html mới&rdquo; ở trên để bắt đầu giao bài cho
                các lớp.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {assignments.map((asg) => (
                <div
                  key={asg.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            asg.isOpen
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {asg.isOpen ? '● Đang mở' : '○ Đang đóng'}
                        </span>
                        <span className="text-xs text-slate-500">
                          File: <strong>{asg.originalFileName}</strong> (
                          {formatFileSize(asg.fileSize)})
                        </span>
                        <span className="text-xs text-slate-400">•</span>
                        <span className="text-xs font-semibold text-blue-700">
                          {asg.submissionCount || 0} lượt nộp
                        </span>
                      </div>

                      <h3 className="text-lg font-bold text-slate-900">{asg.title}</h3>
                      {asg.description && (
                        <p className="mt-1 text-sm text-slate-600">{asg.description}</p>
                      )}

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {(asg.targetSheets || []).map((sn) => {
                          const sInfo = sheetMap.get(sn);
                          return (
                            <span
                              key={sn}
                              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700"
                            >
                              {sInfo ? sInfo.label : sn}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewModal({
                            title: asg.title,
                            subtitle: asg.originalFileName,
                            src: api.getAssignmentFileUrl(asg.id, true),
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="h-4 w-4 text-blue-600" />
                        <span>Xem trước</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (asg.targetSheets?.[0]) {
                            setResultSheet(asg.targetSheets[0]);
                          }
                          setResultAssignmentId(asg.id);
                          setActiveTab('results');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <BarChart3 className="h-4 w-4 text-emerald-600" />
                        <span>Kết quả</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleOpen(asg)}
                        className={`rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                          asg.isOpen
                            ? 'border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                            : 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        {asg.isOpen ? 'Đóng bài' : 'Mở bài'}
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditForm(asg)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        title="Sửa thông tin hoặc thay thế file HTML"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Sửa</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteAssignment(asg)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        title="Xóa bài tập"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: THEO DÕI HỌC SINH & KẾT QUẢ ==================== */}
      {activeTab === 'results' && (
        <div className="space-y-5">
          {/* Bộ lọc lớp & bài tập */}
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs md:grid-cols-12">
            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">
                Chọn Môn / Lớp
              </label>
              <select
                value={resultSheet}
                onChange={(e) => {
                  setResultSheet(e.target.value);
                  setResultAssignmentId('');
                }}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              >
                {(meta?.sheetGroups || []).map((g) => (
                  <optgroup key={g.key} label={g.name}>
                    {g.sheets.map((sn) => {
                      const info = sheetMap.get(sn);
                      return (
                        <option key={sn} value={sn}>
                          {info ? info.label : sn} ({info?.studentCount ?? 0} HS)
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">
                Chọn Bài tập
              </label>
              <select
                value={resultAssignmentId}
                onChange={(e) => setResultAssignmentId(e.target.value)}
                disabled={!resultsData?.assignments?.length}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none disabled:opacity-60"
              >
                {!resultsData?.assignments?.length ? (
                  <option value="">(Lớp này chưa được giao bài tập nào)</option>
                ) : (
                  resultsData.assignments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title} {a.isOpen ? '(Đang mở)' : '(Đã đóng)'}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">
                Trạng thái
              </label>
              <select
                value={resultStatusFilter}
                onChange={(e) => setResultStatusFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              >
                <option value="all">Tất cả</option>
                <option value="submitted">Đã nộp</option>
                <option value="not_submitted">Chưa làm</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">
                Tìm học sinh
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={resultSearch}
                  onChange={(e) => setResultSearch(e.target.value)}
                  placeholder="Tên / Mã HS..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-9 pr-3 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Thẻ thống kê */}
          {resultsData && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="text-xs font-semibold text-slate-500">Sĩ số lớp</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">
                  {resultsData.stats.totalStudents}
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs">
                <div className="text-xs font-semibold text-emerald-700">Đã nộp bài</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-emerald-800">
                    {resultsData.stats.submittedCount}
                  </span>
                  <span className="text-xs font-bold text-emerald-700">
                    ({resultsData.stats.completionRate}%)
                  </span>
                </div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 shadow-xs">
                <div className="text-xs font-semibold text-amber-700">Chưa làm</div>
                <div className="mt-1 text-2xl font-bold text-amber-800">
                  {resultsData.stats.notSubmittedCount}
                </div>
              </div>
              <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 shadow-xs">
                <div className="text-xs font-semibold text-blue-700">Điểm trung bình</div>
                <div className="mt-1 text-2xl font-bold text-blue-800">
                  {resultsData.stats.averageScore ?? '—'}
                </div>
              </div>
            </div>
          )}

          {/* Thanh xuất CSV / Excel và Hook ghi ngược Google Sheet */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={api.getExportUrl(
                  resultSheet,
                  resultsData?.selectedAssignment?.id,
                  'csv'
                )}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <Download className="h-4 w-4" />
                <span>Xuất CSV (UTF-8)</span>
              </a>

              <a
                href={api.getExportUrl(
                  resultSheet,
                  resultsData?.selectedAssignment?.id,
                  'xls'
                )}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Xuất Excel (.xls)</span>
              </a>

              <button
                type="button"
                onClick={() => loadResults(resultSheet, resultAssignmentId)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingResults ? 'animate-spin' : ''}`} />
                <span>Tải lại bảng</span>
              </button>
            </div>

            {/* Hook ghi ngược điểm về Google Sheet qua Apps Script */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600">
                Ghi điểm vào cột:
              </span>
              <select
                value={pushColumn}
                onChange={(e) => setPushColumn(e.target.value)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
              >
                <option value="TX1">TX1</option>
                <option value="TX2">TX2</option>
                <option value="TX3">TX3</option>
                <option value="TX4">TX4</option>
                <option value="ĐĐGgk">ĐĐGgk</option>
                <option value="ĐĐGck">ĐĐGck</option>
              </select>
              <button
                type="button"
                disabled={pushingSheet || !resultsData?.selectedAssignment}
                onClick={handlePushToSheet}
                title={
                  meta?.hasAppsScript
                    ? 'Đẩy điểm số về Google Sheet qua Apps Script'
                    : 'Cần cấu hình GOOGLE_APPS_SCRIPT_URL trong .env (xem file google-apps-script/Code.gs)'
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>
                  {pushingSheet ? 'Đang gửi...' : 'Ghi ngược Google Sheet'}
                </span>
              </button>
            </div>
          </div>

          {/* Bảng kết quả */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3 w-14">STT</th>
                    <th className="px-4 py-3">Mã HS</th>
                    <th className="px-4 py-3">Họ và tên</th>
                    <th className="px-4 py-3">Ngày sinh</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3">Điểm số</th>
                    <th className="px-4 py-3">Thời gian nộp</th>
                    <th className="px-4 py-3">Ghi chú</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingResults ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-500">
                        <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-blue-600" />
                        Đang tải bảng kết quả...
                      </td>
                    </tr>
                  ) : filteredResultRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-500">
                        Không có học sinh nào khớp với bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    filteredResultRows.map((row) => {
                      const sub = row.submission;
                      const scoreText = formatScore(sub?.score, sub?.maxScore);
                      return (
                        <tr
                          key={row.studentKey}
                          className="hover:bg-slate-50/80 transition"
                        >
                          <td className="px-4 py-3 font-semibold text-slate-500">
                            {row.stt}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-500">
                            {row.studentCode || '—'}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-900">
                            {row.fullName}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {row.dob || '—'}
                          </td>
                          <td className="px-4 py-3">
                            {row.status === 'submitted' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Đã nộp
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                                Chưa làm
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-bold text-blue-700">
                            {scoreText || (row.status === 'submitted' ? 'Hoàn thành' : '—')}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {sub ? formatDateTime(sub.submittedAt) : '—'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {sub ? (
                              <div>
                                {sub.details && <div>{sub.details}</div>}
                                {sub.attemptCount > 1 && (
                                  <span className="text-[11px] text-slate-400">
                                    ({sub.attemptCount} lần nộp)
                                  </span>
                                )}
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {sub && (
                              <button
                                type="button"
                                onClick={() => handleDeleteSubmission(row)}
                                className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                                title="Xóa lượt nộp bài này"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: DANH SÁCH 28 LỚP & ĐỒNG BỘ ==================== */}
      {activeTab === 'sheets' && (
        <div className="space-y-6">
          {(meta?.sheetGroups || []).map((group) => {
            const groupSheets = group.sheets
              .map((sn) => sheetMap.get(sn))
              .filter(Boolean);
            return (
              <section
                key={group.key}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="mb-3.5 flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">
                    {group.name}{' '}
                    <span className="ml-1 text-xs font-medium text-slate-500">
                      ({groupSheets.length} sheet)
                    </span>
                  </h2>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {groupSheets.map((s) => (
                    <div
                      key={s.sheetName}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            Lớp {s.className}
                          </span>
                          <span className="rounded-md bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800">
                            {s.studentCount} HS
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-slate-500">
                          {s.sheetName}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          {s.openAssignmentCount} bài đang mở / {s.assignmentCount} bài giao
                        </div>
                        {s.error && (
                          <div className="mt-1.5 text-[11px] font-medium text-rose-600">
                            Lỗi: {s.error}
                          </div>
                        )}
                      </div>

                      <div className="mt-3 flex items-center gap-1.5 border-t border-slate-200/80 pt-2.5">
                        <button
                          type="button"
                          onClick={() => handleOpenRoster(s)}
                          className="flex-1 rounded-lg border border-slate-200 bg-white py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Xem danh sách
                        </button>
                        <button
                          type="button"
                          disabled={syncingSheet === s.sheetName}
                          onClick={() => handleSyncOne(s.sheetName)}
                          className="inline-flex items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                          title="Đồng bộ riêng sheet này"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${
                              syncingSheet === s.sheetName ? 'animate-spin' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Modal xem trước bài tập HTML */}
      {previewModal && (
        <HtmlPreviewModal
          title={previewModal.title}
          subtitle={previewModal.subtitle}
          src={previewModal.src}
          srcDoc={previewModal.srcDoc}
          onClose={() => setPreviewModal(null)}
        />
      )}

      {/* Modal xem danh sách học sinh của 1 sheet */}
      {rosterModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Danh sách học sinh — {rosterModal.sheet?.label}
                </h3>
                <p className="text-xs text-slate-500">
                  {rosterModal.students?.length || 0} học sinh • Đồng bộ lúc{' '}
                  {formatDateTime(rosterModal.syncedAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRosterModal(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b border-slate-100 p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="Tìm kiếm theo tên (có dấu / không dấu) hoặc mã HS..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs font-bold uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 w-14">STT</th>
                    <th className="px-4 py-2.5">Mã HS</th>
                    <th className="px-4 py-2.5">Họ và tên</th>
                    <th className="px-4 py-2.5">Ngày sinh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(rosterModal.students || [])
                    .filter((st) =>
                      matchesSearch(rosterSearch, st.fullName, st.studentCode, String(st.stt))
                    )
                    .map((st) => (
                      <tr key={st.studentKey} className="hover:bg-slate-50">
                        <td className="px-4 py-2 text-slate-500">{st.stt}</td>
                        <td className="px-4 py-2 font-mono text-xs text-slate-500">
                          {st.studentCode || '—'}
                        </td>
                        <td className="px-4 py-2 font-semibold text-slate-900">
                          {st.fullName}
                        </td>
                        <td className="px-4 py-2 text-xs text-slate-600">
                          {st.dob || '—'}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
