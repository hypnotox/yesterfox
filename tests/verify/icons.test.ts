import { describe, expect, it } from "vitest";
import { BLANK, type Icon, PIXELS } from "../../src/capture/icons.ts";
import {
  AREA,
  assessIcons,
  checkIconsRepeatable,
  checkStripped,
  checkTargetIcons,
  difference,
  LACK_SOMETHING_FAINT,
  listFiles,
  MAY_LOOK_ALIKE,
  type TargetIconEvidence,
  TOLERANCE,
  urlsNamedIn,
} from "../../src/verify/icons.ts";

const icon = (name: string, drawing: string, more: Partial<Icon> = {}): Icon => ({
  name,
  kind: "file",
  drawing,
  asksNova: false,
  unsteady: false,
  ...more,
});

/** Icons of which Nova draws two differently and the restore puts them back, and a site's own. */
function evidence() {
  const icons = (close: string) => [
    icon("chrome://x/close.svg", close, { asksNova: true }),
    icon("chrome://x/logo.svg", "logo"),
    icon("page-icon:https://x/", close, { kind: "icon", asksNova: true }),
    icon("a web page", "page", { kind: "site" }),
  ];
  return {
    proton: icons("cross"),
    nova: icons("round cross"),
    protonRestored: icons("cross"),
    novaRestored: icons("cross"),
  };
}

const withIcon = (from: readonly Icon[], changed: Icon) =>
  from.map((each) => (each.name === changed.name ? changed : each));

