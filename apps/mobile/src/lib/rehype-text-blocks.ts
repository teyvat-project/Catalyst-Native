// StatusText は本文を Text の入れ子で描画する。箇条書き・番号付きリスト・引用などを、Text のままで読める形に整える。
// RehypeFallbackTags のあとに使う (描画できないタグが span に、画像が alt の文字になっている前提)。
//
// - 箇条書きの項目の先頭に「・」、番号付きリストの項目の先頭に「1. 」のような番号を入れる。入れ子は全角スペースで字下げする
// - Text で描画する要素 (li・div など) の中では、ブロック (段落・リスト・項目など) の前後で改行し、
//   ブロックの前後の空白は落とす (残すと上下に空行が出る)
// - View で描画するルートと引用の直下では、続くインラインの要素や文字を 1 つの p にまとめる。
//   強調などの飾りは色や大きさを親の Text から受け継ぐので、親の Text が要る
// - 中身の無い段落やリストは落とす

import type { HastNode } from "./rehype-fallback-tags";

// 自分で本文の色や大きさを付ける要素。ルートや引用の直下に置ける
const BLOCK_TAGS = new Set(["p", "div", "ul", "ol", "blockquote", "hr", "pre", "h1", "h2", "h3", "h4", "h5", "h6"]);
// Text の中で、前後で改行する要素
const LINE_TAGS = new Set([...BLOCK_TAGS, "li"]);
// 中の空白や改行に意味があるので、整えない。中のメンションや URL もリンクにしない (rehype-entity-links)
export const PRESERVED_TAGS: ReadonlySet<string> = new Set(["pre", "code"]);
// 項目の最初にあるとき、記号と同じ行に続けるもの
const HEAD_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6"]);

const isElement = (node: HastNode | undefined, tags: ReadonlySet<string>) =>
  node?.type === "element" && !!node.tagName && tags.has(node.tagName);

// HTML の空白だけ。全角スペースは本文の一部として残す
const isBlank = (node: HastNode) => node.type === "text" && /^[ \t\n\r\f]*$/.test(node.value ?? "");

// 改行 (<br>) だけの要素は中身が無いものとみなす。端の <br> は trimEdges で落ちるので、残すと記号だけの行などになる
const hasContent = (node: HastNode): boolean =>
  node.type === "text" ? !isBlank(node) : node.tagName === "hr" || (node.children ?? []).some(hasContent);

const isEdgeBlank = (node: HastNode) => isBlank(node) || node.tagName === "br";

// 先頭と末尾の空白だけの文字と改行 (<br>) を落とし、両端の文字の前後の空白も落とす
const trimEdges = (children: HastNode[]) => {
  const nodes = [...children];
  while (nodes.length > 0 && isEdgeBlank(nodes[0])) nodes.shift();
  while (nodes.length > 0 && isEdgeBlank(nodes[nodes.length - 1])) nodes.pop();
  if (nodes[0]?.type === "text") nodes[0] = { ...nodes[0], value: nodes[0].value?.replace(/^[ \t\n\r\f]+/, "") };
  const last = nodes.length - 1;
  if (nodes[last]?.type === "text") nodes[last] = { ...nodes[last], value: nodes[last].value?.replace(/[ \t\n\r\f]+$/, "") };
  return nodes;
};

// 子を、インラインの連続 (配列) とブロック (要素) の並びに分ける。中身の無いものは落とす
const segment = (children: HastNode[], blocks: ReadonlySet<string>) => {
  const segments: (HastNode | HastNode[])[] = [];
  let inline: HastNode[] = [];
  const flush = () => {
    const run = trimEdges(inline);
    if (run.some(hasContent)) segments.push(run);
    inline = [];
  };
  for (const child of children) {
    if (!isElement(child, blocks)) {
      inline.push(child);
      continue;
    }
    flush();
    if (hasContent(child)) segments.push(child);
  }
  flush();
  return segments;
};

const toInteger = (value: unknown) => {
  const n = Number.parseInt(String(value ?? ""), 10);
  return Number.isNaN(n) ? undefined : n;
};

