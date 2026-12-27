# Krikbuzz Live — System Architecture

## High-Level Flow
```mermaid
flowchart LR
  Sim["MatchSimulatorManager (2.5s loop)"] -->|commit tx| DB[("PostgreSQL (Neon)")]
  DB -->|post-commit| WS["ConnectionManager (/ws)"]
  WS -->|type: ball / chat / commentary| FE["React + Vite (MatchStreamContext)"]
  Sim -->|asyncio.create_task| AI["Gemini API (non-blocking)"]
  AI -->|persist + broadcast commentary| DB
  FE -->|REST + Bearer JWT| API["FastAPI"]
  API --> DB
  API -->|moderation / ask| AI
```

## Frontend Architecture
- Single shared real-time session via `MatchStreamProvider` (`MatchStreamOutlet`) wrapped around `/match/:id/*` routes.
- Guarantees **one WebSocket per active match session** with zero lost events when switching between Overview, Scorecard, Predictions, Leaderboard, Fan Zone, and Ask AI.
- All displayed scores, batting/bowling tables, extras, fall of wickets, and over summaries derive strictly from persisted backend `Ball` records.

## Data Model (PostgreSQL — Source of Truth)
```mermaid
erDiagram
  users ||--o{ predictions : submits
  users ||--o{ prediction_scores : aggregates
  users ||--o{ chat_messages : posts
  matches ||--o{ innings : contains
  matches ||--o{ balls : records
  matches ||--o{ predictions : scopes
  matches ||--o{ prediction_scores : ranks
  matches ||--o{ chat_messages : hosts
  matches ||--o{ ai_commentary : narrates
  innings ||--o{ balls : groups
  balls ||--o| ai_commentary : describes
```
- `balls` enforces `UNIQUE(match_id, sequence_number)` (never resets across innings).
- `predictions` enforces `UNIQUE(match_id, user_id, prediction_type, target_ref)`.
- `prediction_scores` enforces `UNIQUE(match_id, user_id)`.
- `ai_commentary` enforces `UNIQUE(match_id, ball_sequence)`.

## Key Architectural Trade-Offs
- **Single-worker in-memory WS hub vs. Redis Pub/Sub:** Chosen for hackathon simplicity and zero extra infra (`<1 ms` local fan-out); requires Redis Pub/Sub (G1) to scale horizontally beyond 1 backend worker.
- **Database-derived scorecards vs. cached counters:** Slightly higher read work per match summary, traded for guaranteed correctness (cached columns can never drift from persisted `balls`).
- **Fail-closed chat moderation vs. fail-open:** Returns `503` when Gemini is unavailable rather than risking abusive messages leaking into live chat.
- **Async post-commit AI commentary vs. inline generation:** Slight delay before the AI line appears, traded for zero blocking of score updates or WebSocket delivery.

## Walkthrough Deep-Dive Answers

### 1. How a reconnecting fan gets every missed ball (without gaps or duplicates)
1. Client connects to `/ws?matchId=demo&since={lastSeq}`.
2. Backend **first** registers the socket in `ConnectionManager` in `mode="buffering"` **before** querying PostgreSQL.
3. Backend reads all persisted balls with `sequence_number > since` in ascending order and sends them.
4. Any live ball committed *during* step 3 is appended to `client.buffer` instead of sent directly.
5. Under `asyncio.Lock`, the manager deduplicates and sorts `client.buffer` by `seq`, flushes events with `seq > last_sent_seq`, and atomically flips `mode = "live"` once the buffer is empty.
6. Client also tracks `seenSeqsRef` (`Set`) and `lastSeqRef` for defense in depth.

### 2. How we stop the AI from inventing stats
1. **Ask the Match** builds a strict JSON snapshot of match facts directly from PostgreSQL `Ball` rows (never relying on model memory).
2. The user question is sanitized and wrapped inside `<user_question>...</user_question>` with strict instructions to reply `UNANSWERABLE` if unsupported.
3. After Gemini responds, `validate_answer_numbers()` extracts every integer/decimal token from the answer and checks it against the exact set of numbers present in the retrieved DB facts. Any hallucinated number is rejected and replaced with a safe refusal.
4. **AI Commentary** receives only the single structured delivery JSON and runs asynchronously after commit so failures never impact scoring.

### 3. What breaks first at 100,000 concurrent fans
1. **Single-process in-memory WebSocket hub & event loop fan-out** (`ConnectionManager._rooms`): One FastAPI worker holding 100k open sockets will exhaust OS file descriptors, RAM, and single-core broadcast CPU (`asyncio.gather` across 100k JSON sends per ball).
2. **PostgreSQL connection & replay read storm**: If 100k fans reconnect simultaneously after a deploy, `SELECT * FROM balls WHERE seq > since` hits Neon's connection pool and read throughput.
3. **Mitigation path**: Put Redis Pub/Sub (G1) behind horizontally scaled stateless WS gateway nodes, cache serialized ball-window snapshots in Redis/CDN, enforce connection pooling (`PgBouncer` / Neon pooler), jittered client reconnect backoff, and move chat rate-limiting from in-memory `deque` to Redis.
