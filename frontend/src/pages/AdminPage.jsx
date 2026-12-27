import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, ArrowRight, RefreshCw, Sliders } from "lucide-react";
import { fetchMatches, fetchSimulatorStatus } from "../api/matches.js";
import {
  Badge,
  Button,
  ErrorState,
  LiveIndicator,
  RowSkeleton,
  SectionHeader,
} from "../components/ui/index.js";

export default function AdminPage() {
  const [match, setMatch] = useState(null);
  const [simStatus, setSimStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    setError(null);
    try {
      const [matches, sim] = await Promise.all([
        fetchMatches(),
        fetchSimulatorStatus("demo"),
      ]);
      const demo = (matches || []).find((m) => m.id === "demo") || matches?.[0] || null;
      setMatch(demo);
      setSimStatus(sim);
    } catch (err) {
      setError(
        err?.status === 403
          ? "Administrator permissions are required to view this console."
          : err.message || "Unable to load admin overview."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(true);
    const interval = window.setInterval(() => load(false), 5000);
    return () => window.clearInterval(interval);
  }, [load]);

  const sc = match?.scorecard || null;

  return (
    <div className="space-y-8 animate-fade-up">
      <SectionHeader
        eyebrow="Operations"
        title="Admin Console"
        description="Live demo match telemetry and simulator health backed by server-enforced admin APIs."
        action={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => load(true)}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            <Link to="/admin/simulator">
              <Button size="sm">
                <Sliders className="h-3.5 w-3.5" />
                Simulator Control
              </Button>
            </Link>
          </div>
        }
      />

      {loading ? (
        <RowSkeleton count={5} />
      ) : error ? (
        <ErrorState
          title="Admin telemetry unavailable"
          description={error}
          onRetry={() => load(true)}
        />
      ) : (
        <div className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-md border border-line bg-surface p-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                Demo Match Status
              </p>
              <div className="mt-3 flex items-center gap-2">
                {match?.status === "live" ? (
                  <LiveIndicator label="LIVE" />
                ) : (
                  <Badge variant="muted">{match?.status || "unknown"}</Badge>
                )}
                <span className="font-mono text-xs text-muted">
                  id: {match?.id || "demo"}
                </span>
              </div>
              <p className="mt-2 font-display text-base font-semibold text-ink">
                {match?.title || "Demo Match"}
              </p>
            </div>

            <div className="rounded-md border border-line bg-surface p-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                Current Score
              </p>
              <p className="mt-2 font-display font-tabular text-4xl font-bold text-ink">
                {sc ? `${sc.total_runs}/${sc.wickets}` : "0/0"}
              </p>
              <p className="mt-1 font-tabular text-xs text-muted">
                RR {sc ? Number(sc.run_rate).toFixed(2) : "0.00"} ·{" "}
                {sc ? sc.extras : 0} extras
              </p>
            </div>

            <div className="rounded-md border border-line bg-surface p-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                Innings & Over
              </p>
              <p className="mt-2 font-display font-tabular text-4xl font-bold text-ink">
                {sc ? sc.overs : "0.0"}{" "}
                <span className="text-base font-normal text-muted">ov</span>
              </p>
              <p className="mt-1 font-tabular text-xs text-muted">
                Innings {match?.current_innings_number || 1} ·{" "}
                {sc ? sc.legal_balls : 0} legal balls
              </p>
            </div>

            <div className="rounded-md border border-line bg-surface p-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                Latest Delivery Seq
              </p>
              <p className="mt-2 font-display font-tabular text-4xl font-bold text-accent">
                #{simStatus?.latest_seq ?? match?.latest_seq ?? 0}
              </p>
              <p className="mt-1 text-xs text-muted">
                Monotonic PostgreSQL sequence
              </p>
            </div>

            <div className="rounded-md border border-line bg-surface p-5 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                    Simulator Health
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <Activity className="h-4 w-4 text-accent" />
                    <Badge variant={simStatus?.is_running ? "accent" : "warning"}>
                      {simStatus?.is_running ? "Loop Running" : "Loop Idle"}
                    </Badge>
                    {simStatus?.interval_seconds != null && (
                      <span className="font-tabular text-xs text-muted">
                        Interval: {simStatus.interval_seconds}s
                      </span>
                    )}
                  </div>
                </div>
                <Link to="/admin/simulator">
                  <Button variant="secondary" size="sm">
                    Open Controls
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
