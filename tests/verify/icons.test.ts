import { describe, expect, it } from "vitest";
import type { Icon } from "../../src/capture/icons.ts";
import { assessIcons, MAY_LOOK_ALIKE } from "../../src/verify/icons.ts";

const icon = (name: string, drawing: string, more: Partial<Icon> = {}): Icon => ({
  name,
  drawing,
  asksNova: false,
  unsteady: false,
  ...more,
});

/** Icons of which Nova draws one differently and the restore puts it back. */
function evidence() {
  const icons = (close: string) => [
    icon("chrome://x/close.svg", close, { asksNova: true }),
    icon("chrome://x/logo.svg", "logo"),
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
    expect(scope).toEqual(["chrome://x/close.svg"]);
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
    expect(remaining).toEqual(["chrome://x/close.svg"]);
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

  it("finds a build in which nothing asks for the pref", () => {
    const deaf = (icons: readonly Icon[]) => icons.map((each) => ({ ...each, asksNova: false }));
    const { proton, nova, protonRestored, novaRestored } = evidence();
    const { problems } = assessIcons({
      proton: deaf(proton),
      nova: deaf(nova),
      protonRestored: deaf(protonRestored),
      novaRestored: deaf(novaRestored),
    });
    expect(problems.join()).toMatch(/No icon of the build asks/);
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

  it("refuses to compare different lists of icons", () => {
    const { proton, nova, protonRestored, novaRestored } = evidence();
    expect(() =>
      assessIcons({ proton, nova: nova.slice(1), protonRestored, novaRestored }),
    ).toThrow(/same icons in "proton" and in "nova"/);
  });
});
