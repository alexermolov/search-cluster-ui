import { useEffect, useState } from "react";
import { errorMessage } from "../../api";

interface RedisRenameDialogProps {
  initialValue: string;
  onClose: () => void;
  onRename: (newKey: string) => void | Promise<void>;
}

export function RedisRenameDialog({
  initialValue,
  onClose,
  onRename,
}: RedisRenameDialogProps) {
  const [value, setValue] = useState(initialValue);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function submit(): Promise<void> {
    const next = value.trim();
    if (!next) {
      setError("Key name cannot be empty");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onRename(next);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal">
        <h2>Rename key</h2>
        <label className="field">
          <span>New name</span>
          <input
            className="input mono"
            autoFocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submit();
            }}
          />
        </label>
        {error && <div className="banner banner-error">{error}</div>}
        <div className="modal-footer">
          <span className="spacer" />
          <button className="btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void submit()}
            disabled={saving}
          >
            {saving ? "Renaming…" : "Rename"}
          </button>
        </div>
      </div>
    </div>
  );
}
