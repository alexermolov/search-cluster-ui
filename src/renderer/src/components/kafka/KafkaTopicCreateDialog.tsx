import { useState } from "react";
import type { KafkaTopicCreateInput } from "../../../../shared/ipc";
import { errorMessage } from "../../api";

export function KafkaTopicCreateDialog({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (input: KafkaTopicCreateInput) => Promise<boolean>;
}) {
  const [topic, setTopic] = useState("");
  const [numPartitions, setNumPartitions] = useState(1);
  const [replicationFactor, setReplicationFactor] = useState(1);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    if (!topic.trim()) {
      setError("A topic name is required");
      return;
    }
    if (!Number.isInteger(numPartitions) || numPartitions < 1) {
      setError("Partition count must be a positive integer");
      return;
    }
    if (!Number.isInteger(replicationFactor) || replicationFactor < 1) {
      setError("Replication factor must be a positive integer");
      return;
    }

    setCreating(true);
    setError(null);
    try {
      const created = await onCreate({
        topic: topic.trim(),
        numPartitions,
        replicationFactor,
      });
      if (created) onClose();
      else setError(`Topic "${topic.trim()}" already exists`);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setCreating(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal kafka-action-modal">
        <h2>Create Kafka topic</h2>
        <label className="field">
          <span>Topic name</span>
          <input
            className="input mono"
            autoFocus
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
          />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Partitions</span>
            <input
              className="input"
              type="number"
              min={1}
              step={1}
              value={numPartitions}
              onChange={(event) => setNumPartitions(Number(event.target.value))}
            />
          </label>
          <label className="field">
            <span>Replication factor</span>
            <input
              className="input"
              type="number"
              min={1}
              step={1}
              value={replicationFactor}
              onChange={(event) =>
                setReplicationFactor(Number(event.target.value))
              }
            />
          </label>
        </div>
        {error && <div className="banner banner-error">{error}</div>}
        <div className="modal-footer">
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void submit()}
            disabled={creating}
          >
            {creating ? "Creating…" : "Create topic"}
          </button>
        </div>
      </div>
    </div>
  );
}
