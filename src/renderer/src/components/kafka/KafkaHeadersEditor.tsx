import { useCallback } from "react";

export interface KafkaHeader {
  key: string;
  value: string;
}

interface Props {
  headers: KafkaHeader[];
  onChange: (headers: KafkaHeader[]) => void;
}

export function KafkaHeadersEditor({ headers, onChange }: Props) {
  const updateHeader = useCallback(
    (index: number, patch: Partial<KafkaHeader>) => {
      const next = headers.map((h, i) => (i === index ? { ...h, ...patch } : h));
      onChange(next);
    },
    [headers, onChange],
  );

  const removeHeader = useCallback(
    (index: number) => {
      const next = headers.filter((_, i) => i !== index);
      onChange(next);
    },
    [headers, onChange],
  );

  const addHeader = useCallback(() => {
    onChange([...headers, { key: "", value: "" }]);
  }, [headers, onChange]);

  const hasHeaders = headers.length > 0;

  return (
    <div className="kafka-headers-editor">
      <div className="kafka-headers-header">
        <span>Headers (optional)</span>
        <button
          className="btn btn-sm"
          onClick={addHeader}
          title="Add header"
          type="button"
        >
          + Add
        </button>
      </div>
      {hasHeaders && (
        <div className="kafka-headers-list">
          {headers.map((header, index) => (
            <div key={index} className="kafka-headers-row">
              <input
                className="input mono"
                placeholder="Use ${i}, ${uuid}, ${randString(8)}, etc."
                value={header.key}
                onChange={(e) =>
                  updateHeader(index, { key: e.target.value })
                }
              />
              <input
                className="input mono"
                placeholder="Use ${i}, ${uuid}, ${randString(8)}, etc."
                value={header.value}
                onChange={(e) =>
                  updateHeader(index, { value: e.target.value })
                }
              />
              <button
                className="btn btn-sm btn-danger"
                onClick={() => removeHeader(index)}
                title="Remove header"
                type="button"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function headersToRecord(
  headers: KafkaHeader[],
): Record<string, string> | undefined {
  const record: Record<string, string> = {};
  for (const { key, value } of headers) {
    const k = key.trim();
    if (!k) continue;
    record[k] = value;
  }
  return Object.keys(record).length > 0 ? record : undefined;
}

export function recordToHeaders(
  record: Record<string, string> | undefined,
): KafkaHeader[] {
  if (!record) return [];
  return Object.entries(record).map(([key, value]) => ({ key, value }));
}
