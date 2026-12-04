import { useEffect, useState } from "react";
import type { HttpRequestDef } from "../../../../shared/postman";
import { parseCurl } from "../../../../shared/curl";
import { errorMessage } from "../../api";

interface Props {
  open: boolean;
  onClose: () => void;
  onImport: (request: HttpRequestDef) => void;
}

const EXAMPLE = `curl.exe "https://api.example.com/users?limit=10" ^
  -H "Accept: application/json" ^
  -H "Authorization: Bearer token"`;

export function CurlDialog({ open, onClose, onImport }: Props) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(): void {
    const trimmed = value.trim();
    if (trimmed === "") {
      setError("Paste a cURL command to import");
      return;
    }
    try {
      const request = parseCurl(trimmed);
      onImport(request);
      setValue("");
      setError(null);
      onClose();
    } catch (parseError) {
      setError(errorMessage(parseError));
    }
  }

  useEffect(() => {
    if (!open) return;
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onClose();
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        submit();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
    // `submit` closes over `value`; re-register when the text changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, value, onClose, onImport]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal postman-curl-modal">
        <h2>Import from cURL</h2>
        <p className="muted postman-dialog-hint">
          Paste a cURL command (Windows, Unix or PowerShell). Method, URL,
          headers, body and auth are laid out into the request editor.
        </p>
        <label className="field">
          <span>cURL command</span>
          <textarea
            className="input mono postman-curl-input"
            rows={10}
            value={value}
            autoFocus
            spellCheck={false}
            placeholder={EXAMPLE}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        {error && <div className="banner banner-error">{error}</div>}
        <div className="modal-footer">
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={submit}>
            Import
          </button>
        </div>
      </div>
    </div>
  );
}
