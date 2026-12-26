/** Scripts run in a private world: the page cannot replace our element map. */
export const BROWSER_WORLD = 999;

export function snapshotScript(snapshotId: string): string {
  return `(() => {
    const nodes = new Map();
    const elements = [];
    const framesNotRead = [];
    let visited = 0, text = '', truncated = false;
    const visible = (el) => {
      const style = (el.ownerDocument.defaultView || window).getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
    };
    const labelFor = (el) => {
      const explicit = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder');
      if (explicit) return explicit.slice(0,120);
      const label = el.labels?.[0] || el;
      const texts = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      let result = '', scanned = 0;
      while (texts.nextNode() && ++scanned <= 30 && result.length < 120) result += texts.currentNode.textContent.slice(0,120);
      return result.trim().replace(/\\s+/g,' ').slice(0,120);
    };
    const signature = (el) => JSON.stringify([el.tagName, el.getAttribute('type'), el.getAttribute('href'), labelFor(el)]);
    const add = (value) => {
      text += value;
      if (text.length > 20000) { text = text.slice(0, 20000); truncated = true; }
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
      if (++visited > 5000) { truncated = true; break; }
      const node = walker.currentNode;
      if (node.nodeType === Node.TEXT_NODE) {
        const parent = node.parentElement || node.getRootNode().host;
        if (parent && !parent.closest('script,style,noscript,textarea,[type="password"]') && visible(parent)) {
          add((node.textContent || '').slice(0, 2000) + '\\n');
        }
        continue;
      }
      const el = node;
      if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
      if (el.matches('iframe,frame')) { if (visible(el)) enterFrame(el, depth); continue; }
      if (!el.matches('a[href],button,input,select,textarea,[role="button"],[role="link"],[role="tab"],[contenteditable="true"]') || !visible(el)) continue;
      if (elements.length >= 200) { truncated = true; continue; }
      const ref = elements.length + 1;
      nodes.set(ref, { element: el, signature: signature(el) });
      const label = labelFor(el);
      elements.push({ ref, tag: el.tagName.toLowerCase(), type: el.getAttribute('type'),
        label: label.trim().replace(/\\s+/g, ' ').slice(0,120),
        disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
        href: el.tagName === 'A' ? (el.getAttribute('href') || '').slice(0,1024) : undefined,
        options: el.tagName === 'SELECT' ? [...el.options].slice(0,30).map(option => ({ value: option.value.slice(0,120), label: option.label.slice(0,120), disabled: option.disabled })) : undefined });
    }
    };
    walk(document.body || document.documentElement, 0);
    globalThis.__capsuleSnapshot = { id: ${JSON.stringify(snapshotId)}, url: location.href, nodes, signature };
    return { snapshotId: ${JSON.stringify(snapshotId)}, url: location.href.slice(0,2048), title: document.title.slice(0,512), text, elements, framesNotRead, truncated };
  })()`;
}

export interface BrowserAction {
  action: "click" | "type" | "select" | "focus";
  snapshotId: string;
  ref: number;
  text?: string;
}

export function actionScript(input: BrowserAction): string {
  // The deadline also prevents a queued script acting much later on a busy page.
  return `(() => {
    if (Date.now() > ${Date.now() + 10_000}) throw new Error('Browser action expired. Take a new snapshot.');
    const input = ${JSON.stringify(input)};
    const state = globalThis.__capsuleSnapshot;
    const entry = state?.id === input.snapshotId && state.url === location.href ? state.nodes.get(input.ref) : undefined;
    const el = entry?.element;
    if (!el || !el.isConnected || !el.ownerDocument.defaultView) throw new Error('Stale element reference. Take a new browser_snapshot.');
    if (entry.signature !== state.signature(el)) throw new Error('The element changed since the snapshot. Take a new browser_snapshot.');
    if (el.disabled || el.readOnly || el.getAttribute('aria-disabled') === 'true') throw new Error('This element is disabled or read-only.');
    if (el.matches('input[type="password"],input[type="file"]')) throw new Error('Password entry and file uploads require the person using Capsule.');
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const rect = el.getBoundingClientRect();
    const style = el.ownerDocument.defaultView.getComputedStyle(el);
    // In each shadow tree and frame around it, the element has to be what is on top at that point.
    const onTop = () => {
      let node = el, x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      for (;;) {
        const root = node.getRootNode();
        const hit = root.elementFromPoint?.(x, y);
        if (!hit || !(node === hit || node.contains(hit))) return false;
        if (root.host) { node = root.host; continue; }
        const frame = root.defaultView?.frameElement;
        if (!frame) return root === document;
        const box = frame.getBoundingClientRect(), pad = frame.ownerDocument.defaultView.getComputedStyle(frame);
        const scale = (size, own) => own ? size / own : 1;
        x = box.left + (frame.clientLeft + parseFloat(pad.paddingLeft) + x) * scale(box.width, frame.offsetWidth);
        y = box.top + (frame.clientTop + parseFloat(pad.paddingTop) + y) * scale(box.height, frame.offsetHeight);
        node = frame;
      }
    };
    if (!rect.width || !rect.height || style.visibility === 'hidden' || !onTop()) throw new Error('The element is hidden or covered. Take a new snapshot.');
    if (input.action === 'click') {
      if (el.closest('a[download]')) throw new Error('Downloads require the person using Capsule.');
      el.click();
    } else if (input.action === 'focus') {
      el.focus();
      if (el.getRootNode().activeElement !== el) throw new Error('This element could not receive keyboard focus.');
    } else if (input.action === 'select') {
      if (!el.matches('select')) throw new Error('Choose a select element from the snapshot.');
      if (![...el.options].some(option => option.value === input.text && !option.disabled)) throw new Error('No enabled option has that value.');
      el.value = input.text;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      if (!el.matches('textarea') && !(el.matches('input') && ['text','search','email','url','tel','number'].includes(el.type))) throw new Error('Choose a text input or textarea. Rich text editing is not supported.');
      el.focus();
      // An element inside a frame belongs to that frame's own classes.
      const own = el.ownerDocument.defaultView;
      const proto = el.matches('textarea') ? own.HTMLTextAreaElement.prototype : own.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, input.text);
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  })()`;
}
