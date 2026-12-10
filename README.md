# Yesterfox

Yesterfox restores the previous Firefox look on current Firefox, without anyone writing CSS by hand. The first target is the pre-redesign "Proton" look on top of the "Nova" redesign that shipped in Firefox 157.

**Status: the first release, v0.1.0, restores Proton on Firefox 162.0 for Linux, Windows, and macOS.** Download the zip for your system from https://hypnotox.github.io/yesterfox/ and follow the install instructions there: you set one preference in `about:config` and put the two stylesheets into the `chrome` folder of your Firefox profile. Each download is checked on one Firefox version only.

Yesterfox is an independent project for Firefox. It is not affiliated with or endorsed by Mozilla.

## How it works

- The reference is Firefox 161 with Nova switched off, the last release where both designs can be compared with nothing else changed.
- A generator derives a restore for each newer Firefox from that Firefox's own stylesheets and the reference's: design tokens, and rules for what tokens do not cover. Proton's icons are drawn anew from the same Firefox.
- A test harness drives headless Firefox, measures the browser UI, and checks that the newer Firefox plus its restore matches the reference.
- The result is a `chrome/` folder for the Firefox profile, one per system, published at https://hypnotox.github.io/yesterfox/ with install instructions for Linux, Windows, and macOS.

Some of Nova is behaviour rather than styling, and CSS cannot undo it. The site lists what Yesterfox cannot restore alongside the download.

The [roadmap](docs/roadmap.md) says what is built and what comes next. The design and its reasons are in [`docs/decisions/`](docs/decisions/), and how each part works in [`docs/topics/`](docs/topics/).

## Development

Requires Node.js 24 or later; the project targets the current LTS release.

```sh
npm ci
npm run check              # lint, type check, tests, docs check
npm run format             # apply formatting and safe lint fixes
npm run verify:reference   # check the measuring instrument against Firefox 161.0
npm run verify:restore     # generate the restore for Firefox 162.0, check it against 161.0
npm run site -- --from <folder>  # build the site into out/site from a Reference run's artifacts
```

TypeScript files run directly under Node, with no build step.

## Licence

Yesterfox's own code is licensed under [AGPL-3.0-only](LICENSE).

The restore that Yesterfox ships, and the Firefox CSS and icons it is derived from, are licensed under the [Mozilla Public License 2.0](LICENSE-MPL-2.0). Each download holds a copy of that licence.
