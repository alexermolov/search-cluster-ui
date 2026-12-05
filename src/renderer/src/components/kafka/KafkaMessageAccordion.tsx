import { useEffect, useRef, useState } from "react";
import type { KafkaMessage } from "../../../../shared/types";
import { api, errorMessage } from "../../api";
import { KafkaJsonViewer } from "./KafkaJsonViewer";

type DisplayMode = "text" | "base64" | "hex";

export type DecodeFormat = "thrift" | "avro" | "protobuf";

export type DecodeConfig =
  | {
      format: "thrift";
      idl: string;
      structName: string;
      protocol: "binary" | "compact";
    }
  | { format: "avro"; schema: string }
  | { format: "protobuf"; proto: string; messageName: string };

const DECODE_FORMAT_LABELS: Record<DecodeFormat, string> = {
  thrift: "Thrift",
  avro: "Avro",
  protobuf: "Protobuf",
};

function formatHexWithSpaces(hex: string): string {
  return hex.replace(/(.{2})/g, "$1 ").trim();
}

function getDisplayValue(
  message: KafkaMessage,
  mode: DisplayMode,
): string | null {
  if (message.value === null) return null;
  if (mode === "text") return message.value;
  if (mode === "base64") return message.valueBase64;
  if (mode === "hex")
    return message.valueHex ? formatHexWithSpaces(message.valueHex) : null;
  return message.value;
}

export function KafkaMessageAccordion({
  message,
  decoder,
  loadingProfile,
}: {
  message: KafkaMessage;
  decoder: DecodeConfig | null;
  loadingProfile: boolean;
}) {
  const [decodedJson, setDecodedJson] = useState<string | null>(null);
  const [decoding, setDecoding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [displayMode, setDisplayMode] = useState<DisplayMode>("text");
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    setDecodedJson(null);
    setError(null);
  }, [decoder]);

  async function toggleDecode(): Promise<void> {
    if (decodedJson !== null) {
      setDecodedJson(null);
      setError(null);
      return;
    }
    if (message.valueBase64 === null || !decoder) return;
    setDecoding(true);
    setError(null);
    try {
      let value: unknown;
      if (decoder.format === "thrift") {
        value = await api.decodeKafkaThrift(
          message.valueBase64,
          decoder.idl,
          decoder.structName,
          decoder.protocol,
        );
      } else if (decoder.format === "avro") {
        value = await api.decodeKafkaAvro(message.valueBase64, decoder.schema);
      } else {
        value = await api.decodeKafkaProtobuf(
          message.valueBase64,
          decoder.proto,
          decoder.messageName,
        );
      }
      setDecodedJson(JSON.stringify(value, null, 2) ?? "null");
      if (detailsRef.current) detailsRef.current.open = true;
    } catch (reason) {
      setError(errorMessage(reason));
      if (detailsRef.current) detailsRef.current.open = true;
    } finally {
      setDecoding(false);
    }
  }

  const displayValue = getDisplayValue(message, displayMode);

  return (
    <details className="kafka-message" ref={detailsRef}>
      <summary className="kafka-message-meta">
        <span>Partition {message.partition}</span>
        <span>Offset {message.offset}</span>
        <span>
          {message.timestamp
            ? new Date(Number(message.timestamp)).toLocaleString()
            : "No timestamp"}
        </span>
        {message.key !== null && <span>Key: {message.key}</span>}
        <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
          <select
            className="input input-sm"
            value={displayMode}
            onChange={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDisplayMode(e.target.value as DisplayMode);
            }}
            style={{ padding: "2px 6px", fontSize: "12px", width: "80px" }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <option value="text">Text</option>
            <option value="base64">Base64</option>
            <option value="hex">Hex</option>
          </select>
          <button
            className="btn kafka-decode-toggle"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void toggleDecode();
            }}
            disabled={
              message.valueBase64 === null ||
              !decoder ||
              loadingProfile ||
              decoding
            }
          >
            {decoding
              ? "Decoding…"
              : decodedJson !== null
                ? "Close decode"
                : decoder
                  ? `Decode ${DECODE_FORMAT_LABELS[decoder.format]}`
                  : "Decode"}
          </button>
        </div>
      </summary>
      {decodedJson !== null && (
        <div className="kafka-thrift-decoded">
          {error ? (
            <div className="banner banner-error">{error}</div>
          ) : (
            <KafkaJsonViewer value={decodedJson} />
          )}
        </div>
      )}
      <div className="kafka-message-body">
        {displayValue === null ? (
          <pre>(null value)</pre>
        ) : displayMode === "text" ? (
          <KafkaJsonViewer value={displayValue} />
        ) : (
          <pre
            className="mono"
            style={{
              whiteSpace: "pre-wrap",
              wordBreak: "break-all",
              background: "var(--bg-elevated)",
              borderRadius: "3px",
              padding: "6px 8px",
            }}
          >
            {displayValue}
          </pre>
        )}
        {Object.keys(message.headers).length > 0 && (
          <details>
            <summary>Headers ({Object.keys(message.headers).length})</summary>
            <KafkaJsonViewer value={JSON.stringify(message.headers, null, 2)} />
          </details>
        )}
      </div>
    </details>
  );
}
