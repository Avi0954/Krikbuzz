import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Award, Flame, Target, Trophy } from "lucide-react";
import { fetchLeaderboard } from "../api/matches.js";
import { MatchSubNav } from "../components/match/index.js";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  RowSkeleton,
  SectionHeader,
} from "../components/ui/index.js";
import { useAuth } from "../context/AuthContext.jsx";

function initials(name = "") {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase() || "?";
}

export default function LeaderboardPage() {
  const { id = "demo" } = useParams();
  const { user } = useAuth();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadBoard = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    setError(null);
    try {
      const data = await fetchLeaderboard(id);
      setEntries(Array.isArray(data?.entries) ? data.entries : []);
    } catch (err) {
      setError(err.message || "Could not load leaderboard.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadBoard(true);
    const interval = window.setInterval(() => loadBoard(false), 6000);
    return () => window.clearInterval(interval);
  }, [loadBoard]);

  const topThree = entries.slice(0, 3);
  const rest = entries.slice(3);
  const myEntry = user ? entries.find((e) => e.user_id === user.id) : null;

  return (
    <div className="space-y-8 animate-fade-up">
      <SectionHeader
        eyebrow={`Match · ${id}`}
        title="Prediction Leaderboard"
        description="Official standings computed strictly on the server from completed overs."
        action={
          <Link to={`/match/${encodeURIComponent(id)}/predict`}>
            <Button size="sm">
              <Target className="h-3.5 w-3.5" />
              Predict Next Over
            </Button>
          </Link>
        }
      />

      <MatchSubNav matchId={id} />

      {myEntry && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-accent/40 bg-accent/10 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <span className="font-display font-tabular text-xl font-bold text-accent">
              #{myEntry.rank}
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">
                Your Standing · {myEntry.name}
              </p>
              <p className="font-tabular text-xs text-muted">
                {myEntry.correct_predictions}/{myEntry.total_predictions} exact
                {myEntry.current_streak > 0
                  ? ` · ${myEntry.current_streak} streak`
                  : ""}
              </p>
            </div>
          </div>
          <span className="font-display font-tabular text-2xl font-bold text-accent">
            {myEntry.total_points} pts
          </span>
        </div>
      )}

      {loading ? (
        <RowSkeleton count={6} />
      ) : error ? (
        <ErrorState
          title="Leaderboard unavailable"
          description={error}
          onRetry={() => loadBoard(true)}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={Trophy}
          title="No scored predictions yet"
          description="Submit a prediction before an over starts. Points are awarded automatically when the over completes."
          action={
            <Link to={`/match/${encodeURIComponent(id)}/predict`}>
              <Button size="sm">Make the First Prediction</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-8">
          {/* Top 3 podium highlight */}
          <div className="grid gap-4 sm:grid-cols-3">
            {topThree.map((entry) => {
              const isFirst = entry.rank === 1;
              const isMe = user && entry.user_id === user.id;
              return (
                <div
                  key={entry.user_id}
                  className={`flex flex-col justify-between rounded-md border p-5 ${
                    isFirst
                      ? "border-accent/60 bg-accent/10"
                      : isMe
                        ? "border-accent/40 bg-elevated"
                        : "border-line bg-surface"
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-10 w-10 items-center justify-center rounded-sm border font-display text-xs font-bold ${
                          isFirst
                            ? "border-accent bg-accent text-bg"
                            : "border-line bg-elevated text-ink"
                        }`}
                      >
                        {initials(entry.name)}
                      </span>
                      <div>
                        <p className="font-display text-base font-bold text-ink">
                          {entry.name}
                        </p>
                        <p className="font-tabular text-xs text-muted">
                          Rank #{entry.rank}
                        </p>
                      </div>
                    </div>
                    {isFirst && <Award className="h-5 w-5 text-accent" />}
                  </div>

                  <div className="mt-5 flex items-baseline justify-between border-t border-line/70 pt-3">
                    <span className="font-display font-tabular text-3xl font-bold text-ink">
                      {entry.total_points}{" "}
                      <span className="text-xs font-normal text-muted">pts</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-tabular text-xs text-muted">
                      {entry.current_streak > 0 && (
                        <Flame className="h-3.5 w-3.5 text-accent" />
                      )}
                      {entry.correct_predictions} exact
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Remaining rankings table */}
          {rest.length > 0 && (
            <div className="overflow-x-auto rounded-md border border-line bg-surface">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Rank</th>
                    <th className="px-4 py-2.5 font-semibold">Fan</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Exact</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Played</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-tabular">
                  {rest.map((entry) => {
                    const isMe = user && entry.user_id === user.id;
                    return (
                      <tr
                        key={entry.user_id}
                        className={isMe ? "bg-accent/8" : "hover:bg-elevated/40"}
                      >
                        <td className="px-4 py-3 font-semibold text-muted">
                          #{entry.rank}
                        </td>
                        <td className="px-4 py-3 font-sans">
                          <span className="inline-flex items-center gap-2.5 font-medium text-ink">
                            <span className="flex h-7 w-7 items-center justify-center rounded-sm border border-line bg-elevated text-[10px] font-bold">
                              {initials(entry.name)}
                            </span>
                            {entry.name}
                            {isMe && <Badge variant="accent">You</Badge>}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right text-muted">
                          {entry.correct_predictions}
                        </td>
                        <td className="px-3 py-3 text-right text-muted">
                          {entry.total_predictions}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-ink">
                          {entry.total_points}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
