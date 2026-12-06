import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { KafkaMessage } from "../../../../../shared/types";

vi.mock("../../../api", () => ({
  api: {
    decodeKafkaThrift: vi.fn(),
    decodeKafkaAvro: vi.fn(),
    decodeKafkaProtobuf: vi.fn(),
  },
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));

import { KafkaMessageList } from "../KafkaMessageList";

type Props = Parameters<typeof KafkaMessageList>[0];

function message(overrides: Partial<KafkaMessage> = {}): KafkaMessage {
  return {
    topic: "events",
    partition: 0,
    offset: "5",
    timestamp: null,
    key: null,
    value: '{"id":1}',
    valueBase64: "eyJpZCI6MX0=",
    valueHex: "7b226964223a317d",
    headers: {},
    ...overrides,
  };
}

function makeList(overrides: Partial<Props> = {}): Props {
  return {
    selectedTopic: "events",
    liveTail: false,
    loadingMessages: false,
    searchResults: null,
    searchCancelled: false,
    searchScanned: 0,
    searching: false,
    totalMessages: 0,
    visibleMessages: [],
    messages: [],
    decoder: null,
    decodeFormat: "thrift",
    loadingProfileStructs: false,
    ...overrides,
  };
}

describe("KafkaMessageList", () => {
  it("shows the selected topic and available count", () => {
    render(<KafkaMessageList {...makeList()} />);
    expect(screen.getByText("events")).toBeInTheDocument();
    expect(screen.getByText("0 shown · 0 available")).toBeInTheDocument();
  });

  it("shows an empty state when a topic has no messages", () => {
    render(<KafkaMessageList {...makeList()} />);
    expect(
      screen.getByText("No messages found at this position"),
    ).toBeInTheDocument();
  });

  it("renders each visible message", () => {
    const msg = message();
    render(
      <KafkaMessageList
        {...makeList({ messages: [msg], visibleMessages: [msg] })}
      />,
    );
    expect(screen.getByText("Partition 0")).toBeInTheDocument();
    expect(screen.getByText("Offset 5")).toBeInTheDocument();
  });

  it("shows search progress for active search results", () => {
    render(
      <KafkaMessageList
        {...makeList({ searchResults: [], searchScanned: 100 })}
      />,
    );
    expect(screen.getByText(/Search complete/)).toBeInTheDocument();
    expect(screen.getByText(/100 messages scanned/)).toBeInTheDocument();
    expect(screen.getByText("0 search results")).toBeInTheDocument();
  });

  it("marks the heading as live while tailing", () => {
    render(<KafkaMessageList {...makeList({ liveTail: true })} />);
    expect(screen.getByText(/Live/)).toBeInTheDocument();
  });
});
