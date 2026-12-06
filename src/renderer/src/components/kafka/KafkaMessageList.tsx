import type { KafkaMessage } from "../../../../shared/types";
import {
  KafkaMessageAccordion,
  type DecodeConfig,
  type DecodeFormat,
} from "./KafkaMessageAccordion";

type KafkaMessageListProps = {
  selectedTopic: string;
  liveTail: boolean;
  loadingMessages: boolean;
  searchResults: KafkaMessage[] | null;
  searchCancelled: boolean;
  searchScanned: number;
  searching: boolean;
  totalMessages: number;
  visibleMessages: KafkaMessage[];
  messages: KafkaMessage[];
  decoder: DecodeConfig | null;
  decodeFormat: DecodeFormat;
  loadingProfileStructs: boolean;
};

/** Message list with its heading, search status and empty states. */
export function KafkaMessageList({
  selectedTopic,
  liveTail,
  loadingMessages,
  searchResults,
  searchCancelled,
  searchScanned,
  searching,
  totalMessages,
  visibleMessages,
  messages,
  decoder,
  decodeFormat,
  loadingProfileStructs,
}: KafkaMessageListProps) {
  return (
    <>
      <div className="kafka-section-heading">
        <h2>{selectedTopic || "Select a topic"}</h2>
        <span className="muted">
          {liveTail && selectedTopic
            ? "Live · "
            : loadingMessages
              ? "Loading messages…"
              : searchResults === null
                ? `${visibleMessages.length} shown · ${totalMessages.toLocaleString()} available`
                : `${visibleMessages.length} search results`}
        </span>
      </div>
      {searchResults !== null && (
        <div className="muted kafka-search-status">
          {searching
            ? "Searching full topic history"
            : searchCancelled
              ? "Search cancelled"
              : "Search complete"}
          {" · "}
          {searchScanned.toLocaleString()} messages scanned
          {" · "}
          {searchResults.length} shown
        </div>
      )}
      <div className="kafka-message-list">
        {visibleMessages.map((message) => (
          <KafkaMessageAccordion
            key={`${message.topic}-${message.partition}-${message.offset}`}
            message={message}
            decoder={decoder}
            loadingProfile={decodeFormat === "thrift" && loadingProfileStructs}
          />
        ))}
        {selectedTopic &&
          !loadingMessages &&
          searchResults === null &&
          messages.length === 0 && (
            <div className="muted kafka-empty-messages">
              No messages found at this position
            </div>
          )}
        {searchResults !== null &&
          !searching &&
          visibleMessages.length === 0 && (
            <div className="muted kafka-empty-messages">
              No messages match this search
            </div>
          )}
        {searchResults === null &&
          messages.length > 0 &&
          visibleMessages.length === 0 && (
            <div className="muted kafka-empty-messages">
              No messages match this search
            </div>
          )}
      </div>
    </>
  );
}
