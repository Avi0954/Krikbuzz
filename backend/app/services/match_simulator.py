"""Always-live cricket match simulator backed by PostgreSQL as source of truth."""

import asyncio
import logging
import random
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import SessionLocal
from app.models.ball import Ball
from app.models.innings import Innings
from app.models.match import Match, MatchStatus
from app.schemas.match import BallOut
from app.services.ai_commentary import generate_and_broadcast_commentary
from app.services.innings_summary import generate_and_broadcast_innings_summary
from app.services.prediction_service import resolve_completed_over_predictions
from app.services.scoring_service import (
    get_next_sequence_number,
    sync_innings_from_balls,
)
from app.ws.manager import serialize_ball_event, ws_manager

logger = logging.getLogger(__name__)

# Fixed advisory lock key for PostgreSQL multi-worker duplicate prevention.
_PG_SIMULATOR_LOCK_KEY = 70712026

TEAM_A_NAME = "India"
TEAM_B_NAME = "Australia"

TEAM_LINEUPS: dict[str, list[str]] = {
    TEAM_A_NAME: [
        "R. Sharma",
        "V. Kohli",
        "S. Gill",
        "S. Yadav",
        "R. Pant",
        "H. Pandya",
        "R. Jadeja",
        "J. Bumrah",
        "K. Yadav",
        "M. Shami",
        "M. Siraj",
    ],
    TEAM_B_NAME: [
        "D. Warner",
        "T. Head",
        "M. Marsh",
        "S. Smith",
        "G. Maxwell",
        "M. Stoinis",
        "J. Inglis",
        "P. Cummins",
        "M. Starc",
        "A. Zampa",
        "J. Hazlewood",
    ],
}

WICKET_TYPES = ["bowled", "caught", "lbw", "run_out", "stumped"]


@dataclass(frozen=True)
class SimulatedEvent:
    runs_off_bat: int
    extra_runs: int
    extra_type: str | None
    is_legal_delivery: bool
    is_wicket: bool
    wicket_type: str | None
    event_label: str
    commentary: str


def _pick_realistic_event(batter: str, bowler: str, rng: random.Random) -> SimulatedEvent:
    """Sample a weighted, realistic cricket delivery outcome."""
    roll = rng.random()

    if roll < 0.28:
        return SimulatedEvent(
            runs_off_bat=0,
            extra_runs=0,
            extra_type=None,
            is_legal_delivery=True,
            is_wicket=False,
            wicket_type=None,
            event_label="0",
            commentary=f"{bowler} to {batter}, dot ball. Solid defense back down the pitch.",
        )
    if roll < 0.54:
        return SimulatedEvent(
            runs_off_bat=1,
            extra_runs=0,
            extra_type=None,
            is_legal_delivery=True,
            is_wicket=False,
            wicket_type=None,
            event_label="1",
            commentary=f"{bowler} to {batter}, worked into the gap for a single.",
        )
    if roll < 0.66:
        return SimulatedEvent(
            runs_off_bat=2,
            extra_runs=0,
            extra_type=None,
            is_legal_delivery=True,
            is_wicket=False,
            wicket_type=None,
            event_label="2",
            commentary=f"{bowler} to {batter}, crisp placement through cover for two runs.",
        )
    if roll < 0.78:
        return SimulatedEvent(
            runs_off_bat=4,
            extra_runs=0,
            extra_type=None,
            is_legal_delivery=True,
            is_wicket=False,
            wicket_type=None,
            event_label="4",
            commentary=f"FOUR! {batter} leans into the drive and races it past the boundary.",
        )
    if roll < 0.85:
        return SimulatedEvent(
            runs_off_bat=6,
            extra_runs=0,
            extra_type=None,
            is_legal_delivery=True,
            is_wicket=False,
            wicket_type=None,
            event_label="6",
            commentary=f"SIX! {batter} launches {bowler} high and handsome over long-on!",
        )
    if roll < 0.91:
        return SimulatedEvent(
            runs_off_bat=0,
            extra_runs=1,
            extra_type="wide",
            is_legal_delivery=False,
            is_wicket=False,
            wicket_type=None,
            event_label="WD",
            commentary=f"Wide ball from {bowler}, strays outside the tramline. Extra run added.",
        )
    if roll < 0.95:
        bat_runs = rng.choice([0, 1, 2, 4, 6])
        label = "NB" if bat_runs == 0 else f"NB+{bat_runs}"
        return SimulatedEvent(
            runs_off_bat=bat_runs,
            extra_runs=1,
            extra_type="noball",
            is_legal_delivery=False,
            is_wicket=False,
            wicket_type=None,
            event_label=label,
            commentary=(
                f"NO BALL! {bowler} oversteps! {bat_runs} off the bat plus 1 extra."
            ),
        )

    wicket_type = rng.choice(WICKET_TYPES)
    return SimulatedEvent(
        runs_off_bat=0,
        extra_runs=0,
        extra_type=None,
        is_legal_delivery=True,
        is_wicket=True,
        wicket_type=wicket_type,
        event_label="W",
        commentary=f"WICKET! {batter} is out ({wicket_type}) off {bowler}!",
    )


