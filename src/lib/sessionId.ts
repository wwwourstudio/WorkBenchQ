const SESSION_KEY = 'wb_qpu_session_id_v1';

export function getWorkbenchSessionId(): string {
  if (typeof window === 'undefined') return 'wb_ssr_default_session';
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing && /^[a-zA-Z0-9_-]{12,64}$/.test(existing)) {
      return existing;
    }
    const bytes = new Uint8Array(12);
    if (window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const next = `wb_${hex}`;
    window.sessionStorage.setItem(SESSION_KEY, next);
    return next;
  } catch {
    return 'wb_ephemeral_session';
  }
}
