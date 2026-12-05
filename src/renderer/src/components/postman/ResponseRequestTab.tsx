import { useMemo } from "react";
import type { HttpRequestDef } from "../../../../shared/postman";
import {
  resolveHeaders,
  resolvedUrl,
} from "../../../../shared/postman";
import { requestBodyView } from "./responsePanelHelpers";

interface Props {
  request: HttpRequestDef | null;
}

/** Response "request" tab: snapshot of the request that produced the response. */
export function ResponseRequestTab({ request }: Props) {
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
  );
}
