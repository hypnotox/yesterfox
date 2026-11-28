// One-off experiment: does the window still change long after a capture has
// judged it settled? Captures, waits, snapshots once more, and compares.

import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { snapshotWhenStable } from "./capture/snapshot.ts";
import { compareCaptures, isEmpty } from "./compare/compare.ts";
import { installBuild } from "./firefox/install.ts";
import { currentPlatform, REFERENCE_BUILD } from "./firefox/pins.ts";
import { withBrowser } from "./firefox/session.ts";

const WAIT_MS = 75_000;
const platform = currentPlatform();
const binary = await installBuild(
  REFERENCE_BUILD[platform],
  platform,
  join(import.meta.dirname, "..", ".cache"),
);
const results = await Promise.all(
  [false, true].map((nova) =>
    withBrowser(binary, platform, { nova, density: "normal", scheme: "light" }, async (client) => {
      const settled = await client.executeScript(snapshotWhenStable, [750, 3, 60_000]);
      await delay(WAIT_MS);
      const later = await client.executeScript(snapshotWhenStable, [0, 1, 60_000]);
      const comparison = compareCaptures(settled, later);
      return {
        nova,
        unchangedAfterMs: WAIT_MS,
        unchanged: isEmpty(comparison),
        elementsOnlyBefore: comparison.elementsOnlyInA.slice(0, 5),
        elementsOnlyAfter: comparison.elementsOnlyInB.slice(0, 5),
        differences: comparison.differences.length,
        first: comparison.differences.slice(0, 8),
      };
    }),
  ),
);
console.log(`OBSERVED ${JSON.stringify({ platform, results })}`);
