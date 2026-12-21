import { useState, useEffect } from "react";
import { JsonEditor } from "../JsonEditor";

interface Props {
  onImport: (json: string) => void;
  onClose: () => void;
}

export function ImportJsonDialog({ onImport, onClose }: Props) {
  const [value, setValue] = useState("");

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function handleImport() {
    const trimmed = value.trim();
    if (!trimmed) {
      onClose();
      return;
    }
    onImport(trimmed);
    onClose();
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal import-json-modal">
        <h2>Import collection JSON</h2>
        <div className="field" style={{ flex: 1, minHeight: 0 }}>
          <span>Paste Postman collection JSON, OpenAPI JSON or YAML</span>
          <JsonEditor
            value={value}
            onChange={setValue}
            onRun={handleImport}
            placeholder="Paste JSON here..."
            minHeight="240px"
            language="json"
          />
        </div>
        <div className="modal-footer">
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleImport}>
            Import
          </button>
        </div>
      </div>
    </div>
  );
}
