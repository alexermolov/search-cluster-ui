import { useEffect, useState } from "react";
import type {
  HttpAuth,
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
import type { CurlFormat } from "../../../../shared/curl";
import type { CodeLanguage } from "../../../../shared/codegen";
import { KeyValueEditor } from "./KeyValueEditor";
import { RequestScriptEditor } from "./RequestScriptEditor";
import { VariableInput } from "./VariableInput";
import { RequestAuthEditor } from "./RequestAuthEditor";
import { RequestBodyEditor } from "./RequestBodyEditor";
import { RequestCodeTab } from "./RequestCodeTab";
import { RequestCurlTab } from "./RequestCurlTab";
import {
  type EditorTab,
  activeEntryCount,
  parseUrlInput,
  safeCode,
  safeCurl,
} from "./requestEditorHelpers";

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
  onEditVariable?: (name: string) => void;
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
  onEditVariable,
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
  const bodyMode = request.body.mode;
  const authMode = request.auth.mode;
  const previewRequest =
    request.auth.mode === "inherit"
      ? { ...request, auth: inheritedAuth }
      : request;
  const preview = resolveRequestVariables(previewRequest, variables, {
    // Generate dynamic variables ({{$guid}}, {{$timestamp}}, …) so the cURL and
    // code tabs show the concrete value that will actually be sent.
    dynamic: true,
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
          onEditVariable={onEditVariable}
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
            onEditVariable={onEditVariable}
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
            onEditVariable={onEditVariable}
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
          <RequestBodyEditor
            request={request}
            variables={variables}
            onChange={onChange}
            onSend={onSend}
            onEditVariable={onEditVariable}
          />
        )}

        {tab === "auth" && (
          <RequestAuthEditor
            auth={request.auth}
            authMode={authMode}
            inheritedAuth={inheritedAuth}
            variables={variables}
            onChange={onChange}
            onEditVariable={onEditVariable}
          />
        )}

        {tab === "code" && (
          <RequestCodeTab
            code={code}
            codeLanguage={codeLanguage}
            onCodeLanguageChange={setCodeLanguage}
            onCopyCode={onCopyCode}
            onSaveCode={onSaveCode}
          />
        )}

        {tab === "curl" && (
          <RequestCurlTab
            curl={curl}
            curlFormat={curlFormat}
            onCurlFormatChange={onCurlFormatChange}
            onImportCurl={onImportCurl}
            onCopyCurl={onCopyCurl}
            onSaveCurl={onSaveCurl}
          />
        )}
      </div>
    </section>
  );
}
