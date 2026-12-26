import os
import re
import unicodedata
from datetime import date
from typing import Any, Literal, Protocol

from pydantic import BaseModel, Field

from app.services.pitch_query_service import list_cached_pitchers
from app.services import local_intent


PITCH_TYPE_ALIASES = {
    "four seam fastball": "FF",
    "four-seam fastball": "FF",
    "four seam": "FF",
    "four-seamer": "FF",
    "four seamers": "FF",
    "four-seamers": "FF",
    "4 seam": "FF",
    "4-seam": "FF",
    "heaters": "FF",
    "heater": "FF",
    "sinkers": "SI",
    "sinker": "SI",
    "two seam": "SI",
    "two-seam": "SI",
    "2 seam": "SI",
    "2-seam": "SI",
    "sliders": "SL",
    "slider": "SL",
    "sweepers": "ST",
    "sweeper": "ST",
    "slow curve": "CS",
    "slow curves": "CS",
    "slow curveball": "CS",
    "slow curveballs": "CS",
    "curveballs": "CU,KC",
    "curveball": "CU,KC",
    "curves": "CU,KC",
    "curve": "CU,KC",
    "knuckle curves": "KC",
    "knuckle curve": "KC",
    "knuckleballs": "KN",
    "knuckleball": "KN",
    "changeups": "CH",
    "changeup": "CH",
    "change ups": "CH",
    "change up": "CH",
    "cutters": "FC",
    "cutter": "FC",
    "splitters": "FS",
    "splitter": "FS",
    "split finger fastballs": "FS",
    "split finger fastball": "FS",
    "split-finger fastballs": "FS",
    "split-finger fastball": "FS",
    "split fingers": "FS",
    "split finger": "FS",
    "split-fingers": "FS",
    "split-finger": "FS",
    "splits": "FS",
    "split": "FS",
    "forkballs": "FO",
    "forkball": "FO",
    "slurves": "SV",
    "slurve": "SV",
    "screwballs": "SC",
    "screwball": "SC",
    "eephuses": "EP",
    "eephus": "EP",
}

PITCH_TYPE_GROUP_ALIASES = {
    "fastballs": "fastball",
    "fastball": "fastball",
    "hard stuff": "fastball",
    "breaking balls": "breaking",
    "breaking ball": "breaking",
    "breaking pitches": "breaking",
    "breaking pitch": "breaking",
    "breaking stuff": "breaking",
    "breakers": "breaking",
    "offspeed pitches": "offspeed",
    "offspeed pitch": "offspeed",
    "offspeed stuff": "offspeed",
    "offspeed": "offspeed",
}

NUMBER_WORDS = {
    "zero": 0,
    "one": 1,
    "two": 2,
    "three": 3,
}

SEARCH_SKILL = "search_pitches"
HEATMAP_SKILL = "get_pitch_heatmap"
COMPARE_SKILL = "compare_pitcher_periods"
ARSENAL_SKILL = "summarize_arsenal"
MOVEMENT_SKILL = "summarize_movement"
PROFILE_SKILL = "open_pitcher_profile"
LOCATION_QUESTION = re.compile(
    r"\bwhere (?:do|does|did|is|was|has|have)\b.*\b"
    r"(?:locat(?:e[sd]?|ing)|throw(?:s|ing)?|pitch(?:es|ed|ing)?|put(?:s|ting)?|target(?:s|ed|ing)?)\b"
)
LOCATION_VIEW = re.compile(r"\b(?:strike zone|zone chart|location scatter|pitch locations?)\b")
# Require a pitching-side phrase with a complete club alias. Omit KC, which is also a pitch code.
PITCHING_CLUB_SCOPE = re.compile(
    r"\b(?:(?:for|with) (?:the )?|on the )(?:"
    r"athletics|oakland(?: athletics)?|atlanta(?: braves)?|braves|"
    r"arizona(?: diamondbacks)?|diamondbacks|d-?backs|baltimore(?: orioles)?|orioles|"
    r"boston(?: red sox)?|red sox|chicago (?:cubs|white sox)|cubs|white sox|"
    r"cincinnati(?: reds)?|reds|cleveland(?: guardians)?|guardians|colorado(?: rockies)?|rockies|"
    r"detroit(?: tigers)?|tigers|houston(?: astros)?|astros|kansas city(?: royals)?|royals|"
    r"los angeles (?:angels|dodgers)|angels|dodgers|miami(?: marlins)?|marlins|"
    r"milwaukee(?: brewers)?|brewers|minnesota(?: twins)?|twins|new york (?:mets|yankees)|mets|yankees|"
    r"philadelphia(?: phillies)?|phillies|pittsburgh(?: pirates)?|pirates|san diego(?: padres)?|padres|"
    r"seattle(?: mariners)?|mariners|san francisco(?: giants)?|giants|st\.? louis(?: cardinals)?|cardinals|"
    r"tampa bay(?: rays)?|rays|texas(?: rangers)?|rangers|toronto(?: blue jays)?|blue jays|"
    r"washington(?: nationals)?|nationals|nats|"
    r"ath|oak|atl|az|ari|bal|bos|chc|cin|cle|col|cws|chw|det|hou|kcr|laa|lad|mia|mil|min|"
    r"nym|nyy|phi|pit|sd|sdp|sea|sf|sfg|stl|tb|tbr|tex|tor|wsh|was"
    r")(?=$|[,.!?;)]| (?:only|in|during|from|to|since|this|last|previous|prior|vs|versus|against|and|or|20\d{2})\b)"
)
SkillName = Literal[
    "search_pitches",
    "get_pitch_heatmap",
    "compare_pitcher_periods",
    "summarize_arsenal",
    "summarize_movement",
    "open_pitcher_profile",
]

