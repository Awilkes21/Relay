import { useEffect, useMemo, useState } from "react";
import type { PitchResult } from "../api";
import { formatPitchType, pitchColor } from "../pitchTypes";
import { countLabel } from "../text";
import Icon from "./Icon";
import ScatterInspection from "./ScatterInspection";
import { useScatterInspection } from "./useScatterInspection";

type MovementChartProps = {
  pitches: PitchResult[];
  sampleLabel?: string;
};

type PlottedMovementPitch = PitchResult & {
  horizontalBreak: number;
  inducedVerticalBreak: number;
  armAngle: number | null;
};

const width = 560;
const height = 560;
const padding = 72;
const minDomainInches = 30;

function movementScale(maxDistance: number) {
  const targetStep = maxDistance / 4;
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  const step = Math.max(10, ([1, 2, 5, 10].find(value => value * magnitude >= targetStep) ?? 10) * magnitude);
  return { step, limit: Math.ceil(maxDistance / step) * step };
}


function scaleX(value: number, domainMax: number) {
  return padding + ((value + domainMax) / (domainMax * 2)) * (width - padding * 2);
}

function scaleY(value: number, domainMax: number) {
  return height - padding - ((value + domainMax) / (domainMax * 2)) * (height - padding * 2);
}


function pitcherViewHorizontalBreak(pfxX: number) {
  return pfxX * -12;
}

function pitcherHandedness(pitches: PitchResult[]) {
  const hands = new Set(
    pitches
      .map((pitch) => pitch.p_throws)
      .filter((hand): hand is string => hand === "L" || hand === "R"),
  );
  return hands.size === 1 ? Array.from(hands)[0] : null;
}

function horizontalSideLabels(handedness: string | null) {
  if (handedness === "R") {
    return { left: "Glove", right: "Arm" };
  }
  if (handedness === "L") {
    return { left: "Arm", right: "Glove" };
  }
  return { left: "Left", right: "Right" };
}

function formatNumber(value: number | null, digits = 1) {
  return value === null ? "-" : value.toFixed(digits);
}

