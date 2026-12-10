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

/**
 * The first target: Firefox 162.0, whose restore is generated from its own
 * stylesheets and 161's Proton. It locks `browser.nova.enabled` on, so it is
 * only ever started with Nova on. Hashes are from the release's SHA256SUMS file and were
 * confirmed against the downloads on 2026-12-09.
 */
export const TARGET_BUILD: Readonly<Record<Platform, BuildPin>> = {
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
};

export function currentPlatform(): Platform {
  const { platform } = process;
  if (platform === "linux" || platform === "win32" || platform === "darwin") return platform;
  throw new Error(`Unsupported platform: ${platform}`);
}
