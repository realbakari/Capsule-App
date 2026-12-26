/*
 * The content policy of the web app at /app. The build writes it into the page,
 * and apps/desktop/vercel.json sends the same text as a header; a test keeps the two equal.
 * It is not read from vercel.json: on the host, that file has no headers while
 * the build runs.
 */
export const WEB_APP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' https: wss: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** What a document may carry: a browser ignores frame-ancestors there, and says so in the console. */
export const WEB_APP_DOCUMENT_POLICY = WEB_APP_POLICY.replace(/;\s*frame-ancestors[^;]*/, "");
