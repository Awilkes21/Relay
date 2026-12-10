# Relay Frontend Plan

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
