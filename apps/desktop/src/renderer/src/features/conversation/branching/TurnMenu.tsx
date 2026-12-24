import { useState } from "react";
import type { ActionMenuItem, MenuAnchor } from "../../../lib/action-menu";
import { copyAnchor } from "../../../lib/action-menu";
import { ActionMenu } from "../../shell/ActionMenu";
import { MoreHorizontalIcon } from "../../shell/icons";

export type TurnAction = "fork" | "fork-worktree" | "restore-files" | "restore-conversation" | "restore-both";

/** Starts a fresh conversation with this prompt as its draft. It changes nothing here, so it is offered while a turn runs and on a read-only device. */
const CONTINUE: ActionMenuItem = { id: "continue", label: "Continue in a new conversation", icon: "message" };

const BRANCH: ActionMenuItem[] = [
  { id: "fork", label: "Fork from here", icon: "branch" },
  { id: "fork-worktree", label: "Fork into a new worktree", icon: "folder-plus" },
  { id: "restore-files", label: "Restore files…", icon: "file", separatorBefore: true },
  { id: "restore-conversation", label: "Restore conversation…", icon: "message" },
  { id: "restore-both", label: "Restore both…", icon: "history" },
];

/** The turn's own menu, on its prompt and its reply: branch from it, go back to it, or take its prompt elsewhere. */
export function TurnMenu({ onAction, onContinue }: { onAction?: (action: TurnAction) => void; onContinue?: () => void }) {
  const [anchor, setAnchor] = useState<MenuAnchor & { keyboard: boolean }>();
  const items = [...(onContinue ? [CONTINUE] : []), ...(onAction ? BRANCH.map((item, index) => index === 0 && onContinue ? { ...item, separatorBefore: true } : item) : [])];
  if (!items.length) return null;
  return (
    <>
      <button
        type="button"
        className="icon-btn"
        title="Turn actions"
        aria-label="Turn actions"
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        onClick={(event) => setAnchor(anchor ? undefined : { ...copyAnchor(event.currentTarget.getBoundingClientRect()), keyboard: event.detail === 0 })}
      >
        <MoreHorizontalIcon size={13} />
      </button>
      {anchor && (
        <ActionMenu
          items={items}
          point={{ x: anchor.left, y: anchor.bottom }}
          anchor={anchor}
          keyboard={anchor.keyboard}
          onClose={() => setAnchor(undefined)}
          onSelect={(id) => { setAnchor(undefined); if (id === "continue") onContinue?.(); else onAction?.(id as TurnAction); }}
        />
      )}
    </>
  );
}
