import { canvasScale } from "../chartScale";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { HeatmapMode, PitchHeatmapCell, PitchHeatmapResponse } from "../api";
import Icon from "./Icon";
import ScatterInspection from "./ScatterInspection";
import { useScatterInspection } from "./useScatterInspection";
import { formatPitchType } from "../pitchTypes";
import { countLabel } from "../text";
import { heatmapModeLabel, heatmapRequestMessage } from "./PitchHeatmap";

type CompareDeltaHeatmapProps = {
  periodA: PitchHeatmapResponse | null;
  periodB: PitchHeatmapResponse | null;
  isLoading: boolean;
  requestedMode?: HeatmapMode | null;
  error?: string | null;
  onLoadHeatmaps?: () => void;
  onSectionIndex?: () => void;
  periodALabel?: string;
  periodBLabel?: string;
  periodAEnd?: string;
  periodAStart?: string;
  periodBEnd?: string;
  periodBStart?: string;
  pitcherHand?: string | null;
  batterHand?: string | null;
  pitchType?: string | null;
};

type DeltaCell = {
  cell: PitchHeatmapCell;
  aCount: number;
  bCount: number;
  aShare: number;
  bShare: number;
  delta: number;
};

const width = 640;
const height = 460;
const padding = 54;
const zoneLeft = -0.83;
const zoneRight = 0.83;
const zoneTop = 3.5;
const zoneBottom = 1.5;
const zoneMiddle = (zoneTop + zoneBottom) / 2;

function pitcherViewX(value: number) {
  return value * -1;
}

function horizontalSideLabels(pitcherHand?: string | null) {
  if (pitcherHand === "L") {
    return { left: "Arm Side", right: "Glove Side" };
  }

  if (pitcherHand === "R") {
    return { left: "Glove Side", right: "Arm Side" };
  }

  return { left: "Pitcher Left", right: "Pitcher Right" };
}

function scaleX(value: number, heatmap: PitchHeatmapResponse) {
  const { x_min: xMin, x_max: xMax } = heatmap.domain;
  return padding + ((value - xMin) / (xMax - xMin)) * (width - padding * 2);
}

function scaleZ(value: number, heatmap: PitchHeatmapResponse) {
  const { z_min: zMin, z_max: zMax } = heatmap.domain;
  return height - padding - ((value - zMin) / (zMax - zMin)) * (height - padding * 2);
}

function cellKey(cell: PitchHeatmapCell) {
  return `${cell.x_bin}:${cell.z_bin}`;
}

function buildDeltaCells(
  periodA: PitchHeatmapResponse,
  periodB: PitchHeatmapResponse,
): DeltaCell[] {
  const cellsByBin = new Map<
    string,
    {
      cell: PitchHeatmapCell;
      a?: PitchHeatmapCell;
      b?: PitchHeatmapCell;
    }
  >();

  periodA.cells.forEach((cell) => {
    cellsByBin.set(cellKey(cell), { cell, a: cell });
  });

  periodB.cells.forEach((cell) => {
    const key = cellKey(cell);
    const existing = cellsByBin.get(key);
    cellsByBin.set(key, existing ? { ...existing, b: cell } : { cell, b: cell });
  });

  return Array.from(cellsByBin.values()).map(({ cell, a, b }) => {
    const aShare = a?.share ?? 0;
    const bShare = b?.share ?? 0;

    return {
      cell,
      aCount: a?.count ?? 0,
      bCount: b?.count ?? 0,
      aShare,
      bShare,
      delta: bShare - aShare,
    };
  });
}

function formatPercent(value: number) {
  return `${(value * 100).toFixed(2)}%`;
}

