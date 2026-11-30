// Scenes: what the main window shows when it is looked at. The idle window
// holds no notification bar and no open list of results, so neither the
// stylesheets of such things nor what a restore does to them can be seen
// there. Every defect an independent review found in the restore was in a
// scene the idle window does not show.

/** Something that is open in the window when it is measured. */
export interface Scene {
  /** Prefs the scene needs, set before the browser starts. */
  readonly prefs?: Readonly<Record<string, boolean | number | string>>;
  /**
   * Brings the window into the scene and resolves once it is there. Throws
   * if that does not happen, since a scene that silently stays idle would
   * measure nothing new. Runs inside Firefox: only its source is sent, so it
   * must not use anything else from this module, and must be an arrow
   * function or a function expression, whose source stands on its own.
   */
  readonly open: () => Promise<void>;
  /**
   * Another way into the same scene, by which the capture must come out the
   * same. The instrument check takes its second capture this way, so that
   * what depends on how the scene came about shows every time and not only
   * when two browsers happen to differ. The same holds for it as for `open`.
   */
  readonly openOtherwise?: () => Promise<void>;
}

/**
 * The list of results under the URL bar, open. Search suggestions are off,
 * so every result comes from the fresh profile and none from the network.
 */
export const URLBAR_RESULTS: Scene = {
  // Marionette already sets this under automation; the scene depends on it.
  prefs: { "browser.search.suggest.enabled": false },
  open: async () => {
    const urlbar = (
      window as unknown as {
        gURLBar: {
          focus(): void;
          search(text: string): void;
          lastQueryContextPromise: Promise<unknown>;
          view: { isOpen: boolean };
        };
      }
    ).gURLBar;
    urlbar.focus();
    urlbar.search("about:");
    await urlbar.lastQueryContextPromise;
    for (let waited = 0; ; waited += 100) {
      const rows = document.querySelectorAll(".urlbarView-row").length;
      if (urlbar.view.isOpen && rows > 1) return;
      if (waited >= 10_000) {
        throw new Error(
          `The URL bar's results did not open (open: ${urlbar.view.isOpen}, rows: ${rows}).`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  },
  // Searches twice. The list then updates its rows once more, as it does
  // when the results come in more slowly, and gives them other ids.
  openOtherwise: async () => {
    const urlbar = (
      window as unknown as {
        gURLBar: {
          focus(): void;
          search(text: string): void;
          lastQueryContextPromise: Promise<unknown>;
          view: { isOpen: boolean };
        };
      }
    ).gURLBar;
    urlbar.focus();
    urlbar.search("about:");
    await urlbar.lastQueryContextPromise;
    await new Promise((resolve) => setTimeout(resolve, 500));
    urlbar.search("about:");
    await urlbar.lastQueryContextPromise;
    for (let waited = 0; ; waited += 100) {
      const rows = document.querySelectorAll(".urlbarView-row").length;
      if (urlbar.view.isOpen && rows > 1) return;
      if (waited >= 10_000) {
        throw new Error(
          `The URL bar's results did not open (open: ${urlbar.view.isOpen}, rows: ${rows}).`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  },
};

/**
 * Two tabs side by side in split view, with a notification bar above the
 * first page. The bar is a kind of element that the idle window does not
 * hold, styled by a rule of the document that depends on split view.
 */
export const SPLIT_VIEW_NOTIFICATION: Scene = {
  prefs: { "browser.tabs.splitView.enabled": true },
  open: async () => {
    interface Tab {
      readonly linkedBrowser: unknown;
    }
    interface NotificationBox {
      readonly PRIORITY_INFO_HIGH: number;
      appendNotification(
        id: string,
        options: { label: string; priority: number },
        buttons: { label: string; callback(): void }[],
      ): Promise<Element>;
    }
    const tabs = (
      window as unknown as {
        gBrowser: {
          readonly tabs: Tab[];
          addTrustedTab(url: string): Tab;
          addTabSplitView(tabs: Tab[]): void;
          getNotificationBox(browser: unknown): NotificationBox;
        };
      }
    ).gBrowser;
    const first = tabs.tabs[0] as Tab;
    tabs.addTabSplitView([first, tabs.addTrustedTab("about:blank")]);
    const box = tabs.getNotificationBox(first.linkedBrowser);
    const bar = await box.appendNotification(
      "yesterfox-scene",
      { label: "A notification", priority: box.PRIORITY_INFO_HIGH },
      [{ label: "A button", callback() {} }],
    );
    const inSplitView = "#tabbrowser-tabpanels[splitview] .split-view-panel notification-message";
    for (let waited = 0; ; waited += 100) {
      const drawn = bar.getBoundingClientRect().height > 0 && bar.shadowRoot?.childElementCount;
      // The bar slides in, the new tab widens, and the button in the URL bar
      // gets its icon a little later. Snapshots taken meanwhile are wasted, and
      // on a slow machine each of them costs seconds.
      const button = document.getElementById("split-view-button");
      const told = button?.hasAttribute("data-active-index");
      const moving = document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity).length;
      if (drawn && bar.matches(inSplitView) && moving === 0 && told) return;
      if (waited >= 20_000) {
        throw new Error(
          `No notification bar at rest in split view (drawn: ${Boolean(drawn)}, in split view: ${bar.matches(inSplitView)}, animations: ${moving}, button has its icon: ${Boolean(told)}).`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  },
};

/**
 * The sidebar open, showing bookmarks. The idle window holds the sidebar
 * hidden, where it has rules but no box.
 */
export const SIDEBAR_OPEN: Scene = {
  open: async () => {
    const sidebar = (
      window as unknown as { SidebarController: { show(panel: string): Promise<unknown> } }
    ).SidebarController;
    await sidebar.show("viewBookmarksSidebar");
    for (let waited = 0; ; waited += 100) {
      const box = document.getElementById("sidebar-box");
      const header = document.getElementById("sidebar-panel-header");
      if (box?.getBoundingClientRect().width && header?.getBoundingClientRect().height) return;
      if (waited >= 10_000) throw new Error("The sidebar did not open.");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  },
};

/**
 * The scenes that the generator reads stylesheets in and that every check
 * measures. The idle window is the scene without anything opened.
 */
export const SCENES: Readonly<Record<string, Scene | undefined>> = {
  idle: undefined,
  urlbarResults: URLBAR_RESULTS,
  splitViewNotification: SPLIT_VIEW_NOTIFICATION,
  sidebarOpen: SIDEBAR_OPEN,
};
