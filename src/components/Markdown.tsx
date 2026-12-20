import { memo, useEffect, useState, type ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeSlug from 'rehype-slug';
import rehypeHighlight from 'rehype-highlight';
import { slug } from 'github-slugger';
import { remarkCallouts } from '../lib/callouts';
import { fetchAsset } from '../lib/sync';
import { isImage, joinPath, dirname, noteHref } from '../lib/paths';
import { splitTarget } from '../lib/vault';
import { preprocess, TAG, WL } from '../lib/wikilinks';
import { useApp } from '../state';

// Raw HTML in notes is allowed, but sanitized (no scripts, no event handlers).
const schema = {
  ...defaultSchema,
  clobber: [],
  tagNames: [...(defaultSchema.tagNames ?? []), 'mark', 'details', 'summary', 'u', 'span', 'div', 'figure', 'figcaption', 'kbd', 'abbr'],
  attributes: {
    ...defaultSchema.attributes,
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'className', 'data*', 'style', 'title', 'align'],
    img: [...(defaultSchema.attributes?.img ?? []), 'width', 'height'],
    details: ['open'],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href ?? []), 'wl', 'tag'],
    src: [...(defaultSchema.protocols?.src ?? []), 'wl'],
  },
};

const urlTransform = (url: string) =>
  url.startsWith(WL) || url.startsWith(TAG) ? url : defaultUrlTransform(url);

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

interface Props {
  source: string;
  /** Path of the note being rendered (used to resolve relative links). */
  path: string;
  /** How deep we are in ![[note]] embeds, to stop infinite loops. */
  depth?: number;
}

export const Markdown = memo(function Markdown({ source, path, depth = 0 }: Props) {
  const components: Components = {
    a: ({ href = '', children, node: _n, ...rest }) => <NoteLink href={href} from={path} {...rest}>{children}</NoteLink>,
    img: ({ src = '', alt = '', node: _n, ...rest }) => <Embed src={String(src)} alt={alt} from={path} depth={depth} {...rest} />,
    table: ({ node: _n, ...rest }) => (
      <div className="table-wrap">
        <table {...rest} />
      </div>
    ),
    input: ({ node: _n, ...rest }) => <input {...rest} disabled />,
  };

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkCallouts]}
      rehypePlugins={[rehypeRaw, [rehypeSanitize, schema], rehypeSlug, [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
      components={components}
      urlTransform={urlTransform}
    >
      {preprocess(source)}
    </ReactMarkdown>
  );
});

function NoteLink({ href, from, children, ...rest }: { href: string; from: string; children?: ReactNode; className?: string }) {
  const { vault } = useApp();

  if (href.startsWith(TAG)) {
    const tag = decode(href.slice(TAG.length));
    return (
      <Link className="tag" to={`/search?q=${encodeURIComponent('#' + tag)}`}>
        {children}
      </Link>
    );
  }

  if (href.startsWith('#')) {
    // In-page anchor (footnotes, TOC). The router uses the URL hash, so scroll by hand.
    return (
      <a
        {...rest}
        href={href}
        onClick={(e) => {
          e.preventDefault();
          scrollToId(decode(href.slice(1)));
        }}
      >
        {children}
      </a>
    );
  }

  const isWiki = href.startsWith(WL);
  const isExternal = !isWiki && /^[a-z][a-z0-9+.-]*:/i.test(href);
  if (isExternal)
    return (
      <a {...rest} href={href} target="_blank" rel="noreferrer noopener" className="external-link">
        {children}
      </a>
    );

  const target = isWiki ? decode(href.slice(WL.length)) : decode(href);
  const { heading } = splitTarget(target);
  const resolved = vault?.resolveNote(target, from) ?? null;

  if (!resolved) {
    // Maybe a link to an image or other file of the repo.
    const asset = vault?.resolveAsset(target, from);
    if (asset) return <AssetLink path={asset}>{children}</AssetLink>;
    return (
      <span className="internal-link unresolved" title="Note introuvable">
        {children}
      </span>
    );
  }
  return (
    <Link className="internal-link" to={noteHref(resolved, heading)}>
      {children}
    </Link>
  );
}

function AssetLink({ path, children }: { path: string; children?: ReactNode }) {
  const url = useAssetUrl(path);
  return (
    <a className="internal-link" href={url ?? undefined} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

function Embed({ src, alt, from, depth, ...rest }: { src: string; alt: string; from: string; depth: number; width?: number | string; height?: number | string; title?: string }) {
  const { vault } = useApp();
  const isWiki = src.startsWith(WL);

  if (!isWiki && /^(https?:|data:|blob:)/i.test(src)) return <img src={src} alt={alt} loading="lazy" {...rest} />;

  const target = isWiki ? decode(src.slice(WL.length)) : decode(src);

  // Obsidian image size syntax: ![[img.png|300]] or ![[img.png|300x200]]
  const size = isWiki ? alt.match(/^(\d+)(?:x(\d+))?$/) : null;
  const imgProps = size ? { width: size[1], height: size[2] } : rest;
  const imgAlt = size ? '' : alt;

  const asset =
    vault?.resolveAsset(target, from) ?? (!isWiki && isImage(target) ? vault?.resolveAsset(joinPath(dirname(from), target)) : null);
  if (asset) return <RepoImage path={asset} alt={imgAlt} {...imgProps} />;

  // ![[note]] or ![[note#section]]: transclude the note.
  const notePath = isWiki ? vault?.resolveNote(target, from) : null;
  if (notePath && vault) {
    const note = vault.notes.get(notePath)!;
    const { heading } = splitTarget(target);
    const body = heading ? sectionOf(note.body, heading) : note.body;
    return (
      <span className="embed">
        <Link className="embed-title" to={noteHref(notePath, heading)}>
          {note.title}
          {heading ? ` › ${heading}` : ''}
        </Link>
        {depth < 2 ? <Markdown source={body} path={notePath} depth={depth + 1} /> : <em>…</em>}
      </span>
    );
  }
  return <span className="internal-link unresolved">{alt || target}</span>;
}

function useAssetUrl(path: string): string | null {
  const { active, meta } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!active || !meta) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    fetchAsset(active, meta, path)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((e) => console.warn(e));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [active, meta, path]);
  return url;
}

function RepoImage({ path, alt, ...rest }: { path: string; alt: string; width?: number | string; height?: number | string }) {
  const url = useAssetUrl(path);
  if (!url) return <span className="img-placeholder">{alt || path}</span>;
  return <img src={url} alt={alt} loading="lazy" {...rest} />;
}

/** Extract the part of a note under a given heading (or ^block-id paragraph). */
export function sectionOf(body: string, heading: string): string {
  const lines = body.split('\n');
  if (heading.startsWith('^')) {
    const id = heading.slice(1);
    const line = lines.find((l) => l.trimEnd().endsWith(`^${id}`));
    return line ? line.replace(new RegExp(`\\s*\\^${id}\\s*$`), '') : body;
  }
  const wanted = slug(heading);
  let start = -1;
  let level = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (!m) continue;
    if (start < 0 && slug(m[2]) === wanted) {
      start = i;
      level = m[1].length;
    } else if (start >= 0 && m[1].length <= level) return lines.slice(start, i).join('\n');
  }
  return start >= 0 ? lines.slice(start).join('\n') : body;
}

export function scrollToId(id: string) {
  const el = document.getElementById(id) ?? document.getElementById(slug(id)) ?? document.getElementById(`user-content-${id}`);
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
