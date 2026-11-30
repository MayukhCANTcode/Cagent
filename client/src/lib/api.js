const TOKEN_KEY = 'campusbuddy.token';

export const auth = {
  get token() {
    return localStorage.getItem(TOKEN_KEY) || '';
  },
  set token(value) {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  },
};

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    signal,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(auth.token ? { authorization: `Bearer ${auth.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) auth.token = '';
    throw new ApiError(payload.error || `Request failed (${res.status})`, res.status);
  }
  return payload;
}

export const api = {
  health: () => request('/health'),

  signIn: (body) => request('/auth/session', { method: 'POST', body }),
  googleSignIn: (timezone) =>
    request(`/auth/google?timezone=${encodeURIComponent(timezone || 'Asia/Kolkata')}`),
  me: () => request('/auth/me'),
  updateMe: (body) => request('/auth/me', { method: 'PATCH', body }),

  interpret: (body) => request('/voice/interpret', { method: 'POST', body }),
  confirm: (body) => request('/voice/confirm', { method: 'POST', body }),
  discard: (interactionId) => request('/voice/discard', { method: 'POST', body: { interactionId } }),
  history: () => request('/voice/history'),

  tasks: (params = {}) => request(`/tasks?${new URLSearchParams(params)}`),
  digest: () => request('/tasks/digest'),
  createTask: (body) => request('/tasks', { method: 'POST', body }),
  updateTask: (id, body) => request(`/tasks/${id}`, { method: 'PATCH', body }),
  deleteTask: (id) => request(`/tasks/${id}`, { method: 'DELETE' }),

  studyPlan: (horizonDays = 14) => request(`/planner/study?horizonDays=${horizonDays}`),
  applyStudyPlan: (sessions) => request('/planner/study/apply', { method: 'POST', body: { sessions } }),

  calendarStatus: () => request('/calendar/status'),
  calendarConnect: () => request('/calendar/connect'),
  calendarDisconnect: () => request('/calendar/disconnect', { method: 'POST' }),
  calendarSync: () => request('/calendar/sync', { method: 'POST' }),

  dueReminders: () => request('/reminders/due'),
  upcomingReminders: () => request('/reminders/upcoming'),

  composeEmail: (body) => request('/email/compose', { method: 'POST', body }),
  saveEmailDraft: (body) => request('/email/draft', { method: 'POST', body }),
};
