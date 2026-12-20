import { useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D, { type ForceGraphMethods, type NodeObject } from 'react-force-graph-2d';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { noteHref } from '../lib/paths';
import { useApp } from '../state';

type GNode = NodeObject & { id: string; name: string; degree: number; ghost?: boolean };

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function GraphPage() {
  const { vault, prefs } = useApp();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const center = params.get('center');
  const [depth, setDepth] = useState(1);
  const [ghosts, setGhosts] = useState(false);
  const [orphans, setOrphans] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const fg = useRef<ForceGraphMethods<GNode> | undefined>(undefined);
  const [size, setSize] = useState({ w: 300, h: 300 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const data = useMemo(
    () => (vault ? vault.graph({ center: center ?? undefined, depth, showGhosts: ghosts, showOrphans: orphans }) : { nodes: [], links: [] }),
    [vault, center, depth, ghosts, orphans],
  );

  // Theme colors (re-read when the theme changes).
  const colors = useMemo(
    () => ({
      node: cssVar('--graph-node'),
      accent: cssVar('--accent'),
      ghost: cssVar('--text-faint'),
      link: cssVar('--graph-link'),
      text: cssVar('--text-muted'),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefs.theme],
  );

  useEffect(() => {
    // Spread nodes a bit more than the default on small screens.
    fg.current?.d3Force('charge')?.strength(-60);
    const t = setTimeout(() => {
      fg.current?.zoomToFit(400, 40);
      // Small vaults: zoomToFit would blow nodes up, so cap the zoom.
      setTimeout(() => {
        const z = fg.current?.zoom();
        if (z && z > 2.5) fg.current?.zoom(2.5, 300);
      }, 450);
    }, 600);
    return () => clearTimeout(t);
  }, [data]);

  if (!vault) return <p className="pad muted">Aucun vault.</p>;

  return (
    <div className="graph-page">
      <div className="graph-controls">
        <button className={!center ? 'chip on' : 'chip'} onClick={() => setParams({})}>
          Global
        </button>
        {center && (
          <>
            <span className="chip on">Local : {vault.notes.get(center)?.title ?? center}</span>
            <label className="chip">
              Profondeur
              <select value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
                {[1, 2, 3].map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className="chip">
          <input type="checkbox" checked={orphans} onChange={(e) => setOrphans(e.target.checked)} /> Orphelines
        </label>
        <label className="chip">
          <input type="checkbox" checked={ghosts} onChange={(e) => setGhosts(e.target.checked)} /> Non résolues
        </label>
        <span className="muted small">{data.nodes.length} nœuds</span>
      </div>
      <div className="graph-box" ref={box}>
        <ForceGraph2D<GNode>
          ref={fg}
          width={size.w}
          height={size.h}
          graphData={data as { nodes: GNode[]; links: { source: string; target: string }[] }}
          backgroundColor="rgba(0,0,0,0)"
          nodeRelSize={4}
          nodeVal={(n) => 1 + Math.sqrt(n.degree)}
          linkColor={() => colors.link}
          linkWidth={1}
          cooldownTicks={150}
          onNodeClick={(n) => {
            if (!n.ghost) navigate(noteHref(n.id));
          }}
          nodeCanvasObject={(n, ctx, scale) => {
            const r = 3 + Math.sqrt(n.degree) * 1.6;
            ctx.beginPath();
            ctx.arc(n.x!, n.y!, r, 0, 2 * Math.PI);
            ctx.fillStyle = n.ghost ? colors.ghost : n.id === center ? colors.accent : colors.node;
            ctx.fill();
            // Labels appear when zoomed in, or always for hubs.
            if (scale > 1.4 || n.degree > 6 || n.id === center) {
              const fontSize = Math.max(10 / scale, 2.5);
              ctx.font = `${fontSize}px system-ui, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'top';
              ctx.fillStyle = colors.text;
              ctx.fillText(n.name, n.x!, n.y! + r + 1.5);
            }
          }}
          nodePointerAreaPaint={(n, color, ctx) => {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(n.x!, n.y!, 8 + Math.sqrt(n.degree) * 1.6, 0, 2 * Math.PI);
            ctx.fill();
          }}
        />
      </div>
    </div>
  );
}
