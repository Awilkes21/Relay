import { cloneElement, useEffect, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, ReactElement, ReactNode, ThHTMLAttributes } from "react";
import type { PitchResult } from "../api";
import { formatPitchType, pitchColor } from "../pitchTypes";
import Icon from "./Icon";

type ColumnKey = keyof PitchResult | "location" | "count";
type Formatters = {
  formatDate: (value: string | null) => string;
  formatPersonName: (value: string | null) => string;
  formatBatter: (pitch: PitchResult) => string;
  describePlateLocation: (pitch: PitchResult) => string;
  formatBattedBall: (value: string | null) => string;
  formatValue: (value: number | null) => string;
  formatNumber: (value: number | null, digits?: number) => string;
  formatBreak: (value: number | null) => string;
  formatDescription: (value: string | null) => string;
  formatEvent: (value: string | null) => string;
};
type Column = {
  key: ColumnKey;
  label: string;
  group: "Identity" | "Pitch shape" | "Outcomes";
  title: string;
  numeric?: boolean;
  required?: boolean;
  render: (pitch: PitchResult, formatters: Formatters) => ReactNode;
};

const columns = [
  { key: "game_date", label: "Date", group: "Identity", required: true, title: "Date the game was played (YYYY-MM-DD).", render: (p) => p.game_date?.slice(0, 10) ?? "-" },
  { key: "pitch_type", label: "Type", group: "Identity", required: true, title: "Statcast pitch classification.", render: (p) => <span className="pitch-code" title={formatPitchType(p.pitch_type)} style={{ borderLeftColor: pitchColor(p.pitch_type) }}>{p.pitch_type ?? "-"}</span> },
  { key: "player_name", label: "Pitcher", group: "Identity", title: "Pitcher who delivered the pitch.", render: (p, f) => f.formatPersonName(p.player_name) },
  { key: "batter_name", label: "Batter", group: "Identity", title: "Batter facing the pitch.", render: (p, f) => f.formatBatter(p) },
  { key: "count", label: "Count", group: "Identity", title: "Balls and strikes before the pitch.", render: (p) => p.balls == null && p.strikes == null ? "-" : `${p.balls ?? "?"}-${p.strikes ?? "?"}` },
  { key: "release_speed", label: "Velocity (mph)", group: "Pitch shape", numeric: true, title: "Pitch speed at release, in miles per hour.", render: (p, f) => f.formatNumber(p.release_speed, 1) },
  { key: "release_spin_rate", label: "Spin (rpm)", group: "Pitch shape", numeric: true, title: "Spin rate at release, in revolutions per minute.", render: (p, f) => f.formatNumber(p.release_spin_rate, 0) },
  { key: "pfx_z", label: "IVB (in)", group: "Pitch shape", numeric: true, title: "Induced vertical break relative to a gravity-only trajectory, converted from Statcast feet to inches.", render: (p, f) => f.formatBreak(p.pfx_z) },
  { key: "pfx_x", label: "HB (in)", group: "Pitch shape", numeric: true, title: "Horizontal break in inches, pitcher-view: HB = -12 x Statcast pfx_x.", render: (p, f) => f.formatBreak(p.pfx_x === null ? null : -p.pfx_x) },
  { key: "location", label: "Location", group: "Pitch shape", title: "Plate location relative to the strike zone, from the catcher's perspective.", render: (p, f) => f.describePlateLocation(p) },
  { key: "bb_type", label: "Contact", group: "Outcomes", title: "Batted-ball classification when the pitch is put in play.", render: (p, f) => f.formatBattedBall(p.bb_type) },
  { key: "launch_speed", label: "Exit Velo (mph)", group: "Outcomes", numeric: true, title: "Speed of the batted ball, in miles per hour; unavailable for pitches without tracked contact.", render: (p, f) => f.formatNumber(p.launch_speed) },
  { key: "launch_angle", label: "Launch Angle (deg)", group: "Outcomes", numeric: true, title: "Vertical launch angle of the batted ball, in degrees.", render: (p, f) => f.formatNumber(p.launch_angle, 0) },
  { key: "hit_distance_sc", label: "Distance (ft)", group: "Outcomes", numeric: true, title: "Statcast projected batted-ball distance, in feet.", render: (p, f) => f.formatNumber(p.hit_distance_sc, 0) },
  { key: "estimated_ba_using_speedangle", label: "xBA", group: "Outcomes", numeric: true, title: "Estimated hit probability for this batted ball based on exit velocity, launch angle, and, for some balls, sprint speed; not a batting average across all pitches.", render: (p, f) => f.formatNumber(p.estimated_ba_using_speedangle, 3) },
  { key: "estimated_woba_using_speedangle", label: "xwOBA", group: "Outcomes", numeric: true, title: "Estimated weighted on-base value for this batted ball based on its contact characteristics; not an average across all pitches.", render: (p, f) => f.formatNumber(p.estimated_woba_using_speedangle, 3) },
  { key: "description", label: "Description", group: "Outcomes", title: "Result of this individual pitch.", render: (p, f) => f.formatDescription(p.description) },
  { key: "events", label: "Events", group: "Outcomes", title: "Plate appearance result, populated on the pitch that ends the plate appearance.", render: (p, f) => f.formatEvent(p.events) },
] satisfies Column[];

