import { useEffect, useState } from "react";
import { getPitchFilterOptions, type PitchFilterOptions } from "./api";

type OptionsRequest = {
  promise: Promise<PitchFilterOptions>;
  controller: AbortController | null;
  listeners: number;
};

// One comparison has at most two pitchers. Eviction drops reuse, not active callers.
const MAX_PITCHERS = 2;

export function createComparisonOptionsLoader() {
  const requests = new Map<string, OptionsRequest>();

  function start(pitcher_id: string): OptionsRequest {
    const controller = new AbortController();
    const promise = getPitchFilterOptions({ pitcher_id, pitcher_name: "" }, controller.signal);
    const request: OptionsRequest = { promise, controller, listeners: 0 };
    promise.then(
      () => { request.controller = null; },
      () => { if (requests.get(pitcher_id) === request) requests.delete(pitcher_id); },
    );
    return request;
  }

  return function load(id: number | string, signal?: AbortSignal): Promise<PitchFilterOptions> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const key = String(id);
    const request = requests.get(key) ?? start(key);
    requests.delete(key);
    requests.set(key, request);
    if (requests.size > MAX_PITCHERS) requests.delete(requests.keys().next().value!);
    if (!request.controller) return request.promise;

    // Only the last listener can cancel the underlying fetch.
    request.listeners++;
    return new Promise((resolve, reject) => {
      function cancel() {
        if (--request.listeners === 0 && request.controller) {
          if (requests.get(key) === request) requests.delete(key);
          request.controller.abort();
        }
        reject(signal?.reason);
      }
      signal?.addEventListener("abort", cancel, { once: true });
      request.promise.then(resolve, reject).finally(() => signal?.removeEventListener("abort", cancel));
    });
  };
}

type Loader = ReturnType<typeof createComparisonOptionsLoader>;

export function useComparisonOptions(id: number | undefined, empty: PitchFilterOptions, load: Loader) {
  const [loaded, setLoaded] = useState<{ id: number; data: PitchFilterOptions; load: Loader }>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    load(id, controller.signal)
      .then(data => { if (!controller.signal.aborted) setLoaded({ id, data, load }); })
      .catch(() => { if (!controller.signal.aborted) setLoaded(undefined); });
    return () => controller.abort();
  }, [id, load]);
  return loaded && loaded.id === id && loaded.load === load ? loaded.data : empty;
}
