import type { Blockquote, Paragraph, Root, Text } from 'mdast';
import { visit } from 'unist-util-visit';

// Obsidian callouts:
//   > [!note] Optional title
//   > body
// "[!tip]-" = folded by default, "[!tip]+" = foldable, open.

const CALLOUT = /^\[!([\w-]+)\]([+-]?)[ \t]*([^\n]*)\n?/;

export function remarkCallouts() {
  return (tree: Root) => {
    visit(tree, 'blockquote', (node: Blockquote) => {
      const first = node.children[0];
      if (!first || first.type !== 'paragraph') return;
      const head = first.children[0];
      if (!head || head.type !== 'text') return;
      const m = head.value.match(CALLOUT);
      if (!m) return;

      const type = m[1].toLowerCase();
      const fold = m[2];
      const title = m[3].trim() || type.charAt(0).toUpperCase() + type.slice(1);

      head.value = head.value.slice(m[0].length);
      if (!head.value) first.children.shift();
      // A soft line break right after the title line ends up as a leading newline.
      if (first.children[0]?.type === 'text') (first.children[0] as Text).value = (first.children[0] as Text).value.replace(/^\n/, '');
      if (!first.children.length) node.children.shift();

      const titleNode: Paragraph = {
        type: 'paragraph',
        data: { hName: fold ? 'summary' : 'div', hProperties: { className: ['callout-title'] } },
        children: [{ type: 'text', value: title }],
      };
      node.children.unshift(titleNode);
      node.data = {
        hName: fold ? 'details' : 'div',
        hProperties: {
          className: ['callout'],
          dataCallout: type,
          ...(fold === '+' ? { open: true } : {}),
        },
      };
    });
  };
}
