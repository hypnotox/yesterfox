// Prints, for the Reference workflow, the cache key and folder of each pinned
// build on this system, as `name=value` lines for $GITHUB_OUTPUT. Each build
// is cached on its own, keyed on its version and hash, so that pinning one
// anew leaves the other's entry in place.

import { buildFolder } from "./firefox/install.ts";
import { type BuildPin, currentPlatform, REFERENCE_BUILD, TARGET_BUILD } from "./firefox/pins.ts";

const platform = currentPlatform();
const builds: Record<string, BuildPin> = {
  reference: REFERENCE_BUILD[platform],
  target: TARGET_BUILD[platform],
};
for (const [name, pin] of Object.entries(builds)) {
  console.log(`${name}_key=firefox-${platform}-${pin.version}-${pin.sha256}`);
  // The folder installBuild unpacks the build into and marks complete; with
  // forward slashes, which the workflow's paths and hashFiles take everywhere.
  console.log(`${name}_dir=.cache/${buildFolder(pin, platform)}`);
}
