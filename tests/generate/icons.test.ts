import postcss from "postcss";
import { describe, expect, it } from "vitest";
import type { IconNode, SvgFile } from "../../src/capture/icons.ts";
import {
  deriveIconRestore,
  type IconSource,
  type LocatedIcon,
  locate,
  outlineOf,
  type ProbedIcon,
  type TargetIcons,
  urlAliases,
  withTargetUrls,
} from "../../src/generate/icons.ts";

type Attributes = Record<string, string>;
const node = (tag: string, attributes: Attributes = {}, ...children: IconNode[]): IconNode => ({
  tag,
  attributes,
  children,
});
const path = (d: string, attributes: Attributes = {}) => node("path", { d, ...attributes });
const g = (design: string, ...children: IconNode[]) => node("g", { class: design }, ...children);
const URL = "chrome://x/skin/a.svg";
const source = (
  proton: IconNode,
  nova: IconNode,
  root: Attributes = {},
  url = URL,
): IconSource => ({
  url,
  otherUrls: [],
  root: node("svg", { viewBox: "0 0 16 16", ...root }, node("style"), proton, nova),
});
const NOVA = g("nova", path("M1 1h2z"), path("M3 3h2z"));

const OWN = `url-prefix("${URL}")`;

/** The declarations of each rule that shows something, by its selector, in one document's rules. */
function drawn(css: string, where = OWN) {
  const rules: { selector: string; style: Attributes }[] = [];
  postcss.parse(css).walkAtRules("-moz-document", (document) => {
    if (document.params !== where) return;
    document.walkRules((rule) => {
      const style: Attributes = {};
      rule.each((child) => {
        if (child.type !== "decl") return;
        expect(child.important).toBe(true);
        style[child.prop] = child.value;
      });
      if (style.display === "inline") rules.push({ selector: rule.selector, style });
    });
  });
  return rules;
}
const derive = (...sources: IconSource[]) => deriveIconRestore(sources);

describe("deriveIconRestore", () => {
  it("states every paint, taken from the root down, so that nothing comes from the file", () => {
    const proton = node("g", { class: "proton", stroke: "context-stroke" }, path("M0 0h1z"));
    const root = { fill: "context-fill", "fill-opacity": "context-fill-opacity" };
    const [rule] = drawn(derive(source(proton, NOVA, root)).part.css);
    expect(rule?.style).toMatchObject({
      all: "unset",
      d: 'path("M0 0h1z")',
      fill: "context-fill",
      "fill-opacity": "context-fill-opacity",
      "fill-rule": "nonzero",
      stroke: "context-stroke",
      "stroke-width": "1",
    });
  });

  it("draws alike-painted shapes as one, with a relative first move made absolute", () => {
    const proton = g("proton", path("M0 0h1z"), path("m4 5-1 2z"), node("circle", { r: "2" }));
    const rules = drawn(derive(source(proton, NOVA)).part.css);
    expect(rules.map((rule) => rule.style.d)).toEqual([
      'path("M0 0h1z M4 5l-1 2z M-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0z")',
    ]);
  });

  it("draws what is painted differently on paths beside each other, in order", () => {
    const proton = g("proton", path("M0 0h1z"), path("M2 2h1z", { fill: "red" }));
    const rules = drawn(derive(source(proton, NOVA)).part.css);
    expect(rules.map((rule) => rule.style.fill)).toEqual(["black", "red"]);
    expect(rules[1]?.selector).toContain("svg|path:nth-child(2 of svg|path)");
  });

  it("draws a circle below on the circle of a file that has too few paths", () => {
    const proton = g(
      "proton",
      node("circle", { cx: "7", cy: "8", r: "6", fill: "blue" }),
      path("M2 2h1z"),
    );
    const nova = g("nova", node("circle", { r: "8" }), path("M1 1h2z"));
    const [circle, onPath] = drawn(derive(source(proton, nova)).part.css);
    expect(circle?.selector).toMatch(/^svg\|circle/);
    expect(circle?.style).toMatchObject({ cx: "7px", cy: "8px", r: "6px", fill: "blue" });
    expect(circle?.style.d).toBeUndefined();
    expect(onPath?.style.d).toBe('path("M2 2h1z")');
  });

  it("leaves out only what is faint where there is no room, and says so", () => {
    const faint = path("M0 0h1z", { "fill-opacity": ".1" });
    const proton = g("proton", faint, path("M2 2h1z"), path("M3 3h1z", { fill: "red" }));
    const { part, report } = derive(source(proton, NOVA));
    expect(drawn(part.css)).toHaveLength(2);
    expect(report.faintLeftOut).toEqual([URL]);
    const strong = path("M0 0h1z", { fill: "blue" });
    const tooMany = g("proton", strong, path("M2 2h1z"), path("M3 3h1z", { fill: "red" }));
    expect(derive(source(tooMany, NOVA)).report.notRedrawn[URL]).toMatch(/3 paints, and 2 paths/);
  });

  it("carries a scale over about the origin, and refuses what it does not know", () => {
    const scaled = node("g", { class: "proton", transform: "scale(0.5)" }, path("M0 0h1z"));
    const [rule] = drawn(derive(source(scaled, NOVA)).part.css);
    expect(rule?.style).toMatchObject({ transform: "scale(0.5)", "transform-origin": "0 0" });
    const refused: [IconNode, RegExp][] = [
      [node("g", { class: "proton", transform: "rotate(9)" }, path("M0 0z")), /transform of g/],
      [node("g", { class: "proton", opacity: ".5" }, path("M0 0z")), /opacity of g/],
      [g("proton", path("M0 0z", { mask: "url(#a)" })), /mask of path/],
      [g("proton", node("text")), /element text/],
    ];
    const odd = derive(source(g("proton", path("M0 0z")), NOVA, { transform: "scale(2)" }));
    expect(odd.report.notRedrawn[URL]).toMatch(/transform of svg/);
    for (const [proton, why] of refused) {
      const { part, report } = derive(source(proton, NOVA));
      expect(report.notRedrawn[URL]).toMatch(why);
      expect(part.css).toBe("");
    }
  });

  it("ignores a clip around the whole icon and refuses any other", () => {
    const clipped = (clip: IconNode) => ({
      url: URL,
      otherUrls: [],
      root: node(
        "svg",
        {},
        g("proton", path("M0 0h1z", { "clip-path": "url(#a)" })),
        NOVA,
        node("defs", {}, node("clipPath", { id: "a" }, clip)),
      ),
    });
    expect(derive(clipped(path("M0 0h16v16H0z"))).report.redrawn[URL]).toBe(1);
    const part = path("M0 0h8v16H0z");
    expect(derive(clipped(part)).report.notRedrawn[URL]).toMatch(/clip-path/);
  });

  it("draws a file wherever it is asked for, by any of its URLs", () => {
    const other = "chrome://y/content/b.svg";
    const { part } = derive({ ...source(g("proton", path("M0 0h1z")), NOVA), otherUrls: [other] });
    expect(drawn(part.css, `url-prefix("${URL}"), url-prefix("${other}")`)).toHaveLength(1);
  });

  it("draws the default page icon only where the file is Firefox's own", () => {
    const url = "chrome://global/skin/icons/defaultFavicon.svg";
    const { part } = derive(source(g("proton", path("M0 0h1z")), NOVA, {}, url));
    expect(drawn(part.css, 'url-prefix("page-icon:")')).toHaveLength(1);
    const roots: string[] = [];
    postcss.parse(part.css).walkAtRules("-moz-document", (document) => {
      if (!document.params.includes("page-icon:")) return;
      document.each((child) => {
        if (child.type === "rule") roots.push(child.selector);
      });
    });
    expect(roots).toEqual(['svg|svg:root:has(svg|path[d="M1 1h2z"]):has(svg|path[d="M3 3h2z"])']);
  });
});

