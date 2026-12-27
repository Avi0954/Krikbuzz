import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Outlet, useParams } from "react-router-dom";
import {
  fetchChatHistory,
  fetchMatchBalls,
  fetchMatches,
} from "../api/matches.js";
import { env } from "../config/env.js";
import { deriveInningsScore } from "../utils/cricketStats.js";
import { useToast } from "./ToastContext.jsx";

const MatchStreamContext = createContext(null);

function buildWsUrl(matchId, since) {
  const base = env.wsBaseUrl.replace(/\/+$/, "");
  const params = new URLSearchParams({
    matchId,
    since: String(Math.max(0, since)),
  });
  return `${base}?${params.toString()}`;
}

/**
 * Shared real-time state & SINGLE WebSocket connection per active match session.
 * Persists across /match/:id, /scorecard, /predict, /leaderboard, /fans, and /ask
 * so navigating between tabs never duplicates connections or drops events.
 */
export function MatchStreamProvider({ matchId, children }) {
  const toast = useToast();

  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [aiCommentary, setAiCommentary] = useState({});
  const [inningsSummaries, setInningsSummaries] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [connectionState, setConnectionState] = useState("connecting");
  const [lastSeq, setLastSeq] = useState(0);
  const [scorePulse, setScorePulse] = useState(false);
  const [lastEventKind, setLastEventKind] = useState(null); // "six" | "four" | "wicket" | "run" | null
  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState(() => {
    try {
      return localStorage.getItem("krikbuzz_wicket_alerts") === "1";
    } catch {
      return false;
    }
  });

  const seenSeqsRef = useRef(new Set());
  const seenChatIdsRef = useRef(new Set());
  const lastSeqRef = useRef(0);
  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);
  const mountedRef = useRef(true);
  const pulseTimerRef = useRef(null);

  const appendBallOrdered = useCallback((incomingBall, isLive = false) => {
    const seq = Number(incomingBall?.seq);
    if (!Number.isFinite(seq) || seenSeqsRef.current.has(seq)) {
      return false;
    }
    seenSeqsRef.current.add(seq);
    if (seq > lastSeqRef.current) {
      lastSeqRef.current = seq;
      setLastSeq(seq);
    }

    setBalls((prev) => {
      const next = [...prev, incomingBall];
      next.sort((a, b) => Number(a.seq) - Number(b.seq));
      return next;
    });

    if (
      isLive &&
      incomingBall?.is_wicket &&
      wicketAlertsEnabled &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      try {
        new Notification("WICKET! KRiKBUZZ LIVE", {
          body: `${incomingBall.batter} is out (${incomingBall.wicket_type || "wicket"}) off ${incomingBall.bowler}`,
          tag: `wicket-${incomingBall.seq}`,
        });
      } catch {
        // Ignore notification errors in restricted contexts
      }
    }

    const kind = incomingBall?.is_wicket
      ? "wicket"
      : incomingBall?.runs_off_bat === 6
        ? "six"
        : incomingBall?.runs_off_bat === 4
          ? "four"
          : "run";
    setLastEventKind(kind);
    setScorePulse(true);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setScorePulse(false);
        setLastEventKind(null);
      }
    }, 700);

    return true;
  }, [wicketAlertsEnabled]);

  const toggleWicketAlerts = useCallback(async () => {
    if (typeof Notification === "undefined") {
      toast.info("Browser notifications are not supported on this device.");
      return;
    }
    if (wicketAlertsEnabled) {
      setWicketAlertsEnabled(false);
      localStorage.setItem("krikbuzz_wicket_alerts", "0");
      toast.info("Wicket alerts muted");
      return;
    }
    const perm =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    if (perm === "granted") {
      setWicketAlertsEnabled(true);
      localStorage.setItem("krikbuzz_wicket_alerts", "1");
      toast.success("Wicket push alerts enabled");
    } else {
      toast.info("Enable notifications in browser settings for wicket alerts.");
    }
  }, [wicketAlertsEnabled, toast]);

  const appendChatMessage = useCallback((msg) => {
    if (!msg?.id || seenChatIdsRef.current.has(msg.id)) return false;
    seenChatIdsRef.current.add(msg.id);
    setChatMessages((prev) => [...prev, msg]);
    return true;
  }, []);

  const reconcileWithBackend = useCallback(async () => {
    try {
      const [matchesList, missedBallsRes, chatRes] = await Promise.allSettled([
        fetchMatches(),
        fetchMatchBalls(matchId, lastSeqRef.current),
        fetchChatHistory(matchId, 60),
      ]);

      if (!mountedRef.current) return;

      if (matchesList.status === "fulfilled") {
        const found = (matchesList.value || []).find((m) => m.id === matchId);
        if (found) setMatch(found);
      }
      if (missedBallsRes.status === "fulfilled") {
        const missed = missedBallsRes.value?.balls || [];
        for (const ball of missed) {
          appendBallOrdered(ball);
        }
      }
      if (chatRes.status === "fulfilled") {
        const history = Array.isArray(chatRes.value) ? chatRes.value : [];
        for (const msg of history) {
          appendChatMessage(msg);
        }
      }
    } catch {
      // Non-fatal; WS reconnect handles retry
    }
  }, [matchId, appendBallOrdered, appendChatMessage]);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    seenSeqsRef.current = new Set();
    seenChatIdsRef.current = new Set();
    lastSeqRef.current = 0;
    setLastSeq(0);
    setBalls([]);
    setAiCommentary({});
    setChatMessages([]);

    try {
      const [matchesList, ballsRes, chatRes] = await Promise.all([
        fetchMatches(),
        fetchMatchBalls(matchId, 0),
        fetchChatHistory(matchId, 60).catch(() => []),
      ]);

      const found = (matchesList || []).find((m) => m.id === matchId) || null;
      if (!found) {
        if (mountedRef.current) {
          setError(`Match "${matchId}" was not found.`);
          setMatch(null);
        }
        return false;
      }

      const historical = Array.isArray(ballsRes?.balls) ? ballsRes.balls : [];
      historical.sort((a, b) => Number(a.seq) - Number(b.seq));
      for (const b of historical) {
        const seq = Number(b.seq);
        if (Number.isFinite(seq)) {
          seenSeqsRef.current.add(seq);
          if (seq > lastSeqRef.current) lastSeqRef.current = seq;
        }
      }

      const safeChat = Array.isArray(chatRes) ? chatRes : [];
      for (const m of safeChat) {
        if (m?.id) seenChatIdsRef.current.add(m.id);
      }

      if (mountedRef.current) {
        setMatch(found);
        setBalls(historical);
        setChatMessages(safeChat);
        setLastSeq(lastSeqRef.current);
      }
      return true;
    } catch (err) {
      if (mountedRef.current) {
        const msg = err.message || "Failed to load match data.";
        setError(msg);
        toast.error(msg);
      }
      return false;
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [matchId, toast]);

  const connectWs = useCallback(() => {
    if (!mountedRef.current) return;
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }

    setConnectionState(
      reconnectAttemptsRef.current > 0 ? "reconnecting" : "connecting"
    );

    let socket;
    try {
      socket = new WebSocket(buildWsUrl(matchId, lastSeqRef.current));
    } catch {
      setConnectionState("offline");
      return;
    }

    wsRef.current = socket;

    socket.onopen = () => {
      if (!mountedRef.current) return;
      const wasReconnect = reconnectAttemptsRef.current > 0;
      reconnectAttemptsRef.current = 0;
      setConnectionState("live");
      if (wasReconnect) {
        reconcileWithBackend();
      }
    };

    socket.onmessage = (event) => {
      if (!mountedRef.current) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      if (message?.type === "ping") {
        try {
          socket.send(JSON.stringify({ type: "pong" }));
        } catch {
          // ignore
        }
        return;
      }

      if (message?.type === "ball" && message.data) {
        const added = appendBallOrdered(message.data, true);
        if (added && message.data.innings_number != null) {
          setMatch((prev) =>
            prev
              ? {
                  ...prev,
                  latest_seq: Math.max(
                    prev.latest_seq || 0,
                    Number(message.data.seq)
                  ),
                  current_innings_number: Math.max(
                    prev.current_innings_number || 1,
                    Number(message.data.innings_number)
                  ),
                }
              : prev
          );
        }
        return;
      }

      if (message?.type === "innings_summary" && message.data) {
        setInningsSummaries((prev) => {
          const exists = prev.some(
            (s) => s.innings_number === message.data.innings_number
          );
          if (exists) return prev;
          return [message.data, ...prev].slice(0, 3);
        });
        return;
      }

      if (message?.type === "commentary" && message.data) {
        const ballSeq = Number(message.seq ?? message.data.ball_seq);
        if (Number.isFinite(ballSeq) && message.data.text) {
          setAiCommentary((prev) => ({
            ...prev,
            [ballSeq]: message.data.text,
          }));
        }
        return;
      }

      if (message?.type === "chat" && message.data) {
        appendChatMessage(message.data);
      }
    };

    socket.onerror = () => {
      if (!mountedRef.current) return;
      setConnectionState("reconnecting");
    };

    socket.onclose = () => {
      if (!mountedRef.current) return;
      wsRef.current = null;
      setConnectionState(navigator.onLine ? "reconnecting" : "offline");
      const delay = Math.min(8000, 1000 * 2 ** reconnectAttemptsRef.current);
      reconnectAttemptsRef.current += 1;
      reconnectTimerRef.current = window.setTimeout(connectWs, delay);
    };
  }, [matchId, appendBallOrdered, appendChatMessage, reconcileWithBackend]);

  const retry = useCallback(async () => {
    const ok = await loadInitial();
    if (ok) connectWs();
  }, [loadInitial, connectWs]);

  useEffect(() => {
    mountedRef.current = true;
    (async () => {
      const ok = await loadInitial();
      if (ok && mountedRef.current) {
        connectWs();
      }
    })();

    const handleOnline = () => {
      if (mountedRef.current && !wsRef.current) {
        connectWs();
      }
    };
    const handleOffline = () => {
      if (mountedRef.current) setConnectionState("offline");
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      mountedRef.current = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (pulseTimerRef.current) {
        window.clearTimeout(pulseTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [loadInitial, connectWs]);

  const currentInningsNumber = match?.current_innings_number || 1;
  const currentInningsBalls = useMemo(() => {
    const filtered = balls.filter(
      (b) => Number(b.innings_number) === Number(currentInningsNumber)
    );
    return filtered.length > 0 ? filtered : balls;
  }, [balls, currentInningsNumber]);

  const derivedScore = useMemo(
    () => deriveInningsScore(currentInningsBalls),
    [currentInningsBalls]
  );

  const value = useMemo(
    () => ({
      matchId,
      match,
      balls,
      currentInningsBalls,
      derivedScore,
      aiCommentary,
      inningsSummaries,
      chatMessages,
      appendChatMessage,
      loading,
      error,
      connectionState,
      lastSeq,
      scorePulse,
      lastEventKind,
      wicketAlertsEnabled,
      toggleWicketAlerts,
      retry,
      reconcileWithBackend,
    }),
    [
      matchId,
      match,
      balls,
      currentInningsBalls,
      derivedScore,
      aiCommentary,
      inningsSummaries,
      chatMessages,
      appendChatMessage,
      loading,
      error,
      connectionState,
      lastSeq,
      scorePulse,
      lastEventKind,
      wicketAlertsEnabled,
      toggleWicketAlerts,
      retry,
      reconcileWithBackend,
    ]
  );

  return (
    <MatchStreamContext.Provider value={value}>
      {children}
    </MatchStreamContext.Provider>
  );
}

export function MatchStreamOutlet() {
  const { id = "demo" } = useParams();
  return (
    <MatchStreamProvider key={id} matchId={id}>
      <Outlet />
    </MatchStreamProvider>
  );
}

export function useMatchStream() {
  const ctx = useContext(MatchStreamContext);
  if (!ctx) {
    throw new Error("useMatchStream must be used inside MatchStreamProvider");
  }
  return ctx;
}
