import { Link } from "react-router-dom";

export default function Wordmark({ to = "/", compact = false }) {
  return (
    <Link
      to={to}
      className="group inline-flex items-center gap-2 select-none"
      aria-label="KRiKBUZZ LIVE Home"
    >
      <span className="flex h-6 w-6 items-center justify-center rounded-sm bg-accent text-bg">
        <svg viewBox="0 0 20 20" fill="none" className="h-3.5 w-3.5" aria-hidden="true">
          <path d="M5 3v14M5 10l9-7M9 10l6 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" />
        </svg>
      </span>
      <span className="flex items-baseline gap-1.5">
        <span
          className={`font-display font-bold tracking-[-0.04em] text-ink ${
            compact ? "text-lg" : "text-xl"
          }`}
        >
          KR<span className="text-accent">i</span>KBUZZ
        </span>
        <span className="hidden text-[10px] font-semibold uppercase tracking-[0.2em] text-accent sm:inline">
          LIVE
        </span>
      </span>
    </Link>
  );
}
