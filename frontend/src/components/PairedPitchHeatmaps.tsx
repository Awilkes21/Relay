import { useMemo } from "react";
import type { HeatmapMode, PitchHeatmapResponse } from "../api";
import PitchHeatmap, { HeatmapLegend, HeatmapModeControls, heatmapRequestMessage, prepareHeatmap } from "./PitchHeatmap";

type Period = {
  heatmap: PitchHeatmapResponse | null;
  title: string;
  dates: string;
  pitcherHand?: string | null;
};

export default function PairedPitchHeatmaps({ first, second, mode, requestedMode, isLoading, onModeChange, scope, error, onRetry }: {
  first: Period;
  second: Period;
  mode: HeatmapMode;
  requestedMode?: HeatmapMode | null;
  isLoading: boolean;
  onModeChange: (mode: HeatmapMode) => void;
  scope: string;
  error?: string;
  onRetry?: () => void;
}) {
  const heatmapA = first.heatmap?.mode === mode ? first.heatmap : null;
  const heatmapB = second.heatmap?.mode === mode ? second.heatmap : null;
  const fieldA = useMemo(() => prepareHeatmap(heatmapA), [heatmapA]);
  const fieldB = useMemo(() => prepareHeatmap(heatmapB), [heatmapB]);
  const peak = Math.max(fieldA?.peak ?? 0, fieldB?.peak ?? 0);

  return (
    <div className="paired-heatmaps">
      {error ? <div className="error-banner paired-heatmap-error">
        <p role="status">{requestedMode ? `${heatmapRequestMessage(mode, requestedMode, Boolean(heatmapA && heatmapB), false)} ` : ""}{error}</p>
        {onRetry ? <button className="secondary-button compact-action-button" onClick={onRetry} type="button">Retry Heatmaps</button> : null}
      </div> : null}
      <div className="paired-heatmap-scope">{scope}</div>
      <div className="heatmap-tools">
        <HeatmapModeControls mode={mode} onChange={onModeChange} requestedMode={isLoading ? requestedMode : null} label="Mode for both heatmaps" />
        <HeatmapLegend peak={peak} paired />
      </div>
      {isLoading && requestedMode ? <p className="heatmap-request-note" role="status">{heatmapRequestMessage(mode, requestedMode, Boolean(heatmapA && heatmapB), true)}</p> : null}
      <div className="comparison-panels">
        <PitchHeatmap collapsible={false} heatmap={heatmapA} mode={mode} isLoading={isLoading}
          pitcherHand={first.pitcherHand} title={first.title} subtitle={first.dates} preparedField={fieldA} sharedPeak={peak} />
        <PitchHeatmap collapsible={false} heatmap={heatmapB} mode={mode} isLoading={isLoading}
          pitcherHand={second.pitcherHand} title={second.title} subtitle={second.dates} preparedField={fieldB} sharedPeak={peak} />
      </div>
    </div>
  );
}
