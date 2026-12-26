import { createContext, useContext, useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import Icon from "./Icon";
import { countLabel } from "../text";

export type TrendMetric = "velocity" | "spin" | "ivb" | "hb";

export type TimeBucket = {
  key: string;
  date: string;
  label: string;
};

export type TrendDatum = {
  bucket: TimeBucket;
  count: number;
  velocity: number | null;
  spin: number | null;
  ivb: number | null;
  hb: number | null;
};

export type TimeBucketMode = "game" | "month";

export type TimeSeriesPoint = {
  count: number;
  value: number | null;
};

export type TimeSeries = {
  key: string;
  code?: string;
  label: string;
  color: string;
  dash?: string;
  methodology?: string;
  sampleLabel?: string;
  // One point per calendar bucket, including nulls for gaps.
  points: TimeSeriesPoint[];
};

export type TimeSeriesDomain = {
  min: number;
  max: number;
};

const chartHeight = 220;
const chartPadding = {
  top: 12,
  right: 12,
  bottom: 30,
  left: 46,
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

function usePlotWidth(enabled = true) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [width, setWidth] = useState(720);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setWidth(Math.max(250, entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled]);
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
  if (!(span > 0)) return dates.map((_, index) => left + width * (dates.length > 1 ? index / (dates.length - 1) : .5));

  // Reserve a pointer target for each extra game, then scale the remaining space by date.
  const extraGames = dates.length - new Set(dates).size;
  const gap = extraGames ? Math.min(14, width / (2 * extraGames)) : 0;
  const calendarWidth = width - gap * extraGames;
  let offset = 0;
  return times.map((time, index) => {
    if (index && dates[index] === dates[index - 1]) offset += gap;
    return left + offset + calendarWidth * (time - first) / span;
  });
}

export function formatBucketLabel(bucket: string, mode: TimeBucketMode, formatShortDate: (value: string) => string) {
  if (!bucket) return "-";
  if (mode === "game") return formatShortDate(bucket);
  const [year, month] = bucket.split("-");
  const monthIndex = Number(month) - 1;
  return `${monthNames[monthIndex] ?? month} ${year}`;
}

function metricConfig(metric: TrendMetric) {
  if (metric === "spin") return { label: "Spin", unit: "rpm", digits: 0 };
  if (metric === "ivb") return { label: "IVB", unit: "in", digits: 1 };
  if (metric === "hb") return { label: "HB", unit: "in", digits: 1 };
  return { label: "Velocity", unit: "mph", digits: 1 };
}

// Round outward to legible grid intervals. The supplied bounds already include
// padding, and for arm angle are shared across the entire season.
function plotScale(low: number, high: number, height: number, unit: string) {
  const roughStep = (high - low) / 4;
  const power = 10 ** Math.floor(Math.log10(roughStep));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * power >= roughStep) ?? 10) * power;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  const y = (value: number) => chartPadding.top + (last - value / step) / (last - first)
    * (height - chartPadding.top - chartPadding.bottom);
  const ticks = Array.from({ length: last - first + 1 }, (_, index) => {
    const value = (first + index) * step;
    const label = unit === "%" ? `${+(value * 100).toFixed(1)}%` : String(+value.toFixed(2));
    return { y: y(value), label, zero: value === 0 };
  });
  return { ticks, y };
}

function TrendAxes({ ticks, width, height, dates, positions }: {
  ticks: ReturnType<typeof plotScale>["ticks"];
  width: number;
  height: number;
  dates: string[];
  positions: number[];
}) {
  const end = positions.length - 1;
  let lastX = -Infinity;
  let lastDate = "";
  return (
    <g className="profile-axes" aria-hidden="true">
      {ticks.map(({ label, y, zero }, index) => (
        <g key={index}>
          <line className={zero ? "profile-trend-axis" : "profile-grid-line"} x1={chartPadding.left} x2={width - chartPadding.right} y1={y} y2={y} />
          <text className={index === 0 || index === ticks.length - 1 ? "profile-trend-label" : "profile-grid-label"}
            x={chartPadding.left - 8} y={y + 4} textAnchor="end">{label}</text>
        </g>
      ))}
      {positions.map((x, index) => {
        if (dates[index] === lastDate) return null;
        if (index !== end && index !== 0 && (x - lastX < 68 || positions[end] - x < 84)) return null;
        lastX = x;
        lastDate = dates[index];
        const [, month, day] = dates[index].split("-");
        const label = monthNames[Number(month) - 1];
        return <g key={dates[index]}>
          <line className="profile-trend-axis" x1={x} x2={x} y1={height - chartPadding.bottom} y2={height - chartPadding.bottom + 5} />
          <text className="profile-trend-label profile-trend-label--date" x={x} y={height - 7}
            textAnchor={index === end && end > 0 ? "end" : "middle"}>{day ? `${label} ${Number(day)}` : label}</text>
        </g>;
      })}
    </g>
  );
}

