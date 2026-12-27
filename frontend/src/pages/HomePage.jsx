import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  MessageSquare,
  Radio,
  Sparkles,
  Target,
  Trophy,
} from "lucide-react";
import {
  fetchLeaderboard,
  fetchMatchBalls,
  fetchMatches,
  getTeamAbbreviation,
} from "../api/matches.js";
import { DeliveryChip, TeamCrest } from "../components/match/index.js";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LiveIndicator,
  RowSkeleton,
  ScoreSkeleton,
  SectionHeader,
} from "../components/ui/index.js";

function computeInsightsFromBalls(balls = []) {
  if (!balls.length) {
    return {
      latestBall: null,
      recentBalls: [],
      topScorer: null,
      momentumRuns: 0,
      momentumWickets: 0,
      momentumLabel: "Awaiting first delivery",
      highlights: [],
    };
  }

  const latestBall = balls[balls.length - 1];
  const recentBalls = balls.slice(-12);

  // Top scorer strictly computed from persisted deliveries.
  const batterMap = new Map();
  for (const ball of balls) {
    const prev = batterMap.get(ball.batter) || {
      name: ball.batter,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
    };
    prev.runs += ball.runs_off_bat || 0;
    if (ball.is_legal_delivery) prev.balls += 1;
    if (ball.runs_off_bat === 4) prev.fours += 1;
    if (ball.runs_off_bat === 6) prev.sixes += 1;
    batterMap.set(ball.batter, prev);
  }
  const topScorer = [...batterMap.values()].sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls
  )[0];

  // Momentum derived from the last 12 deliveries.
  const momentumRuns = recentBalls.reduce((sum, b) => sum + (b.total_runs || 0), 0);
  const momentumWickets = recentBalls.filter((b) => b.is_wicket).length;
  let momentumLabel = "Balanced contest";
  if (momentumWickets >= 2) momentumLabel = "Bowling surge";
  else if (momentumRuns >= 18) momentumLabel = "Batting dominance";
  else if (momentumRuns >= 12) momentumLabel = "Positive scoring rate";

  const highlights = [...balls]
    .reverse()
    .filter((b) => b.is_wicket || b.runs_off_bat >= 4)
    .slice(0, 4);

  return {
    latestBall,
    recentBalls,
    topScorer,
    momentumRuns,
    momentumWickets,
    momentumLabel,
    highlights,
  };
}

