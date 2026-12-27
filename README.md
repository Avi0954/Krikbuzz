# Krikbuzz Live

Real-time cricket broadcasting, fan over-prediction game, Gemini-moderated fan lounge, and grounded AI match analyst.

## Tech Stack
- **Frontend:** React 18, Vite 6, Tailwind CSS 3, React Router 6, Axios, Lucide React, Native WebSockets, PWA Service Worker
- **Backend:** FastAPI, SQLAlchemy 2, Alembic, PostgreSQL (Neon), Native WebSockets, JWT (`PyJWT`) + `bcrypt`
- **AI:** Google Gemini API (`x-goog-api-key` header)
- **Deploy:** Vercel (`frontend/vercel.json`) + Render (`backend/render.yaml`, `--workers 1`)

## Local Setup

### 1. Backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate      # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env      # fill DATABASE_URL, JWT_SECRET_KEY (>=32 bytes), GEMINI_API_KEY, ADMIN_EMAIL, ADMIN_PASSWORD
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

### 2. Frontend
```bash
cd frontend
npm install
copy .env.example .env      # set VITE_API_BASE_URL and VITE_WS_BASE_URL
npm run dev
```

## Environment Variables
- See [backend/.env.example](backend/.env.example) and [frontend/.env.example](frontend/.env.example).
- `.env` files are excluded via `.gitignore` — **never commit real credentials**.

## Test Logins
- **Fan account:** Sign up at `/signup` (public signup always assigns `role: "fan"`).
- **Admin account:** Configured via `ADMIN_EMAIL` and `ADMIN_PASSWORD` env vars and bootstrapped idempotently on backend startup (credentials are not committed to the repo).

## Required API Contracts
| Method | Endpoint | Auth |
| --- | --- | --- |
| `GET` | `/api/health` | Public (`{"status":"ok"}`) |
| `POST` | `/api/auth/signup` | Public |
| `POST` | `/api/auth/login` | Public |
| `GET` | `/api/matches` | Public |
| `GET` | `/api/matches/{id}/balls?since={seq}` | Public |
| `GET` / `POST` | `/api/matches/{id}/simulator` & `/simulate` | Admin |
| `POST` | `/api/matches/{id}/predictions` | Bearer |
| `GET` | `/api/matches/{id}/leaderboard` | Public |
| `GET` / `POST` | `/api/matches/{id}/chat` | Public GET / Bearer POST |
| `POST` | `/api/matches/{id}/ask` | Public |
| `WS` | `/ws?matchId={id}&since={seq}` | Public |

## Feature Status
| Req | Feature | Status |
| --- | --- | --- |
| **M1** | Auth & roles (`fan`, `admin` enforced server-side) | Done |
| **M2** | Always-live `"demo"` match, monotonic `seq`, legal-ball overs & DB-derived scorecard | Done |
| **M3** | WebSocket fan-out + atomic replay-to-live handoff (`50` clients tested: `avg 0.492 ms`) | Done |
| **M4** | Over predictions (`0-5`, `6-10`, `11+`), locking, `10`/`3`/`0` scoring, leaderboard | Done |
| **M5** | Realtime fan chat, `5 msgs / 10s` rate limit (`429`), Gemini moderation (`422` / fail-closed `503`) | Done |
| **M6** | Async AI ball-by-ball commentary + grounded Ask the Match (number validation + refusal) | Done |
| **M7** | Responsive mobile-first UI, skeletons, empty/error states, keyboard/ARIA/reduced-motion | Done |
| **G1** | Redis pub/sub multi-instance WebSocket scaling | Planned (documented in `docs/ARCHITECTURE.md`) |
| **G2** | AI innings summary (3 highlights on innings end) | Done |
| **Bonus** | Wicket push notifications, offline PWA scorecard, Voice "Ask the Match" | Done |

## Documentation
- [docs/PRD.md](docs/PRD.md) — Product requirements & checklist
- [docs/TRD.md](docs/TRD.md) — Schema, API specs, scoring & guardrails
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System diagram, data model, replay & scaling trade-offs
- [docs/GO_LIVE_REPORT.md](docs/GO_LIVE_REPORT.md) — Deployment & verification report

## AI Usage Log
- **In-app Gemini usage:**
  1. **Chat Moderation** (`app/services/chat_moderation.py`) — fail-closed JSON classifier blocking abusive/hateful/threatening messages (`422`).
  2. **Ball-by-Ball Commentary** (`app/services/ai_commentary.py`) — async post-commit single-line commentary from structured ball JSON only.
  3. **Ask the Match** (`app/services/ask_match.py`) — grounded Q&A over PostgreSQL facts with `<user_question>` sanitization and strict numerical validation guard.
  4. **Innings Summary** (`app/services/innings_summary.py`) — 3-highlight summary on innings completion with deterministic fallback.
- **Development assistance:** Built iteratively with AI coding assistance (Antigravity) for scaffolding, modular implementation, test suites, documentation, and deployment configs. All code verified via `pytest` (`32/32` passing) and `vite build`.

## Running Tests
```bash
cd backend
python -m pytest -v
```

## Production Smoke Test
```bash
cd backend
python scripts/smoke_test.py --api https://YOUR_RENDER_APP.onrender.com/api --ws wss://YOUR_RENDER_APP.onrender.com/ws --clients 50
```