describe("outlineOf", () => {
  it("gives the outlines of the shapes an icon is made of", () => {
    expect(outlineOf(node("rect", { x: "1", y: "2", width: "3", height: "4" }))).toBe(
      "M1 2h3v4h-3z",
    );
    expect(outlineOf(node("rect", { width: "8", height: "6", rx: "2" }))).toBe(
      "M2 0h4a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-4a2 2 0 0 1 -2 -2v-2a2 2 0 0 1 2 -2z",
    );
    expect(outlineOf(path("m1.5.5-1 2"))).toBe("M1.5 .5l-1 2");
    expect(outlineOf(path("m1 2h3"))).toBe("M1 2h3");
    expect(outlineOf(path("m1,2,3,4z"))).toBe("M1 2l3,4z");
  });
});

describe("locate", () => {
  const GRE = "resource://gre/";
  const file = (path: string, sha256: string, more: Partial<SvgFile> = {}): SvgFile => ({
    archive: GRE,
    path,
    url: `${GRE}${path}`,
    sha256,
    asksNova: false,
    unsteady: false,
    ...more,
  });
  const probed = ({ archive, path, url, sha256 }: SvgFile): ProbedIcon => ({
    url,
    otherUrls: [],
    root: node("svg"),
    archive,
    path,
    sha256,
  });
  const stays = file("chrome/a.svg", "a", { asksNova: true });
  const moves = file("chrome/media/b.svg", "b", { asksNova: true });
  const reference = [stays, moves, file("chrome/c.svg", "c")];

  it("finds a file at its place, even with other bytes, and one that moved by its bytes", () => {
    const target = [
      file("chrome/a.svg", "a stripped"),
      file("contentaccessible/media/b.svg", "b", { asksNova: true }),
      file("chrome/c.svg", "c"),
    ];
    const found = locate([probed(stays), probed(moves)], reference, target);
    expect(found.located.map(({ url, by, file }) => [url, by, file.path])).toEqual([
      [stays.url, "path", "chrome/a.svg"],
      [moves.url, "text", "contentaccessible/media/b.svg"],
    ]);
    expect(found.notLocated).toEqual([]);
    expect(found.asksNova).toEqual([`${GRE}contentaccessible/media/b.svg`]);
    expect(found.added).toEqual([]);
  });

  it("does not find a file that neither its place nor its bytes tell, or several files tell", () => {
    const none = locate([probed(moves)], reference, [file("chrome/media/x.svg", "x")]);
    expect(none.located).toEqual([]);
    expect(none.notLocated).toEqual([
      { url: moves.url, why: `no file at ${GRE}chrome/media/b.svg and none with its bytes` },
    ]);
    const several = locate([probed(moves)], reference, [
      file("one/b.svg", "b"),
      file("two/b.svg", "b"),
    ]);
    expect(several.located).toEqual([]);
    expect(several.notLocated[0]?.why).toMatch(/2 with its bytes: .*one\/b\.svg, .*two\/b\.svg/);
    // Gone is what the target has neither at its place nor by its bytes.
    expect(none.gone).toEqual([stays.url, moves.url, reference[2]?.url]);
    expect(several.gone).toEqual([stays.url, reference[2]?.url]);
  });

  it("lists the target's files that the reference build has neither at their place nor with their bytes", () => {
    const target = [
      file("chrome/a.svg", "a"),
      file("chrome/new.svg", "new", { unsteady: true }),
      file("elsewhere/c.svg", "c"),
      file("chrome/c.svg", "changed"),
    ];
    const { added } = locate([], reference, target);
    expect(added).toEqual([{ url: `${GRE}chrome/new.svg`, unsteady: true }]);
  });
});

