import re
import unicodedata
from calendar import month_name, monthrange
from datetime import date
from typing import Any, Literal, Protocol

from pydantic import BaseModel, Field

from app.services import cloudflare_intent, local_intent
from app.services.intent_contract import VIEWS
from app.services.pitch_query_service import list_cached_pitchers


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
WITHIN_SEASON_PRESETS = {"season_first_second", "last30_previous30", "month_month", "latest_month_previous_month"}
WHIFF_QUERY = re.compile(r"\b(?:whiffs?|misses|swings?[ -]and[ -]miss(?:es)?|swinging strikes?|empty swings?)\b")
WHIFF_RATE_QUERY = re.compile(r"\bwhiffs?(?:[ -](?:rates?|percentage|pct|per pitch)\b|\s*%|\s*/\s*pitch\b)")
CHANGE_QUESTION = re.compile(r"\bhow (?:did|has) .+? chang(?:e|ed)\b(?! ups?\b)")
LOOK_QUESTION = re.compile(r"\bhow (?:does|do|did|has|have) .+? look(?:ed)?\b")
MONTHS = {
    alias: number
    for number in range(1, 13)
    for alias in (month_name[number].lower(), month_name[number][:3].lower())
}
MONTHS["sept"] = 9
RANGE_SEPARATOR = r"(?:to|through|thru|\.\.|[-\u2013\u2014])"
CALENDAR_DATE = re.compile(
    r"\b(?P<iso>20\d{2}-\d{2}-\d{2})\b"
    rf"|\b(?P<month>{'|'.join(MONTHS)})\b\.?"
    r"(?:\s+(?P<day>\d{1,2})(?:st|nd|rd|th)?\b"
    rf"(?:\s*(?P<join>{RANGE_SEPARATOR}|and)\s*(?P<last_day>\d{{1,2}})(?:st|nd|rd|th)?\b)?)?"
    r"(?:,?\s+(?P<year>20\d{2})\b)?"
)
UNSUPPORTED_DATE = re.compile(
    r"\b(?:today|tomorrow|yesterday|tonight|last night|opening day|all[ -]star break|"
    r"(?:mon|tues|wednes|thurs|fri|satur|sun)days?|"
    r"(?:last|next|this|past|previous|prior|current|latest|first|second)[ -](?:\w+[ -])?"
    r"(?:days?|weeks?|weekends?|months|seasons|years|starts?|games?|outings?|appearances?)|"
    r"(?:before|after|since|until|through|prior to|early|mid|late)[ -](?:the )?20\d{2}|"
    r"20\d{2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|"
    r"(?:0[1-9]|1[0-2]|[4-9])/\d{1,2}|\d{1,2}/(?:\d{2}|[3-9]))\b"
)
SPLIT_SCOPE = re.compile(
    r"\b(?:(?:first|1st|second|2nd|last|past|prior|previous|this|latest|current)[ -](?:half|month)"
    r"|(?:last|previous|prior) 30)\b"
)
DATE_PREFIX = re.compile(
    r"\b(?:after|before|since|until|through|prior to|early|mid|late|last|next|this|"
    r"(?<![-/])\d{1,2}(?:st|nd|rd|th)?(?: of)?)[ -]?$"
)
DATE_SUFFIX = re.compile(r"(?:through|thru|until|onwards?|(?:and|or) (?:earlier|later)|[-/]\s*\d)")
DATE_WARNING = (
    "Use a month with a year (August 2025), a valid date (2025-08-01), "
    "or one inclusive date range in order (2025-08-01 to 2025-08-31)."
)
DATE_VIEW_WARNING = (
    "Profiles and comparisons cannot apply custom dates in Ask Relay. "
    "Choose a whole season for a profile, two seasons for a comparison, or a pitch table for these dates."
)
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
    "start_date": "Inclusive first game date (YYYY-MM-DD).",
    "end_date": "Inclusive last game date (YYYY-MM-DD).",
    "balls": "Exact ball count, 0-3.",
    "strikes": "Exact strike count, 0-2.",
    "count_group": "Count bucket: ahead, behind, even, two_strikes, full_count.",
    "min_velocity": "Minimum release velocity in mph.",
    "max_velocity": "Maximum release velocity in mph.",
    "batter_hand": "Batter handedness: L or R.",
    "description": "Statcast pitch result code or whiffs (including blocked swinging strikes and missed bunts).",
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


