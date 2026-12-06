import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { KafkaConsumerGroupInfo } from "../../../../../shared/types";
import { KafkaConsumerDetails } from "../KafkaConsumerDetails";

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

describe("KafkaConsumerDetails", () => {
  it("shows a loading placeholder", () => {
    render(
      <KafkaConsumerDetails
        loading
        consumerGroup={null}
        consumerGroupsCount={0}
        subscribedTopics={[]}
        onOpenTopic={vi.fn()}
      />,
    );
    expect(screen.getByText("Loading consumers…")).toBeInTheDocument();
  });

  it("prompts to select a group when none is active", () => {
    render(
      <KafkaConsumerDetails
        loading={false}
        consumerGroup={null}
        consumerGroupsCount={2}
        subscribedTopics={[]}
        onOpenTopic={vi.fn()}
      />,
    );
    expect(
      screen.getByText("Select a consumer group to view its details"),
    ).toBeInTheDocument();
  });

  it("renders group summary, topics and members", () => {
    render(
      <KafkaConsumerDetails
        loading={false}
        consumerGroup={group}
        consumerGroupsCount={1}
        subscribedTopics={["orders"]}
        onOpenTopic={vi.fn()}
      />,
    );
    expect(screen.getByText("orders-consumers")).toBeInTheDocument();
    expect(screen.getByText("range")).toBeInTheDocument();
    expect(screen.getByText("client-a")).toBeInTheDocument();
    expect(screen.getByText(/2\s+partitions/)).toBeInTheDocument();
  });

  it("opens a subscribed topic when clicked", () => {
    const onOpenTopic = vi.fn();
    render(
      <KafkaConsumerDetails
        loading={false}
        consumerGroup={group}
        consumerGroupsCount={1}
        subscribedTopics={["orders"]}
        onOpenTopic={onOpenTopic}
      />,
    );
    fireEvent.click(screen.getByTitle("Open orders"));
    expect(onOpenTopic).toHaveBeenCalledWith("orders");
  });
});
