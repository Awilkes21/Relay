import { useState } from "react";
import type { PeriodMetrics, PitcherCompareResponse } from "../api";
import { formatPitchType } from "../pitchTypes";
import { formatCoverageRate } from "../statcastLabels";

// An unthrown pitch has zero usage in a nonempty sample, but no outcome rate.
export function pitchUsage(metrics: PeriodMetrics, type: string) {
  if (!metrics.pitch_count) return null;
  const entry = metrics.pitch_usage[type];
  return entry ? entry.rate : 0;
}

const metrics = {
  usage: { name: "Usage", denominator: "Share of all matching pitches on each side." },
  whiff_rate_by_pitch_type: { name: "Whiffs / pitch", denominator: "Whiffs divided by pitches of that type, not swings." },
  zone_rate_by_pitch_type: { name: "Zone rate", denominator: "In-zone pitches divided by located pitches of that type." },
};
type Metric = keyof typeof metrics;

type ComparePitchRatesProps = {
  comparison: PitcherCompareResponse;
  pitchTypes: string[];
  labelA: string;
  labelB: string;
};

export function pointDifference(value: number | null | undefined, suffix = "") {
  if (value == null) return "-";
  const points = value * 100;
  const magnitude = Math.abs(points);
  if (magnitude > 0 && magnitude < 0.01) return (points > 0 ? "<+0.01" : ">-0.01") + suffix;
  return (points > 0 ? "+" : "") + points.toFixed(magnitude > 0 && magnitude < 0.1 ? 2 : 1) + suffix;
}

export default function ComparePitchRates({ comparison, pitchTypes, labelA, labelB }: ComparePitchRatesProps) {
  const [metric, setMetric] = useState<Metric>("usage");
  const a = comparison.period_a.metrics;
  const b = comparison.period_b.metrics;

  // Keep rows aligned when switching metrics or reversing the matchup.
  const rows = pitchTypes.map(type => {
    const usageA = pitchUsage(a, type);
    const usageB = pitchUsage(b, type);
    return {
      type,
      weight: Math.max(usageA ?? 0, usageB ?? 0),
      first: metric === "usage" ? usageA : a[metric][type],
      second: metric === "usage" ? usageB : b[metric][type],
      difference: metric === "usage" ? comparison.deltas.pitch_usage[type]?.rate : comparison.deltas[metric][type],
    };
  }).sort((left, right) => right.weight - left.weight || left.type.localeCompare(right.type));

  return (
    <div className="ledger-rates">
      <div className="ledger-rates-heading">
        <h3>By pitch</h3>
        <div className="compare-table-modes" role="group" aria-label="Pitch rate">
          {(Object.keys(metrics) as Metric[]).map(key => (
            <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}>
              {metrics[key].name}
            </button>
          ))}
        </div>
      </div>
      <table className="ledger-table ledger-rates-table" aria-label={metrics[metric].name + " by pitch type"}>
        <thead>
          <tr>
            <th scope="col">Pitch</th>
            <th scope="col" className="ledger-scale" aria-label="Scale from 0 to 100 percent">
              <span><span>0%</span><span>50%</span><span>100%</span></span>
            </th>
            <th scope="col" title={labelA}><span className="matchup-marker matchup-marker--a" aria-hidden="true" />P1<span className="sr-only">: {labelA}</span></th>
            <th scope="col" title={labelB}><span className="matchup-marker matchup-marker--b" aria-hidden="true" />P2<span className="sr-only">: {labelB}</span></th>
            <th scope="col" title="Period 2 minus Period 1 in percentage points">{"\u0394 pp"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ type, first, second, difference }) => (
            <tr key={type}>
              <th scope="row" title={formatPitchType(type)}>
                <span className="ledger-type-name">{formatPitchType(type)}</span>
                <span className="ledger-type-code" aria-hidden="true">{type}</span>
              </th>
              <td className="ledger-scale">
                <div className="ledger-bars" aria-hidden="true">
                  {[first, second].map((rate, i) => (
                    <span key={i} style={{ width: `${(rate ?? 0) * 100}%` }} />
                  ))}
                </div>
              </td>
              <td title={`${labelA}: ${a.pitch_usage[type]?.count ?? 0} thrown`}>{formatCoverageRate(first)}</td>
              <td title={`${labelB}: ${b.pitch_usage[type]?.count ?? 0} thrown`}>{formatCoverageRate(second)}</td>
              <td>{pointDifference(difference)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ledger-caption">{metrics[metric].denominator} Differences in percentage points.</p>
    </div>
  );
}
