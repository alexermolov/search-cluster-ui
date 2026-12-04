import { useMemo, useState } from "react";
import type { HttpResponseData } from "../../../../shared/postman";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import { formatBytes } from "../ui";
import { JsonView } from "../JsonView";

type ResponseTab = "body" | "headers";

interface Props {
  response: HttpResponseData | null;
  error: string | null;
  sending: boolean;
  testSummary: { text: string; failed: boolean } | null;
}

function statusClass(status: number): string {
  if (status >= 200 && status < 300) return "ok";
  if (status >= 300 && status < 400) return "redirect";
  return "error";
}

export function ResponsePanel({
  response,
  error,
  sending,
  testSummary,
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
          <button type="button" className="btn btn-sm" onClick={() => void copyBody()}>
            Copy body
          </button>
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
            className={`postman-editor-tab${tab === "body" ? " active" : ""}`}
            onClick={() => setTab("body")}
          >
            Body
          </button>
          <button
            type="button"
            className={`postman-editor-tab${tab === "headers" ? " active" : ""}`}
            onClick={() => setTab("headers")}
          >
            Headers ({response.headers.length})
          </button>
          {tab === "body" && parsedJson !== null && (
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

      {response && tab === "headers" && (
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

      {response && tab === "body" && (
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
