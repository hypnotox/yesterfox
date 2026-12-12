// The site's pages: HTML and CSS with no images, and one script, the
// download picker, which puts the visitor's download first, shows the choice
// of parts, and assembles the zips of other selections than the whole
// restore; without it, the page lists every download of the whole restore.
// Everything that comes from data is escaped where it is written.

import type { Platform } from "../firefox/pins.ts";
import type { AreaId } from "../restore/choices.ts";
import { LICENCE_FILE } from "./downloads.ts";
import type { Download, FirefoxVersion, Item, Limitation, Site } from "./model.ts";
import { PART_LABELS, PART_LIST, PLATFORMS, SYSTEMS } from "./model.ts";
import { type PickerManifest, pickerScript } from "./picker.ts";

export const REPOSITORY = "https://github.com/hypnotox/yesterfox";
const PREF = "toolkit.legacyUserProfileCustomizations.stylesheets";

/**
 * What the page allows: its own style sheet, script, and files, and nothing
 * else. The picker fetches only the site's own part files.
 */
export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

/** The site's files by name, relative to its root. */
export function renderSite(site: Site): Readonly<Record<string, string>> {
  return { "index.html": page(site), "style.css": STYLE, "picker.js": pickerScript() };
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const html = (text: string) => escapeHtml(text);

/**
 * How the page names a version for visitors: by its major version, as people
 * know Firefox, since a point release rarely changes how Firefox looks; by
 * the whole version where another offered version has the same major one.
 * A beta is offered for Developer Edition too, which is built from the same
 * files, and a Nightly is named as one.
 */
export function firefoxName(
  { version, channel }: Pick<FirefoxVersion, "version" | "channel">,
  offered: readonly string[],
): string {
  const major = version.split(".")[0] ?? version;
  const shared = offered.some((other) => other !== version && other.split(".")[0] === major);
  const name = `Firefox ${shared ? version : major}`;
  if (channel === "beta") return `${name} Beta and Developer Edition`;
  if (channel === "nightly") return `${name} Nightly`;
  return name;
}

/** A Nightly's version is shared by every build in the cycle. Use its build day. */
function checkedBuild(version: FirefoxVersion): string {
  if (version.channel === "nightly") {
    const day = version.buildId.replace(/^(\d{4})(\d{2})(\d{2}).*$/, "$1-$2-$3");
    return `the Nightly build of ${day}`;
  }
  return `Firefox ${version.channel === "beta" ? version.build : version.version}`;
}

/** Short note below the recommended download. */
function checkedNote(version: FirefoxVersion): string {
  const checked = `Checked on ${checkedBuild(version)}.`;
  if (version.channel === "nightly") return `${checked} Newer builds may differ.`;
  if (version.channel === "beta") return `${checked} Later betas may differ.`;
  return checked;
}

/** What the full download list says about compatibility beyond the checked build. */
export function checkedOn(version: FirefoxVersion, name: string): string {
  const checked = `Made for ${name} and checked on ${html(checkedBuild(version))} (build ${html(version.buildId)}).`;
  if (version.channel === "nightly") {
    return `${checked} Nightly changes every day, so newer builds may differ.`;
  }
  if (version.channel === "beta") {
    return `${checked} Later betas may differ until a download for them is published here.`;
  }
  return `${checked} Updates such as ${html(version.version)}.1 rarely change how Firefox looks, but are not checked yet. On other versions, parts of the window may look wrong until a download for them is published here.`;
}

function page(site: Site): string {
  const offered = site.versions.map(({ version }) => version);
  const versions = site.versions.map((version) => firefoxName(version, offered));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Yesterfox: Firefox Nova → Proton</title>
<meta name="description" content="Bring Firefox's previous look, Proton, back to ${html(listed(versions))}: two stylesheets for your profile folder.">
<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
<meta name="color-scheme" content="dark">
<link rel="stylesheet" href="style.css">
<script src="picker.js" defer></script>
<script type="application/json" id="yesterfox-manifest">${manifest(site)}</script>
</head>
<body>
<nav class="top">
<span class="brand">Yesterfox</span>
<span class="links"><a href="#compare">Compare</a><a href="#install">Install</a><a href="${REPOSITORY}">GitHub</a></span>
</nav>
<main>
<section class="hero" id="download">
<p class="eyebrow">${html(versions.join(" · "))}</p>
<h1><span class="from">Nova</span> <span class="arrow" aria-label="to">→</span> <span class="to">Proton</span></h1>
<p class="lead">Bring back Firefox’s previous look on Linux, Windows and macOS with two stylesheets. No extension needed.</p>
<div class="get">
<div class="pick" hidden>
<p class="pick-notice" role="note" hidden></p>
<div class="pick-main">
<a class="button download" href="#" download><span>Download for <span class="pick-target"></span></span></a>
<p class="pick-meta"><span class="file"></span><span class="pick-custom" hidden>Your choice of parts, uncompressed</span> · <span class="size"></span></p>
<p class="pick-checked"></p>
</div>
</div>
<p class="progress" role="status" aria-live="polite"></p>
${customise()}
<details class="others" open>
<summary>Downloads</summary>
${site.versions.map((version) => versionDownloads(version, offered)).join("\n")}
</details>
</div>
${showcase()}
</section>
${install()}
${notRestorable(site)}
</main>
${footer(site)}
</body>
</html>
`;
}

/**
 * A drawn browser window, not a picture of Firefox: its tab strip and
 * toolbar in Nova's and Proton's shapes, as the screenshots of the restore
 * check show them, switched with two radio buttons and no script.
 */
function showcase(): string {
  return `<div class="showcase" id="compare" role="group" aria-label="Compare Firefox designs">
<input type="radio" name="look" id="look-nova" class="sr">
<input type="radio" name="look" id="look-proton" class="sr" checked>
<div class="switch"><label for="look-nova">Nova</label><label for="look-proton">Proton</label></div>
<div class="mock" aria-hidden="true">
<div class="m-strip"><span class="m-tab m-sel"><i class="m-fav"></i>New Tab<i class="m-x">×</i></span><span class="m-tab"><i class="m-fav m-fav2"></i>Yesterfox<i class="m-x">×</i></span><span class="m-plus">+</span></div>
<div class="m-bar"><i class="m-btn">←</i><i class="m-btn m-off">→</i><i class="m-btn">↻</i><span class="m-url">Search or enter address</span><i class="m-btn">≡</i></div>
<div class="m-page"><span></span><span></span></div>
</div>
<p class="caption caption-nova">Nova: pill-shaped tabs and address bar on a grey toolbar.</p>
<p class="caption caption-proton">Proton: squarer tabs that lift off a taller strip, a filled address bar, a white toolbar.</p>
</div>`;
}

/**
 * What the picker needs, the parts, the systems, and each download's whole
 * zip, files and zips, as JSON that cannot end the element it stands in.
 */
function manifest(site: Site): string {
  const offered = site.versions.map(({ version }) => version);
  const data: PickerManifest = {
    parts: PART_LIST,
    labels: PART_LABELS,
    systems: Object.fromEntries(
      PLATFORMS.map((platform) => [SYSTEMS[platform].slug, SYSTEMS[platform].label]),
    ),
    downloads: site.versions.flatMap((each) =>
      each.downloads.map(({ platform, file, sha256, bytes, pieces, zips }) => ({
        version: each.version,
        release: each.channel === "release",
        name: firefoxName(each, offered),
        checked: checkedNote(each),
        system: SYSTEMS[platform].slug,
        file,
        sha256,
        bytes,
        pieces,
        zips,
      })),
    ),
  };
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** Where each area is in the window, for its checkbox. No figure of one system. */
export const AREA_HINTS: Readonly<Record<AreaId, string>> = {
  tabs: "The tab strip. Vertical tabs count too, but no check looks at them, and they keep Nova's look.",
  window:
    "Toolbars and their buttons, the bookmarks toolbar, notification bars and the window frame.",
  urlbar: "The address bar and the search bar.",
  sidebar: "The sidebar and its bar of buttons.",
  menus: "Menus, panels, pop-up notifications and tooltips.",
};

/** The choice of parts, one for every version, shown only by the picker. */
function customise(): string {
  const box = (id: string, hint: string) =>
    `<label class="part"><input type="checkbox" name="part" value="${id}" checked><span><strong>${html(PART_LABELS[id as keyof typeof PART_LABELS])}</strong><small>${html(hint)}</small></span></label>`;
  return `<details class="customise" hidden>
<summary>Customise parts</summary>
<fieldset class="parts">
<legend class="sr">Parts to include</legend>
${box(PART_LIST.base, "Proton's colours for the whole window, with many of its rounded corners and spacings.")}
<p class="locked" hidden>Included with any area, since every area needs it.</p>
<fieldset class="areas">
<legend>Proton's shapes, area by area</legend>
${PART_LIST.areas.map((id) => box(id, AREA_HINTS[id as AreaId])).join("\n")}
</fieldset>
${box(PART_LIST.content, "Proton's drawings in Firefox's icon files.")}
<p class="note">Leaving areas out gives a mix of both looks: see “Choosing only some areas” under <a href="#limits">What stays Nova</a>, which otherwise describes the whole restore.</p>
<p class="selection" role="status" aria-live="polite"></p>
</fieldset>
</details>`;
}

function versionDownloads(version: FirefoxVersion, offered: readonly string[]): string {
  const name = html(firefoxName(version, offered));
  return `<div class="version">
<h3>${name}</h3>
<ul class="dls">
${version.downloads.map((download) => downloadRow(version.version, name, download)).join("\n")}
</ul>
<p class="checked-on">${checkedOn(version, name)}</p>
</div>`;
}

function downloadRow(version: string, name: string, download: Download): string {
  const system = SYSTEMS[download.platform];
  return `<li class="dl"><span class="sys">${system.label}</span><div class="what"><span class="file">${html(download.file)}</span><details><summary>SHA-256<span class="sr"> for ${system.label}, ${name}</span></summary><code class="hash">${html(download.sha256)}</code></details></div><span class="size">${kilobytes(download.bytes)}</span><a class="download" href="downloads/${html(download.file)}" download data-version="${html(version)}" data-system="${system.slug}">Download<span class="sr"> for ${system.label}, ${name}</span></a></li>`;
}

const kilobytes = (bytes: number) => `${Math.round(bytes / 1024)}&nbsp;KB`;

function install(): string {
  return `<section id="install">
<h2>Install in four steps</h2>
<ol class="steps">
<li><h3>Allow custom stylesheets</h3>
<p>In the Firefox profile you want to change, open <code>about:config</code> and accept the warning. Search for this preference and set it to <code>true</code>.</p>
<pre><code>${PREF.replace(/\./g, ".<wbr>")}</code></pre></li>
<li><h3>Open your profile folder</h3>
<p>Open <code>about:support</code> in the same browser. Under <em>Application Basics</em>, find <em>Profile Folder</em> (<em>Profile Directory</em> on Linux).</p>
<p>Click <em>Open Folder</em> on Windows, <em>Show in Finder</em> on macOS or <em>Open Directory</em> on Linux. Keep this folder open.</p>
<details><summary>Where it usually is</summary>
<table class="paths">
<tbody>
<tr><th scope="row">Windows</th><td><code>%APPDATA%\\Mozilla\\Firefox\\Profiles\\</code><var>profile</var></td></tr>
<tr><th scope="row">macOS</th><td><code>~/Library/Application Support/Firefox/Profiles/</code><var>profile</var></td></tr>
<tr><th scope="row">Linux</th><td><code>~/.mozilla/firefox/</code><var>profile</var>, or <code>~/.config/mozilla/firefox/</code><var>profile</var> where the first folder does not exist</td></tr>
<tr><th scope="row">Snap</th><td><code>~/snap/firefox/common/.mozilla/firefox/</code><var>profile</var></td></tr>
<tr><th scope="row">Flatpak</th><td>a folder under <code>~/.var/app/org.mozilla.firefox/</code>; <code>about:support</code> shows which</td></tr>
</tbody>
</table>
</details></li>
<li><h3>Add the files</h3>
<p>Unzip the download. Inside <code>chrome</code> you’ll find two stylesheets and their licence, <code>${LICENCE_FILE}</code>.</p>
<p class="warn"><strong>Keep your existing files.</strong> Never replace a <code>chrome</code> folder. On macOS this can erase everything in it.</p>
<details><summary>Already have <code>userChrome.css</code> or <code>userContent.css</code>?</summary>
<p>Keep your files. Put the three downloaded files in a new <code>chrome/yesterfox</code> folder inside your profile instead. Add the lines below to your own files before any other rules, including <code>@namespace</code>. Create either file if it’s missing.</p>
<p>First line of <code>chrome/userChrome.css</code></p>
<pre><code>@import url("yesterfox/userChrome.css");</code></pre>
<p>First line of <code>chrome/userContent.css</code></p>
<pre><code>@import url("yesterfox/userContent.css");</code></pre>
<p>Save both files and continue to step 4.</p>
</details>
<p>If you have neither stylesheet, install them directly. Create a folder <code>chrome</code> in the profile folder if it has none. Copy the three files into it.</p></li>
<li><h3>Restart Firefox</h3>
<p>Quit Firefox completely (on macOS, choose Firefox → Quit Firefox), then reopen it.</p>
<p>If nothing changed, check that the setting from step 1 is <code>true</code> and that both stylesheets are in your profile’s <code>chrome</code> folder. Watch out for an extra folder like <code>chrome/chrome</code>.</p></li>
</ol>
<details class="aside"><summary>Update or remove</summary>
<p><strong>If you used @import</strong>, keep your own stylesheets in <code>chrome</code>. To update, replace only the downloaded files in <code>chrome/yesterfox</code>. To uninstall, delete that subfolder and remove the two Yesterfox <code>@import</code> lines from your files.</p>
<p><strong>If you installed directly</strong>, replace the two Yesterfox stylesheets in <code>chrome</code> to update, or delete them to uninstall.</p>
<p>Restart Firefox after either change.</p>
</details>
</section>`;
}

function notRestorable(site: Site): string {
  const offered = site.versions.map(({ version }) => version);
  const accepted = site.versions.filter(({ limitations }) => limitations.length > 0);
  return `<section id="limits">
<details class="limits">
<summary><h2>What stays Nova</h2><span>What Yesterfox cannot bring back</span></summary>
<p>A stylesheet can change how Firefox looks, but not everything about it. With Yesterfox installed, these stay Nova's:</p>
<ul>
${site.cannotBringBack.map((item) => `<li>${inline(item)}</li>`).join("\n")}
</ul>
${accepted
  .map(
    (version) => `<p>Also on ${html(firefoxName(version, offered))}:</p>
<ul>
${version.limitations.map((limitation) => `<li>${html(limitation.what)}${onSystems(limitation)}</li>`).join("\n")}
</ul>`,
  )
  .join("\n")}
<p>Something else looks wrong? <a href="${REPOSITORY}/issues">Tell us on GitHub</a>.</p>
</details>
</section>`;
}

function inline(item: Item): string {
  return item
    .map(({ text, strong, code }) => {
      const content = code ? `<code>${html(text)}</code>` : html(text);
      return strong ? `<strong>${content}</strong>` : content;
    })
    .join("");
}

function onSystems({ systems }: Limitation): string {
  if (PLATFORMS.every((platform) => systems.includes(platform))) return "";
  return ` <span class="systems">(${listed(systems.map((platform: Platform) => SYSTEMS[platform].label))})</span>`;
}

const listed = (names: readonly string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

function footer(site: Site): string {
  const commit = site.commit
    ? ` at commit <a href="${REPOSITORY}/commit/${html(site.commit)}"><code>${html(site.commit.slice(0, 12))}</code></a>`
    : "";
  return `<footer>
<p>Built from <strong>${html(site.tag)}</strong>${commit}. <a href="${REPOSITORY}">Source, issues, and how it works on GitHub</a>.</p>
<p>The downloads are derived from Firefox's own stylesheets and icons and are licensed under the <a href="https://www.mozilla.org/MPL/2.0/">Mozilla Public License 2.0</a>. Yesterfox's own code is licensed under the <a href="${REPOSITORY}/blob/main/LICENSE">GNU Affero General Public License 3.0</a>.</p>
<p>Yesterfox is an independent project. It is not affiliated with or endorsed by Mozilla. Firefox is a trademark of the Mozilla Foundation.</p>
</footer>`;
}

const STYLE = `:root {
  color-scheme: dark;
  --ink: #0b0a14;
  --text: #f3f1ff;
  --muted: #aaa6c6;
  --line: rgb(255 255 255 / 0.1);
  --card: rgb(255 255 255 / 0.045);
  --violet: #9b6bff;
  --cyan: #3fd3ff;
  --link: #8fe4ff;
  --code: rgb(255 255 255 / 0.08);
  --mono: ui-monospace, "SF Mono", Consolas, "Liberation Mono", monospace;
  font: 1rem/1.6 system-ui, -apple-system, "Segoe UI", Cantarell, Ubuntu, sans-serif;
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html { scroll-behavior: smooth; }
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
  *, *::before, *::after { transition: none !important; }
}
body {
  margin: 0;
  color: var(--text);
  background:
    radial-gradient(60rem 32rem at 15% -8rem, rgb(155 107 255 / 0.28), transparent 70%),
    radial-gradient(50rem 30rem at 95% 4rem, rgb(63 211 255 / 0.16), transparent 70%),
    var(--ink);
  background-repeat: no-repeat;
  min-height: 100vh;
}
a { color: var(--link); text-underline-offset: 0.18em; }
a:hover { color: #fff; }
:focus-visible { outline: 2px solid var(--cyan); outline-offset: 3px; border-radius: 4px; }
code, pre { font-family: var(--mono); font-size: 0.875em; }
code { padding: 0.1em 0.35em; border-radius: 5px; background: var(--code); overflow-wrap: anywhere; }
pre { margin: 0.5rem 0; padding: 0.7rem 0.9rem; border-radius: 10px; background: rgb(0 0 0 / 0.35); border: 1px solid var(--line); overflow-x: auto; }
pre code { padding: 0; background: none; font-size: inherit; white-space: pre-wrap; user-select: all; color: var(--link); }
.sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }

.top, main, footer { max-width: 60rem; margin: 0 auto; padding-inline: 1.25rem; }
.top { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; justify-content: space-between; padding-block: 1.1rem; }
.brand { font-weight: 800; letter-spacing: -0.01em; font-size: 1.1rem; }
.links { display: flex; gap: 1.25rem; font-size: 0.9375rem; }
.links a { color: var(--muted); text-decoration: none; }
.links a:hover { color: var(--text); }

.hero { padding: 1.5rem 0 1rem; text-align: center; }
.eyebrow { margin: 0 0 1rem; color: var(--link); font-size: 0.875rem; text-wrap: balance; }
h1 { margin: 0; font-size: clamp(2rem, 11vw, 6.5rem); line-height: 1; font-weight: 800; letter-spacing: -0.045em; }
h1 .from { color: var(--muted); font-weight: 600; opacity: 0.7; }
h1 .arrow { color: var(--muted); font-weight: 300; opacity: 0.6; }
h1 .to { background: linear-gradient(100deg, var(--violet), var(--cyan)); -webkit-background-clip: text; background-clip: text; color: transparent; }
.lead { max-width: 36rem; margin: 1rem auto 0; color: #d6d3ea; font-size: 1.125rem; text-wrap: balance; }

.showcase { position: relative; max-width: 44rem; margin: 2.25rem auto 0; scroll-margin-top: 2rem; }
.caption { text-wrap: balance; margin: 1rem 0 0; color: var(--muted); font-size: 0.9375rem; }
#look-nova:checked ~ .caption-proton, #look-proton:checked ~ .caption-nova { display: none; }
.switch { display: inline-flex; margin-bottom: 1rem; padding: 0.25rem; border: 1px solid var(--line); border-radius: 999px; background: var(--card); }
.switch label { padding: 0.45rem 1.25rem; border-radius: 999px; color: var(--muted); font-size: 0.875rem; font-weight: 600; cursor: pointer; transition: background 0.25s, color 0.25s; }
.switch label:hover { color: var(--text); }
#look-nova:checked ~ .switch label[for="look-nova"],
#look-proton:checked ~ .switch label[for="look-proton"] { background: #e6e2ff; color: var(--ink); outline: 1px solid transparent; }
#look-nova:focus-visible ~ .switch label[for="look-nova"],
#look-proton:focus-visible ~ .switch label[for="look-proton"] { outline: 2px solid var(--cyan); outline-offset: 2px; }

.mock {
  --strip: #f0f0f4; --strip-h: 3.4em; --toolbar: #ffffff; --tab-bg: #ffffff; --tab-r: 0.3em; --tab-h: 2.75em;
  --tab-shadow: 0 0.1em 0.5em rgb(0 0 0 / 0.28); --tab-mx: 0.15em; --url-bg: #f0f0f4; --url-r: 0.3em; --url-line: transparent;
  font-size: clamp(11px, 1.9vw, 14px);
  overflow: hidden; border-radius: 0.9em; text-align: left; color: #15141a;
  background: #f4f3f9;
  box-shadow: 0 0 0 1px rgb(255 255 255 / 0.08), 0 2.5em 5em -1em rgb(0 0 0 / 0.6), 0 0 6em -1em rgb(155 107 255 / 0.35);
}
#look-nova:checked ~ .mock {
  --strip: #ffffff; --strip-h: 2.8em; --toolbar: #f2f2f2; --tab-bg: #e8e8ec; --tab-r: 1.4em; --tab-h: 2.3em;
  --tab-shadow: 0 0.06em 0.2em rgb(0 0 0 / 0.2); --tab-mx: 0.3em; --url-bg: #ffffff; --url-r: 1.4em; --url-line: #d6d6dc;
}
.mock * { transition: all 0.45s cubic-bezier(0.3, 0.7, 0.2, 1); }
.m-strip { display: flex; align-items: center; gap: 0.25em; height: var(--strip-h); padding: 0 0.4em; background: var(--strip); }
.m-tab { display: flex; align-items: center; gap: 0.55em; width: 13em; height: var(--tab-h); margin-inline: var(--tab-mx); padding: 0 0.8em; border-radius: var(--tab-r); font-size: 0.95em; white-space: nowrap; }
.m-sel { background: var(--tab-bg); box-shadow: var(--tab-shadow); }
.m-fav { width: 1.1em; height: 1.1em; border-radius: 50%; background: linear-gradient(135deg, #9b6bff, #3fd3ff); flex: none; }
.m-fav2 { background: linear-gradient(135deg, #ffb347, #ff5f8f); }
.m-x { margin-left: auto; font-style: normal; color: #5b5b66; }
.m-plus { padding: 0 0.6em; color: #5b5b66; font-size: 1.2em; }
.m-bar { display: flex; align-items: center; gap: 0.35em; height: 3.1em; padding: 0 0.5em; background: var(--toolbar); border-top: 1px solid #d0d0d7; border-bottom: 1px solid #e0e0e6; }
.m-btn { display: grid; place-items: center; width: 2.1em; height: 2.1em; border-radius: 0.3em; font-style: normal; color: #3a3944; }
.m-off { color: #b5b5bd; }
.m-url { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; display: flex; align-items: center; height: 2.3em; margin: 0 1.5em; padding: 0 0.9em; border-radius: var(--url-r); background: var(--url-bg); box-shadow: inset 0 0 0 1px var(--url-line); color: #6e6e78; font-size: 0.95em; }
.m-page { display: grid; gap: 0.8em; padding: 1.6em 3em 1.8em; }
.m-page span { height: 0.7em; border-radius: 1em; background: #e3e2ec; }
.m-page span:nth-child(1) { width: 45%; height: 1.3em; background: #d9d7e6; }
.m-page span:nth-child(2) { width: 80%; }

.get { max-width: 40rem; margin: 1.5rem auto 0; }
.pick-notice { margin: 0 0 1rem; padding: 0.7rem 1rem; border: 1px solid rgb(255 200 90 / 0.35); border-radius: 12px; background: rgb(255 200 90 / 0.08); color: #ffe2a8; font-size: 0.9375rem; }
.button {
  display: inline-flex; align-items: center; justify-content: center; text-wrap: balance;
  padding: 1rem 2rem; border-radius: 14px; color: #fff; font-weight: 700; font-size: 1.125rem; text-decoration: none;
  background: linear-gradient(100deg, #7444f0, #1f74d8);
  text-shadow: 0 1px 1px rgb(0 0 0 / 0.25);
  box-shadow: 0 0.6rem 2rem -0.5rem rgb(123 77 255 / 0.65), inset 0 1px 0 rgb(255 255 255 / 0.25);
  transition: transform 0.15s, box-shadow 0.15s;
}
.button > span::before { margin-right: 0.5rem; content: "↓" / ""; font-weight: 800; }
.button:hover { color: #fff; transform: translateY(-1px); box-shadow: 0 0.8rem 2.4rem -0.4rem rgb(123 77 255 / 0.8), inset 0 1px 0 rgb(255 255 255 / 0.25); }
.pick-meta { margin: 0.75rem 0 0; color: var(--muted); font-size: 0.875rem; overflow-wrap: anywhere; }
.pick-checked { margin: 0.15rem 0 0; color: var(--muted); font-size: 0.8125rem; }
.button[aria-disabled="true"] ~ .pick-meta { display: none; }
.progress { overflow-wrap: anywhere; margin: 0.75rem 0 0; font-weight: 600; }
.progress:empty { display: none; }

details > summary { cursor: pointer; }
.customise > summary:focus-visible, .others > summary:focus-visible, .limits > summary:focus-visible { border-radius: inherit; outline-offset: -2px; }
.warn { margin-top: 0.5rem; padding: 0.55rem 0.85rem; border-left: 3px solid rgb(255 200 90 / 0.7); border-radius: 6px; background: rgb(255 200 90 / 0.08); color: #ffe2a8 !important; font-size: 0.9375rem; }
.customise > summary:hover, .others > summary:hover, .limits > summary:hover { background: var(--card); border-radius: inherit; }
.customise, .others { margin-top: 0.75rem; text-align: left; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
.customise { margin-top: 1.25rem; }
.customise > summary, .others > summary { padding: 0.7rem 1.1rem; font-weight: 600; color: var(--text); list-style: none; display: flex; align-items: center; justify-content: space-between; }
.customise > summary::-webkit-details-marker, .others > summary::-webkit-details-marker { display: none; }
.customise > summary::after, .others > summary::after { content: "+"; color: var(--muted); font-weight: 400; font-size: 1.25rem; line-height: 1; }
.customise[open] > summary::after, .others[open] > summary::after { content: "−"; }
.parts, .areas, .steps > li { min-width: 0; }
.parts { margin: 0; padding: 0 1.1rem 1rem; border: none; }
.parts .areas { margin: 0.5rem 0; padding: 0.75rem 0 0.25rem; border: none; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.parts .areas legend { float: left; width: 100%; margin-bottom: 0.25rem; padding: 0; color: var(--muted); font-size: 0.8125rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
.part { display: flex; gap: 0.7rem; padding: 0.5rem 0.25rem; border-radius: 8px; cursor: pointer; }
.part:hover { background: rgb(255 255 255 / 0.04); }
.part input { margin: 0.3rem 0 0; width: 1.05rem; height: 1.05rem; accent-color: var(--violet); flex: none; }
.part span { display: grid; }
.part small { color: var(--muted); font-size: 0.875rem; }
.part:has(input:disabled) { cursor: default; }
.locked { margin: -0.25rem 0 0.25rem 2rem; color: var(--muted); font-size: 0.8125rem; font-style: italic; }
.note { margin: 0.75rem 0 0; color: var(--muted); font-size: 0.875rem; }
.selection { margin: 0.5rem 0 0; font-size: 0.9375rem; }
.selection:empty { display: none; }

.version { padding: 0 1.1rem 1rem; }
.version h3 { margin: 0.25rem 0 0.5rem; font-size: 1.0625rem; color: #cec1ff; }
.dls { margin: 0; padding: 0; list-style: none; }
.dl { display: grid; grid-template-columns: 5.5rem minmax(0, 1fr) auto auto; align-items: center; gap: 0.25rem 1rem; padding: 0.7rem 0; border-top: 1px solid var(--line); }
.dl .sys { font-weight: 600; }
.dl .what { min-width: 0; }
.dl .file { font-size: 0.875rem; overflow-wrap: anywhere; }
.dl summary { width: fit-content; color: var(--link); font-size: 0.8125rem; line-height: 1.9; }
.dl:has([aria-disabled="true"]) details { display: none; }
.dl .hash { display: block; padding: 0; background: none; color: var(--muted); font-size: 0.75rem; user-select: all; }
.dl .size { color: var(--muted); font-size: 0.875rem; white-space: nowrap; }
.dls a.download { padding: 0.35rem 0.9rem; border: 1px solid rgb(155 107 255 / 0.5); border-radius: 999px; color: var(--text); font-size: 0.875rem; font-weight: 600; text-decoration: none; white-space: nowrap; }
.dls a.download:hover { background: rgb(155 107 255 / 0.18); }
a.download[aria-disabled="true"] { opacity: 0.35; pointer-events: none; }
.checked-on { margin: 0.75rem 0 0; color: var(--muted); font-size: 0.8125rem; }


#install { padding: 3.5rem 0 1rem; }
h2 { margin: 0 0 1.5rem; font-size: clamp(1.6rem, 4vw, 2.25rem); letter-spacing: -0.03em; }
.steps { display: grid; gap: 1rem; margin: 0; padding: 0; list-style: none; counter-reset: step; }
.steps > li { position: relative; padding: 1.25rem 1.4rem 1.25rem 3.75rem; border: 1px solid var(--line); border-radius: 16px; background: var(--card); counter-increment: step; }
.steps > li::before { content: counter(step); position: absolute; left: 1.4rem; top: 1.05rem; color: var(--violet); font-size: 1.5rem; font-weight: 800; line-height: 1.4; }
.steps h3 { margin: 0.15rem 0 0.4rem; font-size: 1.125rem; }
.steps p { margin: 0 0 0.5rem; color: #d6d3ea; }
.steps details { margin-block: 0.75rem; }
.steps li > :last-child { margin-bottom: 0; }
.steps details > summary, .aside > summary { color: var(--link); font-size: 0.9375rem; }
.steps details[open] > summary { margin-bottom: 0.5rem; }
.paths { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
.paths th, .paths td { padding: 0.45rem 0.5rem; text-align: left; vertical-align: top; border-top: 1px solid var(--line); }
.paths th { white-space: nowrap; color: var(--muted); font-weight: 600; }
.paths var { color: var(--muted); }
.aside { margin-top: 1rem; padding: 0.8rem 1.4rem; border: 1px dashed var(--line); border-radius: 16px; }
.aside p { color: #d6d3ea; }

#limits { padding: 2rem 0 1rem; }
.limits { border: 1px solid var(--line); border-radius: 16px; background: var(--card); }
.limits > summary { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.25rem 1rem; padding: 1.1rem 1.4rem; list-style: none; }
.limits > summary::-webkit-details-marker { display: none; }
.limits > summary h2 { margin: 0; font-size: 1.375rem; }
.limits > summary span { color: var(--muted); font-size: 0.9375rem; }
.limits > summary::after { content: "+"; margin-left: auto; color: var(--muted); font-size: 1.5rem; line-height: 1; }
.limits[open] > summary::after { content: "−"; }
.limits > :not(summary) { margin-inline: 1.4rem; }
.limits ul { padding-left: 1.1rem; color: #d6d3ea; }
.limits li { margin-bottom: 0.6rem; }
.limits > :last-child { margin-bottom: 1.25rem; }
.systems { color: var(--muted); }

footer { margin-top: 3rem; padding-block: 2rem 3rem; border-top: 1px solid var(--line); color: var(--muted); font-size: 0.8125rem; }
footer p { margin: 0.3rem 0; }
footer a { color: var(--muted); }

@media (max-width: 40rem) {
  .top, main, footer { padding-inline: 1rem; }
  .links { gap: 0.875rem; font-size: 0.875rem; }
  .hero { padding-top: 1rem; }
  .eyebrow { font-size: 0.8125rem; }
  .lead { font-size: 1rem; }
  .button { padding: 0.9rem 1rem; font-size: 1rem; }
  .m-url { margin: 0; }
  .pick-meta, .pick-checked { text-wrap: balance; }
  .dl { grid-template-columns: 1fr auto; grid-template-areas: "sys size" "what what" "get get"; }
  .dl .sys { grid-area: sys; }
  .dl .size { grid-area: size; }
  .dl .what { grid-area: what; }
  .dls a.download { grid-area: get; padding: 0.55rem; margin-top: 0.25rem; text-align: center; }
  .steps > li { padding: 1rem; }
  .steps h3 { margin-left: 1.75rem; }
  .steps > li::before { left: 1rem; top: 0.95rem; }
  .paths th, .paths td { display: block; padding-inline: 0; }
  .paths td { border: none; padding-top: 0; }
  .limits > summary { display: grid; grid-template-columns: 1fr auto; }
  .limits > summary::after { grid-area: 1 / 2; }
  .limits > summary span { grid-column: 1 / -1; }
}
@media (forced-colors: active) {
  h1 .to { color: CanvasText; }
  .m-sel, .m-url { border: 1px solid CanvasText; }
  .m-page { display: none; }
}
`;
