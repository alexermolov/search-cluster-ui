type ToolsButtonProps = {
  onClick: () => void;
  className?: string;
};

export function ToolsButton({ onClick, className = "btn tools-btn" }: ToolsButtonProps) {
  return (
    <button
      type="button"
      className={className}
      title="Tools (date & time formats)"
      aria-label="Tools (date & time formats)"
      onClick={onClick}
    >
      <svg
        className="tools-btn-icon"
        viewBox="0 0 24 24"
        width="1em"
        height="1em"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="4" y="2.5" width="16" height="19" rx="2.5" />
        <rect x="7" y="5.5" width="10" height="3.5" rx="1" />
        <circle cx="8.5" cy="13" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="12" cy="13" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="15.5" cy="13" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="8.5" cy="17.5" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="12" cy="17.5" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="15.5" cy="17.5" r="0.9" fill="currentColor" stroke="none" />
      </svg>
    </button>
  );
}
