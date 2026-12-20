# VisualizerMd

Lis les notes Markdown d'un repo GitHub sur ton téléphone, façon Obsidian.
C'est une PWA : un site web qui s'installe comme une app et marche hors-ligne.

| Note | Liens entrants | Arborescence | Graphe |
|---|---|---|---|
| ![](docs/02-note.png) | ![](docs/03-backlinks.png) | ![](docs/04-drawer.png) | ![](docs/06-graph.png) |

## Ce que ça fait

- **Arborescence** des `.md` du repo (les dossiers cachés comme `.obsidian/` sont ignorés)
- **Rendu** : GFM (tableaux, cases à cocher), coloration du code, callouts `> [!tip]`, `==surlignage==`, frontmatter YAML (tags, aliases)
- **Wikilinks** : `[[note]]`, `[[note|alias]]`, `[[note#titre]]`, `![[image.png|300]]`, `![[note#section]]` (transclusion), plus les liens relatifs `[x](../note.md)`
- **Liens entrants** (backlinks) et liens non résolus
- **Graphe** global ou local (profondeur réglable), orphelines, notes fantômes
- **Recherche** plein texte (tolère les fautes et les accents) et recherche par `#tag`
- **Hors-ligne** : les notes sont stockées dans IndexedDB, et une resync ne télécharge que ce qui a changé
- **Plusieurs vaults**, repo public ou privé, sous-dossier, branche

## Lancer en local

```bash
npm install
npm run dev        # http://localhost:5173 (et sur ton réseau local avec --host)
npm test           # tests unitaires (résolution des liens, etc.)
npm run build      # build de prod dans dist/
```

Test de bout en bout (GitHub simulé, Chromium mobile) :

```bash
npm i -D playwright && npx playwright install chromium   # une seule fois
npm run build && npm run preview    # terminal 1
npm run e2e                         # terminal 2 : captures dans e2e/shots/
```

## Repo privé : le token

Dans Réglages → Ajouter un vault, colle un **fine-grained personal access token** :
GitHub → Settings → Developer settings → Fine-grained tokens →
*Only select repositories* (ton repo de notes) → Permissions → **Contents: Read-only**.

Le token est stocké **en clair dans le navigateur du téléphone** (IndexedDB) et n'est envoyé qu'à `api.github.com`.
D'où l'intérêt du token en lecture seule, limité à un repo : si le téléphone est compromis, le pire possible, c'est la lecture de tes notes.

Sans token (repo public), le contenu passe par `raw.githubusercontent.com`, ce qui évite la limite de 60 requêtes/heure de l'API.

## Déployer (pour l'avoir sur le téléphone)

Une PWA a besoin d'être servie en HTTPS. Deux options :

1. **GitHub Pages** : le workflow `.github/workflows/deploy.yml` est prêt.
   Settings → Pages → Source : *GitHub Actions*. ⚠️ Sur un repo **privé**, Pages demande un plan payant.
   Le code de cette app ne contient aucun secret, donc rendre ce repo public ne pose pas de problème (ce sont tes *notes* qui doivent rester privées, pas l'app).
2. **Cloudflare Pages / Vercel / Netlify** (gratuit, accepte un repo privé) : build command `npm run build`, output `dist`, pas de variable à définir.

Puis sur le téléphone :
- **Android** (Chrome) : menu ⋮ → *Installer l'application*
- **iPhone** (Safari) : Partager → *Sur l'écran d'accueil*

## Où customiser

| Je veux… | Fichier |
|---|---|
| Changer les couleurs, la police, l'espacement | `src/styles.css` (variables en haut du fichier) |
| Ajouter une syntaxe (ex. `%%commentaires%%`) | `src/lib/wikilinks.ts` → `preprocess` |
| Ajouter un plugin Markdown (maths KaTeX, Mermaid…) | `src/components/Markdown.tsx` (listes `remarkPlugins` / `rehypePlugins`) |
| Changer comment `[[x]]` trouve sa note | `src/lib/vault.ts` → `resolveNote` |
| Couleurs/forces du graphe | `src/pages/GraphPage.tsx` |
| Ce qui est synchronisé (extensions, taille max des images) | `src/lib/paths.ts`, `src/lib/sync.ts` |
| Une nouvelle page | `src/pages/` + une `<Route>` dans `src/main.tsx` |

## Architecture

```
src/lib/github.ts     API GitHub (fetch nu)
src/lib/sync.ts       Sync incrémentale (compare les SHA des fichiers)
src/lib/store.ts      Stockage IndexedDB
src/lib/vault.ts      Index en mémoire : résolution des liens, backlinks, graphe, arbre
src/lib/wikilinks.ts  Syntaxe Obsidian → Markdown standard (avant le rendu)
src/lib/callouts.ts   Plugin remark pour les callouts
src/lib/search.ts     Index MiniSearch
src/state.tsx         État global (vaults, sync, préférences)
src/components/       Markdown, arborescence, layout
src/pages/            Accueil, note, graphe, recherche, réglages
```

## Limites connues

- Lecture seule : pas d'édition ni de commit depuis l'app.
- Pas encore de maths (`$x$`), de Mermaid, de Dataview ni de Canvas.
- Un repo de plus de ~100 000 fichiers voit son arbre tronqué par l'API GitHub.
