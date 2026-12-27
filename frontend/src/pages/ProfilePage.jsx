import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LogOut, Radio, Shield, Trophy } from "lucide-react";
import { fetchLeaderboard } from "../api/matches.js";
import { Badge, Button, SectionHeader } from "../components/ui/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";

function initials(name = "") {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0] || "")
      .join("")
      .toUpperCase() || "U"
  );
}

export default function ProfilePage() {
  const { user, isAdmin, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [standing, setStanding] = useState(null);
  const [loadingStanding, setLoadingStanding] = useState(true);

  useEffect(() => {
    let active = true;
    fetchLeaderboard("demo")
      .then((data) => {
        if (!active) return;
        const mine =
          (data?.entries || []).find((e) => e.user_id === user?.id) || null;
        setStanding(mine);
      })
      .catch(() => {
        // Non-blocking secondary info
      })
      .finally(() => {
        if (active) setLoadingStanding(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const handleLogout = () => {
    logout();
    toast.info("Signed out");
    navigate("/");
  };

  return (
    <div className="mx-auto max-w-2xl space-y-8 animate-fade-up">
      <SectionHeader
        eyebrow="Account"
        title="Profile"
        description="Your identity and demo match prediction standing."
        action={
          <Button variant="danger" size="sm" onClick={handleLogout}>
            <LogOut className="h-3.5 w-3.5" />
            Log out
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-4 rounded-md border border-line bg-surface p-6">
        <span className="flex h-14 w-14 items-center justify-center rounded-sm border border-accent/50 bg-accent/12 font-display text-lg font-bold text-accent">
          {initials(user?.name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl font-bold text-ink">
              {user?.name}
            </h2>
            <Badge variant={isAdmin ? "accent" : "muted"}>
              {user?.role || "fan"}
            </Badge>
          </div>
          <p className="mt-0.5 text-sm text-muted">{user?.email}</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-md border border-line bg-surface p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
            Prediction Points (Demo)
          </p>
          <p className="mt-2 font-display font-tabular text-4xl font-bold text-accent">
            {loadingStanding ? "—" : standing?.total_points ?? 0}
          </p>
          <p className="mt-1 font-tabular text-xs text-muted">
            {standing
              ? `${standing.correct_predictions}/${standing.total_predictions} exact calls`
              : "No scored predictions yet"}
          </p>
        </div>

        <div className="rounded-md border border-line bg-surface p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
            Leaderboard Position
          </p>
          <p className="mt-2 font-display font-tabular text-4xl font-bold text-ink">
            {loadingStanding ? "—" : standing ? `#${standing.rank}` : "Unranked"}
          </p>
          <Link
            to="/match/demo/leaderboard"
            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-accent hover:underline"
          >
            <Trophy className="h-3.5 w-3.5" />
            View Leaderboard
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 border-t border-line pt-6">
        <Link to="/match/demo">
          <Button variant="secondary" size="sm">
            <Radio className="h-3.5 w-3.5" />
            Live Match Centre
          </Button>
        </Link>
        {isAdmin && (
          <Link to="/admin">
            <Button variant="secondary" size="sm">
              <Shield className="h-3.5 w-3.5 text-accent" />
              Admin Console
            </Button>
          </Link>
        )}
      </div>
    </div>
  );
}
