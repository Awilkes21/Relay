const pitchTypeLabels: Record<string, string> = {
  CH: "Changeup",
  CU: "Curveball",
  EP: "Eephus",
  FA: "Fastball",
  FC: "Cutter",
  FF: "Four-Seam Fastball",
  FO: "Forkball",
  FS: "Splitter",
  KC: "Knuckle Curve",
  KN: "Knuckleball",
  SC: "Screwball",
  SI: "Sinker",
  SL: "Slider",
  ST: "Sweeper",
  SV: "Slurve",
};

// Pitch identity stays stable across arsenal tables, movement plots and trends.
const pitchColors: Record<string, string> = {
  FF: "#b53142", SI: "#a66b18", FC: "#527c37", FA: "#a44d65",
  SL: "#2876ad", ST: "#8063b3", CU: "#bc6838", KC: "#8466b5",
  CH: "#24837f", FS: "#687583", FO: "#687583", KN: "#9b6278",
  SV: "#735c93", SC: "#438681", EP: "#7f7773", PO: "#8d939c",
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
