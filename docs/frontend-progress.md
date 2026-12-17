# Frontend development log

Branch: `new-frontend`. The baseline checkpoint is `0dd755c`. Work is local; do not push or deploy.

Latest local preview: `http://127.0.0.1:8037/` (production build against the bundled Statcast demo, built-in query parser).

## Baseline verified in the preceding pass

- Explorer's four tabs preserve applied filters and can be shared; results and charts load independently.
- The compact mobile arsenal retains pitch details and provides a direct trend jump.
- Compare has a consolidated matchup heading and independent pitch display controls.
- The scorebook palette separates navigation, pitch identifiers and comparison sides.
- Previous baseline: production build, 87 frontend unit tests, 43 browser tests.

## Active pass

- Team-season research: implemented team directory, team-season profile, pitch mix and monthly coverage. SQL attributes each pitch to its fielding club, not a player's current roster. Pitcher-to-Explorer links retain team and season. Verified Toronto 2025: 3,030 pitches, one pitcher, 32 games; Explorer count agrees. Reviewed 1280 px light and 360 px light/dark screenshots. Fixture covers a pitcher switching clubs and both halves of innings.
- Coverage matrix: added searchable year-by-year coverage for pitchers and clubs, with links to the exact research scope. Verified Cole's 2025 gap and Toronto's 2025 count, plus one-column year selection at 360 px. Reviewed 1280 px light and 360 px dark screenshots; increased name legibility and reduced mobile spacing. Dataset technical details are available in a disclosure.
- Pitch Log: 50 rendered rows per page, direct page selection and a compact date/type/velocity/result preset. Sorting still operates on the full sample, CSV still exports all matches. Verified at 360 px and exercised with 500 pitches by browser test.
- Trend charts: x coordinates now represent calendar distance, and keyboard inspection has a spoken readout. Profile line points use the same date lookup as their paths, including when a series has sparse measurements.
- Compare setup: split Presets from Custom dates, keep an inline preview of the resolved windows, and put start/end on one row where they fit. Verified the 360 px dark and 1280 px light layouts, in addition to preset math, dates surviving the mode switch, and the empty-result recovery link.
- Pitcher picker: index and autocomplete share accent-insensitive token matching. Explicit names in either order beat partial matches; ambiguous Enter does not select an arbitrary pitcher. Profile waits for a committed selection before showing a season header.
- Research bookmarks: Profile, Teams and Explorer save a shareable applied URL, not question text or pending filter edits. Verified the original season, pitch, tab and heatmap mode reopen without a parser request. Compare retains named saves. Reviewed Home in both themes at 360 px and 1280 px.
- Shared routes: stale pitcher IDs no longer fall back to a different name, and a missing year retains the valid pitcher and year controls. Navigation from below the fold returns to the top and transfers keyboard focus; Back/Forward still restore the research view.
- Ask Relay: the recent list reports no matches, missing input, and unloaded results separately. Inline answers with no matching pitches show the same recovery actions as Explorer without mounting empty charts. A recovery action preserves the requested chart and heatmap mode.
- Home hierarchy: put results ahead of history, bookmarks, and examples after the first answer. Replaced the oversized answer header with a compact title, question and actions. Collapsed answers unmount their chart contents. Reviewed the recovered search in 1280 px light and 360 px dark.
- Request scope: removed unscoped filter-option requests from Home, Profile, and the empty Explorer. Active forms still get scoped options once a cached pitcher is resolved. A browser test checks the number and scope of requests.
- Club research: directory and Explorer links return to the exact club-season, support new tabs, and work with browser history. Team profiles can sort pitchers and inspect monthly pitch counts, strike rates, and whiff rates with their sample sizes. Visually checked Philadelphia 2025 in light desktop and dark mobile; compared the chart to the real club API.
- Explorer scatter plots: one keyboard stop per populated chart, directional keys to inspect and Enter to select. Visible HTML readouts sit below the plots, with no SVG tooltip obscuring the data. Screen reader instructions and readouts are independent for each chart, and zoomed location inspection only cycles through visible points. Reviewed the keyboard focus ring and readouts on desktop and mobile.
- Heatmap region measurements: aggregate all pitch types and weight velocity averages by their own measurement counts, not the bin's full pitch count. The readout discloses bin-center selection, reports the exit velocity sample size, and keeps the keyboard brush radius stable when moving. Browser and backend fixtures cover incomplete tracking and mixed pitch types; older API payloads show unavailable aggregates instead of estimates. A real 362-bin Gausman 2025 map grew from 8.7 KB to 10.5 KB gzipped with the measurement counts and pitch mix; located pitch totals stayed unchanged.
- Location share delta: do not draw a delta if either period has no located pitches. Occupied bins can be inspected by keyboard or pointer; counts, shares and deltas are legible below the chart and the bin is outlined on the map. Verified desktop light and 360 px dark, normal comparison and a fixture with no located pitches in period 2.
- Location lens: compact pitcher-side controls retain active color, pitch, count, batter side and zoom. Pitch-type scope stays visible even when coloring by outcome. Counts and empty states reflect the visible zoom window, and Reset also restores zoom. Reviewed at 360 px dark and 1280 px light.
- Movement comparison: pitch legend buttons and single-stop keyboard inspection, scoped SVG IDs, and a compact period table with the detail inset outside the plot. Verified the selected changeup against real movement values; reviewed light desktop and dark mobile.
- Global navigation uses real links while normal activation preserves the existing workspace. A modified click opens the exact applied search in a new tab without sharing draft filters; Back restores data.
- Compare results have a section index that jumps directly to the summary, movement, location delta, heatmaps and tables. Jumping to a collapsed section expands it and transfers focus to its heading group. Numeric changes keep their units together. Visually verified the index alongside global navigation at 360 px dark and 1280 px light.
- Compare separates draft edits from the last applied comparison. Copy Link, saved comparisons, result labels, refreshes, and drilldowns use the applied scope. Failed runs preserve the previous result, and Discard restores the applied inputs. Verified retry, new-tab scope and applied date changes end to end.
- Pitch changes and both period tables offer compact Mix and Shape views plus All metrics. Removed duplicate season totals from period breakdowns. Pitch names open a keyboard-accessible drilldown, and CSV output does not change with the selected table mode. Reviewed the new tables in light desktop and dark mobile and verified signed horizontal break against the API.
- Compare drilldown calculates its metrics from the full period aggregates as before, but now requests raw rows only on expanding Pitch Samples, with 25 rows per side. The sample has independent loading, retry and empty states with no placeholder rows. Replaced eight metric cards with one table and contained raw table overflow at 360 px. For 2025 Skubal changeups in the April 1-June 1 window, one raw response shrank from 18.0 KB to 2.0 KB gzipped while its total remained 311 pitches.
- Recoverable loading: retain the last successful pitcher index and snapshot on refresh failure, retry a failed profile season without showing a false zero, and keep Explorer's applied rows and URL if a rerun fails. Distinguish a missing cache, an empty index, and missing club fields, without displaying backend paths. Exercised network and HTTP failure paths and reviewed the profile retry UI at 360 px dark and 1280 px light.
- Compact Compare tables sort by usage or measured change. Mix and Shape remember their own sort direction, and display sorting does not reorder the CSV. Reviewed both themes and confirmed the signed values and direction against the Skubal comparison.
- Copied, bookmarked and saved comparisons restore the opened section and visible pitch types, including an intentionally empty pitch display. Display choices do not change the applied API filters. Old saved matchups still open, and sort order stays local. Verified with a fresh browser tab and reviewed 1280 px light and 360 px dark links to Period Heatmaps.
- Escape now clears only the focused scatter plot or heatmap and returns focus to its plot. Paired maps have separate region and disclosure IDs; dismissing the comparison pitch drilldown returns focus to the pitch control. Verified by keyboard in real-data comparisons.
- Compare and Ask Relay use one mode selector and a shared, sample-normalized density scale for paired heatmaps. Matchup scope, period dates and located counts remain visible; deep links offer a return to the section index. A browser fixture doubles the second sample and verifies that its canvas remains identical. The optimized renderer only accumulates each bin's local contribution, reuses the density field on theme change, and does not paint collapsed paired maps. A mode request failure is retriable in Compare without discarding the applied analysis. Reviewed real Skubal whiff maps (128 and 187 located pitches) at 1280 px light and 360 px dark.

## Next audits

- Audit Location Share Delta against the paired maps: verify smoothing, sample support, bin-level readouts and how the legend explains their relationship.
- Review recovery and research navigation for repeated Ask Relay chart cards; extend return-to-index controls to other deep-linked comparison sections where they help.
- Consolidate the styles touched by each pass; avoid unrelated CSS or backend changes.

## Verification checklist for each checkpoint

- Build and run the targeted unit and browser tests.
- Examine desktop and phone screenshots, in light and dark mode.
- Check real-data semantics, deep links, browser history, and failure paths for changed workflows.
- Record findings and next actions here before creating a local Git checkpoint.
