# Relay Frontend Plan

## Research Platform Direction (December 10, Second Brief)

The new brief supersedes the green workspace direction below. Current committed UI is the baseline; preserve its functional improvements while giving research workflows more substance.

### Visual Directions Considered

1. Monochrome scorebook: disciplined but too little separation between interaction and data.
2. Cool-gray research terminal: compact, but risks a generic financial dashboard identity.
3. Statistical atlas (selected): white and graphite surfaces, restrained carmine interactions, crisp rules, numerically aligned tables, consistent pitch classifications, explicit source/sample context.

### Prioritized Work

- [x] Inspect public reference products, APIs, formulas, and current browser flows.
- [x] Capture new baseline screenshots and preserve previous audit evidence.
- [x] Replace generic Home greeting with a usable pitcher research index and pinned local watchlist.
- [x] Establish new identity, eliminate green theme/eyebrows, unify pitch colors by code.
- [x] Give pitch tables column visibility, sticky identifiers, compact numeric alignment, sorting, and definitions.
- [x] Consolidate Profile analyses into focused Shape/Outcomes/Tracking views without losing analytical capabilities.
- [x] Audit statistical labels and sample denominators; disclose filtering and methodology.
- [x] Make comparison summaries neutral and sample-aware rather than promoting noise.
- [x] Validate all pages and workflows in Chrome, including keyboard and responsive behavior.
- [x] Refine from rendered screenshots, record evidence and measurements, create local commits.

### Reference Study

Public pages inspected: [Baseball Savant](https://baseballsavant.mlb.com/), [FanGraphs](https://www.fangraphs.com/), [Linear](https://linear.app/), [Koyfin](https://www.koyfin.com/), [Observable](https://observablehq.com/), and [Financial Times](https://www.ft.com/). Baseball Reference blocked the web reader. Public product pages inform the direction; authenticated application screens are not claimed as inspected.

Application: retain baseball-specific classifications/source context from Savant, searchable/filterable statistical tables from FanGraphs, compact controls from professional tools, and chart/readout adjacency from exploratory visualization tools. Do not copy marketing layouts, financial semantics, or historical-site clutter.

## Direction

Build a focused baseball analytics workspace: neutral surfaces, forest-green actions, compact navigation, readable numeric tables, and consistent chart controls. Preserve real Statcast APIs and the existing analytics.

## Priorities

- [x] Capture desktop/mobile baselines for Home, Profile, Explorer, Compare, and Data.
- [x] Replace floating header/pill navigation with a cohesive workspace shell.
- [x] Normalize typography, spacing, surfaces, focus, controls, tables, and both themes.
- [x] Make demo examples direct actions and make saved comparisons execute immediately.
- [x] Avoid mounting inactive chart views; share loading presentation.
- [x] Fix route restoration, request races, and profile pitch-selection regressions.
- [x] Improve network errors and recovery, empty states, and keyboard access.
- [x] Verify real API workflows, exports, chart expansion, selection, seasons, URL reload, and responsive layouts in Playwright.
- [x] Iterate on screenshots and accessibility findings.
- [x] Commit verified milestones locally and finish final handoff.

## Follow-up Backlog

- Split the large App state owner by feature when adding new analytical workflows.
- Gradually consolidate old chart CSS into the new workspace token system.
- Conduct a manual screen-reader audit beyond automated WCAG checks.
- Validate deployment-specific performance separately; local bundle size is measured, hosted Lighthouse scores are not.

## Constraints

No push/deploy, no data changes, no unrelated backend rewrite. Use the committed demo cache. Keep test concurrency bounded and stop test servers at completion.
