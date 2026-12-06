import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { KafkaTopicCreateDialog } from "../KafkaTopicCreateDialog";

function setup(onCreate = vi.fn().mockResolvedValue(true)) {
  const onClose = vi.fn();
  const utils = render(
    <KafkaTopicCreateDialog onClose={onClose} onCreate={onCreate} />,
  );
  return { ...utils, onClose, onCreate };
}

describe("KafkaTopicCreateDialog", () => {
  it("renders the dialog", () => {
    setup();
    expect(
      screen.getByRole("heading", { name: "Create Kafka topic" }),
    ).toBeInTheDocument();
  });

  it("requires a topic name", () => {
    const { onCreate } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Create topic" }));
    expect(screen.getByText("A topic name is required")).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("requires a positive partition count", () => {
    const { onCreate } = setup();
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "events" },
    });
    const [partitions] = screen.getAllByRole("spinbutton");
    fireEvent.change(partitions, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Create topic" }));
    expect(
      screen.getByText("Partition count must be a positive integer"),
    ).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("requires a positive replication factor", () => {
    setup();
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "events" },
    });
    const [, replication] = screen.getAllByRole("spinbutton");
    fireEvent.change(replication, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Create topic" }));
    expect(
      screen.getByText("Replication factor must be a positive integer"),
    ).toBeInTheDocument();
  });

  it("creates a topic and closes on success", async () => {
    const { onCreate, onClose } = setup();
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "  events  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create topic" }));
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith({
        topic: "events",
        numPartitions: 1,
        replicationFactor: 1,
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("reports an existing topic and stays open", async () => {
    const { onClose } = setup(vi.fn().mockResolvedValue(false));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "events" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create topic" }));
    expect(
      await screen.findByText('Topic "events" already exists'),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("surfaces creation errors", async () => {
    const { onClose } = setup(vi.fn().mockRejectedValue(new Error("boom")));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "events" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create topic" }));
    expect(await screen.findByText("boom")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
