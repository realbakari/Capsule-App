/** Scripts run in a private world: the page cannot replace our element map. */
export const BROWSER_WORLD = 999;

/** What a person can use, whether the page built it from an element of its own or from a role. */
const USABLE = [
  "a[href]", "button", "input:not([type=hidden])", "select", "textarea", "summary", "area[href]",
  '[contenteditable]:not([contenteditable="false"])', "[onclick]",
  ...["button", "link", "tab", "checkbox", "radio", "switch", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "combobox", "listbox", "slider", "spinbutton", "searchbox", "textbox", "treeitem"]
    .map((role) => `[role="${role}"]`),
].join(",");

export function snapshotScript(snapshotId: string, find = "", after = 0): string {
  return `(() => {
    const nodes = new Map();
    const elements = [];
    const framesNotRead = [];
    const usable = ${JSON.stringify(USABLE)};
    const wanted = ${JSON.stringify(find.trim().toLowerCase())}, after = ${after};
    // Places on the page are counted in the order it is read, so that a later read can go on from one.
    let visited = 0, text = '', truncated = false, next;
    const wants = (...values) => !wanted || values.some((value) => value && value.toLowerCase().includes(wanted));
    const stopAt = (place) => { truncated = true; next = Math.min(next ?? place, place); };
    const styleOf = (el) => (el.ownerDocument.defaultView || window).getComputedStyle(el);
    const visible = (el) => {
      const style = styleOf(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
    };
    const editable = (el) => el.isContentEditable === true;
    const labelFor = (el) => {
      const explicit = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || el.getAttribute('data-placeholder');
      if (explicit) return explicit.slice(0,120);
      // What is written in an editor changes as it is used, so it does not name the editor.
      if (editable(el)) return '';
      const label = el.labels?.[0] || el;
      const texts = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      let result = '', scanned = 0;
      while (texts.nextNode() && ++scanned <= 30 && result.length < 120) result += texts.currentNode.textContent.slice(0,120);
      return result.trim().replace(/\\s+/g,' ').slice(0,120);
    };
    const signature = (el) => JSON.stringify([el.tagName, el.getAttribute('type'), el.getAttribute('href'), labelFor(el)]);
    // A person's card number or one-time code is not read, like a password.
    const secret = (el) => el.type === 'password' || /(^|\\s)(cc-|one-time-code|current-password|new-password)/.test(el.getAttribute('autocomplete') || '');
    const valueOf = (el) => {
      if (secret(el)) return undefined;
      if (editable(el)) return (el.innerText || '').trim().slice(0,200);
      if (el.tagName === 'SELECT') return (el.selectedOptions[0]?.label || '').slice(0,200);
      if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox','radio','button','submit','reset','image','file'].includes(el.type))) return el.value.slice(0,200);
      return undefined;
    };
    const either = (own, aria) => typeof own === 'boolean' ? own : aria === 'true' ? true : aria === 'false' ? false : undefined;
    // Something the page made clickable without saying so: the pointer changes over it, and nothing inside is usable itself.
    const madeClickable = (el) => {
      if (styleOf(el).cursor !== 'pointer' || (el.parentElement && styleOf(el.parentElement).cursor === 'pointer')) return false;
      return !el.control && !el.querySelector(usable) && !el.closest(usable) && Boolean(labelFor(el));
    };
    const add = (value) => {
      text += value;
      if (text.length > 20000) { text = text.slice(0, 20000); stopAt(visited - 1); }
    };
    // A frame from another site, or one the page locked down, cannot be read from here.
    const enterFrame = (frame, depth) => {
      let inside;
      try { inside = frame.contentDocument; } catch { inside = null; }
      // A frame still loading, or one that failed to, holds an empty page in place of its own.
      if (inside?.URL === 'about:blank' && /^https?:/i.test(frame.src) && !frame.hasAttribute('srcdoc')) inside = null;
      if (inside) { walk(inside.body || inside.documentElement, depth + 1); return; }
      let origin = 'another site';
      try { const from = new URL(frame.src).origin; if (from !== 'null') origin = from.slice(0, 256); } catch { /* It stays unnamed. */ }
      if (framesNotRead.length < 20) framesNotRead.push(origin); else truncated = true;
      add('[frame not read: ' + origin + ']\\n');
    };
    const walk = (root, depth) => {
    if (!root) return;
    if (depth > 12) { truncated = true; return; }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (++visited > after + (wanted ? 100000 : 5000)) { stopAt(visited - 1); break; }
      const node = walker.currentNode, past = visited <= after;
      if (node.nodeType === Node.TEXT_NODE) {
        if (past || !wants(node.textContent)) continue;
        const parent = node.parentElement || node.getRootNode().host;
        if (parent && !parent.closest('script,style,noscript,textarea,[type="password"]') && visible(parent)) {
          add((node.textContent || '').slice(0, 2000) + '\\n');
        }
        continue;
      }
      const el = node;
      if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
      if (el.matches('iframe,frame')) { if (visible(el)) enterFrame(el, depth); continue; }
      if (past || el.matches('script,style,noscript') || !visible(el) || !(el.matches(usable) || madeClickable(el))) continue;
      if (!wants(labelFor(el), valueOf(el), el.getAttribute('href'))) continue;
      if (elements.length >= 200) { stopAt(visited - 1); continue; }
      const ref = elements.length + 1;
      nodes.set(ref, { element: el, signature: signature(el) });
      const toggles = el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio');
      elements.push({ ref, at: visited, tag: el.tagName.toLowerCase(), type: el.getAttribute('type'), role: el.getAttribute('role') || undefined,
        label: labelFor(el),
        disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
        value: valueOf(el), checked: either(toggles ? el.checked : undefined, el.getAttribute('aria-checked')),
        selected: either(undefined, el.getAttribute('aria-selected')), expanded: either(undefined, el.getAttribute('aria-expanded')),
        href: el.tagName === 'A' ? (el.getAttribute('href') || '').slice(0,1024) : undefined,
        options: el.tagName === 'SELECT' ? [...el.options].slice(0,30).map(option => ({ value: option.value.slice(0,120), label: option.label.slice(0,120), disabled: option.disabled })) : undefined });
    }
    };
    walk(document.body || document.documentElement, 0);
    globalThis.__capsuleSnapshot = { id: ${JSON.stringify(snapshotId)}, url: location.href, nodes, signature };
    const page = document.scrollingElement || document.documentElement;
    return { snapshotId: ${JSON.stringify(snapshotId)}, url: location.href.slice(0,2048), title: document.title.slice(0,512), text, elements, framesNotRead, truncated, next,
      scroll: { top: Math.round(page.scrollTop), viewHeight: innerHeight, viewWidth: innerWidth, pageHeight: page.scrollHeight } };
  })()`;
}

