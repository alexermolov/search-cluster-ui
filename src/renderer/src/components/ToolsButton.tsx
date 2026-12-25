type ToolsButtonProps = {
  onClick: () => void;
  className?: string;
};

export function ToolsButton({ onClick, className = "btn tools-btn" }: ToolsButtonProps) {
  return (
    <button className={className} title="Tools (date & time formats)" onClick={onClick}>
      🖩
    </button>
  );
}
