import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KafkaMessageTools } from "../KafkaMessageTools";

type Props = Parameters<typeof KafkaMessageTools>[0];

function makeTools(overrides: Partial<Props> = {}): Props {
  return {
    selectedTopic: "orders",
    loadingMessages: false,
    fetch: {
      mode: "end",
      onModeChange: vi.fn(),
      partition: 0,
      onPartitionChange: vi.fn(),
      partitionCount: 3,
      offset: "0",
      onOffsetChange: vi.fn(),
      limit: 20,
      onLimitChange: vi.fn(),
      onLoad: vi.fn(),
      liveTail: false,
      onLiveTailChange: vi.fn(),
      pageIndex: 0,
      hasPrevPage: false,
      hasNextPage: true,
      onPrevPage: vi.fn(),
      onNextPage: vi.fn(),
      paginationDisabled: false,
    },
    search: {
      mode: "text",
      onModeChange: vi.fn(),
      value: "",
      onValueChange: vi.fn(),
      startDate: "",
      onStartDateChange: vi.fn(),
      endDate: "",
      onEndDateChange: vi.fn(),
      dateError: null,
      onOpenCelEditor: vi.fn(),
      onSearch: vi.fn(),
      onCancel: vi.fn(),
      searching: false,
      celError: null,
    },
    topicActions: {
      onOpenDetail: vi.fn(),
      onProduce: vi.fn(),
      onBatchProduce: vi.fn(),
    },
    decode: {
      format: "thrift",
      onFormatChange: vi.fn(),
      onOpenSettings: vi.fn(),
      thrift: {
        profiles: [],
        selectedProfileId: "",
        onSelectProfile: vi.fn(),
      },
      avro: { profiles: [], selectedProfileId: "", onSelectProfile: vi.fn() },
      protobuf: {
        profiles: [],
        selectedProfileId: "",
        onSelectProfile: vi.fn(),
      },
    },
    ...overrides,
  };
}

