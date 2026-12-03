import { catalystLinkClassName } from "@/components/design-system";
import { createEntityLinks } from "@/lib/rehype-entity-links";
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
      // エンティティはプレースホルダーに置き換えてからマークダウンとして読み、entityLinks.plugin でリンクにする
      const entityLinks = createEntityLinks();
      let source = "";
      let cursor = 0;
      for (const { type, range } of extractEntities(status)) {
        const text = status.slice(range.start, range.end);
        const name = status.slice(range.start + 1, range.end);
        // twitter-text は example.com のようなスキームの無い URL も拾うので、https を補ってブラウザで開けるようにする
        const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
        const href = { url, hashtag: `/search/%23${name}`, mention: `/user/${name}` }[type as string];
        if (href === undefined) continue;

        source += status.slice(cursor, range.start) + entityLinks.add(text, href);
        cursor = range.end;
      }
      source += status.slice(cursor);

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
        br: () => <Text>{"\n"}</Text>,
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
        .use(entityLinks.plugin)
        .use(RehypeFallbackTags, Object.keys(components))
        .use(RehypeTextBlocks)
        .use(RehypeReact, { Fragment, jsx, jsxs, components });

      return u.processSync(source).result;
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
