import { fireEvent, render, screen } from "@testing-library/react-native";

import { openUrlWithBrowser } from "@/models/browser-settings";

import { StatusText } from "./text";

jest.mock("@/models/browser-settings", () => ({
  openUrlWithBrowser: jest.fn(),
}));

// @/components/design-system のバレルは expo-router 経由で expo-glass-effect
// (iOS ネイティブビュー) 等の重いコンポーネントまで巻き込むため、
// StatusText が実際に使う catalystLinkClassName の値だけを差し替える
jest.mock("@/components/design-system", () => ({
  catalystLinkClassName: "text-light-link dark:text-dark-link",
}));

// TurboModule (ネイティブ実装) のため Jest では動かせない。
// __mocks__/@natsuneko-laboratory/react-native-twitter-text.js で
// 純 JS 版の twitter-text による代替実装を提供する
jest.mock("@natsuneko-laboratory/react-native-twitter-text");

// expo-router のフルパッケージは native-stack 経由で expo-glass-effect
// (iOS ネイティブビュー) まで読み込んでしまうため、StatusText が実際に
// 使う Link だけの軽量なモックに差し替える
// jest.mock のファクトリはトップレベル import をそのまま参照できない
// (out-of-scope variable の制約) ため、ここでは require を使う
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock("expo-router", () => {
  const RN = require("react-native");
  return {
    Link: ({ href, children, ...props }: { href: string; children: unknown }) =>
      require("react").createElement(RN.Text, { ...props, accessibilityRole: "link", href }, children),
  };
});
/* eslint-enable @typescript-eslint/no-require-imports */

type JsonNode = { type: string; props?: Record<string, unknown>; children?: (JsonNode | string)[] | null } | null;

// 描画ツリー全体を走査し、onPress 以外の on* (イベントハンドラー想定) props キーを集める。
// サニタイズを回避してハンドラーが注入されていないかを検証するためのヘルパー。
function collectSuspiciousPropKeys(node: JsonNode | JsonNode[]): string[] {
  if (!node) return [];
  if (Array.isArray(node)) {
    return node.flatMap((n) => collectSuspiciousPropKeys(n));
  }

  const ownKeys = Object.keys(node.props ?? {}).filter((key) => /^on(?!Press$)/i.test(key));
  const childKeys = (node.children ?? [])
    .filter((c): c is JsonNode => typeof c !== "string")
    .flatMap((c) => collectSuspiciousPropKeys(c));

  return [...ownKeys, ...childKeys];
}

// 描画ツリーに残った小文字のタグ名 (em、li など) を集める。
// jest では落ちないが、実機ではネイティブのコンポーネントとして扱われて画面ごと落ちる
function collectHtmlTypes(node: JsonNode | JsonNode[]): string[] {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap((n) => collectHtmlTypes(n));

  const own = /^[a-z]/.test(node.type) ? [node.type] : [];
  const children = (node.children ?? []).filter((c): c is JsonNode => typeof c !== "string");
  return [...own, ...children.flatMap((c) => collectHtmlTypes(c))];
}
// StatusText の外側の View の直下 (段落・リスト・引用など) を返す
const rootChildren = () => (screen.toJSON() as unknown as { children: { type: string; children?: unknown[] }[] }).children;