export const PRESS_MODIFIERS = ["Shift", "Control", "Alt", "Meta"] as const;
export type PressModifier = typeof PRESS_MODIFIERS[number];

export interface BrowserAction {
  action: "click" | "type" | "select" | "focus" | "hover" | "drag" | "box";
  snapshotId: string;
  ref: number;
  text?: string;
  /** Click: with the right button, or twice. */
  button?: "left" | "right";
  double?: boolean;
  /** Drag: the element to drop on. */
  toRef?: number;
}

/** Finds an element of the snapshot, and the point where it is really what is under the pointer. */
const FIND = `
    const state = globalThis.__capsuleSnapshot;
    const find = (ref) => {
      const entry = state?.id === input.snapshotId && state.url === location.href ? state.nodes.get(ref) : undefined;
      const el = entry?.element;
      if (!el || !el.isConnected || !el.ownerDocument.defaultView) throw new Error('Stale element reference. Take a new browser_snapshot.');
      if (entry.signature !== state.signature(el)) throw new Error('The element changed since the snapshot. Take a new browser_snapshot.');
      return el;
    };
    // In each shadow tree and frame around it, the element has to be what is on top at that point.
    const place = (el) => {
      const rect = el.getBoundingClientRect();
      const style = el.ownerDocument.defaultView.getComputedStyle(el);
      if (!rect.width || !rect.height || style.visibility === 'hidden') return undefined;
      const inner = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      let node = el, { x, y } = inner, under;
      for (;;) {
        const root = node.getRootNode();
        const hit = root.elementFromPoint?.(x, y);
        if (!hit || !(node === hit || node.contains(hit))) return undefined;
        under ??= hit;
        if (root.host) { node = root.host; continue; }
        const frame = root.defaultView?.frameElement;
        if (!frame) return root === document ? { under, inner, x, y } : undefined;
        const box = frame.getBoundingClientRect(), pad = frame.ownerDocument.defaultView.getComputedStyle(frame);
        const scale = (size, own) => own ? size / own : 1;
        x = box.left + (frame.clientLeft + parseFloat(pad.paddingLeft) + x) * scale(box.width, frame.offsetWidth);
        y = box.top + (frame.clientTop + parseFloat(pad.paddingTop) + y) * scale(box.height, frame.offsetHeight);
        node = frame;
      }
    };
    const reach = (el) => {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const at = place(el);
      if (!at) throw new Error('The element is hidden or covered. Take a new snapshot.');
      return at;
    };`;

