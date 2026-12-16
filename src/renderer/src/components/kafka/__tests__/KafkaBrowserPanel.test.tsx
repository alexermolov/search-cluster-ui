import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  KafkaConsumerGroupInfo,
  KafkaTopicInfo,
} from "../../../../../shared/types";
import { KafkaBrowserPanel } from "../KafkaBrowserPanel";

type Props = Parameters<typeof KafkaBrowserPanel>[0];

const topics: KafkaTopicInfo[] = [
  { name: "orders", partitions: 3 },
  { name: "payments", partitions: 1 },
];

const group: KafkaConsumerGroupInfo = {
  groupId: "orders-consumers",
  state: "Stable",
  protocol: "range",
  lag: {},
  lagErrors: {},
  offsets: {},
  members: [
    {
      memberId: "member-1",
      clientId: "client-a",
      clientHost: "/10.0.0.1",
      assignments: [{ topic: "orders", partitions: [0, 1] }],
    },
  ],
};

function renderPanel(overrides: Partial<Props> = {}) {
  const props: Props = {
    viewMode: "topics",
    onSetViewMode: vi.fn(),
    topics,
    visibleTopics: topics,
    loadingTopics: false,
    selectedTopic: "",
    onLoadMessages: vi.fn(),
    onOpenTopicDetail: vi.fn(),
    onDeleteTopic: vi.fn(),
    isTopicBookmarked: () => false,
    onToggleTopicBookmark: vi.fn(),
    topicFilter: "",
    onTopicFilterChange: vi.fn(),
    consumerFilter: "",
    onConsumerFilterChange: vi.fn(),
    consumerGroups: [],
    visibleConsumerGroups: [],
    loadingConsumers: false,
    selectedConsumerGroupId: "",
    onSelectConsumerGroup: vi.fn(),
    onCreateTopic: vi.fn(),
    ...overrides,
  };
  render(<KafkaBrowserPanel {...props} />);
  return props;
}

describe("KafkaBrowserPanel", () => {
  it("lists topics with their partition counts", () => {
    renderPanel();
    expect(screen.getByText("orders")).toBeInTheDocument();
    expect(screen.getByText("3p")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument(); // topic count
  });

  it("shows an empty state when no topics are available", () => {
    renderPanel({ topics: [], visibleTopics: [] });
    expect(screen.getByText("No topics found")).toBeInTheDocument();
  });

  it("loads messages and opens topic details from the row", () => {
    const props = renderPanel();
    fireEvent.click(screen.getByText("orders"));
    expect(props.onLoadMessages).toHaveBeenCalledWith("orders");
    fireEvent.click(screen.getAllByTitle("Topic details")[0]);
    expect(props.onOpenTopicDetail).toHaveBeenCalledWith("orders");
  });

  it("toggles a topic bookmark without loading the topic", () => {
    const props = renderPanel();
    fireEvent.click(
      screen.getByRole("button", { name: "Add orders to bookmarks" }),
    );
    expect(props.onToggleTopicBookmark).toHaveBeenCalledWith("orders");
    expect(props.onLoadMessages).not.toHaveBeenCalled();
  });

  it("filters topics through the provided callback", () => {
    const props = renderPanel();
    fireEvent.change(screen.getByLabelText("Filter topics"), {
      target: { value: "pay" },
    });
    expect(props.onTopicFilterChange).toHaveBeenCalledWith("pay");
  });

  it("switches to the consumers tab and lists groups", () => {
    const props = renderPanel({
      viewMode: "consumers",
      consumerGroups: [group],
      visibleConsumerGroups: [group],
    });
    fireEvent.click(screen.getByText("orders-consumers"));
    expect(props.onSelectConsumerGroup).toHaveBeenCalledWith("orders-consumers");
    expect(screen.getByText("Stable")).toBeInTheDocument();
    expect(screen.getByText("1 members")).toBeInTheDocument();
  });

  it("shows an empty consumer state", () => {
    renderPanel({ viewMode: "consumers" });
    expect(screen.getByText("No consumer groups found")).toBeInTheDocument();
  });
});
