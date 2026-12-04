import { useEffect, useState } from "react";
import type {
  HttpAuth,
  HttpBody,
  HttpBodyLanguage,
  HttpRequestDef,
  PostmanVariableScope,
} from "../../../../shared/postman";
import {
  DEFAULT_HTTP_TIMEOUT_MS,
  HTTP_METHODS,
  buildUrl,
  formatUnresolvedVariables,
  parseQueryString,
  resolveRequestVariables,
  splitUrlQuery,
} from "../../../../shared/postman";
import { toCurl, type CurlFormat } from "../../../../shared/curl";
import {
  CODE_LANGUAGES,
  generateCode,
  type CodeLanguage,
} from "../../../../shared/codegen";
import { JsonEditor } from "../JsonEditor";
import { KeyValueEditor } from "./KeyValueEditor";
import { RequestScriptEditor } from "./RequestScriptEditor";
import { VariableInput } from "./VariableInput";

type EditorTab =
  | "params"
  | "headers"
  | "body"
  | "auth"
  | "pre-request"
  | "post-response"
  | "curl"
  | "code";

interface Props {
  request: HttpRequestDef;
  /** Scope used to expand `{{name}}` placeholders in previews and cURL. */
  variables: PostmanVariableScope;
  inheritedAuth: HttpAuth;
  inheritedSettings: HttpRequestDef["settings"];
  onChange: (patch: Partial<HttpRequestDef>) => void;
  onSend: () => void;
  onCancel: () => void;
  sending: boolean;
  onImportCurl: () => void;
  onCopyCurl: (format: CurlFormat) => void;
  onSaveCurl: (format: CurlFormat) => void;
  onCopyCode: (language: CodeLanguage) => void;
  onSaveCode: (language: CodeLanguage) => void;
  /** cURL export format shared with the workspace header. */
  curlFormat: CurlFormat;
  onCurlFormatChange: (format: CurlFormat) => void;
}

