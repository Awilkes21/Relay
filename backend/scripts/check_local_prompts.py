"""Exercise a running Relay /query endpoint, including real local inference."""

import argparse
import json
from http.client import HTTPConnection, HTTPException


def research_cases():
    templates = [
        ("{p} 2025", "open_pitcher_profile", {"season": 2025}),
        ("Show me {p}'s slider profile", "open_pitcher_profile", {"pitch_type": "SL"}),
        ("What did {p} lean on in 2025?", "summarize_arsenal", {"season": 2025}),
        ("{p} repertoire vs lefties", "summarize_arsenal", {"batter_hand": "L"}),
        ("Where do {p}'s sliders cluster?", "get_pitch_heatmap", {"pitch_type": "SL", "mode": "all"}),
        ("{p} whiff heatmap against righties", "get_pitch_heatmap", {"batter_hand": "R", "mode": "whiffs"}),
        ("How much does {p}'s slider break?", "summarize_movement", {"pitch_type": "SL"}),
        ("{p} four seam movement in 2024", "summarize_movement", {"pitch_type": "FF", "season": 2024}),
        ("List individual pitches from {p} over 95 mph", "search_pitches", {"min_velocity": 95}),
        ("{p} pitch table in a 3-2 count", "search_pitches", {"balls": 3, "strikes": 2}),
        ("How did {p} change between 2024 and 2025?", "compare_pitcher_periods",
         {"period_a_season": 2024, "period_b_season": 2025}),
        ("Compare {p} first half vs second half 2025", "compare_pitcher_periods",
         {"preset": "season_first_second", "season": 2025}),
    ]
    for pitcher in ["Kevin Gausman", "Dylan Cease", "Paul Skenes", "Tarik Skubal", "Logan Webb"]:
        for template, skill, filters in templates:
            yield template.format(p=pitcher), skill, {"pitcher_name": pitcher, **filters}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--suite", action="store_true", help="Evaluate 60 demo questions plus safety cases")
    parser.add_argument("--rules", action="store_true", help="Require built-in parser instead of Ollama")
    parser.add_argument("--pitcher", default="Kevin Gausman", help="One full name in the local cache")
    options = parser.parse_args()
    name = options.pitcher
    cases = [
        (f"{name} splitter profiel", "open_pitcher_profile", {"pitch_type": "FS"}),
        (f"What did {name} lean on in 2025?", "summarize_arsenal", {"season": 2025}),
        (f"Where do {name}'s sliders cluster against lefties?", "get_pitch_heatmap",
         {"batter_hand": "L", "pitch_type": "SL"}),
        (f"How much does {name}'s slider break?", "summarize_movement", {"pitch_type": "SL"}),
        (f"List individual pitches from {name} over 95 mph", "search_pitches", {"min_velocity": 95}),
        (f"How did {name} change between 2024 and 2025?", "compare_pitcher_periods",
         {"period_a_season": 2024, "period_b_season": 2025}),
        (f"Predict how many games {name} will win next season", None, {}),
    ]
    cases = [(q, s, {"pitcher_name": name, **args}) for q, s, args in cases]
    if options.suite:
        cases = list(research_cases()) + [
            ("Predict next season for Skubal", None, {}),
            ("Skenes ERA in 2025", None, {}),
            ("Gausman 2022 vs 2023 vs 2024", None, {}),
            ("Unknown Person profile", None, {}),
        ]
    conversational = {
        f"Give me the rundown on {name}": ("open_pitcher_profile", {"pitcher_name": name}),
    }
    if options.suite:
        cases.extend([
            ("Skubal vs Gausman 2025", "compare_pitcher_periods", {"pitcher_name": "Tarik Skubal",
             "period_a_season": 2025, "period_b_season": 2025, "b_pitcher_id": 592332}),
            ("Which pitches did Cease favor in 2024?", "summarize_arsenal", {"pitcher_name": "Dylan Cease", "season": 2024}),
            ("Skubal vs Gausman", None, {}),
        ])
        conversational.update({
            "Show me where Webb aimed in 2025": ("get_pitch_heatmap", {"pitcher_name": "Logan Webb",
                "season": 2025, "mode": "all", "focus": "heatmap"}),
            "Where did Gausman put his splitter in 2025?": ("search_pitches", {"pitcher_name": "Kevin Gausman",
                "season": 2025, "pitch_type": "FS", "focus": "strike_zone"}),
        })
    if not options.rules:
        cases.extend((q, skill, args) for q, (skill, args) in conversational.items())
    passed = 0
    for question, skill, args in cases:
        conn = HTTPConnection("127.0.0.1", options.port, timeout=30)
        try:
            conn.request("POST", "/query", json.dumps({"query": question}), {"Content-Type": "application/json"})
            response = conn.getresponse()
            if response.status != 200:
                print(f"Relay returned HTTP {response.status}. Check the backend and cache.")
                return 1
            call = json.loads(response.read())
        except (HTTPException, OSError, ValueError) as exc:
            print(f"Could not read Relay's response: {exc}")
            return 1
        finally:
            conn.close()
        expected_parser = "ollama" if question in conversational else "rule_based"
        actual = call["args"]
        filters = {k: v for k, v in actual.items() if k not in {"focus", "preset"} or k in args}
        ok = ((call["skill"] == skill and call["parser"] == expected_parser and filters == args)
              if skill else not actual.get("pitcher_name") and bool(call["warnings"]))
        passed += int(ok)
        print(f"{'PASS' if ok else 'FAIL'}: {question}")
        if not ok:
            print(json.dumps(call))
    print(f"{passed}/{len(cases)} example intents matched.")
    return int(passed != len(cases))


if __name__ == "__main__":
    raise SystemExit(main())
