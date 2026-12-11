# Relay frontend cleanup

## Baseline

[Baseline browser captures](docs/frontend/cleanup/before) include all five views with the bundled/local data. Existing deep links, pinned pitchers, profile season switching and chart interactions are worth preserving. The pale blue shell and rust wordmark compete; table header labels and metadata are small; sticky cells do not consistently match row fills; and navigation takes two rows even on a wide screen. Explorer repeats result counts in several bands. Comparison emphasizes controls over the two periods.

## Evaluation

Use the same Gausman splitter profile, Skubal comparison and researcher index to compare palettes. Keep categorical pitch colors independent of interface semantics. Do not change pitch calculations, sample qualification or API contracts.

| Browser trials (light and dark) | Decision |
| --- | --- |
| [Press cobalt](docs/frontend/cleanup/trials/press-cobalt) | Strong contrast, but the index links, action buttons and slider series read as variants of the same signal. |
| [Alloy amber](docs/frontend/cleanup/trials/alloy-amber) | Excellent graphite surfaces. The multi-select pitch row resembles a row of severity indicators; the active arsenal row feels cautionary. |
| [Scorebook oxblood](docs/frontend/cleanup/trials/scorebook-oxblood) | Selected. A distinct identity on the index and a legible selected row in charcoal mode. Limit solid fills to primary actions and use separate ink-blue links, cool density and blue/orange signed changes. |

Candidate swatches are in [palettes](docs/frontend/cleanup/palettes); shared interaction roles are in [the trial harness](frontend/scripts/compare-palettes.mjs). The harness changes browser presentation only, never query results.

## Implementation review

[First pass](docs/frontend/cleanup/first-pass): desktop navigation and utility actions share the masthead; on phones navigation has its own row. Home leads with Ask Relay and the searchable index. Explorer retains the focused summary result but no longer repeats its total in a separate Results band. Compare places actual dates alongside period labels; the change convention remains next to the data. Coverage and profile data retain their definitions and denominators.

Persistent selection uses oxblood, navigation links ink blue and keyboard focus an independent outline. Pitch series remain categorical. Both heatmap canvases read the same theme-specific color stops as their legends: density is sequential rather than a misleading blue/red diverging scale; signed differences use blue/neutral/copper, not good/bad. Kernel, cutoff, denominators, transparency and units are unchanged.

The desktop first pass exposed inconsistent dark-mode navigation; axe found six low-contrast active pitch controls. A second layout pass addresses both, aligns index headers with their numeric values and reduces the minimum height of profile metrics.

## Final evidence

- Compare the [original profile](docs/frontend/cleanup/before/profile-desktop.png) with the [final profile](docs/frontend/cleanup/after/profile-desktop.png), or inspect [all final views](docs/frontend/cleanup/after). The [state captures](docs/frontend/cleanup/states) show a delayed real profile response, zero-result recovery, filter editing, pitch density and location change. The profile no longer reports a zero count while awaiting its first response.
- [Production color tokens](frontend/src/scorebook.css) define light and dark surfaces, text, dividers, semantic states, selection, secondary actions, focus, links, disabled controls, table rows, sequential density, diverging delta and percentile endpoints. Percentile endpoints are reserved; no percentile statistic is invented. [Pitch series](frontend/src/pitchTypes.ts) keep the same category across views. Counts, rates and deltas keep signs, units, labels and definitions independent of color.
- Serif type distinguishes page and player names; system sans serves controls, captions and table headers. Tabular numerals remain aligned. Wider research tables fill the available desktop width; narrow screens retain pinned identifiers and horizontal scrolling. Neutral rows replace heavy striping, and focus/hover stays continuous across sticky cells.
- Removed redundant Results chrome, hidden brand image markup, superseded base palette declarations, duplicated canvas interpolation, and hard-coded signed-map tooltip colors. No new package or backend change.
- TypeScript and Vite build passed. All 87 frontend unit tests and 27 Playwright tests passed. Browser coverage includes 360/768/1280px layouts, real pitch selection and season changes, history, focused questions, sorting, saved comparisons, chart interaction, CSV, and axe checks on the primary pages in both themes. No standalone lint command is configured. Automated checks do not replace screen-reader or hardware testing.
- Local milestones: `467f74f` (baseline and palette trials), `cfc00ca` (interface, refinements and evidence), followed by this report closeout. Earlier prompting and workflow changes were left uncommitted. No push or deployment.

## Remaining limitations

At phone widths an all-columns pitch table still needs horizontal scrolling. Sticky date and pitch identifiers and the column presets are preferable to hiding selected statistics. Keyboard and automated accessibility coverage is in Chromium; a useful next check is a real iPhone/Safari and VoiceOver research session, particularly with the wide table and expanded trends.
