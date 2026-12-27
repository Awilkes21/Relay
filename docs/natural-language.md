# Natural Language Queries

Ask Relay uses built-in rules by default. Optional language models can classify conversational questions into existing views. They neither calculate statistics nor produce free-form answers.

Relay translates plain language into structured skill calls. It does not generate raw SQL.

## Skill Call Contract

Shape:

```json
{
  "skill": "search_pitches",
  "args": {},
  "warnings": [],
  "parser": "rule_based"
}
```

Supported skills:

- `search_pitches`
- `get_pitch_heatmap`
- `compare_pitcher_periods`
- `open_pitcher_profile`
- `summarize_arsenal`
- `summarize_movement`

The frontend executes the skill by calling existing API endpoints. This keeps natural language separate from data access.

## Result Focus

Relay supports a `focus` argument that tells the frontend which surface to show:

- `table`
- `heatmap`
- `strike_zone`
- `movement`
- `arsenal`
- `summary`
- `movement_diff`
- `location_delta`
- `comparison_table`
- `period_tables`

In the UI this is displayed as `View`, for example `View: Heatmap`.

Focused charts can open on Home, with a link to the full Explorer or Compare workbench. Arsenal and pitch mix requests open Explorer's full matching pitch-type breakdown, not just a count of sampled pitches.

Ask does not filter by pitching club. When it recognizes an explicit club phrase
such as "for Toronto", it asks you to use Teams instead of silently returning
the full pitcher result. Open the club and year in Teams, then use Explore next
to the pitcher to start a club-scoped search.

## Examples

Pitch search:

```txt
Skenes fastballs over 97 to left handed hitters
```

Focused heatmap:

```txt
heatmap for Cade Povich curveballs this year
```

Focused table:

```txt
show Skenes fastballs over 99 as a table
```

Movement:

```txt
Nola sinker movement
```

Arsenal:

```txt
Skubal pitch mix this year
```

Two pitchers need one shared year. Relay resolves both names against the cache; an optional pitch type or batter side applies to both. Each pitcher uses their own first and last games that season.

```txt
Skubal vs Gausman 2025
Compare Kevin Gausman and Dylan Cease in 2025
```

One pitcher across periods:

```txt
compare Nola curveballs previous season vs current season same span
How did Tarik Skubal change?
```

An unqualified change question compares the latest two available seasons over the same span. Both periods start on their respective first game dates and use the shorter elapsed duration. Pitch and game counts can still differ.

Year comparison:

```txt
compare Tarik Skubal in 2025 to 2026 so far
```

Comparison movement:

```txt
compare Nola previous season vs current season movement
```

Delta heatmap:

```txt
compare Nola previous season vs current season delta heatmap
```

## Supported Phrasing

### Pitchers

Use a full name or an unambiguous surname. A first name alone or a partial spelling is not enough. MLBAM ID remains canonical in data and API calls.

If the parser cannot find a unique cached pitcher, it returns a warning.

### Pitch Types

Specific pitch examples:

- four-seam fastball: `FF`
- sinker: `SI`
- slider: `SL`
- sweeper: `ST`
- curveball: `CU`
- knuckle curve: `KC`
- changeup: `CH`
- cutter: `FC`
- splitter: `FS`

Pitch families:

- `fastball`: four-seamers, sinkers, cutters, splitters where supported by backend grouping
- `breaking`: sliders, sweepers, curveballs, knuckle curves
- `offspeed`: changeups and splitters where supported by backend grouping

Examples:

```txt
Bradish fastballs
Bradish breaking balls
Bradish offspeed
Bradish four seam fastballs
```

### Counts

Supported:

- exact counts: `3-2`, `0/2`
- `full count`
- `two-strike counts`
- `ahead in the count`
- `behind in the count`
- `even counts`
- number words for balls/strikes, such as `two strikes`

### Velocity

Supported:

- `over 97`
- `above 97`
- `at least 97`
- `97+`
- `under 90`
- `between 84 and 88`
- `94-97 mph`

### Batter Side

Supported examples:

- `vs lefties`
- `to left handed hitters`
- `against LHH`
- `facing right-handed batters`
- `vs RHH`

### Base State

Supported:

- `runners on`
- `with runners`
- `bases empty`
- `nobody on`

### Location

Supported:

- `in the zone`
- `zone only`
- `out of the zone`
- `off the plate`

### Results

Supported:

- whiffs, swing and miss, swinging strikes (including blocked misses and missed bunts). A whiff rate question instead keeps all matching pitches as the denominator.
- called strikes, taken strikes
- in play, put in play, batted balls
- strikeouts
- home runs
- walks

### Seasons

Supported:

- explicit year: `2025`
- `this season`, `current season`
- `this year`, `current year`
- `last season`, `previous season`, `prior season`
- `last year`, `previous year`, `prior year`

### Dates

