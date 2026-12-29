import { useEffect } from "react";
import { PRODUCTS, type ProductId } from "../products";
import { ToolsButton } from "./ToolsButton";

interface ProductNavProps {
  /** Currently visible product, or null while the picker is shown. */
  active: ProductId | null;
  /** Products that have been opened in this session (kept in memory). */
  openProducts: readonly ProductId[];
  onSelect: (id: ProductId) => void;
  onHome: () => void;
  onTools: () => void;
  onSettings: () => void;
}

/**
 * Top-of-window product switcher. Shows an icon per product; products that
 * stay mounted in the background get a green "alive" dot so the user can see
 * their work is still there. Alt+1…5 switches products, Alt+0 opens the picker.
 */
export function ProductNav({
  active,
  openProducts,
  onSelect,
  onHome,
  onTools,
  onSettings,
}: ProductNavProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (!/^\d$/.test(e.key)) return;
      const digit = Number(e.key);
      if (digit === 0) {
        e.preventDefault();
        onHome();
        return;
      }
      const product = PRODUCTS[digit - 1];
      if (!product) return;
      e.preventDefault();
      onSelect(product.id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onHome, onSelect]);

  return (
    <header className="product-nav">
      <button
        type="button"
        className={`product-nav-home${active === null ? " active" : ""}`}
        title="All products (Alt+0)"
        aria-label="All products"
        onClick={onHome}
      >
        <span className="product-nav-home-logo" aria-hidden="true">
          ◈
        </span>
        <span className="product-nav-home-label">Products</span>
      </button>
      <span className="product-nav-divider" aria-hidden="true" />
      <nav className="product-nav-list" aria-label="Products">
        {PRODUCTS.map((product, index) => {
          const isActive = product.id === active;
          const isOpen = openProducts.includes(product.id);
          const shortcut = `Alt+${index + 1}`;
          return (
            <button
              key={product.id}
              type="button"
              className={`product-nav-item${isActive ? " active" : ""}${isOpen ? " open" : ""}`}
              title={
                isOpen
                  ? `${product.label} — switch back, work kept in memory (${shortcut})`
                  : `${product.label} — open (${shortcut})`
              }
              aria-current={isActive ? "page" : undefined}
              onClick={() => onSelect(product.id)}
            >
              <span
                className={`product-nav-icon ${product.iconClass}`}
                aria-hidden="true"
              >
                {product.icon}
                {isOpen && <span className="product-nav-alive" />}
              </span>
              <span className="product-nav-label">{product.label}</span>
            </button>
          );
        })}
      </nav>
      <div className="product-nav-actions">
        <ToolsButton onClick={onTools} className="product-nav-action" />
        <button
          type="button"
          className="product-nav-action"
          title="Settings"
          aria-label="Application settings"
          onClick={onSettings}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </button>
      </div>
    </header>
  );
}