type SortKey = (typeof columns)[number]["key"];
type ResearchTableProps = Formatters & {
  sortedResults: PitchResult[];
  renderSortableHeader: (key: SortKey, label: string) => ReactElement<ThHTMLAttributes<HTMLTableCellElement>>;
  exportAllMatchingPitches: () => unknown;
  hidden?: boolean;
};

const storageKey = "relay.pitchExplorer.columns.v1";
const groups = ["Identity", "Pitch shape", "Outcomes"] as const;
const defaultHiddenColumns = ["player_name", "batter_name", "bb_type", "launch_speed", "launch_angle", "hit_distance_sc", "estimated_ba_using_speedangle", "estimated_woba_using_speedangle"];
const contactHiddenColumns = ["player_name", "batter_name", "release_speed", "release_spin_rate", "pfx_z", "pfx_x", "location"];
const compactColumns = new Set(["game_date", "pitch_type", "release_speed", "description"]);
const compactHiddenColumns = columns.filter(column => !compactColumns.has(column.key)).map(column => column.key);
const PAGE_SIZE = 50;
const DATE_WIDTH = 100;
const TYPE_WIDTH = 80;
const PINNED_WIDTH = DATE_WIDTH + TYPE_WIDTH;

function readHiddenColumns(): string[] {
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved === null) return defaultHiddenColumns;
    const stored: unknown = JSON.parse(saved);
    if (!Array.isArray(stored)) return defaultHiddenColumns;
    return columns.filter((column: Column) => !column.required && stored.includes(column.key)).map((column) => column.key);
  } catch {
    return defaultHiddenColumns;
  }
}

function stickyStyle(key: ColumnKey, header = false): CSSProperties | undefined {
  if (key !== "game_date" && key !== "pitch_type") return undefined;
  const width = key === "game_date" ? DATE_WIDTH : TYPE_WIDTH;
  return {
    position: "sticky",
    left: key === "game_date" ? 0 : DATE_WIDTH,
    width,
    minWidth: width,
    maxWidth: width,
    boxSizing: "border-box",
    whiteSpace: "normal",
    overflowWrap: "anywhere",
    zIndex: header ? 3 : 2,
    background: header ? "var(--relay-table-head)" : "var(--relay-row)",
  };
}

function revealColumnFocus({ currentTarget: scroller, target }: FocusEvent<HTMLDivElement>) {
  if (target === scroller || !target.closest("thead") || target.closest(".research-table-sticky")) return;
  const gutter = 6;
  const left = scroller.getBoundingClientRect().left + scroller.clientLeft;
  const visibleStart = left + PINNED_WIDTH + gutter;
  const visibleEnd = left + scroller.clientWidth - gutter;
  const bounds = target.getBoundingClientRect();

  // Native focus scrolling does not account for the pinned columns covering part of the table.
  if (bounds.left < visibleStart) scroller.scrollLeft -= visibleStart - bounds.left;
  else if (bounds.right > visibleEnd) scroller.scrollLeft += bounds.right - visibleEnd;
}

