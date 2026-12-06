import { useEffect, useState } from "react";
import type {
  RedisConnectionInput,
  StoredRedisConnection,
} from "../../../../shared/types";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import { EMPTY_TLS, NEW_CONNECTION } from "./constants";

interface ConnectionFormProps {
  connection: StoredRedisConnection | null;
  onClose: () => void;
  onSave: (input: RedisConnectionInput) => Promise<void>;
}

export function RedisConnectionForm({
  connection,
  onClose,
  onSave,
}: ConnectionFormProps) {
  const [draft, setDraft] = useState<RedisConnectionInput>(() =>
    connection
      ? {
          ...connection,
          separator: connection.separator ?? ":",
          tls: { ...connection.tls },
        }
      : { ...NEW_CONNECTION, tls: { ...EMPTY_TLS } },
  );
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function test(): Promise<void> {
    setTesting(true);
    try {
      const info = await api.testRedisConnection(draft);
      addToast(
        `Connected · Redis ${info.version} · ${info.mode}${info.role ? ` · ${info.role}` : ""}`,
        "success",
      );
    } catch (reason) {
      addToast(`Failed: ${errorMessage(reason)}`, "error");
    } finally {
      setTesting(false);
    }
  }

  async function submit(): Promise<void> {
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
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
      <div className="modal redis-connection-modal">
        <h2>{connection ? "Edit Redis connection" : "New Redis connection"}</h2>
        <div className="field-row">
          <label className="field">
            <span>Name</span>
            <input
              className="input"
              autoFocus
              value={draft.name}
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
              placeholder="Local Redis"
            />
          </label>
          <label className="field">
            <span>Topology</span>
            <select
              className="input"
              value={draft.topology}
              onChange={(event) => {
                const topology = event.target.value;
                if (
                  topology === "standalone" ||
                  topology === "cluster" ||
                  topology === "sentinel"
                )
                  setDraft({ ...draft, topology });
              }}
            >
              <option value="standalone">Standalone</option>
              <option value="cluster">Redis Cluster</option>
              <option value="sentinel">Sentinel</option>
            </select>
          </label>
        </div>

        {draft.topology === "standalone" ? (
          <div className="field-row">
            <label className="field">
              <span>Host</span>
              <input
                className="input mono"
                value={draft.host}
                onChange={(event) =>
                  setDraft({ ...draft, host: event.target.value })
                }
                placeholder="localhost"
              />
            </label>
            <label className="field">
              <span>Port</span>
              <input
                className="input"
                type="number"
                min={1}
                max={65535}
                value={draft.port}
                onChange={(event) =>
                  setDraft({ ...draft, port: Number(event.target.value) })
                }
              />
            </label>
            <label className="field">
              <span>Database</span>
              <input
                className="input"
                type="number"
                min={0}
                value={draft.db}
                onChange={(event) =>
                  setDraft({ ...draft, db: Number(event.target.value) })
                }
              />
            </label>
          </div>
        ) : (
          <>
            <label className="field">
              <span>
                {draft.topology === "cluster"
                  ? "Cluster nodes"
                  : "Sentinel nodes"}{" "}
                (host:port, comma-separated)
              </span>
              <input
                className="input mono"
                value={draft.nodes}
                onChange={(event) =>
                  setDraft({ ...draft, nodes: event.target.value })
                }
                placeholder="redis-1:6379,redis-2:6379"
              />
            </label>
            {draft.topology === "sentinel" && (
              <div className="field-row">
                <label className="field">
                  <span>Master name</span>
                  <input
                    className="input mono"
                    value={draft.masterName}
                    onChange={(event) =>
                      setDraft({ ...draft, masterName: event.target.value })
                    }
                    placeholder="mymaster"
                  />
                </label>
                <label className="field">
                  <span>Database</span>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    value={draft.db}
                    onChange={(event) =>
                      setDraft({ ...draft, db: Number(event.target.value) })
                    }
                  />
                </label>
              </div>
            )}
          </>
        )}

        <div className="field-row">
          <label className="field">
            <span>ACL username (optional)</span>
            <input
              className="input"
              value={draft.username}
              onChange={(event) =>
                setDraft({ ...draft, username: event.target.value })
              }
            />
          </label>
          <label className="field">
            <span>Password (optional)</span>
            <input
              className="input"
              type="password"
              value={draft.password}
              onChange={(event) =>
                setDraft({ ...draft, password: event.target.value })
              }
            />
          </label>
        </div>
        {draft.topology === "sentinel" && (
          <div className="field-row">
            <label className="field">
              <span>Sentinel username (optional)</span>
              <input
                className="input"
                value={draft.sentinelUsername}
                onChange={(event) =>
                  setDraft({ ...draft, sentinelUsername: event.target.value })
                }
              />
            </label>
            <label className="field">
              <span>Sentinel password (optional)</span>
              <input
                className="input"
                type="password"
                value={draft.sentinelPassword}
                onChange={(event) =>
                  setDraft({ ...draft, sentinelPassword: event.target.value })
                }
              />
            </label>
          </div>
        )}
        <div className="field-row">
          <label className="field">
            <span>Timeout, ms</span>
            <input
              className="input"
              type="number"
              min={1000}
              step={1000}
              value={draft.timeoutMs}
              onChange={(event) =>
                setDraft({ ...draft, timeoutMs: Number(event.target.value) })
              }
            />
          </label>
          <label className="field">
            <span>Key separator</span>
            <input
              className="input mono"
              maxLength={1}
              value={draft.separator}
              onChange={(event) =>
                setDraft({ ...draft, separator: event.target.value })
              }
              placeholder=":"
              title="Character used to group keys into folders. Leave empty to disable grouping."
            />
          </label>
        </div>
        <div className="field-row">
          <div className="field redis-tls-toggle">
            <span>TLS / SSL</span>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={draft.tls.enabled}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    tls: { ...draft.tls, enabled: event.target.checked },
                  })
                }
              />
              Encrypt connection
            </label>
          </div>
        </div>
        {draft.tls.enabled && (
          <>
            <label className="field checkbox">
              <input
                type="checkbox"
                checked={draft.tls.rejectUnauthorized}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    tls: {
                      ...draft.tls,
                      rejectUnauthorized: event.target.checked,
                    },
                  })
                }
              />
              Verify server certificate
            </label>
            <div className="field-row">
              <label className="field">
                <span>CA certificate (PEM, optional)</span>
                <textarea
                  className="input redis-pem"
                  value={draft.tls.ca}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      tls: { ...draft.tls, ca: event.target.value },
                    })
                  }
                />
              </label>
              <label className="field">
                <span>Client certificate and private key (optional)</span>
                <textarea
                  className="input redis-pem"
                  value={draft.tls.cert}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      tls: { ...draft.tls, cert: event.target.value },
                    })
                  }
                  placeholder="Add a client certificate and private key in the connection profile."
                />
              </label>
            </div>
            <label className="field">
              <span>Client private key (PEM, optional)</span>
              <textarea
                className="input redis-pem"
                value={draft.tls.key}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    tls: { ...draft.tls, key: event.target.value },
                  })
                }
              />
            </label>
          </>
        )}

        {error && <div className="banner banner-error">{error}</div>}
        <div className="modal-footer">
          <button
            className="btn"
            onClick={() => void test()}
            disabled={testing}
          >
            {testing ? "Testing…" : "Test"}
          </button>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void submit()}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
