"""Executable production smoke-test & 50-client WebSocket load check.

Usage:
  python scripts/smoke_test.py --api https://YOUR_RENDER_APP.onrender.com/api --ws wss://YOUR_RENDER_APP.onrender.com/ws
"""

import argparse
import asyncio
import json
import time
import uuid
from urllib.parse import urlencode

import httpx
import websockets


async def run_ws_fanout_test(ws_base: str, match_id: str, since: int, client_count: int = 50, wait_seconds: float = 6.0):
    url = f"{ws_base.rstrip('/')}/ws?{urlencode({'matchId': match_id, 'since': since})}"
    received_seqs: list[list[int]] = [[] for _ in range(client_count)]
    latencies_ms: list[float] = []
    first_seen: dict[int, float] = {}

    async def worker(idx: int):
        async with websockets.connect(url, open_timeout=10) as ws:
            deadline = time.monotonic() + wait_seconds
            while time.monotonic() < deadline:
                try:
                    raw = await asyncio.wait_for(ws.recv(), timeout=1.5)
                    msg = json.loads(raw)
                    if msg.get("type") == "ball":
                        seq = int(msg["seq"])
                        now = time.perf_counter()
                        if seq not in first_seen:
                            first_seen[seq] = now
                        else:
                            latencies_ms.append((now - first_seen[seq]) * 1000.0)
                        received_seqs[idx].append(seq)
                except asyncio.TimeoutError:
                    continue

    await asyncio.gather(*(worker(i) for i in range(client_count)), return_exceptions=True)
    duplicates = sum(len(s) - len(set(s)) for s in received_seqs)
    connected = sum(1 for s in received_seqs if len(s) > 0)
    avg_spread = (sum(latencies_ms) / len(latencies_ms)) if latencies_ms else 0.0
    max_spread = max(latencies_ms) if latencies_ms else 0.0
    print(
        f"[WS] clients_with_balls={connected}/{client_count} "
        f"duplicates={duplicates} spread_avg={avg_spread:.2f}ms spread_max={max_spread:.2f}ms"
    )
    return {"connected": connected, "duplicates": duplicates, "spread_avg_ms": avg_spread, "spread_max_ms": max_spread}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", required=True, help="API base URL including /api")
    parser.add_argument("--ws", required=True, help="WS base URL without /ws query params")
    parser.add_argument("--clients", type=int, default=50)
    args = parser.parse_args()

    api = args.api.rstrip("/")
    with httpx.Client(timeout=15.0) as client:
        # 1. Health
        t0 = time.perf_counter()
        r_health = client.get(f"{api}/health")
        print(f"[HEALTH] status={r_health.status_code} body={r_health.text} ({(time.perf_counter()-t0)*1000:.1f}ms)")
        assert r_health.status_code == 200 and r_health.json() == {"status": "ok"}

        # 2. Matches & demo match
        r_matches = client.get(f"{api}/matches")
        assert r_matches.status_code == 200
        matches = r_matches.json()
        demo = next((m for m in matches if m["id"] == "demo"), None)
        assert demo is not None, "demo match missing"
        latest_seq = int(demo["latest_seq"])
        print(f"[DEMO] status={demo['status']} latest_seq={latest_seq}")

        # 3. Replay endpoint
        r_balls = client.get(f"{api}/matches/demo/balls", params={"since": max(0, latest_seq - 3)})
        assert r_balls.status_code == 200
        seqs = [b["seq"] for b in r_balls.json()["balls"]]
        assert seqs == sorted(seqs), "balls not ascending"
        print(f"[REPLAY] returned={seqs}")

        # 4. Signup + Login
        email = f"smoke-{uuid.uuid4().hex[:8]}@example.com"
        password = "SmokeTestPassword123!"
        r_signup = client.post(f"{api}/auth/signup", json={"name": "Smoke Fan", "email": email, "password": password})
        assert r_signup.status_code == 201 and r_signup.json()["user"]["role"] == "fan"
        token = r_signup.json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        r_login = client.post(f"{api}/auth/login", json={"email": email, "password": password})
        assert r_login.status_code == 200
        print("[AUTH] signup + login PASS")

        # 5. Admin protection check
        r_admin_block = client.get(f"{api}/matches/demo/simulator", headers=headers)
        assert r_admin_block.status_code == 403
        print("[RBAC] fan blocked from /simulator (403) PASS")

        # 6. Leaderboard & chat history
        assert client.get(f"{api}/matches/demo/leaderboard").status_code == 200
        assert client.get(f"{api}/matches/demo/chat").status_code == 200
        print("[READS] leaderboard + chat history PASS")

        # 7. Ask the Match
        r_ask = client.post(f"{api}/matches/demo/ask", json={"question": "Who is the top scorer?"})
        print(f"[ASK] status={r_ask.status_code}")

    # 8. Concurrent WebSocket fan-out
    asyncio.run(run_ws_fanout_test(args.ws, "demo", max(0, latest_seq - 1), client_count=args.clients))


if __name__ == "__main__":
    main()
