import {
  useCallback,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

export type ResizeOrientation = "vertical" | "horizontal";

const KEYBOARD_STEP = 16;

interface Props {
  /** "vertical" is a vertical bar dragged horizontally; "horizontal" is a bar dragged vertically. */
  orientation: ResizeOrientation;
  /** Called with the pointer delta (px) since the previous move/keypress. */
  onResize: (deltaPx: number) => void;
  /** Double-click handler, e.g. to restore the default size. */
  onReset?: () => void;
  /** Accessible name for the separator. */
  label: string;
  className?: string;
}

export function ResizeHandle({
  orientation,
  onResize,
  onReset,
  label,
  className,
}: Props) {
  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const handle = event.currentTarget;
      handle.setPointerCapture(event.pointerId);

      let last = orientation === "vertical" ? event.clientX : event.clientY;
      const body = document.body;
      const previousUserSelect = body.style.userSelect;
      const previousCursor = body.style.cursor;
      body.style.userSelect = "none";
      body.style.cursor =
        orientation === "vertical" ? "col-resize" : "row-resize";

      const handleMove = (moveEvent: PointerEvent) => {
        const current =
          orientation === "vertical" ? moveEvent.clientX : moveEvent.clientY;
        const delta = current - last;
        if (delta !== 0) {
          last = current;
          onResize(delta);
        }
      };

      const handleUp = () => {
        handle.removeEventListener("pointermove", handleMove);
        handle.removeEventListener("pointerup", handleUp);
        handle.removeEventListener("pointercancel", handleUp);
        body.style.userSelect = previousUserSelect;
        body.style.cursor = previousCursor;
      };

      handle.addEventListener("pointermove", handleMove);
      handle.addEventListener("pointerup", handleUp);
      handle.addEventListener("pointercancel", handleUp);
    },
    [orientation, onResize],
  );

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      let delta = 0;
      if (orientation === "vertical") {
        if (event.key === "ArrowLeft") delta = -KEYBOARD_STEP;
        else if (event.key === "ArrowRight") delta = KEYBOARD_STEP;
      } else {
        if (event.key === "ArrowUp") delta = -KEYBOARD_STEP;
        else if (event.key === "ArrowDown") delta = KEYBOARD_STEP;
      }
      if (delta !== 0) {
        event.preventDefault();
        onResize(delta);
      }
    },
    [orientation, onResize],
  );

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      tabIndex={0}
      className={`resize-handle resize-handle-${orientation}${
        className ? ` ${className}` : ""
      }`}
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      onDoubleClick={onReset}
    />
  );
}