describe("assessIcons", () => {
  it("passes when the restore puts back what Nova changes and nothing else", () => {
    const { problems, scope, remaining } = assessIcons(evidence());
    expect(problems).toEqual([]);
    expect(scope).toEqual(["chrome://x/close.svg", "page-icon:https://x/"]);
    expect(remaining).toEqual([]);
  });

  it("finds an icon that is not put back", () => {
    const { proton, nova, protonRestored } = evidence();
    const { problems, remaining } = assessIcons({
      proton,
      nova,
      protonRestored,
      novaRestored: nova,
    });
    expect(remaining).toEqual(["chrome://x/close.svg", "page-icon:https://x/"]);
    expect(problems.join()).toMatch(/still differ from Proton.*close\.svg/);
  });

  it("finds an icon that the restore changes on Proton, and one that only it changes on Nova", () => {
    const broken = icon("chrome://x/logo.svg", "nothing");
    const base = evidence();
    const { problems } = assessIcons({
      ...base,
      protonRestored: withIcon(base.protonRestored, broken),
      novaRestored: withIcon(base.novaRestored, broken),
    });
    expect(problems.join()).toMatch(/changes icons on Proton.*logo\.svg/);
    expect(problems.join()).toMatch(/still differ from Proton.*logo\.svg/);
  });

  it("finds a drawing that measures nothing", () => {
    const blank = (icons: readonly Icon[]) => icons.map((each) => ({ ...each, drawing: "blank" }));
    const { proton, nova, protonRestored, novaRestored } = evidence();
    const { problems } = assessIcons({
      proton: blank(proton),
      nova: blank(nova),
      protonRestored: blank(protonRestored),
      novaRestored: blank(novaRestored),
    });
    expect(problems.join()).toMatch(/look the same with it.*close\.svg/);
  });

  it("finds a build none of whose files asks for the pref", () => {
    const deaf = (icons: readonly Icon[]) =>
      icons.filter((each) => each.kind !== "file" || !each.asksNova);
    const { proton, nova, protonRestored, novaRestored } = evidence();
    const { problems } = assessIcons({
      proton: deaf(proton),
      nova: deaf(nova),
      protonRestored: deaf(protonRestored),
      novaRestored: deaf(novaRestored),
    });
    expect(problems.join()).toMatch(/No SVG file of the build asks/);
  });

  it("finds a site's own things that do not show, whose staying the same says nothing", () => {
    const { proton, nova, protonRestored, novaRestored } = evidence();
    const unseen = icon("a web page", BLANK, { kind: "site" });
    const { problems } = assessIcons({
      proton: withIcon(proton, unseen),
      nova: withIcon(nova, unseen),
      protonRestored: withIcon(protonRestored, unseen),
      novaRestored: withIcon(novaRestored, unseen),
    });
    expect(problems.join()).toMatch(/do not show \(proton\).*a web page/);
  });

  it("lets a file of the build be blank", () => {
    const { proton, nova, protonRestored, novaRestored } = evidence();
    const white = icon("chrome://x/logo.svg", BLANK);
    expect(
      assessIcons({
        proton: withIcon(proton, white),
        nova: withIcon(nova, white),
        protonRestored: withIcon(protonRestored, white),
        novaRestored: withIcon(novaRestored, white),
      }).problems,
    ).toEqual([]);
  });

  it("finds icons that could not be drawn, also when that is so every time", () => {
    const { proton, nova, protonRestored, novaRestored } = evidence();
    const missing = icon("chrome://x/logo.svg", "");
    const { problems } = assessIcons({
      proton: withIcon(proton, missing),
      nova: withIcon(nova, missing),
      protonRestored: withIcon(protonRestored, missing),
      novaRestored: withIcon(novaRestored, missing),
    });
    expect(problems.join()).toMatch(/could not be drawn \(proton\).*logo\.svg/);
  });

  it("compares no unsteady icon, but refuses one that asks for the pref", () => {
    const { proton, nova, protonRestored, novaRestored } = evidence();
    const add = (icons: readonly Icon[], drawing: string, asksNova: boolean) => [
      ...icons,
      icon("chrome://x/spinner.svg", drawing, { unsteady: true, asksNova }),
    ];
    const assess = (asksNova: boolean) =>
      assessIcons({
        proton: add(proton, "1", asksNova),
        nova: add(nova, "2", asksNova),
        protonRestored: add(protonRestored, "3", asksNova),
        novaRestored: add(novaRestored, "4", asksNova),
      });
    expect(assess(false).problems).toEqual([]);
    expect(assess(false).unsteady).toEqual(["chrome://x/spinner.svg"]);
    expect(assess(true).problems.join()).toMatch(/nothing can tell.*spinner\.svg/);
  });

  it("lets only the listed icons ask for the pref without looking different", () => {
    const add = (icons: readonly Icon[], url: string) => [
      ...icons,
      icon(url, "same", { asksNova: true }),
    ];
    const assess = (url: string) => {
      const { proton, nova, protonRestored, novaRestored } = evidence();
      return assessIcons({
        proton: add(proton, url),
        nova: add(nova, url),
        protonRestored: add(protonRestored, url),
        novaRestored: add(novaRestored, url),
      }).problems;
    };
    expect(assess(MAY_LOOK_ALIKE[0] ?? "")).toEqual([]);
    expect(assess("chrome://x/other.svg").join()).toMatch(/look the same with it.*other\.svg/);
  });

  it("finds an icon that Nova changes in another way than by the pref", () => {
    const base = evidence();
    const nova = withIcon(base.nova, icon("chrome://x/logo.svg", "other logo"));
    expect(assessIcons({ ...base, nova }).problems.join()).toMatch(
      /do not ask for its pref.*logo\.svg/,
    );
  });

  it("names what only some browsers have drawn, and compares nothing then", () => {
    const { proton, nova, protonRestored, novaRestored } = evidence();
    const { problems } = assessIcons({
      proton,
      nova: nova.filter((each) => each.name !== "chrome://x/logo.svg"),
      protonRestored: [...protonRestored, icon("chrome://x/new.svg", "new")],
      novaRestored,
    });
    expect(problems).toEqual([
      "Icons that proton has and nova has not: chrome://x/logo.svg.",
      "Icons that protonRestored has and proton has not: chrome://x/new.svg.",
    ]);
  });
});

describe("checkIconsRepeatable", () => {
  it("finds an icon that comes out differently, unless it is known to be unsteady", () => {
    const { proton } = evidence();
    expect(checkIconsRepeatable(proton, proton)).toEqual([]);
    const other = withIcon(proton, icon("chrome://x/logo.svg", "other logo"));
    expect(checkIconsRepeatable(proton, other).join()).toMatch(/Two drawings.*logo\.svg/);
    const unsteady = (drawing: string) =>
      withIcon(proton, icon("chrome://x/logo.svg", drawing, { unsteady: true }));
    expect(checkIconsRepeatable(unsteady("a"), unsteady("b"))).toEqual([]);
  });
});

describe("listFiles", () => {
  it("lists the files of the build and which of them ask for the pref", () => {
    expect(listFiles(evidence().proton)).toEqual([
      "chrome://x/close.svg asks for Nova",
      "chrome://x/logo.svg",
    ]);
  });
});

/** A drawing of one pixel of the given shade. */
const shade = (value: number) => PIXELS + Buffer.from([value, value, value]).toString("base64");

