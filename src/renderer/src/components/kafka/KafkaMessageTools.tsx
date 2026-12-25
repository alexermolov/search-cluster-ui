import { useState } from "react";
import type {
  AvroProfile,
  ProtobufProfile,
  ThriftProfile,
} from "../../../../shared/types";
import type { KafkaSearchMode } from "../../../../shared/ipc";
import type { DecodeFormat } from "./KafkaMessageAccordion";

export type KafkaFetchMode = "beginning" | "end" | "offset";

type ThriftDecode = {
  profiles: ThriftProfile[];
  selectedProfileId: string;
  onSelectProfile: (id: string) => void;
  structs: string[];
  selectedStructName: string;
  onSelectStruct: (name: string) => void;
  loadingStructs: boolean;
};

type AvroDecode = {
  profiles: AvroProfile[];
  selectedProfileId: string;
  onSelectProfile: (id: string) => void;
};

type ProtobufDecode = {
  profiles: ProtobufProfile[];
  selectedProfileId: string;
  onSelectProfile: (id: string) => void;
};

export type KafkaFetchControls = {
  mode: KafkaFetchMode;
  onModeChange: (mode: KafkaFetchMode) => void;
  partition: number;
  onPartitionChange: (partition: number) => void;
  partitionCount: number;
  offset: string;
  onOffsetChange: (offset: string) => void;
  limit: number;
  onLimitChange: (limit: number) => void;
  onLoad: () => void;
  liveTail: boolean;
  onLiveTailChange: (liveTail: boolean) => void;
  /** Zero-based index of the current page within the current topic view. */
  pageIndex: number;
  hasPrevPage: boolean;
  hasNextPage: boolean;
  onPrevPage: () => void;
  onNextPage: () => void;
  /** Pagination is unavailable, e.g. while live tailing or showing search hits. */
  paginationDisabled: boolean;
};

export type KafkaSearchControls = {
  mode: KafkaSearchMode;
  onModeChange: (mode: KafkaSearchMode) => void;
  value: string;
  onValueChange: (value: string) => void;
  /** Inclusive start instant (datetime-local value, local time); empty means no lower bound. */
  startDate: string;
  onStartDateChange: (value: string) => void;
  /** Inclusive end instant (datetime-local value, local time); empty means no upper bound. */
  endDate: string;
  onEndDateChange: (value: string) => void;
  dateError: string | null;
  onOpenCelEditor: () => void;
  onSearch: () => void;
  onCancel: () => void;
  searching: boolean;
  celError: string | null;
};

export type KafkaTopicActions = {
  onOpenDetail: () => void;
  onProduce: () => void;
  onBatchProduce: () => void;
};

export type KafkaDecodeControls = {
  format: DecodeFormat;
  onFormatChange: (format: DecodeFormat) => void;
  onOpenSettings: () => void;
  thrift: Pick<
    ThriftDecode,
    "profiles" | "selectedProfileId" | "onSelectProfile"
  >;
  avro: AvroDecode;
  protobuf: ProtobufDecode;
};

type KafkaMessageToolsProps = {
  selectedTopic: string;
  loadingMessages: boolean;
  fetch: KafkaFetchControls;
  search: KafkaSearchControls;
  topicActions: KafkaTopicActions;
  decode: KafkaDecodeControls;
};