For pitch searches and heatmaps, use a month and year (`Tarik Skubal sliders in August 2025`), an ISO date, or an inclusive range (`2025-08-01 to 2025-08-31`). Ask requests clarification for invalid dates or custom date ranges on profiles and comparisons. Use Compare's custom dates for exact periods.

## Warnings

Warnings are shown inline in the Ask Relay panel. Examples:

- no unique cached pitcher found
- unsupported comparison preset
- unsupported arguments dropped during validation

## Optional Hosted Model

When [Cloudflare is configured](deployment.md#optional-cloudflare-ai), Home
offers an unchecked **Allow hosted AI** control. It resets on reload. A new or
re-parsed question can be forwarded only while checked. Opening an already
parsed saved question does not make a model call. Relay first looks for a unique
cached pitcher and explicit views, filters and unsupported scopes. Only unresolved
conversational searches of at most 384 UTF-8 bytes are candidates. Longer questions
still use the built-in parser (1,000 characters maximum).

The hosted service receives the question, fixed instructions and a response schema,
not the local cache, history or browser headers. Do not enter sensitive information.
See [Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/).
Check the result's filters: the model can choose the wrong view and cannot supply
new filters or recall previous questions. Relay offers only views that support
the extracted filters. If the model suggests an incompatible view, times out
or returns invalid output, the built-in search keeps those filters. Unsupported
questions and explicitly requested views that cannot apply the filters still
ask for clarification. Comparisons and familiar pitch-mix phrases such as
"what was Skubal reaching for" use rules even with hosted AI enabled.

## Optional Local Model (Windows)

This is for a backend running natively on your own computer. On the VPS, localhost refers to the backend's own host or container, not a visitor's PC. Do not expose Ollama through a tunnel, firewall rule or public bind address.

1. Install [Ollama for Windows](https://ollama.com/download/windows). Quit any running Ollama tray instance so the following server gets the settings and port. In PowerShell, start it and leave this terminal open:

   ```powershell
   $env:OLLAMA_HOST = '127.0.0.1:11434'
   $env:OLLAMA_NO_CLOUD = '1'
   ollama serve
   ```

2. In another PowerShell terminal, download [Qwen2.5 1.5B](https://ollama.com/library/qwen2.5:1.5b) once (about 1 GB). Installation and downloading need internet; interpreting questions after the download does not need an account, API key, or internet.

   ```powershell
   ollama pull qwen2.5:1.5b
   ```

3. From the Relay repo root, start or restart the backend using the project virtual environment and your normal cache settings:

   ```powershell
   $env:RELAY_NL_PARSER = 'ollama'
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
   ```

4. Try **Give me the rundown on Kevin Gausman** in Ask Relay (substitute a cached pitcher). To check the parser directly:

   ```powershell
   Invoke-RestMethod http://127.0.0.1:8000/query -Method Post -ContentType application/json -Body '{"query":"Give me the rundown on Kevin Gausman"}' | ConvertTo-Json -Depth 4
   ```

   Look for `parser: ollama` and a profile action. Explicit requests such as `Gausman pitch mix 2025` use rules even in model mode. The model only chooses a view for unresolved searches; Relay extracts names, seasons and filters. If the model is unavailable, busy, slow, or returns invalid output, the response uses `rule_based` and includes a warning. An ambiguous name does not invoke the model. Check the applied filters when using conversational phrasing.

**Check routing.** Run `python backend/scripts/check_local_prompts.py --suite --port 8000` against a model-enabled backend with the demo cache. It checks 67 built-in cases plus three conversational questions that require live model routing. Use `--rules` for the built-in cases alone. Omit `--suite` for a short smoke test with an optional `--pitcher "Full Name"`. These are regression checks, not a measure of standalone model accuracy.

**Portable Windows setup.** If you already have the portable executable and model in the ignored `.cache/relay-ollama` folder, skip installation and model download. In a separate terminal at the repo root, run the following instead of steps 1 and 2, then continue at step 3:

```powershell
$env:USERPROFILE = (Resolve-Path .cache\relay-ollama).Path
$env:OLLAMA_MODELS = Join-Path $env:USERPROFILE 'models'
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:OLLAMA_NO_CLOUD = '1'
& .\.cache\relay-ollama\ollama.exe serve
```

**Privacy and limits.** Relay sends only the current question and its fixed classification instructions/schema to the local service, not search history or pitch data. The model has no tools, file access through Relay, or ability to choose an endpoint or execute SQL. Relay accepts one model request at a time per backend process and validates the response before building a skill call. Recent/saved questions still live in your browser's local storage. Loopback limits network exposure; it is not authentication against other software on the same computer. See [Ollama's local-only and network settings](https://docs.ollama.com/faq).

To turn it off, set `$env:RELAY_NL_PARSER = 'rule_based'` and restart Relay. Stop the Ollama server with Ctrl+C. These PowerShell settings apply only to the processes launched from those terminals.
