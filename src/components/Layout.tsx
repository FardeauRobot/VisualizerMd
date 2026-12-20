import { useEffect, useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../state';
import { FileTree } from './FileTree';
import { Icon } from './Icons';

/** Path of the note currently open, read from the URL. */
export function useCurrentNotePath(): string | null {
  const { pathname } = useLocation();
  if (!pathname.startsWith('/note/')) return null;
  return pathname
    .slice('/note/'.length)
    .split('/')
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    })
    .join('/');
}

export function Layout() {
  const { vault, vaults, active, selectVault, sync, syncing, progress, error, clearError, meta } = useApp();
  const [drawer, setDrawer] = useState(false);
  const current = useCurrentNotePath();
  const location = useLocation();
  const navigate = useNavigate();
  const tree = useMemo(() => vault?.tree(), [vault]);

  // Close the drawer when navigating (mobile).
  useEffect(() => setDrawer(false), [location.pathname, location.search]);

  const title = current ? (vault?.notes.get(current)?.title ?? current) : (active?.name ?? 'VisualizerMd');
  const atRoot = location.pathname === '/';

  return (
    <div className={`app ${drawer ? 'drawer-open' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar-head">
          {vaults.length > 1 ? (
            <select className="vault-select" value={active?.id} onChange={(e) => selectVault(e.target.value)}>
              {vaults.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          ) : (
            <Link to="/" className="vault-name">
              {active?.name ?? 'VisualizerMd'}
            </Link>
          )}
          <button className="icon-btn hide-wide" onClick={() => setDrawer(false)} aria-label="Fermer">
            <Icon name="close" />
          </button>
        </div>
        <div className="sidebar-tree">
          {tree ? <FileTree root={tree} current={current} /> : <p className="muted pad">Aucun vault configuré.</p>}
        </div>
        <div className="sidebar-foot">
          <button className="foot-btn" onClick={() => sync()} disabled={syncing || !active}>
            <span className={syncing ? 'spin' : ''}>
              <Icon name="sync" size={18} />
            </span>
            {syncing ? progressLabel(progress) : 'Synchroniser'}
          </button>
          <Link to="/settings" className="foot-btn">
            <Icon name="settings" size={18} /> Réglages
          </Link>
          {meta && (
            <div className="muted small pad-x">
              {vault?.size ?? 0} notes · {new Date(meta.syncedAt).toLocaleString()}
            </div>
          )}
        </div>
      </aside>
      <div className="scrim" onClick={() => setDrawer(false)} />

      <div className="main">
        <header className="topbar">
          <button className="icon-btn hide-wide" onClick={() => setDrawer(true)} aria-label="Menu">
            <Icon name="menu" />
          </button>
          {!atRoot && (
            <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Retour">
              <Icon name="back" />
            </button>
          )}
          <h1 className="topbar-title">{title}</h1>
          <Link className="icon-btn" to="/search" aria-label="Recherche">
            <Icon name="search" />
          </Link>
          <Link className="icon-btn" to={current ? `/graph?center=${encodeURIComponent(current)}` : '/graph'} aria-label="Graphe">
            <Icon name="graph" />
          </Link>
        </header>
        {syncing && progress && progress.total > 0 && (
          <div className="progress">
            <div style={{ width: `${(100 * progress.done) / progress.total}%` }} />
          </div>
        )}
        {error && (
          <div className="banner error" onClick={clearError}>
            {error} <span className="muted">(toucher pour fermer)</span>
          </div>
        )}
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function progressLabel(p: ReturnType<typeof useApp>['progress']) {
  if (!p) return 'Synchronisation…';
  if (p.phase === 'tree') return 'Lecture du repo…';
  if (p.phase === 'notes') return `Notes ${p.done}/${p.total}`;
  if (p.phase === 'assets') return `Images ${p.done}/${p.total}`;
  return 'Synchronisation…';
}
