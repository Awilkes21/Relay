import type { ComponentPropsWithoutRef } from "react";

export default function ResearchLink({ onOpen, ...props }: Omit<ComponentPropsWithoutRef<"a">, "onClick"> & {
  onOpen?: () => void;
}) {
  return <a {...props} onClick={event => {
    if (!onOpen || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    onOpen();
  }} />;
}
