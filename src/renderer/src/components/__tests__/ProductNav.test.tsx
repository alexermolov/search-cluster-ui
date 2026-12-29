import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PRODUCTS, type ProductId } from "../../products";
import { ProductNav } from "../ProductNav";

function renderNav(
  overrides: Partial<Parameters<typeof ProductNav>[0]> = {},
) {
  const props: Parameters<typeof ProductNav>[0] = {
    active: "search",
    openProducts: ["search"],
    onSelect: vi.fn(),
    onHome: vi.fn(),
    onTools: vi.fn(),
    onSettings: vi.fn(),
    ...overrides,
  };
  render(<ProductNav {...props} />);
  return props;
}

describe("ProductNav", () => {
  it("renders an icon button for every product", () => {
    renderNav();
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(PRODUCTS.length + 3);
    for (const product of PRODUCTS) {
      expect(
        screen.getByTitle(new RegExp(`^${product.label} `)),
      ).toBeInTheDocument();
    }
  });

  it("marks the active product and products kept in memory", () => {
    renderNav({ active: "kafka", openProducts: ["search", "kafka"] });
    const kafka = screen.getByTitle(/^Kafka /);
    expect(kafka).toHaveAttribute("aria-current", "page");
    expect(kafka).toHaveClass("active", "open");
    const search = screen.getByTitle(/^Elasticsearch /);
    expect(search).toHaveClass("open");
    expect(search).not.toHaveClass("active");
    const redis = screen.getByTitle(/^Redis /);
    expect(redis).not.toHaveClass("open");
  });

  it("calls onSelect when a product icon is clicked", () => {
    const props = renderNav();
    fireEvent.click(screen.getByTitle(/^Redis /));
    expect(props.onSelect).toHaveBeenCalledWith("redis");
  });

  it("calls onHome when the Products button is clicked", () => {
    const props = renderNav();
    fireEvent.click(screen.getByRole("button", { name: "All products" }));
    expect(props.onHome).toHaveBeenCalled();
  });

  it("calls onTools when the tools button is clicked", () => {
    const props = renderNav();
    fireEvent.click(
      screen.getByRole("button", { name: "Tools (date & time formats)" }),
    );
    expect(props.onTools).toHaveBeenCalled();
  });

  it("calls onSettings when the settings button is clicked", () => {
    const props = renderNav();
    fireEvent.click(
      screen.getByRole("button", { name: "Application settings" }),
    );
    expect(props.onSettings).toHaveBeenCalled();
  });

  it("switches products with Alt+digit shortcuts", () => {
    const props = renderNav();
    fireEvent.keyDown(window, { key: "3", altKey: true });
    const expected: ProductId = PRODUCTS[2].id;
    expect(props.onSelect).toHaveBeenCalledWith(expected);
    fireEvent.keyDown(window, { key: "0", altKey: true });
    expect(props.onHome).toHaveBeenCalled();
  });

  it("ignores digits without Alt or combined with Ctrl/Cmd", () => {
    const props = renderNav();
    fireEvent.keyDown(window, { key: "2" });
    fireEvent.keyDown(window, { key: "2", altKey: true, ctrlKey: true });
    expect(props.onSelect).not.toHaveBeenCalled();
  });
});
