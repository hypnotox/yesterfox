import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { acceptedOn, cannotBringBack } from "../../src/site/not-restorable.ts";
import { SOME_AREAS } from "../../src/site/site.ts";
import { ACCEPTED, type Added, type Gone, type NotRestored } from "../../src/verify/accepted.ts";

const claim = {
  systems: ["linux"],
  versions: ["162.0"],
  what: "The bar's icon sits higher.",
  reason: "A rule inside the bar's own tree.",
  evidence: "infobar.css:100",
} as const;
const entry = (overrides: Partial<NotRestored>): NotRestored => ({
  ...claim,
  kind: "notRestored",
  key: "#bar/div:1",
  names: ["margin-top"],
  ...overrides,
});
const gone = (keys: readonly string[], what: string): Gone => ({
  ...claim,
  kind: "gone",
  keys,
  what,
});
const added = (keys: readonly string[], what: string): Added => ({
  ...claim,
  kind: "added",
  keys,
  what,
});

const section = (body: string) =>
  `# Project\n\n## Before\n\n- not this\n\n## What the restore cannot bring back\n\nFor developers.\n\n${body}\n## After\n\n- nor this\n`;

describe("cannotBringBack", () => {
  it("takes the section's top-level items with their bold and code, and drops links' targets", () => {
    const items = cannotBringBack(
      section(
        "- **Behaviour.** CSS cannot reach it.\n- The tag icon (`places/tag.svg`) and the [restore generation](restore-generation.md)\n  go on here.\n",
      ),
    );
    expect(items).toEqual([
      [
        { text: "Behaviour.", strong: true, code: false },
        { text: " CSS cannot reach it.", strong: false, code: false },
      ],
      [
        { text: "The tag icon (", strong: false, code: false },
        { text: "places/tag.svg", strong: false, code: true },
        { text: ") and the restore generation go on here.", strong: false, code: false },
      ],
    ]);
  });

  it("refuses what it would publish wrong", () => {
    expect(() => cannotBringBack(section("- **Open bold.\n"))).toThrow(/Markdown/);
    expect(() => cannotBringBack(section("- One `tick.\n"))).toThrow(/Markdown/);
    expect(() => cannotBringBack(section("- Item.\n  - Nested.\n"))).toThrow(/nested/);
    expect(() => cannotBringBack("# Project\n\n## Something else\n\n- Item.\n")).toThrow(
      /cannot bring back/,
    );
  });

  it("reads the project topic's list as written for users", () => {
    const markdown = readFileSync(
      join(import.meta.dirname, "../../docs/topics/project.md"),
      "utf8",
    );
    const items = cannotBringBack(markdown);
    expect(items.length).toBeGreaterThanOrEqual(6);
    for (const item of items) {
      const text = item.map(({ text }) => text).join("");
      expect(text).not.toMatch(/\]\(|src\/|\.ts\b/);
    }
    // The site says the same beside the boxes.
    const texts = items.map((item) => item.map(({ text }) => text).join(""));
    expect(texts).toContain(`Choosing only some areas. ${SOME_AREAS}`);
  });
});

describe("acceptedOn", () => {
  it("lists what the entries for the version say, once per sentence, with their systems", () => {
    const limitations = acceptedOn(
      [
        entry({ systems: ["darwin"], what: "Higher." }),
        entry({ systems: ["linux"], versions: ["161.0"], what: "Only on 161." }),
        entry({ systems: ["win32"], what: "Higher." }),
        entry({ systems: ["linux", "win32"], what: "Wider." }),
      ],
      "162.0",
    );
    expect(limitations).toEqual([
      { what: "Higher.", systems: ["win32", "darwin"] },
      { what: "Wider.", systems: ["linux", "win32"] },
    ]);
  });

  it("lists what stays on elements Proton has, then what the target lacks, then what it adds, each entry once however many elements it names", () => {
    const limitations = acceptedOn(
      [
        added(["#a", "#b", "#c"], "New buttons."),
        gone(["#d", "#e"], "Gone swatches."),
        entry({ what: "Higher." }),
      ],
      "162.0",
    );
    expect(limitations.map(({ what }) => what)).toEqual([
      "Higher.",
      "Gone swatches.",
      "New buttons.",
    ]);
  });

  it("states every accepted entry of the version that the checks accept", () => {
    const sentences = new Set(acceptedOn(ACCEPTED, "162.0").map(({ what }) => what));
    for (const accepted of ACCEPTED.filter(({ versions }) => versions.includes("162.0"))) {
      expect(sentences).toContain(accepted.what);
    }
  });
});
