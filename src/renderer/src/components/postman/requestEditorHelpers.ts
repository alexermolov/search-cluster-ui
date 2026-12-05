import type {
  HttpAuth,
  HttpBody,
  HttpRequestDef,
} from "../../../../shared/postman";
import { parseQueryString, splitUrlQuery } from "../../../../shared/postman";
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

export function defaultBodyFor(mode: HttpBody["mode"], current: HttpBody): HttpBody {
  switch (mode) {
    case "none":
      return { mode: "none" };
    case "raw":
      return current.mode === "raw"
        ? current
        : { mode: "raw", content: "", language: "json" };
    case "urlencoded":
      return current.mode === "urlencoded"
        ? current
        : { mode: "urlencoded", items: [] };
    case "formdata":
      return current.mode === "formdata"
        ? current
        : { mode: "formdata", items: [] };
    case "graphql":
      return current.mode === "graphql"
        ? current
        : { mode: "graphql", query: "", variables: "" };
  }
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
