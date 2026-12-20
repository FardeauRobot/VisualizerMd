// End-to-end check of VisualizerMd against a mocked GitHub (no network needed).
// Usage: npm run build && npm run preview (other terminal), then: npm run e2e
const { chromium, devices } = require('playwright');
const fs = require('fs');
const OUT = process.argv[2] || 'e2e/shots';
fs.mkdirSync(OUT, { recursive: true });
const PNG = fs.readFileSync(process.argv[3] || 'public/icon-192.png');
const BASE = process.env.BASE_URL || 'http://localhost:4173/';

const files = {
  'Accueil.md': `---
aliases: [Home]
tags: [index]
---
# Bienvenue

Mon vault de test. Voir [[Jazz/Modal jazz|le jazz modal]], [[Cuisine]] et [[Note inexistante]].

> [!tip] Astuce
> Les callouts marchent, avec du **gras** et un [[Cuisine#Recettes|lien vers une section]].

Un ==surlignage==, un tag #musique et une tâche :
- [x] faite
- [ ] à faire

| Col A | Col B |
|---|---|
| [[Cuisine\\|alias dans tableau]] | 42 |

\`\`\`cpp
int main() { return 0; } // [[pas un lien]]
\`\`\`

![[logo.png|120]]
`,
  'Cuisine.md': `# Cuisine

Voir aussi [[Accueil]].

## Recettes

Risotto, ramen. Inspiré par [[Modal jazz]] (si, si).

![[Jazz/Modal jazz#Kind of Blue]]
`,
  'Jazz/Modal jazz.md': `---
tags: [musique, jazz]
---
Le jazz modal improvise sur des modes plutôt que des grilles. #musique/jazz

## Kind of Blue

Miles Davis, 1959. So What en dorien.

Lien relatif markdown : [retour](../Accueil.md).
`,
  'Jazz/Été à Paris.md': `Une note avec accents et espaces. [[Accueil]]`,
  'logo.png': PNG,
  '.obsidian/app.json': '{}',
};
const sha = (p) => 'sha-' + Buffer.from(p).toString('hex').slice(0, 30);

async function mockGitHub(ctx, log) {
  await ctx.route('https://api.github.com/**', (route) => {
    const u = new URL(route.request().url());
    log.push('API ' + u.pathname);
    if (u.pathname === '/repos/test/vault') return route.fulfill({ json: { default_branch: 'main' } });
    if (u.pathname === '/repos/test/vault/branches/main') return route.fulfill({ json: { commit: { sha: 'c1' } } });
    if (u.pathname === '/repos/test/vault/git/trees/c1')
      return route.fulfill({
        json: {
          truncated: false,
          tree: [
            { path: 'Jazz', type: 'tree', mode: '040000', sha: 't1' },
            ...Object.entries(files).map(([p, c]) => ({ path: p, type: 'blob', mode: '100644', sha: sha(p), size: Buffer.byteLength(c) })),
          ],
        },
      });
    return route.fulfill({ status: 404, json: {} });
  });
  await ctx.route('https://raw.githubusercontent.com/**', (route) => {
    const u = new URL(route.request().url());
    const p = u.pathname.split('/').slice(4).map(decodeURIComponent).join('/');
    log.push('RAW ' + p);
    if (!(p in files)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ body: Buffer.from(files[p]) });
  });
}

