import { describe, expect, it } from "vitest";

import { stripHtmlComments } from "./markdown-html";

describe("stripHtmlComments", () => {
  it("removes the metadata bots leave in a pull-request body", () => {
    expect(stripHtmlComments('<!-- macroscope-meta: {"kind":"x"} -->\nVerdict: Approved')).toBe(
      "\nVerdict: Approved",
    );
  });

  it("removes one that spans lines", () => {
    expect(stripHtmlComments("a\n<!-- one\ntwo -->\nb")).toBe("a\n\nb");
  });

  it("closes the gap a stripped block leaves behind", () => {
    expect(stripHtmlComments("a\n\n<!-- x -->\n\nb")).toBe("a\n\nb");
  });

  it("leaves prose alone", () => {
    expect(stripHtmlComments("2 < 3 and 4 > 1")).toBe("2 < 3 and 4 > 1");
  });
});
