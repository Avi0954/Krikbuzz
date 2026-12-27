# Krikbuzz Live — Technical Requirements Document (TRD)

## Technology Stack
- **Frontend**: React 18, Vite 6, Tailwind CSS 3, React Router 6, Axios, Lucide React, native WebSocket API.
- **Backend**: FastAPI, SQLAlchemy 2, Alembic, PostgreSQL (Neon), psycopg3, Native WebSockets, PyJWT (HS256), bcrypt, httpx.
- **AI**: Google Gemini REST API (`x-goog-api-key` header, never exposed in URLs, logs, or responses).
- **Deployment**: Vercel (`frontend/vercel.json` SPA rewrite) + Render (`uvicorn app.main:app --workers 1`).

## Database Schema (8 Tables — `0001_initial_schema.py`)
- `users` (`id`, `name`, `email` unique, `password_hash`, `role`, `is_active`, timestamps)
- `matches` (`id` string PK supporting `"demo"`, `title`, `team_a`, `team_b`, `format`, `total_overs`, `status`, `venue`, `winner`, `current_innings_number`)
- `innings` (`id`, `match_id` FK, `innings_number`, `batting_team`, `bowling_team`, derived summary columns, `target_runs`, `is_completed`; unique `(match_id, innings_number)`)
- `balls` (`id`, `match_id` FK, `innings_id` FK, `sequence_number`, `over_number`, `ball_in_over`, `batter`, `bowler`, `runs_off_bat`, `extra_runs`, `total_runs`, `extra_type`, `is_legal_delivery`, `is_wicket`, `wicket_type`, `dismissed_player`, `event_label`, `commentary`; unique `(match_id, sequence_number)`)
- `predictions` (`id`, `match_id` FK, `user_id` FK, `prediction_type`, `target_ref`, `predicted_value`, `is_resolved`, `is_correct`, `points_awarded`; unique `(match_id, user_id, prediction_type, target_ref)`)
- `prediction_scores` (`id`, `match_id` FK, `user_id` FK, `total_points`, `total_predictions`, `correct_predictions`, `current_streak`, `best_streak`; unique `(match_id, user_id)`)
- `chat_messages` (`id`, `match_id` FK, `user_id` FK, `content`, `is_flagged`, `is_hidden`, `moderation_reason`, `created_at`)
- `ai_commentary` (`id`, `match_id` FK, `ball_id` FK unique, `ball_sequence`, `commentary_text`, `model_name`, `sentiment`; unique `(match_id, ball_sequence)`)

## API Contracts
| Method | Endpoint | Auth | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns exact `{"status":"ok"}` |
| `POST` | `/api/auth/signup` | Public | Always assigns `role: "fan"`, returns `{token, user}` |
| `POST` | `/api/auth/login` | Public | Returns `{token, user}` |
| `GET` | `/api/matches` | Public | Matches with DB-derived scorecards |
| `GET` | `/api/matches/{id}/balls?since={seq}` | Public | Ascending deliveries with `seq > since` |
| `GET` | `/api/matches/{id}/simulator` | Admin | Simulator health & latest seq |
| `POST` | `/api/matches/{id}/simulate` | Admin | Commits & broadcasts one real delivery |
| `POST` | `/api/matches/{id}/predictions` | Bearer | `{innings, over, bucket}` (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/{id}/leaderboard` | Public | Ranked by `total_points DESC` |
| `GET` | `/api/matches/{id}/chat` | Public | Recent non-hidden messages (chronological) |
| `POST` | `/api/matches/{id}/chat` | Bearer | Rate-limited (`429`), Gemini-moderated (`422` / fail-closed `503`) |
| `POST` | `/api/matches/{id}/ask` | Public | `{question}` → grounded `{answer}` |
| `WS` | `/ws?matchId={id}&since={seq}` | Public | Atomic replay + live `ball` / `commentary` / `chat` / `ping` |

## Cricket Scoring Rules
- Wides (`extra_type="wide"`) and no-balls (`extra_type="noball"`) never increment legal ball count or overs.
- Team total = `SUM(runs_off_bat + extra_runs)`.
- Overs = `"{legal_balls // 6}.{legal_balls % 6}"`.
- Run rate = `round(total_runs / (legal_balls / 6), 2)` when `legal_balls > 0`, else `0.0`.
- Over predictions lock on first delivery of that over and score only after 6 legal balls (or innings completion), using atomic conditional `UPDATE ... WHERE is_resolved = false`.

## AI Guardrails
- **Commentary**: Asynchronous fire-and-forget task after DB commit and WS ball broadcast. Structured delivery JSON only.
- **Ask the Match**: Grounded JSON facts built from PostgreSQL `Ball` rows; `<user_question>` delimiter sanitization; every number in Gemini's response is validated against the allowed facts set — any invented number triggers refusal (`"I cannot answer that from the available match data."`).
- **Chat Moderation**: Fail-closed (`503`) when `GEMINI_API_KEY` is missing or upstream fails; never silently allows unmoderated messages.

## Testing & Verification
- Backend `pytest` suite covers auth/DB/Alembic, scoring/simulator, predictions/leaderboard, chat rate-limit/moderation/history, admin role enforcement, AI commentary/hallucination guard, and 50-client WebSocket replay/latency (`avg 0.492 ms`, `max 1.110 ms` in-process).
