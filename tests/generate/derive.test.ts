import { describe, expect, it } from "vitest";
import { deriveRestore, type RestoreProbe } from "../../src/generate/derive.ts";
import type { SheetProbe } from "../../src/generate/sheets.ts";
import { probeOf, type SheetSpec } from "../helpers/sheets.ts";

const NOVA = '-moz-pref("browser.nova.enabled")';
const MOVED = "chrome://global/skin/media/audio.svg";
const MOVED_TO = "resource://content-accessible/media/audio.svg";

const LONGHANDS = {
  color: ["color"],
  width: ["width"],
  "list-style-image": ["list-style-image"],
  padding: ["padding-top", "padding-right", "padding-bottom", "padding-left"],
};

/** A probe of both builds, with what was found of the icons. */
function probeFor(
  reference: SheetSpec,
  target: SheetSpec,
  facts: { reference?: Partial<SheetProbe>; target?: Partial<SheetProbe> } = {},
): RestoreProbe {
  return {
    ...probeOf(reference, { longhands: LONGHANDS, elementKinds: ["hbox"], ...facts.reference }),
    version: "161.0",
    icons: [],
    iconFiles: [],
    target: {
      sheets: probeOf(target, { longhands: LONGHANDS, elementKinds: ["hbox"], ...facts.target }),
      icons: {
        version: "162.0",
        located: [{ url: MOVED, by: "text", urls: [MOVED_TO] }],
        notLocated: [],
        asksNova: [],
        added: [],
      },
    },
  };
}

const REFERENCE: SheetSpec = {
  document: ["a.css"],
  texts: {
    "a.css": `.mute { list-style-image: url(${MOVED}); color: red; }
      #bar { padding: 1px; }
      @media not ${NOVA} { .tab { width: 2px; } .play { list-style-image: url(${MOVED}); } }`,
  },
};
const TARGET: SheetSpec = {
  document: ["a.css"],
  texts: {
    "a.css": `.mute { list-style-image: url(${MOVED_TO}); color: red; }
      #bar { padding: 1px; }
      @media ${NOVA} { .tab { width: 4px; } }`,
  },
};

describe("deriveRestore", () => {
  it("undoes what the target applies of Nova's and states Proton's again, with the target's URLs", () => {
    const { sheets, report } = deriveRestore(probeFor(REFERENCE, TARGET));
    const css = sheets.chrome.map((part) => part.css).join("\n");
    expect(css).toContain(".tab& {\n  width: revert !important;");
    expect(css).toContain(".tab& {\n  width: 2px !important;");
    expect(css).not.toContain("browser.nova.enabled");
    expect(css).toContain(`.play& {\n  list-style-image: url(${MOVED_TO}) !important;`);
    expect(css).not.toContain(MOVED);
    expect(report.alignment).toMatchObject({
      versions: { reference: "161.0", target: "162.0" },
      counts: { properties: { kept: 3, protonKept: 3, novaBlock: 1, protonOnly161: 2 } },
      undone: { novaBlock: [{ selector: ".tab", declaration: "width: 4px" }] },
      protonLost: {
        protonOnly161: [
          { selector: ".tab", declaration: "width: 2px" },
          { selector: ".play", declaration: `list-style-image: url(${MOVED_TO})` },
        ],
      },
      urlAliases: { [MOVED]: MOVED_TO },
      longhandsDiffering: [],
    });
  });

  it("reproduces the same restore from a probe that was written out and read back", () => {
    const probe = probeFor(REFERENCE, TARGET);
    const again = JSON.parse(JSON.stringify(probe)) as RestoreProbe;
    expect(deriveRestore(again)).toEqual(deriveRestore(probe));
  });

  it("refuses two probes of different windows", () => {
    expect(() =>
      deriveRestore(
        probeFor(REFERENCE, TARGET, {
          target: { documentUrl: "chrome://browser/content/other.xhtml" },
        }),
      ),
    ).toThrow(/probed in different windows/);
  });

  it("refuses a property it states whose longhands differ between the builds", () => {
    const changed = { padding: ["padding-top", "padding-bottom"] };
    const longhands = { ...LONGHANDS, ...changed };
    const unused = deriveRestore(probeFor(REFERENCE, TARGET, { target: { longhands } }));
    expect(unused.report.alignment.longhandsDiffering).toEqual(["padding"]);
    const used: SheetSpec = {
      document: ["a.css"],
      texts: { "a.css": `${TARGET.texts["a.css"]} @media ${NOVA} { #bar { padding: 0; } }` },
    };
    expect(() => deriveRestore(probeFor(REFERENCE, used, { target: { longhands } }))).toThrow(
      /longhands of padding differ/,
    );
  });

  it("reaches the kinds of element of the target's window, and lists those of one build only", () => {
    const { report } = deriveRestore(
      probeFor(REFERENCE, TARGET, {
        reference: { elementKinds: ["hbox", "split-view-footer"] },
        target: { elementKinds: ["hbox", "address-footer"] },
      }),
    );
    expect(report.alignment.kinds).toEqual({
      onlyInReference: ["split-view-footer"],
      onlyInTarget: ["address-footer"],
    });
  });
});
