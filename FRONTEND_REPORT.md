# Relay Frontend Report

## Research Redesign, Second Brief

Completed December 10, 2026 on `frontend-refactor`. Relay now provides a pitcher coverage index, a configurable pitch research table, focused profile analyses and sample-aware comparisons over the existing Statcast cache. The previous audit is retained below as historical evidence.

Selected direction: statistical atlas with white/graphite surfaces and a limited carmine accent. Alternatives considered: monochrome scorebook and cool-gray terminal. The selected direction provides clear interaction hierarchy without baseball-field colors or terminal ornamentation.

Public references and access limits are documented in [the frontend plan](FRONTEND_PLAN.md). The starting UI had useful filters and charts, but wide raw tables were hard to scan, several definitions were implicit, and long chart stacks left related data far apart.

Initial credibility finding: backend whiff_rate is whiffs divided by all pitches, not swings. Relabeling it as 'Whiffs / pitch' preserves the data contract and prevents a misleading conventional Whiff% interpretation.

### Implemented And Verified

- Home is a searchable/sortable pitcher coverage index with browser-local pins and direct Profile/Explorer/Compare actions. Counts explicitly describe curated coverage, not performance rankings.
- Explorer puts the pitch table before plots, with pitch/contact/all presets, persistent custom columns, compact ISO dates, sticky identifiers, consistent precision, metric definitions and full-source CSV export.
- Profile retains all analyses in focused Shape/Outcomes/Tracking tabs, a sortable arsenal and shared pitch colors. Analysis and game/month grouping survive URL reload. Missing series values remain gaps, not zero.
- Compare replaces oversized KPI cards with a denominator-aware context table, grouped pitch changes, sample counts, neutral descriptive highlights and adjacent primary plots. Tiny samples remain inspectable but cannot win the movement callout.
- HB display and sorting use pitcher-view signs throughout raw tables, comparison tables, drilldown and comparison CSV. Backend raw fields are unchanged; raw pitch CSV remains Statcast source data in feet.
- Global methodology discloses fixed-zone assumptions, differing event definitions, contact denominators, expected outcomes, coverage and low-sample limitations.
- Data Coverage has a compact metadata grid and a comparable field-completeness table, with explicit available, missing and sample counts. It reuses the Home pitcher index and shares its pins. Missing snapshot metadata is not reported as zero.
- Final production build: entry JS 284.65 kB / 87.50 kB gzip, compared with 277.26 / 85.08 at this brief's baseline. The added research workflows cost approximately 2.4 kB compressed. No new dependencies in this pass. CSS 97.01 kB / 15.86 kB gzip. The lazy-loaded Data view fell from 5.01 kB to 3.45 kB by reusing the index.
- All 24 installed-Chrome checks passed in 32.2 seconds, including real-data HB and arm-angle comparisons, shared pins, presets, URL restoration, exports, keyboard plots, painted canvas, responsive widths and light/dark automated WCAG A/AA checks. All 87 API and 74 backend tests passed, as did `git diff --check`. The production build includes TypeScript checks; there is no configured lint command.

### Iterations

1. Reference/contract/formula audit and preserved desktop/mobile baselines.
2. New identity and substantive research workflows across Home, Explorer, Profile and Compare.
3. Browser refinement: fixed Home overflow and active-tab contrast, compacted sticky identifiers, made contact presets and analysis grouping persistent.
4. Whole-app screenshot review: grouped comparison plots, aligned comparison HB signs and prevented tiny samples from producing the movement highlight.
5. Compare inspection: replaced the occluding tooltip with a fixed readout, used the selected pitch's arm-angle change, corrected SVG semantics after axe flagged nested controls, and tightened mobile axes and summary width. The wide detailed tables intentionally scroll within their own regions.
6. Data coverage inspection: replaced card lists with a completeness table and unified pitcher search/pins across entry points. Verified the new flow and refreshed captures at all five sizes/themes.

### Visual Evidence

12 baseline images, 30 final images and 10 interaction details. All five pages were captured at desktop (1440px), laptop (1280px), tablet (768px), phone (390px) and desktop dark. The scripted 360px, 768px and 1280px checks confirmed no document overflow or page errors.

| Page | Before | After |
| --- | --- | --- |
| Home | [Desktop](docs/frontend/research-before/home-desktop.png) | [Desktop](docs/frontend/research-after/home-desktop.png) |
| Pitcher Profile | [Desktop](docs/frontend/research-before/profile-desktop.png) | [Dark](docs/frontend/research-after/profile-dark.png), [Tracking](docs/frontend/research-states/profile-tracking-desktop.png) |
| Pitch Explorer | [Mobile](docs/frontend/research-before/explorer-mobile.png) | [Laptop](docs/frontend/research-after/explorer-laptop.png), [Mobile table](docs/frontend/research-states/table-mobile.png) |
| Compare | [Desktop](docs/frontend/research-before/compare-desktop.png) | [Desktop](docs/frontend/research-after/compare-desktop.png), [Mobile](docs/frontend/research-after/compare-mobile.png) |
| Data | [Desktop](docs/frontend/research-before/data-desktop.png) | [Desktop](docs/frontend/research-after/data-desktop.png) |

Reproduce the captures from `frontend` with `$env:SNAPSHOT_LABEL='research-after'; npm.cmd run test:visual` and `node scripts/capture-research-states.mjs`, using the loopback setup below.

### Limits And Next Steps

