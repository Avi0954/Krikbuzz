# Krikbuzz Live — Product Requirements Document (PRD)

## Overview
**Krikbuzz Live** is a real-time cricket broadcasting, fan prediction, moderated community chat, and grounded AI analysis platform backed by PostgreSQL as the single source of truth.

## User Roles
- **Fan (`fan`)**: Browse live/historical matches, stream ball-by-ball commentary, inspect full scorecards, submit over predictions before lock, view leaderboards, post in moderated fan chat, and ask grounded AI questions.
- **Admin (`admin`)**: All fan capabilities plus operational visibility (`/admin`) and authenticated simulator controls (`/admin/simulator`).

## Mandatory Requirements (M1–M7)
- **M1 Auth & Roles**: Signup (`POST /api/auth/signup`), login (`POST /api/auth/login`), salted `bcrypt` hashing, JWT Bearer auth, and server-side `fan`/`admin` enforcement.
- **M2 Live Feed**: Continuous always-live match (`id = "demo"`), ≥1 delivery every 3 seconds (`2.5s` default), monotonic non-resetting `seq`, and scorecards derived strictly from persisted `Ball` rows (wides and no-balls never count as legal balls; extras included in team totals).
- **M3 Realtime**: Native WebSocket fan-out (`/ws?matchId=demo&since={seq}`) to 50+ simultaneous fans in `< 1s`, with atomic replay-to-live handoff so reconnecting clients receive every missed ball in ascending `seq` order before live events.
- **M4 Predictions**: Fans submit `0-5`, `6-10`, or `11+` runs bucket before an over starts (`POST /api/matches/{id}/predictions`). Locked on first delivery, one prediction per fan per innings per over, auto-scored after over completes (`10` exact, `3` adjacent, `0` non-adjacent), live leaderboard (`GET /api/matches/{id}/leaderboard`).
- **M5 Fan Chat**: Realtime chat (`POST/GET /api/matches/{id}/chat`) separated from ball events (`type: "chat"`), sliding-window rate limit (`5 msgs / 10s` → `429`), Gemini AI moderation blocking abusive/hateful/threatening content (`422`), fail-closed on AI failure (`503`).
- **M6 AI Features**:
  - **(a)** Async non-blocking ball-by-ball commentary stored by `(match_id, ball_sequence)` and broadcast separately (`type: "commentary"`).
  - **(b)** Ask the Match (`POST /api/matches/{id}/ask`) grounded strictly in PostgreSQL match facts with numerical hallucination validation and refusal for unanswerable questions.
- **M7 Product Quality**: Mobile-first editorial UI (`360px`–`1440px`), loading skeletons, empty/error states, keyboard focus, ARIA live regions, and `prefers-reduced-motion`.

## Good-to-Have & Bonus Roadmap (Not Yet Implemented)
- **G1**: Scale WebSocket hub across 2+ instances with Redis pub/sub.
- **G2**: AI innings summary with 3 highlights on innings completion.
- **Bonus**: Wicket push notifications, offline PWA scorecard, voice "Ask the Match".
