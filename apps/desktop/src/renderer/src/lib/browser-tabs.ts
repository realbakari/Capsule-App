/*
 * Which tab a page event belongs to. One page is shared by every tab, and its
 * events arrive after the switch that caused them, so the tab in front is not
 * always the one that began the navigation.
 */
export class TabNavigations {
  private requests: { tab: string; url: string }[] = [];
  private began: string | undefined;
  private shown: string | undefined;

  /** A tab asked the page to load its address. */
  request(tab: string, url: string): void {
    this.requests = [...this.requests, { tab, url }].slice(-20);
  }

  /** A main-frame navigation began. One nobody asked for (a link, a redirect) is the front tab's. */
  started(url: string, front: string): void {
    const at = this.requests.findIndex((item) => item.url === url);
    this.began = at < 0 ? front : this.requests[at]!.tab;
    if (at >= 0) this.requests = this.requests.slice(at + 1);
  }

  /** The navigation that last began now shows; returns its tab. */
  committed(front: string): string {
    this.shown = this.began ?? front;
    return this.shown;
  }

  /** The tab whose page is on screen, for its title. */
  owner(front: string): string { return this.shown ?? front; }

  /** The page stayed where it was, so what was asked for is not coming. */
  stayed(): void { this.requests = []; }

  reset(): void { this.requests = []; this.began = undefined; this.shown = undefined; }
}
