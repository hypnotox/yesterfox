// What a media condition amounts to once the Nova pref has a known value.

const NOVA = '-moz-pref("browser.nova.enabled")';

/** A condition that holds, cannot hold, or still depends on something else. */
export type Reduced = "always" | "never" | { readonly remaining: string };

type Node =
  | { readonly type: "atom"; readonly text: string }
  | { readonly type: "not"; readonly arg: Node }
  | { readonly type: "and" | "or"; readonly args: readonly Node[] };

/**
 * Reduces a media query list, as found after `@media` or after the URL of an
 * `@import`, for the given value of the Nova pref. Whatever does not involve
 * that pref is kept as written. Throws on a query it cannot read, so that an
 * unknown form is never silently treated as unconditional.
 */
export function reduceNovaCondition(params: string, novaEnabled: boolean): Reduced {
  const queries = splitTopLevel(params.trim(), ",").map((query) => {
    const tokens = tokenize(query);
    const node = parseCondition(tokens);
    if (tokens.length > 0) throw unreadable(params);
    return simplify(node, novaEnabled);
  });
  if (queries.includes(true)) return "always";
  const remaining = queries.filter((query) => query !== false);
  if (remaining.length === 0) return "never";
  return { remaining: remaining.map((query) => serialize(query as Node, false)).join(", ") };
}

/** Whether a media query list mentions the Nova pref at all. */
export function mentionsNova(params: string): boolean {
  return params.includes("browser.nova.enabled");
}

function unreadable(params: string): Error {
  return new Error(`Cannot read the media condition: ${params}`);
}

/** Splits into parenthesised groups, function calls, and bare words. */
function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < text.length) {
    const char = text[i] as string;
    if (/\s/.test(char)) {
      i++;
      continue;
    }
    let end = i;
    if (char !== "(") while (end < text.length && /[^\s()]/.test(text[end] as string)) end++;
    if (text[end] === "(") end = closingParen(text, end) + 1;
    if (end === i) throw unreadable(text);
    tokens.push(text.slice(i, end));
    i = end;
  }
  return tokens;
}

function closingParen(text: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let i = open; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")" && --depth === 0) return i;
  }
  throw unreadable(text);
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") i = closingParen(text, i);
    else if (text[i] === separator) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  return [...parts, text.slice(start)];
}

function parseCondition(tokens: string[]): Node {
  if (tokens[0] === "not") {
    tokens.shift();
    return { type: "not", arg: parseOperand(tokens) };
  }
  const args = [parseOperand(tokens)];
  const operator = tokens[0];
  if (operator !== "and" && operator !== "or") return args[0] as Node;
  while (tokens[0] === operator) {
    tokens.shift();
    // `screen and not (...)` is not valid, but `a and (not b)` is, and arrives parenthesised.
    args.push(parseOperand(tokens));
  }
  return { type: operator, args };
}

function parseOperand(tokens: string[]): Node {
  const token = tokens.shift();
  if (token === undefined || token === "and" || token === "or" || token === "not") {
    throw new Error("Cannot read a media condition: an operand is missing.");
  }
  // A parenthesised group holds either a nested condition or one media feature.
  if (token.startsWith("(") && mentionsNova(token)) {
    const inner = tokenize(token.slice(1, -1));
    const node = parseCondition(inner);
    if (inner.length > 0) throw unreadable(token);
    return node;
  }
  if (mentionsNova(token) && token !== NOVA) throw unreadable(token);
  return { type: "atom", text: token };
}

/** Replaces the Nova pref by its value and removes what that decides. */
function simplify(node: Node, novaEnabled: boolean): Node | boolean {
  if (node.type === "atom") return node.text === NOVA ? novaEnabled : node;
  if (node.type === "not") {
    const arg = simplify(node.arg, novaEnabled);
    return typeof arg === "boolean" ? !arg : { type: "not", arg };
  }
  const decides = node.type === "or";
  const kept: Node[] = [];
  for (const arg of node.args) {
    const value = simplify(arg, novaEnabled);
    if (value === decides) return decides;
    if (typeof value !== "boolean") kept.push(value);
  }
  if (kept.length === 0) return !decides;
  return kept.length === 1 ? (kept[0] as Node) : { type: node.type, args: kept };
}

function serialize(node: Node, nested: boolean): string {
  if (node.type === "atom") return node.text;
  const text =
    node.type === "not"
      ? `not ${serialize(node.arg, true)}`
      : node.args.map((arg) => serialize(arg, true)).join(` ${node.type} `);
  return nested ? `(${text})` : text;
}