describe("KafkaMessageTools", () => {
  it("renders the tool groups and primary actions", () => {
    render(<KafkaMessageTools {...makeTools()} />);
    expect(screen.getByText("Load messages")).toBeInTheDocument();
    expect(screen.getByText("Filter / search")).toBeInTheDocument();
    expect(screen.getByText("Topic actions")).toBeInTheDocument();
    expect(screen.getByText("Decode")).toBeInTheDocument();
    expect(screen.getByText("Search history")).toBeInTheDocument();
    expect(screen.getByText("Batch send")).toBeInTheDocument();
  });

  it("shows partition and offset inputs in offset mode", () => {
    const props = makeTools({
      fetch: { ...makeTools().fetch, mode: "offset" },
    });
    render(<KafkaMessageTools {...props} />);
    expect(screen.getByLabelText("Start offset")).toBeInTheDocument();
    expect(screen.getByLabelText("Partition for offset")).toBeInTheDocument();
    expect(screen.getByText("Offsets are per partition")).toBeInTheDocument();
  });

  it("invokes load and topic actions", () => {
    const props = makeTools();
    render(<KafkaMessageTools {...props} />);
    fireEvent.click(screen.getByText("Load"));
    fireEvent.click(screen.getByText("Details"));
    fireEvent.click(screen.getByText("Send event"));
    expect(props.fetch.onLoad).toHaveBeenCalled();
    expect(props.topicActions.onOpenDetail).toHaveBeenCalled();
    expect(props.topicActions.onProduce).toHaveBeenCalled();
  });

  it("toggles live tail", () => {
    const props = makeTools();
    render(<KafkaMessageTools {...props} />);
    fireEvent.click(screen.getByLabelText("Live tail"));
    expect(props.fetch.onLiveTailChange).toHaveBeenCalledWith(true);
  });

  it("pages forward and backward through messages", () => {
    const props = makeTools({
      fetch: { ...makeTools().fetch, pageIndex: 1, hasPrevPage: true },
    });
    render(<KafkaMessageTools {...props} />);
    expect(screen.getByText("Page 2")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Next ›"));
    fireEvent.click(screen.getByText("‹ Prev"));
    expect(props.fetch.onNextPage).toHaveBeenCalled();
    expect(props.fetch.onPrevPage).toHaveBeenCalled();
  });

  it("disables pagination when it is unavailable", () => {
    const props = makeTools({
      fetch: { ...makeTools().fetch, paginationDisabled: true },
    });
    render(<KafkaMessageTools {...props} />);
    expect(screen.getByText("Next ›").closest("button")).toBeDisabled();
    expect(screen.getByText("‹ Prev").closest("button")).toBeDisabled();
  });

  it("changes the search language", () => {
    const props = makeTools();
    render(<KafkaMessageTools {...props} />);
    fireEvent.change(screen.getByLabelText("Search query language"), {
      target: { value: "cel" },
    });
    expect(props.search.onModeChange).toHaveBeenCalledWith("cel");
  });

  it("reports search date range edits", () => {
    const props = makeTools();
    render(<KafkaMessageTools {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /Date range/ }));
    fireEvent.change(screen.getByLabelText("Search history from time"), {
      target: { value: "2026-01-01T10:00" },
    });
    fireEvent.change(screen.getByLabelText("Search history to time"), {
      target: { value: "2026-01-02T18:30" },
    });
    expect(props.search.onStartDateChange).toHaveBeenCalledWith(
      "2026-01-01T10:00",
    );
    expect(props.search.onEndDateChange).toHaveBeenCalledWith(
      "2026-01-02T18:30",
    );
    expect(screen.getByLabelText("Search history from time")).toHaveAttribute(
      "type",
      "datetime-local",
    );
  });

  it("keeps the date range inputs out of the toolbar until opened", () => {
    render(<KafkaMessageTools {...makeTools()} />);
    expect(screen.queryByLabelText("Search history from time")).toBeNull();
  });

  it("clears an active date range from the popover", () => {
    const props = makeTools({
      search: {
        ...makeTools().search,
        startDate: "2026-01-01T10:00",
      },
    });
    render(<KafkaMessageTools {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /Date range/ }));
    fireEvent.click(screen.getByText("Clear"));
    expect(props.search.onStartDateChange).toHaveBeenCalledWith("");
    expect(props.search.onEndDateChange).toHaveBeenCalledWith("");
  });

  it("blocks search when the date range is invalid", () => {
    const invalid = makeTools({
      search: {
        ...makeTools().search,
        value: "needle",
        dateError: "Start time is after end time",
      },
    });
    render(<KafkaMessageTools {...invalid} />);
    expect(screen.getByText("Start time is after end time")).toBeInTheDocument();
    expect(screen.getByText("Search history").closest("button")).toBeDisabled();
  });

  it("enables search history when only a date range is set", () => {
    const props = makeTools({
      search: {
        ...makeTools().search,
        startDate: "2026-01-01T10:00",
      },
    });
    render(<KafkaMessageTools {...props} />);
    const button = screen.getByText("Search history").closest("button");
    expect(button).toBeEnabled();
    fireEvent.click(button as HTMLButtonElement);
    expect(props.search.onSearch).toHaveBeenCalled();
  });

  it("keeps search history disabled without query or date range", () => {
    render(<KafkaMessageTools {...makeTools()} />);
    expect(screen.getByText("Search history").closest("button")).toBeDisabled();
  });

  it("renders schema options when decoding with avro", () => {
    const props = makeTools({
      decode: {
        ...makeTools().decode,
        format: "avro",
        avro: {
          profiles: [{ id: "a1", name: "User", schema: "{}" }],
          selectedProfileId: "",
          onSelectProfile: vi.fn(),
        },
      },
    });
    render(<KafkaMessageTools {...props} />);
    expect(screen.getByText("Select schema…")).toBeInTheDocument();
    expect(screen.getByText("User")).toBeInTheDocument();
  });
});
