import { canvasScale } from "../chartScale";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { PitchHeatmapCell, PitchHeatmapResponse } from "../api";
import Icon from "./Icon";
import ScatterInspection from "./ScatterInspection";
import { useScatterInspection } from "./useScatterInspection";
import { formatPitchType } from "../pitchTypes";
import { countLabel } from "../text";
import { heatmapModeLabel } from "./PitchHeatmap";

type CompareDeltaHeatmapProps = {
  periodA: PitchHeatmapResponse | null;
  periodB: PitchHeatmapResponse | null;
  isLoading: boolean;
  error?: string | null;
  onLoadHeatmaps?: () => void;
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
  return `${(value * 100).toFixed(1)}%`;
}

function formatPointDelta(value: number) {
  const points = value * 100;
  return `${points > 0 ? "+" : ""}${points.toFixed(1)} pts`;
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

function formatReadableDate(value?: string) {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatPeriod(start?: string, end?: string) {
  return start && end
    ? `${formatReadableDate(start)} to ${formatReadableDate(end)}`
    : "selected period";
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

  if (cells.length === 0 || maxAbsDelta <= 0) return;

  const sampleWidth = Math.round(plotWidth);
  const sampleHeight = Math.round(plotHeight);
  const field = new Float32Array(sampleWidth * sampleHeight);
  const binWidth = plotWidth / heatmap.x_bins;
  const binHeight = plotHeight / heatmap.z_bins;
  const sigma = Math.max(binWidth, binHeight) * 1.05;
  const influenceRadius = sigma * 2.45;
  const points = cells
    .filter((cell) => Math.abs(cell.delta) > 0.0001)
    .map((cell) => {
      const geometry = cellGeometry(cell.cell, heatmap);
      const support = Math.min(1, (cell.aCount + cell.bCount) / 8);
      return {
        x: geometry.x + geometry.width / 2,
        y: geometry.y + geometry.height / 2,
        weight: cell.delta * support,
      };
    });
  let maxValue = 0;

  for (let y = 0; y < sampleHeight; y += 1) {
    const canvasY = padding + y + 0.5;
    for (let x = 0; x < sampleWidth; x += 1) {
      const canvasX = padding + x + 0.5;
      let value = 0;

      for (const point of points) {
        const dx = canvasX - point.x;
        const dy = canvasY - point.y;
        if (Math.abs(dx) > influenceRadius || Math.abs(dy) > influenceRadius) continue;
        value += point.weight * Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
      }

      const index = y * sampleWidth + x;
      field[index] = value;
      maxValue = Math.max(maxValue, Math.abs(value));
    }
  }

  if (maxValue <= 0) return;

  const image = new ImageData(sampleWidth, sampleHeight);
  for (let index = 0; index < field.length; index += 1) {
    const normalized = field[index] / maxValue;
    const magnitude = Math.abs(normalized);
    const cutoff = 0.22;
    const visibleValue = magnitude <= cutoff ? 0 : (magnitude - cutoff) / (1 - cutoff);
    const color = colorAt((1 + Math.sign(normalized) * Math.pow(visibleValue, 0.72)) / 2);
    const imageIndex = index * 4;

    image.data[imageIndex] = color[0];
    image.data[imageIndex + 1] = color[1];
    image.data[imageIndex + 2] = color[2];
    image.data[imageIndex + 3] =
      visibleValue <= 0 ? 0 : Math.min(238, 44 + Math.pow(visibleValue, 0.72) * 194);
  }

  const fieldCanvas = document.createElement("canvas");
  fieldCanvas.width = sampleWidth;
  fieldCanvas.height = sampleHeight;
  const fieldContext = fieldCanvas.getContext("2d");
  if (!fieldContext) return;

  fieldContext.putImageData(image, 0, 0);
  context.imageSmoothingEnabled = false;
  context.drawImage(fieldCanvas, padding, padding, plotWidth, plotHeight);
}

function CompareDeltaHeatmap({
  periodA,
  periodB,
  isLoading,
  error,
  periodAEnd,
  periodAStart,
  periodBEnd,
  periodBStart,
  onLoadHeatmaps,
  pitcherHand,
  batterHand,
  pitchType,
}: CompareDeltaHeatmapProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredCell, setHoveredCell] = useState<DeltaCell>();
  const hasPeriodDates = Boolean(periodAStart && periodAEnd && periodBStart && periodBEnd);
  const isMissingHeatmaps = hasPeriodDates && (!periodA || !periodB);
  const hasEmptyPeriod = Boolean(periodA && periodB && (!periodA.total_count || !periodB.total_count));
  const emptyPeriodLabel = !periodA?.total_count && !periodB?.total_count ? "Neither period has any" :
    !periodA?.total_count ? "Period 1 has none" : "Period 2 has none";
  const baseHeatmap = periodA?.total_count && periodB?.total_count ? periodB : null;
  const sideLabels = horizontalSideLabels(pitcherHand);
  const deltaCells = useMemo(
    () => (periodA?.total_count && periodB?.total_count ? buildDeltaCells(periodA, periodB)
      .sort((a, b) => b.cell.z_bin - a.cell.z_bin || b.cell.x_bin - a.cell.x_bin) : []),
    [periodA, periodB],
  );
  const inspection = useScatterInspection(deltaCells);
  const readout = (hoveredCell && deltaCells.includes(hoveredCell) ? hoveredCell : undefined) ?? inspection.point;
  const selectedGeometry = readout && baseHeatmap ? cellGeometry(readout.cell, baseHeatmap) : null;
  const maxAbsDelta = useMemo(
    () => deltaCells.reduce((max, cell) => Math.max(max, Math.abs(cell.delta)), 0),
    [deltaCells],
  );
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

  useEffect(() => {
    if (!canvasRef.current || !baseHeatmap) return;
    drawDeltaCanvas(canvasRef.current, baseHeatmap, deltaCells, maxAbsDelta);
  }, [baseHeatmap, deltaCells, maxAbsDelta]);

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

  function updateHover(event: PointerEvent<SVGSVGElement>) {
    if (!baseHeatmap) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const point = {
      x: ((event.clientX - rect.left) / rect.width) * width,
      y: ((event.clientY - rect.top) / rect.height) * height,
    };
    const cell = deltaCells.find((cell) =>
      cellContainsPoint(cell, baseHeatmap, point),
    );
    setHoveredCell(cell);
  }

  return (
    <section className="chart-panel delta-heatmap-panel" aria-labelledby={`${inspection.id}-title`}>
      <div className="chart-heading collapsible-heading">
        <div>
          <h3 id={`${inspection.id}-title`}>Location Share Delta</h3>
          <p>
            Period 2 ({formatPeriod(periodBStart, periodBEnd)}) minus Period 1 (
            {formatPeriod(periodAStart, periodAEnd)}) | {formatScope(pitchType, batterHand)} |
            {periodB && periodB.mode !== "all" ? ` ${heatmapModeLabel(periodB.mode)} |` : null}
            color scaled within this comparison
          </p>
        </div>
        <div className="section-actions">
          <span>
            {isLoading
              ? "Loading..."
              : periodA && periodB ? `${countLabel(periodA.total_count, "located Period 1 pitch")} | ${countLabel(periodB.total_count, "located Period 2 pitch")}` : ""}
          </span>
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
      {baseHeatmap && error ? <div className="error-banner" role="status">{error} {onLoadHeatmaps ? (
        <button className="secondary-button compact-action-button" onClick={onLoadHeatmaps} type="button">Retry Heatmaps</button>
      ) : null}</div> : null}
      {baseHeatmap ? <div className="delta-heatmap-tools">
        <div className="delta-heatmap-legend" aria-label="Delta heatmap legend">
          <span>Period 2 lower</span>
          <div className="delta-heatmap-gradient" />
          <span>Period 2 higher</span>
        </div>
        <div className="delta-heatmap-callouts">
          <span>
            Biggest increase{" "}
            <strong>{biggestIncrease && biggestIncrease.delta > 0 ? formatPointDelta(biggestIncrease.delta) : "-"}</strong>
          </span>
          <span>
            Biggest decrease{" "}
            <strong>{biggestDecrease && biggestDecrease.delta < 0 ? formatPointDelta(biggestDecrease.delta) : "-"}</strong>
          </span>
        </div>
      </div> : null}

      {baseHeatmap ? (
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
              onPointerMove={updateHover}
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
              <text className="plot-label delta-heatmap-label" x={padding} y={height - 18}>
                {sideLabels.left}
              </text>
              <text
                className="plot-label delta-heatmap-label delta-heatmap-label--right"
                x={width - padding}
                y={height - 18}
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
              {isLoading ? "Loading period heatmaps..." : error ? error :
                hasEmptyPeriod ? `Location share needs located pitches in both periods. ${emptyPeriodLabel} for this scope.` :
                isMissingHeatmaps ? "Load period heatmaps to see location deltas." : "Run a comparison to see location deltas."}
            </p>
            {!isLoading && (isMissingHeatmaps || error) && onLoadHeatmaps ? (
              <button className="secondary-button compact-action-button" onClick={onLoadHeatmaps} type="button">
                {error ? "Retry Heatmaps" : "Load Heatmaps"}
              </button>
            ) : null}
          </div>
      )}
      {baseHeatmap ? <ScatterInspection id={inspection.id} emptyLabel="Location readout" label={readout ? "Selected location" : undefined}
        instructions="Arrow keys inspect occupied location bins in row order. Home and End jump to the first and last bin."
        readout={inspection.point ? `Location ${inspection.index + 1} of ${inspection.length}. Period 1: ${countLabel(inspection.point.aCount, "pitch")}. Period 2: ${countLabel(inspection.point.bCount, "pitch")}. Change ${formatPointDelta(inspection.point.delta)}.` : ""}
        details={readout ? [
          ["Period 1", `${countLabel(readout.aCount, "pitch")} (${formatPercent(readout.aShare)})`],
          ["Period 2", `${countLabel(readout.bCount, "pitch")} (${formatPercent(readout.bShare)})`],
          ["Change", formatPointDelta(readout.delta)],
        ] : undefined} /> : null}
      </div>
    </section>
  );
}

export default CompareDeltaHeatmap;
