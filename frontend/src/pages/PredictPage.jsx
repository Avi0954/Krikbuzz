import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  CheckCircle2,
  Lock,
  Target,
  Trophy,
} from "lucide-react";
import { fetchLeaderboard, submitOverPrediction } from "../api/matches.js";
import { MatchSubNav } from "../components/match/index.js";
import {
  Badge,
  Button,
  ErrorState,
  LiveIndicator,
  RowSkeleton,
  ScoreSkeleton,
} from "../components/ui/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { useMatchStream } from "../context/MatchStreamContext.jsx";
import { deriveInningsScore } from "../utils/cricketStats.js";

const BUCKETS = [
  { value: "0-5", label: "0–5", subtitle: "Tight over" },
  { value: "6-10", label: "6–10", subtitle: "Steady flow" },
  { value: "11+", label: "11+", subtitle: "Big over" },
];

function getHistoryKey(userId, matchId) {
  return `krikbuzz_pred_history_${userId}_${matchId}`;
}

function readLocalHistory(userId, matchId) {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(getHistoryKey(userId, matchId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export default function PredictPage() {
  const { id = "demo" } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const { match, balls, loading, error, retry } = useMatchStream();

  const [selectedBucket, setSelectedBucket] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [history, setHistory] = useState(() => readLocalHistory(user?.id, id));
  const [userRankEntry, setUserRankEntry] = useState(null);

  useEffect(() => {
    setHistory(readLocalHistory(user?.id, id));
  }, [user?.id, id]);

  const loadRank = useCallback(async () => {
    if (!user?.id) return;
    try {
      const data = await fetchLeaderboard(id);
      const mine = (data?.entries || []).find((e) => e.user_id === user.id) || null;
      setUserRankEntry(mine);
    } catch {
      // Non-blocking secondary info
    }
  }, [id, user?.id]);

  useEffect(() => {
    loadRank();
  }, [loadRank, balls.length]);

  const currentInningsNumber = match?.current_innings_number || 1;
  const currentInningsBalls = useMemo(
    () =>
      balls.filter(
        (b) => Number(b.innings_number) === Number(currentInningsNumber)
      ),
    [balls, currentInningsNumber]
  );

  const score = useMemo(
    () => deriveInningsScore(currentInningsBalls),
    [currentInningsBalls]
  );

  const currentOverDisplay = Math.floor(score.legalBalls / 6) + 1;
  const targetOver = Math.min(match?.total_overs || 20, currentOverDisplay + 1);

  const existingForTarget = useMemo(
    () =>
      history.find(
        (h) =>
          Number(h.innings) === Number(currentInningsNumber) &&
          Number(h.over) === Number(targetOver)
      ) || null,
    [history, currentInningsNumber, targetOver]
  );

  // Check if any delivery already exists for targetOver (1-indexed -> ball.over_number == targetOver - 1).
  const isTargetLocked = useMemo(
    () =>
      currentInningsBalls.some(
        (b) => Number(b.over_number) === Number(targetOver - 1)
      ) || (match && targetOver > match.total_overs),
    [currentInningsBalls, targetOver, match]
  );

  const controlsDisabled =
    submitting || Boolean(existingForTarget) || isTargetLocked;

  const handleSubmit = async () => {
    if (!selectedBucket || controlsDisabled) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const saved = await submitOverPrediction(id, {
        innings: currentInningsNumber,
        over: targetOver,
        bucket: selectedBucket,
      });
      const updated = [saved, ...history.filter((h) => h.id !== saved.id)];
      setHistory(updated);
      if (user?.id) {
        localStorage.setItem(getHistoryKey(user.id, id), JSON.stringify(updated));
      }
      setSelectedBucket(null);
      toast.success(`Locked in ${saved.bucket} runs for Over ${saved.over}`);
    } catch (err) {
      setSubmitError(err.message || "Could not submit prediction.");
      toast.error(err.message || "Prediction rejected");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-8">
        <ScoreSkeleton />
        <MatchSubNav matchId={id} />
        <RowSkeleton count={4} />
      </div>
    );
  }

  if (error || !match) {
    return (
      <ErrorState
        title="Unable to load predictions"
        description={error || "Match not found."}
        onRetry={retry}
      />
    );
  }

  return (
    <div className="space-y-8 animate-fade-up">
      {/* 1. Match context header */}
      <header className="space-y-4 border-b border-line pb-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <LiveIndicator label="LIVE" />
            <span className="text-xs font-medium uppercase tracking-[0.14em] text-muted">
              Innings {currentInningsNumber} · Over Prediction
            </span>
          </div>
          {userRankEntry && (
            <Link to={`/match/${encodeURIComponent(id)}/leaderboard`}>
              <Badge variant="accent">
                Rank #{userRankEntry.rank} · {userRankEntry.total_points} pts
              </Badge>
            </Link>
          )}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-baseline gap-4">
            <p className="score-hero text-5xl font-bold text-ink sm:text-6xl">
              {score.totalRuns}/{score.wickets}
            </p>
            <p className="font-display font-tabular text-xl font-semibold text-muted">
              {score.overs} ov
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Predicting
            </p>
            <p className="font-display font-tabular text-2xl font-bold text-accent">
              Over {targetOver}
            </p>
          </div>
        </div>
      </header>

      <MatchSubNav matchId={match.id} />

      {/* 2 & 3. Prediction hero & bucket selector */}
      <section className="rounded-md border border-line bg-surface p-5 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            <Target className="h-3.5 w-3.5" />
            Innings {currentInningsNumber} · Over {targetOver}
          </span>
          {existingForTarget ? (
            <Badge variant="accent">
              <CheckCircle2 className="h-3 w-3" />
              Submitted
            </Badge>
          ) : isTargetLocked ? (
            <Badge variant="danger">
              <Lock className="h-3 w-3" />
              Locked
            </Badge>
          ) : (
            <Badge variant="warning">Open</Badge>
          )}
        </div>

        <h1 className="mt-4 font-display text-2xl font-bold text-ink sm:text-4xl">
          How many runs will come in the next over?
        </h1>
        <p className="mt-2 text-sm text-muted">
          Lock your call before the first delivery of Over {targetOver}. Includes
          extras.
        </p>

        {/* Three large one-hand friendly bucket buttons */}
        <div className="mt-7 grid gap-3 sm:grid-cols-3">
          {BUCKETS.map((b) => {
            const isSelected =
              existingForTarget?.bucket === b.value ||
              (!existingForTarget && selectedBucket === b.value);
            return (
              <button
                key={b.value}
                type="button"
                disabled={controlsDisabled}
                onClick={() => setSelectedBucket(b.value)}
                className={`group flex min-h-[104px] flex-col items-center justify-center rounded-md border px-4 py-5 transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${
                  isSelected
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-line bg-elevated text-ink hover:border-muted/60"
                }`}
              >
                <span className="font-display font-tabular text-3xl font-bold">
                  {b.label}
                </span>
                <span className="mt-1 text-xs uppercase tracking-wider text-muted">
                  {b.subtitle}
                </span>
              </button>
            );
          })}
        </div>

        {submitError && (
          <p className="mt-4 rounded-md border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            {submitError}
          </p>
        )}

        {existingForTarget ? (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-md border border-accent/35 bg-accent/8 px-4 py-3 text-sm">
            <span className="text-ink">
              Locked in <strong className="text-accent">{existingForTarget.bucket} runs</strong>{" "}
              for Over {existingForTarget.over}. Points are awarded automatically
              once the over finishes.
            </span>
            <Link to={`/match/${encodeURIComponent(id)}/leaderboard`}>
              <Button variant="secondary" size="sm">
                <Trophy className="h-3.5 w-3.5 text-accent" />
                Leaderboard
              </Button>
            </Link>
          </div>
        ) : (
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button
              size="lg"
              fullWidth
              className="sm:w-auto"
              loading={submitting}
              disabled={!selectedBucket || controlsDisabled}
              onClick={handleSubmit}
            >
              {isTargetLocked
                ? "Over Locked"
                : selectedBucket
                  ? `Submit Prediction (${selectedBucket})`
                  : "Select a Runs Bucket"}
            </Button>
            <span className="text-xs text-muted">
              One prediction per innings per over · Server-enforced lock
            </span>
          </div>
        )}
      </section>

      {/* 5. Scoring explanation */}
      <section className="grid gap-3 border-y border-line py-5 sm:grid-cols-3">
        <div className="flex items-baseline justify-between sm:flex-col sm:gap-1">
          <span className="text-xs uppercase tracking-wider text-muted">
            Exact bucket
          </span>
          <span className="font-display font-tabular text-2xl font-bold text-accent">
            10 pts
          </span>
        </div>
        <div className="flex items-baseline justify-between sm:flex-col sm:gap-1">
          <span className="text-xs uppercase tracking-wider text-muted">
            Adjacent bucket
          </span>
          <span className="font-display font-tabular text-2xl font-bold text-ink">
            3 pts
          </span>
        </div>
        <div className="flex items-baseline justify-between sm:flex-col sm:gap-1">
          <span className="text-xs uppercase tracking-wider text-muted">
            Other bucket
          </span>
          <span className="font-display font-tabular text-2xl font-bold text-muted">
            0 pts
          </span>
        </div>
      </section>

      {/* 4. Session prediction history */}
      <section className="space-y-3">
        <div className="flex items-center justify-between border-b border-line pb-2">
          <h2 className="font-display text-lg font-bold text-ink">
            Your Predictions
          </h2>
          {userRankEntry && (
            <span className="font-tabular text-xs text-muted">
              Total awarded: {userRankEntry.total_points} pts ·{" "}
              {userRankEntry.correct_predictions}/{userRankEntry.total_predictions} exact
            </span>
          )}
        </div>

        {history.length === 0 ? (
          <p className="py-6 text-sm text-muted">
            No predictions submitted from this browser yet. Your official scored
            totals always appear on the leaderboard.
          </p>
        ) : (
          <div className="divide-y divide-line rounded-md border border-line bg-surface">
            {history.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium text-ink">
                    Innings {item.innings} · Over {item.over}
                  </p>
                  <p className="text-xs text-muted">
                    Pick:{" "}
                    <span className="font-tabular font-semibold text-ink">
                      {item.bucket} runs
                    </span>
                  </p>
                </div>
                <Badge
                  variant={item.is_resolved ? "accent" : "warning"}
                  className={item.is_resolved ? "kb-ball-enter" : ""}
                >
                  {item.is_resolved ? `${item.points_awarded} pts` : "Pending over"}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
