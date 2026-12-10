// The site's pages: HTML and CSS with no images, and one script, the
// download picker, which only shows the choice of parts and assembles the
// zips of one part; without it, every download link gives the whole
// restore. Everything that comes from data is escaped where it is written.

import type { Platform } from "../firefox/pins.ts";
import { PARTS } from "../restore/choices.ts";
import { LICENCE_FILE } from "./downloads.ts";
import type { Download, FirefoxVersion, Item, Limitation, Site } from "./model.ts";
import { PLATFORMS, SYSTEMS } from "./model.ts";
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

function page(site: Site): string {
  const versions = site.versions.map(({ version }) => `Firefox ${version}`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Yesterfox: the previous Firefox look on current Firefox</title>
<meta name="description" content="A pair of stylesheets for your Firefox profile that bring back the Proton look on ${html(versions.join(" and "))}.">
<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
<link rel="stylesheet" href="style.css">
<script src="picker.js" defer></script>
<script type="application/json" id="yesterfox-manifest">${manifest(site)}</script>
</head>
<body>
<header>
<h1>Yesterfox</h1>
<p class="lead">The previous Firefox look, Proton, on current Firefox.</p>
<p class="independent">An independent project, not affiliated with or endorsed by Mozilla.</p>
</header>
<main>
<section id="about">
<p>Firefox 157 replaced Firefox's look with a redesign called Nova. Yesterfox brings back the look before it, Proton: the tabs, toolbars, address bar, sidebar, and icons of Firefox 161 with Nova switched off. It is two stylesheets that Firefox loads from your profile folder, <code>userChrome.css</code> and <code>userContent.css</code>. There is no extension and no script.</p>
<p>The stylesheets are not written by hand. They are generated from Firefox's own stylesheets and icons, and checked by measuring every element of the browser window, in several views, with and without them, on Linux, Windows, and macOS. Each system gets its own download, since Firefox looks different on each.</p>
</section>
<section id="download">
<h2>Download</h2>
${site.versions.map(versionDownloads).join("\n")}
</section>
${install(site)}
${notRestorable(site)}
</main>
${footer(site)}
</body>
</html>
`;
}

/**
 * The zips of one part, for the picker, as JSON that cannot end the element
 * it stands in.
 */
function manifest(site: Site): string {
  const data: PickerManifest = {
    downloads: site.versions.flatMap(({ version, downloads }) =>
      downloads.map(({ platform, look, icons }) => ({
        version,
        system: SYSTEMS[platform].slug,
        look,
        icons,
      })),
    ),
  };
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function versionDownloads(version: FirefoxVersion): string {
  const v = html(version.version);
  return `<h3>For Firefox ${v}</h3>
<fieldset class="parts" data-version="${v}" hidden>
<legend>Choose what to download</legend>
<ul>
<li><label><input type="checkbox" name="look" checked> <strong>${html(PARTS.look.label)}</strong></label>: the tabs, toolbars, address bar, sidebar, menus, and panels in Proton's shapes and colours, the stylesheet <code>userChrome.css</code>.</li>
<li><label><input type="checkbox" name="icons" checked> <strong>${html(PARTS.icons.label)}</strong></label>: Proton's drawings in the icon files of Firefox ${v}, the stylesheet <code>userContent.css</code>.</li>
</ul>
<p class="note">Each part is checked alone as well as with the other. A part you leave out stays as Firefox ${v} has it. Without the icons, the icon files show Nova's drawings. Without the look, everything else stays Nova's, including which icon file a button shows where Nova names another file than Proton. The list of what Yesterfox cannot bring back, below, is about both parts together. Each zip holds both stylesheets: the one of a part you leave out has no rules, so that it replaces an older one.</p>
<p class="status" role="status" aria-live="polite"></p>
</fieldset>
<table class="downloads">
<thead><tr><th scope="col">System</th><th scope="col">Download</th><th scope="col">Size</th></tr></thead>
<tbody>
${version.downloads.map((download) => downloadRow(version.version, download)).join("\n")}
</tbody>
</table>
<p class="note">Checked on Firefox ${html(version.version)} (build ${html(version.buildId)}) only. On any other version, including updates such as ${html(version.version)}.1, parts of the window may look wrong until a download for it is published here.</p>`;
}

function downloadRow(version: string, download: Download): string {
  const system = SYSTEMS[download.platform];
  return `<tr><th scope="row">${system.label}</th><td><a class="download" href="downloads/${html(download.file)}" download data-version="${html(version)}" data-system="${system.slug}">${html(download.file)}</a><div class="hash">SHA-256 <code>${html(download.sha256)}</code></div></td><td class="size">${kilobytes(download.bytes)}</td></tr>`;
}

const kilobytes = (bytes: number) => `${Math.round(bytes / 1024)}&nbsp;KB`;

function install(site: Site): string {
  const versions = site.versions.map(({ version }) => version);
  return `<section id="install">
<h2>Install</h2>
<ol class="steps">
<li><p><strong>Check your version of Firefox:</strong> menu &rarr; Help &rarr; About Firefox. Downloads are offered for ${html(versions.map((v) => `Firefox ${v}`).join(", "))}; download the zip for your version and system.</p></li>
<li><p><strong>Let Firefox load the stylesheets.</strong> Type <code>about:config</code> in the address bar and accept the warning. Search for <code>${PREF}</code> and set it to <code>true</code>.</p></li>
<li><p><strong>Find your profile folder.</strong> Type <code>about:support</code> in the address bar. In the table <em>Application Basics</em>, the row <em>Profile Folder</em> (<em>Profile Directory</em> on Linux) has a button that opens it: <em>Open Folder</em> on Windows, <em>Show in Finder</em> on macOS, <em>Open Directory</em> on Linux. Do this in the Firefox you want to change, since every profile has a folder of its own, and so do Developer Edition and Nightly.</p>
<p>The folder is usually here:</p>
<table class="paths">
<tbody>
<tr><th scope="row">Windows</th><td><code>%APPDATA%\\Mozilla\\Firefox\\Profiles\\</code><var>profile</var></td></tr>
<tr><th scope="row">macOS</th><td><code>~/Library/Application Support/Firefox/Profiles/</code><var>profile</var></td></tr>
<tr><th scope="row">Linux</th><td><code>~/.mozilla/firefox/</code><var>profile</var>, or <code>~/.config/mozilla/firefox/</code><var>profile</var> where the first folder does not exist</td></tr>
<tr><th scope="row">Linux, Snap</th><td><code>~/snap/firefox/common/.mozilla/firefox/</code><var>profile</var></td></tr>
<tr><th scope="row">Linux, Flatpak</th><td>a folder under <code>~/.var/app/org.mozilla.firefox/</code>; <code>about:support</code> shows which</td></tr>
</tbody>
</table></li>
<li><p><strong>Quit Firefox completely,</strong> on macOS with Firefox &rarr; Quit Firefox.</p></li>
<li><p><strong>Put the files in.</strong> Unpack the zip. It holds a folder <code>chrome</code> with the two stylesheets and their licence, <code>${LICENCE_FILE}</code>.</p>
<ul>
<li>If your profile folder has no <code>userChrome.css</code> or <code>userContent.css</code> of your own in a folder <code>chrome</code>, create a folder <code>chrome</code> in the profile folder if it has none, and put the three files from the zip's <code>chrome</code> folder in it, so that the stylesheets end up as <code>chrome/userChrome.css</code> and <code>chrome/userContent.css</code> there. Do not copy the zip's folder over one that is already there: on macOS that replaces the whole folder, with anything else you keep in it.</li>
<li>If you have stylesheets of your own there, keep them: put Yesterfox's two stylesheets in a new folder <code>chrome/yesterfox</code> instead. Then make this the first line of your <code>chrome/userChrome.css</code>, before any <code>@namespace</code> line:
<pre><code>@import url("yesterfox/userChrome.css");</code></pre>
and this the first line of your <code>chrome/userContent.css</code>, creating the file if you have none:
<pre><code>@import url("yesterfox/userContent.css");</code></pre>
Your own rules follow, as before.</li>
</ul></li>
<li><p><strong>Start Firefox again.</strong> The window now looks like Proton. If nothing changed, check that the setting from step 2 is <code>true</code> and that the stylesheets are in the folder <code>chrome</code> directly inside the profile folder, not in <code>chrome/chrome</code>.</p></li>
</ol>
<h3>Update or remove</h3>
<p>When a download for a newer version of Firefox is published here, replace the two stylesheets with the new ones and restart Firefox. To remove Yesterfox, delete the two stylesheets, or the folder <code>chrome/yesterfox</code> and the two <code>@import</code> lines, and restart Firefox.</p>
</section>`;
}

function notRestorable(site: Site): string {
  const accepted = site.versions.filter(({ limitations }) => limitations.length > 0);
  return `<section id="not-restorable">
<h2>What Yesterfox cannot bring back</h2>
<p>A stylesheet can change how Firefox looks, but not everything about it. With Yesterfox installed, these stay Nova's:</p>
<ul class="limits">
${site.cannotBringBack.map((item) => `<li>${inline(item)}</li>`).join("\n")}
</ul>
${accepted
  .map(
    ({ version, limitations }) => `<p>Also on Firefox ${html(version)}:</p>
<ul class="limits">
${limitations.map((limitation) => `<li>${html(limitation.what)}${onSystems(limitation)}</li>`).join("\n")}
</ul>`,
  )
  .join("\n")}
<p>Something else looks wrong? <a href="${REPOSITORY}/issues">Tell us on GitHub</a>.</p>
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
  color-scheme: light dark;
  --text: #15141a;
  --muted: #5b5b66;
  --page: #f9f9fb;
  --surface: #ffffff;
  --line: #e0e0e6;
  --accent: #0061e0;
  --code: #f0f0f4;
  font: 1.0625rem/1.6 system-ui, -apple-system, "Segoe UI", Cantarell, Ubuntu, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --text: #fbfbfe;
    --muted: #bfbfc9;
    --page: #1c1b22;
    --surface: #2b2a33;
    --line: #52525e;
    --accent: #00ddff;
    --code: #42414d;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0 auto;
  padding: 2rem 1.25rem 3rem;
  max-width: 50rem;
  color: var(--text);
  background: var(--page);
}
header { padding-bottom: 1.5rem; border-bottom: 1px solid var(--line); }
h1 { margin: 0; font-size: 2.5rem; letter-spacing: -0.02em; }
h2 { margin-top: 2.5rem; font-size: 1.5rem; }
h3 { margin-top: 1.75rem; font-size: 1.125rem; }
.lead { margin: 0.25rem 0 0; font-size: 1.25rem; }
.independent, .note, footer { color: var(--muted); font-size: 0.9375rem; }
a { color: var(--accent); }
code, pre { font-family: ui-monospace, "SF Mono", Consolas, "Liberation Mono", monospace; font-size: 0.875em; }
code { padding: 0.1em 0.3em; border-radius: 4px; background: var(--code); overflow-wrap: anywhere; }
pre { margin: 0.5rem 0; padding: 0.6rem 0.8rem; border-radius: 6px; background: var(--code); overflow-x: auto; }
pre code { padding: 0; background: none; }
table { width: 100%; border-collapse: collapse; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; }
th, td { padding: 0.5rem 0.75rem; text-align: left; vertical-align: top; border-top: 1px solid var(--line); }
thead th { border-top: none; font-size: 0.875rem; color: var(--muted); font-weight: 600; }
tbody th { white-space: nowrap; }
.downloads td:nth-child(3) { white-space: nowrap; }
.parts { margin: 0 0 1rem; padding: 0.75rem 1rem; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
.parts legend { padding: 0 0.25rem; font-weight: 600; }
.parts ul { margin: 0.25rem 0 0.5rem; padding-left: 0; list-style: none; }
.parts li { margin-bottom: 0.25rem; }
.parts input { margin: 0 0.4rem 0 0; accent-color: var(--accent); }
.parts .note { margin: 0.5rem 0 0; }
.status { margin: 0.5rem 0 0; font-weight: 600; }
.status:empty { display: none; }
.downloads a[aria-disabled="true"] { color: var(--muted); pointer-events: none; text-decoration: line-through; }
.hash { margin-top: 0.25rem; font-size: 0.75rem; color: var(--muted); }
.hash code { background: none; padding: 0; }
.downloads a { font-weight: 600; overflow-wrap: anywhere; }
.paths { margin: 0.5rem 0 0; }
.steps > li { margin-bottom: 1.25rem; padding-left: 0.25rem; }
.steps p { margin: 0 0 0.5rem; }
.steps ul { padding-left: 1.25rem; }
.steps ul li { margin-bottom: 0.75rem; }
.limits li { margin-bottom: 0.5rem; }
.systems { color: var(--muted); }
footer { margin-top: 3rem; padding-top: 1rem; border-top: 1px solid var(--line); }
footer p { margin: 0.25rem 0; }
`;
