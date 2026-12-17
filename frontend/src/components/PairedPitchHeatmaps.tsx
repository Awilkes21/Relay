import { useMemo } from "react";
import type { HeatmapMode, PitchHeatmapResponse } from "../api";
import PitchHeatmap, { HeatmapModeControls, prepareHeatmap } from "./PitchHeatmap";

type Period = {
  heatmap: PitchHeatmapResponse | null;
  title: string;
  dates: string;
  pitcherHand?: string | null;
};

export default function PairedPitchHeatmaps({ first, second, mode, isLoading, onModeChange, scope, error, onRetry }: {
  first: Period;
  second: Period;
  mode: HeatmapMode;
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
        <p role="status">{error}</p>
        {onRetry ? <button className="secondary-button compact-action-button" onClick={onRetry} type="button">Retry Heatmaps</button> : null}
      </div> : null}
      <div className="paired-heatmap-scope">{scope}</div>
      <div className="heatmap-tools">
        <HeatmapModeControls mode={mode} onChange={onModeChange} label="Mode for both heatmaps" />
        {peak > 0 ? <div className="heatmap-legend paired-heatmap-legend" role="group" aria-label="Shared color scale for both periods" title="Each map is weighted by its share of located pitches. Colors share one smoothed scale.">
          <span>Smoothed share</span><span>0%</span><span className="heatmap-gradient" aria-hidden="true" />
          <span>{(peak * 100).toFixed(1)}%</span>
        </div> : null}
      </div>
      <div className="comparison-panels">
        <PitchHeatmap collapsible={false} heatmap={heatmapA} mode={mode} isLoading={isLoading}
          pitcherHand={first.pitcherHand} title={first.title} subtitle={first.dates} preparedField={fieldA} sharedPeak={peak} />
        <PitchHeatmap collapsible={false} heatmap={heatmapB} mode={mode} isLoading={isLoading}
          pitcherHand={second.pitcherHand} title={second.title} subtitle={second.dates} preparedField={fieldB} sharedPeak={peak} />
      </div>
    </div>
  );
}
