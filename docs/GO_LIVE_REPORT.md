# Krikbuzz Live — Go-Live Readiness Report

Generated: 2026-12-27

## 1. Environment Configuration Status
| Item | Status | Notes |
| --- | --- | --- |
| `backend/.env.example` | **PASS** | Documents `DATABASE_URL`, `JWT_SECRET_KEY`, `GEMINI_API_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CORS_ORIGINS`, simulator, and Gemini settings. |
| `frontend/.env.example` | **PASS** | Documents `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` (`wss://` for production). |
| `.gitignore` protection | **PASS** | Ignores `.env`, `.env.local`, `.env.*.local`. |
| Neon URL normalization | **PASS** | `settings.normalized_database_url` converts `postgres://` and `postgresql://` → `postgresql+psycopg://` for SQLAlchemy + psycopg3. |
| Startup config validation | **PASS** | `validate_production_config()` emits secret-free warnings for weak `JWT_SECRET_KEY`, missing `GEMINI_API_KEY`, or missing admin credentials. |
| `backend/.env` populated | **BLOCKED** | File exists but is currently `0 bytes` (empty). Needs real Neon `DATABASE_URL`, ≥32-byte `JWT_SECRET_KEY`, `GEMINI_API_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `CORS_ORIGINS`. |
| `frontend/.env` populated | **BLOCKED** | Not created yet. Needs deployed Render `https://` API URL and `wss://` WebSocket URL. |

## 2. Database Migration Status
| Check | Status | Notes |
| --- | --- | --- |
| Schema & Alembic round-trip | **PASS** | `0001_initial_schema.py` verified via `test_alembic_upgrade_and_downgrade_roundtrip` across all 8 tables, FKs, unique constraints, and indexes. |
| Neon PostgreSQL `alembic upgrade head` | **BLOCKED** | Cannot run until a valid `DATABASE_URL` is provided in `backend/.env` (local port `5432` is not running). |

## 3. Admin Initialization Status
| Check | Status | Notes |
| --- | --- | --- |
| Idempotent `ensure_admin_user` | **PASS** | Verified in `test_admin_bootstrap_and_role_authorization` (bcrypt hashing, no duplicates, server-side `admin` role). |
| Public signup locked to `fan` | **PASS** | `register_fan()` always forces `role="fan"`. |
| Admin credentials absent in API | **PASS** | `UserPublic` excludes `password_hash` and secrets. |

## 4. Render Deployment Status
- **Status:** **BLOCKED** (external Render credentials/URL not available in this session)
- **Blueprint added:** `backend/render.yaml`
- **Root Directory:** `backend`
- **Build Command:** `pip install -r requirements.txt`
- **Pre-Deploy Command:** `alembic upgrade head`
- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1`
- **Health Check Path:** `/api/health`
- **Note:** Run strictly with `--workers 1` because the simulator loop and WebSocket rooms are in-process. Multi-instance horizontal scaling requires Redis Pub/Sub (G1).

## 5. Vercel Deployment Status
- **Status:** **BLOCKED** (external Vercel credentials/URL not available in this session)
- **Root Directory:** `frontend`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **SPA Rewrite:** **PASS** — `frontend/vercel.json` rewrites `/(.*) -> /index.html`
- **Production Bundle Check:** **PASS** — `vite build` succeeded (`2357` modules, `8.15s`, `index-C6IwCYqR.js` `110.45 kB` gzip). Zero leaked secrets in `dist/assets/*.js`.

## 6. Production URLs
- **Backend URL:** `NOT DEPLOYED YET`
- **Frontend URL:** `NOT DEPLOYED YET`

## 7. Feature Verification Checklist
| Area | Status | Basis |
| --- | --- | --- |
| Health (`GET /api/health`) | **PASS** | Exact `{"status":"ok"}` verified via `TestClient` |
| Auth & RBAC (M1) | **PASS** | Signup, login, duplicate email (`409`), invalid pw (`401`), expired JWT (`401`), fan blocked on admin (`403`) |
| Demo Match & Scoring (M2) | **PASS** | `demo` ID, continuous simulator, wides/no-balls non-legal, monotonic non-resetting `seq`, DB-derived scorecards |
| WebSocket & Replay (M3) | **PASS** | Atomic buffering-mode replay-to-live handoff; 50-client test (`avg 0.492 ms`, `p95 0.664 ms`, `max 1.110 ms`) with in-process async mock sockets |
| Predictions & Leaderboard (M4) | **PASS** | Bucket validation, over locking, duplicate prevention, `10`/`3`/`0` pts after over completes, no double-scoring |
| Fan Chat & Moderation (M5) | **PASS** | `GET/POST /chat`, `5/10s` rate limit (`429`), Gemini mod (`422`), fail-closed (`503`), concurrent test (`5×201`, `5×429`) |
| AI Commentary & Ask (M6) | **PASS** | Non-blocking `type: "commentary"`, grounded `POST /ask`, numerical hallucination guard, prompt-injection sanitization |
| AI Innings Summary (G2) | **PASS** | Non-blocking `type: "innings_summary"` wired on innings completion with grounded fallback |
| Wicket Alerts, PWA, Voice Ask (Bonus) | **PASS** | Build & code verified; live browser notification/speech/offline reload pending deployed URL |
| Live Production HTTPS/WSS/CORS | **NOT TESTED** | Pending Render + Vercel deployment |

## 8. Automated Test Results
- **Backend `pytest` suite:** **PASS — `32 passed, 0 failed`** (`109.24s`)
- **Frontend `npm run build`:** **PASS** (`2357` modules, `8.15s`)
- **Production smoke-test script added:** `backend/scripts/smoke_test.py`

Run after deployment:
```bash
cd backend
python scripts/smoke_test.py --api https://YOUR_RENDER_APP.onrender.com/api --ws wss://YOUR_RENDER_APP.onrender.com/ws --clients 50
```

## 9. WebSocket Performance Measurements
- **Test condition:** In-process async mock sockets (50 simultaneous clients × 20 broadcasts = 1,000 deliveries)
- **Measured:** `avg = 0.492 ms`, `p95 = 0.664 ms`, `max = 1.110 ms`, `0` missing, `0` duplicates
- **Note:** Real internet WSS latency depends on Render region, TLS, and client network; run `scripts/smoke_test.py` against the live Render URL to measure production latency.

## 10. Known Limitations
1. Single-worker in-memory WebSocket rooms & chat rate limiter (use Redis Pub/Sub for >1 instance).
2. Render free-tier web services sleep after inactivity; use an always-on instance or uptime ping to keep the demo simulator continuously active.
3. PWA `manifest.webmanifest` does not yet bundle PNG app icons.

## 11. Exact Next Steps to Go Live
1. Populate `backend/.env` and run `alembic upgrade head`.
2. Deploy `backend/` to Render using `backend/render.yaml` (`--workers 1`).
3. Populate Vercel env vars (`VITE_API_BASE_URL`, `VITE_WS_BASE_URL`) and deploy `frontend/`.
4. Set Render `CORS_ORIGINS` to your exact Vercel domain + `http://localhost:5173`.
5. Run `backend/scripts/smoke_test.py` against the live URLs and record the measured results here.
