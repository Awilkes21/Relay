import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import Icon from "./Icon";
import { countLabel } from "../text";

export type TrendMetric = "velocity" | "spin" | "ivb" | "hb";

export type TrendDatum = {
  date: string;
  count: number;
  velocity: number | null;
  spin: number | null;
  ivb: number | null;
  hb: number | null;
};

export type TimeBucketMode = "game" | "month";

export type TimeSeriesPoint = {
  bucket: string;
  count: number;
  value: number | null;
};

export type TimeSeries = {
  key: string;
  label: string;
  color: string;
  dash?: string;
  methodology?: string;
  sampleLabel?: string;
  points: TimeSeriesPoint[];
};

export type TimeSeriesDomain = {
  min: number;
  max: number;
};

const chartHeight = 220;
const chartPadding = {
  top: 22,
  right: 24,
  bottom: 34,
  left: 48,
};
const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function nearestPlotIndex(event: MouseEvent<SVGSVGElement>, positions: number[]) {
  const transform = event.currentTarget.getScreenCTM();
  if (!transform || !positions.length) return null;
  const pointerX = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse()).x;
  return positions.reduce((nearest, position, index) =>
    Math.abs(position - pointerX) < Math.abs(positions[nearest] - pointerX) ? index : nearest, 0);
}

export const trendMetrics: TrendMetric[] = ["velocity", "spin", "ivb", "hb"];

function usePlotWidth(enabled = true, maxWidth = 720) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [width, setWidth] = useState(720);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.max(260, Math.min(maxWidth, entry.contentRect.width)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, maxWidth]);
  return { ref, width };
}

function formatNullableNumber(value: number | null, digits = 1) {
  return value === null ? "-" : value.toFixed(digits);
}

function formatTrendValue(value: number | null, digits = 1, unit = "") {
  if (value === null) return "-";
  if (unit === "%") return `${(value * 100).toFixed(digits)}%`;
  return `${value.toFixed(digits)}${unit ? ` ${unit}` : ""}`;
}

const spokenUnits: Record<string, string> = {
  mph: "miles per hour", rpm: "revolutions per minute", in: "inches", deg: "degrees", "%": "percent",
};

function spokenTrendValue(value: number, digits: number, unit: string) {
  return `${(unit === "%" ? value * 100 : value).toFixed(digits)} ${spokenUnits[unit] ?? unit}`.trim();
}

const inspectionInstructions = "Left and right arrow keys step through values. Home and End jump to the first and last value.";

function calendarPositions(dates: readonly string[], left: number, width: number) {
  const times = dates.map(date => Date.parse(date.length === 7 ? date + "-01" : date));
  const first = times[0] ?? 0;
  const span = (times.at(-1) ?? first) - first;
  return times.map((time, index) => left + width * (
    span > 0 && Number.isFinite(time) ? (time - first) / span :
      dates.length > 1 ? index / (dates.length - 1) : .5
  ));
}

export function formatBucketLabel(bucket: string, mode: TimeBucketMode, formatShortDate: (value: string) => string) {
  if (!bucket) return "-";
  if (mode === "game") return formatShortDate(bucket);
  const [year, month] = bucket.split("-");
  const monthIndex = Number(month) - 1;
  return `${monthNames[monthIndex] ?? month} ${year}`;
}

function metricConfig(metric: TrendMetric) {
  if (metric === "spin") return { label: "Spin", unit: "rpm", digits: 0, axisUnit: "rpm" };
  if (metric === "ivb") return { label: "IVB", unit: "in", digits: 1, axisUnit: "in" };
  if (metric === "hb") return { label: "HB", unit: "in", digits: 1, axisUnit: "in" };
  return { label: "Velocity", unit: "mph", digits: 1, axisUnit: "mph" };
}

