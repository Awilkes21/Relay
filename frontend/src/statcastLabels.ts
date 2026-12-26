import type { DataQualityMetric } from "./api";
import { countLabel } from "./text";

function dataQualityMetric(metrics: DataQualityMetric[], key: string) {
  return metrics.find((metric) => metric.key === key);
}

export function armAngleQualityMessage(metrics: DataQualityMetric[]) {
  const armAngle = dataQualityMetric(metrics, "arm_angle");
  if (!armAngle || armAngle.denominator_count === 0 || armAngle.missing_count === 0) return null;
  if ((armAngle.available_rate ?? 1) >= 0.95 && armAngle.missing_count < 10) return null;

  return `Arm angle is available for ${armAngle.available_count} of ${countLabel(
    armAngle.denominator_count,
    "matching pitch",
  )}; arm-slot references may be incomplete.`;
}

export function battedBallQualityMessage(metrics: DataQualityMetric[]) {
  const battedBall = dataQualityMetric(metrics, "batted_ball");
  if (!battedBall) return null;
  if (battedBall.denominator_count === 0) {
    return "No balls in play matched these filters.";
  }
  if ((battedBall.available_rate ?? 1) >= 0.9 && battedBall.denominator_count >= 20) return null;

  return `Exit velocity and launch angle are available for ${battedBall.available_count} of ${countLabel(
    battedBall.denominator_count,
    "ball in play",
    "balls in play",
  )} for these filters.`;
}

export const strikeRateDefinition = "Called strikes, swinging strikes (including blocked), fouls, foul bunts, foul tips and balls in play divided by all pitches. Excludes missed bunts.";
export const whiffRateDefinition = "Swinging strikes (including blocked) and missed bunts divided by all pitches, not swings.";
export const zoneRateDefinition = "Pitches inside Relay's fixed strike zone divided by pitches with both plate location coordinates.";
export const hardHitRateDefinition = "Contact at 95 mph or faster divided by all contact with tracked exit velocity.";

export function formatCoverageRate(value: number | null | undefined) {
  if (value == null) return "-";
  const percent = value * 100;
  if (percent > 0 && percent < 0.1) return "<0.1%";
  if (percent > 99.9 && percent < 100) return ">99.9%";
  return `${percent.toFixed(1)}%`;
}