/*
 * A press in the page itself, with every event a mouse makes. Menus open on
 * the pointer going down, which el.click() leaves out. A real mouse press on
 * a page in the panel would also take the cursor out of the message a person
 * is writing beside it.
 */
const PRESS = `
    const mouse = (target, type, point, extra = {}) => {
      const view = target.ownerDocument.defaultView;
      const pointer = type.startsWith('pointer');
      const init = { bubbles: true, cancelable: true, composed: true, view, clientX: point.x, clientY: point.y, screenX: point.x, screenY: point.y, ...extra };
      return target.dispatchEvent(pointer ? new view.PointerEvent(type, { pointerId: 1, pointerType: 'mouse', isPrimary: true, pressure: init.buttons ? 0.5 : 0, ...init }) : new view.MouseEvent(type, init));
    };
    const over = (target, point, extra) => { for (const type of ['pointerover', 'mouseover', 'pointermove', 'mousemove']) mouse(target, type, point, extra); };
    const press = (el, target, point, right, detail) => {
      const button = right ? 2 : 0, buttons = right ? 2 : 1;
      mouse(target, 'pointerdown', point, { button, buttons });
      if (mouse(target, 'mousedown', point, { button, buttons, detail })) {
        const field = target.closest('a[href],button,input,select,textarea,summary,[tabindex],[contenteditable]') || el;
        field.focus({ preventScroll: true });
      }
      if (right) mouse(target, 'contextmenu', point, { button, buttons });
    };
    const release = (target, point, right, detail) => {
      const button = right ? 2 : 0;
      mouse(target, 'pointerup', point, { button, buttons: 0 });
      mouse(target, 'mouseup', point, { button, buttons: 0, detail });
    };`;

