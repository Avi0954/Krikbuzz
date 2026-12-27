import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { LayoutGrid, Trophy } from "lucide-react";
import { DeliveryChip, MatchSubNav, TeamCrest } from "../components/match/index.js";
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
  deriveDismissalsMap,
  deriveExtrasBreakdown,
  deriveFallOfWickets,
  deriveInningsScore,
  deriveOverByOver,
} from "../utils/cricketStats.js";

export default function ScorecardPage() {
  const { id = "demo" } = useParams();
  const { match, balls, loading, error, retry } = useMatchStream();
  const [selectedInnings, setSelectedInnings] = useState(null);

  const inningsNumbers = useMemo(() => {
    const set = new Set();
    for (const inn of match?.innings || []) {
      set.add(Number(inn.innings_number));
    }
    for (const b of balls) {
      if (b.innings_number != null) set.add(Number(b.innings_number));
    }
    return [...set].sort((a, b) => a - b);
  }, [match, balls]);

  useEffect(() => {
    if (selectedInnings == null && match?.current_innings_number) {
      setSelectedInnings(Number(match.current_innings_number));
    }
  }, [match, selectedInnings]);

  const activeInningsNumber =
    selectedInnings ?? match?.current_innings_number ?? inningsNumbers[0] ?? 1;

  const activeInningsMeta = useMemo(
    () =>
      (match?.innings || []).find(
        (inn) => Number(inn.innings_number) === Number(activeInningsNumber)
      ) || null,
    [match, activeInningsNumber]
  );

  const inningsBalls = useMemo(
    () =>
      balls.filter(
        (b) => Number(b.innings_number) === Number(activeInningsNumber)
      ),
    [balls, activeInningsNumber]
  );

  const score = useMemo(() => deriveInningsScore(inningsBalls), [inningsBalls]);
  const { all: batters } = useMemo(
    () => deriveBatters(inningsBalls),
    [inningsBalls]
  );
  const dismissalsMap = useMemo(
    () => deriveDismissalsMap(inningsBalls),
    [inningsBalls]
  );
  const { all: bowlers } = useMemo(
    () => deriveBowlers(inningsBalls),
    [inningsBalls]
  );
  const extras = useMemo(
    () => deriveExtrasBreakdown(inningsBalls),
    [inningsBalls]
  );
  const fallOfWickets = useMemo(
    () => deriveFallOfWickets(inningsBalls),
    [inningsBalls]
  );
  const overSummary = useMemo(
    () => deriveOverByOver(inningsBalls),
    [inningsBalls]
  );

  if (loading) {
    return (
      <div className="space-y-8">
        <ScoreSkeleton />
        <MatchSubNav matchId={id} />
        <RowSkeleton count={8} />
      </div>
    );
  }

  if (error || !match) {
    return (
      <ErrorState
        title="Unable to load scorecard"
        description={error || "Match not found."}
        onRetry={retry}
      />
    );
  }

  const battingTeam = activeInningsMeta?.batting_team || match.team_a;
  const bowlingTeam = activeInningsMeta?.bowling_team || match.team_b;

  return (
    <div className="space-y-8 animate-fade-up">
      {/* 1. Match summary header */}
      <header className="space-y-4 border-b border-line pb-6">
        <div className="flex flex-wrap items-center gap-2.5">
          {match.status === "live" ? (
            <LiveIndicator label="LIVE" />
          ) : (
            <Badge variant="muted">{match.status}</Badge>
          )}
          <span className="text-xs font-medium uppercase tracking-[0.14em] text-muted">
            {match.format} · {match.total_overs} overs
            {match.venue ? ` · ${match.venue}` : ""}
          </span>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
              {match.title || `${match.team_a} vs ${match.team_b}`}
            </h1>
            <div className="flex items-center gap-3">
              <TeamCrest name={battingTeam} size="sm" highlight />
              <span className="font-display font-tabular text-3xl font-bold text-ink sm:text-4xl">
                {score.totalRuns}/{score.wickets}
              </span>
              <span className="font-tabular text-sm text-muted">
                ({score.overs} ov · RR {score.runRate.toFixed(2)})
              </span>
            </div>
          </div>

          {match.winner && (
            <div className="inline-flex items-center gap-2 rounded-md border border-accent/35 bg-accent/10 px-3.5 py-2 text-xs font-semibold uppercase tracking-wider text-accent">
              <Trophy className="h-4 w-4" />
              {match.winner === "Match Tied"
                ? "Previous cycle: Match Tied"
                : `Result: ${match.winner}`}
            </div>
          )}
        </div>
      </header>

      <MatchSubNav matchId={match.id} />

      {/* 2. Innings selector */}
      {inningsNumbers.length > 0 && (
        <div className="kb-scroll flex items-center gap-2 overflow-x-auto pb-1">
          {inningsNumbers.map((num) => {
            const meta = (match.innings || []).find(
              (i) => Number(i.innings_number) === num
            );
            const active = num === Number(activeInningsNumber);
            return (
              <button
                key={num}
                type="button"
                onClick={() => setSelectedInnings(num)}
                className={`shrink-0 rounded-md border px-3.5 py-2 text-left text-xs transition-colors ${
                  active
                    ? "border-accent bg-accent/12 text-accent"
                    : "border-line bg-surface text-muted hover:border-muted/50 hover:text-ink"
                }`}
              >
                <span className="block font-semibold uppercase tracking-wider">
                  Innings {num}
                </span>
                <span className="font-tabular mt-0.5 block text-[11px] opacity-90">
                  {meta
                    ? `${meta.batting_team} · ${meta.total_runs}/${meta.wickets}`
                    : "View"}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {inningsBalls.length === 0 ? (
        <EmptyState
          icon={LayoutGrid}
          title="No deliveries in this innings yet"
          description="Player figures, extras, and fall of wickets will populate automatically once deliveries are recorded."
        />
      ) : (
        <div className="space-y-10">
          {/* 3. Batting Scorecard */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between border-b border-line pb-2">
              <h2 className="font-display text-lg font-bold text-ink">
                {battingTeam} Batting
              </h2>
              <span className="font-tabular text-xs text-muted">
                {batters.length} batters
              </span>
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto rounded-md border border-line bg-surface sm:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Batter</th>
                    <th className="px-4 py-2.5 font-semibold">Dismissal</th>
                    <th className="px-3 py-2.5 text-right font-semibold">R</th>
                    <th className="px-3 py-2.5 text-right font-semibold">B</th>
                    <th className="px-3 py-2.5 text-right font-semibold">4s</th>
                    <th className="px-3 py-2.5 text-right font-semibold">6s</th>
                    <th className="px-4 py-2.5 text-right font-semibold">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-tabular">
                  {batters.map((b) => (
                    <tr key={b.name} className="hover:bg-elevated/40">
                      <td className="px-4 py-3 font-sans font-medium text-ink">
                        {b.name}
                        {!b.isOut && <span className="ml-1 text-accent">*</span>}
                      </td>
                      <td className="px-4 py-3 font-sans text-xs text-muted">
                        {dismissalsMap.get(b.name) || (b.isOut ? "out" : "not out")}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-ink">
                        {b.runs}
                      </td>
                      <td className="px-3 py-3 text-right text-muted">{b.balls}</td>
                      <td className="px-3 py-3 text-right text-muted">{b.fours}</td>
                      <td className="px-3 py-3 text-right text-muted">{b.sixes}</td>
                      <td className="px-4 py-3 text-right text-ink">
                        {b.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked layout */}
            <div className="divide-y divide-line rounded-md border border-line bg-surface sm:hidden">
              {batters.map((b) => (
                <div key={b.name} className="space-y-1.5 px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium text-ink">
                      {b.name}
                      {!b.isOut && <span className="ml-1 text-accent">*</span>}
                    </span>
                    <span className="font-tabular text-base font-bold text-ink">
                      {b.runs}{" "}
                      <span className="text-xs font-normal text-muted">
                        ({b.balls})
                      </span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                    <span>
                      {dismissalsMap.get(b.name) || (b.isOut ? "out" : "not out")}
                    </span>
                    <span className="font-tabular">
                      4s {b.fours} · 6s {b.sixes} · SR {b.strikeRate.toFixed(1)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* 5. Extras breakdown */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-surface px-4 py-3 text-sm">
              <span className="font-semibold text-ink">Extras</span>
              <div className="flex flex-wrap items-center gap-3 font-tabular text-xs text-muted">
                <span>w {extras.wides}</span>
                <span>nb {extras.noballs}</span>
                {extras.byes > 0 && <span>b {extras.byes}</span>}
                {extras.legbyes > 0 && <span>lb {extras.legbyes}</span>}
                {extras.other > 0 && <span>other {extras.other}</span>}
                <span className="text-sm font-bold text-ink">{extras.total}</span>
              </div>
            </div>
          </section>

          {/* 4. Bowling Figures */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between border-b border-line pb-2">
              <h2 className="font-display text-lg font-bold text-ink">
                {bowlingTeam} Bowling
              </h2>
              <span className="font-tabular text-xs text-muted">
                {bowlers.length} bowlers
              </span>
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto rounded-md border border-line bg-surface sm:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Bowler</th>
                    <th className="px-3 py-2.5 text-right font-semibold">O</th>
                    <th className="px-3 py-2.5 text-right font-semibold">M</th>
                    <th className="px-3 py-2.5 text-right font-semibold">R</th>
                    <th className="px-3 py-2.5 text-right font-semibold">W</th>
                    <th className="px-4 py-2.5 text-right font-semibold">ECON</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-tabular">
                  {bowlers.map((bw) => (
                    <tr key={bw.name} className="hover:bg-elevated/40">
                      <td className="px-4 py-3 font-sans font-medium text-ink">
                        {bw.name}
                      </td>
                      <td className="px-3 py-3 text-right text-muted">{bw.overs}</td>
                      <td className="px-3 py-3 text-right text-muted">
                        {bw.maidens}
                      </td>
                      <td className="px-3 py-3 text-right text-ink">{bw.runs}</td>
                      <td className="px-3 py-3 text-right font-semibold text-accent">
                        {bw.wickets}
                      </td>
                      <td className="px-4 py-3 text-right text-ink">
                        {bw.economy.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked layout */}
            <div className="divide-y divide-line rounded-md border border-line bg-surface sm:hidden">
              {bowlers.map((bw) => (
                <div
                  key={bw.name}
                  className="flex items-center justify-between gap-2 px-4 py-3"
                >
                  <div>
                    <p className="font-medium text-ink">{bw.name}</p>
                    <p className="font-tabular text-[11px] text-muted">
                      {bw.overs} ov · {bw.maidens} M · ECON {bw.economy.toFixed(2)}
                    </p>
                  </div>
                  <p className="font-tabular text-base font-bold text-ink">
                    <span className="text-accent">{bw.wickets}</span>/{bw.runs}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* 6. Fall of Wickets */}
          <section className="space-y-3">
            <h2 className="border-b border-line pb-2 font-display text-lg font-bold text-ink">
              Fall of Wickets
            </h2>
            {fallOfWickets.length === 0 ? (
              <p className="text-sm text-muted">No wickets have fallen yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {fallOfWickets.map((f) => (
                  <div
                    key={f.seq}
                    className="rounded-md border border-line bg-surface px-3 py-2 text-xs"
                  >
                    <span className="font-tabular font-bold text-danger">
                      {f.wicketNumber}-{f.score}
                    </span>{" "}
                    <span className="text-ink">{f.batter}</span>{" "}
                    <span className="font-tabular text-muted">({f.overs} ov)</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 7. Over-by-over summary */}
          <section className="space-y-3">
            <h2 className="border-b border-line pb-2 font-display text-lg font-bold text-ink">
              Over-by-Over Summary
            </h2>
            <div className="divide-y divide-line rounded-md border border-line bg-surface">
              {overSummary.map((ov) => (
                <div
                  key={ov.overNumber}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-4">
                    <span className="font-display font-tabular w-16 shrink-0 text-sm font-bold text-ink">
                      Ov {ov.displayOver}
                    </span>
                    <span className="font-tabular text-xs text-muted">
                      <strong className="text-ink">{ov.runs}</strong> runs
                      {ov.wickets > 0 && (
                        <>
                          {" "}
                          · <strong className="text-danger">{ov.wickets}W</strong>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ov.balls.map((ball) => (
                      <DeliveryChip key={ball.seq} ball={ball} size="sm" />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
