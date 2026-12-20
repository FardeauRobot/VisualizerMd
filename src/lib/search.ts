import MiniSearch from 'minisearch';
import type { Note } from './vault';

export interface SearchHit {
  path: string;
  title: string;
  snippet: string;
  score: number;
}

interface Doc {
  id: string;
  title: string;
  path: string;
  body: string;
  tags: string;
  aliases: string;
}

export function buildIndex(notes: Iterable<Note>): MiniSearch<Doc> {
  const ms = new MiniSearch<Doc>({
    fields: ['title', 'aliases', 'tags', 'path', 'body'],
    storeFields: ['title'],
    // Accent-insensitive: "evenement" finds "événement".
    processTerm: (t) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase(),
    searchOptions: {
      boost: { title: 4, aliases: 3, tags: 2, path: 1.5 },
      prefix: true,
      fuzzy: 0.2,
    },
  });
  ms.addAll(
    [...notes].map((n) => ({
      id: n.path,
      title: n.title,
      path: n.path,
      body: n.body,
      tags: n.tags.join(' '),
      aliases: n.aliases.join(' '),
    })),
  );
  return ms;
}

export function search(ms: MiniSearch<Doc>, notes: Map<string, Note>, query: string, limit = 50): SearchHit[] {
  const q = query.trim();
  if (!q) return [];

  // "#tag" searches notes carrying that tag exactly (and its sub-tags).
  if (/^#\S+$/.test(q)) {
    const tag = q.slice(1).toLowerCase();
    return [...notes.values()]
      .filter((n) => n.tags.some((t) => t.toLowerCase() === tag || t.toLowerCase().startsWith(tag + '/')))
      .map((n) => ({ path: n.path, title: n.title, snippet: snippet(n.body, q), score: 1 }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  return ms
    .search(q)
    .slice(0, limit)
    .map((r) => {
      const n = notes.get(r.id as string)!;
      return { path: n.path, title: n.title, snippet: snippet(n.body, q), score: r.score };
    });
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** ~160 chars of context around the first query word found in the body. */
function snippet(body: string, query: string): string {
  const text = body.replace(/[#>*_`[\]=|-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const hay = fold(text);
  let at = -1;
  for (const w of fold(query).split(/\s+/).filter(Boolean)) {
    at = hay.indexOf(w.replace(/^#/, ''));
    if (at >= 0) break;
  }
  if (at < 0) return text.slice(0, 160);
  const start = Math.max(0, at - 60);
  return (start > 0 ? '…' : '') + text.slice(start, start + 160) + (start + 160 < text.length ? '…' : '');
}
