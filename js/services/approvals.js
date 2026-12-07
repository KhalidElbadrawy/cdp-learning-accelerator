// Approval gates: calls to the web server. Approvals exist only with sign-in (a database connected).
import { api } from './session.js';

const enc = encodeURIComponent;
export const approvalsApi = {
  status: () => api('GET', '/api/approvals/status'),
  queue: () => api('GET', '/api/approvals/queue'),
  history: id => api('GET', `/api/approvals/${enc(id)}/history`),
  act: (id, gate, action, body = {}) => api('POST', `/api/approvals/${enc(id)}/${enc(gate)}/${action}`, body),
  settings: () => api('GET', '/api/admin/approvals'),
  saveSettings: body => api('PUT', '/api/admin/approvals', body),
  delegate: body => api('POST', '/api/admin/approvals/delegations', body),
  revoke: id => api('POST', `/api/admin/approvals/delegations/${enc(id)}/revoke`, {})
};
