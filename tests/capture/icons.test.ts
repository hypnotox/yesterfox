import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  type IconNode,
  protonOnly,
  svgFilesOf,
  urlsOf,
  withoutProton,
} from "../../src/capture/icons.ts";

const manifest = `content global toolkit/content/global/ contentaccessible=yes
skin global classic/1.0 toolkit/skin/classic/global/
resource gre-resources toolkit/res/
resource passwordmgr toolkit/res/passwordmgr/
resource content-accessible resource://gre/contentaccessible/ contentaccessible=yes
override chrome://global/skin/a.svg chrome://global/skin/b.svg
`;

describe("urlsOf", () => {
  const urlOf = urlsOf({ root: "resource://gre/", manifest });

  it("gives a file the URL its folder has in the manifest", () => {
    expect(urlOf("chrome/toolkit/content/global/a/b.svg")).toBe("chrome://global/content/a/b.svg");
    expect(urlOf("chrome/toolkit/skin/classic/global/icons/close.svg")).toBe(
      "chrome://global/skin/icons/close.svg",
    );
    expect(urlOf("chrome/toolkit/res/x.svg")).toBe("resource://gre-resources/x.svg");
  });

  it("lets the deepest folder decide", () => {
    expect(urlOf("chrome/toolkit/res/passwordmgr/x.svg")).toBe("resource://passwordmgr/x.svg");
  });

  it("falls back to the archive's own URL", () => {
    expect(urlOf("contentaccessible/media/audio.svg")).toBe(
      "resource://gre/contentaccessible/media/audio.svg",
    );
  });
});

const node = (
  tag: string,
  attributes: Record<string, string>,
  ...children: IconNode[]
): IconNode => ({ tag, attributes, children });

describe("withoutProton", () => {
  it("leaves Nova's drawing alone in the file, with nothing of the switch", () => {
    const root = node(
      "svg",
      { viewBox: "0 0 16 16", fill: 'a"<&' },
      node("style", {}),
      node("g", { class: "proton" }, node("path", { d: "M0 0z" })),
      node("g", { class: "nova" }, node("path", { d: "M1 1h2z" }), node("path", { d: "M3 3h2z" })),
    );
    expect(withoutProton(root)).toBe(
      '<svg viewBox="0 0 16 16" fill="a&quot;&lt;&amp;"><path d="M1 1h2z"></path><path d="M3 3h2z"></path></svg>',
    );
  });
});

describe("protonOnly", () => {
  it("leaves Proton's drawing alone in the file, with what its group states", () => {
    const root = node(
      "svg",
      { viewBox: "0 0 16 16", fill: "context-fill" },
      node("style", {}),
      node("g", { class: "proton", stroke: "context-stroke" }, node("path", { d: "M0 0z" })),
      node("g", { class: "nova" }, node("path", { d: "M1 1h2z" })),
      node("defs", {}, node("clipPath", { id: "a" })),
    );
    expect(protonOnly(root)).toBe(
      '<svg viewBox="0 0 16 16" fill="context-fill"><g stroke="context-stroke"><path d="M0 0z"></path></g><defs><clipPath id="a"></clipPath></defs></svg>',
    );
  });
});

describe("svgFilesOf", () => {
  it("tells each file by its place, its URL, and a hash of its bytes", () => {
    const text = '<svg><style>@media (-moz-pref("browser.nova.enabled")) {}</style>\u00e9</svg>';
    const [file, moving] = svgFilesOf([
      {
        root: "resource://gre/",
        manifest,
        files: [
          { path: "chrome/toolkit/skin/classic/global/icons/a.svg", text },
          { path: "chrome/toolkit/res/b.svg", text: "<svg><animate/></svg>" },
        ],
      },
    ]);
    expect(file).toEqual({
      archive: "resource://gre/",
      path: "chrome/toolkit/skin/classic/global/icons/a.svg",
      url: "chrome://global/skin/icons/a.svg",
      sha256: createHash("sha256").update(Buffer.from(text, "latin1")).digest("hex"),
      asksNova: true,
      unsteady: false,
    });
    expect(moving).toMatchObject({ asksNova: false, unsteady: true });
  });
});
