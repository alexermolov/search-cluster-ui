import { useMemo, useState } from "react";
import type {
  HttpRequestDef,
  HttpResponseData,
} from "../../../../shared/postman";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import { formatBytes } from "../ui";
import type { ScriptTestResult } from "./requestScripts";
import { ResponseBodyTab } from "./ResponseBodyTab";
import { ResponseRawTab } from "./ResponseRawTab";
import { ResponseRequestTab } from "./ResponseRequestTab";
import { ResponseTestsTab } from "./ResponseTestsTab";
import { ResponseTimingTab } from "./ResponseTimingTab";
import {
  type ResponseTab,
  responseCookies,
  responseFileName,
  statusClass,
} from "./responsePanelHelpers";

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
  /** Save the current response as a mock server example on the request. */
  onSaveExample?: () => void;
}

export function ResponsePanel({
  response,
  request,
  error,
  sending,
  testSummary,
  tests,
  consoleOutput,
  onSaveExample,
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
            {onSaveExample && (
              <button
                type="button"
                className="btn btn-sm"
                title="Save this response as a mock server example"
                onClick={onSaveExample}
              >
                Save as example
              </button>
            )}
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
            className={`postman-editor-tab${activeTab === "raw" ? " active" : ""}`}
            onClick={() => setTab("raw")}
          >
            Raw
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
        <ResponseRequestTab request={request} />
      )}

      {response && activeTab === "raw" && (
        <ResponseRawTab request={request} response={response} />
      )}

      {response && activeTab === "tests" && <ResponseTestsTab tests={tests} />}

      {response && activeTab === "timing" && (
        <ResponseTimingTab response={response} />
      )}

      {response && activeTab === "console" && (
        <div className="postman-response-scroll">
          <pre className="postman-response-pre postman-console">
            {consoleOutput.join("\n")}
          </pre>
        </div>
      )}

      {response && activeTab === "body" && (
        <ResponseBodyTab
          response={response}
          parsedJson={parsedJson}
          pretty={pretty}
        />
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
