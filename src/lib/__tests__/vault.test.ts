import { describe, expect, it } from 'vitest';
import { Vault } from '../vault';
import { displayName, extractLinks, extractTags, preprocess } from '../wikilinks';
import { parseRepoInput } from '../github';
import { joinPath } from '../paths';

const n = (path: string, content: string) => ({ path, sha: path, content });

const vault = new Vault(
  [
    n('Home.md', '# Home\nSee [[Ideas]] and [[projects/Alpha|the alpha]] and [[Missing note]].\n```\n[[NotALink]]\n```\nAlso [md link](projects/Beta.md) #inbox'),
    n('Ideas.md', '---\ntitle: Big ideas\naliases: [Brainstorm]\ntags: [thinking]\n---\nBack to [[Home#Top]]. ![[diagram.png]]'),
    n('projects/Alpha.md', 'Alpha links [[Beta]] and [[Brainstorm]] `[[code]]`'),
    n('projects/Beta.md', 'Beta.'),
    n('archive/Beta.md', 'Old beta, deeper? no, same depth.'),
    n('deep/nested/Ideas.md', 'Shadowed ideas'),
  ],
  ['assets/diagram.png', 'projects/img.jpg'],
);

describe('resolveNote', () => {
  it('resolves by basename, preferring the shallowest path', () => {
    expect(vault.resolveNote('Ideas')).toBe('Ideas.md');
    expect(vault.resolveNote('ideas')).toBe('Ideas.md');
  });
  it('resolves relative to the current folder first', () => {
    expect(vault.resolveNote('Beta', 'projects/Alpha.md')).toBe('projects/Beta.md');
  });
  it('resolves path suffixes and full paths', () => {
    expect(vault.resolveNote('nested/Ideas')).toBe('deep/nested/Ideas.md');
    expect(vault.resolveNote('archive/Beta.md')).toBe('archive/Beta.md');
  });
  it('resolves aliases and strips headings', () => {
    expect(vault.resolveNote('Brainstorm')).toBe('Ideas.md');
    expect(vault.resolveNote('Home#Top')).toBe('Home.md');
    expect(vault.resolveNote('#Top', 'Ideas.md')).toBe('Ideas.md');
  });
  it('returns null for unknown notes', () => {
    expect(vault.resolveNote('Nope')).toBeNull();
  });
});

describe('links and backlinks', () => {
  it('ignores links inside code', () => {
    const home = vault.notes.get('Home.md')!;
    expect(home.outgoing.sort()).toEqual(['Ideas.md', 'projects/Alpha.md', 'projects/Beta.md']);
    expect(home.unresolved).toEqual(['Missing note']);
  });
  it('builds backlinks', () => {
    expect(vault.backlinksOf('Ideas.md').map((x) => x.path).sort()).toEqual(['Home.md', 'projects/Alpha.md']);
    expect(vault.backlinksOf('Home.md').map((x) => x.path)).toEqual(['Ideas.md']);
  });
  it('reads frontmatter', () => {
    const ideas = vault.notes.get('Ideas.md')!;
    expect(ideas.title).toBe('Big ideas');
    expect(ideas.tags).toContain('thinking');
    expect(ideas.body.startsWith('Back')).toBe(true);
  });
  it('resolves assets by name', () => {
    expect(vault.resolveAsset('diagram.png', 'Ideas.md')).toBe('assets/diagram.png');
    expect(vault.resolveAsset('img.jpg', 'projects/Alpha.md')).toBe('projects/img.jpg');
  });
  it('builds a local graph', () => {
    const g = vault.graph({ center: 'projects/Beta.md', depth: 1 });
    expect(g.nodes.map((x) => x.id).sort()).toEqual(['Home.md', 'projects/Alpha.md', 'projects/Beta.md']);
  });
});

describe('preprocess', () => {
  it('turns wikilinks into wl: links', () => {
    expect(preprocess('a [[My Note|alias]] b')).toBe('a [alias](wl:My%20Note) b');
    expect(preprocess('[[Note#Sec]]')).toBe('[Note > Sec](wl:Note%23Sec)');
    expect(preprocess('![[pic.png|200]]')).toBe('![200](wl:pic.png)');
  });
  it('handles escaped pipes in tables', () => {
    expect(preprocess('| [[N\\|x]] |')).toBe('| [x](wl:N) |');
  });
  it('leaves code alone', () => {
    const src = '```\n[[x]] ==y== #z\n```\n`[[x]]`';
    expect(preprocess(src)).toBe(src);
  });
  it('converts highlights and tags but not headings or urls', () => {
    expect(preprocess('==hi== #tag/sub')).toBe('<mark>hi</mark> [#tag/sub](tag:tag%2Fsub)');
    expect(preprocess('# Title\n## Sub')).toBe('# Title\n## Sub');
    expect(preprocess('[a](http://x.com/#frag) #123')).toBe('[a](http://x.com/#frag) #123');
  });
  it('extracts tags and links', () => {
    expect(extractTags('x #a #b/c `#no`')).toEqual(['a', 'b/c']);
    expect(extractLinks('[x](./a%20b.md) [y](https://e.com) [[c]]').map((l) => l.target).sort()).toEqual(['./a b.md', 'c']);
  });
  it('names links', () => {
    expect(displayName('folder/Note.md#^block')).toBe('folder/Note > block');
  });
});

describe('helpers', () => {
  it('parses repo inputs', () => {
    expect(parseRepoInput('foo/bar')).toEqual({ owner: 'foo', repo: 'bar', branch: undefined, subdir: undefined });
    expect(parseRepoInput('https://github.com/foo/bar.git')).toMatchObject({ owner: 'foo', repo: 'bar' });
    expect(parseRepoInput('github.com/foo/bar/tree/dev/notes/x')).toMatchObject({ branch: 'dev', subdir: 'notes/x' });
    expect(parseRepoInput('nope')).toBeNull();
  });
  it('joins paths', () => {
    expect(joinPath('a/b', '../c')).toBe('a/c');
    expect(joinPath('a/b', '/c')).toBe('c');
  });
});
