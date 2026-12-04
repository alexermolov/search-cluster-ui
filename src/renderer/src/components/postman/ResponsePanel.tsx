import { useMemo, useState } from "react";
import type {
  HttpRequestDef,
  HttpResponseData,
} from "../../../../shared/postman";
import {
  buildRequestBody,
  resolveHeaders,
  resolvedUrl,
} from "../../../../shared/postman";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import { formatBytes } from "../ui";
import { JsonView } from "../JsonView";
import type { ScriptTestResult } from "./requestScripts";

type ResponseTab =
  | "body"
  | "headers"
  | "cookies"
  | "request"
  | "tests"
  | "timing"
  | "console";

interface ResponseCookieView {
  name: string;
  value: string;
  attributes: string;
}

function responseCookies(
  headers: HttpResponseData["headers"],
): ResponseCookieView[] {
  const result: ResponseCookieView[] = [];
  for (const header of headers) {
    if (header.key.toLowerCase() !== "set-cookie") continue;
    const parts = header.value.split(";").map((part) => part.trim());
    const pair = parts[0] ?? "";
    const separator = pair.indexOf("=");
    const name = separator >= 0 ? pair.slice(0, separator).trim() : pair;
    if (name === "") continue;
    result.push({
      name,
      value: separator >= 0 ? pair.slice(separator + 1).trim() : "",
      attributes: parts.slice(1).join("; "),
    });
  }
  return result;
}

type RequestBodyView =
  | { kind: "none" }
  | { kind: "text"; text: string }
  | { kind: "fields"; fields: Array<{ key: string; value: string }> };

function requestBodyView(request: HttpRequestDef): RequestBodyView {
  try {
    const body = buildRequestBody(request);
    if (body.kind === "none") return { kind: "none" };
    if (body.kind === "text") return { kind: "text", text: body.text };
    return { kind: "fields", fields: body.fields };
  } catch {
    return {
      kind: "text",
      text:
        request.body.mode === "graphql"
          ? request.body.query
          : "(unable to render request body)",
    };
  }
}

function responseExtension(response: HttpResponseData): string {
  const type = response.contentType.toLowerCase();
  if (type.includes("json")) return "json";
  if (type.includes("xml")) return "xml";
  if (type.includes("html")) return "html";
  if (type.includes("csv")) return "csv";
  if (type.includes("javascript")) return "js";
  if (type.includes("yaml")) return "yaml";
  if (type.includes("pdf")) return "pdf";
  if (type.includes("zip")) return "zip";
  if (type.includes("image/png")) return "png";
  if (type.includes("image/jpeg")) return "jpg";
  if (type.includes("image/gif")) return "gif";
  if (type.includes("image/webp")) return "webp";
  if (type.includes("image/svg")) return "svg";
  if (type.startsWith("text/")) return "txt";
  return response.binary ? "bin" : "txt";
}

function responseFileName(response: HttpResponseData): string {
  let base = "response";
  try {
    const url = new URL(response.finalUrl);
    const last = url.pathname.split("/").filter(Boolean).pop();
    if (last) base = last.replace(/\.[^.]+$/, "") || "response";
  } catch {
    // Fall back to the generic name.
  }
  return `${base}.${responseExtension(response)}`;
}

interface Props {
  response: HttpResponseData | null;
  /** The request that produced `response`, with variables resolved. */
  request: HttpRequestDef | null;
  error: string | null;
  sending: boolean;
  testSummary: { text: string; failed: boolean } | null;
  /** Individual `pm.test` results produced by the post-response script. */
  tests: ScriptTestResult[];
  /** Lines logged by the pre-request and post-response scripts. */
  consoleOutput: string[];
}

function statusClass(status: number): string {
  if (status >= 200 && status < 300) return "ok";
  if (status >= 300 && status < 400) return "redirect";
  return "error";
}

