const TOKEN_KEY = 'html_portal_teacher_token';

export function getTeacherToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setTeacherToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.auth) {
    const token = getTeacherToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const err = new Error(
      (typeof data === 'object' && data?.error) || `Lỗi hệ thống (HTTP ${res.status})`
    );
    err.status = res.status;
    if (res.status === 401 && options.auth) {
      setTeacherToken('');
    }
    throw err;
  }

  return data;
}

export const api = {
  // Public (Student)
  getPublicClasses: () => request('/api/public/classes'),
  getPublicSheetStudents: (sheetName) =>
    request(`/api/public/sheets/${encodeURIComponent(sheetName)}/students`),
  getPublicSheetAssignments: (sheetName, studentKey) =>
    request(
      `/api/public/sheets/${encodeURIComponent(sheetName)}/assignments?studentKey=${encodeURIComponent(
        studentKey || ''
      )}`
    ),
  submitHomework: (payload) =>
    request('/api/public/submissions', { method: 'POST', json: payload }),

  getAssignmentFileUrl: (assignmentId, withTeacherToken = false) => {
    const base = `/api/public/assignments/${encodeURIComponent(assignmentId)}/file`;
    if (withTeacherToken) {
      const token = getTeacherToken();
      if (token) return `${base}?token=${encodeURIComponent(token)}`;
    }
    return base;
  },

  // Admin (Teacher)
  login: (password) =>
    request('/api/admin/login', { method: 'POST', json: { password } }),
  getMe: () => request('/api/admin/me', { auth: true }),
  getAdminSheets: () => request('/api/admin/sheets', { auth: true }),
  getAdminSheetStudents: (sheetName) =>
    request(`/api/admin/sheets/${encodeURIComponent(sheetName)}/students`, { auth: true }),
  syncSheets: (sheetName) =>
    request('/api/admin/sync', {
      method: 'POST',
      auth: true,
      json: sheetName ? { sheetName } : {},
    }),
  getAssignments: () => request('/api/admin/assignments', { auth: true }),
  createAssignment: (formData) =>
    request('/api/admin/assignments', { method: 'POST', auth: true, body: formData }),
  updateAssignment: (id, formData) =>
    request(`/api/admin/assignments/${encodeURIComponent(id)}`, {
      method: 'PUT',
      auth: true,
      body: formData,
    }),
  toggleAssignment: (id, isOpen) =>
    request(`/api/admin/assignments/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
      auth: true,
      json: { isOpen },
    }),
  deleteAssignment: (id) =>
    request(`/api/admin/assignments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      auth: true,
    }),
  getResults: (sheetName, assignmentId) => {
    const qs = new URLSearchParams({ sheetName });
    if (assignmentId) qs.set('assignmentId', assignmentId);
    return request(`/api/admin/results?${qs.toString()}`, { auth: true });
  },
  deleteSubmission: (id) =>
    request(`/api/admin/submissions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      auth: true,
    }),
  pushToSheet: (payload) =>
    request('/api/admin/push-to-sheet', { method: 'POST', auth: true, json: payload }),
  getExportUrl: (sheetName, assignmentId, format = 'csv') => {
    const qs = new URLSearchParams({
      sheetName,
      format,
      token: getTeacherToken(),
    });
    if (assignmentId) qs.set('assignmentId', assignmentId);
    return `/api/admin/export?${qs.toString()}`;
  },
};