const checks = [];
const ok = (name, cond) => { checks.push([name, !!cond]); console.log((cond ? 'PASS ' : 'FAIL ') + name); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const log = [];
  const errors = [];
  await mockGitHub(ctx, log);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(BASE);
  await page.waitForURL(/#\/settings/);
  ok('redirects to settings with no vault', true);
  await page.screenshot({ path: OUT + '/01-settings.png' });

  await page.getByPlaceholder('owner/repo ou https://github.com/owner/repo').fill('https://github.com/test/vault');
  await page.locator('.vault-form button[type=submit]').click();
  await page.waitForURL((u) => !u.hash.includes('settings'));
  await page.waitForSelector('.markdown h1');
  ok('home note rendered (Accueil.md)', (await page.locator('.markdown h1').first().textContent()) === 'Bienvenue');
  ok('.obsidian skipped', !log.some((l) => l.includes('.obsidian')));
  ok('callout rendered', await page.locator('.callout[data-callout="tip"]').count());
  ok('highlight rendered', await page.locator('.markdown mark').count());
  ok('unresolved link styled', await page.locator('.unresolved', { hasText: 'Note inexistante' }).count());
  ok('wikilink inside code untouched', (await page.locator('pre code').textContent()).includes('[[pas un lien]]'));
  ok('table alias link', await page.locator('table a', { hasText: 'alias dans tableau' }).count());
  await page.waitForSelector('.markdown img[src^="blob:"]', { timeout: 5000 }).catch(() => {});
  ok('embedded image loaded from repo', await page.locator('.markdown img[src^="blob:"]').count());
  await page.waitForTimeout(300);
  await page.screenshot({ path: OUT + '/02-note.png', fullPage: true });

  // Wikilink navigation with alias + subfolder
  await page.locator('.markdown a', { hasText: 'le jazz modal' }).click();
  await page.waitForFunction(() => document.querySelector('.inline-title')?.textContent?.includes('Modal jazz'), null, { timeout: 5000 }).catch(() => {});
  ok('navigated to Jazz/Modal jazz', (await page.locator('.inline-title').textContent()).includes('Modal jazz'));
  ok('backlinks list Accueil + Cuisine', (await page.locator('.backlinks li').allTextContents()).join('|').match(/Accueil/) && (await page.locator('.backlinks li').allTextContents()).join('|').match(/Cuisine/));
  await page.screenshot({ path: OUT + '/03-backlinks.png', fullPage: true });

  // Relative md link back
  await page.locator('.markdown a', { hasText: 'retour' }).click();
  await page.waitForFunction(() => document.querySelector('.inline-title')?.textContent?.includes('Accueil'));
  ok('relative markdown link works', true);

  // Heading link
  await page.locator('.callout a', { hasText: 'lien vers une section' }).click();
  await page.waitForFunction(() => location.hash.includes('Cuisine'));
  ok('heading link opens Cuisine', true);
  ok('section transclusion shows Kind of Blue', (await page.locator('.embed').textContent()).includes('Miles Davis'));

  // Drawer + file tree, accent filename
  await page.locator('.topbar .icon-btn').first().click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: OUT + '/04-drawer.png' });
  const jazz = page.locator('.tree-item.folder', { hasText: 'Jazz' });
  if (!(await page.locator('.tree-item.file', { hasText: 'Été à Paris' }).isVisible())) await jazz.click();
  await page.locator('.tree-item.file', { hasText: 'Été à Paris' }).click();
  await page.waitForFunction(() => document.querySelector('.inline-title')?.textContent?.includes('Été'));
  ok('accented filename with spaces opens', true);
  ok('drawer closes after navigation', !(await page.locator('.app.drawer-open').count()));

  // Search
  await page.goto(BASE + '#/search?q=dorien');
  await page.waitForSelector('.results li');
  ok('search finds "dorien" in Modal jazz', (await page.locator('.result-title').first().textContent()).includes('Modal jazz'));
  await page.goto(BASE + '#/search?q=' + encodeURIComponent('#musique'));
  await page.waitForSelector('.results li');
  ok('tag search #musique (2 notes)', (await page.locator('.results li').count()) >= 2);
  await page.fill('.search-input', 'risoto');
  await page.waitForTimeout(500);
  ok('fuzzy search "risoto" finds Cuisine', (await page.locator('.result-title').allTextContents()).some((t) => t.includes('Cuisine')));
  await page.screenshot({ path: OUT + '/05-search.png' });

  // Graph
  await page.goto(BASE + '#/graph');
  await page.waitForSelector('.graph-box canvas', { timeout: 10000 });
  await page.waitForTimeout(2500);
  ok('graph canvas present', true);
  await page.screenshot({ path: OUT + '/06-graph.png' });

  // Offline: reload with network cut, notes come from IndexedDB, app shell from SW
  await page.goto(BASE);
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 10000 }).catch(() => {});
  ok('service worker controls the page', await page.evaluate(() => !!navigator.serviceWorker.controller));
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('.markdown h1', { timeout: 10000 }).catch(() => {});
  ok('offline reload still shows notes', (await page.locator('.markdown h1').count()) > 0);
  await page.screenshot({ path: OUT + '/07-offline.png' });
  await ctx.setOffline(false);

  // Light theme screenshot
  await page.goto(BASE + '#/settings');
  await page.locator('.segmented button').nth(1).click();
  await page.goto(BASE + '#/note/Cuisine.md');
  await page.waitForSelector('.markdown');
  await page.waitForTimeout(300);
  await page.screenshot({ path: OUT + '/08-light.png', fullPage: true });

  console.log('\nconsole/page errors:', errors.length ? errors : 'none');
  console.log('requests:', log.length, log.filter((l) => l.startsWith('API')).join(', '));
  await browser.close();
  const failed = checks.filter((c) => !c[1]).length;
  console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
