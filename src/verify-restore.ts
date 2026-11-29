// Generates the restore from the pinned reference build on this machine and
// checks, in each scene and state, what it does to that build.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { captureWindow } from "./capture/capture.ts";
import {
  type Comparison,
  countElements,
  type Difference,
  ownDifferences,
} from "./compare/compare.ts";
import { installBuild } from "./firefox/install.ts";
import { currentPlatform, REFERENCE_BUILD } from "./firefox/pins.ts";
import { SCENES } from "./firefox/scenes.ts";
import { allEnded, withBrowser } from "./firefox/session.ts";
import { derivePropertyRestore } from "./generate/properties.ts";
import { probeSheets, sheetOccurrences } from "./generate/sheets.ts";
import { BUILT_DIFFERENTLY } from "./generate/structure.ts";
import { deriveTokenRestore } from "./generate/tokens.ts";
import { writeRestore } from "./restore/restore.ts";
import { checkLoaded, loadedUserChrome } from "./verify/loaded.ts";
import { assessRestore, RESTORED_IN } from "./verify/restore.ts";
import { STATES } from "./verify/states.ts";

const root = join(import.meta.dirname, "..");
const platform = currentPlatform();
const pin = REFERENCE_BUILD[platform];
const outDir = join(root, "out", "restore");
const binary = await installBuild(pin, platform, join(root, ".cache"));
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const probe = await probeSheets(binary, platform, Object.values(SCENES));
await writeFile(join(outDir, "probe.json"), JSON.stringify(probe));
const occurrences = sheetOccurrences(probe);
const reach = { ...probe, builtDifferently: BUILT_DIFFERENTLY };
const tokens = deriveTokenRestore(occurrences, reach);
const properties = derivePropertyRestore(occurrences, reach);
const restore = await writeRestore(join(outDir, "chrome"), [tokens, properties]);
await writeFile(
  join(outDir, "derivation.json"),
  JSON.stringify({ tokens: tokens.report, properties: properties.report }, null, 2),
);

const problems: string[] = [];
const summary: Record<string, unknown> = {
  platform,
  version: pin.version,
  restore: restore.marker,
  tokensPutBack: tokens.report.restored,
  tokensOnlyNovaHas: tokens.report.novaOnly.length,
  tokenRulesNotCarriedOver: tokens.report.unsupported.length,
  declarationsUndone: properties.report.cancelling,
  declarationsStatedAgain: properties.report.replayed,
  declarationsNotCarriedOver: properties.report.unsupported.length,
  declarationsThatLeaveTheirElementsAlone: properties.report.leftAlone.length,
  stylesheetBytes: 0,
};

const loaded = await withBrowser(
  binary,
  platform,
  { nova: true, density: "normal", scheme: "light", restore },
  (client) => client.executeScript(loadedUserChrome, []),
);
const written = await readFile(join(restore.dir, "userChrome.css"), "utf8");
summary.stylesheetBytes = Buffer.byteLength(written);
problems.push(...checkLoaded(written, loaded, probe.longhands));

const empty: Comparison = {
  elementsOnlyInA: [],
  elementsOnlyInB: [],
  propertiesOnlyInA: [],
  propertiesOnlyInB: [],
  differences: [],
};
for (const [sceneName, scene] of Object.entries(SCENES)) {
  const known = RESTORED_IN[sceneName];
  if (!known) throw new Error(`No known difference says that the scene ${sceneName} is measured.`);
  const counts: Record<string, unknown> = {};
  for (const [stateName, state] of Object.entries(STATES)) {
    const capture = (nova: boolean, restored: boolean) =>
      captureWindow(
        binary,
        platform,
        { ...state, nova, ...(scene ? { scene } : {}), ...(restored ? { restore } : {}) },
        tokens.tokens,
        BUILT_DIFFERENTLY.join(", "),
      );
    // The four browsers run at once; each waits for its own window to settle.
    const [proton, nova, protonRestored, novaRestored] = await allEnded([
      capture(false, false),
      capture(true, false),
      capture(false, true),
      capture(true, true),
    ]);
    const assessment = assessRestore({ proton, nova, protonRestored, novaRestored }, known);
    const where = `${sceneName}, ${stateName}`;
    problems.push(...assessment.problems.map((problem) => `${where}: ${problem}`));

    const own = (differences: readonly Difference[]) =>
      ownDifferences({ ...empty, differences }, proton);
    counts[stateName] = {
      elementsNovaChanges: countElements(own(assessment.scope)),
      elementsStillDifferent: countElements(own(assessment.remaining)),
      elementsMovedByWhatRemains: countElements(assessment.sideEffects),
    };
    await writeFile(
      join(outDir, `remaining-${sceneName}-${stateName}.json`),
      JSON.stringify(
        { remaining: own(assessment.remaining), sideEffects: assessment.sideEffects },
        null,
        1,
      ),
    );
  }
  summary[sceneName] = counts;
}

summary.problems = problems;
await writeFile(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length > 0) process.exitCode = 1;
