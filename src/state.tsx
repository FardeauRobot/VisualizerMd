import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type MiniSearch from 'minisearch';
import * as store from './lib/store';
import { syncVault } from './lib/sync';
import { buildIndex } from './lib/search';
import { Vault } from './lib/vault';
import type { SyncMeta, SyncProgress, VaultConfig } from './lib/types';

export type Theme = 'dark' | 'light' | 'system';

export interface Prefs {
  theme: Theme;
  fontSize: number;
  readableWidth: boolean;
}

const DEFAULT_PREFS: Prefs = { theme: 'dark', fontSize: 16, readableWidth: true };

interface AppState {
  ready: boolean;
  vaults: VaultConfig[];
  active: VaultConfig | null;
  vault: Vault | null;
  meta: SyncMeta | null;
  /** Full-text index, built lazily on first search. */
  getIndex: () => MiniSearch | null;
  syncing: boolean;
  progress: SyncProgress | null;
  error: string | null;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  sync: (force?: boolean) => Promise<void>;
  selectVault: (id: string) => Promise<void>;
  upsertVault: (v: VaultConfig) => Promise<void>;
  removeVault: (id: string) => Promise<void>;
  clearError: () => void;
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}

function loadPrefs(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem('prefs') ?? '{}') };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [vaults, setVaults] = useState<VaultConfig[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [vault, setVault] = useState<Vault | null>(null);
  const [meta, setMeta] = useState<SyncMeta | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const syncingRef = useRef(false);

  const active = vaults.find((v) => v.id === activeId) ?? null;

  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsState((old) => {
      const next = { ...old, ...p };
      localStorage.setItem('prefs', JSON.stringify(next));
      return next;
    });
  }, []);

  // Apply theme + font size to <html>.
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark =
        prefs.theme === 'dark' || (prefs.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      root.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#1e1e1e' : '#ffffff');
    };
    apply();
    root.style.setProperty('--font-size', `${prefs.fontSize}px`);
    root.dataset.readable = String(prefs.readableWidth);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [prefs]);

  /** Load the local copy of a vault from IndexedDB (instant, works offline). */
  const loadLocal = useCallback(async (id: string) => {
    const [notes, m] = await Promise.all([store.loadNotes(id), store.loadMeta(id)]);
    setVault(new Vault(Object.values(notes), Object.keys(m?.assets ?? {})));
    setMeta(m ?? null);
  }, []);

  const runSync = useCallback(
    async (v: VaultConfig, force = false) => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      setError(null);
      try {
        const res = await syncVault(v, setProgress, force);
        if (!res.upToDate || force) await loadLocal(v.id);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        syncingRef.current = false;
        setSyncing(false);
        setProgress(null);
      }
    },
    [loadLocal],
  );

  // Startup: read config, show cached notes, then sync in the background.
  useEffect(() => {
    (async () => {
      const vs = await store.loadVaults();
      setVaults(vs);
      const id = (await store.loadActiveId()) ?? vs[0]?.id ?? null;
      const v = vs.find((x) => x.id === id) ?? vs[0];
      if (v) {
        setActiveId(v.id);
        await loadLocal(v.id);
      }
      setReady(true);
      if (v && navigator.onLine) void runSync(v);
    })();
  }, [loadLocal, runSync]);

  const sync = useCallback(async (force = false) => {
    if (active) await runSync(active, force);
  }, [active, runSync]);

  const selectVault = useCallback(
    async (id: string) => {
      const v = vaults.find((x) => x.id === id);
      if (!v) return;
      setActiveId(id);
      await store.saveActiveId(id);
      await loadLocal(id);
      if (navigator.onLine) void runSync(v);
    },
    [vaults, loadLocal, runSync],
  );

  const upsertVault = useCallback(
    async (v: VaultConfig) => {
      const prev = vaults.find((x) => x.id === v.id);
      const next = prev ? vaults.map((x) => (x.id === v.id ? v : x)) : [...vaults, v];
      setVaults(next);
      await store.saveVaults(next);
      // Repo, branch or folder changed: the cached copy is stale.
      if (prev && (prev.owner !== v.owner || prev.repo !== v.repo || prev.branch !== v.branch || prev.subdir !== v.subdir))
        await store.deleteVaultData(v.id);
      setActiveId(v.id);
      await store.saveActiveId(v.id);
      await loadLocal(v.id);
      await runSync(v);
    },
    [vaults, loadLocal, runSync],
  );

  const removeVault = useCallback(
    async (id: string) => {
      const next = vaults.filter((x) => x.id !== id);
      setVaults(next);
      await store.saveVaults(next);
      await store.deleteVaultData(id);
      if (id === activeId) {
        const first = next[0];
        setActiveId(first?.id ?? null);
        if (first) {
          await store.saveActiveId(first.id);
          await loadLocal(first.id);
        } else {
          setVault(null);
          setMeta(null);
        }
      }
    },
    [vaults, activeId, loadLocal],
  );

  const indexCache = useRef<{ vault: Vault; index: MiniSearch } | null>(null);
  const getIndex = useCallback(() => {
    if (!vault) return null;
    if (indexCache.current?.vault !== vault) indexCache.current = { vault, index: buildIndex(vault.notes.values()) };
    return indexCache.current.index;
  }, [vault]);

  const value: AppState = {
    ready,
    vaults,
    active,
    vault,
    meta,
    getIndex,
    syncing,
    progress,
    error,
    prefs,
    setPrefs,
    sync,
    selectVault,
    upsertVault,
    removeVault,
    clearError: () => setError(null),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
