import type { CachedPitcher, CacheMetadataResponse } from "../api";
import PitcherIndex from "../components/PitcherIndex";
import CoverageMatrix, { type CoverageReturn } from "../components/CoverageMatrix";
import { formatPitchTypeWithCode } from "../pitchTypes";
import { formatCoverageRate } from "../statcastLabels";

type DataViewProps = {
  cacheMetadata: CacheMetadataResponse | null;
  formatDate: (value: string | null | undefined) => string;
  hidden: boolean;
  isRefreshing: boolean;
  onOpenPitcher: (pitcher: CachedPitcher, view: "profile" | "explorer" | "compare") => void;
  pins: number[];
  onTogglePin: (id: number) => void;
  onRefresh: () => void;
  pitcherIndexUnavailable: boolean;
  pitchers: CachedPitcher[];
  onOpenPitcherSeason: (pitcher: CachedPitcher, season: string) => void;
  onOpenTeamSeason: (team: string, season: string) => void;
  coverageRevision: number;
  coverageReturn: CoverageReturn | null;
  onLeaveCoverage: (scope: CoverageReturn) => void;
  metadataError: string | null;
};

function formatBytes(value: number | null | undefined) {
  if (value == null) return "-";
  const units = ["B", "KiB", "MiB", "GiB"];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

const count = (value: number | null | undefined) => value?.toLocaleString() ?? "-";

export default function DataView({
  cacheMetadata,
  formatDate,
  hidden,
  isRefreshing,
  onOpenPitcher,
  pins,
  onTogglePin,
  onRefresh,
  pitcherIndexUnavailable,
  pitchers,
  onOpenPitcherSeason,
  onOpenTeamSeason,
  coverageRevision,
  coverageReturn,
  onLeaveCoverage,
  metadataError,
}: DataViewProps) {
  const seasons = cacheMetadata?.seasons ?? [];
  const pitchTypes = cacheMetadata?.pitch_types ?? [];
  const qualityMetrics = cacheMetadata?.data_quality.metrics ?? [];
  const updatedAt = cacheMetadata?.manifest?.generated_at;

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

      {metadataError ? <p className="error-banner" role="status">{metadataError}</p> : null}
      {!cacheMetadata && !metadataError && isRefreshing ? <p className="route-pending-status" role="status">Loading snapshot details...</p> : null}
      {cacheMetadata ? <dl className="coverage-facts">
        <div><dt>Pitches</dt><dd>{count(cacheMetadata?.pitch_count)}</dd></div>
        <div><dt>Pitchers</dt><dd>{count(cacheMetadata?.pitcher_count)}</dd></div>
        <div><dt>Game dates</dt><dd>{cacheMetadata?.first_game_date && cacheMetadata.last_game_date ? `${formatDate(cacheMetadata.first_game_date)} to ${formatDate(cacheMetadata.last_game_date)}` : "-"}</dd></div>
        <div><dt>Seasons</dt><dd>{seasons.join(", ") || "-"}</dd></div>
      </dl> : null}

      <CoverageMatrix pitchers={pitchers} pitchersUnavailable={pitcherIndexUnavailable} pitchersLoading={isRefreshing}
        revision={coverageRevision} returnTo={coverageReturn} onLeave={onLeaveCoverage}
        onPitcher={onOpenPitcherSeason} onTeam={onOpenTeamSeason} />

      <section className="coverage-quality" aria-labelledby="coverage-quality-title">
        <h3 id="coverage-quality-title">Field completeness</h3>
        {qualityMetrics.length ? (
          <div className="table-wrap">
            <table className="mini-table coverage-quality-table" aria-labelledby="coverage-quality-title">
              <thead><tr><th scope="col">Metric</th><th scope="col">Available</th><th scope="col">Missing</th><th scope="col">Sample</th></tr></thead>
              <tbody>{qualityMetrics.map((metric) => (
                <tr key={metric.key}>
                  <th scope="row">{metric.label}</th>
                  <td>{count(metric.available_count)} <span>({formatCoverageRate(metric.available_rate)})</span></td>
                  <td>{count(metric.missing_count)} <span>({formatCoverageRate(metric.missing_rate)})</span></td>
                  <td>{count(metric.denominator_count)} <span>{metric.denominator === "balls_in_play" ? "balls in play" : "pitches"}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="inline-note">{isRefreshing ? "Loading field completeness..." : "Field completeness is unavailable."}</p>}
      </section>

      <details className="profile-methodology coverage-metadata">
        <summary>Snapshot details</summary>
        <dl>
          <div><dt>Pitch types</dt><dd>{pitchTypes.map(formatPitchTypeWithCode).join(", ") || "-"}</dd></div>
          <div><dt>Dataset size</dt><dd>{formatBytes(cacheMetadata?.file_size_bytes)}</dd></div>
          <div><dt>Snapshot generated</dt><dd>{updatedAt ? <time dateTime={updatedAt}>{formatDate(updatedAt.slice(0, 10))}</time> : "-"}</dd></div>
        </dl>
      </details>

      <PitcherIndex
        pitchers={pitchers}
        loading={isRefreshing}
        unavailable={pitcherIndexUnavailable}
        pins={pins}
        onTogglePin={onTogglePin}
        onOpen={onOpenPitcher}
      />
    </section>
  );
}