COMMON_ARGS = {
    "pitcher_name": "Cached pitcher display name.",
    "pitch_type": "Statcast pitch code, such as FF, SL, CU, CH, SI, FC.",
    "pitch_type_group": "Pitch family: fastball, breaking, or offspeed.",
    "season": "Four-digit season.",
    "balls": "Exact ball count, 0-3.",
    "strikes": "Exact strike count, 0-2.",
    "count_group": "Count bucket: ahead, behind, even, two_strikes, full_count.",
    "min_velocity": "Minimum release velocity in mph.",
    "max_velocity": "Maximum release velocity in mph.",
    "batter_hand": "Batter handedness: L or R.",
    "description": "Statcast pitch result code.",
    "events": "Statcast plate appearance result code.",
    "base_state": "bases_empty or runners_on.",
    "location_filter": "zone or out_of_zone.",
    "focus": "Optional UI result focus: table, heatmap, movement, strike_zone, arsenal, summary.",
}

SKILL_REGISTRY: dict[str, dict[str, Any]] = {
    SEARCH_SKILL: {
        "description": "Find pitch-level rows matching filters.",
        "args": COMMON_ARGS,
    },
    HEATMAP_SKILL: {
        "description": "Build a pitch-location heatmap matching filters.",
        "args": {**COMMON_ARGS, "mode": "Heatmap mode: all, whiffs, hard_contact, in_zone."},
    },
    COMPARE_SKILL: {
        "description": "Compare two periods for one pitcher or two cached pitchers in one season.",
        "args": {
            "pitcher_name": COMMON_ARGS["pitcher_name"],
            "b_pitcher_id": "Second cached pitcher for a shared-season matchup.",
            "pitch_type": COMMON_ARGS["pitch_type"],
            "batter_hand": COMMON_ARGS["batter_hand"],
            "preset": "Compare preset such as previous_current_season, previous_current_same_span, or season_first_second.",
            "period_a_season": "Four-digit season for Period 1.",
            "period_b_season": "Four-digit season for Period 2.",
            "season": "Season for within-season comparisons.",
            "period_b_to_date": "True when Period 2 should use available data so far.",
            "focus": "Optional UI result focus: summary, movement_diff, heatmap, location_delta, comparison_table, period_tables.",
        },
    },
    ARSENAL_SKILL: {
        "description": "Summarize pitch usage and arsenal shape for matching filters.",
        "args": COMMON_ARGS,
    },
    MOVEMENT_SKILL: {
        "description": "Summarize movement and pitch-shape metrics for matching filters.",
        "args": COMMON_ARGS,
    },
    PROFILE_SKILL: {
        "description": "Open a pitcher profile, optionally scoped to season and pitch type.",
        "args": {
            "pitcher_name": COMMON_ARGS["pitcher_name"],
            "pitch_type": COMMON_ARGS["pitch_type"],
            "season": COMMON_ARGS["season"],
            "focus": "Optional UI result focus: profile, arsenal, trends, summary.",
        },
    },
}