export function ResponsePanel({
  response,
  request,
  error,
  sending,
  testSummary,
  tests,
  consoleOutput,
}: Props) {
  const [tab, setTab] = useState<ResponseTab>("body");
  const [pretty, setPretty] = useState(true);

  const parsedJson = useMemo(() => {
    if (!response || response.binary || response.body.trim() === "") return null;
    try {
      return JSON.parse(response.body) as unknown;
    } catch {
      return null;
    }
  }, [response]);

  const passed = tests.filter((test) => test.passed).length;
  const failedTests = tests.length - passed;
  const cookies = useMemo(
    () => (response ? responseCookies(response.headers) : []),
    [response],
  );
  const timingRows = useMemo(() => {
    const timings = response?.timings;
    if (!timings) return [];
    return [
      { label: "DNS Lookup", ms: timings.dnsMs },
      { label: "TCP Handshake", ms: timings.tcpMs },
      { label: "TLS Handshake", ms: timings.tlsMs },
      { label: "Waiting (TTFB)", ms: timings.waitingMs },
      { label: "Content Download", ms: timings.downloadMs },
    ];
  }, [response]);
  // Keep the selected tab valid if the response has no console output.
  const activeTab: ResponseTab =
    tab === "console" && consoleOutput.length === 0 ? "body" : tab;

  async function copyBody(): Promise<void> {
    if (!response) return;
    try {
      await api.copyText(
        response.binary && response.bodyBase64
          ? response.bodyBase64
          : response.body,
      );
      addToast(response.binary ? "Base64 body copied" : "Response body copied");
    } catch (copyError) {
      addToast(errorMessage(copyError), "error");
    }
  }

  async function saveBody(): Promise<void> {
    if (!response) return;
    try {
      const content =
        response.binary && response.bodyBase64
          ? response.bodyBase64
          : response.body;
      const filePath = await api.savePostmanResponseBody(
        responseFileName(response),
        content,
        response.binary,
      );
      if (filePath) addToast(`Response body saved to ${filePath}`);
    } catch (saveError) {
      addToast(errorMessage(saveError), "error");
    }
  }

  const requestHeaders = useMemo(
    () => (request ? resolveHeaders(request) : []),
    [request],
  );
  const requestParams = useMemo(
    () => (request ? request.params.filter((param) => param.enabled) : []),
    [request],
  );
  const requestBody = useMemo(
    () => (request ? requestBodyView(request) : null),
    [request],
  );
  const requestUrl = useMemo(
    () => (request ? resolvedUrl(request) : ""),
    [request],
  );

  return (
    <section className="postman-response">
      <div className="postman-response-head">
        {response ? (
          <div className="postman-response-status">
            <span
              className={`badge postman-status postman-status-${statusClass(response.status)}`}
            >
              {response.status} {response.statusText}
            </span>
            <span className="muted">{response.durationMs} ms</span>
            <span className="muted">{formatBytes(response.sizeBytes)}</span>
            {response.redirects > 0 && (
              <span className="muted">
                {response.redirects} redirect{response.redirects === 1 ? "" : "s"}
              </span>
            )}
            {response.truncated && (
              <span className="badge badge-yellow">truncated</span>
            )}
            {response.finalUrl && response.finalUrl !== "" && (
              <span className="postman-final-url mono" title={response.finalUrl}>
                {response.finalUrl}
              </span>
            )}
          </div>
        ) : (
          <span className="muted">
            {sending ? "Sending request…" : "Response"}
          </span>
        )}
        <span className="spacer" />
        {response && (
          <>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void copyBody()}
            >
              Copy body
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void saveBody()}
            >
              Save body…
            </button>
          </>
        )}
      </div>

      {error && <div className="banner banner-error postman-response-error">{error}</div>}
      {testSummary && (
        <div
          className={`banner ${testSummary.failed ? "banner-error" : "banner-ok"} postman-response-error`}
          role={testSummary.failed ? "alert" : "status"}
        >
          {testSummary.text}
        </div>
      )}

      {response && (
        <nav className="postman-editor-tabs" aria-label="Response sections">
          <button
            type="button"
            className={`postman-editor-tab${activeTab === "body" ? " active" : ""}`}
            onClick={() => setTab("body")}
          >
            Body
          </button>
          <button
            type="button"
            className={`postman-editor-tab${activeTab === "cookies" ? " active" : ""}`}
            onClick={() => setTab("cookies")}
          >
            Cookies ({cookies.length})
          </button>
          <button
            type="button"
            className={`postman-editor-tab${activeTab === "headers" ? " active" : ""}`}
            onClick={() => setTab("headers")}
          >
            Headers ({response.headers.length})
          </button>
          <button
            type="button"
            className={`postman-editor-tab${activeTab === "request" ? " active" : ""}`}
            onClick={() => setTab("request")}
          >
            Request
          </button>
          <button
            type="button"
            className={`postman-editor-tab${activeTab === "tests" ? " active" : ""}${failedTests > 0 ? " postman-tab-has-failures" : ""}`}
            onClick={() => setTab("tests")}
          >
            Test Results ({passed}/{tests.length})
          </button>
          <button
            type="button"
            className={`postman-editor-tab${activeTab === "timing" ? " active" : ""}`}
            onClick={() => setTab("timing")}
          >
            Response Timing
          </button>
          {consoleOutput.length > 0 && (
            <button
              type="button"
              className={`postman-editor-tab${activeTab === "console" ? " active" : ""}`}
              onClick={() => setTab("console")}
            >
              Console ({consoleOutput.length})
            </button>
          )}
          {activeTab === "body" && parsedJson !== null && (
            <label className="postman-response-pretty">
              <input
                type="checkbox"
                checked={pretty}
                onChange={(event) => setPretty(event.target.checked)}
              />
              Pretty JSON
            </label>
          )}
        </nav>
      )}

      {response && activeTab === "headers" && (
        <div className="postman-response-scroll">
          <table className="table postman-header-table">
            <thead>
              <tr>
                <th>Header</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {response.headers.map((header, index) => (
                <tr key={`${header.key}-${index}`}>
                  <td className="mono">{header.key}</td>
                  <td className="mono">{header.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {response && activeTab === "cookies" && (
        <div className="postman-response-scroll">
          {cookies.length === 0 ? (
            <div className="postman-tab-empty">
              This response did not set any cookies.
            </div>
          ) : (
            <table className="table postman-header-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Value</th>
                  <th>Attributes</th>
                </tr>
              </thead>
              <tbody>
                {cookies.map((cookie, index) => (
                  <tr key={`${cookie.name}-${index}`}>
                    <td className="mono">{cookie.name}</td>
                    <td className="mono">{cookie.value}</td>
                    <td className="mono muted">{cookie.attributes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {response && activeTab === "request" && (
        <div className="postman-response-scroll">
          {request === null ? (
            <div className="postman-tab-empty">
              The request that produced this response is not available.
            </div>
          ) : (
            <div className="postman-request-snapshot">
              <div className="postman-request-snapshot-line mono">
                <span className="badge postman-method-badge">
                  {request.method}
                </span>
                <span className="postman-request-snapshot-url" title={requestUrl}>
                  {requestUrl}
                </span>
              </div>

              {requestParams.length > 0 && (
                <>
                  <h4>Query parameters</h4>
                  <table className="table postman-header-table">
                    <thead>
                      <tr>
                        <th>Key</th>
                        <th>Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {requestParams.map((param) => (
                        <tr key={param.id}>
                          <td className="mono">{param.key}</td>
                          <td className="mono">{param.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}

              <h4>Headers</h4>
              {requestHeaders.length === 0 ? (
                <div className="muted">No headers</div>
              ) : (
                <table className="table postman-header-table">
                  <thead>
                    <tr>
                      <th>Header</th>
                      <th>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requestHeaders.map(([key, value], index) => (
                      <tr key={`${key}-${index}`}>
                        <td className="mono">{key}</td>
                        <td className="mono">{value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <h4>Body</h4>
              {requestBody === null || requestBody.kind === "none" ? (
                <div className="muted">No body</div>
              ) : requestBody.kind === "text" ? (
                <pre className="postman-response-pre">{requestBody.text}</pre>
              ) : (
                <table className="table postman-header-table">
                  <thead>
                    <tr>
                      <th>Field</th>
                      <th>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requestBody.fields.map((field, index) => (
                      <tr key={`${field.key}-${index}`}>
                        <td className="mono">{field.key}</td>
                        <td className="mono">{field.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}

      {response && activeTab === "tests" && (
        <div className="postman-response-scroll">
          {tests.length === 0 ? (
            <div className="postman-tab-empty">
              This request has no post-response tests. Add a `pm.test(...)` call
              in the Post-response script to see results here.
            </div>
          ) : (
            <ul className="postman-tests">
              {tests.map((test, index) => (
                <li
                  key={`${test.name}-${index}`}
                  className={`postman-test${test.passed ? " postman-test-passed" : " postman-test-failed"}`}
                >
                  <span className="postman-test-icon" aria-hidden="true">
                    {test.passed ? "✓" : "✕"}
                  </span>
                  <div className="postman-test-body">
                    <span className="postman-test-name">{test.name}</span>
                    {!test.passed && (
                      <span className="postman-test-message">
                        {test.message ?? "failed"}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {response && activeTab === "timing" && (
        <div className="postman-response-scroll">
          <div className="postman-timing">
            <div className="postman-timing-total">
              <span>Total time</span>
              <strong>{response.durationMs} ms</strong>
            </div>
            {timingRows.length === 0 ? (
              <div className="postman-tab-empty">
                Detailed timings are not available for this response.
              </div>
            ) : (
              <>
                <div className="muted postman-timing-note">
                  Phase breakdown for the final hop
                  {response.redirects > 0
                    ? ` (after ${response.redirects} redirect${response.redirects === 1 ? "" : "s"})`
                    : ""}
                  . Total includes every hop.
                </div>
                <table className="table postman-timing-table">
                  <tbody>
                    {timingRows.map((row) => (
                      <tr key={row.label}>
                        <td className="postman-timing-label">{row.label}</td>
                        <td className="postman-timing-bar-cell">
                          <span
                            className="postman-timing-bar"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.max(
                                  2,
                                  (row.ms / Math.max(1, response.durationMs)) * 100,
                                ),
                              )}%`,
                            }}
                          />
                        </td>
                        <td className="postman-timing-ms mono">
                          {Math.round(row.ms)} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>
      )}

      {response && activeTab === "console" && (
        <div className="postman-response-scroll">
          <pre className="postman-response-pre postman-console">
            {consoleOutput.join("\n")}
          </pre>
        </div>
      )}

      {response && activeTab === "body" && (
        <div className="postman-response-scroll">
          {response.binary ? (
            <div className="postman-response-binary">
              {response.contentType.startsWith("image/") &&
                response.bodyBase64 && (
                  <img
                    className="postman-response-image"
                    alt="Response"
                    src={`data:${response.contentType.split(";")[0]};base64,${response.bodyBase64}`}
                  />
                )}
              <div className="muted">
                Binary response
                {response.contentType ? ` · ${response.contentType}` : ""} ·{" "}
                {formatBytes(response.sizeBytes)}
              </div>
              {response.bodyBase64 && (
                <pre className="postman-response-pre">
                  {response.bodyBase64}
                </pre>
              )}
            </div>
          ) : parsedJson !== null && pretty ? (
            <div className="postman-response-json">
              <JsonView value={parsedJson} collapsible />
            </div>
          ) : (
            <pre className="postman-response-pre">{response.body}</pre>
          )}
        </div>
      )}

      {!response && !sending && !error && (
        <div className="empty-state postman-response-empty">
          <div className="empty-title">No response yet</div>
          <div>Send the request to see the status, headers and body here.</div>
        </div>
      )}
    </section>
  );
}
