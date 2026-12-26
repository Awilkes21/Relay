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
| Selected states disappear in high contrast | Chromium forced-colors flattened the navigation and removed the heatmap scale while leaving canvas colors intact. Selected navigation, tabs, pressed controls, Compare's section index, and Explorer's location index now have an underline; the chart color swatches retain their scale. Tested keyboard switching and focus; this is not a native Windows or screen-reader audit. |
| Empty, incomplete or slow data changes the story | Exercised a rejected season, missing club fields, incomplete tracking, a slow Explorer heatmap, a failed comparison rerun, and one empty comparison period. These keep the applied scope and distinguish missing data from true zero. |
| Old links or Back restore the wrong scope | Browser tests exercise removed pitcher IDs, unavailable seasons, adding and removing bookmarks, Compare presentation links, and history restoring result data. |
| Responsive regression after failure handling | `test-results/adversarial-route-final/audit.json`: seven states at 1440, 768 and 360 px in two themes; no page-level overflow or JavaScript errors. The browser suite also tests all seven at 320 and 1280 px. |
| 200% browser zoom obscures keyboard focus | At native 200%, Chrome exposed a 712 CSS px viewport and headless Firefox 159 exposed 683. Reverse tabbing in Pitch Log previously put sort buttons behind Date and Type. Fixed the focus scrolling and verified all 18 buttons in both directions in both engines. In both themes, all eight view states fit, Strike Zone restored focus after Back, and Compare's Pitch changes jump revealed and focused its section. Safari was not tested. |
| A multi-club season gets mistaken for one club's sample | Gausman's cached 2026 season has 2,140 pitches for Toronto and 863 for Chicago after Relay's pitch-type qualification. Each linked count opens just that club and pitcher, even when the profile highlights only one pitch type. The club's pitcher table agrees with Explorer; Season Profile restores all 3,003 pitches. Skubal's 2026 cache also has two clubs (Detroit 1,431; Los Angeles 925). Reviewed Profile, Explorer and Toronto at 320, 768 and 1280 px. An incomplete-team fixture reports the unassigned count, while a legacy response without this metadata still omits the breakdown. |
| Keyboard chart data lacks statistical and spatial context | Profile trends expose keyboard instructions separately from the accessible chart name. The initial focused value and keyboard selections include spelled-out units, known rate denominators and an explicit no-measurement state. Chromium's accessibility tree exposes the focused Gausman splitter Outcomes chart and the March 28 readout, including 5.9 percent of 34 pitches and 26.7 percent of 15 tracked contacts. Compare announces the inspected bin center, counts out of located pitches, and change in percentage points independently of pointer hover. Reviewed the visible readout at 320, 768 and 1280 px: Skubal's largest increase is in the lower glove-side zone, 4/897 to 12/984 (+0.77 pp). This checks browser accessibility output, not what Narrator or NVDA speaks. |
| Club search and roster density | Club search accepts punctuation-free names, reordered terms and alternate codes; Enter opens a unique result and never chooses between ambiguous clubs. The live `ARI` result keeps the canonical `AZ` link and the selected season. A browser-only expanded list of 12 cached names verifies that filtering a longer club table does not alter club totals or the Explorer link's scope. Checked team and pitcher filtering at 320, 768 and 1280 px. The expanded list is a layout fixture, not actual team coverage or a large-cache benchmark. |

The five comprehensive passes above were density, interaction, statistical visualization, accessibility and cross-page consistency. Each used a browser review and made at least one correction after inspection. The route inventory and palette trials cover all actual destinations and the three compared themes. The final review still leaves native screen-reader playback and OS high-contrast testing as distinct follow-up work; the Firefox run covers zoom and the named interactions, not the entire Chromium suite.

## Sitewide breadth checkpoint

Reviewed all seven states side by side before this checkpoint and recaptured them after the changes at 360, 768 and 1440 px in both themes (42 captures per build). The final `test-results/sitewide-breadth-after/audit.json` reports no page-wide overflow or runtime errors. The initial-screen captures were supplemented with opened Compare notes, club rate trends, and Explorer completeness details.

| View | Outcome and next worthwhile check |
| --- | --- |
| Home | Pagination limits the index to 25 rendered rows without narrowing the search or sort. The 1,212-row browser fixture dropped from 4,848 row controls to 100. The expanded 466-pitcher demo uses 19 pages in Home and Data Coverage; team coverage shows all 30 clubs. |
| Pitcher Profile | Rate explanations use the same definitions as Compare and Teams. Next compare first-season and partial-season readiness against the normal loaded case. |
| Explorer | Completeness uses the same one-decimal precision and near-zero thresholds as Data Coverage. Next check elapsed time and user feedback across a deliberately slow edit-and-apply workflow. |
| Compare | Sample and rate notes now explain each denominator without relying on hover. Next compare the empty, loading and loaded comparison setup at phone width. |
| Teams | Directory remains a compact, searchable list, with the same season carried into club details. Revisit the season navigation alongside Data Coverage. |
| Club profile | Monthly explanations follow the selected rate and retain the changing-sample warning. Filtering pitchers still does not change the aggregate. |
| Data Coverage | Uses the same scoped availability formatting as Explorer and the same bounded pitcher index as Home. A full MLB-sized real cache is still needed for a backend scale benchmark. |

