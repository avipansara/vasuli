/**
 * Development-only diagnostics; a no-op in release builds. Group detail has its
 * own logger with levels, lib/group-detail-diagnostics.ts. Use console.warn or
 * console.error for anything a production log reader must act on.
 */
export function devLog(message: string, details?: Record<string, unknown>): void {
  if (!__DEV__) return;
  // eslint-disable-next-line no-console -- the sanctioned development logger
  console.log(message, ...(details ? [details] : []));
}
