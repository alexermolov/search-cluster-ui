import { useEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  FocusEventHandler,
  InputHTMLAttributes,
  KeyboardEventHandler,
  MouseEvent as ReactMouseEvent,
  TextareaHTMLAttributes,
} from "react";
import type { PostmanVariableScope } from "../../../../shared/postman";
import { previewVariable } from "../../../../shared/postman";
import { ContextMenu } from "../ContextMenu";
import { variableContextMenuItems } from "./VariableContextMenu";
import {
  VariableTooltip,
  variableTokenAt,
  type VariableTip,
} from "./VariableTooltip";

type Props = {
  value: string;
  onChange: (value: string) => void;
  variables: PostmanVariableScope;
  className?: string;
  placeholder?: string;
  spellCheck?: boolean;
  onFocus?: FocusEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onBlur?: FocusEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onEditVariable?: (name: string) => void;
} & (
  | { as?: "input"; type?: InputHTMLAttributes<HTMLInputElement>["type"] }
  | { as: "textarea"; rows?: TextareaHTMLAttributes<HTMLTextAreaElement>["rows"] }
);

interface SuggestionMenu {
  x: number;
  y: number;
  start: number;
  end: number;
  query: string;
}

interface HoverTip {
  start: number;
  left: number;
  top: number;
  tip: VariableTip;
}

/**
 * Grace period before a hover tooltip closes. The popup is interactive, so the
 * pointer needs time to travel from the input onto the Edit button.
 */
const HOVER_DISMISS_DELAY_MS = 450;

let measureCanvas: HTMLCanvasElement | null = null;

function measureContext(font: string): CanvasRenderingContext2D | null {
  if (measureCanvas === null) measureCanvas = document.createElement("canvas");
  const context = measureCanvas.getContext("2d");
  if (context) context.font = font;
  return context;
}

function caretCoordinates(
  input: HTMLInputElement | HTMLTextAreaElement,
  caret: number,
): { x: number; y: number } {
  const rect = input.getBoundingClientRect();
  const style = window.getComputedStyle(input);
  const beforeCaret = input.value.slice(0, caret);
  const lines = beforeCaret.split("\n");
  const currentLine = lines[lines.length - 1];
  const context = measureContext(style.font);
  const textWidth = context?.measureText(currentLine).width ?? 0;
  const left = rect.left + Number.parseFloat(style.paddingLeft) + textWidth;
  const lineHeight =
    Number.parseFloat(style.lineHeight) ||
    Number.parseFloat(style.fontSize) * 1.2;
  const top =
    input.tagName === "TEXTAREA"
      ? rect.top +
        Number.parseFloat(style.paddingTop) +
        lines.length * lineHeight -
        input.scrollTop
      : rect.bottom;

  return { x: left - input.scrollLeft, y: top };
}

/** Map a pointer position to the character index rendered under it. */
function indexFromPoint(
  input: HTMLInputElement | HTMLTextAreaElement,
  clientX: number,
  clientY: number,
): number {
  const rect = input.getBoundingClientRect();
  const style = window.getComputedStyle(input);
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  const paddingRight = Number.parseFloat(style.paddingRight) || 0;
  const contentLeft = rect.left + paddingLeft;
  if (clientX < contentLeft || clientX > rect.right - paddingRight) return -1;

  const lines = input.value.split("\n");
  const lineHeight =
    Number.parseFloat(style.lineHeight) ||
    Number.parseFloat(style.fontSize) * 1.2;

  let lineIndex = 0;
  if (input.tagName === "TEXTAREA") {
    const offsetY = clientY - rect.top - paddingTop + input.scrollTop;
    if (offsetY < 0) return -1;
    lineIndex = Math.min(lines.length - 1, Math.floor(offsetY / lineHeight));
  }

  const lineStart = lines
    .slice(0, lineIndex)
    .reduce((total, current) => total + current.length + 1, 0);
  const offsetX = clientX - contentLeft + input.scrollLeft;
  if (offsetX <= 0) return lineStart;

  const context = measureContext(style.font);
  if (context === null) return -1;
  const line = lines[lineIndex];

  // Binary search for the character whose right edge passes the pointer.
  let low = 0;
  let high = line.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const width = context.measureText(line.slice(0, middle + 1)).width;
    if (offsetX < width) high = middle;
    else low = middle + 1;
  }
  return lineStart + low;
}

