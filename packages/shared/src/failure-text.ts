/** Codes that decide what is offered next, so they stay in the sentence when the message leaves them out. */
const TELLING = /context_length_exceeded|rate_limit|insufficient_quota|authentication|invalid_api_key/u;

/**
 * A provider's error as a sentence. They arrive as `API Error: 529 {"error":{"message":"Overloaded"}}`,
 * and only the words in it are for people. Anything it cannot read stays as it came.
 */
export function failureText(raw: string): string {
  let text = raw.trim();
  for (let nested = 0; nested < 3; nested += 1) {
    const at = text.indexOf("{");
    if (at < 0 || !text.endsWith("}")) break;
    let body: unknown;
    try { body = JSON.parse(text.slice(at)); } catch { break; }
    const outer = body as Record<string, unknown>;
    const error = (outer.error && typeof outer.error === "object" ? outer.error : outer) as Record<string, unknown>;
    const said = [error.message, error.detail, outer.error, outer.message].find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim();
    if (!said) break;
    const code = [error.code, error.type].find((value): value is string => typeof value === "string" && TELLING.test(value))?.replaceAll("_", " ");
    const lead = text.slice(0, at).replace(/[\s:,-]+$/u, "").replace(/: (\d{3})$/u, " $1");
    text = `${lead ? `${lead}: ` : ""}${said}${code && !said.toLowerCase().includes(code.split(" ")[0]!) ? ` (${code})` : ""}`;
  }
  return text;
}
