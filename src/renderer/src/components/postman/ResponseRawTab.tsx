import { useMemo } from "react";
import type {
  HttpRequestDef,
  HttpResponseData,
} from "../../../../shared/postman";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import { rawHttpRequest, rawHttpResponse } from "./responsePanelHelpers";

interface Props {
  request: HttpRequestDef | null;
  response: HttpResponseData;
}

/** Response "raw" tab: the request and response as plain HTTP text. */
export function ResponseRawTab({ request, response }: Props) {
  const rawRequest = useMemo(
    () => (request ? rawHttpRequest(request) : null),
    [request],
  );
  const rawResponse = useMemo(
    () => rawHttpResponse(response),
    [response],
  );

  async function copy(label: string, text: string): Promise<void> {
    try {
      await api.copyText(text);
      addToast(`${label} copied`);
    } catch (copyError) {
      addToast(errorMessage(copyError), "error");
    }
  }

  return (
    <div className="postman-response-scroll">
      <div className="postman-raw-tab">
        <section>
          <div className="postman-raw-head">
            <h4>Request</h4>
            <span className="spacer" />
            {rawRequest !== null && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void copy("Request", rawRequest)}
              >
                Copy
              </button>
            )}
          </div>
          {rawRequest === null ? (
            <div className="postman-tab-empty">
              The request that produced this response is not available.
            </div>
          ) : (
            <pre className="postman-response-pre">{rawRequest}</pre>
          )}
        </section>

        <section>
          <div className="postman-raw-head">
            <h4>Response</h4>
            <span className="spacer" />
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void copy("Response", rawResponse)}
            >
              Copy
            </button>
          </div>
          <pre className="postman-response-pre">{rawResponse}</pre>
        </section>
      </div>
    </div>
  );
}