export function TrendChart({
  data,
  metric,
  isLarge = false,
  onToggleFocus,
  color,
}: {
  data: TrendDatum[];
  metric: TrendMetric;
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
  const { ref: plotRef, width: chartWidth } = usePlotWidth(points.length > 0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const paddedMin = values.length ? min - Math.max((max - min) * 0.12, metric === "spin" ? 30 : 0.5) : 0;
  const paddedMax = values.length ? max + Math.max((max - min) * 0.12, metric === "spin" ? 30 : 0.5) : 1;
  const height = isLarge ? (chartWidth < 480 ? 300 : 340) : chartHeight;
  const plotWidth = chartWidth - chartPadding.left - chartPadding.right;
  const dates = data.map(datum => datum.bucket.date);
  const positions = calendarPositions(dates, chartPadding.left, plotWidth);
  const { ticks, y } = plotScale(paddedMin, paddedMax, height, config.unit);

  function x(index: number) {
    return positions[index] ?? chartPadding.left;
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
    setKeyboardReadout(`${point.bucket.label}: ${spokenTrendValue(point.value, config.digits, config.unit)}. ${countLabel(point.count, "pitch")} thrown; measured count unavailable.`);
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
            <span>{inspectedPoint.bucket.label}</span>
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
        <TrendAxes ticks={ticks} width={chartWidth} height={height} dates={dates} positions={positions} />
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
            key={point.bucket.key}
            onBlur={() => setHoveredPointIndex(null)}
            onFocus={() => setHoveredPointIndex(index)}
            r={index === inspectedPointIndex ? 5 : 3}
            tabIndex={-1}
            style={color ? { fill: color } : undefined}
          >
            <title>{point.bucket.label}: {formatTrendValue(point.value, config.digits, config.unit)}; {countLabel(point.count, "pitch")} total, measured count unavailable.</title>
          </circle>
        ))}
      </svg> : null}
    </section>
  );
}

const TimeCursor = createContext<{
  activeBucketIndex: number | null;
  selectedBucketIndex: number | null;
  setHoveredBucketIndex: (index: number | null) => void;
  setSelectedBucketIndex: (index: number) => void;
  highlight: string | null;
  pinnedPitch: string | null;
  previewPitch: (code: string | null) => void;
  pinPitch: (code: string | null) => void;
} | null>(null);