def ensure_demo_match(
    db: Session,
    match_id: str | None = None,
    total_overs: int | None = None,
) -> tuple[Match, Innings]:
    """Ensure the always-live demo match and an active innings exist in DB.

    Restores existing match/innings state on backend restart without resetting data.
    """
    target_match_id = match_id or settings.DEMO_MATCH_ID
    overs_limit = total_overs or settings.DEMO_TOTAL_OVERS

    match = db.get(Match, target_match_id)
    if match is None:
        match = Match(
            id=target_match_id,
            title=f"{TEAM_A_NAME} vs {TEAM_B_NAME} — Live Demo",
            team_a=TEAM_A_NAME,
            team_b=TEAM_B_NAME,
            format="T20",
            total_overs=overs_limit,
            status=MatchStatus.LIVE.value,
            venue="Krikbuzz Live Arena",
            current_innings_number=1,
        )
        db.add(match)
        db.flush()

    innings = db.scalar(
        select(Innings)
        .where(Innings.match_id == match.id, Innings.innings_number == match.current_innings_number)
    )
    if innings is None:
        innings = Innings(
            match_id=match.id,
            innings_number=match.current_innings_number,
            batting_team=match.team_a if match.current_innings_number % 2 == 1 else match.team_b,
            bowling_team=match.team_b if match.current_innings_number % 2 == 1 else match.team_a,
            is_completed=False,
        )
        db.add(innings)
        db.flush()

    if match.status != MatchStatus.LIVE.value:
        match.status = MatchStatus.LIVE.value

    db.commit()
    db.refresh(match)
    db.refresh(innings)
    return match, innings


def _start_next_innings(db: Session, match: Match, completed_innings: Innings) -> Innings:
    """Transition seamlessly to the next innings while never resetting ball seq."""
    next_number = completed_innings.innings_number + 1
    is_second_of_pair = (next_number % 2) == 0

    if is_second_of_pair:
        batting_team = completed_innings.bowling_team
        bowling_team = completed_innings.batting_team
        target_runs = completed_innings.total_runs + 1
        match.winner = None
    else:
        # Previous chase ended — start a new always-live cycle with continuing seq.
        if completed_innings.target_runs is not None:
            if completed_innings.total_runs >= completed_innings.target_runs:
                match.winner = completed_innings.batting_team
            elif completed_innings.total_runs == completed_innings.target_runs - 1:
                match.winner = "Match Tied"
            else:
                match.winner = completed_innings.bowling_team
        batting_team = match.team_a
        bowling_team = match.team_b
        target_runs = None

    next_innings = Innings(
        match_id=match.id,
        innings_number=next_number,
        batting_team=batting_team,
        bowling_team=bowling_team,
        target_runs=target_runs,
        is_completed=False,
    )
    db.add(next_innings)
    match.current_innings_number = next_number
    match.status = MatchStatus.LIVE.value
    db.flush()
    return next_innings


