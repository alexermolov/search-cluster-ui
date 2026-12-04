import { useState } from "react";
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
  resolveRequestVariables,
} from "../../../../shared/postman";
import { toCurl, type CurlFormat } from "../../../../shared/curl";
import { JsonEditor } from "../JsonEditor";
import { KeyValueEditor } from "./KeyValueEditor";

type EditorTab = "params" | "headers" | "body" | "auth" | "curl";

interface Props {
  request: HttpRequestDef;
  /** Scope used to expand `{{name}}` placeholders in previews and cURL. */
  variables: PostmanVariableScope;
  onChange: (patch: Partial<HttpRequestDef>) => void;
  onSend: () => void;
  onCancel: () => void;
  sending: boolean;
  onImportCurl: () => void;
  onCopyCurl: (format: CurlFormat) => void;
  onSaveCurl: (format: CurlFormat) => void;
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

export function RequestEditor({
  request,
  variables,
  onChange,
  onSend,
  onCancel,
  sending,
  onImportCurl,
  onCopyCurl,
  onSaveCurl,
}: Props) {
  const [tab, setTab] = useState<EditorTab>("params");
  const [curlFormat, setCurlFormat] = useState<CurlFormat>("windows");
  const settings = request.settings ?? {
    verifyTls: true,
    timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
  };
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
  const preview = resolveRequestVariables(request, variables, {
    dynamic: false,
  });
  const curl = safeCurl(preview.request, curlFormat);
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
        <input
          className="input mono postman-url-input"
          value={request.url}
          placeholder="{{baseUrl}}/resource"
          spellCheck={false}
          onChange={(event) => onChange({ url: event.target.value })}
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
            checked={!settings.verifyTls}
            onChange={(event) =>
              onChange({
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
            onChange={(event) => {
              const seconds = Number(event.target.value);
              if (Number.isFinite(seconds) && seconds > 0) {
                onChange({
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
            onChange={(params) => onChange({ params })}
            keyPlaceholder="Parameter"
            valuePlaceholder="Value"
            addLabel="Add parameter"
          />
        )}

        {tab === "headers" && (
          <KeyValueEditor
            items={request.headers}
            onChange={(headers) => onChange({ headers })}
            keyPlaceholder="Header"
            valuePlaceholder="Value"
            addLabel="Add header"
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
              />
            )}
            {body.mode === "urlencoded" && (
              <KeyValueEditor
                items={body.items}
                onChange={(items) =>
                  onChange({ body: { mode: "urlencoded", items } })
                }
                addLabel="Add field"
              />
            )}
            {body.mode === "formdata" && (
              <KeyValueEditor
                items={body.items}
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
                  <textarea
                    className="input mono"
                    rows={8}
                    value={body.query}
                    spellCheck={false}
                    onChange={(event) =>
                      onChange({
                        body: {
                          ...body,
                          mode: "graphql",
                          query: event.target.value,
                        },
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Variables (JSON)</span>
                  <textarea
                    className="input mono"
                    rows={4}
                    value={body.variables}
                    spellCheck={false}
                    onChange={(event) =>
                      onChange({
                        body: {
                          ...body,
                          mode: "graphql",
                          variables: event.target.value,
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
                <option value="none">No auth</option>
                <option value="bearer">Bearer token</option>
                <option value="basic">Basic auth</option>
                <option value="apikey">API key</option>
              </select>
            </label>

            {auth.mode === "bearer" && (
              <label className="postman-inline-field">
                <span>Token</span>
                <input
                  className="input mono"
                  value={auth.token}
                  onChange={(event) =>
                    onChange({
                      auth: { mode: "bearer", token: event.target.value },
                    })
                  }
                />
              </label>
            )}

            {auth.mode === "basic" && (
              <div className="postman-auth-row">
                <label className="postman-inline-field">
                  <span>Username</span>
                  <input
                    className="input"
                    value={auth.username}
                    onChange={(event) =>
                      onChange({
                        auth: {
                          ...auth,
                          mode: "basic",
                          username: event.target.value,
                        },
                      })
                    }
                  />
                </label>
                <label className="postman-inline-field">
                  <span>Password</span>
                  <input
                    className="input"
                    type="password"
                    value={auth.password}
                    onChange={(event) =>
                      onChange({
                        auth: {
                          ...auth,
                          mode: "basic",
                          password: event.target.value,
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
                  <input
                    className="input mono"
                    value={auth.key}
                    onChange={(event) =>
                      onChange({
                        auth: {
                          ...auth,
                          mode: "apikey",
                          key: event.target.value,
                        },
                      })
                    }
                  />
                </label>
                <label className="postman-inline-field">
                  <span>Value</span>
                  <input
                    className="input mono"
                    value={auth.value}
                    onChange={(event) =>
                      onChange({
                        auth: {
                          ...auth,
                          mode: "apikey",
                          value: event.target.value,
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
                  onClick={() => setCurlFormat("windows")}
                >
                  Windows
                </button>
                <button
                  type="button"
                  className={`postman-curl-format-btn${
                    curlFormat === "bash" ? " active" : ""
                  }`}
                  onClick={() => setCurlFormat("bash")}
                >
                  Bash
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
