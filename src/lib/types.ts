/** A GitHub repo (or a sub-folder of one) shown as a vault. */
export interface VaultConfig {
  id: string;
  /** Display name, defaults to the repo name. */
  name: string;
  owner: string;
  repo: string;
  /** Empty = the repo's default branch. */
  branch: string;
  /** Only show files under this folder (empty = whole repo). */
  subdir: string;
  /** GitHub personal access token. Required for private repos. */
  token: string;
  /** Download every image during sync so they are available offline. */
  prefetchAssets: boolean;
}

/** A markdown file as stored in IndexedDB. Path is relative to the vault root. */
export interface StoredNote {
  path: string;
  sha: string;
  content: string;
}

/** Non-markdown file (image...) known from the repo tree. */
export interface AssetRef {
  path: string;
  sha: string;
  size: number;
}

export interface SyncMeta {
  commitSha: string;
  branch: string;
  syncedAt: number;
  assets: Record<string, AssetRef>;
}

export interface SyncProgress {
  phase: 'tree' | 'notes' | 'assets' | 'done';
  done: number;
  total: number;
}
