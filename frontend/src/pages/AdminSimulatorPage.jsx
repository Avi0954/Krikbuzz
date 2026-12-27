import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Play, RefreshCw } from "lucide-react";
import {
  fetchMatchBalls,
  fetchSimulatorStatus,
  triggerMatchSimulation,
} from "../api/matches.js";
import { DeliveryChip } from "../components/match/index.js";
import {
  Badge,
  Button,
  ErrorState,
  RowSkeleton,
  SectionHeader,
} from "../components/ui/index.js";
import { useToast } from "../context/ToastContext.jsx";

export default function AdminSimulatorPage() {
  const toast = useToast();
  const matchId = "demo";

  const [simStatus, setSimStatus] = useState(null);
  const [recentBalls, setRecentBalls] = useState([]);
  const [lastResult, setLastResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState(false);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);

  const load = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    setError(null);
    try {
      const [status, ballsRes] = await Promise.all([
        fetchSimulatorStatus(matchId),
        fetchMatchBalls(matchId, 0),
      ]);
      setSimStatus(status);
      const list = Array.isArray(ballsRes?.balls) ? ballsRes.balls : [];
      setRecentBalls(list.slice(-15).reverse());
    } catch (err) {
      setError(
        err?.status === 403
          ? "Administrator permissions are required."
          : err.message || "Unable to fetch simulator status."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(true);
  }, [load]);

  const handleSimulateBall = async () => {
    setTriggering(true);
    setActionError(null);
    try {
      const createdBall = await triggerMatchSimulation(matchId);
      setLastResult(createdBall);
      toast.success(
        `Committed delivery #${createdBall.seq} (${createdBall.event_label})`
      );
      await load(false);
    } catch (err) {
      const msg =
        err?.status === 403
          ? "Authorization failed: admin role required."
          : err?.status === 401
            ? "Session expired. Please log in again."
            : err.message || "Failed to trigger simulation.";
      setActionError(msg);
      toast.error(msg);
    } finally {
      setTriggering(false);
    }
  };

  return (
    <div className="space-y-8 animate-fade-up">
      <SectionHeader
        eyebrow="Operations · Match demo"
        title="Simulator Control"
        description="Trigger a persisted backend delivery via POST /api/matches/demo/simulate."
        action={
          <Link to="/admin">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Console
            </Button>
          </Link>
        }
      />

      {loading ? (
        <RowSkeleton count={5} />
      ) : error ? (
        <ErrorState
          title="Simulator status unavailable"
          description={error}
          onRetry={() => load(true)}
        />
      ) : (
        <div className="space-y-6">
          {/* Status & trigger bar */}
          <div className="flex flex-col gap-4 rounded-md border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={simStatus?.is_running ? "accent" : "warning"}>
                  {simStatus?.is_running ? "Running" : "Idle"}
                </Badge>
                <span className="font-tabular text-xs text-muted">
                  Latest seq #{simStatus?.latest_seq ?? 0}
                </span>
                <span className="font-tabular text-xs text-muted">
                  · Interval {simStatus?.interval_seconds}s
                </span>
              </div>
              <p className="text-xs text-muted">
                All deliveries are persisted to PostgreSQL before broadcasting.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => load(false)}>
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </Button>
              <Button
                size="md"
                loading={triggering}
                onClick={handleSimulateBall}
              >
                <Play className="h-3.5 w-3.5" />
                Simulate Next Ball
              </Button>
            </div>
          </div>

          {actionError && (
            <div
              role="alert"
              className="rounded-md border border-danger/35 bg-danger/10 px-4 py-3 text-sm text-danger"
            >
              {actionError}
            </div>
          )}

          {lastResult && (
            <div className="space-y-2 rounded-md border border-accent/35 bg-accent/8 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
                Last API Response · POST /api/matches/{matchId}/simulate
              </p>
              <pre className="kb-scroll overflow-x-auto text-xs text-ink/90">
                {JSON.stringify(lastResult, null, 2)}
              </pre>
            </div>
          )}

          {/* Recent delivery history */}
          <section className="space-y-3">
            <h2 className="border-b border-line pb-2 font-display text-lg font-bold text-ink">
              Recent Deliveries
            </h2>
            {recentBalls.length === 0 ? (
              <p className="py-4 text-sm text-muted">No deliveries persisted yet.</p>
            ) : (
              <div className="divide-y divide-line rounded-md border border-line bg-surface">
                {recentBalls.map((ball) => (
                  <div
                    key={ball.seq}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-tabular w-12 text-xs font-semibold text-muted">
                        #{ball.seq}
                      </span>
                      <DeliveryChip ball={ball} size="sm" />
                      <span className="text-ink">
                        {ball.bowler} to {ball.batter}
                      </span>
                    </div>
                    <span className="font-tabular text-xs text-muted">
                      Ov {ball.over_number}.{ball.ball_in_over} · Innings{" "}
                      {ball.innings_number}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