/** Toolbar above the message list: loading, filtering, topic actions, decoding. */
export function KafkaMessageTools({
  selectedTopic,
  loadingMessages,
  fetch,
  search,
  topicActions,
  decode,
}: KafkaMessageToolsProps) {
  const { thrift, avro, protobuf } = decode;
  const [dateRangeOpen, setDateRangeOpen] = useState(false);
  const dateRangeActive = Boolean(search.startDate || search.endDate);
  return (
    <div className="kafka-message-tools">
      <div className="kafka-tool-group kafka-tool-group--load">
        <div className="kafka-tool-label">Load messages</div>
        <div className="kafka-tool-controls">
          <select
            className="input kafka-mode"
            aria-label="Message loading position"
            value={fetch.mode}
            onChange={(event) => {
              const mode = event.target.value;
              if (mode === "beginning" || mode === "end" || mode === "offset") {
                fetch.onModeChange(mode);
              }
            }}
            disabled={!selectedTopic || loadingMessages}
          >
            <option value="end">From end</option>
            <option value="beginning">From beginning</option>
            <option value="offset">From offset…</option>
          </select>
          {fetch.mode === "offset" && (
            <>
              <select
                className="input kafka-partition"
                aria-label="Partition for offset"
                value={fetch.partition}
                onChange={(event) =>
                  fetch.onPartitionChange(Number(event.target.value))
                }
                disabled={!selectedTopic || loadingMessages}
              >
                {Array.from(
                  { length: fetch.partitionCount },
                  (_, partition) => (
                    <option key={partition} value={partition}>
                      Partition {partition}
                    </option>
                  ),
                )}
              </select>
              <input
                className="input kafka-offset"
                aria-label="Start offset"
                inputMode="numeric"
                placeholder="Offset"
                value={fetch.offset}
                onChange={(event) => fetch.onOffsetChange(event.target.value)}
                disabled={!selectedTopic || loadingMessages}
              />
              <span className="muted kafka-offset-hint">
                Offsets are per partition
              </span>
            </>
          )}
          <div className="kafka-fetch-left">
            <select
              className="input kafka-limit"
              aria-label="Messages per page"
              title="Messages per page"
              value={fetch.limit}
              onChange={(event) =>
                fetch.onLimitChange(Number(event.target.value))
              }
              disabled={!selectedTopic || loadingMessages}
            >
              {[10, 20, 50, 100].map((count) => (
                <option key={count} value={count}>
                  {count} per page
                </option>
              ))}
            </select>

            <div className="kafka-pager">
              <label
                className={`kafka-live-toggle${!selectedTopic ? " disabled" : ""}`}
                title="Continuously poll new messages from the tail of this topic"
              >
                <input
                  type="checkbox"
                  checked={fetch.liveTail}
                  disabled={!selectedTopic}
                  onChange={(event) =>
                    fetch.onLiveTailChange(event.target.checked)
                  }
                />
                {fetch.liveTail && selectedTopic ? (
                  <span className="kafka-live-dot" aria-hidden="true" />
                ) : null}
                Live tail
              </label>

              <button
                className="btn kafka-page-prev"
                onClick={fetch.onPrevPage}
                disabled={
                  !selectedTopic ||
                  loadingMessages ||
                  fetch.paginationDisabled ||
                  !fetch.hasPrevPage
                }
                title="Previous page"
              >
                ‹ Prev
              </button>

              <span className="muted kafka-page-indicator">
                Page {fetch.pageIndex + 1}
              </span>

              <button
                className="btn kafka-page-next"
                onClick={fetch.onNextPage}
                disabled={
                  !selectedTopic ||
                  loadingMessages ||
                  fetch.paginationDisabled ||
                  !fetch.hasNextPage
                }
                title="Next page"
              >
                Next ›
              </button>
            </div>
          </div>

          <button
            className="btn btn-primary kafka-tool-action"
            onClick={fetch.onLoad}
            disabled={!selectedTopic || loadingMessages}
          >
            {loadingMessages ? "Loading…" : "Load"}
          </button>
        </div>
      </div>
      <div className="kafka-tool-group kafka-tool-group--search">
        <div className="kafka-tool-label">Filter / search</div>
        <div className="kafka-tool-controls">
          <div className="kafka-search-left">
            <select
              className="input kafka-search-mode"
              aria-label="Search query language"
              value={search.mode}
              onChange={(event) =>
                search.onModeChange(event.target.value as KafkaSearchMode)
              }
              disabled={!selectedTopic}
            >
              <option value="text">Text</option>
              <option value="cel">CEL</option>
            </select>
            {search.mode === "text" ? (
              <input
                className="input kafka-search-input"
                value={search.value}
                placeholder="Filter loaded messages or search topic history…"
                disabled={!selectedTopic}
                onChange={(event) => search.onValueChange(event.target.value)}
              />
            ) : (
              <input
                className="input kafka-search-input"
                readOnly
                value={search.value}
                placeholder="Edit filter for loaded messages and history…"
                disabled={!selectedTopic}
                onClick={search.onOpenCelEditor}
              />
            )}
            <div className="kafka-date-range">
              <button
                type="button"
                className={`btn kafka-date-toggle${dateRangeActive ? " active" : ""}`}
                aria-expanded={dateRangeOpen}
                disabled={!selectedTopic}
                title="Limit history search to a time range"
                onClick={() => setDateRangeOpen((open) => !open)}
              >
                Date range{dateRangeActive ? " •" : ""}
              </button>
              {dateRangeOpen && (
                <div
                  className="kafka-date-popover"
                  role="dialog"
                  aria-label="History search date range"
                >
                  <label className="kafka-date-field">
                    <span>From</span>
                    <input
                      type="datetime-local"
                      step={1}
                      className="input kafka-search-date"
                      aria-label="Search history from time"
                      value={search.startDate}
                      onChange={(event) =>
                        search.onStartDateChange(event.target.value)
                      }
                    />
                  </label>
                  <label className="kafka-date-field">
                    <span>To</span>
                    <input
                      type="datetime-local"
                      step={1}
                      className="input kafka-search-date"
                      aria-label="Search history to time"
                      value={search.endDate}
                      onChange={(event) =>
                        search.onEndDateChange(event.target.value)
                      }
                    />
                  </label>
                  <div className="kafka-date-popover-actions">
                    <button
                      type="button"
                      className="btn"
                      disabled={!dateRangeActive}
                      onClick={() => {
                        search.onStartDateChange("");
                        search.onEndDateChange("");
                      }}
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setDateRangeOpen(false)}
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          <button
            className="btn kafka-search-history kafka-tool-action"
            onClick={search.onSearch}
            disabled={
              !selectedTopic ||
              (!search.value.trim() && !search.startDate && !search.endDate) ||
              search.searching ||
              loadingMessages ||
              (search.mode === "cel" && search.celError !== null) ||
              search.dateError !== null
            }
          >
            Search
          </button>
          {search.searching && (
            <button className="btn" onClick={search.onCancel}>
              Cancel
            </button>
          )}
          {search.mode === "cel" && search.celError && (
            <span className="kafka-search-error">{search.celError}</span>
          )}
          {search.dateError && (
            <span className="kafka-search-error">{search.dateError}</span>
          )}
        </div>
      </div>
      <div className="kafka-tool-group kafka-tool-group--topic">
        <div className="kafka-tool-label">Topic actions</div>
        <div className="kafka-tool-controls">
          <button
            className="btn"
            onClick={topicActions.onOpenDetail}
            disabled={!selectedTopic}
          >
            Details
          </button>
          <button
            className="btn"
            onClick={topicActions.onProduce}
            disabled={!selectedTopic}
          >
            Send event
          </button>
          <button
            className="btn"
            onClick={topicActions.onBatchProduce}
            disabled={!selectedTopic}
          >
            Batch send
          </button>
        </div>
      </div>
      <div className="kafka-tool-group kafka-tool-group--decode">
        <div className="kafka-tool-label">Decode</div>
        <div className="kafka-tool-controls">
          {decode.format === "thrift" && (
            <select
              className="input kafka-profile-select"
              value={thrift.selectedProfileId}
              onChange={(event) => thrift.onSelectProfile(event.target.value)}
              disabled={!thrift.profiles.length}
            >
              <option value="">
                {thrift.profiles.length ? "Select profile…" : "No profiles"}
              </option>
              {thrift.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          {decode.format === "avro" && (
            <select
              className="input kafka-profile-select"
              value={avro.selectedProfileId}
              onChange={(event) => avro.onSelectProfile(event.target.value)}
              disabled={!avro.profiles.length}
            >
              <option value="">
                {avro.profiles.length ? "Select schema…" : "No schemas"}
              </option>
              {avro.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          {decode.format === "protobuf" && (
            <select
              className="input kafka-profile-select"
              value={protobuf.selectedProfileId}
              onChange={(event) => protobuf.onSelectProfile(event.target.value)}
              disabled={!protobuf.profiles.length}
            >
              <option value="">
                {protobuf.profiles.length ? "Select message…" : "No contracts"}
              </option>
              {protobuf.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.messageName || p.name}
                </option>
              ))}
            </select>
          )}
          <button className="btn" onClick={decode.onOpenSettings}>
            Settings
          </button>
        </div>
      </div>
    </div>
  );
}
