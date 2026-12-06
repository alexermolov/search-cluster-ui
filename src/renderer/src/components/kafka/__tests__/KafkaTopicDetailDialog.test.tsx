import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  KafkaConsumerGroupInfo,
  KafkaPartitionInfo,
} from "../../../../../shared/types";

import { KafkaTopicDetailDialog } from "../KafkaTopicDetailDialog";

const partitions: KafkaPartitionInfo[] = [
  {
    partition: 0,
    leader: 1,
    replicas: [1, 2],
    isr: [1],
    lowOffset: "0",
    highOffset: "99",
  },
];

function group(
  overrides: Partial<KafkaConsumerGroupInfo> = {},
): KafkaConsumerGroupInfo {
  return {
    groupId: "g1",
    protocol: "range",
    state: "Stable",
    members: [],
    lag: {},
    lagErrors: {},
    offsets: {},
    ...overrides,
  };
}

const groups: KafkaConsumerGroupInfo[] = [
  group({
    groupId: "g1",
    offsets: { events: { "0": "10" } },
    lag: { events: { "0": 1500 } },
  }),
  group({ groupId: "g2" }),
  group({
    groupId: "g3",
    members: [
      {
        clientId: "c",
        clientHost: "h",
        memberId: "m",
        assignments: [{ topic: "events", partitions: [0] }],
      },
    ],
  }),
];

function setup(overrides: Partial<Parameters<typeof KafkaTopicDetailDialog>[0]> = {}) {
  const onClose = vi.fn();
  const onRefresh = vi.fn();
  const utils = render(
    <KafkaTopicDetailDialog
      topic="events"
      partitions={partitions}
      consumerGroups={groups}
      loadingPartitions={false}
      loadingConsumerGroups={false}
      onClose={onClose}
      onRefresh={onRefresh}
      {...overrides}
    />,
  );
  return { ...utils, onClose, onRefresh };
}

describe("KafkaTopicDetailDialog", () => {
  it("renders the partition table", () => {
    setup();
    expect(screen.getByText("Topic: events")).toBeInTheDocument();
    expect(screen.getByText("1, 2")).toBeInTheDocument();
    expect(screen.getByText("99")).toBeInTheDocument();
  });

  it("shows a loading state for partitions", () => {
    setup({ loadingPartitions: true });
    expect(screen.getByText("Loading partitions…")).toBeInTheDocument();
  });

  it("filters consumer groups down to those using the topic", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Consumer Groups/ }));
    expect(screen.getByText("g1")).toBeInTheDocument();
    expect(screen.getByText("g3")).toBeInTheDocument();
    expect(screen.queryByText("g2")).not.toBeInTheDocument();
  });

  it("shows a message when no consumer groups use the topic", () => {
    setup({ consumerGroups: [group({ groupId: "other" })] });
    fireEvent.click(screen.getByRole("button", { name: /Consumer Groups/ }));
    expect(
      screen.getByText("No consumer groups for this topic"),
    ).toBeInTheDocument();
  });

  it("renders offsets and highlights high lag", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Consumer Groups/ }));
    expect(screen.getByText("10")).toBeInTheDocument();
    expect(screen.getByText("1,500")).toHaveClass("lag-high");
  });

  it("disables Refresh while data is loading", () => {
    setup({ loadingPartitions: true });
    expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();
  });

  it("invokes refresh and close callbacks", () => {
    const { onRefresh, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on backdrop click", () => {
    const { onClose, container } = setup();
    fireEvent.mouseDown(container.querySelector(".modal-backdrop") as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