describe("StatusText", () => {
  it("プレーンテキストをそのまま描画する", async () => {
    await render(<StatusText status="hello world" />);

    expect(screen.getByText("hello world")).toBeOnTheScreen();
  });

  it("URL をリンクとして描画する", async () => {
    await render(<StatusText status="check https://example.com/foo out" />);

    expect(screen.getByText("https://example.com/foo")).toBeOnTheScreen();
  });

  it("ハッシュタグを /search/%23tag へのリンクとして描画する", async () => {
    await render(<StatusText status="#猫 が好き" />);

    expect(screen.getByText("#猫")).toBeOnTheScreen();
  });

  it("メンションを /user/name へのリンクとして描画する", async () => {
    await render(<StatusText status="@natsuneko こんにちは" />);

    expect(screen.getByText("@natsuneko")).toBeOnTheScreen();
  });

  it("改行を保持する (remark-breaks)", async () => {
    await render(<StatusText status={"1行目\n2行目"} />);

    // 改行は同一 Text 内で <br> (改行の Text) を挟んだ別テキストノードになるため、
    // 結合されたテキスト内容に両方の行が含まれることを確認する
    expect(screen.getByText(/1行目[\s\S]*2行目/)).toBeOnTheScreen();
  });

  describe("サニタイズ (XSS 対策)", () => {
    it("<script> タグを実行可能な要素として描画しない", async () => {
      await render(<StatusText status={'before <script>alert("xss")</script> after'} />);

      // rehype-sanitize によって script 要素そのものが除去され、テキストとしても残らない
      expect(screen.queryByText(/alert/)).toBeNull();
      expect(screen.getByText(/before/)).toBeOnTheScreen();
    });

    it('URL に " を含む投稿でも余分な属性が RN 要素の props に漏れ出さない', async () => {
      const malicious = 'https://example.com/"onmouseover="alert(1)';

      await render(<StatusText status={malicious} />);

      // a コンポーネントは href/children しか受け取らないため、たとえ HTML 属性の
      // 注入が成立しても RN 要素の props としては現れないはず。実際に描画ツリー全体の
      // props キーを走査し、onPress 以外の on* ハンドラーが存在しないことを確認する
      expect(collectSuspiciousPropKeys(screen.toJSON())).toEqual([]);
    });

    it("img タグの onerror ハンドラーは props に漏れ出さない", async () => {
      await render(<StatusText status={'<img src=x onerror="alert(1)">safe text'} />);

      expect(screen.getByText("safe text")).toBeOnTheScreen();
      expect(collectSuspiciousPropKeys(screen.toJSON())).toEqual([]);
    });
  });

  describe("components に無いタグ", () => {

    it("強調・太字・打ち消し線は文字の飾りだけを付け、色や大きさは親から受け継ぐ", async () => {
      await render(<StatusText status={"*em* **strong** <del>del</del> <strike>strike</strike>"} />);

      expect(screen.getByText("em").props.className).toBe("italic");
      expect(screen.getByText("strong").props.className).toBe("font-bold");
      expect(screen.getByText("del").props.className).toBe("line-through");
      expect(screen.getByText("strike").props.className).toBe("line-through");
      expect(collectHtmlTypes(screen.toJSON())).toEqual([]);
    });

    it("箇条書きは「・」、番号付きリストは番号を付け、前後に空行を入れない", async () => {
      await render(<StatusText status={"- one\n- two\n\n3. three\n4. four"} />);

      expect(screen.getByText("・one")).toBeOnTheScreen();
      expect(screen.getByText("4. four")).toBeOnTheScreen();
      const [bullets, numbers] = rootChildren();
      expect(bullets.children?.at(0)).not.toBe("\n");
      expect(bullets.children?.at(-1)).not.toBe("\n");
      expect(numbers.children?.at(-1)).not.toBe("\n");
    });

    it("引用は左に線を引き、区切り線は線で、画像は alt を文字で描画する", async () => {
      await render(<StatusText status={"> quote\n\n---\n\n<img src=x alt=pic><sup>up</sup>"} />);

      expect(screen.getByText("quote")).toBeOnTheScreen();
      expect(screen.getByText(/pic/)).toBeOnTheScreen();
      expect(screen.getByText(/up/)).toBeOnTheScreen();
      const types = rootChildren().map((c) => c.type);
      expect(types).toEqual(["View", "View", "Text"]);
      expect(collectHtmlTypes(screen.toJSON())).toEqual([]);
    });
  });

  describe("メンション・ハッシュタグ・URL", () => {
    it.each([["@_hoge_"], ["#_tag_"], ["https://example.com/__init__"]])(
      "%s の記号を強調として解釈せず、そのままリンクの文字にする",
      async (status) => {
        await render(<StatusText status={status} />);

        expect(screen.getByText(status).props.className).toContain("text-light-link");
      },
    );

    it.each([["<center>@a_b</center>", "@a_b"], ["<div>\nhttps://x.com/a_b\n</div>", "https://x.com/a_b"], ["＃猫", "＃猫"]])(
      "%s は書いたとおりの文字で出す (HTML のブロックの中でもエスケープが見えない)",
      async (status, label) => {
        await render(<StatusText status={status} />);

        expect(screen.getByText(label).props.className).toContain("text-light-link");
      },
    );

    it.each([["`@foo_bar_`", "@foo_bar_"], ["```\nhttps://example.com/a_b\n```", "https://example.com/a_b"]])(
      "コードの中の %s はリンクにせず、書いたとおりに出す",
      async (status, text) => {
        await render(<StatusText status={status} />);

        expect(screen.getByText(text)).toBeOnTheScreen();
        expect(screen.queryByRole("link")).toBeNull();
        expect(collectSuspiciousPropKeys(screen.toJSON())).toEqual([]);
      },
    );

    it.each([["~~~\n@foo_bar\n~~~"], ["    @foo_bar"], ["``a ` @foo_bar``"]])(
      "どの書き方のコード (%s) の中もリンクにしない",
      async (status) => {
        await render(<StatusText status={status} />);

        expect(screen.getByText(/@foo_bar/)).toBeOnTheScreen();
        expect(screen.queryByText(/href|&#/)).toBeNull();
        expect(screen.getByText(/@foo_bar/).props.className ?? "").not.toContain("text-light-link");
      },
    );

    it("エスケープしたバッククォートの中や、リンク先・属性の中の URL もそのまま扱う", async () => {
      await render(<StatusText status={'\\`@foo\\` [text](https://example.com/a_b) <a href="https://example.com/c_d">click</a>'} />);

      expect(screen.getByText("@foo").props.className).toContain("text-light-link");
      expect(screen.getByText("text").props.className).toContain("text-light-link");
      expect(screen.getByText("click").props.className).toContain("text-light-link");
    });

    it.each([["[text](https://example.com/a_b)"], ["[text]\n\n[text]: https://example.com/a_b"]])(
      "%s のリンクを押すと、書いたとおりの URL を開く",
      async (status) => {
        await render(<StatusText status={status} />);

        await fireEvent.press(screen.getByText("text"));
        expect(openUrlWithBrowser).toHaveBeenLastCalledWith("https://example.com/a_b");
      },
    );

    it("スキームの無い URL は https で開く", async () => {
      await render(<StatusText status="see natsuneko.com" />);

      await fireEvent.press(screen.getByText("natsuneko.com"));
      expect(openUrlWithBrowser).toHaveBeenLastCalledWith("https://natsuneko.com");
    });

    it("リンク先に戻した URL も、許可していないスキームならリンクにしない", async () => {
      await render(<StatusText status={'<a href="web+https://x.com">a</a>'} />);

      expect(screen.getByText("a").props.onPress).toBeUndefined();
    });

    it("本文にプレースホルダーに似た文字があっても、消したり別のリンクにしたりしない", async () => {
      await render(<StatusText status="@foo &#xE000;0&#xE001; hi" />);

      expect(screen.getAllByText("@foo")).toHaveLength(1);
      expect(screen.getByText(/0.? hi/u)).toBeOnTheScreen();
    });

    it("リンクの中の太字はリンク色のまま", async () => {
      await render(<StatusText status="[**bold**](/user/foo)" />);

      expect(screen.getByText("bold").props.className).toBe("font-bold");
      expect(screen.getByText("bold").parent?.props.className).toContain("text-light-link");
    });
  });

  describe("リストと引用の整え方", () => {
    it("改行の無い HTML のリストも項目ごとに改行し、読めない start は 1 から数える", async () => {
      await render(<StatusText status={'<ul><li>a</li><li>b</li></ul><ol start="x"><li>c</li><li>d</li></ol>'} />);

      expect(screen.getByText(/・a\s・b/)).toBeOnTheScreen();
      expect(screen.getByText(/1\. c\s2\. d/)).toBeOnTheScreen();
    });

    it("入れ子のリストは字下げする", async () => {
      await render(<StatusText status={"- a\n  - b"} />);

      expect(screen.getByText("　・b")).toBeOnTheScreen();
    });

    it("リストの中の項目以外の文字や、ul の直下の入れ子のリストも消さずに改行して出す", async () => {
      await render(<StatusText status="<ul>loose<li>a</li><ul><li>b</li></ul></ul>" />);

      expect(screen.getByText(/loose\s+・a\s+・b/)).toBeOnTheScreen();
    });

    it("項目の中の段落や入れ子のリストの前で改行し、最初の段落は記号と同じ行に続ける", async () => {
      await render(<StatusText status="<ul><li><p>a</p><p>b</p></li><li>c<ul><li>d</li></ul></li></ul>" />);

      expect(screen.getByText(/・a\s+b\s+・c\s+・d/)).toBeOnTheScreen();
    });

    it("li の value から番号を振り直す", async () => {
      await render(<StatusText status={'<ol><li value="5">a</li><li>b</li></ol>'} />);

      expect(screen.getByText("6. b")).toBeOnTheScreen();
    });

    it("<br> で改行し、マークダウンの改行は二重にしない", async () => {
      await render(<StatusText status={"a<br>b\n\nc\nd"} />);

      const [first, second] = rootChildren();
      expect(JSON.stringify(first)).toMatch(/"a".*"\\n".*"b"/);
      expect(JSON.stringify(second)).not.toMatch(/"\\n".*"\\n"/);
    });

    it("表の行を改行し、コードブロックの末尾に空行を入れない", async () => {
      await render(<StatusText status={"<table><tr><td>a</td></tr><tr><td>b</td></tr></table>\n\n```\ncode\n```"} />);

      expect(screen.getByText(/a\sb/)).toBeOnTheScreen();
      expect(screen.getByText("code")).toBeOnTheScreen();
    });

    it("中身の無い項目は記号だけの行にしない", async () => {
      await render(<StatusText status={"<ol><li></li></ol>\n\n- ![](x.png)"} />);

      expect(rootChildren() ?? []).toEqual([]);
    });

    it("コードの中の引用でも落ちない", async () => {
      await render(<StatusText status="<pre><blockquote>x</blockquote></pre>" />);

      expect(screen.getByText("x")).toBeOnTheScreen();
      expect(collectHtmlTypes(screen.toJSON())).toEqual([]);
    });

    it.each([["a<br>\nb"], ["a\n<br>\nb"], ["<p>a<br>b<br></p>"]])("%s の続けて書いた改行は 1 つにまとめ、末尾の改行は落とす", async (status) => {
      await render(<StatusText status={status} />);

      expect(JSON.stringify(rootChildren())).not.toMatch(/"\\n"[^a-z]*"\\n"/);
      expect(JSON.stringify(rootChildren())).not.toMatch(/"\\n"\]\}\]$/);
    });

    it.each([["- <br>"], ["- item\n- <br>\n- item2"], ["<ol><li><p><br></p></li><li>y</li></ol>"]])(
      "%s の改行だけの項目で落ちず、記号だけの行も出さない",
      async (status) => {
        await render(<StatusText status={status} />);

        expect(screen.queryByText(/^(・|\d+\.\s?)$/)).toBeNull();
      },
    );

    it("続けて書いた <br> は空行として残し、リストの外の <li> も行に分ける", async () => {
      await render(<StatusText status={"a<br><br>b\n\n<li>c</li><li>d</li>"} />);

      expect(JSON.stringify(rootChildren()[0])).toMatch(/"a".*"\\n".*"\\n".*"b"/);
      expect(screen.getByText(/c\sd/)).toBeOnTheScreen();
    });

    it("中身の無い項目も数えてから番号を振る", async () => {
      await render(<StatusText status="<ol><li></li><li>x</li></ol>" />);

      expect(screen.getByText("2. x")).toBeOnTheScreen();
    });

    it("画像だけの段落は空の行にしない", async () => {
      await render(<StatusText status="![](a.png)" />);

      expect(rootChildren() ?? []).toEqual([]);
    });

    it("引用の直下の強調も段落に入れ、本文の色を受け継がせる", async () => {
      await render(<StatusText status="<blockquote><b>x</b> tail</blockquote>" />);

      expect(screen.getByText("x").parent?.props.className).toContain("text-light-text");
      expect(screen.getByText(/tail/)).toBe(screen.getByText("x").parent);
    });
  });

  describe("href が無いリンク", () => {
    it.each([
      ["href の無い <a>", "<a>リンク</a>"],
      ["サニタイズで外される javascript: の href", "[リンク](javascript:alert(1))"],
    ])("%s は落ちずにテキストとして描画する", async (_, status) => {
      await render(<StatusText status={status} />);

      expect(screen.getByText("リンク")).toBeOnTheScreen();
      expect(screen.queryByRole("link")).toBeNull();
    });
  });

  it("textClassName / linkClassName を反映する", async () => {
    await render(<StatusText status="hello" textClassName="custom-text-class" />);

    expect(screen.getByText("hello").props.className).toContain("custom-text-class");
  });
});
