import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRODUCTS } from "../../products";
import { useAppSettings } from "../../appSettings";
import { SettingsDialog } from "../SettingsDialog";

beforeEach(() => {
  localStorage.clear();
  useAppSettings.getState().resetJsonFontSizes();
});

describe("SettingsDialog", () => {
  it("renders a font size row for every product", () => {
    render(<SettingsDialog open onClose={vi.fn()} appVersion="1.0.0" />);
    expect(screen.getByText("Settings")).toBeInTheDocument();
    for (const product of PRODUCTS) {
      expect(
        screen.getByLabelText(`JSON font size for ${product.label}`),
      ).toHaveValue("12");
    }
  });

  it("updates a product's font size when its slider changes", () => {
    render(<SettingsDialog open onClose={vi.fn()} appVersion="1.0.0" />);
    fireEvent.change(screen.getByLabelText("JSON font size for Kafka"), {
      target: { value: "18" },
    });
    expect(useAppSettings.getState().jsonFontSizes.kafka).toBe(18);
    expect(
      document.documentElement.style.getPropertyValue("--json-font-size-kafka"),
    ).toBe("18px");
  });

  it("resets all sizes to defaults", () => {
    useAppSettings.getState().setJsonFontSize("redis", 24);
    render(<SettingsDialog open onClose={vi.fn()} appVersion="1.0.0" />);
    fireEvent.click(screen.getByText("Reset all to defaults"));
    expect(useAppSettings.getState().jsonFontSizes.redis).toBe(12);
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<SettingsDialog open onClose={onClose} appVersion="1.0.0" />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("renders nothing while closed", () => {
    const { container } = render(
      <SettingsDialog open={false} onClose={vi.fn()} appVersion="1.0.0" />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
