/**
 * Shared client-side HTTP(S) URL validation helper.
 * Rejects `javascript:`, `data:`, `vbscript:`, and malformed URLs before
 * rendering user- or model-supplied links into `<a href>`.
 */
export function isSafeHttpUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
