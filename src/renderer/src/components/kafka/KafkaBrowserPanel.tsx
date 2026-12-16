import type {
  KafkaConsumerGroupInfo,
  KafkaTopicInfo,
} from "../../../../shared/types";
import { BookmarkStar } from "../BookmarkStar";

export type KafkaViewMode = "topics" | "consumers";

type KafkaBrowserPanelProps = {
  viewMode: KafkaViewMode;
  onSetViewMode: (mode: KafkaViewMode) => void;
  topics: KafkaTopicInfo[];
  visibleTopics: KafkaTopicInfo[];
  loadingTopics: boolean;
  selectedTopic: string;
  onLoadMessages: (topic: string) => void;
  onOpenTopicDetail: (topic: string) => void;
  onDeleteTopic: (topic: string) => void;
  isTopicBookmarked: (topic: string) => boolean;
  onToggleTopicBookmark: (topic: string) => void;
  topicFilter: string;
  onTopicFilterChange: (value: string) => void;
  consumerFilter: string;
  onConsumerFilterChange: (value: string) => void;
  consumerGroups: KafkaConsumerGroupInfo[];
  visibleConsumerGroups: KafkaConsumerGroupInfo[];
  loadingConsumers: boolean;
  selectedConsumerGroupId: string;
  onSelectConsumerGroup: (groupId: string) => void;
  onCreateTopic: () => void;
};

/** Topics / consumer-groups list with mode tabs and filter input. */
export function KafkaBrowserPanel({
  viewMode,
  onSetViewMode,
  topics,
  visibleTopics,
  loadingTopics,
  selectedTopic,
  onLoadMessages,
  onOpenTopicDetail,
  onDeleteTopic,
  isTopicBookmarked,
  onToggleTopicBookmark,
  topicFilter,
  onTopicFilterChange,
  consumerFilter,
  onConsumerFilterChange,
  consumerGroups,
  visibleConsumerGroups,
  loadingConsumers,
  selectedConsumerGroupId,
  onSelectConsumerGroup,
  onCreateTopic,
}: KafkaBrowserPanelProps) {
  return (
    <section className="kafka-topics">
      <div className="kafka-section-heading">
        <h2>{viewMode === "topics" ? "Topics" : "Consumers"}</h2>
        <div className="kafka-topic-actions">
          <span className="muted">
            {viewMode === "topics"
              ? topics.length
              : `${consumerGroups.reduce((count, group) => count + group.members.length, 0)} consumers · ${consumerGroups.length} groups`}
          </span>
          {viewMode === "topics" && (
            <button className="btn" onClick={onCreateTopic}>
              + Create
            </button>
          )}
        </div>
      </div>
      <div
        className="kafka-detail-tabs kafka-browser-tabs"
        role="tablist"
        aria-label="Kafka browser mode"
      >
        <button
          className={`kafka-detail-tab${viewMode === "topics" ? " active" : ""}`}
          role="tab"
          aria-selected={viewMode === "topics"}
          onClick={() => onSetViewMode("topics")}
        >
          Topics
        </button>
        <button
          className={`kafka-detail-tab${viewMode === "consumers" ? " active" : ""}`}
          role="tab"
          aria-selected={viewMode === "consumers"}
          onClick={() => onSetViewMode("consumers")}
        >
          Consumers
        </button>
      </div>
      <input
        className="input"
        aria-label={
          viewMode === "topics" ? "Filter topics" : "Search consumer groups"
        }
        placeholder={
          viewMode === "topics"
            ? "Filter topics…"
            : "Search groups, clients, topics…"
        }
        value={viewMode === "topics" ? topicFilter : consumerFilter}
        onChange={(event) =>
          viewMode === "topics"
            ? onTopicFilterChange(event.target.value)
            : onConsumerFilterChange(event.target.value)
        }
      />
      {viewMode === "topics" ? (
        <div className="kafka-topic-list">
          {visibleTopics.map((topic) => (
            <div
              key={topic.name}
              className={`kafka-topic-row${selectedTopic === topic.name ? " active" : ""}`}
            >
              <BookmarkStar
                active={isTopicBookmarked(topic.name)}
                onToggle={() => onToggleTopicBookmark(topic.name)}
                label={topic.name}
              />
              <span
                className="topic-name"
                onClick={() => onLoadMessages(topic.name)}
                title="Load messages"
              >
                {topic.name}
              </span>
              <span className="topic-meta muted">{topic.partitions}p</span>
              <span className="topic-actions">
                <button
                  title="Topic details"
                  onClick={() => onOpenTopicDetail(topic.name)}
                >
                  ℹ
                </button>
                <button
                  title="Delete topic"
                  onClick={() => onDeleteTopic(topic.name)}
                >
                  ✕
                </button>
              </span>
            </div>
          ))}
          {!loadingTopics && topics.length === 0 && (
            <div className="muted kafka-empty-topics">No topics found</div>
          )}
        </div>
      ) : (
        <div className="kafka-topic-list kafka-consumer-list">
          {visibleConsumerGroups.map((group) => (
            <button
              className={`kafka-consumer-row${selectedConsumerGroupId === group.groupId ? " active" : ""}`}
              key={group.groupId}
              onClick={() => onSelectConsumerGroup(group.groupId)}
              title={group.groupId}
            >
              <span className="kafka-consumer-row-name">{group.groupId}</span>
              <span className="kafka-consumer-row-meta">
                <span
                  className={`group-state state-${group.state.toLowerCase()}`}
                >
                  {group.state}
                </span>
                <span className="muted">{group.members.length} members</span>
              </span>
            </button>
          ))}
          {!loadingConsumers && consumerGroups.length === 0 && (
            <div className="muted kafka-empty-topics">
              No consumer groups found
            </div>
          )}
          {!loadingConsumers &&
            consumerGroups.length > 0 &&
            visibleConsumerGroups.length === 0 && (
              <div className="muted kafka-empty-topics">
                No consumers match this search
              </div>
            )}
          {loadingConsumers && (
            <div className="muted kafka-empty-topics">Loading consumers…</div>
          )}
        </div>
      )}
    </section>
  );
}
