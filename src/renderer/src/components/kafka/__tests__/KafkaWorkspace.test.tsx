import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({
  listKafkaConnections: vi.fn(),
  listKafkaTopics: vi.fn(),
  fetchKafkaConsumerGroups: vi.fn(),
  fetchKafkaMessages: vi.fn(),
  searchKafkaMessages: vi.fn(),
  saveKafkaConnection: vi.fn(),
  deleteKafkaConnection: vi.fn(),
  createKafkaTopic: vi.fn(),
  deleteKafkaTopic: vi.fn(),
  fetchKafkaTopicPartitions: vi.fn(),
  produceKafkaMessage: vi.fn(),
  produceKafkaBatch: vi.fn(),
  cancelRequest: vi.fn(),
  exportKafkaConnections: vi.fn(),
  importKafkaConnections: vi.fn(),
  listBookmarks: vi.fn().mockResolvedValue({}),
  saveBookmarks: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../../api", () => ({
  api: apiMock,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));

vi.mock("../../../store", () => ({
  useApp: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ theme: "dark", toggleTheme: vi.fn() }),
}));

vi.mock("../../../toasts", () => ({ addToast: vi.fn() }));

vi.mock("../../../lastActiveId", () => ({
  readLastActiveId: () => null,
  writeLastActiveId: () => {},
}));

vi.mock("../CommandPalette", () => ({
  CommandPalettePanel: () => null,
  useKafkaPaletteCommands: () => [],
}));

import { KafkaWorkspace } from "../KafkaWorkspace";

beforeEach(() => {
  apiMock.listKafkaConnections.mockResolvedValue([]);
  apiMock.listKafkaTopics.mockResolvedValue([]);
  apiMock.fetchKafkaConsumerGroups.mockResolvedValue([]);
  apiMock.fetchKafkaMessages.mockResolvedValue({
    messages: [],
    total: 0,
    nextCursor: null,
  });
  apiMock.searchKafkaMessages.mockResolvedValue({ messages: [], scanned: 0 });
  apiMock.fetchKafkaTopicPartitions.mockResolvedValue([]);
  apiMock.exportKafkaConnections.mockResolvedValue(null);
  apiMock.importKafkaConnections.mockResolvedValue([]);
});

describe("KafkaWorkspace (smoke)", () => {
  it("loads connections and shows the empty states", async () => {
    render(<KafkaWorkspace onClose={vi.fn()} />);

    expect(await screen.findByText("No Kafka connections")).toBeInTheDocument();
    expect(
      screen.getByText("No Kafka connection selected"),
    ).toBeInTheDocument();
    expect(apiMock.listKafkaConnections).toHaveBeenCalled();
  });
});
