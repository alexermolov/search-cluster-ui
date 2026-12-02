import type { KafkaMessage } from "../../shared/types";
import { KAFKA_CEL_FIELDS } from "../../shared/cel";

/**
 * Autocompletion for the Kafka CEL filter.
 *
 * The search box is a plain text input, so instead of a full language server we
 * recover the token at the caret and offer:
 *   - built-in message identifiers (`topic`, `partition`, ...),
 *   - global functions and literals,
 *   - JSON payload fields found in the already-loaded messages
 *     (`value.customer.id`, `value['customer']`) and the string/list/map methods
 *     that apply to whatever value the path resolves to,
 *   - header names from the loaded messages (`headers['traceId']`).
 */

export interface CelField {
  path: string;
  segments: string[];
  type: string;
}

/** Fields discovered in the messages that are currently loaded. */
export interface CelMessageFields {
  value: CelField[];
  key: CelField[];
  headers: string[];
}

export const EMPTY_CEL_MESSAGE_FIELDS: CelMessageFields = {
  value: [],
  key: [],
  headers: [],
};

export type CelSuggestionKind =
  | "field"
  | "identifier"
  | "function"
  | "keyword"
  | "header"
  | "method";

/**
 * Right-aligned markers that distinguish the suggestion categories in the
 * dropdown: payload fields, built-in message variables, and search functions
 * (plus literals, headers and methods).
 */
export const CEL_SUGGESTION_ICONS: Record<CelSuggestionKind, string> = {
  field: "▤",
  identifier: "◆",
  function: "ƒ",
  method: "ƒ",
  keyword: "≡",
  header: "#",
};

export const CEL_SUGGESTION_KIND_LABELS: Record<CelSuggestionKind, string> = {
  field: "field",
  identifier: "system variable",
  function: "function",
  method: "method",
  keyword: "literal",
  header: "header",
};

export interface CelSuggestion {
  /** Text shown in the dropdown. */
  label: string;
  /** Text inserted in place of the typed prefix (defaults to `label`). */
  insertText?: string;
  /** Small right-aligned hint (type, "function", ...). */
  detail?: string;
  kind: CelSuggestionKind;
  /** Caret offset from the end of the insertion (e.g. -1 to sit inside `()`). */
  caretOffset?: number;
}

export interface CelCompletionResult {
  from: number;
  to: number;
  options: CelSuggestion[];
}

/* ------------------------------------------------------------------ */
/* Field extraction from loaded messages                               */
/* ------------------------------------------------------------------ */

function celType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "list";
  switch (typeof value) {
    case "object":
      return "object";
    case "string":
      return "string";
    case "number":
      return Number.isInteger(value) ? "int" : "double";
    case "boolean":
      return "bool";
    default:
      return "unknown";
  }
}

function parseJsonValue(text: string | null): unknown {
  if (!text) return undefined;
  const trimmed = text.trim();
  if (trimmed.length < 2) return undefined;
  const first = trimmed[0];
  if (first !== "{" && first !== "[") return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return undefined;
  }
}

