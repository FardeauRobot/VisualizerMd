import { parseFrontmatter, toList } from './frontmatter';
import { basename, dirname, isImage, joinPath, MD_EXT, stripMd } from './paths';
import type { StoredNote } from './types';
import { extractLinks, extractTags } from './wikilinks';

export interface Note {
  path: string;
  /** File name without extension. */
  name: string;
  /** frontmatter `title`, else the file name. */
  title: string;
  /** Markdown body without frontmatter. */
  body: string;
  frontmatter: Record<string, unknown>;
  tags: string[];
  aliases: string[];
  /** Resolved outgoing note links (paths), deduplicated. */
  outgoing: string[];
  /** Link targets that match no note (Obsidian's "unresolved" links). */
  unresolved: string[];
}

export interface GraphData {
  nodes: { id: string; name: string; degree: number; ghost?: boolean }[];
  links: { source: string; target: string }[];
}

/** Split "note#heading" / "note#^block" into page and sub-target. */
export function splitTarget(target: string): { page: string; heading?: string } {
  const i = target.indexOf('#');
  if (i < 0) return { page: target.trim() };
  return { page: target.slice(0, i).trim(), heading: target.slice(i + 1).trim() || undefined };
}

/**
 * The in-memory vault: all notes parsed, plus lookup tables that mimic how
 * Obsidian resolves links.
 */
export class Vault {
  readonly notes = new Map<string, Note>();
  readonly assets: Set<string>;
  readonly backlinks = new Map<string, Set<string>>();
  private byName = new Map<string, string[]>();
  private byAlias = new Map<string, string>();
  private lowerPaths = new Map<string, string>();
  private lowerAssets = new Map<string, string>();
  private assetsByName = new Map<string, string[]>();

