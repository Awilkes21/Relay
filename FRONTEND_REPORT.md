# Relay Frontend Report

## Research Redesign, Second Brief

Implementation milestone verified following the user's revised product direction. This pass prioritizes statistical credibility and sustained research workflows over a generic dashboard appearance. Previous completed audit is retained below as historical evidence.

Selected direction: statistical atlas with white/graphite surfaces and a limited carmine accent. Alternatives considered: monochrome scorebook and cool-gray terminal. The selected direction provides clear interaction hierarchy without baseball-field colors or terminal ornamentation.

Public references and access limits are documented in FRONTEND_PLAN.md. New baseline/after screenshots and verification receipts will be recorded here as work progresses.

Initial credibility finding: backend whiff_rate is whiffs divided by all pitches, not swings. Relabeling it as 'Whiffs / pitch' preserves the data contract and prevents a misleading conventional Whiff% interpretation.

### Implemented And Verified

- Home is a searchable/sortable pitcher coverage index with browser-local pins and direct Profile/Explorer/Compare actions. Counts explicitly describe curated coverage, not performance rankings.
- Explorer puts the pitch table before plots, with pitch/contact/all presets, persistent custom columns, compact ISO dates, sticky identifiers, consistent precision, metric definitions and full-source CSV export.
- Profile retains all analyses in focused Shape/Outcomes/Tracking tabs, a sortable arsenal and shared pitch colors. Analysis and game/month grouping survive URL reload. Missing series values remain gaps, not zero.
- Compare replaces oversized KPI cards with a denominator-aware context table, grouped pitch changes, sample counts, neutral descriptive highlights and adjacent primary plots. Tiny samples remain inspectable but cannot win the movement callout.
- HB display and sorting use pitcher-view signs throughout raw tables, comparison tables, drilldown and comparison CSV. Backend raw fields are unchanged; raw pitch CSV remains Statcast source data in feet.
- Global methodology discloses fixed-zone assumptions, differing event definitions, contact denominators, expected outcomes, coverage and low-sample limitations.
- Current production build: entry JS 284.56 kB / 87.45 kB gzip, compared with 277.26 / 85.08 at this brief's baseline. The added research workflows cost approximately 2.4 kB compressed. No new dependencies in this pass. CSS 95.35 kB / 15.61 kB gzip.
- All 23 Chrome browser checks passed in 30.3 seconds, including real-data HB comparisons, storage, presets, URL restoration, exports, keyboard plots, painted canvas, responsive widths and light/dark automated WCAG A/AA checks. API 87 and backend 74 checks also passed during this phase.

### Iterations

1. Reference/contract/formula audit and preserved desktop/mobile baselines.
2. New identity and substantive research workflows across Home, Explorer, Profile and Compare.
3. Browser refinement: fixed Home overflow and active-tab contrast, compacted sticky identifiers, made contact presets and analysis grouping persistent.
4. Whole-app screenshot review: grouped comparison plots, aligned every comparison HB sign, prevented tiny samples from producing the movement highlight. Final review is in progress.

New visual evidence is under `docs/frontend/research-before`, `docs/frontend/research-after` and `docs/frontend/research-states`; the final report will link representative images and the local commits.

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
