import { describe, expect, it } from "vitest";
import {
  buildProjectActionMenuItems,
  buildSessionActionMenuItems,
  estimateMenuSize,
  nextSelectableIndex,
  placeActionMenu,
  scrollMovesAnchor,
  selectableMenuItems,
  typeaheadMenuIndex,
} from "./action-menu.js";

describe("buildSessionActionMenuItems", () => {
  it("offers an archived conversation Restore, what reads it, and Delete", () => {
    const state = { pinned: true, archived: true, hasFolder: true, branch: "fix/a", desktop: true, handoff: true, move: { up: true, down: true },
      share: { exportOffered: true, shareOffered: true }, thread: { tags: true, pause: "pause" as const }, triage: { unread: true, canMarkUnread: true, shelf: "active" as const } };
    const items = buildSessionActionMenuItems(state);
    expect(items.map((item) => item.id)).toEqual(["restore", "export-markdown", "copy-markdown", "copy-link", "copy-branch", "open-folder", "copy-path", "delete"]);
    expect(items[0]!.separatorBefore).toBeFalsy();
    expect(buildSessionActionMenuItems({ ...state, readOnly: true }).map((item) => item.id)).toEqual(["copy-markdown", "copy-branch", "copy-path"]);
  });

  it("pins, archives, and marks delete as destructive", () => {
    const items = buildSessionActionMenuItems({ pinned: false });
    expect(items.map((item) => item.id)).toEqual([
      "rename",
      "pin",
      "copy-markdown",
      "archive",
      "delete",
    ]);
    expect(
      buildSessionActionMenuItems({ pinned: false, hasFolder: true }).map((item) => item.id),
    ).toEqual([
      "rename",
      "pin",
      "copy-markdown",
      "open-folder",
      "copy-path",
      "archive",
      "delete",
    ]);
    expect(items.find((item) => item.id === "archive")?.separatorBefore).toBe(true);
    expect(items.at(-1)).toMatchObject({ id: "delete", destructive: true });
  });

  it("offers export, copy and share links only where each can work", () => {
    const ids = (share?: { exportOffered: boolean; shareOffered: boolean }) => buildSessionActionMenuItems({ pinned: false, ...(share ? { share } : {}) }).map((item) => item.id);
    expect(ids()).toContain("copy-markdown");
    expect(ids()).not.toContain("export-markdown");
    expect(ids()).not.toContain("copy-link");
    expect(buildSessionActionMenuItems({ pinned: false, desktop: true }).map((item) => item.id)).toEqual(expect.arrayContaining(["copy-link", "elsewhere"]));
    expect(ids()).not.toContain("elsewhere");
    expect(ids({ exportOffered: true, shareOffered: true })).toEqual(expect.arrayContaining(["export-markdown", "copy-markdown", "share-link"]));
    expect(ids({ exportOffered: false, shareOffered: false })).toEqual(expect.arrayContaining(["copy-markdown"]));
    expect(ids({ exportOffered: false, shareOffered: false })).not.toContain("share-link");
  });

  it("leads with triage on the desktop and swaps each action for its way back", () => {
    const fresh = buildSessionActionMenuItems({ pinned: false, triage: { unread: false, canMarkUnread: true, shelf: "active" } });
    expect(fresh.slice(0, 4).map((item) => item.id)).toEqual(["mark-unread", "settle", "snooze", "mute"]);
    const shelved = buildSessionActionMenuItems({ pinned: false, triage: { unread: true, canMarkUnread: true, shelf: "settled", muted: true } });
    expect(shelved.slice(0, 4).map((item) => item.id)).toEqual(["mark-read", "unsettle", "snooze", "unmute"]);
    const snoozed = buildSessionActionMenuItems({ pinned: false, triage: { unread: false, canMarkUnread: false, shelf: "snoozed" } });
    expect(snoozed.slice(0, 3).map((item) => [item.id, item.enabled])).toEqual([["mark-unread", false], ["settle", undefined], ["wake", undefined]]);
    expect(buildSessionActionMenuItems({ pinned: false, branch: "feat/x" }).map((item) => item.id)).toContain("copy-branch");
  });

  it("swaps pin for unpin", () => {
    expect(buildSessionActionMenuItems({ pinned: true }).map((item) => item.id)).toContain("unpin");
  });

  it("offers a pinned conversation its moves, each off at its end of the list", () => {
    const items = buildSessionActionMenuItems({ pinned: true, move: { up: false, down: true } });
    expect(items.filter((item) => item.id.startsWith("move-")).map((item) => [item.id, item.enabled])).toEqual([["move-up", false], ["move-down", true]]);
    expect(buildSessionActionMenuItems({ pinned: true }).some((item) => item.id.startsWith("move-"))).toBe(false);
    const project = buildProjectActionMenuItems({ hasFolder: true, canDelete: true, canRename: true, move: { up: true, down: false } });
    expect(project.filter((item) => item.id.startsWith("move-")).map((item) => [item.id, item.enabled])).toEqual([["move-up", true], ["move-down", false]]);
  });

  it("leaves a read-only device only the items that copy", () => {
    const items = buildSessionActionMenuItems({ pinned: false, hasFolder: true, share: { exportOffered: false, shareOffered: false }, readOnly: true });
    expect(items.map((item) => item.id)).toEqual(["copy-markdown", "copy-path"]);
    expect(items[0]!.separatorBefore).toBeFalsy();
  });
});