function ResearchTable({ sortedResults, renderSortableHeader, exportAllMatchingPitches, hidden, ...formatters }: ResearchTableProps) {
  const [hiddenColumns, setHiddenColumns] = useState(readHiddenColumns);
  const [page, setPage] = useState(0);
  const tableWrap = useRef<HTMLDivElement>(null);
  const visibleColumns = columns.filter((column: Column) => column.required || !hiddenColumns.includes(column.key));
  const matches = (keys: string[]) => keys.length === hiddenColumns.length && keys.every((key) => hiddenColumns.includes(key));
  const preset = matches(defaultHiddenColumns) ? "pitch" : matches(contactHiddenColumns) ? "contact" :
    matches(compactHiddenColumns) ? "compact" : hiddenColumns.length === 0 ? "all" : "custom";
  const pageCount = Math.max(1, Math.ceil(sortedResults.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const start = current * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, sortedResults.length);
  const rows = sortedResults.slice(start, end);

  useEffect(() => {
    setPage(0);
    if (tableWrap.current) tableWrap.current.scrollTop = 0;
  }, [sortedResults]);

  function changePage(next: number) {
    setPage(Math.max(0, Math.min(next, pageCount - 1)));
    if (tableWrap.current) tableWrap.current.scrollTop = 0;
  }

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(hiddenColumns));
    } catch {
      // Storage may be disabled or full; column controls still work for this session.
    }
  }, [hiddenColumns]);

  return (
    <div hidden={hidden}>
      <div className="research-table-tools">
        <button className="secondary-button compact-action-button" onClick={() => void exportAllMatchingPitches()} type="button">
          Export All CSV
        </button>
        <label className="table-preset"><span>View</span><select aria-label="Pitch table columns" value={preset} onChange={(event) => {
          const value = event.currentTarget.value;
          setHiddenColumns(value === "pitch" ? defaultHiddenColumns : value === "contact" ? contactHiddenColumns : value === "compact" ? compactHiddenColumns : []);
        }}>
          <option value="pitch">Pitch data</option>
          <option value="contact">Contact data</option>
          <option value="compact">Compact</option>
          <option value="all">All columns</option>
          <option value="custom" disabled>Custom</option>
        </select></label>
        <details className="column-picker" onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}>
          <summary>Columns ({visibleColumns.length}/{columns.length})</summary>
          <div className="column-picker-menu">
            {groups.map((group) => (
              <fieldset key={group}>
                <legend>{group}</legend>
                {columns.filter((column) => column.group === group).map((column: Column) => (
                  <label key={column.key} title={column.required ? "Always visible" : column.title}>
                    <input
                      type="checkbox"
                      checked={column.required || !hiddenColumns.includes(column.key)}
                      disabled={column.required}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setHiddenColumns((current) => checked ? current.filter((key) => key !== column.key) : [...current, column.key]);
                      }}
                    />
                    {column.label}
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        </details>
      </div>
      <div className="table-wrap" ref={tableWrap} role="region" aria-label="Pitch research results" tabIndex={0}
        onFocus={preset === "compact" ? undefined : revealColumnFocus}>
        <table className={`research-table${preset === "compact" ? " research-table--compact" : ""}`} aria-label="Pitch results" style={{ tableLayout: "fixed", minWidth: preset === "compact" ? 0 : PINNED_WIDTH + (visibleColumns.length - 2) * 112, width: "100%" }}>
          <colgroup>
            {visibleColumns.map((column) => <col key={column.key} style={{ width: column.key === "game_date" ? DATE_WIDTH : column.key === "pitch_type" ? (preset === "compact" ? 48 : TYPE_WIDTH) : undefined }} />)}
          </colgroup>
          <thead>
            <tr>
              {visibleColumns.map((column: Column) => {
                const header = renderSortableHeader(column.key as SortKey, column.label);
                return cloneElement(header, {
                  key: column.key,
                  scope: "col",
                  title: column.title,
                  className: [header.props.className, column.numeric ? "numeric" : "", column.required ? "research-table-sticky" : ""].filter(Boolean).join(" "),
                  style: { ...header.props.style, ...(preset === "compact" ? undefined : stickyStyle(column.key, true)) },
                });
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((pitch, index) => (
              <tr key={`${pitch.game_date}-${pitch.pitcher}-${pitch.batter}-${index}`}>
                {visibleColumns.map((column: Column) => (
                  <td key={column.key} className={[column.numeric ? "numeric" : "", column.required ? "research-table-sticky" : ""].filter(Boolean).join(" ")} style={{ whiteSpace: "normal", overflowWrap: "anywhere", ...(preset === "compact" ? undefined : stickyStyle(column.key)) }}>
                    {(() => { const value = column.render(pitch, formatters); return value === "" || value === null || value === undefined ? "-" : value; })()}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pitch-log-pages" aria-label="Pitch log pagination">
        <span role="status">Rows {end ? start + 1 : 0}-{end} of {sortedResults.length.toLocaleString("en-US")}</span>
        {pageCount > 1 ? <div>
          <button className="icon-action-button" type="button" title="Previous page" aria-label="Previous page"
            disabled={current === 0} onClick={() => changePage(current - 1)}><Icon name="chevronLeft" /></button>
          <label><span className="sr-only">Pitch log page</span><select value={current}
            onChange={event => changePage(Number(event.target.value))}>
            {Array.from({ length: pageCount }, (_, index) => <option key={index} value={index}>{index + 1} of {pageCount}</option>)}
          </select></label>
          <button className="icon-action-button" type="button" title="Next page" aria-label="Next page"
            disabled={current === pageCount - 1} onClick={() => changePage(current + 1)}><Icon name="chevronRight" /></button>
        </div> : null}
      </div>
    </div>
  );
}

export default ResearchTable;
