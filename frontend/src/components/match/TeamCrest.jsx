import { getTeamAbbreviation } from "../../api/matches.js";

const SIZE_MAP = {
  sm: "h-8 w-8 text-[11px]",
  md: "h-11 w-11 text-xs",
  lg: "h-14 w-14 text-sm",
};

export default function TeamCrest({ name, highlight = false, size = "md" }) {
  const abbr = getTeamAbbreviation(name);
  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center rounded-sm border font-display font-bold tracking-wider ${
        SIZE_MAP[size] || SIZE_MAP.md
      } ${
        highlight
          ? "border-accent/60 bg-accent/12 text-accent"
          : "border-line bg-elevated text-ink"
      }`}
      aria-hidden="true"
    >
      {abbr}
    </div>
  );
}
