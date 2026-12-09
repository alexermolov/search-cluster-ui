import type {
  HttpAuth,
  HttpBody,
  HttpKeyValue,
  HttpRequestDef,
} from "../../../../shared/postman";
import {
  makeKeyValue,
  parseQueryString,
  splitUrlQuery,
} from "../../../../shared/postman";
import { toCurl, type CurlFormat } from "../../../../shared/curl";
import { generateCode, type CodeLanguage } from "../../../../shared/codegen";

export type EditorTab =
  | "params"
  | "headers"
  | "body"
  | "auth"
  | "pre-request"
  | "post-response"
  | "curl"
  | "code";

const BODY_MODE_LABELS: Record<HttpBody["mode"], string> = {
  none: "no body",
  raw: "raw",
  urlencoded: "x-www-form-urlencoded",
  formdata: "form-data",
  graphql: "GraphQL",
};

export type BodyConversion =
  | { ok: true; body: HttpBody }
  | { ok: false; reason: string };

function emptyBodyFor(mode: HttpBody["mode"]): HttpBody {
  switch (mode) {
    case "none":
      return { mode: "none" };
    case "raw":
      return { mode: "raw", content: "", language: "json" };
    case "urlencoded":
      return { mode: "urlencoded", items: [] };
    case "formdata":
      return { mode: "formdata", items: [] };
    case "graphql":
      return { mode: "graphql", query: "", variables: "" };
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface ProtectedJson {
  json: string;
  restore: (value: string) => string;
}

/**
 * Replace `{{variable}}` references with inert tokens so bodies that use
 * variables as bare JSON values (`"in": {{ids}}`) can still be parsed.
 * `restore` puts the original references back into serialized output.
 */
function protectTemplateExpressions(text: string): ProtectedJson {
  const tokens: { raw: string; token: string; bare: boolean }[] = [];
  let tokenPrefix = "__postman_var_";
  while (text.includes(tokenPrefix)) tokenPrefix = `_${tokenPrefix}`;

  const nextToken = (raw: string, bare: boolean): string => {
    const token = `${tokenPrefix}${tokens.length}__`;
    tokens.push({ raw, token, bare });
    return token;
  };

  let json = "";
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
        json += char;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        json += char;
        continue;
      }
      if (char === '"') {
        inString = false;
        json += char;
        continue;
      }
      if (char === "{" && text[index + 1] === "{") {
        const end = text.indexOf("}}", index + 2);
        if (end !== -1) {
          json += nextToken(text.slice(index, end + 2), false);
          index = end + 1;
          continue;
        }
      }
      json += char;
      continue;
    }
    if (char === '"') {
      inString = true;
      json += char;
      continue;
    }
    if (char === "{" && text[index + 1] === "{") {
      const end = text.indexOf("}}", index + 2);
      if (end !== -1) {
        json += JSON.stringify(nextToken(text.slice(index, end + 2), true));
        index = end + 1;
        continue;
      }
    }
    json += char;
  }

  return {
    json,
    restore: (value) =>
      tokens.reduce((acc, { raw, token, bare }) => {
        if (bare) return acc.split(`"${token}"`).join(raw);
        return acc.split(token).join(raw);
      }, value),
  };
}

function parseProtectedJson(
  text: string,
): { value: unknown; restore: (value: string) => string } | null {
  const protectedJson = protectTemplateExpressions(text);
  try {
    return { value: JSON.parse(protectedJson.json), restore: protectedJson.restore };
  } catch {
    return null;
  }
}

/**
 * True when `text` parses as JSON after `{{variable}}` placeholders are
 * treated as inert values. Variables like `"first": {{pageSize}}` are a
 * template, not malformed JSON, so they must not be reported as an error.
 */
export function isValidTemplateJson(text: string): boolean {
  return parseProtectedJson(text) !== null;
}

