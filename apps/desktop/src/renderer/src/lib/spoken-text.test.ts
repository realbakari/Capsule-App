import { expect, it } from "vitest";
import { plainText, spokenParts, spokenText } from "./spoken-text";

it("reads prose and names code", () => {
  expect(spokenText("## Result\n\nI fixed **the** `parse` step, see [the guide](https://a.dev/x).\n\n```ts\nconst a = 1;\n```\n\n- [x] one\n- two"))
    .toBe("Result\nI fixed the parse step, see the guide.\nCode block.\none\ntwo");
});
it("keeps names with underscores whole", () => expect(spokenText("Set max_retry_count now.")).toBe("Set max_retry_count now."));
it("splits long replies without losing any of them", () => {
  const text = Array.from({ length: 40 }, (_, index) => `Sentence number ${index} is here.`).join(" ");
  const parts = spokenParts(text);
  expect(parts.length).toBeGreaterThan(3);
  expect(parts.join(" ")).toBe(text);
});
it("drops Markdown and keeps what it said", () => {
  expect(plainText("## Done\n\n- **Fixed** `cart_total` in [the guide](https://a.dev/x)\n- *not* 2 * 3 * 4\n\n```ts\nconst a = `**b**`;\n```"))
    .toBe("Done\n\n- Fixed cart_total in the guide (https://a.dev/x)\n- not 2 * 3 * 4\n\nconst a = `**b**`;");
});
it("names a chart, a diagram and a mockup as what they are", () => {
  expect(spokenText('```chart\n{}\n```\n```mermaid\ngraph TD\n```\n```html preview height=300\n<p>Hi</p>\n```')).toBe("Chart.\nDiagram.\nMockup.");
});