export function actionScript(input: BrowserAction): string {
  // The deadline also prevents a queued script acting much later on a busy page.
  return `(async () => {
    if (Date.now() > ${Date.now() + 10_000}) throw new Error('Browser action expired. Take a new snapshot.');
    const input = ${JSON.stringify(input)};${FIND}${PRESS}
    // A page not made for a phone is laid out wide and then shrunk to fit one.
    const seen = visualViewport, view = { width: seen.width * seen.scale, height: seen.height * seen.scale };
    const shown = ({ x, y }) => ({ x: (x - seen.offsetLeft) * seen.scale, y: (y - seen.offsetTop) * seen.scale });
    const el = find(input.ref);
    if (input.action === 'box') {
      reach(el);
      const box = el.getBoundingClientRect();
      if (el.ownerDocument !== document) throw new Error('Take a picture of the whole page: this element is inside a frame.');
      return { ...shown({ x: box.left, y: box.top }), width: box.width * seen.scale, height: box.height * seen.scale, view };
    }
    if (input.action === 'hover') return { ...shown(reach(el)), ...view };
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') throw new Error('This element is disabled or read-only.');
    if (el.matches('input[type="password"],input[type="file"]')) throw new Error('Password entry and file uploads require the person using Capsule.');
    const at = reach(el), spot = { ...shown(at), ...view };
    if (input.action === 'click') {
      if (at.under.closest('a[download]') || el.closest('a[download]')) throw new Error('Downloads require the person using Capsule.');
      const right = input.button === 'right';
      over(at.under, at.inner);
      for (let detail = 1; detail <= (input.double ? 2 : 1); detail++) {
        press(el, at.under, at.inner, right, detail);
        release(at.under, at.inner, right, detail);
        if (right || !at.under.isConnected) break;
        mouse(at.under, 'click', at.inner, { detail });
        if (detail === 2) mouse(at.under, 'dblclick', at.inner, { detail });
      }
    } else if (input.action === 'drag') {
      const to = find(input.toRef);
      if (to.ownerDocument !== el.ownerDocument) throw new Error('Both elements have to be in the same frame.');
      const end = to.getBoundingClientRect();
      const goal = { x: end.left + end.width / 2, y: end.top + end.height / 2 };
      const root = el.ownerDocument, view = root.defaultView;
      if (goal.x < 0 || goal.y < 0 || goal.x > view.innerWidth || goal.y > view.innerHeight) throw new Error('Both elements have to be on screen at once. Scroll, or make the page larger with browser_view, then take a new snapshot.');
      const under = (point) => root.elementFromPoint(point.x, point.y) || root.body;
      const pause = (ms) => new Promise((done) => setTimeout(done, ms));
      over(at.under, at.inner);
      press(el, at.under, at.inner, false, 1);
      // Some pages only take hold after the press has lasted a moment.
      await pause(60);
      const source = at.under.closest('[draggable="true"]');
      const data = source && new view.DataTransfer();
      const drag = (target, type, point) => target.dispatchEvent(new view.DragEvent(type, { bubbles: true, cancelable: type !== 'dragend' && type !== 'dragleave', composed: true, view, dataTransfer: data, clientX: point.x, clientY: point.y }));
      const native = source ? drag(source, 'dragstart', at.inner) : false;
      let last, accepted = false;
      for (let step = 1; step <= 12; step++) {
        const point = { x: at.inner.x + (goal.x - at.inner.x) * step / 12, y: at.inner.y + (goal.y - at.inner.y) * step / 12 };
        const target = under(point);
        if (native) {
          if (target !== last) { drag(target, 'dragenter', point); if (last) drag(last, 'dragleave', point); last = target; }
          accepted = !drag(target, 'dragover', point);
        } else for (const type of ['pointermove', 'mousemove']) mouse(target, type, point, { buttons: 1 });
        await pause(16);
      }
      if (native) { if (accepted) drag(under(goal), 'drop', goal); drag(source, 'dragend', goal); if (!accepted) throw new Error('Nothing took the item there. Take a new snapshot to see what changed.'); }
      else release(under(goal), goal, false, 1);
    } else if (input.action === 'focus') {
      el.focus();
      if (el.getRootNode().activeElement !== el) throw new Error('This element could not receive keyboard focus.');
    } else if (input.action === 'select') {
      if (!el.matches('select')) throw new Error('Choose a select element from the snapshot. For a menu the page made itself, click it open, then click the option.');
      const options = [...el.options].filter((option) => !option.disabled);
      const option = options.find((item) => item.value === input.text) || options.find((item) => item.label.trim() === input.text.trim());
      if (!option) throw new Error('No enabled option has that value or label. Options: ' + (options.slice(0, 50).map((item) => item.label.trim().slice(0, 60)).join(', ') || 'none') + (options.length > 50 ? ', and ' + (options.length - 50) + ' more' : '') + '.');
      if (el.multiple) option.selected = true; else el.value = option.value;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el.isContentEditable) {
      el.focus();
      const own = el.ownerDocument, chosen = own.getSelection();
      chosen.selectAllChildren(el);
      // The page sees the same events as for typing, so its editor keeps its own copy right.
      if (!own.execCommand(input.text ? 'insertText' : 'delete', false, input.text)) throw new Error('The editor did not take the text.');
    } else {
      if (el.readOnly) throw new Error('This element is disabled or read-only.');
      if (!el.matches('textarea') && !(el.matches('input') && !['checkbox','radio','button','submit','reset','image','hidden'].includes(el.type))) throw new Error('Choose a text input, textarea or editor.');
      el.focus();
      // An element inside a frame belongs to that frame's own classes.
      const own = el.ownerDocument.defaultView;
      const proto = el.matches('textarea') ? own.HTMLTextAreaElement.prototype : own.HTMLInputElement.prototype;
      const { text } = input, before = el.value;
      const set = (value) => Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      set(text);
      if (text && !el.value) { set(before); throw new Error('A ' + el.type + ' field does not take that. Dates are written 2026-01-31, times 14:30 and colors #336699.'); }
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return spot;
  })()`;
}

