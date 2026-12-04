import { useState } from "react";
import type {
  ChangeEvent,
  FocusEventHandler,
  InputHTMLAttributes,
  KeyboardEventHandler,
  TextareaHTMLAttributes,
} from "react";
import type { PostmanVariableScope } from "../../../../shared/postman";
import { ContextMenu } from "../ContextMenu";
import { variableContextMenuItems } from "./VariableContextMenu";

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

function caretCoordinates(
  input: HTMLInputElement | HTMLTextAreaElement,
  caret: number,
): { x: number; y: number } {
  const rect = input.getBoundingClientRect();
  const style = window.getComputedStyle(input);
  const beforeCaret = input.value.slice(0, caret);
  const lines = beforeCaret.split("\n");
  const currentLine = lines[lines.length - 1];
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (context) context.font = style.font;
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

export function VariableInput(props: Props) {
  const [element, setElement] = useState<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [menu, setMenu] = useState<SuggestionMenu | null>(null);
  const { value, onChange, variables } = props;

  function handleChange(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void {
    const input = event.target;
    const nextValue = input.value;
    const caret = input.selectionStart ?? nextValue.length;
    const match = /\{\{([^{}]*)$/.exec(nextValue.slice(0, caret));
    onChange(nextValue);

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
    </>
  );
}
