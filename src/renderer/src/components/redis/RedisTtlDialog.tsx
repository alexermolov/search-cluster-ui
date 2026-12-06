import { useEffect, useState } from "react";
import { errorMessage } from "../../api";
import { breakdownTtl } from "./utils";

type TtlMode = "persistent" | "human" | "ms";

const TTL_PRESETS = [
  { label: "10 s", ms: 10_000 },
  { label: "1 m", ms: 60_000 },
  { label: "10 m", ms: 600_000 },
  { label: "1 h", ms: 3_600_000 },
  { label: "1 d", ms: 86_400_000 },
  { label: "7 d", ms: 604_800_000 },
  { label: "30 d", ms: 2_592_000_000 },
];

interface TtlBreakdown {
  mode: TtlMode;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  msInput: string;
}

function deriveState(ms: number): TtlBreakdown {
  if (ms === -1) {
    return { mode: "persistent", days: 0, hours: 0, minutes: 0, seconds: 0, msInput: "0" };
  }
  const { days, hours, minutes, seconds } = breakdownTtl(ms);
  return { mode: "human", days, hours, minutes, seconds, msInput: String(ms) };
}

interface RedisTtlDialogProps {
  currentTtlMs: number;
  onClose: () => void;
  onSave: (ttlMs: number) => void | Promise<void>;
}

export function RedisTtlDialog({
  currentTtlMs,
  onClose,
  onSave,
}: RedisTtlDialogProps) {
  const initial = deriveState(currentTtlMs);
  const [mode, setMode] = useState<TtlMode>(initial.mode);
  const [days, setDays] = useState(initial.days);
  const [hours, setHours] = useState(initial.hours);
  const [minutes, setMinutes] = useState(initial.minutes);
  const [seconds, setSeconds] = useState(initial.seconds);
  const [msInput, setMsInput] = useState(initial.msInput);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function applyPreset(ms: number): void {
    const next = deriveState(ms);
    setMode("human");
    setDays(next.days);
    setHours(next.hours);
    setMinutes(next.minutes);
    setSeconds(next.seconds);
    setMsInput(next.msInput);
  }

  async function handleSave(): Promise<void> {
    let ttlMs = -1;
    if (mode === "ms") {
      const n = Number(msInput);
      if (!Number.isInteger(n) || n < 0) {
        setError("TTL must be a non-negative integer (ms)");
        return;
      }
      ttlMs = n;
    } else if (mode === "human") {
      ttlMs =
        ((days * 24 + hours) * 60 + minutes) * 60 * 1000 + seconds * 1000;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(ttlMs);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal">
        <h2>Set TTL</h2>
        <label className="field">
          <span>Mode</span>
          <select
            className="input"
            value={mode}
            onChange={(event) => setMode(event.target.value as TtlMode)}
          >
            <option value="persistent">Persistent (no expiry)</option>
            <option value="human">Human (DD:HH:MM:SS)</option>
            <option value="ms">Milliseconds</option>
          </select>
        </label>
        <div className="ttl-presets">
          {TTL_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="btn ttl-preset-btn"
              onClick={() => applyPreset(preset.ms)}
            >
              {preset.label}
            </button>
          ))}
        </div>
        {mode === "human" && (
          <div className="ttl-human-grid">
            <label className="field">
              <span>Days</span>
              <input
                className="input mono"
                type="number"
                min={0}
                value={days}
                onChange={(event) =>
                  setDays(Math.max(0, Number(event.target.value) || 0))
                }
              />
            </label>
            <label className="field">
              <span>Hours</span>
              <input
                className="input mono"
                type="number"
                min={0}
                max={23}
                value={hours}
                onChange={(event) =>
                  setHours(Math.max(0, Math.min(23, Number(event.target.value) || 0)))
                }
              />
            </label>
            <label className="field">
              <span>Minutes</span>
              <input
                className="input mono"
                type="number"
                min={0}
                max={59}
                value={minutes}
                onChange={(event) =>
                  setMinutes(Math.max(0, Math.min(59, Number(event.target.value) || 0)))
                }
              />
            </label>
            <label className="field">
              <span>Seconds</span>
              <input
                className="input mono"
                type="number"
                min={0}
                max={59}
                value={seconds}
                onChange={(event) =>
                  setSeconds(Math.max(0, Math.min(59, Number(event.target.value) || 0)))
                }
              />
            </label>
          </div>
        )}
        {mode === "ms" && (
          <label className="field">
            <span>TTL (ms)</span>
            <input
              className="input mono"
              type="number"
              min={0}
              value={msInput}
              onChange={(event) => setMsInput(event.target.value)}
            />
          </label>
        )}
        {error && <div className="banner banner-error">{error}</div>}
        <div className="modal-footer">
          <span className="spacer" />
          <button className="btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void handleSave()}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
