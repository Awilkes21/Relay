import { hardHitRateDefinition, strikeRateDefinition, whiffRateDefinition, zoneRateDefinition } from "../statcastLabels";

export default function Methodology() {
  return <details className="methodology">
    <summary>Data &amp; methodology</summary>
    <div className="methodology-grid">
      <section><h3>Source &amp; coverage</h3><p>MLB Statcast data in the curated Relay dataset. Counts and comparisons reflect the selected pitcher, dates and filters. Missing values appear as a dash, never zero. Available dates do not imply complete seasons.</p><a href="https://baseballsavant.mlb.com/csv-docs" target="_blank" rel="noreferrer">Statcast field reference</a></section>
      <section><h3>Movement &amp; location</h3><p>IVB = pfx_z × 12 inches. HB = −pfx_x × 12 inches, shown from the pitcher's perspective. The fixed zone is ±0.83 ft horizontally and 1.5–3.5 ft vertically; it is not adjusted to each batter.</p></section>
      <section><h3>Rates &amp; denominators</h3><p><strong>Whiffs / pitch:</strong> {whiffRateDefinition}</p><p><strong>Strike events / pitch:</strong> {strikeRateDefinition}</p><p><strong>Zone rate:</strong> {zoneRateDefinition}</p></section>
      <section><h3>Contact &amp; samples</h3><p><strong>Hard-hit rate:</strong> {hardHitRateDefinition} xBA and xwOBA are Statcast expected outcomes.</p><p>Chart samples and table limits may differ from complete filtered aggregates. Small samples describe observed pitches, not evidence of a durable skill change.</p></section>
    </div>
  </details>;
}
