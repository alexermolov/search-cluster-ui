import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AvroProfile } from "../../../../../shared/types";

const apiMock = vi.hoisted(() => ({ parseAvroSchema: vi.fn() }));

vi.mock("../../../api", () => ({
  api: apiMock,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));

import { KafkaAvroProfilesDialog } from "../KafkaAvroProfilesDialog";

function setup(profiles: AvroProfile[] = []) {
  const onChange = vi.fn();
  const onClose = vi.fn();
  const utils = render(
    <KafkaAvroProfilesDialog
      profiles={profiles}
      onChange={onChange}
      onClose={onClose}
    />,
  );
  return { ...utils, onChange, onClose };
}

beforeEach(() => {
  apiMock.parseAvroSchema.mockResolvedValue(true);
});

describe("KafkaAvroProfilesDialog", () => {
  it("shows the empty state", () => {
    setup();
    expect(
      screen.getByText('No profiles yet. Click "New profile" to create one.'),
    ).toBeInTheDocument();
  });

  it("creates a new profile", () => {
    const { onChange } = setup();
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));
    fireEvent.change(screen.getByPlaceholderText("Profile name"), {
      target: { value: "User" },
    });
    fireEvent.change(screen.getByPlaceholderText(/type.*record/), {
      target: { value: '{"type":"record","name":"User"}' },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({
        name: "User",
        schema: '{"type":"record","name":"User"}',
      }),
    ]);
  });

  it("prefills an existing profile when editing", () => {
    setup([{ id: "a", name: "Alpha", schema: '{"type":"record"}' }]);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByPlaceholderText("Profile name")).toHaveValue("Alpha");
  });

  it("deletes a profile", () => {
    const { onChange } = setup([
      { id: "a", name: "Alpha", schema: "{}" },
      { id: "b", name: "Beta", schema: "{}" },
    ]);
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    expect(onChange).toHaveBeenCalledWith([
      { id: "b", name: "Beta", schema: "{}" },
    ]);
  });

  it("validates the schema against the backend", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));
    fireEvent.change(screen.getByPlaceholderText(/type.*record/), {
      target: { value: '{"type":"record"}' },
    });
    fireEvent.click(screen.getByRole("button", { name: "Validate schema" }));
    await waitFor(() =>
      expect(apiMock.parseAvroSchema).toHaveBeenCalledWith(
        '{"type":"record"}',
      ),
    );
  });

  it("blocks saving when schema validation fails", async () => {
    apiMock.parseAvroSchema.mockRejectedValueOnce(new Error("bad schema"));
    setup();
    fireEvent.click(screen.getByRole("button", { name: "New profile" }));
    fireEvent.change(screen.getByPlaceholderText("Profile name"), {
      target: { value: "User" },
    });
    fireEvent.change(screen.getByPlaceholderText(/type.*record/), {
      target: { value: "not-json" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Validate schema" }));
    expect(await screen.findByText("bad schema")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });
});
