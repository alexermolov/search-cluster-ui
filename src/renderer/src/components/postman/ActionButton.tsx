import type { MouseEvent as ReactMouseEvent } from "react";

interface Props {
  title: string;
  children: string;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  danger?: boolean;
}

export function ActionButton({ title, children, onClick, danger = false }: Props) {
  return (
    <button
      type="button"
      className={`postman-row-action${danger ? " danger" : ""}`}
      title={title}
      aria-label={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
