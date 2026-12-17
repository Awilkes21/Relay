import { useEffect, useId, useState, type KeyboardEvent } from "react";

export function useScatterInspection<T>(points: T[], toggle?: (point: T) => void) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const [index, setIndex] = useState(0);
  const current = Math.min(index, points.length - 1);
  const point = focused ? points[current] : undefined;

  useEffect(() => setIndex(0), [points]);

  function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (!points.length || event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case "ArrowLeft": case "ArrowUp": setIndex(Math.max(0, current - 1)); break;
      case "ArrowRight": case "ArrowDown": setIndex(Math.min(points.length - 1, current + 1)); break;
      case "Home": setIndex(0); break;
      case "End": setIndex(points.length - 1); break;
      case "Enter": case " ":
        if (!toggle) return;
        toggle(points[current]);
        break;
      default: return;
    }
    event.preventDefault();
  }

  return {
    id, point, index: current, length: points.length,
    seek: (point: T) => {
      const next = points.indexOf(point);
      if (next >= 0) setIndex(next);
    },
    plotProps: {
      tabIndex: points.length ? 0 : undefined,
      "aria-describedby": points.length ? `${id}-instructions` : undefined,
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
      onKeyDown,
    },
  };
}
