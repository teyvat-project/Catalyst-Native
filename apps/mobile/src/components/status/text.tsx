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
// そのままだと `@_hoge_` の `_hoge_` や URL の `__init__` が強調になる
const escapeMarkdown = (text: string) => text.replace(/[\\`*_{}[\]()#+\-.!|~<>&]/g, "\\$&");

function wrapBareStrings(node: React.ReactNode, textClassName: string): React.ReactNode {
  if (typeof node === "string") {
    const trimmed = node.trim();
    return trimmed ? <Text className={textClassName}>{trimmed}</Text> : null;
  }

  return node;
}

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
      const entities = extractEntities(status);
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
            sb.push(`<a href="/search/%23${tag}">${escapeMarkdown(`#${tag}`)}</a>`);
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

      const components = {
        h1: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        h2: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        h3: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        h4: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        h5: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        h6: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        code: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        pre: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        div: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        // href が無い <a> や、サニタイズで javascript: などの href を外された <a> は、リンクにせずテキストで描画する
        a: ({ href, children }: { href?: string; children: React.ReactNode }) => {
          if (!href) {
            return <Text className={textClassName}>{children}</Text>;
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
        p: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        span: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        ul: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        ol: ({ children }: { children: React.ReactNode }) => (
          <Text className={textClassName}>{children}</Text>
        ),
        li: ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>,
        blockquote: ({ children }: { children: React.ReactNode }) => (
          <View className="border-l-2 border-light-border pl-2 dark:border-dark-border">
            {React.Children.map(children, (child) => wrapBareStrings(child, textClassName))}
          </View>
        ),
        hr: () => <View className="my-2 border-b border-light-divider dark:border-dark-divider" />,
        // 飾りは色や大きさを親から受け継ぐ。textClassName を付け直すと、リンクの中でリンク色が本文色に戻ってしまう
        em: ({ children }: { children: React.ReactNode }) => <Text className="italic">{children}</Text>,
        i: ({ children }: { children: React.ReactNode }) => <Text className="italic">{children}</Text>,
        strong: ({ children }: { children: React.ReactNode }) => <Text className="font-bold">{children}</Text>,
        b: ({ children }: { children: React.ReactNode }) => <Text className="font-bold">{children}</Text>,
        del: ({ children }: { children: React.ReactNode }) => <Text className="line-through">{children}</Text>,
        s: ({ children }: { children: React.ReactNode }) => <Text className="line-through">{children}</Text>,
        strike: ({ children }: { children: React.ReactNode }) => <Text className="line-through">{children}</Text>,
      };

      const u = unified()
        .use(RemarkParse)
        .use(RemarkBreaks)
        .use(RemarkRehype, { allowDangerousHtml: true })
        .use(RehypeRaw)
        .use(RehypeSanitize)
        .use(RehypeTextBlocks)
        .use(RehypeFallbackTags, Object.keys(components))
        .use(RehypeReact, { Fragment, jsx, jsxs, components });

      return u.processSync(html).result;
    }, [status, handleLinkPress, resolvedLinkClassName, textClassName]);

    return (
      <View>
        {React.Children.map(
          React.isValidElement(val) ? (val.props as { children?: React.ReactNode }).children : val,
          (child) => wrapBareStrings(child, textClassName),
        )}
      </View>
    );
  },
  (a, b) => a.status === b.status && a.textClassName === b.textClassName && a.linkClassName === b.linkClassName,
);
StatusText.displayName = "StatusText";