class SkillCall(BaseModel):
    skill: SkillName
    args: dict[str, Any] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)
    parser: str = "rule_based"

    def __getitem__(self, key: str) -> Any:
        return getattr(self, key)


class QueryContext(BaseModel):
    cached_pitchers: list[dict[str, Any]] = Field(default_factory=list)
    skill_registry: dict[str, dict[str, Any]] = Field(default_factory=lambda: SKILL_REGISTRY)


class IntentParser(Protocol):
    def parse(self, query: str, context: QueryContext | None = None) -> SkillCall:
        ...


def display_player_name(player_name: str) -> str:
    if "," not in player_name:
        return player_name
    last, first = [part.strip() for part in player_name.split(",", 1)]
    return f"{first} {last}".strip()


def _normalize(value: str) -> str:
    return re.sub(r"\s+", " ", value.lower().replace("_", " ")).strip()


def _name_key(value: str) -> str:
    folded = unicodedata.normalize("NFD", value.lower())
    folded = "".join(ch for ch in folded if not unicodedata.combining(ch))
    folded = re.sub(r"['\u2019.]", "", folded)
    return " ".join(re.findall(r"[^\W_]+", folded))


def _unique_pitcher_match(query: str, pitchers: list[dict[str, Any]]) -> str | None:
    # Strip possessives before folding punctuation inside names such as O'Brien.
    key = _name_key(re.sub(r"['\u2019]s\b", "", query, flags=re.IGNORECASE))
    if not key:
        return None

    words = set(key.split())
    phrase = f" {key} "
    candidates: list[tuple[int, str]] = []
    mentioned_surnames: set[str] = set()
    for pitcher in pitchers:
        raw = str(pitcher.get("player_name") or "")
        display = display_player_name(raw)
        full = _name_key(display)
        tokens = full.split()
        if not tokens:
            continue
        surname = tokens[-2] if len(tokens) > 1 and tokens[-1] in {"jr", "sr", "ii", "iii"} else tokens[-1]
        if surname in words:
            mentioned_surnames.add(surname)

        if f" {full} " in phrase or ("," in raw and f" {_name_key(raw)} " in phrase):
            candidates.append((4, display))
        elif any(token in words for token in tokens if len(token) > 2):
            candidates.append((2, display))
        elif len(key) > 2 and any(token.startswith(key) for token in tokens):
            candidates.append((1, display))

    if not candidates:
        return None
    top_score = max(score for score, _ in candidates)
    winners = [name for score, name in candidates if score == top_score]
    if len(winners) != 1:
        return None
    # "Ryan Walker" includes two surnames in a large roster. Reject only
    # additional surnames outside a unique full name, e.g. "Ryan Walker and Skubal".
    if top_score == 4 and not mentioned_surnames.issubset(_name_key(winners[0]).split()):
        return None
    if top_score != 4 and len(mentioned_surnames) > 1:
        return None
    return winners[0]


