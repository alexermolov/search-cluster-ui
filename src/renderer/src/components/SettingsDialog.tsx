import { useEffect, useState } from "react";
import {
  DEFAULT_JSON_FONT_SIZE,
  MAX_JSON_FONT_SIZE,
  MIN_JSON_FONT_SIZE,
  useAppSettings,
} from "../appSettings";
import { api } from "../api";
import type { AppCheckUpdateResult } from "../../../shared/ipc";
import { PRODUCTS } from "../products";

type SettingsTab = "appearance" | "general";

interface Props {
  open: boolean;
  onClose: () => void;
  appVersion: string;
}

/**
 * Application settings modal with Appearance and General tabs.
 * General tab holds the update checker and application version.
 */
export function SettingsDialog({ open, onClose, appVersion }: Props) {
  const jsonFontSizes = useAppSettings((s) => s.jsonFontSizes);
  const setJsonFontSize = useAppSettings((s) => s.setJsonFontSize);
  const resetJsonFontSizes = useAppSettings((s) => s.resetJsonFontSizes);

  const checkForUpdatesOnStartup = useAppSettings(
    (s) => s.checkForUpdatesOnStartup,
  );
  const setCheckForUpdatesOnStartup = useAppSettings(
    (s) => s.setCheckForUpdatesOnStartup,
  );

  const [activeTab, setActiveTab] = useState<SettingsTab>("appearance");
  const [checkResult, setCheckResult] = useState<AppCheckUpdateResult | null>(
    null,
  );
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!open) return;
    setActiveTab("appearance");
    setCheckResult(null);
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const handleCheckNow = async () => {
    setChecking(true);
    setCheckResult(null);
    try {
      const result = await api.appCheckUpdate();
      setCheckResult(result);
    } finally {
      setChecking(false);
    }
  };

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

        <div className="app-settings-tabs">
          <button
            className={`app-settings-tab ${activeTab === "appearance" ? "active" : ""}`}
            onClick={() => setActiveTab("appearance")}
          >
            Appearance
          </button>
          <button
            className={`app-settings-tab ${activeTab === "general" ? "active" : ""}`}
            onClick={() => setActiveTab("general")}
          >
            General
          </button>
        </div>

        {activeTab === "appearance" && (
          <div className="app-settings-section">
            <div className="app-settings-section-title">
              JSON viewer font size
            </div>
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
        )}

        {activeTab === "general" && (
          <div className="app-settings-section">
            <div className="app-settings-section-title">Application</div>
            <div className="app-settings-rows">
              <div className="app-settings-row">
                <span className="app-settings-row-label">Version</span>
                <span className="mono muted">{appVersion || "unknown"}</span>
              </div>

              <div className="app-settings-row app-settings-checkbox-row">
                <label
                  className="app-settings-row-label"
                  htmlFor="check-updates"
                >
                  Check for updates on startup
                </label>
                <input
                  id="check-updates"
                  type="checkbox"
                  checked={checkForUpdatesOnStartup}
                  onChange={(e) =>
                    setCheckForUpdatesOnStartup(e.target.checked)
                  }
                />
              </div>

              <div className="app-settings-row">
                <span className="spacer" />
                <button
                  className="btn btn-sm"
                  onClick={handleCheckNow}
                  disabled={checking}
                >
                  {checking ? "Checking…" : "Check now"}
                </button>
              </div>

              {checkResult && (
                <div className="app-settings-check-result">
                  {checkResult.updateAvailable ? (
                    <span className="badge badge-green">
                      Update available: v{checkResult.latestVersion}
                    </span>
                  ) : (
                    <span className="muted">
                      {checkResult.latestVersion
                        ? `You are on the latest version (${checkResult.currentVersion})`
                        : "Unable to check for updates"}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "appearance" && (
          <div className="modal-footer">
            <span className="spacer" />
            <button className="btn" onClick={resetJsonFontSizes}>
              Reset all to defaults
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
