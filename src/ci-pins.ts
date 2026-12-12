// Prints, for the Reference workflow, as `name=value` lines for
// $GITHUB_OUTPUT:
//
// - with `--targets`, `targets=` and the version of every target as a JSON
//   list, which the restore check's matrix runs one job for each;
// - otherwise the cache key and folder of the reference build and of a target
//   on this system: the target whose version is given, or the release target,
//   which the instrument check measures. Each build is cached on its own,
//   keyed on its version and hash, so that pinning one anew leaves the
//   other's entry in place.

import { buildFolder } from "./firefox/install.ts";
import {
  type BuildPin,
  currentPlatform,
  REFERENCE_BUILD,
  TARGET_BUILD,
  TARGETS,
  targetOf,
} from "./firefox/pins.ts";

const [asked] = process.argv.slice(2);
if (asked === "--targets") {
  console.log(`targets=${JSON.stringify(TARGETS.map(({ version }) => version))}`);
} else {
  const platform = currentPlatform();
  const builds: Record<string, BuildPin> = {
    reference: REFERENCE_BUILD[platform],
    target: asked === undefined ? TARGET_BUILD[platform] : targetOf(asked).pins[platform],
  };
  for (const [name, pin] of Object.entries(builds)) {
    console.log(`${name}_key=firefox-${platform}-${pin.version}-${pin.sha256}`);
    // The folder installBuild unpacks the build into and marks complete; with
    // forward slashes, which the workflow's paths and hashFiles take everywhere.
    console.log(`${name}_dir=.cache/${buildFolder(pin, platform)}`);
  }
}
