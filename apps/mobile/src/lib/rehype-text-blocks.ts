// StatusText は本文を Text の入れ子で描画する。箇条書き・番号付きリスト・引用を、Text のままで読める形に整える。
//
// - 箇条書きの項目の先頭に「・」、番号付きリストの項目の先頭に「1. 」のような番号を入れる (ol の start も見る)
// - ul / ol / li / blockquote の先頭と末尾の改行 ("\n") を落とす。remark-rehype が入れるもので、残すと上下に空行が出る。
//   項目のあいだの改行は、項目を行に分けるために残す
// - ルート直下のインライン要素 (<b> だけの行が raw HTML のブロックになったときなど) を p で包む。
//   強調などの飾りは色や大きさを親の Text から受け継ぐので、親の Text が要る

type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

const BLOCK_TAGS = new Set(["p", "div", "ul", "ol", "blockquote", "hr", "pre", "h1", "h2", "h3", "h4", "h5", "h6"]);
const TRIMMED_TAGS = new Set(["ul", "ol", "li", "blockquote"]);

const isBlank = (node: HastNode) => node.type === "text" && !node.value?.trim();

const trimBlankEdges = (children: HastNode[]) => {
  let start = 0;
  let end = children.length;
  while (start < end && isBlank(children[start])) start++;
  while (end > start && isBlank(children[end - 1])) end--;
  return children.slice(start, end);
};

const addListMarkers = (list: HastNode) => {
  let n = list.tagName === "ol" ? Number(list.properties?.start ?? 1) : 0;
  for (const item of list.children ?? []) {
    if (item.type !== "element" || item.tagName !== "li") continue;
    const marker = list.tagName === "ol" ? `${n++}. ` : "・";
    item.children = [{ type: "text", value: marker }, ...(item.children ?? [])];
  }
};

const visit = (node: HastNode) => {
  node.children?.forEach(visit);
  if (node.type !== "element" || !node.tagName) return;

  if (TRIMMED_TAGS.has(node.tagName)) node.children = trimBlankEdges(node.children ?? []);
  if (node.tagName === "ul" || node.tagName === "ol") addListMarkers(node);
};

const wrapRootInlines = (root: HastNode) => {
  const next: HastNode[] = [];
  let inline: HastNode[] = [];
  const flush = () => {
    if (inline.some((node) => !isBlank(node))) {
      next.push({ type: "element", tagName: "p", properties: {}, children: trimBlankEdges(inline) });
    }
    inline = [];
  };

  for (const child of root.children ?? []) {
    if (child.type === "element" && child.tagName && BLOCK_TAGS.has(child.tagName)) {
      flush();
      next.push(child);
    } else {
      inline.push(child);
    }
  }
  flush();
  root.children = next;
};

export default function RehypeTextBlocks() {
  return (tree: HastNode) => {
    visit(tree);
    wrapRootInlines(tree);
  };
}
