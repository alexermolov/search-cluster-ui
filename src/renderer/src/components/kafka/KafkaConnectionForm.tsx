import { useState } from "react";
import type {
  KafkaConnectionInput,
  KafkaAuthConfig,
  KafkaSaslMechanism,
  KafkaTlsConfig,
  StoredKafkaConnection,
} from "../../../../shared/types";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";

const EMPTY_TLS: KafkaTlsConfig = {
  enabled: false,
  rejectUnauthorized: true,
  ca: "",
  cert: "",
  key: "",
  passphrase: "",
};

const NEW_CONNECTION: KafkaConnectionInput = {
  name: "",
  brokers: "localhost:9092",
  auth: null,
  tls: EMPTY_TLS,
  timeoutMs: 10_000,
  consumerGroupPrefix: "",
};

function makeAuth(
  mechanism: KafkaSaslMechanism,
  username: string,
  password: string,
): KafkaAuthConfig {
  return { mechanism, username, password };
}

interface KafkaConnectionFormProps {
  connection: StoredKafkaConnection | null;
  onClose: () => void;
  onSave: (input: KafkaConnectionInput) => Promise<void>;
}

export function KafkaConnectionForm({
  connection,
  onClose,
  onSave,
}: KafkaConnectionFormProps) {
  const [draft, setDraft] = useState<KafkaConnectionInput>(() =>
    connection
      ? {
          id: connection.id,
          name: connection.name,
          brokers: connection.brokers,
          auth: connection.auth ? { ...connection.auth } : null,
          tls: { ...connection.tls },
          timeoutMs: connection.timeoutMs,
          consumerGroupPrefix: connection.consumerGroupPrefix ?? "",
        }
      : { ...NEW_CONNECTION, tls: { ...EMPTY_TLS } },
  );
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patchTls = (value: Partial<KafkaTlsConfig>) =>
    setDraft((current) => ({ ...current, tls: { ...current.tls, ...value } }));

  async function test(): Promise<void> {
    setTesting(true);
    try {
      const result = await api.testKafkaConnection(draft);
      addToast(
        `Connected to ${result.brokers} broker(s) · cluster ${result.clusterId || "unknown"}`,
        "success",
      );
    } catch (reason) {
      addToast(`Failed: ${errorMessage(reason)}`, "error");
    } finally {
      setTesting(false);
    }
  }

  async function submit(): Promise<void> {
    setError(null);
    setSaving(true);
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
      <div className="modal kafka-connection-modal">
        <h2>{connection ? "Edit Kafka connection" : "New Kafka connection"}</h2>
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
              placeholder="Local Kafka"
            />
          </label>
          <label className="field">
            <span>Bootstrap brokers</span>
            <input
              className="input mono"
              value={draft.brokers}
              onChange={(event) =>
                setDraft({ ...draft, brokers: event.target.value })
              }
              placeholder="kafka-1:9092,kafka-2:9092"
            />
          </label>
        </div>

        <div className="field-row">
          <label className="field">
            <span>Authentication</span>
            <select
              className="input"
              value={draft.auth?.mechanism ?? "none"}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  auth:
                    event.target.value === "none"
                      ? null
                      : {
                          ...makeAuth(
                            event.target.value as KafkaSaslMechanism,
                            draft.auth?.username ?? "",
                            draft.auth?.password ?? "",
                          ),
                        },
                })
              }
            >
              <option value="none">None</option>
              <option value="plain">SASL/PLAIN</option>
              <option value="scram-sha-256">SASL/SCRAM-SHA-256</option>
              <option value="scram-sha-512">SASL/SCRAM-SHA-512</option>
            </select>
          </label>
          <label className="field">
            <span>Timeout, ms</span>
            <input
              className="input"
              type="number"
              min={1000}
              step={1000}
              value={draft.timeoutMs}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  timeoutMs: Number(event.target.value) || 10_000,
                })
              }
            />
          </label>
        </div>

        {draft.auth && (
          <div className="field-row">
            <label className="field">
              <span>SASL username</span>
              <input
                className="input"
                value={draft.auth.username}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    auth: { ...draft.auth!, username: event.target.value },
                  })
                }
              />
            </label>
            <label className="field">
              <span>SASL password</span>
              <input
                className="input"
                type="password"
                value={draft.auth.password}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    auth: { ...draft.auth!, password: event.target.value },
                  })
                }
              />
            </label>
          </div>
        )}

        <div className="field-row">
          <label className="field">
            <span>Consumer group prefix</span>
            <input
              className="input mono"
              value={draft.consumerGroupPrefix ?? ""}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  consumerGroupPrefix: event.target.value,
                })
              }
              placeholder="prefix-"
            />
            <small className="field-hint">
              Optional. Reads use temporary consumer groups with this prefix,
              e.g. <code>prefix-…</code>. Set it when the cluster only allows
              consuming through group names matching an ACL, such as{" "}
              <code>prefix*</code>.
            </small>
          </label>
        </div>

        <label className="field checkbox">
          <input
            type="checkbox"
            checked={draft.tls.enabled}
            onChange={(event) => patchTls({ enabled: event.target.checked })}
          />
          Use TLS/SSL encryption
        </label>
        {draft.tls.enabled && (
          <>
            <label className="field checkbox">
              <input
                type="checkbox"
                checked={draft.tls.rejectUnauthorized}
                onChange={(event) =>
                  patchTls({ rejectUnauthorized: event.target.checked })
                }
              />
              Verify server certificate
            </label>
            <div className="field-row">
              <label className="field">
                <span>CA certificate (PEM, optional)</span>
                <textarea
                  className="input kafka-pem"
                  value={draft.tls.ca}
                  onChange={(event) => patchTls({ ca: event.target.value })}
                  placeholder="-----BEGIN CERTIFICATE-----"
                />
              </label>
              <label className="field">
                <span>Client certificate (PEM, optional)</span>
                <textarea
                  className="input kafka-pem"
                  value={draft.tls.cert}
                  onChange={(event) => patchTls({ cert: event.target.value })}
                  placeholder="-----BEGIN CERTIFICATE-----"
                />
              </label>
            </div>
            <div className="field-row">
              <label className="field">
                <span>Client private key (PEM, optional)</span>
                <textarea
                  className="input kafka-pem"
                  value={draft.tls.key}
                  onChange={(event) => patchTls({ key: event.target.value })}
                  placeholder="-----BEGIN PRIVATE KEY-----"
                />
              </label>
              <label className="field">
                <span>Private key passphrase (optional)</span>
                <input
                  className="input"
                  type="password"
                  value={draft.tls.passphrase}
                  onChange={(event) =>
                    patchTls({ passphrase: event.target.value })
                  }
                />
              </label>
            </div>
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
