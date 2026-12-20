import { createStore, get, set, del, keys, delMany } from 'idb-keyval';
import type { StoredNote, SyncMeta, VaultConfig } from './types';

// Everything lives in one IndexedDB database, in a simple key/value store.
const db = createStore('visualizermd', 'kv');

const K = {
  vaults: 'vaults',
  active: 'activeVault',
  notes: (id: string) => `notes:${id}`,
  meta: (id: string) => `meta:${id}`,
  asset: (id: string, sha: string) => `asset:${id}:${sha}`,
};

export const loadVaults = async () => (await get<VaultConfig[]>(K.vaults, db)) ?? [];
export const saveVaults = (v: VaultConfig[]) => set(K.vaults, v, db);

export const loadActiveId = () => get<string>(K.active, db);
export const saveActiveId = (id: string) => set(K.active, id, db);

export const loadNotes = async (id: string) =>
  (await get<Record<string, StoredNote>>(K.notes(id), db)) ?? {};
export const saveNotes = (id: string, n: Record<string, StoredNote>) => set(K.notes(id), n, db);

export const loadMeta = (id: string) => get<SyncMeta>(K.meta(id), db);
export const saveMeta = (id: string, m: SyncMeta) => set(K.meta(id), m, db);

export const loadAsset = (id: string, sha: string) => get<Blob>(K.asset(id, sha), db);
export const saveAsset = (id: string, sha: string, b: Blob) => set(K.asset(id, sha), b, db);

export async function listAssetShas(id: string): Promise<Set<string>> {
  const prefix = `asset:${id}:`;
  const all = (await keys(db)) as string[];
  return new Set(all.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)));
}

/** Remove cached images that are no longer in the repo. */
export async function pruneAssets(id: string, keep: Set<string>) {
  const have = await listAssetShas(id);
  const drop = [...have].filter((s) => !keep.has(s)).map((s) => K.asset(id, s));
  if (drop.length) await delMany(drop, db);
}

/** Forget everything about a vault (notes, images, sync state). */
export async function deleteVaultData(id: string) {
  const all = (await keys(db)) as string[];
  const mine = all.filter(
    (k) => k === K.notes(id) || k === K.meta(id) || k.startsWith(`asset:${id}:`),
  );
  await delMany(mine, db);
  await del(K.meta(id), db);
}
