// rehype-react は components に無いタグを、そのままの名前でネイティブのコンポーネントとして描画しようとし、
// 「View config getter callback for component `em`」のように画面ごと落ちる。
// マークダウン (表・脚注など) やサニタイズで残る HTML (<sup> など) のうち、
// 描画できないタグを span (表の行などは div) に置き換えて、中身をテキストとして描画させる。
// 画像は中身が無いので、代わりに alt を文字で出す。
//
// 使い方: .use(RehypeFallbackTags, Object.keys(components))。components に span が要る

export type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

// 行に分けて描画したいタグ。components に div があれば div に、無ければ span にする
const BLOCK_LIKE_TAGS = new Set([
  "table", "thead", "tbody", "tfoot", "tr", "caption", "dl", "dt", "dd", "details", "summary",
  "figure", "figcaption", "section", "article", "aside", "header", "footer", "nav", "main", "address",
]);

const rename = (node: HastNode, tags: ReadonlySet<string>): HastNode => {
  if (node.type === "element" && node.tagName === "img" && !tags.has("img")) {
    const alt = node.properties?.alt;
    return { type: "text", value: typeof alt === "string" ? alt : "" };
  }
  if (node.type === "element" && node.tagName && !tags.has(node.tagName)) {
    node.tagName = BLOCK_LIKE_TAGS.has(node.tagName) && tags.has("div") ? "div" : "span";
  }
  if (node.children) node.children = node.children.map((child) => rename(child, tags));
  return node;
};

export default function RehypeFallbackTags(renderedTags: readonly string[]) {
  const tags = new Set(renderedTags);
  return (tree: HastNode) => rename(tree, tags);
}
