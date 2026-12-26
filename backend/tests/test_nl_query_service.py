import sys
import unittest
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.services.nl_query_service import RuleBasedQueryIntentParser, validate_skill_call


PITCHERS = [
    {"pitcher": 694973, "player_name": "Skenes, Paul"},
    {"pitcher": 605400, "player_name": "Nola, Aaron"},
    {"pitcher": 694297, "player_name": "Skubal, Tarik"},
    {"pitcher": 592332, "player_name": "Gausman, Kevin"},
]


class NaturalLanguageQueryServiceTests(unittest.TestCase):
    def parser(self) -> RuleBasedQueryIntentParser:
        return RuleBasedQueryIntentParser(pitcher_provider=lambda: PITCHERS)

    def test_full_name_disambiguates_a_large_roster(self):
        names = ["Walker, Ryan", "Ryan, Joe", "Webb, Jacob", "Webb, Logan",
                 "Rod\u00f3n, Carlos", "Ginn, J.T.", "De los Santos, Yerry", "O'Brien, Riley",
                 "McCullers Jr., Lance", "Lynch IV, Daniel", "AJ Smith-Shawver"]
        parser = RuleBasedQueryIntentParser(lambda: [{"player_name": name} for name in names])
        for query, expected in [
            ("Ryan Walker", "Ryan Walker"), ("Walker, Ryan", "Ryan Walker"),
            ("Carlos Rodon", "Carlos Rod\u00f3n"), ("JT Ginn 2026", "J.T. Ginn"),
            ("Yerry De los Santos", "Yerry De los Santos"),
            ("De los Santos, Yerry", "Yerry De los Santos"),
            ("Lance McCullers Jr.", "Lance McCullers Jr."),
            ("McCullers 2025", "Lance McCullers Jr."),
            ("Lynch", "Daniel Lynch IV"),
            ("AJ Smith-Shawver", "AJ Smith-Shawver"),
            ("Show Riley O'Brien's profile", "Riley O'Brien"),
            ("Logan Webb\u2019s slider profile", "Logan Webb"),
        ]:
            with self.subTest(query=query):
                result = parser.parse(query)
                self.assertEqual(result.skill, "open_pitcher_profile")
                self.assertEqual(result.args["pitcher_name"], expected)
        for query in ["Webb", "Ryan Walker and Webb", "Jacob Webb and Logan Webb"]:
            self.assertNotIn("pitcher_name", parser.parse(query).args)
        self.assertEqual(parser.parse("Logan Webb slow curves").args["pitch_type"], "CS")

    def test_first_name_is_not_a_pitcher_match(self):
        pitchers = PITCHERS + [
            {"pitcher": 1, "player_name": "Weissert, Greg"},
            {"pitcher": 2, "player_name": "Kolek, Stephen"},
        ]
        parser = RuleBasedQueryIntentParser(lambda: pitchers)
        for query in ["Greg Maddux", "Stephen Strasburg", "Greg Maddux's pitch mix",
                      "Strasburg, Stephen 2025", "Greg", "Stephen", "Paul slider profile",
                      "Compare Greg Maddux and Skubal 2025", "Nola vs Stephen Strasburg 2025",
                      "Compare Greg Maddux 2025 vs Nola 2025", "Skubal 2024 vs Stephen Strasburg 2025"]:
            with self.subTest(query=query):
                result = parser.parse(query)
                self.assertNotIn("pitcher_name", result.args)
                self.assertNotIn("b_pitcher_id", result.args)
                self.assertTrue(result.warnings)
        self.assertEqual(parser.parse("Greg Weissert").args["pitcher_name"], "Greg Weissert")
        self.assertEqual(parser.parse("Kolek").args["pitcher_name"], "Stephen Kolek")

    def test_natural_profile_and_change_questions_respect_explicit_scope(self):
        parser = self.parser()
        for query, expected in [
            ("How does Gausman's splitter look?", {"pitcher_name": "Kevin Gausman", "pitch_type": "FS"}),
            ("How did Aaron Nola\u2019s slider look in 2024?",
             {"pitcher_name": "Aaron Nola", "pitch_type": "SL", "season": 2024}),
        ]:
            with self.subTest(query=query):
                result = parser.parse(query)
                self.assertEqual(result.skill, "open_pitcher_profile")
                self.assertEqual(result.args, expected)
                self.assertFalse(result.warnings)

        result = parser.parse("How did Skubal change?")
        self.assertEqual(result.skill, "compare_pitcher_periods")
        self.assertEqual(result.args, {"pitcher_name": "Tarik Skubal", "preset": "previous_current_same_span"})
        explicit = parser.parse("How did Paul Skenes change between 2023 and 2024?")
        self.assertEqual(explicit.skill, "compare_pitcher_periods")
        self.assertEqual(explicit.args["period_a_season"], 2023)
        self.assertEqual(explicit.args["period_b_season"], 2024)
        self.assertNotEqual(explicit.args.get("preset"), "previous_current_same_span")
        self.assertEqual(parser.parse("Skenes 2023 vs 2024").args, explicit.args)
        self.assertEqual(parser.parse("How did Skubal change in 2025?").args, {})
        self.assertEqual(parser.parse("How did Nola's change up look?").skill, "open_pitcher_profile")
        self.assertEqual(parser.parse("Where does Gausman locate his splitter?").args["focus"], "strike_zone")
        self.assertEqual(parser.parse("What does Nola throw most?").skill, "summarize_arsenal")

    def test_conflicting_names_do_not_resolve_to_the_only_pitcher_with_a_matching_surname(self):
        parser = RuleBasedQueryIntentParser(lambda: PITCHERS + [
            {"pitcher": 1, "player_name": "Ryan, Joe"},
            {"pitcher": 2, "player_name": "Cole, Gerrit"},
            {"pitcher": 3, "player_name": "Johnson, Pierce"},
        ])
        for query in ["Nolan Ryan", "ryan, nolan profile", "Randy Johnson vs Skubal 2025",
                      "Greg Cole 2025", "show Cole Hamels sliders", "Show Nolan Ryan's pitch mix"]:
            with self.subTest(query=query):
                result = parser.parse(query)
                self.assertNotIn("pitcher_name", result.args)
                self.assertTrue(result.warnings)
        self.assertEqual(parser.parse("Ryan sliders").args["pitcher_name"], "Joe Ryan")
        self.assertEqual(parser.parse("How did Cole change?").args["pitcher_name"], "Gerrit Cole")

    def test_unsupported_pitch_does_not_open_an_unfiltered_profile(self):
        result = self.parser().parse("Kevin Gausman gyroball profile")
        self.assertEqual(result.args, {})
        self.assertIn("gyroball", result.warnings[0])
        self.assertEqual(self.parser().parse("Skubal two strike counts").args["count_group"], "two_strikes")

    def test_whiff_rates_keep_non_whiffs_in_the_denominator(self):
        for query in ["Skubal whiff rate 2025", "Skubal whiff% in 2025", "Skubal 2025 whiffs per pitch"]:
            result = self.parser().parse(query)
            self.assertEqual(result.skill, "summarize_arsenal")
            self.assertNotIn("description", result.args)
        self.assertEqual(self.parser().parse("How did Skubal's pitch mix change?").skill, "compare_pitcher_periods")

    def test_pitchout_requests_explain_the_exclusion_instead_of_running_an_unfiltered_search(self):
        for query in ["Gausman pitchouts", "Skubal PO", "Nola pitch out", "Skenes pitch-out profile"]:
            with self.subTest(query=query):
                result = self.parser().parse(query)
                self.assertEqual(result.args, {})
                self.assertIn("excludes pitchouts", result.warnings[0])

    def test_pitch_out_of_zone_is_a_location_request(self):
        result = self.parser().parse("Show every Nola pitch out of the zone")
        self.assertEqual(result.args["location_filter"], "out_of_zone")
        self.assertEqual(result.warnings, [])

    def test_parses_pitcher_pitch_type_velocity_and_strikes(self):
        result = self.parser().parse("show Skenes fastballs over 99 mph with two strikes")

        self.assertEqual(result["skill"], "search_pitches")
        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Paul Skenes",
                "pitch_type_group": "fastball",
                "min_velocity": 99.0,
                "strikes": 2,
            },
        )
        self.assertEqual(result["warnings"], [])

    def test_parses_left_handed_hitters_phrase(self):
        result = self.parser().parse("Skenes fastballs over 97 to left handed hitters")

        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Paul Skenes",
                "pitch_type_group": "fastball",
                "min_velocity": 97.0,
                "batter_hand": "L",
            },
        )

    def test_parses_batter_hand_variants(self):
        cases = [
            ("Nola sinkers facing left-handed batters", "L"),
            ("Nola sinkers against LHH", "L"),
            ("Nola sinkers to right handed hitters", "R"),
            ("Nola sinkers vs RHH", "R"),
        ]

        for query, expected_hand in cases:
            with self.subTest(query=query):
                self.assertEqual(self.parser().parse(query)["args"]["batter_hand"], expected_hand)

    def test_parses_count_and_batter_hand(self):
        result = self.parser().parse("Nola cutters in a 3-2 count vs lefties")

        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Aaron Nola",
                "pitch_type": "FC",
                "balls": 3,
                "strikes": 2,
                "batter_hand": "L",
            },
        )

    def test_parses_velocity_range(self):
        result = self.parser().parse("Skubal sliders between 84 and 88 mph")

        self.assertEqual(result["args"]["pitcher_name"], "Tarik Skubal")
        self.assertEqual(result["args"]["pitch_type"], "SL")
        self.assertEqual(result["args"]["min_velocity"], 84.0)
        self.assertEqual(result["args"]["max_velocity"], 88.0)

    def test_parses_pitch_families_and_specific_fastballs(self):
        self.assertEqual(
            self.parser().parse("Bradish fastballs")["args"].get("pitch_type_group"),
            "fastball",
        )
        self.assertEqual(
            self.parser().parse("Bradish breaking balls")["args"].get("pitch_type_group"),
            "breaking",
        )
        self.assertEqual(
            self.parser().parse("Bradish offspeed")["args"].get("pitch_type_group"),
            "offspeed",
        )
        self.assertEqual(
            self.parser().parse("Bradish four seam fastballs")["args"].get("pitch_type"),
            "FF",
        )

    def test_parses_hyphen_velocity_range_base_state_and_location(self):
        result = self.parser().parse("Nola heaters 94-97 mph with runners on out of the zone")

        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Aaron Nola",
                "pitch_type": "FF",
                "min_velocity": 94.0,
                "max_velocity": 97.0,
                "base_state": "runners_on",
                "location_filter": "out_of_zone",
            },
        )

    def test_parses_count_groups(self):
        cases = [
            ("Skenes heaters ahead in the count", "ahead"),
            ("Skenes heaters behind in the count", "behind"),
            ("Skenes heaters even counts", "even"),
            ("Skenes heaters two-strike counts", "two_strikes"),
        ]

        for query, expected_group in cases:
            with self.subTest(query=query):
                self.assertEqual(self.parser().parse(query)["args"]["count_group"], expected_group)

    def test_parses_more_result_words(self):
        cases = [
            ("Skenes heaters swing and miss", {"description": "whiffs"}),
            ("Skenes heaters taken strikes", {"description": "called_strike"}),
            ("Skenes heaters put in play", {"description": "hit_into_play"}),
            ("Skenes heaters walks", {"events": "walk"}),
        ]

        for query, expected in cases:
            with self.subTest(query=query):
                self.assertEqual(self.parser().parse(query)["args"] | expected, self.parser().parse(query)["args"])

    def test_whiff_aliases_use_the_whole_group_in_rows_and_heatmaps(self):
        for phrase in ["whiff", "whiffs", "swing-and-miss", "swings and misses",
                       "swinging strike", "swinging strikes", "empty swings", "misses"]:
            with self.subTest(phrase=phrase):
                rows = self.parser().parse(f"Skubal slider {phrase} table")
                self.assertEqual(rows.args["description"], "whiffs")
                heatmap = self.parser().parse(f"Skubal slider {phrase} heatmap")
                self.assertEqual(heatmap.args["mode"], "whiffs")
                self.assertNotIn("description", heatmap.args)

    def test_reports_missing_unique_pitcher(self):
        result = self.parser().parse("show fastballs over 99")

        self.assertEqual(result["args"], {"pitch_type_group": "fastball", "min_velocity": 99.0})
        self.assertEqual(result["warnings"], ["No unique cached pitcher name was found."])

    def test_routes_heatmap_queries(self):
        result = self.parser().parse("Skenes hard contact heatmap for fastballs vs righties")

        self.assertEqual(result["skill"], "get_pitch_heatmap")
        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Paul Skenes",
                "pitch_type_group": "fastball",
                "batter_hand": "R",
                "focus": "heatmap",
                "mode": "hard_contact",
            },
        )

    def test_routes_comparison_queries_with_preset(self):
        result = self.parser().parse("compare Nola curveballs previous season vs current season same span")

        self.assertEqual(result["skill"], "compare_pitcher_periods")
        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Aaron Nola",
                "pitch_type": "CU,KC",
                "preset": "previous_current_same_span",
            },
        )

    def test_routes_explicit_year_so_far_comparison(self):
        current_year = __import__("datetime").date.today().year
        previous_year = current_year - 1
        result = self.parser().parse(
            f"Compare tarik skubal in {previous_year} to {current_year} so far"
        )

        self.assertEqual(result["skill"], "compare_pitcher_periods")
        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Tarik Skubal",
                "period_a_season": previous_year,
                "period_b_season": current_year,
                "period_b_to_date": True,
                "preset": "previous_current_season",
            },
        )
        self.assertEqual(result["warnings"], [])

    def test_routes_arsenal_queries(self):
        result = self.parser().parse("Skubal arsenal usage in 2025 vs lefties")

        self.assertEqual(result["skill"], "summarize_arsenal")
        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Tarik Skubal",
                "season": 2025,
                "batter_hand": "L",
                "focus": "arsenal",
            },
        )

    def test_parses_relative_season_words(self):
        this_season = self.parser().parse("Skenes fastballs this season")["args"]["season"]
        this_year = self.parser().parse("Skenes fastballs this year")["args"]["season"]
        last_season = self.parser().parse("Skenes fastballs last season")["args"]["season"]
        last_year = self.parser().parse("Skenes fastballs last year")["args"]["season"]

        self.assertEqual(this_year, this_season)
        self.assertEqual(last_season, this_season - 1)
        self.assertEqual(last_year, this_season - 1)

    def test_parses_this_year_heatmap_query(self):
        result = self.parser().parse("heatmap for Skenes curveballs this year")

        self.assertEqual(result["skill"], "get_pitch_heatmap")
        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Paul Skenes",
                "pitch_type": "CU,KC",
                "season": __import__("datetime").date.today().year,
                "focus": "heatmap",
                "mode": "all",
            },
        )

    def test_inclusive_calendar_filters_reach_all_explorer_views(self):
        for query, skill, start, end in [
            ("Skubal in August 2025", "search_pitches", "2025-08-01", "2025-08-31"),
            ("Skubal pitch mix in Feb. 2024", "summarize_arsenal", "2024-02-01", "2024-02-29"),
            ("Skubal movement 2025 in Sept", "summarize_movement", "2025-09-01", "2025-09-30"),
            ("Skubal heatmap on August 3rd, 2025", "get_pitch_heatmap", "2025-08-03", "2025-08-03"),
            ("Skubal table 2025-05-01", "search_pitches", "2025-05-01", "2025-05-01"),
            ("Skubal pitches from 2025-08-01 to 2025-08-31", "search_pitches", "2025-08-01", "2025-08-31"),
            ("Skubal pitches between August 1 and August 15, 2025", "search_pitches", "2025-08-01", "2025-08-15"),
            ("Skubal arsenal August 1-2 2025", "summarize_arsenal", "2025-08-01", "2025-08-02"),
            ("Skubal movement from Aug 20 through Sep 2 2025", "summarize_movement", "2025-08-20", "2025-09-02"),
        ]:
            with self.subTest(query=query):
                result = self.parser().parse(query)
                self.assertEqual(result.skill, skill)
                self.assertEqual(result.warnings, [])
                self.assertEqual(result.args["start_date"], start)
                self.assertEqual(result.args["end_date"], end)
                self.assertEqual(result.args["season"], int(start[:4]))
                self.assertNotIn("balls", result.args)
                self.assertNotIn("strikes", result.args)
                self.assertNotIn("min_velocity", result.args)

    def test_cross_year_range_is_not_a_season_comparison(self):
        result = self.parser().parse("Nola whiffs in a 3-2 count between 2024-09-12 and 2025-04-01")
        self.assertEqual(result.skill, "search_pitches")
        self.assertEqual(result.args, {
            "pitcher_name": "Aaron Nola", "description": "whiffs", "balls": 3, "strikes": 2,
            "start_date": "2024-09-12", "end_date": "2025-04-01",
        })

    def test_may_is_also_a_pitcher_name(self):
        parser = RuleBasedQueryIntentParser(lambda: PITCHERS + [{"player_name": "May, Dustin"}])
        for query in ["Dustin May 2025", "May, Dustin profile 2025", "May slider profile", "Show May profile",
                      "How does May's slider look?"]:
            with self.subTest(query=query):
                result = parser.parse(query)
                self.assertEqual(result.args["pitcher_name"], "Dustin May")
                self.assertNotIn("start_date", result.args)
        self.assertEqual(parser.parse("Skubal pitches in May 2025").args["pitcher_name"], "Tarik Skubal")
        result = parser.parse("Dustin May pitches in May 2025")
        self.assertEqual(result.args["pitcher_name"], "Dustin May")
        self.assertEqual(result.args["start_date"], "2025-05-01")

    def test_ambiguous_invalid_and_unsupported_dates_never_run_unscoped(self):
        for scope in ["in August", "August 17", "on 2025-02-29", "August 32 2025",
                      "from 2025-08-31 through 2025-08-01", "between 2025-08-01 and yesterday",
                      "in July and September 2025", "in August 2024 and 2025", "after August 2025",
                      "in early August 2025", "last month", "over the last 14 days", "yesterday",
                      "the first half of 2025", "since 2024", "on 08/10/2025", "on 2025-08",
                      "the last two months", "from 2025-08-01 onward", "last Monday", "on 3/14",
                      "from 2025-08-01 to", "from 2025-08-01 to now", "first half last season vs this season"]:
            with self.subTest(scope=scope):
                result = self.parser().parse(f"Skubal whiffs {scope}")
                self.assertEqual(result.args, {})
                self.assertRegex(result.warnings[0].lower(), "date|year|month")

    def test_validation_cannot_broaden_a_dated_request(self):
        for skill in ["open_pitcher_profile", "compare_pitcher_periods"]:
            result = validate_skill_call({
                "skill": skill,
                "args": {"pitcher_name": "Kevin Gausman", "season": 2025, "start_date": "2025-08-01"},
            })
            self.assertEqual(result.args, {})
            self.assertIn("date", result.warnings[0])

    def test_profiles_and_comparisons_cannot_drop_dates(self):
        for query in [
            "Nola profile August 2025", "How does Gausman's splitter look in August 2025?",
            "Skubal overview on 2025-06-01", "Compare Skubal August 2024 vs August 2025",
            "Compare Nola from 2024-09-01 to 2025-06-01", "Nola vs Skubal in August 2025",
            "Compare Nola and Skubal between 2025-04-01 and 2025-05-01",
            "How did Skubal change in August 2025?", "Compare Skubal first half vs second half in July 2025",
        ]:
            with self.subTest(query=query):
                result = self.parser().parse(query)
                self.assertEqual(result.args, {})
                self.assertRegex(result.warnings[0].lower(), "date|year|month")

    def test_supported_calendar_presets_still_work(self):
        for scope, preset in [("first half vs second half", "season_first_second"),
                              ("first month vs second month", "month_month"),
                              ("latest month vs previous month", "latest_month_previous_month"),
                              ("last 30 days vs previous 30 days", "last30_previous30")]:
            with self.subTest(scope=scope):
                result = self.parser().parse(f"Compare Nola {scope} 2025")
                self.assertEqual(result.args, {"pitcher_name": "Aaron Nola", "preset": preset, "season": 2025})

    def test_generic_curveball_includes_knuckle_curves(self):
        result = self.parser().parse("Dylan Cease curveballs")

        self.assertEqual(result["args"].get("pitch_type"), "CU,KC")

    def test_specific_knuckle_curve_stays_specific(self):
        result = self.parser().parse("Dylan Cease knuckle curves")

        self.assertEqual(result["args"].get("pitch_type"), "KC")

    def test_knuckleball_query_is_not_treated_as_knuckle_curve(self):
        result = self.parser().parse("George Kirby knuckleballs")

        self.assertEqual(result["args"].get("pitch_type"), "KN")

    def test_split_finger_aliases_match_splitters(self):
        result = self.parser().parse("Kevin Gausman split finger fastballs")

        self.assertEqual(result["args"].get("pitch_type"), "FS")

    def test_routes_movement_queries(self):
        result = self.parser().parse("show Nola sinker movement profile")

        self.assertEqual(result["skill"], "summarize_movement")
        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Aaron Nola",
                "pitch_type": "SI",
                "focus": "movement",
            },
        )

    def test_explicit_pitching_club_scope_returns_no_args(self):
        cases = [
            "Show Kevin Gausman pitch movement for Toronto in 2026",
            "Show Gausman movement for Toronto only",
            "Gausman movement for the Toronto Blue Jays in 2026",
            "Show Gausman sliders with TOR",
            "Show Gausman's profile with the Blue Jays",
            "Show Gausman's arsenal on the Blue Jays in 2026",
            "Compare Gausman for Baltimore in 2017 vs 2018",
            "Compare Gausman for Toronto and Skubal for Detroit in 2026",
        ]
        for query in cases:
            with self.subTest(query=query):
                result = self.parser().parse(query)

                self.assertEqual(result.args, {})
                self.assertIn("Ask recognized a pitching club", " ".join(result.warnings))

    def test_does_not_infer_pitching_club_from_other_mentions(self):
        for opponent in ["against the Blue Jays", "vs Toronto", "versus the Yankees"]:
            result = self.parser().parse(f"Gausman pitch movement {opponent} in 2026")
            self.assertEqual(result.args, {})
            self.assertIn("opposing club", result.warnings[0])
        suffixes = [
            "",
            "in Toronto",
            "for New York",
            "for Toronto fans",
            "for Torontonians",
            "for the made-up club",
        ]
        for suffix in suffixes:
            with self.subTest(suffix=suffix):
                result = self.parser().parse(f"Gausman pitch movement {suffix} in 2026")

                self.assertEqual(result.skill, "summarize_movement")
                self.assertEqual(result.args, {
                    "pitcher_name": "Kevin Gausman", "season": 2026, "focus": "movement",
                })
                self.assertEqual(result.warnings, [])

    def test_keeps_kc_pitch_code_instead_of_guessing_a_club(self):
        result = self.parser().parse("Gausman movement for KC in 2026")

        self.assertEqual(result.args.get("pitch_type"), "KC")
        self.assertEqual(result.warnings, [])

    def test_routes_profile_queries(self):
        result = self.parser().parse("show Skubal 2024 slider profile")

        self.assertEqual(result["skill"], "open_pitcher_profile")
        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Tarik Skubal",
                "pitch_type": "SL",
                "season": 2024,
            },
        )

    def test_routes_pitcher_only_queries_to_profile(self):
        result = self.parser().parse("Skubal")

        self.assertEqual(result["skill"], "open_pitcher_profile")
        self.assertEqual(result["args"], {"pitcher_name": "Tarik Skubal"})

    def test_routes_pitcher_overview_queries_to_profile(self):
        result = self.parser().parse("give me a general overview for Nola in 2024")

        self.assertEqual(result["skill"], "open_pitcher_profile")
        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Aaron Nola",
                "season": 2024,
            },
        )

    def test_keeps_pitch_location_queries_in_explorer(self):
        result = self.parser().parse("show Skubal pitch locations")

        self.assertEqual(result["skill"], "search_pitches")
        self.assertEqual(
            result["args"],
            {
                "pitcher_name": "Tarik Skubal",
                "focus": "strike_zone",
            },
        )

    def test_where_questions_select_sampled_locations_and_keep_filters(self):
        result = self.parser().parse("Where did Skenes locate his four-seam fastball against right-handed batters in 2025?")
        self.assertEqual(result["skill"], "search_pitches")
        self.assertEqual(result["args"], {"pitcher_name": "Paul Skenes", "pitch_type": "FF", "batter_hand": "R",
                                          "season": 2025, "focus": "strike_zone"})
        result = self.parser().parse("Where does Skubal pitch?")
        self.assertEqual(result["args"], {"pitcher_name": "Tarik Skubal", "focus": "strike_zone"})
        explicit = self.parser().parse("Where did Skenes locate his fastball? Show a heatmap")
        self.assertEqual(explicit["skill"], "get_pitch_heatmap")
        self.assertEqual(explicit["args"]["focus"], "heatmap")

    def test_two_pitcher_comparisons_preserve_chart_focus(self):
        result = self.parser().parse("Compare Nola and Skubal 2025 location share delta")
        self.assertEqual(result["skill"], "compare_pitcher_periods")
        self.assertEqual(result["args"]["b_pitcher_id"], 694297)
        self.assertEqual(result["args"]["focus"], "location_delta")
        result = self.parser().parse("Compare Nola and Skubal 2025 pitch locations")
        self.assertEqual(result["args"]["focus"], "heatmap")

    def test_parses_result_focus_for_search_views(self):
        table_result = self.parser().parse("show Skenes fastballs over 99 as a table")
        strike_zone_result = self.parser().parse("show Skenes pitch locations")
        arsenal_result = self.parser().parse("show Skubal pitch mix")

        self.assertEqual(table_result["args"]["focus"], "table")
        self.assertEqual(strike_zone_result["args"]["focus"], "strike_zone")
        self.assertEqual(arsenal_result["args"]["focus"], "arsenal")

    def test_parses_result_focus_for_compare_views(self):
        movement_result = self.parser().parse("compare Nola previous season vs current season movement")
        table_result = self.parser().parse("compare Nola previous season vs current season diff table")
        heatmap_result = self.parser().parse("compare Nola previous season vs current season delta heatmap")

        self.assertEqual(movement_result["args"]["focus"], "movement_diff")
        self.assertEqual(table_result["args"]["focus"], "comparison_table")
        self.assertEqual(heatmap_result["args"]["focus"], "location_delta")

    def test_validation_drops_unsupported_args(self):
        result = validate_skill_call(
            {
                "skill": "search_pitches",
                "args": {
                    "pitcher_name": "Paul Skenes",
                    "raw_sql": "select * from statcast_pitches",
                },
                "warnings": [],
                "parser": "model",
            }
        )

        self.assertEqual(result.skill, "search_pitches")
        self.assertEqual(result.args, {"pitcher_name": "Paul Skenes"})
        self.assertEqual(
            result.warnings,
            ["Ignored unsupported args for search_pitches: raw_sql."],
        )


if __name__ == "__main__":
    unittest.main()