class RuleBasedQueryIntentParser:
    """Translate limited baseball phrases into Relay skill arguments.

    This parser intentionally emits a small, allow-listed argument set instead
    of SQL or query fragments. A future SLM/LLM adapter should keep this same
    output contract and validation boundary.
    """

    def __init__(self, pitcher_provider=list_cached_pitchers) -> None:
        self.pitcher_provider = pitcher_provider

    def parse(self, query: str, context: QueryContext | None = None) -> SkillCall:
        normalized_query = _normalize(query)
        args: dict[str, Any] = {}
        warnings: list[str] = []

        if re.search(r"\b(predic\w*|forecast\w*|next season|will win|leaderboard|salary|contract|weather|era|war|cy young)\b", normalized_query):
            return SkillCall(skill=SEARCH_SKILL, args={}, parser="rule_based", warnings=[
                "Relay covers recorded pitches, not predictions or player rankings. Try a pitch mix, movement or location question."
            ])
        if len(set(re.findall(r"\b20\d{2}\b", normalized_query))) > 2:
            return SkillCall(skill=SEARCH_SKILL, args={}, parser="rule_based", warnings=["Choose at most two seasons."])

        if not normalized_query:
            return validate_skill_call({
                "skill": SEARCH_SKILL,
                "args": args,
                "warnings": ["Enter a query to translate."],
                "parser": "rule_based",
            })

        if re.search(r"\b(?:po|pitch-?outs?|pitch outs?(?! of\b))\b", normalized_query):
            return SkillCall(skill=SEARCH_SKILL, warnings=["Relay excludes pitchouts from pitch analysis."])
        if PITCHING_CLUB_SCOPE.search(normalized_query):
            return SkillCall(skill=SEARCH_SKILL, warnings=[
                "Ask recognized a pitching club in your question, but cannot filter by club yet. "
                "In Teams, choose the club and season, then click Explore beside the pitcher."
            ])

        skill = self._parse_skill(normalized_query)
        cached_pitchers = context.cached_pitchers if context else self.pitcher_provider()
        # Resolve both names independently; never let a model supply a player ID.
        parts = re.split(r"\b(?:vs\.?|versus|and)\s+", normalized_query)
        if len(parts) == 2 and re.search(r"\b(compare|vs|versus)\b", normalized_query):
            first, second = (_unique_pitcher_match(side, cached_pitchers) for side in parts)
            if first and second and first != second:
                years = set(re.findall(r"\b20\d{2}\b", normalized_query))
                if len(years) != 1:
                    return SkillCall(skill=SEARCH_SKILL, args={}, parser="rule_based",
                                     warnings=["For two pitchers, include one shared season, such as 2025."])
                year = int(years.pop())
                other = next(p for p in cached_pitchers if display_player_name(p["player_name"]) == second)
                filters = self._parse_common_filters(normalized_query)
                if set(filters) - {"season", "pitch_type", "batter_hand"} or not other.get("pitcher"):
                    return SkillCall(skill=SEARCH_SKILL, args={}, parser="rule_based",
                                     warnings=["Choose a shared season, an optional pitch type and batter side."])
                filters.pop("season", None)
                focus = self._parse_focus(normalized_query, COMPARE_SKILL)
                return validate_skill_call({"skill": COMPARE_SKILL, "args": {
                    "pitcher_name": first, "b_pitcher_id": other["pitcher"],
                    "period_a_season": year, "period_b_season": year, **filters,
                    **({"focus": focus} if focus else {}),
                }})
        pitcher_name = _unique_pitcher_match(normalized_query, cached_pitchers)
        if pitcher_name:
            args["pitcher_name"] = pitcher_name
        else:
            warnings.append("No unique cached pitcher name was found.")

        common_filters = self._parse_common_filters(normalized_query)
        args.update(common_filters)
        if skill == SEARCH_SKILL and pitcher_name and self._should_open_profile(normalized_query, common_filters, pitcher_name):
            skill = PROFILE_SKILL
        focus = self._parse_focus(normalized_query, skill)
        if focus:
            args["focus"] = focus

        if skill == HEATMAP_SKILL:
            args["mode"] = self._parse_heatmap_mode(normalized_query)
            if args["mode"] == "whiffs":
                args.pop("description", None)
        elif skill == COMPARE_SKILL:
            args.update(self._parse_compare_periods(normalized_query))
            preset = self._parse_compare_preset(normalized_query)
            if preset:
                args["preset"] = preset
            elif pitcher_name and not ("period_a_season" in args and "period_b_season" in args):
                return SkillCall(skill=SEARCH_SKILL, args={}, parser="rule_based",
                                 warnings=["Choose two seasons or a within-season split, for example 2025 first half vs second half."])
            if preset not in {"season_first_second", "last30_previous30", "month_month", "latest_month_previous_month"}:
                args.pop("season", None)

        if pitcher_name and set(args) - set(SKILL_REGISTRY[skill]["args"]):
            return SkillCall(skill=SEARCH_SKILL, args={}, parser="rule_based",
                             warnings=["That view cannot apply all the requested filters. Try the pitch table instead."])
        return validate_skill_call({
            "skill": skill,
            "args": args,
            "warnings": warnings,
            "parser": "rule_based",
        })

    def _parse_skill(self, query: str) -> str:
        if re.search(r"\b(compare|comparison)\b", query) or self._parse_compare_preset(query) or len(set(re.findall(r"\b20\d{2}\b", query))) == 2:
            return COMPARE_SKILL
        if re.search(r"\b(heatmap|heat map|location map|zone map|cluster\w*|density|hot spots?)\b", query):
            return HEATMAP_SKILL
        if re.search(r"\b(arsenal|pitch mix|usage|pitch usage|repertoire|lean(?:s|ed)? on|rely on|relies on|throw(?:s)? most|go-to pitches|going to most|distribute (?:his )?offerings)\b", query) or re.search(r"\bpitches\b.*\bfavou?r(?:ed|s)?\b", query):
            return ARSENAL_SKILL
        if re.search(r"\b(movement|shape|breaks?|rides?|drops?|ivb|horizontal break)\b", query):
            return MOVEMENT_SKILL
        if re.search(r"\b(profile|profiel|pitcher profile|player profile)\b", query):
            return PROFILE_SKILL
        return SEARCH_SKILL

    def _should_open_profile(self, query: str, filters: dict[str, Any], pitcher_name: str) -> bool:
        if re.search(r"\b(overview|general overview|profile overview|player overview|pitcher overview|about|bio|snapshot)\b", query):
            return True
        if LOCATION_VIEW.search(query) or LOCATION_QUESTION.search(query) or re.search(r"\b(table|rows?|pitch list|list pitches?|search|find)\b", query):
            return False

        filter_keys = set(filters) - {"season"}
        if filter_keys:
            return False

        filler_pattern = r"\b(show|open|pull up|load|see|view|me|the|a|an|for|please|profile|pitcher|player|season|year|this|current|last|previous|prior)\b"
        remaining = re.sub(filler_pattern, " ", query)
        remaining = re.sub(r"\b20\d{2}\b", " ", remaining)
        remaining = re.sub(r"\s+", " ", remaining).strip()
        return _name_key(remaining) == _name_key(pitcher_name) or (bool(remaining) and len(remaining.split()) <= 3)

    def _parse_focus(self, query: str, skill: str) -> str | None:
        """Parse the preferred UI surface without changing the data query.

        This is deliberately a display hint, not executable behavior. A future
        model-backed parser can emit the same allow-listed focus values.
        """
        is_compare = skill == COMPARE_SKILL

        if re.search(r"\b(diff table|comparison table|table|rows?|pitch list|pitch table)\b", query):
            return "comparison_table" if is_compare else "table"
        if is_compare and re.search(r"\b(delta heatmaps?|delta heat maps?|location (?:share )?delta|heatmaps? difference|heat maps? difference)\b", query):
            return "location_delta"
        if skill == HEATMAP_SKILL or re.search(r"\b(heatmap|heat map|location map|zone map)\b", query):
            return "heatmap"
        if skill == MOVEMENT_SKILL or re.search(r"\b(movement|movement chart|shape|breaks?|pitch shape)\b", query):
            return "movement_diff" if is_compare else "movement"
        if LOCATION_VIEW.search(query) or (skill in {SEARCH_SKILL, COMPARE_SKILL} and LOCATION_QUESTION.search(query)):
            return "heatmap" if is_compare else "strike_zone"
        if skill == ARSENAL_SKILL or re.search(r"\b(arsenal|pitch mix|usage table|usage chart|pitch usage)\b", query):
            return "arsenal"
        if re.search(r"\b(summary|metric cards?|metrics?|data ?points?|datapoints?)\b", query):
            return "summary"
        return None

    def _parse_common_filters(self, query: str) -> dict[str, Any]:
        filters: dict[str, Any] = {}

        filters.update(self._parse_pitch_type_filter(query))

        season = self._parse_season(query)
        if season:
            filters["season"] = season

        filters.update(self._parse_count(query))
        filters.update(self._parse_velocity(query))
        filters.update(self._parse_batter_hand(query))
        filters.update(self._parse_base_state(query))
        filters.update(self._parse_location(query))
        filters.update(self._parse_result_filters(query))

        return filters

    def _parse_pitch_type(self, query: str) -> str | None:
        for phrase in sorted(PITCH_TYPE_ALIASES, key=len, reverse=True):
            if re.search(rf"\b{re.escape(phrase)}\b", query):
                return PITCH_TYPE_ALIASES[phrase]
        return None

    def _parse_pitch_type_filter(self, query: str) -> dict[str, str]:
        pitch_type = self._parse_pitch_type(query)
        if pitch_type:
            return {"pitch_type": pitch_type}

        codes = set(PITCH_TYPE_ALIASES.values()) | {"CU", "FA"}
        explicit = [word.upper() for word in re.findall(r"\b[a-z]{2}\b", query) if word.upper() in codes]
        if explicit:
            return {"pitch_type": ",".join(dict.fromkeys(explicit))}

        for phrase in sorted(PITCH_TYPE_GROUP_ALIASES, key=len, reverse=True):
            if re.search(rf"\b{re.escape(phrase)}\b", query):
                return {"pitch_type_group": PITCH_TYPE_GROUP_ALIASES[phrase]}

        return {}

    def _parse_count(self, query: str) -> dict[str, Any]:
        count_match = re.search(r"\b([0-3])\s*[-/]\s*([0-2])\b", query)
        if count_match:
            return {
                "balls": int(count_match.group(1)),
                "strikes": int(count_match.group(2)),
            }

        if "full count" in query:
            return {"balls": 3, "strikes": 2}
        if re.search(r"\b(?:two[-\s]?strike|2[-\s]?strike)\s+counts?\b", query):
            return {"count_group": "two_strikes"}
        if re.search(r"\b(?:ahead|pitcher ahead)\s+(?:in\s+)?(?:the\s+)?count\b", query):
            return {"count_group": "ahead"}
        if re.search(r"\b(?:behind|pitcher behind)\s+(?:in\s+)?(?:the\s+)?count\b", query):
            return {"count_group": "behind"}
        if re.search(r"\beven\s+counts?\b|\beven\s+in\s+(?:the\s+)?count\b", query):
            return {"count_group": "even"}

        parsed: dict[str, int] = {}
        for key, max_value in {"balls": 3, "strikes": 2}.items():
            valid_words = "|".join(
                word for word, number in NUMBER_WORDS.items() if number <= max_value
            )
            singular = key[:-1]
            pattern = rf"\b([0-{max_value}]|{valid_words})\s+(?:{singular}|{key})\b"
            match = re.search(pattern, query)
            if match:
                value = match.group(1)
                parsed[key] = NUMBER_WORDS.get(value, int(value) if value.isdigit() else 0)

        return parsed

    def _parse_velocity(self, query: str) -> dict[str, float]:
        between_match = re.search(
            r"\bbetween\s+(\d+(?:\.\d+)?)\s+(?:and|to)\s+(\d+(?:\.\d+)?)\s*(?:mph)?\b",
            query,
        )
        if between_match and max(float(n) for n in between_match.groups()) <= 125:
            low = float(between_match.group(1))
            high = float(between_match.group(2))
            return {"min_velocity": min(low, high), "max_velocity": max(low, high)}

        range_match = re.search(r"\b(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*mph\b", query)
        if range_match:
            low = float(range_match.group(1))
            high = float(range_match.group(2))
            return {"min_velocity": min(low, high), "max_velocity": max(low, high)}

        parsed: dict[str, float] = {}
        min_match = re.search(
            r"\b(?:over|above|greater than|at least)\s+(\d+(?:\.\d+)?)\s*(?:mph)?\b",
            query,
        ) or re.search(r"\b(\d+(?:\.\d+)?)\s*\+\s*(?:mph)?\b", query)
        if min_match:
            parsed["min_velocity"] = float(min_match.group(1))

        max_match = re.search(
            r"\b(?:under|below|less than|at most)\s+(\d+(?:\.\d+)?)\s*(?:mph)?\b",
            query,
        )
        if max_match:
            parsed["max_velocity"] = float(max_match.group(1))

        return parsed

    def _parse_batter_hand(self, query: str) -> dict[str, str]:
        left_handed_hitter = (
            r"(?:lefties|lefty|lhh|left[-\s]?handed\s+(?:hitters?|batters?)|"
            r"left[-\s]?handed|left\s+(?:hitters?|batters?))"
        )
        right_handed_hitter = (
            r"(?:righties|righty|rhh|right[-\s]?handed\s+(?:hitters?|batters?)|"
            r"right[-\s]?handed|right\s+(?:hitters?|batters?))"
        )

        if re.search(rf"\b(?:vs|versus|against|to|facing)\s+{left_handed_hitter}\b", query):
            return {"batter_hand": "L"}
        if re.search(rf"\b{left_handed_hitter}\b", query) and re.search(
            r"\b(?:hitters?|batters?|lhh|lefties)\b",
            query,
        ):
            return {"batter_hand": "L"}

        if re.search(rf"\b(?:vs|versus|against|to|facing)\s+{right_handed_hitter}\b", query):
            return {"batter_hand": "R"}
        if re.search(rf"\b{right_handed_hitter}\b", query) and re.search(
            r"\b(?:hitters?|batters?|rhh|righties)\b",
            query,
        ):
            return {"batter_hand": "R"}

        return {}

    def _parse_season(self, query: str) -> int | None:
        season_match = re.search(r"\b(20\d{2})\b", query)
        if season_match:
            return int(season_match.group(1))
        if re.search(r"\b(?:this|current)\s+(?:season|year)\b", query):
            return date.today().year
        if re.search(r"\b(?:last|previous|prior)\s+(?:season|year)\b", query):
            return date.today().year - 1
        return None

    def _parse_result_filters(self, query: str) -> dict[str, str]:
        if re.search(r"\b(whiffs|whiff|misses|swing and miss|swings and misses|swinging strikes|empty swings?)\b", query):
            return {"description": "swinging_strike"}
        if re.search(r"\b(called strikes|called strike|taken strikes|taken strike|takes)\b", query):
            return {"description": "called_strike"}
        if re.search(r"\b(in play|put in play|balls in play|batted balls)\b", query) or (
            re.search(r"\bcontact\b", query)
            and not re.search(r"\bhard[-\s]?contact\b", query)
        ):
            return {"description": "hit_into_play"}
        if re.search(r"\b(strikeouts|strikeout|k's|ks)\b", query):
            return {"events": "strikeout"}
        if re.search(r"\b(home runs|home run|homers|homer)\b", query):
            return {"events": "home_run"}
        if re.search(r"\b(walks|walk|bases on balls)\b", query):
            return {"events": "walk"}
        return {}

    def _parse_base_state(self, query: str) -> dict[str, str]:
        if re.search(r"\b(runners? on|men on|traffic on|with runners)\b", query):
            return {"base_state": "runners_on"}
        if re.search(r"\b(bases empty|empty bases|nobody on|no runners)\b", query):
            return {"base_state": "bases_empty"}
        return {}

    def _parse_location(self, query: str) -> dict[str, str]:
        if re.search(r"\b(in the zone|inside the zone|in zone|zone only)\b", query):
            return {"location_filter": "zone"}
        if re.search(r"\b(out of the zone|outside the zone|out of zone|off the plate)\b", query):
            return {"location_filter": "out_of_zone"}
        return {}

    def _parse_heatmap_mode(self, query: str) -> str:
        if re.search(r"\b(whiffs?|swings? and miss(?:es)?|swinging strikes?|empty swings?)\b", query):
            return "whiffs"
        if re.search(r"\b(hard contact|hard-hit|hard hit)\b", query):
            return "hard_contact"
        if re.search(r"\b(in zone|inside the zone|zone only)\b", query):
            return "in_zone"
        return "all"

    def _parse_compare_periods(self, query: str) -> dict[str, Any]:
        years = [int(year) for year in re.findall(r"\b(20\d{2})\b", query)]
        if len(years) < 2:
            return {}

        return {
            "period_a_season": years[0],
            "period_b_season": years[1],
            **(
                {"period_b_to_date": True}
                if re.search(r"\b(so far|to date|ytd)\b", query)
                else {}
            ),
        }

    def _parse_compare_preset(self, query: str) -> str | None:
        explicit_years = [int(year) for year in re.findall(r"\b(20\d{2})\b", query)]
        if len(explicit_years) >= 2:
            if re.search(r"\b(same span|same stretch|same window)\b", query):
                return "previous_current_same_span"
            first_year, second_year = explicit_years[0], explicit_years[1]
            current_year = date.today().year
            if first_year == current_year - 1 and second_year == current_year:
                return "previous_current_season"

        if re.search(r"\b(prior|previous|last)\s+season\b", query) and re.search(
            r"\b(current|this)\s+season\b",
            query,
        ):
            if re.search(r"\b(same span|same stretch|same window|to date|ytd)\b", query):
                return "previous_current_same_span"
            return "previous_current_season"
        if re.search(r"\b(first half|1st half)\b", query) and re.search(
            r"\b(second half|2nd half)\b",
            query,
        ):
            return "season_first_second"
        if re.search(r"\b(previous|prior)\s+30\b", query) and re.search(r"\blast\s+30\b", query):
            return "last30_previous30"
        if re.search(r"\b(first month|1st month)\b", query) and re.search(
            r"\b(second month|2nd month)\b",
            query,
        ):
            return "month_month"
        if re.search(r"\b(previous|prior)\s+month\b", query) and re.search(
            r"\b(latest|current|this)\s+month\b",
            query,
        ):
            return "latest_month_previous_month"
        return None


