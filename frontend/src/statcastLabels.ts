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