function formatSpin(value: number | null) {
  return value === null ? "-" : `${Math.round(value)} rpm`;
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function armAngleLine(
  angle: number | null,
  handedness: string | null,
  centerX: number,
  centerY: number,
  radius: number,
) {
  if (angle === null || handedness === null) return null;
  const direction = handedness === "L" ? -1 : 1;
  const radians = (angle * Math.PI) / 180;
  return {
    x2: centerX + Math.cos(radians) * radius * direction,
    y2: centerY - Math.sin(radians) * radius,
  };
}

function MovementChart({ pitches, sampleLabel }: MovementChartProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showCenter, setShowCenter] = useState(false);
  const [selectedPitch, setSelectedPitch] = useState<PlottedMovementPitch | null>(null);
  const [hoveredPitch, setHoveredPitch] = useState<PlottedMovementPitch | null>(null);
  const handedness = pitcherHandedness(pitches);
  const sideLabels = horizontalSideLabels(handedness);
  const plottedPitches = useMemo(() => pitches
    .flatMap((pitch): PlottedMovementPitch[] => pitch.pfx_x !== null && pitch.pfx_z !== null && Number.isFinite(pitch.pfx_x) && Number.isFinite(pitch.pfx_z) ? [{
      ...pitch,
      horizontalBreak: pitcherViewHorizontalBreak(pitch.pfx_x),
      inducedVerticalBreak: pitch.pfx_z * 12,
      armAngle: Number.isFinite(pitch.arm_angle) ? pitch.arm_angle : null,
    }] : []), [pitches]);
  const centerPitches = useMemo(() => plottedPitches.filter(pitch => Math.hypot(pitch.horizontalBreak, pitch.inducedVerticalBreak) <= minDomainInches), [plottedPitches]);
  const outsideCount = plottedPitches.length - centerPitches.length;
  const isCentered = showCenter && outsideCount > 0;
  const shownPitches = isCentered ? centerPitches : plottedPitches;
  const maxDistance = plottedPitches.reduce((max, pitch) => Math.max(max, Math.hypot(pitch.horizontalBreak, pitch.inducedVerticalBreak)), minDomainInches);
  const { step, limit: domainMax } = movementScale(isCentered ? minDomainInches : maxDistance);
  const centerX = scaleX(0, domainMax);
  const centerY = scaleY(0, domainMax);
  const plotRadius = (width - padding * 2) / 2;
  const ringValues = Array.from({ length: Math.round(domainMax / step) }, (_item, index) => step * (index + 1));
  const armSamples = shownPitches.flatMap(pitch => pitch.armAngle === null ? [] : [pitch.armAngle]);
  const averageArmSlot = average(armSamples);
  const armSlotLine = armAngleLine(
    averageArmSlot,
    handedness,
    centerX,
    centerY,
    plotRadius,
  );
  const groups = useMemo(() => {
    const byType = new Map<string, PlottedMovementPitch[]>();
    for (const pitch of shownPitches) {
      const type = pitch.pitch_type || "Unknown";
      if (!byType.has(type)) byType.set(type, []);
      byType.get(type)!.push(pitch);
    }
    return Array.from(byType, ([type, group]) => ({
      type,
      count: group.length,
      hb: average(group.map(pitch => pitch.horizontalBreak)),
      ivb: average(group.map(pitch => pitch.inducedVerticalBreak)),
    })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
  }, [shownPitches]);
  const togglePitch = (pitch: PlottedMovementPitch) => setSelectedPitch(current => current === pitch ? null : pitch);
  const inspection = useScatterInspection(shownPitches, togglePitch);
  const keyboardPitch = inspection.point;
  const tooltipPitch = hoveredPitch ?? keyboardPitch ?? selectedPitch;

  useEffect(() => {
    setShowCenter(false);
  }, [pitches]);

  useEffect(() => {
    setSelectedPitch(null);
    setHoveredPitch(null);
  }, [shownPitches]);

  function movementPoint(pitch: PlottedMovementPitch) {
    return {
      x: scaleX(pitch.horizontalBreak, domainMax),
      y: scaleY(pitch.inducedVerticalBreak, domainMax),
    };
  }

  return (
    <section
      className={`chart-panel movement-chart${isExpanded ? " movement-chart--wide" : ""}`}
      aria-labelledby={`${inspection.id}-title`}
      onKeyDown={event => {
        if (event.key !== "Escape" || event.defaultPrevented || !selectedPitch) return;
        event.preventDefault();
        setSelectedPitch(null);
        document.getElementById(`${inspection.id}-plot`)?.focus({ preventScroll: true });
      }}
    >
      <div className="chart-heading collapsible-heading">
        <div>
          <h3 id={`${inspection.id}-title`}>Movement</h3>
          {sampleLabel && <p>{sampleLabel}</p>}
        </div>
        <div className="section-actions">
          <span>{countLabel(shownPitches.length, "plotted pitch")} | pitcher view</span>
          <button
            aria-label={isCollapsed ? "Show movement chart" : "Hide movement chart"}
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
      {pitches.length > plottedPitches.length && <p className="inline-note">{countLabel(pitches.length - plottedPitches.length, "pitch")} without both movement measurements.</p>}
      {plottedPitches.length ? <>
      <div className="movement-summary">
      <div className="strike-zone-toolbar movement-toolbar">
        <div className="strike-zone-toolbar-row">
          <span className="chart-view-note strike-zone-orientation">
            Outer ring: {domainMax} in
          </span>
          {outsideCount > 0 && <div className="zoom-controls" role="group" aria-label="Movement scale">
            <button type="button" className={`zoom-button${isCentered ? "" : " is-active"}`} aria-pressed={!isCentered} onClick={() => setShowCenter(false)}>Full range</button>
            <button type="button" className={`zoom-button${isCentered ? " is-active" : ""}`} aria-pressed={isCentered} onClick={() => setShowCenter(true)}>30 in radius</button>
          </div>}
          <button
            aria-label={isExpanded ? "Collapse expanded movement chart" : "Expand movement chart"}
            className="secondary-button compact-action-button"
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded((current) => !current)}
            title={isExpanded ? "Collapse" : "Expand"}
            type="button"
          >
            <Icon name={isExpanded ? "minimize" : "maximize"} />
          </button>
        </div>
      </div>
      {groups.length > 0 && <table className="movement-averages">
        <caption>Mean break of plotted pitches</caption>
        <thead><tr><th scope="col">Pitch</th><th scope="col">Count</th><th scope="col">HB (in)</th><th scope="col">IVB (in)</th></tr></thead>
        <tbody>{groups.map(({ type, count, hb, ivb }) => (
          <tr key={type} className={tooltipPitch && (tooltipPitch.pitch_type || "Unknown") === type ? "inspected" : undefined}>
            <th scope="row"><span style={{ borderColor: pitchColor(type) }}>{formatPitchType(type)}</span></th>
            <td>{count.toLocaleString()}</td><td>{formatNumber(hb)}</td><td>{formatNumber(ivb)}</td>
          </tr>
        ))}</tbody>
      </table>}

      {isCentered && <p className="inline-note" role="status">{countLabel(outsideCount, "pitch")} outside the 30 in radius.</p>}
      {armSlotLine && <p className="inline-note movement-arm-summary">Mean arm angle: {formatNumber(averageArmSlot, 0)} deg ({countLabel(armSamples.length, "measured pitch")})</p>}
      </div>
      {shownPitches.length ? <>
      <div className="strike-zone-frame movement-plot-frame">
        <svg
          aria-label="Pitch movement scatter plot"
          id={`${inspection.id}-plot`}
          className="strike-zone-chart scatter-keyboard-plot"
          role="img"
          {...inspection.plotProps}
          viewBox={`0 0 ${width} ${height}`}
        >
          <circle
            className="movement-plot-background"
            cx={centerX}
            cy={centerY}
            r={plotRadius}
          />
          {ringValues.map(ringValue => <circle key={ringValue} className="movement-ring" cx={centerX} cy={centerY} r={ringValue / domainMax * plotRadius} />)}
          <line
            className="plot-axis"
            x1={centerX}
            x2={centerX}
            y1={centerY - plotRadius}
            y2={centerY + plotRadius}
          />
          <line
            className="plot-axis"
            x1={centerX - plotRadius}
            x2={centerX + plotRadius}
            y1={centerY}
            y2={centerY}
          />
          <text className="plot-label movement-label movement-label--top" x={centerX} y={padding - 24}>
            IVB (in)
          </text>
          <text className="plot-label movement-label movement-label--bottom" x={centerX} y={height - padding + 46}>
            HB (in)
          </text>
          <text className="plot-label movement-label movement-label--left" x={8} y={centerY}>
            {sideLabels.left}
          </text>
          <text className="plot-label movement-label movement-label--right" x={width - 8} y={centerY}>
            {sideLabels.right}
          </text>
          {armSlotLine ? (
            <g>
              <line
                className="movement-arm-angle-line"
                x1={centerX}
                x2={armSlotLine.x2}
                y1={centerY}
                y2={armSlotLine.y2}
              />
            </g>
          ) : null}
          {shownPitches.map((pitch, index) => {
            const point = movementPoint(pitch);
            return (
              <g key={`${pitch.horizontalBreak}-${pitch.inducedVerticalBreak}-${index}`}>
                <circle
                  className={
                    selectedPitch === pitch
                      ? "pitch-point pitch-point--selected"
                      : "pitch-point"
                  }
                  cx={point.x}
                  cy={point.y}
                  fill={pitchColor(pitch.pitch_type)}
                  onClick={() => { inspection.seek(pitch); togglePitch(pitch); }}
                  onMouseEnter={() => setHoveredPitch(pitch)}
                  onMouseLeave={() => setHoveredPitch(null)}
                  r="5"
                />
              </g>
            );
          })}
          {tooltipPitch ? <circle className="scatter-inspection-ring" cx={scaleX(tooltipPitch.horizontalBreak, domainMax)} cy={scaleY(tooltipPitch.inducedVerticalBreak, domainMax)} r="10" /> : null}
          {ringValues.map(ringValue => <text key={ringValue} className="plot-label movement-ring-label"
            x={centerX + 14} y={centerY + ringValue / domainMax * plotRadius}>{ringValue}</text>)}
        </svg>
      </div>
      <ScatterInspection id={inspection.id} label={tooltipPitch ? `${formatPitchType(tooltipPitch.pitch_type)}${tooltipPitch === selectedPitch ? " | Selected pitch" : ""}` : undefined}
        details={tooltipPitch ? [
          ["Game", tooltipPitch.game_date ?? "-"],
          ["Velo", tooltipPitch.release_speed === null ? "-" : `${tooltipPitch.release_speed.toFixed(1)} mph`],
          ["Spin", formatSpin(tooltipPitch.release_spin_rate)],
          ["HB", `${tooltipPitch.horizontalBreak.toFixed(1)} in`],
          ["IVB", `${tooltipPitch.inducedVerticalBreak.toFixed(1)} in`],
          ["Arm angle", tooltipPitch.armAngle === null ? "-" : `${tooltipPitch.armAngle.toFixed(0)} deg`],
        ] : undefined}
        readout={keyboardPitch ? `Pitch ${inspection.index + 1} of ${inspection.length}. ${formatPitchType(keyboardPitch.pitch_type)}. Horizontal break ${keyboardPitch.horizontalBreak.toFixed(1)} inches. Induced vertical break ${keyboardPitch.inducedVerticalBreak.toFixed(1)} inches.${selectedPitch === keyboardPitch ? " Selected." : ""}` : ""} />

      {selectedPitch ? <button className="secondary-button compact-action-button movement-clear" type="button" onClick={() => {
        setSelectedPitch(null);
        document.getElementById(`${inspection.id}-plot`)?.focus({ preventScroll: true });
      }}>Clear selection</button> : null}
      </> : <p className="chart-empty">No pitches in the 30 in radius.</p>}
      </> : <p className="chart-empty">No movement values to plot.</p>}
      </div>
    </section>
  );
}

export default MovementChart;