// Sibling plots share one calendar. Hover temporarily previews a different
// period without replacing the game pinned by touch, click or keyboard.
export function TimeSeriesGrid({ className, children }: { className: string; children: ReactNode }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [preview, previewPitch] = useState<string | null>(null);
  const [pinnedPitch, pinPitch] = useState<string | null>(null);
  return (
    <TimeCursor.Provider value={{
      activeBucketIndex: hovered ?? selected,
      selectedBucketIndex: selected,
      setHoveredBucketIndex: setHovered,
      setSelectedBucketIndex: setSelected,
      highlight: preview ?? pinnedPitch,
      pinnedPitch,
      previewPitch,
      pinPitch,
    }}>
      <div className={`profile-time-grid ${className}`}>{children}</div>
    </TimeCursor.Provider>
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
  yDomain,
  onInspectedBucketChange,
}: {
  title: string;
  subtitle: string;
  series: TimeSeries[];
  buckets: TimeBucket[];
  bucketMode: TimeBucketMode;
  unit: string;
  digits?: number;
  yDomain?: TimeSeriesDomain;
  onInspectedBucketChange?: (bucket: string) => void;
}) {
  const {
    activeBucketIndex, selectedBucketIndex, setHoveredBucketIndex, setSelectedBucketIndex,
    highlight, pinnedPitch, previewPitch, pinPitch,
  } = useContext(TimeCursor)!;
  const [keyboardReadout, setKeyboardReadout] = useState("");
  const instructionsId = useId();
  const values = series.flatMap(line => line.points.flatMap(point => point.value ?? []));
  const measuredIndexes = buckets.flatMap((_, index) => series.some(line => line.points[index].value !== null) ? [index] : []);
  const { ref: plotRef, width: chartWidth } = usePlotWidth(values.length > 0);
  const latestBucketIndex = measuredIndexes.at(-1) ?? -1;
  const inspectedBucketIndex = activeBucketIndex ?? latestBucketIndex;
  const inspectedBucket = buckets[inspectedBucketIndex];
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
  const { ticks, y } = plotScale(paddedMin, paddedMax, chartHeight, unit);
  const plotWidth = chartWidth - chartPadding.left - chartPadding.right;
  const dates = buckets.map(bucket => bucket.date);
  const positions = calendarPositions(dates, chartPadding.left, plotWidth);

  function x(index: number) {
    return positions[index] ?? chartPadding.left;
  }

  function inspectNearestBucket(event: MouseEvent<SVGSVGElement>) {
    const nearestIndex = nearestPlotIndex(event, positions);
    if (nearestIndex === null) return;
    if (event.type === "click") selectBucket(nearestIndex);
    else setHoveredBucketIndex(nearestIndex);
  }

  function selectBucket(index: number) {
    setHoveredBucketIndex(null);
    setSelectedBucketIndex(index);
    announceBucket(index);
  }

  function announceBucket(index: number) {
    setKeyboardReadout([
      buckets[index].label,
      ...series.map(line => {
        const point = line.points[index];
        if (point?.value == null) return `${line.label}: no measurement`;
        const value = spokenTrendValue(point.value, digits, unit);
        return `${line.label}: ${value}${line.sampleLabel ? `, based on ${countLabel(point.count, line.sampleLabel)}` : ""}`;
      }),
    ].join(". "));
  }

  function linePath(line: TimeSeries) {
    let previousHasValue = false;
    return line.points.map(({ value }, index) => {
      if (value === null) {
        previousHasValue = false;
        return "";
      }
      const segment = `${previousHasValue ? "L" : "M"} ${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
      previousHasValue = true;
      return segment;
    }).join(" ");
  }

  useEffect(() => {
    onInspectedBucketChange?.(inspectedBucket?.key ?? "");
  }, [inspectedBucket, onInspectedBucketChange]);

  return (
    <section className="chart-panel profile-time-chart">
      <div className="chart-heading profile-time-chart-heading">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        {values.length && inspectedBucket ? <time dateTime={inspectedBucket.date}>{inspectedBucket.label}</time> : null}
      </div>
      {values.length ? <div className="profile-time-inspector" role="group" aria-label={`${title} values`}>
        {series.map((line) => {
          const point = line.points[inspectedBucketIndex];
          const sample = countLabel(point?.count ?? 0, line.sampleLabel ?? "pitch");
          const description = `${line.label}. ${line.methodology ?? "Average of available measurements; pitch count may include missing measurements."} Sample: ${sample}.`;
          const readout = (
            <>
              <svg className="profile-time-key" viewBox="0 0 24 8" aria-hidden="true" focusable="false">
                <line x1="0" y1="4" x2="24" y2="4" stroke={line.color} strokeWidth="2" strokeDasharray={line.dash} />
              </svg>
              <span>{line.code ?? line.label}:</span>{" "}
              <strong>{formatTrendValue(point?.value ?? null, digits, unit)}</strong>
            </>
          );
          if (!line.code || series.length === 1) return <em key={line.key} title={description}>{readout}</em>;
          return (
            <button key={line.key} type="button" title={`Highlight ${description}`}
              aria-pressed={pinnedPitch === line.key}
              onPointerEnter={event => { if (event.pointerType === "mouse") previewPitch(line.key); }}
              onPointerLeave={() => previewPitch(null)}
              onClick={() => {
                previewPitch(null);
                pinPitch(pinnedPitch === line.key ? null : line.key);
              }}
            >
              {readout}
              <span className="sr-only"> Highlight {line.label} in both charts</span>
            </button>
          );
        })}
      </div> : null}
      <span className="sr-only" id={instructionsId}>{inspectionInstructions}</span>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{keyboardReadout}</span>
      {values.length === 0 ? <p className="inline-note">No {title.toLowerCase()} observations for this selection.</p> : null}
      {measuredIndexes.length === 1 ? <p className="inline-note">One observed period; no between-period trend available.</p> : null}
      {values.length > 0 ? <svg
        className="profile-time-series-chart"
        ref={plotRef}
        aria-label={`${title} by ${bucketMode}, ${countLabel(measuredIndexes.length, "observed period")}`}
        aria-describedby={instructionsId}
        tabIndex={buckets.length ? 0 : undefined}
        onFocus={event => {
          if (event.target !== event.currentTarget) return;
          setHoveredBucketIndex(null);
          announceBucket(selectedBucketIndex ?? latestBucketIndex);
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
        <TrendAxes ticks={ticks} width={chartWidth} height={chartHeight} dates={dates} positions={positions} />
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
          <g key={line.key} className="profile-series" data-highlight={highlight ? highlight === line.key : undefined}>
            <path className="profile-time-series-line" d={linePath(line)} style={{ stroke: line.color }} strokeDasharray={line.dash} />
            {line.points.map((point, index) => {
              const bucket = buckets[index];
              return point.value !== null ? (
                <circle
                  className={index === activeBucketIndex ? "profile-trend-point is-active" : "profile-trend-point"}
                  cx={x(index)}
                  cy={y(point.value)}
                  key={bucket.key}
                  r={index === inspectedBucketIndex ? 5 : 2.8}
                  style={{ fill: line.color }}
                >
                  <title>{line.label}, {bucket.label}: {formatTrendValue(point.value, digits, unit)}; {countLabel(point.count, line.sampleLabel ?? "pitch")}.</title>
                </circle>
              ) : null;
            })}
          </g>
        ))}
      </svg> : null}
    </section>
  );
}
