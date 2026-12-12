/**
 * Content-Security-Policy with a per-request nonce (no 'unsafe-inline' for scripts).
 * - script-src: only same-origin files and scripts carrying this request's nonce; 'strict-dynamic' lets those load their chunks.
 * - style-src (elements/sheets) is nonce/self only. style-src-attr keeps 'unsafe-inline' ONLY for style="" attributes
 *   (progress-bar widths); attributes cannot run script, so this is a documented, low-risk exception.
 * - Development additionally needs 'unsafe-eval' (React debugging) and the HMR websocket; production never does.
 */
export function buildCsp(nonce: string, dev = false): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "frame-src 'none'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

export const newNonce = (): string => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");