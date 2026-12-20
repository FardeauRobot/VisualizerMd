import { useMemo } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Markdown } from '../components/Markdown';
import { noteHref } from '../lib/paths';
import { useApp } from '../state';

export function HomePage() {
  const { ready, vaults, vault, syncing } = useApp();

  const home = vault?.homeNote();
  const recent = useMemo(() => {
    if (!vault) return [];
    // No dates in the tree API, so show the most connected notes as entry points.
    return [...vault.notes.values()]
      .map((n) => ({ n, score: n.outgoing.length + (vault.backlinks.get(n.path)?.size ?? 0) * 2 }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 15)
      .map((x) => x.n);
  }, [vault]);

  if (!ready) return <p className="pad muted">Chargement…</p>;
  if (vaults.length === 0) return <Navigate to="/settings" replace />;
  if (!vault || vault.size === 0)
    return <p className="pad muted">{syncing ? 'Première synchronisation en cours…' : 'Aucune note. Lance une synchronisation depuis le menu.'}</p>;

  if (home) {
    const note = vault.notes.get(home)!;
    return (
      <article className="note">
        <h1 className="inline-title">{note.title}</h1>
        <div className="markdown">
          <Markdown source={note.body} path={note.path} />
        </div>
      </article>
    );
  }

  return (
    <div className="pad">
      <h2>Notes les plus connectées</h2>
      <ul className="results">
        {recent.map((n) => (
          <li key={n.path}>
            <Link to={noteHref(n.path)}>
              <div className="result-title">{n.title}</div>
              <div className="muted small">{n.path}</div>
            </Link>
          </li>
        ))}
      </ul>
      <p className="muted small">Astuce : ajoute un fichier index.md ou README.md à la racine pour en faire ta page d’accueil.</p>
    </div>
  );
}
