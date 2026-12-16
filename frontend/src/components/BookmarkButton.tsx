import Icon from "./Icon";

export type BookmarkAction = { saved: boolean; toggle: () => void; notice: string };

export default function BookmarkButton({ action }: { action?: BookmarkAction }) {
  if (!action) return null;
  return (
    <>
      <button className="icon-action-button research-bookmark-button" type="button"
        aria-label="Bookmark research view" aria-pressed={action.saved}
        title={action.saved ? "Remove bookmark" : "Bookmark view"} onClick={action.toggle}>
        <Icon name="bookmark" />
      </button>
      <span className="sr-only" role="status">{action.notice}</span>
    </>
  );
}
