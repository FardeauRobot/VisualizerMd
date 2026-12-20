// Obsidian syntax support, done as a text pre-pass before the markdown parser:
//   [[note]]  [[note|alias]]  [[note#heading]]  ![[image.png]]  ![[note]]
//   ==highlight==   #tag
// Wikilinks become regular markdown links with a custom `wl:` scheme that the
// renderer resolves. Code (fenced and inline), HTML tags and link URLs are left alone.

export const WL = 'wl:';
export const TAG = 'tag:';

export interface RawLink {
  target: string;
  embed: boolean;
  kind: 'wiki' | 'md';
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
// Things inside a line we must not touch: inline code, HTML tags, link destinations.
const PROTECTED = /(`+)[\s\S]*?\1|<[A-Za-z/!][^>\n]*>|\]\([^)\n]*\)/g;
const WIKILINK = /(!?)\[\[([^[\]\n]+?)\]\]/g;
const HIGHLIGHT = /==(?=\S)([^=\n]+?)==/g;
const TAG_RE = /(^|[\s(])#([\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*)/gu;
const MDLINK = /!?\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'(][^)\n]*)?\)/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** Split markdown into code / non-code chunks, calling `fn` on each non-code chunk. */
export function mapOutsideCode(md: string, fn: (text: string) => string): string {
  const lines = md.split('\n');
  const out: string[] = [];
  let buf: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    if (!buf.length) return;
    const text = buf.join('\n');
    let res = '';
    let last = 0;
    for (const m of text.matchAll(PROTECTED)) {
      res += fn(text.slice(last, m.index)) + m[0];
      last = m.index! + m[0].length;
    }
    out.push(res + fn(text.slice(last)));
    buf = [];
  };
  for (const line of lines) {
    const f = line.match(FENCE);
    if (fence) {
      out.push(line);
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !line.trim().slice(f[1].length).trim())
        fence = null;
    } else if (f) {
      flush();
      fence = f[1];
      out.push(line);
    } else buf.push(line);
  }
  flush();
  return out.join('\n');
}

/** Split "target|alias" (also "target\|alias" used inside tables). */
export function splitWikilink(inner: string): { target: string; alias?: string } {
  const m = inner.match(/^(.*?)\\?\|(.*)$/);
  if (!m) return { target: inner.trim() };
  return { target: m[1].trim(), alias: m[2].trim() };
}

const escText = (s: string) => s.replace(/([[\]\\])/g, '\\$1');
export const encodeTarget = (t: string) =>
  encodeURIComponent(t).replace(/\(/g, '%28').replace(/\)/g, '%29');

/** Default text for a link without alias: "note#heading" -> "note > heading". */
export function displayName(target: string): string {
  const [page, ...rest] = target.split('#');
  const name = page.replace(/\.(md|markdown)$/i, '');
  const sub = rest.join('#').replace(/^\^/, '');
  if (!name) return sub;
  return sub ? `${name} > ${sub}` : name;
}

function transformChunk(text: string): string {
  return text
    .replace(WIKILINK, (_, bang: string, inner: string) => {
      const { target, alias } = splitWikilink(inner);
      if (bang) return `![${escText(alias ?? '')}](${WL}${encodeTarget(target)})`;
      return `[${escText(alias || displayName(target))}](${WL}${encodeTarget(target)})`;
    })
    .replace(HIGHLIGHT, '<mark>$1</mark>')
    .replace(TAG_RE, (_, pre: string, tag: string) => `${pre}[#${tag}](${TAG}${encodeTarget(tag)})`);
}

export function preprocess(md: string): string {
  return mapOutsideCode(md, transformChunk);
}

/** Collect outgoing links (wikilinks + relative markdown links), ignoring code. */
export function extractLinks(md: string): RawLink[] {
  const links: RawLink[] = [];
  mapOutsideCode(md, (text) => {
    for (const m of text.matchAll(WIKILINK))
      links.push({ target: splitWikilink(m[2]).target, embed: !!m[1], kind: 'wiki' });
    return text;
  });
  // Markdown link destinations sit inside PROTECTED, so scan the code-free text directly.
  const plain = stripInlineCode(stripFences(md));
  for (const m of plain.matchAll(MDLINK)) {
    let url = m[1];
    if (SCHEME.test(url) || url.startsWith('#')) continue;
    try {
      url = decodeURI(url);
    } catch {
      /* keep as is */
    }
    links.push({ target: url, embed: m[0].startsWith('!'), kind: 'md' });
  }
  return links;
}

export function extractTags(md: string): string[] {
  const tags = new Set<string>();
  mapOutsideCode(md, (text) => {
    for (const m of text.matchAll(TAG_RE)) tags.add(m[2]);
    return text;
  });
  return [...tags];
}

function stripFences(md: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of md.split('\n')) {
    const f = line.match(FENCE);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
    } else if (f) fence = f[1];
    else out.push(line);
  }
  return out.join('\n');
}

const stripInlineCode = (s: string) => s.replace(/(`+)[\s\S]*?\1/g, '');
