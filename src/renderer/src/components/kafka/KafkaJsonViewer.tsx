import { useState } from "react";
import { JsonView } from "../JsonView";

export function KafkaJsonViewer({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  }

  return (
    <div className="kafka-json-view">
      <pre>
        <JsonView value={value} collapsible />
      </pre>
      <button
        className="json-copy-btn"
        onClick={() => void copy()}
        title="Copy JSON to clipboard"
      >
        {copied ? "Copied!" : "Copy"}
      </button>
    </div>
  );
}
