import type { KafkaConsumerGroupInfo } from "../../../../shared/types";

type KafkaConsumerDetailsProps = {
  loading: boolean;
  consumerGroup: KafkaConsumerGroupInfo | null;
  consumerGroupsCount: number;
  subscribedTopics: string[];
  onOpenTopic: (topic: string) => void;
};

/** Read-only detail pane for the consumer view: group summary, topics, members. */
export function KafkaConsumerDetails({
  loading,
  consumerGroup,
  consumerGroupsCount,
  subscribedTopics,
  onOpenTopic,
}: KafkaConsumerDetailsProps) {
  return (
    <section className="kafka-consumer-details">
      {loading ? (
        <div className="muted kafka-consumer-placeholder">
          Loading consumers…
        </div>
      ) : !consumerGroup ? (
        <div className="muted kafka-consumer-placeholder">
          {consumerGroupsCount === 0
            ? "No consumer groups found"
            : "Select a consumer group to view its details"}
        </div>
      ) : (
        <>
          <div className="kafka-consumer-detail-header">
            <div>
              <div className="muted kafka-consumer-eyebrow">
                Consumer group
              </div>
              <h2 title={consumerGroup.groupId}>{consumerGroup.groupId}</h2>
            </div>
            <span
              className={`group-state state-${consumerGroup.state.toLowerCase()}`}
            >
              {consumerGroup.state}
            </span>
          </div>
          <div className="kafka-consumer-summary">
            <div>
              <span className="muted">Protocol</span>
              <strong>{consumerGroup.protocol || "—"}</strong>
            </div>
            <div>
              <span className="muted">Members</span>
              <strong>{consumerGroup.members.length}</strong>
            </div>
            <div>
              <span className="muted">Topics</span>
              <strong>{subscribedTopics.length}</strong>
            </div>
          </div>
          <div className="kafka-consumer-detail-section">
            <div className="kafka-section-heading">
              <h3>Subscribed topics</h3>
              <span className="muted">{subscribedTopics.length}</span>
            </div>
            {subscribedTopics.length > 0 ? (
              <div className="kafka-consumer-topic-list">
                {subscribedTopics.map((topic) => (
                  <button
                    className="kafka-subscribed-topic"
                    key={topic}
                    title={`Open ${topic}`}
                    onClick={() => onOpenTopic(topic)}
                  >
                    {topic} <span aria-hidden="true">→</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="muted kafka-consumer-empty">
                No active topic assignments
              </div>
            )}
          </div>
          <div className="kafka-consumer-detail-section">
            <div className="kafka-section-heading">
              <h3>Members</h3>
              <span className="muted">{consumerGroup.members.length}</span>
            </div>
            {consumerGroup.members.length > 0 ? (
              <div className="kafka-consumer-members">
                {consumerGroup.members.map((member) => (
                  <div className="kafka-consumer-member" key={member.memberId}>
                    <div className="kafka-consumer-member-info">
                      <span
                        className="kafka-browser-member-name"
                        title={member.clientId}
                      >
                        {member.clientId || member.memberId}
                      </span>
                      <span
                        className="muted kafka-browser-member-host"
                        title={member.clientHost}
                      >
                        {member.clientHost}
                      </span>
                    </div>
                    <span className="muted">
                      {member.assignments.reduce(
                        (count, assignment) =>
                          count + assignment.partitions.length,
                        0,
                      )}{" "}
                      partitions
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="muted kafka-consumer-empty">No active members</div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
