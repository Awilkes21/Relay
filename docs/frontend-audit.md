# Frontend design audit

Local production build at `http://127.0.0.1:8040/`, using the existing Statcast cache. No push or deploy. The detailed implementation history and live work list are in [frontend-progress.md](frontend-progress.md).

## Route inventory

Screenshots cover each primary view and the club directory/detail states at 1440, 768 and 360 px in both themes. This inspection is primarily of the initial viewport; the detailed workflow checks below also exercise deeper content. Local charts are backed by the actual cache.

| Route | Improvements revisited | Visual findings and next check |
| --- | --- | --- |
| `/` (Home) | The searchable pitcher index precedes the recent and saved library; examples are available on phones; loaded answers are promoted. | The first screen gets to research without a marketing block. Inline strike zone and movement answers no longer fetch unrelated panels. Movement shows both dates on touch; comparison table questions open the actual data instead of a generic summary. |
| `?view=profile` | Season and selected pitch deep-link; club names follow the observed season; section jumps, consistent arm-angle scales and trend inspection. | The tablet summary previously consumed three rows, and the rightmost arsenal column was clipped. Summary now takes one row and all ten columns fit at 768 px. Expansion preserves the inspected game and uses the available width. |
| `?view=explorer` | Applied filters survive switching tabs; Location links target either the heatmap or the sampled strike zone; Pitch Log paginates; links preserve applied scope. | The location jump matters at tablet width: plots stack and the first plot fills much of the screen. Check the layout and focus order after long titles and independently failing panels. |
| `?view=compare` | Matchup retains applied filters during edits; section links restore the destination; compact metrics, inspectable location deltas and paired heatmap scales. | Matchup scope and panel index read clearly; on phones the setup and then navigation take several rows. Revisit initial viewport hierarchy across setup, loaded result and a failed rerun. |
| `?view=teams` | Searchable season directory links to exact club seasons. Browser checks cover selecting a club, Back and season recovery. | Season and club search now share a phone row; the table starts 71 px higher at 360 px. Tested touch filtering and opening Arizona Diamondbacks at 320 px. |
| `?view=teams&team=TOR&season=2025` | Club mix, monthly trends and sortable pitcher counts; Explorer drilldowns retain both year and club. | Toronto's 3,030 pitches agree between club profile and Explorer. The monthly chart now shows its zero baseline and upper bound, and renders missing rates separately from zero. Revisit how these views communicate the limits of curated samples with multi-club players. |
| `?view=data` | Pitcher and club coverage use exact season links; phone matrix uses a year picker; technical details are optional. | A missing year is legible without needing chart color. Test that a larger coverage matrix still scans well and that small-screen keyboard order follows the visible controls. |

Explorer tabs, chart targets, Compare sections and Profile tabs are presentation states within these routes. The main browser suite exercises linked states, back/forward, loading and retry paths; initial screenshots alone do not verify those scenarios.

## Palette decision

Compared all three palettes on Home, Pitcher Profile and a loaded Compare result, in light and dark at the same width (18 captures).

- **Scorebook Oxblood, retained:** paper-like light surfaces, charcoal dark surfaces and a burgundy selected state feel specific to baseball. Keep blue links distinct from burgundy selection, and continue reserving separate scales and labels for analytical data. Check burgundy selection against warning/delta colors in both themes when adding controls.
- **Press Cobalt:** links and chrome are legible, but the dark theme reads navy and the navigation competes with blue comparison marks. The result feels closer to an administrative dashboard.
- **Alloy Amber:** the print-like warmth is appealing. Amber draws attention away from the actual warnings and changes; dark surfaces are too brown to work as a quiet backdrop for the charts.

## Passes and evidence

