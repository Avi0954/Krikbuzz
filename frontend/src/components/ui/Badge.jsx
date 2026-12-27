const BADGE_STYLES = {
  default: "bg-elevated text-ink border-line",
  accent: "bg-accent/12 text-accent border-accent/35",
  danger: "bg-danger/12 text-danger border-danger/35",
  warning: "bg-warning/12 text-warning border-warning/35",
  muted: "bg-surface text-muted border-line",
};

export function Badge({ children, variant = "default", className = "" }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${
        BADGE_STYLES[variant] || BADGE_STYLES.default
      } ${className}`}
    >
      {children}
    </span>
  );
}

export function LiveIndicator({ label = "LIVE", className = "" }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border border-accent/35 bg-accent/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-widest text-accent ${className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-accent animate-live-pulse" />
      {label}
    </span>
  );
}

export default Badge;
