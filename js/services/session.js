// Sign-in and the admin panel's calls to the web server. Sign-in exists only when the server has a
// database (Render, or the organisation's own servers); a downloaded copy or the claude.ai artifact
// has no server and runs without it.

function fail(code, message) { return Object.assign(new Error(message || 'Something went wrong. Please try again.'), { code }); }

export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method, cache: 'no-store', credentials: 'same-origin',
      headers: method === 'GET' ? {} : { 'content-type': 'application/json', 'x-cdp-request': '1' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (e) { throw fail('offline', 'Could not reach the server. Check your connection and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 401 && data.error === 'signed_out' && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('cdp:signed-out'));
  throw Object.assign(fail(data.error || 'unavailable', data.message), { status: res.status, data });
}

// Returns { mode: 'none' } when this copy has no sign-in, { mode: 'signed-out', adminReady } or
// { mode: 'signed-in', user, rafeeqUsedToday }.
export async function checkSession() {
  if (typeof fetch !== 'function' || typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return { mode: 'none' };
  let st;
  try { const r = await fetch('/api/storage', { cache: 'no-store' }); st = r.ok ? await r.json() : null; } catch (e) { st = null; }
  if (!st || !st.signIn) return { mode: 'none' };
  const features = { approvals: !!st.approvals, contentEditor: !!st.contentEditor };
  const r = await fetch('/api/auth/me', { cache: 'no-store', credentials: 'same-origin' });
  const d = await r.json().catch(() => ({}));
  if (r.ok) return { mode: 'signed-in', user: d.user, rafeeqUsedToday: d.rafeeqUsedToday, features };
  return { mode: 'signed-out', adminReady: !!d.adminReady, features };
}

export const signIn = (username, password) => api('POST', '/api/auth/login', { username, password });
export const signOut = () => api('POST', '/api/auth/logout', {});
export const changePassword = (current, next) => api('POST', '/api/auth/password', { current, next });

export const admin = {
  users: () => api('GET', '/api/admin/users'),
  audit: (limit = 150) => api('GET', '/api/admin/audit?limit=' + limit),
  create: body => api('POST', '/api/admin/users', body),
  update: (id, body) => api('PATCH', '/api/admin/users/' + encodeURIComponent(id), body),
  resetPassword: id => api('POST', '/api/admin/users/' + encodeURIComponent(id) + '/reset-password', {}),
  signOutUser: id => api('POST', '/api/admin/users/' + encodeURIComponent(id) + '/sign-out', {})
};