/** A key the page listens for itself, sent within the page so that it never reaches Capsule's own shortcuts. */
export function shortcutScript(key: string, modifiers: readonly PressModifier[]): string {
  return `(() => {
    let at = document.activeElement;
    for (;;) {
      if (at?.shadowRoot?.activeElement) { at = at.shadowRoot.activeElement; continue; }
      let inside; try { inside = at?.matches('iframe,frame') ? at.contentDocument : undefined; } catch { inside = undefined; }
      if (!inside) break;
      at = inside.activeElement || inside.body;
    }
    at ||= document.body;
    if (at.matches?.('input[type="password"]')) throw new Error('Password entry requires the person using Capsule.');
    const key = ${JSON.stringify(key)}, on = ${JSON.stringify(modifiers)};
    const code = /^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : /^[0-9]$/.test(key) ? 'Digit' + key : key === ' ' ? 'Space' : key === '/' ? 'Slash' : key.length > 1 ? key : '';
    const init = { key, code, bubbles: true, cancelable: true, composed: true, view: at.ownerDocument.defaultView,
      shiftKey: on.includes('Shift'), ctrlKey: on.includes('Control'), altKey: on.includes('Alt'), metaKey: on.includes('Meta') };
    const taken = !at.dispatchEvent(new KeyboardEvent('keydown', init));
    at.dispatchEvent(new KeyboardEvent('keyup', init));
    return taken;
  })()`;
}

/** Scrolls what the element is in, or the page. An app whose page never scrolls has one main area that does. */
export function scrollScript(input: { snapshotId?: string; ref?: number; deltaX: number; deltaY: number }): string {
  return `(() => {
    const input = ${JSON.stringify(input)};${FIND}
    const page = document.scrollingElement || document.documentElement;
    const room = (el) => {
      const style = (el.ownerDocument.defaultView || window).getComputedStyle(el), root = el === page;
      const can = (flow, size, seen) => size > seen + 1 && (root ? flow !== 'hidden' : /auto|scroll|overlay/.test(flow));
      return (input.deltaY && can(style.overflowY, el.scrollHeight, el.clientHeight)) || (input.deltaX && can(style.overflowX, el.scrollWidth, el.clientWidth));
    };
    const around = (from) => { for (let el = from; el; el = el.parentElement || el.getRootNode().host) if (room(el)) return el; };
    const area = input.ref ? around(find(input.ref)) || page : room(page) ? page : around(document.elementFromPoint(innerWidth / 2, innerHeight / 2)) || page;
    const before = [area.scrollLeft, area.scrollTop];
    area.scrollBy({ left: input.deltaX, top: input.deltaY, behavior: 'instant' });
    return { moved: before[0] !== area.scrollLeft || before[1] !== area.scrollTop, end: area.scrollTop + area.clientHeight >= area.scrollHeight - 1, start: area.scrollTop <= 0 };
  })()`;
}

/** Whether the page shows some text and no longer shows another, in its own parts and same-site frames too. */
export function shownScript(text: string | undefined, gone: string | undefined): string {
  return `(() => {
    let budget = 5000;
    const read = (root) => {
      let all = root.body ? root.body.innerText : [...root.children].map((el) => el.innerText || '').join('\\n');
      for (const el of root.querySelectorAll('*')) {
        if (--budget < 0) break;
        if (el.shadowRoot) all += '\\n' + read(el.shadowRoot);
        if (el.matches('iframe,frame') && el.getClientRects().length) { try { if (el.contentDocument) all += '\\n' + read(el.contentDocument); } catch { /* Another site's. */ } }
      }
      return all;
    };
    const flat = (value) => value.replace(/\\s+/g, ' ').toLowerCase();
    const seen = flat(read(document)), text = ${JSON.stringify(text ?? null)}, gone = ${JSON.stringify(gone ?? null)};
    return (text === null || seen.includes(flat(text))) && (gone === null || !seen.includes(flat(gone)));
  })()`;
}
