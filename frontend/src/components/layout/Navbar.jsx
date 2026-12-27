import { useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import {
  ChevronDown,
  LogOut,
  Radio,
  Search,
  Shield,
  Trophy,
  User,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import {
  Badge,
  Button,
  Dropdown,
  Input,
  LiveIndicator,
  Modal,
  Wordmark,
} from "../ui/index.js";

const PRIMARY_NAV = [
  { label: "Home", to: "/", exact: true },
  { label: "Live", to: "/match/:id", exact: true },
  { label: "Predictions", to: "/match/:id/predict" },
  { label: "Leaderboard", to: "/match/:id/leaderboard" },
  { label: "Fan Zone", to: "/match/:id/fans" },
];

export default function Navbar() {
  const { id } = useParams();
  const activeMatchId = id || "demo";
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const [matchQuery, setMatchQuery] = useState("");

  const handleOpenMatch = (event) => {
    event.preventDefault();
    const target = matchQuery.trim() || "demo";
    setSearchOpen(false);
    setMatchQuery("");
    navigate(`/match/${encodeURIComponent(target)}`);
  };

  return (
    <>
      <header className="safe-top sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:h-16 sm:px-6">
          <div className="flex items-center gap-6">
            <Wordmark />
            <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary">
              {PRIMARY_NAV.map(({ label, to, exact }) => {
                const resolved = to.replace(":id", activeMatchId);
                return (
                  <NavLink
                    key={label}
                    to={resolved}
                    end={Boolean(exact)}
                    className={({ isActive }) =>
                      `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                        isActive
                          ? "bg-elevated text-accent"
                          : "text-muted hover:bg-surface hover:text-ink"
                      }`
                    }
                  >
                    {label}
                  </NavLink>
                );
              })}
              {isAdmin && (
                <NavLink
                  to="/admin"
                  className={({ isActive }) =>
                    `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-elevated text-accent"
                        : "text-muted hover:bg-surface hover:text-ink"
                    }`
                  }
                >
                  Admin
                </NavLink>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <LiveIndicator className="hidden sm:inline-flex" />

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Find match"
              className="inline-flex h-9 items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-sm text-muted transition-colors hover:border-muted/50 hover:text-ink sm:px-3"
            >
              <Search className="h-4 w-4" />
              <span className="hidden md:inline">Find match</span>
            </button>

            {isAuthenticated ? (
              <Dropdown
                trigger={
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-sm text-ink transition-colors hover:border-muted/50"
                  >
                    <User className="h-4 w-4 text-accent" />
                    <span className="hidden max-w-[110px] truncate sm:inline">
                      {user?.name}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-muted" />
                  </button>
                }
                items={[
                  {
                    label: "Profile",
                    icon: User,
                    onClick: () => navigate("/profile"),
                  },
                  ...(isAdmin
                    ? [
                        { divider: true },
                        {
                          label: "Admin Console",
                          icon: Shield,
                          onClick: () => navigate("/admin"),
                        },
                        {
                          label: "Simulator Control",
                          icon: Radio,
                          onClick: () => navigate("/admin/simulator"),
                        },
                      ]
                    : []),
                  { divider: true },
                  {
                    label: "Leaderboard",
                    icon: Trophy,
                    onClick: () => navigate(`/match/${activeMatchId}/leaderboard`),
                  },
                  { divider: true },
                  {
                    label: "Sign out",
                    icon: LogOut,
                    danger: true,
                    onClick: () => {
                      logout();
                      navigate("/");
                    },
                  },
                ]}
              />
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="hidden sm:inline-flex"
                  onClick={() => navigate("/login")}
                >
                  Log in
                </Button>
                <Button size="sm" onClick={() => navigate("/signup")}>
                  Sign up
                </Button>
              </div>
            )}
          </div>
        </div>
      </header>

      <Modal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Match Discovery"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setSearchOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleOpenMatch}>
              Open Match
            </Button>
          </>
        }
      >
        <form onSubmit={handleOpenMatch} className="space-y-4">
          <Input
            label="Match ID"
            placeholder="demo"
            value={matchQuery}
            onChange={(e) => setMatchQuery(e.target.value)}
            autoFocus
            hint="Enter a match identifier to jump straight to its live broadcast."
          />
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              navigate("/match/demo");
            }}
            className="flex w-full items-center justify-between rounded-md border border-line bg-elevated px-3.5 py-2.5 text-left transition-colors hover:border-accent/50"
          >
            <div>
              <p className="text-sm font-medium text-ink">Live Demo Match</p>
              <p className="text-xs text-muted">Match ID: demo</p>
            </div>
            <Badge variant="accent">LIVE</Badge>
          </button>
        </form>
      </Modal>
    </>
  );
}
