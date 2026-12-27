import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { Bell, BellOff, Radio, Sparkles, Wifi, WifiOff } from "lucide-react";
import { getTeamAbbreviation } from "../api/matches.js";
import { MatchSubNav, TeamCrest } from "../components/match/index.js";
import {
  Badge,
  EmptyState,
  ErrorState,
  LiveIndicator,
  RowSkeleton,
  ScoreSkeleton,
} from "../components/ui/index.js";
import { useMatchStream } from "../context/MatchStreamContext.jsx";
import {
  deriveBatters,
  deriveBowlers,
  deriveInningsScore,
  deriveRequiredRunRate,
} from "../utils/cricketStats.js";

function ConnectionBadge({ state }) {
  if (state === "live") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-accent">
        <Wifi className="h-3.5 w-3.5" />
        Stream Live
      </span>
    );
  }
  if (state === "reconnecting" || state === "connecting") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-warning">
        <Radio className="h-3.5 w-3.5 animate-pulse" />
        {state === "reconnecting" ? "Reconnecting…" : "Connecting…"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-danger">
      <WifiOff className="h-3.5 w-3.5" />
      Offline
    </span>
  );
}

function MomentumDot({ ball, isLatest = false }) {
  const label = ball.event_label || String(ball.total_runs ?? 0);
  const isWicket = Boolean(ball.is_wicket || label === "W");
  const isSix = label === "6" || ball.runs_off_bat === 6;
  const isFour = label === "4" || ball.runs_off_bat === 4;
  const isExtra =
    label.startsWith("WD") || label.startsWith("NB") || Boolean(ball.extra_type);

  let style = "border-line bg-surface text-ink";
  if (isWicket) style = "border-danger bg-danger text-bg font-bold";
  else if (isSix) style = "border-accent bg-accent text-bg font-bold";
  else if (isFour) style = "border-accent text-accent bg-accent/15 font-bold";
  else if (isExtra) style = "border-warning/70 text-warning bg-warning/10";
  else if (label === "0") style = "border-line bg-bg text-muted";

  return (
    <div
      className={`flex shrink-0 flex-col items-center gap-1 ${isLatest ? "kb-ball-enter" : ""}`}
      title={ball.commentary || `Seq #${ball.seq}`}
    >
      <span
        className={`flex h-9 w-9 items-center justify-center rounded-full border font-tabular text-xs transition-transform ${style} ${
          isLatest ? "ring-2 ring-accent/55 ring-offset-2 ring-offset-surface" : ""
        }`}
      >
        {label}
      </span>
      <span
        className={`font-tabular text-[10px] ${
          isLatest ? "font-semibold text-accent" : "text-muted"
        }`}
      >
        {ball.over_number}.{ball.ball_in_over}
      </span>
    </div>
  );
}

