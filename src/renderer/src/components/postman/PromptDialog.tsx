import { useEffect, useState } from "react";

interface Props {
  title: string;
  label: string;
  initialValue?: string;
  confirmLabel?: string;
  onConfirm: (value: string) => void;
  onClose: () => void;
}

/** Minimal single-line prompt used for collection/request/folder names. */
export function PromptDialog({
  title,
  label,
  initialValue = "",
  confirmLabel = "Save",
  onConfirm,
  onClose,
}: Props) {
  const [value, setValue] = useState(initialValue);

  function confirm(): void {
    const trimmed = value.trim();
    if (trimmed === "") return;
    onConfirm(trimmed);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onClose();
      if (event.key === "Enter") {
        event.preventDefault();
        confirm();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
    // `confirm` closes over `value`, so re-register when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal postman-prompt-modal">
        <h2>{title}</h2>
        <label className="field">
          <span>{label}</span>
          <input
            className="input"
            value={value}
            autoFocus
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <div className="modal-footer">
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={confirm}
            disabled={value.trim() === ""}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
