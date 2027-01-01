import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { ActionMenuIcon, ActionMenuItem, MenuAnchor } from "../../lib/action-menu";
import {
  estimateMenuSize,
  nextSelectableIndex,
  placeActionMenu,
  scrollMovesAnchor,
  selectableMenuItems,
  typeaheadMenuIndex,
} from "../../lib/action-menu";
import { VisibleText } from "../harness/ApprovalDetails";
import { originToward } from "../../lib/floating-placement";
import { captureOpener, returnFocus } from "../../lib/focus-return";
import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BookmarkIcon,
  HashIcon,
  PauseIcon,
  PlayIcon,
  VolumeIcon,
  BellIcon,
  BellOffIcon,
  CopyIcon,
  EyeIcon,
  FileIcon,
  FolderIcon,
  FolderPlusIcon,
  GitBranchIcon,
  HistoryIcon,
  MessageSquareIcon,
  GitMergeIcon,
  LinkIcon,
  ExternalLinkIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  RefreshIcon,
  SettingsIcon,
  StarIcon,
  TrashIcon,
  CheckIcon,
  ClockIcon,
  DotIcon,
} from "./icons";

export const ACTION_ICONS: Record<ActionMenuIcon, typeof PencilIcon> = {
  pencil: PencilIcon,
  pin: PinIcon,
  "pin-off": PinOffIcon,
  refresh: RefreshIcon,
  archive: ArchiveIcon,
  trash: TrashIcon,
  plus: PlusIcon,
  folder: FolderIcon,
  copy: CopyIcon,
  settings: SettingsIcon,
  star: StarIcon,
  "star-off": StarIcon,
  bell: BellIcon,
  "bell-off": BellOffIcon,
  branch: GitBranchIcon,
  "folder-plus": FolderPlusIcon,
  file: FileIcon,
  eye: EyeIcon,
  message: MessageSquareIcon,
  history: HistoryIcon,
  merge: GitMergeIcon,
  link: LinkIcon,
  external: ExternalLinkIcon,
  pause: PauseIcon,
  play: PlayIcon,
  volume: VolumeIcon,
  tag: HashIcon,
  bookmark: BookmarkIcon,
  check: CheckIcon,
  clock: ClockIcon,
  dot: DotIcon,
  up: ArrowUpIcon,
  down: ArrowDownIcon,
};

export function ActionMenu({
  items,
  point,
  anchor,
  keyboard,
  onClose,
  onSelect,
}: {
  items: ActionMenuItem[];
  point: { x: number; y: number };
  anchor?: MenuAnchor;
  keyboard?: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const onSelectRef = useRef(onSelect);
  onCloseRef.current = onClose;
  onSelectRef.current = onSelect;
  const estimated = estimateMenuSize(items);
  const [pos, setPos] = useState(() =>
    placeActionMenu({
      menuWidth: estimated.width,
      menuHeight: estimated.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      pointerX: point.x,
      pointerY: point.y,
      anchor,
    }),
  );
  const selectable = selectableMenuItems(items);
  const [activeId, setActiveId] = useState<string | undefined>(
    keyboard ? selectable[0]?.id : undefined,
  );
  const typeahead = useRef({ query: "", at: 0 });
  const menuId = useId();
  const origin = useRef({ point, anchor });
  origin.current = { point, anchor };

  /* Runs before the menu takes focus, and hands it back before anything the choice opened can take it. */
  useLayoutEffect(() => {
    const node = menuRef.current;
    const opener = captureOpener(node);
    return () => returnFocus(opener, node);
  }, []);

  useLayoutEffect(() => {
    const node = menuRef.current;
    if (!node) return;
    const box = node.getBoundingClientRect();
    const placed = placeActionMenu({
      menuWidth: box.width,
      menuHeight: box.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      pointerX: point.x,
      pointerY: point.y,
      anchor,
    });
    setPos(placed);
    /* Grow from the trigger, or from the pointer for a context menu. */
    const from = anchor ?? { left: point.x, right: point.x, top: point.y, bottom: point.y };
    node.style.transformOrigin = originToward(from, { ...placed, width: box.width, height: box.height });
    node.focus({ preventScroll: true });
  }, [anchor, items, point.x, point.y]);

  useEffect(() => {
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      const scroller = target instanceof Element && target !== document.scrollingElement ? target.getBoundingClientRect() : undefined;
      if (!scrollMovesAnchor(scroller, origin.current.point, origin.current.anchor)) return;
      onCloseRef.current();
    };
    const onResize = () => onCloseRef.current();
    /* The next frame first tells of scrolls from before the menu opened, as when a conversation goes to its end. */
    const listening = requestAnimationFrame(() => window.addEventListener("scroll", onScroll, true));
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onResize);
    return () => {
      cancelAnimationFrame(listening);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onResize);
    };
  }, []);

  function activate(id: string) {
    const item = items.find((entry) => entry.id === id);
    if (!item || item.enabled === false) return;
    onSelectRef.current(id);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      onCloseRef.current();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const index = nextSelectableIndex(items, activeId, direction);
      setActiveId(selectable[index]?.id);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setActiveId(selectable[0]?.id);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setActiveId(selectable.at(-1)?.id);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && activeId) {
      event.preventDefault();
      activate(activeId);
      return;
    }
    if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const now = Date.now();
      const query = now - typeahead.current.at > 700 ? event.key : `${typeahead.current.query}${event.key}`;
      typeahead.current = { query, at: now };
      const index = typeaheadMenuIndex(items, query, activeId);
      if (index >= 0) setActiveId(selectable[index]?.id);
    }
  }

  return createPortal(
    <div className="action-menu-layer" role="presentation">
      <div className="action-menu-scrim" onPointerDown={() => onCloseRef.current()} />
      <div
        ref={menuRef}
        className="action-menu"
        role="menu"
        tabIndex={-1}
        aria-activedescendant={activeId ? `${menuId}-${activeId}` : undefined}
        style={{ left: pos.left, top: pos.top }}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {items.map((item) => {
          const Icon = item.checked ? CheckIcon : item.icon ? ACTION_ICONS[item.icon] : undefined;
          const highlighted = item.id === activeId;
          return (
            <div key={item.id}>
              {item.separatorBefore ? <div className="action-menu-sep" role="separator" /> : null}
              <button
                type="button"
                role={item.checked === undefined ? "menuitem" : "menuitemradio"}
                aria-checked={item.checked}
                id={`${menuId}-${item.id}`}
                className={item.destructive ? "danger" : undefined}
                data-highlighted={highlighted ? "true" : undefined}
                disabled={item.enabled === false}
                title={item.title}
                // Not on entering: a menu that opens under a resting pointer has not been pointed at.
                onMouseMove={() => {
                  if (item.enabled !== false) setActiveId(item.id);
                }}
                onClick={() => activate(item.id)}
              >
                {Icon ? (
                  <span className="action-menu-icon">
                    <Icon size={14} />
                  </span>
                ) : items.some((entry) => entry.icon || entry.checked) ? (
                  <span className="action-menu-icon" />
                ) : null}
                {item.detail || item.code ? (
                  <span className="action-menu-text">
                    <span>{item.label}</span>
                    {item.code && <code dir="ltr"><VisibleText text={item.code} /></code>}
                    {item.detail && <small>{item.detail}</small>}
                  </span>
                ) : <span className="truncate">{item.label}</span>}
                {item.shortcut ? <kbd className="action-menu-kbd">{item.shortcut}</kbd> : null}
              </button>
            </div>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}
