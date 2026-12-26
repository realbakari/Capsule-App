import { expect, it } from "vitest";
import { terminalHyperlinks, type TerminalLinkHandlers } from "./terminalLinks.js";

function fixture(selected = false) {
  const opened: unknown[] = [];
  const hints: unknown[] = [];
  const handlers: TerminalLinkHandlers = {
    context: () => ({ cwd: "/work/app", roots: ["/work/app"] }),
    modifier: { label: "⌘", held: (event) => event.metaKey },
    open: (target, outside) => opened.push([target, outside]),
    hover: (hint) => hints.push(hint?.text),
  };
  const links = terminalHyperlinks(() => selected, handlers);
  const range = { start: { x: 1, y: 1 }, end: { x: 4, y: 1 } };
  const event = (metaKey: boolean) => ({ metaKey, clientX: 0, clientY: 0 }) as MouseEvent;
  return { opened, hints, click: (address: string, meta = false) => links.activate(event(meta), address, range), hover: (address: string) => links.hover!(event(false), address, range) };
}

it("opens a program's own link inside Capsule, and leaves Capsule only with the modifier", () => {
  const { opened, click } = fixture();
  click("https://example.com/");
  expect(opened).toEqual([]);
  click("https://example.com/", true);
  click("http://localhost:3000/");
  click("file:///work/app/src/a.ts");
  expect(opened).toEqual([
    [{ kind: "external", url: "https://example.com/" }, true],
    [{ kind: "browser", url: "http://localhost:3000/" }, false],
    [{ kind: "file", root: "/work/app", path: "src/a.ts" }, false],
  ]);
});

it("does nothing for other schemes, or while text is being selected", () => {
  const plain = fixture();
  plain.click("vscode://file/etc/hosts", true);
  plain.hover("vscode://file/etc/hosts");
  expect(plain.opened).toEqual([]);
  expect(plain.hints).toEqual([undefined]);
  const selecting = fixture(true);
  selecting.click("http://localhost:3000/");
  expect(selecting.opened).toEqual([]);
});
