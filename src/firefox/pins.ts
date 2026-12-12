export type Platform = "linux" | "win32" | "darwin";

export interface BuildPin {
  readonly version: string;
  readonly url: string;
  readonly sha256: string;
}

const RELEASE_161 = "https://archive.mozilla.org/pub/firefox/releases/161.0";
const RELEASE_162 = "https://archive.mozilla.org/pub/firefox/releases/162.0";

/**
 * The Proton reference: Firefox 161.0, the last release that honours
 * `browser.nova.enabled`. Hashes are from the release's SHA256SUMS file and
 * were confirmed against the downloads on 2026-11-28.
 */
export const REFERENCE_BUILD: Readonly<Record<Platform, BuildPin>> = {
  linux: {
    version: "161.0",
    url: `${RELEASE_161}/linux-x86_64/en-US/firefox-161.0.tar.xz`,
    sha256: "3e9b1e5132d7b53b1ad968c7300281e90e6a0ef57d0656b1516202d686d25733",
  },
  win32: {
    version: "161.0",
    url: `${RELEASE_161}/win64/en-US/Firefox%20Setup%20161.0.exe`,
    sha256: "8368757b8e39ffe0441b2489e051d0d5ffc016c246ed5634495104da0e66fa83",
  },
  darwin: {
    version: "161.0",
    url: `${RELEASE_161}/mac/en-US/Firefox%20161.0.dmg`,
    sha256: "18f398ada9ba9faa5458dc01c2a68fc7df35517283be2e7a421a0867c5f47f83",
  },
};

/** Which of Mozilla's channels a target build is from. */
export type Channel = "release" | "beta" | "nightly";

/**
 * A Firefox build that a restore is made for and checked on, pinned on every
 * system. Each target has a version of its own, as Firefox reports it, which
 * names its restore and its accepted differences.
 */
export interface Target {
  readonly channel: Channel;
  /** The build's name on Mozilla's archive, such as `163.0b3`; Firefox reports a beta as `163.0`. */
  readonly build: string;
  /** What Firefox reports as its version; every pin of the target has it. */
  readonly version: string;
  readonly pins: Readonly<Record<Platform, BuildPin>>;
}

/**
 * The first target: Firefox 162.0, whose restore is generated from its own
 * stylesheets and 161's Proton. It locks `browser.nova.enabled` on, so it is
 * only ever started with Nova on. Hashes are from the release's SHA256SUMS file and were
 * confirmed against the downloads on 2026-12-09.
 */
const RELEASE_TARGET: Target = {
  channel: "release",
  build: "162.0",
  version: "162.0",
  pins: {
    linux: {
      version: "162.0",
      url: `${RELEASE_162}/linux-x86_64/en-US/firefox-162.0.tar.xz`,
      sha256: "3cd015b2a42a2ae679680bfc711c3fcc1e18efc76c0c1a91e3a020b5a1747c03",
    },
    win32: {
      version: "162.0",
      url: `${RELEASE_162}/win64/en-US/Firefox%20Setup%20162.0.exe`,
      sha256: "d39a510cb4c0053ff75619cd7ef2a26e6eb7cea7f3b0ba1dcc441d2002431990",
    },
    darwin: {
      version: "162.0",
      url: `${RELEASE_162}/mac/en-US/Firefox%20162.0.dmg`,
      sha256: "5a4df3dcf430831b698bc5ba95a2bf607a05401aab25630223261e382bcdd536",
    },
  },
};

const BETA_163 = "https://archive.mozilla.org/pub/firefox/releases/163.0b3";

/**
 * The beta, which stands for Developer Edition too: Developer Edition 163.0b3
 * has the same stylesheets and icons byte for byte. Firefox reports a beta's
 * version without the beta's number. Hashes are from the release's
 * SHA256SUMS file, fetched on 2026-12-12.
 */
const BETA_TARGET: Target = {
  channel: "beta",
  build: "163.0b3",
  version: "163.0",
  pins: {
    linux: {
      version: "163.0",
      url: `${BETA_163}/linux-x86_64/en-US/firefox-163.0b3.tar.xz`,
      sha256: "c84586d2053f64e1566631d362f1eff5d053e00ab1b3256930150424f6cd4ffa",
    },
    win32: {
      version: "163.0",
      url: `${BETA_163}/win64/en-US/Firefox%20Setup%20163.0b3.exe`,
      sha256: "c372b623663b10765141e9e0a2f027d7cb68758eae4cb7ea34099ae74643e3c9",
    },
    darwin: {
      version: "163.0",
      url: `${BETA_163}/mac/en-US/Firefox%20163.0b3.dmg`,
      sha256: "a7f51f7d59bb2ecf1f439620f0ec17e6e9fd268b52e8bd1a568747b5b34a4a06",
    },
  },
};

const NIGHTLY_164 =
  "https://archive.mozilla.org/pub/firefox/nightly/2026/12/2026-12-11-21-46-55-mozilla-central";

/**
 * The Nightly of 2026-12-11, build 20261211214655 from mozilla-central
 * 3e03e4308b18. Every Nightly of a cycle reports the same version, so the
 * pin, not the version, says which one is judged. Hashes are from each
 * build's `.checksums` file, fetched on 2026-12-12.
 */
const NIGHTLY_TARGET: Target = {
  channel: "nightly",
  build: "164.0a1",
  version: "164.0a1",
  pins: {
    linux: {
      version: "164.0a1",
      url: `${NIGHTLY_164}/firefox-164.0a1.en-US.linux-x86_64.tar.xz`,
      sha256: "b9b6fab3865b1bc412802278e22e6d6b73af75f272390f0d6580f1bfd8a756a3",
    },
    win32: {
      version: "164.0a1",
      url: `${NIGHTLY_164}/firefox-164.0a1.en-US.win64.installer.exe`,
      sha256: "0e798ecf7eee016853778fef9b4ccbe6248eb857a47d98da2d780ab910d7a119",
    },
    darwin: {
      version: "164.0a1",
      url: `${NIGHTLY_164}/firefox-164.0a1.en-US.mac.dmg`,
      sha256: "14b9b9382f383dcb57aea082b2944a6791b7e7533723927ab34a46dfc86917da",
    },
  },
};

/**
 * Every target, the release first. The restore check judges each on its own,
 * and the site offers each that passed (docs/decisions/later-targets.md).
 */
export const TARGETS: readonly Target[] = [RELEASE_TARGET, BETA_TARGET, NIGHTLY_TARGET];

/**
 * The release target's pins, which the instrument check measures beside the
 * reference build.
 */
export const TARGET_BUILD: Readonly<Record<Platform, BuildPin>> = RELEASE_TARGET.pins;

/** The target that Firefox reports as `version`; throws naming the known ones if there is none. */
export function targetOf(version: string): Target {
  const target = TARGETS.find((each) => each.version === version);
  if (!target) {
    const known = TARGETS.map((each) => each.version).join(", ");
    throw new Error(`No target is Firefox ${version}; the targets are ${known}.`);
  }
  return target;
}

export function currentPlatform(): Platform {
  const { platform } = process;
  if (platform === "linux" || platform === "win32" || platform === "darwin") return platform;
  throw new Error(`Unsupported platform: ${platform}`);
}
