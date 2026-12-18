import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { CachedPitcher } from "../api";
import { countLabel } from "../text";
import { exactPitcherMatch, matchingPitchers, normalizePitcherQuery, resolvePitcher } from "../pitcherNames";

const IMMEDIATE_SUGGESTION_LIMIT = 8;
const LARGE_CACHE_MIN_QUERY_LENGTH = 2;
const MAX_VISIBLE_OPTIONS = 8;

type PitcherComboboxProps = {
  disabled?: boolean;
  formatDate: (value: string) => string;
  formatPersonName: (value: string | null | undefined) => string;
  id?: string;
  onBlur?: () => void;
  onChange: (value: string) => void;
  onSelect: (pitcher: CachedPitcher) => void;
  pitchers: CachedPitcher[];
  placeholder?: string;
  value: string;
};

function PitcherCombobox({
  disabled = false,
  formatDate,
  formatPersonName,
  id,
  onBlur,
  onChange,
  onSelect,
  pitchers,
  placeholder = "Choose a pitcher",
  value,
}: PitcherComboboxProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listboxId = `${inputId}-listbox`;
  const menuRef = useRef<HTMLDivElement>(null);
  const activeOptionRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [selectionHint, setSelectionHint] = useState("");
  const normalizedValue = normalizePitcherQuery(value);
  const requiresQuery = pitchers.length > IMMEDIATE_SUGGESTION_LIMIT;
  const hasEnoughQuery = !requiresQuery || normalizedValue.length >= LARGE_CACHE_MIN_QUERY_LENGTH;
  const options = useMemo(() => {
    if (!hasEnoughQuery) return [];

    return matchingPitchers(pitchers, normalizedValue).sort((a, b) =>
      Number(exactPitcherMatch(b, normalizedValue)) - Number(exactPitcherMatch(a, normalizedValue)) ||
      b.pitch_count - a.pitch_count,
    ).slice(0, MAX_VISIBLE_OPTIONS);
  }, [hasEnoughQuery, normalizedValue, pitchers]);
  const isExpanded = isOpen && !disabled;
  const activeOptionIndex = Math.min(activeIndex, Math.max(options.length - 1, 0));
  const activeOptionId = options[activeOptionIndex] ? `${listboxId}-option-${activeOptionIndex}` : undefined;
  const queryHint =
    LARGE_CACHE_MIN_QUERY_LENGTH - normalizedValue.length === 1
      ? "Type 1 more character to search pitchers."
      : `Type ${LARGE_CACHE_MIN_QUERY_LENGTH - normalizedValue.length} characters to search pitchers.`;

  useEffect(() => {
    if (!isExpanded || !activeOptionRef.current || !menuRef.current) return;

    const optionBounds = activeOptionRef.current.getBoundingClientRect();
    const menuBounds = menuRef.current.getBoundingClientRect();
    if (optionBounds.top < menuBounds.top || optionBounds.bottom > menuBounds.bottom) {
      menuRef.current.scrollTop += optionBounds.top < menuBounds.top
        ? optionBounds.top - menuBounds.top
        : optionBounds.bottom - menuBounds.bottom;
    }
  }, [activeOptionId, isExpanded, options]);

  function selectPitcher(pitcher: CachedPitcher) {
    onSelect(pitcher);
    setIsOpen(false);
    setActiveIndex(-1);
    setSelectionHint("");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (!isOpen && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex(event.key === "ArrowUp" ? Math.max(options.length - 1, 0) : 0);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(Math.min(activeOptionIndex + 1, Math.max(options.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(activeOptionIndex <= 0 ? options.length - 1 : activeOptionIndex - 1);
    } else if (event.key === "Enter" && isOpen) {
      const match = options[activeOptionIndex] ?? (hasEnoughQuery ? resolvePitcher(pitchers, value) : null);
      event.preventDefault();
      if (match) selectPitcher(match);
      else if (options.length > 1) setSelectionHint("Choose one of the matching pitchers.");
    } else if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      setIsOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div
      className="pitcher-combobox"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsOpen(false);
          setActiveIndex(-1);
          setSelectionHint("");
          onBlur?.();
        }
      }}
    >
      <input
        aria-activedescendant={isExpanded ? activeOptionId : undefined}
        aria-autocomplete="list"
        aria-controls={isExpanded ? listboxId : undefined}
        aria-expanded={isExpanded}
        autoComplete="off"
        disabled={disabled}
        id={inputId}
        onChange={(event) => {
          onChange(event.target.value);
          setIsOpen(true);
          setActiveIndex(-1);
          setSelectionHint("");
        }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        role="combobox"
        type="text"
        value={value}
      />
      <span className="sr-only" aria-live="polite">
        {isExpanded ? selectionHint || (!hasEnoughQuery ? queryHint : options.length ? countLabel(options.length, "suggestion") : "No pitchers matched.") : ""}
      </span>
      {isExpanded ? (
        <div className="pitcher-combobox-menu" id={listboxId} ref={menuRef} role="listbox" tabIndex={-1}>
          {!hasEnoughQuery ? (
            <div className="pitcher-combobox-empty">{queryHint}</div>
          ) : options.length > 0 ? (
            options.map((pitcher, index) => (
              <button
                aria-selected={index === activeOptionIndex}
                className={
                  index === activeOptionIndex
                    ? "pitcher-combobox-option is-active"
                    : "pitcher-combobox-option"
                }
                id={`${listboxId}-option-${index}`}
                key={pitcher.pitcher}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectPitcher(pitcher)}
                ref={index === activeOptionIndex ? activeOptionRef : null}
                role="option"
                tabIndex={-1}
                type="button"
              >
                <span>
                  <strong>{formatPersonName(pitcher.player_name)}</strong>
                  <small>{countLabel(pitcher.pitch_count, "pitch")}</small>
                </span>
                <em>
                  {formatDate(pitcher.first_game_date)} to {formatDate(pitcher.last_game_date)}
                </em>
              </button>
            ))
          ) : (
            <div className="pitcher-combobox-empty">No pitchers matched.</div>
          )}
        </div>
      ) : null}
    </div>
  );
}

export default PitcherCombobox;
