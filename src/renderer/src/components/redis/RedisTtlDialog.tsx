import { useState } from "react";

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
  const totalSeconds = Math.floor(ms / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const totalHours = Math.floor(totalMinutes / 60);
  const hours = totalHours % 24;
  const days = Math.floor(totalHours / 24);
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
  const [error, setError] = useState<string | null>(null);

  function applyPreset(ms: number): void {
    const next = deriveState(ms);
    setMode("human");
    setDays(next.days);
    setHours(next.hours);
    setMinutes(next.minutes);
    setSeconds(next.seconds);
    setMsInput(next.msInput);
  }

  function handleSave(): void {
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
      if (ttlMs < 0) ttlMs = 0;
    }
    void onSave(ttlMs);
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Set TTL</h3>
          <button className="icon-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="field-row">
            <label className="field">
              <span>Mode</span>
              <select
                className="input"
                value={mode}
                onChange={(e) => setMode(e.target.value as TtlMode)}
              >
                <option value="persistent">Persistent (no expiry)</option>
                <option value="human">Human (DD:HH:MM:SS)</option>
                <option value="ms">Milliseconds</option>
              </select>
            </label>
          </div>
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
                  onChange={(e) => setDays(Math.max(0, Number(e.target.value) || 0))}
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
                  onChange={(e) => setHours(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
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
                  onChange={(e) => setMinutes(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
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
                  onChange={(e) => setSeconds(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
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
                onChange={(e) => setMsInput(e.target.value)}
              />
            </label>
          )}
          {error && <div className="banner banner-error">{error}</div>}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={handleSave}>Save</button>
        </div>
      </div>
    </div>
  );
}
