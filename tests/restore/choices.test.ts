import { describe, expect, it } from "vitest";
import { AREA_IDS, CHROME_PARTS, SELECTABLE } from "../../src/restore/choices.ts";

describe("SELECTABLE", () => {
  it("offers the parts in the site's order, with the owner's labels", () => {
    expect(SELECTABLE.map(({ id, label, sheet }) => [id, label, sheet])).toEqual([
      ["colours", "Proton base", "chrome"],
      ["tabs", "Tabs", "chrome"],
      ["window", "Toolbars and window", "chrome"],
      ["urlbar", "Address bar", "chrome"],
      ["sidebar", "Sidebar", "chrome"],
      ["menus", "Menus and panels", "chrome"],
      ["icons", "Proton icons", "content"],
    ]);
  });

  it("lists the parts of userChrome.css and the areas among them in that order", () => {
    expect(CHROME_PARTS).toEqual(["colours", "tabs", "window", "urlbar", "sidebar", "menus"]);
    expect(AREA_IDS).toEqual(["tabs", "window", "urlbar", "sidebar", "menus"]);
  });
});