describe("difference", () => {
  const pixels = (...values: number[]) => PIXELS + Buffer.from(values).toString("base64");

  it("is the largest of any colour of any pixel, with how many pixels show it", () => {
    expect(difference(pixels(0, 10, 0, 5, 5, 5), pixels(0, 0, 0, 5, 5, 12))).toEqual({
      most: 10,
      area: 0,
    });
    expect(difference(pixels(0, 0, 0, 0, 0, 0), pixels(17, 0, 0, 0, 0, 16))).toEqual({
      most: 17,
      area: 1,
    });
  });

  it("is whole for what is not pixels, and none for what is the same", () => {
    expect(difference("abc", "abc").most).toBe(0);
    expect(difference("abc", "def").most).toBe(255);
    expect(difference(shade(0), BLANK).most).toBe(255);
    expect(difference(shade(0), pixels(0, 0, 0, 0, 0, 0)).most).toBe(255);
  });
});

describe("the tolerance for what is drawn anew", () => {
  const judge = (nova: number, restored: number) => {
    const icons = (value: number) => [icon("chrome://x/a.svg", shade(value), { asksNova: true })];
    return assessIcons({
      proton: icons(0),
      nova: icons(nova),
      protonRestored: icons(restored),
      novaRestored: icons(restored),
    }).remaining;
  };

  it("lets a redrawn icon be a little off, but no more", () => {
    expect(judge(200, TOLERANCE)).toEqual([]);
    expect(judge(200, TOLERANCE + 1)).toEqual(["chrome://x/a.svg"]);
  });

  it("never lets an icon be off by more than half of what Nova changes", () => {
    expect(judge(20, 10)).toEqual([]);
    expect(judge(20, 11)).toEqual(["chrome://x/a.svg"]);
    expect(judge(20, 20)).toEqual(["chrome://x/a.svg"]);
  });

  it("does not let an icon be a little off over its surface, unless it is known to", () => {
    const judgeNamed = (name: string, pixels: number) => {
      const surface = (value: number) =>
        PIXELS + Buffer.alloc(3 * pixels, value).toString("base64");
      const icons = (value: number) => [icon(name, surface(value), { asksNova: true })];
      return assessIcons({
        proton: icons(0),
        nova: icons(200),
        protonRestored: icons(20),
        novaRestored: icons(20),
      }).remaining;
    };
    expect(judgeNamed("chrome://x/a.svg", AREA)).toEqual([]);
    expect(judgeNamed("chrome://x/a.svg", AREA + 1)).toEqual(["chrome://x/a.svg"]);
    const [[name, area]] = Object.entries(LACK_SOMETHING_FAINT) as [[string, number]];
    expect(judgeNamed(name, area)).toEqual([]);
    expect(judgeNamed(name, area + 1)).toEqual([name]);
  });

  it("does not hold for what does not ask for the pref", () => {
    const base = evidence();
    const off = (value: number) => icon("chrome://x/logo.svg", shade(value));
    const { problems } = assessIcons({
      proton: withIcon(base.proton, off(0)),
      nova: withIcon(base.nova, off(0)),
      protonRestored: withIcon(base.protonRestored, off(1)),
      novaRestored: withIcon(base.novaRestored, off(0)),
    });
    expect(problems.join()).toMatch(/changes icons on Proton.*logo\.svg/);
  });
});

describe("checkStripped", () => {
  const names = ["a.svg"];
  const good = {
    names,
    proton: [shade(0)],
    nova: [shade(200)],
    stripped: [shade(200)],
    restored: [shade(5)],
  };

  it("passes if a file without Proton's drawing is drawn as Proton's", () => {
    expect(checkStripped(good)).toEqual([]);
  });

  it("finds an icon that depends on Proton's drawing being in the file", () => {
    expect(checkStripped({ ...good, restored: [shade(200)] }).join()).toMatch(
      /once the file holds only Nova's drawing: a\.svg/,
    );
  });

  it("finds a file that is not Nova's, whose restoring would prove nothing", () => {
    expect(checkStripped({ ...good, stripped: [shade(0)] }).join()).toMatch(
      /prove nothing: a\.svg/,
    );
    expect(checkStripped({ ...good, stripped: [""] }).join()).toMatch(/prove nothing: a\.svg/);
  });
});

