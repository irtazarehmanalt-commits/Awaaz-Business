import { io } from 'socket.io-client';

// The access token stays in memory; the refresh token is an httpOnly cookie.
let accessToken = null;
// "?as=admin" opens the platform admin login the same way.
const asked = new URLSearchParams(globalThis.location?.search).get('as');
// An old customer-only sign-in is dropped: everyone now signs in to one account.
const stored = sessionStorage.getItem('role') || localStorage.getItem('role');
let role = asked === 'admin' ? asked : stored === 'customer' ? null : stored;
let onExpired = () => {};

export const getRole = () => role;
export const onSessionExpired = (fn) => { onExpired = fn; };

export function setSession(token, newRole) {
  accessToken = token;
  role = newRole;
  if (newRole) { sessionStorage.setItem('role', newRole); localStorage.setItem('role', newRole); }
}

let refreshing = null;
export function refresh() {
  if (!role) return Promise.resolve(false);
  refreshing ||= fetch('/api/auth/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role }) })
    .then(async (r) => { if (!r.ok) return false; accessToken = (await r.json()).accessToken; return true; })
    .catch(() => false)
    .finally(() => { refreshing = null; });
  return refreshing;
}

export async function api(path, { method = 'GET', body, form } = {}, retry = true) {
  const headers = {};
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`/api${path}`, { method, headers, body: form || (body && JSON.stringify(body)) });
  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refresh()) return api(path, { method, body, form }, false);
    onExpired();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'error'), { code: data.error, status: res.status });
  return data;
}

export async function logout() {
  await api('/auth/logout', { method: 'POST', body: { role } }).catch(() => {});
  accessToken = null;
  role = null;
  sessionStorage.removeItem('role');
  localStorage.removeItem('role');
}

export function openSocket() {
  const socket = io({ auth: (cb) => cb({ token: accessToken }) });
  socket.on('connect_error', async () => { if (await refresh()) setTimeout(() => socket.connect(), 1000); });
  return socket;
}