Keep future passes route-wide: check all seven states first, rank shared friction above small component tweaks, and recapture affected workflows after each pass.

## Loading and recovery checkpoint

Held the primary request for each view, then failed it deliberately. Captured all seven views in both states at 360, 768 and 1440 px (`test-results/recovery-breadth-after`). This checks interface behavior under controlled delays, not real Render cold-start latency.

| View | Observed behavior and correction |
| --- | --- |
| Home | Pitcher index stays separate from Ask and announces pending coverage or failure. The shell remains navigable. |
| Pitcher Profile | A deep link no longer asks the user to choose the pitcher while the index is pending. Once the index is ready, the season skeleton has a visible label and a failed season retains its selection for retry. |
| Explorer | Pending links no longer report zero matches. Submitted reruns keep the prior results in view. On failure the retry is above the filters. |
| Compare | Pending links no longer ask for dates already supplied. Reruns keep the previous result and applied URL until success. Retry preserves the attempted dates, mode and requested section. |
| Teams | The directory shows a labeled loading state and has its own coverage retry; it does not require the pitcher index. |
| Club profile | The club name and season stay in view while its result loads. Its failure is separate from the directory. |
| Data Coverage | Loading snapshot facts no longer display blank totals. A usable season matrix stays available while metadata is pending. |

On phones the original Compare and Explorer recovery banners landed below long setup forms, and an initial failure showed an unapplied-change warning without a loaded result. The updated screenshots put retry in the first viewport and reserve the warning for an existing result. Browser tests also gate requests to distinguish pending, failed and successful loads rather than relying on a fixed delay.

An independent review found three additional races. A reset cancels the queued linked search; an unreadable comparison cannot replace the applied URL; and discarding an in-flight rerun prevents a late failure from reviving that draft. Explorer still allows users to discard edits after a completed zero-match search.

## Cross-view handoff checkpoint

Revisited Home, Pitcher Profile, Explorer, Compare, Teams, club profiles, and Data Coverage at 360, 768, and 1440 px in both themes. The 42 route captures had no document overflow or page errors; representative views were checked for control placement and whether the active scope was visible.

| Handoff | Result |
| --- | --- |
| Ask to Explorer | A completed zero-match answer keeps its notice and suggestions in the full view. Verified with Gerrit Cole's uncached 2025 heatmap. |
| Profile to Explorer and Compare | The Explorer link opens the same season and pitch in the current or a new tab; Back restores the originating profile. Compare still uses the last two games for the selected pitch. |
| Explorer to club and Profile | Existing links preserve the applied filters instead of an unsaved edit. The club view and full Season Profile remain separate destinations. |
| Club to Explorer | A first-request 503 keeps pitcher, club and year in the URL; a reload returned the same 3,030 cached Toronto pitches for Gausman in 2025. |
| Coverage to Profile/club | Back restores grouping, search and phone season. When the original cell returns and the user has not moved focus, it becomes the active control again. Checked a keyboard activation and repeated Back/Forward. |

## Statistical scope checkpoint

Revisited all seven route states at 360, 768 and 1440 px in both themes (42 captures; no document overflow or runtime errors). Opened the Ask club warning, the Explorer result and the Compare date draft at each width to inspect what the user actually sees.

- Ask recognizes explicit pitching-club phrases it cannot execute and points to Teams rather than showing an apparently club-specific result that includes other clubs. Verified with a real multi-club Gausman season. The question remains editable.
- Explorer keeps the applied count and location restrictions visible during edits, shows the date range even when there is a season filter, and opens the matching club season only when a single year is known. Verified a three-pitch Toronto subset in 2024, the full season at the destination, Back, and a multi-year search with no misleading season link.
- Changing the shared season in Compare drafts both pitchers' actual cached periods; it does not rewrite the existing results. Custom intervals are still supported. Comparison CSV rows identify both pitchers, periods and shared filters alongside the metrics, so the sign and provenance of a delta are readable outside Relay.

Verified on the production build with 148 Playwright scenarios (including mobile reflow and automated accessibility), 99 frontend unit tests, and 94 backend tests including the relocated snapshot test. Browser automation is not a substitute for native assistive-technology checks. The larger-cache benchmark and full native screen-reader pass remain follow-up work.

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

Open `test-results/palette-audit/index.html` to compare the current palette
with the color studies in `scripts/palettes.css`. Each pair uses the same
data and viewport. The overrides run only in the capture browser; they do
not change the palette in the compiled application.

To rerun native 200% zoom, use `node scripts/audit-browser-zoom.mjs` for Chrome. For Firefox, set `$env:ZOOM_BROWSER='firefox'` and use the same script with a Node version that includes `node:sqlite` and Playwright's Firefox installed (`npx.cmd playwright install firefox`). Firefox uses a newly created test profile under the ignored output directory, leaving the normal browser profile untouched. On this Windows machine the content process needed to run outside the command sandbox.
