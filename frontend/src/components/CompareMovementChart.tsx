import { useMemo, useState } from "react";
import { useScatterInspection } from "./useScatterInspection";
import type { PitcherCompareResponse } from "../api";
import { formatPitchType, pitchColor } from "../pitchTypes";
import { countLabel } from "../text";
import Icon from "./Icon";

type CompareMovementChartProps = {
  comparison: PitcherCompareResponse;
  periodALabel: string;
  periodBLabel: string;
  visiblePitchTypes: string[];
  embedded?: boolean;
};

type ChartMode = "overlay" | "side_by_side";

type MovementPoint = {
  pitchType: string;
  period: "A" | "B";
  horizontalBreak: number;
  inducedVerticalBreak: number;
  count: number;
};

type MovementPair = {
  pitchType: string;
  a: MovementPoint | null;
  b: MovementPoint | null;
  distance: number | null;
  lowSample: boolean;
  status: "both" | "new" | "missing";
};

const width = 900;
const height = 680;
const padding = 84;
const tightDomainPaddingInches = 2;
const domainPaddingInches = 3;
const lowSampleThreshold = 10;
const insetSize = 132;
const insetPaddingInches = 1;
const minInsetDomainInches = 2;


function horizontalSideLabels(handedness: string | null) {
  if (handedness === "R") {
    return { left: "Glove Side", right: "Arm Side" };
  }
  if (handedness === "L") {
    return { left: "Arm Side", right: "Glove Side" };
  }
  return { left: "Pitcher Left", right: "Pitcher Right" };
}

function formatNumber(value: number | null | undefined, digits = 1) {
  return value === null || value === undefined ? "-" : value.toFixed(digits);
}

