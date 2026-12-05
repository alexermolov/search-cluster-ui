import { useMemo, useState } from "react";
import type {
  KafkaPartitionInfo,
  KafkaConsumerGroupInfo,
} from "../../../../shared/types";

export function KafkaTopicDetailDialog({
  topic,
  partitions,
  consumerGroups,
  loadingPartitions,
  loadingConsumerGroups,
  onClose,
  onRefresh,
}: {
  topic: string;
  partitions: KafkaPartitionInfo[];
  consumerGroups: KafkaConsumerGroupInfo[];
  loadingPartitions: boolean;
  loadingConsumerGroups: boolean;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const [tab, setTab] = useState<"partitions" | "groups">("partitions");

  const topicGroups = useMemo(() => {
    return consumerGroups.filter(
      (g) =>
        g.members.some((member) =>
          member.assignments.some((assignment) => assignment.topic === topic),
        ) ||
        Object.keys(g.offsets[topic] ?? {}).length > 0 ||
        Object.keys(g.lag[topic] ?? {}).length > 0,
    );
  }, [consumerGroups, topic]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal kafka-detail-modal">
        <h2>Topic: {topic}</h2>
        <div className="kafka-detail-tabs">
          <button
            className={`kafka-detail-tab${tab === "partitions" ? " active" : ""}`}
            onClick={() => setTab("partitions")}
          >
            Partitions ({partitions.length})
          </button>
          <button
            className={`kafka-detail-tab${tab === "groups" ? " active" : ""}`}
            onClick={() => setTab("groups")}
          >
            Consumer Groups ({topicGroups.length})
          </button>
        </div>

        {tab === "partitions" && (
          <>
            {loadingPartitions ? (
              <div className="muted">Loading partitions…</div>
            ) : (
              <div style={{ overflow: "auto" }}>
                <table className="kafka-partition-table">
                  <thead>
                    <tr>
                      <th>Partition</th>
                      <th>Leader</th>
                      <th>Replicas</th>
                      <th>ISR</th>
                      <th>Low Offset</th>
                      <th>High Offset</th>
                    </tr>
                  </thead>
                  <tbody>
                    {partitions.map((p) => (
                      <tr key={p.partition}>
                        <td>{p.partition}</td>
                        <td>{p.leader ?? "-"}</td>
                        <td>{p.replicas.join(", ")}</td>
                        <td>{p.isr.join(", ")}</td>
                        <td>{p.lowOffset}</td>
                        <td>{p.highOffset}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {tab === "groups" && (
          <>
            {loadingConsumerGroups ? (
              <div className="muted">Loading consumer groups…</div>
            ) : (
              <div style={{ overflow: "auto" }}>
                {topicGroups.length === 0 && (
                  <div className="kafka-empty-groups">
                    No consumer groups for this topic
                  </div>
                )}
                {topicGroups.map((group) => (
                  <div className="kafka-consumer-group" key={group.groupId}>
                    <div className="kafka-consumer-group-header">
                      <span className="group-id">{group.groupId}</span>
                      <span
                        className={`group-state state-${group.state.toLowerCase()}`}
                      >
                        {group.state}
                      </span>
                    </div>
                    <div className="kafka-consumer-group-body">
                      <div className="group-members">
                        Protocol: {group.protocol || "—"} · Members:{" "}
                        {group.members.length}
                      </div>
                      {(() => {
                        const assignedPartitions = group.members.flatMap((member) =>
                          member.assignments
                            .filter((assignment) => assignment.topic === topic)
                            .flatMap((assignment) => assignment.partitions),
                        );
                        const partitions = Array.from(
                          new Set([
                            ...assignedPartitions.map(String),
                            ...Object.keys(group.offsets[topic] ?? {}),
                            ...Object.keys(group.lag[topic] ?? {}),
                          ]),
                        ).sort((a, b) => Number(a) - Number(b));
                        return (
                          <>
                            {group.offsetError && (
                              <div className="muted">
                                Could not fetch committed offsets: {group.offsetError}
                              </div>
                            )}
                            {group.lagErrors[topic] && (
                              <div className="muted">
                                Could not fetch high watermarks: {group.lagErrors[topic]}
                              </div>
                            )}
                            {!group.offsetError &&
                              assignedPartitions.some(
                                (partition) =>
                                  group.offsets[topic]?.[String(partition)] === undefined,
                              ) && (
                                <div className="muted">
                                  No committed offset for one or more assigned partitions.
                                </div>
                              )}
                            {partitions.length > 0 && (
                              <table className="kafka-lag-table">
                                <thead>
                                  <tr>
                                    <th>Partition</th>
                                    <th>Offset</th>
                                    <th>Lag</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {partitions.map((partition) => {
                                    const offset = group.offsets[topic]?.[partition];
                                    const lag = group.lag[topic]?.[partition];
                                    return (
                                      <tr key={partition}>
                                        <td>{partition}</td>
                                        <td>{offset ?? "—"}</td>
                                        <td
                                          className={
                                            typeof lag === "number" && lag > 1000
                                              ? "lag-high"
                                              : typeof lag === "number" && lag > 100
                                                ? "lag-medium"
                                                : "lag-low"
                                          }
                                        >
                                          {typeof lag === "number"
                                            ? lag.toLocaleString()
                                            : "—"}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        <div className="modal-footer">
          <span className="spacer" />
          <button
            className="btn"
            onClick={onRefresh}
            disabled={loadingPartitions || loadingConsumerGroups}
          >
            {loadingPartitions || loadingConsumerGroups ? "Refreshing…" : "Refresh"}
          </button>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
