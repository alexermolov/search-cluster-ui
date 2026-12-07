import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredKafkaConnection } from "../../../../../shared/types";

const apiMock = vi.hoisted(() => ({ testKafkaConnection: vi.fn() }));
const addToast = vi.hoisted(() => vi.fn());

vi.mock("../../../api", () => ({
  api: apiMock,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));
vi.mock("../../../toasts", () => ({ addToast }));

import { KafkaConnectionForm } from "../KafkaConnectionForm";

function stored(
  overrides: Partial<StoredKafkaConnection> = {},
): StoredKafkaConnection {
  return {
    id: "c1",
    name: "Prod",
    brokers: "kafka-1:9092,kafka-2:9092",
    auth: null,
    tls: {
      enabled: false,
      rejectUnauthorized: true,
      ca: "",
      cert: "",
      key: "",
      passphrase: "",
    },
    timeoutMs: 15_000,
    consumerGroupPrefix: "",
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function setup(connection: StoredKafkaConnection | null = null) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const utils = render(
    <KafkaConnectionForm
      connection={connection}
      onSave={onSave}
      onClose={onClose}
    />,
  );
  return { ...utils, onSave, onClose };
}

beforeEach(() => {
  apiMock.testKafkaConnection.mockResolvedValue({
    brokers: 3,
    clusterId: "abc",
  });
});

describe("KafkaConnectionForm", () => {
  it("renders defaults for a new connection", () => {
    setup(null);
    expect(
      screen.getByRole("heading", { name: "New Kafka connection" }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Local Kafka")).toHaveValue("");
    expect(
      screen.getByPlaceholderText("kafka-1:9092,kafka-2:9092"),
    ).toHaveValue("localhost:9092");
    expect(screen.getByRole("spinbutton")).toHaveValue(10_000);
    expect(screen.getByPlaceholderText("prefix-")).toHaveValue("");
  });

  it("prefills an existing connection", () => {
    setup(stored());
    expect(
      screen.getByRole("heading", { name: "Edit Kafka connection" }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Local Kafka")).toHaveValue("Prod");
    expect(
      screen.getByPlaceholderText("kafka-1:9092,kafka-2:9092"),
    ).toHaveValue("kafka-1:9092,kafka-2:9092");
    expect(screen.getByRole("spinbutton")).toHaveValue(15_000);
  });

  it("prefills the consumer group prefix", () => {
    setup(stored({ consumerGroupPrefix: "prefix-" }));
    expect(screen.getByPlaceholderText("prefix-")).toHaveValue("prefix-");
  });

  it("reveals SASL credentials when an auth mechanism is chosen", () => {
    setup(null);
    expect(screen.queryByText("SASL username")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Authentication"), {
      target: { value: "plain" },
    });
    expect(screen.getByText("SASL username")).toBeInTheDocument();
    expect(screen.getByText("SASL password")).toBeInTheDocument();
  });

  it("reveals TLS fields when encryption is enabled", () => {
    setup(null);
    expect(
      screen.queryByLabelText("Verify server certificate"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Use TLS/SSL encryption"));
    expect(
      screen.getByLabelText("Verify server certificate"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("CA certificate (PEM, optional)"),
    ).toBeInTheDocument();
  });

  it("tests the connection and reports success", async () => {
    setup(null);
    fireEvent.click(screen.getByRole("button", { name: "Test" }));
    await waitFor(() =>
      expect(apiMock.testKafkaConnection).toHaveBeenCalled(),
    );
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        "Connected to 3 broker(s) · cluster abc",
        "success",
      ),
    );
  });

  it("reports a failed connection test", async () => {
    apiMock.testKafkaConnection.mockRejectedValueOnce(new Error("refused"));
    setup(null);
    fireEvent.click(screen.getByRole("button", { name: "Test" }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith("Failed: refused", "error"),
    );
  });

  it("saves the draft", async () => {
    const { onSave } = setup(null);
    fireEvent.change(screen.getByPlaceholderText("Local Kafka"), {
      target: { value: "Local" },
    });
    fireEvent.change(screen.getByPlaceholderText("prefix-"), {
      target: { value: "prefix-" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Local",
          brokers: "localhost:9092",
          auth: null,
          timeoutMs: 10_000,
          consumerGroupPrefix: "prefix-",
        }),
      ),
    );
  });

  it("shows an error and stays open when saving fails", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("duplicate"));
    const onClose = vi.fn();
    render(
      <KafkaConnectionForm connection={null} onSave={onSave} onClose={onClose} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("duplicate")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on backdrop click", () => {
    const { onClose, container } = setup(null);
    fireEvent.mouseDown(container.querySelector(".modal-backdrop") as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
