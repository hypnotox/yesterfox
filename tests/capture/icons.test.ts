import { describe, expect, it } from "vitest";
import { urlsOf } from "../../src/capture/icons.ts";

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