- The curated data does not support league percentile, breakout, or qualified leaderboard claims. Trend/compare thresholds control presentation only; they are not tests of significance.
- Profile/Explorer and Compare event definitions remain different under the existing contracts; a future backend change should harmonize them and backfill tests for both views. The comparison CSV explicitly names the pitcher-view HB field; the raw-pitch CSV retains source fields.
- Further work: test with a screen reader and a much larger cache, and measure hosted load performance separately. Local build sizes are not Lighthouse or Render timings. No dependencies, data ingestion, or deployment changes were made.

### Local Commits

- `1df5f6a`: Research workspace, tables, statistical definitions and first integrated verification.
- Follow-up commit containing this report: Final comparison refinements, visual evidence and verification. No push or deployment.

## Status

Completed four implementation/refinement passes and final browser verification on December 10, 2026. Backend interfaces and the demo dataset are preserved.

## Design Decisions

- Preserve the real Statcast demo and analytics contracts.
- Use a compact workspace shell and a neutral/green palette, with distinct colors retained for data series.
- Use Playwright with installed Chrome for reproducible visual and workflow validation.

## Verification

- Production build passes. Initial JS is 277.26 kB (85.08 kB gzip), down from 405.98 kB (117.39 kB gzip): approximately 32% smaller raw and 28% smaller compressed. CSS increased from 70.57 kB to 85.74 kB (11.32 to 14.02 kB gzip) to support the new workspace and responsive charts.
- All 17 functional/responsive/accessibility Playwright checks pass against real FastAPI demo data (final run: 23.6 seconds, one worker). Includes generic-curveball profile deep links, corrupt saved storage, keyboard chart navigation, and canvas color checks.
- Automated WCAG A/AA checks pass for Home, Profile, Explorer, Compare and Data in light and dark themes after fixing SVG accessible names.
- 87 API tests pass, including cancellation, malformed responses, error privacy and unchanged query serialization.
- 74 backend tests pass.

## Before and After

Screenshots are in `docs/frontend/before` and `docs/frontend/after`. Baselines cover five pages at 1440px and 390px. Final captures cover all five pages at desktop 1440px, laptop 1280px, tablet 768px, mobile 390px and desktop dark mode. Regression tests also exercise 360px. Detail captures show readable trend labels at each size.

| Page | Before | After |
| --- | --- | --- |
| Home | [Desktop](docs/frontend/before/home-desktop.png) | [Desktop](docs/frontend/after/home-desktop.png) |
| Profile | [Desktop](docs/frontend/before/profile-desktop.png) | [Desktop](docs/frontend/after/profile-desktop.png) |
| Explorer | [Desktop](docs/frontend/before/explorer-desktop.png) | [Desktop](docs/frontend/after/explorer-desktop.png) |
| Compare | [Desktop](docs/frontend/before/compare-desktop.png) | [Desktop](docs/frontend/after/compare-desktop.png) |
| Data | [Desktop](docs/frontend/before/data-desktop.png) | [Desktop](docs/frontend/after/data-desktop.png) |

## Completed Changes

- Shared neutral/green design tokens, compact navigation, flat metric bands, tabular numbers, coherent focus/disabled states and six-pixel chart frames.
- Home asks execute immediately. Demo entry points open results directly. Season comparison example no longer targets a rare pitch using unrelated global metadata.
- Profile preserves Splitter when loading a different season; generic `CU,KC` links select the available curve variant. Responsive trend charts have more room and keyboard arrow inspection.
- Explorer pairs location views, retains requested filters rather than silently discarding them, suppresses empty charts after a zero-result search, and offers recovery suggestions.
- Saved comparisons execute immediately. Comparison metrics use three columns on desktop.
- Data coverage uses public-facing terminology and hides local commands/internal paths.
- Active pages and chart modules load on demand. Shared accessible skeletons replace duplicated markup.
- Browser history restores results, filter requests cancel when stale, search results guard against out-of-order completion, and copy-link computes the current URL directly.
- Network errors and unreadable server responses use safe messages. Connection checks have bounded timeouts/retries and a Retry action.
- Combobox supports stable accessible IDs, arrow keys, active-option scrolling and a single Tab stop.
- Theme is set before first paint to prevent the dark-mode flash; reduced motion is respected.

## Refinement Passes

1. Baseline audit and workspace redesign, inspected in Chrome.
2. Browser workflow tests found and fixed uncached-season pitch reset; lazy-loading reduced initial JS.
3. WCAG checks found invalid/missing SVG names. Fixed chart labels, keyboard navigation, first-paint theme, and repeated heatmap title IDs.
4. Final mobile screenshot review found compressed labels and oversized chart headers. Added ResizeObserver-based plot sizing, compact readouts, and two-column outcome context. Rebuilt and reran all 16 browser checks successfully. Stacked Explorer charts on tablet and removed minimum-height gaps from mobile scatter/heatmap frames. Final deep-link review fixed curve-family profile resolution.

## Reproduction

From the repository root, build with `npm.cmd --prefix frontend run build`, then start the production-style local app with `.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8018`.

From `frontend`, use `npm.cmd test`, `npm.cmd run test:e2e`, and `npm.cmd run test:visual`. Browser verification uses installed Chrome and the loopback server above; override `RELAY_TEST_URL` for another local port. Backend tests: `.\.venv\Scripts\python.exe -m unittest discover backend/tests` from the root. No lint tool was configured; TypeScript is checked by the production build and `git diff --check` passes.

## Remaining Review

- The app state owner and existing chart CSS remain large; further decomposition should follow feature ownership rather than a broad rewrite.
- Automated accessibility checks supplement, but do not replace, a manual screen-reader audit.
- No live deployment or Lighthouse score claims. No backend contract or demo-data modifications.

## Commits

- `b9206d2` - Polish analytics workspace and harden frontend workflows.
- Visual evidence and final handoff documentation are recorded in a follow-up local commit.
