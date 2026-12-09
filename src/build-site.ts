// Builds the static site into out/site from the report artifacts of one
// passing run of the Reference workflow, one folder per system:
//
//   npm run site -- --from <folder> [--tag <tag>] [--commit <sha>]
//
// `gh run download <run id> -D <folder>` writes such a folder.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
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

const target = checkRuns(await readRuns(resolve(values.from)));
const licence = await readFile(join(root, "LICENSE-MPL-2.0"));
const packed = pack(target, licence, values.tag);
const files = renderSite({
  tag: values.tag,
  ...(values.commit ? { commit: values.commit } : {}),
  versions: [
    {
      version: target.version,
      buildId: target.buildId,
      downloads: packed.map(({ download }) => download),
      limitations: acceptedOn(ACCEPTED, target.version),
    },
  ],
  cannotBringBack: cannotBringBack(
    await readFile(join(root, "docs", "topics", "project.md"), "utf8"),
  ),
});

const out = resolve(values.out);
await rm(out, { recursive: true, force: true });
await mkdir(join(out, "downloads"), { recursive: true });
for (const [name, text] of Object.entries(files)) await writeFile(join(out, name), text);
for (const { download, archive } of packed) {
  await writeFile(join(out, "downloads", download.file), archive);
}
console.log(`Built the site for Firefox ${target.version} into ${out}:`);
for (const { download } of packed) console.log(`  ${download.file}  ${download.sha256}`);
