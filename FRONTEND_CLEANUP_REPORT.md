# Relay frontend cleanup

## Baseline

[Baseline browser captures](docs/frontend/cleanup/before) include all five views with the bundled/local data. Existing deep links, pinned pitchers, profile season switching and chart interactions are worth preserving. The pale blue shell and rust wordmark compete; table header labels and metadata are small; sticky cells do not consistently match row fills; and navigation takes two rows even on a wide screen. Explorer repeats result counts in several bands. Comparison emphasizes controls over the two periods.

## Evaluation

Use the same Gausman splitter profile, Skubal comparison and researcher index to compare palettes. Keep categorical pitch colors independent of interface semantics. Do not change pitch calculations, sample qualification or API contracts.

| Browser trials (light and dark) | Decision |
| --- | --- |
| [Press cobalt](docs/frontend/cleanup/trials/press-cobalt) | Strong contrast, but the index links, action buttons and slider series read as variants of the same signal. |
| [Alloy amber](docs/frontend/cleanup/trials/alloy-amber) | Excellent graphite surfaces. The multi-select pitch row resembles a row of severity indicators; the active arsenal row feels cautionary. |
| [Scorebook oxblood](docs/frontend/cleanup/trials/scorebook-oxblood) | Selected. A distinct identity on the index and a legible selected row in charcoal mode. Limit solid fills to primary actions and use separate ink-blue links, cool density and blue/orange signed changes. |

Candidate swatches are in [palettes](docs/frontend/cleanup/palettes); shared interaction roles are in [the trial harness](frontend/scripts/compare-palettes.mjs). The harness changes browser presentation only, never query results.
