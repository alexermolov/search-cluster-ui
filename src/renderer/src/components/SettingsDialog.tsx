import { useEffect } from "react";
import {
  DEFAULT_JSON_FONT_SIZE,
  MAX_JSON_FONT_SIZE,
  MIN_JSON_FONT_SIZE,
  useAppSettings,
} from "../appSettings";
import { PRODUCTS } from "../products";

interface Props {
  open: boolean;
  onClose: () => void;
}

/**
 * Application settings modal. Currently holds the JSON viewer font size, set
 * independently for every product so dense payloads can be enlarged without
 * affecting the rest of the UI.
 */
export function SettingsDialog({ open, onClose }: Props) {
  const jsonFontSizes = useAppSettings((s) => s.jsonFontSizes);
  const setJsonFontSize = useAppSettings((s) => s.setJsonFontSize);
  const resetJsonFontSizes = useAppSettings((s) => s.resetJsonFontSizes);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal app-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Application settings"
      >
        <div className="app-settings-header">
          <h2>Settings</h2>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="app-settings-section">
          <div className="app-settings-section-title">JSON viewer font size</div>
          <p className="app-settings-hint">
            Font size of JSON output (Kafka messages, Redis values, Postman
            responses, Elasticsearch documents…) per product.
          </p>

          <div className="app-settings-rows">
            {PRODUCTS.map((product) => {
              const size = jsonFontSizes[product.id];
              const inputId = `json-font-size-${product.id}`;
              return (
                <div className="app-settings-row" key={product.id}>
                  <label
                    className="app-settings-row-label"
                    htmlFor={inputId}
                  >
                    <span
                      className={`app-settings-row-icon ${product.iconClass}`}
                      aria-hidden="true"
                    >
                      {product.icon}
                    </span>
                    {product.label}
                  </label>
                  <input
                    id={inputId}
                    className="app-settings-slider"
                    type="range"
                    min={MIN_JSON_FONT_SIZE}
                    max={MAX_JSON_FONT_SIZE}
                    step={1}
                    value={size}
                    aria-label={`JSON font size for ${product.label}`}
                    onChange={(e) =>
                      setJsonFontSize(product.id, Number(e.target.value))
                    }
                  />
                  <span className="app-settings-value mono">{size}px</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    title={`Reset ${product.label} to ${DEFAULT_JSON_FONT_SIZE}px`}
                    disabled={size === DEFAULT_JSON_FONT_SIZE}
                    onClick={() =>
                      setJsonFontSize(product.id, DEFAULT_JSON_FONT_SIZE)
                    }
                  >
                    Reset
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="modal-footer">
          <span className="spacer" />
          <button className="btn" onClick={resetJsonFontSizes}>
            Reset all to defaults
          </button>
        </div>
      </div>
    </div>
  );
}
