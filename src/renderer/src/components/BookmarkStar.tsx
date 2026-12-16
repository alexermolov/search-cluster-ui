/**
 * Clickable star used to bookmark a topic, index or collection. Rendered
 * inline at the start of list rows; the click never bubbles up to the row
 * handler so starring doesn't also open/select the item.
 */
export function BookmarkStar({
  active,
  onToggle,
  label,
}: {
  active: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className={`bookmark-star${active ? " active" : ""}`}
      aria-pressed={active}
      aria-label={
        active
          ? `Remove ${label} from bookmarks`
          : `Add ${label} to bookmarks`
      }
      title={active ? "Remove from bookmarks" : "Add to bookmarks"}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      {active ? "★" : "☆"}
    </button>
  );
}
