import type { CurlFormat } from "../../../../shared/curl";

interface Props {
  curl: string;
  curlFormat: CurlFormat;
  onCurlFormatChange: (format: CurlFormat) => void;
  onImportCurl: () => void;
  onCopyCurl: (format: CurlFormat) => void;
  onSaveCurl: (format: CurlFormat) => void;
}

/** cURL tab: preview and import/export of the cURL command. */
export function RequestCurlTab({
  curl,
  curlFormat,
  onCurlFormatChange,
  onImportCurl,
  onCopyCurl,
  onSaveCurl,
}: Props) {
  return (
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
          {curlFormat === "windows" ? "cmd.exe · curl.exe" : "bash · curl"}
        </span>
        <span className="spacer" />
        <button type="button" className="btn btn-sm" onClick={onImportCurl}>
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
  );
}