describe("withTargetUrls", () => {
  const source: IconSource = {
    url: "chrome://global/skin/media/audio.svg",
    otherUrls: ["chrome://global/skin/media/audio-alias.svg"],
    root: node("svg"),
  };
  const target = (more: Partial<TargetIcons> = {}): TargetIcons => ({
    version: "162.0",
    located: [
      {
        url: source.url,
        by: "text",
        urls: [
          "resource://gre/contentaccessible/media/audio.svg",
          "resource://content-accessible/media/audio.svg",
          "chrome://global/skin/media/audio-alias.svg",
        ],
      },
    ],
    notLocated: [],
    asksNova: [],
    added: [],
    gone: [],
    ...more,
  });

  it("names the URLs of both builds once each", () => {
    expect(withTargetUrls([source], target())).toEqual([
      {
        ...source,
        otherUrls: [
          "chrome://global/skin/media/audio-alias.svg",
          "resource://gre/contentaccessible/media/audio.svg",
          "resource://content-accessible/media/audio.svg",
        ],
      },
    ]);
  });

  it("refuses an icon that the target was not found to have", () => {
    const lost = target({
      located: [],
      notLocated: [{ url: source.url, why: "2 with its bytes" }],
    });
    expect(() => withTargetUrls([source], lost)).toThrow(/audio\.svg \(2 with its bytes\)/);
    expect(() => withTargetUrls([source], target({ located: [] }))).toThrow(/not looked for/);
  });

  it("leaves out an icon that the target no longer has at all", () => {
    const why = "no file and none with its bytes";
    const gone = target({
      located: [],
      notLocated: [{ url: source.url, why }],
      gone: [source.url],
    });
    expect(withTargetUrls([source], gone)).toEqual([]);
  });
});

describe("urlAliases", () => {
  const MEDIA = "chrome://global/skin/media/";
  const GRE = "resource://gre/contentaccessible/media/";
  const ACCESSIBLE = "resource://content-accessible/media/";
  const moved = (name: string): LocatedIcon => ({
    url: `${MEDIA}${name}`,
    by: "text",
    urls: [`${GRE}${name}`, `${ACCESSIBLE}${name}`],
  });
  const stayed: LocatedIcon = {
    url: "chrome://browser/skin/a.svg",
    by: "path",
    urls: ["chrome://browser/skin/a.svg", "chrome://browser/skin/b.svg"],
  };
  const sheets = {
    "chrome://browser/skin/browser.css": `.mute { list-style-image: url("${ACCESSIBLE}audio.svg"); }
      .b { list-style-image: url(chrome://browser/skin/b.svg); }`,
    "resource://content-accessible/media.css": ".pause { background: url( 'media/pause.svg' ); }",
  };

  it("gives a moved icon the URL the target's stylesheets name it by, or else its archive's", () => {
    const aliases = urlAliases([moved("audio.svg"), moved("play.svg")], sheets);
    expect([...aliases]).toEqual([
      [`${MEDIA}audio.svg`, `${ACCESSIBLE}audio.svg`],
      [`${MEDIA}play.svg`, `${GRE}play.svg`],
    ]);
  });

  it("reads a relative URL against its sheet", () => {
    const aliases = urlAliases([moved("pause.svg")], sheets);
    expect(aliases.get(`${MEDIA}pause.svg`)).toBe(`${ACCESSIBLE}pause.svg`);
  });

  it("gives none to an icon that stayed at its place, or whose URL the target still has by its own URL", () => {
    const same: LocatedIcon = { url: `${MEDIA}x.svg`, by: "text", urls: [`${MEDIA}x.svg`] };
    expect([...urlAliases([stayed, same], sheets)]).toEqual([]);
  });
});