function formatPointDelta(value: number) {
  const points = Math.abs(value * 100);
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${points > 0 && points < 0.01 ? "<0.01" : points.toFixed(2)} pp`;
}

function describeBin({ x_start, x_end, z_start, z_end }: PitchHeatmapCell, sides: ReturnType<typeof horizontalSideLabels>) {
  const x = pitcherViewX((x_start + x_end) / 2);
  const z = (z_start + z_end) / 2;
  const vertical = z > zoneTop ? "Above zone" : z < zoneBottom ? "Below zone" : z >= zoneMiddle ? "Upper zone" : "Lower zone";
  const side = x < -0.2 ? sides.left.toLowerCase() : x > 0.2 ? sides.right.toLowerCase() : "middle";
  const edge = x < zoneLeft || x > zoneRight ? " (outside edge)" : "";
  return `${vertical}, ${side}${edge}`;
}

function spokenDelta(value: number) {
  if (!value) return "No change";
  const points = Math.abs(value * 100);
  return `${value > 0 ? "Increase" : "Decrease"} of ${points < 0.01 ? "less than 0.01" : points.toFixed(2)} percentage points`;
}

function formatScope(pitchType?: string | null, batterHand?: string | null) {
  const pitchTypes = pitchType
    ?.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const parts = [
    pitchTypes && pitchTypes.length > 0
      ? pitchTypes.map((value) => formatPitchType(value)).join(", ")
      : "All pitches",
    batterHand === "L" ? "vs LHH" : batterHand === "R" ? "vs RHH" : null,
  ].filter(Boolean);

  return parts.join(" | ");
}

const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const monthDayYear = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function formatPeriod(start?: string, end?: string) {
  if (!start || !end) return "";
  const first = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  if (!Number.isFinite(+first) || !Number.isFinite(+last)) return `${start} to ${end}`;
  if (start === end) return monthDayYear.format(first);
  return `${(first.getUTCFullYear() === last.getUTCFullYear() ? monthDay : monthDayYear).format(first)} to ${monthDayYear.format(last)}`;
}


function cellGeometry(cell: PitchHeatmapCell, heatmap: PitchHeatmapResponse) {
  const xStart = scaleX(pitcherViewX(cell.x_end), heatmap);
  const xEnd = scaleX(pitcherViewX(cell.x_start), heatmap);
  const yTop = scaleZ(cell.z_end, heatmap);
  const yBottom = scaleZ(cell.z_start, heatmap);

  return {
    x: xStart,
    y: yTop,
    width: Math.max(xEnd - xStart, 0),
    height: Math.max(yBottom - yTop, 0),
  };
}

function cellContainsPoint(
  deltaCell: DeltaCell,
  heatmap: PitchHeatmapResponse,
  point: { x: number; y: number },
) {
  const geometry = cellGeometry(deltaCell.cell, heatmap);

  return (
    point.x >= geometry.x &&
    point.x <= geometry.x + geometry.width &&
    point.y >= geometry.y &&
    point.y <= geometry.y + geometry.height
  );
}

function drawDeltaCanvas(
  canvas: HTMLCanvasElement,
  heatmap: PitchHeatmapResponse,
  cells: DeltaCell[],
  maxAbsDelta: number,
) {
  const context = canvas.getContext("2d");
  if (!context) return;

  const pixelRatio = window.devicePixelRatio || 1;
  const plotWidth = width - padding * 2;
  const plotHeight = height - padding * 2;
  canvas.width = width * pixelRatio;
  canvas.height = height * pixelRatio;
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);

  const rootStyles = getComputedStyle(document.documentElement);
  const colorAt = canvasScale(rootStyles, ["delta-low", "delta-zero", "delta-high"]);
  context.fillStyle =
    rootStyles.getPropertyValue("--relay-surface-soft").trim() || "#f7f9fb";
  context.fillRect(padding, padding, plotWidth, plotHeight);
  context.strokeStyle =
    rootStyles.getPropertyValue("--relay-border").trim() || "#d9dee7";
  context.lineWidth = 1;
  context.strokeRect(padding, padding, plotWidth, plotHeight);

  for (const { cell, delta } of cells) {
    const { x, y, width, height } = cellGeometry(cell, heatmap);
    const fraction = maxAbsDelta ? (1 + delta / maxAbsDelta) / 2 : 0.5;
    const snap = (position: number) => Math.round(position * pixelRatio) / pixelRatio;
    context.fillStyle = `rgb(${colorAt(fraction).join(",")})`;
    context.fillRect(snap(x), snap(y), snap(x + width) - snap(x), snap(y + height) - snap(y));
  }
}

function CompareDeltaHeatmap({
  periodA,
  periodB,
  isLoading,
  requestedMode,
  error,
  periodAEnd,
  periodAStart,
  periodBEnd,
  periodBStart,
  onLoadHeatmaps,
  onSectionIndex,
  periodALabel = "Period 1",
  periodBLabel = "Period 2",
  pitcherHand,
  batterHand,
  pitchType,
}: CompareDeltaHeatmapProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredCell, setHoveredCell] = useState<DeltaCell>();
  const [selectedCell, setSelectedCell] = useState<DeltaCell>();
  const hasPeriodDates = Boolean(periodAStart && periodAEnd && periodBStart && periodBEnd);
  const isMissingHeatmaps = hasPeriodDates && (!periodA || !periodB);
  const hasEmptyPeriod = Boolean(periodA && periodB && (!periodA.total_count || !periodB.total_count));
  const emptyPeriodLabel = !periodA?.total_count && !periodB?.total_count ? "Neither period has any" :
              !periodA?.total_count ? `${periodALabel} has none` : `${periodBLabel} has none`;
  const baseHeatmap = periodA?.total_count && periodB?.total_count ? periodB : null;
  const requestMessage = requestedMode ? heatmapRequestMessage(periodB?.mode ?? requestedMode, requestedMode, Boolean(periodA && periodB), isLoading) : null;
  const sideLabels = horizontalSideLabels(pitcherHand);
  const deltaCells = useMemo(
    () => (periodA?.total_count && periodB?.total_count ? buildDeltaCells(periodA, periodB)
      .sort((a, b) => b.cell.z_bin - a.cell.z_bin || b.cell.x_bin - a.cell.x_bin) : []),
    [periodA, periodB],
  );
  const selected = selectedCell && deltaCells.includes(selectedCell) ? selectedCell : undefined;
  const inspection = useScatterInspection(deltaCells, toggleCell);
  const keyboardCell = inspection.point ?? selected;
  const readout = (hoveredCell && deltaCells.includes(hoveredCell) ? hoveredCell : undefined) ?? keyboardCell;
  const selectedGeometry = readout && baseHeatmap ? cellGeometry(readout.cell, baseHeatmap) : null;
  const biggestIncrease = useMemo(
    () =>
      deltaCells.reduce<DeltaCell | null>(
        (current, cell) => (!current || cell.delta > current.delta ? cell : current),
        null,
      ),
    [deltaCells],
  );
  const biggestDecrease = useMemo(
    () =>
      deltaCells.reduce<DeltaCell | null>(
        (current, cell) => (!current || cell.delta < current.delta ? cell : current),
        null,
      ),
    [deltaCells],
  );
  const maxAbsDelta = Math.max(Math.abs(biggestIncrease?.delta ?? 0), Math.abs(biggestDecrease?.delta ?? 0));
  const extremes = [["Largest decrease", biggestDecrease], ["Largest increase", biggestIncrease]] as const;

  useEffect(() => {
    if (!canvasRef.current || !baseHeatmap) return;
    drawDeltaCanvas(canvasRef.current, baseHeatmap, deltaCells, maxAbsDelta);
  }, [baseHeatmap, deltaCells, maxAbsDelta, isCollapsed]);

  useEffect(() => {
    let frameId: number | null = null;
    let timeoutId: number | null = null;

    function redrawForTheme() {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }

      frameId = window.requestAnimationFrame(() => {
        timeoutId = window.setTimeout(() => {
          if (!canvasRef.current || !baseHeatmap) return;
          drawDeltaCanvas(canvasRef.current, baseHeatmap, deltaCells, maxAbsDelta);
        }, 0);
      });
    }

    window.addEventListener("relay-theme-change", redrawForTheme);
    return () => {
      window.removeEventListener("relay-theme-change", redrawForTheme);
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [baseHeatmap, deltaCells, maxAbsDelta]);

  function toggleCell(cell?: DeltaCell) {
    setSelectedCell(current => current === cell ? undefined : cell);
    if (cell) inspection.seek(cell);
  }

  function locationAt(event: Pick<PointerEvent<SVGSVGElement>, "currentTarget" | "clientX" | "clientY">) {
    if (!baseHeatmap) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const point = {
      x: ((event.clientX - rect.left) / rect.width) * width,
      y: ((event.clientY - rect.top) / rect.height) * height,
    };
    return deltaCells.find((cell) =>
      cellContainsPoint(cell, baseHeatmap, point),
    );
  }

  return (
    <section className="chart-panel delta-heatmap-panel" aria-labelledby={`${inspection.id}-title`} onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || !selected) return;
      event.preventDefault();
      setSelectedCell(undefined);
      setHoveredCell(undefined);
    }}>
      <div className="chart-heading collapsible-heading delta-heatmap-heading">
        <div>
          <h3 id={`${inspection.id}-title`}>Location Share Delta</h3>
          <p>{periodBLabel} minus {periodALabel} <span aria-hidden="true">|</span> {formatScope(pitchType, batterHand)}
            {periodB && periodB.mode !== "all" ? ` | ${heatmapModeLabel(periodB.mode)}` : null}</p>
        </div>
        <div className="section-actions">
          {onSectionIndex ? <button className="secondary-button compact-action-button" onClick={onSectionIndex} type="button">Section index</button> : null}
          <button
            aria-label={isCollapsed ? "Expand location share delta" : "Collapse location share delta"}
            aria-controls={`${inspection.id}-body`}
            aria-expanded={!isCollapsed}
            className="disclosure-button"
            onClick={() => setIsCollapsed((current) => !current)}
            title={isCollapsed ? "Expand" : "Collapse"}
            type="button"
          >
            <Icon name={isCollapsed ? "chevronRight" : "chevronDown"} />
          </button>
        </div>
      </div>

      <div className="chart-body" id={`${inspection.id}-body`} hidden={isCollapsed}>
      {hasPeriodDates ? <dl className="delta-samples">
        {[
          [periodALabel, formatPeriod(periodAStart, periodAEnd), periodA?.total_count],
          [periodBLabel, formatPeriod(periodBStart, periodBEnd), periodB?.total_count],
        ].map(([name, dates, count], index) => <div key={index}>
          <dt>{name}</dt><dd>{dates}{typeof count === "number" ? <span>{countLabel(count, "pitch")} in bounds</span> : null}</dd>
        </div>)}
      </dl> : null}
      {baseHeatmap && isLoading && requestMessage ? <p className="heatmap-request-note" role="status">{requestMessage}</p> : null}
      {baseHeatmap && error ? <div className="error-banner" role="status">{requestMessage ? `${requestMessage} ` : ""}{error} {onLoadHeatmaps ? (
        <button className="secondary-button compact-action-button" onClick={onLoadHeatmaps} type="button">Retry Heatmaps</button>
      ) : null}</div> : null}
      {!isCollapsed && baseHeatmap ? <div className="delta-heatmap-tools">
        {maxAbsDelta ? <div className="delta-heatmap-legend" role="group" aria-label="Change in share of pitches within map bounds by bin, in percentage points">
          <span>Change in mapped share by bin</span>
          <div className="delta-heatmap-gradient" aria-hidden="true" />
          <div className="delta-scale-ticks"><span>{formatPointDelta(-maxAbsDelta)}</span><span>0</span><span>{formatPointDelta(maxAbsDelta)}</span></div>
        </div> : <p className="inline-note">No change in location share.</p>}
        {maxAbsDelta ? <div className="delta-heatmap-callouts" role="group" aria-label="Largest bin changes">
          {extremes.map(([label, cell], index) => {
            if (!cell || (index === 0 ? cell.delta >= 0 : cell.delta <= 0)) return null;
            return <button className="secondary-button compact-action-button" key={label} type="button"
              onClick={() => toggleCell(cell)} aria-pressed={selected === cell}>{label} <strong>{formatPointDelta(cell.delta)}</strong></button>;
          })}
        </div> : null}
      </div> : null}

      {isCollapsed ? null : baseHeatmap ? (
        <div className="delta-heatmap-frame">
          <div className="delta-heatmap-canvas-wrap">
            <canvas
              aria-hidden="true"
              className="delta-heatmap-canvas"
              height={height}
              ref={canvasRef}
              width={width}
            />
            <svg
              aria-label="Comparison pitch location delta heatmap"
              className="delta-heatmap-overlay scatter-keyboard-plot"
              {...inspection.plotProps}
              onPointerLeave={() => setHoveredCell(undefined)}
              onPointerMove={event => { if (event.pointerType !== "touch") setHoveredCell(locationAt(event)); }}
              onClick={event => { setHoveredCell(undefined); toggleCell(locationAt(event)); }}
              onKeyDown={event => { setHoveredCell(undefined); inspection.plotProps.onKeyDown(event); }}
              role="img"
              viewBox={`0 0 ${width} ${height}`}
            >
              <rect
                className="delta-heatmap-hover-surface"
                height={height - padding * 2}
                width={width - padding * 2}
                x={padding}
                y={padding}
              />
              <line
                className="plot-axis"
                x1={scaleX(0, baseHeatmap)}
                x2={scaleX(0, baseHeatmap)}
                y1={padding}
                y2={height - padding}
              />
              <line
                className="plot-axis"
                x1={padding}
                x2={width - padding}
                y1={scaleZ(zoneMiddle, baseHeatmap)}
                y2={scaleZ(zoneMiddle, baseHeatmap)}
              />
              <rect
                className="strike-zone-box"
                height={scaleZ(zoneBottom, baseHeatmap) - scaleZ(zoneTop, baseHeatmap)}
                width={scaleX(zoneRight, baseHeatmap) - scaleX(zoneLeft, baseHeatmap)}
                x={scaleX(zoneLeft, baseHeatmap)}
                y={scaleZ(zoneTop, baseHeatmap)}
              />
              <text className="plot-label delta-heatmap-label" x={padding} y={height - padding / 2}>
                {sideLabels.left}
              </text>
              <text
                className="plot-label delta-heatmap-label delta-heatmap-label--right"
                x={width - padding}
                y={height - padding / 2}
              >
                {sideLabels.right}
              </text>
              {selectedGeometry ? <rect className="scatter-inspection-ring" {...selectedGeometry} /> : null}
            </svg>
          </div>
        </div>
      ) : (
          <div className="empty-state delta-heatmap-empty" role="status">
            <p>
              {isLoading ? requestMessage ?? "Loading period heatmaps..." : error ? `${requestMessage ? `${requestMessage} ` : ""}${error}` :
                hasEmptyPeriod ? `Location share needs pitches within map bounds in both periods. ${emptyPeriodLabel} for this scope.` :
                isMissingHeatmaps ? "Load period heatmaps to see location deltas." : "Run a comparison to see location deltas."}
            </p>
            {!isLoading && (isMissingHeatmaps || error) && onLoadHeatmaps ? (
              <button className="secondary-button compact-action-button" onClick={onLoadHeatmaps} type="button">
                {error ? "Retry Heatmaps" : "Load Heatmaps"}
              </button>
            ) : null}
          </div>
      )}
      {!isCollapsed && baseHeatmap && periodA && periodB ? <ScatterInspection id={inspection.id} emptyLabel="Location readout" label={readout ? (readout === selected ? "Pinned bin" : "Location bin") : undefined}
        instructions="Arrow keys inspect occupied location bins in row order. Home and End jump to the first and last bin. Enter pins a bin. Escape clears the pin."
        readout={keyboardCell ? `Location ${deltaCells.indexOf(keyboardCell) + 1} of ${inspection.length}. ${keyboardCell === selected ? "Pinned. " : ""}${describeBin(keyboardCell.cell, sideLabels)}. ${periodALabel}: ${countLabel(keyboardCell.aCount, "pitch")} out of ${countLabel(periodA.total_count, "located pitch")} in bounds. ${periodBLabel}: ${countLabel(keyboardCell.bCount, "pitch")} out of ${countLabel(periodB.total_count, "located pitch")} in bounds. ${spokenDelta(keyboardCell.delta)}.` : ""}
        details={[
          ["Bin center", readout ? describeBin(readout.cell, sideLabels) : "-"],
          [periodALabel, readout ? `${readout.aCount} / ${periodA.total_count.toLocaleString("en-US")} (${formatPercent(readout.aShare)})` : "-"],
          [periodBLabel, readout ? `${readout.bCount} / ${periodB.total_count.toLocaleString("en-US")} (${formatPercent(readout.bShare)})` : "-"],
          ["Change", readout ? formatPointDelta(readout.delta) : "-"],
        ]} /> : null}
      </div>
    </section>
  );
}

export default CompareDeltaHeatmap;
