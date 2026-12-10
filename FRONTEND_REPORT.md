# Relay Frontend Report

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
