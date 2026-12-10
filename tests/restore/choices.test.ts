import { describe, expect, it } from "vitest";
import {
  AREA_IDS,
  CHOICES,
  CHROME_PARTS,
  PARTS,
  SELECTABLE,
  sheetsOf,
} from "../../src/restore/choices.ts";

const sheets = {
  chrome: [{ layers: ["a"], css: "@layer a { :root { --a: 1px; } }" }],
  content: [{ layers: [], css: "svg|g { }" }],
};

describe("CHOICES", () => {
  it("offers both parts, the look alone, and the icons alone, never neither", () => {
    expect(CHOICES.map(({ id, folder, parts }) => ({ id, folder, parts }))).toEqual([
      { id: "both", folder: "chrome", parts: ["look", "icons"] },
      { id: "look", folder: "chrome-look", parts: ["look"] },
      { id: "icons", folder: "chrome-icons", parts: ["icons"] },
    ]);
  });

  it("labels the parts as the owner named them", () => {
    expect(PARTS.look.label).toBe("Proton look");
    expect(PARTS.icons.label).toBe("Proton icons");
  });
});

describe("sheetsOf", () => {
  it("keeps the sheet of each chosen part as it is and empties the other", () => {
    const [both, look, icons] = CHOICES.map((choice) => sheetsOf(choice, sheets));
    expect(both).toEqual(sheets);
    expect(look).toEqual({ chrome: sheets.chrome, content: [] });
    expect(icons).toEqual({ chrome: [], content: sheets.content });
  });
});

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
