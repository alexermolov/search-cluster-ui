import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { KafkaProduceHistoryEntry } from "../../../../../shared/types";
import { KafkaProduceHistoryDialog } from "../KafkaProduceHistoryDialog";

const single: KafkaProduceHistoryEntry = {
  connectionId: "conn-1",
  topic: "orders",
  kind: "single",
  key: "order-1",
  value: '{"id":1,"status":"created"}',
  format: "json",
  headers: { trace: "abc" },
  thriftProfileId: "",
  avroProfileId: "",
  protobufProfileId: "",
  sentCount: 2,
  updatedAt: 1700000000000,
};

const batch: KafkaProduceHistoryEntry = {
  connectionId: "conn-1",
  topic: "events",
  kind: "batch",
  key: null,
  value: '{"n":1}',
  format: "json",
  headers: {},
  thriftProfileId: "",
  avroProfileId: "",
  protobufProfileId: "",
  count: 1000,
  threads: 4,
  batchSize: 500,
  sentCount: 1,
  updatedAt: 1700000100000,
};

function setup(overrides: {
  entries?: KafkaProduceHistoryEntry[];
  loading?: boolean;
  error?: string | null;
} = {}) {
  const handlers = {
    onClose: vi.fn(),
    onRefresh: vi.fn(),
    onRestore: vi.fn(),
    onDelete: vi.fn(),
    onClear: vi.fn(),
  };
  const utils = render(
    <KafkaProduceHistoryDialog
      connectionName="local"
      entries={overrides.entries ?? [single, batch]}
      loading={overrides.loading ?? false}
      error={overrides.error ?? null}
      {...handlers}
    />,
  );
  return { ...utils, ...handlers };
}

describe("KafkaProduceHistoryDialog", () => {
  it("lists every topic with its send metadata", () => {
    setup();
    expect(
      screen.getByRole("heading", { name: "Produce history · local" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("orders").length).toBeGreaterThan(0);
    expect(screen.getAllByText("events").length).toBeGreaterThan(0);
    expect(screen.getByText(/batch × 1000/)).toBeInTheDocument();
    expect(screen.getByText("2 topics")).toBeInTheDocument();
  });

  it("selects the first entry and shows its body, headers and key", () => {
    setup();
    expect(screen.getByText("trace")).toBeInTheDocument();
    expect(screen.getByText("order-1")).toBeInTheDocument();
    expect(screen.getByText("Single event")).toBeInTheDocument();
  });

  it("restores the selected entry", () => {
    const { onRestore } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Load into producer" }));
    expect(onRestore).toHaveBeenCalledWith(single);
  });

  it("deletes the selected entry", () => {
    const { onDelete } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith(single);
  });

  it("clears all entries", () => {
    const { onClear } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("filters topics by name", () => {
    setup();
    fireEvent.change(screen.getByPlaceholderText("Filter by topic"), {
      target: { value: "ev" },
    });
    expect(screen.queryAllByText("orders")).toHaveLength(0);
    expect(screen.getAllByText("events").length).toBeGreaterThan(0);
  });

  it("shows an empty state when nothing is recorded", () => {
    setup({ entries: [] });
    expect(
      screen.getByText(/No produce history for this connection yet/),
    ).toBeInTheDocument();
  });

  it("shows a loading placeholder", () => {
    setup({ entries: [], loading: true });
    expect(screen.getByText("Loading history…")).toBeInTheDocument();
  });
});
