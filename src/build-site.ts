// Builds the static site into out/site from the report artifacts of one
// passing run of the Reference workflow, one folder per system:
//
//   npm run site -- --from <folder> [--tag <tag>] [--commit <sha>] [--serve [<port>]]
//
// `gh run download <run id> -D <folder>` writes such a folder. The site offers
// each Firefox version that the run's restore check judged a restore on, with
// that version's own restore for each system: the zip of the whole restore in
// downloads/, and in parts/ the checked files that the download picker
// assembles the zip of every other selection of parts from.
// `--out` is deleted and rebuilt, so it must be a folder inside out/.
// `--serve` then serves the site on 127.0.0.1, since the picker fetches its
// files and a page opened from disk cannot.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { TARGETS } from "./firefox/pins.ts";
import { pack } from "./site/downloads.ts";
import { checkRuns, checkTargets, readRuns } from "./site/inputs.ts";
import { PART_LIST } from "./site/model.ts";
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
    serve: { type: "string" },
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
checkTargets(release, TARGETS);
const licence = await readFile(join(root, "LICENSE-MPL-2.0"));
const versions = release.targets.map(({ version, channel, build, buildId, restores }) => ({
  version,
  channel,
  build,
  buildId,
  packed: pack(version, PART_LIST, restores, licence, values.tag),
}));
const files = renderSite({
  tag: values.tag,
  ...(values.commit ? { commit: values.commit } : {}),
  versions: versions.map(({ version, channel, build, buildId, packed }) => ({
    version,
    channel,
    build,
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
await mkdir(join(out, "parts"), { recursive: true });
for (const [name, text] of Object.entries(files)) await writeFile(join(out, name), text);
const packed = versions.flatMap((version) => version.packed);
for (const { download, archive, parts } of packed) {
  await writeFile(join(out, "downloads", download.file), archive);
  // Named by their content, so a file that several zips share is written once.
  for (const { path, data } of parts) await writeFile(join(out, path), data);
}
const offered = release.targets.map(({ version }) => `Firefox ${version}`).join(", ");
console.log(`Built the site for ${offered} into ${out}:`);
for (const { download } of packed) console.log(`  ${download.file}  ${download.sha256}`);

if (values.serve !== undefined) {
  const port = Number(values.serve || "8000");
  const types: Readonly<Record<string, string>> = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".zip": "application/zip",
  };
  const server = createServer(async (request, response) => {
    try {
      // A malformed escape such as `%E0` throws here, and is not found.
      const path = decodeURIComponent(new URL(request.url ?? "/", "http://site/").pathname);
      const file = resolve(out, `.${path.endsWith("/") ? `${path}index.html` : path}`);
      const inside = relative(out, file);
      if (inside.startsWith("..") || isAbsolute(inside)) throw new Error("outside the site");
      const data = await readFile(file);
      response.writeHead(200, {
        "content-type": types[extname(file)] ?? "application/octet-stream",
      });
      response.end(data);
    } catch {
      response.writeHead(404).end();
    }
  });
  // With port 0 the system chooses one, so name the one it chose.
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    const chosen = typeof address === "object" && address ? address.port : port;
    console.log(`Serving the site at http://127.0.0.1:${chosen}/`);
  });
}
