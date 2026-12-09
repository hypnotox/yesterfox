// The published list of what the restore cannot bring back. It has two
// sources, each kept true where it is checked or read: the section of the
// project topic that holds what no check measures, and the differences that
// the checks accept on a Firefox version.

import type { Accepted, AcceptedKind } from "../verify/accepted.ts";
import { type Inline, type Item, type Limitation, PLATFORMS } from "./model.ts";

/** The heading, in `docs/topics/project.md`, of the section whose items are published as written. */
export const SECTION = "What the restore cannot bring back";

/**
 * The top-level list items of the section `SECTION` in a Markdown document,
 * with bold and code kept and links reduced to their text. Throws on what it
 * would publish wrong: a missing section, a nested list, or unpaired marks.
 */
export function cannotBringBack(markdown: string): readonly Item[] {
  const lines = markdown.split("\n");
  const start = lines.indexOf(`## ${SECTION}`);
  if (start < 0) throw new Error(`No section "## ${SECTION}" (cannot bring back) to publish.`);
  const items: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) break;
    if (line.startsWith("- ")) items.push(line.slice(2).trim());
    else if (/^\s+[-*+] /.test(line)) throw new Error(`A nested list cannot be published: ${line}`);
    else if (/^\s+\S/.test(line) && items.length > 0) {
      items.push(`${items.pop()} ${line.trim()}`);
    }
  }
  return items.map(inline);
}

// Code spans, bold marks, and links, in that order of precedence.
const TOKENS = /(`[^`]+`|\*\*|\[[^\]]+\]\([^)]+\))/;

function inline(markdown: string): Item {
  const runs: Inline[] = [];
  let strong = false;
  const add = (text: string, code: boolean) => {
    const last = runs.at(-1);
    if (last && last.strong === strong && last.code === code) {
      runs[runs.length - 1] = { ...last, text: last.text + text };
    } else if (text !== "") runs.push({ text, strong, code });
  };
  for (const token of markdown.split(TOKENS)) {
    if (token === "**") strong = !strong;
    else if (token.startsWith("`") && token.length > 1) add(token.slice(1, -1), true);
    else if (/^\[[^\]]+\]\(/.test(token)) add(token.slice(1, token.indexOf("](")), false);
    else if (/[`*[\]]/.test(token)) throw new Error(`Unexpected Markdown in "${markdown}".`);
    else add(token, false);
  }
  if (strong) throw new Error(`Unpaired Markdown bold in "${markdown}".`);
  return runs;
}

// What the restore leaves on elements both have, then what the target lacks,
// then what it adds, so that a reader finds each kind together.
const KIND_RANK: Readonly<Record<AcceptedKind, number>> = {
  notRestored: 0,
  novaNew: 1,
  gone: 2,
  added: 3,
};

/**
 * What the accepted entries say about `version`, by kind: each sentence once,
 * with every system an entry of it names. An entry is one claim however many
 * elements it names.
 */
export function acceptedOn(entries: readonly Accepted[], version: string): readonly Limitation[] {
  const systems = new Map<string, Set<string>>();
  const ordered = entries.toSorted((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]);
  for (const { what, versions, systems: on } of ordered) {
    if (!versions.includes(version)) continue;
    const seen = systems.get(what) ?? new Set();
    for (const platform of on) seen.add(platform);
    systems.set(what, seen);
  }
  return [...systems].map(([what, on]) => ({
    what,
    systems: PLATFORMS.filter((platform) => on.has(platform)),
  }));
}