  constructor(stored: Iterable<StoredNote>, assetPaths: Iterable<string> = []) {
    this.assets = new Set(assetPaths);

    for (const s of stored) {
      const { data, body } = parseFrontmatter(s.content);
      const name = stripMd(basename(s.path));
      const tags = [...new Set([...toList(data.tags ?? data.tag).map((t) => t.replace(/^#/, '')), ...extractTags(body)])];
      const note: Note = {
        path: s.path,
        name,
        title: typeof data.title === 'string' && data.title.trim() ? data.title : name,
        body,
        frontmatter: data,
        tags,
        aliases: toList(data.aliases ?? data.alias),
        outgoing: [],
        unresolved: [],
      };
      this.notes.set(s.path, note);
      this.lowerPaths.set(s.path.toLowerCase(), s.path);
      push(this.byName, name.toLowerCase(), s.path);
      for (const a of note.aliases) {
        const k = a.toLowerCase();
        if (!this.byAlias.has(k)) this.byAlias.set(k, s.path);
      }
    }
    for (const list of this.byName.values()) list.sort(byDepthThenAlpha);

    for (const a of this.assets) {
      this.lowerAssets.set(a.toLowerCase(), a);
      push(this.assetsByName, basename(a).toLowerCase(), a);
    }
    for (const list of this.assetsByName.values()) list.sort(byDepthThenAlpha);

    // Second pass: links need the full name index.
    for (const note of this.notes.values()) {
      const out = new Set<string>();
      const unresolved = new Set<string>();
      for (const l of extractLinks(note.body)) {
        const { page } = splitTarget(l.target);
        if (!page) continue; // link to a heading of the same note
        if (l.kind === 'md' && !MD_EXT.test(page) && (isImage(page) || /\.[a-z0-9]{2,5}$/i.test(page))) continue;
        if (l.embed && isImage(page)) continue;
        const resolved = this.resolveNote(l.target, note.path);
        if (resolved) {
          if (resolved !== note.path) out.add(resolved);
        } else if (l.kind === 'wiki') unresolved.add(page);
      }
      note.outgoing = [...out];
      note.unresolved = [...unresolved];
      for (const target of out) {
        if (!this.backlinks.has(target)) this.backlinks.set(target, new Set());
        this.backlinks.get(target)!.add(note.path);
      }
    }
  }

  get size() {
    return this.notes.size;
  }

  /**
   * Find the note a link points to, Obsidian-style:
   * 1. relative to the current note's folder, 2. from the vault root,
   * 3. path suffix match ("folder/note"), 4. file name anywhere (shallowest wins), 5. alias.
   */
  resolveNote(target: string, fromPath = ''): string | null {
    let { page } = splitTarget(target);
    if (!page) return fromPath || null;
    page = page.replace(/^\.\//, '');
    const withExt = (p: string) => (MD_EXT.test(p) ? [p] : [p + '.md', p + '.markdown', p]);

    for (const p of withExt(joinPath(dirname(fromPath), page))) {
      const hit = this.lowerPaths.get(p.toLowerCase());
      if (hit) return hit;
    }
    for (const p of withExt(joinPath('', page))) {
      const hit = this.lowerPaths.get(p.toLowerCase());
      if (hit) return hit;
    }
    const clean = joinPath('', page).toLowerCase();
    if (clean.includes('/')) {
      const suffixes = withExt(clean).map((s) => '/' + s.toLowerCase());
      const hits = [...this.notes.keys()].filter((p) => suffixes.some((s) => ('/' + p.toLowerCase()).endsWith(s)));
      if (hits.length) return hits.sort(byDepthThenAlpha)[0];
    }
    const name = stripMd(basename(clean));
    const byName = this.byName.get(name);
    if (byName?.length) return byName[0];
    return this.byAlias.get(page.toLowerCase()) ?? null;
  }

  /** Same idea for images. */
  resolveAsset(target: string, fromPath = ''): string | null {
    const page = splitTarget(target).page.replace(/^\.\//, '');
    if (!page) return null;
    const rel = this.lowerAssets.get(joinPath(dirname(fromPath), page).toLowerCase());
    if (rel) return rel;
    const abs = this.lowerAssets.get(joinPath('', page).toLowerCase());
    if (abs) return abs;
    return this.assetsByName.get(basename(page).toLowerCase())?.[0] ?? null;
  }

  backlinksOf(path: string): Note[] {
    return [...(this.backlinks.get(path) ?? [])]
      .map((p) => this.notes.get(p)!)
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  /** Graph of the whole vault, or the neighbourhood of `center` up to `depth` hops. */
  graph(opts: { center?: string; depth?: number; showGhosts?: boolean; showOrphans?: boolean } = {}): GraphData {
    const { center, depth = 1, showGhosts = false, showOrphans = true } = opts;
    const edges: { source: string; target: string }[] = [];
    for (const n of this.notes.values()) {
      for (const t of n.outgoing) edges.push({ source: n.path, target: t });
      if (showGhosts) for (const u of n.unresolved) edges.push({ source: n.path, target: `ghost:${u}` });
    }

    let keep: Set<string> | null = null;
    if (center) {
      const adj = new Map<string, Set<string>>();
      for (const e of edges) {
        push2(adj, e.source, e.target);
        push2(adj, e.target, e.source);
      }
      keep = new Set([center]);
      let frontier = [center];
      for (let d = 0; d < depth; d++) {
        const next: string[] = [];
        for (const id of frontier)
          for (const nb of adj.get(id) ?? [])
            if (!keep.has(nb)) {
              keep.add(nb);
              next.push(nb);
            }
        frontier = next;
      }
    }

    const links = keep ? edges.filter((e) => keep!.has(e.source) && keep!.has(e.target)) : edges;
    const degree = new Map<string, number>();
    for (const e of links) {
      degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
    }
    const ids = new Set<string>(keep ?? this.notes.keys());
    for (const e of links) ids.add(e.target);
    const nodes = [...ids]
      .filter((id) => showOrphans || degree.get(id) || id === center)
      .map((id) => {
        const ghost = id.startsWith('ghost:');
        return {
          id,
          name: ghost ? id.slice(6) : (this.notes.get(id)?.title ?? id),
          degree: degree.get(id) ?? 0,
          ghost: ghost || undefined,
        };
      });
    return { nodes, links };
  }

  /** Folder tree for the sidebar. */
  tree(): TreeNode {
    const root: TreeNode = { name: '', path: '', children: [], isFolder: true };
    for (const path of this.notes.keys()) {
      const parts = path.split('/');
      let cur = root;
      parts.forEach((part, i) => {
        const isLast = i === parts.length - 1;
        let child = cur.children.find((c) => c.name === part && c.isFolder === !isLast);
        if (!child) {
          child = { name: isLast ? stripMd(part) : part, path: parts.slice(0, i + 1).join('/'), children: [], isFolder: !isLast };
          cur.children.push(child);
        }
        cur = child;
      });
    }
    sortTree(root);
    return root;
  }

  /** README / index / Home note to show on the home screen, if any. */
  homeNote(): string | null {
    const candidates = ['index', 'home', 'readme', 'accueil', '_index'];
    for (const c of candidates) {
      const hit = [...this.notes.keys()].find((p) => !p.includes('/') && stripMd(p).toLowerCase() === c);
      if (hit) return hit;
    }
    return null;
  }
}

export interface TreeNode {
  name: string;
  path: string;
  isFolder: boolean;
  children: TreeNode[];
}

function sortTree(n: TreeNode) {
  n.children.sort((a, b) =>
    a.isFolder !== b.isFolder ? (a.isFolder ? -1 : 1) : a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  n.children.forEach(sortTree);
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const l = m.get(k);
  if (l) l.push(v);
  else m.set(k, [v]);
}

function push2(m: Map<string, Set<string>>, k: string, v: string) {
  if (!m.has(k)) m.set(k, new Set());
  m.get(k)!.add(v);
}

function byDepthThenAlpha(a: string, b: string) {
  const da = a.split('/').length;
  const db = b.split('/').length;
  return da - db || a.localeCompare(b);
}