- **This checkpoint: route-wide visual and density audit.** Inspected all seven route states at three widths plus dark desktop, reran the palette trials, and fixed tablet profile density and trend expansion. At 768 px the arsenal heading moved up 132 px and the entire table fits. Revisited both profile sizes after finding that the expanded desktop plot still used a narrower internal coordinate system. Capture audit found no page-level overflow or JavaScript errors.
- **Follow-up, interaction and chart readability:** isolated inline pitch requests from Explorer and removed the duplicate strike-zone controls after inspecting the live result. Checked club-month bars against the cached API and inspected their scale and readout at three widths. These are targeted follow-ups, not yet a completed route-wide visualization or interaction pass.
- **Route-wide interaction and keyboard pass:** reached each loaded workspace from the keyboard at 320 px, verified the skip target and first tab stop without changing history, and extended reflow and two-theme accessibility checks to the club directory and profile as well as the other routes. Inspected the 42 route/theme/width captures, fixed crowding in the team filters, and reviewed the resulting directory and inline comparison at phone/tablet/desktop. Checked end-to-end Ask to Compare routing, preserving a prior matchup, and promoting an inline result without repeating the comparison query. A link-driven chart still needs touch and keyboard review at zoom and after a retry; the accessibility pass is not complete.
- **Location visualization follow-up:** checked Explorer and paired Compare with delayed, partially failed, successful and empty responses. Failure retains the painted maps, applied URLs and keyboard inspection. Retry only commits a new mode when all required samples arrive. Compared phone, tablet and desktop captures; moved the retry next to its error and removed empty chart framing. Real Skubal samples of 897 and 984 located pitches use one scale; the integration fixture also checks that the same distribution with doubled sample size has the same pixels. This verifies location charts, not yet tracking or movement across all routes.
- **Trend visualization follow-up:** used real splitter games at 320, 768 and 1280 px to test and inspect touch pinning and keyboard navigation, the Outcomes legend and per-game denominators. At tablet width the previous five full-width cards became one unframed metric row. Shared arm-angle scale and missing tracking cases still pass. Compare and Explorer movement remain the next visual comparison, especially missing measurement denominators and axis labels at zoom.
- **Compare movement visualization follow-up:** checked live per-axis samples against the period pitch counts and injected asymmetric tracking coverage in the browser. The readout preserves the true number thrown when only one axis is measured, does not plot a made-up coordinate, and does not promote a sparsely measured pitch to the largest-mover callout. Reviewed 360 px dark and 768/1280 px light; horizontal and induced vertical break retain their established units and sign.
- **Statistical visualization pass:** revisited all seven route states at phone, tablet, and desktop widths after the location, trend, club-month, and comparison work. Explorer movement now sizes the circle by radial break, provides a disclosed 30-inch focused range when needed, reports missing movement separately, and replaces duplicate detail panels with one readout. Tested a diagonal extreme and a partial measurement, and reviewed the real Gausman splitter sample (500 plotted of 1,134 matching) at 360 px dark and 768/1280 px light. The initial chart had tick labels inside the dense pitch cloud; the second inspection confirmed that moving them below the origin made them legible without losing points. Forty-two route captures reported no page overflow or JavaScript errors. Home, Teams directory, and Data coverage are primarily lookup surfaces; their data tables were checked for first-screen hierarchy and scope, not counted as charts.
- **Accessibility pass:** revisited all seven route states at 320 px by keyboard, along with the existing two-theme axe checks and touch workflows. The first screenshots exposed a skip link covering the title after blur and a broken table-heading word; both were corrected and recaptured. With delayed Ask requests, the submit control keeps focus, the answer heading receives it only when the submitter is still there, and removing an answer restores it. The first chart download no longer hides the workspace. Strike-zone expansion keeps the existing page tab order, the original research scope, and a clear Escape path. Reviewed both changes at 320, 768 and 1280 px. This is browser verification, not a claim of full assistive-technology conformance.
- **Cross-page consistency pass:** consolidated research share actions across Profile, Explorer, Compare, and club profiles. Comparison bookmarks persist in the Home library alongside those views, retaining the applied date range, selected section and displayed pitches independently of named saves. Clipboard rejection uses the same keyboard-dismissible manual link dialog across all four views. Recaptured the seven routes at three sizes in both themes; at 320 px, shortened the Compare heading to match navigation, moved descriptions below the action row, and replaced a horizontally clipped fallback field with a wrapping, selected URL.
- **Prior implementation evidence:** [frontend-progress.md](frontend-progress.md) records targeted improvements, real-data comparisons and screenshots for every route. Those targeted changes are useful evidence, but do not on their own count as five comprehensive audit cycles.

## Adversarial production review

| Risk exercised | Evidence and disposition |
| --- | --- |
| Open tab loses a versioned view or chart after a build | Aborting the Profile module initially left the document body empty. The route now offers reload while keeping the header, Home and history functional. Reload restored the linked 2025 Gausman splitter. Aborting the heatmap module left the Home prompt, index, and a subsequent strike-zone answer usable. Checked at 320, 768 and 1280 px. |
| Reload fetches out-of-date HTML or caches a missing asset | HTTP checks verify the entry HTML revalidates, existing versioned chunks remain immutable, and missing assets are not cached. |
| Selected states disappear in high contrast | Chromium forced-colors flattened the navigation and removed the heatmap scale while leaving canvas colors intact. Selected navigation, tabs and pressed controls now have an underline; the chart color swatches retain their scale. Tested keyboard switching and focus; this is not a native Windows or screen-reader audit. |
| Empty, incomplete or slow data changes the story | Exercised a rejected season, missing club fields, incomplete tracking, a slow Explorer heatmap, a failed comparison rerun, and one empty comparison period. These keep the applied scope and distinguish missing data from true zero. |
| Old links or Back restore the wrong scope | Browser tests exercise removed pitcher IDs, unavailable seasons, adding and removing bookmarks, Compare presentation links, and history restoring result data. |
| Responsive regression after failure handling | `test-results/adversarial-route-final/audit.json`: seven states at 1440, 768 and 360 px in two themes; no page-level overflow or JavaScript errors. The browser suite also tests all seven at 320 and 1280 px. |
| 200% browser zoom obscures keyboard focus | At Chrome's native 200% setting, a 1440 px window exposed a 712 CSS px viewport. Reverse tabbing in Pitch Log previously put sort buttons behind Date and Type. Now the focused button clears both pinned columns while they stay in place. Verified all 18 buttons in both directions and the Strike Zone's focus after Back. All eight view states, including both Explorer tabs, stayed within the viewport in both themes. Run `node scripts/audit-browser-zoom.mjs` from `frontend` to reproduce the captures and measurements; this is not a Firefox or Safari zoom audit. |

The five comprehensive passes above were density, interaction, statistical visualization, accessibility and cross-page consistency. Each used a browser review and made at least one correction after inspection. The route inventory and palette trials cover all actual destinations and the three compared themes. The final review still leaves native screen-reader playback and OS high-contrast testing as distinct follow-up work; no cross-browser claim is made.

## Reproduce screenshots

Run from `frontend` against the local production preview. Outputs in `test-results` are ignored. Omit `SNAPSHOT_VIEWPORT_ONLY` for full-page captures; omit `SNAPSHOT_SIZES` to include the 1280 px laptop size as well.

```powershell
$env:RELAY_TEST_URL = 'http://127.0.0.1:8040'
$env:SNAPSHOT_OUTPUT = 'test-results/route-audit'
$env:SNAPSHOT_VIEWPORT_ONLY = '1'
$env:SNAPSHOT_SIZES = 'desktop,tablet,mobile,dark,tablet-dark,mobile-dark'
npm.cmd run test:visual
$env:PALETTE_OUTPUT = 'test-results/palette-audit'
node scripts/compare-palettes.mjs
```