def generate_next_ball(
    db: Session,
    match_id: str | None = None,
    rng: random.Random | None = None,
    total_overs: int | None = None,
) -> Ball:
    """Persist one realistic simulated delivery and handle innings transitions.

    Guarantees:
    - Strictly increasing `sequence_number` derived from DB (never reset).
    - Totals derived from persisted `Ball` rows.
    - Wides and no-balls do not increment legal ball count / overs.
    """
    local_rng = rng or random.Random()
    match, innings = ensure_demo_match(db, match_id=match_id, total_overs=total_overs)

    # Re-sync from persisted balls in case of prior crash or manual edits.
    totals = sync_innings_from_balls(db, innings)
    max_legal_balls = match.total_overs * 6

    is_innings_over = (
        int(totals["legal_balls"]) >= max_legal_balls
        or int(totals["wickets"]) >= 10
        or (innings.target_runs is not None and int(totals["total_runs"]) >= innings.target_runs)
    )
    if innings.is_completed or is_innings_over:
        innings.is_completed = True
        innings = _start_next_innings(db, match, innings)
        totals = sync_innings_from_balls(db, innings)

    legal_so_far = int(totals["legal_balls"])
    wickets_so_far = int(totals["wickets"])

    batting_lineup = TEAM_LINEUPS.get(innings.batting_team, ["Batter 1", "Batter 2"])
    bowling_lineup = TEAM_LINEUPS.get(innings.bowling_team, ["Bowler 1", "Bowler 2"])

    batter = batting_lineup[min(wickets_so_far, len(batting_lineup) - 1)]
    bowler_index = 6 + ((legal_so_far // 6) % max(1, len(bowling_lineup) - 6))
    bowler = bowling_lineup[min(bowler_index, len(bowling_lineup) - 1)]

    event = _pick_realistic_event(batter=batter, bowler=bowler, rng=local_rng)
    next_seq = get_next_sequence_number(db, match.id)

    over_number = legal_so_far // 6
    ball_in_over = (legal_so_far % 6) + (1 if event.is_legal_delivery else 0)

    ball = Ball(
        match_id=match.id,
        innings_id=innings.id,
        sequence_number=next_seq,
        over_number=over_number,
        ball_in_over=ball_in_over,
        batter=batter,
        bowler=bowler,
        runs_off_bat=event.runs_off_bat,
        extra_runs=event.extra_runs,
        total_runs=event.runs_off_bat + event.extra_runs,
        extra_type=event.extra_type,
        is_legal_delivery=event.is_legal_delivery,
        is_wicket=event.is_wicket,
        wicket_type=event.wicket_type,
        dismissed_player=batter if event.is_wicket else None,
        event_label=event.event_label,
        commentary=event.commentary,
    )
    db.add(ball)
    db.flush()

    updated_totals = sync_innings_from_balls(db, innings)
    if (
        int(updated_totals["legal_balls"]) >= max_legal_balls
        or int(updated_totals["wickets"]) >= 10
        or (
            innings.target_runs is not None
            and int(updated_totals["total_runs"]) >= innings.target_runs
        )
    ):
        innings.is_completed = True
        resolve_completed_over_predictions(db, match.id, innings, commit=False)
        _start_next_innings(db, match, innings)
    else:
        resolve_completed_over_predictions(db, match.id, innings, commit=False)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise

    db.refresh(ball)
    return ball


class MatchSimulatorManager:
    """Singleton background manager preventing duplicate simulator loops."""

    def __init__(self) -> None:
        self._task: asyncio.Task | None = None
        self._lock = asyncio.Lock()
        self._stop_event = asyncio.Event()

    @property
    def is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    async def start(self) -> bool:
        """Start simulator if not already running. Returns True if newly started."""
        async with self._lock:
            if self.is_running:
                logger.info("Match simulator already running; skipping duplicate start.")
                return False
            self._stop_event.clear()
            self._task = asyncio.create_task(self._run_loop(), name="krikbuzz-demo-simulator")
            logger.info(
                "Started match simulator for match '%s' (interval=%.2fs).",
                settings.DEMO_MATCH_ID,
                settings.SIMULATOR_INTERVAL_SECONDS,
            )
            return True

    async def stop(self) -> None:
        """Gracefully stop the simulator task."""
        async with self._lock:
            if not self.is_running:
                return
            self._stop_event.set()
            assert self._task is not None
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
            logger.info("Match simulator stopped.")

    def _tick_once(self) -> dict | None:
        db = SessionLocal()
        try:
            ball = generate_next_ball(db, match_id=settings.DEMO_MATCH_ID)
            # Only serialize and return AFTER generate_next_ball commits to DB.
            innings = db.get(Innings, ball.innings_id)
            innings_completed = bool(innings.is_completed) if innings else False
            ball_out = BallOut(
                id=ball.id,
                match_id=ball.match_id,
                innings_id=ball.innings_id,
                innings_number=innings.innings_number if innings else 1,
                seq=ball.sequence_number,
                over_number=ball.over_number,
                ball_in_over=ball.ball_in_over,
                batter=ball.batter,
                bowler=ball.bowler,
                runs_off_bat=ball.runs_off_bat,
                extra_runs=ball.extra_runs,
                total_runs=ball.total_runs,
                extra_type=ball.extra_type,
                is_legal_delivery=ball.is_legal_delivery,
                is_wicket=ball.is_wicket,
                wicket_type=ball.wicket_type,
                dismissed_player=ball.dismissed_player,
                event_label=ball.event_label,
                commentary=ball.commentary,
                created_at=ball.created_at,
            )
            logger.debug(
                "Committed ball match=%s seq=%s label=%s total=%s",
                ball.match_id,
                ball.sequence_number,
                ball.event_label,
                ball.total_runs,
            )
            event = serialize_ball_event(ball_out)
            if innings_completed:
                event["_innings_completed_id"] = ball.innings_id
            return event
        except Exception as exc:
            db.rollback()
            logger.warning("Simulator tick failed: %s", exc)
            return None
        finally:
            db.close()

    async def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            event = await asyncio.to_thread(self._tick_once)
            if event is not None:
                completed_innings_id = event.pop("_innings_completed_id", None)
                # Commit-before-broadcast guarantee: event is already committed in DB.
                await ws_manager.broadcast_event(settings.DEMO_MATCH_ID, event)
                # Non-blocking async AI commentary (only when AI_ENABLED=true).
                if settings.AI_ENABLED:
                    ball_data = event["data"]
                    asyncio.create_task(
                        generate_and_broadcast_commentary(
                            match_id=settings.DEMO_MATCH_ID,
                            ball_id=ball_data["id"],
                            ball_seq=ball_data["seq"],
                            structured_ball=ball_data,
                        ),
                        name=f"ai-commentary-{ball_data['seq']}",
                    )
                    if completed_innings_id:
                        asyncio.create_task(
                            generate_and_broadcast_innings_summary(
                                match_id=settings.DEMO_MATCH_ID,
                                innings_id=completed_innings_id,
                            ),
                            name=f"innings-summary-{completed_innings_id}",
                        )
            try:
                await asyncio.wait_for(
                    self._stop_event.wait(),
                    timeout=settings.SIMULATOR_INTERVAL_SECONDS,
                )
            except asyncio.TimeoutError:
                continue


simulator_manager = MatchSimulatorManager()
