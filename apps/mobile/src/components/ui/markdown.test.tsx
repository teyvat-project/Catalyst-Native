import { render, screen } from "@testing-library/react-native";

import { Markdown } from "./markdown";

jest.mock("@/global.css", () => ({}));
jest.mock("@/models/browser-settings", () => ({
  openUrlWithBrowser: jest.fn(),
}));

// design-system のバレルは expo-router などの重いコンポーネントまで読み込むので、Markdown が使う値だけを差し替える
jest.mock("@/components/design-system", () => ({
  catalystLinkClassName: "text-light-link dark:text-dark-link",
}));

type JsonNode = { type: string; children?: (JsonNode | string)[] | null } | null;

// 描画ツリーに残った小文字のタグ名 (del、table など) を集める。
// jest では落ちないが、実機ではネイティブのコンポーネントとして扱われて画面ごと落ちる
function collectHtmlTypes(node: JsonNode | JsonNode[]): string[] {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap((n) => collectHtmlTypes(n));

  const own = /^[a-z]/.test(node.type) ? [node.type] : [];
  const children = (node.children ?? []).filter((c): c is JsonNode => typeof c !== "string");
  return [...own, ...children.flatMap((c) => collectHtmlTypes(c))];
}

describe("Markdown", () => {
  it.each([
    ["打ち消し線", "~~old~~", "old"],
    ["表", "| a | b |\n| - | - |\n| cell | 2 |", "cell"],
    ["タスクリスト", "- [ ] task", "task"],
    ["脚注", "本文[^1]\n\n[^1]: note", "note"],
  ])("%s (GFM) を、HTML のタグ名のまま残さずに描画する", async (_, body, text) => {
    await render(<Markdown body={body} />);

    expect(screen.getAllByText(new RegExp(text)).length).toBeGreaterThan(0);
    expect(collectHtmlTypes(screen.toJSON())).toEqual([]);
  });

  it("打ち消し線 (GFM) に線を引く", async () => {
    await render(<Markdown body="~~old~~" />);

    expect(screen.getByText("old").props.className).toContain("line-through");
  });

  it("画像の代わりに alt を文字で出す", async () => {
    await render(<Markdown body="![pic](https://example.com/a.png)" />);

    expect(screen.getByText("pic")).toBeOnTheScreen();
    expect(collectHtmlTypes(screen.toJSON())).toEqual([]);
  });

  it("components にあるタグはそのまま使う", async () => {
    await render(<Markdown body={"**bold**"} />);

    expect(screen.getByText("bold").props.className).toContain("font-bold");
  });
});
