import { useEffect, useState } from "react";
import { getPitchFilterOptions, type PitchFilterOptions } from "./api";

export function useComparisonOptions(id: number | undefined, empty: PitchFilterOptions) {
  const [loaded, setLoaded] = useState<{ id: number; data: PitchFilterOptions }>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    getPitchFilterOptions({ pitcher_id: String(id), pitcher_name: "" }, controller.signal)
      .then(data => { if (!controller.signal.aborted) setLoaded({ id, data }); })
      .catch(() => { if (!controller.signal.aborted) setLoaded(undefined); });
    return () => controller.abort();
  }, [id]);
  return loaded && loaded.id === id ? loaded.data : empty;
}