export function VariableInput(props: Props) {
  const [element, setElement] = useState<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [menu, setMenu] = useState<SuggestionMenu | null>(null);
  const [hover, setHover] = useState<HoverTip | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const { value, onChange, variables, onEditVariable } = props;

  // The tooltip is interactive, so leaving the input must not dismiss it
  // instantly: the pointer needs a moment to travel onto the popup.
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function cancelDismiss(): void {
    if (dismissTimer.current === null) return;
    clearTimeout(dismissTimer.current);
    dismissTimer.current = null;
  }

  function scheduleDismiss(): void {
    cancelDismiss();
    dismissTimer.current = setTimeout(() => {
      dismissTimer.current = null;
      setHover(null);
    }, HOVER_DISMISS_DELAY_MS);
  }

  useEffect(() => cancelDismiss, []);

  function isMovingToTooltip(event: ReactMouseEvent<HTMLInputElement | HTMLTextAreaElement>): boolean {
    const related = event.relatedTarget as Node | null;
    return related !== null && tooltipRef.current !== null && tooltipRef.current.contains(related);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void {
    const input = event.target;
    const nextValue = input.value;
    const caret = input.selectionStart ?? nextValue.length;
    const match = /\{\{([^{}]*)$/.exec(nextValue.slice(0, caret));
    onChange(nextValue);
    setHover(null);

    if (!match) {
      setMenu(null);
      return;
    }

    const position = caretCoordinates(input, caret);
    setMenu({
      ...position,
      start: caret - match[0].length,
      end: caret,
      query: match[1],
    });
  }

  function handleMouseMove(
    event: ReactMouseEvent<HTMLInputElement | HTMLTextAreaElement>,
  ): void {
    const input = event.currentTarget;
    // The pointer is back over the text, so any pending dismiss is obsolete.
    cancelDismiss();
    if (
      menu !== null ||
      !input.value.includes("{{") ||
      (input instanceof HTMLInputElement && input.type === "password")
    ) {
      if (hover !== null) setHover(null);
      return;
    }

    const index = indexFromPoint(input, event.clientX, event.clientY);
    const token = index < 0 ? null : variableTokenAt(input.value, index);
    if (token === null) {
      if (hover !== null) setHover(null);
      return;
    }
    if (
      hover !== null &&
      hover.start === token.start &&
      hover.tip.name === token.name
    ) {
      return;
    }

    const preview = previewVariable(variables, token.name);
    if (preview === undefined) {
      if (hover !== null) setHover(null);
      return;
    }

    const anchor = caretCoordinates(input, token.start);
    setHover({
      start: token.start,
      left: anchor.x,
      top: anchor.y + 2,
      tip: { name: token.name, value: preview.value, dynamic: preview.dynamic },
    });
  }

  function insert(token: string): void {
    if (!menu || !element) return;
    const nextValue =
      value.slice(0, menu.start) + token + value.slice(menu.end);
    const caret = menu.start + token.length;
    onChange(nextValue);
    setMenu(null);
    window.requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(caret, caret);
    });
  }

  const menuItems =
    menu === null
      ? []
      : variableContextMenuItems(variables, insert, menu.query);
  const sharedProps = {
    className: props.className,
    placeholder: props.placeholder,
    spellCheck: props.spellCheck,
    value,
    onChange: handleChange,
    onFocus: props.onFocus,
    onBlur: props.onBlur,
    onKeyDown: props.onKeyDown,
    onMouseMove: handleMouseMove,
    onMouseOut: (event: ReactMouseEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (!isMovingToTooltip(event)) scheduleDismiss();
    },
    ref: setElement,
  };

  return (
    <>
      {props.as === "textarea" ? (
        <textarea {...sharedProps} rows={props.rows} />
      ) : (
        <input {...sharedProps} type={props.type} />
      )}
      {menu !== null && menuItems.length > 0 && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems}
          onClose={() => setMenu(null)}
        />
      )}
      {hover !== null && menu === null && (
        <VariableTooltip
          ref={tooltipRef}
          tip={hover.tip}
          left={hover.left}
          top={hover.top}
          onDismiss={() => setHover(null)}
          onHoverStart={cancelDismiss}
          onHoverEnd={scheduleDismiss}
          onEdit={
            onEditVariable && !hover.tip.dynamic
              ? () => {
                  cancelDismiss();
                  setHover(null);
                  onEditVariable(hover.tip.name);
                }
              : undefined
          }
        />
      )}
    </>
  );
}