function defaultBodyFor(mode: HttpBody["mode"], current: HttpBody): HttpBody {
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

function defaultAuthFor(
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

function activeEntryCount(items: HttpRequestDef["params"]): number {
  return items.filter((item) => item.enabled && item.key.trim() !== "").length;
}

/** Human-readable summary of an inherited auth configuration. */
function describeAuth(auth: HttpAuth): string {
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

function parseUrlInput(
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
function safeCurl(request: HttpRequestDef, format: CurlFormat): string {
  try {
    return toCurl(request, format);
  } catch (error) {
    return `# Unable to generate cURL: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }
}

/** Render a code snippet without letting a malformed body crash the editor. */
function safeCode(request: HttpRequestDef, language: CodeLanguage): string {
  try {
    return generateCode(request, language);
  } catch (error) {
    return `// Unable to generate code: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }
}

export function RequestEditor({
  request,
  variables,
  inheritedAuth,
  inheritedSettings,
  onChange,
  onSend,
  onCancel,
  sending,
  onImportCurl,
  onCopyCurl,
  onSaveCurl,
  onCopyCode,
  onSaveCode,
  curlFormat,
  onCurlFormatChange,
}: Props) {
  const [tab, setTab] = useState<EditorTab>("params");
  const [urlDraft, setUrlDraft] = useState(() => buildUrl(request));
  const [urlFocused, setUrlFocused] = useState(false);
  useEffect(() => {
    if (!urlFocused) setUrlDraft(buildUrl(request));
  }, [request, urlFocused]);
  const [codeLanguage, setCodeLanguage] =
    useState<CodeLanguage>("javascript-fetch");
  const requestSettings = request.settings ?? {
    verifyTls: true,
    timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
  };
  const settings = request.inheritSettings ? inheritedSettings : requestSettings;
  const methods = HTTP_METHODS.includes(
    request.method as (typeof HTTP_METHODS)[number],
  )
    ? HTTP_METHODS
    : [...HTTP_METHODS, request.method];
  // Local consts keep discriminated-union narrowing inside change callbacks.
  const body = request.body;
  const auth = request.auth;
  const bodyMode = body.mode;
  const authMode = auth.mode;
  const previewRequest =
    request.auth.mode === "inherit"
      ? { ...request, auth: inheritedAuth }
      : request;
  const preview = resolveRequestVariables(previewRequest, variables, {
    dynamic: false,
  });
  const curl = safeCurl(preview.request, curlFormat);
  const code = safeCode(preview.request, codeLanguage);
  const hasUrl = request.url.trim() !== "";
  const urlPreviewResolution = hasUrl ? preview : null;
  const urlPreview = hasUrl ? buildUrl(preview.request) : "";

  const tabs: Array<{ id: EditorTab; label: string }> = [
    {
      id: "params",
      label: `Params${activeEntryCount(request.params) > 0 ? ` (${activeEntryCount(request.params)})` : ""}`,
    },
    {
      id: "headers",
      label: `Headers${activeEntryCount(request.headers) > 0 ? ` (${activeEntryCount(request.headers)})` : ""}`,
    },
    { id: "body", label: bodyMode === "none" ? "Body" : `Body · ${bodyMode}` },
    { id: "auth", label: authMode === "none" ? "Auth" : `Auth · ${authMode}` },
    { id: "pre-request", label: "Pre-request" },
    { id: "post-response", label: "Post-response" },
    { id: "code", label: "Code" },
    { id: "curl", label: "cURL" },
  ];

  return (
    <section className="postman-request">
      <div className="postman-request-bar">
        <select
          className="input postman-method-select"
          value={request.method}
          title="HTTP method"
          onChange={(event) => onChange({ method: event.target.value })}
        >
          {methods.map((method) => (
            <option key={method} value={method}>
              {method}
            </option>
          ))}
        </select>
        <VariableInput
          className="input mono postman-url-input"
          value={urlDraft}
          variables={variables}
          placeholder="{{baseUrl}}/resource"
          spellCheck={false}
          onFocus={() => setUrlFocused(true)}
          onBlur={() => setUrlFocused(false)}
          onChange={(url) => {
            setUrlDraft(url);
            onChange(parseUrlInput(url, request.params));
          }}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
              event.preventDefault();
              onSend();
            }
          }}
        />
        <button
          type="button"
          className="btn btn-primary postman-send-btn"
          onClick={onSend}
          disabled={sending || request.url.trim() === ""}
        >
          {sending ? "Sending…" : "Send"}
        </button>
        {sending && (
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>

      <div className="postman-request-options">
        <label className="checkbox postman-option">
          <input
            type="checkbox"
            checked={request.inheritSettings === true}
            onChange={(event) => {
              const inherit = event.target.checked;
              onChange({
                inheritSettings: inherit,
                ...(!inherit && request.inheritSettings
                  ? { settings: inheritedSettings }
                  : {}),
              });
            }}
          />
          Inherit TLS and timeout
        </label>
        <label className="checkbox postman-option">
          <input
            type="checkbox"
            checked={!settings.verifyTls}
            disabled={request.inheritSettings === true}
            onChange={(event) =>
              onChange({
                inheritSettings: false,
                settings: {
                  ...settings,
                  verifyTls: !event.target.checked,
                },
              })
            }
          />
          Disable TLS verification
        </label>
        <label className="postman-option postman-timeout">
          Timeout
          <input
            className="input"
            type="number"
            min={1}
            value={Math.max(1, Math.round(settings.timeoutMs / 1000))}
            disabled={request.inheritSettings === true}
            onChange={(event) => {
              const seconds = Number(event.target.value);
              if (Number.isFinite(seconds) && seconds > 0) {
                onChange({
                  inheritSettings: false,
                  settings: {
                    ...settings,
                    timeoutMs: Math.round(seconds * 1000),
                  },
                });
              }
            }}
          />
          s
        </label>
        <span className="spacer" />
        {urlPreviewResolution !== null &&
          urlPreviewResolution.unresolved.length > 0 && (
            <span
              className="postman-variable-warning"
              title={`Undefined: ${formatUnresolvedVariables(
                urlPreviewResolution.unresolved,
              )}`}
            >
              {`Undefined: ${formatUnresolvedVariables(
                urlPreviewResolution.unresolved,
              )}`}
            </span>
          )}
        {urlPreview !== "" && (
          <span className="postman-url-preview mono" title={urlPreview}>
            {urlPreview}
          </span>
        )}
      </div>

      <nav className="postman-editor-tabs" aria-label="Request sections">
        {tabs.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`postman-editor-tab${tab === entry.id ? " active" : ""}`}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </nav>

      <div className="postman-editor-panel">
        {tab === "params" && (
          <KeyValueEditor
            items={request.params}
            variables={variables}
            onChange={(params) => onChange({ params })}
            keyPlaceholder="Parameter"
            valuePlaceholder="Value"
            addLabel="Add parameter"
          />
        )}

        {tab === "headers" && (
          <KeyValueEditor
            items={request.headers}
            variables={variables}
            onChange={(headers) => onChange({ headers })}
            keyPlaceholder="Header"
            valuePlaceholder="Value"
            addLabel="Add header"
          />
        )}

        {tab === "pre-request" && (
          <RequestScriptEditor
            label="Pre-request"
            value={request.preRequestScript ?? ""}
            onChange={(preRequestScript) => onChange({ preRequestScript })}
          />
        )}

        {tab === "post-response" && (
          <RequestScriptEditor
            label="Post-response"
            value={request.postResponseScript ?? ""}
            onChange={(postResponseScript) => onChange({ postResponseScript })}
          />
        )}

        {tab === "body" && (
          <div className="postman-body-editor">
            <div className="postman-body-toolbar">
              <select
                className="input postman-body-mode"
                value={bodyMode}
                onChange={(event) =>
                  onChange({
                    body: defaultBodyFor(
                      event.target.value as HttpBody["mode"],
                      request.body,
                    ),
                  })
                }
              >
                <option value="none">none</option>
                <option value="raw">raw</option>
                <option value="urlencoded">x-www-form-urlencoded</option>
                <option value="formdata">form-data</option>
                <option value="graphql">GraphQL</option>
              </select>
              {body.mode === "raw" && (
                <>
                  <select
                    className="input postman-body-language"
                    value={body.language}
                    onChange={(event) =>
                      onChange({
                        body: {
                          mode: "raw",
                          language: event.target.value as HttpBodyLanguage,
                          content: body.content,
                        },
                      })
                    }
                  >
                    <option value="json">JSON</option>
                    <option value="text">Text</option>
                    <option value="xml">XML</option>
                    <option value="html">HTML</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      try {
                        const formatted = JSON.stringify(
                          JSON.parse(body.content),
                          null,
                          2,
                        );
                        onChange({
                          body: { ...body, content: formatted },
                        });
                      } catch {
                        // Not JSON — leave the body untouched.
                      }
                    }}
                  >
                    Format
                  </button>
                </>
              )}
            </div>

            {body.mode === "none" && (
              <div className="postman-tab-empty">This request has no body.</div>
            )}
            {body.mode === "raw" && (
              <JsonEditor
                value={body.content}
                onChange={(content) => {
                  onChange({ body: { ...body, content } });
                }}
                onRun={onSend}
                minHeight="220px"
                placeholder='{"key": "value"}'
                variableScope={variables}
              />
            )}
            {body.mode === "urlencoded" && (
              <KeyValueEditor
                items={body.items}
                variables={variables}
                onChange={(items) =>
                  onChange({ body: { mode: "urlencoded", items } })
                }
                addLabel="Add field"
              />
            )}
            {body.mode === "formdata" && (
              <KeyValueEditor
                items={body.items}
                variables={variables}
                onChange={(items) =>
                  onChange({ body: { mode: "formdata", items } })
                }
                addLabel="Add field"
              />
            )}
            {body.mode === "graphql" && (
              <div className="postman-graphql">
                <label className="field">
                  <span>Query</span>
                  <VariableInput
                    as="textarea"
                    className="input mono"
                    rows={8}
                    value={body.query}
                    variables={variables}
                    spellCheck={false}
                    onChange={(query) =>
                      onChange({
                        body: {
                          ...body,
                          mode: "graphql",
                          query,
                        },
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Variables (JSON)</span>
                  <VariableInput
                    as="textarea"
                    className="input mono"
                    rows={4}
                    value={body.variables}
                    variables={variables}
                    spellCheck={false}
                    onChange={(bodyVariables) =>
                      onChange({
                        body: {
                          ...body,
                          mode: "graphql",
                          variables: bodyVariables,
                        },
                      })
                    }
                  />
                </label>
              </div>
            )}
          </div>
        )}

        {tab === "auth" && (
          <div className="postman-auth-editor">
            <label className="postman-inline-field">
              <span>Type</span>
              <select
                className="input"
                value={authMode}
                onChange={(event) =>
                  onChange({
                    auth: defaultAuthFor(
                      event.target.value as HttpAuth["mode"],
                      auth,
                    ),
                  })
                }
              >
                <option value="inherit">Inherit from collection/folder</option>
                <option value="none">No auth</option>
                <option value="bearer">Bearer token</option>
                <option value="basic">Basic auth</option>
                <option value="apikey">API key</option>
              </select>
            </label>

            {auth.mode === "bearer" && (
              <label className="postman-inline-field">
                <span>Token</span>
                <VariableInput
                  className="input mono"
                  value={auth.token}
                  variables={variables}
                  onChange={(token) =>
                    onChange({
                      auth: { mode: "bearer", token },
                    })
                  }
                />
              </label>
            )}

            {auth.mode === "basic" && (
              <div className="postman-auth-row">
                <label className="postman-inline-field">
                  <span>Username</span>
                  <VariableInput
                    className="input"
                    value={auth.username}
                    variables={variables}
                    onChange={(username) =>
                      onChange({
                        auth: {
                          ...auth,
                          mode: "basic",
                          username,
                        },
                      })
                    }
                  />
                </label>
                <label className="postman-inline-field">
                  <span>Password</span>
                  <VariableInput
                    className="input"
                    type="password"
                    value={auth.password}
                    variables={variables}
                    onChange={(password) =>
                      onChange({
                        auth: {
                          ...auth,
                          mode: "basic",
                          password,
                        },
                      })
                    }
                  />
                </label>
              </div>
            )}

            {auth.mode === "apikey" && (
              <div className="postman-auth-row">
                <label className="postman-inline-field">
                  <span>Key</span>
                  <VariableInput
                    className="input mono"
                    value={auth.key}
                    variables={variables}
                    onChange={(key) =>
                      onChange({
                        auth: {
                          ...auth,
                          mode: "apikey",
                          key,
                        },
                      })
                    }
                  />
                </label>
                <label className="postman-inline-field">
                  <span>Value</span>
                  <VariableInput
                    className="input mono"
                    value={auth.value}
                    variables={variables}
                    onChange={(value) =>
                      onChange({
                        auth: {
                          ...auth,
                          mode: "apikey",
                          value,
                        },
                      })
                    }
                  />
                </label>
                <label className="postman-inline-field postman-auth-in">
                  <span>Add to</span>
                  <select
                    className="input"
                    value={auth.in}
                    onChange={(event) =>
                      onChange({
                        auth: {
                          ...auth,
                          mode: "apikey",
                          in: event.target.value === "query" ? "query" : "header",
                        },
                      })
                    }
                  >
                    <option value="header">Header</option>
                    <option value="query">Query</option>
                  </select>
                </label>
              </div>
            )}

            {auth.mode === "none" && (
              <div className="postman-tab-empty">
                This request is sent without authentication.
              </div>
            )}
            {auth.mode === "inherit" && (
              <div className="postman-tab-empty">
                Uses authentication settings from the nearest folder or
                collection
                {inheritedAuth.mode === "none" ||
                inheritedAuth.mode === "inherit"
                  ? " — currently none configured."
                  : ` — currently ${describeAuth(inheritedAuth)}.`}
              </div>
            )}
          </div>
        )}

        {tab === "code" && (
          <div className="postman-curl-editor">
            <div className="postman-body-toolbar">
              <select
                className="input postman-code-language"
                aria-label="Code language"
                value={codeLanguage}
                onChange={(event) =>
                  setCodeLanguage(event.target.value as CodeLanguage)
                }
              >
                {CODE_LANGUAGES.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span className="muted">
                Generated from the current request
              </span>
              <span className="spacer" />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onCopyCode(codeLanguage)}
              >
                Copy
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onSaveCode(codeLanguage)}
              >
                Save to file…
              </button>
            </div>
            <textarea
              className="input mono postman-curl-output"
              readOnly
              spellCheck={false}
              value={code}
            />
          </div>
        )}

        {tab === "curl" && (
          <div className="postman-curl-editor">
            <div className="postman-body-toolbar">
              <div
                className="postman-curl-format"
                role="group"
                aria-label="cURL format"
              >
                <button
                  type="button"
                  className={`postman-curl-format-btn${
                    curlFormat === "windows" ? " active" : ""
                  }`}
                  onClick={() => onCurlFormatChange("windows")}
                >
                  Windows
                </button>
                <button
                  type="button"
                  className={`postman-curl-format-btn${
                    curlFormat === "bash" ? " active" : ""
                  }`}
                  onClick={() => onCurlFormatChange("bash")}
                >
                  Linux
                </button>
              </div>
              <span className="muted">
                {curlFormat === "windows"
                  ? "cmd.exe · curl.exe"
                  : "bash · curl"}
              </span>
              <span className="spacer" />
              <button
                type="button"
                className="btn btn-sm"
                onClick={onImportCurl}
              >
                Import from cURL
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onCopyCurl(curlFormat)}
              >
                Copy
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onSaveCurl(curlFormat)}
              >
                Save to file…
              </button>
            </div>
            <textarea
              className="input mono postman-curl-output"
              readOnly
              spellCheck={false}
              value={curl}
            />
          </div>
        )}
      </div>
    </section>
  );
}