// HTML と同じく、start と li の value を見る。整数として読めない値は無いものとする。
// reversed はサニタイズで落ちるので見ない
const formatList = (list: HastNode, depth: number) => {
  // 番号は中身の無い項目も数えてから振り、そのあとで中身の無い項目 (画像だけの項目など) を落とす
  let n = toInteger(list.properties?.start) ?? 1;
  for (const item of list.children ?? []) {
    if (item.tagName !== "li") continue;
    n = toInteger(item.properties?.value) ?? n;
    // 番号のあとの空白は、項目がブロックで始まって前後の空白を落とされても残るよう、改行しない空白にする
    const marker = "　".repeat(depth) + (list.tagName === "ol" ? `${n++}.\u00A0` : "・");
    if (!hasContent(item)) {
      item.children = [];
      continue;
    }
    // 最初の段落や見出しは、記号と同じ行に続ける
    const [first, ...rest] = trimEdges(item.children ?? []);
    const head = isElement(first, HEAD_TAGS) ? trimEdges(first.children ?? []) : [first];
    item.children = [{ type: "text", value: marker }, ...head, ...rest];
  }
  list.children = list.children?.filter((child) => child.tagName !== "li" || (child.children ?? []).length > 0);
};

// <br> は改行として描画する。マークダウンの改行は <br> のあとに "\n" も入るので、その "\n" は落とす。
// 行末に書いた <br> のあとのマークダウンの改行 ([<br>, <br>, "\n"]) は 1 つにまとめる。続けて書いた <br> は空行として残す。
// raw HTML で <br> の前に書いた改行も落とす (Text は空白をまとめないので、二重の改行になる)
const normalizeBreaks = (children: HastNode[]) =>
  children.flatMap((child, i): HastNode[] => {
    const prev = children[i - 1];
    const next = children[i + 1];
    if (child.tagName === "br") {
      const isMarkdownBreakNext = next?.tagName === "br" && children[i + 2]?.value?.startsWith("\n");
      return isMarkdownBreakNext ? [] : [child];
    }
    if (child.type !== "text") return [child];
    let value = child.value ?? "";
    if (prev?.tagName === "br") value = value.replace(/^\n/, "");
    if (next?.tagName === "br") value = value.replace(/[ \t\n\r\f]+$/, "");
    return value ? [{ ...child, value }] : [];
  });

// コードブロックの末尾の改行は、Text では空行になるので落とす
const trimCodeBlockEnd = (pre: HastNode) => {
  const code = pre.children?.find((child) => child.tagName === "code") ?? pre;
  const last = code.children?.[code.children.length - 1];
  if (last?.type === "text") last.value = last.value?.replace(/\n$/, "");
};

// Text の中: ブロック (段落・リスト・項目など) の前後で改行する
const arrangeLines = (node: HastNode) => {
  const children = normalizeBreaks(node.children ?? []);
  node.children = isElement(node, LINE_TAGS) ? trimEdges(children) : children;
  if (!node.children.some((child) => isElement(child, LINE_TAGS))) return;
  node.children = segment(node.children, LINE_TAGS).flatMap((s, i) => [
    ...(i > 0 ? [{ type: "text", value: "\n" }] : []),
    ...(Array.isArray(s) ? s : [s]),
  ]);
};

const visit = (node: HastNode, depth: number, preserved: boolean) => {
  if (node.tagName === "pre") trimCodeBlockEnd(node);
  const keep = preserved || isElement(node, PRESERVED_TAGS);

  const isList = node.tagName === "ul" || node.tagName === "ol";
  if (isList) formatList(node, depth);
  node.children?.forEach((child) => visit(child, isList ? depth + 1 : depth, keep));

  if (node.type === "root" || node.tagName === "blockquote") {
    // View の直下: インラインの連続を p で包む。コードの中の引用でも、View に裸の文字を置くと落ちるので包む。
    // リストの外に書いた <li> も、包んだ p の中で行に分ける
    node.children = segment(normalizeBreaks(node.children ?? []), BLOCK_TAGS).map((s) => {
      if (!Array.isArray(s)) return s;
      const p: HastNode = { type: "element", tagName: "p", properties: {}, children: s };
      if (!keep) arrangeLines(p);
      return p;
    });
    return;
  }
  if (!keep && node.type === "element") arrangeLines(node);
};

export default function RehypeTextBlocks() {
  return (tree: HastNode) => visit(tree, 0, false);
}