describe("checkTargetIcons", () => {
  // In the reference build `stays` and `moves`; the target has `moves` elsewhere,
  // asks for it by two URLs there, and has a file of its own, `added`.
  const stays = "chrome://x/stays.svg";
  const moves = "chrome://x/media/moves.svg";
  const moved = "resource://gre/contentaccessible/media/moves.svg";
  const movedToo = "resource://content-accessible/media/moves.svg";
  const added = "chrome://x/added.svg";
  const [PROTON, NOVA] = [shade(0), shade(200)];
  const drawings = (entries: Record<string, string>) => new Map(Object.entries(entries));
  const evidence = (): TargetIconEvidence => ({
    located: {
      version: "162.0",
      located: [
        { url: stays, by: "path", urls: [stays] },
        { url: moves, by: "text", urls: [moved, movedToo] },
      ],
      notLocated: [],
      asksNova: [stays, moved],
      added: [{ url: added, unsteady: false }],
    },
    restoreUrls: [stays, moves, moved, movedToo],
    baseline: drawings({ [stays]: PROTON, [moves]: PROTON }),
    target: drawings({ [stays]: NOVA, [moved]: NOVA, [movedToo]: NOVA, [added]: "own" }),
    restored: drawings({ [stays]: PROTON, [moved]: PROTON, [movedToo]: PROTON, [added]: "own" }),
    proton: drawings({ [stays]: PROTON, [moves]: PROTON }),
    standIn: drawings({ [stays]: PROTON, [moves]: PROTON }),
  });
  const problemsWith = (changed: Partial<TargetIconEvidence>) =>
    checkTargetIcons({ ...evidence(), ...changed }).problems.join(" ");

  it("passes when the restore draws Proton's icons at the target's URLs and nothing else", () => {
    const { problems, report } = checkTargetIcons(evidence());
    expect(problems).toEqual([]);
    expect(report).toMatchObject({ located: 2, byPath: 1, byText: [{ url: moves, in: moved }] });
  });

  it("finds a URL of the target that the restore does not name, or that does not load", () => {
    expect(problemsWith({ restoreUrls: [stays, moves] })).toMatch(
      /does not name: .*contentaccessible\/media\/moves\.svg, .*content-accessible/,
    );
    const target = drawings({ ...Object.fromEntries(evidence().target), [movedToo]: "" });
    expect(problemsWith({ target })).toMatch(
      /do not load in Firefox 162\.0: [^.]*content-accessible/,
    );
  });

  it("finds an icon that the restore does not draw as Proton does at a URL of the target", () => {
    const restored = drawings({ ...Object.fromEntries(evidence().restored), [moved]: NOVA });
    expect(problemsWith({ restored })).toMatch(
      /does not draw as Proton does in Firefox 162\.0: [^ ]*contentaccessible\/media\/moves\.svg\./,
    );
  });

  it("finds an icon that the target draws as Proton without the restore", () => {
    const target = drawings({ ...Object.fromEntries(evidence().target), [stays]: PROTON });
    expect(problemsWith({ target })).toMatch(/may not be measured: chrome:\/\/x\/stays\.svg\./);
  });

  it("finds an icon whose Proton drawing alone the target draws as nothing", () => {
    // Such as when the stand-ins are not served: then (ii) and (iii) would
    // compare with nothing.
    for (const nothing of [BLANK, ""]) {
      const baseline = drawings({ [stays]: PROTON, [moves]: nothing });
      expect(problemsWith({ baseline })).toMatch(
        /Firefox 162\.0 draws nothing of Proton's drawing alone: chrome:\/\/x\/media\/moves\.svg\./,
      );
    }
  });

  it("finds a file of the target that asks for the pref and was not located", () => {
    const located = { ...evidence().located, asksNova: [stays, moved, added] };
    expect(problemsWith({ located })).toMatch(/none of the reference build's icons: .*added\.svg/);
  });

  it("finds a new file of the target that the restore changes, unless it is unsteady", () => {
    const restored = drawings({ ...Object.fromEntries(evidence().restored), [added]: "other" });
    expect(problemsWith({ restored })).toMatch(
      /new in Firefox 162\.0 that the restore changes: .*added/,
    );
    const located = { ...evidence().located, added: [{ url: added, unsteady: true }] };
    expect(problemsWith({ restored, located })).toBe("");
  });

  it("finds a stand-in for Proton's drawing that the reference build draws otherwise", () => {
    const standIn = drawings({ [stays]: PROTON, [moves]: NOVA });
    expect(problemsWith({ standIn })).toMatch(
      /with Proton showing, in the reference build: .*moves/,
    );
  });
});

describe("urlsNamedIn", () => {
  it("lists every URL a stylesheet names by its prefix", () => {
    const css = '@-moz-document url-prefix("chrome://a/b.svg"), url-prefix("page-icon:") {}';
    expect(urlsNamedIn(css)).toEqual(["chrome://a/b.svg", "page-icon:"]);
  });
});
