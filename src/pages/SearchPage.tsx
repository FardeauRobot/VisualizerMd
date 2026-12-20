import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { noteHref } from '../lib/paths';
import { search } from '../lib/search';
import { useApp } from '../state';

export function SearchPage() {
  const { vault, getIndex } = useApp();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!params.get('q')) input.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A #tag link clicked while already on this page.
  const urlQ = params.get('q') ?? '';
  useEffect(() => setQ(urlQ), [urlQ]);

  // Keep ?q= in the URL so "back" returns to the same results.
  useEffect(() => {
    const t = setTimeout(() => setParams(q ? { q } : {}, { replace: true }), 250);
    return () => clearTimeout(t);
  }, [q, setParams]);

  const hits = useMemo(() => {
    const idx = getIndex();
    return vault && idx ? search(idx, vault.notes, q) : [];
  }, [vault, getIndex, q]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of vault?.notes.values() ?? []) for (const t of n.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40);
  }, [vault]);

  return (
    <div className="search-page">
      <input
        ref={input}
        className="search-input"
        type="search"
        placeholder="Rechercher (ou #tag)…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoCapitalize="off"
        autoCorrect="off"
      />
      {q ? (
        <>
          <p className="muted small">{hits.length} résultat{hits.length > 1 ? 's' : ''}</p>
          <ul className="results">
            {hits.map((h) => (
              <li key={h.path}>
                <Link to={noteHref(h.path)}>
                  <div className="result-title">{h.title}</div>
                  <div className="muted small">{h.path}</div>
                  <div className="result-snippet">{h.snippet}</div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        allTags.length > 0 && (
          <div className="tag-cloud">
            {allTags.map(([t, c]) => (
              <button key={t} className="tag" onClick={() => setQ('#' + t)}>
                #{t} <span className="muted">{c}</span>
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}
