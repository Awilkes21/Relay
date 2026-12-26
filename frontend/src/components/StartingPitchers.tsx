import { ArrowUpRight, Star } from "lucide-react";
import type { CachedPitcher } from "../api";
import { displayPitcherName } from "../pitcherNames";

type Props = {
  pitchers: CachedPitcher[];
  pins: number[];
  onPick: (pitcher: CachedPitcher) => void;
};

export default function StartingPitchers({ pitchers, pins, onPick }: Props) {
  if (!pitchers.length) return null;
  const pinned = new Set(pins);
  const ordered = [...pitchers].sort((a, b) =>
    Number(pinned.has(b.pitcher)) - Number(pinned.has(a.pitcher)) ||
    b.last_game_date.localeCompare(a.last_game_date) || a.player_name.localeCompare(b.player_name)
  ).slice(0, 12);
  return (
    <section className="starter-roster" aria-label="Latest available seasons">
      <h3>Latest available seasons</h3>
      <ul>{ordered.map(pitcher => (
        <li key={pitcher.pitcher}>
          <button onClick={() => onPick(pitcher)} type="button">
            <strong>{pinned.has(pitcher.pitcher) && <Star size={13} fill="currentColor" aria-label="Pinned" />}
              {displayPitcherName(pitcher.player_name)}</strong>
            <span>{pitcher.last_game_date.slice(0, 4)}</span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </button>
        </li>
      ))}</ul>
    </section>
  );
}