/**
 * Pretty-print JSON that may contain `{{variable}}` placeholders while keeping
 * the placeholders intact. Returns `null` when the text is not valid JSON once
 * placeholders are treated as values.
 */
export function formatTemplateJson(text: string): string | null {
  const parsed = parseProtectedJson(text);
  if (parsed === null) return null;
  return parsed.restore(JSON.stringify(parsed.value, null, 2));
}

function rawToGraphql(content: string): BodyConversion {
  if (content.trim() === "") {
    return { ok: true, body: emptyBodyFor("graphql") };
  }
  const parsed = parseProtectedJson(content);
  if (parsed === null) {
    return { ok: false, reason: "The raw body is not valid JSON." };
  }
  if (!isPlainObject(parsed.value)) {
    return { ok: false, reason: "The raw body is not a JSON object." };
  }
  const query = parsed.value.query;
  if (typeof query !== "string") {
    return { ok: false, reason: 'The raw body has no string "query" field.' };
  }

  let variables = "";
  const rawVariables = parsed.value.variables;
  if (rawVariables !== undefined && rawVariables !== null) {
    variables = parsed.restore(
      typeof rawVariables === "string"
        ? rawVariables
        : JSON.stringify(rawVariables, null, 2),
    );
  }
  return {
    ok: true,
    body: { mode: "graphql", query: parsed.restore(query), variables },
  };
}

function graphqlToRaw(query: string, variables: string): BodyConversion {
  if (query.trim() === "" && variables.trim() === "") {
    return { ok: true, body: { mode: "raw", content: "", language: "json" } };
  }

  const payload: Record<string, unknown> = { query };
  let restore: ((value: string) => string) | null = null;
  if (variables.trim() !== "") {
    const parsed = parseProtectedJson(variables);
    if (parsed === null) {
      return {
        ok: false,
        reason: "The GraphQL variables are not valid JSON.",
      };
    }
    payload.variables = parsed.value;
    restore = parsed.restore;
  }

  const content = JSON.stringify(payload, null, 2);
  return {
    ok: true,
    body: {
      mode: "raw",
      content: restore === null ? content : restore(content),
      language: "json",
    },
  };
}

function rawToForm(
  mode: "urlencoded" | "formdata",
  content: string,
): BodyConversion {
  if (content.trim() === "") {
    return { ok: true, body: emptyBodyFor(mode) };
  }
  const parsed = parseProtectedJson(content);
  if (parsed === null) {
    return { ok: false, reason: "The raw body is not valid JSON." };
  }
  if (!isPlainObject(parsed.value)) {
    return { ok: false, reason: "The raw body is not a JSON object." };
  }
  const items = Object.entries(parsed.value).map(([key, value]) => {
    const text =
      typeof value === "string" ? value : (JSON.stringify(value) ?? "");
    return makeKeyValue(key, parsed.restore(text));
  });
  const body: HttpBody =
    mode === "urlencoded"
      ? { mode: "urlencoded", items }
      : { mode: "formdata", items };
  return { ok: true, body };
}

function formToRaw(items: HttpKeyValue[]): BodyConversion {
  const payload: Record<string, string> = {};
  for (const item of items) {
    const key = item.key.trim();
    if (!item.enabled || key === "") continue;
    if (Object.hasOwn(payload, key)) {
      return {
        ok: false,
        reason: `The form has duplicate "${key}" fields.`,
      };
    }
    payload[key] = item.value;
  }
  const content =
    Object.keys(payload).length > 0 ? JSON.stringify(payload, null, 2) : "";
  return { ok: true, body: { mode: "raw", content, language: "json" } };
}

/**
 * Convert the current body to `mode`, preserving its contents where possible.
 * Returns a failure when the contents cannot be represented in the target mode
 * so the caller can keep the original body instead of silently clearing it.
 */
