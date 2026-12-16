# Frontend development log

Branch: `new-frontend`. The baseline checkpoint is `0dd755c`. Work is local; do not push or deploy.

## Baseline verified in the preceding pass

- Explorer's four tabs preserve applied filters and can be shared; results and charts load independently.
- The compact mobile arsenal retains pitch details and provides a direct trend jump.
- Compare has a consolidated matchup heading and independent pitch display controls.
- The scorebook palette separates navigation, pitch identifiers and comparison sides.
- Previous baseline: production build, 87 frontend unit tests, 43 browser tests.

## Active pass

- Team-season research: implemented team directory, team-season profile, pitch mix and monthly coverage. SQL attributes each pitch to its fielding club, not a player's current roster. Pitcher-to-Explorer links retain team and season. Verified Toronto 2025: 3,030 pitches, one pitcher, 32 games; Explorer count agrees. Reviewed 1280 px light and 360 px light/dark screenshots. Fixture covers a pitcher switching clubs and both halves of innings.
- Coverage matrix: add a navigable year-by-year coverage view for both pitchers and teams, linked to the corresponding research views. Use presence, not inferred continuity, for pitcher coverage and real pitch counts for clubs.

## Next audits

- Give Data Coverage a per-season and per-team breakdown that makes gaps easy to identify.
- Check long-table navigation and empty/error recovery on both mobile and desktop.
- Reassess chart readability and consistent keyboard/focus behavior across screens.
- Consolidate the styles touched by each pass; avoid unrelated CSS or backend changes.

## Verification checklist for each checkpoint

- Build and run the targeted unit and browser tests.
- Examine desktop and phone screenshots, in light and dark mode.
- Check real-data semantics, deep links, browser history, and failure paths for changed workflows.
- Record findings and next actions here before creating a local Git checkpoint.
