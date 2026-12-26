const pitchTypeLabels: Record<string, string> = {
  CH: "Changeup",
  CS: "Slow Curve",
  CU: "Curveball",
  EP: "Eephus",
  FA: "Fastball",
  FC: "Cutter",
  FF: "Four-Seam Fastball",
  FO: "Forkball",
  FS: "Splitter",
  KC: "Knuckle Curve",
  KN: "Knuckleball",
  PO: "Pitchout",
  SC: "Screwball",
  SI: "Sinker",
  SL: "Slider",
  ST: "Sweeper",
  SV: "Slurve",
};

// Pitch identity stays stable across arsenal tables, movement plots and trends.
const pitchColors: Record<string, string> = {
  FF: "var(--pitch-ff)", SI: "var(--pitch-si)", FC: "var(--pitch-fc)", FA: "var(--pitch-ff)",
  SL: "var(--pitch-sl)", ST: "var(--pitch-st)", CU: "var(--pitch-cu)", KC: "var(--pitch-kc)",
  CH: "var(--pitch-ch)", FS: "var(--pitch-fs)", FO: "var(--pitch-fo)", KN: "#9b6278",
  SV: "#735c93", SC: "#438681", EP: "#7f7773", PO: "#8d939c", CS: "#9e6983",
};

export function pitchColor(pitchType: string | null | undefined): string {
  return pitchType ? pitchColors[pitchType] ?? "#697785" : "#8d939c";
}

export function formatPitchType(pitchType: string | null | undefined): string {
  if (!pitchType) return "-";
  if (pitchType.includes(",")) {
    return pitchType
      .split(",")
      .map((value) => formatPitchType(value.trim()))
      .join(", ");
  }
  return pitchTypeLabels[pitchType] ?? pitchType;
}

export function formatPitchTypeWithCode(pitchType: string | null | undefined): string {
  if (!pitchType) return "-";
  if (pitchType.includes(",")) {
    return pitchType
      .split(",")
      .map((value) => formatPitchTypeWithCode(value.trim()))
      .join(", ");
  }
  const label = formatPitchType(pitchType);
  return label === pitchType ? pitchType : `${label} (${pitchType})`;
}