# A standalone surname is shorthand only at a query boundary. An unrecognized
# neighboring word may be another part of a name ("Nolan Ryan", "Cole Hamels").
NAME_CONTEXT = set("""
    show open view load see find search give get me every all list pull up please
    what where when which who how why is was has have did does do are were will can
    the a an this current last previous prior latest first second half month year season
    about on by from for over in during against at to vs versus and between with facing as
    pitcher player profile profiel overview summary metrics stats data snapshot bio
    pitch pitches pitched pitching throws throw threw throwing locate locates located put
    arsenal mix usage repertoire offerings prefer favor lean rely change changed look
    trends trend game games table rows log heatmap heat map locations location movement
    shape break velocity velo speed spin ivb horizontal vertical arm angle whiff whiffs
    strikes strike balls ball walks strikeouts hits called swinging hard contact zone
    compare comparison difference delta chart lefties righties left right lefty righty lhh rhh
    zero one two three full count counts ahead behind even runners bases empty loaded
    above below under inside outside out only batters hitters tell fa
""".split())
NAME_CONTEXT.update(word for alias in (*PITCH_TYPE_ALIASES, *PITCH_TYPE_GROUP_ALIASES)
                    for word in _name_key(alias).split())
NAME_CONTEXT.update(code.lower() for codes in PITCH_TYPE_ALIASES.values() for code in codes.split(","))


def _unique_pitcher_match(query: str, pitchers: list[dict[str, Any]]) -> str | None:
    # Strip possessives before folding punctuation inside names such as O'Brien.
    key = _name_key(re.sub(r"['\u2019]s\b", "", query, flags=re.IGNORECASE))
    if not key:
        return None

    words = set(key.split())
    phrase = f" {key} "
    full_matches: list[str] = []
    surname_matches: list[tuple[str, str]] = []
    for pitcher in pitchers:
        raw = str(pitcher.get("player_name") or "")
        display = display_player_name(raw)
        full = _name_key(display)
        tokens = full.split()
        if not tokens:
            continue
        suffix = len(tokens) > 1 and tokens[-1] in {"jr", "sr", "ii", "iii", "iv"}
        if (f" {full} " in phrase or ("," in raw and f" {_name_key(raw)} " in phrase)
                or (suffix and f" {' '.join(tokens[:-1])} " in phrase)):
            full_matches.append(display)
        # A unique given name or prefix is not evidence for a different surname.
        surname = tokens[-2] if suffix else tokens[-1]
        if len(surname) > 2 and surname in words:
            surname_matches.append((surname, display))

    if not full_matches:
        if len(surname_matches) != 1:
            return None
        surname, display = surname_matches[0]
        before, _, after = phrase.partition(f" {surname} ")
        neighbors = before.split()[-1:] + after.split()[:1]
        if any(token.isalpha() and token not in NAME_CONTEXT for token in neighbors):
            return None
        return display
    # "Ryan Walker" includes two surnames in a large roster. Reject only
    # additional surnames outside a unique full name, e.g. "Ryan Walker and Skubal".
    if len(full_matches) != 1:
        return None
    winner_words = _name_key(full_matches[0]).split()
    if any(surname not in winner_words for surname, _ in surname_matches):
        return None
    return full_matches[0]


def _is_pitcher_month(match: re.Match[str], pitchers: list[dict[str, Any]]) -> bool:
    # A month may also be a surname, as in "Dustin May pitches in May 2025".
    month = match["month"]
    if not month:
        return False
    before = _name_key(match.string[:match.start()])
    after = _name_key(match.string[match.end("month"):])
    for pitcher in pitchers:
        raw = str(pitcher.get("player_name") or "")
        if month not in raw.lower():
            continue
        given, _, surname = _name_key(display_player_name(raw)).rpartition(" ")
        if surname == month and (
            f" {before}".endswith(f" {given}") or f"{after} ".startswith(f"{given} ")
            or re.match(r"['\u2019]s\b", match.string[match.end("month"):])
            or (not match["day"] and not match["year"] and before in {"", "show", "show me", "open", "how did"})
        ):
            return True
    return False


