import { catalystLinkClassName } from "@/components/design-system";
import RehypeFallbackTags from "@/lib/rehype-fallback-tags";
import RehypeTextBlocks from "@/lib/rehype-text-blocks";
import { cn } from "@/lib/utils";
import { underlineLinksAtom } from "@/models/atoms/accessibility";
import { openUrlWithBrowser } from "@/models/browser-settings";
import { extractEntities } from "@natsuneko-laboratory/react-native-twitter-text";
import { Link, type Href } from "expo-router";
import { useAtomValue } from "jotai";
import React, { Fragment, useCallback, useMemo } from "react";
import { Text, View } from "react-native";
import { jsx, jsxs } from "react/jsx-runtime";
import RehypeRaw from "rehype-raw";
import RehypeReact from "rehype-react";
import RehypeSanitize from "rehype-sanitize";
import RemarkBreaks from "remark-breaks";
import RemarkParse from "remark-parse";
import RemarkRehype from "remark-rehype";
import { unified } from "unified";
import { withUniwind } from "uniwind";

const UniLink = withUniwind(Link);

// メンション・ハッシュタグ・URL の表示文字列は、マークダウンとして解釈させない。
// そのままだと `@_hoge_` の `_hoge_` や URL の `__init__` が強調になる。バックスラッシュでのエスケープは
// raw HTML のブロック (<div> で始まる行など) の中では解釈されずに見えてしまうので、文字参照にする
const escapeMarkdown = (text: string) => text.replace(/[\\`*_~[\]<>&]/g, (c) => `&#${c.charCodeAt(0)};`);

// 段落などの中に入るインラインの要素。色や大きさは親の Text から受け継ぎ、飾りのクラスだけを付ける。
// textClassName を付け直すと、リンクの中でリンク色が本文色に戻ってしまう
const INLINE_CLASSES = {
  em: "italic",
  i: "italic",
  strong: "font-bold",
  b: "font-bold",
  del: "line-through",
  s: "line-through",
  strike: "line-through",
  // span は描画できないタグ (<u>、<sup> など) の置き換え先
  span: undefined,
  code: undefined,
  li: undefined,
};

const inlines = Object.fromEntries(
  Object.entries(INLINE_CLASSES).map(([tag, className]) => [
    tag,
    ({ children }: { children: React.ReactNode }) => <Text className={className}>{children}</Text>,
  ]),
);

// コードブロック (```) とコードスパン (`) の範囲。この中のメンションや URL はリンクにしない。
// リンクの <a> や文字参照が、コードの中ではそのまま文字として見えてしまうため
const codeRanges = (status: string) =>
  [...status.matchAll(/```[\s\S]*?(?:```|$)|`[^`\n]+`/g)].map((m) => ({ start: m.index, end: m.index + m[0].length }));

export const StatusText = React.memo(
  ({
    linkClassName = cn(catalystLinkClassName, "leading-none"),
    status,
    textClassName = "text-[15px] leading-5 text-light-text dark:text-dark-text",
  }: {
    linkClassName?: string;
    status: string;
    textClassName?: string;
  }) => {
    const underlineLinks = useAtomValue(underlineLinksAtom);
    // アクセシビリティ設定が有効な場合、色だけでなく下線でもリンクを区別できるようにする
    const resolvedLinkClassName = cn(linkClassName, underlineLinks && "underline");

    const handleLinkPress = useCallback((url: string) => {
      openUrlWithBrowser(url);
    }, []);

    const val = useMemo(() => {
      const codes = codeRanges(status);
      const entities = extractEntities(status).filter(
        ({ range }) => !codes.some((code) => range.start < code.end && code.start < range.end),
      );
      const sb: string[] = [];
      let cursor = 0;

      for (const entity of entities) {
        if (entity.range.start > cursor) {
          sb.push(status.slice(cursor, entity.range.start));
        }

        switch (entity.type) {
          case "url": {
            const url = status.slice(entity.range.start, entity.range.end);
            sb.push(`<a href="${url}">${escapeMarkdown(url)}</a>`);
            break;
          }
          case "hashtag": {
            const tag = status.slice(entity.range.start + 1, entity.range.end);
            const label = status.slice(entity.range.start, entity.range.end);
            sb.push(`<a href="/search/%23${tag}">${escapeMarkdown(label)}</a>`);
            break;
          }
          case "mention": {
            const mention = status.slice(entity.range.start + 1, entity.range.end);
            const label = status.slice(entity.range.start, entity.range.end);
            sb.push(`<a href="/user/${mention}">${escapeMarkdown(label)}</a>`);
            break;
          }
          default:
            sb.push(status.slice(entity.range.start, entity.range.end));
        }

        cursor = entity.range.end;
      }

      if (cursor < status.length) {
        sb.push(status.slice(cursor));
      }

      const html = sb.join("");

      // 段落やリストなど、ルートや引用の直下に置く要素。本文の色や大きさはここで付ける
      const Block = ({ children }: { children: React.ReactNode }) => <Text className={textClassName}>{children}</Text>;
      const components = {
        h1: Block,
        h2: Block,
        h3: Block,
        h4: Block,
        h5: Block,
        h6: Block,
        pre: Block,
        div: Block,
        // href が無い <a> や、サニタイズで javascript: などの href を外された <a> は、リンクにせずテキストで描画する
        a: ({ href, children }: { href?: string; children: React.ReactNode }) => {
          if (!href) {
            return <Text>{children}</Text>;
          }

          if (href.startsWith("/")) {
            return (
              <UniLink className={resolvedLinkClassName} href={href as Href}>
                {children}
              </UniLink>
            );
          }

          return (
            <Text className={resolvedLinkClassName} onPress={() => handleLinkPress(href)}>
              {children}
            </Text>
          );
        },
        br: () => <View />,
        p: Block,
        ul: Block,
        ol: Block,
        blockquote: ({ children }: { children: React.ReactNode }) => (
          <View className="border-l-2 border-light-border pl-2 dark:border-dark-border">
            {children}
          </View>
        ),
        hr: () => <View className="my-2 border-b border-light-divider dark:border-dark-divider" />,
        ...inlines,
      };

      const u = unified()
        .use(RemarkParse)
        .use(RemarkBreaks)
        .use(RemarkRehype, { allowDangerousHtml: true })
        .use(RehypeRaw)
        .use(RehypeSanitize)
        .use(RehypeFallbackTags, Object.keys(components))
        .use(RehypeTextBlocks)
        .use(RehypeReact, { Fragment, jsx, jsxs, components });

      return u.processSync(html).result;
    }, [status, handleLinkPress, resolvedLinkClassName, textClassName]);

    return (
      <View>
        {/* RehypeTextBlocks がルート直下をブロックの要素だけにしている */}
        {React.isValidElement(val) ? (val.props as { children?: React.ReactNode }).children : val}
      </View>
    );
  },
  (a, b) => a.status === b.status && a.textClassName === b.textClassName && a.linkClassName === b.linkClassName,
);
StatusText.displayName = "StatusText";
