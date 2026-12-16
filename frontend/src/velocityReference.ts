import distributions from "./velocity-reference.json";

const reference: Record<string, Record<string, number[][]>> = distributions;

export function velocityRank(season: string, code: string, velocity: number | null, count: number) {
  const bins = reference[season]?.[code];
  if (!bins || velocity == null || count < 30) return null;
  const value = Math.round(velocity * 10);
  let total = 0;
  let below = 0;
  for (const [speed, n] of bins) {
    total += n;
    below += speed < value ? n : speed === value ? n / 2 : 0;
  }
  return { percentile: Math.round(100 * below / total), total };
}
