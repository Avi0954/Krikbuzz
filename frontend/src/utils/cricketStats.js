/**
 * Pure derivations strictly from persisted backend delivery arrays.
 * Never generates synthetic or random scores.
 */

export function formatOvers(legalBalls = 0) {
  const safe = Math.max(0, legalBalls);
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function isLegalDelivery(ball) {
  if (!ball) return false;
  if (ball.is_legal_delivery === false) return false;
  const extra = String(ball.extra_type || "").toLowerCase();
  return !["wide", "noball", "no_ball", "no-ball"].includes(extra);
}

export function deriveInningsScore(balls = []) {
  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;

  for (const ball of balls) {
    const bat = Number(ball.runs_off_bat || 0);
    const ext = Number(ball.extra_runs || 0);
    totalRuns += bat + ext;
    extras += ext;
    if (ball.is_wicket) wickets += 1;
    if (isLegalDelivery(ball)) legalBalls += 1;
  }

  const oversNum = legalBalls / 6;
  const runRate = oversNum > 0 ? totalRuns / oversNum : 0;

  return {
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    extras,
    runRate,
  };
}

export function deriveRequiredRunRate({
  totalRuns = 0,
  legalBalls = 0,
  totalOvers = 20,
  targetRuns = null,
}) {
  if (targetRuns == null) return null;
  const remainingRuns = Math.max(0, targetRuns - totalRuns);
  const remainingBalls = Math.max(0, totalOvers * 6 - legalBalls);
  if (remainingRuns === 0) return 0;
  if (remainingBalls === 0) return null;
  return remainingRuns / (remainingBalls / 6);
}

export function deriveBatters(balls = []) {
  const map = new Map();
  const dismissed = new Set();

  for (const ball of balls) {
    const name = ball.batter || "Batter";
    const row = map.get(name) || {
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      lastSeq: 0,
    };
    const batRuns = Number(ball.runs_off_bat || 0);
    row.runs += batRuns;
    if (isLegalDelivery(ball)) row.balls += 1;
    if (batRuns === 4) row.fours += 1;
    if (batRuns === 6) row.sixes += 1;
    row.lastSeq = ball.seq;
    if (ball.is_wicket) {
      row.isOut = true;
      dismissed.add(ball.dismissed_player || name);
    }
    map.set(name, row);
  }

  const all = [...map.values()].map((b) => ({
    ...b,
    isOut: b.isOut || dismissed.has(b.name),
    strikeRate: b.balls > 0 ? (b.runs / b.balls) * 100 : 0,
  }));

  const strikerName = balls.length > 0 ? balls[balls.length - 1].batter : null;
  const notOut = all
    .filter((b) => !b.isOut)
    .sort((a, b) => b.lastSeq - a.lastSeq);
  const current = notOut.length > 0 ? notOut.slice(0, 2) : all.slice(-2);

  return { all, current, strikerName };
}

export function deriveBowlers(balls = []) {
  const map = new Map();
  // Group per bowler per over_number to calculate maidens accurately.
  const overTracker = new Map();

  for (const ball of balls) {
    const name = ball.bowler || "Bowler";
    const row = map.get(name) || {
      name,
      legalBalls: 0,
      runs: 0,
      wickets: 0,
      maidens: 0,
      lastSeq: 0,
    };

    const total = Number(ball.runs_off_bat || 0) + Number(ball.extra_runs || 0);
    const legal = isLegalDelivery(ball);
    row.runs += total;
    if (legal) row.legalBalls += 1;
    if (ball.is_wicket) row.wickets += 1;
    row.lastSeq = ball.seq;
    map.set(name, row);

    const overKey = `${name}::${ball.over_number}`;
    const ov = overTracker.get(overKey) || { legal: 0, runs: 0, bowler: name };
    if (legal) ov.legal += 1;
    ov.runs += total;
    overTracker.set(overKey, ov);
  }

  for (const ov of overTracker.values()) {
    if (ov.legal >= 6 && ov.runs === 0) {
      const bowler = map.get(ov.bowler);
      if (bowler) bowler.maidens += 1;
    }
  }

  const all = [...map.values()].map((b) => {
    const oversNum = b.legalBalls / 6;
    return {
      ...b,
      overs: formatOvers(b.legalBalls),
      economy: oversNum > 0 ? b.runs / oversNum : 0,
    };
  });

  const currentName = balls.length > 0 ? balls[balls.length - 1].bowler : null;
  const current = all.find((b) => b.name === currentName) || all[all.length - 1] || null;

  return { all, current };
}

export function formatDismissal(ball) {
  if (!ball?.is_wicket) return "not out";
  const type = String(ball.wicket_type || "out").toLowerCase();
  const bowler = ball.bowler || "";
  if (type === "bowled") return bowler ? `b ${bowler}` : "bowled";
  if (type === "caught") return bowler ? `caught b ${bowler}` : "caught";
  if (type === "lbw") return bowler ? `lbw b ${bowler}` : "lbw";
  if (type === "stumped") return bowler ? `stumped b ${bowler}` : "stumped";
  if (type === "run_out") return "run out";
  return bowler ? `${type.replace("_", " ")} b ${bowler}` : type.replace("_", " ");
}

export function deriveDismissalsMap(balls = []) {
  const map = new Map();
  for (const ball of balls) {
    if (ball.is_wicket) {
      const player = ball.dismissed_player || ball.batter;
      if (player) map.set(player, formatDismissal(ball));
    }
  }
  return map;
}

export function deriveExtrasBreakdown(balls = []) {
  const breakdown = {
    total: 0,
    wides: 0,
    noballs: 0,
    byes: 0,
    legbyes: 0,
    other: 0,
  };
  for (const ball of balls) {
    const ext = Number(ball.extra_runs || 0);
    if (ext <= 0) continue;
    breakdown.total += ext;
    const type = String(ball.extra_type || "").toLowerCase();
    if (type === "wide") breakdown.wides += ext;
    else if (type === "noball" || type === "no_ball" || type === "no-ball") {
      breakdown.noballs += ext;
    } else if (type === "bye") breakdown.byes += ext;
    else if (type === "legbye" || type === "leg_bye") breakdown.legbyes += ext;
    else breakdown.other += ext;
  }
  return breakdown;
}

export function deriveFallOfWickets(balls = []) {
  const fow = [];
  let runningRuns = 0;
  let runningWickets = 0;
  let runningLegal = 0;

  for (const ball of balls) {
    runningRuns += Number(ball.runs_off_bat || 0) + Number(ball.extra_runs || 0);
    if (isLegalDelivery(ball)) runningLegal += 1;
    if (ball.is_wicket) {
      runningWickets += 1;
      fow.push({
        wicketNumber: runningWickets,
        score: runningRuns,
        overs: formatOvers(runningLegal),
        batter: ball.dismissed_player || ball.batter,
        dismissal: formatDismissal(ball),
        seq: ball.seq,
      });
    }
  }
  return fow;
}

export function deriveOverByOver(balls = []) {
  const map = new Map();
  for (const ball of balls) {
    const overIdx = Number(ball.over_number ?? 0);
    const entry = map.get(overIdx) || {
      overNumber: overIdx,
      displayOver: overIdx + 1,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      balls: [],
    };
    entry.runs += Number(ball.runs_off_bat || 0) + Number(ball.extra_runs || 0);
    if (ball.is_wicket) entry.wickets += 1;
    if (isLegalDelivery(ball)) entry.legalBalls += 1;
    entry.balls.push(ball);
    map.set(overIdx, entry);
  }
  return [...map.values()].sort((a, b) => b.overNumber - a.overNumber);
}
