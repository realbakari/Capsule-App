import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTINGS_SCHEMA } from "@capsule/shared";
import {
  SETTINGS_SEARCH_ITEMS,
  resetSummary,
  searchSettings,
  separateKeys,
} from "./settings-search.js";

describe("searchSettings", () => {
  it("finds the runtime route under Agents by its old name", () => {
    expect(searchSettings("runtime")[0]).toMatchObject({ title: "Where agents run", section: "agents" });
  });
  it("waits for two characters rather than listing everything", () => {
    expect(searchSettings("")).toEqual([]);
    expect(searchSettings("t")).toEqual([]);
    expect(searchSettings("th").length).toBeGreaterThan(0);
  });

  it("ranks a title match above a keyword match", () => {
    const results = searchSettings("font");
    expect(results[0]?.title).toContain("font");
  });

  it("ranks an exact title first", () => {
    expect(searchSettings("Theme")[0]?.title).toBe("Theme");
  });

  it("finds a setting by a word that is not in its title", () => {
    // Someone looking for "dark" will not type "Theme".
    expect(searchSettings("dark").map((r) => r.title)).toContain("Theme");
    // The row is called "Pull request merge method" in the panel; the point
    // is that "squash" finds it without typing any of those words.
    expect(searchSettings("squash").map((r) => r.title)).toContain(
      "Pull request merge method",
    );
  });

  it("finds a renamed row by the name it used to have", () => {
    expect(searchSettings("review delivery").map((r) => r.title)).toContain("Send check fixes to");
    expect(searchSettings("operator token").map((r) => r.title)).toContain("Gateway token");
    expect(searchSettings("reasoning summary").map((r) => r.title)).toContain("Thinking");
    expect(searchSettings("tasks without a project").map((r) => r.title)).toContain("Inbox folder");
  });

  it("is case insensitive", () => {
    expect(searchSettings("GATEWAY").length).toBeGreaterThan(0);
  });

  it("carries the section label so a result says where it lives", () => {
    const result = searchSettings("branch prefix")[0];
    expect(result?.section).toBe("sourceControl");
    expect(result?.sectionLabel).toBe("Source control");
  });

  it("returns nothing for a query that matches nothing", () => {
    expect(searchSettings("zzzznotasetting")).toEqual([]);
  });

  it("finds a row by several words in any order, and hides nothing", () => {
    expect(searchSettings("instructions commit").map((item) => item.title)).toContain("Commit instructions");
    expect(searchSettings("zebra commit")).toEqual([]);
    expect(searchSettings("co").length).toBeGreaterThan(8);
  });

  it("says what restoring a section changes", () => {
    expect(resetSummary("general", new Set())).toBe("Every setting in General goes back to its default.");
    expect(resetSummary("projects", new Set(["openInFavorite"]))).toBe("Open in goes back to its default.");
  });

  it("names the theme, its colours, the backdrop and the status line, which a reset also clears", () => {
    const set = new Set(["theme", "themeOverrides", "statusLine"]);
    expect(resetSummary("appearance", set)).toBe("Status line, Themes, Customize colours, Backdrop go back to their defaults.");
    expect(separateKeys("appearance").sort()).toEqual([...set].sort());
    expect(separateKeys("general")).toEqual([]);
    expect(searchSettings("@modified", undefined, set).map((item) => item.title).sort()).toEqual(["Backdrop", "Customize colours", "Status line", "Themes"]);
  });

  it("respects the limit", () => {
    expect(searchSettings("e", 3).length).toBeLessThanOrEqual(3);
    expect(searchSettings("se", 2).length).toBeLessThanOrEqual(2);
  });
});

describe("the catalog itself", () => {
  it("has no duplicate title within a section", () => {
    const seen = new Set<string>();
    for (const item of SETTINGS_SEARCH_ITEMS) {
      const key = `${item.section}:${item.title}`;
      expect(seen.has(key), `duplicate ${key}`).toBe(false);
      seen.add(key);
    }
  });
});

