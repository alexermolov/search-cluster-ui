import { useState } from "react";
import type {
  ThriftProfile,
  AvroProfile,
  ProtobufProfile,
} from "../../../../shared/types";
import type { KafkaMessageProduceInput } from "../../../../shared/ipc";
import { errorMessage } from "../../api";
import {
  type KafkaHeader,
  KafkaHeadersEditor,
  headersToRecord,
} from "./KafkaHeadersEditor";
import { JsonEditor } from "../JsonEditor";
import { KafkaFormatSelect } from "./KafkaFormatSelect";
import {
  formatChangePatch,
  resolveProducePayload,
  validateProduceValue,
} from "./kafkaProduce";

export type KafkaProduceDraft = {
  key: string;
  format: "raw" | "json" | "base64" | "hex" | "thrift" | "avro" | "protobuf";
  value: string;
  thriftProfileId: string;
  avroProfileId: string;
  protobufProfileId: string;
  headers: KafkaHeader[];
};

export const EMPTY_KAFKA_PRODUCE_DRAFT: KafkaProduceDraft = {
  key: "",
  format: "json",
  value: "{\n  \n}",
  thriftProfileId: "",
  avroProfileId: "",
  protobufProfileId: "",
  headers: [],
};

export function KafkaProduceDialog({
  topic,
  draft,
  profiles,
  avroProfiles,
  protobufProfiles,
  onDraftChange,
  onClose,
  onSend,
}: {
  topic: string;
  draft: KafkaProduceDraft;
  profiles: ThriftProfile[];
  avroProfiles: AvroProfile[];
  protobufProfiles: ProtobufProfile[];
  onDraftChange: (patch: Partial<KafkaProduceDraft>) => void;
  onClose: () => void;
  onSend: (input: KafkaMessageProduceInput) => Promise<void>;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    const valueError = validateProduceValue(draft);
    if (valueError) {
      setError(valueError);
      return;
    }
    const resolved = resolveProducePayload(draft, {
      profiles,
      avroProfiles,
      protobufProfiles,
    });
    if (resolved.error) {
      setError(resolved.error);
      return;
    }
    setSending(true);
    setError(null);
    try {
      await onSend({
        topic,
        key: draft.key || null,
        value: draft.value,
        format: draft.format,
        thrift: resolved.payload.thrift,
        avro: resolved.payload.avro,
        protobuf: resolved.payload.protobuf,
        headers: headersToRecord(draft.headers),
      });
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal kafka-action-modal kafka-produce-modal">
        <h2>Send event to {topic}</h2>
        <div className="field-row">
          <label className="field">
            <span>Key (optional)</span>
            <input
              className="input mono"
              value={draft.key}
              onChange={(event) => onDraftChange({ key: event.target.value })}
            />
          </label>
          <label className="field">
            <span>Format</span>
            <KafkaFormatSelect
              value={draft.format}
              onChange={(format) =>
                onDraftChange(formatChangePatch(draft.format, format))
              }
            />
          </label>
        </div>

        {draft.format === "raw" && (
          <label className="field">
            <span>Raw value</span>
            <div className="kafka-produce-editor">
              <textarea
                className="input mono"
                value={draft.value}
                onChange={(event) =>
                  onDraftChange({ value: event.target.value })
                }
                placeholder="Free-form text"
              />
            </div>
          </label>
        )}

        {draft.format === "base64" && (
          <label className="field">
            <span>Base64 value</span>
            <div className="kafka-produce-editor">
              <textarea
                className="input mono"
                value={draft.value}
                onChange={(event) =>
                  onDraftChange({ value: event.target.value })
                }
                placeholder="aGVsbG8="
              />
            </div>
          </label>
        )}

        {draft.format === "hex" && (
          <label className="field">
            <span>Hex value</span>
            <div className="kafka-produce-editor">
              <textarea
                className="input mono"
                value={draft.value}
                onChange={(event) =>
                  onDraftChange({ value: event.target.value })
                }
                placeholder="68 65 6c 6c 6f"
              />
            </div>
          </label>
        )}

        {draft.format === "json" && (
          <div className="field">
            <span>JSON value</span>
            <div className="kafka-produce-editor">
              <JsonEditor
                value={draft.value}
                onChange={(value) => onDraftChange({ value })}
                onRun={() => void submit()}
                placeholder="Enter a JSON value"
                minHeight="120px"
              />
            </div>
          </div>
        )}

        {draft.format === "thrift" && (
          <>
            <label className="field">
              <span>Thrift profile</span>
              <select
                className="input"
                value={draft.thriftProfileId}
                onChange={(event) =>
                  onDraftChange({ thriftProfileId: event.target.value })
                }
              >
                <option value="">— Select profile —</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {profiles.length === 0 && (
                <span className="muted">
                  Create a profile in the decode toolbar first
                </span>
              )}
              {draft.thriftProfileId &&
                (() => {
                  const p = profiles.find(
                    (x) => x.id === draft.thriftProfileId,
                  );
                  if (!p) return null;
                  return (
                    <span className="muted">
                      {p.structName} ·{" "}
                      {p.protocol === "compact"
                        ? "TCompactProtocol"
                        : "TBinaryProtocol"}
                    </span>
                  );
                })()}
            </label>
            <div className="field">
              <span>JSON payload (will be serialized to Thrift binary)</span>
              <div className="kafka-produce-editor">
                <JsonEditor
                  value={draft.value}
                  onChange={(value) => onDraftChange({ value })}
                  onRun={() => void submit()}
                  placeholder="Enter JSON matching the Thrift struct"
                  minHeight="120px"
                />
              </div>
            </div>
          </>
        )}

        {draft.format === "avro" && (
          <>
            <label className="field">
              <span>Avro profile</span>
              <select
                className="input"
                value={draft.avroProfileId}
                onChange={(event) =>
                  onDraftChange({ avroProfileId: event.target.value })
                }
              >
                <option value="">— Select profile —</option>
                {avroProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {avroProfiles.length === 0 && (
                <span className="muted">
                  Create a profile in the decode toolbar first
                </span>
              )}
            </label>
            <div className="field">
              <span>JSON payload (will be serialized to Avro binary)</span>
              <div className="kafka-produce-editor">
                <JsonEditor
                  value={draft.value}
                  onChange={(value) => onDraftChange({ value })}
                  onRun={() => void submit()}
                  placeholder="Enter JSON matching the Avro schema"
                  minHeight="120px"
                />
              </div>
            </div>
          </>
        )}

        {draft.format === "protobuf" && (
          <>
            <label className="field">
              <span>Protobuf profile</span>
              <select
                className="input"
                value={draft.protobufProfileId}
                onChange={(event) =>
                  onDraftChange({ protobufProfileId: event.target.value })
                }
              >
                <option value="">— Select profile —</option>
                {protobufProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {protobufProfiles.length === 0 && (
                <span className="muted">
                  Create a profile in the decode toolbar first
                </span>
              )}
            </label>
            <div className="field">
              <span>JSON payload (will be serialized to Protobuf binary)</span>
              <div className="kafka-produce-editor">
                <JsonEditor
                  value={draft.value}
                  onChange={(value) => onDraftChange({ value })}
                  onRun={() => void submit()}
                  placeholder="Enter JSON matching the Protobuf message"
                  minHeight="120px"
                />
              </div>
            </div>
          </>
        )}

        {error && <div className="banner banner-error">{error}</div>}

        <div className="field">
          <KafkaHeadersEditor
            headers={draft.headers}
            onChange={(headers) => onDraftChange({ headers })}
          />
        </div>

        <div className="modal-footer">
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void submit()}
            disabled={sending}
          >
            {sending ? "Sending…" : "Send event"}
          </button>
        </div>
      </div>
    </div>
  );
}
