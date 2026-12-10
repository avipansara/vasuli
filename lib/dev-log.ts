/**
 * Development-only diagnostics. This is the one place shipped code may call
 * console.log; it is a no-op in release builds. Use console.warn or
 * console.error for anything a production log reader must act on.
 */
export function devLog(message: string, details?: Record<string, unknown>): void {
  if (!__DEV__) return;
  // eslint-disable-next-line no-console -- the sanctioned development logger
  console.log(message, ...(details ? [details] : []));
}
