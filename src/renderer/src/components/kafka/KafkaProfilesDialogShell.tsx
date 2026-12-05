import type { ReactNode } from "react";

interface Props<T extends { name: string }> {
  title: string;
  profiles: T[];
  getId: (profile: T) => string;
  getSubtitle: (profile: T) => ReactNode;
  editingId: string | null;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
  onClose: () => void;
  name: string;
  onNameChange: (name: string) => void;
  canSave: boolean;
  onSave: () => void;
  onCancel: () => void;
  children: ReactNode;
}

export function KafkaProfilesDialogShell<T extends { name: string }>({
  title,
  profiles,
  getId,
  getSubtitle,
  editingId,
  onEdit,
  onDelete,
  onNew,
  onClose,
  name,
  onNameChange,
  canSave,
  onSave,
  onCancel,
  children,
}: Props<T>) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal kafka-profiles-modal">
        <h2>{title}</h2>

        {profiles.length === 0 && editingId === null && (
          <div className="muted" style={{ padding: "12px 0" }}>
            No profiles yet. Click "New profile" to create one.
          </div>
        )}

        {profiles.length > 0 && editingId === null && (
          <div className="kafka-profiles-list">
            {profiles.map((profile) => (
              <div key={getId(profile)} className="kafka-profile-row">
                <div className="kafka-profile-info">
                  <strong>{profile.name}</strong>
                  <span className="muted">{getSubtitle(profile)}</span>
                </div>
                <div className="kafka-profile-actions">
                  <button className="btn" onClick={() => onEdit(getId(profile))}>
                    Edit
                  </button>
                  <button
                    className="btn btn-danger"
                    onClick={() => onDelete(getId(profile))}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {editingId !== null && (
          <div className="kafka-profile-form">
            <label className="field">
              <span>Name</span>
              <input
                className="input"
                value={name}
                onChange={(event) => onNameChange(event.target.value)}
                placeholder="Profile name"
              />
            </label>
            {children}
            <div className="modal-footer">
              <button className="btn" onClick={onCancel}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={onSave}
                disabled={!canSave}
              >
                Save
              </button>
            </div>
          </div>
        )}

        {editingId === null && (
          <div className="modal-footer">
            <button className="btn" onClick={onNew}>
              New profile
            </button>
            <button className="btn btn-primary" onClick={onClose}>
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
