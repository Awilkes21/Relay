export default function ScatterInspection({ id, readout, label, details = [] }: {
  id: string;
  readout: string;
  label?: string;
  details?: [string, string][];
}) {
  return <>
    <div className="scatter-readout">
      <strong>{label ?? "Pitch readout"}</strong>
      <dl>{details.map(([metric, value]) => <div key={metric}><dt>{metric}</dt><dd>{value}</dd></div>)}</dl>
    </div>
    <span className="sr-only" id={`${id}-instructions`}>Arrow keys inspect pitches. Home and End jump to the first and last pitch. Enter selects a pitch. Escape clears the selection.</span>
    <span className="sr-only scatter-keyboard-readout" role="status" aria-atomic="true">{readout}</span>
  </>;
}
