// Builds the static site into out/site from the report artifacts of one
// passing run of the Reference workflow, one folder per system:
//
//   npm run site -- --from <folder> [--tag <tag>] [--commit <sha>]
//
// `gh run download <run id> -D <folder>` writes such a folder. The site offers
// each Firefox version that the run's restore check judged a restore on, with
// that version's own restore for each system.
// `--out` is deleted and rebuilt, so it must be a folder inside out/.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pack } from "./site/downloads.ts";
import { checkRuns, readRuns } from "./site/inputs.ts";
import { acceptedOn, cannotBringBack } from "./site/not-restorable.ts";
import { renderSite } from "./site/site.ts";
import { ACCEPTED } from "./verify/accepted.ts";

const root = join(import.meta.dirname, "..");
const { values } = parseArgs({
  options: {
    from: { type: "string" },
    tag: { type: "string", default: "preview" },
    commit: { type: "string" },
    out: { type: "string", default: join(root, "out", "site") },
  },
});
if (!values.from) throw new Error("Give the folder of the run's artifacts with --from <folder>.");
if (values.commit !== undefined && !/^[0-9a-f]{40}$/.test(values.commit)) {
  throw new Error(`Not a full commit hash: ${values.commit}`);
}
const out = resolve(values.out);
const inOut = relative(join(root, "out"), out);
if (inOut === "" || inOut.startsWith("..") || isAbsolute(inOut)) {
  throw new Error(`--out must be a folder inside out/, not ${out}.`);
}

const release = checkRuns(await readRuns(resolve(values.from)));
const licence = await readFile(join(root, "LICENSE-MPL-2.0"));
const versions = release.targets.map(({ version, buildId, restores }) => ({
  version,
  buildId,
  packed: pack(version, restores, licence, values.tag),
}));
const files = renderSite({
  tag: values.tag,
  ...(values.commit ? { commit: values.commit } : {}),
  versions: versions.map(({ version, buildId, packed }) => ({
    version,
    buildId,
    downloads: packed.map(({ download }) => download),
    limitations: acceptedOn(ACCEPTED, version),
  })),
  cannotBringBack: cannotBringBack(
    await readFile(join(root, "docs", "topics", "project.md"), "utf8"),
  ),
});

await rm(out, { recursive: true, force: true });
await mkdir(join(out, "downloads"), { recursive: true });
for (const [name, text] of Object.entries(files)) await writeFile(join(out, name), text);
const packed = versions.flatMap((version) => version.packed);
for (const { download, archive } of packed) {
  await writeFile(join(out, "downloads", download.file), archive);
}
const offered = release.targets.map(({ version }) => `Firefox ${version}`).join(", ");
console.log(`Built the site for ${offered} into ${out}:`);
for (const { download } of packed) console.log(`  ${download.file}  ${download.sha256}`);