def _calendar_bound(match: re.Match[str], year: int | None, *, end: bool) -> date:
    if match["iso"]:
        return date.fromisoformat(match["iso"])
    if match["year"]:
        year = int(match["year"])
    if not year:
        raise ValueError("Missing year")
    month = MONTHS[match["month"]]
    day = (match["last_day"] if end else None) or match["day"]
    if not day:
        day = monthrange(year, month)[1] if end else 1
    return date(year, month, int(day))


class RuleBasedQueryIntentParser:
    """Translate limited baseball phrases into Relay skill arguments.

    This parser intentionally emits a small, allow-listed argument set instead
    of SQL or query fragments. Model-assisted routing uses the same contract.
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
        for term in re.findall(r"\b[a-z]+balls?\b", normalized_query):
            if term not in PITCH_TYPE_ALIASES and term not in PITCH_TYPE_GROUP_ALIASES and term != "baseball":
                return SkillCall(skill=SEARCH_SKILL, warnings=[
                    f"Relay doesn't recognize '{term}' as a pitch type. Try the pitcher's arsenal."
                ])
        opponent = re.sub(r"\b(?:vs\.?|versus|against|facing) ", "for ", normalized_query)
        if not PITCHING_CLUB_SCOPE.search(normalized_query) and PITCHING_CLUB_SCOPE.search(opponent):
            return SkillCall(skill=SEARCH_SKILL, warnings=[
                "Ask Relay cannot filter by opposing club. Try a season or date range instead."
            ])
        if PITCHING_CLUB_SCOPE.search(normalized_query):
            return SkillCall(skill=SEARCH_SKILL, warnings=[
                "Ask recognized a pitching club in your question, but cannot filter by club yet. "
                "In Teams, choose the club and season, then click Explore beside the pitcher."
            ])

        cached_pitchers = context.cached_pitchers if context else self.pitcher_provider()
        try:
            normalized_query, dates = self._extract_dates(normalized_query, cached_pitchers)
        except ValueError:
            if re.search(r"\b(?:compare|comparison|profile|profiel|overview)\b", normalized_query):
                return SkillCall(skill=SEARCH_SKILL, warnings=[DATE_VIEW_WARNING])
            return SkillCall(skill=SEARCH_SKILL, warnings=[DATE_WARNING])

        skill = self._parse_skill(normalized_query)
        if dates and skill in {PROFILE_SKILL, COMPARE_SKILL}:
            return SkillCall(skill=SEARCH_SKILL, warnings=[DATE_VIEW_WARNING])
        # Resolve both names independently; never let a model supply a player ID.
        parts = re.split(r"\b(?:vs\.?|versus|and)\s+", normalized_query)
        if len(parts) == 2 and re.search(r"\b(compare|vs|versus)\b", normalized_query):
            first, second = (_unique_pitcher_match(side, cached_pitchers) for side in parts)
            if first and second and first != second:
                if dates or SPLIT_SCOPE.search(normalized_query):
                    return SkillCall(skill=SEARCH_SKILL, warnings=[DATE_VIEW_WARNING])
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
            # Do not fall back to one player when the other name wasn't resolved.
            if not first or not second:
                unresolved = parts[1] if first else parts[0]
                if not self._is_period_or_opponent(normalized_query, unresolved):
                    return SkillCall(skill=SEARCH_SKILL, warnings=["Include two unique cached pitcher names and one shared season."])
        pitcher_name = _unique_pitcher_match(normalized_query, cached_pitchers)
        if pitcher_name:
            args["pitcher_name"] = pitcher_name
        else:
            warnings.append("No unique cached pitcher name was found.")

        common_filters = {**self._parse_common_filters(normalized_query), **dates}
        args.update(common_filters)
        if skill == SEARCH_SKILL and pitcher_name and self._should_open_profile(normalized_query, common_filters, pitcher_name):
            if dates:
                return SkillCall(skill=SEARCH_SKILL, warnings=[DATE_VIEW_WARNING])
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
            if not preset and "season" not in args and CHANGE_QUESTION.search(normalized_query):
                preset = "previous_current_same_span"
            if preset:
                args["preset"] = preset
            elif pitcher_name and not ("period_a_season" in args and "period_b_season" in args):
                return SkillCall(skill=SEARCH_SKILL, args={}, parser="rule_based",
                                 warnings=["Choose two seasons or a within-season split, for example 2025 first half vs second half."])
            if preset not in WITHIN_SEASON_PRESETS:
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

    def _is_period_or_opponent(self, query: str, unresolved: str) -> bool:
        if self._parse_batter_hand(query):
            return True
        if self._parse_compare_periods(query):
            # "Nola 2024 vs 2025" names one pitcher. "Nola 2024 vs Unknown
            # Player 2025" must not turn into the same single-pitcher comparison.
            return bool(re.match(r"(?:(?:compare|between|in|the|season|during) )*20\d{2}\b", unresolved))
        return bool(self._parse_compare_preset(query))

    def _extract_dates(self, query: str, pitchers: list[dict[str, Any]]) -> tuple[str, dict[str, Any]]:
        # Remove calendar spans before years, counts, velocity and player names
        # are interpreted. In particular, "August 1-2" is not a pitch count.
        dates = [m for m in CALENDAR_DATE.finditer(query) if not _is_pitcher_month(m, pitchers)]
        if not dates:
            scope = query
            if SPLIT_SCOPE.search(query):
                preset = self._parse_compare_preset(query)
                if preset not in WITHIN_SEASON_PRESETS or len(set(re.findall(r"\b20\d{2}\b", query))) > 1:
                    raise ValueError("Unsupported split")
                if preset == "last30_previous30":
                    scope = re.sub(r"\b(?:last|previous|prior) 30 days?\b", "", query)
            if UNSUPPORTED_DATE.search(scope):
                raise ValueError("Unsupported date scope")
            return query, {}

        first, last = dates[0], dates[-1]
        before, after = query[:first.start()].rstrip(), query[last.end():].lstrip()
        between = re.search(r"\bbetween$", before)
        separator = query[first.end():last.start()].strip()
        if len(dates) > 2 or (len(dates) == 2 and (first["last_day"] or last["last_day"])):
            raise ValueError("Expected one continuous date range")
        connector = separator if len(dates) == 2 else first["join"]
        if connector and not (re.fullmatch(RANGE_SEPARATOR, connector) or (between and connector == "and")):
            raise ValueError("Disjoint dates")
        if not connector and (between or len(dates) == 2):
            raise ValueError("Incomplete or disjoint range")
        if DATE_PREFIX.search(before) or DATE_SUFFIX.match(after) or (
            re.match(r"to\b", after) and not self._parse_batter_hand(after)
        ):
            raise ValueError("Unsupported date qualifier")

        remaining = f"{before} {after}".strip()
        if UNSUPPORTED_DATE.search(remaining) or SPLIT_SCOPE.search(remaining):
            raise ValueError("Multiple date scopes")
        season = self._parse_season(remaining)
        if season and len(set(re.findall(r"\b20\d{2}\b", query))) > 1:
            raise ValueError("Ambiguous years")
        year = self._parse_season(query)
        start = _calendar_bound(first, year, end=False)
        end = _calendar_bound(last, year, end=True)
        if start > end or (season and season != start.year):
            raise ValueError("Invalid date bounds")
        filters: dict[str, Any] = {"start_date": start.isoformat(), "end_date": end.isoformat()}
        if start.year == end.year:
            filters["season"] = start.year
        return remaining, filters

    def _parse_skill(self, query: str) -> str:
        if (re.search(r"\b(compare|comparison)\b", query) or CHANGE_QUESTION.search(query)
                or self._parse_compare_preset(query) or len(set(re.findall(r"\b20\d{2}\b", query))) == 2):
            return COMPARE_SKILL
        if WHIFF_RATE_QUERY.search(query):
            return ARSENAL_SKILL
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
        if LOOK_QUESTION.search(query):
            return True

        filter_keys = set(filters) - {"season"}
        if filter_keys:
            return False

        filler_pattern = r"\b(show|open|pull up|load|see|view|me|the|a|an|for|please|profile|pitcher|player|season|year|this|current|last|previous|prior)\b"
        remaining = re.sub(filler_pattern, " ", query)
        remaining = re.sub(r"\b20\d{2}\b", " ", remaining)
        remaining = re.sub(r"\s+", " ", remaining).strip()
        return _name_key(display_player_name(remaining)) == _name_key(pitcher_name) or (bool(remaining) and len(remaining.split()) <= 3)

    def _parse_focus(self, query: str, skill: str) -> str | None:
        """Parse the preferred UI surface without changing the data query.

        This is deliberately a display hint, not executable behavior.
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
        if WHIFF_QUERY.search(query) and not WHIFF_RATE_QUERY.search(query):
            return {"description": "whiffs"}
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
        if WHIFF_QUERY.search(query):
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
    """Classify an unresolved view without delegating any filters to a model."""

    def __init__(self, cloud_visitor: str | None = None) -> None:
        self.cloud_visitor = cloud_visitor
        self.provider = "cloudflare" if cloud_visitor is not None else "ollama"

    def parse(self, query: str, context: QueryContext | None = None) -> SkillCall:
        rules = RuleBasedQueryIntentParser()
        baseline = rules.parse(query, context)
        if not baseline.args.get("pitcher_name") or baseline.skill != SEARCH_SKILL:
            return baseline
        text = _normalize(query)
        if baseline.warnings or baseline.args.get("focus") or re.search(r"\b(individual pitches|search|find)\b", text):
            return baseline
        # A bare set of filters is already an actionable search. Keep it local.
        if self.cloud_visitor is not None and not re.search(
            r"\b(what|how|where|when|which|why|who|tell|give|describe|explain|break down|rundown)\b", text
        ):
            return baseline
        try:
            if self.cloud_visitor is not None:
                intent = cloudflare_intent.classifier.interpret(query, self.cloud_visitor)
            else:
                intent = local_intent.interpret(query)
        except ValueError:
            baseline.warnings.append(
                "Hosted AI unavailable for this question. Used built-in parsing."
                if self.cloud_visitor is not None else
                "Local model unavailable or returned an invalid result. Used built-in parsing."
            )
            return baseline

        def clarify(reason: str) -> SkillCall:
            return SkillCall(skill=SEARCH_SKILL, args={}, warnings=[reason], parser=self.provider)

        if intent["view"] == "unsupported":
            return clarify("Ask about one cached pitcher's profile, pitch mix, movement, locations, rows, or changes between periods.")
        skill, defaults = VIEWS[intent["view"]]
        args = {**defaults, **baseline.args}
        if skill in {PROFILE_SKILL, COMPARE_SKILL} and "start_date" in args:
            return clarify(DATE_VIEW_WARNING)
        if skill == HEATMAP_SKILL:
            args["mode"] = rules._parse_heatmap_mode(text)
            if args["mode"] == "whiffs":
                args.pop("description", None)
        if skill == COMPARE_SKILL:
            years = rules._parse_compare_periods(text)
            preset = rules._parse_compare_preset(text)
            if years or preset:
                if years or preset not in WITHIN_SEASON_PRESETS:
                    args.pop("season", None)
                args.update(years)
                if preset:
                    args["preset"] = preset
            else:
                return clarify("Which two seasons should Relay compare? Include the pitcher and both years.")
        if set(args) - set(SKILL_REGISTRY[skill]["args"]):
            return clarify("That view cannot apply all the requested filters. Try a pitch table or narrow the question.")
        return validate_skill_call({"skill": skill, "args": args, "parser": self.provider})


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

    if {"start_date", "end_date"}.intersection(dropped_args):
        return SkillCall(skill=SEARCH_SKILL, warnings=[DATE_VIEW_WARNING], parser=call.parser)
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


def create_intent_parser(*, cloud_visitor: str | None = None) -> IntentParser:
    provider = cloudflare_intent.parser_provider()
    if cloud_visitor is not None and cloudflare_intent.configured():
        return ModelIntentParser(cloud_visitor)
    if provider in {"ollama", "model", "llm", "slm"}:
        return ModelIntentParser()
    return RuleBasedQueryIntentParser()


def parse_natural_language_query(query: str, *, cloud_visitor: str | None = None) -> dict[str, Any]:
    context = QueryContext(cached_pitchers=list_cached_pitchers())
    return create_intent_parser(cloud_visitor=cloud_visitor).parse(query, context).model_dump()
