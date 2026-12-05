import { useState } from "react";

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

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Rename key</h3>
          <button className="icon-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <label className="field">
            <span>New name</span>
            <input
              className="input mono"
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void onRename(value);
              }}
            />
          </label>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => void onRename(value)}>
            Rename
          </button>
        </div>
      </div>
    </div>
  );
}