function truncateLabel(value: string, maxLength = 24) {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

function compactPeriodLabel(label: string) {
  const match = label.match(/^Period\s+([AB12])/i);
  if (!match) {
    return label;
  }

  const period = match[1].toUpperCase();
  if (period === "A") {
    return "P1";
  }
  if (period === "B") {
    return "P2";
  }

  return `P${period}`;
}

function scaleFromCenter(value: number, center: number, radius: number, domainMax: number) {
  return center + (value / domainMax) * radius;
}

function scaleYFromCenter(value: number, center: number, radius: number, domainMax: number) {
  return center - (value / domainMax) * radius;
}

function movementDistance(a: MovementPoint | null, b: MovementPoint | null) {
  if (!a || !b) return null;
  return Math.hypot(
    b.horizontalBreak - a.horizontalBreak,
    b.inducedVerticalBreak - a.inducedVerticalBreak,
  );
}

function movementPoint(
  comparison: PitcherCompareResponse,
  pitchType: string,
  period: "A" | "B",
): MovementPoint | null {
  const metrics =
    period === "A" ? comparison.period_a.metrics : comparison.period_b.metrics;
  const rawHorizontal = metrics.average_horizontal_break[pitchType];
  const vertical = metrics.average_induced_vertical_break[pitchType];

  if (rawHorizontal === undefined || vertical === undefined) return null;

  return {
    pitchType,
    period,
    horizontalBreak: rawHorizontal * -1,
    inducedVerticalBreak: vertical,
    count: metrics.pitch_usage[pitchType]?.count ?? 0,
  };
}

function compareMovementClass(pair: MovementPair, selected: boolean) {
  return [
    "compare-movement-pair",
    selected ? "is-selected" : "",
    pair.lowSample ? "is-low-sample" : "",
    pair.status === "new" ? "is-new-pitch" : "",
    pair.status === "missing" ? "is-missing-pitch" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function connectorEndpoint(
  start: { x: number; y: number },
  end: { x: number; y: number },
  pointGap = 11,
) {
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  if (distance <= pointGap) return end;

  return {
    x: end.x - ((end.x - start.x) / distance) * pointGap,
    y: end.y - ((end.y - start.y) / distance) * pointGap,
  };
}

function armAngleLine(
  angle: number | null,
  handedness: string | null,
  centerX: number,
  centerY: number,
  radius: number,
) {
  if (angle === null) return null;
  const direction = handedness === "L" ? -1 : 1;
  const radians = (angle * Math.PI) / 180;

  return {
    x2: centerX + Math.cos(radians) * radius * direction,
    y2: centerY - Math.sin(radians) * radius,
  };
}

function niceDomain(maxMovement: number) {
  const padded = Math.ceil(maxMovement + tightDomainPaddingInches);
  return Math.max(20, Math.ceil(padded / 5) * 5);
}

function ringValuesForDomain(domainMax: number) {
  return [5, 10, 15, 20, 25, 30, 35, 40].filter((value) => value < domainMax);
}

function insetDomain(pair: MovementPair) {
  const points = [pair.a, pair.b].filter((point): point is MovementPoint => Boolean(point));
  if (points.length === 0) {
    return {
      centerX: 0,
      centerY: 0,
      radius: minInsetDomainInches,
    };
  }

  const centerX = points.reduce((sum, point) => sum + point.horizontalBreak, 0) / points.length;
  const centerY =
    points.reduce((sum, point) => sum + point.inducedVerticalBreak, 0) / points.length;
  const radius = points.reduce(
    (currentMax, point) =>
      Math.max(
        currentMax,
        Math.abs(point.horizontalBreak - centerX),
        Math.abs(point.inducedVerticalBreak - centerY),
      ),
    0,
  );

  return {
    centerX,
    centerY,
    radius: Math.max(minInsetDomainInches, Math.ceil(radius + insetPaddingInches)),
  };
}

function CompareMovementChart({
  comparison,
  periodALabel,
  periodBLabel,
  visiblePitchTypes,
  embedded = false,
}: CompareMovementChartProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [selectedPitchType, setSelectedPitchType] = useState<string | null>(null);
  const [hoveredPitchType, setHoveredPitchType] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<ChartMode>("overlay");
  const periodACompactLabel = compactPeriodLabel(periodALabel);
  const periodBCompactLabel = compactPeriodLabel(periodBLabel);
  const handA = comparison.period_a.metrics.pitcher_hand;
  const handB = comparison.period_b.metrics.pitcher_hand;
  const sideLabels = horizontalSideLabels(handA === handB ? handA : null);
  const movementPairs = useMemo(
    () =>
      visiblePitchTypes
        .map((pitchType): MovementPair => {
          const a = movementPoint(comparison, pitchType, "A");
          const b = movementPoint(comparison, pitchType, "B");
          const aCount = comparison.period_a.metrics.pitch_usage[pitchType]?.count ?? 0;
          const bCount = comparison.period_b.metrics.pitch_usage[pitchType]?.count ?? 0;
          const counts = [a?.count, b?.count].filter(
            (count): count is number => count !== undefined,
          );

          return {
            pitchType,
            a,
            b,
            distance: movementDistance(a, b),
            lowSample: counts.some((count) => count > 0 && count < lowSampleThreshold),
            status: aCount === 0 && bCount > 0 ? "new" : aCount > 0 && bCount === 0 ? "missing" : "both",
          };
        })
        .filter((pair) => pair.a || pair.b),
    [comparison, visiblePitchTypes],
  );
  const largestMover = movementPairs
    .filter((pair) => pair.distance !== null && !pair.lowSample)
    .sort((a, b) => (b.distance ?? 0) - (a.distance ?? 0))[0];
  const togglePair = (pair: MovementPair) => setSelectedPitchType(current => current === pair.pitchType ? null : pair.pitchType);
  const inspection = useScatterInspection(movementPairs, togglePair);
  const arrowhead = `${inspection.id}-arrowhead`;
  const readoutPair = inspection.point ?? movementPairs.find((pair) => pair.pitchType === (hoveredPitchType ?? selectedPitchType)) ?? largestMover ?? movementPairs[0];
  const maxMovement = movementPairs.reduce((currentMax, pair) => {
    const points = [pair.a, pair.b].filter((point): point is MovementPoint => Boolean(point));
    return points.reduce(
      (pointMax, point) =>
        Math.max(pointMax, Math.abs(point.horizontalBreak), Math.abs(point.inducedVerticalBreak)),
      currentMax,
    );
  }, 0);
  const domainMax = Math.max(
    niceDomain(maxMovement),
    Math.ceil(maxMovement + domainPaddingInches),
  );
  const overlayCenterX = width / 2;
  const overlayCenterY = height / 2;
  const overlayRadius = (height - padding * 2) / 2;
  const sideRadius = 142;
  const sideCenterY = height / 2;
  const sideCenters = { A: width * 0.29, B: width * 0.71 };
  const ringValues = ringValuesForDomain(domainMax);
  const selectedPair =
    movementPairs.find((pair) => pair.pitchType === selectedPitchType) ?? null;
  const periodAArmLine = armAngleLine(
    comparison.period_a.metrics.arm_angle,
    handA,
    chartMode === "overlay" ? overlayCenterX : sideCenters.A,
    sideCenterY,
    chartMode === "overlay" ? overlayRadius : sideRadius,
  );
  const periodBArmLine = armAngleLine(
    comparison.period_b.metrics.arm_angle,
    handB,
    chartMode === "overlay" ? overlayCenterX : sideCenters.B,
    sideCenterY,
    chartMode === "overlay" ? overlayRadius : sideRadius,
  );

  function pointX(point: MovementPoint, period: "A" | "B" = point.period) {
    const center = chartMode === "overlay" ? overlayCenterX : sideCenters[period];
    const radius = chartMode === "overlay" ? overlayRadius : sideRadius;
    return scaleFromCenter(point.horizontalBreak, center, radius, domainMax);
  }

  function pointY(point: MovementPoint) {
    const radius = chartMode === "overlay" ? overlayRadius : sideRadius;
    return scaleYFromCenter(point.inducedVerticalBreak, sideCenterY, radius, domainMax);
  }


  function renderMovementFrame(centerX: number, radius: number, label?: string) {
    const outerLabelY = sideCenterY - radius - 10;
    return (
      <g>
        <circle className="movement-plot-background" cx={centerX} cy={sideCenterY} r={radius} />
        {ringValues.map((ringValue) => {
          const ringRadius = (ringValue / domainMax) * radius;
          return (
            <g key={`${label ?? "overlay"}-${ringValue}`}>
              <circle
                className="movement-ring"
                cx={centerX}
                cy={sideCenterY}
                r={ringRadius}
              />
              <text
                className="plot-label movement-ring-label"
                x={centerX + ringRadius}
                y={sideCenterY}
              >
                {ringValue}"
              </text>
              <text
                className={ringValue % 10 === 0 ? "plot-label movement-ring-label movement-ring-label--full-step" : "plot-label movement-ring-label"}
                x={centerX}
                y={sideCenterY - ringRadius}
              >
                {ringValue}"
              </text>
            </g>
          );
        })}
        <text
          className="plot-label movement-ring-label movement-ring-label--outer"
          x={centerX}
          y={outerLabelY}
        >
          +/-{domainMax}"
        </text>
        <line
          className="plot-axis"
          x1={centerX}
          x2={centerX}
          y1={sideCenterY - radius}
          y2={sideCenterY + radius}
        />
        <line
          className="plot-axis"
          x1={centerX - radius}
          x2={centerX + radius}
          y1={sideCenterY}
          y2={sideCenterY}
        />
        {label ? (
          <text className="plot-label compare-movement-period-label" x={centerX} y={padding - 32}>
            {label}
          </text>
        ) : null}
      </g>
    );
  }

  function renderInset(pair: MovementPair, insetArrowhead: string) {
    const domain = insetDomain(pair);
    const x = width - insetSize - 44;
    const y = 92;
    const centerX = x + insetSize / 2;
    const centerY = y + insetSize / 2;
    const radius = insetSize / 2 - 24;
    const aX = pair.a
      ? centerX + ((pair.a.horizontalBreak - domain.centerX) / domain.radius) * radius
      : null;
    const aY = pair.a
      ? centerY - ((pair.a.inducedVerticalBreak - domain.centerY) / domain.radius) * radius
      : null;
    const bX = pair.b
      ? centerX + ((pair.b.horizontalBreak - domain.centerX) / domain.radius) * radius
      : null;
    const bY = pair.b
      ? centerY - ((pair.b.inducedVerticalBreak - domain.centerY) / domain.radius) * radius
      : null;
    const connectorEnd =
      aX !== null && aY !== null && bX !== null && bY !== null
        ? connectorEndpoint({ x: aX, y: aY }, { x: bX, y: bY }, 9)
        : null;
    const color = pitchColor(pair.pitchType);

    return (
      <g className="compare-movement-inset" aria-hidden="true" pointerEvents="none">
        <rect
          className="compare-movement-inset-background"
          height={insetSize}
          rx="8"
          width={insetSize}
          x={x}
          y={y}
        />
        <text className="plot-label compare-movement-inset-title" x={x + 12} y={y + 20}>
          {truncateLabel(formatPitchType(pair.pitchType), 15)}
        </text>
        <text className="plot-label compare-movement-inset-scale" x={x + 12} y={y + insetSize - 12}>
          +/-{domain.radius}" window
        </text>
        <line
          className="movement-ring"
          x1={centerX}
          x2={centerX}
          y1={centerY - radius}
          y2={centerY + radius}
        />
        <line
          className="movement-ring"
          x1={centerX - radius}
          x2={centerX + radius}
          y1={centerY}
          y2={centerY}
        />
        {aX !== null && aY !== null && connectorEnd ? (
          <line
            className="compare-movement-connector"
            markerEnd={`url(#${insetArrowhead})`}
            stroke={color}
            x1={aX}
            x2={connectorEnd.x}
            y1={aY}
            y2={connectorEnd.y}
          />
        ) : null}
        {aX !== null && aY !== null ? (
          <circle
            className="compare-movement-point compare-movement-point--a"
            cx={aX}
            cy={aY}
            r="5"
            stroke={color}
          />
        ) : null}
        {bX !== null && bY !== null ? (
          <circle
            className="compare-movement-point compare-movement-point--b"
            cx={bX}
            cy={bY}
            fill={color}
            r="5"
          />
        ) : null}
      </g>
    );
  }

  return (
    <section className={`chart-panel${embedded ? " embedded-answer-chart" : ""}`} aria-labelledby={`${inspection.id}-title`} onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || !selectedPitchType) return;
      event.preventDefault();
      setSelectedPitchType(null);
      document.getElementById(`${inspection.id}-plot`)?.focus({ preventScroll: true });
    }}>
      <div className="chart-heading collapsible-heading">
        <h3 className={embedded ? "sr-only" : undefined} id={`${inspection.id}-title`}>Movement Comparison</h3>
        <div className="section-actions">
          <span>{countLabel(movementPairs.length, "pitch type")} | period averages</span>
          {!embedded && <button
            aria-label={isCollapsed ? "Expand movement diff chart" : "Collapse movement diff chart"}
            aria-expanded={!isCollapsed}
            aria-controls={`${inspection.id}-body`}
            className="disclosure-button"
            onClick={() => setIsCollapsed((current) => !current)}
            title={isCollapsed ? "Expand" : "Collapse"}
            type="button"
          >
            <Icon name={isCollapsed ? "chevronRight" : "chevronDown"} />
          </button>}
        </div>
      </div>

      <div className="chart-body" id={`${inspection.id}-body`} hidden={isCollapsed}>
      <div className="strike-zone-toolbar movement-toolbar">
        <div className="strike-zone-toolbar-row">
          <span className="chart-view-note strike-zone-orientation">
            {sideLabels.left} / {sideLabels.right} | {periodBCompactLabel} minus {periodACompactLabel}
          </span>
          {largestMover ? (
            <span className="movement-mover-callout" title="Largest observed movement change among pitch types with at least 10 pitches in both periods. Pitch counts may exceed measured movement samples; not a significance test.">
              Move: {formatPitchType(largestMover.pitchType)} {formatNumber(largestMover.distance)}"
            </span>
          ) : null}
          <div className="lens-group">
            <span className="lens-label">View</span>
            <div className="zoom-controls" aria-label="Movement diff view">
              <button
                aria-pressed={chartMode === "overlay"}
                className={chartMode === "overlay" ? "zoom-button is-active" : "zoom-button"}
                onClick={() => setChartMode("overlay")}
                type="button"
              >
                Overlay
              </button>
              <button
                aria-pressed={chartMode === "side_by_side"}
                className={chartMode === "side_by_side" ? "zoom-button is-active" : "zoom-button"}
                onClick={() => setChartMode("side_by_side")}
                type="button"
              >
                Side by Side
              </button>
            </div>
          </div>
        </div>
        <div className="strike-zone-toolbar-row strike-zone-toolbar-row--secondary">
          <div className="movement-period-legend" role="group" aria-label="Movement period legend">
            <span title={embedded ? undefined : periodALabel}><i aria-hidden="true" className="movement-period-dot movement-period-dot--a" />{embedded ? periodALabel : periodACompactLabel}</span>
            <span title={embedded ? undefined : periodBLabel}><i aria-hidden="true" className="movement-period-dot movement-period-dot--b" />{embedded ? periodBLabel : periodBCompactLabel}</span>
          </div>
          <div className="pitch-legend movement-pitch-legend strike-zone-legend" role="group" aria-label="Inspect pitch type">
            {movementPairs.map((pair) => (
              <button type="button" className="legend-item legend-button" key={pair.pitchType}
                aria-pressed={pair.pitchType === selectedPitchType} onClick={() => togglePair(pair)}
                onFocus={() => setHoveredPitchType(pair.pitchType)} onBlur={() => setHoveredPitchType(null)}>
                <i
                  className="legend-swatch"
                  style={{ backgroundColor: pitchColor(pair.pitchType) }}
                />
                <span className="legend-label">{formatPitchType(pair.pitchType)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {readoutPair ? <div className="movement-readout">
        <strong>{formatPitchType(readoutPair.pitchType)}{readoutPair.lowSample ? " / Low sample" : ""}</strong>
        <span>{periodACompactLabel}: {countLabel(readoutPair.a?.count ?? 0, "pitch")} / HB {formatNumber(readoutPair.a?.horizontalBreak)} in / IVB {formatNumber(readoutPair.a?.inducedVerticalBreak)} in</span>
        <span>{periodBCompactLabel}: {countLabel(readoutPair.b?.count ?? 0, "pitch")} / HB {formatNumber(readoutPair.b?.horizontalBreak)} in / IVB {formatNumber(readoutPair.b?.inducedVerticalBreak)} in</span>
      </div> : null}
      <span className="sr-only" id={`${inspection.id}-instructions`}>Arrow keys step through measured pitch types. Home and End jump to the first and last type. Enter selects a pitch type; Escape clears it.</span>
      <span className="sr-only movement-keyboard-readout" role="status" aria-atomic="true">{inspection.point ?
        `${formatPitchType(inspection.point.pitchType)}. Period 1: HB ${formatNumber(inspection.point.a?.horizontalBreak)} inches, IVB ${formatNumber(inspection.point.a?.inducedVerticalBreak)} inches. Period 2: HB ${formatNumber(inspection.point.b?.horizontalBreak)} inches, IVB ${formatNumber(inspection.point.b?.inducedVerticalBreak)} inches.${selectedPitchType === inspection.point.pitchType ? " Selected." : ""}` : ""}</span>
      <div className="strike-zone-frame">
        <svg
          aria-label="Pitch movement comparison chart"
          id={`${inspection.id}-plot`}
          className="strike-zone-chart compare-movement-chart scatter-keyboard-plot"
          role="img"
          {...inspection.plotProps}
          viewBox={`0 0 ${width} ${height}`}
        >
          <defs>
            <marker
              id={arrowhead}
              markerHeight="6"
              markerWidth="6"
              orient="auto"
              refX="5.6"
              refY="3"
              viewBox="0 0 6 6"
            >
              <path d="M0,0 L6,3 L0,6 Z" fill="context-stroke" />
            </marker>
          </defs>

          {chartMode === "overlay" ? (
            renderMovementFrame(overlayCenterX, overlayRadius)
          ) : (
            <>
              {renderMovementFrame(sideCenters.A, sideRadius, periodALabel)}
              {renderMovementFrame(sideCenters.B, sideRadius, periodBLabel)}
            </>
          )}

          <text className="plot-label movement-label movement-label--top" x={overlayCenterX} y={padding - 58}>
            Rise
          </text>
          <text className="plot-label movement-label movement-label--bottom" x={overlayCenterX} y={height - padding + 46}>
            Drop
          </text>
          <text className="plot-label movement-label movement-label--left" x={28} y={sideCenterY}>
            {sideLabels.left}
          </text>
          <text className="plot-label movement-label movement-label--right" x={width - 28} y={sideCenterY}>
            {sideLabels.right}
          </text>
          {periodAArmLine ? (
            <line
              className="movement-arm-angle-line movement-arm-angle-line--a"
              x1={chartMode === "overlay" ? overlayCenterX : sideCenters.A}
              x2={periodAArmLine.x2}
              y1={sideCenterY}
              y2={periodAArmLine.y2}
            />
          ) : null}
          {periodBArmLine ? (
            <line
              className="movement-arm-angle-line movement-arm-angle-line--b"
              x1={chartMode === "overlay" ? overlayCenterX : sideCenters.B}
              x2={periodBArmLine.x2}
              y1={sideCenterY}
              y2={periodBArmLine.y2}
            />
          ) : null}
          {periodBArmLine ? (
            <text
              className="plot-label movement-arm-angle-label"
              x={periodBArmLine.x2}
              y={periodBArmLine.y2 - 8}
            >
              Arm {formatNumber(comparison.period_b.metrics.arm_angle, 0)} deg
            </text>
          ) : null}

          {movementPairs.map((pair) => {
            const color = pitchColor(pair.pitchType);
            const isSelected = selectedPitchType === pair.pitchType;
            const aX = pair.a ? pointX(pair.a, "A") : null;
            const aY = pair.a ? pointY(pair.a) : null;
            const bX = pair.b ? pointX(pair.b, "B") : null;
            const bY = pair.b ? pointY(pair.b) : null;
            const connectorEnd =
              aX !== null && aY !== null && bX !== null && bY !== null
                ? connectorEndpoint({ x: aX, y: aY }, { x: bX, y: bY })
                : null;

            return (
              <g
                className={`${compareMovementClass(pair, isSelected)}${inspection.point === pair ? " is-inspected" : ""}`}
                key={pair.pitchType}
                onClick={() => togglePair(pair)}
                onMouseEnter={() => setHoveredPitchType(pair.pitchType)}
                onMouseLeave={() => setHoveredPitchType(null)}
              >
                {chartMode === "overlay" && aX !== null && aY !== null && connectorEnd ? (
                  <line
                    className="compare-movement-connector"
                    markerEnd={`url(#${arrowhead})`}
                    stroke={color}
                    x1={aX}
                    x2={connectorEnd.x}
                    y1={aY}
                    y2={connectorEnd.y}
                  />
                ) : null}
                {aX !== null && aY !== null ? (
                  <circle
                    className={
                      chartMode === "side_by_side"
                        ? "compare-movement-point compare-movement-point--a compare-movement-point--filled"
                        : "compare-movement-point compare-movement-point--a"
                    }
                    cx={aX}
                    cy={aY}
                    style={chartMode === "side_by_side" ? { fill: color } : undefined}
                    r="6"
                    stroke={color}
                  />
                ) : null}
                {bX !== null && bY !== null ? (
                  <circle
                    className="compare-movement-point compare-movement-point--b"
                    cx={bX}
                    cy={bY}
                    fill={color}
                    r="6"
                  />
                ) : null}
              </g>
            );
          })}
        </svg>
        {movementPairs.length === 0 ? (
          <p className="chart-empty">No movement averages to compare.</p>
        ) : null}
      </div>

      {selectedPair ? (
        <section className="movement-selection" aria-labelledby={`${inspection.id}-selection`}>
          <header>
            <h4 id={`${inspection.id}-selection`}>{formatPitchType(selectedPair.pitchType)}</h4>
            <button type="button" className="icon-action-button" title="Clear selection" aria-label="Clear pitch selection"
              onClick={() => {
                setSelectedPitchType(null);
                document.getElementById(`${inspection.id}-plot`)?.focus({ preventScroll: true });
              }}><Icon name="x" /></button>
          </header>
          <div className="movement-selection-layout">
            <div className="movement-selection-metrics">
              <table>
                <caption className="sr-only">Measured movement by period</caption>
                <thead><tr><th scope="col">Period</th><th scope="col">Pitches</th><th scope="col">HB (in)</th><th scope="col">IVB (in)</th></tr></thead>
                <tbody>{([[periodACompactLabel, selectedPair.a], [periodBCompactLabel, selectedPair.b]] as const).map(([label, point], index) => (
                  <tr key={index}><th scope="row">{label}</th><td>{point?.count ?? "-"}</td>
                    <td>{formatNumber(point?.horizontalBreak)}</td><td>{formatNumber(point?.inducedVerticalBreak)}</td></tr>
                ))}</tbody>
              </table>
              <dl>
                <div><dt>Shape change (in)</dt><dd>{formatNumber(selectedPair.distance)}</dd></div>
                <div><dt>Arm angle delta</dt><dd>{formatNumber(comparison.deltas.average_arm_angle[selectedPair.pitchType])} deg</dd></div>
              </dl>
              {selectedPair.status !== "both" || selectedPair.lowSample ? <p>
                {selectedPair.status === "new" ? "Only observed in Period 2. " : selectedPair.status === "missing" ? "Only observed in Period 1. " : ""}
                {selectedPair.lowSample ? "Small sample." : ""}
              </p> : null}
            </div>
            <svg className="movement-selected-inset" aria-hidden="true" viewBox={`${width - insetSize - 44} 92 ${insetSize} ${insetSize}`}>
              <defs><marker id={`${arrowhead}-detail`} markerHeight="6" markerWidth="6" orient="auto" refX="5.6" refY="3" viewBox="0 0 6 6">
                <path d="M0,0 L6,3 L0,6 Z" fill="context-stroke" />
              </marker></defs>
              {renderInset(selectedPair, `${arrowhead}-detail`)}
            </svg>
          </div>
        </section>
      ) : null}
      </div>
    </section>
  );
}

export default CompareMovementChart;
