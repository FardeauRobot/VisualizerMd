import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Markdown, scrollToId } from '../components/Markdown';
import { useCurrentNotePath } from '../components/Layout';
import { Icon } from '../components/Icons';
import { noteHref } from '../lib/paths';
import { useApp } from '../state';

export function NotePage() {
  const { vault } = useApp();
  const path = useCurrentNotePath();
  const [params] = useSearchParams();
  const heading = params.get('h');
  const ref = useRef<HTMLElement>(null);

  const note = path ? vault?.notes.get(path) : undefined;

  // New note: go to the top, or to the requested heading.
  useEffect(() => {
    if (!note) return;
    if (heading) requestAnimationFrame(() => scrollToId(heading));
    else ref.current?.closest('.content')?.scrollTo({ top: 0 });
  }, [note, heading]);

  if (!vault) return <p className="pad muted">Chargement…</p>;
  if (!note) return <p className="pad muted">Note introuvable : {path}</p>;

  const backlinks = vault.backlinksOf(note.path);
  const props = Object.entries(note.frontmatter).filter(([k]) => !['title', 'aliases', 'alias', 'tags', 'tag', 'cssclasses', 'cssclass'].includes(k));

  return (
    <article className="note" ref={ref}>
      <h1 className="inline-title">{note.title}</h1>
      {note.path.includes('/') && <div className="breadcrumb muted small">{note.path.split('/').slice(0, -1).join(' / ')}</div>}

      {(note.tags.length > 0 || note.aliases.length > 0 || props.length > 0) && (
        <div className="properties">
          {note.aliases.length > 0 && (
            <div className="prop">
              <span className="prop-key">alias</span>
              <span>{note.aliases.join(', ')}</span>
            </div>
          )}
          {props.map(([k, v]) => (
            <div className="prop" key={k}>
              <span className="prop-key">{k}</span>
              <span>{formatProp(v)}</span>
            </div>
          ))}
          {note.tags.length > 0 && (
            <div className="prop">
              <span className="prop-key">tags</span>
              <span className="tags">
                {note.tags.map((t) => (
                  <Link key={t} className="tag" to={`/search?q=${encodeURIComponent('#' + t)}`}>
                    #{t}
                  </Link>
                ))}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="markdown">
        <Markdown source={note.body} path={note.path} />
      </div>

      <section className="backlinks">
        <h2>
          <Icon name="link" size={16} /> Liens entrants <span className="count">{backlinks.length}</span>
        </h2>
        {backlinks.length === 0 ? (
          <p className="muted small">Aucune note ne pointe ici.</p>
        ) : (
          <ul>
            {backlinks.map((b) => (
              <li key={b.path}>
                <Link to={noteHref(b.path)}>{b.title}</Link>
                {b.path.includes('/') && <span className="muted small"> · {b.path.split('/').slice(0, -1).join('/')}</span>}
              </li>
            ))}
          </ul>
        )}
        {note.unresolved.length > 0 && (
          <p className="muted small">
            Liens non résolus : {note.unresolved.join(', ')}
          </p>
        )}
        <Link className="btn-link" to={`/graph?center=${encodeURIComponent(note.path)}`}>
          <Icon name="graph" size={16} /> Graphe local
        </Link>
      </section>
    </article>
  );
}

function formatProp(v: unknown): string {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(formatProp).join(', ');
  if (v instanceof Date) return v.toLocaleDateString();
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