function collectJsonFields(
  value: unknown,
  prefix: string,
  out: Map<string, CelField>,
  depth: number,
  segments: string[] = [],
): void {
  if (
    depth > 8 ||
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return;
  }
  for (const [name, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${name}` : name;
    const childSegments = [...segments, name];
    const fieldKey = JSON.stringify(childSegments);
    if (!out.has(fieldKey)) {
      out.set(fieldKey, { path, segments: childSegments, type: celType(child) });
    }
    collectJsonFields(child, path, out, depth + 1, childSegments);
  }
}

/**
 * Walks the loaded messages and collects the JSON field paths of their `value`
 * and `key`, plus the set of header names. Only samples enough messages to
 * cover the payload shape, so a large result set stays cheap.
 */
export function collectCelMessageFields(
  messages: readonly KafkaMessage[],
): CelMessageFields {
  const valueFields = new Map<string, CelField>();
  const keyFields = new Map<string, CelField>();
  const headers = new Set<string>();
  for (const message of messages) {
    if (message.headers) {
      for (const name of Object.keys(message.headers)) headers.add(name);
    }
    collectJsonFields(parseJsonValue(message.value), "", valueFields, 0);
    collectJsonFields(parseJsonValue(message.key), "", keyFields, 0);
  }
  return {
    value: [...valueFields.values()],
    key: [...keyFields.values()],
    headers: [...headers].sort((a, b) => a.localeCompare(b)),
  };
}

/* ------------------------------------------------------------------ */
/* Suggestion engine                                                   */
/* ------------------------------------------------------------------ */

const IDENTIFIER_TAIL = /[A-Za-z_]\w*$/;
const IDENTIFIER_ONLY = /^[A-Za-z_]\w*$/;
const CHAIN = /([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)$/;

/** True when `text` ends inside an unterminated string literal. */
function insideStringLiteral(text: string): boolean {
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    }
  }
  return quote !== null;
}

const FUNCTIONS = ["size", "has", "int", "double", "string", "lower", "upper"];
const KEYWORDS = ["true", "false", "null"];
const STRING_METHODS = [
  "contains",
  "startsWith",
  "endsWith",
  "matches",
  "size",
  "lowerAscii",
  "upperAscii",
];
const MAP_METHODS = ["size", "keys", "containsKey"];
const LIST_METHODS = ["size", "contains"];

function escapeCelString(value: string, quote: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")
    .replace(new RegExp(quote, "g"), `\\${quote}`);
}

function celFieldAccess(root: "value" | "key", segments: string[]): string {
  return segments.reduce(
    (access, segment) =>
      /^[A-Za-z_]\w*$/.test(segment)
        ? `${access}.${segment}`
        : `${access}["${escapeCelString(segment, '"')}"]`,
    root,
  );
}

function celHeaderAccess(name: string): string {
  return `headers['${escapeCelString(name, "'")}']`;
}

function methodSuggestions(names: string[], detail: string): CelSuggestion[] {
  return names.map((name) => ({
    label: name,
    insertText: `${name}()`,
    caretOffset: -1,
    detail,
    kind: "method" as const,
  }));
}

/**
 * Access snippets for every field/header discovered in the loaded messages,
 * used to seed the command palette shown on an empty prefix.
 */
function fieldCommandSuggestions(
  fields: CelMessageFields,
  limit: number,
): CelSuggestion[] {
  const out: CelSuggestion[] = [];
  const push = (
    label: string,
    detail: string,
    kind: CelSuggestionKind,
  ): void => {
    out.push({ label, detail, kind });
  };
  for (const field of fields.value) {
    if (out.length >= limit) return out;
    push(celFieldAccess("value", field.segments), field.type, "field");
  }
  for (const field of fields.key) {
    if (out.length >= limit) return out;
    push(celFieldAccess("key", field.segments), field.type, "field");
  }
  for (const name of fields.headers) {
    if (out.length >= limit) return out;
    push(celHeaderAccess(name), "header", "header");
  }
  return out;
}

/**
 * Best-effort CEL type of the value reached by `objectPath`. Used to offer the
 * methods that actually apply after a dot, including on nested payload fields
 * (e.g. a string leaf `value.key` still exposes `contains`/`startsWith`).
 */
function pathValueType(
  objectPath: string,
  fields: CelMessageFields,
): string | null {
  const root = objectPath.split(".")[0];
  if (root === "headers") return "map";
  if (root === "topic") return "string";
  if (root === "key" || root === "value") {
    // The raw key/value are strings and member access parses JSON on demand, so
    // nested paths take their type from the sampled payload instead.
    if (objectPath === root) return "string";
    const paths = root === "value" ? fields.value : fields.key;
    const innerSegments = objectPath.slice(root.length + 1).split(".");
    return (
      paths.find(
        (field) =>
          field.segments.length === innerSegments.length &&
          field.segments.every(
            (segment, index) => segment === innerSegments[index],
          ),
      )?.type ?? null
    );
  }
  return null;
}

/** Direct child paths of `objectPath`, e.g. `value.user` -> `id`, `name`. */
function directChildren(
  objectPath: string,
  fields: CelMessageFields,
): CelSuggestion[] {
  const root = objectPath.split(".")[0];
  const atRoot = objectPath === root;
  const out: CelSuggestion[] = [];
  if (root === "headers") {
    if (atRoot) {
      for (const name of fields.headers) {
        out.push({ label: name, detail: "header", kind: "header" });
      }
    }
    return out;
  }
  if (root === "value" || root === "key") {
    const paths = root === "value" ? fields.value : fields.key;
    const innerSegments = atRoot
      ? []
      : objectPath.slice(root.length + 1).split(".");
    const seen = new Set<string>();
    for (const field of paths) {
      if (
        field.segments.length !== innerSegments.length + 1 ||
        !innerSegments.every(
          (segment, index) => field.segments[index] === segment,
        )
      ) {
        continue;
      }
      const child = field.segments[field.segments.length - 1];
      if (seen.has(child)) continue;
      seen.add(child);
      out.push({ label: child, detail: field.type, kind: "field" });
    }
  }
  return out;
}

function memberSuggestions(
  objectPath: string,
  word: string,
  from: number,
  to: number,
  fields: CelMessageFields,
): CelCompletionResult | null {
  const lower = word.toLowerCase();
  const matches = (label: string): boolean =>
    label.toLowerCase().startsWith(lower);
  const options: CelSuggestion[] = [];
  const seen = new Set<string>();
  const push = (suggestion: CelSuggestion): void => {
    if (seen.has(suggestion.label)) return;
    seen.add(suggestion.label);
    options.push(suggestion);
  };

  for (const child of directChildren(objectPath, fields)) {
    if (!IDENTIFIER_ONLY.test(child.label) || !matches(child.label)) continue;
    push(child);
  }
  // Offer the methods of the value reached so far. This covers nested payload
  // leaves (string/list/object), not just the root identifiers.
  const type = pathValueType(objectPath, fields);
  if (type === "string") {
    for (const suggestion of methodSuggestions(STRING_METHODS, "string")) {
      if (matches(suggestion.label)) push(suggestion);
    }
  } else if (type === "list") {
    for (const suggestion of methodSuggestions(LIST_METHODS, "list")) {
      if (matches(suggestion.label)) push(suggestion);
    }
  } else if (type === "object" || type === "map") {
    for (const suggestion of methodSuggestions(MAP_METHODS, "map")) {
      if (matches(suggestion.label)) push(suggestion);
    }
  }
  return options.length > 0 ? { from, to, options } : null;
}

function bracketSuggestions(
  objectPath: string,
  quote: string,
  partial: string,
  from: number,
  to: number,
  fields: CelMessageFields,
  includeOpeningQuote = false,
): CelCompletionResult | null {
  const lower = partial.toLowerCase();
  const options: CelSuggestion[] = [];
  const seen = new Set<string>();
  for (const child of directChildren(objectPath, fields)) {
    if (seen.has(child.label)) continue;
    if (!child.label.toLowerCase().startsWith(lower)) continue;
    seen.add(child.label);
    options.push({
      label: child.label,
      insertText:
        (includeOpeningQuote ? quote : "") +
        escapeCelString(child.label, quote) +
        quote +
        "]",
      detail: child.detail,
      kind: child.kind,
    });
  }
  return options.length > 0 ? { from, to, options } : null;
}

function bracketReplacementEnd(
  text: string,
  caret: number,
  quote: string,
): number {
  let index = caret;
  while (index < text.length) {
    if (text[index] === "\\") {
      index += 2;
      continue;
    }
    if (text[index] === quote) {
      index += 1;
      while (/\s/.test(text[index] ?? "")) index += 1;
      return text[index] === "]" ? index + 1 : index;
    }
    index += 1;
  }
  return text.length;
}

/**
 * Computes the CEL suggestions available at `caret` for the given text and the
 * fields of the loaded messages. Returns the range to replace and the options,
 * or `null` when nothing applies.
 */
export function celCompletions(
  text: string,
  caret: number,
  fields: CelMessageFields,
): CelCompletionResult | null {
  const clamped = Math.max(0, Math.min(caret, text.length));
  const upto = text.slice(0, clamped);

  // A key typed inside brackets: value['…, key["…, headers['…
  const bracket =
    /([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*\[\s*(['"])([^'"]*)$/.exec(upto);
  if (bracket) {
    const from = clamped - bracket[3].length;
    return bracketSuggestions(
      bracket[1],
      bracket[2],
      bracket[3],
      from,
      bracketReplacementEnd(text, clamped, bracket[2]),
      fields,
    );
  }

  const wordMatch = IDENTIFIER_TAIL.exec(upto);
  const word = wordMatch ? wordMatch[0] : "";
  const from = clamped - word.length;
  const suffix = /^[A-Za-z0-9_]*/.exec(text.slice(clamped))?.[0] ?? "";
  const to = clamped + suffix.length;
  const trimmedBefore = text.slice(0, from).replace(/\s+$/, "");

  if (trimmedBefore.endsWith(".")) {
    const chain = CHAIN.exec(trimmedBefore.slice(0, trimmedBefore.length - 1));
    if (!chain) return null;
    return memberSuggestions(chain[1], word, from, to, fields);
  }

  // An opening bracket without a quote yet: headers[ ->
  if (trimmedBefore.endsWith("[")) {
    const chain = CHAIN.exec(trimmedBefore.slice(0, trimmedBefore.length - 1));
    if (!chain) return null;
    return bracketSuggestions(chain[1], "'", "", from, to, fields, true);
  }

  // Don't suggest identifiers inside a plain string literal.
  if (insideStringLiteral(upto)) return null;

  // With an empty prefix (empty box, or right after an operator) list every
  // available built-in so the dropdown doubles as a command palette. Fields and
  // headers from the loaded messages are included here only, so a typed prefix
  // keeps matching just variables/functions/literals.
  const lower = word.toLowerCase();
  const options: CelSuggestion[] = [];
  for (const identifier of KAFKA_CEL_FIELDS) {
    if (identifier.toLowerCase().startsWith(lower)) {
      options.push({
        label: identifier,
        detail: "variable",
        kind: "identifier",
      });
    }
  }
  if (lower === "") {
    options.push(...fieldCommandSuggestions(fields, 40));
  }
  for (const name of FUNCTIONS) {
    if (name.startsWith(lower)) {
      options.push({
        label: name,
        insertText: `${name}()`,
        caretOffset: -1,
        detail: "function",
        kind: "function",
      });
    }
  }
  for (const keyword of KEYWORDS) {
    if (keyword.startsWith(lower)) {
      options.push({ label: keyword, detail: "literal", kind: "keyword" });
    }
  }
  return options.length > 0 ? { from, to, options } : null;
}

/**
 * Builds a list of example field-access snippets from the loaded messages.
 * Shows nested value/key paths and header accesses.
 */
export function getCelFieldExamples(fields: CelMessageFields): string[] {
  const out: string[] = [];
  for (const field of fields.value) {
    if (
      field.segments.length > 1 ||
      field.segments.some((segment) => !IDENTIFIER_ONLY.test(segment))
    ) {
      out.push(celFieldAccess("value", field.segments));
    }
  }
  for (const field of fields.key) {
    if (
      field.segments.length > 1 ||
      field.segments.some((segment) => !IDENTIFIER_ONLY.test(segment))
    ) {
      out.push(celFieldAccess("key", field.segments));
    }
  }
  for (const name of fields.headers) {
    out.push(celHeaderAccess(name));
  }
  if (out.length === 0) {
    for (const field of fields.value.slice(0, 5)) {
      out.push(celFieldAccess("value", field.segments));
    }
    for (const field of fields.key.slice(0, 3)) {
      out.push(celFieldAccess("key", field.segments));
    }
  }
  return out.slice(0, 12);
}
