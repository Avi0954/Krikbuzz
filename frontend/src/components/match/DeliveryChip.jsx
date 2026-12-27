export default function DeliveryChip({ ball, size = "md" }) {
  const label = ball?.event_label || String(ball?.total_runs ?? 0);
  const isWicket = Boolean(ball?.is_wicket || label === "W");
  const isSix = label === "6" || ball?.runs_off_bat === 6;
  const isFour = label === "4" || ball?.runs_off_bat === 4;
  const isExtra =
    label.startsWith("WD") || label.startsWith("NB") || Boolean(ball?.extra_type);

  let tone = "border-line bg-surface text-ink";
  if (isWicket) tone = "border-danger/60 bg-danger/15 text-danger";
  else if (isSix) tone = "border-accent bg-accent text-bg";
  else if (isFour) tone = "border-accent/60 bg-accent/15 text-accent";
  else if (isExtra) tone = "border-warning/50 bg-warning/10 text-warning";
  else if (label === "0") tone = "border-line bg-bg text-muted";

  const dims = size === "sm" ? "h-7 min-w-[28px] px-1.5 text-[11px]" : "h-9 min-w-[36px] px-2 text-xs";

  return (
    <span
      title={ball?.commentary || `Ball ${ball?.seq}`}
      className={`inline-flex items-center justify-center rounded-sm border font-tabular font-semibold ${dims} ${tone}`}
    >
      {label}
    </span>
  );
}
