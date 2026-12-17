// メンション・ハッシュタグ・URL を、マークダウンを読んだあとでリンクにする。
//
// 読む前の本文では、各エンティティを私用領域の文字で囲んだプレースホルダーに置き換えておく。
// マークダウンの記号を含まないので、`@_hoge_` や URL の `__init__` が強調として読まれない。
// 読んだあとで、文字のプレースホルダーはリンクに、コードやリンクの中と属性 (リンク先など) の中では元の文字に戻す。
// プレースホルダーには描画ごとのランダムな文字を入れ、本文に書かれた似た文字列と取り違えないようにする。

import type { HastNode } from "./rehype-fallback-tags";
import { PRESERVED_TAGS } from "./rehype-text-blocks";

type EntityLink = { text: string; href: string };

const OPEN = "";
const CLOSE = "";

// サニタイズのあとで戻すので、戻したリンク先のスキームはここで確かめる
const SAFE_SCHEMES = new Set(["http", "https", "mailto"]);
const isSafeUrl = (url: string) => {
  const scheme = /^([^:/?#]+):/.exec(url.trim())?.[1];
  return scheme === undefined || SAFE_SCHEMES.has(scheme.toLowerCase());
};

// コードと、リンク (href のある a) の中はリンクにしない
const isPlain = (node: HastNode) =>
  PRESERVED_TAGS.has(node.tagName ?? "") || (node.tagName === "a" && node.properties?.href != null);

export const createEntityLinks = () => {
  const id = Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");
  const links: EntityLink[] = [];
  // リンク先に入ったプレースホルダーは、マークダウンの処理でパーセントエンコードされる
  const pattern = new RegExp(
    `(?:${OPEN}|${encodeURIComponent(OPEN)})${id}(\\d+)(?:${CLOSE}|${encodeURIComponent(CLOSE)})`,
    "gi",
  );

  const restore = (value: string) => value.replace(pattern, (_, i: string) => links[Number(i)]?.text ?? "");

  // 文字を、プレースホルダーのところでリンクに分ける。split の結果は文字と番号が交互に並ぶ
  const linkify = (value: string): HastNode[] =>
    value.split(pattern).flatMap((part, i): HastNode[] => {
      if (i % 2 === 0) return part ? [{ type: "text", value: part }] : [];
      const link = links[Number(part)];
      return link
        ? [{ type: "element", tagName: "a", properties: { href: link.href }, children: [{ type: "text", value: link.text }] }]
        : [];
    });

  const visit = (node: HastNode, plain: boolean) => {
    for (const [key, value] of Object.entries(node.properties ?? {})) {
      if (typeof value !== "string") continue;
      const restored = restore(value);
      if (restored !== value && (key === "href" || key === "src") && !isSafeUrl(restored)) {
        delete node.properties![key];
      } else {
        node.properties![key] = restored;
      }
    }
    const inPlain = plain || isPlain(node);
    node.children = node.children?.flatMap((child) => {
      if (child.type !== "text") {
        visit(child, inPlain);
        return [child];
      }
      const value = child.value ?? "";
      return inPlain ? [{ ...child, value: restore(value) }] : linkify(value);
    });
  };

  return {
    /** 本文に入れるプレースホルダーを返す */
    add: (text: string, href: string) => `${OPEN}${id}${links.push({ text, href }) - 1}${CLOSE}`,
    plugin: () => (tree: HastNode) => visit(tree, false),
  };
};
