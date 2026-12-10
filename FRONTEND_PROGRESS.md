# Frontend Progress

## Completed Research Redesign

New brief read in full. Worktree started clean at 49f6bc4. Selected statistical-atlas identity: neutral white/graphite with restrained carmine interaction color. Audited backend formulas: whiff_rate uses all pitches, so current conventional 'Whiff Rate' naming needs correction. Backend contracts remain unchanged.

In progress: real pitcher index/pinned watchlist on Home, configurable Explorer table, focused Profile analysis views, sample-aware Compare summaries, consistent pitch colors. Three bounded agents own nonoverlapping view modules; main owns App, identity, Home, tests and documentation. Test server on 127.0.0.1:8018 (session 35207).

First implementation complete: Home index/pins, column preferences, Profile analysis tabs and sortable arsenal, factual Compare context and grouped table. Formula audit also found raw HB sign differed from aggregate/movement charts; raw display and HB sorting now use pitcher-view -pfx_x. Empty numeric cells render as dashes. Baseline and initial redesigned screenshots captured at desktop/mobile. Browser review fixed Home overflow and tab contrast; qualification now explicitly explains omitted noise. All agents finished; main owns integrated verification to avoid simultaneous test-artifact writes.

Integrated pass: 22 browser checks passed in 29.8 seconds, covering presets, pinned pitchers, URL-restored analysis/month grouping, real-data HB sorting, exports, responsive frames and light/dark axe checks. Added compact ISO dates and 180px combined sticky identity columns; default pitch/contact/all table presets avoid excessive column toggling. Final all-viewport screenshot audit is complete with no page overflow. It revealed oversized comparison plots, a tiny-sample movement highlight, and raw-sign comparison HB cells. These are corrected in the next verification pass: adjacent primary plots at desktop, qualified highlights, pitcher-view values throughout tables/drilldown/comparison CSV. Raw pitch CSV remains source Statcast data.

Local implementation milestone: `1df5f6a`. Final refinement moved the comparison movement readout outside the plotting area, fixed per-pitch arm-angle deltas, and reduced mobile axis crowding. Chrome caught an SVG image role containing focusable controls; replaced it with a labelled group, and verified Tab/Enter and pressed state on plot marks. Data Coverage now uses a completeness table and shares pitcher pins with Home. The final production build, 24 Chrome checks (32.2 seconds), 87 API checks, 74 backend checks and diff check passed. Screenshots and final review are recorded in the follow-up local commit. No backend contract or data changes; no push or deployment.

## Active

Completed. Final verification passed, including 17 browser tests in 23.6 seconds. Initial worktree was clean. The isolated loopback test server on port 8018 is being shut down at handoff; no user servers were changed.

## Findings

- Large rounded panels, gradients and shadows compete with analytics.
- All page components remain mounted under hidden attributes.
- Home demo cards only populate a prompt; saved comparison buttons only populate filters.
- Network errors are inconsistent; backend failures can expose internal messages.
- Browser automation was not installed; adding Playwright as a development dependency and using installed Chrome.

## Completed

- Read the user brief and frontend/backend entry points.
- Started an isolated loopback server on port 8018.
- Delegated a narrowly scoped API error-handling review.
- Captured baseline and first-pass after screenshots for five pages at 1440px/390px.
- Implemented shared workspace visual tokens, flatter layout, compact navigation and responsive controls.
- Home prompts and demo links now execute directly; saved comparisons run immediately.
- Lazy-load pages and chart modules; inactive analytics pages no longer mount.
- Initial JS reduced from 405.98 kB / 117.39 kB gzip to 276.90 kB / 84.98 kB gzip.
- Added request-order guards, aborted stale option requests, and browser Back/Forward data restoration.
- Fixed requested pitch reset during uncached season changes, found by browser regression test.
- Shared skeletons and keyboard-friendly combobox.
- All 12 functional/responsive browser tests pass; 87 API tests and 74 backend tests pass.
- Axe found missing chart labels and unsupported circle ARIA labels; fixes are implemented, rebuilding for verification.
- All automated accessibility checks now pass in both themes across five pages.
- Completed mobile refinement using ResizeObserver-sized SVG plots, readable axis labels, compact readouts, and keyboard heatmap selections.
- Final run: 16 Playwright tests pass in 23.8s; 30 final screenshots plus 10 baselines captured; no page overflow.
- Final deep-link regression fixed: `CU,KC` selects the available knuckle curve on Cease's profile.
- Final suite: 17 browser checks, 87 API checks, 74 backend checks passed. Build and diff checks passed.
- Local implementation milestone: `b9206d2`. Follow-up contains screenshot evidence, tablet/mobile frame refinement, and final documentation.
- Remaining non-blocking backlog is in FRONTEND_PLAN.md and FRONTEND_REPORT.md. No push or deployment performed.
