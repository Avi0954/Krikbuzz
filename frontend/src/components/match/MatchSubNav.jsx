import { NavLink } from "react-router-dom";

const TABS = [
  { label: "Overview", suffix: "", end: true },
  { label: "Scorecard", suffix: "/scorecard" },
  { label: "Predictions", suffix: "/predict" },
  { label: "Leaderboard", suffix: "/leaderboard" },
  { label: "Fan Zone", suffix: "/fans" },
  { label: "Ask AI", suffix: "/ask" },
];

export default function MatchSubNav({ matchId = "demo" }) {
  const encoded = encodeURIComponent(matchId);
  return (
    <div className="-mx-4 border-b border-line px-4 sm:mx-0 sm:px-0">
      <nav
        aria-label="Match sections"
        className="kb-scroll flex items-center gap-1 overflow-x-auto pb-px"
      >
        {TABS.map(({ label, suffix, end }) => (
          <NavLink
            key={label}
            to={`/match/${encoded}${suffix}`}
            end={Boolean(end)}
            className={({ isActive }) =>
              `shrink-0 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? "border-accent text-accent"
                  : "border-transparent text-muted hover:text-ink"
              }`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
