import type { ReactNode } from "react";
import { teamHref, type TeamScope } from "../routes";
import ResearchLink from "./ResearchLink";

export default function TeamLink({ scope, children, className, onOpen }: {
  scope: TeamScope;
  children: ReactNode;
  className: string;
  onOpen: (scope: TeamScope) => void;
}) {
  return (
    <ResearchLink className={className} href={teamHref(scope)} onOpen={() => onOpen(scope)}>{children}</ResearchLink>
  );
}