describe("buildProjectActionMenuItems", () => {
  it("gates folder actions and delete", () => {
    const items = buildProjectActionMenuItems({
      hasFolder: false,
      canDelete: false,
      canRename: false,
    });
    expect(items.find((item) => item.id === "rename")?.enabled).toBe(false);
    expect(items.find((item) => item.id === "open-folder")?.enabled).toBe(false);
    expect(items.find((item) => item.id === "copy-path")?.enabled).toBe(false);
    expect(items.find((item) => item.id === "delete")?.enabled).toBe(false);
    expect(items.find((item) => item.id === "new-conversation")?.enabled).not.toBe(false);
    expect(items.find((item) => item.id === "change-folder")?.enabled).not.toBe(false);
    expect(items.find((item) => item.id === "add-folder")?.enabled).not.toBe(false);
  });

  it("enables folder actions when a path exists", () => {
    const items = buildProjectActionMenuItems({
      hasFolder: true,
      canDelete: true,
      canRename: true,
    });
    expect(items.find((item) => item.id === "open-folder")?.enabled).not.toBe(false);
    expect(items.find((item) => item.id === "delete")?.destructive).toBe(true);
  });

  it("offers Revoke for a trusted folder, Trust for one waiting on it, and neither when unknown", () => {
    const ids = (trust?: "trusted" | "untrusted") =>
      buildProjectActionMenuItems({ hasFolder: true, canDelete: true, canRename: true, trust }).map((item) => item.id);
    expect(ids("trusted")).toContain("revoke-trust");
    expect(ids("trusted")).not.toContain("trust");
    expect(ids("untrusted")).toContain("trust");
    expect(ids(undefined).filter((id) => id.includes("trust"))).toEqual([]);
  });
});

describe("menu keyboard helpers", () => {
  it("skips disabled items when moving", () => {
    const items = buildProjectActionMenuItems({
      hasFolder: false,
      canDelete: false,
      canRename: false,
    });
    const selectable = selectableMenuItems(items);
    // Settings stays reachable even for a project that cannot be renamed or
    // deleted: it is where the folder and the defaults are set.
    expect(selectable.map((item) => item.id)).toEqual([
      "settings",
      "new-conversation",
      "change-folder",
      "add-folder",
    ]);
    expect(nextSelectableIndex(items, undefined, 1)).toBe(0);
  });

  it("typeahead jumps to the next matching label", () => {
    const items = buildSessionActionMenuItems({ pinned: false });
    const index = typeaheadMenuIndex(items, "d");
    expect(selectableMenuItems(items)[index]?.id).toBe("delete");
  });
});

describe("placeActionMenu", () => {
  it("aligns an anchored menu to the trigger and flips when it would overflow", () => {
    const placed = placeActionMenu({
      menuWidth: 200,
      menuHeight: 180,
      viewportWidth: 1280,
      viewportHeight: 220,
      pointerX: 40,
      pointerY: 40,
      anchor: { left: 20, top: 40, right: 44, bottom: 56 },
    });
    expect(placed.top).toBeLessThan(56);
    expect(placed.left + 200).toBeLessThanOrEqual(1280 - 8);
  });

  it("keeps a menu beside the thing its button acts on", () => {
    const at = { menuWidth: 200, menuHeight: 180, viewportWidth: 1000, viewportHeight: 800, pointerX: 360, pointerY: 580 };
    const anchor = { left: 360, top: 560, right: 384, bottom: 584 };
    expect(placeActionMenu({ ...at, anchor }).left).toBe(184);
    expect(placeActionMenu({ ...at, anchor: { ...anchor, align: "start" } }).left).toBe(360);
    expect(placeActionMenu({ ...at, anchor: { ...anchor, left: 900, right: 924, align: "start" } }).left).toBe(792);
  });

  it("flips a pointer menu into the viewport near the bottom-right", () => {
    const placed = placeActionMenu({
      menuWidth: 220,
      menuHeight: 200,
      viewportWidth: 400,
      viewportHeight: 300,
      pointerX: 390,
      pointerY: 280,
    });
    expect(placed.left).toBeGreaterThanOrEqual(8);
    expect(placed.top).toBeGreaterThanOrEqual(8);
    expect(placed.left + 220).toBeLessThanOrEqual(392);
    expect(placed.top + 200).toBeLessThanOrEqual(292);
  });

  it("estimates a compact size from the item list", () => {
    const size = estimateMenuSize(buildSessionActionMenuItems({ pinned: false }));
    expect(size.width).toBeGreaterThan(160);
    expect(size.height).toBeGreaterThan(100);
  });
});

it("closes for a scroll that moves its trigger, not for one elsewhere", () => {
  const transcript = { left: 264, right: 1000, top: 52, bottom: 700 };
  const anchor = { left: 200, right: 220, top: 100, bottom: 120 };
  expect(scrollMovesAnchor(transcript, { x: 210, y: 130 }, anchor)).toBe(false);
  expect(scrollMovesAnchor({ left: 0, right: 264, top: 52, bottom: 700 }, { x: 210, y: 130 }, anchor)).toBe(true);
  expect(scrollMovesAnchor(transcript, { x: 400, y: 300 })).toBe(true);
  expect(scrollMovesAnchor(undefined, { x: 0, y: 0 })).toBe(true);
});
