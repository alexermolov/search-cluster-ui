import { useState } from "react";
import type {
  HttpAuth,
  HttpKeyValue,
  HttpRequestSettings,
} from "../../../../shared/postman";
import { DEFAULT_HTTP_TIMEOUT_MS } from "../../../../shared/postman";
import { KeyValueEditor } from "./KeyValueEditor";

export interface ContainerEditorValue {
  name: string;
  description: string;
  variables: HttpKeyValue[];
  auth: HttpAuth;
  settings: HttpRequestSettings;
  preRequestScript: string;
  postResponseScript: string;
}

interface Props {
  title: string;
  allowInherit: boolean;
  value: ContainerEditorValue;
  onSave: (value: ContainerEditorValue) => void;
  onClose: () => void;
}

export function CollectionSettingsDialog({
  title,
  allowInherit,
  value: initialValue,
  onSave,
  onClose,
}: Props) {
  const [value, setValue] = useState(initialValue);
  const update = (patch: Partial<ContainerEditorValue>) =>
    setValue((current) => ({ ...current, ...patch }));
  const auth = value.auth;
  const settings = value.settings;

  function updateAuth(mode: HttpAuth["mode"]): void {
    switch (mode) {
      case "inherit":
        update({ auth: { mode } });
        break;
      case "none":
        update({ auth: { mode } });
        break;
      case "bearer":
        update({
          auth:
            auth.mode === "bearer" ? auth : { mode, token: "" },
        });
        break;
      case "basic":
        update({
          auth:
            auth.mode === "basic"
              ? auth
              : { mode, username: "", password: "" },
        });
        break;
      case "apikey":
        update({
          auth:
            auth.mode === "apikey"
              ? auth
              : { mode, key: "", value: "", in: "header" },
        });
        break;
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal postman-container-editor">
        <h2>{title}</h2>
        <div className="postman-container-editor-scroll">
          <label className="field">
            <span>Name</span>
            <input
              className="input"
              autoFocus
              value={value.name}
              onChange={(event) => update({ name: event.target.value })}
            />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea
              className="input"
              rows={4}
              value={value.description}
              onChange={(event) => update({ description: event.target.value })}
            />
          </label>
          <label className="field">
            <span>Authentication</span>
            <select
              className="input"
              value={auth.mode}
              onChange={(event) =>
                updateAuth(event.target.value as HttpAuth["mode"])
              }
            >
              {allowInherit && (
                <option value="inherit">Inherit from parent</option>
              )}
              <option value="none">No auth</option>
              <option value="bearer">Bearer token</option>
              <option value="basic">Basic auth</option>
              <option value="apikey">API key</option>
            </select>
          </label>
          {auth.mode === "bearer" && (
            <label className="field">
              <span>Bearer token</span>
              <input
                className="input mono"
                value={auth.token}
                onChange={(event) =>
                  update({ auth: { ...auth, token: event.target.value } })
                }
              />
            </label>
          )}
          {auth.mode === "basic" && (
            <div className="postman-auth-row">
              <label className="field">
                <span>Username</span>
                <input
                  className="input"
                  value={auth.username}
                  onChange={(event) =>
                    update({ auth: { ...auth, username: event.target.value } })
                  }
                />
              </label>
              <label className="field">
                <span>Password</span>
                <input
                  className="input"
                  type="password"
                  value={auth.password}
                  onChange={(event) =>
                    update({ auth: { ...auth, password: event.target.value } })
                  }
                />
              </label>
            </div>
          )}
          {auth.mode === "apikey" && (
            <div className="postman-auth-row">
              <label className="field">
                <span>Key</span>
                <input
                  className="input mono"
                  value={auth.key}
                  onChange={(event) =>
                    update({ auth: { ...auth, key: event.target.value } })
                  }
                />
              </label>
              <label className="field">
                <span>Value</span>
                <input
                  className="input mono"
                  value={auth.value}
                  onChange={(event) =>
                    update({ auth: { ...auth, value: event.target.value } })
                  }
                />
              </label>
              <label className="field">
                <span>Add to</span>
                <select
                  className="input"
                  value={auth.in}
                  onChange={(event) =>
                    update({
                      auth: {
                        ...auth,
                        in: event.target.value === "query" ? "query" : "header",
                      },
                    })
                  }
                >
                  <option value="header">Header</option>
                  <option value="query">Query</option>
                </select>
              </label>
            </div>
          )}
          <label className="field">
            <span>Request timeout (s)</span>
            <input
              className="input"
              type="number"
              min={1}
              value={Math.max(1, Math.round(settings.timeoutMs / 1000))}
              onChange={(event) =>
                update({
                  settings: {
                    ...settings,
                    timeoutMs:
                      Math.max(1, Math.round(Number(event.target.value) || 1)) *
                      1000,
                  },
                })
              }
            />
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.verifyTls}
              onChange={(event) =>
                update({
                  settings: {
                    ...settings,
                    verifyTls: event.target.checked,
                  },
                })
              }
            />
            Verify TLS certificates
          </label>
          <div className="postman-variables-section">
            <h3>Variables</h3>
            <KeyValueEditor
              items={value.variables}
              onChange={(variables) => update({ variables })}
              keyPlaceholder="Name"
              valuePlaceholder="Value"
              addLabel="Add variable"
              variableMode
            />
          </div>
          <label className="field">
            <span>Pre-request script</span>
            <textarea
              className="input mono"
              rows={5}
              value={value.preRequestScript}
              onChange={(event) =>
                update({ preRequestScript: event.target.value })
              }
            />
          </label>
          <label className="field">
            <span>Post-response script</span>
            <textarea
              className="input mono"
              rows={5}
              value={value.postResponseScript}
              onChange={(event) =>
                update({ postResponseScript: event.target.value })
              }
            />
          </label>
          {settings.timeoutMs <= 0 && (
            <p className="muted">Timeout must be a positive number.</p>
          )}
        </div>
        <div className="modal-footer">
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!value.name.trim() || settings.timeoutMs <= 0}
            onClick={() =>
              onSave({
                ...value,
                name: value.name.trim(),
                settings: {
                  ...value.settings,
                  timeoutMs:
                    value.settings.timeoutMs || DEFAULT_HTTP_TIMEOUT_MS,
                },
              })
            }
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
