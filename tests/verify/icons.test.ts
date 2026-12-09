import { describe, expect, it } from "vitest";
import { BLANK, type Icon, PIXELS, type SvgFile, type UrlLoad } from "../../src/capture/icons.ts";
import { type Accepted, accepting } from "../../src/verify/accepted.ts";
import {
  AREA,
  assessIconNoOp,
  assessIcons,
  checkIconsRepeatable,
  checkPlainDrift,
  checkStripped,
  checkTargetIcons,
  checkUrlsLoad,
  DRAWING,
  describeIcons,
  difference,
  imageUrlsIn,
  imageUrlsInSheets,
  LACK_SOMETHING_FAINT,
  listFiles,
  MAY_LOOK_ALIKE,
  type PlainDriftEvidence,
  plainDrift,
  type TargetIconEvidence,
  TOLERANCE,
  type UrlLoadEvidence,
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

describe("assessIconNoOp", () => {
  const noOp = () => {
    const { proton, protonRestored } = evidence();
    return { proton, protonRestored };
  };

  it("passes when the restore draws everything on Proton as without it", () => {
    expect(assessIconNoOp(noOp())).toEqual({ unsteady: [], problems: [] });
  });

  it("finds a file that does not ask for the pref and that the restore changes at all", () => {
    const { proton, protonRestored } = noOp();
    const off = (value: number) => icon("chrome://x/logo.svg", shade(value));
    const problems = assessIconNoOp({
      proton: withIcon(proton, off(0)),
      protonRestored: withIcon(protonRestored, off(1)),
    }).problems;
    expect(problems.join()).toMatch(/changes icons on Proton: chrome:\/\/x\/logo\.svg\./);
  });

  it("lets what asks for the pref be drawn anew within the tolerance, and no further", () => {
    const judge = (restored: number) =>
      assessIconNoOp({
        proton: [icon("chrome://x/a.svg", shade(0), { asksNova: true })],
        protonRestored: [icon("chrome://x/a.svg", shade(restored), { asksNova: true })],
      }).problems;
    expect(judge(TOLERANCE)).toEqual([]);
    expect(judge(TOLERANCE + 1).join()).toMatch(/changes icons on Proton: chrome:\/\/x\/a\.svg/);
  });

  it("finds a site's own thing that does not show, an icon not drawn, and lists that differ", () => {
    const { proton, protonRestored } = noOp();
    const unseen = icon("a web page", BLANK, { kind: "site" });
    expect(
      assessIconNoOp({ proton: withIcon(proton, unseen), protonRestored }).problems.join(),
    ).toMatch(/do not show \(proton\).*a web page/);
    const missing = icon("chrome://x/logo.svg", "");
    expect(
      assessIconNoOp({ proton, protonRestored: withIcon(protonRestored, missing) }).problems.join(),
    ).toMatch(/could not be drawn \(protonRestored\).*logo\.svg/);
    expect(assessIconNoOp({ proton, protonRestored: protonRestored.slice(1) }).problems).toEqual([
      "Icons that proton has and protonRestored has not: chrome://x/close.svg.",
    ]);
  });

  it("finds a build none of whose files asks for the pref, and compares no unsteady file", () => {
    const deaf = noOp().proton.filter((each) => each.kind !== "file" || !each.asksNova);
    expect(assessIconNoOp({ proton: deaf, protonRestored: deaf }).problems.join()).toMatch(
      /No SVG file of the build asks/,
    );
    const spinner = (drawing: string, asksNova: boolean) =>
      icon("chrome://x/spinner.svg", drawing, { unsteady: true, asksNova });
    const { proton, protonRestored } = noOp();
    const assess = (asksNova: boolean) =>
      assessIconNoOp({
        proton: [...proton, spinner("1", asksNova)],
        protonRestored: [...protonRestored, spinner("2", asksNova)],
      });
    expect(assess(false)).toEqual({ unsteady: ["chrome://x/spinner.svg"], problems: [] });
    expect(assess(true).problems.join()).toMatch(/nothing can tell.*spinner\.svg/);
  });
});

describe("describeIcons", () => {
  it("says how far the restore moves each drawing on Proton, and nothing of Nova", () => {
    const { proton, protonRestored } = evidence();
    const restored = withIcon(protonRestored, icon("chrome://x/logo.svg", "other"));
    expect(describeIcons({ proton, protonRestored: restored })[1]).toEqual({
      name: "chrome://x/logo.svg",
      kind: "file",
      asksNova: false,
      unsteady: false,
      protonRestored: { most: 255, area: Number.POSITIVE_INFINITY },
    });
  });
});

describe("plain drift", () => {
  const file = (path: string, sha256: string, more: Partial<SvgFile> = {}): SvgFile => ({
    archive: "resource://gre/",
    path,
    url: `chrome://global/skin/${path}`,
    sha256,
    asksNova: false,
    unsteady: false,
    ...more,
  });
  const pdf = "chrome://global/skin/icons/pdf.svg";

  it("lists the files at the same place with other bytes that do not ask for the pref", () => {
    const reference = [
      file("icons/pdf.svg", "a"),
      file("icons/same.svg", "b"),
      file("icons/close.svg", "c", { asksNova: true }),
      file("icons/gone.svg", "d"),
    ];
    const target = [
      file("icons/pdf.svg", "A", { unsteady: true }),
      file("icons/same.svg", "b"),
      file("icons/close.svg", "C"),
    ];
    expect(plainDrift(reference, target)).toEqual([
      {
        url: pdf,
        reference: pdf,
        archive: "resource://gre/",
        path: "icons/pdf.svg",
        unsteady: true,
      },
    ]);
  });

  it("finds a file that moved in its archive but kept its URL, by that URL", () => {
    const reference = [file("icons/pdf.svg", "a"), file("icons/same.svg", "b")];
    const target = [
      file("skin/icons/pdf.svg", "A", { url: pdf }),
      file("skin/icons/same.svg", "b", { url: "chrome://global/skin/icons/same.svg" }),
    ];
    expect(plainDrift(reference, target)).toEqual([
      {
        url: pdf,
        reference: pdf,
        archive: "resource://gre/",
        path: "icons/pdf.svg",
        unsteady: false,
      },
    ]);
  });

  const entry: Accepted = {
    kind: "notRestored",
    key: pdf,
    names: [DRAWING],
    systems: ["linux"],
    versions: ["162.0"],
    what: "The PDF icon has its new look.",
    reason: "Firefox 162.0 redrew the file without a switch between the designs.",
    evidence: "icons-target.json",
  };
  const where = { platform: "linux", version: "162.0", scene: "icons" } as const;
  const drift = (restored: string): PlainDriftEvidence => ({
    version: "162.0",
    drifted: [{ url: pdf, reference: pdf, archive: "", path: "", unsteady: false }],
    proton: new Map([[pdf, shade(0)]]),
    restored: new Map([[pdf, restored]]),
  });
  const judge = (restored: string, entries: readonly Accepted[] = []) =>
    checkPlainDrift(drift(restored), accepting(entries, where, "notRestored"));

  it("passes a drifted file that the target draws as the reference build's", () => {
    expect(judge(shade(0))).toMatchObject({ problems: [], used: [] });
  });

  it("finds a drifted file drawn otherwise, as a blank one, unless an entry names its URL", () => {
    expect(judge(BLANK).problems.join()).toMatch(
      /otherwise than the reference build's \(vi\): .*pdf\.svg/,
    );
    expect(judge(shade(1)).problems.join()).toMatch(/\(vi\): .*pdf\.svg/);
    expect(judge(BLANK, [entry])).toMatchObject({ problems: [], used: [`0:${DRAWING}`] });
    const elsewhere = { ...entry, key: "chrome://global/skin/icons/other.svg" };
    expect(judge(BLANK, [elsewhere]).problems).toHaveLength(1);
  });

  it("finds a drifted file that could not be drawn, and leaves an unsteady one unjudged", () => {
    expect(judge("").problems.join()).toMatch(/could not be drawn: .*pdf\.svg/);
    const unsteady = drift(BLANK);
    const drifted = unsteady.drifted.map((each) => ({ ...each, unsteady: true }));
    expect(checkPlainDrift({ ...unsteady, drifted }, () => undefined).problems).toEqual([]);
  });
});

describe("imageUrlsIn", () => {
  const base = "file:///profile/chrome/userChrome.css";

  it("lists the URLs in url() and image-set(), read against the stylesheet", () => {
    const css = `@namespace url("http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul");
      a { list-style-image: url("chrome://a/b.svg"); fill: url("#edge"); }
      b { background: url(chrome://a/c.svg) no-repeat, url('icons/d.svg'); }
      c { list-style-image: image-set("moz-icon://stock/dialog-info?size=16" 1x, url("chrome://a/e.png") type("image/png") 2x) }
      @font-face { src: url("font.woff2"); }`;
    expect(imageUrlsIn(css, base)).toEqual([
      "chrome://a/b.svg",
      "chrome://a/c.svg",
      "chrome://a/e.png",
      "file:///profile/chrome/icons/d.svg",
      "moz-icon://stock/dialog-info?size=16",
    ]);
  });

  it("lists the URLs of several stylesheets, each read against its own URL", () => {
    const texts = {
      "chrome://global/skin/menu.css": `a { list-style-image: url("icons/check.svg"); }`,
      "chrome://browser/skin/b.css": `b { background: url(icons/check.svg), url("chrome://a/c.svg"); }`,
    };
    expect(imageUrlsInSheets(texts)).toEqual([
      "chrome://a/c.svg",
      "chrome://browser/skin/icons/check.svg",
      "chrome://global/skin/icons/check.svg",
    ]);
  });
});

describe("checkUrlsLoad", () => {
  const load = (url: string, more: Partial<UrlLoad> = {}): UrlLoad => ({
    url,
    loads: true,
    painted: 100,
    opaque: 100,
    ...more,
  });

  const evidence = (urls: readonly UrlLoad[], more: Partial<UrlLoadEvidence> = {}) => ({
    version: "162.0",
    urls: urls.map((each) => each.url),
    target: urls,
    reference: [],
    statedByReference: new Set<string>(),
    ...more,
  });

  it("passes URLs that load and draw something either way", () => {
    const white = load("chrome://a/white.png", { painted: 0 });
    const animated = load("chrome://a/animation.svg", { opaque: 0 });
    expect(checkUrlsLoad(evidence([white, animated])).problems).toEqual([]);
  });

  it("finds a URL that does not load, or draws nothing", () => {
    const broken = load("chrome://a/moved.svg", { loads: false });
    const empty = load("chrome://a/empty.svg", { painted: 0, opaque: 0 });
    expect(checkUrlsLoad(evidence([broken, empty])).problems).toEqual([
      "Image URLs that the restore states and that do not load or draw nothing in Firefox 162.0: chrome://a/moved.svg, chrome://a/empty.svg.",
    ]);
  });

  it("only reports a URL that fails in the reference build too and that its own stylesheets state", () => {
    const stock = load("moz-icon://stock/dialog-error?size=48", { loads: false });
    const moved = load("resource://gre/media/audio.svg", { loads: false });
    const both = evidence([stock, moved], {
      reference: [stock, moved],
      statedByReference: new Set([stock.url]),
    });
    const { problems, report } = checkUrlsLoad(both);
    expect(problems).toEqual([
      "Image URLs that the restore states and that do not load or draw nothing in Firefox 162.0: resource://gre/media/audio.svg.",
    ]);
    expect(report).toMatchObject({ failInTheReferenceBuildToo: [stock.url] });
    const drawnThere = evidence([stock], {
      reference: [load(stock.url)],
      statedByReference: new Set([stock.url]),
    });
    expect(checkUrlsLoad(drawnThere).problems.join()).toMatch(/dialog-error/);
  });

  it("fails when the restore states no image URL, or a URL has not exactly one answer", () => {
    expect(checkUrlsLoad(evidence([])).problems).toEqual([
      "The restore states no image URL, so none was loaded in Firefox 162.0.",
    ]);
    const good = load("chrome://a/good.svg");
    const missing = evidence([good], { urls: [good.url, "chrome://a/unasked.svg"] });
    expect(checkUrlsLoad(missing).problems).toEqual([
      "Image URLs that the restore states and that were not loaded in Firefox 162.0: chrome://a/unasked.svg.",
    ]);
    const twice = evidence([good, good], { urls: [good.url] });
    expect(checkUrlsLoad(twice).problems.join()).toMatch(/loaded more than once.*good\.svg/);
  });

  it("judges only the URLs the restore states", () => {
    const stated = load("chrome://a/good.svg");
    const other = load("resource://a/alias.svg", { loads: false });
    const { problems, report } = checkUrlsLoad(evidence([stated, other], { urls: [stated.url] }));
    expect(problems).toEqual([]);
    expect(report).toMatchObject({ urls: 1 });
  });
});