export default function LiveMatchPage() {
  const { id = "demo" } = useParams();
  const {
    match,
    balls,
    aiCommentary,
    inningsSummaries,
    loading,
    error,
    connectionState,
    lastSeq,
    scorePulse,
    lastEventKind,
    wicketAlertsEnabled,
    toggleWicketAlerts,
    retry,
  } = useMatchStream();

  const currentInningsNumber = match?.current_innings_number || 1;

  const currentInningsMeta = useMemo(() => {
    if (!match?.innings?.length) return null;
    return (
      match.innings.find((inn) => inn.innings_number === currentInningsNumber) ||
      match.innings[match.innings.length - 1]
    );
  }, [match, currentInningsNumber]);

  const currentInningsBalls = useMemo(() => {
    const filtered = balls.filter(
      (b) => Number(b.innings_number) === Number(currentInningsNumber)
    );
    return filtered.length > 0 ? filtered : balls;
  }, [balls, currentInningsNumber]);

  const derivedScore = useMemo(
    () => deriveInningsScore(currentInningsBalls),
    [currentInningsBalls]
  );

  const targetRuns = currentInningsMeta?.target_runs ?? null;
  const requiredRunRate = useMemo(
    () =>
      deriveRequiredRunRate({
        totalRuns: derivedScore.totalRuns,
        legalBalls: derivedScore.legalBalls,
        totalOvers: match?.total_overs || 20,
        targetRuns,
      }),
    [derivedScore, match, targetRuns]
  );

  const { current: currentBatters, strikerName } = useMemo(
    () => deriveBatters(currentInningsBalls),
    [currentInningsBalls]
  );

  const { current: currentBowler } = useMemo(
    () => deriveBowlers(currentInningsBalls),
    [currentInningsBalls]
  );

  const battingTeam =
    currentInningsMeta?.batting_team ||
    match?.scorecard?.batting_team ||
    match?.team_a ||
    "";
  const bowlingTeam =
    currentInningsMeta?.bowling_team ||
    match?.scorecard?.bowling_team ||
    match?.team_b ||
    "";

  const recentMomentum = useMemo(
    () => currentInningsBalls.slice(-18),
    [currentInningsBalls]
  );
  const timelineBalls = useMemo(() => [...balls].reverse().slice(0, 40), [balls]);

  if (loading) {
    return (
      <div className="space-y-8">
        <ScoreSkeleton />
        <MatchSubNav matchId={id} />
        <RowSkeleton count={6} />
      </div>
    );
  }

  if (error || !match) {
    return (
      <div className="space-y-6">
        <ErrorState
          title="Unable to open match centre"
          description={error || "Match not found."}
          onRetry={retry}
        />
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-fade-up">
      {/* SECTION 1: MATCH HEADER */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            {match.status === "live" ? (
              <LiveIndicator label="LIVE" />
            ) : (
              <Badge variant="muted">{match.status}</Badge>
            )}
            <span className="text-xs font-medium uppercase tracking-[0.14em] text-muted">
              {match.format} · {match.total_overs} ov · Innings{" "}
              {currentInningsNumber}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleWicketAlerts}
              aria-label={
                wicketAlertsEnabled
                  ? "Mute wicket notifications"
                  : "Enable wicket notifications"
              }
              title={
                wicketAlertsEnabled
                  ? "Wicket alerts on"
                  : "Notify on wickets"
              }
              className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px] font-medium transition-colors ${
                wicketAlertsEnabled
                  ? "border-accent/50 bg-accent/12 text-accent"
                  : "border-line bg-surface text-muted hover:text-ink"
              }`}
            >
              {wicketAlertsEnabled ? (
                <Bell className="h-3 w-3" />
              ) : (
                <BellOff className="h-3 w-3" />
              )}
              <span className="hidden sm:inline">Wickets</span>
            </button>
            <ConnectionBadge state={connectionState} />
            <span className="font-tabular hidden text-[11px] text-muted sm:inline">
              seq #{lastSeq}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <TeamCrest name={battingTeam} size="sm" highlight />
            <h1 className="font-display text-lg font-bold text-ink sm:text-2xl">
              {match.title || `${match.team_a} vs ${match.team_b}`}
            </h1>
          </div>
          {match.venue && (
            <p className="text-xs text-muted">{match.venue}</p>
          )}
        </div>
      </header>

      {/* SECTION 2: HERO SCOREBOARD */}
      <section className="border-b border-line pb-7">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
              {getTeamAbbreviation(battingTeam)} · {battingTeam} batting
            </p>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1">
              <p
                aria-live="polite"
                aria-atomic="true"
                className={`score-hero text-6xl font-bold transition-colors duration-300 sm:text-8xl ${
                  lastEventKind === "wicket"
                    ? "kb-score-wicket text-danger"
                    : lastEventKind === "six"
                      ? "kb-score-six text-accent"
                      : scorePulse
                        ? "text-accent"
                        : "text-ink"
                }`}
              >
                {derivedScore.totalRuns}/{derivedScore.wickets}
              </p>
              <p className="font-display font-tabular text-2xl font-semibold text-muted sm:text-3xl">
                {derivedScore.overs}{" "}
                <span className="text-base font-normal">
                  / {match.total_overs}
                </span>
              </p>
            </div>
            <p className="mt-2 text-xs text-muted">
              vs {bowlingTeam} ({getTeamAbbreviation(bowlingTeam)}) ·{" "}
              <span className="font-tabular">{derivedScore.extras} extras</span>
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 border-t border-line pt-4 sm:border-l sm:border-t-0 sm:pl-8 sm:pt-0">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                CRR
              </p>
              <p className="font-display font-tabular mt-0.5 text-2xl font-bold text-ink">
                {derivedScore.runRate.toFixed(2)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                {targetRuns != null ? "Target" : "Legal"}
              </p>
              <p className="font-display font-tabular mt-0.5 text-2xl font-bold text-ink">
                {targetRuns != null ? targetRuns : derivedScore.legalBalls}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                {requiredRunRate != null ? "RRR" : "Innings"}
              </p>
              <p className="font-display font-tabular mt-0.5 text-2xl font-bold text-accent">
                {requiredRunRate != null
                  ? requiredRunRate.toFixed(2)
                  : currentInningsNumber}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 7: MATCH NAVIGATION */}
      <MatchSubNav matchId={match.id} />

      {/* G2: AI Innings Summary (3 highlights) */}
      {inningsSummaries && inningsSummaries.length > 0 && (
        <section className="rounded-md border border-accent/35 bg-accent/6 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
              <Sparkles className="h-3.5 w-3.5" />
              Innings {inningsSummaries[0].innings_number} AI Summary
            </span>
            <span className="font-tabular text-xs font-semibold text-ink">
              {inningsSummaries[0].batting_team}{" "}
              {inningsSummaries[0].total_runs}/{inningsSummaries[0].wickets} (
              {inningsSummaries[0].overs} ov)
            </span>
          </div>
          <ul className="mt-3 space-y-1.5 text-sm text-ink/90">
            {inningsSummaries[0].highlights.map((line, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* SECTION 3: LIVE MATCH MOMENTUM */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            Live Momentum
          </h2>
          <span className="font-tabular text-[11px] text-muted">
            Recent {recentMomentum.length} deliveries
          </span>
        </div>

        {recentMomentum.length === 0 ? (
          <p className="rounded-md border border-dashed border-line py-6 text-center text-sm text-muted">
            Waiting for the first delivery…
          </p>
        ) : (
          <div className="kb-scroll flex items-center gap-2.5 overflow-x-auto rounded-md border border-line bg-surface px-4 py-3.5">
            {recentMomentum.map((ball, idx) => (
              <MomentumDot
                key={ball.seq}
                ball={ball}
                isLatest={idx === recentMomentum.length - 1}
              />
            ))}
          </div>
        )}
      </section>

      {/* SECTION 4 & 5: CURRENT BATTERS & BOWLER */}
      <section className="grid gap-6 lg:grid-cols-12">
        {/* Current Batters */}
        <div className="space-y-3 lg:col-span-7">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            Current Batters
          </h2>
          <div className="overflow-x-auto rounded-md border border-line bg-surface">
            <table className="w-full min-w-[320px] text-left text-sm">
              <thead className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Batter</th>
                  <th className="px-3 py-2.5 text-right font-semibold">R</th>
                  <th className="px-3 py-2.5 text-right font-semibold">B</th>
                  <th className="px-3 py-2.5 text-right font-semibold">4s</th>
                  <th className="px-3 py-2.5 text-right font-semibold">6s</th>
                  <th className="px-4 py-2.5 text-right font-semibold">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-tabular">
                {currentBatters.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-muted">
                      No batting data yet
                    </td>
                  </tr>
                ) : (
                  currentBatters.map((batter) => {
                    const isStriker = batter.name === strikerName && !batter.isOut;
                    return (
                      <tr
                        key={batter.name}
                        className={isStriker ? "bg-elevated/60" : ""}
                      >
                        <td className="px-4 py-3 font-sans font-medium text-ink">
                          <span className="inline-flex items-center gap-2">
                            {isStriker && (
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-accent"
                                title="On strike"
                              />
                            )}
                            {batter.name}
                            {isStriker && (
                              <span className="text-accent">*</span>
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-ink">
                          {batter.runs}
                        </td>
                        <td className="px-3 py-3 text-right text-muted">
                          {batter.balls}
                        </td>
                        <td className="px-3 py-3 text-right text-muted">
                          {batter.fours}
                        </td>
                        <td className="px-3 py-3 text-right text-muted">
                          {batter.sixes}
                        </td>
                        <td className="px-4 py-3 text-right text-ink">
                          {batter.strikeRate.toFixed(1)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Current Bowler */}
        <div className="space-y-3 lg:col-span-5">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            Current Bowler
          </h2>
          <div className="overflow-x-auto rounded-md border border-line bg-surface">
            <table className="w-full min-w-[290px] text-left text-sm">
              <thead className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Bowler</th>
                  <th className="px-2.5 py-2.5 text-right font-semibold">O</th>
                  <th className="px-2.5 py-2.5 text-right font-semibold">M</th>
                  <th className="px-2.5 py-2.5 text-right font-semibold">R</th>
                  <th className="px-2.5 py-2.5 text-right font-semibold">W</th>
                  <th className="px-4 py-2.5 text-right font-semibold">ECON</th>
                </tr>
              </thead>
              <tbody className="font-tabular">
                {!currentBowler ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-muted">
                      No bowling data yet
                    </td>
                  </tr>
                ) : (
                  <tr>
                    <td className="px-4 py-3 font-sans font-medium text-ink">
                      {currentBowler.name}
                    </td>
                    <td className="px-2.5 py-3 text-right text-muted">
                      {currentBowler.overs}
                    </td>
                    <td className="px-2.5 py-3 text-right text-muted">
                      {currentBowler.maidens}
                    </td>
                    <td className="px-2.5 py-3 text-right text-ink">
                      {currentBowler.runs}
                    </td>
                    <td className="px-2.5 py-3 text-right font-semibold text-accent">
                      {currentBowler.wickets}
                    </td>
                    <td className="px-4 py-3 text-right text-ink">
                      {currentBowler.economy.toFixed(2)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* SECTION 6: COMMENTARY TIMELINE */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <h2 className="font-display text-xl font-bold text-ink">
            Ball-by-Ball Commentary
          </h2>
          <span className="font-tabular text-xs text-muted">
            {balls.length} deliveries recorded
          </span>
        </div>

        {timelineBalls.length === 0 ? (
          <EmptyState
            icon={Radio}
            title="No commentary yet"
            description="Deliveries will stream here automatically in real time."
          />
        ) : (
          <div className="divide-y divide-line border-b border-line">
            {timelineBalls.map((ball) => {
              const aiLine = aiCommentary[ball.seq];
              const isWicket = Boolean(ball.is_wicket);
              const isBoundary =
                ball.runs_off_bat === 4 || ball.runs_off_bat === 6;

              return (
                <article
                  key={ball.seq}
                  className="flex gap-3.5 py-4 sm:gap-5"
                >
                  <div className="flex w-12 shrink-0 flex-col items-center gap-1.5 pt-0.5">
                    <span className="font-tabular text-xs font-semibold text-muted">
                      {ball.over_number}.{ball.ball_in_over}
                    </span>
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-sm border font-tabular text-xs font-bold ${
                        isWicket
                          ? "border-danger bg-danger text-bg"
                          : isBoundary
                            ? "border-accent bg-accent text-bg"
                            : ball.extra_type
                              ? "border-warning/60 bg-warning/10 text-warning"
                              : "border-line bg-surface text-ink"
                      }`}
                    >
                      {ball.event_label || ball.total_runs}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-ink">
                        {ball.bowler} to {ball.batter}
                      </span>
                      <Badge variant="muted">
                        {ball.total_runs}{" "}
                        {ball.total_runs === 1 ? "run" : "runs"}
                        {ball.extra_type ? ` · ${ball.extra_type}` : ""}
                      </Badge>
                      {isWicket && (
                        <Badge variant="danger">
                          OUT · {ball.wicket_type || "wicket"}
                        </Badge>
                      )}
                    </div>

                    <p className="text-sm leading-relaxed text-ink/90">
                      {ball.commentary ||
                        `${ball.runs_off_bat} off the bat, ${ball.extra_runs} extras.`}
                    </p>

                    {aiLine && (
                      <div className="rounded-md border border-accent/25 bg-accent/5 px-3 py-2">
                        <p className="mb-0.5 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">
                          <Sparkles className="h-3 w-3" />
                          AI Commentary
                        </p>
                        <p className="text-xs leading-relaxed text-ink/90">
                          {aiLine}
                        </p>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
