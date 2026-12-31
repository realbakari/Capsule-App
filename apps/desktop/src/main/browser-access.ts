import type { BrowserTarget } from "./browser-tools";

/** A grant belongs to one visible thread, never to the globally focused page. */
export class BrowserAccess {
  private owner?: string;
  private allowed = false;
  private generation = 0;

  constructor(
    private readonly browser: BrowserTarget,
    private readonly background?: (owner: string, harnessId: string) => BrowserTarget | undefined,
    /** Told when an agent is refused, so the window can offer the grant where the person is looking. */
    private readonly refused?: (owner: string) => void,
    /** A private page the agent may open for itself, for the addresses it may go to. */
    private readonly own?: { mayOpen(owner: string, url?: string): boolean; openOwn(owner: string, harnessId: string, url: string): Promise<BrowserTarget> },
  ) {}

  select(owner: string | undefined): void {
    if (owner !== this.owner) { this.allowed = false; this.generation++; }
    this.owner = owner;
  }

  allow(owner: string, allowed: boolean): void {
    if (owner !== this.owner) throw new Error("Open this conversation’s Browser panel first.");
    if (this.allowed !== allowed) this.generation++;
    this.allowed = allowed;
  }

  /**
   * The window's document was replaced, closed or crashed. Its panel is gone
   * without saying so, and the next one shows control as off, so the grant ends
   * here even if the same thread comes back.
   */
  reset(): void { this.owner = undefined; this.allowed = false; this.generation++; }

  revoke(owner: string): void { if (owner === this.owner) { this.allowed = false; this.generation++; } }

  private refuse(owner: string): never {
    this.refused?.(owner);
    throw new Error("Browser access is off for this conversation. Capsule has asked the user to allow it: they can press Allow on the notice, or open the Browser panel, press the shield button and choose Allow agent control. Switching threads or closing the panel ends access. Pages this computer serves, such as http://localhost:3000, need no permission: open one with browser_navigate.");
  }

  target(owner: string, harnessId = ""): BrowserTarget {
    const background = () => this.background?.(owner, harnessId);
    // The page the person lets this agent use comes first. Without one, the agent has its own, or none.
    const usesOwn = () => !background() && !(owner === this.owner && this.allowed) && Boolean(this.own);
    const check = () => {
      const page = background();
      if (page) { page.check?.(); return; }
      if (usesOwn()) return;
      if (owner !== this.owner || !this.allowed) this.refuse(owner);
    };
    const mayGo = (url: string) => { if (this.own && !this.own.mayOpen(owner, url)) this.refuse(owner); };
    return {
      acquire: () => {
        const source = background();
        if (source) return { ...source.acquire?.() ?? source, mayGo };
        if (usesOwn()) {
          let page: BrowserTarget | undefined;
          const lease = () => { if (page) page.check?.(); else check(); };
          return {
            check: lease, contents: () => { lease(); return page?.contents(); }, limits: () => page?.limits?.() ?? "",
            open: async (url) => { lease(); mayGo(url); page = await this.own!.openOwn(owner, harnessId, url); return page.contents(); },
          };
        }
        const generation = this.generation;
        let contents = this.browser.contents();
        const checkLease = () => {
          if (generation !== this.generation || background()) throw new Error("Browser access changed during this operation. Retry with the current page grant.");
          check();
          if (this.browser.contents() !== contents) throw new Error("The browser page changed during this operation. Take a new snapshot.");
        };
        checkLease();
        return {
          check: checkLease,
          contents: () => { checkLease(); return contents; },
          ...(this.browser.view ? { view: (change) => { checkLease(); return this.browser.view!(change); } } : {}),
          open: async (url) => {
            checkLease();
            contents = await this.browser.open?.(url, owner);
            checkLease();
            return contents;
          },
        };
      },
      check,
      contents: () => {
        check();
        if (!usesOwn()) return (background() ?? this.browser).contents();
        // The page the person has open here is what it may be after, so they are asked for that one.
        if (owner === this.owner && !this.own!.mayOpen(owner) && this.browser.contents()) this.refuse(owner);
        return undefined;
      },
      open: async (url) => {
        check();
        const page = await this.browser.open?.(url, owner);
        check();
        return page;
      },
    };
  }
}
