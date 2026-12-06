import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StoredKafkaConnection } from "../../../../../shared/types";
import { KafkaSidebar } from "../KafkaSidebar";

function connection(
  overrides: Partial<StoredKafkaConnection> = {},
): StoredKafkaConnection {
  return {
    id: "c1",
    name: "Local",
    brokers: "localhost:9092",
    auth: null,
    tls: {
      enabled: false,
      rejectUnauthorized: true,
      ca: "",
      cert: "",
      key: "",
      passphrase: "",
    },
    timeoutMs: 10000,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function renderSidebar(
  overrides: Partial<Parameters<typeof KafkaSidebar>[0]> = {},
) {
  const props: Parameters<typeof KafkaSidebar>[0] = {
    connections: [connection()],
    activeId: "c1",
    theme: "dark",
    onToggleTheme: vi.fn(),
    onOpenPalette: vi.fn(),
    onClose: vi.fn(),
    onOpenTools: vi.fn(),
    onSelectConnection: vi.fn(),
    onShareConnection: vi.fn(),
    onEditConnection: vi.fn(),
    onDeleteConnection: vi.fn(),
    onAddConnection: vi.fn(),
    onImport: vi.fn(),
    ...overrides,
  };
  render(<KafkaSidebar {...props} />);
  return props;
}

describe("KafkaSidebar", () => {
  it("shows the empty state when no connections exist", () => {
    renderSidebar({ connections: [], activeId: null });
    expect(screen.getByText("No Kafka connections")).toBeInTheDocument();
  });

  it("lists connection name and brokers", () => {
    renderSidebar();
    expect(screen.getByText("Local")).toBeInTheDocument();
    expect(screen.getByText("localhost:9092")).toBeInTheDocument();
  });

  it("selects a connection when its row is clicked", () => {
    const props = renderSidebar();
    fireEvent.click(screen.getByText("Local"));
    expect(props.onSelectConnection).toHaveBeenCalledWith("c1");
  });

  it("wires the row action buttons", () => {
    const props = renderSidebar();
    fireEvent.click(screen.getByTitle("Share"));
    fireEvent.click(screen.getByTitle("Edit"));
    fireEvent.click(screen.getByTitle("Delete"));
    expect(props.onShareConnection).toHaveBeenCalledWith(
      expect.objectContaining({ id: "c1" }),
    );
    expect(props.onEditConnection).toHaveBeenCalledWith(
      expect.objectContaining({ id: "c1" }),
    );
    expect(props.onDeleteConnection).toHaveBeenCalledWith(
      expect.objectContaining({ id: "c1" }),
    );
  });

  it("wires add, import, tools and the theme toggle", () => {
    const props = renderSidebar();
    fireEvent.click(screen.getByText("+ Add"));
    fireEvent.click(screen.getByText("Import"));
    fireEvent.click(screen.getByTitle("Tools (date & time formats)"));
    fireEvent.click(screen.getByTitle("Switch to light theme"));
    expect(props.onAddConnection).toHaveBeenCalled();
    expect(props.onImport).toHaveBeenCalled();
    expect(props.onOpenTools).toHaveBeenCalled();
    expect(props.onToggleTheme).toHaveBeenCalled();
  });
});