class ModelIntentParser:
    """Combine local semantic routing with deterministic entity/number extraction."""

    def parse(self, query: str, context: QueryContext | None = None) -> SkillCall:
        rules = RuleBasedQueryIntentParser()
        baseline = rules.parse(query, context)
        if not baseline.args.get("pitcher_name") or baseline.skill != SEARCH_SKILL:
            return baseline
        text = _normalize(query)
        if baseline.args.get("focus") or re.search(r"\b(individual pitches|search|find)\b", text):
            return baseline
        try:
            intent = local_intent.interpret(query)
        except ValueError:
            baseline.warnings.append("Local model unavailable or returned an invalid result. Used built-in parsing.")
            return baseline

        def clarify(reason: str) -> SkillCall:
            return SkillCall(skill=SEARCH_SKILL, args={}, warnings=[reason], parser="ollama")

        if intent["view"] == "unsupported":
            return clarify("Ask about one cached pitcher's profile, pitch mix, movement, locations, rows, or changes between periods.")
        skill, defaults = local_intent.VIEWS[intent["view"]]
        args = {**defaults, **baseline.args}
        if skill == HEATMAP_SKILL:
            args["mode"] = rules._parse_heatmap_mode(text)
            if args["mode"] == "whiffs":
                args.pop("description", None)
        if skill == COMPARE_SKILL:
            years = rules._parse_compare_periods(text)
            preset = rules._parse_compare_preset(text)
            if years or preset:
                if years or preset not in {"season_first_second", "last30_previous30", "month_month", "latest_month_previous_month"}:
                    args.pop("season", None)
                args.update(years)
                if preset:
                    args["preset"] = preset
            else:
                return clarify("Which two seasons should Relay compare? Include the pitcher and both years.")
        if set(args) - set(SKILL_REGISTRY[skill]["args"]):
            return clarify("That view cannot apply all the requested filters. Try a pitch table or narrow the question.")
        return validate_skill_call({"skill": skill, "args": args, "parser": "ollama"})


def validate_skill_call(raw_call: dict[str, Any]) -> SkillCall:
    call = SkillCall.model_validate(raw_call)
    allowed_args = set(SKILL_REGISTRY[call.skill]["args"])
    cleaned_args = {
        key: value
        for key, value in call.args.items()
        if key in allowed_args and value is not None and value != ""
    }
    dropped_args = sorted(set(call.args) - allowed_args)
    warnings = list(call.warnings)

    if dropped_args:
        warnings.append(f"Ignored unsupported args for {call.skill}: {', '.join(dropped_args)}.")

    return SkillCall(
        skill=call.skill,
        args=cleaned_args,
        warnings=warnings,
        parser=call.parser,
    )


def get_skill_registry() -> dict[str, dict[str, Any]]:
    return SKILL_REGISTRY


def create_intent_parser() -> IntentParser:
    provider = os.getenv("RELAY_NL_PARSER", "rule_based").strip().lower()
    if provider in {"ollama", "model", "llm", "slm"}:
        return ModelIntentParser()
    return RuleBasedQueryIntentParser()


def parse_natural_language_query(query: str) -> dict[str, Any]:
    context = QueryContext(cached_pitchers=list_cached_pitchers())
    return create_intent_parser().parse(query, context).model_dump()
