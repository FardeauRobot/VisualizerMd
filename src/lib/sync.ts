import { getDefaultBranch, getFileBytes, getHeadCommit, getTree, type Repo } from './github';
import { isImage, isMarkdown } from './paths';
import * as store from './store';
import type { AssetRef, StoredNote, SyncMeta, SyncProgress, VaultConfig } from './types';

/** Run `fn` over `items` with at most `limit` in flight. */
async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  });
  await Promise.all(workers);
}

const decoder = new TextDecoder('utf-8');
const MAX_PREFETCH_BYTES = 5 * 1024 * 1024; // skip prefetching images bigger than 5 MB

export interface SyncResult {
  upToDate: boolean;
  changed: number;
  removed: number;
}

/**
 * Bring the local copy of a vault up to date with GitHub.
 * Only files whose blob SHA changed are downloaded again.
 */
export async function syncVault(
  v: VaultConfig,
  onProgress: (p: SyncProgress) => void = () => {},
  force = false,
): Promise<SyncResult> {
  const repo: Repo = { owner: v.owner, repo: v.repo, token: v.token };
  onProgress({ phase: 'tree', done: 0, total: 1 });

  const branch = v.branch || (await getDefaultBranch(repo));
  const commitSha = await getHeadCommit(repo, branch);
  const prevMeta = await store.loadMeta(v.id);
  const prevNotes = await store.loadNotes(v.id);

  if (!force && prevMeta?.commitSha === commitSha && prevMeta.branch === branch) {
    onProgress({ phase: 'done', done: 1, total: 1 });
    return { upToDate: true, changed: 0, removed: 0 };
  }

  const tree = await getTree(repo, commitSha);
  const prefix = v.subdir ? v.subdir.replace(/^\/+|\/+$/g, '') + '/' : '';

  const mdEntries: { path: string; full: string; sha: string }[] = [];
  const assets: Record<string, AssetRef> = {};
  for (const e of tree) {
    if (e.type !== 'blob' || !e.path.startsWith(prefix)) continue;
    const rel = e.path.slice(prefix.length);
    // Skip hidden folders such as .obsidian, .github, .trash
    if (rel.split('/').some((seg) => seg.startsWith('.'))) continue;
    if (isMarkdown(rel)) mdEntries.push({ path: rel, full: e.path, sha: e.sha });
    else if (isImage(rel)) assets[rel] = { path: rel, sha: e.sha, size: e.size ?? 0 };
  }

  const notes: Record<string, StoredNote> = {};
  const toFetch = mdEntries.filter((e) => {
    const old = prevNotes[e.path];
    if (old && old.sha === e.sha && !force) {
      notes[e.path] = old;
      return false;
    }
    return true;
  });

  let done = 0;
  onProgress({ phase: 'notes', done, total: toFetch.length });
  await pool(toFetch, 8, async (e) => {
    const bytes = await getFileBytes(repo, e.sha, e.full, commitSha);
    notes[e.path] = { path: e.path, sha: e.sha, content: decoder.decode(bytes) };
    onProgress({ phase: 'notes', done: ++done, total: toFetch.length });
  });

  const removed = Object.keys(prevNotes).filter((p) => !notes[p]).length;

  if (v.prefetchAssets) {
    const have = await store.listAssetShas(v.id);
    const missing = Object.values(assets).filter(
      (a) => !have.has(a.sha) && a.size <= MAX_PREFETCH_BYTES,
    );
    let d = 0;
    onProgress({ phase: 'assets', done: 0, total: missing.length });
    await pool(missing, 6, async (a) => {
      try {
        const bytes = await getFileBytes(repo, a.sha, prefix + a.path, commitSha);
        await store.saveAsset(v.id, a.sha, new Blob([bytes as BlobPart], { type: mimeOf(a.path) }));
      } catch (err) {
        console.warn('Image skipped', a.path, err);
      }
      onProgress({ phase: 'assets', done: ++d, total: missing.length });
    });
  }
  await store.pruneAssets(v.id, new Set(Object.values(assets).map((a) => a.sha)));

  const meta: SyncMeta = { commitSha, branch, syncedAt: Date.now(), assets };
  await store.saveNotes(v.id, notes);
  await store.saveMeta(v.id, meta);
  onProgress({ phase: 'done', done: 1, total: 1 });
  return { upToDate: false, changed: toFetch.length, removed };
}

/** Get an image as a Blob: from the cache, or from GitHub (then cached). */
export async function fetchAsset(v: VaultConfig, meta: SyncMeta, path: string): Promise<Blob> {
  const ref = meta.assets[path];
  if (!ref) throw new Error(`Image inconnue : ${path}`);
  const cached = await store.loadAsset(v.id, ref.sha);
  if (cached) return cached;
  const prefix = v.subdir ? v.subdir.replace(/^\/+|\/+$/g, '') + '/' : '';
  const bytes = await getFileBytes(
    { owner: v.owner, repo: v.repo, token: v.token },
    ref.sha,
    prefix + path,
    meta.commitSha,
  );
  const blob = new Blob([bytes as BlobPart], { type: mimeOf(path) });
  await store.saveAsset(v.id, ref.sha, blob);
  return blob;
}

function mimeOf(p: string): string {
  const ext = p.slice(p.lastIndexOf('.') + 1).toLowerCase();
  const map: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    webp: 'image/webp',
    avif: 'image/avif',
    bmp: 'image/bmp',
    ico: 'image/x-icon',
  };
  return map[ext] ?? 'application/octet-stream';
}
