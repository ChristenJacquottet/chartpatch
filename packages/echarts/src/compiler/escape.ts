import { NULL_DISPLAY } from "@chartpatch/core";

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "`": "&#96;",
};

const HTML_ESCAPE_RE = /[&<>"'`]/g;

/**
 * Escape untrusted text for safe insertion into HTML tooltip strings.
 * Escapes `&`, `<`, `>`, `"`, `'`, and backtick characters.
 */
export function escapeHtml(value: string): string {
  return value.replace(HTML_ESCAPE_RE, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/**
 * Safely stringify and HTML-escape any scalar or unknown value for tooltip output.
 */
export function escapeTooltipText(value: unknown): string {
  if (value === null || value === undefined) return NULL_DISPLAY;
  if (typeof value === "string") return escapeHtml(value);
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return escapeHtml(String(value));
  }
  if (typeof value === "symbol") {
    return escapeHtml(value.toString());
  }
  try {
    return escapeHtml(String(value));
  } catch {
    return "";
  }
}
