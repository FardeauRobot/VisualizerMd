// Small path helpers. All vault paths are POSIX-style and relative to the vault root.

export const MD_EXT = /\.(md|markdown)$/i;
export const IMG_EXT = /\.(png|jpe?g|gif|svg|webp|avif|bmp|ico)$/i;

export const isMarkdown = (p: string) => MD_EXT.test(p);
export const isImage = (p: string) => IMG_EXT.test(p);

export const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1);
export const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const stripMd = (p: string) => p.replace(MD_EXT, '');

/** Join + normalize ("a/b", "../c") -> "a/c". Leading "/" means vault root. */
export function joinPath(base: string, rel: string): string {
  const parts = rel.startsWith('/') ? [] : base.split('/').filter(Boolean);
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

/** URL for a note inside the app (hash router). */
export function noteHref(path: string, heading?: string): string {
  const enc = path.split('/').map(encodeURIComponent).join('/');
  return `/note/${enc}${heading ? `?h=${encodeURIComponent(heading)}` : ''}`;
}
