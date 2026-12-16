import type { ReactNode } from "react";
import { teamHref, type TeamScope } from "../routes";

export default function TeamLink({ scope, children, className, onOpen }: {
  scope: TeamScope;
  children: ReactNode;
  className: string;
  onOpen: (scope: TeamScope) => void;
}) {
  return (
    <a className={className} href={teamHref(scope)} onClick={(event) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      onOpen(scope);
    }}>{children}</a>
  );
}
