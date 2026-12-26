import { useMemo } from "react";
import { formatPitchTypeWithCode, pitchColor } from "../pitchTypes";
import { countLabel } from "../text";
import distributions from "../velocity-reference.json";
import type { velocityRank } from "../velocityReference";

type Rank = ReturnType<typeof velocityRank>;
const reference: Record<string, Record<string, number[][]>> = distributions;

export function VelocityRank({ rank }: { rank: Rank }) {
  if (!rank) return <span className="velocity-rank" title="No qualifying MLB velocity reference">-</span>;
  return (
    <span className="velocity-rank" title={`MLB velocity percentile: ${rank.percentile} of 100, ${countLabel(rank.total, "pitcher")} in the reference`}>
      <span className="profile-rank-scale" aria-hidden="true">
        <i style={{ left: `${rank.percentile}%` }} />
      </span>
      <strong>{rank.percentile}</strong>
      <small> (n={rank.total})</small>
    </span>
  );
}

// Reference speeds are sorted, in tenths of a mph. Keep that precision for
// both center observations; only the histogram groups them into half-mph bins.
function distribution(bins: number[][], total: number, speed: number) {
  const min = Math.floor(Math.min(bins[0][0], speed) / 10);
  const max = Math.floor(Math.max(bins[bins.length - 1][0], speed) / 10) + 1;
  const counts = Array<number>((max - min) * 2).fill(0);
  const lower = Math.floor((total - 1) / 2);
  const upper = Math.floor(total / 2);
  let cumulative = 0;
  let median = 0;
  for (const [value, count] of bins) {
    if (cumulative <= lower && lower < cumulative + count) median += value / 2;
    if (cumulative <= upper && upper < cumulative + count) median += value / 2;
    counts[Math.floor((value - min * 10) / 5)] += count;
    cumulative += count;
  }
  return { min, max, counts, median, peak: Math.max(...counts) };
}

function mph(tenths: number) {
  return `${(tenths / 10).toFixed(Number.isInteger(tenths) ? 1 : 2)} mph`;
}

export default function ProfileVelocityReference({ season, pitchType, count, velocity, rank }: {
  season: string;
  pitchType: string;
  count: number;
  velocity: number | null;
  rank: Rank;
}) {
  const speed = velocity === null ? null : Math.round(velocity * 10);
  const bins = reference[season]?.[pitchType];
  const data = useMemo(() => rank && speed !== null && bins?.length
    ? distribution(bins, rank.total, speed)
    : null, [bins, rank, speed]);
  const pitch = formatPitchTypeWithCode(pitchType);
  if (!rank || !data || speed === null) {
    return (
      <p className="profile-no-reference">
        <strong>{pitch}</strong> {count < 30
          ? `No MLB velocity percentile: ${countLabel(count, "pitch")} (30 required).`
          : speed === null ? "No measured velocity." : `No qualifying MLB velocity reference for ${season}.`}
      </p>
    );
  }
  const { min, max, counts, median, peak } = data;
  const delta = speed - median;
  const position = (value: number) => `${(value / 10 - min) / (max - min) * 100}%`;
  const color = pitchColor(pitchType);
  return (
    <div className="profile-reference" role="group" aria-label={`${pitch} velocity reference`}>
      <dl>
        <div>
          <dt><i style={{ background: color }} />{pitch}</dt>
          <dd>{mph(speed)}</dd>
        </div>
        <div>
          <dt><i className="profile-median-key" />MLB median</dt>
          <dd>{mph(median)}</dd>
        </div>
        <div>
          <dt>vs. median</dt>
          <dd>{delta > 0 ? "+" : ""}{mph(delta)}</dd>
        </div>
        <div>
          <dt>MLB percentile</dt>
          <dd>{rank.percentile} <small>of 100</small></dd>
        </div>
      </dl>
      <figure>
        <figcaption>{season} MLB {pitchType} velocity <span>{countLabel(rank.total, "pitcher")}</span></figcaption>
        <div className="profile-histogram" role="img"
          aria-label={`Distribution of average velocities in 0.5 mph bins, ${min} to ${max} mph. ${pitch} ${mph(speed)}, MLB median ${mph(median)}.`}>
          {counts.map((n, i) => (
            <span key={i} title={`${(min + i / 2).toFixed(1)} to ${(min + i / 2 + 0.4).toFixed(1)} mph: ${countLabel(n, "pitcher")}`}>
              <i style={{ height: `${n / peak * 100}%` }} />
            </span>
          ))}
          <i className="profile-median-line" style={{ left: position(median) }} />
          <i className="profile-speed-line" style={{ left: position(speed), color }} />
        </div>
        <div className="profile-histogram-axis" aria-hidden="true">
          <span>{min}</span><span>{(min + max) / 2} mph</span><span>{max}</span>
        </div>
      </figure>
    </div>
  );
}