export function convertBodyFor(
  mode: HttpBody["mode"],
  current: HttpBody,
): BodyConversion {
  if (mode === current.mode) return { ok: true, body: current };
  if (mode === "none") return { ok: true, body: { mode: "none", previous: current } };
  if (current.mode === "none") {
    const source = current.previous ?? emptyBodyFor(mode);
    if (source.mode === mode) return { ok: true, body: source };
    return convertBodyFor(mode, source);
  }

  switch (current.mode) {
    case "raw":
      if (mode === "graphql") return rawToGraphql(current.content);
      if (mode === "urlencoded" || mode === "formdata") {
        return rawToForm(mode, current.content);
      }
      break;
    case "graphql":
      if (mode === "raw") {
        return graphqlToRaw(current.query, current.variables);
      }
      break;
    case "urlencoded":
    case "formdata":
      if (mode === "raw") return formToRaw(current.items);
      if (mode === "urlencoded" || mode === "formdata") {
        const items = current.items.map((item) => ({ ...item }));
        return {
          ok: true,
          body:
            mode === "urlencoded"
              ? { mode: "urlencoded", items }
              : { mode: "formdata", items },
        };
      }
      break;
  }

  return {
    ok: false,
    reason: `A ${BODY_MODE_LABELS[current.mode]} body cannot be converted to ${BODY_MODE_LABELS[mode]}.`,
  };
}

export function defaultAuthFor(
  mode: HttpAuth["mode"],
  current: HttpAuth,
): HttpAuth {
  switch (mode) {
    case "inherit":
      return { mode };
    case "none":
      return { mode: "none" };
    case "bearer":
      return current.mode === "bearer"
        ? current
        : { mode: "bearer", token: "" };
    case "basic":
      return current.mode === "basic"
        ? current
        : { mode: "basic", username: "", password: "" };
    case "apikey":
      return current.mode === "apikey"
        ? current
        : { mode: "apikey", key: "", value: "", in: "header" };
  }
}

export function activeEntryCount(items: HttpRequestDef["params"]): number {
  return items.filter((item) => item.enabled && item.key.trim() !== "").length;
}

/** Human-readable summary of an inherited auth configuration. */
export function describeAuth(auth: HttpAuth): string {
  switch (auth.mode) {
    case "inherit":
    case "none":
      return "no authentication";
    case "bearer":
      return auth.token.trim() === ""
        ? "a bearer token (no token set)"
        : "a bearer token";
    case "basic":
      return auth.username.trim() === ""
        ? "basic auth (no username set)"
        : `basic auth as "${auth.username}"`;
    case "apikey":
      return auth.key.trim() === ""
        ? "an API key (no key name set)"
        : `an API key in the "${auth.key}" ${auth.in === "query" ? "query parameter" : "header"}`;
  }
}

export function parseUrlInput(
  value: string,
  currentParams: HttpRequestDef["params"],
): Pick<HttpRequestDef, "url" | "params"> {
  const { base, query } = splitUrlQuery(value.trim());
  const parsedParams = parseQueryString(query);
  let parsedIndex = 0;
  const params = currentParams.flatMap((param) => {
    if (!param.enabled) return [param];
    const parsed = parsedParams[parsedIndex++];
    return parsed
      ? [
          {
            ...parsed,
            id: param.id,
            description:
              param.key === parsed.key ? param.description : undefined,
          },
        ]
      : [];
  });

  return {
    url: base,
    params: [...params, ...parsedParams.slice(parsedIndex)],
  };
}

/** Render the cURL preview without letting a malformed body crash the editor. */
export function safeCurl(request: HttpRequestDef, format: CurlFormat): string {
  try {
    return toCurl(request, format);
  } catch (error) {
    return `# Unable to generate cURL: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }
}

/** Render a code snippet without letting a malformed body crash the editor. */
export function safeCode(request: HttpRequestDef, language: CodeLanguage): string {
  try {
    return generateCode(request, language);
  } catch (error) {
    return `// Unable to generate code: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }
}
