import type { CurlFormat } from "../../../../shared/curl";
import type { PostmanEnvironment } from "./postmanStorage";

export interface PostmanHeaderProps {
  title: string;
  subtitle: string;
  environments: PostmanEnvironment[];
  activeEnvironmentId: string | null;
  hasSelectedRequest: boolean;
  curlFormat: CurlFormat;
  onEnvironmentChange: (id: string | null) => void;
  onOpenCurl: () => void;
  onOpenWebSocket: () => void;
  onOpenRunner: () => void;
  onOpenFlows: () => void;
  onRenameSelected: () => void;
  onCurlFormatChange: (format: CurlFormat) => void;
  onCopyCurl: (format: CurlFormat) => void;
}

export function PostmanHeader({
  title,
  subtitle,
  environments,
  activeEnvironmentId,
  hasSelectedRequest,
  curlFormat,
  onEnvironmentChange,
  onOpenCurl,
  onOpenWebSocket,
  onOpenRunner,
  onOpenFlows,
  onRenameSelected,
  onCurlFormatChange,
  onCopyCurl,
}: PostmanHeaderProps) {
  return (
    <header className="ws-header">
      <div className="ws-header-title">
        <h1 className="ws-title">{title}</h1>
        <div className="ws-sub">{subtitle}</div>
      </div>
      <div className="ws-actions">
        <select
          className="input postman-environment-select"
          value={activeEnvironmentId ?? ""}
          title="Active environment"
          onChange={(event) => onEnvironmentChange(event.target.value || null)}
        >
          <option value="">No environment</option>
          {environments.map((environment) => (
            <option key={environment.id} value={environment.id}>
              {environment.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn" onClick={onOpenCurl}>
          Import cURL
        </button>
        <button
          type="button"
          className="btn"
          title="Run a whole collection or folder"
          onClick={onOpenRunner}
        >
          Runner
        </button>
        <button
          type="button"
          className="btn"
          title="Build and run visual request flows"
          onClick={onOpenFlows}
        >
          Flows
        </button>
        <button type="button" className="btn" onClick={onOpenWebSocket}>
          WebSocket
        </button>
        {hasSelectedRequest && (
          <>
            <button type="button" className="btn" onClick={onRenameSelected}>
              Rename
            </button>
            <div
              className="postman-curl-format"
              role="group"
              aria-label="cURL format for export"
            >
              <button
                type="button"
                className={`postman-curl-format-btn${
                  curlFormat === "windows" ? " active" : ""
                }`}
                title="Windows (cmd.exe)"
                onClick={() => onCurlFormatChange("windows")}
              >
                Windows
              </button>
              <button
                type="button"
                className={`postman-curl-format-btn${
                  curlFormat === "bash" ? " active" : ""
                }`}
                title="Linux / macOS (bash)"
                onClick={() => onCurlFormatChange("bash")}
              >
                Linux
              </button>
            </div>
            <button
              type="button"
              className="btn"
              title={`Copy cURL for ${
                curlFormat === "windows" ? "Windows" : "Linux/macOS"
              }`}
              onClick={() => onCopyCurl(curlFormat)}
            >
              Copy cURL
            </button>
          </>
        )}
      </div>
    </header>
  );
}