describe("the catalog against the panels", () => {
  /*
   * The catalog is only useful if a result leads somewhere. Written from
   * memory rather than from the panels, twelve of its thirty-nine titles named
   * rows that do not exist — searching "Web access" jumped to a section whose
   * row is called "Web search" — so the result looked broken rather than
   * helpful. This reads the panels so that cannot happen again.
   */
  const panelSource = [
    "SettingsView.tsx",
    "ConfigurationSettings.tsx",
    "AppearanceSettings.tsx",
    "../appearance/ThemePicker.tsx",
    "KeybindingsSettings.tsx",
    "SourceControlTools.tsx",
    "WorktreeStorage.tsx",
    "ProcessMonitor.tsx",
    "PerformanceDiagnostics.tsx",
    "AnalyticsSettings.tsx",
    "RemoteAccessSettings.tsx",
    "PlanModeSettings.tsx",
    "SavedPromptsSettings.tsx",
    "../open-in/OpenInSettings.tsx",
    "CommandsCard.tsx",
    "RuntimeModeRow.tsx",
    "../harness/InstalledAgents.tsx",
    "../customization/ProfilesCard.tsx",
    "../customization/PermissionRulesCard.tsx",
    "../customization/McpServersSettings.tsx",
    "../automations/AutomationsSettings.tsx",
    "../status-line/StatusLineSettings.tsx",
  ]
    .map((name) => {
      const path = new URL(`./${name}`, import.meta.url);
      try {
        return readFileSync(path, "utf8");
      } catch {
        return "";
      }
    })
    .join("\n");

  it("reads the panel sources", () => {
    expect(panelSource.length).toBeGreaterThan(1000);
  });

  it("names a row that actually exists for every searchable setting", () => {
    const missing = SETTINGS_SEARCH_ITEMS.filter((item) => !panelSource.includes(item.title));
    expect(missing.map((item) => `${item.section}: ${item.title}`)).toEqual([]);
  });

  it("finds a heading's own rows by the heading", () => {
    const labels = new Set(SETTINGS_SEARCH_ITEMS.map((item) => item.title));
    const checked: string[] = [];
    for (const part of panelSource.split(/(?=<h3>)/u).slice(1)) {
      const heading = /^<h3>([^<{]+)<\/h3>/u.exec(part)?.[1]?.trim();
      // The rows of a heading end with the component it is in.
      const own = part.split(/\n(?:export )?function /u)[0]!;
      const rows = [...own.matchAll(/<SettingRow\s+label="([^"]+)"/gu)].map((row) => row[1]!).filter((label) => labels.has(label));
      if (!heading || !rows.length) continue;
      checked.push(heading);
      expect(searchSettings(heading).map((item) => item.title), heading).toEqual(expect.arrayContaining(rows));
    }
    expect(checked).toEqual(expect.arrayContaining(["Notifications", "Diffs", "Commits and branches", "Text and layout", "New conversations", "Pull requests", "System"]));
    expect(searchSettings("commits").map((item) => item.title)).toEqual(expect.arrayContaining(["Branch prefix", "Force push with lease", "Commit instructions"]));
    expect(searchSettings("new conversations").map((item) => item.title)).toContain("Where agents run");
  });

  it("puts a row named by the words before the rows under a heading that has them", () => {
    const titles = searchSettings("notifications").map((item) => item.title);
    expect(titles[0]).toBe("In-app notifications");
    expect(titles).toEqual(expect.arrayContaining(["Notify me", "Dock badge"]));
  });

  it("finds the words people actually type", () => {
    expect(searchSettings("model").map((item) => item.title)).toContain("Default agent");
    expect(searchSettings("terminal").map((item) => item.title)).toContain("Code font");
    expect(searchSettings("theme")[0]?.title).toBe("Theme");
  });

  it("tags every keyed row with the same key, so its provenance chip and @modified agree", () => {
    const untagged = SETTINGS_SEARCH_ITEMS.filter((item) => item.key && !panelSource.includes(`setting="${item.key}"`));
    expect(untagged.map((item) => `${item.title}: ${item.key}`)).toEqual([]);
    for (const item of SETTINGS_SEARCH_ITEMS) if (item.key) expect(Object.keys(SETTINGS_SCHEMA), item.title).toContain(item.key);
  });

  it("finds a section by its own name", () => {
    const [first] = searchSettings("appearance");
    expect(first).toMatchObject({ title: "Appearance", section: "appearance" });
    expect(searchSettings("shortcuts").filter((item) => item.title === "Shortcuts")).toHaveLength(1);
  });
});

describe("@modified", () => {
  const modified = new Set(["diffLayout", "transcriptWidth", "permissions"]);

  it("lists every row a settings file set, in panel order", () => {
    expect(searchSettings("@modified", 8, modified).map((item) => item.title)).toEqual(["Conversation width", "Diff layout"]);
  });

  it("narrows by the words after it, and starts working before it is fully typed", () => {
    expect(searchSettings("@modified diff", 8, modified).map((item) => item.title)).toEqual(["Diff layout"]);
    expect(searchSettings("@mod", 8, modified)).toHaveLength(2);
  });

  it("finds nothing when no file set anything", () => {
    expect(searchSettings("@modified")).toEqual([]);
  });
});
