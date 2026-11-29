// Generates the restore from the pinned reference build on this machine and
// checks, in each state, what it does to that build.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { captureWindow } from "./capture/capture.ts";
import { countElements, ownDifferences } from "./compare/compare.ts";
import { installBuild } from "./firefox/install.ts";
import { currentPlatform, REFERENCE_BUILD } from "./firefox/pins.ts";
import { probeSheets, sheetOccurrences } from "./generate/sheets.ts";
import { deriveTokenRestore } from "./generate/tokens.ts";
import { writeRestore } from "./restore/restore.ts";
import { assessRestore } from "./verify/restore.ts";
import { STATES } from "./verify/states.ts";

const root = join(import.meta.dirname, "..");
const platform = currentPlatform();
const pin = REFERENCE_BUILD[platform];
const outDir = join(root, "out", "restore");
const binary = await installBuild(pin, platform, join(root, ".cache"));
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const probe = await probeSheets(binary, platform);
await writeFile(join(outDir, "probe.json"), JSON.stringify(probe));
const tokens = deriveTokenRestore(sheetOccurrences(probe));
const restore = await writeRestore(join(outDir, "chrome"), [tokens]);
await writeFile(join(outDir, "derivation.json"), JSON.stringify(tokens.report, null, 2));

const problems: string[] = [];
const summary: Record<string, unknown> = {
  platform,
  version: pin.version,
  restore: restore.marker,
  tokens: tokens.report.tokens,
  tokensOnlyNovaHas: tokens.report.novaOnly.length,
  rulesNotCarriedOver: tokens.report.unsupported.length,
};
for (const [name, state] of Object.entries(STATES)) {
  const proton = await captureWindow(binary, platform, { ...state, nova: false });
  const nova = await captureWindow(binary, platform, { ...state, nova: true });
  const protonRestored = await captureWindow(binary, platform, { ...state, nova: false, restore });
  const novaRestored = await captureWindow(binary, platform, { ...state, nova: true, restore });

  const assessment = assessRestore({ proton, nova, protonRestored, novaRestored });
  problems.push(...assessment.problems.map((problem) => `${name}: ${problem}`));

  const elements = (differences: Parameters<typeof countElements>[0]) => countElements(differences);
  const own = (differences: typeof assessment.scope) =>
    ownDifferences(
      {
        elementsOnlyInA: [],
        elementsOnlyInB: [],
        propertiesOnlyInA: [],
        propertiesOnlyInB: [],
        differences,
      },
      proton,
    );
  summary[name] = {
    novaChanges: elements(own(assessment.scope)),
    stillDifferent: elements(own(assessment.remaining)),
    changedByTheRestoreAlone: elements(assessment.sideEffects),
    changedOnProton: elements(assessment.onProton),
  };
  await writeFile(
    join(outDir, `remaining-${name}.json`),
    JSON.stringify(
      { remaining: own(assessment.remaining), sideEffects: assessment.sideEffects },
      null,
      1,
    ),
  );
}

summary.problems = problems;
await writeFile(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length > 0) process.exitCode = 1;
