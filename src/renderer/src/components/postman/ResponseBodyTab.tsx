import type { HttpResponseData } from "../../../../shared/postman";
import { formatBytes } from "../ui";
import { JsonView } from "../JsonView";

interface Props {
  response: HttpResponseData;
  parsedJson: unknown;
  pretty: boolean;
}

/** Response body tab: pretty JSON, raw text, or binary preview. */
export function ResponseBodyTab({ response, parsedJson, pretty }: Props) {
  return (
    <div className="postman-response-scroll">
      {response.binary ? (
        <div className="postman-response-binary">
          {response.contentType.startsWith("image/") && response.bodyBase64 && (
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
            <pre className="postman-response-pre">{response.bodyBase64}</pre>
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
  );
}
