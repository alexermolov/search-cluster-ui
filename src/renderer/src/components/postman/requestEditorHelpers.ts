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

/**
 * Drop the `source` chain from a body. Stored originals never nest, so
 * `body.source` is always a plain body without its own `source`.
 */
export function withoutBodySource(body: HttpBody): HttpBody {
  switch (body.mode) {
    case "none":
      return body.previous
        ? { mode: "none", previous: withoutBodySource(body.previous) }
        : { mode: "none" };
    case "raw":
      return { mode: "raw", content: body.content, language: body.language };
    case "urlencoded":
      return { mode: "urlencoded", items: body.items };
    case "formdata":
      return { mode: "formdata", items: body.items };
    case "graphql":
      return { mode: "graphql", query: body.query, variables: body.variables };
  }
}

function withBodySource(body: HttpBody, source: HttpBody): HttpBody {
  switch (body.mode) {
    case "none":
      return body;
    case "raw":
      return { ...body, source };
    case "urlencoded":
      return { ...body, source };
    case "formdata":
      return { ...body, source };
    case "graphql":
      return { ...body, source };
  }
}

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
 * The body the user actually authored, before any body-type switch converted
 * it. Switching types always converts from this original, so a chain like
 * `raw → GraphQL → form-data` converts the raw body instead of the GraphQL
 * representation, and `raw → GraphQL → raw` restores the original text.
 */
export function authoredBody(body: HttpBody): HttpBody {
  if (body.mode === "none") {
    return body.previous ? authoredBody(body.previous) : body;
  }
  return body.source ? withoutBodySource(body.source) : body;
}

/** Convert a plain body (no `source` chain) to `mode`. */
function convertPlainBody(
  mode: HttpBody["mode"],
  current: HttpBody,
): BodyConversion {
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

/**
 * Convert the body to `mode`, always deriving the result from the body the user
 * authored rather than from a previous conversion. Returns a failure when the
 * authored body cannot be represented in the target mode so the caller can keep
 * the current body instead of silently clearing it.
 */
export function convertBodyFor(
  mode: HttpBody["mode"],
  current: HttpBody,
): BodyConversion {
  if (mode === current.mode) return { ok: true, body: current };
  if (mode === "none") {
    return { ok: true, body: { mode: "none", previous: current } };
  }

  // Coming back from `none` restores the body that was there, edits included.
  if (current.mode === "none" && current.previous?.mode === mode) {
    return { ok: true, body: current.previous };
  }

  const source = authoredBody(current);
  // Switching back to the authored mode restores it verbatim.
  if (source.mode === mode) return { ok: true, body: source };
  if (source.mode === "none") return { ok: true, body: emptyBodyFor(mode) };

  const converted = convertPlainBody(mode, source);
  if (!converted.ok) return converted;
  return { ok: true, body: withBodySource(converted.body, source) };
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
