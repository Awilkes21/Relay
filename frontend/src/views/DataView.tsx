import { useMemo, useState } from "react";
import type { CachedPitcher, CacheMetadataResponse } from "../api";
import { countLabel } from "../text";

type DataViewProps = {
  cacheMetadata: CacheMetadataResponse | null;
  formatDate: (value: string | null | undefined) => string;
  formatPersonName: (value: string | null | undefined) => string;
  hidden: boolean;
  isRefreshing: boolean;
  onOpenPitcherProfile: (pitcher: CachedPitcher) => void;
  onRefresh: () => void;
  pitcherError: string | null;
  pitchers: CachedPitcher[];
};

function formatBytes(value: number | null | undefined) {
  if (!value) return "-";
  const units = ["B", "KB", "MB", "GB"];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatQualityRate(value: number | null | undefined) {
  if (value === null || value === undefined) return "-";
  const percent = value * 100;
  if (percent === 0 || percent === 100) return `${percent.toFixed(0)}%`;
  if (percent < 0.1) return "<0.1%";
  if (percent > 99.9) return ">99.9%";
  if (percent < 1 || percent > 99) return `${percent.toFixed(1)}%`;
  return `${percent.toFixed(0)}%`;
}

function denominatorLabel(denominator: string, count: number) {
  if (denominator === "balls_in_play") return countLabel(count, "ball in play", "balls in play");
  return countLabel(count, "pitch");
}

function DataView({
  cacheMetadata,
  formatDate,
  formatPersonName,
  hidden,
  isRefreshing,
  onOpenPitcherProfile,
  onRefresh,
  pitcherError,
  pitchers,
}: DataViewProps) {
  const [pitcherQuery, setPitcherQuery] = useState("");
  const normalizedPitcherQuery = pitcherQuery.trim().toLowerCase();
  const filteredPitchers = useMemo(
    () =>
      [...pitchers]
        .sort((a, b) => b.pitch_count - a.pitch_count)
        .filter((pitcher) => {
          if (!normalizedPitcherQuery) return true;
          const rawName = pitcher.player_name.toLowerCase();
          const displayName = formatPersonName(pitcher.player_name).toLowerCase();
          return rawName.includes(normalizedPitcherQuery) || displayName.includes(normalizedPitcherQuery);
        })
        .slice(0, 12),
    [formatPersonName, normalizedPitcherQuery, pitchers],
  );
  const seasons = cacheMetadata?.seasons ?? [];
  const pitchTypes = cacheMetadata?.pitch_types ?? [];
  const qualityMetrics = cacheMetadata?.data_quality.metrics ?? [];
  const updatedAt = cacheMetadata?.manifest?.generated_at
    ? new Date(cacheMetadata.manifest.generated_at).toLocaleString()
    : "-";

  return (
    <section className="page-section data-view" hidden={hidden} aria-labelledby="data-view-title">
      <div className="section-heading">
        <div>
          <h2 id="data-view-title">Data coverage</h2>
          <p>Statcast seasons, pitch types, and field availability.</p>
        </div>
        <button className="secondary-button" disabled={isRefreshing} onClick={onRefresh} type="button">
          {isRefreshing ? "Refreshing..." : "Refresh coverage"}
        </button>
      </div>

      {pitcherError ? (
        <div className="error-banner" role="alert">
          {import.meta.env.DEV ? pitcherError : "Data coverage could not be refreshed. Please try again."}
        </div>
      ) : null}

      <section className="data-overview-grid" aria-label="Coverage overview">
        <div className="metric-card">
          <span>Pitches</span>
          <strong>{(cacheMetadata?.pitch_count ?? 0).toLocaleString()}</strong>
        </div>
        <div className="metric-card">
          <span>Pitchers</span>
          <strong>{(cacheMetadata?.pitcher_count ?? pitchers.length).toLocaleString()}</strong>
        </div>
        <div className="metric-card">
          <span>Date range</span>
          <strong>{formatDate(cacheMetadata?.first_game_date)} to {formatDate(cacheMetadata?.last_game_date)}</strong>
        </div>
        <div className="metric-card">
          <span>Dataset size</span>
          <strong>{formatBytes(cacheMetadata?.file_size_bytes)}</strong>
        </div>
      </section>

      <section className="data-layout data-layout--single">
        <section className="chart-panel data-cache-panel">
          <div className="chart-heading">
            <div>
              <h3>Dataset details</h3>
            </div>
          </div>
          <div className="data-chip-list" aria-label="Seasons">
            {seasons.length ? seasons.map((season) => <span key={season}>{season}</span>) : <span>No seasons available</span>}
          </div>
          <div className="data-cache-facts">
            <div>
              <span>Seasons</span>
              <strong>{seasons.length.toLocaleString()}</strong>
            </div>
            <div>
              <span>Last updated</span>
              <strong>{updatedAt}</strong>
            </div>
            <div>
              <span>Pitch types</span>
              <strong>{pitchTypes.length ? pitchTypes.join(", ") : "-"}</strong>
            </div>
          </div>
        </section>

      </section>

      <section className="chart-panel data-quality-panel">
        <div className="chart-heading">
          <div>
            <h3>Field completeness</h3>
          </div>
        </div>
        <div className="data-quality-grid">
          {qualityMetrics.length ? (
            qualityMetrics.map((metric) => (
              <div className="data-quality-card" key={metric.key}>
                <span>{metric.label}</span>
                <strong>{formatQualityRate(metric.available_rate)}</strong>
                <small>
                  {metric.available_count.toLocaleString()} of {denominatorLabel(metric.denominator, metric.denominator_count)} available
                </small>
                <small>{formatQualityRate(metric.missing_rate)} missing</small>
              </div>
            ))
          ) : (
            <div className="empty-state">
              <p>Field completeness is unavailable.</p>
            </div>
          )}
        </div>
      </section>

      <section className="chart-panel data-pitcher-panel">
        <div className="chart-heading">
          <div>
            <h3>Pitchers</h3>
          </div>
          <label className="data-pitcher-search">
            <span>Search pitchers</span>
            <input
              onChange={(event) => setPitcherQuery(event.target.value)}
              placeholder="Tarik Skubal"
              type="search"
              value={pitcherQuery}
            />
          </label>
        </div>
        <div className="data-pitcher-list">
          {filteredPitchers.length ? (
            filteredPitchers.map((pitcher) => (
              <div className="data-pitcher-row" key={pitcher.pitcher}>
                <div>
                  <strong>{formatPersonName(pitcher.player_name)}</strong>
                  <span>
                    {countLabel(pitcher.pitch_count, "pitch")} | {formatDate(pitcher.first_game_date)} to {formatDate(pitcher.last_game_date)}
                  </span>
                </div>
                <button
                  aria-label={`View profile for ${formatPersonName(pitcher.player_name)}`}
                  className="secondary-button"
                  onClick={() => onOpenPitcherProfile(pitcher)}
                  type="button"
                >
                  View profile
                </button>
              </div>
            ))
          ) : (
            <div className="empty-state">
              <p>{normalizedPitcherQuery ? "No pitchers match your search." : "No pitchers available."}</p>
            </div>
          )}
        </div>
      </section>
    </section>
  );
}

export default DataView;
