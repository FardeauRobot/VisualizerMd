// Thin wrapper around the GitHub REST API (no SDK, just fetch).

const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export interface Repo {
  owner: string;
  repo: string;
  token: string;
}

export interface TreeEntry {
  path: string;
  mode: string;
  type: 'blob' | 'tree' | 'commit';
  sha: string;
  size?: number;
}

function headers(token: string): HeadersInit {
  const h: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function api<T>(r: Repo, path: string): Promise<T> {
  const res = await fetch(`${API}/repos/${r.owner}/${r.repo}${path}`, {
    headers: headers(r.token),
    cache: 'no-store',
  });
  if (!res.ok) {
    let msg = `GitHub ${res.status}`;
    if (res.status === 404)
      msg = r.token
        ? 'Repo ou branche introuvable (ou le token n’a pas accès à ce repo).'
        : 'Repo introuvable. S’il est privé, ajoute un token.';
    else if (res.status === 401) msg = 'Token invalide ou expiré.';
    else if (res.status === 403 || res.status === 429) {
      const reset = res.headers.get('x-ratelimit-reset');
      const when = reset ? new Date(Number(reset) * 1000).toLocaleTimeString() : '?';
      msg = r.token
        ? `Limite de l’API GitHub atteinte (reset à ${when}).`
        : `Limite de l’API GitHub atteinte sans token (60 req/h, reset à ${when}). Ajoute un token.`;
    }
    throw new GitHubError(msg, res.status);
  }
  return res.json() as Promise<T>;
}

export async function getDefaultBranch(r: Repo): Promise<string> {
  const info = await api<{ default_branch: string }>(r, '');
  return info.default_branch;
}

export async function getHeadCommit(r: Repo, branch: string): Promise<string> {
  const b = await api<{ commit: { sha: string } }>(r, `/branches/${encodeURIComponent(branch)}`);
  return b.commit.sha;
}

export async function getTree(r: Repo, commitSha: string): Promise<TreeEntry[]> {
  const t = await api<{ tree: TreeEntry[]; truncated: boolean }>(
    r,
    `/git/trees/${commitSha}?recursive=1`,
  );
  if (t.truncated) console.warn('GitHub tree truncated: repo too large, some files are missing.');
  return t.tree;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\n/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/**
 * Download a file's bytes.
 * - With a token: the API blob endpoint (works for private repos).
 * - Without: raw.githubusercontent.com, which does not eat the 60 req/h API quota.
 */
export async function getFileBytes(
  r: Repo,
  sha: string,
  fullPath: string,
  commitSha: string,
): Promise<Uint8Array> {
  if (r.token) {
    const blob = await api<{ content: string; encoding: string }>(r, `/git/blobs/${sha}`);
    if (blob.encoding === 'base64') return base64ToBytes(blob.content);
    return new TextEncoder().encode(blob.content);
  }
  const url = `https://raw.githubusercontent.com/${r.owner}/${r.repo}/${commitSha}/${encodePath(fullPath)}`;
  const res = await fetch(url);
  if (!res.ok) throw new GitHubError(`Téléchargement impossible : ${fullPath}`, res.status);
  return new Uint8Array(await res.arrayBuffer());
}

/** Accepts "owner/repo", "https://github.com/owner/repo(.git)", "github.com/owner/repo/tree/branch/sub". */
export function parseRepoInput(input: string): { owner: string; repo: string; branch?: string; subdir?: string } | null {
  const s = input.trim().replace(/\.git$/, '').replace(/\/+$/, '');
  const m =
    s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+)(?:\/tree\/([^/\s]+)(?:\/(.+))?)?$/) ??
    s.match(/^([^/\s]+)\/([^/\s]+)$/);
  if (!m) return null;
  return { owner: m[1], repo: m[2], branch: m[3], subdir: m[4] ? decodeURIComponent(m[4]) : undefined };
}
