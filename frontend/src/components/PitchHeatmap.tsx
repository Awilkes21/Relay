import { canvasScale } from "../chartScale";
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import type { HeatmapMode, PitchHeatmapResponse } from "../api";
import { formatPitchType } from "../pitchTypes";
import { countLabel } from "../text";
import Icon from "./Icon";

type PitchHeatmapProps = {
  collapsible?: boolean;
  heatmap: PitchHeatmapResponse | null;
  mode: HeatmapMode;
  requestedMode?: HeatmapMode | null;
  isLoading: boolean;
  error?: string | null;
  onModeChange?: (mode: HeatmapMode) => void;
  onRetry?: () => void;
  preparedField?: DensityField | null;
  sharedPeak?: number;
  pitcherHand?: string | null;
  subtitle?: string;
  title?: string;
};

type SelectionCircle = {
  cx: number;
  cy: number;
  r: number;
};

type BrushInteraction =
  | {
      type: "draw";
      pointerId: number;
    }
  | {
      type: "resize";
      pointerId: number;
    }
  | {
      type: "move";
      pointerId: number;
      offsetX: number;
      offsetY: number;
    };

const heatmapModes: Array<{ value: HeatmapMode; label: string }> = [
  { value: "all", label: "All Pitches" },
  { value: "whiffs", label: "Whiffs" },
  { value: "hard_contact", label: "Hard Contact" },
  { value: "in_zone", label: "In Zone" },
];

export function heatmapModeLabel(mode: HeatmapMode) {
  return heatmapModes.find(item => item.value === mode)?.label ?? "All Pitches";
}

function mapBounds({ domain }: PitchHeatmapResponse) {
  return `Map bounds: ${-domain.x_max} to ${-domain.x_min} ft across, ${domain.z_min} to ${domain.z_max} ft high.`;
}

const width = 560;
const height = 460;
const padding = 46;
const zoneLeft = -0.83;
const zoneRight = 0.83;
const zoneTop = 3.5;
const zoneBottom = 1.5;
const zoneMiddle = (zoneTop + zoneBottom) / 2;
const resizeHitWidth = 9;
const sampleWidth = 260;
const sampleHeight = 210;
const plotWidth = width - padding * 2;
const plotHeight = height - padding * 2;

type DensityField = { values: Float32Array; peak: number };

export function prepareHeatmap(heatmap: PitchHeatmapResponse | null): DensityField | null {
  if (!heatmap?.total_count || !heatmap.cells.length) return null;
  const values = new Float32Array(sampleWidth * sampleHeight);
  const binWidth = plotWidth / heatmap.x_bins;
  const binHeight = plotHeight / heatmap.z_bins;
  const sigma = Math.max(binWidth, binHeight) * (heatmap.mode === "hard_contact" || heatmap.mode === "whiffs" ? 1.25 : 1.45);
  const influence = sigma * 2.8;
  const stepX = plotWidth / (sampleWidth - 1);
  const stepY = plotHeight / (sampleHeight - 1);

  for (const cell of heatmap.cells) {
    const { centerX, centerY } = cellGeometry(cell, heatmap);
    const x = centerX - padding;
    const y = centerY - padding;
    const xStart = Math.max(0, Math.ceil((x - influence) / stepX));
    const xEnd = Math.min(sampleWidth - 1, Math.floor((x + influence) / stepX));
    const yStart = Math.max(0, Math.ceil((y - influence) / stepY));
    const yEnd = Math.min(sampleHeight - 1, Math.floor((y + influence) / stepY));
    const horizontal = Array.from({ length: xEnd - xStart + 1 }, (_, i) =>
      Math.exp(-((x - (i + xStart) * stepX) ** 2) / (2 * sigma * sigma)),
    );
    for (let row = yStart; row <= yEnd; row += 1) {
      const weight = (cell.count / heatmap.total_count) * Math.exp(-((y - row * stepY) ** 2) / (2 * sigma * sigma));
      for (let col = xStart; col <= xEnd; col += 1) {
        values[row * sampleWidth + col] += weight * horizontal[col - xStart];
      }
    }
  }

  let peak = 0;
  for (const value of values) peak = Math.max(peak, value);
  return { values, peak };
}

