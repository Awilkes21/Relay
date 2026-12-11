# Frontend cleanup progress

- Captured Home, Profile, Explorer, Compare and Data at desktop, phone and dark desktop sizes from a running backend with real cached data.
- Captured 18 trial screens: three palettes, three live research views, two themes. Selected scorebook oxblood.
- Integrated the palette, masthead, tables, period key and sequential/diverging canvas scales. Captured all five views again.
- First verification: build succeeded; 26 of 27 browser tests passed. Correcting a dark-mode contrast regression, desktop header alignment and excess space in the profile rate strip before final capture.
- Completed the corrective pass; inspected the final comparison, density chart, filter, empty, loading and mobile screens. Corrected the copper legend and the loading-time pitch count.
- Final result: build and type check passed, 87 unit tests passed, 27 browser tests passed. Screenshots, rationale and limitations are in FRONTEND_CLEANUP_REPORT.md. Changes are local only.
