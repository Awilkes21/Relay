import type { PitchFilters } from "../api";

export type NoResultsSuggestion = {
  id: string;
  label: string;
  detail: string;
  actionLabel: string;
  filters: PitchFilters;
};

export default function NoResultsSuggestions({ suggestions, onApply }: {
  suggestions: NoResultsSuggestion[];
  onApply: (suggestion: NoResultsSuggestion) => void;
}) {
  if (!suggestions.length) return null;
  return (
    <div className="no-results-suggestions">
      <div className="no-results-diagnostics-heading">Try this instead</div>
      <div className="suggestion-grid">
        {suggestions.map((suggestion) => (
          <button className="suggestion-card" key={suggestion.id} onClick={() => onApply(suggestion)} type="button">
            <span>{suggestion.label}</span>
            <small>{suggestion.detail}</small>
            <strong>{suggestion.actionLabel}</strong>
          </button>
        ))}
      </div>
    </div>
  );
}