export function HeatmapModeControls({ mode, onChange, label = "Heatmap mode", requestedMode }: {
  mode: HeatmapMode;
  onChange: (mode: HeatmapMode) => void;
  label?: string;
  requestedMode?: HeatmapMode | null;
}) {
  return (
    <div className="heatmap-mode-controls" role="group" aria-label={label}>
      {heatmapModes.map(item => (
        <button aria-pressed={mode === item.value} className={`heatmap-mode-button${mode === item.value ? " is-active" : ""}`}
          key={item.value} onClick={() => { if (item.value !== (requestedMode ?? mode)) onChange(item.value); }} type="button">
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function heatmapRequestMessage(mode: HeatmapMode, requestedMode: HeatmapMode, hasMap: boolean, loading: boolean) {
  const requestedLabel = heatmapModeLabel(requestedMode);
  const message = loading ? `Loading ${requestedLabel}...` : `Could not load ${requestedLabel}.`;
  return hasMap && requestedMode !== mode ? `${message} Still showing ${heatmapModeLabel(mode)}.` : message;
}

export function HeatmapLegend({ peak, paired = false }: { peak: number; paired?: boolean }) {
  if (!peak) return null;
  return <div className="heatmap-legend paired-heatmap-legend" role="group"
    aria-label={paired ? "Shared color scale for both periods" : "Heatmap color scale"}
    title="Color shows the smoothed share of pitches within each map's bounds.">
    <span>Smoothed share</span><span>0%</span><span className="heatmap-gradient" aria-hidden="true" />
    <span>{(peak * 100).toFixed(1)}%</span>
  </div>;
}

function scaleX(value: number, heatmap: PitchHeatmapResponse) {
  const { x_min: xMin, x_max: xMax } = heatmap.domain;
  return padding + ((value - xMin) / (xMax - xMin)) * (width - padding * 2);
}

function scaleZ(value: number, heatmap: PitchHeatmapResponse) {
  const { z_min: zMin, z_max: zMax } = heatmap.domain;
  return height - padding - ((value - zMin) / (zMax - zMin)) * (height - padding * 2);
}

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

  return { left: "Left", right: "Right" };
}


function cellGeometry(
  cell: { x_start: number; x_end: number; z_start: number; z_end: number },
  heatmap: PitchHeatmapResponse,
) {
  const xStart = scaleX(pitcherViewX(cell.x_end), heatmap);
  const xEnd = scaleX(pitcherViewX(cell.x_start), heatmap);
  const yTop = scaleZ(cell.z_end, heatmap);
  const yBottom = scaleZ(cell.z_start, heatmap);
  const cellWidth = Math.max(xEnd - xStart, 0);
  const cellHeight = Math.max(yBottom - yTop, 0);

  return {
    xStart,
    xEnd,
    yTop,
    yBottom,
    width: cellWidth,
    height: cellHeight,
    centerX: xStart + cellWidth / 2,
    centerY: yTop + cellHeight / 2,
  };
}

function formatNumber(value: number | null, digits = 1) {
  return value === null ? "-" : value.toFixed(digits);
}

function formatRate(value: number | null | undefined) {
  return value === null || value === undefined ? "-" : `${(value * 100).toFixed(1)}%`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function drawHeatmapCanvas(
  canvas: HTMLCanvasElement,
  heatmap: PitchHeatmapResponse,
  field: DensityField | null,
  sharedPeak?: number,
) {
  const context = canvas.getContext("2d");
  if (!context) return;

  const pixelRatio = window.devicePixelRatio || 1;
  const mode = heatmap.mode;
  canvas.width = width * pixelRatio;
  canvas.height = height * pixelRatio;
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);

  const rootStyles = getComputedStyle(document.documentElement);
  const colorAt = canvasScale(rootStyles, ["heat-low", "heat-mid", "heat-high"]);
  const surface = rootStyles.getPropertyValue("--relay-surface").trim() || "#fbfcfd";
  const surfaceSoft =
    rootStyles.getPropertyValue("--relay-surface-soft").trim() || "#f0f4f7";
  const border = rootStyles.getPropertyValue("--relay-border").trim() || "#d9dee7";
  const background = context.createLinearGradient(0, padding, 0, height - padding);
  background.addColorStop(0, surface);
  background.addColorStop(1, surfaceSoft);
  context.fillStyle = background;
  context.fillRect(padding, padding, plotWidth, plotHeight);
  context.strokeStyle = border;
  context.lineWidth = 1;
  context.strokeRect(padding, padding, plotWidth, plotHeight);

  const maxValue = sharedPeak ?? field?.peak ?? 0;
  if (!field || maxValue <= 0) return;

  const image = new ImageData(sampleWidth, sampleHeight);
  for (let index = 0; index < field.values.length; index += 1) {
    const normalized = field.values[index] / maxValue;
    const color = colorAt(Math.pow(normalized, 0.72));
    const alpha = Math.round(Math.pow(normalized, 0.92) * 228);
    const imageIndex = index * 4;

    image.data[imageIndex] = color[0];
    image.data[imageIndex + 1] = color[1];
    image.data[imageIndex + 2] = color[2];
    image.data[imageIndex + 3] = alpha;
  }

  const fieldCanvas = document.createElement("canvas");
  fieldCanvas.width = sampleWidth;
  fieldCanvas.height = sampleHeight;
  const fieldContext = fieldCanvas.getContext("2d");
  if (!fieldContext) return;

  fieldContext.putImageData(image, 0, 0);
  context.save();
  context.beginPath();
  if (mode === "in_zone") {
    context.rect(
      scaleX(zoneLeft, heatmap),
      scaleZ(zoneTop, heatmap),
      scaleX(zoneRight, heatmap) - scaleX(zoneLeft, heatmap),
      scaleZ(zoneBottom, heatmap) - scaleZ(zoneTop, heatmap),
    );
  } else {
    context.rect(padding, padding, plotWidth, plotHeight);
  }
  context.clip();
  context.imageSmoothingEnabled = true;
  context.drawImage(fieldCanvas, padding, padding, plotWidth, plotHeight);
  context.restore();
}

function cellInCircle(
  cell: PitchHeatmapResponse["cells"][number],
  heatmap: PitchHeatmapResponse,
  circle: SelectionCircle,
) {
  const geometry = cellGeometry(cell, heatmap);
  const distance = Math.hypot(geometry.centerX - circle.cx, geometry.centerY - circle.cy);
  return distance <= circle.r;
}

function weightedAverage(
  cells: PitchHeatmapResponse["cells"],
  field: "average_velocity" | "average_exit_velocity",
) {
  const totals = cells.reduce(
    (current, cell) => {
      const value = cell[field];
      if (value === null) return current;
      const samples = field === "average_velocity" ? cell.velocity_count : cell.exit_velocity_count;
      if (samples == null) return { ...current, incomplete: true };
      return {
        ...current,
        weighted: current.weighted + value * samples,
        count: current.count + samples,
      };
    },
    { weighted: 0, count: 0, incomplete: false },
  );
  return {
    average: totals.count && !totals.incomplete ? totals.weighted / totals.count : null,
    count: totals.incomplete ? null : totals.count,
  };
}

function summarizeSelectedArea(cells: PitchHeatmapResponse["cells"]) {
  const pitchCount = cells.reduce((sum, cell) => sum + cell.count, 0);
  const share = cells.reduce((sum, cell) => sum + cell.share, 0);
  const maxExitVelocity = cells.reduce<number | null>(
    (current, cell) =>
      cell.max_exit_velocity === null
        ? current
        : current === null
          ? cell.max_exit_velocity
          : Math.max(current, cell.max_exit_velocity),
    null,
  );
  const pitchTypeCounts = cells.reduce((counts, cell) => {
    for (const [type, count] of Object.entries(cell.pitch_type_counts ?? {})) {
      counts.set(type, (counts.get(type) ?? 0) + count);
    }
    return counts;
  }, new Map<string, number>());
  const topPitch = cells.every(cell => cell.pitch_type_counts !== undefined) ?
    Array.from(pitchTypeCounts).sort(([a, first], [b, second]) => second - first || a.localeCompare(b))[0] : undefined;

  return {
    pitchCount,
    share,
    averageVelocity: topPitch && topPitch[1] === pitchCount
      ? weightedAverage(cells, "average_velocity").average : null,
    averageExitVelocity: weightedAverage(cells, "average_exit_velocity"),
    maxExitVelocity,
    topPitchType: topPitch?.[0] ?? null,
    topPitchShare: topPitch && pitchCount ? topPitch[1] / pitchCount : null,
  };
}

function minBrushRadius(heatmap: PitchHeatmapResponse) {
  return Math.max(
    (width - padding * 2) / heatmap.x_bins,
    (height - padding * 2) / heatmap.z_bins,
  );
}

function constrainCircle(circle: SelectionCircle) {
  const maxRadius = Math.min(
    circle.cx - padding,
    width - padding - circle.cx,
    circle.cy - padding,
    height - padding - circle.cy,
  );
  const r = clamp(circle.r, 0, Math.max(maxRadius, 0));

  return {
    cx: clamp(circle.cx, padding + r, width - padding - r),
    cy: clamp(circle.cy, padding + r, height - padding - r),
    r,
  };
}

function constrainMovedCircle(cx: number, cy: number, r: number) {
  return {
    cx: clamp(cx, padding + r, width - padding - r),
    cy: clamp(cy, padding + r, height - padding - r),
    r,
  };
}

function pointInsideCircle(point: { x: number; y: number }, circle: SelectionCircle) {
  return Math.hypot(point.x - circle.cx, point.y - circle.cy) <= circle.r;
}

function PitchHeatmap({
  collapsible = true,
  heatmap: response,
  mode,
  requestedMode,
  isLoading,
  error,
  onModeChange,
  onRetry,
  preparedField,
  sharedPeak,
  pitcherHand,
  subtitle,
  title = "Pitch Heatmap",
}: PitchHeatmapProps) {
  const titleId = useId();
  const heatmap = response?.mode === mode ? response : null;
  const field = useMemo(() => preparedField === undefined ? prepareHeatmap(heatmap) : preparedField, [heatmap, preparedField]);
  const cells = heatmap?.cells ?? [];
  const modeLabel = heatmapModeLabel(mode);
  const mapSummary = useMemo(() => heatmap && onModeChange && heatmap.total_count
    ? summarizeSelectedArea(heatmap.cells) : null, [heatmap, Boolean(onModeChange)]);
  const sideLabels = horizontalSideLabels(pitcherHand);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<SVGSVGElement | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [selectionCircle, setSelectionCircle] = useState<SelectionCircle | null>(null);
  const [draftCircle, setDraftCircle] = useState<SelectionCircle | null>(null);
  const [brushInteraction, setBrushInteraction] = useState<BrushInteraction | null>(null);
  const activeCircle = draftCircle ?? selectionCircle;
  const selectedCells =
    heatmap && selectionCircle
      ? cells.filter((cell) => cellInCircle(cell, heatmap, selectionCircle))
      : [];
  const selectedSummary = summarizeSelectedArea(selectedCells);
  const hasSelectedPitches = selectedSummary.pitchCount > 0;

  useEffect(() => {
    setSelectionCircle(null);
    setDraftCircle(null);
    setBrushInteraction(null);
  }, [heatmap]);

  useEffect(() => {
    if (!canvasRef.current || !heatmap) return;
    drawHeatmapCanvas(canvasRef.current, heatmap, field, sharedPeak);
  }, [heatmap, field, sharedPeak]);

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
          if (!canvasRef.current || !heatmap) return;
          drawHeatmapCanvas(canvasRef.current, heatmap, field, sharedPeak);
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
  }, [heatmap, field, sharedPeak]);

  function pointerPoint(event: PointerEvent<SVGElement>) {
    const svg =
      event.currentTarget instanceof SVGSVGElement
        ? event.currentTarget
        : event.currentTarget.ownerSVGElement;
    if (!svg) return null;

    const rect = svg.getBoundingClientRect();
    return {
      x: clamp(((event.clientX - rect.left) / rect.width) * width, padding, width - padding),
      y: clamp(((event.clientY - rect.top) / rect.height) * height, padding, height - padding),
    };
  }

  function startSelection(event: PointerEvent<SVGElement>) {
    const point = pointerPoint(event);
    if (!point) return;

    event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId);
    if (selectionCircle) {
      const distanceFromCenter = Math.hypot(
        point.x - selectionCircle.cx,
        point.y - selectionCircle.cy,
      );
      const isOnBorder = Math.abs(distanceFromCenter - selectionCircle.r) <= resizeHitWidth;

      if (isOnBorder) {
        setBrushInteraction({ type: "resize", pointerId: event.pointerId });
        return;
      }

      if (distanceFromCenter < selectionCircle.r) {
        setBrushInteraction({
          type: "move",
          pointerId: event.pointerId,
          offsetX: point.x - selectionCircle.cx,
          offsetY: point.y - selectionCircle.cy,
        });
        return;
      }
    }

    setBrushInteraction({ type: "draw", pointerId: event.pointerId });
    setSelectionCircle(null);
    setDraftCircle({ cx: point.x, cy: point.y, r: 0 });
  }

  function updateSelection(event: PointerEvent<SVGElement>) {
    if (!brushInteraction) return;
    const point = pointerPoint(event);
    if (!point) return;

    if (brushInteraction.type === "move" && selectionCircle) {
      setSelectionCircle(
        constrainMovedCircle(
          point.x - brushInteraction.offsetX,
          point.y - brushInteraction.offsetY,
          selectionCircle.r,
        ),
      );
      return;
    }

    if (brushInteraction.type === "resize" && selectionCircle && heatmap) {
      setSelectionCircle(
        constrainCircle({
          ...selectionCircle,
          r: Math.max(
            Math.hypot(point.x - selectionCircle.cx, point.y - selectionCircle.cy),
            minBrushRadius(heatmap),
          ),
        }),
      );
      return;
    }

    if (brushInteraction.type === "draw" && draftCircle) {
      setDraftCircle(
        constrainCircle({
          ...draftCircle,
          r: Math.hypot(point.x - draftCircle.cx, point.y - draftCircle.cy),
        }),
      );
    }
  }

  function finishSelection(event: PointerEvent<SVGElement>) {
    if (!brushInteraction) return;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (brushInteraction.type === "draw" && draftCircle && heatmap) {
      setSelectionCircle(
        constrainCircle({ ...draftCircle, r: Math.max(draftCircle.r, minBrushRadius(heatmap)) }),
      );
      setDraftCircle(null);
    }
    setBrushInteraction(null);
  }

  function cancelSelection() {
    setDraftCircle(null);
    setBrushInteraction(null);
  }

  return (
    <section className="chart-panel" aria-labelledby={titleId} aria-describedby={`${titleId}-count`} onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || (!selectionCircle && !brushInteraction)) return;
      event.preventDefault();
      setSelectionCircle(null);
      cancelSelection();
      overlayRef.current?.focus({ preventScroll: true });
    }}>
      <div className="chart-heading collapsible-heading location-chart-heading">
        <div>
          <h3 id={titleId}>{title}</h3>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        <div className="section-actions">
          <span id={`${titleId}-count`}>
            {heatmap ? <>
              <strong>In bounds:</strong> {countLabel(heatmap.total_count, "located pitch")}
              {onModeChange && mode !== "all" ? ` | ${modeLabel.toLowerCase()}` : null}
            </> : isLoading ? "Loading..." : error ? "Unavailable" : "Not loaded"}
          </span>
          {collapsible ? (
            <button
              aria-label={isCollapsed ? `Expand ${title}` : `Collapse ${title}`}
              aria-controls={`${titleId}-body`}
              aria-expanded={!isCollapsed}
              className="disclosure-button"
              onClick={() => setIsCollapsed((current) => !current)}
              title={isCollapsed ? "Expand" : "Collapse"}
              type="button"
            >
              <Icon name={isCollapsed ? "chevronRight" : "chevronDown"} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="chart-body" id={`${titleId}-body`} hidden={collapsible && isCollapsed}>
      <div className="heatmap-controls">
      {onModeChange ? <div className="heatmap-tools">
        <HeatmapModeControls mode={mode} onChange={onModeChange} requestedMode={isLoading ? requestedMode : null} />
        <HeatmapLegend peak={field?.peak ?? 0} />
      </div> : null}
      {mapSummary && <dl className="map-scope">
        {mapSummary.topPitchType && <div><dt>Most frequent</dt>
          <dd>{formatPitchType(mapSummary.topPitchType)} ({formatRate(mapSummary.topPitchShare)})</dd>
        </div>}
        {mapSummary.averageVelocity !== null && <div><dt>Mean velocity</dt><dd>{formatNumber(mapSummary.averageVelocity)} mph</dd></div>}
        <div><dt>Tracked exit velocity</dt><dd>{mapSummary.averageExitVelocity.count === null
          ? "-" : countLabel(mapSummary.averageExitVelocity.count, "pitch")}</dd></div>
      </dl>}
      {onModeChange && heatmap && <p className="heatmap-bounds">{mapBounds(heatmap)}</p>}
      {onModeChange && isLoading && requestedMode ? <p className="heatmap-request-note" role="status">{heatmapRequestMessage(mode, requestedMode, Boolean(heatmap), true)}</p> : null}
      {error ? <div className="explorer-panel-status heatmap-request-note">
        <p role="status">{requestedMode ? `${heatmapRequestMessage(mode, requestedMode, Boolean(heatmap), false)} ` : ""}{error}</p>
        {onModeChange ? <button className="secondary-button compact-action-button" type="button" onClick={onRetry ?? (() => onModeChange(requestedMode ?? mode))}>Retry pitch heatmap</button> : null}
      </div> : null}

      </div>
      {heatmap && cells.length ? <div className="strike-zone-frame heatmap-frame">
          <div className="heatmap-canvas-wrap">
            <canvas
              aria-hidden="true"
              className="heatmap-canvas"
              height={height}
              ref={canvasRef}
              width={width}
            />
            <svg
              aria-label="Pitch location heatmap"
              ref={overlayRef}
              aria-describedby={cells.length ? `${titleId}-brush-instructions` : undefined}
              tabIndex={cells.length ? 0 : undefined}
              onKeyDown={(event) => {
                if (!cells.length || event.altKey || event.ctrlKey || event.metaKey || !["Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "-"].includes(event.key)) return;
                event.preventDefault();
                const circle = selectionCircle ?? { cx: width / 2, cy: height / 2, r: 55 };
                const r = Math.min((height - padding * 2) / 2,
                  Math.max(minBrushRadius(heatmap), circle.r + (event.key === "+" ? 5 : event.key === "-" ? -5 : 0)));
                setSelectionCircle(constrainMovedCircle(
                  circle.cx + (event.key === "ArrowRight" ? 10 : event.key === "ArrowLeft" ? -10 : 0),
                  circle.cy + (event.key === "ArrowDown" ? 10 : event.key === "ArrowUp" ? -10 : 0), r,
                ));
              }}
              className="heatmap-overlay"
              onPointerCancel={cancelSelection}
              onPointerMove={updateSelection}
              onPointerUp={finishSelection}
              role="img"
              viewBox={`0 0 ${width} ${height}`}
            >
              <rect
                className={
                  selectionCircle
                    ? "heatmap-brush-target has-selection"
                    : "heatmap-brush-target"
                }
                height={height - padding * 2}
                onPointerDown={startSelection}
                width={width - padding * 2}
                x={padding}
                y={padding}
              />
              {activeCircle ? (
                <>
                  <circle
                    className={
                      draftCircle
                        ? "heatmap-selection-circle is-drawing"
                        : "heatmap-selection-circle"
                    }
                    cx={activeCircle.cx}
                    cy={activeCircle.cy}
                    r={activeCircle.r}
                  />
                  {!draftCircle ? (
                    <circle
                      className="heatmap-selection-hit-ring"
                      cx={activeCircle.cx}
                      cy={activeCircle.cy}
                      onPointerDown={startSelection}
                      r={activeCircle.r}
                    />
                  ) : null}
                </>
              ) : null}
              <line
                className="plot-axis"
                x1={scaleX(0, heatmap)}
                x2={scaleX(0, heatmap)}
                y1={padding}
                y2={height - padding}
              />
              <line
                className="plot-axis"
                x1={padding}
                x2={width - padding}
                y1={scaleZ(zoneMiddle, heatmap)}
                y2={scaleZ(zoneMiddle, heatmap)}
              />
              <rect
                className="strike-zone-box"
                x={scaleX(zoneLeft, heatmap)}
                y={scaleZ(zoneTop, heatmap)}
                width={scaleX(zoneRight, heatmap) - scaleX(zoneLeft, heatmap)}
                height={scaleZ(zoneBottom, heatmap) - scaleZ(zoneTop, heatmap)}
              />
              <text className="plot-label heatmap-side-label" x={padding} y={height - padding / 2}>
                {sideLabels.left}
              </text>
              <text
                className="plot-label heatmap-side-label heatmap-side-label--right"
                x={width - padding}
                y={height - padding / 2}
              >
                {sideLabels.right}
              </text>
            </svg>
          </div>
      </div> : heatmap ? <p className="empty-state" role="status">No located pitches for this heatmap.</p> :
        isLoading ? <div className="heatmap-placeholder" aria-hidden="true" /> : null}

      <span className="sr-only" id={`${titleId}-brush-instructions`}>Enter starts a region selection. Arrow keys move it. Plus and minus resize it. Escape clears it.</span>
      <span className="sr-only" role="status" aria-atomic="true">{selectionCircle ?
        `${countLabel(selectedSummary.pitchCount, "pitch")} in the selected region, ${formatRate(selectedSummary.share)} of pitches within map bounds.` : ""}</span>
      {selectionCircle ? (
        <section className="heatmap-selection-panel" aria-label="Selected heatmap area">
          <header>
            <h4>Selected area</h4>
            <strong>
              {hasSelectedPitches ? countLabel(selectedSummary.pitchCount, "pitch") : "No pitches"}
            </strong>
            <button className="icon-action-button" aria-label="Clear selection" title="Clear selection" type="button" onClick={() => {
              setSelectionCircle(null);
              overlayRef.current?.focus({ preventScroll: true });
            }}><Icon name="x" /></button>
          </header>
          {hasSelectedPitches ? (
            <dl>
              <div><dt>Share of mapped pitches</dt><dd>{formatRate(selectedSummary.share)}</dd></div>
              <div><dt>Top pitch</dt><dd>{selectedSummary.topPitchType ? `${formatPitchType(selectedSummary.topPitchType)} (${formatRate(selectedSummary.topPitchShare)})` : "-"}</dd></div>
              {selectedSummary.averageVelocity !== null && <div><dt>Avg velocity</dt><dd>{formatNumber(selectedSummary.averageVelocity)} mph</dd></div>}
              <div><dt>Avg exit velocity</dt><dd>
                {selectedSummary.averageExitVelocity.average === null ? "-" : `${formatNumber(selectedSummary.averageExitVelocity.average)} mph`}
                {selectedSummary.averageExitVelocity.average !== null && selectedSummary.averageExitVelocity.count !== null
                  ? <small>{countLabel(selectedSummary.averageExitVelocity.count, "measurement")}</small> : null}
              </dd></div>
              <div><dt>Max exit velocity</dt><dd>{selectedSummary.maxExitVelocity === null ? "-" : `${formatNumber(selectedSummary.maxExitVelocity)} mph`}</dd></div>
            </dl>
          ) : (
            <p>There are no pitches in the selected bins. The surrounding color is smoothed density.</p>
          )}
          {hasSelectedPitches ? <p>Includes pitches in bins whose centers fall inside the circle.</p> : null}
        </section>
      ) : null}
      </div>
    </section>
  );
}

export default PitchHeatmap;
