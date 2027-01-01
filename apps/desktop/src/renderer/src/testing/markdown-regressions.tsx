import { createRoot } from "react-dom/client";
import { appearanceCssVars, DEFAULT_DARK_PALETTE, DEFAULT_LIGHT_PALETTE } from "@capsule/shared";
import { MarkdownBody } from "../features/conversation/MarkdownBody";
import { assert, until } from "./control-harness";

export const MARKDOWN_PREVIEW = '# A readable reply\n\nReview **changes**, *details*, and `src/main.ts` without leaving the conversation.\n\n## Next steps\n\n1. Check the implementation\n   - Keep nested items aligned\n   - Preserve `<!-- examples -->`\n2. Run the tests\n\n- [x] Parsing verified\n- [ ] Ready for review\n\n```ts\n// Keep the original text and its meaning\nexport function greet(name: string) {\n  const attempts = 3;\n  return `Hello, ${name}`;\n}\n```\n\n```css\n#app { color: #b0b0aa; display: grid; }\n```\n\n> [!NOTE]\n> Code examples stay readable in quotes.\n>\n> ```html\n> <div>Example</div>\n> ```\n\n| Check | Result |\n| :--- | ---: |\n| Parser | **Passed** |\n| Theme | Readable |\n- Text after the table: alpha | beta | gamma\n\n[Documentation](https://example.test/a(b) "Documentation")';

function luminance(color: string): number {
  const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  assert(channels?.length === 3, `Cannot measure CSS color: ${color}`);
  const values = channels.map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return values[0]! * 0.2126 + values[1]! * 0.7152 + values[2]! * 0.0722;
}

/* The colour behind an element: translucent fills composited down to the first opaque one. */
function effectiveBackground(element: Element): string {
  const layers: number[][] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const parts = getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
    const alpha = parts.length > 3 ? parts[3]! : 1;
    if (alpha > 0) layers.push([parts[0]!, parts[1]!, parts[2]!, alpha]);
    if (alpha >= 1) break;
    // The fixture stands for the conversation: its palette's canvas is what the code sits on,
    // not the test page behind it (white on a light-mode machine, under a dark fixture).
    if (node.hasAttribute("data-markdown-fixture")) break;
  }
  // With no opaque layer down to the fixture, the theme's own canvas is the base.
  const canvas = () => {
    // Measured inside the element, so a theme set on a container (not on <html>) applies.
    const probe = element.appendChild(Object.assign(document.createElement("span"), { style: "display: block; background: var(--bg)" }));
    const parts = getComputedStyle(probe).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [255, 255, 255];
    probe.remove();
    return parts.slice(0, 3);
  };
  let color = layers.at(-1)?.[3] === 1 ? layers.pop()!.slice(0, 3) : canvas();
  for (const [r, g, b, a] of layers.reverse()) color = [r! * a! + color[0]! * (1 - a!), g! * a! + color[1]! * (1 - a!), b! * a! + color[2]! * (1 - a!)];
  return `rgb(${color.map((value) => Math.round(value)).join(", ")})`;
}

function assertContrast(foreground: string, background: string) {
  const a = luminance(foreground), b = luminance(background);
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert(ratio >= 4.5, `Code contrast ${ratio.toFixed(2)} is below 4.5 (${foreground} on ${background})`);
}

