import { useEffect, useRef, useState } from "react";
import { Link2 } from "lucide-react";
import BookmarkButton, { type BookmarkAction } from "./BookmarkButton";

export default function ResearchActions({ href, bookmark }: { href: string; bookmark?: BookmarkAction }) {
  const [copied, setCopied] = useState("");
  const [manualUrl, setManualUrl] = useState("");
  const copyButton = useRef<HTMLButtonElement>(null);
  const fallback = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const request = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => {
    ++request.current;
    clearTimeout(timer.current);
  }, [href]);

  useEffect(() => {
    if (!manualUrl) return;
    fallback.current?.showModal();
    if (input.current) {
      input.current.select();
      input.current.scrollTop = 0;
    }
  }, [manualUrl]);

  async function copy() {
    const current = ++request.current;
    const url = new URL(href, window.location.origin).href;
    clearTimeout(timer.current);
    setCopied("");
    try {
      await navigator.clipboard.writeText(url);
      if (current !== request.current) return;
      setCopied(href);
      timer.current = setTimeout(() => setCopied(""), 2200);
    } catch {
      if (current === request.current) setManualUrl(url);
    }
  }

  return <div className="section-heading-actions research-actions">
    <BookmarkButton action={bookmark} />
    <button className="secondary-button compact-action-button copy-link" type="button" ref={copyButton}
      aria-label="Copy Link" title="Copy Link" onClick={() => void copy()}>
      <Link2 size={17} aria-hidden="true" /><span>Copy Link</span>
    </button>
    <span className="research-copy-status" role="status">{copied === href && copied ? "Link copied" : ""}</span>
    <dialog className="research-copy-dialog" ref={fallback} aria-label="Share this view" onClose={() => {
      setManualUrl("");
      copyButton.current?.focus();
    }}>
      <form method="dialog">
        <label className="filter-field"><span>Share link</span><textarea ref={input} rows={5} autoFocus readOnly value={manualUrl} /></label>
        <button className="secondary-button compact-action-button" type="submit">Done</button>
      </form>
    </dialog>
  </div>;
}
