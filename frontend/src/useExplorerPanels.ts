import { useRef, useState } from "react";
import { getPitchDataQuality, getPitchHeatmap, getPitchSummary, type HeatmapMode, type PitchFilters } from "./api";

type Panel<T> = { data: T | null; loading: boolean; error: string | null };
const empty = { data: null, loading: false, error: null };

function usePanel<Args extends unknown[], T>(fetchData: (...args: [...Args, AbortSignal]) => Promise<T>) {
  const [state, setState] = useState<Panel<T>>(empty);
  const request = useRef<AbortController | null>(null);

  function reset(data: T | null = null) {
    request.current?.abort();
    setState({ ...empty, data });
  }

  async function requestPanel(keepData: boolean, args: Args): Promise<T | null> {
    request.current?.abort();
    const { signal } = request.current = new AbortController();
    setState(previous => ({ ...empty, data: keepData ? previous.data : null, loading: true }));
    try {
      const data = await fetchData(...args, signal);
      if (signal.aborted) return null;
      setState({ ...empty, data });
      return data;
    } catch (error) {
      if (!signal.aborted) {
        setState(previous => ({ ...previous, loading: false, error: error instanceof Error ? error.message : "Unable to load this panel." }));
      }
      return null;
    }
  }

  return { ...state, reset, load: (...args: Args) => requestPanel(false, args), keepDataWhileLoading: (...args: Args) => requestPanel(true, args) };
}

export function useExplorerPanels() {
  return {
    heatmap: usePanel((filters: PitchFilters, mode: HeatmapMode, signal: AbortSignal) => getPitchHeatmap(filters, mode, signal)),
    quality: usePanel((filters: PitchFilters, signal: AbortSignal) => getPitchDataQuality(filters, signal)),
    arsenal: usePanel((filters: PitchFilters, signal: AbortSignal) => getPitchSummary(filters, signal)),
  };
}
