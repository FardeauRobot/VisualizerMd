import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { noteHref } from '../lib/paths';
import type { TreeNode } from '../lib/vault';
import { Icon } from './Icons';

const KEY = 'openFolders';
const loadOpen = () => new Set<string>(JSON.parse(localStorage.getItem(KEY) ?? '[]'));

export function FileTree({ root, current, onNavigate }: { root: TreeNode; current: string | null; onNavigate?: () => void }) {
  const [open, setOpen] = useState(loadOpen);

  // Reveal the folders containing the open note.
  useEffect(() => {
    if (!current) return;
    const parts = current.split('/');
    setOpen((old) => {
      const next = new Set(old);
      for (let i = 1; i < parts.length; i++) next.add(parts.slice(0, i).join('/'));
      return next;
    });
  }, [current]);

  const toggle = (p: string) => {
    setOpen((old) => {
      const next = new Set(old);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      localStorage.setItem(KEY, JSON.stringify([...next]));
      return next;
    });
  };

  const render = (n: TreeNode, depth: number) =>
    n.isFolder ? (
      <li key={'d:' + n.path}>
        <button className="tree-item folder" style={{ paddingLeft: 8 + depth * 14 }} onClick={() => toggle(n.path)}>
          <span className={`chev ${open.has(n.path) ? 'open' : ''}`}>
            <Icon name="chevron" size={14} />
          </span>
          {n.name}
        </button>
        {open.has(n.path) && <ul>{n.children.map((c) => render(c, depth + 1))}</ul>}
      </li>
    ) : (
      <li key={'f:' + n.path}>
        <NavLink
          to={noteHref(n.path)}
          className={`tree-item file ${n.path === current ? 'active' : ''}`}
          style={{ paddingLeft: 22 + depth * 14 }}
          onClick={onNavigate}
        >
          {n.name}
        </NavLink>
      </li>
    );

  return <ul className="tree">{root.children.map((c) => render(c, 0))}</ul>;
}
