import { NavLink, useParams } from "react-router-dom";
import {
  LayoutGrid,
  MessageSquare,
  Radio,
  Sparkles,
  Target,
} from "lucide-react";

const MOBILE_ITEMS = [
  { label: "Live", path: (id) => `/match/${id}`, icon: Radio, end: true },
  { label: "Card", path: (id) => `/match/${id}/scorecard`, icon: LayoutGrid },
  { label: "Predict", path: (id) => `/match/${id}/predict`, icon: Target },
  { label: "Fans", path: (id) => `/match/${id}/fans`, icon: MessageSquare },
  { label: "Ask", path: (id) => `/match/${id}/ask`, icon: Sparkles },
];

export default function MobileBottomNav() {
  const { id } = useParams();
  const matchId = id || "demo";

  return (
    <nav
      aria-label="Mobile navigation"
      className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 backdrop-blur-sm lg:hidden"
    >
      <div className="grid h-16 grid-cols-5">
        {MOBILE_ITEMS.map(({ label, path, icon: Icon, end }) => (
          <NavLink
            key={label}
            to={path(matchId)}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                isActive ? "text-accent" : "text-muted active:text-ink"
              }`
            }
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
