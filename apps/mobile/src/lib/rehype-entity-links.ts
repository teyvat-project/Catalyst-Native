// メンション・ハッシュタグ・URL を、マークダウンを読んだあとでリンクにする。
//
// 読む前の本文では、各エンティティを私用領域の文字で囲んだ番号 (プレースホルダー) に置き換えておく。
// マークダウンの記号を含まないので、`@_hoge_` や URL の `__init__` が強調として読まれない。
// 読んだあとで、文字のプレースホルダーはリンクに、コードやリンクの中と属性 (リンク先など) の中では元の文字に戻す。

import type { HastNode } from "./rehype-fallback-tags";

export type EntityLink = { text: string; href: string };

const PLACEHOLDER = /(\d+)/g;

export const entityPlaceholder = (index: number) => `${index}`;

// コードやリンクの中はリンクにしない
const PLAIN_TAGS = new Set(["code", "pre", "a"]);

const restore = (value: string, links: readonly EntityLink[]) =>
  value.replace(PLACEHOLDER, (_, i: string) => links[Number(i)]?.text ?? "");

const linkify = (value: string, links: readonly EntityLink[]): HastNode[] => {
  const nodes: HastNode[] = [];
  let cursor = 0;
  for (const match of value.matchAll(PLACEHOLDER)) {
    const link = links[Number(match[1])];
    if (match.index > cursor) nodes.push({ type: "text", value: value.slice(cursor, match.index) });
    if (link) {
      nodes.push({
        type: "element",
        tagName: "a",
        properties: { href: link.href },
        children: [{ type: "text", value: link.text }],
      });
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < value.length) nodes.push({ type: "text", value: value.slice(cursor) });
  return nodes;
};

const visit = (node: HastNode, links: readonly EntityLink[], plain: boolean) => {
  for (const [key, value] of Object.entries(node.properties ?? {})) {
    if (typeof value === "string") node.properties![key] = restore(value, links);
  }
  const inPlain = plain || (node.type === "element" && !!node.tagName && PLAIN_TAGS.has(node.tagName));
  node.children = node.children?.flatMap((child) => {
    if (child.type !== "text") {
      visit(child, links, inPlain);
      return [child];
    }
    const value = child.value ?? "";
    return inPlain ? [{ ...child, value: restore(value, links) }] : linkify(value, links);
  });
};

export default function RehypeEntityLinks(links: readonly EntityLink[]) {
  return (tree: HastNode) => visit(tree, links, false);
}
