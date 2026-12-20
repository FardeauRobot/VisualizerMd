import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icons';
import { parseRepoInput } from '../lib/github';
import type { VaultConfig } from '../lib/types';
import { useApp, type Theme } from '../state';

const empty = (): VaultConfig => ({
  id: crypto.randomUUID(),
  name: '',
  owner: '',
  repo: '',
  branch: '',
  subdir: '',
  token: '',
  prefetchAssets: true,
});

export function SettingsPage() {
  const { vaults, active, upsertVault, removeVault, selectVault, prefs, setPrefs, sync, syncing } = useApp();
  const [editing, setEditing] = useState<VaultConfig | null>(vaults.length ? null : empty());

  return (
    <div className="settings">
      <h2>Vaults</h2>
      {vaults.length === 0 && (
        <p className="muted">
          Ajoute un repo GitHub qui contient tes notes Markdown. Pour un repo privé, il te faut un token (voir plus bas).
        </p>
      )}
      <ul className="vault-list">
        {vaults.map((v) => (
          <li key={v.id} className={v.id === active?.id ? 'active' : ''}>
            <button className="vault-main" onClick={() => selectVault(v.id)}>
              <strong>{v.name}</strong>
              <span className="muted small">
                {v.owner}/{v.repo}
                {v.branch && `@${v.branch}`}
                {v.subdir && ` · ${v.subdir}`}
                {v.token ? ' · 🔑' : ''}
              </span>
            </button>
            <button className="btn" onClick={() => setEditing({ ...v })}>
              Modifier
            </button>
          </li>
        ))}
      </ul>
      {!editing && (
        <div className="row">
          <button className="btn primary" onClick={() => setEditing(empty())}>
            <Icon name="plus" size={16} /> Ajouter un repo
          </button>
          {active && (
            <button className="btn" disabled={syncing} onClick={() => sync(true)}>
              Tout re-télécharger
            </button>
          )}
        </div>
      )}

      {editing && (
        <VaultForm
          initial={editing}
          isNew={!vaults.some((v) => v.id === editing.id)}
          onCancel={vaults.length ? () => setEditing(null) : undefined}
          onSave={async (v) => {
            setEditing(null);
            await upsertVault(v);
          }}
          onDelete={async (id) => {
            if (confirm('Supprimer ce vault et ses données locales ?')) {
              setEditing(null);
              await removeVault(id);
            }
          }}
        />
      )}

      <h2>Affichage</h2>
      <div className="field">
        <label>Thème</label>
        <div className="segmented">
          {(['dark', 'light', 'system'] as Theme[]).map((t) => (
            <button key={t} className={prefs.theme === t ? 'on' : ''} onClick={() => setPrefs({ theme: t })}>
              {{ dark: 'Sombre', light: 'Clair', system: 'Système' }[t]}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Taille du texte : {prefs.fontSize}px</label>
        <input type="range" min={13} max={22} value={prefs.fontSize} onChange={(e) => setPrefs({ fontSize: Number(e.target.value) })} />
      </div>
      <label className="check">
        <input type="checkbox" checked={prefs.readableWidth} onChange={(e) => setPrefs({ readableWidth: e.target.checked })} />
        Largeur de lecture limitée (grand écran)
      </label>

      <h2>Token GitHub</h2>
      <p className="muted small">
        Pour un repo privé, crée un <strong>fine-grained personal access token</strong> sur GitHub : Settings → Developer settings → Personal
        access tokens → Fine-grained tokens. Donne-lui accès <em>uniquement</em> aux repos de notes, permission{' '}
        <strong>Contents : Read-only</strong>, et une date d’expiration. Le token est stocké seulement sur cet appareil (IndexedDB) et
        n’est envoyé qu’à api.github.com.
      </p>
    </div>
  );
}

function VaultForm({
  initial,
  isNew,
  onSave,
  onCancel,
  onDelete,
}: {
  initial: VaultConfig;
  isNew: boolean;
  onSave: (v: VaultConfig) => void;
  onCancel?: () => void;
  onDelete: (id: string) => void;
}) {
  const navigate = useNavigate();
  const [v, setV] = useState(initial);
  const [repoInput, setRepoInput] = useState(initial.owner ? `${initial.owner}/${initial.repo}` : '');
  const [err, setErr] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseRepoInput(repoInput);
    if (!parsed) {
      setErr('Format attendu : owner/repo ou une URL github.com');
      return;
    }
    const next: VaultConfig = {
      ...v,
      owner: parsed.owner,
      repo: parsed.repo,
      branch: v.branch.trim() || parsed.branch || '',
      subdir: (v.subdir.trim() || parsed.subdir || '').replace(/^\/+|\/+$/g, ''),
      name: v.name.trim() || parsed.repo,
      token: v.token.trim(),
    };
    onSave(next);
    navigate('/');
  };

  return (
    <form className="vault-form" onSubmit={submit}>
      <h3>{isNew ? 'Nouveau vault' : `Modifier ${initial.name}`}</h3>
      <div className="field">
        <label>Repo GitHub</label>
        <input
          required
          placeholder="owner/repo ou https://github.com/owner/repo"
          value={repoInput}
          onChange={(e) => setRepoInput(e.target.value)}
          autoCapitalize="off"
          autoCorrect="off"
        />
      </div>
      <div className="field">
        <label>Nom affiché (optionnel)</label>
        <input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </div>
      <div className="field-row">
        <div className="field">
          <label>Branche</label>
          <input placeholder="par défaut" value={v.branch} onChange={(e) => setV({ ...v, branch: e.target.value })} autoCapitalize="off" />
        </div>
        <div className="field">
          <label>Sous-dossier</label>
          <input placeholder="tout le repo" value={v.subdir} onChange={(e) => setV({ ...v, subdir: e.target.value })} autoCapitalize="off" />
        </div>
      </div>
      <div className="field">
        <label>Token (repo privé)</label>
        <input
          type="password"
          placeholder="github_pat_…"
          value={v.token}
          onChange={(e) => setV({ ...v, token: e.target.value })}
          autoComplete="off"
        />
      </div>
      <label className="check">
        <input type="checkbox" checked={v.prefetchAssets} onChange={(e) => setV({ ...v, prefetchAssets: e.target.checked })} />
        Télécharger les images pour le hors-ligne
      </label>
      {err && <p className="error-text">{err}</p>}
      <div className="row">
        <button className="btn primary" type="submit">
          {isNew ? 'Ajouter et synchroniser' : 'Enregistrer'}
        </button>
        {onCancel && (
          <button className="btn" type="button" onClick={onCancel}>
            Annuler
          </button>
        )}
        {!isNew && (
          <button className="btn danger" type="button" onClick={() => onDelete(v.id)}>
            <Icon name="trash" size={16} /> Supprimer
          </button>
        )}
      </div>
    </form>
  );
}
