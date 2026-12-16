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
- Coverage matrix: added searchable year-by-year coverage for pitchers and clubs, with links to the exact research scope. Verified Cole's 2025 gap and Toronto's 2025 count, plus one-column year selection at 360 px. Reviewed 1280 px light and 360 px dark screenshots; increased name legibility and reduced mobile spacing. Dataset technical details are available in a disclosure.

## Next audits

- Pitch Log: page within the sorted sample to avoid creating thousands of DOM cells, add a compact phone preset, and keep the full export and saved column rules unchanged.
- Reassess chart readability and consistent keyboard/focus behavior across screens.
- Consolidate the styles touched by each pass; avoid unrelated CSS or backend changes.

## Verification checklist for each checkpoint

- Build and run the targeted unit and browser tests.
- Examine desktop and phone screenshots, in light and dark mode.
- Check real-data semantics, deep links, browser history, and failure paths for changed workflows.
- Record findings and next actions here before creating a local Git checkpoint.