export function TrendChart({
  data,
  metric,
  formatShortDate,
  isLarge = false,
  onToggleFocus,
  color,
}: {
  data: TrendDatum[];
  metric: TrendMetric;
  formatShortDate: (value: string) => string;
  isLarge?: boolean;
  onToggleFocus?: () => void;
  color?: string;
}) {
  const panelRef = useRef<HTMLElement | null>(null);
  const expandRef = useRef<HTMLButtonElement | null>(null);
  const restoreButtonFocus = useRef(false);
  const lastInspectedIndex = useRef<number | null>(null);
  const [hoveredPointIndex, setHoveredPointIndex] = useState<number | null>(null);
  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(null);
  const [keyboardReadout, setKeyboardReadout] = useState("");
  const instructionsId = useId();
  const config = metricConfig(metric);
  const points = data
    .map((datum, index) => ({ ...datum, index, value: datum[metric] }))
    .filter((datum): datum is TrendDatum & { index: number; value: number } => datum.value !== null);
  const values = points.map((point) => point.value);
  const { ref: plotRef, width: chartWidth } = usePlotWidth(points.length > 0, isLarge ? 960 : 720);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const paddedMin = values.length ? min - Math.max((max - min) * 0.12, metric === "spin" ? 30 : 0.5) : 0;
  const paddedMax = values.length ? max + Math.max((max - min) * 0.12, metric === "spin" ? 30 : 0.5) : 1;
  const ySpan = paddedMax - paddedMin || 1;
  const height = isLarge ? (chartWidth < 480 ? 300 : 340) : chartHeight;
  const plotWidth = chartWidth - chartPadding.left - chartPadding.right;
  const plotHeight = height - chartPadding.top - chartPadding.bottom;
  const positions = calendarPositions(data.map(datum => datum.date), chartPadding.left, plotWidth);

  function x(index: number) {
    return positions[index] ?? chartPadding.left;
  }

  function y(value: number) {
    return chartPadding.top + ((paddedMax - value) / ySpan) * plotHeight;
  }

  let previousHasValue = false;
  const path = data.map((datum, index) => {
    const value = datum[metric];
    if (value === null) {
      previousHasValue = false;
      return "";
    }
    const segment = `${previousHasValue ? "L" : "M"} ${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
    previousHasValue = true;
    return segment;
  }).join(" ");
  const latest = points.at(-1);
  const activePointIndex = hoveredPointIndex ?? selectedPointIndex;
  const isInspectingPoint = activePointIndex !== null;
  const inspectedPoint =
    activePointIndex === null ? latest : points[activePointIndex] ?? latest;
  const inspectedPointIndex =
    activePointIndex ?? points.length - 1;
  const labelX = inspectedPoint ? x(inspectedPoint.index) : chartWidth - chartPadding.right;
  const inspectedLabelAnchor = labelX < 110 ? "start" : labelX > chartWidth - 110 ? "end" : "middle";
  function inspectNearestPoint(event: MouseEvent<SVGSVGElement>) {
    const nearestIndex = nearestPlotIndex(event, points.map(point => x(point.index)));
    if (nearestIndex === null) return;
    lastInspectedIndex.current = nearestIndex;
    if (event.type === "click") selectPoint(nearestIndex);
    else setHoveredPointIndex(nearestIndex);
  }

  function selectPoint(index: number) {
    lastInspectedIndex.current = index;
    setHoveredPointIndex(null);
    setSelectedPointIndex(index);
    announcePoint(points[index]);
  }

  function announcePoint(point: typeof points[number]) {
    setKeyboardReadout(`${formatShortDate(point.date)}: ${spokenTrendValue(point.value, config.digits, config.unit)}. ${countLabel(point.count, "pitch")} thrown; measured count unavailable.`);
  }

  useEffect(() => {
    setHoveredPointIndex(null);
    setSelectedPointIndex(null);
    lastInspectedIndex.current = null;
    setKeyboardReadout("");
  }, [data, metric]);

  useEffect(() => {
    if (!isLarge && !restoreButtonFocus.current) return;
    const frame = window.requestAnimationFrame(() => {
      if (isLarge) {
        panelRef.current?.scrollIntoView({ behavior: "instant", block: "center" });
        plotRef.current?.focus({ preventScroll: true });
      } else {
        restoreButtonFocus.current = false;
        expandRef.current?.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isLarge, plotRef]);

  function toggleFocus() {
    if (isLarge) restoreButtonFocus.current = true;
    else setSelectedPointIndex(lastInspectedIndex.current);
    setHoveredPointIndex(null);
    onToggleFocus?.();
  }

  return (
    <section
      className={isLarge ? "chart-panel profile-trend-panel profile-trend-panel--large" : "chart-panel profile-trend-panel"}
      ref={panelRef}
      onKeyDown={event => {
        if (event.key !== "Escape" || !isLarge || event.defaultPrevented) return;
        event.preventDefault();
        toggleFocus();
      }}
    >
      <div className="chart-heading">
        <div>
          <h3>{config.label} ({config.unit})</h3>
          <p>{points.length ? isInspectingPoint ? "Selected game" : "Latest measured game" : "No measured games"}</p>
        </div>
        {inspectedPoint ? (
          <div className="profile-trend-stat">
            <span>{formatShortDate(inspectedPoint.date)}</span>
            <strong>{formatNullableNumber(inspectedPoint.value, config.digits)} {config.unit}</strong>
            <em title="All selected-type pitches in this game; some may lack this measurement.">{countLabel(inspectedPoint.count, "pitch")}</em>
          </div>
        ) : null}
        {onToggleFocus && (points.length > 1 || isLarge) ? (
          <button
            aria-expanded={isLarge}
            aria-label={isLarge ? `Collapse ${config.label} trend chart` : `Expand ${config.label} trend chart`}
            className="icon-action-button profile-trend-expand-button"
            ref={expandRef}
            onClick={toggleFocus}
            title={isLarge ? "Collapse chart" : "Expand chart"}
            type="button"
          >
            <Icon name={isLarge ? "minimize" : "maximize"} />
          </button>
        ) : null}
      </div>
      <span className="sr-only" id={instructionsId}>{inspectionInstructions}</span>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{keyboardReadout}</span>
      {points.length === 0 ? <p className="inline-note">No {config.label.toLowerCase()} measurements for this pitch in the selected season.</p> : null}
      {points.length === 1 ? <p className="inline-note">One measured game; no between-game trend available.</p> : null}
      {points.length > 0 ? <svg
        className="profile-trend-chart"
        ref={plotRef}
        aria-label={`${config.label} by game, ${countLabel(points.length, "measured game")}`}
        aria-describedby={instructionsId}
        tabIndex={points.length ? 0 : undefined}
        onFocus={event => {
          if (event.target !== event.currentTarget) return;
          setHoveredPointIndex(null);
          announcePoint(points[selectedPointIndex ?? points.length - 1]);
        }}
        onBlur={event => { if (event.target === event.currentTarget) setKeyboardReadout(""); }}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const current = activePointIndex ?? points.length - 1;
          const next = event.key === "Home" ? 0 : event.key === "End" ? points.length - 1 : Math.max(0, Math.min(points.length - 1, current + (event.key === "ArrowLeft" ? -1 : 1)));
          selectPoint(next);
        }}
        onPointerLeave={() => setHoveredPointIndex(null)}
        onPointerMove={(event: PointerEvent<SVGSVGElement>) => { if (event.pointerType !== "touch") inspectNearestPoint(event); }}
        onClick={inspectNearestPoint}
        role="img"
        viewBox={`0 0 ${chartWidth} ${height}`}
      >
        <line className="profile-trend-axis" x1={chartPadding.left} x2={chartPadding.left} y1={chartPadding.top} y2={height - chartPadding.bottom} />
        <line className="profile-trend-axis" x1={chartPadding.left} x2={chartWidth - chartPadding.right} y1={height - chartPadding.bottom} y2={height - chartPadding.bottom} />
        {points.length > 1 ? <path className="profile-trend-line" d={path} style={color ? { stroke: color } : undefined} /> : null}
        {isInspectingPoint && inspectedPoint && inspectedPointIndex >= 0 ? (
          <line
            className="profile-trend-guide"
            x1={x(inspectedPoint.index)}
            x2={x(inspectedPoint.index)}
            y1={chartPadding.top}
            y2={height - chartPadding.bottom}
          />
        ) : null}
        {points.map((point, index) => (
          <circle
            className={isInspectingPoint && index === inspectedPointIndex ? "profile-trend-point is-active" : "profile-trend-point"}
            cx={x(point.index)}
            cy={y(point.value)}
            key={point.date}
            onBlur={() => setHoveredPointIndex(null)}
            onFocus={() => setHoveredPointIndex(index)}
            r={isInspectingPoint && index === inspectedPointIndex ? "5" : "4"}
            tabIndex={-1}
            style={color ? { fill: color } : undefined}
          >
            <title>{formatShortDate(point.date)}: {formatTrendValue(point.value, config.digits, config.unit)}; {countLabel(point.count, "pitch")} total, measured count unavailable.</title>
          </circle>
        ))}
        {points.length > 0 ? (
          <>
            <text className="profile-trend-label" x={chartPadding.left} y={16}>
              {formatNullableNumber(paddedMax, config.digits)} {config.axisUnit}
            </text>
            <text className="profile-trend-label" x={chartPadding.left} y={height - chartPadding.bottom - 8}>
              {formatNullableNumber(paddedMin, config.digits)} {config.axisUnit}
            </text>
            <text
              className="profile-trend-label profile-trend-label--date"
              textAnchor={inspectedLabelAnchor}
              x={labelX}
              y={height - 7}
            >
              {inspectedPoint ? formatShortDate(inspectedPoint.date) : formatShortDate(points.at(-1)!.date)}
            </text>
          </>
        ) : null}
      </svg> : null}
    </section>
  );
}

export function TimeSeriesChart({
  title,
  subtitle,
  series,
  buckets,
  bucketMode,
  unit,
  digits = 1,
  formatShortDate,
  yDomain,
  onInspectedBucketChange,
}: {
  title: string;
  subtitle: string;
  series: TimeSeries[];
  buckets: string[];
  bucketMode: TimeBucketMode;
  unit: string;
  digits?: number;
  formatShortDate: (value: string) => string;
  yDomain?: TimeSeriesDomain;
  onInspectedBucketChange?: (bucket: string) => void;
}) {
  const [hoveredBucketIndex, setHoveredBucketIndex] = useState<number | null>(null);
  const [selectedBucketIndex, setSelectedBucketIndex] = useState<number | null>(null);
  const [keyboardReadout, setKeyboardReadout] = useState("");
  const instructionsId = useId();
  useEffect(() => {
    setHoveredBucketIndex(null);
    setSelectedBucketIndex(null);
    setKeyboardReadout("");
  }, [buckets]);
  const measuredPoints = series.flatMap(line => line.points.filter(point => point.value !== null));
  const measuredBuckets = new Set(measuredPoints.map(point => point.bucket));
  const values = measuredPoints.map(point => point.value!);
  const { ref: plotRef, width: chartWidth } = usePlotWidth(values.length > 0);
  const activeBucketIndex = hoveredBucketIndex ?? selectedBucketIndex;
  const latestBucketIndex = buckets.reduce((latest, bucket, index) => measuredBuckets.has(bucket) ? index : latest, -1);
  const inspectedBucketIndex = activeBucketIndex ?? latestBucketIndex;
  const inspectedBucket = buckets[inspectedBucketIndex] ?? "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const isRateMetric = unit === "%";
  const paddedMin = values.length
    ? yDomain
      ? yDomain.min
      : isRateMetric
        ? Math.max(0, min - 0.05)
        : min - Math.max((max - min) * 0.12, 0.5)
    : 0;
  const paddedMax = values.length
    ? yDomain
      ? yDomain.max
      : isRateMetric
        ? Math.min(1, max + 0.05)
        : max + Math.max((max - min) * 0.12, 0.5)
    : 1;
  const ySpan = paddedMax - paddedMin || 1;
  const plotWidth = chartWidth - chartPadding.left - chartPadding.right;
  const plotHeight = chartHeight - chartPadding.top - chartPadding.bottom;
  const positions = calendarPositions(buckets, chartPadding.left, plotWidth);
  const bucketIndexes = new Map(buckets.map((bucket, index) => [bucket, index]));

  function x(index: number) {
    return positions[index] ?? chartPadding.left;
  }

  function y(value: number) {
    return chartPadding.top + ((paddedMax - value) / ySpan) * plotHeight;
  }

  function inspectNearestBucket(event: MouseEvent<SVGSVGElement>) {
    const nearestIndex = nearestPlotIndex(event, positions);
    if (nearestIndex === null) return;
    if (event.type === "click") selectBucket(nearestIndex);
    else setHoveredBucketIndex(nearestIndex);
  }

  function pointForBucket(line: TimeSeries, bucket: string) {
    return line.points.find((point) => point.bucket === bucket);
  }

  function selectBucket(index: number) {
    setHoveredBucketIndex(null);
    setSelectedBucketIndex(index);
    announceBucket(buckets[index]);
  }

  function announceBucket(bucket: string) {
    setKeyboardReadout([
      formatBucketLabel(bucket, bucketMode, formatShortDate),
      ...series.map(line => {
        const point = pointForBucket(line, bucket);
        if (point?.value == null) return `${line.label}: no measurement`;
        const value = spokenTrendValue(point.value, digits, unit);
        return `${line.label}: ${value}${line.sampleLabel ? `, based on ${countLabel(point.count, line.sampleLabel)}` : ""}`;
      }),
    ].join(". "));
  }

  function linePath(line: TimeSeries) {
    let previousHasValue = false;
    return buckets.map((bucket, index) => {
      const value = pointForBucket(line, bucket)?.value;
      if (value === null || value === undefined) {
        previousHasValue = false;
        return "";
      }
      const segment = `${previousHasValue ? "L" : "M"} ${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
      previousHasValue = true;
      return segment;
    }).join(" ");
  }

  useEffect(() => {
    onInspectedBucketChange?.(inspectedBucket);
  }, [inspectedBucket, onInspectedBucketChange]);

  return (
    <section className="chart-panel profile-time-chart">
      <div className="chart-heading profile-time-chart-heading">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        {values.length ? <div className="profile-time-inspector">
          <span>{formatBucketLabel(inspectedBucket, bucketMode, formatShortDate)}</span>
          <div>
            {series.map((line) => {
              const point = pointForBucket(line, inspectedBucket);
              return (
                <em key={line.key} title={`${line.methodology ?? "Average of available measurements; pitch count may include missing measurements."} Sample: ${countLabel(point?.count ?? 0, line.sampleLabel ?? "pitch")}.`}>
                  <svg className="profile-time-key" viewBox="0 0 24 8" aria-hidden="true" focusable="false">
                    <line x1="0" y1="4" x2="24" y2="4" stroke={line.color} strokeWidth="2" strokeDasharray={line.dash} />
                  </svg>
                  {line.label}: {formatTrendValue(point?.value ?? null, digits, unit)}
                </em>
              );
            })}
          </div>
        </div> : null}
      </div>
      <span className="sr-only" id={instructionsId}>{inspectionInstructions}</span>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{keyboardReadout}</span>
      {values.length === 0 ? <p className="inline-note">No {title.toLowerCase()} observations for this selection.</p> : null}
      {measuredBuckets.size === 1 ? <p className="inline-note">One observed period; no between-period trend available.</p> : null}
      {values.length > 0 ? <svg
        className="profile-time-series-chart"
        ref={plotRef}
        aria-label={`${title} by ${bucketMode}, ${countLabel(measuredBuckets.size, "observed period")}`}
        aria-describedby={instructionsId}
        tabIndex={buckets.length ? 0 : undefined}
        onFocus={event => {
          if (event.target !== event.currentTarget) return;
          setHoveredBucketIndex(null);
          announceBucket(buckets[selectedBucketIndex ?? latestBucketIndex]);
        }}
        onBlur={event => { if (event.target === event.currentTarget) setKeyboardReadout(""); }}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? buckets.length - 1 : Math.max(0, Math.min(buckets.length - 1, inspectedBucketIndex + (event.key === "ArrowLeft" ? -1 : 1)));
          selectBucket(next);
        }}
        onPointerLeave={() => setHoveredBucketIndex(null)}
        onPointerMove={event => { if (event.pointerType !== "touch") inspectNearestBucket(event); }}
        onClick={inspectNearestBucket}
        role="img"
        viewBox={`0 0 ${chartWidth} ${chartHeight}`}
      >
        <line className="profile-trend-axis" x1={chartPadding.left} x2={chartPadding.left} y1={chartPadding.top} y2={chartHeight - chartPadding.bottom} />
        <line className="profile-trend-axis" x1={chartPadding.left} x2={chartWidth - chartPadding.right} y1={chartHeight - chartPadding.bottom} y2={chartHeight - chartPadding.bottom} />
        {activeBucketIndex !== null ? (
          <line
            className="profile-trend-guide"
            x1={x(inspectedBucketIndex)}
            x2={x(inspectedBucketIndex)}
            y1={chartPadding.top}
            y2={chartHeight - chartPadding.bottom}
          />
        ) : null}
        {series.map((line) => (
          <g key={line.key}>
            <path className="profile-time-series-line" d={linePath(line)} style={{ stroke: line.color }} strokeDasharray={line.dash} />
            {line.points.map(point => {
              const index = bucketIndexes.get(point.bucket);
              return point.value !== null && index !== undefined ? (
                <circle
                  className={index === activeBucketIndex ? "profile-trend-point is-active" : "profile-trend-point"}
                  cx={x(index)}
                  cy={y(point.value)}
                  key={point.bucket}
                  r={index === activeBucketIndex ? "4.8" : "3.5"}
                  style={{ fill: line.color }}
                >
                  <title>{line.label}, {formatBucketLabel(point.bucket, bucketMode, formatShortDate)}: {formatTrendValue(point.value, digits, unit)}; {countLabel(point.count, line.sampleLabel ?? "pitch")}.</title>
                </circle>
              ) : null;
            })}
          </g>
        ))}
        {values.length > 0 ? (
          <>
            <text className="profile-trend-label" x={chartPadding.left} y={16}>
              {formatTrendValue(paddedMax, digits, unit)}
            </text>
            <text className="profile-trend-label" textAnchor="end" x={chartPadding.left - 5} y={chartHeight - chartPadding.bottom}>
              {formatTrendValue(paddedMin, digits, unit)}
            </text>
            <text className="profile-trend-label profile-trend-label--date" textAnchor="end" x={chartWidth - chartPadding.right} y={chartHeight - 7}>
              {formatBucketLabel(inspectedBucket, bucketMode, formatShortDate)}
            </text>
          </>
        ) : null}
      </svg> : null}
    </section>
  );
}
