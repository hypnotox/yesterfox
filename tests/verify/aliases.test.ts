import { describe, expect, it } from "vitest";
import type { SvgFile, UrlLoad } from "../../src/capture/icons.ts";
import { aliasesByBytes, aliasesThatLoad, checkAliases } from "../../src/verify/aliases.ts";

const file = (
  archive: string,
  path: string,
  url: string,
  sha256: string,
  asksNova = true,
): SvgFile => ({
  archive,
  path,
  url,
  sha256,
  asksNova,
  unsteady: false,
});

// In the reference build, audio.svg and controls.svg are skin files; the
// target moved both, byte for byte, and names audio.svg by two URLs.
const audio = "chrome://global/skin/media/audio.svg";
const controls = "chrome://global/skin/media/controls.svg";
const moved = "resource://gre/contentaccessible/media/audio.svg";
const named = "resource://content-accessible/media/audio.svg";
const reference = [
  file("resource://gre/", "chrome/skin/media/audio.svg", audio, "a"),
  file("resource://gre/", "chrome/skin/media/controls.svg", controls, "b", false),
  file("resource://gre/", "chrome/skin/close.svg", "chrome://global/skin/close.svg", "c"),
];
const target = [
  file("resource://gre/", "contentaccessible/media/audio.svg", moved, "a"),
  file(
    "resource://gre/",
    "contentaccessible/media/controls.svg",
    "resource://gre/contentaccessible/media/controls.svg",
    "b",
    false,
  ),
  file("resource://gre/", "chrome/skin/close.svg", "chrome://global/skin/close.svg", "C"),
];
const places = new Map([
  [moved, "jar:omni.ja!/contentaccessible/media/audio.svg"],
  [named, "jar:omni.ja!/contentaccessible/media/audio.svg"],
  ["chrome://global/skin/close.svg", "jar:omni.ja!/chrome/skin/close.svg"],
]);

describe("aliasesByBytes", () => {
  it("finds the files asking for the pref that moved byte for byte, and lists the others apart", () => {
    expect(aliasesByBytes(reference, target)).toEqual({
      aliases: [{ reference: audio, target: moved }],
      ambiguous: [],
      movedWithoutPref: [
        { reference: controls, target: "resource://gre/contentaccessible/media/controls.svg" },
      ],
    });
  });

  it("tells no alias where several files have the bytes", () => {
    const twice = [...target, file("resource:///", "x/audio.svg", "resource:///x/audio.svg", "a")];
    const derived = aliasesByBytes(reference, twice);
    expect(derived.aliases).toEqual([]);
    expect(checkAliases([], derived, places).join()).toMatch(/more than once.*x\/audio\.svg/);
  });

  it("tells no alias for a file that moved in its archive but kept its URL", () => {
    const kept = [
      file("resource://gre/", "skin/media/audio.svg", audio, "a"),
      file("resource://gre/", "skin/media/controls.svg", controls, "b", false),
      file("resource:///", "x/audio.svg", "resource:///x/audio.svg", "a"),
    ];
    const derived = aliasesByBytes(reference, kept);
    expect(derived).toEqual({ aliases: [], ambiguous: [], movedWithoutPref: [] });
    expect(checkAliases([], derived, places)).toEqual([]);
  });
});

describe("checkAliases", () => {
  const derived = aliasesByBytes(reference, target);

  it("passes the generator's table where it names the same file by another URL", () => {
    expect(checkAliases([{ reference: audio, target: named }], derived, places)).toEqual([]);
  });

  it("finds a table that differs from the one the bytes give", () => {
    expect(checkAliases([], derived, places).join()).toMatch(/no alias for it/);
    const wrongFile = [{ reference: audio, target: "chrome://global/skin/close.svg" }];
    expect(checkAliases(wrongFile, derived, places).join()).toMatch(
      /leads to jar:omni\.ja!\/chrome\/skin\/close\.svg, but the file with its bytes is/,
    );
    const extra = [
      { reference: audio, target: named },
      { reference: "chrome://global/skin/close.svg", target: "chrome://global/skin/close.svg" },
    ];
    expect(checkAliases(extra, derived, places).join()).toMatch(
      /aliases chrome:\/\/global\/skin\/close\.svg .* does not have that file moved/,
    );
    const nowhere = [{ reference: audio, target: "resource://nowhere/audio.svg" }];
    expect(checkAliases(nowhere, derived, places).join()).toMatch(/Where resource:\/\/nowhere/);
    const twice = [
      { reference: audio, target: named },
      { reference: audio, target: moved },
    ];
    expect(checkAliases(twice, derived, places).join()).toMatch(/more than once: .*audio\.svg/);
  });
});

describe("aliasesThatLoad", () => {
  it("keeps only the aliases whose target URL loads and draws something", () => {
    const load = (url: string, loads: boolean): UrlLoad => ({ url, loads, painted: 9, opaque: 9 });
    const aliases = [
      { reference: audio, target: named },
      { reference: controls, target: "resource://content-accessible/media/controls.svg" },
      { reference: "chrome://a/play.svg", target: "resource://gre/play.svg" },
    ];
    const loads = [load(named, true), load(aliases[1]?.target ?? "", false)];
    expect(aliasesThatLoad(aliases, loads)).toEqual([aliases[0]]);
  });
});
