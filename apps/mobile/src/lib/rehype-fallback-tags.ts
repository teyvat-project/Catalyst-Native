// rehype-react は components に無いタグを、そのままの名前でネイティブのコンポーネントとして描画しようとし、
// 「View config getter callback for component `em`」のように画面ごと落ちる。
// マークダウン (箇条書き・表・脚注など) やサニタイズで残る HTML (<img>、<sup> など) のうち、
// 描画できないタグを span に置き換えて、中身をテキストとして描画させる。
//
// 使い方: .use(RehypeFallbackTags, Object.keys(components))。components に span が要る

type HastNode = { type: string; tagName?: string; children?: HastNode[] };

const rename = (node: HastNode, tags: ReadonlySet<string>) => {
  if (node.type === "element" && node.tagName && !tags.has(node.tagName)) {
    node.tagName = "span";
  }
  node.children?.forEach((child) => rename(child, tags));
};

export default function RehypeFallbackTags(renderedTags: readonly string[]) {
  const tags = new Set(renderedTags);
  return (tree: HastNode) => rename(tree, tags);
}