/** Real CSS, DOM identity and actions, without a provider or the user's profile. */
export async function runMarkdownRegressions(host: HTMLElement) {
  const root = createRoot(host);
  const originalTheme = document.documentElement.getAttribute("data-theme");
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  let copied = "", opened = "";
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => { copied = value; } } });
  try {
    for (const theme of ["dark", "light"]) {
      document.documentElement.setAttribute("data-theme", theme);
      const palette = theme === "dark" ? DEFAULT_DARK_PALETTE : DEFAULT_LIGHT_PALETTE;
      for (const width of [320, 760]) {
        for (const size of [15, 20]) {
          for (const review of [false, true]) {
            const identity = `${theme}-${width}-${size}-${review}`;
            // The panel sets its own width in a narrow window, and moves to it, so the measured column sits inside.
            root.render(<div className={review ? "inspector" : undefined} data-markdown-fixture={identity} style={appearanceCssVars(palette)}>
              <div data-markdown-column="" style={{ width, fontSize: size }}>
                <MarkdownBody content={MARKDOWN_PREVIEW} githubBaseUrl={review ? "https://github.com/example/repo/pull/1" : undefined} />
              </div>
            </div>);
            await until(() => document.querySelector("[data-markdown-fixture]")?.getAttribute("data-markdown-fixture") === identity);
            const fixture = document.querySelector<HTMLElement>("[data-markdown-fixture]")!;
            const paragraph = fixture.querySelector<HTMLElement>(".body > .md-p")!;
            const paragraphStyle = getComputedStyle(paragraph);
            assert(parseFloat(paragraphStyle.lineHeight) / parseFloat(paragraphStyle.fontSize) >= 1.6, "Prose lost its readable line spacing");
            assert(parseFloat(paragraphStyle.marginBottom) >= size * .8, "Paragraph separation became too tight");
            assert(getComputedStyle(paragraph.querySelector("strong")!).fontWeight === "600", "Inline emphasis became excessively heavy");
            assert(fixture.querySelector("[data-markdown-column]")!.scrollWidth <= width + 1, `Markdown overflows at ${identity}`);
            const code = fixture.querySelector<HTMLElement>(".msg-code")!;
            const styles = getComputedStyle(code);
            assert(parseFloat(styles.fontSize) >= size * 0.89, "Code does not follow the transcript size");
            assert(parseFloat(getComputedStyle(fixture.querySelector("h4.md-h")!).fontSize) >= size, "Inspector styles shrank a Markdown heading");
            for (const token of Array.from(code.querySelectorAll("span[class^=tok-]"))) {
              assertContrast(getComputedStyle(token).color, effectiveBackground(code));
            }
            const label = fixture.querySelector(".msg-code-lang")!;
            assertContrast(getComputedStyle(label).color, effectiveBackground(label));
            const nested = fixture.querySelector("ol > li > ul")!;
            assert(nested.getBoundingClientRect().left > fixture.querySelector("ol")!.getBoundingClientRect().left, "Nested list did not indent");
            assert(fixture.textContent?.includes("alpha | beta | gamma"), "Following table text was lost");
            assert(!fixture.querySelector("img, script, iframe"), "An html code block drew itself instead of showing its source");
            assert(fixture.querySelectorAll('[aria-label="Completed"]').length === 1, "Task state is not accessible");
          }
        }
      }
    }

    const prefix = '```ts\nconst first = 1;\n```\n\n<details><summary>Details</summary>\n\nNotes\n</details>\n\n';
    const renderReply = (tail: string) => root.render(<MarkdownBody content={prefix + tail}
      githubBaseUrl="https://github.com/example/repo/pull/1" onOpenLink={(href) => { opened = href; }} />);
    renderReply("Starting");
    await until(() => document.querySelector("details"));
    const pre = document.querySelector(".msg-code")!;
    const disclosure = document.querySelector("details")!;
    disclosure.open = true;
    document.querySelector<HTMLButtonElement>('[aria-label="Copy code"]')!.click();
    await until(() => document.querySelector(".copy-action-feedback")?.textContent === "Copied");
    assert(copied === "const first = 1;", "Copy kept the fence's closing newline, which runs a pasted command at once");
    for (const tail of ["Starting more", "Starting more\n\n```css\n#app {", "Starting more\n\n```css\n#app {}\n```\n\n[Docs](https://example.test/a(b))"]) {
      renderReply(tail);
      const expected = tail.includes("#app {}") ? "#app {}" : tail.includes("#app") ? "#app {" : "Starting more";
      await until(() => document.querySelector(".body")?.textContent?.includes(expected));
      assert(document.querySelector(".msg-code") === pre, "Appending text remounted a completed code block");
      assert(document.querySelector("details") === disclosure && disclosure.open, "Appending text reset a disclosure");
      assert(document.querySelector(".copy-action-feedback")?.textContent === "Copied", "Appending text reset copy feedback");
    }
    await until(() => document.querySelector('a[href="https://example.test/a(b)"]'));
    document.querySelector<HTMLAnchorElement>('a[href="https://example.test/a(b)"]')!.click();
    assert(opened === "https://example.test/a(b)", "Link action used a truncated destination");
    let openedFile = "";
    root.render(<MarkdownBody content={'[**Implementation**](<C:\\Work\\.config\\app.ts>) and [Diagram](./diagram.svg)'} onOpenFile={(path) => { openedFile = path; }} />);
    await until(() => host.querySelectorAll(".md-file-link").length === 2);
    host.querySelector<HTMLButtonElement>(".md-file-link")!.click();
    assert(openedFile === 'C:\\Work\\.config\\app.ts', "Named file link changed its Windows destination");
    assert(host.querySelector(".md-file-link strong")?.textContent === "Implementation", "File link lost its descriptive label");

    const openedLines: string[] = [];
    root.render(<MarkdownBody content={"See `src/app.ts:42` and [the parser](src/parse.ts#L7)."} onOpenFile={(path) => { openedLines.push(path); }} />);
    await until(() => host.querySelector(".file-mention") && host.querySelector(".md-file-link"));
    host.querySelector<HTMLElement>(".file-mention")!.click();
    host.querySelector<HTMLButtonElement>(".md-file-link")!.click();
    assert(openedLines.join() === "src/app.ts:42,src/parse.ts:7", `A file reference dropped its line: ${openedLines.join()}`);

    // A selected task list is copied with its boxes, each on its task's own line, and draws as it did.
    const selected = async (content: string, ready: string) => {
      root.render(<div style={{ width: 320 }}><MarkdownBody content={content} /></div>);
      await until(() => host.querySelector(".body")?.textContent?.includes(ready));
      const selection = window.getSelection()!;
      selection.selectAllChildren(host.querySelector(".body")!);
      const text = selection.toString().split("\n").map((line) => line.trimEnd()).filter(Boolean).join("|");
      selection.removeAllRanges();
      return text;
    };
    const tight = await selected("Before\n\n- [x] Parsing verified\n- [ ] Ready for `review`\n- [ ] **Bold**\n- Plain", "Ready for");
    assert(tight === "Before|[x] Parsing verified|[ ] Ready for review|[ ] Bold|Plain", `A tight task list was copied as ${tight}`);
    const mark = host.querySelector<HTMLElement>('.md-task > div [aria-hidden="true"]')!;
    assert(mark.getBoundingClientRect().width === 0, "The copied box takes up room on screen");
    const loose = await selected("- [x] First\n\n  More\n\n- [ ] Second", "Second");
    assert(loose === "[x] First|More|[ ] Second", `A spaced task list was copied as ${loose}`);
    assert(await selected("- One\n- Two\n\n[x] prose", "prose") === "One|Two|[x] prose", "Copying an ordinary list changed");

    const typed: string[] = [];
    const commandReply = "```sh\npnpm test\n```\n\n```sh\ncd app\npnpm test\n```\n\n```ts\nconst long = 'a';\n```";
    root.render(<div style={{ width: 320 }}><MarkdownBody content={commandReply} onTypeCommand={(command) => typed.push(command)} /></div>);
    await until(() => host.querySelectorAll(".msg-code").length === 3);
    const offers = Array.from(host.querySelectorAll<HTMLButtonElement>(".msg-code-bar button")).filter((button) => button.textContent === "Type in terminal");
    assert(offers.length === 1, `Only the closed one-line shell block offers the terminal, found ${offers.length}`);
    offers[0]!.click();
    assert(typed.join() === "pnpm test", `The terminal got the wrong text: ${typed.join()}`);
    root.render(<div style={{ width: 320 }}><MarkdownBody content={"```sh\npnpm te"} onTypeCommand={(command) => typed.push(command)} /></div>);
    await until(() => host.querySelector(".msg-code")?.textContent === "pnpm te");
    assert(!Array.from(host.querySelectorAll(".msg-code-bar button")).some((button) => button.textContent === "Type in terminal"), "A streaming shell block offered the terminal");
    root.render(<div style={{ width: 320 }}><MarkdownBody content={"```sh\npnpm test\n```"} /></div>);
    await until(() => host.querySelector(".msg-code")?.textContent === "pnpm test");
    assert(!Array.from(host.querySelectorAll(".msg-code-bar button")).some((button) => button.textContent === "Type in terminal"), "A block with no terminal offered one");

    // A table is copied as what it will be pasted into, and a file's menu names the same place its click opens.
    const menus: string[] = [];
    root.render(<div style={{ width: 320 }}><MarkdownBody content={"| Name | Note |\n| --- | --- |\n| a | x, y |\n\nSee `src/app.ts:42` and [the parser](src/parse.ts:7)."} onOpenFile={() => {}} onFileMenu={(path) => menus.push(path)} /></div>);
    await until(() => host.querySelector(".md-table") && host.querySelector(".md-file-link"));
    const tableItems: ClipboardItem[] = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write: async (items: ClipboardItem[]) => { tableItems.push(...items); } } });
    host.querySelector<HTMLButtonElement>(".md-table-copy")!.click();
    await until(() => host.querySelector(".md-table-copy")?.getAttribute("aria-label") === "Table copied");
    const form = async (type: string) => (await tableItems[0]!.getType(type)).text();
    assert(await form("text/plain") === "| Name | Note |\n| --- | --- |\n| a | x, y |" && (await form("text/html")).includes("<td>x, y</td>"), "The table was not copied as both Markdown and cells");
    for (const target of [host.querySelector(".file-mention")!, host.querySelector(".md-file-link")!]) target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    assert(menus.join() === "src/app.ts:42,src/parse.ts:7", `The file menu opened for ${menus.join()}`);

    // Long code folds once it is finished, and opens in place.
    const longCode = Array.from({ length: 60 }, (_, index) => `line ${index}`).join("\n");
    root.render(<div style={{ width: 320 }}><MarkdownBody content={`\`\`\`text\n${longCode}`} /></div>);
    await until(() => host.querySelector(".msg-code")?.textContent?.includes("line 59"));
    assert(!host.querySelector(".msg-code-more"), "Code still being written was folded");
    root.render(<div style={{ width: 320 }}><MarkdownBody content={`\`\`\`text\n${longCode}\n\`\`\``} /></div>);
    await until(() => host.querySelector(".msg-code-more")?.textContent === "Show all 60 lines");
    host.querySelector<HTMLButtonElement>(".msg-code-more")!.click();
    await until(() => host.querySelector(".msg-code-more")?.getAttribute("aria-expanded") === "true" && !host.querySelector("[data-folded]"));

    const wide = `\`\`\`text\n${"x".repeat(400)}\n\`\`\``;
    root.render(<div style={{ width: 320 }}><MarkdownBody content={wide} /></div>);
    await until(() => host.querySelector(".msg-code")?.textContent?.includes("xxxx"));
    const block = host.querySelector<HTMLElement>(".msg-code")!;
    const wrapToggle = Array.from(host.querySelectorAll<HTMLButtonElement>(".msg-code-bar button")).find((button) => button.textContent === "Wrap")!;
    assert(wrapToggle.getAttribute("aria-pressed") === "true" && block.scrollWidth <= block.clientWidth + 1, "Code no longer wraps by default");
    wrapToggle.click();
    await until(() => block.dataset.wrap === "false");
    assert(getComputedStyle(block).whiteSpace === "pre" && block.scrollWidth > block.clientWidth, "Turning wrap off did not keep the long line whole");
    assert(host.firstElementChild!.scrollWidth <= 321, "An unwrapped block widened the reply instead of scrolling");

    // A link to a section of a document goes to its heading. The same words in a reply stay plain.
    const guide = `[Build](#building-the-app)\n\n${"Text.\n\n".repeat(40)}## Building the app!\n\nRun it.`;
    root.render(<div style={{ width: 320, height: 200, overflowY: "auto" }}><MarkdownBody content={guide} plainCode /></div>);
    await until(() => host.querySelector(".md-file-link")?.textContent === "Build");
    host.querySelector<HTMLButtonElement>(".md-file-link")!.click();
    const section = host.querySelector<HTMLElement>(".md-h")!;
    assert(section.getBoundingClientRect().bottom <= host.firstElementChild!.getBoundingClientRect().bottom && document.activeElement === section, "A link to a section did not go to its heading");
    root.render(<MarkdownBody content={guide} />);
    await until(() => !host.querySelector(".md-file-link"));

    // The bar of a long block stays in view, and no line of code shows above it.
    root.render(<div style={{ width: 480, height: 260, overflowY: "auto", paddingTop: 20 }}><MarkdownBody content={`\`\`\`text\n${Array.from({ length: 30 }, (_, index) => `line ${index}`).join("\n")}\n\`\`\``} /></div>);
    await until(() => host.querySelector(".msg-code")?.textContent?.includes("line 29"));
    const page = host.firstElementChild as HTMLElement; page.scrollTop = 160;
    await new Promise((resolve) => setTimeout(resolve, 50));
    const bar = host.querySelector<HTMLElement>(".msg-code-bar")!, held = bar.getBoundingClientRect(), edge = page.getBoundingClientRect().top;
    assert(held.top - edge > 8 && held.top - edge < 30, `The bar of a scrolled block is ${held.top - edge}px from the edge`);
    for (let y = edge + 2; y < held.top; y += 4) assert(document.elementFromPoint(held.left + 24, y)?.closest(".msg-code-bar"), `Code shows ${Math.round(held.top - y)}px above its bar`);
  } finally {
    root.unmount();
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
    if (originalTheme) document.documentElement.setAttribute("data-theme", originalTheme);
    else document.documentElement.removeAttribute("data-theme");
  }
}