function MatchListRow({ match }) {
  const isLive = match.status === "live";
  const sc = match.scorecard;

  return (
    <Link
      to={`/match/${encodeURIComponent(match.id)}`}
      className="group flex flex-col gap-4 border-b border-line py-5 transition-colors hover:bg-surface/60 sm:flex-row sm:items-center sm:justify-between sm:px-3"
    >
      <div className="flex items-center gap-4">
        <div className="flex -space-x-2">
          <TeamCrest
            name={match.team_a}
            size="sm"
            highlight={sc?.batting_team === match.team_a}
          />
          <TeamCrest
            name={match.team_b}
            size="sm"
            highlight={sc?.batting_team === match.team_b}
          />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display text-base font-semibold text-ink">
              {match.team_a} vs {match.team_b}
            </span>
            {isLive ? (
              <LiveIndicator label="LIVE" />
            ) : (
              <Badge variant={match.status === "completed" ? "muted" : "warning"}>
                {match.status}
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted">
            {match.format} · {match.total_overs} overs
            {match.venue ? ` · ${match.venue}` : ""}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-6 sm:justify-end">
        {sc ? (
          <div className="text-left sm:text-right">
            <p className="font-display font-tabular text-xl font-bold text-ink">
              {sc.total_runs}/{sc.wickets}{" "}
              <span className="text-xs font-normal text-muted">
                ({sc.overs} ov)
              </span>
            </p>
            <p className="font-tabular text-xs text-muted">
              RR {Number(sc.run_rate).toFixed(2)}
            </p>
          </div>
        ) : (
          <span className="text-xs text-muted">No deliveries yet</span>
        )}
        <ArrowRight className="h-4 w-4 shrink-0 text-muted transition-transform group-hover:translate-x-1 group-hover:text-accent" />
      </div>
    </Link>
  );
}

export default function HomePage() {
  const [matches, setMatches] = useState([]);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    setError(null);
    try {
      const matchList = await fetchMatches();
      const safeMatches = Array.isArray(matchList) ? matchList : [];
      setMatches(safeMatches);

      const featured =
        safeMatches.find((m) => m.id === "demo") ||
        safeMatches.find((m) => m.status === "live") ||
        safeMatches[0];

      if (featured) {
        const [ballsRes, lbRes] = await Promise.allSettled([
          fetchMatchBalls(featured.id, 0),
          fetchLeaderboard(featured.id),
        ]);
        if (ballsRes.status === "fulfilled") {
          setBalls(ballsRes.value?.balls || []);
        }
        if (lbRes.status === "fulfilled") {
          setLeaderboard(lbRes.value?.entries || []);
        }
      } else {
        setBalls([]);
        setLeaderboard([]);
      }
    } catch (err) {
      setError(err.message || "Could not load match data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(true);
    const interval = window.setInterval(() => loadData(false), 5000);
    return () => window.clearInterval(interval);
  }, [loadData]);

  const featuredMatch = useMemo(
    () =>
      matches.find((m) => m.id === "demo") ||
      matches.find((m) => m.status === "live") ||
      matches[0] ||
      null,
    [matches]
  );

  const grouped = useMemo(() => {
    return {
      live: matches.filter((m) => m.status === "live"),
      upcoming: matches.filter((m) => m.status === "scheduled"),
      completed: matches.filter((m) => m.status === "completed"),
    };
  }, [matches]);

  const insights = useMemo(() => computeInsightsFromBalls(balls), [balls]);
  const featuredId = featuredMatch?.id || "demo";
  const sc = featuredMatch?.scorecard || null;
  const battingTeam = sc?.batting_team || featuredMatch?.team_a || "";
  const bowlingTeam = sc?.bowling_team || featuredMatch?.team_b || "";
  const nextOver = sc ? Math.floor(sc.legal_balls / 6) + 2 : 1;

  if (loading) {
    return (
      <div className="space-y-12">
        <ScoreSkeleton />
        <RowSkeleton count={4} />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorState
        title="Broadcast feed unavailable"
        description={error}
        onRetry={() => loadData(true)}
      />
    );
  }

  return (
    <div className="space-y-14 animate-fade-up">
      {/* SECTION 2: HERO LIVE MATCH */}
      {featuredMatch ? (
        <section className="border-b border-line pb-10">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-8">
              <div className="flex flex-wrap items-center gap-3">
                {featuredMatch.status === "live" ? (
                  <LiveIndicator label="LIVE NOW" />
                ) : (
                  <Badge variant="muted">{featuredMatch.status}</Badge>
                )}
                <span className="text-xs font-medium uppercase tracking-[0.14em] text-muted">
                  {featuredMatch.format} · Innings{" "}
                  {featuredMatch.current_innings_number}
                  {featuredMatch.venue ? ` · ${featuredMatch.venue}` : ""}
                </span>
              </div>

              {/* Matchup header */}
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-3">
                  <TeamCrest
                    name={battingTeam}
                    size="md"
                    highlight={featuredMatch.status === "live"}
                  />
                  <div>
                    <p className="font-display text-lg font-bold text-ink sm:text-xl">
                      {battingTeam}
                    </p>
                    <p className="text-[11px] font-semibold uppercase tracking-widest text-accent">
                      {getTeamAbbreviation(battingTeam)} · Batting
                    </p>
                  </div>
                </div>

                <span className="font-display text-sm font-semibold text-muted">
                  VS
                </span>

                <div className="flex items-center gap-3">
                  <TeamCrest name={bowlingTeam} size="md" />
                  <div>
                    <p className="font-display text-lg font-semibold text-ink/85 sm:text-xl">
                      {bowlingTeam}
                    </p>
                    <p className="text-[11px] uppercase tracking-widest text-muted">
                      {getTeamAbbreviation(bowlingTeam)} · Bowling
                    </p>
                  </div>
                </div>
              </div>

              {/* Oversized broadcast scoreboard */}
              <div className="mt-7 flex flex-wrap items-baseline gap-x-6 gap-y-2">
                <p className="score-hero text-6xl font-bold text-ink sm:text-8xl">
                  {sc ? `${sc.total_runs}/${sc.wickets}` : "0/0"}
                </p>
                <div className="space-y-1">
                  <p className="font-display font-tabular text-2xl font-semibold text-accent sm:text-3xl">
                    {sc ? sc.overs : "0.0"}{" "}
                    <span className="text-base font-normal text-muted">
                      / {featuredMatch.total_overs} ov
                    </span>
                  </p>
                  <p className="font-tabular text-xs uppercase tracking-wider text-muted">
                    Run Rate {sc ? Number(sc.run_rate).toFixed(2) : "0.00"}
                    {sc?.target_runs ? ` · Target ${sc.target_runs}` : ""}
                  </p>
                </div>
              </div>

              {/* Recent ball-by-ball ribbon */}
              {insights.recentBalls.length > 0 && (
                <div className="mt-6 flex flex-wrap items-center gap-1.5">
                  <span className="mr-2 text-[11px] font-semibold uppercase tracking-widest text-muted">
                    Last {insights.recentBalls.length}
                  </span>
                  {insights.recentBalls.slice(-8).map((ball) => (
                    <DeliveryChip key={ball.seq} ball={ball} size="sm" />
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-4 border-t border-line pt-6 lg:col-span-4 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                  Status
                </p>
                <p className="mt-1 font-display text-lg font-semibold text-ink">
                  {featuredMatch.winner
                    ? `Prev Result: ${featuredMatch.winner}`
                    : featuredMatch.status === "live"
                      ? "In play — live feed active"
                      : featuredMatch.status}
                </p>
                {sc && (
                  <p className="font-tabular mt-1 text-xs text-muted">
                    {sc.extras} extras · {sc.legal_balls} legal balls · seq #
                    {featuredMatch.latest_seq}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2.5">
                <Link to={`/match/${encodeURIComponent(featuredId)}`} className="flex-1 sm:flex-none">
                  <Button size="lg" className="w-full">
                    View Match Centre
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link to={`/match/${encodeURIComponent(featuredId)}/scorecard`}>
                  <Button variant="secondary" size="lg">
                    Scorecard
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <EmptyState
          icon={Radio}
          title="No matches available"
          description="No live, upcoming, or completed matches were returned by the backend yet."
        />
      )}

      {/* SECTION 3: MATCH DISCOVERY */}
      <section className="space-y-6">
        <SectionHeader
          eyebrow="Match Discovery"
          title="Around the grounds"
          description="All fixtures returned from the live database."
        />

        {matches.length === 0 ? (
          <EmptyState
            icon={Radio}
            title="No fixtures scheduled"
            description="Once matches are created in PostgreSQL, they will appear here automatically."
          />
        ) : (
          <div className="space-y-8">
            {grouped.live.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
                  Live ({grouped.live.length})
                </p>
                <div className="border-t border-line">
                  {grouped.live.map((m) => (
                    <MatchListRow key={m.id} match={m} />
                  ))}
                </div>
              </div>
            )}
            {grouped.upcoming.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                  Upcoming ({grouped.upcoming.length})
                </p>
                <div className="border-t border-line">
                  {grouped.upcoming.map((m) => (
                    <MatchListRow key={m.id} match={m} />
                  ))}
                </div>
              </div>
            )}
            {grouped.completed.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                  Completed ({grouped.completed.length})
                </p>
                <div className="border-t border-line">
                  {grouped.completed.map((m) => (
                    <MatchListRow key={m.id} match={m} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* SECTION 4: MATCH INSIGHTS */}
      <section className="space-y-6">
        <SectionHeader
          eyebrow="Match Insights"
          title="Live broadcast pulse"
          description="Derived strictly from persisted deliveries of the featured match."
          action={
            featuredMatch ? (
              <Link to={`/match/${encodeURIComponent(featuredId)}/ask`}>
                <Button variant="secondary" size="sm">
                  <Sparkles className="h-3.5 w-3.5 text-accent" />
                  Ask the Match
                </Button>
              </Link>
            ) : null
          }
        />

        {!insights.latestBall ? (
          <EmptyState
            icon={Activity}
            title="Waiting for deliveries"
            description="Insights will populate as soon as deliveries are recorded."
          />
        ) : (
          <div className="grid gap-6 border-y border-line py-6 md:grid-cols-12">
            {/* Latest commentary */}
            <div className="space-y-2 md:col-span-5 md:border-r md:border-line md:pr-6">
              <div className="flex items-center gap-2">
                <Badge variant="accent">Latest Ball #{insights.latestBall.seq}</Badge>
                <DeliveryChip ball={insights.latestBall} size="sm" />
              </div>
              <p className="font-display text-lg font-medium leading-snug text-ink">
                {insights.latestBall.commentary ||
                  `${insights.latestBall.bowler} to ${insights.latestBall.batter}`}
              </p>
              <p className="text-xs text-muted">
                {insights.latestBall.bowler} to {insights.latestBall.batter}
              </p>
            </div>

            {/* Top scorer */}
            <div className="space-y-1 md:col-span-3 md:border-r md:border-line md:pr-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                Top Scorer
              </p>
              {insights.topScorer ? (
                <>
                  <p className="font-display text-xl font-bold text-ink">
                    {insights.topScorer.name}
                  </p>
                  <p className="font-tabular text-2xl font-bold text-accent">
                    {insights.topScorer.runs}{" "}
                    <span className="text-xs font-normal text-muted">
                      ({insights.topScorer.balls}b · {insights.topScorer.fours}×4 ·{" "}
                      {insights.topScorer.sixes}×6)
                    </span>
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted">No batting stats yet</p>
              )}
            </div>

            {/* Momentum & highlights */}
            <div className="space-y-3 md:col-span-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                  Recent Momentum (last {insights.recentBalls.length} balls)
                </p>
                <p className="mt-1 font-display text-lg font-semibold text-ink">
                  {insights.momentumLabel}
                </p>
                <p className="font-tabular text-xs text-muted">
                  {insights.momentumRuns} runs · {insights.momentumWickets} wickets
                </p>
              </div>
              {insights.highlights.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {insights.highlights.map((h) => (
                    <DeliveryChip key={`hl-${h.seq}`} ball={h} size="sm" />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* SECTION 5: FAN ENGAGEMENT */}
      <section className="space-y-6">
        <SectionHeader
          eyebrow="Fan Engagement"
          title="Play along live"
          description="Compete on over predictions and join the moderated match lounge."
        />

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Mini leaderboard preview */}
          <div className="rounded-md border border-line bg-surface p-5 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-accent" />
                <h3 className="font-display text-base font-semibold text-ink">
                  Top Predictors
                </h3>
              </div>
              <Link
                to={`/match/${encodeURIComponent(featuredId)}/leaderboard`}
                className="text-xs font-semibold uppercase tracking-wider text-accent hover:underline"
              >
                Full Board
              </Link>
            </div>

            {leaderboard.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">
                No scored predictions yet. Be the first on the board.
              </p>
            ) : (
              <div className="divide-y divide-line">
                {leaderboard.slice(0, 5).map((entry) => (
                  <div
                    key={entry.user_id}
                    className="flex items-center justify-between py-3 text-sm"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-tabular w-5 text-xs font-semibold text-muted">
                        #{entry.rank}
                      </span>
                      <span className="font-medium text-ink">{entry.name}</span>
                    </div>
                    <span className="font-tabular font-semibold text-accent">
                      {entry.total_points} pts
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Prediction CTA */}
          <div className="flex flex-col justify-between rounded-md border border-line bg-surface p-5 lg:col-span-4">
            <div className="space-y-2">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded border border-accent/40 bg-accent/10 text-accent">
                <Target className="h-4 w-4" />
              </div>
              <h3 className="font-display text-xl font-bold text-ink">
                Call Over {nextOver}
              </h3>
              <p className="text-sm text-muted">
                Pick 0-5, 6-10, or 11+ runs before the first ball. Exact calls
                earn 10 pts, adjacent earn 3 pts.
              </p>
            </div>
            <div className="mt-6">
              <Link to={`/match/${encodeURIComponent(featuredId)}/predict`}>
                <Button fullWidth>
                  Make Prediction
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>

          {/* Fan Lounge CTA */}
          <div className="flex flex-col justify-between rounded-md border border-line bg-surface p-5 lg:col-span-3">
            <div className="space-y-2">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded border border-line bg-elevated text-ink">
                <MessageSquare className="h-4 w-4" />
              </div>
              <h3 className="font-display text-xl font-bold text-ink">
                Fan Zone
              </h3>
              <p className="text-sm text-muted">
                React ball-by-ball in the Gemini-moderated live discussion room.
              </p>
            </div>
            <div className="mt-6">
              <Link to={`/match/${encodeURIComponent(featuredId)}/fans`}>
                <Button variant="secondary" fullWidth>
                  Join Discussion
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
