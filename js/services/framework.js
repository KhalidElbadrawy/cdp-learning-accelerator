// Framework content editor: calls to the web server (admins only).
import { api } from './session.js';

export const frameworkApi = {
  state: () => api('GET', '/api/admin/framework'),
  saveDraft: content => api('PUT', '/api/admin/framework/draft', { content }),
  discardDraft: () => api('DELETE', '/api/admin/framework/draft'),
  publish: note => api('POST', '/api/admin/framework/publish', { note }),
  restore: version => api('POST', `/api/admin/framework/versions/${encodeURIComponent(version)}/restore`, {})
};
