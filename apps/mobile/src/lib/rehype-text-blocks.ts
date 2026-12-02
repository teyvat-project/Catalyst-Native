// StatusText は本文を Text の入れ子で描画する。箇条書き・番号付きリスト・引用を、Text のままで読める形に整える。
// RehypeFallbackTags のあとに使う (描画できないタグが span に、画像が alt の文字になっている前提)。
//
// - 箇条書きの項目の先頭に「・」、番号付きリストの項目の先頭に「1. 」のような番号を入れる。入れ子は全角スペースで字下げする
// - 項目のあいだに改行を入れ、ul / ol / li / blockquote の先頭と末尾の改行は落とす (残すと上下に空行が出る)
// - ルートと引用の直下で続くインラインの要素や文字を、1 つの p にまとめる。強調などの飾りは色や大きさを
//   親の Text から受け継ぐので、親の Text が要る。引用は View で描画するので、引用の直下も同じく包む

import type { HastNode } from "./rehype-fallback-tags";

const BLOCK_TAGS = new Set(["p", "div", "ul", "ol", "blockquote", "hr", "pre", "h1", "h2", "h3", "h4", "h5", "h6"]);

// HTML の空白だけ。全角スペースは本文の一部として残す
const isBlank = (node: HastNode) => node.type === "text" && /^[ \t\n\r\f]*$/.test(node.value ?? "");

const isBlock = (node: HastNode) => node.type === "element" && !!node.tagName && BLOCK_TAGS.has(node.tagName);

// 先頭と末尾の空白だけの文字を落とし、両端の文字の前後の空白も落とす
const trimEdges = (children: HastNode[]) => {
  const nodes = [...children];
  while (nodes.length > 0 && isBlank(nodes[0])) nodes.shift();
  while (nodes.length > 0 && isBlank(nodes[nodes.length - 1])) nodes.pop();
  if (nodes[0]?.type === "text") nodes[0] = { ...nodes[0], value: nodes[0].value?.replace(/^[ \t\n\r\f]+/, "") };
  const last = nodes.length - 1;
  if (nodes[last]?.type === "text") nodes[last] = { ...nodes[last], value: nodes[last].value?.replace(/[ \t\n\r\f]+$/, "") };
  return nodes;
};

// HTML と同じく、整数として読めない start は 1 とみなす
const listStart = (list: HastNode) => {
  const start = Number.parseInt(String(list.properties?.start ?? ""), 10);
  return Number.isNaN(start) ? 1 : start;
};

const formatList = (list: HastNode, depth: number) => {
  const indent = "　".repeat(depth);
  let n = listStart(list);
  const items = (list.children ?? []).filter((child) => child.type === "element" && child.tagName === "li");
  for (const item of items) {
    const marker = list.tagName === "ol" ? `${n++}. ` : "・";
    item.children = [{ type: "text", value: indent + marker }, ...trimEdges(item.children ?? [])];
  }
  list.children = items.flatMap((item, i) => (i === 0 ? [item] : [{ type: "text", value: "\n" }, item]));
};

const wrapInlines = (parent: HastNode) => {
  const next: HastNode[] = [];
  let inline: HastNode[] = [];
  const flush = () => {
    const children = trimEdges(inline);
    if (children.some((node) => !isBlank(node))) next.push({ type: "element", tagName: "p", properties: {}, children });
    inline = [];
  };

  for (const child of parent.children ?? []) {
    if (isBlock(child)) {
      flush();
      next.push(child);
    } else {
      inline.push(child);
    }
  }
  flush();
  parent.children = next;
};

const visit = (node: HastNode, depth: number) => {
  const isList = node.type === "element" && (node.tagName === "ul" || node.tagName === "ol");
  node.children?.forEach((child) => visit(child, isList ? depth + 1 : depth));
  if (isList) formatList(node, depth);
  if (node.type === "element" && node.tagName === "blockquote") wrapInlines(node);
};

export default function RehypeTextBlocks() {
  return (tree: HastNode) => {
    visit(tree, 0);
    wrapInlines(tree);
  };
}
