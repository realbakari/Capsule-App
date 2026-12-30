import { describe, expect, it } from "vitest";

import { frontmatterAsCode, skillMarkdownBody } from "./skill-markdown.js";

describe("frontmatterAsCode", () => {
  it("shows the settings as code, and only at the top of the file", () => {
    expect(frontmatterAsCode("---\ntitle: Guide\n---\n# Guide\n")).toBe("````yaml\ntitle: Guide\n````\n# Guide\n");
    expect(frontmatterAsCode("# Guide\n\n---\n\nEnd\n\n---\n")).toBe("# Guide\n\n---\n\nEnd\n\n---\n");
  });
});

describe("skillMarkdownBody", () => {
  it("removes YAML frontmatter before rendering the guide", () => {
    expect(
      skillMarkdownBody("---\nname: review\ndescription: Review code.\n---\n\n# Workflow\n\n- Check tests"),
    ).toBe("# Workflow\n\n- Check tests");
  });

  it("keeps a Markdown document that has no frontmatter", () => {
    expect(skillMarkdownBody("# Workflow\n\nUse `pnpm test`.\n")).toBe(
      "# Workflow\n\nUse `pnpm test`.",
    );
  });
});
