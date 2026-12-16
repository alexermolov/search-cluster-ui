import { forwardRef, useEffect, useRef, useState } from "react";

/** `{{name}}` with optional inner whitespace, mirroring the resolver syntax. */
const TOKEN_PATTERN = /\{\{\s*([^{}]*?)\s*\}\}/g;

export interface VariableTip {
  /** Variable name without the braces. */
  name: string;
  /** Expanded value; empty for dynamic variables. */
  value: string;
  /** The variable is generated on each send instead of stored. */
  dynamic: boolean;
}

export interface VariableToken {
  /** Index of the opening brace. */
  start: number;
  /** Index just past the closing brace. */
  end: number;
  name: string;
}

/**
 * Find the `{{name}}` placeholder covering `index`. Tokens never span lines, so
 * callers can pass a single line and a line-relative index.
 */
export function variableTokenAt(
  text: string,
  index: number,
): VariableToken | null {
  if (index < 0 || index >= text.length) return null;
  TOKEN_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_PATTERN.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (index >= start && index < end) {
      const name = match[1].trim();
      return name === "" ? null : { start, end, name };
    }
    if (start > index) break;
  }
  return null;
}

function tooltipValue(tip: VariableTip): string {
  if (tip.dynamic) return "Generated on every send";
  return tip.value === "" ? "(empty)" : tip.value;
}

/** Fixed-position hover popup showing what a `{{name}}` placeholder holds. */
export const VariableTooltip = forwardRef<HTMLDivElement, {
  tip: VariableTip;
  left: number;
  top: number;
  onDismiss?: () => void;
  onEdit?: () => void;
  /** Pointer entered the popup; callers cancel a pending dismiss. */
  onHoverStart?: () => void;
  /** Pointer left the popup; callers may schedule a dismiss. */
  onHoverEnd?: () => void;
}>(function VariableTooltip(
  { tip, left, top, onDismiss, onEdit, onHoverStart, onHoverEnd },
  forwardedRef,
) {
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left, top });

  // Clamp into the viewport once the popup size is known.
  useEffect(() => {
    const el = innerRef.current;
    if (el === null) return;
    const rect = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(left, window.innerWidth - rect.width - 8)),
      top: Math.max(8, Math.min(top, window.innerHeight - rect.height - 8)),
    });
  }, [left, top, tip.name, tip.value, tip.dynamic]);

  // A fixed popup would drift away from its token when the page scrolls.
  useEffect(() => {
    if (onDismiss === undefined) return;
    window.addEventListener("scroll", onDismiss, true);
    window.addEventListener("resize", onDismiss);
    return () => {
      window.removeEventListener("scroll", onDismiss, true);
      window.removeEventListener("resize", onDismiss);
    };
  }, [onDismiss]);

  return (
    <div
      ref={(node) => {
        innerRef.current = node;
        if (typeof forwardedRef === "function") forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      }}
      role="tooltip"
      className="postman-variable-tooltip"
      style={{ left: pos.left, top: pos.top }}
      onMouseEnter={onHoverStart}
      onMouseLeave={onHoverEnd}
    >
      <div className="postman-variable-tooltip-header">
        <span className="postman-variable-tooltip-name">{`{{${tip.name}}}`}</span>
        {onEdit && !tip.dynamic && (
          <button
            type="button"
            className="postman-variable-tooltip-edit"
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
          >
            Edit
          </button>
        )}
      </div>
      <span className="postman-variable-tooltip-value mono">
        {tooltipValue(tip)}
      </span>
    </div>
  );
});
