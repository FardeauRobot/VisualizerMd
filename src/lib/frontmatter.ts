import { parse } from 'yaml';

export interface Frontmatter {
  data: Record<string, unknown>;
  /** Markdown without the frontmatter block. */
  body: string;
}

const FM = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/;

export function parseFrontmatter(raw: string): Frontmatter {
  const text = raw.replace(/^\uFEFF/, '');
  const m = text.match(FM);
  if (!m) return { data: {}, body: text };
  let data: Record<string, unknown> = {};
  try {
    const parsed = parse(m[1]);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
  } catch {
    // Invalid YAML: keep the body, ignore the properties.
  }
  return { data, body: text.slice(m[0].length) };
}

/** Normalize a frontmatter field that may be a string, a comma list or an array. */
export function toList(v: unknown): string[] {
  if (v == null) return [];
  if (Array.isArray(v)) return v.flatMap(toList);
  return String(v)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
