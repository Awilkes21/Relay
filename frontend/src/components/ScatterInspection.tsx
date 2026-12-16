export default function ScatterInspection({ id, readout, label, details = [], instructions, emptyLabel = "Pitch readout" }: {
  id: string;
  readout: string;
  label?: string;
  details?: [string, string][];
  instructions?: string;
  emptyLabel?: string;
}) {
  return <>
    <div className="scatter-readout">
      <strong>{label ?? emptyLabel}</strong>
      <dl>{details.map(([metric, value]) => <div key={metric}><dt>{metric}</dt><dd>{value}</dd></div>)}</dl>
    </div>
    <span className="sr-only" id={`${id}-instructions`}>{instructions ?? "Arrow keys inspect pitches. Home and End jump to the first and last pitch. Enter selects a pitch. Escape clears the selection."}</span>
    <span className="sr-only scatter-keyboard-readout" role="status" aria-atomic="true">{readout}</span>
  </>;
}
