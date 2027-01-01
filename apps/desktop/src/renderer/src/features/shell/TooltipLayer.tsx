import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * One tooltip for the whole app. Any element with a `title` gets it, on hover
 * after a short delay or at once on keyboard focus, styled like the rest of
 * the interface instead of the system's slow plain-text tip. While it shows,
 * the element's `title` is held aside so the native tip does not appear too,
 * and it is put back as soon as the tooltip goes. A screen reader reads the
 * tooltip in its place, or only its key when the rest is the control's name.
 * Words that are already there in full get no tip, so a title can be set on
 * any text that may be cut short.
 *
 * A trailing shortcut in parentheses, such as "Toggle terminal (⌘J)", is drawn
 * as a key.
 */

const SHOW_DELAY_MS = 450;
/* Moving from one control to the next while a tip is showing switches at once. */
const WARM_MS = 300;
const GAP = 6;
const SHORTCUT = /\s*\(((?:[⌘⌥⌃⇧]|(?:Ctrl|Alt|Shift|Win)\+)[^()]*)\)\s*$/;

interface Tip { text: string; shortcut?: string; x: number; y: number; placement: "below" | "above" | "start"; instant: boolean }

function split(title: string): { text: string; shortcut?: string } {
  const match = SHORTCUT.exec(title);
  return match ? { text: title.slice(0, match.index), shortcut: match[1] } : { text: title };
}

const TIP_ID = "app-tooltip";
const KEY_ID = "app-tooltip-key";

const describedBy = (element: HTMLElement) => (element.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((id) => id && id !== TIP_ID && id !== KEY_ID);

/** Gives a screen reader what the title said while the title is away. */
function speakTip(element: HTMLElement, title: string): void {
  const { text, shortcut } = split(title);
  const name = element.getAttribute("aria-label") ?? element.textContent?.trim();
  const named = name || element.hasAttribute("aria-labelledby") || element.matches("input, textarea, select, img[alt]");
  if (!named) {
    element.dataset.tooltipNamed = "";
    element.setAttribute("aria-label", text);
  }
  const id = named && name !== text ? TIP_ID : shortcut ? KEY_ID : undefined;
  if (id) element.setAttribute("aria-describedby", [...describedBy(element), id].join(" "));
}

function quietTip(element: HTMLElement): void {
  if (element.dataset.tooltipNamed !== undefined) {
    delete element.dataset.tooltipNamed;
    element.removeAttribute("aria-label");
  }
  const rest = describedBy(element);
  if (rest.length) element.setAttribute("aria-describedby", rest.join(" "));
  else element.removeAttribute("aria-describedby");
}

/** Whether none of an element's text is cut. Inline text has no size of its own to tell by. */
const shownWhole = (element: HTMLElement) => element.clientWidth > 0 && element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight;

export function TooltipLayer() {
  const [tip, setTip] = useState<Tip>();
  const tipRef = useRef<HTMLDivElement>(null);
  const owner = useRef<HTMLElement | undefined>(undefined);
  const pending = useRef<HTMLElement | undefined>(undefined);
  const timer = useRef(0);
  const lastHidden = useRef(0);

  useEffect(() => {
    const restore = () => {
      const element = owner.current;
      if (element?.dataset.tooltipTitle !== undefined) {
        // A title set while the tip was showing, such as Pin becoming Unpin, is the current one.
        if (!element.hasAttribute("title")) element.setAttribute("title", element.dataset.tooltipTitle);
        delete element.dataset.tooltipTitle;
        quietTip(element);
      }
      owner.current = undefined;
    };
    const hide = () => {
      window.clearTimeout(timer.current);
      pending.current = undefined;
      if (owner.current) lastHidden.current = Date.now();
      restore();
      setTip(undefined);
    };
    const show = (element: HTMLElement, immediate: boolean) => {
      const title = element.getAttribute("title");
      if (!title?.trim() || (title === element.textContent && shownWhole(element))) return;
      window.clearTimeout(timer.current);
      const warm = Date.now() - lastHidden.current < WARM_MS;
      pending.current = element;
      const open = () => {
        pending.current = undefined;
        if (!element.isConnected) return;
        restore();
        owner.current = element;
        element.dataset.tooltipTitle = title;
        element.removeAttribute("title");
        speakTip(element, title);
        const rect = element.getBoundingClientRect();
        /* A vertical rail asks for the side: below one of its buttons is the next button. */
        if (element.closest("[data-tooltip-side='start']")) {
          setTip({ ...split(title), x: rect.left - GAP, y: rect.top + rect.height / 2, placement: "start", instant: warm });
          return;
        }
        const below = rect.bottom + GAP + 32 < window.innerHeight;
        setTip({ ...split(title), x: rect.left + rect.width / 2, y: below ? rect.bottom + GAP : rect.top - GAP, placement: below ? "below" : "above", instant: warm });
      };
      if (immediate || warm) open();
      else timer.current = window.setTimeout(open, SHOW_DELAY_MS);
    };
    const target = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>("[title]") : null);

    /* A page that changes under a resting pointer enters elements too, and nobody pointed at those. */
    let rested = "";
    const place = (event: PointerEvent) => `${event.clientX},${event.clientY}`;
    const onMove = (event: PointerEvent) => { rested = place(event); };
    const onOver = (event: PointerEvent) => {
      if (event.pointerType === "touch" || (event.isTrusted && place(event) === rested)) return;
      const element = target(event);
      if (element && element !== owner.current) show(element, false);
    };
    const onOut = (event: PointerEvent) => {
      const from = owner.current ?? target(event);
      const to = event.relatedTarget instanceof Node ? event.relatedTarget : null;
      if (from && to && from.contains(to)) return;
      hide();
    };
    /* Focus that comes back from a menu or dialog was not a search for this control, and what it is called may be about to change. */
    let closed = false;
    const onFocus = (event: FocusEvent) => {
      const element = target(event);
      if (element && !closed && element.matches(":focus-visible")) show(element, true);
    };
    /* Only a scroll that moves the control under the tip; a transcript following a reply does not. */
    const onScroll = (event: Event) => {
      const element = owner.current ?? pending.current;
      if (!element || !(event.target instanceof Node) || event.target.contains(element)) hide();
    };
    const onKey = (event: KeyboardEvent) => {
      closed = ["Enter", " ", "Escape"].includes(event.key);
      // Typing elsewhere is done with the control, and the tip may be over what is being typed.
      const element = owner.current ?? pending.current;
      if (event.key === "Escape" || (element && !(event.target instanceof Node && element.contains(event.target)))) hide();
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", hide);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  /* Keep the tip inside the window once its width is known, before it paints. */
  useLayoutEffect(() => {
    const node = tipRef.current;
    if (!node || !tip) return;
    const width = node.offsetWidth;
    const left = Math.min(Math.max(8, tip.x - (tip.placement === "start" ? width : width / 2)), window.innerWidth - width - 8);
    node.style.left = `${left}px`;
  }, [tip]);

  if (!tip) return null;
  return (
    <div
      ref={tipRef}
      id={TIP_ID}
      role="tooltip"
      className="app-tooltip"
      data-placement={tip.placement}
      data-instant={tip.instant ? "" : undefined}
      style={{ left: tip.x, top: tip.y }}
    >
      <span>{tip.text}</span>
      {tip.shortcut ? <kbd id={KEY_ID}>{tip.shortcut}</kbd> : null}
    </div>
  );
}
